import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { applyWriteRules } from './data.rules';
import {
  REGISTRY, HIDDEN_FIELDS, RESTRICTED_FIELDS, SERVER_FIELDS, WORKFLOW_ONLY,
  findModel, permissionResource, searchFields, slugOf, tenantWhere,
  type FieldMeta, type ModelMeta,
} from './registry';

export interface Actor {
  id: string;
  role: string;
  name?: string | null;
  factoryId: string | null;
  permissions?: string[];
}

const RESERVED = new Set(['page', 'pageSize', 'q', 'sort', 'include']);
const MAX_PAGE = 200;

/** The field that names a record on screen (a user is a name, not an email). */
const DISPLAY_OVERRIDE: Record<string, string> = { User: 'name', Employee: 'name' };
export const displayField = (m: ModelMeta) => DISPLAY_OVERRIDE[m.name] ?? m.label;

/** A second field shown under the label in pickers and tables. */
function secondaryField(m: ModelMeta): string | null {
  const names = new Set(m.fields.map((f) => f.name));
  const main = displayField(m);
  for (const c of ['name', 'description', 'title', 'tag', 'type', 'status']) {
    if (c !== main && names.has(c)) return c;
  }
  return null;
}

export type Delegate = {
  findMany: (a: unknown) => Promise<Record<string, unknown>[]>;
  findFirst: (a: unknown) => Promise<Record<string, unknown> | null>;
  count: (a: unknown) => Promise<number>;
  create: (a: unknown) => Promise<Record<string, unknown>>;
  update: (a: unknown) => Promise<Record<string, unknown>>;
  delete: (a: unknown) => Promise<Record<string, unknown>>;
  groupBy: (a: unknown) => Promise<Array<Record<string, unknown>>>;
};

@Injectable()
export class DataService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventEmitter2,
  ) {}

  // ───────────────────────────────────────────────────────────── metadata

  meta() {
    const models = Object.values(REGISTRY.models).map((m) => ({
      ...m,
      slug: slugOf(m),
      permission: permissionResource(m),
      readOnly: WORKFLOW_ONLY.has(m.name),
      display: displayField(m),
      secondary: secondaryField(m),
      fields: m.fields.filter((f) => !(HIDDEN_FIELDS[m.name] ?? []).includes(f.name)),
    }));
    return { domains: REGISTRY.domains, enums: REGISTRY.enums, models };
  }

  // ───────────────────────────────────────────────────────────── guards

  resolve(resource: string): ModelMeta {
    const m = findModel(resource);
    if (!m) throw new NotFoundException(`Unknown resource "${resource}"`);
    return m;
  }

  assertCan(user: Actor, m: ModelMeta, action: 'read' | 'write') {
    if (user.role === 'SUPER_ADMIN') return;
    const key = `${permissionResource(m)}:${action}`;
    if (!user.permissions?.includes(key)) throw new ForbiddenException(`Missing permission ${key}`);
  }

  delegate(m: ModelMeta): Delegate {
    return (this.prisma as unknown as Record<string, Delegate>)[m.delegate];
  }

  baseWhere(m: ModelMeta, user: Actor): Record<string, unknown> {
    const where: Record<string, unknown> = { ...tenantWhere(m, user.factoryId) };
    if (m.soft) where.deletedAt = null;
    return where;
  }

  /** Include the label of every single-valued reference so tables show names, not ids. */
  private refInclude(m: ModelMeta): Record<string, unknown> {
    const inc: Record<string, unknown> = {};
    for (const f of m.fields) {
      if (f.kind !== 'ref' || !f.ref || !f.relField) continue;
      const t = REGISTRY.models[f.ref];
      const select: Record<string, boolean> = { id: true };
      select[displayField(t)] = true;
      const sec = secondaryField(t);
      if (sec) select[sec] = true;
      // Arabic UI shows the Arabic name when the target has one.
      if ((sec === 'name' || displayField(t) === 'name') && t.fields.some((x) => x.name === 'nameAr')) select.nameAr = true;
      inc[f.relField] = { select };
    }
    return inc;
  }

  private strip(m: ModelMeta, user: Actor, row: Record<string, unknown> | null) {
    if (!row) return row;
    for (const h of HIDDEN_FIELDS[m.name] ?? []) delete row[h];
    for (const r of RESTRICTED_FIELDS[m.name] ?? []) {
      if (user.role !== 'SUPER_ADMIN' && !user.permissions?.includes(r.permission)) delete row[r.field];
    }
    return row;
  }

  // ───────────────────────────────────────────────────────────── reads

  async list(user: Actor, resource: string, query: Record<string, string>) {
    const m = this.resolve(resource);
    this.assertCan(user, m, 'read');

    const page = Math.max(1, parseInt(query.page ?? '1', 10) || 1);
    const pageSize = Math.min(MAX_PAGE, Math.max(1, parseInt(query.pageSize ?? '25', 10) || 25));
    const where = this.whereFor(m, user, query);
    const orderBy = this.orderBy(m, query.sort);
    const d = this.delegate(m);
    const [rows, total] = await Promise.all([
      d.findMany({ where, orderBy, skip: (page - 1) * pageSize, take: pageSize, include: this.refInclude(m) }),
      d.count({ where }),
    ]);
    return { rows: rows.map((r) => this.strip(m, user, r)), total, page, pageSize };
  }

  async get(user: Actor, resource: string, id: string) {
    const m = this.resolve(resource);
    this.assertCan(user, m, 'read');
    const counts: Record<string, boolean> = {};
    for (const b of m.back) if (!b.one) counts[b.name] = true;
    const include: Record<string, unknown> = { ...this.refInclude(m) };
    if (Object.keys(counts).length) include._count = { select: counts };
    const row = await this.delegate(m).findFirst({ where: { ...this.baseWhere(m, user), id }, include });
    if (!row) throw new NotFoundException(`${m.name} not found`);
    return this.strip(m, user, row);
  }

  async options(user: Actor, resource: string, q?: string, ids?: string) {
    const m = this.resolve(resource);
    this.assertCan(user, m, 'read');
    const label = displayField(m);
    const sec = secondaryField(m);
    const where: Record<string, unknown> = this.baseWhere(m, user);
    if (ids) where.id = { in: ids.split(',').filter(Boolean) };
    if (q?.trim()) {
      where.OR = searchFields(m).map((f) => ({ [f]: { contains: q.trim(), mode: 'insensitive' } }));
    }
    const select: Record<string, boolean> = { id: true, [label]: true };
    if (sec) select[sec] = true;
    const withAr = m.fields.some((x) => x.name === 'nameAr');
    const hasAr = sec === 'name' && withAr;
    // A record named by its name (a person) also carries its Arabic name for the Arabic interface.
    const labelAr = label === 'name' && withAr;
    if (hasAr || labelAr) select.nameAr = true;
    const rows = await this.delegate(m).findMany({ where, select, take: 50, orderBy: label === 'id' ? undefined : { [label]: 'asc' } });
    return rows.map((r) => ({
      id: r.id,
      label: String(r[label] ?? r.id),
      hint: sec && r[sec] != null ? String(r[sec]) : null,
      ...(hasAr ? { hintAr: r.nameAr != null ? String(r.nameAr) : null } : {}),
      ...(labelAr ? { labelAr: r.nameAr ? String(r.nameAr) : null } : {}),
    }));
  }

  /** Counts grouped by an enum or boolean field, for the status chips above a table. */
  async stats(user: Actor, resource: string, groupBy: string) {
    const m = this.resolve(resource);
    this.assertCan(user, m, 'read');
    const f = m.fields.find((x) => x.name === groupBy);
    if (!f || !(f.kind === 'enum' || f.type === 'Boolean')) throw new BadRequestException('groupBy must be an enum or boolean field');
    const rows = await this.delegate(m).groupBy({ by: [groupBy], where: this.baseWhere(m, user), _count: { _all: true } });
    return rows.map((r) => ({ value: r[groupBy], count: (r._count as { _all: number })._all }));
  }

  // ───────────────────────────────────────────────────────────── writes

  async create(user: Actor, resource: string, body: Record<string, unknown>) {
    const m = this.resolve(resource);
    this.assertCan(user, m, 'write');
    if (WORKFLOW_ONLY.has(m.name)) throw new ForbiddenException(`${m.name} records are written by their workflow, not edited by hand`);
    const data = await this.coerce(m, user, body, 'create');
    if (m.tenant) {
      if (!user.factoryId && !data.factoryId) throw new BadRequestException('Select a factory first');
      data.factoryId = user.factoryId ?? data.factoryId;
    }
    await applyWriteRules(this.prisma, m.name, user, data, null);
    const row = await this.write(() => this.delegate(m).create({ data, include: this.refInclude(m) }));
    await this.audit(user, m, 'CREATE', row.id as string, null, data);
    this.emit(m, user, 'created', row.id as string);
    return this.strip(m, user, row);
  }

  async update(user: Actor, resource: string, id: string, body: Record<string, unknown>) {
    const m = this.resolve(resource);
    this.assertCan(user, m, 'write');
    if (WORKFLOW_ONLY.has(m.name)) throw new ForbiddenException(`${m.name} records are written by their workflow, not edited by hand`);
    const before = await this.delegate(m).findFirst({ where: { ...this.baseWhere(m, user), id } });
    if (!before) throw new NotFoundException(`${m.name} not found`);
    const data = await this.coerce(m, user, body, 'update');
    await applyWriteRules(this.prisma, m.name, user, data, before);
    const row = await this.write(() => this.delegate(m).update({ where: { id }, data, include: this.refInclude(m) }));
    const old: Record<string, unknown> = {};
    for (const k of Object.keys(data)) old[k] = before[k];
    await this.audit(user, m, 'UPDATE', id, old, data);
    this.emit(m, user, 'updated', id);
    return this.strip(m, user, row);
  }

  async remove(user: Actor, resource: string, id: string) {
    const m = this.resolve(resource);
    this.assertCan(user, m, 'write');
    if (WORKFLOW_ONLY.has(m.name)) throw new ForbiddenException(`${m.name} records cannot be deleted`);
    const before = await this.delegate(m).findFirst({ where: { ...this.baseWhere(m, user), id } });
    if (!before) throw new NotFoundException(`${m.name} not found`);
    if (m.soft) await this.delegate(m).update({ where: { id }, data: { deletedAt: new Date() } });
    else await this.write(() => this.delegate(m).delete({ where: { id } }));
    await this.audit(user, m, 'DELETE', id, before, null);
    this.emit(m, user, 'deleted', id);
    return { id, deleted: true };
  }

  // ───────────────────────────────────────────────────────────── helpers

  /** Tenant scope, field filters and free-text search of a list query (also used by the Excel export). */
  whereFor(m: ModelMeta, user: Actor, query: Record<string, string>): Record<string, unknown> {
    const where = { ...this.baseWhere(m, user), ...this.filters(m, query) };
    if (query.q?.trim()) {
      const q = query.q.trim();
      const or: Record<string, unknown>[] = searchFields(m).map((f) => ({ [f]: { contains: q, mode: 'insensitive' } }));
      if (/^[0-9a-f-]{36}$/i.test(q)) or.push({ id: q });
      if (or.length) where.AND = [...((where.AND as unknown[]) ?? []), { OR: or }];
    }
    return where;
  }

  private async write<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError) {
        if (e.code === 'P2002') throw new BadRequestException(`Duplicate value for ${(e.meta?.target as string[] | undefined)?.join(', ') ?? 'a unique field'}`);
        if (e.code === 'P2003') throw new BadRequestException('This record is referenced by other records, or a referenced record does not exist');
        if (e.code === 'P2025') throw new NotFoundException('Record not found');
      }
      if (e instanceof Prisma.PrismaClientValidationError) throw new BadRequestException(e.message.split('\n').slice(-1)[0]);
      throw e;
    }
  }

  private filters(m: ModelMeta, query: Record<string, string>) {
    const where: Record<string, unknown> = {};
    for (const [rawKey, value] of Object.entries(query)) {
      if (RESERVED.has(rawKey) || value === undefined || value === '') continue;
      const [name, op] = rawKey.split('__');
      if (name === 'id') { where.id = op === 'in' ? { in: value.split(',') } : value; continue; }
      const f = m.fields.find((x) => x.name === name);
      if (!f) continue;
      if (op === 'null') { where[name] = value === 'true' ? null : { not: null }; continue; }
      if (op === 'in') { where[name] = { in: value.split(',').map((v) => this.scalar(f, v)) }; continue; }
      if (op === 'gte' || op === 'lte' || op === 'gt' || op === 'lt') {
        where[name] = { ...((where[name] as object) ?? {}), [op]: this.scalar(f, value) };
        continue;
      }
      if (op === 'contains') { where[name] = { contains: value, mode: 'insensitive' }; continue; }
      where[name] = this.scalar(f, value);
    }
    return where;
  }

  orderBy(m: ModelMeta, sort?: string) {
    if (sort) {
      const [field, dir] = sort.split(':');
      if (m.fields.some((f) => f.name === field) || field === 'createdAt' || field === 'updatedAt') {
        return { [field]: dir === 'asc' ? 'asc' : 'desc' };
      }
    }
    if (m.ts || m.created) return { createdAt: 'desc' };
    return { id: 'asc' };
  }

  private scalar(f: FieldMeta, v: unknown): unknown {
    if (v === null || v === undefined || v === '') return null;
    if (f.kind === 'enum') {
      const allowed = REGISTRY.enums[f.type] ?? [];
      if (!allowed.includes(String(v))) throw new BadRequestException(`${f.name}: "${String(v)}" is not one of ${allowed.join(', ')}`);
      return String(v);
    }
    switch (f.type) {
      case 'Int': {
        const n = typeof v === 'number' ? v : parseInt(String(v), 10);
        if (!Number.isFinite(n)) throw new BadRequestException(`${f.name} must be a whole number`);
        return Math.trunc(n);
      }
      case 'Float': {
        const n = typeof v === 'number' ? v : parseFloat(String(v));
        if (!Number.isFinite(n)) throw new BadRequestException(`${f.name} must be a number`);
        return n;
      }
      case 'Decimal': {
        const s = String(v);
        if (!/^-?\d+(\.\d+)?$/.test(s)) throw new BadRequestException(`${f.name} must be a number`);
        return s;
      }
      case 'Boolean':
        return v === true || v === 'true' || v === 1 || v === '1';
      case 'DateTime': {
        const d = new Date(String(v));
        if (Number.isNaN(d.getTime())) throw new BadRequestException(`${f.name} must be a date`);
        return d;
      }
      case 'Json':
        if (typeof v === 'string') {
          try { return JSON.parse(v); } catch { throw new BadRequestException(`${f.name} must be valid JSON`); }
        }
        return v;
      default:
        return String(v);
    }
  }

  /** Turns a client body into Prisma data: known fields only, typed, tenant-checked. */
  private async coerce(m: ModelMeta, user: Actor, body: Record<string, unknown>, mode: 'create' | 'update') {
    const data: Record<string, unknown> = {};
    const hidden = new Set(HIDDEN_FIELDS[m.name] ?? []);
    const errors: string[] = [];
    for (const f of m.fields) {
      if (SERVER_FIELDS.has(f.name) && !(f.name === 'factoryId' && !user.factoryId && m.name !== 'Factory')) continue;
      if (hidden.has(f.name)) continue;
      if (!(f.name in body)) {
        if (mode === 'create' && !f.optional && f.default == null && !f.list) errors.push(`${f.name} is required`);
        continue;
      }
      const v = body[f.name];
      if ((v === null || v === '') && !f.optional) {
        if (mode === 'update' || f.default == null) errors.push(`${f.name} is required`);
        continue;
      }
      data[f.name] = this.scalar(f, v);
    }
    if (errors.length) throw new BadRequestException(errors.join('; '));

    // A reference must point at a record of the same factory.
    for (const f of m.fields) {
      if (f.kind !== 'ref' || !f.ref || data[f.name] == null) continue;
      const t = REGISTRY.models[f.ref];
      const exists = await this.delegate(t).count({ where: { ...this.baseWhere(t, user), id: data[f.name] } });
      if (!exists) throw new BadRequestException(`${f.name}: ${t.name} ${String(data[f.name])} not found`);
    }
    return data;
  }

  private async audit(user: Actor, m: ModelMeta, action: string, entityId: string, oldValues: unknown, newValues: unknown) {
    await this.prisma.auditLog.create({
      data: {
        factoryId: user.factoryId,
        userId: user.id,
        action: `${m.name.toUpperCase()}_${action}`,
        module: m.domain,
        entityType: m.name,
        entityId,
        oldValues: (oldValues ?? undefined) as Prisma.InputJsonValue | undefined,
        newValues: (newValues ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    }).catch(() => undefined);
  }

  private emit(m: ModelMeta, user: Actor, action: string, id: string) {
    this.events.emit('data.changed', { model: m.name, slug: slugOf(m), action, id, factoryId: user.factoryId });
  }
}
