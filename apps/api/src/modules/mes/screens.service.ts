import { Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma.service';
import { type Actor, factoryOf, requirePermission, round1 } from './common';
import { ProductionService } from './production.service';
import { ScheduleService } from './schedule.service';

const MIN = 60_000;
const OPEN_STEP = ['WAITING', 'READY', 'IN_PROGRESS', 'PAUSED', 'BLOCKED'] as const;
const LIVE_STEP = ['IN_PROGRESS', 'PAUSED', 'BLOCKED'] as const;

type StationState = 'running' | 'paused' | 'blocked' | 'andon' | 'down' | 'planned' | 'idle';

/**
 * The two floor screens besides the desktop:
 *
 * - the station HMI, a fixed screen at a workstation that shows every unit the
 *   station holds at once (one position per unit of its capacity), the people
 *   on them, what comes next, the help calls and the day so far;
 * - the team tablet, carried by a crew from unit to unit, that shows the crew,
 *   who is on what now, the work given to the team or its members, and the
 *   units the team works on.
 *
 * Both read the same records as the shop floor and the twin; nothing is kept
 * on the screen itself.
 */
@Injectable()
export class ScreensService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly production: ProductionService,
    private readonly schedule: ScheduleService,
  ) {}

  /** Today's working day in the plant's calendar: its start, end and the shift window. */
  private async day(factoryId: string, now: number) {
    const { cal, timeZone } = await this.schedule.calendar(factoryId);
    const today = cal.dayIndex(now);
    const dayStart = today * 86_400_000 - cal.offset(now);
    const dayEnd = dayStart + 86_400_000;
    const windows = cal.windows(today);
    const shiftStart = windows[0]?.[0] ?? dayStart;
    const shiftEnd = windows[windows.length - 1]?.[1] ?? dayEnd;
    const working = windows.some(([s, e]) => now >= s && now < e);
    const elapsedPct = shiftEnd > shiftStart ? Math.max(0, Math.min(100, Math.round(((now - shiftStart) / (shiftEnd - shiftStart)) * 100))) : 0;
    return { cal, timeZone, dayStart, dayEnd, shift: { start: new Date(shiftStart).toISOString(), end: new Date(shiftEnd).toISOString(), working, elapsedPct, timeZone } };
  }

  /** How far each unit has gone: steps done of all its steps. */
  private async progressOf(panelIds: string[]) {
    if (!panelIds.length) return new Map<string, { done: number; total: number; pct: number }>();
    const rows = await this.prisma.panelOperation.groupBy({ by: ['panelId', 'status'], where: { panelId: { in: panelIds } }, _count: { _all: true } });
    const out = new Map<string, { done: number; total: number; pct: number }>();
    for (const r of rows) {
      const e = out.get(r.panelId) ?? { done: 0, total: 0, pct: 0 };
      e.total += r._count._all;
      if (r.status === 'COMPLETED' || r.status === 'SKIPPED') e.done += r._count._all;
      out.set(r.panelId, e);
    }
    for (const e of out.values()) e.pct = e.total ? Math.round((e.done / e.total) * 100) : 0;
    return out;
  }

  // ───────────────────────────────────────────────────────────── station HMI

  async stationHmi(user: Actor, key: string) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const st = await this.prisma.station.findFirst({
      where: { factoryId, OR: [{ id: key }, { code: key }] },
      include: { area: { select: { id: true, code: true, name: true, nameAr: true, type: true } } },
    });
    if (!st) throw new NotFoundException('Station not found');
    const now = Date.now();
    const { dayStart, shift } = await this.day(factoryId, now);
    const since = new Date(dayStart);

    const [live, standing, andon, downtime, tools, doneToday, labourToday, ncrsToday, queue] = await Promise.all([
      this.prisma.panelOperation.findMany({
        where: { factoryId, stationId: st.id, status: { in: [...LIVE_STEP] } },
        include: {
          panel: { select: { id: true, serialNo: true, tag: true, jobNo: true, status: true, productionOrder: { select: { orderNo: true, priority: true, plannedEnd: true } }, holds: { where: { status: 'ACTIVE' }, select: { holdNo: true, reason: true } } } },
          stage: { select: { code: true, name: true, nameAr: true, color: true } },
          performedBy: { select: { name: true, nameAr: true } },
          operationLabours: { where: { endAt: null }, select: { type: true, startAt: true, employee: { select: { id: true, name: true, nameAr: true, employeeNo: true } } } },
        },
        orderBy: [{ startedAt: 'asc' }, { opNo: 'asc' }],
      }),
      // units standing at the station between steps
      this.prisma.panelUnit.findMany({
        where: { factoryId, currentStationId: st.id, status: { notIn: ['SHIPPED', 'SCRAPPED'] } },
        select: { id: true, serialNo: true, tag: true, jobNo: true, status: true, productionOrder: { select: { orderNo: true, priority: true, plannedEnd: true } }, holds: { where: { status: 'ACTIVE' }, select: { holdNo: true, reason: true } } },
      }),
      this.prisma.andonCall.findMany({
        where: { factoryId, stationId: st.id, status: { not: 'RESOLVED' } },
        include: { reasonCode: { select: { name: true, nameAr: true } }, panel: { select: { serialNo: true } }, raisedBy: { select: { name: true } }, acknowledgedBy: { select: { name: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.machineDowntime.findFirst({ where: { factoryId, stationId: st.id, endAt: null }, include: { reasonCode: { select: { name: true, nameAr: true } } } }),
      this.prisma.tool.findMany({ where: { factoryId, stationId: st.id, isActive: true }, select: { assetNo: true, name: true, calibrationStatus: true, calibrationDue: true }, orderBy: { assetNo: 'asc' } }),
      this.prisma.panelOperation.findMany({ where: { factoryId, stationId: st.id, status: 'COMPLETED', completedAt: { gte: since } }, select: { stdMinutes: true, actualMinutes: true } }),
      this.prisma.operationLabour.findMany({ where: { factoryId, operation: { stationId: st.id }, startAt: { gte: since } }, select: { type: true, minutes: true, startAt: true, endAt: true, employeeId: true } }),
      this.prisma.ncr.count({ where: { factoryId, operation: { stationId: st.id }, createdAt: { gte: since } } }),
      this.production.stationQueue(user, st.id),
    ]);

    const progress = await this.progressOf([...new Set([...live.map((o) => o.panelId), ...standing.map((u) => u.id)])]);
    const lateOf = (end: Date | null | undefined) => (end ? Math.max(0, Math.floor((now - end.getTime()) / 86_400_000)) : 0);
    const unitOf = (p: { id: string; serialNo: string; tag: string; jobNo: string | null; status: string; productionOrder: { orderNo: string; priority: number; plannedEnd: Date | null }; holds: Array<{ holdNo: string; reason: string }> }) => ({
      id: p.id, serial: p.serialNo, tag: p.tag, jobNo: p.jobNo, status: p.status, orderNo: p.productionOrder.orderNo, priority: p.productionOrder.priority,
      plannedEnd: p.productionOrder.plannedEnd, lateDays: lateOf(p.productionOrder.plannedEnd), holds: p.holds,
      progress: progress.get(p.id) ?? { done: 0, total: 0, pct: 0 },
    });

    // one card per unit at the station, the steps in work on it inside
    const cards = new Map<string, ReturnType<typeof unitOf> & { steps: Array<Record<string, unknown>>; people: Array<{ id: string; name: string; nameAr: string | null; no: string; type: string }> }>();
    for (const o of live) {
      const c = cards.get(o.panelId) ?? { ...unitOf(o.panel), steps: [], people: [] };
      const elapsed = o.actualMinutes ?? (o.startedAt ? Math.round((now - o.startedAt.getTime()) / MIN) : 0);
      c.steps.push({
        operationId: o.id, opNo: o.opNo, name: o.name, nameAr: o.nameAr, clientStep: o.clientStep, stage: o.stage, status: o.status, blockedReason: o.blockedReason,
        startedAt: o.startedAt, elapsed, std: o.stdMinutes, pct: o.stdMinutes ? Math.round((elapsed / o.stdMinutes) * 100) : null,
        by: o.performedBy ? { name: o.performedBy.name, nameAr: o.performedBy.nameAr } : null,
      });
      for (const l of o.operationLabours) if (!c.people.some((p) => p.id === l.employee.id)) c.people.push({ id: l.employee.id, name: l.employee.name, nameAr: l.employee.nameAr, no: l.employee.employeeNo, type: l.type });
      cards.set(o.panelId, c);
    }
    for (const u of standing) if (!cards.has(u.id)) cards.set(u.id, { ...unitOf(u), steps: [], people: [] });
    const units = [...cards.values()];

    // positions: one per unit the station takes at once; units beyond the capacity are shown as waiting at the station
    const capacity = Math.max(1, st.capacity ?? 1);
    const order = (u: (typeof units)[number]) => (u.steps.some((s) => s.status === 'IN_PROGRESS') ? 0 : u.steps.length ? 1 : 2);
    units.sort((a, b) => order(a) - order(b) || a.serial.localeCompare(b.serial));
    const positions = Array.from({ length: capacity }, (_, i) => ({ no: i + 1, unit: units[i] ?? null }));
    const overflow = units.slice(capacity);

    const waiting = queue.queue.filter((q) => !(LIVE_STEP as readonly string[]).includes(q.status) && q.plan.here).slice(0, 8).map((q) => ({
      operationId: q.id, opNo: q.opNo, name: q.name, nameAr: q.nameAr, status: q.status,
      unit: { id: q.panel.id, serial: q.panel.serialNo, tag: q.panel.tag, orderNo: q.panel.productionOrder.orderNo, priority: q.panel.productionOrder.priority, held: q.panel.holds.length > 0 },
      stage: { code: q.stage.code, name: q.stage.name, nameAr: q.stage.nameAr, color: q.stage.color },
      start: q.plan.start, end: q.plan.end, late: q.plan.late, held: q.plan.held,
      assignee: q.assignee ? { name: q.assignee.name, nameAr: q.assignee.nameAr } : null, team: q.team ? { name: q.team.name } : null,
    }));

    const call = andon[0];
    let state: StationState = 'idle';
    const steps = units.flatMap((u) => u.steps);
    if (downtime) state = 'down';
    else if (call) state = 'andon';
    else if (steps.some((s) => s.blockedReason || s.status === 'BLOCKED')) state = 'blocked';
    else if (steps.some((s) => s.status === 'IN_PROGRESS')) state = 'running';
    else if (steps.length) state = 'paused';
    else if (waiting.length) state = 'planned';

    const sumH = (type: string) => round1(labourToday.filter((l) => l.type === type).reduce((a, l) => a + (l.minutes ?? (l.endAt ? 0 : (now - l.startAt.getTime()) / MIN)), 0) / 60);
    const earnedH = round1(doneToday.reduce((a, o) => a + (o.stdMinutes ?? 0), 0) / 60);
    const directH = sumH('DIRECT');
    const timed = doneToday.filter((o) => (o.actualMinutes ?? 0) > 0 && (o.stdMinutes ?? 0) > 0);
    const stdOfDone = timed.reduce((a, o) => a + o.stdMinutes!, 0) / 60;
    const actualH = round1(timed.reduce((a, o) => a + o.actualMinutes!, 0) / 60);
    const busy = positions.filter((p) => p.unit && p.unit.steps.some((s) => s.status === 'IN_PROGRESS')).length;

    return {
      generatedAt: new Date(now).toISOString(),
      shift,
      station: {
        id: st.id, code: st.code, name: st.name, nameAr: st.nameAr, type: st.type, capacity, deviceId: st.deviceId,
        hasScanner: st.hasScanner, hasPrinter: st.hasPrinter, hasCamera: st.hasCamera, area: st.area,
      },
      state,
      positions, overflow, waiting,
      andon: andon.map((a) => ({ id: a.id, status: a.status, reason: a.reasonCode.name, reasonAr: a.reasonCode.nameAr, serial: a.panel?.serialNo ?? null, minutes: Math.round((now - a.createdAt.getTime()) / MIN), raisedBy: a.raisedBy?.name ?? null, answeredBy: a.acknowledgedBy?.name ?? null, note: a.note })),
      downtime: downtime ? { kind: downtime.kind, reason: downtime.reasonCode?.name ?? null, reasonAr: downtime.reasonCode?.nameAr ?? null, minutes: Math.round((now - downtime.startAt.getTime()) / MIN), expectedEndAt: downtime.expectedEndAt } : null,
      tools: tools.map((t) => ({ ...t, dueDays: t.calibrationDue ? Math.floor((t.calibrationDue.getTime() - now) / 86_400_000) : null })),
      today: {
        stepsDone: doneToday.length, earnedH, directH, reworkH: sumH('REWORK'), waitingH: sumH('WAITING'),
        // performance of the steps finished today: their standard time against the time they took
        efficiency: actualH ? Math.round((stdOfDone / actualH) * 100) : null, stdH: round1(stdOfDone), actualH,
        people: new Set(labourToday.map((l) => l.employeeId)).size, ncrs: ncrsToday,
        occupancy: Math.round((units.slice(0, capacity).length / capacity) * 100), busy,
      },
    };
  }

  // ───────────────────────────────────────────────────────────── team tablet

  /** The teams of the plant, for the tablet's choice of team. */
  async teams(user: Actor) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const teams = await this.prisma.team.findMany({
      where: { factoryId, isActive: true },
      select: { id: true, code: true, name: true, area: { select: { code: true, name: true, nameAr: true } }, leader: { select: { name: true, nameAr: true } }, _count: { select: { teamMembers: { where: { toDate: null } } } } },
      orderBy: { code: 'asc' },
    });
    return teams.map((t) => ({ id: t.id, code: t.code, name: t.name, area: t.area, leader: t.leader, members: t._count.teamMembers }));
  }

  async teamBoard(user: Actor, key: string) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const team = await this.prisma.team.findFirst({
      where: { factoryId, OR: [{ id: key }, { code: key }] },
      include: {
        area: { select: { id: true, code: true, name: true, nameAr: true } },
        leader: { select: { id: true } },
        teamMembers: { where: { toDate: null }, include: { employee: { select: { id: true, userId: true, employeeNo: true, name: true, nameAr: true, jobTitle: true, isActive: true } } } },
      },
    });
    if (!team) throw new NotFoundException('Team not found');
    const now = Date.now();
    const { dayStart, dayEnd, shift } = await this.day(factoryId, now);
    const members = team.teamMembers.map((m) => m.employee).filter((e) => e.isActive);
    const ids = members.map((e) => e.id);
    const userIds = members.map((e) => e.userId).filter((x): x is string => !!x);

    const [attendance, open, labourToday, given, calls] = await Promise.all([
      this.prisma.attendance.findMany({ where: { factoryId, employeeId: { in: ids }, clockIn: { gte: new Date(dayStart), lt: new Date(dayEnd) } }, orderBy: { clockIn: 'asc' } }),
      this.prisma.operationLabour.findMany({
        where: { factoryId, employeeId: { in: ids }, endAt: null },
        include: {
          reasonCode: { select: { name: true, nameAr: true } },
          operation: { select: { id: true, opNo: true, name: true, nameAr: true, status: true, stdMinutes: true, startedAt: true, station: { select: { code: true } }, panel: { select: { id: true, serialNo: true, tag: true } } } },
        },
      }),
      this.prisma.operationLabour.findMany({ where: { factoryId, employeeId: { in: ids }, startAt: { gte: new Date(dayStart) } }, select: { employeeId: true, type: true, minutes: true, startAt: true, endAt: true, operationId: true } }),
      this.prisma.taskAssignment.findMany({
        where: { factoryId, isActive: true, OR: [{ teamId: team.id }, { employeeId: { in: ids } }], operation: { status: { in: [...OPEN_STEP] } } },
        include: {
          employee: { select: { id: true, name: true, nameAr: true } },
          station: { select: { code: true } },
          operation: {
            select: {
              id: true, opNo: true, name: true, nameAr: true, status: true, stdMinutes: true, startedAt: true, blockedReason: true,
              station: { select: { code: true } }, area: { select: { code: true } },
              stage: { select: { code: true, name: true, nameAr: true, color: true } },
              panel: { select: { id: true, serialNo: true, tag: true, jobNo: true, productionOrder: { select: { orderNo: true, priority: true } }, holds: { where: { status: 'ACTIVE' }, select: { holdNo: true } } } },
            },
          },
        },
        orderBy: [{ plannedStart: 'asc' }, { sequence: 'asc' }],
        take: 60,
      }),
      this.prisma.andonCall.findMany({
        where: { factoryId, status: { not: 'RESOLVED' }, OR: [{ raisedById: { in: userIds } }, ...(team.areaId ? [{ station: { areaId: team.areaId } }] : [])] },
        include: { reasonCode: { select: { name: true, nameAr: true } }, station: { select: { code: true } }, panel: { select: { serialNo: true } }, acknowledgedBy: { select: { name: true } } },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    const att = new Map<string, (typeof attendance)[number]>();
    for (const a of attendance) if (!att.has(a.employeeId) || !a.clockOut) att.set(a.employeeId, a);
    const sumH = (rows: typeof labourToday, type: string) => round1(rows.filter((l) => l.type === type).reduce((a, l) => a + (l.minutes ?? (l.endAt ? 0 : (now - l.startAt.getTime()) / MIN)), 0) / 60);

    const crew = members.map((e) => {
      const a = att.get(e.id);
      const l = open.find((x) => x.employeeId === e.id);
      const onShift = !!a && !a.clockOut;
      const state = l ? (l.type === 'WAITING' ? 'waiting' : l.type === 'REWORK' ? 'rework' : 'working') : onShift ? 'idle' : 'off';
      const mine = labourToday.filter((x) => x.employeeId === e.id);
      return {
        id: e.id, no: e.employeeNo, name: e.name, nameAr: e.nameAr, jobTitle: e.jobTitle, leader: team.leader?.id === e.id, onShift, clockIn: a?.clockIn ?? null, state,
        now: l ? {
          type: l.type, minutes: Math.round((now - l.startAt.getTime()) / MIN), reason: l.reasonCode?.name ?? null, reasonAr: l.reasonCode?.nameAr ?? null,
          operationId: l.operation.id, opNo: l.operation.opNo, name: l.operation.name, nameAr: l.operation.nameAr, station: l.operation.station?.code ?? null,
          unit: { id: l.operation.panel.id, serial: l.operation.panel.serialNo, tag: l.operation.panel.tag },
        } : null,
        hours: { direct: sumH(mine, 'DIRECT'), rework: sumH(mine, 'REWORK'), waiting: sumH(mine, 'WAITING') },
      };
    }).sort((a, b) => Number(b.leader) - Number(a.leader) || Number(b.onShift) - Number(a.onShift) || a.no.localeCompare(b.no));

    const rank = (s: string) => (s === 'IN_PROGRESS' ? 0 : s === 'PAUSED' ? 1 : s === 'BLOCKED' ? 2 : s === 'READY' ? 3 : 4);
    const seen = new Set<string>();
    const work = given
      .filter((g) => { if (seen.has(g.operationId)) return false; seen.add(g.operationId); return true; })
      .map((g) => ({
        operationId: g.operation.id, opNo: g.operation.opNo, name: g.operation.name, nameAr: g.operation.nameAr, status: g.operation.status, blockedReason: g.operation.blockedReason,
        std: g.operation.stdMinutes, startedAt: g.operation.startedAt, plannedStart: g.plannedStart, stage: g.operation.stage,
        station: g.operation.station?.code ?? g.station?.code ?? null, area: g.operation.area?.code ?? null,
        unit: { id: g.operation.panel.id, serial: g.operation.panel.serialNo, tag: g.operation.panel.tag, jobNo: g.operation.panel.jobNo, orderNo: g.operation.panel.productionOrder.orderNo, priority: g.operation.panel.productionOrder.priority, held: g.operation.panel.holds.length > 0 },
        to: g.employee ? { id: g.employee.id, name: g.employee.name, nameAr: g.employee.nameAr } : null, toTeam: g.teamId === team.id,
      }))
      .sort((a, b) => rank(a.status) - rank(b.status) || (a.plannedStart ? +a.plannedStart : Infinity) - (b.plannedStart ? +b.plannedStart : Infinity) || a.opNo - b.opNo);

    // the units the team is on now or has work on, with how far each has gone
    const unitIds = [...new Set([...work.map((w) => w.unit.id), ...open.map((l) => l.operation.panel.id)])];
    const progress = await this.progressOf(unitIds);
    const unitInfo = new Map<string, { id: string; serial: string; tag: string }>();
    for (const w of work) unitInfo.set(w.unit.id, w.unit);
    for (const l of open) unitInfo.set(l.operation.panel.id, { id: l.operation.panel.id, serial: l.operation.panel.serialNo, tag: l.operation.panel.tag });
    const units = unitIds.map((id) => ({
      ...unitInfo.get(id)!,
      progress: progress.get(id) ?? { done: 0, total: 0, pct: 0 },
      people: crew.filter((c) => c.now?.unit.id === id).map((c) => ({ name: c.name, nameAr: c.nameAr })),
      open: work.filter((w) => w.unit.id === id).length,
    })).sort((a, b) => b.people.length - a.people.length || a.serial.localeCompare(b.serial));

    const doneToday = await this.prisma.panelOperation.count({ where: { factoryId, status: 'COMPLETED', completedAt: { gte: new Date(dayStart) }, id: { in: [...new Set(labourToday.map((l) => l.operationId))] } } });
    const directH = sumH(labourToday, 'DIRECT');

    return {
      generatedAt: new Date(now).toISOString(),
      shift,
      team: { id: team.id, code: team.code, name: team.name, area: team.area, device: `TAB-${team.code}` },
      crew, work, units,
      andon: calls.map((a) => ({ id: a.id, status: a.status, station: a.station.code, reason: a.reasonCode.name, reasonAr: a.reasonCode.nameAr, serial: a.panel?.serialNo ?? null, minutes: Math.round((now - a.createdAt.getTime()) / MIN), answeredBy: a.acknowledgedBy?.name ?? null })),
      today: {
        onShift: crew.filter((c) => c.onShift).length, members: crew.length, working: crew.filter((c) => c.state === 'working' || c.state === 'rework').length,
        directH, reworkH: sumH(labourToday, 'REWORK'), waitingH: sumH(labourToday, 'WAITING'), stepsDone: doneToday,
        open: work.length, running: work.filter((w) => w.status === 'IN_PROGRESS').length,
      },
    };
  }
}
