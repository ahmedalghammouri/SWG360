import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { type Actor, factoryOf, requirePermission, round1 } from './common';
import { DAY, WorkCalendar, loadJobs, type Job as EngineJob, type JobOp, type Lane } from './schedule.engine';

export { WorkCalendar } from './schedule.engine';
export type { JobOp } from './schedule.engine';

const OPEN_OPS = ['WAITING', 'READY', 'IN_PROGRESS', 'PAUSED'] as const;
const LIVE_UNITS = ['PLANNED', 'RELEASED', 'KITTED', 'IN_ASSEMBLY', 'INSPECTED', 'IN_TEST', 'ON_HOLD', 'TESTED', 'FAT_PASSED', 'RELEASED_FOR_DISPATCH'] as const;
const ORDER_COLORS = ['#1f8a5c', '#2a78d6', '#f5b800', '#e34948', '#7c5cd6', '#0ea5a4', '#eb6834', '#64748b', '#c026d3', '#65a30d'];

// ───────────────────────────────────────────────────────────── engine types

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

export type OrderRow = Prisma.ProductionOrderGetPayload<{ select: typeof ORDER_SELECT }>;
const ORDER_SELECT = {
  id: true, orderNo: true, jobNo: true, itemNo: true, status: true, priority: true, quantity: true,
  plannedStart: true, plannedEnd: true, fatDate: true, releasedAt: true, materialReadyAt: true, etaPurchased: true, edcSteelParts: true, prepStatus: true, holdReason: true,
  family: { select: { code: true, name: true } },
  salesOrderLine: { select: { salesOrder: { select: { project: { select: { code: true, name: true, customer: { select: { name: true, nameAr: true } } } } } } } },
} satisfies Prisma.ProductionOrderSelect;

const OP_SELECT = {
  id: true, opNo: true, name: true, nameAr: true, status: true, stdMinutes: true, actualMinutes: true, startedAt: true, completedAt: true, routingOperationId: true,
  stationId: true, areaId: true, department: true, clientStep: true, blockedReason: true,
  stage: { select: { code: true, name: true, nameAr: true, color: true, sortOrder: true } },
  routingOperation: { select: { areaType: true, stationType: true, parallelGroup: true, isHoldPoint: true } },
  taskAssignments: { where: { isActive: true }, select: { id: true, plannedStart: true, stationId: true, pinned: true, employeeId: true, employee: { select: { name: true, employeeNo: true } } }, orderBy: { updatedAt: 'desc' as const }, take: 1 },
} satisfies Prisma.PanelOperationSelect;

export type Job = EngineJob<OrderRow>;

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
    // A planner's move makes the step the planner's own pin, no longer part of an approved day plan.
    const data = { plannedStart: start, plannedMinutes: op.stdMinutes, pinned: true, frozenAt: null, stationId: stationId ?? current?.stationId ?? null, assignedById: user.id, note: body.note ?? current?.note ?? null };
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
    const res = await this.prisma.taskAssignment.updateMany({ where: { factoryId, operationId, isActive: true, pinned: true }, data: { pinned: false, plannedStart: null, frozenAt: null } });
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

  /** The plan as the Gantt shows it: every open and planned unit loaded on the stations at standard times. */
  async compute(factoryId: string, now = Date.now()) {
    return this.planModel(await this.loadModel(factoryId, now));
  }

  /**
   * What the engine loads, read from the records: the stations and their
   * calendars, every released unit with open work and every unit still to be
   * released, in loading order. The forecast reads the same model and changes
   * it (calibrated times, holds, a scenario) before it is loaded.
   */
  async loadModel(factoryId: string, now = Date.now()): Promise<PlanModel> {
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
                select: { id: true, opNo: true, name: true, nameAr: true, stdMinutes: true, department: true, clientStep: true, areaType: true, stationType: true, parallelGroup: true, stage: { select: { code: true, name: true, nameAr: true, color: true, sortOrder: true } } },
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

    stations.sort((a, b) => a.area.sortOrder - b.area.sortOrder || a.code.localeCompare(b.code));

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
          routingOpId: o.routingOperationId,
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
            parallelGroup: r.parallelGroup, blocked: null, pin: null, routingOpId: r.id,
          })),
        });
      }
    }
    jobs.sort(byLoadingOrder);
    return { now, timeZone, cal, copperCal, stations, jobs };
  }

  /** Load the model at standard times and describe the result for the Gantt. */
  planModel(m: PlanModel) {
    const { now, timeZone, cal, copperCal, stations, jobs } = m;
    const workDays = new Set(cal.workDays);

    const orderIndex = new Map<string, number>();
    for (const j of jobs) if (!orderIndex.has(j.order.id)) orderIndex.set(j.order.id, orderIndex.size);
    const orderColor = (id: string) => ORDER_COLORS[(orderIndex.get(id) ?? 0) % ORDER_COLORS.length];

    const tasks: PlanTask[] = [];
    const stageColor = (st: JobOp['stage']) => st.color ?? '#64748b';
    const fmt = (t: number) => new Date(t).toLocaleString('en-GB', { timeZone, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

    const lanes = loadJobs<PlanStation, OrderRow>({ now, stations, jobs, calOf: (op) => (op.department === 'COPPER' ? copperCal : cal) }, {}, (p) => {
      const { job, op } = p;
      const st = p.station;
      if (!st) return;
      const base = {
        id: p.id, jobKey: job.key, color: stageColor(op.stage), orderKey: job.order.orderNo, operationId: op.id, unitId: job.unitId, orderId: job.order.id, opNo: op.opNo,
        name: op.name, nameAr: op.nameAr, stage: op.stage.code, serial: job.serial, department: op.department,
        predecessorId: p.predecessorId, predecessorType: p.predecessorType,
        label: `${job.serial} · ${op.clientStep ?? op.opNo}`,
        resourceId: st.id, stationCode: st.code, start: new Date(p.start).toISOString(), end: new Date(p.end).toISOString(),
      };
      if (p.kind === 'done') {
        tasks.push({ ...base, statusColor: STATUS_COLOR.done, status: 'done', progress: 1, pinned: false, late: false, minutes: op.actual ?? op.std, tooltip: `${op.name}\n${job.serial} · ${job.order.orderNo}\nDone ${fmt(p.start)} → ${fmt(p.end)}` });
      } else if (p.kind === 'live') {
        const status: PlanTask['status'] = op.status === 'PAUSED' ? 'paused' : op.blocked ? 'blocked' : 'running';
        tasks.push({
          ...base, statusColor: STATUS_COLOR[status], status,
          progress: Math.min(0.95, p.worked / Math.max(op.std, 1)), pinned: false, late: false, minutes: op.std,
          tooltip: `${op.name}\n${job.serial} · ${job.order.orderNo}\n${status === 'paused' ? 'Paused' : 'Started'} ${fmt(p.start)} · about ${Math.round(p.remaining)} min to go${op.pin?.employee ? `\n${op.pin.employee}` : ''}`,
        });
      } else {
        const status: PlanTask['status'] = job.forecast ? 'forecast' : op.blocked ? 'blocked' : 'planned';
        tasks.push({
          ...base, statusColor: status === 'blocked' ? STATUS_COLOR.blocked : undefined, status, progress: 0, pinned: p.pinned, late: p.conflict,
          minutes: op.std,
          tooltip: `${op.name}\n${job.serial} · ${job.order.orderNo}\n${fmt(p.start)} → ${fmt(p.end)} · ${op.std} min${p.pinned ? '\nPinned by the planner' : ''}${op.pin?.employee ? `\n${op.pin.employee}` : ''}${job.forecast ? '\nForecast: order not released yet' : ''}`,
        });
      }
    });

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
    const horizonEnd = horizonOf(cal, now, 10);
    const load = loadOf(stations, lanes, cal, now, horizonEnd);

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

export type PlanStation = Prisma.StationGetPayload<{ include: { area: { select: { id: true; code: true; name: true; nameAr: true; type: true; sortOrder: true } } } }>;

/** What the engine loads: stations, calendars and jobs in loading order. */
export interface PlanModel {
  now: number;
  timeZone: string;
  /** the day shift of the mechanical and electrical bays */
  cal: WorkCalendar;
  /** the copper shop's shift */
  copperCal: WorkCalendar;
  stations: PlanStation[];
  jobs: Job[];
}

const dueOf = (o: OrderRow) => (o.fatDate ?? o.plannedEnd)?.getTime() ?? Number.MAX_SAFE_INTEGER;

/** Loading order: work already started first, then order priority, then due date. */
export function byLoadingOrder(a: Job, b: Job): number {
  return Number(b.started) - Number(a.started) ||
    Number(a.forecast) - Number(b.forecast) ||
    (a.order.priority ?? 9) - (b.order.priority ?? 9) ||
    dueOf(a.order) - dueOf(b.order) ||
    a.earliest - b.earliest ||
    a.serial.localeCompare(b.serial);
}

/** The end of the n-th working day from now. */
export function horizonOf(cal: WorkCalendar, now: number, workingDays: number): number {
  let end = now;
  for (let d = cal.dayIndex(now), n = 0; n < workingDays && d < cal.dayIndex(now) + workingDays * 6; d++) {
    const w = cal.windows(d);
    if (w.length) { n++; end = w[w.length - 1][1]; }
  }
  return end;
}

/** Hours booked against hours open, per station and per area, from now to the horizon. */
export function loadOf(stations: PlanStation[], lanes: Map<string, Lane>, cal: WorkCalendar, now: number, horizonEnd: number, capacity?: (s: PlanStation) => number) {
  const horizonH = cal.hours(now, horizonEnd);
  const booked = (lane: Lane | undefined) => (lane ? lane.bookings.reduce((a, b) => a + Math.max(0, Math.min(b.e, horizonEnd) - Math.max(b.s, now)), 0) / 3_600_000 : 0);
  const stationLoad = stations.map((s) => {
    const b = booked(lanes.get(s.id));
    const cap = horizonH * Math.max(1, capacity ? capacity(s) : s.capacity);
    return { stationId: s.id, code: s.code, area: s.area.code, bookedH: round1(b), capacityH: round1(cap), utilization: cap ? Math.round((b / cap) * 100) : 0 };
  });
  const areaMap = new Map<string, { area: string; name: string; nameAr: string | null; bookedH: number; capacityH: number; stations: number }>();
  for (const s of stations) {
    const l = stationLoad.find((x) => x.stationId === s.id)!;
    const cur = areaMap.get(s.area.code) ?? { area: s.area.code, name: s.area.name, nameAr: s.area.nameAr, bookedH: 0, capacityH: 0, stations: 0 };
    cur.bookedH += l.bookedH; cur.capacityH += l.capacityH; cur.stations++;
    areaMap.set(s.area.code, cur);
  }
  return {
    horizonDays: 10,
    areas: [...areaMap.values()].map((a) => ({ ...a, bookedH: round1(a.bookedH), capacityH: round1(a.capacityH), utilization: a.capacityH ? Math.round((a.bookedH / a.capacityH) * 100) : 0 })),
    stations: stationLoad,
  };
}
