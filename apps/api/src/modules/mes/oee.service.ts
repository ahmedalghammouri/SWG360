import { BadRequestException, Injectable } from '@nestjs/common';
import type { Department } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { type Actor, factoryOf, requirePermission, round1 } from './common';
import { KPI_CATALOG } from './kpi.catalog';
import { calendarsOf } from './schedule.service';
import type { WorkCalendar } from './schedule.engine';
import {
  type Iv, type Loss, type OeeResult, type OeeTotals, MINUTE, addTotals, clip, computeOee, earnedIn, intersect, merge, minutesOf, oeeStatus, overlapMin, subtract, windowsOf,
} from './oee.calc';

const DAY = 86_400_000;
export const OEE_DEPTS = ['MECHANICAL', 'ELECTRICAL', 'COPPER'] as const;
export type OeeDept = (typeof OEE_DEPTS)[number];
const CREW: OeeDept[] = ['MECHANICAL', 'ELECTRICAL'];
/** Roles of people who lead or manage the floor rather than work on the units. */
const INDIRECT_ROLES = new Set<string>(['PRODUCTION_SUPERVISOR', 'DEPARTMENT_LEADER', 'PRODUCTION_MANAGER', 'PLANT_MANAGER', 'QUALITY_SUPERVISOR', 'QUALITY_MANAGER', 'MANAGEMENT']);
const KPI_OF: Record<OeeDept, string> = { MECHANICAL: 'MECH-OEE', ELECTRICAL: 'ELEC-OEE', COPPER: 'CU-OEE' };
/** The bays whose floor shows each department's OEE in the digital twin. */
export const OEE_AREA_DEPT: Record<string, OeeDept> = { MECHANICAL: 'MECHANICAL', FINAL_ASSEMBLY: 'MECHANICAL', ELECTRICAL: 'ELECTRICAL', BUSBAR: 'COPPER', COPPER: 'COPPER' };
/** An open attendance or labour record counts at most this long. */
const OPEN_CAP = 14 * 3600_000;

type Reason = { code: string; name: string; nameAr: string | null } | null;
interface Person { id: string; dept: string | null; planned: Iv[] }
interface LabourSeg { op: string; dept: OeeDept; person: string; type: string; seg: Iv; eff: number; station: string | null; reason: Reason }
interface Step { id: string; dept: OeeDept; std: number; done: boolean; completedAt: number | null; station: string | null; firstFail: number | null; labourAll: number }
interface MachineRow { id: string; code: string; name: string; nameAr: string | null; status: string; area: string | null; ideal: number | null }
interface Down { machine: string | null; station: string | null; area: string | null; kind: string; seg: Iv; reason: Reason; note: string | null }
interface CuOp { machine: string; seg: Iv; eff: number; done: boolean; perPiece: number; qty: number; rejected: number }

/** Everything the OEE of a window is worked out from, read once and evaluated per bucket. */
export interface OeeData {
  from: number; to: number; now: number; timeZone: string;
  cal: Record<OeeDept, WorkCalendar>;
  crews: Record<string, Person[]>;
  personPlan: Map<string, Iv[]>;
  labour: LabourSeg[];
  steps: Map<string, Step>;
  stations: Map<string, { code: string; name: string; nameAr: string | null; dept: OeeDept | null; area: string; type: string }>;
  machines: MachineRow[];
  cuWindows: Iv[];
  downs: Down[];
  cuOps: CuOp[];
  targets: Record<OeeDept, { target: number | null; targetText: string | null; frequency: string; name: string; nameAr: string | null }>;
}

export interface DeptOee {
  department: OeeDept; code: string; basis: 'crew' | 'machines'; resources: number;
  target: number | null; targetText: string | null; frequency: string; status: string;
  result: OeeResult;
}

const deptOf = (s: string | null | undefined): OeeDept | null => {
  const u = (s ?? '').toUpperCase();
  return (OEE_DEPTS as readonly string[]).includes(u) ? (u as OeeDept) : null;
};
const segOf = (start: Date, end: Date | null, now: number): Iv => [+start, end ? +end : Math.min(now, +start + OPEN_CAP)];

/**
 * OEE of the mechanical and electrical crews and of the copper machines, as the
 * client defines it (Availability × Performance × Quality), from what the floor
 * records:
 *
 * Mechanical and electrical (a unit stays in place and the crews move, so the
 * work centre is the crew):
 *   planned production time = each person's shift hours and planned overtime,
 *     less breaks; on a day the department clocks in, only the hours each
 *     person was clocked in;
 *   operating time = direct and rework labour booked on the department's steps
 *     inside those hours; waiting with its reason, indirect work and time not
 *     booked to any step are the availability losses;
 *   performance = standard minutes earned ÷ operating time;
 *   quality = standard minutes of steps done right first time ÷ standard
 *     minutes earned (a step is not right first time when a check, torque,
 *     wiring point or inspection on it failed, an NCR names it, or rework was
 *     booked on it).
 *
 * Copper (CNC and machines):
 *   planned production time = the copper shifts less planned stops;
 *   operating time = run time of the machine's operations, less recorded
 *     downtime; breakdowns and other stops by reason, and time with no job on
 *     the machine, are the availability losses;
 *   performance = ideal cycle time × pieces made ÷ operating time;
 *   quality = good pieces ÷ pieces made.
 */
@Injectable()
export class OeeService {
  constructor(private readonly prisma: PrismaService) {}

  private liveCache = new Map<string, { at: number; value: Awaited<ReturnType<OeeService['computeLive']>> }>();

  // ═════════════════════════════════════════════════════════ reading the records

  async load(factoryId: string, from: number, to: number, now = Date.now()): Promise<OeeData> {
    to = Math.min(to, now);
    if (to <= from) from = to - 1;
    const fromD = new Date(from), toD = new Date(to);
    const [factory, patterns, overtime, employees, recentBookers, defs] = await Promise.all([
      this.prisma.factory.findUnique({ where: { id: factoryId }, select: { timezone: true, workWeek: true } }),
      this.prisma.shiftPattern.findMany({ where: { factoryId } }),
      this.prisma.overtimeWindow.findMany({ where: { factoryId, isActive: true, fromDate: { lte: new Date(to + DAY) }, toDate: { gte: new Date(from - DAY) } } }),
      this.prisma.employee.findMany({ where: { factoryId, isActive: true }, select: { id: true, department: true, shiftPatternId: true, user: { select: { role: true } }, _count: { select: { employeeSkills: true } } } }),
      this.prisma.operationLabour.groupBy({ by: ['employeeId'], where: { factoryId, startAt: { gte: new Date(now - 90 * DAY) } } }),
      this.prisma.kpiDefinition.findMany({ where: { factoryId, code: { in: Object.values(KPI_OF) } }, select: { code: true, target: true, targetText: true, frequency: true, name: true, nameAr: true } }),
    ]);
    const timeZone = factory?.timezone || 'Asia/Riyadh';
    const cals = calendarsOf(timeZone, factory?.workWeek ?? null, patterns, overtime);
    const cal: Record<OeeDept, WorkCalendar> = { MECHANICAL: cals.calFor('MECHANICAL'), ELECTRICAL: cals.calFor('ELECTRICAL'), COPPER: cals.calFor('COPPER') };

    // ── crews: the people of each department who work on the floor (they hold a skill or have booked work lately).
    // Supervisors, department leaders and managers are indirect staff: they count only when they booked work themselves.
    const booked = new Set(recentBookers.map((b) => b.employeeId));
    const crewIds = new Map<string, OeeDept>();
    for (const d of CREW) {
      const all = employees.filter((e) => deptOf(e.department) === d);
      const floor = all.filter((e) => booked.has(e.id) || (e._count.employeeSkills > 0 && !INDIRECT_ROLES.has(e.user?.role ?? '')));
      for (const e of floor.length ? floor : all) crewIds.set(e.id, d);
    }

    // ── labour on the department's steps in the window
    const labourRows = await this.prisma.operationLabour.findMany({
      where: { factoryId, operation: { department: { in: CREW } }, startAt: { lt: toD }, OR: [{ endAt: null }, { endAt: { gt: fromD } }] },
      select: {
        operationId: true, employeeId: true, type: true, minutes: true, startAt: true, endAt: true,
        reasonCode: { select: { code: true, name: true, nameAr: true } },
        operation: { select: { department: true, stationId: true } },
        employee: { select: { department: true, shiftPatternId: true } },
      },
    });
    // people from outside the production crews who booked work here count with the department they worked for
    for (const l of labourRows) {
      if (crewIds.has(l.employeeId)) continue;
      const home = deptOf(l.employee.department);
      if (home) continue;
      const d = deptOf(l.operation.department);
      if (d && d !== 'COPPER') crewIds.set(l.employeeId, d);
    }

    const completed = await this.prisma.panelOperation.findMany({
      where: { factoryId, department: { in: CREW }, status: 'COMPLETED', completedAt: { gte: fromD, lt: toD } },
      select: { id: true },
    });
    const stepIds = [...new Set([...labourRows.map((l) => l.operationId), ...completed.map((c) => c.id)])];
    const [stepRows, allDirect, attendance, areaRows] = await Promise.all([
      stepIds.length ? this.prisma.panelOperation.findMany({
        where: { id: { in: stepIds } },
        select: {
          id: true, department: true, stdMinutes: true, status: true, completedAt: true, stationId: true,
          ncrs: { select: { createdAt: true }, orderBy: { createdAt: 'asc' }, take: 1 },
          checkpointResults: { where: { result: 'FAIL' }, select: { createdAt: true }, orderBy: { createdAt: 'asc' }, take: 1 },
          torqueRecords: { where: { result: 'FAIL' }, select: { createdAt: true }, orderBy: { createdAt: 'asc' }, take: 1 },
          wiringCheckRecords: { where: { result: 'FAIL' }, select: { createdAt: true }, orderBy: { createdAt: 'asc' }, take: 1 },
          inspections: { where: { result: 'FAIL' }, select: { completedAt: true, createdAt: true }, orderBy: { createdAt: 'asc' }, take: 1 },
          operationLabours: { where: { type: 'REWORK' }, select: { startAt: true }, orderBy: { startAt: 'asc' }, take: 1 },
        },
      }) : [],
      stepIds.length ? this.prisma.operationLabour.findMany({ where: { operationId: { in: stepIds }, type: 'DIRECT' }, select: { operationId: true, minutes: true, startAt: true, endAt: true } }) : [],
      crewIds.size ? this.prisma.attendance.findMany({ where: { factoryId, employeeId: { in: [...crewIds.keys()] }, clockIn: { lt: toD, gte: new Date(from - DAY) } }, select: { employeeId: true, clockIn: true, clockOut: true } }) : [],
      this.prisma.station.findMany({ where: { factoryId }, select: { id: true, code: true, name: true, nameAr: true, type: true, area: { select: { code: true, type: true } } } }),
    ]);

    // ── planned hours of each person
    const attByPerson = new Map<string, Iv[]>();
    const attDays: Record<string, Set<number>> = { MECHANICAL: new Set(), ELECTRICAL: new Set() };
    for (const a of attendance) {
      const d = crewIds.get(a.employeeId)!;
      attByPerson.set(a.employeeId, [...(attByPerson.get(a.employeeId) ?? []), segOf(a.clockIn, a.clockOut, now)]);
      attDays[d].add(cal[d].dayIndex(+a.clockIn));
    }
    const empById = new Map(employees.map((e) => [e.id, e]));
    const crews: Record<string, Person[]> = { MECHANICAL: [], ELECTRICAL: [] };
    const personPlan = new Map<string, Iv[]>();
    for (const [id, d] of crewIds) {
      const e = empById.get(id);
      const shift = cals.personCal(e?.shiftPatternId ?? null, d);
      const win = windowsOf(shift, from, to);
      const att = merge(attByPerson.get(id) ?? []);
      // on a day the department clocks in, a person counts only while clocked in
      const planned = merge(win.flatMap((w) => (attDays[d].has(cal[d].dayIndex(w[0])) ? intersect([w], att) : [w])));
      crews[d].push({ id, dept: e?.department ?? null, planned });
      personPlan.set(id, planned);
    }
    // a booker with no crew of their own (a person off the employee list) is clipped to the department's hours
    const deptWin: Record<string, Iv[]> = { MECHANICAL: windowsOf(cal.MECHANICAL, from, to), ELECTRICAL: windowsOf(cal.ELECTRICAL, from, to) };

    const stations = new Map(areaRows.map((s) => [s.id, { code: s.code, name: s.name, nameAr: s.nameAr, dept: OEE_AREA_DEPT[s.area.type] ?? null, area: s.area.code, type: s.type as string }]));
    const labour: LabourSeg[] = [];
    for (const l of labourRows) {
      const d = deptOf(l.operation.department);
      if (!d || d === 'COPPER') continue;
      const seg = segOf(l.startAt, l.endAt, now);
      const wall = (seg[1] - seg[0]) / MINUTE;
      if (wall <= 0) continue;
      labour.push({ op: l.operationId, dept: d, person: l.employeeId, type: l.type, seg, eff: Math.min(wall, l.minutes ?? wall), station: l.operation.stationId, reason: l.reasonCode });
      if (!personPlan.has(l.employeeId)) personPlan.set(l.employeeId, deptWin[d]);
    }
    const totalByOp = new Map<string, number>();
    for (const l of allDirect) {
      const seg = segOf(l.startAt, l.endAt, now);
      const wall = (seg[1] - seg[0]) / MINUTE;
      totalByOp.set(l.operationId, (totalByOp.get(l.operationId) ?? 0) + Math.max(0, Math.min(wall, l.minutes ?? wall)));
    }
    const steps = new Map<string, Step>();
    for (const s of stepRows) {
      const d = deptOf(s.department);
      if (!d) continue;
      const fails = [
        s.ncrs[0]?.createdAt, s.checkpointResults[0]?.createdAt, s.torqueRecords[0]?.createdAt, s.wiringCheckRecords[0]?.createdAt,
        s.inspections[0]?.completedAt ?? s.inspections[0]?.createdAt, s.operationLabours[0]?.startAt,
      ].filter((x): x is Date => !!x).map((x) => +x);
      steps.set(s.id, { id: s.id, dept: d, std: s.stdMinutes ?? 0, done: s.status === 'COMPLETED', completedAt: s.completedAt ? +s.completedAt : null, station: s.stationId, firstFail: fails.length ? Math.min(...fails) : null, labourAll: totalByOp.get(s.id) ?? 0 });
    }

    // ── copper machines, their stops and their operations
    const [machineRows, downRows, cuRows] = await Promise.all([
      this.prisma.machine.findMany({ where: { factoryId, department: 'COPPER', isActive: true, status: { not: 'RETIRED' }, type: { not: 'CRANE' } }, select: { id: true, code: true, name: true, nameAr: true, status: true, idealCycleMin: true, area: { select: { code: true } } }, orderBy: { code: 'asc' } }),
      this.prisma.machineDowntime.findMany({
        where: { factoryId, startAt: { lt: toD }, OR: [{ endAt: null }, { endAt: { gt: fromD } }] },
        select: { machineId: true, stationId: true, areaId: true, kind: true, startAt: true, endAt: true, note: true, reasonCode: { select: { code: true, name: true, nameAr: true } } },
      }),
      this.prisma.copperOperation.findMany({
        where: { factoryId, machineId: { not: null }, startedAt: { not: null, lt: toD }, OR: [{ completedAt: null, status: { in: ['IN_PROGRESS', 'PAUSED'] } }, { completedAt: { gt: fromD } }] },
        select: { machineId: true, startedAt: true, completedAt: true, status: true, actualMinutes: true, stdMinutes: true, qtyPlanned: true, qtyDone: true, qtyRejected: true },
      }),
    ]);
    const machines: MachineRow[] = machineRows.map((m) => ({ id: m.id, code: m.code, name: m.name, nameAr: m.nameAr, status: m.status, area: m.area?.code ?? null, ideal: m.idealCycleMin }));
    const idealOf = new Map(machines.map((m) => [m.id, m.ideal]));
    const downs: Down[] = downRows.map((d) => ({ machine: d.machineId, station: d.stationId, area: d.areaId, kind: d.kind, seg: [+d.startAt, d.endAt ? +d.endAt : now] as Iv, reason: d.reasonCode, note: d.note }));
    const cuOps: CuOp[] = [];
    for (const o of cuRows) {
      if (!o.machineId || !idealOf.has(o.machineId) || !o.startedAt) continue;
      const done = !!o.completedAt;
      const seg: Iv = [+o.startedAt, done ? +o.completedAt! : now];
      const wall = (seg[1] - seg[0]) / MINUTE;
      if (wall <= 0) continue;
      const perPiece = idealOf.get(o.machineId) ?? (o.stdMinutes != null ? o.stdMinutes / Math.max(1, o.qtyPlanned) : 0);
      cuOps.push({ machine: o.machineId, seg, eff: done && o.actualMinutes != null ? Math.min(wall, o.actualMinutes) : o.status === 'PAUSED' ? 0 : wall, done, perPiece, qty: o.qtyDone, rejected: o.qtyRejected });
    }

    const targets = {} as OeeData['targets'];
    for (const d of OEE_DEPTS) {
      const own = defs.find((x) => x.code === KPI_OF[d]);
      const cat = KPI_CATALOG.find((x) => x.code === KPI_OF[d])!;
      targets[d] = { target: own ? own.target : cat.target, targetText: own?.targetText ?? cat.targetText, frequency: own?.frequency ?? cat.frequency, name: own?.name ?? cat.name, nameAr: own?.nameAr ?? cat.nameAr };
    }
    return { from, to, now, timeZone, cal, crews, personPlan, labour, steps, stations, machines, cuWindows: windowsOf(cal.COPPER, from, to), downs, cuOps, targets };
  }

  // ═════════════════════════════════════════════════════════ evaluating a window

  /** OEE totals of a crew between a and b, with the same totals per station. */
  crew(data: OeeData, dept: OeeDept, a: number, b: number) {
    const people = data.crews[dept] ?? [];
    const planned = people.reduce((n, p) => n + minutesOf(clip(p.planned, a, b)), 0);
    const losses = new Map<string, Loss>();
    const addLoss = (key: string, label: string, labelAr: string | null, minutes: number, kind: Loss['kind']) => {
      if (minutes <= 0) return;
      const c = losses.get(key);
      if (c) c.minutes += minutes; else losses.set(key, { key, label, labelAr, minutes, kind });
    };
    const planCache = new Map<string, Iv[]>();
    const planOf = (person: string) => {
      let c = planCache.get(person);
      if (!c) { c = clip(data.personPlan.get(person) ?? [], a, b); planCache.set(person, c); }
      return c;
    };
    let operating = 0;
    const byStep = new Map<string, { inMin: number; before: number }>();
    const byStation = new Map<string, { operating: number; earned: number; good: number }>();
    const stationOf = (id: string | null) => id ?? '-';
    for (const l of data.labour) {
      if (l.dept !== dept) continue;
      const wall = (l.seg[1] - l.seg[0]) / MINUTE;
      const inPlan = overlapMin(l.seg, planOf(l.person));
      const share = wall > 0 ? l.eff * (inPlan / wall) : 0;
      if (l.type === 'DIRECT' || l.type === 'REWORK') {
        operating += share;
        const st = byStation.get(stationOf(l.station)) ?? { operating: 0, earned: 0, good: 0 };
        st.operating += share;
        byStation.set(stationOf(l.station), st);
        if (l.type === 'DIRECT') {
          const s = byStep.get(l.op) ?? { inMin: 0, before: 0 };
          s.inMin += share;
          s.before += wall > 0 ? l.eff * (overlapMin(l.seg, [[l.seg[0], a]]) / wall) : 0;
          byStep.set(l.op, s);
        }
      } else if (l.type === 'WAITING') {
        addLoss(`wait:${l.reason?.code ?? '-'}`, l.reason ? l.reason.name : 'Waiting, no reason given', l.reason?.nameAr ?? null, share, 'waiting');
      } else {
        addLoss('indirect', 'Indirect work', null, share, 'waiting');
      }
    }
    let earned = 0, good = 0;
    for (const [id, s] of byStep) {
      const step = data.steps.get(id);
      if (!step) continue;
      const e = earnedIn({ std: step.std, done: step.done, labourAll: step.labourAll, labourBefore: s.before, labourIn: s.inMin });
      const ok = step.firstFail == null || step.firstFail >= b;
      earned += e;
      if (ok) good += e;
      const st = byStation.get(stationOf(step.station)) ?? { operating: 0, earned: 0, good: 0 };
      st.earned += e; if (ok) st.good += e;
      byStation.set(stationOf(step.station), st);
    }
    // the client's counts: steps finished in the window, and how many were right first time
    let total = 0, right = 0;
    for (const s of data.steps.values()) {
      if (s.dept !== dept || !s.completedAt || s.completedAt < a || s.completedAt >= b) continue;
      total++;
      if (s.firstFail == null || s.firstFail >= b) right++;
    }
    const totals: OeeTotals = {
      planned, operating, earned, good,
      losses: [...losses.values(), { key: 'idle', label: 'Not booked to any step', labelAr: null, minutes: 0, kind: 'idle' }],
      count: { total, good: right, unit: 'steps' },
    };
    const stations = [...byStation.entries()].filter(([k]) => k !== '-').map(([k, v]) => {
      const s = data.stations.get(k);
      return {
        id: k, code: s?.code ?? '-', name: s?.name ?? '-', nameAr: s?.nameAr ?? null,
        operatingH: round1(v.operating / 60), earnedH: round1(v.earned / 60),
        performance: v.operating > 0 ? round1(Math.min(100, (v.earned / v.operating) * 100)) : null,
        quality: v.earned > 0 ? round1((v.good / v.earned) * 100) : null,
      };
    }).sort((x, y) => y.operatingH - x.operatingH);
    return { totals, resources: people.length, stations };
  }

  /**
   * OEE of each mechanical or electrical workstation (the work centre the crew
   * comes to) between a and b, as a work unit:
   *   planned production time = the department's shift hours at the station,
   *     less planned stops booked on it;
   *   operating time = the hours someone did direct or rework labour there,
   *     less unplanned stops; waiting at the station by reason (while nobody
   *     worked there), stops by reason and time with no work are the losses;
   *   performance = standard minutes earned there ÷ the person-minutes worked
   *     there (several people can work at one station at once);
   *   quality = standard minutes of steps right first time ÷ earned.
   * Earned and good are carried in operating-time units (scaled by occupied ÷
   * person-minutes) so that computeOee gives P = earned ÷ person-minutes and
   * the time model stays A × P × Q.
   */
  stationsIn(data: OeeData, a: number, b: number, only?: string) {
    const out: Array<{ id: string; station: { code: string; name: string; nameAr: string | null; dept: OeeDept; area: string; type: string }; totals: OeeTotals; people: number }> = [];
    for (const [id, st] of data.stations) {
      if (only && id !== only) continue;
      if (!st.dept || st.dept === 'COPPER') continue;
      const dept = st.dept;
      const shift = windowsOf(data.cal[dept], a, b);
      const own = data.downs.filter((d) => d.station === id);
      const plannedStopIv = intersect(merge(own.filter((d) => d.kind === 'PLANNED').map((d) => d.seg)), shift);
      const plannedIv = subtract(shift, plannedStopIv);
      const unplanned = own.filter((d) => d.kind !== 'PLANNED');
      const downIv = intersect(merge(unplanned.map((d) => d.seg)), plannedIv);
      const losses: Loss[] = [];
      const addLoss = (key: string, label: string, labelAr: string | null, minutes: number, kind: Loss['kind']) => {
        if (minutes <= 0) return;
        const c = losses.find((x) => x.key === key);
        if (c) c.minutes += minutes; else losses.push({ key, label, labelAr, minutes, kind });
      };
      for (const d of unplanned) {
        const label = d.reason?.name ?? (d.kind === 'BREAKDOWN' ? 'Breakdown' : 'Unplanned stop');
        addLoss(`stop:${d.kind}:${d.reason?.code ?? '-'}`, label, d.reason?.nameAr ?? null, overlapMin(d.seg, plannedIv), 'stop');
      }
      const mine = data.labour.filter((l) => l.station === id);
      const work = mine.filter((l) => l.type === 'DIRECT' || l.type === 'REWORK');
      const busyIv = subtract(intersect(merge(work.map((l) => l.seg)), plannedIv), downIv);
      const occupied = minutesOf(busyIv);
      // waiting at the station while nobody worked there and it was not stopped
      let free = subtract(subtract(plannedIv, downIv), busyIv);
      for (const l of mine.filter((x) => x.type !== 'DIRECT' && x.type !== 'REWORK').sort((x, y) => x.seg[0] - y.seg[0])) {
        const m = overlapMin(l.seg, free);
        if (m <= 0) continue;
        free = subtract(free, [l.seg]);
        if (l.type === 'WAITING') addLoss(`wait:${l.reason?.code ?? '-'}`, l.reason ? l.reason.name : 'Waiting, no reason given', l.reason?.nameAr ?? null, m, 'waiting');
        else addLoss('indirect', 'Indirect work', null, m, 'waiting');
      }
      let personMin = 0;
      const people = new Set<string>();
      const byStep = new Map<string, { inMin: number; before: number }>();
      for (const l of work) {
        const wall = (l.seg[1] - l.seg[0]) / MINUTE;
        if (wall <= 0) continue;
        const inPlan = l.eff * (overlapMin(l.seg, plannedIv) / wall);
        personMin += inPlan;
        if (inPlan > 0) people.add(l.person);
        if (l.type !== 'DIRECT') continue;
        const s = byStep.get(l.op) ?? { inMin: 0, before: 0 };
        s.inMin += inPlan;
        s.before += l.eff * (overlapMin(l.seg, [[l.seg[0], a]]) / wall);
        byStep.set(l.op, s);
      }
      let earned = 0, good = 0;
      for (const [op, v] of byStep) {
        const step = data.steps.get(op);
        if (!step) continue;
        const e = earnedIn({ std: step.std, done: step.done, labourAll: step.labourAll, labourBefore: v.before, labourIn: v.inMin });
        earned += e;
        if (step.firstFail == null || step.firstFail >= b) good += e;
      }
      let total = 0, right = 0;
      for (const s of data.steps.values()) {
        if (s.station !== id || !s.completedAt || s.completedAt < a || s.completedAt >= b) continue;
        total++;
        if (s.firstFail == null || s.firstFail >= b) right++;
      }
      const scale = personMin > 0 ? occupied / personMin : 0;
      losses.push({ key: 'idle', label: 'No work at the station', labelAr: null, minutes: 0, kind: 'idle' });
      const totals: OeeTotals = {
        planned: minutesOf(plannedIv), plannedStops: minutesOf(plannedStopIv), operating: occupied,
        earned: earned * scale, good: good * scale, losses, count: { total, good: right, unit: 'steps' },
      };
      out.push({ id, station: { ...st, dept }, totals, people: people.size });
    }
    return out;
  }

  /** OEE totals of each copper machine between a and b. */
  machinesIn(data: OeeData, a: number, b: number, only?: string) {
    const shift = clip(data.cuWindows, a, b);
    return data.machines.filter((m) => !only || m.id === only).map((m) => {
      const own = data.downs.filter((d) => d.machine === m.id);
      const plannedStopIv = intersect(merge(own.filter((d) => d.kind === 'PLANNED').map((d) => d.seg)), shift);
      const plannedIv = subtract(shift, plannedStopIv);
      const unplanned = own.filter((d) => d.kind !== 'PLANNED');
      const downIv = intersect(merge(unplanned.map((d) => d.seg)), plannedIv);
      const runnable = subtract(plannedIv, downIv);
      const losses: Loss[] = [];
      for (const d of unplanned) {
        const minutes = overlapMin(d.seg, plannedIv);
        if (minutes <= 0) continue;
        const key = `stop:${d.kind}:${d.reason?.code ?? '-'}`;
        const label = d.reason?.name ?? (d.kind === 'BREAKDOWN' ? 'Breakdown' : 'Unplanned stop');
        const c = losses.find((x) => x.key === key);
        if (c) c.minutes += minutes; else losses.push({ key, label, labelAr: d.reason?.nameAr ?? null, minutes, kind: 'stop' });
      }
      losses.push({ key: 'idle', label: 'No job on the machine', labelAr: null, minutes: 0, kind: 'idle' });
      let operating = 0, earned = 0, good = 0, total = 0, okPieces = 0;
      for (const o of data.cuOps) {
        if (o.machine !== m.id) continue;
        const wall = (o.seg[1] - o.seg[0]) / MINUTE;
        const inWindow = overlapMin(o.seg, [[a, b]]) / wall;
        if (inWindow <= 0) continue;
        operating += o.eff * (overlapMin(o.seg, runnable) / wall);
        const pieces = o.qty * inWindow;
        const goodPieces = Math.max(0, o.qty - o.rejected) * inWindow;
        total += pieces; okPieces += goodPieces;
        earned += o.perPiece * pieces;
        good += o.perPiece * goodPieces;
      }
      const totals: OeeTotals = {
        planned: minutesOf(plannedIv), plannedStops: minutesOf(plannedStopIv),
        operating: Math.min(operating, minutesOf(runnable)), earned, good, losses,
        count: { total, good: okPieces, unit: 'pieces' },
      };
      return { machine: m, totals };
    });
  }

  /** Totals of one department between a and b. */
  totalsOf(data: OeeData, dept: OeeDept, a: number, b: number): { totals: OeeTotals; resources: number } {
    if (dept === 'COPPER') {
      const ms = this.machinesIn(data, a, b);
      return { totals: addTotals(ms.map((m) => m.totals)), resources: ms.length };
    }
    const c = this.crew(data, dept, a, b);
    return { totals: c.totals, resources: c.resources };
  }

  private deptRow(data: OeeData, dept: OeeDept, totals: OeeTotals, resources: number): DeptOee {
    const result = computeOee(totals);
    const t = data.targets[dept];
    return { department: dept, code: KPI_OF[dept], basis: dept === 'COPPER' ? 'machines' : 'crew', resources, target: t.target, targetText: t.targetText, frequency: t.frequency, status: oeeStatus(result.oee, t.target), result };
  }

  /** Plant-local day boundaries between two instants, for the trend. */
  private buckets(data: OeeData, from: number, to: number, bucket: 'day' | 'week'): Array<{ at: string; a: number; b: number }> {
    const cal = data.cal.MECHANICAL;
    const out: Array<{ at: string; a: number; b: number }> = [];
    const step = bucket === 'week' ? 7 : 1;
    for (let d = cal.dayIndex(from); ; d += step) {
      const a = Math.max(from, cal.midnight(d));
      const b = Math.min(to, cal.midnight(d + step));
      if (a >= to) break;
      if (b > a) out.push({ at: new Date(d * DAY).toISOString().slice(0, 10), a, b });
      if (out.length > 400) break;
    }
    return out;
  }

  // ═════════════════════════════════════════════════════════ what the screens read

  /** The KPI value for the KPI board, the snapshots and the threshold alert. */
  async kpiValue(factoryId: string, dept: Department, from: Date, to: Date) {
    const d = deptOf(dept);
    if (!d) return { value: null, note: 'OEE is measured for the mechanical, electrical and copper departments' };
    const data = await this.load(factoryId, +from, +to);
    const { totals } = this.totalsOf(data, d, data.from, data.to);
    const r = computeOee(totals);
    if (r.oee == null) return { value: null, note: d === 'COPPER' ? 'No machine time planned or recorded' : 'No crew time planned or recorded' };
    return { value: r.oee, numerator: r.availability, denominator: r.performance, note: `A ${r.availability ?? '—'}% × P ${r.performance ?? '—'}% × Q ${r.quality ?? '—'}%` };
  }

  /** Today so far; on a day off (a Friday, a holiday) the last working day, so the screens still say something true. */
  private workingDay(data: OeeData, now: number) {
    const cal = data.cal.MECHANICAL;
    const today = cal.dayIndex(now);
    for (let back = 0; back < 8; back++) {
      const a = cal.midnight(today - back), b = Math.min(now, cal.midnight(today - back + 1));
      if (OEE_DEPTS.some((d) => this.totalsOf(data, d, a, b).totals.planned > 0)) return { a, b, dayIx: today - back, isToday: back === 0 };
    }
    return { a: cal.midnight(today), b: now, dayIx: today, isToday: true };
  }

  /** The records of the period a screen asks for: the last n days, two dates, or today so far (the last working day on a day off). */
  private async window(factoryId: string, q: { from?: string; to?: string; days?: string; today?: string }) {
    const now = Date.now();
    const to = q.to ? +new Date(q.to) : now;
    const from = q.today ? now - 9 * DAY : q.from ? +new Date(q.from) : to - Math.min(Math.max(Number(q.days) || 7, 1), 366) * DAY;
    if (!isFinite(from) || !isFinite(to) || from >= to) throw new BadRequestException('Invalid period');
    if (to - from > 366 * DAY) throw new BadRequestException('A period of at most a year');
    const data = await this.load(factoryId, from, to, now);
    let day: string | null = null, isToday = true;
    if (q.today === '1' || q.today === 'true') { const w = this.workingDay(data, now); data.from = w.a; data.to = w.b; day = new Date(w.dayIx * DAY).toISOString().slice(0, 10); isToday = w.isToday; }
    const bucket: 'day' | 'week' = data.to - data.from > 62 * DAY ? 'week' : 'day';
    return { data, day, isToday, bucket };
  }

  /** One row per workstation of a department, with its own A × P × Q. */
  private stationRows(data: OeeData, dept: OeeDept, a: number, b: number) {
    const hours = new Map(this.crew(data, dept, a, b).stations.map((x) => [x.id, x]));
    return this.stationsIn(data, a, b).filter((x) => x.station.dept === dept).map(({ id, station: st, totals, people }) => {
      const r = computeOee(totals);
      const h = hours.get(id);
      return {
        id, code: st.code, name: st.name, nameAr: st.nameAr, area: st.area, type: st.type, ...pickFactors(r),
        plannedH: round1(r.time.planned / 60), occupiedH: round1(r.time.operating / 60), operatingH: h?.operatingH ?? 0, earnedH: h?.earnedH ?? 0,
        people, steps: r.count?.total ?? 0, rightFirstTime: r.count?.good ?? 0, status: oeeStatus(r.oee, data.targets[dept].target),
      };
    }).sort((x, y) => (y.oee ?? -1) - (x.oee ?? -1) || y.occupiedH - x.occupiedH);
  }

  /**
   * The OEE of one machine or one workstation: its factors, time model, losses,
   * trend and stops, with the other machines or stations of its department to move to.
   */
  async resource(user: Actor, q: { kind?: string; id?: string; from?: string; to?: string; days?: string; today?: string }) {
    requirePermission(user, 'cockpit:read');
    const kind = q.kind === 'machine' ? 'machine' : q.kind === 'station' ? 'station' : null;
    if (!kind || !q.id) throw new BadRequestException('Name a machine or a workstation');
    const { data, day, isToday, bucket } = await this.window(factoryOf(user), q);
    const id = q.id;
    const totalsIn = (a: number, b: number) => kind === 'machine' ? this.machinesIn(data, a, b, id)[0]?.totals : this.stationsIn(data, a, b, id)[0]?.totals;
    let head: { code: string; name: string; nameAr: string | null; area: string | null; type: string | null; status: string | null; department: OeeDept; people?: number };
    if (kind === 'machine') {
      const m = data.machines.find((x) => x.id === id);
      if (!m) throw new BadRequestException('OEE is measured for the active copper machines');
      head = { code: m.code, name: m.name, nameAr: m.nameAr, area: m.area, type: null, status: m.status, department: 'COPPER' };
    } else {
      const st = data.stations.get(id);
      if (!st || !st.dept || st.dept === 'COPPER') throw new BadRequestException('OEE is measured for the mechanical and electrical workstations');
      head = { code: st.code, name: st.name, nameAr: st.nameAr, area: st.area, type: st.type, status: null, department: st.dept, people: this.stationsIn(data, data.from, data.to, id)[0]?.people ?? 0 };
    }
    const totals = totalsIn(data.from, data.to)!;
    const result = computeOee(totals);
    const t = data.targets[head.department];
    const trend = this.buckets(data, data.from, data.to, bucket).map((k) => {
      const r = computeOee(totalsIn(k.a, k.b)!);
      return { at: k.at, oee: r.oee, availability: r.availability, performance: r.performance, quality: r.quality };
    });
    const stops = data.downs.filter((d) => (kind === 'machine' ? d.machine === id : d.station === id) && overlapMin(d.seg, [[data.from, data.to]]) > 0)
      .map((d) => ({ kind: d.kind, reason: d.reason?.name ?? d.note ?? '-', reasonAr: d.reason?.nameAr ?? null, start: new Date(d.seg[0]).toISOString(), minutes: round1(overlapMin(d.seg, [[data.from, data.to]])), open: d.seg[1] >= data.now - 1000 }))
      .sort((x, y) => y.start.localeCompare(x.start)).slice(0, 50);
    const siblings = kind === 'machine'
      ? this.machinesIn(data, data.from, data.to).map(({ machine: m, totals: x }) => ({ id: m.id, code: m.code, name: m.name, nameAr: m.nameAr, oee: computeOee(x).oee }))
      : this.stationsIn(data, data.from, data.to).filter((x) => x.station.dept === head.department).map((x) => ({ id: x.id, code: x.station.code, name: x.station.name, nameAr: x.station.nameAr, oee: computeOee(x.totals).oee }));
    return {
      kind, id, ...head, basis: kind === 'machine' ? 'machine' : 'station', kpi: KPI_OF[head.department],
      target: t.target, targetText: t.targetText, frequency: t.frequency, status: oeeStatus(result.oee, t.target), result,
      from: new Date(data.from).toISOString(), to: new Date(data.to).toISOString(), timeZone: data.timeZone, bucket, day, isToday,
      trend, stops, siblings: siblings.sort((x, y) => x.code.localeCompare(y.code)),
    };
  }

  /** OEE of a period by department, with the time model, the losses, the trend and each station or machine. */
  async period(user: Actor, q: { from?: string; to?: string; department?: string; days?: string; today?: string }) {
    requirePermission(user, 'cockpit:read');
    const { data, day, isToday, bucket } = await this.window(factoryOf(user), q);
    const depts = OEE_DEPTS.filter((d) => !q.department || d === q.department);
    const buckets = this.buckets(data, data.from, data.to, bucket);
    const departments = depts.map((dept) => {
      const whole = this.totalsOf(data, dept, data.from, data.to);
      const row = this.deptRow(data, dept, whole.totals, whole.resources);
      const trend = buckets.map((k) => {
        const r = computeOee(this.totalsOf(data, dept, k.a, k.b).totals);
        return { at: k.at, oee: r.oee, availability: r.availability, performance: r.performance, quality: r.quality };
      });
      const extra = dept === 'COPPER'
        ? {
          machines: this.machinesIn(data, data.from, data.to).map(({ machine: m, totals }) => {
            const r = computeOee(totals);
            return { id: m.id, code: m.code, name: m.name, nameAr: m.nameAr, status: m.status, ...pickFactors(r), plannedH: round1(r.time.planned / 60), operatingH: round1(r.time.operating / 60), downH: round1(totals.losses!.filter((l) => l.kind === 'stop').reduce((n, l) => n + l.minutes, 0) / 60), pieces: r.count?.total ?? 0, good: r.count?.good ?? 0, statusVsTarget: oeeStatus(r.oee, data.targets.COPPER.target) };
          }),
        }
        : { stations: this.stationRows(data, dept, data.from, data.to) };
      const stops = data.downs.filter((d) => d.kind !== 'PLANNED' && (dept === 'COPPER' ? !!d.machine && data.machines.some((m) => m.id === d.machine) : !!d.station && data.stations.get(d.station)?.dept === dept))
        .map((d) => ({ where: d.machine ? data.machines.find((m) => m.id === d.machine)?.code ?? '-' : data.stations.get(d.station!)?.code ?? '-', kind: d.kind, reason: d.reason?.name ?? d.note ?? '-', reasonAr: d.reason?.nameAr ?? null, start: new Date(d.seg[0]).toISOString(), minutes: round1(overlapMin(d.seg, [[data.from, data.to]])), open: d.seg[1] >= data.now - 1000 }))
        .sort((x, y) => y.start.localeCompare(x.start)).slice(0, 50);
      return { ...row, trend, stops, ...extra };
    });
    return { from: new Date(data.from).toISOString(), to: new Date(data.to).toISOString(), timeZone: data.timeZone, bucket, day, isToday, departments };
  }

  /** Today so far and the KPI period of each department, and each machine today: the cockpit and the twin read this. */
  async live(user: Actor) {
    requirePermission(user, 'cockpit:read');
    return this.liveOf(factoryOf(user));
  }

  async liveOf(factoryId: string) {
    const hit = this.liveCache.get(factoryId);
    if (hit && Date.now() - hit.at < 30_000) return hit.value;
    const value = await this.computeLive(factoryId);
    this.liveCache.set(factoryId, { at: Date.now(), value });
    return value;
  }

  private async computeLive(factoryId: string) {
    const now = Date.now();
    const data = await this.load(factoryId, now - 9 * DAY, now, now);
    const { a, b, dayIx, isToday } = this.workingDay(data, now);
    const periodDays = (f: string) => (f === 'WEEKLY' ? 7 : f === 'MONTHLY' ? 30 : 1);
    const departments = OEE_DEPTS.map((dept) => {
      const t = this.totalsOf(data, dept, a, b);
      const row = this.deptRow(data, dept, t.totals, t.resources);
      const days = periodDays(data.targets[dept].frequency);
      const pFrom = days === 1 ? a : now - days * DAY;
      const p = computeOee(this.totalsOf(data, dept, pFrom, days === 1 ? b : now).totals);
      return { ...row, period: { days, from: new Date(pFrom).toISOString(), ...pickFactors(p) } };
    });
    const machines = this.machinesIn(data, a, b).map(({ machine: m, totals }) => {
      const r = computeOee(totals);
      return { id: m.id, code: m.code, area: m.area, ...pickFactors(r), status: oeeStatus(r.oee, data.targets.COPPER.target) };
    });
    const stations = this.stationsIn(data, a, b).map(({ id, station: st, totals }) => {
      const r = computeOee(totals);
      return { id, code: st.code, area: st.area, department: st.dept, ...pickFactors(r), status: oeeStatus(r.oee, data.targets[st.dept].target) };
    });
    return { at: new Date(now).toISOString(), from: new Date(a).toISOString(), to: new Date(b).toISOString(), day: new Date(dayIx * DAY).toISOString().slice(0, 10), isToday, timeZone: data.timeZone, departments, machines, stations, areaDept: OEE_AREA_DEPT };
  }
}

function pickFactors(r: OeeResult) {
  return { oee: r.oee, availability: r.availability, performance: r.performance, quality: r.quality };
}
