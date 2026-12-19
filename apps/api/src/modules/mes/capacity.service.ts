import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Department, Prisma } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { say, word } from '../../common/say';
import { type Actor, can, factoryOf, requirePermission, round1 } from './common';
import { DAY, MIN } from './schedule.engine';
import { ScheduleService, calendarsOf } from './schedule.service';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DEPARTMENTS = ['PLANNING', 'WAREHOUSE', 'COPPER', 'MECHANICAL', 'ELECTRICAL', 'QUALITY', 'SHIPPING', 'ENGINEERING'];
const DOW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
/** How far ahead overtime may be planned, and how long one window of dates may be. */
const MAX_AHEAD_DAYS = 180;
const MAX_SPAN_DAYS = 62;

/**
 * The capacity the plan is built on, for the planner: the shifts each
 * department works, planned overtime, who can do the steps that ask for a
 * skill on each shift, and the stations and machines that are stopped. The
 * schedule and the forecast read the same records (ScheduleService.loadModel),
 * so what this screen shows is what they plan with.
 */
@Injectable()
export class CapacityService {
  constructor(private readonly prisma: PrismaService, private readonly schedule: ScheduleService) {}

  async capacity(user: Actor) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const now = Date.now();
    const m = await this.schedule.loadModel(factoryId, now);
    const [factory, patterns, overtime, skills, people] = await Promise.all([
      this.prisma.factory.findUnique({ where: { id: factoryId }, select: { timezone: true, workWeek: true } }),
      this.prisma.shiftPattern.findMany({ where: { factoryId }, orderBy: { code: 'asc' } }),
      this.prisma.overtimeWindow.findMany({ where: { factoryId, isActive: true, toDate: { gte: new Date(Math.floor(now / DAY) * DAY - DAY) } }, orderBy: [{ fromDate: 'asc' }, { startTime: 'asc' }] }),
      this.prisma.skill.findMany({ where: { factoryId }, select: { id: true, code: true, name: true, nameAr: true } }),
      this.prisma.employee.findMany({ where: { factoryId, isActive: true }, select: { id: true, department: true, shiftPatternId: true, employeeSkills: { select: { skillId: true, level: true, validUntil: true } } } }),
    ]);
    const cals = calendarsOf(m.timeZone, factory?.workWeek ?? null, patterns, overtime);
    const mainCode = (department: string | null) => (department === 'COPPER' ? cals.cuPat?.code : cals.dayPat?.code) ?? null;

    // ── working hours by department, for the next two weeks
    const used = [...new Set(m.jobs.flatMap((j) => j.ops.map((o) => o.department ?? '')))].sort();
    const depts = [...new Set(['', ...used.map((d) => (d === 'COPPER' ? 'COPPER' : m.calFor(d) === m.cal ? '' : d))])];
    const today = m.cal.dayIndex(now);
    const days = Array.from({ length: 14 }, (_, i) => today + i).map((d) => {
      const hours: Record<string, number> = {};
      for (const k of depts) {
        const c = m.calFor(k || null);
        hours[k || 'ALL'] = round1(c.windows(d).reduce((a, [s, e]) => a + (e - s), 0) / 3_600_000);
      }
      const date = new Date(d * DAY).toISOString().slice(0, 10);
      return { date, day: DOW[((d % 7) + 11) % 7], hours, overtime: overtime.some((o) => Math.floor(+o.fromDate / DAY) <= d && Math.floor(+o.toDate / DAY) >= d) };
    });
    const departments = depts.map((k) => {
      const c = m.calFor(k || null);
      const shifts = [mainCode(k || null), ...cals.extraShifts.filter((p) => (k === 'COPPER' ? p.department === 'COPPER' : !p.department || p.department === k)).map((p) => p.code)].filter(Boolean);
      return {
        key: k || 'ALL', department: k || null,
        uses: k ? [k] : used.filter((d) => d !== 'COPPER' && m.calFor(d) === m.cal),
        shifts, hoursPerDay: round1(c.dayMinutes / 60),
      };
    });

    // ── people: each pool of qualified people the open steps ask for, by shift
    const need = new Map<string, { steps: number; minutes: number }>();
    for (const j of m.jobs) for (const o of j.ops) {
      if (!o.skill || o.status === 'COMPLETED' || o.status === 'SKIPPED') continue;
      const cur = need.get(o.skill) ?? { steps: 0, minutes: 0 };
      cur.steps++; cur.minutes += o.std;
      need.set(o.skill, cur);
    }
    const skillById = new Map(skills.map((s) => [s.id, s]));
    const shiftCode = new Map(patterns.map((p) => [p.id, p.code]));
    const labour = [...need].map(([key, n]) => {
      const [skillId, lvl] = key.split(':');
      const level = Number(lvl) || 1;
      const byShift = new Map<string, number>();
      for (const p of people) {
        if (!p.employeeSkills.some((s) => s.skillId === skillId && s.level >= level && (!s.validUntil || +s.validUntil > now))) continue;
        const code = (p.shiftPatternId && shiftCode.get(p.shiftPatternId)) || mainCode(p.department) || '—';
        byShift.set(code, (byShift.get(code) ?? 0) + 1);
      }
      const sk = skillById.get(skillId);
      return {
        key, skill: sk ? { code: sk.code, name: sk.name, nameAr: sk.nameAr } : { code: skillId, name: skillId, nameAr: null }, level,
        steps: n.steps, hours: round1(n.minutes / 60),
        people: [...byShift.values()].reduce((a, x) => a + x, 0),
        shifts: [...byShift].map(([shift, count]) => ({ shift, people: count })).sort((a, b) => a.shift.localeCompare(b.shift)),
        counted: m.labour.has(key),
      };
    }).sort((a, b) => Number(a.counted) - Number(b.counted) || a.people - b.people || b.hours - a.hours);

    const onShift = new Map<string, number>();
    for (const p of people) { const k = p.shiftPatternId ?? (p.department === 'COPPER' ? cals.cuPat?.id : cals.dayPat?.id) ?? ''; onShift.set(k, (onShift.get(k) ?? 0) + 1); }
    return {
      timeZone: m.timeZone,
      canEdit: can(user, 'production:write'),
      labourOn: m.labourOn,
      departments, days,
      shifts: patterns.map((p) => ({
        id: p.id, code: p.code, name: p.name, start: p.startTime, end: p.endTime, breakMinutes: p.breakMinutes, workDays: p.workDays, isActive: p.isActive,
        inSchedule: p.isActive && (p.inSchedule || p === cals.dayPat || p === cals.cuPat), main: p === cals.dayPat ? 'DAY' : p === cals.cuPat ? 'COPPER' : null, department: p.department,
        people: onShift.get(p.id) ?? 0,
      })),
      overtime: overtime.map((o) => ({
        id: o.id, department: o.department, from: o.fromDate.toISOString().slice(0, 10), to: o.toDate.toISOString().slice(0, 10), start: o.startTime, end: o.endTime,
        reason: o.reason, by: o.createdByName, hours: round1(overtimeHours(o.startTime, o.endTime) * (Math.floor(+o.toDate / DAY) - Math.floor(+o.fromDate / DAY) + 1)),
      })),
      labour,
      down: m.down.map((d) => ({ id: d.downtimeId, code: d.code, machine: d.machine, kind: d.kind, since: new Date(d.since).toISOString(), from: new Date(d.from).toISOString(), until: new Date(d.to).toISOString(), expected: d.expected, booked: d.from > now + MIN, note: d.note })),
    };
  }

  /** Plan overtime: extra hours on each date of a range, for one department or all. */
  async addOvertime(user: Actor, body: { department?: string | null; from?: string; to?: string; start?: string; end?: string; reason?: string }) {
    requirePermission(user, 'production:write');
    const factoryId = factoryOf(user);
    const department = body.department ? String(body.department).toUpperCase() : null;
    if (department && !DEPARTMENTS.includes(department)) throw new BadRequestException(say`Unknown department ${department}`);
    const from = dateOnly(body.from), to = dateOnly(body.to ?? body.from);
    if (from == null || to == null) throw new BadRequestException(word('The dates of the overtime must be dates (YYYY-MM-DD)'));
    if (to < from) throw new BadRequestException(word('The last day of the overtime must not be before the first'));
    const today = Math.floor(Date.now() / DAY);
    if (to < today - 1) throw new BadRequestException(word('Overtime cannot be planned in the past'));
    if (from > today + MAX_AHEAD_DAYS) throw new BadRequestException(say`Overtime can be planned up to ${MAX_AHEAD_DAYS} days ahead`);
    if (to - from + 1 > MAX_SPAN_DAYS) throw new BadRequestException(say`One overtime window covers at most ${MAX_SPAN_DAYS} days: add another for the rest`);
    const start = String(body.start ?? '').trim(), end = String(body.end ?? '').trim();
    if (!HHMM.test(start) || !HHMM.test(end)) throw new BadRequestException(word('Shift times must be written as HH:mm'));
    if (overtimeHours(start, end) > 12) throw new BadRequestException(word('Overtime is at most 12 hours a day'));
    const row = await this.prisma.overtimeWindow.create({
      data: {
        factoryId, department: department as Department | null, fromDate: new Date(from * DAY), toDate: new Date(to * DAY), startTime: start, endTime: end,
        reason: body.reason ? String(body.reason).trim().slice(0, 200) || null : null, createdById: user.id, createdByName: user.name ?? null,
      },
    });
    await this.audit(user, 'OVERTIME_PLANNED', row.id, { department, from: body.from, to: body.to ?? body.from, start, end });
    return row;
  }

  async removeOvertime(user: Actor, id: string) {
    requirePermission(user, 'production:write');
    const factoryId = factoryOf(user);
    const row = await this.prisma.overtimeWindow.findFirst({ where: { id, factoryId, isActive: true } });
    if (!row) throw new NotFoundException(word('Overtime not found'));
    await this.prisma.overtimeWindow.update({ where: { id }, data: { isActive: false } });
    await this.audit(user, 'OVERTIME_REMOVED', id, { department: row.department, from: row.fromDate, to: row.toDate });
    return { id, removed: true };
  }

  /** Say when a stopped machine or station is expected back: the plan keeps it closed until then. */
  async expectBack(user: Actor, id: string, body: { expectedEndAt?: string | null }) {
    if (!can(user, 'equipment:write')) requirePermission(user, 'production:write');
    const factoryId = factoryOf(user);
    const d = await this.prisma.machineDowntime.findFirst({ where: { id, factoryId } });
    if (!d) throw new NotFoundException(word('Downtime not found'));
    if (d.endAt) throw new ConflictException(word('Downtime already closed'));
    let at: Date | null = null;
    if (body.expectedEndAt) {
      at = new Date(String(body.expectedEndAt));
      if (Number.isNaN(+at)) throw new BadRequestException(word('The time it is expected back must be a date and time'));
      if (+at <= Date.now()) throw new BadRequestException(word('The time it is expected back must be ahead'));
      if (+at > Date.now() + 60 * DAY) throw new BadRequestException(word('A stop is expected back within 60 days'));
    }
    await this.prisma.machineDowntime.update({ where: { id }, data: { expectedEndAt: at } });
    await this.audit(user, 'DOWNTIME_EXPECTED_BACK', id, { expectedEndAt: at?.toISOString() ?? null });
    return { id, expectedEndAt: at };
  }

  /** Plan with the people on shift, or with the stations alone. */
  async setLabour(user: Actor, body: { labour?: boolean }) {
    requirePermission(user, 'production:write');
    const factoryId = factoryOf(user);
    if (typeof body?.labour !== 'boolean') throw new BadRequestException(word('Say whether the plan counts people: true or false'));
    const f = await this.prisma.factory.findUnique({ where: { id: factoryId }, select: { settings: true } });
    const settings = { ...((f?.settings ?? {}) as Record<string, unknown>) };
    settings.schedule = { ...((settings.schedule ?? {}) as Record<string, unknown>), labour: body.labour };
    await this.prisma.factory.update({ where: { id: factoryId }, data: { settings: settings as Prisma.InputJsonValue } });
    await this.audit(user, 'SCHEDULE_LABOUR', factoryId, { labour: body.labour });
    return { labour: body.labour };
  }

  private audit(user: Actor, action: string, entityId: string, values: Record<string, unknown>) {
    return this.prisma.auditLog.create({
      data: { factoryId: factoryOf(user), userId: user.id, action, module: 'production', entityType: action.startsWith('DOWNTIME') ? 'MachineDowntime' : action.startsWith('OVERTIME') ? 'OvertimeWindow' : 'Factory', entityId, newValues: values as Prisma.InputJsonValue },
    }).catch(() => undefined);
  }
}

/** Days since 1970-01-01 of a YYYY-MM-DD date, or null. */
function dateOnly(v: unknown): number | null {
  const s = String(v ?? '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isNaN(t) ? null : Math.floor(t / DAY);
}

/** Hours of one overtime window a day; an end at or before the start runs into the next morning. */
function overtimeHours(start: string, end: string) {
  const hm = (x: string) => { const [h, m] = x.split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  let e = hm(end);
  const s = hm(start);
  if (e <= s) e += 24 * 60;
  return (e - s) / 60;
}
