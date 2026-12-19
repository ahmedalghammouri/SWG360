import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';

import { eventNow, notBefore } from '../../common/event-time';
import { PrismaService } from '../../database/prisma.service';
import { type Actor, can, factoryOf, requirePermission, round1 } from './common';
import { ScheduleService, type PlanTask } from './schedule.service';
import { DispatchService, planDayOf } from './dispatch.service';
import { refusal, say, word } from '../../common/say';

const MIN = 60_000;
const WIP = ['RELEASED', 'KITTED', 'IN_ASSEMBLY', 'INSPECTED', 'IN_TEST', 'ON_HOLD', 'TESTED', 'FAT_PASSED', 'RELEASED_FOR_DISPATCH'] as const;

type StationState = 'running' | 'paused' | 'blocked' | 'andon' | 'down' | 'planned' | 'idle';

/**
 * The shop floor right now: every bay and station with the unit and step in
 * work, who is on it and for how long against standard; the crew on shift and
 * what each person is doing; and today's dispatch list from the schedule, with
 * the person each task is given to.
 */
@Injectable()
export class ShopFloorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly schedule: ScheduleService,
    private readonly dispatch: DispatchService,
  ) {}

  async board(user: Actor) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const now = Date.now();
    const plan = await this.schedule.compute(factoryId, now);
    const cal = plan.cal;
    const today = cal.dayIndex(now);
    const dayStart = today * 86_400_000 - cal.offset(now);
    const dayEnd = dayStart + 86_400_000;
    const windows = cal.windows(today);
    const shiftStart = windows[0]?.[0] ?? dayStart;
    const shiftEnd = windows[windows.length - 1]?.[1] ?? dayEnd;
    const working = windows.some(([s, e]) => now >= s && now < e);

    const [stations, live, attendance, openLabour, labourToday, andon, downtime, assignments, employees, doneToday, units] = await Promise.all([
      this.prisma.station.findMany({ where: { factoryId, isActive: true }, include: { area: true } }),
      this.prisma.panelOperation.findMany({
        where: { factoryId, status: { in: ['IN_PROGRESS', 'PAUSED'] } },
        include: {
          panel: { select: { id: true, serialNo: true, tag: true, productionOrder: { select: { orderNo: true } } } },
          stage: { select: { code: true, name: true, nameAr: true, color: true } },
          performedBy: { select: { name: true, nameAr: true } },
          operationLabours: { where: { endAt: null }, include: { employee: { select: { id: true, name: true, nameAr: true, employeeNo: true } } } },
        },
      }),
      this.prisma.attendance.findMany({ where: { factoryId, clockIn: { gte: new Date(dayStart), lt: new Date(dayEnd) } }, orderBy: { clockIn: 'asc' } }),
      this.prisma.operationLabour.findMany({
        where: { factoryId, endAt: null },
        include: { reasonCode: { select: { name: true, nameAr: true } }, operation: { select: { id: true, opNo: true, name: true, nameAr: true, station: { select: { code: true } }, panel: { select: { serialNo: true } } } } },
      }),
      this.prisma.operationLabour.findMany({ where: { factoryId, startAt: { gte: new Date(dayStart) } }, select: { employeeId: true, type: true, minutes: true, startAt: true, endAt: true } }),
      this.prisma.andonCall.findMany({ where: { factoryId, status: { not: 'RESOLVED' } }, include: { reasonCode: { select: { name: true, nameAr: true } }, panel: { select: { serialNo: true } }, raisedBy: { select: { name: true, nameAr: true } }, acknowledgedBy: { select: { name: true, nameAr: true } } }, orderBy: { createdAt: 'asc' } }),
      this.prisma.machineDowntime.findMany({ where: { factoryId, endAt: null }, include: { reasonCode: { select: { name: true, nameAr: true } }, machine: { select: { code: true, name: true } } } }),
      this.prisma.taskAssignment.findMany({
        where: { factoryId, isActive: true, OR: [{ employeeId: { not: null } }, { teamId: { not: null } }, { frozenAt: { not: null } }], operation: { status: { in: ['WAITING', 'READY', 'IN_PROGRESS', 'PAUSED'] } } },
        select: { operationId: true, frozenAt: true, employee: { select: { id: true, name: true, nameAr: true, employeeNo: true } }, team: { select: { id: true, code: true, name: true } } },
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.employee.findMany({
        where: { factoryId, isActive: true },
        select: {
          id: true, employeeNo: true, name: true, nameAr: true, department: true, jobTitle: true,
          teamMembers: { where: { toDate: null }, select: { team: { select: { code: true, name: true, area: { select: { code: true } } } } }, take: 1 },
          employeeSkills: { select: { level: true, validUntil: true, skill: { select: { code: true, name: true, nameAr: true } } } },
        },
        orderBy: { employeeNo: 'asc' },
      }),
      this.prisma.panelOperation.findMany({ where: { factoryId, status: 'COMPLETED', completedAt: { gte: new Date(dayStart) } }, select: { stdMinutes: true } }),
      this.prisma.panelUnit.count({ where: { factoryId, status: { in: [...WIP] } } }),
    ]);

    const assignedTo = new Map(assignments.filter((a) => a.employee).map((a) => [a.operationId, a.employee!]));
    const teamOf = new Map(assignments.filter((a) => a.team).map((a) => [a.operationId, a.team!]));
    const frozen = new Set(assignments.filter((a) => a.frozenAt).map((a) => a.operationId));
    const openGiven = new Map<string, number>();
    for (const a of assignments) if (a.employee) openGiven.set(a.employee.id, (openGiven.get(a.employee.id) ?? 0) + 1);
    const dayPlan = await this.dispatch.dayPlan(factoryId, now);
    const teams = await this.prisma.team.findMany({ where: { factoryId, isActive: true }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } });
    const minutesSince = (t: Date | null) => (t ? Math.round(cal.between(t.getTime(), now)) : 0);

    // ── stations
    const todayTasks = plan.tasks.filter((t) => +new Date(t.end) > dayStart && +new Date(t.start) < dayEnd && t.status !== 'done');
    const nextTasks = plan.tasks.filter((t) => (t.status === 'planned' || t.status === 'blocked' || t.status === 'forecast') && +new Date(t.end) > now)
      .sort((a, b) => +new Date(a.start) - +new Date(b.start));
    const stationRows = stations
      .sort((a, b) => a.area.sortOrder - b.area.sortOrder || a.code.localeCompare(b.code))
      .map((s) => {
        const cur = live.filter((o) => o.stationId === s.id).map((o) => {
          const elapsed = o.actualMinutes ?? minutesSince(o.startedAt);
          const crew = [...new Map(o.operationLabours.map((l) => [l.employee.id, l.employee])).values()];
          return {
            operationId: o.id, panelId: o.panel.id, serial: o.panel.serialNo, tag: o.panel.tag, orderNo: o.panel.productionOrder.orderNo,
            opNo: o.opNo, name: o.name, nameAr: o.nameAr, clientStep: o.clientStep, stage: o.stage, status: o.status, blockedReason: o.blockedReason,
            startedAt: o.startedAt, elapsed, std: o.stdMinutes ?? null, pct: o.stdMinutes ? Math.round((elapsed / o.stdMinutes) * 100) : null,
            people: crew.length ? crew.map((e) => e.name) : o.performedBy ? [o.performedBy.name] : [],
            peopleAr: crew.length ? crew.map((e) => e.nameAr ?? e.name) : o.performedBy ? [o.performedBy.nameAr ?? o.performedBy.name] : [],
          };
        });
        const call = andon.find((a) => a.stationId === s.id);
        const down = downtime.find((d) => d.stationId === s.id);
        const planned = todayTasks.filter((t) => t.resourceId === s.id);
        const plannedMin = planned.reduce((a, t) => a + Math.max(0, Math.min(+new Date(t.end), shiftEnd) - Math.max(+new Date(t.start), shiftStart)) / MIN, 0);
        const shiftMin = cal.between(shiftStart, shiftEnd) * Math.max(1, s.capacity);
        let state: StationState = 'idle';
        if (down) state = 'down';
        else if (call) state = 'andon';
        else if (cur.some((c) => c.blockedReason)) state = 'blocked';
        else if (cur.some((c) => c.status === 'IN_PROGRESS')) state = 'running';
        else if (cur.length) state = 'paused';
        else if (planned.length) state = 'planned';
        return {
          id: s.id, code: s.code, name: s.name, nameAr: s.nameAr, type: s.type, capacity: s.capacity, area: s.area.code, state,
          current: cur,
          next: nextTasks.filter((t) => t.resourceId === s.id).slice(0, 3).map((t) => ({ taskId: t.id, operationId: t.operationId, serial: t.serial, opNo: t.opNo, name: t.name, nameAr: t.nameAr, start: t.start, end: t.end, status: t.status, assignee: t.operationId ? assignedTo.get(t.operationId)?.name ?? null : null, assigneeAr: t.operationId ? (assignedTo.get(t.operationId)?.nameAr ?? assignedTo.get(t.operationId)?.name ?? null) : null })),
          loadToday: shiftMin ? Math.min(100, Math.round((plannedMin / shiftMin) * 100)) : 0,
          andon: call ? { id: call.id, status: call.status, reason: call.reasonCode.name, reasonAr: call.reasonCode.nameAr, serial: call.panel?.serialNo ?? null, minutes: Math.round((now - call.createdAt.getTime()) / MIN), raisedBy: call.raisedBy, answeredBy: call.acknowledgedBy } : null,
          downtime: down ? { id: down.id, kind: down.kind, reason: down.reasonCode?.name ?? null, reasonAr: down.reasonCode?.nameAr ?? null, machine: down.machine?.code ?? null, minutes: Math.round((now - down.startAt.getTime()) / MIN) } : null,
        };
      });
    const areas = [...new Map(stations.map((s) => [s.area.code, s.area])).values()]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((a) => {
        const rows = stationRows.filter((s) => s.area === a.code);
        return {
          code: a.code, name: a.name, nameAr: a.nameAr, type: a.type,
          stations: rows,
          running: rows.filter((r) => r.state === 'running').length,
          attention: rows.filter((r) => r.state === 'andon' || r.state === 'down' || r.state === 'blocked').length,
          units: new Set(rows.flatMap((r) => r.current.map((c) => c.panelId))).size,
        };
      });

    // ── crew
    const att = new Map<string, (typeof attendance)[number]>();
    for (const a of attendance) if (!att.has(a.employeeId) || !a.clockOut) att.set(a.employeeId, a);
    const crew = employees.map((e) => {
      const a = att.get(e.id);
      const open = openLabour.find((l) => l.employeeId === e.id);
      const mine = labourToday.filter((l) => l.employeeId === e.id);
      const sum = (type: string) => round1(mine.filter((l) => l.type === type).reduce((x, l) => x + (l.minutes ?? (l.endAt ? 0 : minutesSince(l.startAt))), 0) / 60);
      const onShift = !!a && !a.clockOut;
      let state: 'working' | 'rework' | 'waiting' | 'idle' | 'off' = 'off';
      if (open) state = open.type === 'WAITING' ? 'waiting' : open.type === 'REWORK' ? 'rework' : 'working';
      else if (onShift) state = 'idle';
      const team = e.teamMembers[0]?.team;
      const expiring = e.employeeSkills.filter((s) => s.validUntil && s.validUntil.getTime() < now + 30 * 86_400_000);
      return {
        id: e.id, employeeNo: e.employeeNo, name: e.name, nameAr: e.nameAr, department: e.department, jobTitle: e.jobTitle,
        team: team ? { code: team.code, name: team.name, area: team.area?.code ?? null } : null,
        clockIn: a?.clockIn ?? null, clockOut: a?.clockOut ?? null, onShift, state,
        current: open ? {
          type: open.type, since: open.startAt, minutes: minutesSince(open.startAt), reason: open.reasonCode?.name ?? null, reasonAr: open.reasonCode?.nameAr ?? null,
          serial: open.operation.panel.serialNo, opNo: open.operation.opNo, name: open.operation.name, nameAr: open.operation.nameAr, station: open.operation.station?.code ?? null,
        } : null,
        hours: { direct: sum('DIRECT'), rework: sum('REWORK'), waiting: sum('WAITING') },
        skills: e.employeeSkills.map((s) => ({ code: s.skill.code, name: s.skill.name, nameAr: s.skill.nameAr, level: s.level, validUntil: s.validUntil })),
        expiringSkills: expiring.length,
        assigned: todayTasks.filter((t) => t.operationId && assignedTo.get(t.operationId)?.id === e.id).length,
        openTasks: openGiven.get(e.id) ?? 0,
      };
    }).sort((x, y) => Number(y.onShift) - Number(x.onShift) || x.employeeNo.localeCompare(y.employeeNo));

    // ── the dispatch list of the day being planned: today's until the shift ends, then the next
    // working day's (a running step shows who is booked on it now)
    const workingOn = new Map(stationRows.flatMap((r) => r.current.map((c) => [c.operationId, c] as const)));
    const { dayStart: planStart, dayEnd: planEnd } = planDayOf(cal, now);
    const dispatchTasks = planStart === dayStart ? todayTasks : plan.tasks.filter((t) => t.status !== 'done' && (
      (+new Date(t.end) > planStart && +new Date(t.start) < planEnd) || t.status === 'running' || t.status === 'paused'));
    const tasks = dispatchTasks
      .sort((a, b) => +new Date(a.start) - +new Date(b.start))
      .map((t: PlanTask) => ({
        taskId: t.id, operationId: t.operationId, unitId: t.unitId, serial: t.serial, orderNo: t.orderKey, opNo: t.opNo, name: t.name, nameAr: t.nameAr,
        stage: t.stage, color: t.color, station: t.stationCode, stationId: t.resourceId, department: t.department, start: t.start, end: t.end, minutes: t.minutes,
        status: t.status, pinned: t.pinned, frozen: !!t.operationId && frozen.has(t.operationId),
        assignee: t.operationId ? assignedTo.get(t.operationId) ?? null : null,
        team: t.operationId ? teamOf.get(t.operationId) ?? null : null,
        workers: t.operationId ? workingOn.get(t.operationId)?.people ?? [] : [],
        workersAr: t.operationId ? workingOn.get(t.operationId)?.peopleAr ?? [] : [],
      }));

    const earnedH = round1(doneToday.reduce((a, o) => a + (o.stdMinutes ?? 0), 0) / 60);
    const plannedTodayH = round1(todayTasks.reduce((a, t) => a + Math.max(0, Math.min(+new Date(t.end), shiftEnd) - Math.max(+new Date(t.start), shiftStart)) / 3_600_000, 0));
    const onShift = crew.filter((c) => c.onShift);
    return {
      generatedAt: new Date(now).toISOString(),
      shift: { start: new Date(shiftStart).toISOString(), end: new Date(shiftEnd).toISOString(), working, elapsedPct: shiftEnd > shiftStart ? Math.max(0, Math.min(100, Math.round(((now - shiftStart) / (shiftEnd - shiftStart)) * 100))) : 0, timeZone: plan.timeZone },
      kpis: {
        unitsInWork: units,
        running: live.filter((o) => o.status === 'IN_PROGRESS').length,
        paused: live.filter((o) => o.status === 'PAUSED').length,
        blocked: stationRows.filter((s) => s.state === 'blocked').length + plan.kpis.blocked,
        doneToday: doneToday.length,
        earnedH,
        plannedTodayH,
        onShift: onShift.length,
        working: crew.filter((c) => c.state === 'working' || c.state === 'rework').length,
        waiting: crew.filter((c) => c.state === 'waiting').length,
        idle: crew.filter((c) => c.state === 'idle').length,
        openAndon: andon.length,
        stationsDown: downtime.filter((d) => d.stationId).length,
        lateOrders: plan.kpis.lateOrders,
      },
      areas,
      crew,
      tasks,
      orders: plan.orders.slice(0, 12),
      canAssign: can(user, 'production:write') || can(user, 'workforce:write'),
      // the day's plan: approved (each step held at its station and start) or still moving with the schedule
      dayPlan,
      canApprovePlan: can(user, 'production:approve'),
      teams,
      // who may answer an andon call (the same rule as POST /production/andon/:id/acknowledge)
      canAnswerAndon: ['production:write', 'production:approve', 'workforce:write', 'quality:write', 'materials:write', 'equipment:write'].some((p) => can(user, p)),
    };
  }

  /**
   * The tablet's "my work": the signed-in person's current step, today's tasks
   * given to them from the schedule, hours booked today, clock-in and skills.
   */
  async me(user: Actor) {
    requirePermission(user, 'station:operate');
    const factoryId = factoryOf(user);
    const now = Date.now();
    const employee = await this.prisma.employee.findFirst({
      where: { factoryId, userId: user.id, isActive: true },
      select: {
        id: true, employeeNo: true, name: true, nameAr: true, jobTitle: true, department: true,
        teamMembers: { where: { toDate: null }, select: { team: { select: { id: true, code: true, name: true, area: { select: { code: true, name: true, nameAr: true } } } } }, take: 1 },
        employeeSkills: { select: { level: true, validUntil: true, skill: { select: { code: true, name: true, nameAr: true } } } },
      },
    });
    const plan = await this.schedule.compute(factoryId, now);
    const cal = plan.cal;
    const today = cal.dayIndex(now);
    const dayStart = today * 86_400_000 - cal.offset(now);
    const dayEnd = dayStart + 86_400_000;
    const windows = cal.windows(today);
    // A day without working hours (the weekend, a holiday) has no shift: the tablet says so.
    const shift = {
      start: windows.length ? new Date(windows[0][0]).toISOString() : null,
      end: windows.length ? new Date(windows[windows.length - 1][1]).toISOString() : null,
      working: windows.some(([a, b]) => now >= a && now < b),
      dayOff: !windows.length,
      timeZone: plan.timeZone,
    };
    if (!employee) return { employee: null, shift, current: [], tasks: [], hours: { direct: 0, rework: 0, waiting: 0 }, attendance: null };

    const [open, labour, attendance, assigned] = await Promise.all([
      this.prisma.operationLabour.findMany({
        where: { employeeId: employee.id, endAt: null },
        include: { operation: { select: { id: true, opNo: true, name: true, nameAr: true, clientStep: true, stdMinutes: true, startedAt: true, status: true, station: { select: { code: true } }, panel: { select: { id: true, serialNo: true, tag: true } } } } },
      }),
      this.prisma.operationLabour.findMany({ where: { employeeId: employee.id, startAt: { gte: new Date(dayStart) } }, select: { type: true, minutes: true, startAt: true, endAt: true } }),
      this.prisma.attendance.findFirst({ where: { employeeId: employee.id, OR: [{ clockIn: { gte: new Date(dayStart), lt: new Date(dayEnd) } }, { clockOut: null, clockIn: { gte: new Date(dayStart - 86_400_000) } }] }, orderBy: { clockIn: 'desc' } }),
      this.prisma.taskAssignment.findMany({
        // the steps given to the person, and the steps given to their team that nobody has taken yet
        where: { isActive: true, OR: [{ employeeId: employee.id }, ...(employee.teamMembers[0] ? [{ teamId: employee.teamMembers[0].team.id, employeeId: null }] : [])] },
        select: { operationId: true, employeeId: true, team: { select: { name: true } } },
      }),
    ]);
    const mine = new Set(assigned.map((a) => a.operationId));
    const teamTask = new Map(assigned.filter((a) => !a.employeeId).map((a) => [a.operationId, a.team?.name ?? null]));
    const sum = (type: string) => round1(labour.filter((l) => l.type === type).reduce((a, l) => a + (l.minutes ?? (l.endAt ? 0 : Math.max(0, now - l.startAt.getTime()) / MIN)), 0) / 60);
    const tasks = plan.tasks
      .filter((t) => t.operationId && mine.has(t.operationId) && t.status !== 'done')
      .sort((a, b) => +new Date(a.start) - +new Date(b.start))
      .slice(0, 12)
      .map((t) => ({
        operationId: t.operationId, unitId: t.unitId, serial: t.serial, orderNo: t.orderKey, opNo: t.opNo, name: t.name, nameAr: t.nameAr, station: t.stationCode, start: t.start, end: t.end, minutes: t.minutes, status: t.status, color: t.color,
        // a team's step that nobody has taken: any qualified member may take it
        team: teamTask.has(t.operationId!) ? { name: teamTask.get(t.operationId!) ?? null } : null,
      }));
    return {
      employee: {
        id: employee.id, employeeNo: employee.employeeNo, name: employee.name, nameAr: employee.nameAr, jobTitle: employee.jobTitle,
        team: employee.teamMembers[0] ? { code: employee.teamMembers[0].team.code, name: employee.teamMembers[0].team.name, area: employee.teamMembers[0].team.area } : null,
        skills: employee.employeeSkills.map((k) => ({ code: k.skill.code, name: k.skill.name, nameAr: k.skill.nameAr, level: k.level, validUntil: k.validUntil })),
      },
      shift,
      current: open.map((l) => ({
        labourType: l.type, since: l.startAt, operationId: l.operation.id, opNo: l.operation.opNo, name: l.operation.name, nameAr: l.operation.nameAr, clientStep: l.operation.clientStep,
        std: l.operation.stdMinutes, elapsed: Math.round(cal.between(l.startAt.getTime(), now)), station: l.operation.station?.code ?? null,
        unitId: l.operation.panel.id, serial: l.operation.panel.serialNo, tag: l.operation.panel.tag, status: l.operation.status,
      })),
      tasks,
      hours: { direct: sum('DIRECT'), rework: sum('REWORK'), waiting: sum('WAITING') },
      attendance: attendance ? { clockIn: attendance.clockIn, clockOut: attendance.clockOut } : null,
    };
  }

  /**
   * Clock in at the tablet. One attendance at a time: a person already clocked
   * in is told since when. The record is marked as made in the MES, so a time
   * attendance system that sends its own records can be told apart.
   */
  async clockIn(user: Actor) {
    requirePermission(user, 'station:operate');
    const factoryId = factoryOf(user);
    const employee = await this.employeeOf(user, factoryId);
    const since = new Date(Date.now() - 20 * 3_600_000);
    const open = await this.prisma.attendance.findFirst({ where: { employeeId: employee.id, clockOut: null, clockIn: { gte: since } }, orderBy: { clockIn: 'desc' } });
    if (open) throw new ConflictException({ ...word('You are already clocked in'), clockIn: open.clockIn });
    // Clocked in on the tablet while the network was down: the time it was tapped counts.
    const a = await this.prisma.attendance.create({ data: { factoryId, employeeId: employee.id, clockIn: eventNow(), source: 'MES_LOGIN' } });
    return { clockIn: a.clockIn, clockOut: null };
  }

  /**
   * Clock out. A step still running in the person's name must be paused or
   * completed first, so no booked minute runs on after they leave. Waiting time
   * of a paused step ends with the clock-out.
   */
  async clockOut(user: Actor) {
    requirePermission(user, 'station:operate');
    const factoryId = factoryOf(user);
    const employee = await this.employeeOf(user, factoryId);
    const since = new Date(Date.now() - 20 * 3_600_000);
    const open = await this.prisma.attendance.findFirst({ where: { employeeId: employee.id, clockOut: null, clockIn: { gte: since } }, orderBy: { clockIn: 'desc' } });
    if (!open) throw new ConflictException(word('You are not clocked in'));
    const running = await this.prisma.operationLabour.findMany({
      where: { employeeId: employee.id, endAt: null, type: { in: ['DIRECT', 'REWORK'] } },
      include: { operation: { select: { opNo: true, name: true, panel: { select: { serialNo: true } } } } },
    });
    if (running.length) {
      throw new ConflictException(refusal('Pause or complete your running step before you clock out', running.map((l) => say`${l.operation.panel.serialNo} step ${l.operation.opNo} is running`)));
    }
    const at = notBefore(eventNow(), open.clockIn);
    const waiting = await this.prisma.operationLabour.findMany({ where: { employeeId: employee.id, endAt: null } });
    for (const l of waiting) {
      const now = notBefore(at, l.startAt);
      await this.prisma.operationLabour.update({ where: { id: l.id }, data: { endAt: now, minutes: round1((now.getTime() - l.startAt.getTime()) / MIN) } });
    }
    const a = await this.prisma.attendance.update({ where: { id: open.id }, data: { clockOut: at } });
    return { clockIn: a.clockIn, clockOut: a.clockOut, waitingClosed: waiting.length };
  }

  private async employeeOf(user: Actor, factoryId: string) {
    const employee = await this.prisma.employee.findFirst({ where: { factoryId, userId: user.id, isActive: true }, select: { id: true } });
    if (!employee) throw new ConflictException(word('Your sign-in is not linked to an employee record yet. Ask your supervisor.'));
    return employee;
  }

  /**
   * One day of labour as a timeline: every person's bookings (direct, rework,
   * waiting, indirect) with the step they were on, against their clock-in.
   * With no date it shows today, or the last day with bookings when today has none.
   */
  async timeline(user: Actor, date?: string) {
    if (!can(user, 'workforce:read') && !can(user, 'production:read')) requirePermission(user, 'workforce:read');
    const factoryId = factoryOf(user);
    const now = Date.now();
    const { cal, timeZone } = await this.schedule.calendar(factoryId);
    const dayOf = (iso: string) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
      if (!m) throw new BadRequestException('date must be YYYY-MM-DD');
      return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86_400_000);
    };
    let day = date ? dayOf(date) : cal.dayIndex(now);
    let fallback = false;
    const startOf = (d: number) => { const g = d * 86_400_000; return g - cal.offset(g); };
    if (!date) {
      const any = await this.prisma.operationLabour.findFirst({ where: { factoryId, startAt: { gte: new Date(startOf(day)), lt: new Date(startOf(day + 1)) } }, select: { id: true } });
      if (!any) {
        const last = await this.prisma.operationLabour.findFirst({ where: { factoryId, startAt: { lt: new Date(startOf(day)) } }, orderBy: { startAt: 'desc' }, select: { startAt: true } });
        if (last) { day = cal.dayIndex(last.startAt.getTime()); fallback = true; }
      }
    }
    const dayStart = startOf(day);
    const dayEnd = startOf(day + 1);
    const [rows, attendance, employees] = await Promise.all([
      this.prisma.operationLabour.findMany({
        where: { factoryId, startAt: { lt: new Date(dayEnd) }, OR: [{ endAt: null }, { endAt: { gt: new Date(dayStart) } }] },
        include: {
          reasonCode: { select: { name: true, nameAr: true } },
          operation: { select: { id: true, opNo: true, name: true, nameAr: true, clientStep: true, stdMinutes: true, status: true, station: { select: { code: true } }, panel: { select: { id: true, serialNo: true } } } },
        },
        orderBy: { startAt: 'asc' },
      }),
      this.prisma.attendance.findMany({ where: { factoryId, clockIn: { gte: new Date(dayStart), lt: new Date(dayEnd) } }, select: { employeeId: true, clockIn: true, clockOut: true } }),
      this.prisma.employee.findMany({
        where: { factoryId, isActive: true },
        select: { id: true, employeeNo: true, name: true, nameAr: true, jobTitle: true, teamMembers: { where: { toDate: null }, select: { team: { select: { name: true } } }, take: 1 } },
        orderBy: { employeeNo: 'asc' },
      }),
    ]);
    const windows = cal.windows(day);
    const shiftStart = windows[0]?.[0] ?? dayStart + 7 * 3_600_000;
    const shiftEnd = windows[windows.length - 1]?.[1] ?? dayStart + 17 * 3_600_000;
    const people = employees.map((e) => {
      const mine = rows.filter((r) => r.employeeId === e.id);
      const att = attendance.filter((a) => a.employeeId === e.id);
      if (!mine.length && !att.length) return null;
      const segments = mine.map((r) => {
        const a = Math.max(r.startAt.getTime(), dayStart);
        const b = Math.min(r.endAt ? r.endAt.getTime() : now, dayEnd);
        return {
          id: r.id, type: r.type, start: new Date(a).toISOString(), end: new Date(b).toISOString(), open: !r.endAt, minutes: Math.max(0, Math.round((b - a) / MIN)),
          reason: r.reasonCode?.name ?? null, reasonAr: r.reasonCode?.nameAr ?? null,
          operationId: r.operation.id, unitId: r.operation.panel.id, serial: r.operation.panel.serialNo, opNo: r.operation.opNo, name: r.operation.name, nameAr: r.operation.nameAr,
          clientStep: r.operation.clientStep, station: r.operation.station?.code ?? null,
        };
      }).filter((g) => g.minutes > 0 || g.open);
      const sum = (t: string) => round1(segments.filter((g) => g.type === t).reduce((n, g) => n + g.minutes, 0) / 60);
      const inAt = att.length ? Math.min(...att.map((a) => a.clockIn.getTime())) : null;
      const outs = att.map((a) => a.clockOut?.getTime() ?? null);
      const outAt = !att.length || outs.some((o) => o == null) ? null : Math.max(...(outs as number[]));
      const presentMin = inAt == null ? 0 : Math.max(0, cal.between(inAt, Math.min(outAt ?? now, dayEnd)));
      const bookedMin = segments.filter((g) => g.type !== 'WAITING').reduce((n, g) => n + g.minutes, 0);
      return {
        id: e.id, employeeNo: e.employeeNo, name: e.name, nameAr: e.nameAr, jobTitle: e.jobTitle, team: e.teamMembers[0]?.team.name ?? null,
        clockIn: inAt == null ? null : new Date(inAt).toISOString(), clockOut: outAt == null ? null : new Date(outAt).toISOString(),
        direct: sum('DIRECT'), rework: sum('REWORK'), waiting: sum('WAITING'), indirect: sum('INDIRECT'),
        utilisation: presentMin ? Math.min(100, Math.round((bookedMin / presentMin) * 100)) : null,
        steps: new Set(segments.map((g) => g.operationId)).size,
        segments,
      };
    }).filter((p): p is NonNullable<typeof p> => p != null)
      .sort((a, b) => (b.segments.length ? 1 : 0) - (a.segments.length ? 1 : 0) || a.employeeNo.localeCompare(b.employeeNo));
    const times = people.flatMap((p) => [...p.segments.flatMap((g) => [+new Date(g.start), +new Date(g.end)]), ...(p.clockIn ? [+new Date(p.clockIn)] : []), ...(p.clockOut ? [+new Date(p.clockOut)] : [])]);
    const hour = 3_600_000;
    const from = Math.floor((Math.min(shiftStart, ...times) - dayStart) / hour) * hour + dayStart;
    const to = Math.ceil((Math.max(shiftEnd, ...times) - dayStart) / hour) * hour + dayStart;
    const iso = new Date(day * 86_400_000).toISOString().slice(0, 10);
    const tot = (k: 'direct' | 'rework' | 'waiting' | 'indirect') => round1(people.reduce((n, p) => n + p[k], 0));
    return {
      date: iso, fallback, timeZone, today: day === cal.dayIndex(now), now: new Date(now).toISOString(),
      workingDay: windows.length > 0,
      shift: { start: new Date(shiftStart).toISOString(), end: new Date(shiftEnd).toISOString() },
      range: { from: new Date(from).toISOString(), to: new Date(to).toISOString() },
      totals: { people: people.length, clockedIn: people.filter((p) => p.clockIn).length, direct: tot('direct'), rework: tot('rework'), waiting: tot('waiting'), indirect: tot('indirect') },
      people,
    };
  }
}
