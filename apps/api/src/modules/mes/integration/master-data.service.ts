import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import type { IntegrationSystem, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';

import { PrismaService } from '../../../database/prisma.service';
import { refusal, say, word, type Said } from '../../../common/say';
import { MesCore } from '../core.service';
import { type Actor, can, factoryOf } from '../common';
import {
  KINDS, idempotencyKey, isMasterKind, keyOf, normalise,
  type MasterKind, type MasterRecord, type Problem, type SkillHeld,
} from './master-data.kinds';

const MAX_RECORDS = 5000;
const SYSTEMS: IntegrationSystem[] = ['ORACLE_EBS', 'ORACLE_FUSION', 'GENERIC_ERP', 'HR', 'ATTENDANCE'];

export type Channel = 'API' | 'EXCEL' | 'POLL';

export interface Envelope {
  /** The sender's own message id; when absent a hash of the content is the idempotency key. */
  messageId?: string;
  /** Who sent it. Default: the plant's ERP profile (HR for employees and skills). */
  system?: string;
  /** Stock: time of the snapshot in the ERP. */
  asOf?: string;
  /** Stock: FULL replaces the plant's stock picture (rows not sent are removed); DELTA changes only the rows sent. */
  mode?: 'FULL' | 'DELTA';
  records: unknown[];
}

export interface SyncReport {
  kind: MasterKind;
  system: IntegrationSystem;
  channel: Channel;
  messageId: string | null;
  duplicate: boolean;
  committed: boolean;
  received: number;
  create: number;
  update: number;
  unchanged: number;
  removed: number;
  /** Stock lines of items the MES does not use; they are left out, not refused. */
  skipped: number;
  skippedKeys: string[];
  /** Each problem with its sentence (English, and the key the screen says it with in Arabic). */
  problems: Array<Problem & { text: Said }>;
  ignoredFields: string[];
  preview: Array<{ key: string; action: 'create' | 'update' | 'unchanged' }>;
}

interface Row { n: number; key: string; action: 'create' | 'update' | 'unchanged'; id?: string; data: Record<string, unknown>; skills?: SkillHeld[]; supervisor?: string }
interface Plan { rows: Row[]; problems: Problem[]; skippedKeys: string[]; removeIds: string[] }

/** Values of a record as they compare with what is stored: numbers, dates and decimals by value. */
function same(a: unknown, b: unknown): boolean {
  if (a == null || b == null) return a == null && b == null;
  if (a instanceof Date || b instanceof Date) return new Date(a as Date).getTime() === new Date(b as Date).getTime();
  if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b);
  if (typeof a === 'object' && typeof (a as { toNumber?: () => number }).toNumber === 'function') return Number(a) === Number(b);
  return a === b;
}
const changed = (old: Record<string, unknown>, data: Record<string, unknown>) => Object.keys(data).some((k) => !same(old[k], data[k]));
/** Only the fields the message carries: an absent field keeps the stored value. */
function pick(r: MasterRecord, map: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [from, to] of Object.entries(map)) if (r[from] !== undefined) out[to] = r[from];
  return out;
}

/** One problem as a sentence the screen can say in Arabic too. */
export function problemText(p: Problem, where: 'Record' | 'Row' = 'Record'): Said {
  const w = word(where);
  const f = p.field ?? '';
  const v = p.value ?? '';
  switch (p.code) {
    case 'REQUIRED': return say`${w} ${p.record}: ${f} is required`;
    case 'NOT_A_NUMBER': return say`${w} ${p.record}: ${f} must be a number, not "${v}"`;
    case 'NOT_A_WHOLE_NUMBER': return say`${w} ${p.record}: ${f} must be a whole number, not "${v}"`;
    case 'NOT_A_DATE': return say`${w} ${p.record}: ${f} must be a date, not "${v}"`;
    case 'NOT_YES_NO': return say`${w} ${p.record}: ${f} must be yes or no, not "${v}"`;
    case 'NOT_ALLOWED': return say`${w} ${p.record}: ${f} "${v}" is not one of the allowed values`;
    case 'BAD_SKILLS': return say`${w} ${p.record}: skills must read like LV_WIRING:3, BUSBAR_TORQUE:2`;
    case 'DUPLICATE': return say`${w} ${p.record}: ${v} appears twice`;
    case 'UNKNOWN': return say`${w} ${p.record}: ${f} ${v} is not known to SWG360`;
    case 'NEGATIVE': return say`${w} ${p.record}: ${f} cannot be negative`;
    case 'LEVEL_TOO_HIGH': return say`${w} ${p.record}: the level of ${v} is above the highest level of that skill`;
    case 'NOT_AN_OBJECT': return say`${w} ${p.record} is not a record`;
  }
}

/**
 * Master data from the ERP and HR (gap 4, the HR part of gap 13): item
 * classes, items, customers, projects, stock on hand, skills, and employees
 * with their skills. Every channel (an ERP call, a polling adapter, an Excel
 * file) ends here, so they share one check, one idempotency rule and one
 * sync log: each message is an INBOUND integration message with what it
 * created, changed or left alone. A message with a problem changes nothing
 * and names every problem; an exact resend is answered from the log.
 */
@Injectable()
export class MasterDataService {
  constructor(private readonly prisma: PrismaService, private readonly core: MesCore) {}

  kinds() {
    return Object.values(KINDS).map((k) => ({ kind: k.kind, label: k.label, labelAr: k.labelAr, permission: k.permission, key: k.key, key2: k.key2, fields: k.fields }));
  }

  /** The sender of a message: what it says, else the plant's ERP profile (HR for people). */
  async systemOf(factoryId: string, kind: MasterKind, said?: string): Promise<IntegrationSystem> {
    if (said) {
      if (!SYSTEMS.includes(said as IntegrationSystem)) throw new BadRequestException(say`Unknown source system ${said}`);
      return said as IntegrationSystem;
    }
    if (kind === 'employees' || kind === 'skills') return 'HR';
    const f = await this.prisma.factory.findUnique({ where: { id: factoryId }, select: { erpProfile: true } });
    return f?.erpProfile ?? 'GENERIC_ERP';
  }

  requireKind(user: Actor, kind: string): MasterKind {
    if (!isMasterKind(kind)) throw new BadRequestException(say`Unknown master data ${kind}`);
    if (!can(user, KINDS[kind].permission)) throw new ForbiddenException(`Missing permission ${KINDS[kind].permission}`);
    return kind;
  }

  /** An ERP (or a person on the integration page) sends master data by API. */
  async receive(user: Actor, kind: string, body: Envelope, check = false) {
    const k = this.requireKind(user, kind);
    const factoryId = factoryOf(user);
    if (!body || !Array.isArray(body.records)) throw new BadRequestException('records must be a list');
    const system = await this.systemOf(factoryId, k, body.system);
    return this.sync(factoryId, k, body, { system, channel: 'API', check, userId: user.id });
  }

  /**
   * The one way master data gets in. `check` plans everything and writes
   * nothing. `rows` numbers the records by their Excel row.
   */
  async sync(factoryId: string, kind: MasterKind, env: Envelope, ctx: { system: IntegrationSystem; channel: Channel; check?: boolean; userId?: string; rows?: number[]; fileName?: string }): Promise<SyncReport> {
    const where = ctx.channel === 'EXCEL' ? 'Row' : 'Record';
    if (env.records.length > MAX_RECORDS) throw new BadRequestException(say`At most ${MAX_RECORDS} records in one message; this one has ${env.records.length}`);
    if (env.mode && !['FULL', 'DELTA'].includes(env.mode)) throw new BadRequestException('mode is FULL or DELTA');
    const asOf = env.asOf ? new Date(env.asOf) : new Date();
    if (Number.isNaN(asOf.getTime())) throw new BadRequestException('asOf must be a date');
    const mode = kind === 'stock' ? env.mode ?? 'DELTA' : undefined;
    const { records, numbers, problems, ignored } = normalise(kind, env.records, ctx.rows ?? 1);
    const key = idempotencyKey(factoryId, kind, { messageId: env.messageId, records, mode, asOf: env.asOf });
    const base = { kind, system: ctx.system, channel: ctx.channel, received: env.records.length, ignoredFields: ignored };

    if (!ctx.check) {
      const seen = await this.prisma.integrationMessage.findUnique({ where: { idempotencyKey: key } });
      if (seen) {
        const prev = (seen.response ?? {}) as Record<string, unknown>;
        // The resend is counted on the first message: the sync log shows it arrived again, and when.
        await this.prisma.integrationMessage.update({ where: { id: seen.id }, data: { response: { ...prev, resends: Number(prev.resends ?? 0) + 1, lastResendAt: new Date().toISOString() } as Prisma.InputJsonValue } });
        return { ...(prev as unknown as SyncReport), messageId: seen.id, duplicate: true, committed: false };
      }
    }

    const plan = await this.plan(factoryId, kind, records, numbers, mode);
    const all = [...problems, ...plan.problems].sort((a, b) => a.record - b.record);
    const count = (a: Row['action']) => plan.rows.filter((r) => r.action === a).length;
    const report: SyncReport = {
      ...base, messageId: null, duplicate: false, committed: false,
      create: count('create'), update: count('update'), unchanged: count('unchanged'), removed: plan.removeIds.length,
      skipped: plan.skippedKeys.length, skippedKeys: plan.skippedKeys.slice(0, 50), problems: all.slice(0, 300).map((p) => ({ ...p, text: problemText(p, where) })),
      preview: plan.rows.slice(0, 50).map((r) => ({ key: r.key, action: r.action })),
    };
    if (ctx.check) return report;
    // The message is the record of the sync: who or what sent it, how, and every record as received.
    const payload = { kind, channel: ctx.channel, fileName: ctx.fileName, userId: ctx.userId, messageId: env.messageId, mode, asOf: env.asOf, records: env.records } as unknown as Prisma.InputJsonValue;
    const type = `MASTER_DATA_${kind.toUpperCase().replace(/-/g, '_')}`;

    if (all.length) {
      // Logged so the integration page shows what was refused and why; the key stays free for the corrected message.
      await this.prisma.integrationMessage.create({
        data: { factoryId, direction: 'INBOUND', system: ctx.system, messageType: type, entityType: kind, payload, response: report as unknown as Prisma.InputJsonValue, status: 'FAILED', attempts: 1, lastError: problemText(all[0], where).message, idempotencyKey: `${key}:refused:${randomUUID().slice(0, 8)}` },
      });
      const shown = all.slice(0, 100).map((p) => problemText(p, where));
      if (all.length > 100) shown.push(say`and ${all.length - 100} more`);
      throw new BadRequestException(refusal(say`The ${word(KINDS[kind].label)} were not loaded: ${all.length} problem(s), nothing was changed`, shown));
    }

    const msg = await this.prisma.$transaction(async (tx) => {
      const m = await tx.integrationMessage.create({
        data: { factoryId, direction: 'INBOUND', system: ctx.system, messageType: type, entityType: kind, payload, status: 'ACKNOWLEDGED', attempts: 1, idempotencyKey: key, ackAt: new Date() },
      });
      await this.write(tx, factoryId, kind, plan, { asOf, system: ctx.system, messageId: m.id });
      return tx.integrationMessage.update({ where: { id: m.id }, data: { response: { ...report, committed: true, messageId: m.id } as unknown as Prisma.InputJsonValue } });
    }, { timeout: 120_000, maxWait: 10_000 });
    const done = { ...report, committed: true, messageId: msg.id };
    if (done.create || done.update || done.removed) {
      this.core.emit('swg.integration.synced', { factoryId, title: `${KINDS[kind].label} synced from ${ctx.system}`, message: `${done.create} new, ${done.update} changed, ${done.unchanged} unchanged${done.removed ? `, ${done.removed} removed` : ''}`, link: '/integration' });
    }
    return done;
  }

  // ─────────────────────────────────────────────────────────── plan

  /** Every record against what is stored: create, update or unchanged, and the references that are not known. */
  private async plan(factoryId: string, kind: MasterKind, records: MasterRecord[], recordNo: number[], mode?: string): Promise<Plan> {
    const spec = KINDS[kind];
    const problems: Problem[] = [];
    const rows: Row[] = [];
    const db = this.prisma;
    const keys = records.map((r) => String(r[spec.key]));
    // Record number (or Excel row) of each clean record, for problems found against the database.
    const numbers = new Map<MasterRecord, number>(records.map((r, i) => [r, recordNo[i]]));
    const unknown = (r: MasterRecord, field: string, value: unknown) => problems.push({ record: numbers.get(r)!, field, code: 'UNKNOWN', value: String(value) });
    const lookup = async <T extends { id: string }>(field: string, find: (codes: string[]) => Promise<Array<T & { code: string }>>) => {
      const codes = [...new Set(records.map((r) => r[field]).filter((v): v is string => typeof v === 'string'))];
      const found = codes.length ? await find(codes) : [];
      return new Map(found.map((x) => [x.code, x]));
    };
    const add = (r: MasterRecord, old: Record<string, unknown> | null | undefined, data: Record<string, unknown>, extra: Partial<Row> = {}) =>
      rows.push({ n: numbers.get(r)!, key: keyOf(spec, r), action: !old ? 'create' : changed(old, data) ? 'update' : 'unchanged', id: old?.id as string | undefined, data, ...extra });

    switch (kind) {
      case 'item-classes': {
        const have = new Map((await db.itemClass.findMany({ where: { factoryId, code: { in: keys } } })).map((x) => [x.code, x]));
        for (const r of records) add(r, have.get(String(r.code)), pick(r, { code: 'code', name: 'name', nameAr: 'nameAr', tracking: 'tracking', criticality: 'criticality', iqcRequired: 'iqcRequired', scanToVerify: 'scanToVerify' }));
        break;
      }
      case 'items': {
        const have = new Map((await db.item.findMany({ where: { factoryId, itemNo: { in: keys } } })).map((x) => [x.itemNo, x]));
        const uoms = await lookup('uom', (c) => db.uom.findMany({ where: { code: { in: c } }, select: { id: true, code: true } }));
        const classes = await lookup('itemClass', (c) => db.itemClass.findMany({ where: { factoryId, code: { in: c } }, select: { id: true, code: true, tracking: true, criticality: true } }));
        const makers = await lookup('manufacturer', (c) => db.manufacturer.findMany({ where: { code: { in: c } }, select: { id: true, code: true } }));
        for (const r of records) {
          const uom = uoms.get(String(r.uom));
          const cls = r.itemClass !== undefined ? classes.get(String(r.itemClass)) : undefined;
          const mk = r.manufacturer !== undefined ? makers.get(String(r.manufacturer)) : undefined;
          if (!uom) unknown(r, 'uom', r.uom);
          if (r.itemClass !== undefined && !cls) unknown(r, 'itemClass', r.itemClass);
          if (r.manufacturer !== undefined && !mk) unknown(r, 'manufacturer', r.manufacturer);
          const old = have.get(String(r.itemNo));
          const data = pick(r, { itemNo: 'itemNo', description: 'description', descriptionAr: 'descriptionAr', mpn: 'mpn', tracking: 'tracking', criticality: 'criticality', ratingA: 'ratingA', ratingV: 'ratingV', erpId: 'oracleId', isActive: 'isActive' });
          if (uom) data.uomId = uom.id;
          if (cls) data.itemClassId = cls.id;
          if (mk) data.manufacturerId = mk.id;
          // A new item follows its class's tracking and criticality unless the ERP says otherwise.
          if (!old && cls) { data.tracking ??= cls.tracking; data.criticality ??= cls.criticality; }
          add(r, old, data);
        }
        break;
      }
      case 'customers': {
        const have = new Map((await db.customer.findMany({ where: { factoryId, code: { in: keys } } })).map((x) => [x.code, x]));
        for (const r of records) add(r, have.get(String(r.code)), pick(r, { code: 'code', name: 'name', nameAr: 'nameAr', country: 'country', erpId: 'oracleId' }));
        break;
      }
      case 'projects': {
        const have = new Map((await db.project.findMany({ where: { factoryId, code: { in: keys } } })).map((x) => [x.code, x]));
        const customers = await lookup('customer', (c) => db.customer.findMany({ where: { factoryId, code: { in: c } }, select: { id: true, code: true } }));
        for (const r of records) {
          const cu = customers.get(String(r.customer));
          if (!cu) unknown(r, 'customer', r.customer);
          const data = pick(r, { code: 'code', name: 'name', nameAr: 'nameAr', endUser: 'endUser', consultant: 'consultant', siteLocation: 'siteLocation', status: 'status', erpId: 'oracleId' });
          if (cu) data.customerId = cu.id;
          add(r, have.get(String(r.code)), data);
        }
        break;
      }
      case 'skills': {
        const have = new Map((await db.skill.findMany({ where: { factoryId, code: { in: keys } } })).map((x) => [x.code, x]));
        for (const r of records) add(r, have.get(String(r.code)), pick(r, { code: 'code', name: 'name', nameAr: 'nameAr', maxLevel: 'maxLevel', requiresCertificate: 'requiresCertificate', validityMonths: 'validityMonths' }));
        break;
      }
      case 'employees': {
        const have = new Map((await db.employee.findMany({ where: { factoryId, employeeNo: { in: keys } }, include: { employeeSkills: { include: { skill: { select: { code: true } } } } } })).map((x) => [x.employeeNo, x]));
        const centres = await lookup('costCenter', (c) => db.costCenter.findMany({ where: { factoryId, code: { in: c } }, select: { id: true, code: true } }));
        const supNos = [...new Set(records.map((r) => r.supervisor).filter((v): v is string => typeof v === 'string'))];
        const sups = new Set([...(supNos.length ? await db.employee.findMany({ where: { factoryId, employeeNo: { in: supNos } }, select: { employeeNo: true } }) : []).map((e) => e.employeeNo), ...keys]);
        const skillCodes = [...new Set(records.flatMap((r) => ((r.skills as SkillHeld[] | undefined) ?? []).map((s) => s.skill)))];
        const skills = new Map((skillCodes.length ? await db.skill.findMany({ where: { factoryId, code: { in: skillCodes } }, select: { code: true, maxLevel: true } }) : []).map((s) => [s.code, s]));
        for (const r of records) {
          const cc = r.costCenter !== undefined ? centres.get(String(r.costCenter)) : undefined;
          if (r.costCenter !== undefined && !cc) unknown(r, 'costCenter', r.costCenter);
          if (r.supervisor !== undefined && !sups.has(String(r.supervisor))) unknown(r, 'supervisor', r.supervisor);
          const held = r.skills as SkillHeld[] | undefined;
          for (const s of held ?? []) {
            const sk = skills.get(s.skill);
            if (!sk) unknown(r, 'skills', s.skill);
            else if (s.level > sk.maxLevel) problems.push({ record: numbers.get(r)!, field: 'skills', code: 'LEVEL_TOO_HIGH', value: `${s.skill}:${s.level}` });
          }
          const old = have.get(String(r.employeeNo));
          const data = pick(r, { employeeNo: 'employeeNo', name: 'name', nameAr: 'nameAr', badgeNo: 'badgeNo', jobTitle: 'jobTitle', department: 'department', employmentType: 'employmentType', hiredAt: 'hiredAt', isActive: 'isActive' });
          if (cc) data.costCenterId = cc.id;
          let action: Row['action'] = !old ? 'create' : changed(old as unknown as Record<string, unknown>, data) ? 'update' : 'unchanged';
          if (old && r.supervisor !== undefined && action === 'unchanged') {
            const cur = old.supervisorId ? await db.employee.findUnique({ where: { id: old.supervisorId }, select: { employeeNo: true } }) : null;
            if (cur?.employeeNo !== r.supervisor) action = 'update';
          }
          if (old && held && action === 'unchanged') {
            const now = new Map(old.employeeSkills.map((s) => [s.skill.code, s.level]));
            if (now.size !== held.length || held.some((s) => now.get(s.skill) !== s.level)) action = 'update';
          }
          rows.push({ n: numbers.get(r)!, key: keyOf(spec, r), action, id: old?.id, data, skills: held, supervisor: r.supervisor as string | undefined });
        }
        break;
      }
      case 'stock': {
        const itemNos = [...new Set(keys)];
        const items = new Map((await db.item.findMany({ where: { factoryId, itemNo: { in: itemNos } }, select: { id: true, itemNo: true } })).map((i) => [i.itemNo, i.id]));
        const codes = [...new Set(records.map((r) => String(r.location)))];
        const locs = await db.inventoryLocation.findMany({ where: { factoryId, OR: [{ code: { in: codes } }, { oracleSubinventory: { in: codes } }] }, select: { id: true, code: true, oracleSubinventory: true } });
        const locId = (c: string) => (locs.find((l) => l.code === c) ?? locs.find((l) => l.oracleSubinventory === c))?.id ?? null;
        const have = await db.stockLevel.findMany({ where: { factoryId } });
        const byKey = new Map(have.map((s) => [`${s.itemId}|${s.locationCode}`, s]));
        const kept = new Set<string>();
        const skippedKeys: string[] = [];
        for (const r of records) {
          const itemId = items.get(String(r.itemNo));
          // Stock of items the MES has never heard of (office supplies, spares) is no concern of the floor.
          if (!itemId) { skippedKeys.push(keyOf(spec, r)); continue; }
          const k = `${itemId}|${r.location}`;
          kept.add(k);
          const data = { itemId, locationCode: String(r.location), locationId: locId(String(r.location)), quantity: r.quantity as number, ...(r.warehouse !== undefined ? { warehouse: r.warehouse } : {}) };
          add(r, byKey.get(k) as unknown as Record<string, unknown>, data);
        }
        const removeIds = mode === 'FULL' ? have.filter((s) => !kept.has(`${s.itemId}|${s.locationCode}`)).map((s) => s.id) : [];
        return { rows, problems, skippedKeys, removeIds };
      }
    }
    return { rows, problems, skippedKeys: [], removeIds: [] };
  }

  // ─────────────────────────────────────────────────────────── write

  private async write(tx: Prisma.TransactionClient, factoryId: string, kind: MasterKind, plan: Plan, ctx: { asOf: Date; system: IntegrationSystem; messageId: string }) {
    const upsert = async (delegate: { create: (a: { data: never }) => Promise<unknown>; update: (a: { where: { id: string }; data: never }) => Promise<unknown> }, extra: Record<string, unknown> = {}) => {
      for (const r of plan.rows) {
        if (r.action === 'create') await delegate.create({ data: { factoryId, ...r.data, ...extra } as never });
        else if (r.action === 'update') await delegate.update({ where: { id: r.id! }, data: { ...r.data, ...extra } as never });
      }
    };
    switch (kind) {
      case 'item-classes': return upsert(tx.itemClass as never);
      case 'items': return upsert(tx.item as never);
      case 'customers': return upsert(tx.customer as never);
      case 'projects': return upsert(tx.project as never);
      case 'skills': return upsert(tx.skill as never);
      case 'stock': {
        if (plan.removeIds.length) await tx.stockLevel.deleteMany({ where: { id: { in: plan.removeIds } } });
        // Every line of the snapshot is stamped with its time, changed or not: the warehouse sees how fresh the figure is.
        for (const r of plan.rows) {
          const data = { ...r.data, asOf: ctx.asOf, source: ctx.system, integrationMessageId: ctx.messageId };
          if (r.action === 'create') await tx.stockLevel.create({ data: { factoryId, ...data } as never });
          else await tx.stockLevel.update({ where: { id: r.id! }, data: data as never });
        }
        return;
      }
      case 'employees': {
        const ids = new Map<string, string>();
        for (const r of plan.rows) {
          if (r.action === 'create') ids.set(r.key, ((await tx.employee.create({ data: { factoryId, ...r.data } as never })) as { id: string }).id);
          else {
            if (r.action === 'update') await tx.employee.update({ where: { id: r.id! }, data: r.data as never });
            ids.set(r.key, r.id!);
          }
        }
        // Supervisors after everyone exists: a message may bring a team and its leader together.
        const supNos = [...new Set(plan.rows.map((r) => r.supervisor).filter((s): s is string => !!s))];
        const sups = new Map((await tx.employee.findMany({ where: { factoryId, employeeNo: { in: supNos } }, select: { id: true, employeeNo: true } })).map((e) => [e.employeeNo, e.id]));
        const skillCodes = [...new Set(plan.rows.flatMap((r) => (r.skills ?? []).map((s) => s.skill)))];
        const skills = new Map((skillCodes.length ? await tx.skill.findMany({ where: { factoryId, code: { in: skillCodes } }, select: { id: true, code: true } }) : []).map((s) => [s.code, s.id]));
        for (const r of plan.rows) {
          if (r.action === 'unchanged') continue;
          const id = ids.get(r.key)!;
          if (r.supervisor !== undefined) await tx.employee.update({ where: { id }, data: { supervisorId: sups.get(r.supervisor) ?? null } });
          if (!r.skills) continue;
          // HR's list is the whole list: a skill it no longer lists is withdrawn.
          const keep = r.skills.map((s) => skills.get(s.skill)!);
          await tx.employeeSkill.deleteMany({ where: { employeeId: id, skillId: { notIn: keep } } });
          for (const s of r.skills) {
            const skillId = skills.get(s.skill)!;
            const data = { level: s.level, certifiedAt: s.certifiedAt, validUntil: s.validUntil, certificateRef: s.certificateRef };
            await tx.employeeSkill.upsert({ where: { employeeId_skillId: { employeeId: id, skillId } }, create: { employeeId: id, skillId, ...data }, update: data });
          }
        }
        return;
      }
    }
  }

  // ─────────────────────────────────────────────────────────── read

  /** What the ERP last said about the stock of these items, for the warehouse confirmation (PP-05). */
  async stockFor(factoryId: string, itemIds: string[]) {
    if (!itemIds.length) return {};
    const levels = await this.prisma.stockLevel.findMany({ where: { factoryId, itemId: { in: itemIds } }, orderBy: [{ quantity: 'desc' }] });
    const out: Record<string, { total: number; asOf: Date; locations: Array<{ code: string; quantity: number; warehouse: string | null }> }> = {};
    for (const l of levels) {
      const o = (out[l.itemId] ??= { total: 0, asOf: l.asOf, locations: [] });
      o.total += Number(l.quantity);
      if (l.asOf < o.asOf) o.asOf = l.asOf;
      o.locations.push({ code: l.locationCode, quantity: Number(l.quantity), warehouse: l.warehouse });
    }
    return out;
  }
}
