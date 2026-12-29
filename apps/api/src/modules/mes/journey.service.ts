import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { HoldType, Prisma } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { named, type Said, type SaidKey, say } from '../../common/say';
import { type Actor, factoryOf, requirePermission } from './common';
import { ForecastService } from './forecast.service';
import { DEPT_LEADER } from './inbox.service';

/** Where a unit or an order stands on its way from the PRIF to the archived record. */
export const PHASES = ['package', 'material', 'release', 'build', 'inspection', 'test', 'fat', 'databook', 'shipping', 'closed'] as const;
export type Phase = (typeof PHASES)[number];
export const PHASE_LABEL: Record<Phase, string> = {
  package: 'Production package', material: 'Materials', release: 'Release to production', build: 'Manufacturing', inspection: 'Integrated inspection',
  test: 'Routine test', fat: 'FAT', databook: 'Data book', shipping: 'Shipping', closed: 'Archived',
};
const UNIT_PHASES: Phase[] = ['build', 'inspection', 'test', 'fat', 'databook', 'shipping', 'closed'];

/** Stages that are not manufacturing: the inspection, the test, the FAT and the packing each have their own phase. */
const STAGE_PHASE: Record<string, Phase> = { IQI: 'inspection', TEST: 'test', FAT: 'fat', PACK: 'shipping' };
const DONE_OP = ['COMPLETED', 'SKIPPED'];

/** A shipped unit, as far as the time it took is concerned. */
export interface FinishedUnit {
  shippedAt: Date | null;
  productionOrder: { releasedAt: Date | null; packageApprovedAt: Date | null };
  panelOperations: Array<{ startedAt: Date | null; completedAt: Date | null; stage: { code: string } }>;
}
export type CyclePart = 'prepare' | 'queue' | 'build' | 'inspection' | 'test' | 'fat' | 'ship';
const CYCLE_PARTS: CyclePart[] = ['prepare', 'queue', 'build', 'inspection', 'test', 'fat', 'ship'];

/**
 * How long shipped units took through each part of the cycle, in calendar
 * days: the median, so that one unit that waited months does not move the
 * figure. A part runs from the end of the part before it to its own end, read
 * from the timestamps of the steps; the last one runs from the end of the FAT
 * to the shipment (data book, packing and the wait for the truck). A unit
 * that never met a part (no FAT on its routing) is left out of that part only.
 */
export function cycleDurations(finished: FinishedUnit[]): { units: number; total: number | null; parts: Array<{ key: CyclePart; days: number; units: number }> } {
  const DAY = 86_400_000;
  const median = (xs: number[]) => { if (!xs.length) return null; const v = [...xs].sort((a, b) => a - b); const m = v.length >> 1; return Math.round((v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2) * 10) / 10; };
  const spans: Record<CyclePart | 'total', number[]> = { prepare: [], queue: [], build: [], inspection: [], test: [], fat: [], ship: [], total: [] };
  for (const u of finished) {
    const released = u.productionOrder.releasedAt ? +u.productionOrder.releasedAt : null;
    const approved = u.productionOrder.packageApprovedAt ? +u.productionOrder.packageApprovedAt : null;
    const ops = u.panelOperations.filter((x) => x.completedAt);
    if (!released || !u.shippedAt || !ops.length || +u.shippedAt < released) continue;
    const phaseOf = (code: string): Phase => STAGE_PHASE[code] ?? 'build';
    const end = (p: Phase) => { const xs = ops.filter((x) => phaseOf(x.stage.code) === p).map((x) => +x.completedAt!); return xs.length ? Math.max(...xs) : null; };
    const start = Math.min(...ops.map((x) => +(x.startedAt ?? x.completedAt!)));
    let last = Math.max(released, start);
    if (approved && released >= approved) spans.prepare.push((released - approved) / DAY);
    if (start >= released) spans.queue.push((start - released) / DAY);
    for (const key of ['build', 'inspection', 'test', 'fat'] as const) {
      const e = end(key);
      if (e == null) continue;
      spans[key].push(Math.max(0, e - last) / DAY);
      last = Math.max(last, e);
    }
    spans.ship.push(Math.max(0, +u.shippedAt - last) / DAY);
    spans.total.push((+u.shippedAt - released) / DAY);
  }
  return {
    units: spans.total.length,
    total: median(spans.total),
    parts: CYCLE_PARTS.flatMap((key) => { const days = median(spans[key]); return days == null ? [] : [{ key, days, units: spans[key].length }]; }),
  };
}

const TESTED: string[] = ['TESTED', 'FAT_PASSED', 'RELEASED_FOR_DISPATCH', 'SHIPPED'];
const FAT_DONE: string[] = ['FAT_PASSED', 'RELEASED_FOR_DISPATCH', 'SHIPPED'];

/** Who lifts a hold of each kind. */
const HOLD_OWNER: Record<HoldType, string> = { QUALITY: 'Quality manager', MATERIAL: 'Material planner', ENGINEERING: 'Engineering', SAFETY: 'HSE officer', CUSTOMER: 'Planner' };

export interface Gate {
  key: string;
  /** what the gate is, in English; `i18n` is the same for the screen's language */
  label: string;
  i18n: SaidKey;
  /** who must act: a role */
  waitsOn: string;
  /** named people, where the records name them */
  people: string[];
  /** the same people by their Arabic name, where the record has one */
  peopleAr: string[];
  since: string | null;
  link: string | null;
  /** a stop rather than work in progress: a hold, an NCR, a shortage without ETA */
  blocked: boolean;
}

type Who = { name: string; nameAr?: string | null } | string | null | undefined;
const gate = (key: string, said: Said, waitsOn: string, o: { people?: Who[]; since?: Date | null; link?: string | null; blocked?: boolean } = {}): Gate => {
  const people = new Map<string, string>();
  for (const p of o.people ?? []) {
    const name = typeof p === 'string' ? p : p?.name;
    if (name && !people.has(name)) people.set(name, (typeof p === 'string' ? null : p?.nameAr) || name);
  }
  return {
    key, label: said.message, i18n: said.i18n, waitsOn, people: [...people.keys()], peopleAr: [...people.values()],
    since: o.since ? o.since.toISOString() : null, link: o.link ?? null, blocked: !!o.blocked,
  };
};

const person = { select: { name: true, nameAr: true } } as const;

const ORDER_INCLUDE = {
  family: { select: { code: true, name: true, nameAr: true, requiresCustomerTag: true } },
  salesOrderLine: { select: { tag: true, description: true, salesOrder: { select: { project: { select: { code: true, name: true, nameAr: true, customer: { select: { name: true, nameAr: true } } } } } } } },
  prif: { include: { masterPlanner: person } },
  packageApprovedBy: person,
  productionPackageItems: { select: { status: true, isMandatory: true, updatedAt: true } },
  materialRequests: { select: { id: true, mrNo: true, warehouse: true, status: true, createdAt: true, neededBy: true } },
  shortageItems: { where: { status: { not: 'RESOLVED' as const } }, select: { id: true, status: true, eta: true, createdAt: true, item: { select: { itemNo: true } }, owner: person } },
  holds: { where: { status: 'ACTIVE' as const, panelId: null }, select: { holdNo: true, type: true, reason: true, createdAt: true, placedBy: person } },
  copperWorkOrders: { select: { cwoNo: true, status: true, dueDate: true } },
  panelUnits: {
    orderBy: { serialNo: 'asc' as const },
    select: {
      id: true, serialNo: true, tag: true, status: true, shipPrepStatus: true, archivedAt: true, shippedAt: true, customerTagAt: true, startedAt: true, updatedAt: true,
      dossier: { select: { status: true, completeness: true } },
      // a FAT covers units of several orders of a project: it is read through the unit
      fatPanels: {
        orderBy: { createdAt: 'asc' as const },
        select: {
          result: true,
          fat: { select: { id: true, fatNo: true, round: true, status: true, scheduledAt: true, punchItems: { where: { status: { in: ['OPEN' as const, 'REOPENED' as const, 'ACTION_DONE' as const] } }, select: { panelId: true, status: true, department: true, createdAt: true } } } },
        },
      },
      shippingPrep: { select: { status: true, createdAt: true } },
      holds: { where: { status: 'ACTIVE' as const }, select: { holdNo: true, type: true, reason: true, createdAt: true } },
      ncrs: { where: { status: { notIn: ['CLOSED' as const, 'CANCELLED' as const] } }, select: { id: true, ncrNo: true, status: true, severity: true, disposition: true, createdAt: true } },
      inspections: { where: { type: 'INTEGRATED' as const, approvalStatus: 'PENDING' as const }, select: { id: true, inspectionNo: true, completedAt: true } },
      panelOperations: {
        orderBy: { opNo: 'asc' as const },
        select: {
          id: true, opNo: true, name: true, nameAr: true, status: true, department: true, clientStep: true, approvalStatus: true, isHoldPoint: true, verifiedById: true,
          startedAt: true, completedAt: true, updatedAt: true, stdMinutes: true,
          stage: { select: { code: true, name: true, nameAr: true, color: true, sortOrder: true } },
          performedBy: person,
          taskAssignments: { where: { isActive: true }, select: { employee: { select: { name: true, nameAr: true } }, team: { select: { name: true } } } },
        },
      },
    },
  },
} satisfies Prisma.ProductionOrderInclude;

type OrderRow = Prisma.ProductionOrderGetPayload<{ include: typeof ORDER_INCLUDE }>;
type UnitRow = OrderRow['panelUnits'][number];
type OpRow = UnitRow['panelOperations'][number];

export interface ForecastPick { finish: string; safe: string; due: string | null; late: boolean; atRisk: boolean; slackDays: number | null }

const later = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);

/**
 * The journey of one Job: the PRIF, the work orders it made (one per item),
 * their units and the stages each unit goes through, and for each order the
 * gate it stands at now and who that gate waits on. Planned finish beside the
 * forecast finish of the same plant forecast the twin shows. Read only: it
 * is built from the records each flow keeps.
 */
@Injectable()
export class JourneyService {
  private readonly logger = new Logger(JourneyService.name);
  constructor(private readonly prisma: PrismaService, private readonly forecast: ForecastService) {}

  /** Jobs of the plant, newest first, with how far each has gone (for the search and the list). */
  async jobs(user: Actor, q?: string, scope?: string) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const text = typeof q === 'string' ? q.trim().slice(0, 60) : '';
    const like = text ? { contains: text, mode: 'insensitive' as const } : undefined;
    const open = scope !== 'all';
    const orders = await this.prisma.productionOrder.findMany({
      where: {
        factoryId, deletedAt: null, jobNo: { not: null },
        ...(open ? { status: { notIn: ['CLOSED', 'CANCELLED'] } } : {}),
        ...(like ? { OR: [{ jobNo: like }, { orderNo: like }, { prif: { title: like } }, { salesOrderLine: { tag: like } }, { salesOrderLine: { salesOrder: { project: { OR: [{ code: like }, { name: like }] } } } }] } : {}),
      },
      select: {
        jobNo: true, status: true, plannedStart: true, plannedEnd: true, createdAt: true, priority: true,
        prif: { select: { prifNo: true, title: true } },
        salesOrderLine: { select: { salesOrder: { select: { project: { select: { code: true, name: true, nameAr: true } } } } } },
        panelUnits: { select: { status: true, archivedAt: true } },
        _count: { select: { holds: { where: { status: 'ACTIVE' } } } },
      },
      orderBy: { createdAt: 'desc' }, take: 1000,
    });
    const byJob = new Map<string, typeof orders>();
    for (const o of orders) byJob.set(o.jobNo!, [...(byJob.get(o.jobNo!) ?? []), o]);
    const now = Date.now();
    const rows = [...byJob.entries()].map(([jobNo, os]) => {
      const units = os.flatMap((o) => o.panelUnits);
      const plannedEnd = os.map((o) => o.plannedEnd?.toISOString() ?? null).reduce(later, null);
      const done = os.every((o) => ['COMPLETED', 'CLOSED', 'CANCELLED'].includes(o.status));
      return {
        jobNo, title: os.find((o) => o.prif)?.prif?.title ?? null, prifNo: os.find((o) => o.prif)?.prif?.prifNo ?? null,
        project: os[0].salesOrderLine.salesOrder.project, orders: os.length, priority: Math.min(...os.map((o) => o.priority)),
        units: units.length, shipped: units.filter((u) => u.status === 'SHIPPED' || u.archivedAt).length,
        released: os.filter((o) => !['PLANNED', 'RELEASE_BLOCKED', 'CANCELLED'].includes(o.status)).length,
        onHold: os.some((o) => o._count.holds > 0), plannedEnd, late: !done && !!plannedEnd && +new Date(plannedEnd) < now, done,
        createdAt: os.map((o) => o.createdAt.toISOString()).reduce((a, b) => (a < b ? a : b)),
      };
    });
    rows.sort((a, b) => Number(a.done) - Number(b.done) || b.createdAt.localeCompare(a.createdAt));
    return { jobs: rows.slice(0, 300) };
  }

  /** One Job end to end. */
  async journey(user: Actor, jobNo: string) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const job = String(jobNo ?? '').trim().slice(0, 60);
    const [orders, prifs] = await Promise.all([
      this.prisma.productionOrder.findMany({ where: { factoryId, deletedAt: null, jobNo: job }, include: ORDER_INCLUDE, orderBy: [{ itemNo: 'asc' }, { orderNo: 'asc' }] }),
      this.prisma.prif.findMany({ where: { factoryId, jobNo: job }, include: { masterPlanner: person, project: { select: { code: true, name: true, nameAr: true, customer: { select: { name: true, nameAr: true } } } } }, orderBy: { createdAt: 'asc' } }),
    ]);
    if (!orders.length && !prifs.length) throw new NotFoundException(say`Job ${job} is not known in this plant`);

    let fc = await this.forecastOf(factoryId);
    // the forecast is kept a minute: an order released (or changed) since then is not in it yet, so build it again once
    const stale = fc && orders.some((o) => !fc!.orders.has(o.id) && !['COMPLETED', 'CLOSED', 'CANCELLED'].includes(o.status) && o.updatedAt.getTime() > Date.parse(fc!.generatedAt));
    if (stale) fc = (await this.forecastOf(factoryId, true)) ?? fc;
    const now = Date.now();
    const out = orders.map((o) => this.order(o, fc, now));

    const prif = prifs[0] ?? orders.find((o) => o.prif)?.prif ?? null;
    const project = orders[0]?.salesOrderLine.salesOrder.project ?? prifs[0]?.project ?? null;
    const units = out.flatMap((o) => o.units);
    const open = out.filter((o) => o.gate.key !== 'done' && o.gate.key !== 'cancelled');
    const waits = new Map<string, number>();
    for (const o of open) waits.set(o.gate.waitsOn, (waits.get(o.gate.waitsOn) ?? 0) + 1);
    const plannedFinish = out.filter((o) => o.status !== 'CANCELLED').map((o) => o.plannedEnd).reduce(later, null);
    const forecastFinish = out.map((o) => o.forecast?.finish ?? null).reduce(later, null);
    const safeFinish = out.map((o) => o.forecast?.safe ?? null).reduce(later, null);
    return {
      jobNo: job,
      title: prif?.title ?? null,
      project: project ? { code: project.code, name: project.name, nameAr: project.nameAr } : null,
      customer: project?.customer ?? null,
      prif: prif ? {
        id: prif.id, prifNo: prif.prifNo, title: prif.title, status: prif.status, priority: prif.priority, scheduledAt: prif.scheduledAt, requiredDate: prif.requiredDate,
        edcSteelParts: prif.edcSteelParts, etaPurchased: prif.etaPurchased, masterPlanner: prif.masterPlanner, createdAt: prif.createdAt,
      } : null,
      summary: {
        orders: out.length, units: units.length,
        unitsDone: units.filter((u) => u.phase === 'closed' || u.status === 'SHIPPED').length,
        progress: units.length ? Math.round(units.reduce((a, u) => a + u.progress, 0) / units.length) : 0,
        plannedFinish, forecastFinish, safeFinish,
        late: out.some((o) => o.forecast?.late) || (!!plannedFinish && !!forecastFinish && forecastFinish > plannedFinish),
        atRisk: out.some((o) => o.forecast?.atRisk),
        waitingOn: [...waits.entries()].map(([waitsOn, count]) => ({ waitsOn, count })).sort((a, b) => b.count - a.count),
        blocked: open.filter((o) => o.gate.blocked).length,
      },
      forecast: fc ? { available: true, generatedAt: fc.generatedAt } : { available: false, generatedAt: null },
      phases: PHASES.map((key) => ({ key, label: PHASE_LABEL[key] })),
      orders: out,
    };
  }

  // ═════════════════════════════════════════════════════════ the cycle of the plant

  /**
   * The work cycle from the production package to the archived record, with
   * what stands at each phase now: orders before release, units after it, the
   * role each one waits on and how long it has waited. Beside it, how long the
   * units shipped in the last 90 days took through each part of the cycle.
   * Built from the same gates as the journey of one job.
   */
  async cycle(user: Actor) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const now = Date.now();
    const DAY = 86_400_000;
    const [orders, shipped30, finished] = await Promise.all([
      this.prisma.productionOrder.findMany({
        where: { factoryId, deletedAt: null, status: { notIn: ['CLOSED', 'CANCELLED'] }, OR: [{ panelUnits: { none: {} } }, { panelUnits: { some: { archivedAt: null } } }] },
        include: { ...ORDER_INCLUDE, prif: { select: { title: true } } }, orderBy: [{ plannedEnd: 'asc' }, { orderNo: 'asc' }], take: 400,
      }),
      this.prisma.panelUnit.count({ where: { factoryId, shippedAt: { gte: new Date(now - 30 * DAY) } } }),
      this.prisma.panelUnit.findMany({
        where: { factoryId, shippedAt: { gte: new Date(now - 90 * DAY) } },
        select: {
          shippedAt: true,
          productionOrder: { select: { releasedAt: true, packageApprovedAt: true } },
          panelOperations: { where: { completedAt: { not: null } }, select: { startedAt: true, completedAt: true, stage: { select: { code: true } } } },
        },
        orderBy: { shippedAt: 'desc' }, take: 500,
      }),
    ]);
    const fc = await this.forecastOf(factoryId);

    type Item = {
      kind: 'order' | 'unit'; id: string; orderId: string; orderNo: string; jobNo: string | null; serialNo: string | null; family: string; customer: string | null; customerAr: string | null;
      stage: { code: string; name: string; nameAr: string | null } | null; progress: number; late: boolean; plannedEnd: string | null; gate: Gate;
    };
    const at = new Map<Phase, Item[]>(PHASES.map((p) => [p, []]));
    const stageOrder = new Map<string, number>();
    const jobs = new Map<string, { title: string | null; units: number; progress: number }>();
    let lateOrders = 0;
    for (const o of orders) {
      const b = this.order(o as unknown as OrderRow, fc, now);
      const customer = o.salesOrderLine.salesOrder.project.customer;
      const base = { orderId: o.id, orderNo: o.orderNo, jobNo: o.jobNo, family: o.family.code, customer: customer?.name ?? null, customerAr: customer?.nameAr ?? null, late: b.late, plannedEnd: b.plannedEnd };
      if (b.late) lateOrders++;
      for (const u of o.panelUnits) for (const op of u.panelOperations) stageOrder.set(op.stage.code, op.stage.sortOrder);
      const live = b.units.filter((u) => u.phase !== 'closed');
      if (!live.length) {
        // before release an order stands at the first of its three opening phases that is not done
        if (b.units.length) continue;
        const phase = (['package', 'material', 'release'] as const).find((k) => b.phases.find((x) => x.key === k)?.state !== 'done') ?? 'release';
        at.get(phase)!.push({ kind: 'order', id: o.id, serialNo: null, stage: null, progress: 0, gate: b.gate, ...base });
        continue;
      }
      for (const u of live) at.get(u.phase)!.push({ kind: 'unit', id: u.id, serialNo: u.serialNo, stage: u.currentStage, progress: u.progress, gate: u.gate, ...base });
      if (o.jobNo) {
        const j = jobs.get(o.jobNo) ?? { title: o.prif?.title ?? null, units: 0, progress: 0 };
        j.units += live.length;
        j.progress += live.reduce((a, u) => a + u.progress, 0);
        jobs.set(o.jobNo, j);
      }
    }

    const since = (i: Item) => (i.gate.since ? Date.parse(i.gate.since) : now);
    const phases = PHASES.filter((p) => p !== 'closed').map((key) => {
      const items = at.get(key)!.sort((a, b) => Number(b.gate.blocked) - Number(a.gate.blocked) || since(a) - since(b));
      const roles = new Map<string, number>();
      for (const i of items) roles.set(i.gate.waitsOn, (roles.get(i.gate.waitsOn) ?? 0) + 1);
      const stages = new Map<string, { code: string; name: string; nameAr: string | null; units: number }>();
      for (const i of items) if (i.stage) stages.set(i.stage.code, { ...i.stage, units: (stages.get(i.stage.code)?.units ?? 0) + 1 });
      return {
        key, label: PHASE_LABEL[key], of: (UNIT_PHASES.includes(key) ? 'units' : 'orders') as 'units' | 'orders',
        count: items.length, orders: new Set(items.map((i) => i.orderId)).size, blocked: items.filter((i) => i.gate.blocked).length,
        waitsOn: [...roles.entries()].map(([role, count]) => ({ role, count })).sort((a, b) => b.count - a.count),
        oldestSince: items.length ? new Date(Math.min(...items.map(since))).toISOString() : null,
        stages: [...stages.values()].sort((a, b) => (stageOrder.get(a.code) ?? 0) - (stageOrder.get(b.code) ?? 0)),
        items: items.slice(0, 60),
      };
    });

    // a job to follow: the one nearest the middle of its cycle
    const follow = [...jobs.entries()]
      .map(([jobNo, j]) => ({ jobNo, title: j.title, units: j.units, progress: Math.round(j.progress / j.units) }))
      .sort((a, b) => Math.abs(a.progress - 50) - Math.abs(b.progress - 50))[0] ?? null;

    const all = [...at.values()].flat();
    return {
      generatedAt: new Date(now).toISOString(),
      totals: {
        orders: orders.length, ordersWaiting: all.filter((i) => i.kind === 'order').length, units: all.filter((i) => i.kind === 'unit').length,
        blocked: all.filter((i) => i.gate.blocked).length, lateOrders, shipped30,
      },
      phases,
      durations: cycleDurations(finished),
      follow,
    };
  }

  // ═════════════════════════════════════════════════════════ one order

  private order(o: OrderRow, fc: { orders: Map<string, ForecastPick>; units: Map<string, ForecastPick> } | null, now: number) {
    const units = o.panelUnits.map((u) => this.unit(u, o, fc));
    const released = !['PLANNED', 'RELEASE_BLOCKED', 'CANCELLED'].includes(o.status);
    const packageProblems = o.productionPackageItems.filter((i) => i.isMandatory && ['MISSING', 'OBSOLETE', 'CORRECTION_REQUESTED'].includes(i.status)).length;

    // the phases before the units exist
    const pre: Record<'package' | 'material' | 'release', 'done' | 'current' | 'todo' | 'blocked'> = { package: 'todo', material: 'todo', release: 'todo' };
    if (released || o.status === 'COMPLETED' || o.status === 'CLOSED') { pre.package = 'done'; pre.material = 'done'; pre.release = 'done'; } else {
      pre.package = o.packageApprovedAt ? 'done' : packageProblems ? 'blocked' : 'current';
      if (o.packageApprovedAt) pre.material = ['MATERIAL_READY', 'READY_FOR_PRODUCTION'].includes(o.prepStatus) ? 'done' : o.shortageItems.some((s) => s.status === 'CRITICAL') ? 'blocked' : 'current';
      if (pre.material === 'done') pre.release = o.status === 'RELEASE_BLOCKED' ? 'blocked' : 'current';
    }
    const phaseState = (p: Phase): 'done' | 'current' | 'todo' | 'blocked' => {
      if (p === 'package' || p === 'material' || p === 'release') return pre[p];
      if (!released || !units.length) return o.status === 'COMPLETED' || o.status === 'CLOSED' ? 'done' : 'todo';
      const at = units.map((u) => UNIT_PHASES.indexOf(u.phase));
      const i = UNIT_PHASES.indexOf(p);
      if (at.every((x) => x > i)) return 'done';
      const here = units.filter((u) => u.phase === p);
      if (here.length) return here.some((u) => u.gate.blocked) ? 'blocked' : 'current';
      return 'todo';
    };
    const phases = PHASES.map((key) => ({ key, label: PHASE_LABEL[key], state: phaseState(key), units: units.filter((u) => u.phase === key).length }));

    const g = this.orderGate(o, units, packageProblems, released);
    const f = fc?.orders.get(o.id) ?? null;
    const std = units.reduce((a, u) => a + u.stdMinutes, 0);
    const doneStd = units.reduce((a, u) => a + u.doneMinutes, 0);
    return {
      id: o.id, orderNo: o.orderNo, itemNo: o.itemNo, tag: o.salesOrderLine.tag, description: o.salesOrderLine.description, family: o.family,
      quantity: o.quantity, status: o.status, prepStatus: o.prepStatus, priority: o.priority, orderType: o.orderType,
      plannedStart: o.plannedStart?.toISOString() ?? null, plannedEnd: o.plannedEnd?.toISOString() ?? null, fatDate: o.fatDate?.toISOString() ?? null,
      releasedAt: o.releasedAt?.toISOString() ?? null, completedAt: o.completedAt?.toISOString() ?? null,
      packageApprovedAt: o.packageApprovedAt?.toISOString() ?? null, packageApprovedBy: o.packageApprovedBy,
      progress: std ? Math.round((doneStd / std) * 100) : o.status === 'COMPLETED' || o.status === 'CLOSED' ? 100 : 0,
      forecast: f, late: f ? f.late : !!o.plannedEnd && +o.plannedEnd < now && !['COMPLETED', 'CLOSED', 'CANCELLED'].includes(o.status),
      gate: g, phases,
      holds: o.holds.map((h) => ({ holdNo: h.holdNo, type: h.type, reason: h.reason, since: h.createdAt, by: h.placedBy })),
      requests: o.materialRequests.map((r) => ({ mrNo: r.mrNo, warehouse: r.warehouse, status: r.status })),
      shortages: o.shortageItems.map((s) => ({ itemNo: s.item.itemNo, status: s.status, eta: s.eta, owner: s.owner })),
      copper: o.copperWorkOrders,
      fat: [...new Map(o.panelUnits.flatMap((u) => u.fatPanels.map((fp) => fp.fat)).map((e) => [e.id, e])).values()]
        .sort((a, b) => +a.scheduledAt - +b.scheduledAt)
        .map((e) => ({ id: e.id, fatNo: e.fatNo, round: e.round, status: e.status, scheduledAt: e.scheduledAt, openFindings: e.punchItems.filter((p) => p.status !== 'ACTION_DONE').length })),
      units,
    };
  }

  private orderGate(o: OrderRow, units: Array<ReturnType<JourneyService['unit']>>, packageProblems: number, released: boolean): Gate {
    const link = `/preparation?id=${o.id}`;
    if (o.status === 'CANCELLED') return gate('cancelled', say`Cancelled`, 'Nobody', { since: o.updatedAt });
    if (o.holds.length) {
      const h = o.holds[0];
      return gate('hold', say`On hold: ${h.reason}`, HOLD_OWNER[h.type], { people: [h.placedBy], since: h.createdAt, link: `/orders?id=${o.id}`, blocked: true });
    }
    if (!released && o.status !== 'COMPLETED' && o.status !== 'CLOSED') {
      if (o.prepStatus === 'PENDING_PREPARATION') return gate('preparation', say`Waiting for the production package to be built`, 'Planner', { since: o.createdAt, link });
      if (!o.packageApprovedAt) {
        if (packageProblems) return gate('package-correction', say`Engineering to complete the production package (${packageProblems} document(s))`, 'Engineering', { since: new Date(Math.min(...o.productionPackageItems.map((i) => +i.updatedAt))), link: `/orders?id=${o.id}`, blocked: true });
        return gate('package-review', say`Production package review`, 'Production supervisor', { since: o.createdAt, link });
      }
      const live = o.materialRequests.filter((r) => r.status !== 'CANCELLED');
      const unconfirmed = live.filter((r) => r.status === 'ISSUED' || r.status === 'IN_REVIEW');
      if (unconfirmed.length || (!live.length && o.prepStatus !== 'MATERIAL_READY' && o.prepStatus !== 'READY_FOR_PRODUCTION')) {
        return gate('material-confirm', say`Warehouse to confirm ${unconfirmed.map((r) => r.mrNo).join(', ') || 'the material requests'}`, 'Warehouse', { since: unconfirmed[0]?.createdAt ?? o.packageApprovedAt, link });
      }
      if (o.shortageItems.length) {
        const critical = o.shortageItems.filter((s) => s.status === 'CRITICAL' || s.status === 'OPEN');
        const eta = o.shortageItems.map((s) => s.eta).filter((d): d is Date => !!d).sort((a, b) => +b - +a)[0];
        return gate('shortage', critical.length ? say`${o.shortageItems.length} material shortage(s) without replenishment` : say`${o.shortageItems.length} material shortage(s), expected ${eta ? eta.toISOString().slice(0, 10) : '?'}`, 'Material planner', {
          people: o.shortageItems.map((s) => s.owner), since: o.shortageItems[0].createdAt, link, blocked: critical.length > 0,
        });
      }
      if (o.status === 'RELEASE_BLOCKED') return gate('release-blocked', say`Release blocked by the release gate`, 'Planner', { since: o.updatedAt, link: `/orders?id=${o.id}`, blocked: true });
      return gate('readiness', say`Readiness approval and release`, 'Production supervisor', { since: o.materialReadyAt ?? o.updatedAt, link });
    }
    if (!units.length) return gate('done', say`Finished`, 'Nobody', { since: o.completedAt });
    // the order stands where its least advanced unit stands; a stop on any unit comes first
    const blocked = units.find((u) => u.gate.blocked);
    if (blocked) return { ...blocked.gate };
    const behind = [...units].sort((a, b) => UNIT_PHASES.indexOf(a.phase) - UNIT_PHASES.indexOf(b.phase))[0];
    return { ...behind.gate };
  }

  // ═════════════════════════════════════════════════════════ one unit

  private unit(u: UnitRow, o: OrderRow, fc: { units: Map<string, ForecastPick> } | null) {
    const ops = u.panelOperations;
    const phaseOf = (op: OpRow): Phase => STAGE_PHASE[op.stage.code] ?? 'build';
    const allDone = (p: Phase) => ops.filter((x) => phaseOf(x) === p).every((x) => DONE_OP.includes(x.status));
    const has = (p: Phase) => ops.some((x) => phaseOf(x) === p);
    const reached: Record<Phase, boolean> = {
      package: true, material: true, release: true,
      build: allDone('build'),
      inspection: allDone('build') && (has('inspection') ? allDone('inspection') : true),
      test: has('test') ? allDone('test') : TESTED.includes(u.status) || (allDone('build') && allDone('inspection') && !!u.archivedAt),
      fat: FAT_DONE.includes(u.status) || (has('fat') && allDone('fat')) || !!u.archivedAt,
      databook: ['RELEASED', 'ARCHIVED'].includes(u.dossier?.status ?? '') || !!u.archivedAt,
      shipping: ['READY_FOR_SHIPMENT', 'RELEASED'].includes(u.shipPrepStatus) || u.status === 'SHIPPED' || !!u.archivedAt,
      closed: !!u.archivedAt,
    };
    // routine test passes before the inspection result in some routings: a unit already tested has passed both
    if (reached.test && !has('inspection')) reached.inspection = reached.inspection || reached.build;
    const phase: Phase = u.status === 'SCRAPPED' ? 'closed' : UNIT_PHASES.find((p) => !reached[p]) ?? 'closed';

    // stages in their order, with how far each is
    const byStage = new Map<string, OpRow[]>();
    for (const op of ops) byStage.set(op.stage.code, [...(byStage.get(op.stage.code) ?? []), op]);
    const stages = [...byStage.values()]
      .sort((a, b) => a[0].stage.sortOrder - b[0].stage.sortOrder || a[0].opNo - b[0].opNo)
      .map((list) => {
        const s = list[0].stage;
        const done = list.filter((x) => DONE_OP.includes(x.status)).length;
        const approval = list.some((x) => x.approvalStatus === 'PENDING');
        const working = list.some((x) => x.status === 'IN_PROGRESS' || x.status === 'PAUSED');
        const ready = list.some((x) => x.status === 'READY');
        const blockedOp = list.some((x) => x.status === 'BLOCKED');
        const state = done === list.length ? (approval ? 'approval' : 'done') : approval ? 'approval' : blockedOp ? 'blocked' : working ? 'working' : ready ? 'ready' : done ? 'working' : 'waiting';
        const ends = list.map((x) => x.completedAt?.toISOString() ?? null);
        return { code: s.code, name: s.name, nameAr: s.nameAr, color: s.color, phase: STAGE_PHASE[s.code] ?? 'build', ops: list.length, done, state, finishedAt: done === list.length ? ends.reduce(later, null) : null };
      });
    const current = stages.find((s) => s.state !== 'done') ?? null;
    const std = ops.reduce((a, x) => a + (x.stdMinutes ?? 0), 0);
    const doneStd = ops.filter((x) => DONE_OP.includes(x.status)).reduce((a, x) => a + (x.stdMinutes ?? 0), 0);
    const f = fc?.units.get(u.id) ?? null;
    return {
      id: u.id, serialNo: u.serialNo, tag: u.tag, status: u.status, shipPrepStatus: u.shipPrepStatus, archivedAt: u.archivedAt, phase,
      progress: u.archivedAt ? 100 : std ? Math.round((doneStd / std) * 100) : 0, stdMinutes: std, doneMinutes: doneStd,
      currentStage: current ? { code: current.code, name: current.name, nameAr: current.nameAr } : null,
      stages, dossier: u.dossier, holds: u.holds, ncrs: u.ncrs,
      forecast: f,
      gate: this.unitGate(u, o, phase),
    };
  }

  private unitGate(u: UnitRow, o: OrderRow, phase: Phase): Gate {
    const ops = u.panelOperations;
    const traveler = `/station/traveler/${u.id}`;
    if (u.status === 'SCRAPPED') return gate('scrapped', say`Scrapped`, 'Nobody', { since: u.updatedAt });
    if (phase === 'closed') return gate('done', say`Record archived`, 'Nobody', { since: u.archivedAt });
    if (u.holds.length) {
      const h = u.holds[0];
      return gate('hold', say`On hold: ${h.reason}`, HOLD_OWNER[h.type], { since: h.createdAt, link: '/quality', blocked: true });
    }
    const ncr = u.ncrs.find((n) => !n.disposition);
    if (ncr) return gate('ncr', say`${ncr.ncrNo} waits for its disposition`, 'Quality manager', { since: ncr.createdAt, link: `/quality/ncr/${ncr.id}`, blocked: true });

    if (phase === 'build' || phase === 'inspection' || phase === 'test') {
      const approval = ops.find((x) => x.approvalStatus === 'PENDING');
      if (approval) return gate('stage-approval', say`${approval.clientStep ?? String(approval.opNo)} ${named(approval.name, approval.nameAr)} waits for approval`, DEPT_LEADER[approval.department ?? ''] ?? 'Department leader', { since: approval.completedAt ?? approval.updatedAt, link: '/approvals' });
      const iqi = u.inspections[0];
      if (iqi) return gate('iqi-approval', say`${iqi.inspectionNo} waits for the Quality supervisor`, 'Quality supervisor', { since: iqi.completedAt, link: `/iqi?id=${iqi.id}` });
      const point = ops.find((x) => x.isHoldPoint && !x.verifiedById && (x.status === 'IN_PROGRESS' || x.status === 'PAUSED'));
      if (point) return gate('hold-point', say`Hold point ${point.opNo} ${named(point.name, point.nameAr)} waits for QC`, 'QC inspector', { since: point.startedAt, link: traveler });
      const started = ops.some((x) => x.startedAt);
      if (!started && !u.customerTagAt && o.family.requiresCustomerTag && o.status !== 'COMPLETED') return gate('customer-tag', say`Quality to add the customer tag before the unit starts`, 'QC inspector', { since: o.releasedAt, link: '/iqi' });
      const working = ops.filter((x) => x.status === 'IN_PROGRESS' || x.status === 'PAUSED');
      if (working.length) {
        const w = working[0];
        return gate('working', working.length > 1 ? say`${working.length} steps in work, ${w.opNo} ${named(w.name, w.nameAr)} first` : say`${w.opNo} ${named(w.name, w.nameAr)} in work`, phase === 'test' ? 'Test engineer' : phase === 'inspection' ? 'QC inspector' : 'Operator', {
          people: working.flatMap((x) => [x.performedBy, ...x.taskAssignments.map((a) => a.employee ?? a.team)]), since: w.startedAt, link: traveler,
        });
      }
      const ready = ops.filter((x) => x.status === 'READY');
      if (ready.length) {
        const r = ready[0];
        const who = phase === 'test' ? 'Test engineer' : phase === 'inspection' ? 'QC inspector' : ready.some((x) => x.taskAssignments.length) ? 'Operator' : 'Production supervisor';
        return gate('ready', ready.length > 1 ? say`${ready.length} steps ready to start, ${r.opNo} ${named(r.name, r.nameAr)} first` : say`${r.opNo} ${named(r.name, r.nameAr)} ready to start`, who, {
          people: ready.flatMap((x) => x.taskAssignments.map((a) => a.employee ?? a.team)), since: r.updatedAt, link: traveler,
        });
      }
      const blocked = ops.find((x) => x.status === 'BLOCKED');
      if (blocked) return gate('blocked', say`${blocked.opNo} ${named(blocked.name, blocked.nameAr)} is blocked`, 'Production supervisor', { since: blocked.updatedAt, link: traveler, blocked: true });
      return gate('waiting', say`Waiting for the steps before`, 'Production supervisor', { since: u.updatedAt, link: traveler });
    }
    if (phase === 'fat') {
      const fats = u.fatPanels.map((fp) => fp.fat);
      const last = fats[fats.length - 1];
      const fatLink = last ? `/fat?id=${last.id}` : '/fat';
      const findings = fats.flatMap((e) => e.punchItems.filter((p) => p.panelId === u.id || !p.panelId));
      const open = findings.filter((p) => p.status !== 'ACTION_DONE');
      if (open.length) return gate('fat-finding', say`${open.length} FAT finding(s) to correct`, DEPT_LEADER[open[0].department ?? ''] ?? 'Department leader', { since: open[0].createdAt, link: fatLink });
      if (findings.length) return gate('fat-verify', say`${findings.length} FAT correction(s) to verify`, 'Quality', { since: findings[0].createdAt, link: fatLink });
      const next = fats.find((e) => e.status === 'SCHEDULED' || e.status === 'IN_PROGRESS');
      if (next) return gate('fat', next.status === 'IN_PROGRESS' ? say`${next.fatNo} in progress with the customer` : say`${next.fatNo} booked for ${next.scheduledAt.toISOString().slice(0, 10)}`, 'Test engineer', { since: next.scheduledAt, link: `/fat?id=${next.id}` });
      if (last && (last.status === 'FAILED' || last.status === 'PASSED_WITH_PUNCH')) return gate('fat2', say`FAT-2 to book after ${last.fatNo}`, 'Test engineer', { since: last.scheduledAt, link: fatLink });
      return gate('fat-schedule', say`FAT to book with the customer`, 'Test engineer', { since: u.updatedAt, link: '/fat' });
    }
    if (phase === 'databook') return gate('databook', u.dossier?.status === 'COMPLETE' ? say`Data book complete, waits for release` : say`Data book to complete and release`, 'Quality manager', { since: u.updatedAt, link: `/databook/${u.id}` });
    if (phase === 'shipping') return gate('shipping', u.shippingPrep ? say`Shipping preparation in progress` : say`Shipping preparation to open`, 'Logistics', { since: u.shippingPrep?.createdAt ?? u.updatedAt, link: `/shipping?id=${u.id}` });
    return gate('archive', say`Manufacturing Record to archive`, 'Quality manager', { since: u.updatedAt, link: `/shipping?id=${u.id}` });
  }

  // ═════════════════════════════════════════════════════════ forecast

  /** The plant forecast the twin shows (kept a minute); the journey works without it when it is slow or fails. */
  private async forecastOf(factoryId: string, fresh = false) {
    try {
      const built = await Promise.race([
        this.forecast.baseline(factoryId, fresh),
        new Promise<null>((res) => setTimeout(() => res(null), Number(process.env.JOURNEY_FORECAST_MS) || 15_000)),
      ]);
      if (!built) return null;
      const pick = (x: { finish: string; safe: string; due: string | null; late: boolean; atRisk: boolean; slackDays: number | null }): ForecastPick => ({ finish: x.finish, safe: x.safe, due: x.due, late: x.late, atRisk: x.atRisk, slackDays: x.slackDays });
      return {
        generatedAt: built.out.generatedAt,
        orders: new Map(built.out.orders.map((o) => [o.id, pick(o)])),
        units: new Map(built.out.units.map((u) => [u.id, pick(u)])),
      };
    } catch (e) {
      this.logger.warn(`journey forecast: ${(e as Error).message}`);
      return null;
    }
  }
}
