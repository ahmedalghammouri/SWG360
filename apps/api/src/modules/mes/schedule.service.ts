import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { say } from '../../common/say';
import { type Actor, factoryOf, requirePermission, round1 } from './common';
import { DAY, MIN, WorkCalendar, clockMin, loadJobs, shiftOf, type EngineOptions, type Job as EngineJob, type JobOp, type LabourPool, type Lane, type ShiftDef } from './schedule.engine';
import { optimiseSequence, scoreOf, type RuleCode, type SeqOrder, type SeqScore } from './schedule.optimise';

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
  /** why a step still to do starts when it does */
  why?: StepWhy;
}

/**
 * Why a planned step starts when it does: the instants the engine went through
 * (the step before ends, the step may be asked for, the plant is open, the
 * station is free) and what the last wait was for.
 */
export interface StepWhy {
  /** the step before ends; for a first step, when the unit may start */
  ready: string;
  /** from when the step looked for a station: a planned start, a material date or a hand-over moved it on */
  asked: string;
  /** when it would have started had its station been free: later than `asked` over a night, a break or days off */
  free: string;
  first: boolean;
  cause: 'PINNED' | 'PEOPLE' | 'BUSY' | 'CLOSED' | 'DATE' | 'FLOW';
  /** the units that hold the station while this one waits for it */
  behind?: string[];
}

const STATUS_COLOR: Record<PlanTask['status'], string> = {
  done: '#64748b', running: '#22c55e', paused: '#f59e0b', blocked: '#ef4444', planned: '', forecast: '',
};

export type OrderRow = Prisma.ProductionOrderGetPayload<{ select: typeof ORDER_SELECT }>;
const ORDER_SELECT = {
  id: true, orderNo: true, jobNo: true, itemNo: true, status: true, priority: true, quantity: true, planRank: true,
  plannedStart: true, plannedEnd: true, fatDate: true, releasedAt: true, materialReadyAt: true, etaPurchased: true, edcSteelParts: true, prepStatus: true, holdReason: true,
  family: { select: { code: true, name: true } },
  salesOrderLine: { select: { salesOrder: { select: { project: { select: { code: true, name: true, customer: { select: { name: true, nameAr: true } } } } } } } },
} satisfies Prisma.ProductionOrderSelect;

const OP_SELECT = {
  id: true, opNo: true, name: true, nameAr: true, status: true, stdMinutes: true, actualMinutes: true, startedAt: true, completedAt: true, routingOperationId: true,
  stationId: true, areaId: true, department: true, clientStep: true, blockedReason: true,
  stage: { select: { code: true, name: true, nameAr: true, color: true, sortOrder: true } },
  routingOperation: { select: { areaType: true, stationType: true, parallelGroup: true, isHoldPoint: true, skillId: true, minSkillLevel: true } },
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
      sequence: r.sequence,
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

  // ───────────────────────────────────────────────────────────── auto-schedule

  /**
   * Auto-schedule proposal: a better loading sequence of the open work orders,
   * if there is one, with what it gains. Nothing is saved. Every sequence is
   * measured by loading the plant with the same engine, the same calendars,
   * people, stops and pins as the plan on the screen, so the figures shown are
   * the figures the plan will have once the sequence is approved.
   */
  async optimise(user: Actor) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const started = Date.now();
    const m = await this.loadModel(factoryId, started);
    const state = sequenceState(m);
    const current = orderSequence(m.jobs);
    const rows = new Map(m.jobs.map((j) => [j.order.id, j.order]));
    const seqOrders = seqOrdersOf(m.jobs);
    const r = optimiseSequence(seqOrders, current, (seq) => finishesOf(m, seq), { now: m.now });
    const place = new Map(current.map((id, i) => [id, i + 1]));
    const side = (id: string, finish: Map<string, number>) => {
      const o = rows.get(id)!;
      const f = finish.get(id) ?? null;
      const due = dueOf(o) === Number.MAX_SAFE_INTEGER ? null : dueOf(o);
      return { finish: f ? new Date(f).toISOString() : null, slackDays: f && due ? round1((due - f) / DAY) : null, late: !!(f && due && f > due) };
    };
    return {
      generatedAt: new Date(started).toISOString(),
      tookMs: Date.now() - started,
      evaluated: r.evaluated,
      cutShort: r.cutShort,
      improved: r.improved,
      from: r.from,
      moved: r.moved,
      mode: state.mode,
      before: scoreView(r.before),
      after: scoreView(r.after),
      rules: r.rules.map((x) => ({ code: x.code, chosen: x.chosen, ...scoreView(x.score) })),
      sequence: r.sequence,
      orders: r.sequence.map((id, i) => {
        const o = rows.get(id)!;
        const proj = o.salesOrderLine.salesOrder.project;
        const jobs = m.jobs.filter((j) => j.order.id === id);
        return {
          id, orderNo: o.orderNo, jobNo: o.jobNo, status: o.status, priority: o.priority, units: jobs.length, forecast: jobs.every((j) => j.forecast),
          project: proj.code, customer: proj.customer.name, customerAr: proj.customer.nameAr,
          due: dueOf(o) === Number.MAX_SAFE_INTEGER ? null : new Date(dueOf(o)).toISOString(),
          placeBefore: place.get(id)!, placeAfter: i + 1,
          before: side(id, r.finishBefore), after: side(id, r.finishAfter),
        };
      }),
    };
  }

  /**
   * Approve a loading sequence: every open order gets its place, the plan is
   * loaded in that sequence from now on, and who approved it, when and what it
   * gained is kept. An order that is not in the list keeps the place the
   * standard rule gives it.
   */
  async applySequence(user: Actor, body: { orderIds?: unknown; from?: unknown }) {
    requirePermission(user, 'production:write');
    const factoryId = factoryOf(user);
    const asked = Array.isArray(body.orderIds) ? [...new Set(body.orderIds.filter((x): x is string => typeof x === 'string'))] : [];
    if (!asked.length) throw new BadRequestException(say`Give the work orders in the sequence to load them in`);
    const m = await this.loadModel(factoryId);
    const current = orderSequence(m.jobs);
    const open = new Set(current);
    const kept = asked.filter((id) => open.has(id));
    if (!kept.length) throw new ConflictException(say`None of these work orders is open any more: run the auto-schedule again`);
    // An order released since the proposal was made stands where the standard rule puts it, after the ones it follows now.
    const sequence = [...kept];
    for (const id of current) {
      if (sequence.includes(id)) continue;
      const after = current.slice(0, current.indexOf(id)).reverse().find((x) => sequence.includes(x));
      sequence.splice(after ? sequence.indexOf(after) + 1 : 0, 0, id);
    }
    const seqOrders = seqOrdersOf(m.jobs);
    const before = scoreOfSequence(m, seqOrders, current);
    const after = scoreOfSequence(m, seqOrders, sequence);
    const me = await this.prisma.user.findUnique({ where: { id: user.id }, select: { name: true, nameAr: true } });
    const approved: ApprovedSequence = {
      at: new Date().toISOString(), byId: user.id, byName: me?.name ?? user.name ?? null, byNameAr: me?.nameAr ?? null, orders: sequence.length,
      from: RULE_CODES.includes(body.from as RuleCode) ? (body.from as RuleCode) : 'CURRENT',
      before: scoreView(before), after: scoreView(after),
    };
    const f = await this.prisma.factory.findUnique({ where: { id: factoryId }, select: { settings: true } });
    const settings = { ...((f?.settings ?? {}) as Record<string, unknown>) };
    settings.schedule = { ...((settings.schedule ?? {}) as Record<string, unknown>), sequence: approved };
    await this.prisma.$transaction([
      this.prisma.productionOrder.updateMany({ where: { factoryId, planRank: { not: null }, id: { notIn: sequence } }, data: { planRank: null } }),
      ...sequence.map((id, i) => this.prisma.productionOrder.updateMany({ where: { id, factoryId }, data: { planRank: i + 1 } })),
      this.prisma.factory.update({ where: { id: factoryId }, data: { settings: settings as Prisma.InputJsonValue } }),
    ]);
    await this.prisma.auditLog.create({
      data: { factoryId, userId: user.id, action: 'SCHEDULE_SEQUENCE', module: 'production', entityType: 'Factory', entityId: factoryId, oldValues: { ...approved.before, sequence: current.map((id) => m.jobs.find((j) => j.order.id === id)!.order.orderNo) }, newValues: { ...approved.after, sequence: sequence.map((id) => m.jobs.find((j) => j.order.id === id)!.order.orderNo) } },
    }).catch(() => undefined);
    return { ...approved, mode: 'APPROVED' as const };
  }

  /** Go back to the standard loading rule: work in hand first, then priority, then due date. */
  async resetSequence(user: Actor) {
    requirePermission(user, 'production:write');
    const factoryId = factoryOf(user);
    const f = await this.prisma.factory.findUnique({ where: { id: factoryId }, select: { settings: true } });
    const settings = { ...((f?.settings ?? {}) as Record<string, unknown>) };
    const schedule = { ...((settings.schedule ?? {}) as Record<string, unknown>) };
    const was = schedule.sequence ?? null;
    delete schedule.sequence;
    settings.schedule = schedule;
    const [cleared] = await this.prisma.$transaction([
      this.prisma.productionOrder.updateMany({ where: { factoryId, planRank: { not: null } }, data: { planRank: null } }),
      this.prisma.factory.update({ where: { id: factoryId }, data: { settings: settings as Prisma.InputJsonValue } }),
    ]);
    await this.prisma.auditLog.create({
      data: { factoryId, userId: user.id, action: 'SCHEDULE_SEQUENCE_RESET', module: 'production', entityType: 'Factory', entityId: factoryId, oldValues: (was ?? {}) as Prisma.InputJsonValue, newValues: { orders: cleared.count } },
    }).catch(() => undefined);
    return { mode: 'STANDARD' as const, cleared: cleared.count };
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
    const m = await this.loadModel(factoryId, now);
    return { ...this.planModel(m), sequence: sequenceState(m) };
  }

  /**
   * What the engine loads, read from the records: the stations and their
   * calendars, every released unit with open work and every unit still to be
   * released, in loading order. The forecast reads the same model and changes
   * it (calibrated times, holds, a scenario) before it is loaded.
   */
  async loadModel(factoryId: string, now = Date.now()): Promise<PlanModel> {
    const [factory, stations, patterns, units, plannedOrders, capacity] = await Promise.all([
      this.prisma.factory.findUnique({ where: { id: factoryId }, select: { timezone: true, workWeek: true, settings: true } }),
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
                select: { id: true, opNo: true, name: true, nameAr: true, stdMinutes: true, department: true, clientStep: true, areaType: true, stationType: true, parallelGroup: true, skillId: true, minSkillLevel: true, stage: { select: { code: true, name: true, nameAr: true, color: true, sortOrder: true } } },
                orderBy: { opNo: 'asc' },
              },
            },
          },
        },
      }),
      this.capacityRows(factoryId, now),
    ]);
    const timeZone = factory?.timezone || 'Asia/Riyadh';
    const cals = calendarsOf(timeZone, factory?.workWeek ?? null, patterns, capacity.overtime);
    const cal = cals.calFor(null);
    const copperCal = cals.calFor('COPPER');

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
          skill: skillKey(o.routingOperation.skillId, o.routingOperation.minSkillLevel),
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
            parallelGroup: r.parallelGroup, blocked: null, pin: null, routingOpId: r.id, skill: skillKey(r.skillId, r.minSkillLevel),
          })),
        });
      }
    }
    jobs.splice(0, jobs.length, ...inLoadingOrder(jobs));

    // ── people: who can do the steps that ask for a skill, by the shift they work
    const planning = ((factory?.settings ?? {}) as { schedule?: { labour?: boolean; sequence?: ApprovedSequence } }).schedule;
    const labourOn = planning?.labour !== false;
    const needed = new Set(jobs.flatMap((j) => j.ops.map((o) => o.skill).filter((k): k is string => !!k)));
    const labour = labourOn ? labourPools(needed, capacity.people, cals, now) : new Map<string, LabourPool>();

    // ── stations stopped now, or booked to stop: an open breakdown keeps its station closed until it is expected back
    const down = stopsOf(capacity.downs, stations, now, { cal, copperCal }, capacity.typicalDown);
    return { now, timeZone, cal, copperCal, calFor: cals.calFor, stations, jobs, labour, labourOn, down, extraShifts: cals.extraShifts.map((p) => p.code), overtime: capacity.overtime.length, approved: planning?.sequence ?? null };
  }

  /** What capacity is read from besides the stations: planned overtime, people and their skills, stops. */
  private async capacityRows(factoryId: string, now: number) {
    const today = new Date(Math.floor(now / DAY) * DAY - DAY);
    const [overtime, people, downs, closed] = await Promise.all([
      this.prisma.overtimeWindow.findMany({ where: { factoryId, isActive: true, toDate: { gte: today }, fromDate: { lte: new Date(now + 180 * DAY) } }, orderBy: { fromDate: 'asc' } }),
      this.prisma.employee.findMany({
        where: { factoryId, isActive: true, employeeSkills: { some: {} } },
        select: { id: true, department: true, shiftPatternId: true, employeeSkills: { select: { skillId: true, level: true, validUntil: true } } },
      }),
      this.prisma.machineDowntime.findMany({
        where: { factoryId, startAt: { lt: new Date(now + 60 * DAY) }, OR: [{ endAt: null }, { endAt: { gt: new Date(now) } }] },
        select: { id: true, machineId: true, stationId: true, areaId: true, kind: true, startAt: true, endAt: true, expectedEndAt: true, note: true, machine: { select: { code: true } } },
      }),
      this.prisma.machineDowntime.findMany({ where: { factoryId, endAt: { not: null }, startAt: { gte: new Date(now - 365 * DAY) } }, select: { kind: true, minutes: true, startAt: true, endAt: true }, take: 2000, orderBy: { startAt: 'desc' } }),
    ]);
    const byKind = new Map<string, number[]>();
    for (const d of closed) {
      const m = d.minutes ?? (d.endAt ? (+d.endAt - +d.startAt) / MIN : null);
      if (m == null || m <= 0) continue;
      byKind.set(d.kind, [...(byKind.get(d.kind) ?? []), m]);
    }
    const typicalDown = new Map([...byKind].filter(([, l]) => l.length >= 3).map(([k, l]) => { const x = [...l].sort((a, b) => a - b); return [k, x[Math.floor(x.length / 2)]] as [string, number]; }));
    return { overtime, people, downs, typicalDown };
  }

  /** Load the model at standard times and describe the result for the Gantt. */
  planModel(m: PlanModel) {
    const { now, timeZone, cal, stations, jobs } = m;
    const workDays = new Set(cal.workDays);

    const orderIndex = new Map<string, number>();
    for (const j of jobs) if (!orderIndex.has(j.order.id)) orderIndex.set(j.order.id, orderIndex.size);
    const orderColor = (id: string) => ORDER_COLORS[(orderIndex.get(id) ?? 0) % ORDER_COLORS.length];

    const tasks: PlanTask[] = [];
    const stageColor = (st: JobOp['stage']) => st.color ?? '#64748b';
    const fmt = (t: number) => new Date(t).toLocaleString('en-GB', { timeZone, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

    const waits: Array<{ task: PlanTask; from: number; to: number }> = [];
    const lanes = loadJobs<PlanStation, OrderRow>({ now, stations, jobs, calOf: (op) => m.calFor(op.department) }, engineOptions(m), (p) => {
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
        const gap = (a: number, b: number) => b - a > MIN;
        const why: StepWhy = {
          ready: new Date(p.ready).toISOString(), asked: new Date(p.asked).toISOString(), free: new Date(p.free).toISOString(), first: !p.predecessorId,
          cause: p.pinned ? 'PINNED' : p.waitedForPeople ? 'PEOPLE' : gap(p.free, p.start) ? 'BUSY' : gap(p.asked, p.free) ? 'CLOSED' : gap(p.ready, p.asked) ? 'DATE' : 'FLOW',
        };
        tasks.push({
          ...base, statusColor: status === 'blocked' ? STATUS_COLOR.blocked : undefined, status, progress: 0, pinned: p.pinned, late: p.conflict,
          minutes: op.std, why,
          tooltip: `${op.name}\n${job.serial} · ${job.order.orderNo}\n${fmt(p.start)} → ${fmt(p.end)} · ${op.std} min${p.pinned ? '\nPinned by the planner' : ''}${p.waitedForPeople ? '\nWaits for a qualified person on shift' : ''}${op.pin?.employee ? `\n${op.pin.employee}` : ''}${job.forecast ? '\nForecast: order not released yet' : ''}`,
        });
        if (why.cause === 'BUSY') waits.push({ task: tasks[tasks.length - 1], from: p.free, to: p.start });
      }
    });

    // ── a step that waits for its station: the units that hold the station meanwhile
    if (waits.length) {
      const byStation = new Map<string, PlanTask[]>();
      for (const t of tasks) if (t.status !== 'done') byStation.set(t.resourceId, [...(byStation.get(t.resourceId) ?? []), t]);
      for (const w of waits) {
        const others = (byStation.get(w.task.resourceId) ?? []).filter((t) => t.id !== w.task.id && t.jobKey !== w.task.jobKey && +new Date(t.start) < w.to && +new Date(t.end) > w.from);
        w.task.why!.behind = [...new Set(others.sort((a, b) => a.end.localeCompare(b.end)).map((t) => t.serial))].slice(0, 4);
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

/** A station or machine that does no work for a stretch: an open stop until it is expected back, or a stop booked ahead. */
export interface PlanDown { id: string; code: string; machine: boolean; kind: string; since: number; from: number; to: number; expected: boolean; note: string | null; downtimeId: string }

/** What the engine loads: stations, calendars and jobs in loading order. */
export interface PlanModel {
  now: number;
  timeZone: string;
  /** the working hours of the mechanical and electrical bays: the day shift, the other shifts planned for every department, overtime */
  cal: WorkCalendar;
  /** the copper shop's working hours */
  copperCal: WorkCalendar;
  /** the working hours of one department (the shifts and the overtime planned for it) */
  calFor: (department: string | null | undefined) => WorkCalendar;
  stations: PlanStation[];
  jobs: Job[];
  /** qualified people by the skill and level steps ask for, by shift */
  labour: Map<string, LabourPool>;
  /** whether the plant plans with its people (settings.schedule.labour, on unless turned off) */
  labourOn: boolean;
  down: PlanDown[];
  /** codes of the shifts planned besides the main ones */
  extraShifts: string[];
  /** planned overtime windows from yesterday on */
  overtime: number;
  /** the loading sequence a planner approved from the auto-schedule, while orders still carry it */
  approved: ApprovedSequence | null;
}

/** Who approved a loading sequence, when, and what the plan gained by it. */
export interface ApprovedSequence {
  at: string;
  byId: string;
  byName: string | null;
  /** The same person in Arabic, when the user record holds it. A sequence approved before this was kept has none. */
  byNameAr?: string | null;
  orders: number;
  from: RuleCode;
  before: ReturnType<typeof scoreView>;
  after: ReturnType<typeof scoreView>;
}

const RULE_CODES: RuleCode[] = ['CURRENT', 'EDD', 'PRIORITY_EDD', 'SLACK', 'CRITICAL_RATIO', 'PLAN_SLACK'];

/** What the engine is given besides the stations and the jobs: the stops and the people. */
export function engineOptions(m: PlanModel): EngineOptions<PlanStation, OrderRow> {
  return { closed: m.down.filter((d) => !d.machine).map((d) => ({ stationId: d.id, from: d.from, to: d.to })), labour: m.labour };
}

/** The work orders in the sequence their units are loaded in. */
export function orderSequence(jobs: Job[]): string[] {
  return [...new Set(jobs.map((j) => j.order.id))];
}

/** The jobs loaded in a sequence of orders: the units of one order keep the standard rule among themselves. */
export function jobsInSequence(jobs: Job[], sequence: string[]): Job[] {
  const place = new Map(sequence.map((id, i) => [id, i]));
  const at = (j: Job) => place.get(j.order.id) ?? sequence.length;
  return [...jobs].sort((a, b) => at(a) - at(b) || byLoadingOrder(a, b));
}

/** When every order finishes with its units loaded in this sequence. */
export function finishesOf(m: PlanModel, sequence: string[]): Map<string, number> {
  const finish = new Map<string, number>();
  loadJobs<PlanStation, OrderRow>({ now: m.now, stations: m.stations, jobs: jobsInSequence(m.jobs, sequence), calOf: (op) => m.calFor(op.department) }, engineOptions(m), (p) => {
    if (!p.station) return;
    const id = p.job.order.id;
    if (p.end > (finish.get(id) ?? 0)) finish.set(id, p.end);
  });
  return finish;
}

function seqOrdersOf(jobs: Job[]): SeqOrder[] {
  const by = new Map<string, SeqOrder>();
  for (const j of jobs) {
    const due = dueOf(j.order);
    const cur = by.get(j.order.id) ?? { id: j.order.id, priority: j.order.priority ?? 3, due: due === Number.MAX_SAFE_INTEGER ? null : due, remaining: 0 };
    cur.remaining += j.ops.filter((o) => o.status !== 'COMPLETED' && o.status !== 'SKIPPED').reduce((a, o) => a + o.std, 0);
    by.set(j.order.id, cur);
  }
  return [...by.values()];
}

function scoreOfSequence(m: PlanModel, orders: SeqOrder[], sequence: string[]): SeqScore {
  return scoreOf(orders, finishesOf(m, sequence));
}

/** A score as the screen and the audit trail read it. */
function scoreView(s: SeqScore) {
  return {
    lateOrders: s.lateOrders, lateDays: round1(s.lateDays), atRisk: s.atRisk,
    minSlackDays: s.minSlackDays == null ? null : round1(s.minSlackDays),
    lastFinish: s.lastFinish ? new Date(s.lastFinish).toISOString() : null,
  };
}

/** Whether the plan is loaded by the standard rule or in a sequence a planner approved. */
function sequenceState(m: PlanModel) {
  const ids = orderSequence(m.jobs);
  const ranked = ids.filter((id) => m.jobs.find((j) => j.order.id === id)!.order.planRank != null).length;
  return {
    mode: ranked ? ('APPROVED' as const) : ('STANDARD' as const),
    orders: ids.length,
    /** orders that came after the sequence was approved: the standard rule places them among the others */
    unranked: ranked ? ids.length - ranked : 0,
    approved: ranked ? m.approved : null,
  };
}

/** Minutes a stop is taken to last while the plant has too few of its own to tell. */
const DOWN_DEFAULT: Record<string, number> = { BREAKDOWN: 240, UNPLANNED: 60, PLANNED: 120 };

type DownRow = { id: string; machineId: string | null; stationId: string | null; areaId: string | null; kind: string; startAt: Date; endAt: Date | null; expectedEndAt: Date | null; note: string | null; machine: { code: string } | null };

/**
 * The stretches stations and machines do no work, from their stop records:
 * an open stop until it is expected back (when someone said), else for as
 * long as stops of its kind have lasted; a stop booked ahead (planned
 * maintenance) for its own dates. A stop of a bay without a station closes
 * every station of the bay.
 */
export function stopsOf(
  rows: DownRow[], stations: Array<{ id: string; code: string; area: { id: string } }>, now: number,
  cals: { cal: WorkCalendar; copperCal: WorkCalendar }, typicalDown: Map<string, number> = new Map(),
): PlanDown[] {
  const typical = (kind: string) => typicalDown.get(kind) ?? DOWN_DEFAULT[kind] ?? 60;
  const down: PlanDown[] = [];
  for (const d of rows) {
    const ids = d.stationId ? [d.stationId] : d.machineId ? [] : d.areaId ? stations.filter((x) => x.area.id === d.areaId).map((x) => x.id) : [];
    const until = (d.endAt ?? d.expectedEndAt)?.getTime() ?? null;
    const from = Math.max(now, +d.startAt);
    const c = d.machineId ? cals.copperCal : cals.cal;
    const to = until && until > now ? until : c.after(now, Math.max(30, typical(d.kind) - Math.max(0, now - +d.startAt) / MIN));
    if (to <= from) continue;
    const base = { kind: d.kind, since: +d.startAt, from, to, expected: !!until && until > now, note: d.note, downtimeId: d.id };
    if (d.machineId) down.push({ ...base, id: d.machineId, code: d.machine?.code ?? '', machine: true });
    for (const id of ids) down.push({ ...base, id, code: stations.find((x) => x.id === id)?.code ?? '', machine: false });
  }
  return down;
}

/** The pool of people a step takes one person from: the skill and the least level it asks for. */
export const skillKey = (skillId: string | null | undefined, level: number | null | undefined) => (skillId ? `${skillId}:${Math.max(1, level ?? 1)}` : null);

type ShiftRow = { id: string; code: string; startTime: string; endTime: string; breakMinutes: number; workDays: string | null; isActive: boolean; inSchedule: boolean; department: string | null };
type OvertimeRow = { department: string | null; fromDate: Date; toDate: Date; startTime: string; endTime: string };

/** The copper shop works its own shift; every other department works the day shift. */
const isCopper = (department: string | null | undefined) => department === 'COPPER';

/**
 * Working hours by department. The day shift (DAY, else the first shift) is
 * the main shift of every department but the copper shop, whose main shift is
 * CU-1. A shift marked "in the schedule" adds its hours to the department it
 * names, or to every department but the copper shop when it names none.
 * Planned overtime adds hours on its dates to its department, or to all.
 */
export function calendarsOf(timeZone: string, workWeek: string | null, patterns: ShiftRow[], overtime: OvertimeRow[]) {
  const active = patterns.filter((p) => p.isActive);
  const def = (p: ShiftRow | undefined) => (p ? shiftOf(p.workDays ?? workWeek, p.startTime, p.endTime, p.breakMinutes) : shiftOf(workWeek, '07:00', '17:00', 60));
  const dayPat = active.find((p) => p.code === 'DAY') ?? active[0];
  const cuPat = active.find((p) => p.code === 'CU-1') ?? dayPat;
  const extraShifts = active.filter((p) => p.inSchedule && p !== dayPat && p !== cuPat);
  const days = (o: OvertimeRow) => {
    const a = Math.floor(+o.fromDate / DAY), b = Math.floor(+o.toDate / DAY);
    const s = clockMin(o.startTime);
    let e = clockMin(o.endTime);
    if (e <= s) e += 24 * 60;
    return { a, b, s, e };
  };
  const made = new Map<string, WorkCalendar>();
  /** The main shift alone (with overtime): the hours of a person who has no shift of their own. */
  const mainFor = (department: string | null | undefined) => (isCopper(department) ? def(cuPat) : def(dayPat));
  const overtimeFor = (department: string | null | undefined) => {
    const extra = new Map<number, Array<[number, number]>>();
    for (const o of overtime) {
      if (o.department && o.department !== (department ?? '')) continue;
      const { a, b, s, e } = days(o);
      for (let d = a; d <= Math.min(b, a + 366); d++) extra.set(d, [...(extra.get(d) ?? []), [s, e]]);
    }
    return extra;
  };
  const keyOf = (department: string | null | undefined) => {
    if (isCopper(department)) return 'COPPER';
    const own = department && (extraShifts.some((p) => p.department === department) || overtime.some((o) => o.department === department));
    return own ? department! : '';
  };
  const calFor = (department: string | null | undefined): WorkCalendar => {
    const key = keyOf(department);
    let c = made.get(key);
    if (c) return c;
    const shifts: ShiftDef[] = [mainFor(key || null), ...extraShifts.filter((p) => (key === 'COPPER' ? p.department === 'COPPER' : !p.department || p.department === key)).map((p) => def(p))];
    c = WorkCalendar.of(timeZone, shifts, overtimeFor(key || null));
    made.set(key, c);
    return c;
  };
  /** The hours of a person: their own shift, else the main shift of their department; with the overtime of their department. */
  const personCal = (shiftId: string | null, department: string | null) => {
    const own = shiftId ? active.find((p) => p.id === shiftId) : undefined;
    const key = `p:${own?.id ?? (isCopper(department) ? 'cu' : 'day')}:${department ?? ''}`;
    let c = made.get(key);
    if (c) return c;
    c = WorkCalendar.of(timeZone, [own ? def(own) : mainFor(department)], overtimeFor(department));
    made.set(key, c);
    return c;
  };
  return { calFor, personCal, dayPat, cuPat, extraShifts };
}

/**
 * Qualified people for each pool steps ask for (a skill at a level), by the
 * hours they work. A certificate that has run out does not count. A pool with
 * nobody in it is left out: the plant has not recorded who can do the work,
 * so the step is planned on its station alone.
 */
export function labourPools(
  needed: Set<string>,
  people: Array<{ id: string; department: string | null; shiftPatternId: string | null; employeeSkills: Array<{ skillId: string; level: number; validUntil: Date | null }> }>,
  cals: Pick<ReturnType<typeof calendarsOf>, 'personCal'>,
  now: number,
): Map<string, LabourPool> {
  const out = new Map<string, LabourPool>();
  for (const key of needed) {
    const [skillId, lvl] = key.split(':');
    const level = Number(lvl) || 1;
    const byCal = new Map<WorkCalendar, number>();
    for (const p of people) {
      if (!p.employeeSkills.some((s) => s.skillId === skillId && s.level >= level && (!s.validUntil || +s.validUntil > now))) continue;
      const c = cals.personCal(p.shiftPatternId, p.department);
      byCal.set(c, (byCal.get(c) ?? 0) + 1);
    }
    if (byCal.size) out.set(key, { crews: [...byCal].map(([cal, n]) => ({ cal, people: n })) });
  }
  return out;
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

/**
 * The jobs in the order the engine loads them. With no approved sequence it is
 * the standard rule. Once a planner approved one (auto-schedule), the orders
 * that carry a place are loaded in that sequence, and an order without one (it
 * came later) goes ahead of the first of them the standard rule puts it before.
 */
export function inLoadingOrder(jobs: Job[]): Job[] {
  const standard = [...jobs].sort(byLoadingOrder);
  const ranked = standard.filter((j) => j.order.planRank != null).sort((a, b) => a.order.planRank! - b.order.planRank! || byLoadingOrder(a, b));
  if (!ranked.length) return standard;
  const rest = standard.filter((j) => j.order.planRank == null);
  const out: Job[] = [];
  let i = 0;
  for (const r of ranked) {
    while (i < rest.length && byLoadingOrder(rest[i], r) < 0) out.push(rest[i++]);
    out.push(r);
  }
  return out.concat(rest.slice(i));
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
