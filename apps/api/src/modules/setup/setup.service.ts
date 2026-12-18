import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import { createHash, timingSafeEqual } from 'crypto';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { syncRbacCatalog } from '../../common/rbac/catalog';
import { invalidatePermissionCache } from '../../common/rbac/permission-cache';
import { assertPassword, assertPin } from '../users/users.service';
import { MODULE_KEYS, PLANT_MODULES, moduleStates } from './plant-modules';
import { applyBase, applyLayout, applyProcess, type PackCounts } from './starter';

interface Actor { id: string; role: string; factoryId: string | null; permissions?: string[] }

/** Compares two secrets without telling, by the time it takes, how much of a guess was right. */
function sameText(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

export interface SetupInput {
  token?: string;
  company?: { name?: string; nameAr?: string; code?: string };
  plant?: {
    code?: string; name?: string; nameAr?: string; city?: string; cityAr?: string; address?: string;
    lat?: number | string | null; lng?: number | string | null; timezone?: string;
    shiftStart?: string; shiftEnd?: string; breakMinutes?: number | string; workDays?: string[] | string;
  };
  admin?: { name?: string; nameAr?: string; email?: string; password?: string; pin?: string; language?: string };
  packs?: { layout?: boolean; process?: boolean };
}

const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE = /^[A-Z0-9][A-Z0-9-]{1,11}$/;
/** Logins of the sample plant end with this; a real plant has none. */
const DEMO_DOMAIN = '@swg360.demo';

const can = (u: Actor, p: string) => u.role === 'SUPER_ADMIN' || !!u.permissions?.includes(p);

function num(v: unknown, lo: number, hi: number): number | null {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= lo && n <= hi ? n : NaN;
}

function workDays(v: unknown): string {
  const list = (Array.isArray(v) ? v : String(v ?? '').split(',')).map((d) => String(d).trim().toUpperCase()).filter(Boolean);
  const days = DAYS.filter((d) => list.includes(d));
  return (days.length ? days : ['SUN', 'MON', 'TUE', 'WED', 'THU']).join(',');
}

/**
 * The plant record keeps the same comma list as the shift pattern. The schedule
 * falls back to it when a plant has no shift pattern, and reads it as a list.
 */
const workWeek = (days: string) => days;

@Injectable()
export class SetupService implements OnModuleInit {
  private readonly logger = new Logger(SetupService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /**
   * One-off repair for plants that ran an earlier release: signed steps used to
   * leave the signature PIN in the audit trail. Runs in the background at start.
   */
  onModuleInit() {
    this.prisma
      .$executeRaw`UPDATE audit_logs SET "newValues" = jsonb_set("newValues"::jsonb, '{pin}', '"[redacted]"'::jsonb) WHERE jsonb_typeof("newValues"::jsonb) = 'object' AND "newValues"::jsonb ? 'pin' AND "newValues"::jsonb ->> 'pin' <> '[redacted]'`
      .then((n) => { if (n) this.logger.warn(`Removed a signature PIN from ${n} audit trail entries written by an earlier release`); })
      .catch((e) => this.logger.error(`Audit trail PIN clean-up did not run: ${(e as Error).message}`));
  }

  // ───────────────────────────────────────────────────────────── first run

  /** Public: what the landing page needs to know before anyone can sign in. */
  async status() {
    const [users, demoUsers, factories] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { email: { endsWith: DEMO_DOMAIN } } }),
      this.prisma.factory.count(),
    ]);
    return {
      needsSetup: users === 0,
      /** The sample plant is loaded: sign-in hints and simulation buttons make sense. */
      demo: demoUsers > 0,
      factories,
      tokenRequired: users === 0 && !!this.setupToken(),
      /** A mail server is configured, so "forgot password" can send its link. */
      emailReset: !!(this.config.get<string>('smtp.host') ?? '').trim(),
    };
  }

  private setupToken(): string {
    return (this.config.get<string>('SETUP_TOKEN') ?? '').trim();
  }

  /**
   * First-run setup: the company, the plant, its first administrator and the
   * starter content, in one transaction. Open only while the database has no
   * user at all; after that it answers 409 for ever.
   */
  async run(input: SetupInput) {
    // Closed first: once anybody can sign in, setup answers the same thing whatever is sent,
    // so it can neither be replayed nor used to try setup codes.
    if (await this.prisma.user.count()) throw new ConflictException('Setup has already been completed. Sign in instead');
    const token = this.setupToken();
    if (token && !sameText((input?.token ?? '').trim(), token)) throw new ForbiddenException('The setup code is not correct');

    const errors: string[] = [];
    const company = input?.company ?? {};
    const plant = input?.plant ?? {};
    const admin = input?.admin ?? {};

    const companyName = (company.name ?? '').trim();
    if (companyName.length < 2) errors.push('Company name is required');
    const plantName = (plant.name ?? '').trim();
    if (plantName.length < 2) errors.push('Plant name is required');
    const plantCode = (plant.code ?? '').trim().toUpperCase();
    if (!CODE.test(plantCode)) errors.push('Plant code must be 2 to 12 letters or digits');
    const companyCode = ((company.code ?? '').trim().toUpperCase() || plantCode).replace(/[^A-Z0-9-]/g, '').slice(0, 12);
    const lat = num(plant.lat, -90, 90);
    const lng = num(plant.lng, -180, 180);
    if (Number.isNaN(lat) || Number.isNaN(lng)) errors.push('Latitude and longitude must be valid coordinates');
    const timezone = (plant.timezone ?? 'Asia/Riyadh').trim();
    try { new Intl.DateTimeFormat('en-GB', { timeZone: timezone }); } catch { errors.push('Time zone is not valid'); }
    const start = (plant.shiftStart ?? '07:00').trim();
    const end = (plant.shiftEnd ?? '17:00').trim();
    if (!HHMM.test(start) || !HHMM.test(end)) errors.push('Shift times must be written as HH:mm');
    else if (start >= end) errors.push('The shift must end after it starts');
    const breakMinutes = num(plant.breakMinutes ?? 60, 0, 240);
    if (breakMinutes == null || Number.isNaN(breakMinutes)) errors.push('Break must be between 0 and 240 minutes');
    const days = workDays(plant.workDays);

    const adminName = (admin.name ?? '').trim();
    if (adminName.length < 2) errors.push('Administrator name is required');
    const email = (admin.email ?? '').trim().toLowerCase();
    if (!EMAIL.test(email)) errors.push('Enter a valid email address');
    if (errors.length) throw new BadRequestException({ message: 'Check the setup details', problems: errors });
    assertPassword(admin.password);
    if (admin.pin != null && admin.pin !== '') assertPin(admin.pin);

    const passwordHash = await bcrypt.hash(admin.password, 12);
    const pinHash = admin.pin ? await bcrypt.hash(admin.pin, 10) : null;
    const hours = { start, end, breakMinutes: Math.round(breakMinutes as number), workDays: days };
    const packs = { layout: input?.packs?.layout !== false, process: input?.packs?.process !== false };

    const result = await this.prisma.$transaction(async (db) => {
      // Two people pressing "Create" at once: the second waits here, then finds a user.
      await db.$executeRaw`SELECT pg_advisory_xact_lock(360360)`;
      if (await db.user.count()) throw new ConflictException('Setup has already been completed. Sign in instead');
      if (await db.factory.findUnique({ where: { code: plantCode } })) throw new ConflictException(`Plant code ${plantCode} is already used`);

      const enterprise = (await db.enterprise.findFirst({ where: { code: companyCode } }))
        ?? await db.enterprise.create({ data: { code: companyCode, name: companyName, nameAr: company.nameAr?.trim() || null, timezone, language: admin.language === 'ar' ? 'ar' : 'en' } });
      const factory = await db.factory.create({
        data: {
          enterpriseId: enterprise.id, code: plantCode, name: plantName, nameAr: plant.nameAr?.trim() || null,
          city: plant.city?.trim() || null, cityAr: plant.cityAr?.trim() || null, address: plant.address?.trim() || null,
          lat: lat as number | null, lng: lng as number | null, timezone, workWeek: workWeek(days),
        },
      });
      const user = await db.user.create({
        data: {
          enterpriseId: enterprise.id, factoryId: null, email, name: adminName, nameAr: admin.nameAr?.trim() || null,
          role: 'SUPER_ADMIN', jobTitle: 'System administrator', passwordHash, pinHash, language: admin.language === 'ar' ? 'ar' : 'en', timezone,
        },
      });

      const ctx = { db, factoryId: factory.id, adminId: user.id, hours };
      const created: PackCounts = { ...(await applyBase(ctx)) };
      if (packs.layout) Object.assign(created, await applyLayout(ctx));
      if (packs.process) Object.assign(created, await applyProcess(ctx));

      await db.auditLog.create({
        data: {
          factoryId: factory.id, userId: user.id, action: 'PLANT_SETUP', module: 'setup', entityType: 'Factory', entityId: factory.id,
          newValues: { company: companyName, plant: plantName, code: plantCode, administrator: email, packs, created } as Prisma.InputJsonValue,
        },
      });
      return { factory: { id: factory.id, code: factory.code, name: factory.name, nameAr: factory.nameAr }, admin: { email: user.email, name: user.name }, created };
    }, { timeout: 60_000, maxWait: 15_000 });

    // The catalogue is applied at start; make sure it is there for the very first sign-in.
    await syncRbacCatalog(this.prisma);
    invalidatePermissionCache();
    this.logger.log(`Plant ${result.factory.code} set up by ${result.admin.email}`);
    return result;
  }

  // ───────────────────────────────────────────────────────────── plant settings

  private async factory(user: Actor) {
    if (!user.factoryId) throw new BadRequestException('Select a factory to work in');
    const f = await this.prisma.factory.findUnique({ where: { id: user.factoryId }, include: { enterprise: { select: { id: true, code: true, name: true, nameAr: true } } } });
    if (!f) throw new NotFoundException('Plant not found');
    return f;
  }

  /** The plant's profile, its working hours and which modules are on. Any signed-in user may read it: the menus need it. */
  async settings(user: Actor) {
    const f = await this.factory(user);
    const [day, demoUsers] = await Promise.all([
      this.prisma.shiftPattern.findFirst({ where: { factoryId: f.id, code: 'DAY' } }),
      this.prisma.user.count({ where: { email: { endsWith: DEMO_DOMAIN } } }),
    ]);
    const states = moduleStates(f.settings);
    return {
      plant: {
        id: f.id, code: f.code, name: f.name, nameAr: f.nameAr, city: f.city, cityAr: f.cityAr, district: f.district, address: f.address,
        country: f.country, lat: f.lat, lng: f.lng, timezone: f.timezone, workWeek: f.workWeek, areaM2: f.areaM2, color: f.color,
      },
      company: f.enterprise,
      hours: day ? { start: day.startTime, end: day.endTime, breakMinutes: day.breakMinutes, workDays: (day.workDays ?? '').split(',').filter(Boolean) } : null,
      modules: PLANT_MODULES.map((m) => ({ ...m, enabled: states[m.key] })),
      demo: demoUsers > 0,
      canEdit: can(user, 'admin:write'),
    };
  }

  async updateSettings(user: Actor, body: { plant?: Record<string, unknown>; hours?: Record<string, unknown>; modules?: Record<string, unknown> }) {
    if (!can(user, 'admin:write')) throw new ForbiddenException('Missing permission admin:write');
    const f = await this.factory(user);
    const data: Prisma.FactoryUpdateInput = {};
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};

    if (body?.plant) {
      const p = body.plant;
      const text = (k: 'name' | 'nameAr' | 'city' | 'cityAr' | 'district' | 'address' | 'country' | 'color', required = false) => {
        if (p[k] === undefined) return;
        const v = p[k] == null ? '' : String(p[k]).trim();
        if (required && v.length < 2) throw new BadRequestException(`${k} is required`);
        (data as Record<string, unknown>)[k] = v || (required ? undefined : null);
      };
      text('name', true); text('nameAr'); text('city'); text('cityAr'); text('district'); text('address'); text('color');
      if (p.country !== undefined && String(p.country).trim()) data.country = String(p.country).trim().toUpperCase().slice(0, 2);
      for (const [k, lo, hi] of [['lat', -90, 90], ['lng', -180, 180]] as const) {
        if (p[k] === undefined) continue;
        const v = num(p[k], lo, hi);
        if (Number.isNaN(v)) throw new BadRequestException('Latitude and longitude must be valid coordinates');
        data[k] = v;
      }
      if (p.areaM2 !== undefined) {
        const v = num(p.areaM2, 0, 10_000_000);
        if (Number.isNaN(v)) throw new BadRequestException('Area must be a number of square metres');
        data.areaM2 = v == null ? null : Math.round(v);
      }
      if (p.timezone !== undefined) {
        const tz = String(p.timezone).trim();
        try { new Intl.DateTimeFormat('en-GB', { timeZone: tz }); } catch { throw new BadRequestException('Time zone is not valid'); }
        data.timezone = tz;
      }
      for (const k of Object.keys(data)) { before[k] = (f as Record<string, unknown>)[k]; after[k] = (data as Record<string, unknown>)[k]; }
    }

    if (body?.modules) {
      const settings = { ...((f.settings ?? {}) as Record<string, unknown>) };
      const modules = { ...((settings.modules ?? {}) as Record<string, boolean>) };
      for (const [k, v] of Object.entries(body.modules)) {
        if (!MODULE_KEYS.has(k)) throw new BadRequestException(`Unknown module ${k}`);
        modules[k] = v !== false && v !== 'false';
      }
      before.modules = moduleStates(f.settings);
      settings.modules = modules;
      data.settings = settings as Prisma.InputJsonValue;
      after.modules = moduleStates(settings);
    }

    if (body?.hours) {
      const h = body.hours;
      const start = String(h.start ?? '').trim();
      const end = String(h.end ?? '').trim();
      if (!HHMM.test(start) || !HHMM.test(end)) throw new BadRequestException('Shift times must be written as HH:mm');
      if (start >= end) throw new BadRequestException('The shift must end after it starts');
      const brk = num(h.breakMinutes ?? 60, 0, 240);
      if (brk == null || Number.isNaN(brk)) throw new BadRequestException('Break must be between 0 and 240 minutes');
      const days = workDays(h.workDays);
      const cur = await this.prisma.shiftPattern.findFirst({ where: { factoryId: f.id, code: 'DAY' } });
      before.hours = cur ? { start: cur.startTime, end: cur.endTime, breakMinutes: cur.breakMinutes, workDays: cur.workDays } : null;
      const row = { startTime: start, endTime: end, breakMinutes: Math.round(brk), workDays: days, isActive: true };
      if (cur) await this.prisma.shiftPattern.update({ where: { id: cur.id }, data: row });
      else await this.prisma.shiftPattern.create({ data: { factoryId: f.id, code: 'DAY', name: 'Day shift', ...row } });
      data.workWeek = workWeek(days);
      after.hours = { start, end, breakMinutes: Math.round(brk), workDays: days };
    }

    if (Object.keys(data).length) await this.prisma.factory.update({ where: { id: f.id }, data });
    if (Object.keys(after).length) {
      await this.prisma.auditLog.create({
        data: { factoryId: f.id, userId: user.id, action: 'PLANT_SETTINGS_UPDATE', module: 'setup', entityType: 'Factory', entityId: f.id, oldValues: before as Prisma.InputJsonValue, newValues: after as Prisma.InputJsonValue },
      }).catch(() => undefined);
    }
    return this.settings(user);
  }

  /** Load a starter pack into a plant that is already running. Existing codes are left as they are. */
  async loadLibrary(user: Actor, body: { packs?: string[] }) {
    if (!can(user, 'admin:write')) throw new ForbiddenException('Missing permission admin:write');
    const f = await this.factory(user);
    const packs = (body?.packs ?? []).filter((p) => ['base', 'layout', 'process'].includes(p));
    if (!packs.length) throw new BadRequestException('Choose what to load: base, layout or process');
    const created = await this.prisma.$transaction(async (db) => {
      const ctx = { db, factoryId: f.id, adminId: user.id };
      const out: PackCounts = {};
      if (packs.includes('base')) Object.assign(out, await applyBase(ctx));
      if (packs.includes('layout')) Object.assign(out, await applyLayout(ctx));
      if (packs.includes('process')) Object.assign(out, await applyProcess(ctx));
      return out;
    }, { timeout: 60_000, maxWait: 15_000 });
    await this.prisma.auditLog.create({
      data: { factoryId: f.id, userId: user.id, action: 'PLANT_LIBRARY_LOAD', module: 'setup', entityType: 'Factory', entityId: f.id, newValues: { packs, created } as Prisma.InputJsonValue },
    }).catch(() => undefined);
    return { packs, created, total: Object.values(created).reduce((a, b) => a + b, 0) };
  }

  // ───────────────────────────────────────────────────────────── readiness

  /**
   * Is the plant ready to run a real order? Each line is a fact counted from
   * the plant's own records, with the screen that fixes it.
   */
  async readiness(user: Actor) {
    if (!can(user, 'admin:read')) throw new ForbiddenException('Missing permission admin:read');
    const f = await this.factory(user);
    const F = f.id;
    const p = this.prisma;
    const live = { deletedAt: null, isActive: true } as const;

    const [
      areas, stations, dayShift, employees, teams, skills,
      planners, quality, supervisors, operators, signersWithoutPin,
      families, familiesNoRouting, routings, routingOps, checkpoints, itps, testPlans,
      waitCodes, andonCodes, defectCodes, customers, projects, items, tools, toolsOverdue, kpis, locations,
    ] = await Promise.all([
      p.area.count({ where: { factoryId: F, isActive: true } }),
      p.station.findMany({ where: { factoryId: F, isActive: true }, select: { type: true, area: { select: { type: true } } } }),
      p.shiftPattern.findFirst({ where: { factoryId: F, code: 'DAY', isActive: true } }),
      p.employee.count({ where: { factoryId: F, isActive: true } }),
      p.team.count({ where: { factoryId: F, isActive: true } }),
      p.skill.count({ where: { factoryId: F } }),
      p.user.count({ where: { factoryId: F, ...live, role: { in: ['PLANNER', 'MASTER_PLANNER', 'PRODUCTION_MANAGER'] } } }),
      p.user.count({ where: { factoryId: F, ...live, role: { in: ['QUALITY_MANAGER', 'QUALITY_SUPERVISOR', 'QUALITY_ENGINEER', 'QC_INSPECTOR'] } } }),
      p.user.count({ where: { factoryId: F, ...live, role: { in: ['PRODUCTION_SUPERVISOR', 'DEPARTMENT_LEADER', 'PRODUCTION_MANAGER'] } } }),
      p.user.count({ where: { factoryId: F, ...live, role: 'OPERATOR' } }),
      p.user.count({ where: { factoryId: F, ...live, pinHash: null, role: { in: ['QUALITY_MANAGER', 'QUALITY_SUPERVISOR', 'QUALITY_ENGINEER', 'QC_INSPECTOR', 'PRODUCTION_MANAGER', 'PRODUCTION_SUPERVISOR', 'DEPARTMENT_LEADER', 'TEST_ENGINEER', 'HSE_OFFICER', 'PLANT_MANAGER', 'FACTORY_ADMIN'] } } }),
      p.productFamily.count({ where: { factoryId: F, isActive: true } }),
      p.productFamily.findMany({ where: { factoryId: F, isActive: true, defaultRoutingId: null }, select: { code: true } }),
      p.routingTemplate.findMany({ where: { factoryId: F, status: { in: ['AFC', 'APPROVED'] } }, select: { id: true, code: true, _count: { select: { routingOperations: true } } } }),
      p.routingOperation.findMany({ where: { routing: { factoryId: F, status: { in: ['AFC', 'APPROVED'] } } }, select: { opNo: true, areaType: true, stationType: true, routing: { select: { code: true } } } }),
      p.checkpointDefinition.count({ where: { factoryId: F } }),
      p.itp.count({ where: { factoryId: F, status: { in: ['AFC', 'APPROVED'] } } }),
      p.testPlan.count({ where: { factoryId: F, status: { in: ['AFC', 'APPROVED'] } } }),
      p.reasonCode.count({ where: { factoryId: F, kind: 'WAITING', isActive: true } }),
      p.reasonCode.count({ where: { factoryId: F, kind: 'ANDON', isActive: true } }),
      p.defectCode.count({ where: { factoryId: F } }),
      p.customer.count({ where: { factoryId: F } }),
      p.project.count({ where: { factoryId: F, status: { in: ['ACTIVE', 'TENDER'] } } }),
      p.item.count({ where: { factoryId: F } }),
      p.tool.count({ where: { factoryId: F, isActive: true } }),
      p.tool.count({ where: { factoryId: F, isActive: true, calibrationStatus: 'OVERDUE' } }),
      p.kpiDefinition.count({ where: { factoryId: F, isActive: true } }),
      p.inventoryLocation.count({ where: { factoryId: F, isActive: true } }),
    ]);

    // A routing step needs a workstation of its kind in a bay of its kind, or nobody can be given the work.
    const have = new Set(stations.map((s) => `${s.area.type}|${s.type}`));
    const orphan = routingOps.filter((o) => o.stationType && !have.has(`${o.areaType}|${o.stationType}`));
    const orphanRoutings = [...new Set(orphan.map((o) => o.routing.code))];
    const emptyRoutings = routings.filter((r) => !r._count.routingOperations).map((r) => r.code);

    type Level = 'required' | 'recommended';
    type Vars = Record<string, string | number>;
    /** A line of the answer: `detail` is ready to read, `detailKey` + `detailVars` let the screen say it in Arabic. */
    const say = (text: string, vars: Vars = {}) => ({ text, vars });
    const item = (key: string, group: string, level: Level, title: string, ok: boolean, d: { text: string; vars: Vars }, href: string, count?: number) => ({
      key, group, level, title, ok,
      detail: d.text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(d.vars[k] ?? '')),
      detailKey: d.text, detailVars: d.vars, href, count: count ?? null,
    });

    const checks = [
      item('areas', 'plant', 'required', 'Bays and zones', areas > 0, areas ? say('{{n}} bays', { n: areas }) : say('No bay yet. Add the bays of the plant'), '/admin/plant?tab=bays', areas),
      item('stations', 'plant', 'required', 'Workstations', stations.length > 0, stations.length ? say('{{n}} workstations', { n: stations.length }) : say('No workstation yet. Operators work at workstations'), '/admin/plant?tab=stations', stations.length),
      item('hours', 'plant', 'required', 'Working hours', !!dayShift, dayShift ? say('{{start}} to {{end}}', { start: dayShift.startTime, end: dayShift.endTime }) : say('No day shift. The schedule plans against it'), '/admin/plant'),
      item('locations', 'plant', 'recommended', 'Stock locations', locations > 0, locations ? say('{{n}} locations', { n: locations }) : say('No stock location yet'), '/admin/plant?tab=locations', locations),

      item('employees', 'people', 'required', 'Employees', employees > 0, employees ? say('{{n}} employees', { n: employees }) : say('No employee yet. Work is booked to employees'), '/admin/people', employees),
      item('teams', 'people', 'recommended', 'Teams', teams > 0, teams ? say('{{n}} teams', { n: teams }) : say('No team yet'), '/admin/people?tab=teams', teams),
      item('planner', 'people', 'required', 'A planner can sign in', planners > 0, planners ? say('{{n}} planning sign-ins', { n: planners }) : say('No planner, master planner or production manager sign-in'), '/admin/users', planners),
      item('quality', 'people', 'required', 'Quality can sign in', quality > 0, quality ? say('{{n}} quality sign-ins', { n: quality }) : say('No quality sign-in. Inspections and NCRs need one'), '/admin/users', quality),
      item('supervisor', 'people', 'required', 'A supervisor can sign in', supervisors > 0, supervisors ? say('{{n}} supervising sign-ins', { n: supervisors }) : say('No supervisor or department leader sign-in'), '/admin/users', supervisors),
      item('operators', 'people', 'required', 'Operators can sign in', operators > 0, operators ? say('{{n}} operator sign-ins', { n: operators }) : say('No operator sign-in for the tablets'), '/admin/users', operators),
      item('pins', 'people', 'recommended', 'Signature PINs', signersWithoutPin === 0, signersWithoutPin ? say('{{n}} people who sign have no signature PIN', { n: signersWithoutPin }) : say('Everyone who signs has a PIN'), '/admin/users', signersWithoutPin),

      item('families', 'process', 'required', 'Product families', families > 0, families ? say('{{n}} families', { n: families }) : say('No product family. An order is for a family'), '/admin/process', families),
      item('familyRouting', 'process', 'required', 'Every family has a routing', families > 0 && familiesNoRouting.length === 0,
        familiesNoRouting.length ? say('No default routing: {{list}}', { list: familiesNoRouting.map((x) => x.code).join(', ') }) : families ? say('Each family has its default routing') : say('No product family yet'), '/admin/process', familiesNoRouting.length),
      item('routings', 'process', 'required', 'Approved routings with steps', routings.length > 0 && emptyRoutings.length === 0,
        !routings.length ? say('No approved routing') : emptyRoutings.length ? say('No steps: {{list}}', { list: emptyRoutings.join(', ') }) : say('{{n}} approved routings', { n: routings.length }), '/admin/process?tab=routings', routings.length),
      item('routingStations', 'process', 'required', 'Every routing step has a workstation', routingOps.length > 0 && orphan.length === 0,
        orphan.length ? say('{{n}} steps have no matching workstation ({{list}})', { n: orphan.length, list: orphanRoutings.join(', ') }) : routingOps.length ? say('Each step can be worked at a station') : say('No routing steps yet'), '/admin/plant?tab=stations', orphan.length),
      item('skills', 'process', 'recommended', 'Skills', skills > 0, skills ? say('{{n}} skills', { n: skills }) : say('No skill defined'), '/admin/people?tab=skills', skills),
      item('tools', 'process', 'recommended', 'Calibrated tools', tools > 0 && toolsOverdue === 0,
        !tools ? say('No tool registered') : toolsOverdue ? say('{{n}} tools are overdue for calibration', { n: toolsOverdue }) : say('{{n}} tools, none overdue', { n: tools }), '/admin/process?tab=tools', tools),

      item('checkpoints', 'quality', 'required', 'Checkpoints', checkpoints > 0, checkpoints ? say('{{n}} checkpoints', { n: checkpoints }) : say('No checkpoint. Quality checks are built from them'), '/admin/quality', checkpoints),
      item('itp', 'quality', 'recommended', 'Approved inspection and test plan', itps > 0, itps ? say('{{n}} approved plans', { n: itps }) : say('No approved inspection and test plan'), '/admin/quality?tab=itps', itps),
      item('testPlan', 'quality', 'required', 'Approved test plan', testPlans > 0, testPlans ? say('{{n}} approved test plans', { n: testPlans }) : say('No approved test plan. The test bay needs one'), '/admin/quality?tab=tests', testPlans),
      item('defects', 'quality', 'recommended', 'Defect codes', defectCodes > 0, defectCodes ? say('{{n}} defect codes', { n: defectCodes }) : say('No defect code for NCRs'), '/admin/quality?tab=defects', defectCodes),
      item('reasons', 'quality', 'required', 'Waiting and andon reasons', waitCodes > 0 && andonCodes > 0,
        waitCodes && andonCodes ? say('{{waiting}} waiting reasons, {{andon}} andon reasons', { waiting: waitCodes, andon: andonCodes }) : say('Operators need reasons to pause and to call for help'), '/admin/process?tab=reasons', waitCodes + andonCodes),

      item('customers', 'business', 'required', 'Customers', customers > 0, customers ? say('{{n}} customers', { n: customers }) : say('No customer yet. An order belongs to a customer project'), '/admin/business', customers),
      item('projects', 'business', 'required', 'Open projects', projects > 0, projects ? say('{{n}} open projects', { n: projects }) : say('No open project yet'), '/admin/business?tab=projects', projects),
      item('items', 'business', 'recommended', 'Items and materials', items > 0, items ? say('{{n}} items', { n: items }) : say('No item yet. Bills of material and stock need items'), '/admin/business?tab=items', items),
      item('kpis', 'business', 'recommended', 'KPI catalogue', kpis > 0, kpis ? say('{{n}} KPIs', { n: kpis }) : say('No KPI defined'), '/kpis', kpis),
    ];

    const required = checks.filter((c) => c.level === 'required');
    const done = required.filter((c) => c.ok).length;
    return {
      plant: { code: f.code, name: f.name, nameAr: f.nameAr },
      ready: done === required.length,
      required: { done, total: required.length },
      recommended: { done: checks.filter((c) => c.level === 'recommended' && c.ok).length, total: checks.length - required.length },
      checks,
    };
  }
}
