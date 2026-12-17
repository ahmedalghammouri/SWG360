import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { type Actor, factoryOf, requirePermission, round1 } from './common';

const MIN = 60_000;
const DAY = 86_400_000;
const OPEN_OPS = ['WAITING', 'READY', 'IN_PROGRESS', 'PAUSED'] as const;
const LIVE_UNITS = ['PLANNED', 'RELEASED', 'KITTED', 'IN_ASSEMBLY', 'INSPECTED', 'IN_TEST', 'ON_HOLD', 'TESTED', 'FAT_PASSED', 'RELEASED_FOR_DISPATCH'] as const;
const DOW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const ORDER_COLORS = ['#1f8a5c', '#2a78d6', '#f5b800', '#e34948', '#7c5cd6', '#0ea5a4', '#eb6834', '#64748b', '#c026d3', '#65a30d'];

// ───────────────────────────────────────────────────────────── calendar

/**
 * Working time of one shift pattern in plant time. Windows are computed per
 * plant-local day and returned as UTC instants, so a 07:00 Riyadh start is
 * 04:00Z whatever the server's own time zone is.
 */
export class WorkCalendar {
  private cache = new Map<number, Array<[number, number]>>();

  constructor(
    private readonly timeZone: string,
    readonly workDays: Set<number>,
    private readonly startMin: number,
    private readonly endMin: number,
    private readonly breakMin: number,
  ) {}

  static parse(timeZone: string, workDays: string | null | undefined, start: string, end: string, breakMinutes: number) {
    const days = new Set((workDays || 'SUN,MON,TUE,WED,THU').split(/[,\s-]+/).map((d) => DOW.indexOf(d.trim().slice(0, 3).toUpperCase())).filter((d) => d >= 0));
    const hm = (s: string) => { const [h, m] = s.split(':').map((x) => parseInt(x, 10)); return (h || 0) * 60 + (m || 0); };
    let e = hm(end);
    const s = hm(start);
    if (e <= s) e += 24 * 60;
    return new WorkCalendar(timeZone, days, s, e, breakMinutes || 0);
  }

  /** Offset of the plant clock from UTC at instant t, in ms. */
  offset(t: number): number {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: this.timeZone, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(t));
    const g = (k: string) => Number(f.find((x) => x.type === k)?.value ?? 0);
    return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute')) - Math.floor(t / MIN) * MIN;
  }

  dayIndex(t: number) { return Math.floor((t + this.offset(t)) / DAY); }

  /** Working windows of a plant-local day (days since 1970-01-01, a Thursday). */
  windows(day: number): Array<[number, number]> {
    const hit = this.cache.get(day);
    if (hit) return hit;
    let out: Array<[number, number]> = [];
    if (this.workDays.has((day + 4) % 7)) {
      const guess = day * DAY;
      const base = guess - this.offset(guess);
      const s = base + this.startMin * MIN;
      const e = base + this.endMin * MIN;
      const noon = base + 12 * 60 * MIN;
      out = this.breakMin && noon > s && noon + this.breakMin * MIN < e
        ? [[s, noon], [noon + this.breakMin * MIN, e]]
        : [[s, e]];
    }
    this.cache.set(day, out);
    return out;
  }

  /** First working instant at or after t. */
  next(t: number): number {
    const d0 = this.dayIndex(t);
    for (let d = d0; d < d0 + 30; d++) for (const [s, e] of this.windows(d)) if (e > t) return Math.max(s, t);
    return t;
  }

  /** The working-time segments that hold `minutes` of work starting at t. */
  segments(t: number, minutes: number): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    let left = Math.max(1, minutes) * MIN;
    let cur = this.next(t);
    for (let guard = 0; guard < 400 && left > 0; guard++) {
      const d = this.dayIndex(cur);
      let placed = false;
      for (const [s, e] of this.windows(d)) {
        if (e <= cur) continue;
        const from = Math.max(s, cur);
        const take = Math.min(e - from, left);
        out.push([from, from + take]);
        left -= take;
        cur = from + take;
        placed = true;
        if (left <= 0) break;
      }
      if (left > 0) cur = this.next(placed ? cur + 1 : (d + 1) * DAY - this.offset(cur) + 1);
    }
    return out;
  }

  /** Working minutes between two instants. */
  between(a: number, b: number): number {
    if (b <= a) return 0;
    let total = 0;
    for (let d = this.dayIndex(a); d <= this.dayIndex(b); d++) {
      for (const [s, e] of this.windows(d)) total += Math.max(0, Math.min(e, b) - Math.max(s, a));
    }
    return total / MIN;
  }

  /** Working hours in [a, b). */
  hours(a: number, b: number) { return this.between(a, b) / 60; }
}

// ───────────────────────────────────────────────────────────── engine types

interface Lane { cap: number; bookings: Array<{ s: number; e: number }> }

export interface PlanTask {
  id: string;
  jobKey: string;
  resourceId: string;
  start: string;
  end: string;
  color: string;
  statusColor?: string;
  label: string;
  tooltip: string;
  predecessorId: string | null;
  predecessorType: 'FS' | 'SS';
  orderKey: string;
  status: 'done' | 'running' | 'paused' | 'blocked' | 'planned' | 'forecast';
  progress: number;
  pinned: boolean;
  late: boolean;
  operationId: string | null;
  unitId: string | null;
  orderId: string;
  opNo: number;
  name: string;
  nameAr: string | null;
  stage: string;
  stationCode: string;
  serial: string;
  minutes: number;
  department: string | null;
}

const STATUS_COLOR: Record<PlanTask['status'], string> = {
  done: '#64748b', running: '#22c55e', paused: '#f59e0b', blocked: '#ef4444', planned: '', forecast: '',
};

type OrderRow = Prisma.ProductionOrderGetPayload<{ select: typeof ORDER_SELECT }>;
const ORDER_SELECT = {
  id: true, orderNo: true, jobNo: true, itemNo: true, status: true, priority: true, quantity: true,
  plannedStart: true, plannedEnd: true, fatDate: true, releasedAt: true, materialReadyAt: true, etaPurchased: true, edcSteelParts: true, prepStatus: true, holdReason: true,
  family: { select: { code: true, name: true } },
  salesOrderLine: { select: { salesOrder: { select: { project: { select: { code: true, name: true, customer: { select: { name: true, nameAr: true } } } } } } } },
} satisfies Prisma.ProductionOrderSelect;

const OP_SELECT = {
  id: true, opNo: true, name: true, nameAr: true, status: true, stdMinutes: true, actualMinutes: true, startedAt: true, completedAt: true,
  stationId: true, areaId: true, department: true, clientStep: true, blockedReason: true,
  stage: { select: { code: true, name: true, nameAr: true, color: true, sortOrder: true } },
  routingOperation: { select: { areaType: true, stationType: true, parallelGroup: true, isHoldPoint: true } },
  taskAssignments: { where: { isActive: true }, select: { id: true, plannedStart: true, stationId: true, pinned: true, employeeId: true, employee: { select: { name: true, employeeNo: true } } }, orderBy: { updatedAt: 'desc' as const }, take: 1 },
} satisfies Prisma.PanelOperationSelect;

interface JobOp {
  id: string | null;
  opNo: number;
  name: string;
  nameAr: string | null;
  status: string;
  std: number;
  actual: number | null;
  startedAt: Date | null;
  completedAt: Date | null;
  stationId: string | null;
  areaId: string | null;
  department: string | null;
  clientStep: string | null;
  stage: { code: string; name: string; nameAr: string | null; color: string | null };
  areaType: string | null;
  stationType: string | null;
  parallelGroup: string | null;
  blocked: string | null;
  pin: { start: Date | null; stationId: string | null; pinned: boolean; employee: string | null } | null;
}

interface Job {
  key: string;
  unitId: string | null;
  serial: string;
  tag: string | null;
  order: OrderRow;
  forecast: boolean;
  started: boolean;
  earliest: number;
  ops: JobOp[];
}

/**
 * Finite-capacity production schedule.
 *
 * Every open unit and every unit still to be released is loaded, operation by
 * operation, on the stations (crews) able to do it: the routing step's area
 * type and station type pick the candidates, the station's capacity says how
 * many units its crew works at once, and the shift pattern of the department
 * gives the working hours (Sunday to Thursday, 07:00-17:00 with lunch). Units
 * are loaded in priority order: work already started first, then order
 * priority, then due date. Operations follow the routing sequence; steps of
 * one parallel group start together. Work in progress keeps its start and is
 * extended by the standard time still to do.
 *
 * A planner's drag on the Gantt pins the operation (task assignment with
 * pinned=true); the engine keeps pinned operations where they were put and
 * flags the ones that now start before their predecessor ends.
 *
 * The plan is computed on every read, so it always reflects the floor as it
 * is now: an operation that finished early pulls the rest of the unit in.
 */
@Injectable()
export class ScheduleService {
  constructor(private readonly prisma: PrismaService) {}

  async plan(user: Actor, q: { from?: string; to?: string } = {}) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const now = Date.now();
    const from = q.from ? new Date(q.from).getTime() : now - 4 * DAY;
    const to = q.to ? new Date(q.to).getTime() : now + 42 * DAY;
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) throw new BadRequestException('from and to must be dates, from before to');
    const r = await this.compute(factoryId, now);

    const inRange = (t: PlanTask) => +new Date(t.end) >= from && +new Date(t.start) <= to;
    const tasks = r.tasks.filter(inRange);
    const shown = new Set(tasks.map((t) => t.id));

    // Order tree: order → unit → operation.
    const tree = r.jobsByOrder.map(({ order, jobs }) => ({
      id: `o:${order.id}`,
      label: order.orderNo,
      sub: [order.salesOrderLine.salesOrder.project.code, order.family.code].filter(Boolean).join(' · '),
      children: jobs.map((j) => ({
        id: `u:${j.key}`,
        label: j.serial,
        sub: j.forecast ? 'not released' : j.tag ?? undefined,
        children: r.tasks.filter((t) => t.jobKey === j.key && shown.has(t.id))
          .map((t) => ({ id: `t:${t.id}`, label: `${t.opNo} ${t.name}`, sub: t.stationCode, taskId: t.id })),
      })).filter((u) => u.children.length),
    })).filter((o) => o.children.length);

    return {
      generatedAt: new Date(now).toISOString(),
      range: { from: new Date(from).toISOString(), to: new Date(to).toISOString() },
      timeZone: r.timeZone,
      nonWorkingDays: [0, 1, 2, 3, 4, 5, 6].filter((d) => !r.workDays.has(d)),
      resources: r.resources,
      tasks,
      tree,
      demand: r.demand,
      supply: r.supply,
      orders: r.orders,
      load: r.load,
      kpis: r.kpis,
    };
  }

  /** Pin an operation to a start (and optionally a station). */
  async move(user: Actor, operationId: string, body: { start?: string; stationId?: string | null; note?: string }) {
    requirePermission(user, 'production:write');
    const factoryId = factoryOf(user);
    const op = await this.prisma.panelOperation.findFirst({ where: { id: operationId, factoryId }, include: { routingOperation: true, panel: { select: { serialNo: true } } } });
    if (!op) throw new NotFoundException('Operation not found');
    if (op.status === 'COMPLETED' || op.status === 'SKIPPED') throw new BadRequestException('A finished operation cannot be rescheduled');
    if (op.status === 'IN_PROGRESS' || op.status === 'PAUSED') throw new BadRequestException('Work has started on this operation; reschedule the operations after it');
    const start = body.start ? new Date(body.start) : null;
    if (!start || Number.isNaN(start.getTime())) throw new BadRequestException('start must be a date and time');
    let stationId: string | null = null;
    if (body.stationId) {
      const st = await this.prisma.station.findFirst({ where: { id: body.stationId, factoryId, isActive: true }, include: { area: true } });
      if (!st) throw new BadRequestException('Station not found');
      const ro = op.routingOperation;
      if ((ro.stationType && st.type !== ro.stationType) || st.area.type !== ro.areaType) {
        throw new BadRequestException(`${st.code} cannot do this step: it needs a ${ro.stationType ?? ro.areaType} station`);
      }
      stationId = st.id;
    }
    const current = await this.prisma.taskAssignment.findFirst({ where: { operationId, isActive: true }, orderBy: { updatedAt: 'desc' } });
    const data = { plannedStart: start, plannedMinutes: op.stdMinutes, pinned: true, stationId: stationId ?? current?.stationId ?? null, assignedById: user.id, note: body.note ?? current?.note ?? null };
    const row = current
      ? await this.prisma.taskAssignment.update({ where: { id: current.id }, data })
      : await this.prisma.taskAssignment.create({ data: { ...data, factoryId, operationId } });
    await this.prisma.auditLog.create({
      data: { factoryId, userId: user.id, action: 'SCHEDULE_MOVE', module: 'production', entityType: 'PanelOperation', entityId: operationId, newValues: { serialNo: op.panel.serialNo, opNo: op.opNo, start: start.toISOString(), stationId: data.stationId } },
    }).catch(() => undefined);
    return row;
  }

  /** Give an operation back to the scheduler. */
  async unpin(user: Actor, operationId: string) {
    requirePermission(user, 'production:write');
    const factoryId = factoryOf(user);
    const res = await this.prisma.taskAssignment.updateMany({ where: { factoryId, operationId, isActive: true, pinned: true }, data: { pinned: false, plannedStart: null } });
    return { operationId, released: res.count };
  }

  /** Move the planned start of an order that has no units yet. */
  async moveOrder(user: Actor, orderId: string, body: { start?: string }) {
    requirePermission(user, 'production:write');
    const factoryId = factoryOf(user);
    const order = await this.prisma.productionOrder.findFirst({ where: { id: orderId, factoryId, deletedAt: null } });
    if (!order) throw new NotFoundException('Order not found');
    const start = body.start ? new Date(body.start) : null;
    if (!start || Number.isNaN(start.getTime())) throw new BadRequestException('start must be a date and time');
    const row = await this.prisma.productionOrder.update({ where: { id: orderId }, data: { plannedStart: start } });
    await this.prisma.auditLog.create({
      data: { factoryId, userId: user.id, action: 'ORDER_PLANNED_START', module: 'production', entityType: 'ProductionOrder', entityId: orderId, oldValues: { plannedStart: order.plannedStart }, newValues: { plannedStart: start.toISOString() } },
    }).catch(() => undefined);
    return { id: row.id, orderNo: row.orderNo, plannedStart: row.plannedStart };
  }

  /** The factory's day-shift calendar and time zone, without planning anything. */
  async calendar(factoryId: string) {
    const [factory, patterns] = await Promise.all([
      this.prisma.factory.findUnique({ where: { id: factoryId }, select: { timezone: true, workWeek: true } }),
      this.prisma.shiftPattern.findMany({ where: { factoryId, isActive: true } }),
    ]);
    const timeZone = factory?.timezone || 'Asia/Riyadh';
    const dayPat = patterns.find((p) => p.code === 'DAY') ?? patterns[0];
    const cal = dayPat ? WorkCalendar.parse(timeZone, dayPat.workDays ?? factory?.workWeek, dayPat.startTime, dayPat.endTime, dayPat.breakMinutes) : WorkCalendar.parse(timeZone, factory?.workWeek, '07:00', '17:00', 60);
    return { cal, timeZone };
  }

  // ───────────────────────────────────────────────────────────── engine

  async compute(factoryId: string, now = Date.now()) {
    const [factory, stations, patterns, units, plannedOrders] = await Promise.all([
      this.prisma.factory.findUnique({ where: { id: factoryId }, select: { timezone: true, workWeek: true } }),
      this.prisma.station.findMany({
        where: { factoryId, isActive: true },
        include: { area: { select: { id: true, code: true, name: true, nameAr: true, type: true, sortOrder: true } } },
      }),
      this.prisma.shiftPattern.findMany({ where: { factoryId, isActive: true } }),
      this.prisma.panelUnit.findMany({
        where: { factoryId, status: { in: [...LIVE_UNITS] }, archivedAt: null, panelOperations: { some: { status: { in: [...OPEN_OPS] } } } },
        select: {
          id: true, serialNo: true, tag: true, status: true, startedAt: true,
          productionOrder: { select: ORDER_SELECT },
          panelOperations: { select: OP_SELECT, orderBy: { opNo: 'asc' } },
        },
      }),
      this.prisma.productionOrder.findMany({
        where: { factoryId, deletedAt: null, status: { in: ['PLANNED', 'RELEASE_BLOCKED', 'RELEASED'] }, panelUnits: { none: {} } },
        select: {
          ...ORDER_SELECT,
          routing: {
            select: {
              routingOperations: {
                select: { opNo: true, name: true, nameAr: true, stdMinutes: true, department: true, clientStep: true, areaType: true, stationType: true, parallelGroup: true, stage: { select: { code: true, name: true, nameAr: true, color: true, sortOrder: true } } },
                orderBy: { opNo: 'asc' },
              },
            },
          },
        },
      }),
    ]);
    const timeZone = factory?.timezone || 'Asia/Riyadh';
    const pat = (code: string) => patterns.find((p) => p.code === code);
    const dayPat = pat('DAY') ?? patterns[0];
    const cal = dayPat ? WorkCalendar.parse(timeZone, dayPat.workDays ?? factory?.workWeek, dayPat.startTime, dayPat.endTime, dayPat.breakMinutes) : WorkCalendar.parse(timeZone, factory?.workWeek, '07:00', '17:00', 60);
    const cuPat = pat('CU-1');
    const copperCal = cuPat ? WorkCalendar.parse(timeZone, cuPat.workDays, cuPat.startTime, cuPat.endTime, cuPat.breakMinutes) : cal;
    const calOf = (dept: string | null) => (dept === 'COPPER' ? copperCal : cal);
    const workDays = new Set(cal.workDays);

    stations.sort((a, b) => a.area.sortOrder - b.area.sortOrder || a.code.localeCompare(b.code));
    const lanes = new Map<string, Lane>(stations.map((s) => [s.id, { cap: Math.max(1, s.capacity), bookings: [] }]));
    const stationById = new Map(stations.map((s) => [s.id, s]));
    const candidates = (op: JobOp) => stations.filter((s) =>
      (op.areaId ? s.area.id === op.areaId : !op.areaType || s.area.type === op.areaType) && (!op.stationType || s.type === op.stationType));

    // ── jobs: released units with open work, and units still to be released
    const jobs: Job[] = units.map((u) => {
      const ops: JobOp[] = u.panelOperations.map((o) => {
        const ta = o.taskAssignments[0];
        return {
          id: o.id, opNo: o.opNo, name: o.name, nameAr: o.nameAr, status: o.status, std: o.stdMinutes ?? 60, actual: o.actualMinutes,
          startedAt: o.startedAt, completedAt: o.completedAt, stationId: o.stationId, areaId: o.areaId, department: o.department, clientStep: o.clientStep,
          stage: o.stage, areaType: o.routingOperation.areaType, stationType: o.routingOperation.stationType, parallelGroup: o.routingOperation.parallelGroup,
          blocked: o.blockedReason,
          pin: ta ? { start: ta.plannedStart, stationId: ta.stationId, pinned: ta.pinned, employee: ta.employee?.name ?? null } : null,
        };
      });
      const started = ops.some((o) => o.status !== 'WAITING' && o.status !== 'READY') || !!u.startedAt;
      const ps = u.productionOrder.plannedStart?.getTime() ?? now;
      return { key: u.id, unitId: u.id, serial: u.serialNo, tag: u.tag, order: u.productionOrder, forecast: false, started, earliest: started ? now : Math.max(now, ps), ops };
    });
    for (const o of plannedOrders) {
      const qty = Math.max(1, Math.min(o.quantity, 12));
      for (let i = 1; i <= qty; i++) {
        const base = o.jobNo && o.itemNo ? `${o.jobNo}${o.itemNo}` : o.orderNo;
        jobs.push({
          key: `v:${o.id}:${i}`, unitId: null, serial: qty > 1 ? `${base} #${i}` : base, tag: null, order: o, forecast: true, started: false,
          earliest: Math.max(now, o.plannedStart?.getTime() ?? now, o.etaPurchased && !o.materialReadyAt ? o.etaPurchased.getTime() : 0),
          ops: o.routing.routingOperations.map((r) => ({
            id: null, opNo: r.opNo, name: r.name, nameAr: r.nameAr, status: 'WAITING', std: r.stdMinutes ?? 60, actual: null, startedAt: null, completedAt: null,
            stationId: null, areaId: null, department: r.department, clientStep: r.clientStep, stage: r.stage, areaType: r.areaType, stationType: r.stationType,
            parallelGroup: r.parallelGroup, blocked: null, pin: null,
          })),
        });
      }
    }
    const due = (o: OrderRow) => (o.fatDate ?? o.plannedEnd)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    jobs.sort((a, b) =>
      Number(b.started) - Number(a.started) ||
      Number(a.forecast) - Number(b.forecast) ||
      (a.order.priority ?? 9) - (b.order.priority ?? 9) ||
      due(a.order) - due(b.order) ||
      a.earliest - b.earliest ||
      a.serial.localeCompare(b.serial));

    const orderIndex = new Map<string, number>();
    for (const j of jobs) if (!orderIndex.has(j.order.id)) orderIndex.set(j.order.id, orderIndex.size);
    const orderColor = (id: string) => ORDER_COLORS[(orderIndex.get(id) ?? 0) % ORDER_COLORS.length];

    // ── placement
    const blocking = (lane: Lane, segs: Array<[number, number]>): number | null => {
      for (const [s, e] of segs) {
        const over = lane.bookings.filter((x) => x.s < e && x.e > s);
        if (over.length < lane.cap) continue;
        const points = [s, ...over.map((x) => x.s).filter((p) => p > s && p < e)].sort((a, b) => a - b);
        for (const p of points) {
          const active = over.filter((x) => x.s <= p && x.e > p);
          if (active.length >= lane.cap) return Math.min(...active.map((x) => x.e));
        }
      }
      return null;
    };
    const place = (lane: Lane, c: WorkCalendar, t: number, minutes: number) => {
      let start = c.next(t);
      for (let guard = 0; guard < 600; guard++) {
        const segs = c.segments(start, minutes);
        const b = blocking(lane, segs);
        if (b == null) return segs;
        start = c.next(b);
      }
      return c.segments(start, minutes);
    };
    const book = (lane: Lane, segs: Array<[number, number]>) => { for (const [s, e] of segs) lane.bookings.push({ s, e }); };

    const tasks: PlanTask[] = [];
    const stageColor = (st: JobOp['stage']) => st.color ?? '#64748b';
    const fmt = (t: number) => new Date(t).toLocaleString('en-GB', { timeZone, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

    for (const job of jobs) {
      // `ready`/`prevId` carry the sequential flow; a parallel group starts all
      // its steps at the group's ready time and releases the next step when
      // the last of them ends.
      let ready = job.earliest;
      let prevId: string | null = null;
      let group: { key: string; ready: number; predId: string | null; end: number; lastId: string | null } | null = null;
      const finish = (id: string | null, end: number) => {
        if (group) {
          if (end >= group.end) { group.end = end; group.lastId = id ?? group.lastId; }
        } else {
          ready = Math.max(ready, end);
          if (id) prevId = id;
        }
      };
      for (const op of job.ops) {
        const c = calOf(op.department);
        if (group && op.parallelGroup !== group.key) {
          ready = Math.max(ready, group.end);
          prevId = group.lastId ?? prevId;
          group = null;
        }
        if (op.parallelGroup && !group) group = { key: op.parallelGroup, ready, predId: prevId, end: ready, lastId: null };
        const opReady = group ? group.ready : ready;
        const id = op.id ?? `${job.key}:${op.opNo}`;
        const base = {
          id, jobKey: job.key, color: stageColor(op.stage), orderKey: job.order.orderNo, operationId: op.id, unitId: job.unitId, orderId: job.order.id, opNo: op.opNo,
          name: op.name, nameAr: op.nameAr, stage: op.stage.code, serial: job.serial, department: op.department,
          predecessorId: group ? group.predId : prevId,
          predecessorType: (group ? 'SS' : 'FS') as 'FS' | 'SS',
          label: `${job.serial} · ${op.clientStep ?? op.opNo}`,
        };

        if (op.status === 'COMPLETED' || op.status === 'SKIPPED') {
          const end = op.completedAt?.getTime() ?? null;
          let shown = false;
          if (op.status === 'COMPLETED' && end) {
            const start = op.startedAt?.getTime() ?? end - op.std * MIN;
            const st = (op.stationId && stationById.get(op.stationId)) || candidates(op)[0];
            if (st) {
              tasks.push({ ...base, resourceId: st.id, stationCode: st.code, start: new Date(start).toISOString(), end: new Date(end).toISOString(), statusColor: STATUS_COLOR.done, status: 'done', progress: 1, pinned: false, late: false, minutes: op.actual ?? op.std, tooltip: `${op.name}\n${job.serial} · ${job.order.orderNo}\nDone ${fmt(start)} → ${fmt(end)}` });
              shown = true;
            }
          }
          finish(shown ? id : null, end ?? opReady);
          continue;
        }

        if (op.status === 'IN_PROGRESS' || op.status === 'PAUSED') {
          const st = (op.stationId && stationById.get(op.stationId)) || candidates(op)[0];
          const startedAt = op.startedAt?.getTime() ?? now;
          const worked = op.actual ?? c.between(startedAt, now);
          const remaining = Math.max(15, op.std - worked);
          const segs = c.segments(Math.max(now, startedAt), remaining);
          if (st) book(lanes.get(st.id)!, segs);
          const end = segs.length ? segs[segs.length - 1][1] : now + remaining * MIN;
          const status: PlanTask['status'] = op.status === 'PAUSED' ? 'paused' : op.blocked ? 'blocked' : 'running';
          if (st) {
            tasks.push({
              ...base, resourceId: st.id, stationCode: st.code, start: new Date(startedAt).toISOString(), end: new Date(end).toISOString(), statusColor: STATUS_COLOR[status], status,
              progress: Math.min(0.95, worked / Math.max(op.std, 1)), pinned: false, late: false, minutes: op.std,
              tooltip: `${op.name}\n${job.serial} · ${job.order.orderNo}\n${status === 'paused' ? 'Paused' : 'Started'} ${fmt(startedAt)} · about ${Math.round(remaining)} min to go${op.pin?.employee ? `\n${op.pin.employee}` : ''}`,
            });
          }
          finish(st ? id : null, end);
          continue;
        }

        // Not started: load it on the station that finishes it first.
        const pinned = !!op.pin?.pinned && !!op.pin.start;
        const want = pinned ? Math.max(now, op.pin!.start!.getTime()) : opReady;
        const pinStation = op.pin?.stationId ? stationById.get(op.pin.stationId) : undefined;
        const cands = pinStation ? [pinStation] : candidates(op);
        let best: { st: (typeof stations)[number]; segs: Array<[number, number]> } | null = null;
        for (const st of cands) {
          const segs = place(lanes.get(st.id)!, c, want, op.std);
          if (!segs.length) continue;
          if (!best || segs[segs.length - 1][1] < best.segs[best.segs.length - 1][1]) best = { st, segs };
        }
        if (!best) { finish(null, opReady); continue; }
        book(lanes.get(best.st.id)!, best.segs);
        const start = best.segs[0][0];
        const end = best.segs[best.segs.length - 1][1];
        const status: PlanTask['status'] = job.forecast ? 'forecast' : op.blocked ? 'blocked' : 'planned';
        tasks.push({
          ...base, resourceId: best.st.id, stationCode: best.st.code, start: new Date(start).toISOString(), end: new Date(end).toISOString(),
          statusColor: status === 'blocked' ? STATUS_COLOR.blocked : undefined, status, progress: 0, pinned, late: pinned && start < opReady,
          minutes: op.std,
          tooltip: `${op.name}\n${job.serial} · ${job.order.orderNo}\n${fmt(start)} → ${fmt(end)} · ${op.std} min${pinned ? '\nPinned by the planner' : ''}${op.pin?.employee ? `\n${op.pin.employee}` : ''}${job.forecast ? '\nForecast: order not released yet' : ''}`,
        });
        finish(id, end);
      }
    }

    // ── orders: projected finish against the due date
    const jobsByOrder = new Map<string, { order: OrderRow; jobs: Job[] }>();
    for (const j of jobs) {
      const cur = jobsByOrder.get(j.order.id) ?? { order: j.order, jobs: [] };
      cur.jobs.push(j);
      jobsByOrder.set(j.order.id, cur);
    }
    const orders = [...jobsByOrder.values()].map(({ order, jobs: js }) => {
      const own = tasks.filter((t) => t.orderId === order.id);
      const finish = own.length ? Math.max(...own.map((t) => +new Date(t.end))) : null;
      const start = own.filter((t) => t.status !== 'done').length ? Math.min(...own.filter((t) => t.status !== 'done').map((t) => +new Date(t.start))) : null;
      const dueAt = order.fatDate ?? order.plannedEnd;
      const late = !!(finish && dueAt && finish > dueAt.getTime());
      const remainingMin = js.reduce((a, j) => a + j.ops.filter((o) => o.status !== 'COMPLETED' && o.status !== 'SKIPPED').reduce((x, o) => x + o.std, 0), 0);
      const totalMin = js.reduce((a, j) => a + j.ops.reduce((x, o) => x + o.std, 0), 0);
      const proj = order.salesOrderLine.salesOrder.project;
      return {
        id: order.id, orderNo: order.orderNo, jobNo: order.jobNo, status: order.status, priority: order.priority, units: js.length, forecast: js.every((j) => j.forecast),
        project: proj.code, projectName: proj.name, customer: proj.customer.name, customerAr: proj.customer.nameAr, family: order.family.code,
        due: dueAt?.toISOString() ?? null, plannedStart: order.plannedStart?.toISOString() ?? null,
        start: start ? new Date(start).toISOString() : null, finish: finish ? new Date(finish).toISOString() : null, late,
        slackDays: finish && dueAt ? round1((dueAt.getTime() - finish) / DAY) : null,
        remainingHours: round1(remainingMin / 60), progress: totalMin ? Math.round(((totalMin - remainingMin) / totalMin) * 100) : 0,
        color: orderColor(order.id), shortage: !!order.etaPurchased && !order.materialReadyAt,
      };
    }).sort((a, b) => Number(b.late) - Number(a.late) || (a.due ?? '9').localeCompare(b.due ?? '9'));

    const demand = orders.filter((o) => o.finish).map((o) => ({ id: `d:${o.id}`, orderKey: o.orderNo, color: o.color, dueDate: o.due, finish: o.finish!, late: o.late, label: `${o.orderNo} due ${o.due ? fmt(+new Date(o.due)) : '—'}` }));
    const supply = [...jobsByOrder.values()].flatMap(({ order }) => [
      order.etaPurchased && !order.materialReadyAt ? { id: `s:${order.id}:eta`, date: order.etaPurchased.toISOString(), color: '#f59e0b', label: `${order.orderNo}: purchased material ETA` } : null,
      order.edcSteelParts && !order.materialReadyAt ? { id: `s:${order.id}:edc`, date: order.edcSteelParts.toISOString(), color: '#0ea5e9', label: `${order.orderNo}: steel parts expected` } : null,
    ].filter((x): x is NonNullable<typeof x> => !!x));

    // ── load: next 10 working days by area and by station
    let horizonEnd = now;
    for (let d = cal.dayIndex(now), n = 0; n < 10 && d < cal.dayIndex(now) + 60; d++) {
      const w = cal.windows(d);
      if (w.length) { n++; horizonEnd = w[w.length - 1][1]; }
    }
    const horizonH = cal.hours(now, horizonEnd);
    const loadOf = (lane: Lane) => lane.bookings.reduce((a, b) => a + Math.max(0, Math.min(b.e, horizonEnd) - Math.max(b.s, now)), 0) / 3_600_000;
    const stationLoad = stations.map((s) => {
      const booked = loadOf(lanes.get(s.id)!);
      const capacity = horizonH * Math.max(1, s.capacity);
      return { stationId: s.id, code: s.code, area: s.area.code, bookedH: round1(booked), capacityH: round1(capacity), utilization: capacity ? Math.round((booked / capacity) * 100) : 0 };
    });
    const areaMap = new Map<string, { area: string; name: string; nameAr: string | null; bookedH: number; capacityH: number; stations: number }>();
    for (const s of stations) {
      const l = stationLoad.find((x) => x.stationId === s.id)!;
      const cur = areaMap.get(s.area.code) ?? { area: s.area.code, name: s.area.name, nameAr: s.area.nameAr, bookedH: 0, capacityH: 0, stations: 0 };
      cur.bookedH += l.bookedH; cur.capacityH += l.capacityH; cur.stations++;
      areaMap.set(s.area.code, cur);
    }
    const load = {
      horizonDays: 10,
      areas: [...areaMap.values()].map((a) => ({ ...a, bookedH: round1(a.bookedH), capacityH: round1(a.capacityH), utilization: a.capacityH ? Math.round((a.bookedH / a.capacityH) * 100) : 0 })),
      stations: stationLoad,
    };

    const open = tasks.filter((t) => t.status !== 'done');
    const kpis = {
      units: jobs.filter((j) => !j.forecast).length,
      forecastUnits: jobs.filter((j) => j.forecast).length,
      openOperations: open.length,
      remainingHours: round1(open.reduce((a, t) => a + t.minutes, 0) / 60),
      lateOrders: orders.filter((o) => o.late).length,
      onTimeOrders: orders.filter((o) => !o.late && o.due).length,
      pinned: tasks.filter((t) => t.pinned).length,
      conflicts: tasks.filter((t) => t.late).length,
      blocked: tasks.filter((t) => t.status === 'blocked').length,
      busiestArea: [...load.areas].sort((a, b) => b.utilization - a.utilization)[0] ?? null,
      lastFinish: orders.reduce<string | null>((a, o) => (o.finish && (!a || o.finish > a) ? o.finish : a), null),
    };

    const resources = stations.map((s) => ({ id: s.id, name: s.code, sub: `${s.name} · ${s.area.code}`, area: s.area.code, areaName: s.area.name, areaNameAr: s.area.nameAr, capacity: s.capacity, type: s.type }));
    return {
      timeZone, workDays, cal, resources, tasks, orders, demand, supply, load, kpis,
      jobsByOrder: [...jobsByOrder.values()],
    };
  }
}
