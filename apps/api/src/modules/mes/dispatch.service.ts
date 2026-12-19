import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma.service';
import { type Said, refusal, say, word } from '../../common/say';
import { type Actor, can, factoryOf, requirePermission } from './common';
import { type Judged, type Need, type Person, qualification, rank } from './dispatch.rank';
import { ScheduleService, type PlanTask } from './schedule.service';

const DAY = 86_400_000;
const OPEN = ['WAITING', 'READY', 'IN_PROGRESS', 'PAUSED'] as const;

const OP_SELECT = {
  id: true, status: true, opNo: true, name: true, nameAr: true, stdMinutes: true, areaId: true, stationId: true, department: true,
  panel: { select: { id: true, serialNo: true } },
  stage: { select: { code: true } },
  routingOperation: { select: { skillId: true, minSkillLevel: true, skill: { select: { code: true, name: true, nameAr: true } } } },
} as const;

type OpRow = {
  id: string; status: string; opNo: number; name: string; nameAr: string | null; stdMinutes: number | null; areaId: string | null; stationId: string | null; department: string | null;
  panel: { id: string; serialNo: string }; stage: { code: string };
  routingOperation: { skillId: string | null; minSkillLevel: number; skill: { code: string; name: string; nameAr: string | null } | null };
};

export interface BulkBody {
  /** explicit pairs: each step to a person or a team (absence cover) */
  items?: Array<{ operationId: string; employeeId?: string | null; teamId?: string | null }>;
  /** or a selection of steps ... */
  operationIds?: string[];
  unitId?: string;
  stage?: string;
  department?: string;
  /** 'today' (the steps of the shift being planned: today's, or the next working day's once today's has ended) or 'open' (every open step); default today unless a unit is named */
  scope?: 'today' | 'open';
  /** only steps nobody has yet (default true) */
  onlyUnassigned?: boolean;
  /** ... given to one person, one team, or to the best qualified person each */
  employeeId?: string;
  teamId?: string;
  auto?: boolean;
}

/**
 * From the plan to the station and the person.
 *
 * The supervisor approves the day's plan: every step the schedule puts in the
 * day is held at its station and start (task assignment pinned, frozenAt set),
 * so the station queue and the tablets show the same thing all day, and the
 * scheduler plans the rest around it. A planner's own pins are kept as they are.
 *
 * Steps are given to people who are qualified for them (the start() rule, so a
 * step given can also be started) and clocked in; the screen lists who is left
 * out and why, and suggests the best person (dispatch.rank.ts). A step can go to
 * a team instead; any qualified member takes it at the tablet. Steps go out one
 * by one or in bulk (a unit, a stage, a department, today's shift), and when a
 * person is absent their open steps are listed with suggested replacements.
 */
@Injectable()
export class DispatchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly schedule: ScheduleService,
  ) {}

  // ───────────────────────────────────────────────────────────── people

  /** Everybody who could take work, with skills, team, clock-in and the work already given to them. */
  async people(factoryId: string, now = Date.now()) {
    const { cal } = await this.schedule.calendar(factoryId);
    const day = cal.dayIndex(now);
    const dayStart = startOfDay(cal, day);
    const [employees, attendance, running, given] = await Promise.all([
      this.prisma.employee.findMany({
        where: { factoryId, isActive: true },
        select: {
          id: true, employeeNo: true, name: true, nameAr: true, userId: true,
          teamMembers: { where: { toDate: null }, select: { team: { select: { id: true, code: true, name: true, areaId: true } } }, take: 1 },
          employeeSkills: { select: { skillId: true, level: true, validUntil: true } },
        },
        orderBy: { employeeNo: 'asc' },
      }),
      this.prisma.attendance.findMany({ where: { factoryId, clockIn: { gte: new Date(dayStart), lt: new Date(dayStart + DAY) } }, select: { employeeId: true, clockOut: true } }),
      this.prisma.operationLabour.findMany({ where: { factoryId, endAt: null, type: { in: ['DIRECT', 'REWORK'] } }, select: { employeeId: true } }),
      this.prisma.taskAssignment.findMany({
        where: { factoryId, isActive: true, employeeId: { not: null }, operation: { status: { in: [...OPEN] } } },
        select: { employeeId: true, plannedMinutes: true, operation: { select: { stdMinutes: true } } },
      }),
    ]);
    const busy = new Set(running.map((r) => r.employeeId));
    const load = new Map<string, number>();
    for (const g of given) load.set(g.employeeId!, (load.get(g.employeeId!) ?? 0) + (g.operation.stdMinutes ?? g.plannedMinutes ?? 60));
    return employees.map((e): Person & { userId: string | null } => {
      const att = attendance.filter((a) => a.employeeId === e.id);
      const team = e.teamMembers[0]?.team ?? null;
      return {
        id: e.id, employeeNo: e.employeeNo, name: e.name, nameAr: e.nameAr, userId: e.userId,
        team,
        skills: new Map(e.employeeSkills.map((s) => [s.skillId, { level: s.level, validUntil: s.validUntil }])),
        onShift: att.some((a) => !a.clockOut),
        clockedOut: att.length > 0 && att.every((a) => !!a.clockOut),
        busyNow: busy.has(e.id),
        loadMin: load.get(e.id) ?? 0,
      };
    });
  }

  private needOf(op: OpRow): Need {
    const ro = op.routingOperation;
    return { skillId: ro.skillId, skillCode: ro.skill?.code ?? null, skillName: ro.skill?.name ?? null, minLevel: ro.minSkillLevel, areaId: op.areaId };
  }

  private async loadOp(factoryId: string, operationId: string): Promise<OpRow> {
    const op = await this.prisma.panelOperation.findFirst({ where: { id: operationId, factoryId }, select: OP_SELECT });
    if (!op) throw new NotFoundException(word('Operation not found'));
    return op as OpRow;
  }

  private static row(j: Judged) {
    const p = j.person;
    return {
      id: p.id, employeeNo: p.employeeNo, name: p.name, nameAr: p.nameAr, team: p.team ? { code: p.team.code, name: p.team.name } : null,
      onShift: p.onShift, busyNow: p.busyNow, loadMin: Math.round(p.loadMin), level: j.level, qualified: j.qualified, score: j.score,
      reasons: j.reasons, notes: j.notes,
    };
  }

  private static need(op: OpRow) {
    const ro = op.routingOperation;
    return ro.skillId ? { code: ro.skill?.code ?? null, name: ro.skill?.name ?? null, nameAr: ro.skill?.nameAr ?? null, level: ro.minSkillLevel } : null;
  }

  // ───────────────────────────────────────────────────────────── one step

  /** Who may take a step: the qualified people on shift, best first, and who is left out and why. */
  async candidates(user: Actor, operationId: string) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const now = Date.now();
    const [op, people] = await Promise.all([this.loadOp(factoryId, operationId), this.people(factoryId, now)]);
    const r = rank(people, this.needOf(op), { now });
    const current = await this.prisma.taskAssignment.findFirst({ where: { operationId, isActive: true }, orderBy: { updatedAt: 'desc' }, select: { employeeId: true, teamId: true } });
    const teams = await this.teamsFor(factoryId, op, people, now);
    return {
      operationId: op.id, serial: op.panel.serialNo, opNo: op.opNo, name: op.name, nameAr: op.nameAr,
      skill: DispatchService.need(op),
      anyOnShift: r.anyOnShift,
      suggested: r.best?.person.id ?? null,
      current: current ?? null,
      eligible: r.eligible.map(DispatchService.row),
      excluded: r.excluded.map(DispatchService.row),
      teams,
    };
  }

  /** The teams a step can go to: those with at least one qualified member. */
  private async teamsFor(factoryId: string, op: OpRow, people: Person[], now: number) {
    const teams = await this.prisma.team.findMany({ where: { factoryId, isActive: true }, select: { id: true, code: true, name: true, areaId: true }, orderBy: { code: 'asc' } });
    const need = this.needOf(op);
    return teams.map((t) => {
      const members = people.filter((p) => p.team?.id === t.id);
      const qualified = members.filter((p) => qualification(p, need, now).ok);
      return { id: t.id, code: t.code, name: t.name, members: members.length, qualified: qualified.length, onShift: qualified.filter((p) => p.onShift).length, inArea: !!op.areaId && t.areaId === op.areaId };
    }).filter((t) => t.qualified > 0)
      .sort((a, b) => Number(b.inArea) - Number(a.inArea) || b.onShift - a.onShift || a.code.localeCompare(b.code));
  }

  /**
   * Give a step to a person or a team, or take it back (both null). A person
   * who is not qualified is refused with the same reason start() gives; a team
   * without a qualified member is refused too.
   */
  async assign(user: Actor, operationId: string, body: { employeeId?: string | null; teamId?: string | null }) {
    this.mayAssign(user);
    const factoryId = factoryOf(user);
    const op = await this.loadOp(factoryId, operationId);
    const r = await this.give(user, factoryId, op, { employeeId: body.employeeId ?? null, teamId: body.teamId ?? null }, Date.now());
    if (!r.ok) throw new ConflictException(r.refusal);
    return { operationId, employeeId: r.employeeId, teamId: r.teamId, assignmentId: r.assignmentId };
  }

  private mayAssign(user: Actor) {
    if (!can(user, 'production:write') && !can(user, 'workforce:write')) requirePermission(user, 'production:write');
  }

  /** The checks and the write of one assignment; refusals are returned, not thrown, so bulk can go on. */
  private async give(user: Actor, factoryId: string, op: OpRow, to: { employeeId: string | null; teamId: string | null }, now: number, people?: Person[]):
    Promise<{ ok: true; employeeId: string | null; teamId: string | null; assignmentId: string; name: string | null } | { ok: false; refusal: Said & { problems?: string[] } }> {
    if (op.status === 'COMPLETED' || op.status === 'SKIPPED') return { ok: false, refusal: say`${op.panel.serialNo} step ${op.opNo} is finished` };
    const need = this.needOf(op);
    const skill = op.routingOperation.skill?.name ?? '';
    let employeeId: string | null = null;
    let teamId: string | null = null;
    let name: string | null = null;
    if (to.employeeId) {
      const e = await this.prisma.employee.findFirst({
        where: { id: to.employeeId, factoryId, isActive: true },
        select: { id: true, name: true, employeeNo: true, nameAr: true, employeeSkills: { select: { skillId: true, level: true, validUntil: true } } },
      });
      if (!e) return { ok: false, refusal: word('Employee not found') };
      const p: Person = people?.find((x) => x.id === e.id) ?? {
        id: e.id, employeeNo: e.employeeNo, name: e.name, nameAr: e.nameAr, team: null, onShift: false, clockedOut: false, busyNow: false, loadMin: 0,
        skills: new Map(e.employeeSkills.map((s) => [s.skillId, { level: s.level, validUntil: s.validUntil }])),
      };
      const q = qualification(p, need, now);
      // The same sentence production start() refuses with (BR-05), so it reads the same in both places.
      if (!q.ok) return { ok: false, refusal: refusal(say`${e.name} is not qualified for ${skill} (level ${op.routingOperation.minSkillLevel} needed)`, q.reason ? [q.reason] : []) };
      employeeId = e.id;
      name = e.name;
    } else if (to.teamId) {
      const t = await this.prisma.team.findFirst({ where: { id: to.teamId, factoryId, isActive: true }, select: { id: true, name: true } });
      if (!t) return { ok: false, refusal: word('Team not found') };
      if (need.skillId) {
        const members = await this.prisma.employeeSkill.count({
          where: { skillId: need.skillId, level: { gte: need.minLevel }, OR: [{ validUntil: null }, { validUntil: { gte: new Date(now) } }], employee: { isActive: true, teamMembers: { some: { teamId: t.id, toDate: null } } } },
        });
        if (!members) return { ok: false, refusal: say`Nobody in ${t.name} is qualified for ${skill} (level ${need.minLevel} needed)` };
      }
      teamId = t.id;
      name = t.name;
    }
    const current = await this.prisma.taskAssignment.findFirst({ where: { operationId: op.id, isActive: true }, orderBy: { updatedAt: 'desc' } });
    const row = current
      ? await this.prisma.taskAssignment.update({ where: { id: current.id }, data: { employeeId, teamId, assignedById: user.id } })
      : await this.prisma.taskAssignment.create({ data: { factoryId, operationId: op.id, employeeId, teamId, assignedById: user.id, plannedMinutes: op.stdMinutes } });
    await this.prisma.auditLog.create({
      data: {
        factoryId, userId: user.id, action: 'TASK_ASSIGN', module: 'production', entityType: 'PanelOperation', entityId: op.id,
        oldValues: { employeeId: current?.employeeId ?? null, teamId: current?.teamId ?? null }, newValues: { employeeId, teamId, serialNo: op.panel.serialNo, opNo: op.opNo },
      },
    }).catch(() => undefined);
    return { ok: true, employeeId, teamId, assignmentId: row.id, name };
  }

  /**
   * A member of the team a step was given to takes it at the tablet: it is now
   * theirs. Refused when they are not in that team or not qualified.
   */
  async take(user: Actor, operationId: string) {
    requirePermission(user, 'station:operate');
    const factoryId = factoryOf(user);
    const me = await this.prisma.employee.findFirst({
      where: { factoryId, userId: user.id, isActive: true },
      select: { id: true, name: true, nameAr: true, employeeNo: true, employeeSkills: { select: { skillId: true, level: true, validUntil: true } }, teamMembers: { where: { toDate: null }, select: { teamId: true } } },
    });
    if (!me) throw new ConflictException(word('Your sign-in is not linked to an employee record yet. Ask your supervisor.'));
    const op = await this.loadOp(factoryId, operationId);
    const ta = await this.prisma.taskAssignment.findFirst({ where: { operationId, isActive: true }, orderBy: { updatedAt: 'desc' }, include: { team: { select: { name: true } }, employee: { select: { name: true } } } });
    if (!ta?.teamId) throw new ConflictException(say`${op.panel.serialNo} step ${op.opNo} is not given to a team`);
    if (ta.employeeId && ta.employeeId !== me.id) throw new ConflictException(say`${ta.employee?.name ?? ''} has already taken this step`);
    if (!me.teamMembers.some((m) => m.teamId === ta.teamId)) throw new ConflictException(say`This step is given to ${ta.team?.name ?? ''}; you are not in that team`);
    const now = Date.now();
    const p: Person = { id: me.id, employeeNo: me.employeeNo, name: me.name, nameAr: me.nameAr, team: null, onShift: true, clockedOut: false, busyNow: false, loadMin: 0, skills: new Map(me.employeeSkills.map((s) => [s.skillId, { level: s.level, validUntil: s.validUntil }])) };
    const q = qualification(p, this.needOf(op), now);
    if (!q.ok) throw new ConflictException(refusal(say`${me.name} is not qualified for ${op.routingOperation.skill?.name ?? ''} (level ${op.routingOperation.minSkillLevel} needed)`, q.reason ? [q.reason] : []));
    await this.prisma.taskAssignment.update({ where: { id: ta.id }, data: { employeeId: me.id } });
    await this.prisma.auditLog.create({
      data: { factoryId, userId: user.id, action: 'TASK_TAKE', module: 'production', entityType: 'PanelOperation', entityId: op.id, oldValues: { employeeId: ta.employeeId }, newValues: { employeeId: me.id, teamId: ta.teamId, serialNo: op.panel.serialNo, opNo: op.opNo } },
    }).catch(() => undefined);
    return { operationId, employeeId: me.id, teamId: ta.teamId };
  }

  // ───────────────────────────────────────────────────────────── many steps

  /**
   * Give many steps at once: the steps of a unit, a stage, a department or
   * today's shift, to one person, to one team, or each to the best qualified
   * person (spreading the load as it goes); or explicit pairs. Every step is
   * answered: given, or refused with the reason.
   */
  async bulk(user: Actor, body: BulkBody) {
    this.mayAssign(user);
    const factoryId = factoryOf(user);
    const now = Date.now();
    const people = await this.people(factoryId, now);

    let pairs: Array<{ operationId: string; employeeId: string | null; teamId: string | null }>;
    if (body.items?.length) {
      pairs = body.items.map((i) => ({ operationId: i.operationId, employeeId: i.employeeId ?? null, teamId: i.teamId ?? null }));
    } else {
      if (!body.auto && !body.employeeId && !body.teamId) throw new BadRequestException(word('Say who gets the steps: a person, a team, or the best qualified person'));
      const ids = await this.select(factoryId, body, now);
      pairs = ids.map((operationId) => ({ operationId, employeeId: body.auto ? null : body.employeeId ?? null, teamId: body.auto ? null : body.teamId ?? null }));
    }
    if (!pairs.length) return { asked: 0, given: 0, refused: 0, results: [] };
    if (pairs.length > 300) throw new BadRequestException(word('At most 300 steps at once'));

    const ops = await this.prisma.panelOperation.findMany({ where: { factoryId, id: { in: pairs.map((p) => p.operationId) } }, select: OP_SELECT });
    const byId = new Map(ops.map((o) => [o.id, o as OpRow]));
    const results: Array<{ operationId: string; serial: string | null; opNo: number | null; ok: boolean; employeeId?: string | null; teamId?: string | null; to?: string | null; reason?: Said }> = [];
    for (const pair of pairs) {
      const op = byId.get(pair.operationId);
      if (!op) { results.push({ operationId: pair.operationId, serial: null, opNo: null, ok: false, reason: word('Operation not found') }); continue; }
      let to = { employeeId: pair.employeeId, teamId: pair.teamId };
      if (body.auto && !body.items?.length) {
        const best = rank(people, this.needOf(op), { now }).best;
        if (!best) { results.push({ operationId: op.id, serial: op.panel.serialNo, opNo: op.opNo, ok: false, reason: say`Nobody on shift is qualified for ${op.routingOperation.skill?.name ?? ''}` }); continue; }
        to = { employeeId: best.person.id, teamId: null };
      }
      const r = await this.give(user, factoryId, op, to, now, people);
      if (r.ok) {
        // The person now carries this step: the next suggestion sees it.
        const p = people.find((x) => x.id === r.employeeId);
        if (p) p.loadMin += op.stdMinutes ?? 60;
        results.push({ operationId: op.id, serial: op.panel.serialNo, opNo: op.opNo, ok: true, employeeId: r.employeeId, teamId: r.teamId, to: r.name });
      } else {
        results.push({ operationId: op.id, serial: op.panel.serialNo, opNo: op.opNo, ok: false, reason: r.refusal });
      }
    }
    const given = results.filter((r) => r.ok).length;
    await this.prisma.auditLog.create({
      data: { factoryId, userId: user.id, action: 'TASK_ASSIGN_BULK', module: 'production', entityType: 'PanelOperation', newValues: { asked: pairs.length, given, auto: !!body.auto, unitId: body.unitId ?? null, stage: body.stage ?? null, department: body.department ?? null, scope: body.scope ?? null } },
    }).catch(() => undefined);
    return { asked: pairs.length, given, refused: results.length - given, results };
  }

  /** The open steps a bulk assignment covers, in plan order. */
  private async select(factoryId: string, body: BulkBody, now: number): Promise<string[]> {
    const onlyUnassigned = body.onlyUnassigned !== false;
    if (body.operationIds?.length) return body.operationIds;
    const scope = body.scope ?? (body.unitId ? 'open' : 'today');
    const plan = await this.schedule.compute(factoryId, now);
    const { dayStart, dayEnd } = planDayOf(plan.cal, now);
    const taken = onlyUnassigned
      ? new Set((await this.prisma.taskAssignment.findMany({ where: { factoryId, isActive: true, OR: [{ employeeId: { not: null } }, { teamId: { not: null } }] }, select: { operationId: true } })).map((a) => a.operationId))
      : new Set<string>();
    const pick = (t: PlanTask) => !!t.operationId && (t.status === 'planned' || t.status === 'blocked' || t.status === 'paused')
      && (!body.unitId || t.unitId === body.unitId)
      && (!body.stage || t.stage === body.stage)
      && (!body.department || t.department === body.department)
      && (scope === 'open' || (+new Date(t.start) < dayEnd && +new Date(t.end) > dayStart))
      && !taken.has(t.operationId);
    return plan.tasks.filter(pick).sort((a, b) => +new Date(a.start) - +new Date(b.start)).map((t) => t.operationId!);
  }

  /**
   * A person is absent: their open steps that nobody has started, each with up
   * to three suggested replacements (qualified, on shift, least loaded).
   */
  async absence(user: Actor, employeeId: string) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const now = Date.now();
    const people = await this.people(factoryId, now);
    const who = people.find((p) => p.id === employeeId);
    if (!who) throw new NotFoundException(word('Employee not found'));
    const rows = await this.prisma.taskAssignment.findMany({
      where: { factoryId, isActive: true, employeeId, operation: { status: { in: ['WAITING', 'READY', 'PAUSED'] } } },
      select: { operation: { select: OP_SELECT } },
    });
    const plan = await this.schedule.compute(factoryId, now);
    const when = new Map(plan.tasks.filter((t) => t.operationId).map((t) => [t.operationId!, t]));
    const tasks = rows.map((r) => {
      const op = r.operation as OpRow;
      const t = when.get(op.id);
      const r2 = rank(people, this.needOf(op), { now, exclude: [employeeId] });
      return {
        operationId: op.id, unitId: op.panel.id, serial: op.panel.serialNo, opNo: op.opNo, name: op.name, nameAr: op.nameAr, status: op.status,
        minutes: op.stdMinutes, start: t?.start ?? null, station: t?.stationCode ?? null, skill: DispatchService.need(op),
        suggestions: r2.eligible.slice(0, 3).map(DispatchService.row),
      };
    }).sort((a, b) => (a.start ?? '9').localeCompare(b.start ?? '9'));
    return {
      employee: { id: who.id, employeeNo: who.employeeNo, name: who.name, nameAr: who.nameAr, team: who.team ? { code: who.team.code, name: who.team.name } : null, onShift: who.onShift, clockedOut: who.clockedOut },
      tasks,
    };
  }

  // ───────────────────────────────────────────────────────────── the day's plan

  /** The day's plan: approved or not, by whom and when, and how many steps it holds. */
  async dayPlan(factoryId: string, now = Date.now(), date?: string) {
    const { cal } = await this.schedule.calendar(factoryId);
    const { day, dayStart, dayEnd } = date ? dayOfDate(cal, date) : planDayOf(cal, now);
    const iso = isoOf(day);
    const [last, held] = await Promise.all([
      this.prisma.auditLog.findFirst({
        where: { factoryId, entityType: 'DayPlan', entityId: iso, action: { in: ['DAY_PLAN_APPROVE', 'DAY_PLAN_RELEASE'] } },
        orderBy: { createdAt: 'desc' }, include: { user: { select: { name: true, nameAr: true } } },
      }),
      this.prisma.taskAssignment.count({ where: { factoryId, isActive: true, frozenAt: { not: null }, plannedStart: { gte: new Date(dayStart), lt: new Date(dayEnd) }, operation: { status: { in: [...OPEN] } } } }),
    ]);
    const approved = last?.action === 'DAY_PLAN_APPROVE';
    return {
      date: iso, workingDay: cal.windows(day).length > 0, approved, held,
      at: last?.createdAt ?? null, by: last?.user ? { name: last.user.name, nameAr: last.user.nameAr } : null,
    };
  }

  /**
   * Approve the day's plan: every step the schedule puts in the day is held at
   * its station and start. Steps a planner pinned keep the planner's pin. Asking
   * again holds the plan as it is now.
   */
  async approveDay(user: Actor, body: { date?: string }) {
    requirePermission(user, 'production:approve');
    const factoryId = factoryOf(user);
    const now = Date.now();
    const plan = await this.schedule.compute(factoryId, now);
    const { day, dayStart, dayEnd } = body.date ? dayOfDate(plan.cal, body.date) : planDayOf(plan.cal, now);
    const iso = isoOf(day);
    if (!plan.cal.windows(day).length) throw new ConflictException(say`${iso} is not a working day`);
    const tasks = plan.tasks.filter((t) => t.operationId && (t.status === 'planned' || t.status === 'blocked') && +new Date(t.start) >= dayStart && +new Date(t.start) < dayEnd);
    if (!tasks.length) throw new ConflictException(say`No step is planned on ${iso}`);
    const current = await this.prisma.taskAssignment.findMany({ where: { factoryId, isActive: true, operationId: { in: tasks.map((t) => t.operationId!) } }, orderBy: { updatedAt: 'desc' } });
    const byOp = new Map<string, (typeof current)[number]>();
    for (const c of current) if (!byOp.has(c.operationId)) byOp.set(c.operationId, c);
    const at = new Date(now);
    let held = 0;
    let keptPins = 0;
    for (const t of tasks) {
      const c = byOp.get(t.operationId!);
      if (c?.pinned && !c.frozenAt) { keptPins++; continue; }
      const data = { plannedStart: new Date(t.start), plannedMinutes: t.minutes, stationId: t.resourceId, pinned: true, frozenAt: at };
      if (c) await this.prisma.taskAssignment.update({ where: { id: c.id }, data });
      else await this.prisma.taskAssignment.create({ data: { ...data, factoryId, operationId: t.operationId!, assignedById: user.id } });
      held++;
    }
    await this.prisma.auditLog.create({
      data: { factoryId, userId: user.id, action: 'DAY_PLAN_APPROVE', module: 'production', entityType: 'DayPlan', entityId: iso, newValues: { date: iso, held, keptPins, steps: tasks.length } },
    });
    return { date: iso, held, keptPins, steps: tasks.length, approvedAt: at.toISOString() };
  }

  /** Release the day's plan: the steps it held go back to the scheduler (a planner's own pins stay). */
  async releaseDay(user: Actor, body: { date?: string }) {
    requirePermission(user, 'production:approve');
    const factoryId = factoryOf(user);
    const now = Date.now();
    const { cal } = await this.schedule.calendar(factoryId);
    const { day, dayStart, dayEnd } = body.date ? dayOfDate(cal, body.date) : planDayOf(cal, now);
    const iso = isoOf(day);
    const res = await this.prisma.taskAssignment.updateMany({
      where: { factoryId, isActive: true, frozenAt: { not: null }, plannedStart: { gte: new Date(dayStart), lt: new Date(dayEnd) }, operation: { status: { in: ['WAITING', 'READY'] } } },
      data: { pinned: false, plannedStart: null, stationId: null, frozenAt: null },
    });
    await this.prisma.auditLog.create({
      data: { factoryId, userId: user.id, action: 'DAY_PLAN_RELEASE', module: 'production', entityType: 'DayPlan', entityId: iso, newValues: { date: iso, released: res.count } },
    });
    return { date: iso, released: res.count };
  }
}

// ───────────────────────────────────────────────────────────── days

type Cal = { dayIndex(t: number): number; offset(t: number): number; windows(day: number): Array<[number, number]> };

/** Midnight of a factory-local day, as a UTC instant. */
export function startOfDay(cal: Cal, day: number) {
  const g = day * DAY;
  return g - cal.offset(g);
}
/**
 * The day a supervisor plans now: today while its shift has not ended, else
 * the next working day (on a day off, or in the evening, tomorrow's plan).
 */
export function planDayOf(cal: Cal, now: number) {
  const today = cal.dayIndex(now);
  let day = today;
  for (let d = today; d < today + 15; d++) {
    const w = cal.windows(d);
    if (w.length && (d > today || now < w[w.length - 1][1])) { day = d; break; }
  }
  return { day, dayStart: startOfDay(cal, day), dayEnd: startOfDay(cal, day + 1) };
}
function dayOfDate(cal: Cal, iso: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new BadRequestException(word('date must be YYYY-MM-DD'));
  const day = Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY);
  return { day, dayStart: startOfDay(cal, day), dayEnd: startOfDay(cal, day + 1) };
}
const isoOf = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
