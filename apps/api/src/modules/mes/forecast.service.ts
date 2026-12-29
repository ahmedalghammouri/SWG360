import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { type Actor, can, factoryOf, requirePermission, round1 } from './common';
import { DAY, MIN, WorkCalendar, loadJobs, type EngineStation, type Job as EngineJob, type JobOp, type Lane, type WorkPattern } from './schedule.engine';
import { ScheduleService, horizonOf, inLoadingOrder, loadOf, type Job, type OrderRow, type PlanModel, type PlanStation } from './schedule.service';

const HOUR = 3_600_000;
const LIVE = ['RELEASED', 'KITTED', 'IN_ASSEMBLY', 'INSPECTED', 'IN_TEST', 'ON_HOLD', 'TESTED', 'FAT_PASSED', 'RELEASED_FOR_DISPATCH'] as const;
const COPPER_OPEN = ['RECEIVED', 'DRAWING_CHECKED', 'MATERIAL_SHORT', 'MATERIAL_READY', 'IN_PROGRESS', 'AT_VENDOR', 'INSPECTION', 'ACCEPTED', 'REJECTED', 'PACKED'] as const;
const HISTORY_DAYS = 365;
/** Working hours a hold lasts until the plant has released three of its own. */
const DEFAULT_HOLD_H = 9;
/** Working days a shortage without a date is taken to last. */
const DEFAULT_SHORTAGE_DAYS = 5;
const MAX_CHANGES = 12;
/** A forecast's error is read against the working hours it looked ahead, and no less than a working day. */
const MIN_HORIZON_H = 8;
/** The most minutes a step may be moved back by what past forecasts missed. */
const MAX_WAIT = 45;

// ───────────────────────────────────────────────────────────── small maths

const hash32 = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
/** One number in [0, 1) from a seed (mulberry32). */
const uniform = (seed: number) => { let t = (seed + 0x6d2b79f5) | 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** One standard normal number from a seed (Box-Muller). */
const normal = (seed: number) => Math.sqrt(-2 * Math.log(Math.max(1e-12, uniform(seed)))) * Math.cos(2 * Math.PI * uniform(seed ^ 0x9e3779b9));
const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);
/** Quantile of a sorted list, between the two nearest values. */
function quantile(xs: number[], q: number): number {
  if (!xs.length) return NaN;
  const p = Math.min(1, Math.max(0, q)) * (xs.length - 1);
  const lo = Math.floor(p), hi = Math.ceil(p);
  return xs[lo] + (xs[hi] - xs[lo]) * (p - lo);
}
const median = (xs: number[]) => quantile(sorted(xs), 0.5);
/** Quantile of a sorted list that is one of its values: for instants, where a value between two of them may fall in a night. */
const ranked = (xs: number[], q: number) => xs[clamp(Math.ceil(q * xs.length) - 1, 0, xs.length - 1)];
/** Spread of a list that a few wild values do not move: 1.4826 x the median distance from the median. */
const robustSigma = (xs: number[]) => { const m = median(xs); return 1.4826 * median(xs.map((x) => Math.abs(x - m))); };
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const round2 = (n: number) => Math.round(n * 100) / 100;
const iso = (t: number) => new Date(t).toISOString();
/** Let the requests that wait be served: the many runs of a forecast take about a second in all, a few at a time. */
const breathe = () => new Promise<void>((resolve) => setImmediate(resolve));

// ───────────────────────────────────────────────────────────── what a scenario may change

export type Change =
  | { kind: 'crew'; station: string; delta: number }
  | { kind: 'overtime'; area?: string | null; hours: number; saturday?: boolean; days?: number }
  | { kind: 'down'; station?: string; machine?: string; days: number }
  | { kind: 'delay'; order: string; days: number }
  | { kind: 'hold'; unit: string; days: number }
  | { kind: 'release'; unit: string }
  | { kind: 'priority'; order: string; priority: number }
  | { kind: 'order'; family: string; quantity: number; start?: string; due?: string };

/** Who may keep a scenario under a name, or remove one: those who change production records or release production. Anyone who reads production may try one out. */
export const maySaveScenario = (user: Actor) => can(user, 'production:write') || can(user, 'production:release');

interface Applied {
  capacity: Map<string, number>;
  closed: Array<{ stationId: string; from: number; to: number }>;
  closedMachines: Array<{ stationId: string; from: number; to: number; reason: string }>;
  overtime: Array<{ areaId: string | null; areaType: string | null; copper: boolean; minutes: number; saturday: boolean; untilDay: number }>;
  delay: Map<string, number>;
  unitHold: Map<string, number>;
  released: Set<string>;
  priority: Map<string, number>;
  extra: Job[];
}
const NOTHING: Applied = { capacity: new Map(), closed: [], closedMachines: [], overtime: [], delay: new Map(), unitHold: new Map(), released: new Set(), priority: new Map(), extra: [] };

// ───────────────────────────────────────────────────────────── history

interface StepHistory { n: number; factor: number; sigma: number; lag: number; gaps: number[]; skip: number; name: string; step: string | null }
/** What the plant's own records say about how long things take. */
export interface History {
  operations: number;
  days: number;
  steps: Map<string, StepHistory>;
  plant: { n: number; factor: number; sigma: number; lag: number; gaps: number[] };
  /** spread common to all the steps of one unit */
  unitSigma: number;
  copper: Map<string, { n: number; factor: number; sigma: number }>;
  /** working hours past holds lasted, shortest first */
  holdHours: number[];
  /** holds raised per finished step */
  holdRate: number;
  /** minutes a machine stop lasts, by kind (median) */
  downMinutes: Map<string, number>;
  /** working hours a finished unit stays before it ships (median) */
  shipHours: number;
  /** how the working day is really worked, with the number of steps it was read from */
  pattern: WorkPattern & { n: number; carried: number; ranOn: number };
  /** units whose records lie outside the working calendar: their timing is not read */
  offCalendar: Set<string>;
}

interface HistoryRows {
  since: Date;
  ops: Array<{ panelId: string; opNo: number; routingOperationId: string; name: string; clientStep: string | null; stdMinutes: number | null; actualMinutes: number | null; startedAt: Date | null; completedAt: Date | null; routingOperation: { parallelGroup: string | null } }>;
  skipped: Array<{ panelId: string; opNo: number; routingOperationId: string }>;
  holds: Array<{ createdAt: Date; releasedAt: Date | null }>;
  downs: Array<{ kind: string; startAt: Date; endAt: Date | null }>;
  copper: Array<{ type: string; stdMinutes: number | null; actualMinutes: number | null; completedAt: Date | null }>;
  shipped: Array<{ id: string; shippedAt: Date | null }>;
}

/** A hand-over this short is taken up by the night: the step after it starts when the plant opens. */
const SHORT_HANDOVER = 90;

/**
 * Times and rates from the records up to `asOf`. Nothing after that instant
 * is read, so a past forecast can be rebuilt as it would have been made.
 */
export function calibrate(rows: HistoryRows, cal: WorkCalendar, asOf: number): History {
  const ok = (std: number | null, act: number | null): act is number => !!std && std > 0 && !!act && act > 0 && act / std >= 0.2 && act / std <= 5;
  const done = rows.ops.filter((o) => o.completedAt && +o.completedAt <= asOf && o.startedAt);
  const names = new Map<string, { name: string; step: string | null }>();
  const byUnit = new Map<string, typeof done>();
  for (const o of done) {
    const list = byUnit.get(o.panelId);
    if (list) list.push(o); else byUnit.set(o.panelId, [o]);
    names.set(o.routingOperationId, { name: o.name, step: o.clientStep });
  }
  for (const ops of byUnit.values()) ops.sort((a, b) => a.opNo - b.opNo);

  // ── units whose records do not follow the working calendar (work booked at night or on days off):
  //    how long their steps took still counts, when they were done says nothing about the working day
  const inside = (t: number) => cal.windows(cal.dayIndex(t)).some(([s, e]) => t >= s - 15 * MIN && t <= e);
  const offCalendar = new Set<string>();
  for (const [id, ops] of byUnit) if (ops.length >= 3 && ops.filter((o) => !inside(+o.startedAt!)).length / ops.length >= 0.2) offCalendar.add(id);

  // ── the working day as the records show it: are steps finished on the day they start, how far past
  //    the end of the shift do they run, does work stop for the midday break
  let sameDay = 0, carried = 0, inBreak = 0, nearBreak = 0;
  const overruns: number[] = [];
  const noon = 12 * 60;
  for (const [id, ops] of byUnit) {
    if (offCalendar.has(id)) continue;
    for (const o of ops) {
      if (!ok(o.stdMinutes, o.actualMinutes)) continue;
      const s = +o.startedAt!, e = +o.completedAt!;
      const wins = cal.windows(cal.dayIndex(s));
      if (!wins.length) continue;
      const dayEnd = wins[wins.length - 1][1];
      if (cal.dayIndex(e) !== cal.dayIndex(s)) carried++;
      else { sameDay++; if (e > dayEnd + MIN) overruns.push((e - dayEnd) / MIN); }
      if (cal.breakMin) for (const t of [s, e]) {
        const m = cal.minuteOfDay(t);
        if (m > noon - 60 && m < noon + cal.breakMin + 60) { nearBreak++; if (m > noon + 2 && m < noon + cal.breakMin - 2) inBreak++; }
      }
    }
  }
  const seen = sameDay + carried;
  const pattern = {
    n: seen, carried, ranOn: overruns.length,
    whole: seen >= 50 && carried / seen < 0.03,
    runOn: overruns.length >= 5 && overruns.length / seen >= 0.01 ? Math.round(Math.min(240, quantile(sorted(overruns), 0.95))) : 0,
    throughBreak: cal.breakMin > 0 && nearBreak >= 30 && inBreak / nearBreak >= 0.15,
  };
  // hand-over times are read on the calendar as it is really worked
  const worked = cal.withPattern(pattern);

  // ── step times against standard, and the hand-over time before each step
  const ratios = new Map<string, number[]>();
  const gaps = new Map<string, number[]>();
  const all: number[] = [], allGaps: number[] = [], unitRatios: number[] = [];
  const longest = cal.dayMinutes * 5;
  for (const [id, ops] of byUnit) {
    let std = 0, act = 0, n = 0;
    for (const [i, o] of ops.entries()) {
      if (!ok(o.stdMinutes, o.actualMinutes)) continue;
      const r = Math.log(o.actualMinutes / o.stdMinutes!);
      const rs = ratios.get(o.routingOperationId);
      if (rs) rs.push(r); else ratios.set(o.routingOperationId, [r]);
      all.push(r); std += o.stdMinutes!; act += o.actualMinutes; n++;
      const prev = ops[i - 1];
      if (offCalendar.has(id) || !prev || !ok(prev.stdMinutes, prev.actualMinutes)) continue;
      if (o.routingOperation.parallelGroup && o.routingOperation.parallelGroup === prev.routingOperation.parallelGroup) continue;
      const from = +prev.completedAt!, to = +o.startedAt!;
      if (to < from) continue;
      if (cal.dayIndex(from) !== cal.dayIndex(to)) {
        // The step started on a later day. A night takes a short hand-over up, so this says something
        // only when the step could have been done in what was left of the day and still waited.
        const wins = cal.windows(cal.dayIndex(from));
        const left = wins.length ? worked.between(from, wins[wins.length - 1][1]) : 0;
        if (left < 45 || (pattern.whole && left + pattern.runOn < o.actualMinutes)) continue;
      }
      const g = worked.between(from, to);
      if (g > longest) continue;
      const gs = gaps.get(o.routingOperationId);
      if (gs) gs.push(g); else gaps.set(o.routingOperationId, [g]);
      allGaps.push(g);
    }
    if (n >= 5) unitRatios.push(Math.log(act / std));
  }
  const shrink = (m: number, n: number, prior: number, k: number) => (n * m + k * prior) / (n + k);
  // The typical hand-over is a mean, because the hand-overs of a unit add up and their mean is what
  // moves its finish; it leaves out the longest tenth, so that one wait of days does not set it. The
  // long waits that come up now and then (for a crew, for an answer) stay in the list: the many runs
  // draw from all of it, so they widen the range of a date without moving the plan that is most likely.
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const typical = (gs: number[]) => mean(gs.slice(0, Math.max(1, Math.ceil(gs.length * 0.9))));
  const plantFactor = all.length ? Math.exp(shrink(median(all), all.length, 0, 20)) : 1;
  const plantSigma = all.length >= 10 ? clamp(robustSigma(all), 0.03, 0.5) : 0.15;
  const plantGaps = allGaps.length >= 10 ? sorted(allGaps) : [];
  const plantLag = plantGaps.length ? typical(plantGaps) : 0;
  const skippedBy = new Map<string, number>();
  for (const s of rows.skipped) {
    // a skipped step is known as skipped once a later step of the unit is finished
    if ((byUnit.get(s.panelId) ?? []).some((o) => o.opNo > s.opNo)) skippedBy.set(s.routingOperationId, (skippedBy.get(s.routingOperationId) ?? 0) + 1);
  }
  const doneBy = new Map<string, number>();
  for (const o of done) doneBy.set(o.routingOperationId, (doneBy.get(o.routingOperationId) ?? 0) + 1);
  const steps = new Map<string, StepHistory>();
  for (const id of new Set([...ratios.keys(), ...skippedBy.keys(), ...doneBy.keys()])) {
    const rs = ratios.get(id) ?? [];
    const gs = (gaps.get(id)?.length ?? 0) >= 5 ? sorted(gaps.get(id)!) : plantGaps;
    const sk = skippedBy.get(id) ?? 0, dn = doneBy.get(id) ?? 0;
    steps.set(id, {
      n: rs.length,
      factor: rs.length ? Math.exp(shrink(median(rs), rs.length, Math.log(plantFactor), 4)) : plantFactor,
      sigma: rs.length >= 5 ? clamp(robustSigma(rs), 0.03, 0.5) : plantSigma,
      lag: gs.length ? typical(gs) : 0, gaps: gs,
      skip: sk + dn >= 5 ? sk / (sk + dn) : 0,
      name: names.get(id)?.name ?? '', step: names.get(id)?.step ?? null,
    });
  }
  // spread between units, less what the spread of single steps already explains
  let unitSigma = 0;
  if (unitRatios.length >= 5) {
    const m = mean(unitRatios);
    const v = unitRatios.reduce((a, b) => a + (b - m) ** 2, 0) / (unitRatios.length - 1);
    const perUnit = all.length / Math.max(1, byUnit.size);
    unitSigma = clamp(Math.sqrt(Math.max(0, v - plantSigma ** 2 / Math.max(1, perUnit))), 0, 0.3);
  }
  const copper = new Map<string, { n: number; factor: number; sigma: number }>();
  const cu = new Map<string, number[]>();
  for (const o of rows.copper) if (o.completedAt && +o.completedAt <= asOf && ok(o.stdMinutes, o.actualMinutes)) cu.set(o.type, [...(cu.get(o.type) ?? []), Math.log(o.actualMinutes / o.stdMinutes!)]);
  for (const [type, rs] of cu) copper.set(type, { n: rs.length, factor: Math.exp(shrink(median(rs), rs.length, 0, 4)), sigma: rs.length >= 5 ? clamp(robustSigma(rs), 0.03, 0.5) : 0.15 });
  const released = rows.holds.filter((h) => h.releasedAt && +h.releasedAt <= asOf);
  const holdHours = sorted(released.map((h) => cal.hours(+h.createdAt, +h.releasedAt!)));
  const raised = rows.holds.filter((h) => +h.createdAt <= asOf).length;
  const downBy = new Map<string, number[]>();
  for (const d of rows.downs) if (d.endAt && +d.endAt <= asOf) downBy.set(d.kind, [...(downBy.get(d.kind) ?? []), (+d.endAt - +d.startAt) / MIN]);
  const lastOf = new Map<string, number>();
  for (const [id, ops] of byUnit) lastOf.set(id, Math.max(...ops.map((o) => +o.completedAt!)));
  const stays = rows.shipped.filter((u) => u.shippedAt && +u.shippedAt <= asOf && lastOf.has(u.id) && +u.shippedAt >= lastOf.get(u.id)!).map((u) => cal.hours(lastOf.get(u.id)!, +u.shippedAt!));
  return {
    operations: all.length,
    days: Math.max(1, Math.round((asOf - +rows.since) / DAY)),
    steps, plant: { n: all.length, factor: plantFactor, sigma: plantSigma, lag: plantLag, gaps: plantGaps },
    unitSigma, copper, holdHours,
    holdRate: done.length >= 50 ? Math.min(0.05, raised / done.length) : 0,
    downMinutes: new Map([...downBy].map(([k, v]) => [k, median(v)])),
    shipHours: stays.length >= 3 ? median(stays) : 9,
    pattern, offCalendar,
  };
}

// ───────────────────────────────────────────────────────────── the world the forecast reads

type CopperOrder = { id: string; cwoNo: string; orderId: string | null; priority: number; due: number };
type CopperJob = EngineJob<CopperOrder>;
type MachineLane = EngineStation & { name: string };

interface World {
  factoryId: string;
  now: number;
  m: PlanModel;
  hist: History;
  /** the plant calendar, worked the way the records show */
  cal: WorkCalendar;
  /** qualified people by pool, kept on a step that runs on past the close as long as the records show */
  labour: PlanModel['labour'];
  /** minutes each step starts later than its hand-over time explains: what past forecasts missed, spread over the steps */
  wait: number;
  areas: Array<{ id: string; code: string; name: string; nameAr: string | null; type: string }>;
  machines: Array<{ id: string; code: string; name: string; nameAr: string | null; type: string; areaId: string | null }>;
  /** active holds by unit and by order */
  unitHolds: Map<string, Array<{ holdNo: string; reason: string; since: number }>>;
  orderHolds: Map<string, Array<{ holdNo: string; reason: string; since: number }>>;
  /** open shortages by production order: the latest date promised, or none */
  shortages: Map<string, { eta: number | null; items: number }>;
  copperJobs: CopperJob[];
  machineLanes: MachineLane[];
  /** machines and stations that are stopped now or booked to stop, with the kind of stop; `until` when it is known when they are back */
  stopped: Array<{ id: string; code: string; machine: boolean; kind: string; since: number; from?: number; until?: number | null }>;
  /** FAT with the customer booked for a unit, when it is still ahead */
  fatAt: Map<string, number>;
  /** ... and booked for a whole order, before its units are named */
  fatAtOrder: Map<string, number>;
  fats: Array<{ id: string; fatNo: string; round: number; at: number; units: string[]; orderId: string | null }>;
  units: Map<string, { id: string; serial: string; tag: string | null; jobNo: string | null; status: string; area: string | null; total: number; done: number; orderId: string; orderNo: string }>;
  /** product families that have a released routing: what a scenario may add an order of */
  families: Array<{ code: string; name: string; nameAr: string | null }>;
}

/** One loaded step of the expected plan. */
export interface PlanStep {
  key: string;
  unitId: string | null;
  orderId: string;
  opId: string | null;
  opNo: number;
  name: string;
  nameAr: string | null;
  step: string | null;
  areaId: string | null;
  stationId: string | null;
  station: string | null;
  department: string | null;
  kind: 'live' | 'planned';
  start: number;
  end: number;
  /** the stretches of working time it is worked in, from now on */
  segs: Array<[number, number]>;
  ready: number;
  asked: number;
  /** what held the step back after the step before it: a hold, material, the busbar set, the booked test date */
  why: Why | null;
  /** working minutes it waited for a free station */
  queue: number;
  /** the queue was for a qualified person, not for the station */
  forPeople?: boolean;
  /** working minutes it waited for `why` */
  held: number;
  minutes: number;
  /** minutes of work still to do on it: all of them, or what is left of a step in work */
  left: number;
}
type Why = 'hold' | 'material' | 'delay' | 'busbars' | 'fat';

interface RunOut {
  unitFinish: Map<string, number>;
  orderFinish: Map<string, number>;
  copperFinish: Map<string, number>;
  steps: PlanStep[];
  copperSteps: Array<{ machineId: string | null; cwoNo: string; name: string; nameAr: string | null; start: number; end: number; segs: Array<[number, number]> }>;
  lanes: Map<string, Lane>;
  /** when each hold on a unit is taken to end */
  holdEnds: Map<string, number>;
  machineBack: Array<{ id: string; code: string; machine: boolean; from: number; to: number; scenario: boolean }>;
}

type Draw = { z: (key: string) => number; u: (key: string) => number } | null;

export interface Assumption { code: string; subject?: string | null; values?: Record<string, string | number | null> }

export interface ForecastUnit {
  id: string; serial: string; tag: string | null; jobNo: string | null; orderId: string; orderNo: string; area: string | null; status: string;
  finish: string; early: string; safe: string; due: string | null; late: boolean; atRisk: boolean; risk: number; slackDays: number | null; deltaDays?: number | null;
  remainingHours: number; queueHours: number; waiting: Array<{ why: Why | 'queue'; until: string; station?: string | null }>;
  steps: Array<{ opNo: number; step: string | null; name: string; nameAr: string | null; station: string | null; area: string | null; start: string; end: string; live: boolean; queueMin: number; why: Why | null }>;
}
export interface ForecastOrder {
  id: string; orderNo: string; jobNo: string | null; project: string | null; customer: string | null; customerAr: string | null; family: string | null; units: number; released: boolean; isNew?: boolean;
  finish: string; early: string; safe: string; due: string | null; late: boolean; atRisk: boolean; risk: number; slackDays: number | null; deltaDays?: number | null; priority: number;
  /** where the order's units wait longest for a free station or a free qualified person: the order's own bottleneck */
  waitsAt: { station: string; stations: string[]; area: string; hours: number; people: boolean } | null;
}
export interface ForecastKpis { units: number; orders: number; late: number; atRisk: number; onTime: number; lastFinish: string | null; remainingHours: number; lateDays: number }
export interface ForecastOut {
  generatedAt: string;
  timeZone: string;
  level: 'T3';
  runs: number;
  horizon: { from: string; to: string };
  changes: Change[];
  kpis: ForecastKpis;
  orders: ForecastOrder[];
  units: ForecastUnit[];
  stations: Array<{ id: string; code: string; area: string; capacity: number; utilization: number; queueHours: number; waiting: number }>;
  areas: Array<{ code: string; utilization: number; queueHours: number; waiting: number }>;
  /** stations of one kind in one area share their work; the hours units wait are counted for the group */
  groups: Array<{ stations: string[]; area: string; crews: number; utilization: number; queueHours: number; waiting: number }>;
  /** the group of stations where units wait longest for a free crew; station is the one a crew is added to when that is tried */
  bottleneck: { station: string; stations: string[]; area: string; crews: number; queueHours: number; utilization: number; waiting: number; gain: { unitDays: number; orders: number; lastFinish: string | null } | null } | null;
  waits: Array<{ why: Why | 'queue'; hours: number }>;
  /** `orderIds`: the orders the test is booked for (the order itself, or the orders of the units it names) */
  fats: Array<{ fatNo: string; round: number; at: string; units: number; ready: number; lateDays: number; atRisk: boolean; serials: string[]; orderIds: string[] }>;
  assumptions: Assumption[];
  calibration: { operations: number; days: number; factor: number; handoverMin: number; unitSpread: number; holds: number; holdHours: number | null; steps: Array<{ step: string | null; name: string; n: number; factor: number; handoverMin: number }>; pattern: { whole: boolean; runOnMin: number; throughBreak: boolean; steps: number }; margin: { forecasts: number; safePct: number; earlyPct: number } | null; waitMin: number };
  /** what a scenario can be built from, beside the stations, orders and units above */
  options: {
    families: Array<{ code: string; name: string; nameAr: string | null }>;
    machines: Array<{ code: string; name: string; nameAr: string | null }>;
    areas: Array<{ code: string; name: string; nameAr: string | null }>;
    /** serials of the units on hold now */
    held: string[];
  };
  compare?: { kpis: ForecastKpis; bottleneck: string | null; bottleneckStations: string[] };
}
/** One unit of the plan: a unit in the plant, or a unit of an order that is still to be released. */
export interface PlanJob {
  /** the key its steps carry: the unit's id, or order and number for a unit not released yet */
  key: string;
  unitId: string | null;
  serial: string;
  tag: string | null;
  jobNo: string | null;
  orderId: string;
  orderNo: string;
  planned: boolean;
  /** the area it stands in now */
  area: string | null;
  /** steps already finished */
  done: number;
  /** when its last step ends; none for a unit with no work left */
  finish: number | null;
  /** when it leaves the plant */
  leave: number;
  due: number | null;
}
export interface ForecastPlan {
  now: number;
  to: number;
  steps: PlanStep[];
  copper: RunOut['copperSteps'];
  stops: RunOut['machineBack'];
  holds: Array<{ unitId: string; reason: string; from: number; to: number }>;
  jobs: PlanJob[];
  cal: WorkCalendar;
}
interface Built { out: ForecastOut; plan: ForecastPlan; world: World; base: RunOut; mc: { unit: Map<string, number[]>; order: Map<string, number[]> } }

/**
 * Forecast of the plant (twin levels T2 and T3).
 *
 * The plan is loaded by the same finite-capacity engine as the Gantt, with
 * what the plant's own records add: the time each routing step really takes
 * against its standard, the hand-over time between steps, the steps that are
 * usually skipped, how long holds and machine stops last. On top come the
 * facts that hold work back today: active holds, late material, the busbar
 * set still in the copper shop, the test date booked with the customer.
 *
 * One run with typical values gives the plan that the twin plays forward. A
 * few hundred runs with values drawn from the same history give the range of
 * each date: the safe date is the one reached in 8 of 10 runs. A scenario is
 * the same forecast with changes (one more crew, overtime, a station down,
 * late material, a new order), drawn with the same numbers, so the difference
 * between the two is the change and not chance.
 */
@Injectable()
export class ForecastService {
  private readonly logger = new Logger(ForecastService.name);
  private cache = new Map<string, { at: number; value: Promise<Built> }>();
  private backtests = new Map<string, { day: number; value: Promise<{ report: Backtest; rels: number[]; wait: number }> }>();
  private readonly runs = clamp(Number(process.env.TWIN_FORECAST_RUNS) || 200, 20, 1000);

  constructor(private readonly prisma: PrismaService, private readonly schedule: ScheduleService) {}

  // ═════════════════════════════════════════════════════════ reading

  /** The forecast as things stand, kept for a minute so every screen of the plant reads the same one. */
  async baseline(factoryId: string, fresh = false): Promise<Built> {
    const hit = this.cache.get(factoryId);
    if (hit && !fresh && Date.now() - hit.at < 60_000) return hit.value;
    const value = this.build(factoryId, []);
    this.cache.set(factoryId, { at: Date.now(), value });
    value.catch(() => this.cache.delete(factoryId));
    const built = await value;
    void this.keep(factoryId, built).catch((e) => this.logger.warn(`forecast record: ${(e as Error).message}`));
    return built;
  }

  /** The forecast with a scenario's changes, compared with the forecast as things stand. */
  async scenario(factoryId: string, changes: Change[]): Promise<Built> {
    if (!Array.isArray(changes) || !changes.length) throw new BadRequestException('A scenario needs at least one change');
    if (changes.length > MAX_CHANGES) throw new BadRequestException(`A scenario holds at most ${MAX_CHANGES} changes`);
    const base = await this.baseline(factoryId);
    const built = await this.build(factoryId, changes, base.world);
    const baseOrders = new Map(base.out.orders.map((o) => [o.id, o]));
    const baseUnits = new Map(base.out.units.map((u) => [u.id, u]));
    const delta = (a: string, b: string | undefined) => (b ? round1((+new Date(a) - +new Date(b)) / DAY) : null);
    for (const o of built.out.orders) { const b = baseOrders.get(o.id); o.deltaDays = delta(o.finish, b?.finish); if (!b) o.isNew = true; }
    for (const u of built.out.units) u.deltaDays = delta(u.finish, baseUnits.get(u.id)?.finish);
    built.out.compare = { kpis: base.out.kpis, bottleneck: base.out.bottleneck?.station ?? null, bottleneckStations: base.out.bottleneck?.stations ?? [] };
    return built;
  }

  private async world(factoryId: string, now: number): Promise<World> {
    const tested = await this.tested(factoryId).catch(() => null);
    const since = new Date(now - HISTORY_DAYS * DAY);
    const [m, areas, machines, holds, shortages, cwos, fats, , units, rows, families] = await Promise.all([
      this.schedule.loadModel(factoryId, now),
      this.prisma.area.findMany({ where: { factoryId, isActive: true }, select: { id: true, code: true, name: true, nameAr: true, type: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.machine.findMany({ where: { factoryId, isActive: true }, select: { id: true, code: true, name: true, nameAr: true, type: true, areaId: true }, orderBy: { code: 'asc' } }),
      this.prisma.hold.findMany({ where: { factoryId, status: 'ACTIVE', OR: [{ panelId: { not: null } }, { productionOrderId: { not: null } }] }, select: { holdNo: true, reason: true, createdAt: true, panelId: true, productionOrderId: true } }),
      this.prisma.shortageItem.findMany({ where: { factoryId, status: { not: 'RESOLVED' } }, select: { productionOrderId: true, copperWorkOrderId: true, eta: true } }),
      this.prisma.copperWorkOrder.findMany({
        where: { factoryId, status: { in: [...COPPER_OPEN] } },
        select: {
          id: true, cwoNo: true, status: true, priority: true, productionOrderId: true, plannedStart: true, dueDate: true, startedAt: true,
          copperOperations: { orderBy: { seq: 'asc' }, select: { id: true, seq: true, type: true, name: true, nameAr: true, clientStep: true, status: true, machineId: true, stdMinutes: true, actualMinutes: true, startedAt: true, completedAt: true } },
        },
        orderBy: { cwoNo: 'asc' },
      }),
      this.prisma.fatEvent.findMany({ where: { factoryId, status: 'SCHEDULED', scheduledAt: { gt: new Date(now) } }, select: { id: true, fatNo: true, round: true, scheduledAt: true, productionOrderId: true, fatPanels: { select: { panelId: true } } }, orderBy: { scheduledAt: 'asc' } }),
      Promise.resolve(null),
      this.prisma.panelUnit.findMany({
        where: { factoryId, status: { in: [...LIVE] }, archivedAt: null },
        select: { id: true, serialNo: true, tag: true, jobNo: true, status: true, currentArea: { select: { code: true } }, productionOrder: { select: { id: true, orderNo: true } }, panelOperations: { select: { status: true } } },
      }),
      this.historyRows(factoryId, since, new Date(now)),
      this.prisma.productFamily.findMany({ where: { factoryId, isActive: true, routingTemplates: { some: { status: { in: ['AFC', 'APPROVED'] } } } }, select: { code: true, name: true, nameAr: true }, orderBy: { code: 'asc' } }),
    ]);
    const group = <T extends { holdNo: string; reason: string; createdAt: Date }>(list: T[], key: (h: T) => string | null) => {
      const out = new Map<string, Array<{ holdNo: string; reason: string; since: number }>>();
      for (const h of list) { const k = key(h); if (k) out.set(k, [...(out.get(k) ?? []), { holdNo: h.holdNo, reason: h.reason, since: +h.createdAt }]); }
      return out;
    };
    const shortBy = new Map<string, { eta: number | null; items: number }>();
    const copperShort = new Map<string, number | null>();
    for (const s of shortages) {
      if (s.productionOrderId) {
        const cur = shortBy.get(s.productionOrderId) ?? { eta: 0, items: 0 };
        shortBy.set(s.productionOrderId, { eta: cur.eta == null || !s.eta ? null : Math.max(cur.eta, +s.eta), items: cur.items + 1 });
      }
      if (s.copperWorkOrderId) { const cur = copperShort.get(s.copperWorkOrderId); copperShort.set(s.copperWorkOrderId, cur === null || !s.eta ? null : Math.max(cur ?? 0, +s.eta)); }
    }
    const copperCal = m.copperCal;
    const copperJobs: CopperJob[] = cwos.map((w) => {
      const started = w.status === 'IN_PROGRESS' || w.copperOperations.some((o) => o.status !== 'WAITING' && o.status !== 'READY');
      let earliest = started ? now : Math.max(now, w.plannedStart ? +w.plannedStart : now);
      if (w.status === 'MATERIAL_SHORT') {
        const eta = copperShort.get(w.id);
        earliest = Math.max(earliest, eta ? Math.max(eta, now) : copperCal.after(now, DEFAULT_SHORTAGE_DAYS * copperCal.dayMinutes));
      }
      return {
        key: `c:${w.id}`, unitId: null, serial: w.cwoNo, tag: null, forecast: false, started, earliest,
        order: { id: w.id, cwoNo: w.cwoNo, orderId: w.productionOrderId, priority: w.priority, due: w.dueDate ? +w.dueDate : Number.MAX_SAFE_INTEGER },
        ops: w.copperOperations.map((o): JobOp => ({
          id: o.id, opNo: o.seq, name: o.name, nameAr: o.nameAr, status: o.status, std: o.stdMinutes ?? 30, actual: o.actualMinutes, startedAt: o.startedAt, completedAt: o.completedAt,
          stationId: null, areaId: null, department: 'COPPER', clientStep: o.clientStep, stage: { code: 'CU', name: 'Copper', nameAr: null, color: null }, areaType: null, stationType: null,
          parallelGroup: null, blocked: null, pin: null, routingOpId: `cu:${o.type}`, lane: o.machineId, free: !o.machineId,
        })),
      };
    }).sort((a, b) => Number(b.started) - Number(a.started) || a.order.priority - b.order.priority || a.order.due - b.order.due || a.serial.localeCompare(b.serial));
    const fatAt = new Map<string, number>();
    const fatAtOrder = new Map<string, number>();
    for (const f of fats) {
      for (const p of f.fatPanels) fatAt.set(p.panelId, Math.max(fatAt.get(p.panelId) ?? 0, +f.scheduledAt));
      // a test booked for an order whose units are not named yet holds for every unit of the order
      if (!f.fatPanels.length && f.productionOrderId) fatAtOrder.set(f.productionOrderId, Math.max(fatAtOrder.get(f.productionOrderId) ?? 0, +f.scheduledAt));
    }
    const hist = calibrate(rows, m.cal, now);
    return {
      factoryId, now, m, hist, cal: m.cal.withPattern(hist.pattern), wait: tested?.wait ?? 0, areas, machines,
      labour: new Map([...m.labour].map(([k, p]) => [k, { ...p, runOn: hist.pattern.runOn }])),
      unitHolds: group(holds.filter((h) => h.panelId), (h) => h.panelId),
      orderHolds: group(holds.filter((h) => !h.panelId), (h) => h.productionOrderId),
      shortages: shortBy, copperJobs,
      machineLanes: machines.map((x) => ({ id: x.id, code: x.code, name: x.name, capacity: 1, type: x.type, area: { id: x.areaId ?? '', type: 'COPPER' } })),
      // the stops the plan reads: open ones (with when they are expected back, when someone said) and stops booked ahead
      stopped: m.down.map((d) => ({ id: d.id, code: d.code, machine: d.machine, kind: d.kind, since: d.since, from: d.from, until: d.expected || d.from > now ? d.to : null })),
      fatAt, fatAtOrder,
      fats: fats.map((f) => ({ id: f.id, fatNo: f.fatNo, round: f.round, at: +f.scheduledAt, units: f.fatPanels.map((p) => p.panelId), orderId: f.productionOrderId })),
      units: new Map(units.map((u) => [u.id, {
        id: u.id, serial: u.serialNo, tag: u.tag, jobNo: u.jobNo, status: u.status, area: u.currentArea?.code ?? null, orderId: u.productionOrder.id, orderNo: u.productionOrder.orderNo,
        total: u.panelOperations.length, done: u.panelOperations.filter((o) => o.status === 'COMPLETED').length,
      }])),
      families,
    };
  }

  private async historyRows(factoryId: string, since: Date, until: Date): Promise<HistoryRows> {
    const [ops, skipped, holds, downs, copper, shipped] = await Promise.all([
      this.prisma.panelOperation.findMany({
        where: { factoryId, status: 'COMPLETED', completedAt: { gte: since, lte: until }, startedAt: { not: null } },
        select: { panelId: true, opNo: true, routingOperationId: true, name: true, clientStep: true, stdMinutes: true, actualMinutes: true, startedAt: true, completedAt: true, routingOperation: { select: { parallelGroup: true } } },
      }),
      this.prisma.panelOperation.findMany({ where: { factoryId, status: 'SKIPPED', panel: { startedAt: { gte: since } } }, select: { panelId: true, opNo: true, routingOperationId: true } }),
      this.prisma.hold.findMany({ where: { factoryId, panelId: { not: null }, createdAt: { gte: since } }, select: { createdAt: true, releasedAt: true } }),
      this.prisma.machineDowntime.findMany({ where: { factoryId, startAt: { gte: since }, endAt: { not: null } }, select: { kind: true, startAt: true, endAt: true } }),
      this.prisma.copperOperation.findMany({ where: { factoryId, status: 'COMPLETED', completedAt: { gte: since } }, select: { type: true, stdMinutes: true, actualMinutes: true, completedAt: true } }),
      this.prisma.panelUnit.findMany({ where: { factoryId, shippedAt: { gte: since } }, select: { id: true, shippedAt: true } }),
    ]);
    return { since, ops, skipped, holds, downs, copper, shipped };
  }

  // ═════════════════════════════════════════════════════════ one run of the plant

  private calOf(w: World, sc: Applied, plain: boolean) {
    const made = new Map<string, WorkCalendar>();
    return (op: JobOp): WorkCalendar => {
      const copper = op.department === 'COPPER';
      // the hours of the step's department (its shifts and planned overtime), worked the way the records show
      const own = w.m.calFor(op.department);
      const dept = copper ? 'COPPER' : own === w.m.cal ? '' : String(op.department);
      let base = copper ? own : own === w.m.cal ? (plain ? w.m.cal : w.cal) : own;
      if (!copper && !plain && own !== w.m.cal) {
        const k = `p|${dept}`;
        base = made.get(k) ?? own.withPattern(w.hist.pattern);
        made.set(k, base);
      }
      const hit = sc.overtime.find((o) => (copper ? o.copper || (!o.areaId && !o.areaType) : !o.copper && (!o.areaId || o.areaId === op.areaId || (!op.areaId && o.areaType === op.areaType))));
      if (!hit) return base;
      const key = `${dept}|${plain}|${hit.minutes}|${hit.saturday}|${hit.untilDay}`;
      let c = made.get(key);
      if (!c) { c = base.withOvertime(hit.minutes, hit.saturday, hit.untilDay); made.set(key, c); }
      return c;
    };
  }

  /**
   * Load the copper shop, then the units. `draw` gives the numbers of one of
   * the many runs; without it the run uses the typical value of everything.
   */
  private run(w: World, sc: Applied, draw: Draw, collect: boolean, noHistory = false): RunOut {
    const { now, hist } = w;
    const calOf = this.calOf(w, sc, noHistory);
    const cal = w.m.cal;
    const stepOf = (op: JobOp) => (op.routingOpId ? hist.steps.get(op.routingOpId) : undefined);
    const minutes = (op: JobOp, job: EngineJob<unknown>) => {
      if (noHistory) return op.std;
      const h = stepOf(op);
      const typical = op.std * (h?.factor ?? hist.plant.factor);
      if (!draw) return typical;
      return clamp(typical * Math.exp((h?.sigma ?? hist.plant.sigma) * draw.z(`m:${job.key}:${op.opNo}`) + hist.unitSigma * draw.z(`u:${job.key}`)), typical * 0.5, typical * 3);
    };

    // ── when things that are stopped or held today are taken to go on
    const holdEnds = new Map<string, number>();
    const holdEnd = (key: string, since: number) => {
      const elapsed = cal.hours(since, now);
      const longer = hist.holdHours.length >= 3 ? hist.holdHours.filter((h) => h > elapsed) : [];
      let total: number;
      if (longer.length) total = draw ? quantile(longer, draw.u(`h:${key}`)) : quantile(longer, 0.5);
      else if (hist.holdHours.length >= 3) total = elapsed * (draw ? 1.1 + draw.u(`h:${key}`) * 0.6 : 1.25);
      else total = Math.max(elapsed + 1, DEFAULT_HOLD_H * (draw ? Math.exp(0.5 * draw.z(`h:${key}`)) : 1));
      return cal.after(now, Math.max(60, (total - elapsed) * 60));
    };
    const heldUntil = (list: Array<{ holdNo: string; since: number }> | undefined) => {
      let t = 0;
      for (const h of list ?? []) { const e = holdEnds.get(h.holdNo) ?? holdEnd(h.holdNo, h.since); holdEnds.set(h.holdNo, e); t = Math.max(t, e); }
      return t;
    };
    const machineBack: RunOut['machineBack'] = [];
    for (const s of w.stopped) {
      if (s.until) { if (s.until > now) machineBack.push({ id: s.id, code: s.code, machine: s.machine, from: Math.max(now, s.from ?? now), to: s.until, scenario: false }); continue; }
      const typical = hist.downMinutes.get(s.kind) ?? 60;
      const left = Math.max(30, typical * (draw ? Math.exp(0.6 * draw.z(`d:${s.id}`)) : 1) - (now - s.since) / MIN);
      machineBack.push({ id: s.id, code: s.code, machine: s.machine, from: now, to: (s.machine ? w.m.copperCal : cal).after(now, left), scenario: false });
    }
    for (const c of sc.closedMachines) machineBack.push({ id: c.stationId, code: w.machines.find((x) => x.id === c.stationId)?.code ?? '', machine: true, from: c.from, to: c.to, scenario: true });
    for (const c of sc.closed) machineBack.push({ id: c.stationId, code: w.m.stations.find((x) => x.id === c.stationId)?.code ?? '', machine: false, from: c.from, to: c.to, scenario: true });

    // ── copper shop: every open busbar set on the machines
    const copperFinish = new Map<string, number>();
    const copperSteps: RunOut['copperSteps'] = [];
    loadJobs<MachineLane, CopperOrder>(
      { now, stations: w.machineLanes, jobs: w.copperJobs, calOf: (op) => calOf(op) },
      {
        minutes: (op, job) => {
          if (noHistory) return op.std;
          const h = hist.copper.get((op.routingOpId ?? '').slice(3));
          const typical = op.std * (h?.factor ?? 1);
          return draw ? clamp(typical * Math.exp((h?.sigma ?? 0.15) * draw.z(`m:${job.key}:${op.opNo}`)), typical * 0.5, typical * 3) : typical;
        },
        closed: machineBack.filter((x) => x.machine).map((x) => ({ stationId: x.id, from: x.from, to: x.to })),
        notBefore: (_op, job) => (job.order.orderId ? sc.delay.get(job.order.orderId) : undefined),
      },
      (p) => {
        if (p.kind === 'done') return;
        if (p.job.order.orderId) copperFinish.set(p.job.order.orderId, Math.max(copperFinish.get(p.job.order.orderId) ?? 0, p.end));
        if (collect) copperSteps.push({ machineId: p.station?.id ?? null, cwoNo: p.job.order.cwoNo, name: p.op.name, nameAr: p.op.nameAr, start: Math.max(p.start, now), end: p.end, segs: p.segs?.length ? p.segs : [[Math.max(p.start, now), p.end]] });
      },
    );

    // ── units: released units and the units of orders still to be released
    let jobs = w.m.jobs;
    if (sc.extra.length || sc.priority.size) {
      // An order whose priority the scenario changes leaves the approved sequence: the standard rule places it by its new priority.
      jobs = inLoadingOrder([...w.m.jobs, ...sc.extra].map((j) => (sc.priority.has(j.order.id) ? { ...j, order: { ...j.order, priority: sc.priority.get(j.order.id)!, planRank: null } } : j)));
    }
    const why = new Map<string, { t: number; why: Why }>();
    const unitFinish = new Map<string, number>();
    const orderFinish = new Map<string, number>();
    const steps: PlanStep[] = [];
    const lanes = loadJobs<PlanStation, OrderRow>(
      { now, stations: w.m.stations, jobs, calOf: (op) => calOf(op) },
      {
        minutes,
        capacity: sc.capacity.size ? (s) => sc.capacity.get(s.id) ?? s.capacity : undefined,
        closed: machineBack.filter((x) => !x.machine).map((x) => ({ stationId: x.id, from: x.from, to: x.to })),
        labour: noHistory ? w.m.labour : w.labour,
        skip: noHistory ? undefined : (op, job) => { const p = stepOf(op)?.skip ?? 0; return p > 0 && (draw ? draw.u(`s:${job.key}:${op.opNo}`) < p : p >= 0.5); },
        lag: noHistory ? undefined : (op, job) => {
          // nothing is handed over before the first step of a unit
          if (op === job.ops[0]) return 0;
          const h = stepOf(op);
          if (!draw) return (h ? h.lag : hist.plant.lag) + w.wait;
          const gaps = h?.gaps.length ? h.gaps : hist.plant.gaps;
          let lag = (gaps.length ? quantile(gaps, draw.u(`g:${job.key}:${op.opNo}`)) : 0) + w.wait;
          // a hold that comes up on the way, at the rate the plant has seen
          if (hist.holdRate > 0 && draw.u(`n:${job.key}:${op.opNo}`) < hist.holdRate) lag += 60 * (hist.holdHours.length >= 3 ? quantile(hist.holdHours, draw.u(`nh:${job.key}:${op.opNo}`)) : DEFAULT_HOLD_H);
          return lag;
        },
        shortLag: SHORT_HANDOVER,
        notBefore: (op, job) => {
          let t = 0, reason: Why | null = null;
          const take = (at: number | undefined, r: Why) => { if (at && at > t) { t = at; reason = r; } };
          if (job.unitId && !sc.released.has(job.unitId)) take(heldUntil(w.unitHolds.get(job.unitId)), 'hold');
          take(heldUntil(w.orderHolds.get(job.order.id)), 'hold');
          if (job.unitId) take(sc.unitHold.get(job.unitId), 'hold');
          take(sc.delay.get(job.order.id), 'delay');
          if (!job.started) {
            const s = w.shortages.get(job.order.id);
            if (s && !job.order.materialReadyAt) take(s.eta ? Math.max(s.eta, now) : cal.after(now, DEFAULT_SHORTAGE_DAYS * cal.dayMinutes), 'material');
          }
          if (op.stationType === 'BUSBAR') take(copperFinish.get(job.order.id), 'busbars');
          if (op.stationType === 'FAT') take((job.unitId ? w.fatAt.get(job.unitId) : undefined) ?? w.fatAtOrder.get(job.order.id), 'fat');
          if (reason && collect) why.set(`${job.key}:${op.opNo}`, { t, why: reason });
          return t || undefined;
        },
      },
      (p) => {
        if (p.kind === 'done') return;
        unitFinish.set(p.job.key, Math.max(unitFinish.get(p.job.key) ?? 0, p.end));
        orderFinish.set(p.job.order.id, Math.max(orderFinish.get(p.job.order.id) ?? 0, p.end));
        if (!collect) return;
        const c = calOf(p.op);
        const cause = why.get(`${p.job.key}:${p.op.opNo}`);
        const bound = !!cause && p.kind === 'planned' && cause.t >= p.asked - 1 && cause.t > p.ready;
        steps.push({
          key: p.job.key, unitId: p.job.unitId, orderId: p.job.order.id, opId: p.op.id, opNo: p.op.opNo, name: p.op.name, nameAr: p.op.nameAr, step: p.op.clientStep,
          areaId: p.station?.area.id ?? p.op.areaId, stationId: p.station?.id ?? null, station: p.station?.code ?? null, department: p.op.department, kind: p.kind,
          start: p.start, end: p.end, segs: p.segs?.length ? p.segs : [[Math.max(p.start, now), p.end]], ready: p.ready, asked: p.asked, why: bound ? cause!.why : null,
          queue: p.kind === 'planned' ? c.between(p.free, p.start) : 0, forPeople: !!p.waitedForPeople,
          held: bound ? c.between(p.ready, p.asked) : 0,
          minutes: p.minutes, left: p.remaining,
        });
      },
    );
    return { unitFinish, orderFinish, copperFinish, steps, copperSteps, lanes, holdEnds, machineBack };
  }

  // ═════════════════════════════════════════════════════════ scenario

  private async apply(w: World, changes: Change[]): Promise<Applied> {
    const sc: Applied = { capacity: new Map(), closed: [], closedMachines: [], overtime: [], delay: new Map(), unitHold: new Map(), released: new Set(), priority: new Map(), extra: [] };
    if (!changes.length) return sc;
    const { now, m } = w;
    const num = (v: unknown, what: string, lo: number, hi: number) => {
      const n = Number(v);
      if (v == null || v === '' || !Number.isFinite(n) || n < lo || n > hi) throw new BadRequestException(`${what} must be a number from ${lo} to ${hi}`);
      return n;
    };
    const orderOf = (ref: unknown) => {
      const id = String(ref ?? '');
      const job = m.jobs.find((j) => j.order.orderNo === id || j.order.id === id || (j.order.jobNo && `${j.order.jobNo}${j.order.itemNo ?? ''}` === id));
      if (!job) throw new BadRequestException(`No open order ${id || '(none given)'}`);
      return job.order;
    };
    const unitOf = (ref: unknown) => {
      const id = String(ref ?? '');
      const u = [...w.units.values()].find((x) => x.serial === id || x.id === id);
      if (!u) throw new BadRequestException(`No unit ${id || '(none given)'} in the plant`);
      return u;
    };
    const later = (days: number) => now + days * DAY;
    for (const [i, c] of changes.entries()) {
      switch (c?.kind) {
        case 'crew': {
          const st = m.stations.find((s) => s.code === c.station);
          if (!st) throw new BadRequestException(`Unknown station ${c.station}`);
          const delta = Math.round(num(c.delta, 'The number of crews to add or take away', -5, 5));
          if (!delta) throw new BadRequestException('Add or take away at least one crew');
          const cap = (sc.capacity.get(st.id) ?? st.capacity) + delta;
          if (cap < 1) throw new BadRequestException(`${st.code} needs at least one crew. To close it for a time, use a station stop.`);
          sc.capacity.set(st.id, cap);
          break;
        }
        case 'overtime': {
          const area = c.area ? w.areas.find((a) => a.code === c.area) : null;
          if (c.area && !area) throw new BadRequestException(`Unknown area ${c.area}`);
          const hours = num(c.hours ?? 0, 'Overtime hours a day', 0, 6);
          if (!hours && !c.saturday) throw new BadRequestException('Overtime needs hours a day, a worked Saturday, or both');
          const days = num(c.days ?? 14, 'The days of overtime', 1, 60);
          const copper = !!area && ['BUSBAR', 'COPPER', 'PLATING'].includes(area.type) && !m.stations.some((s) => s.area.id === area.id);
          sc.overtime.push({ areaId: area?.id ?? null, areaType: area?.type ?? null, copper, minutes: Math.round(hours * 60), saturday: !!c.saturday, untilDay: m.cal.dayIndex(later(days)) });
          break;
        }
        case 'down': {
          const days = num(c.days, 'The days of the stop', 0.1, 30);
          if (c.machine) {
            const mc = w.machines.find((x) => x.code === c.machine);
            if (!mc) throw new BadRequestException(`Unknown machine ${c.machine}`);
            sc.closedMachines.push({ stationId: mc.id, from: now, to: m.copperCal.after(now, days * m.copperCal.dayMinutes), reason: 'scenario' });
          } else {
            const st = m.stations.find((s) => s.code === c.station);
            if (!st) throw new BadRequestException(`Unknown station ${c.station ?? '(none given)'}`);
            sc.closed.push({ stationId: st.id, from: now, to: m.cal.after(now, days * m.cal.dayMinutes) });
          }
          break;
        }
        case 'delay': { const o = orderOf(c.order); sc.delay.set(o.id, Math.max(sc.delay.get(o.id) ?? 0, later(num(c.days, 'The days of delay', 0.5, 90)))); break; }
        case 'hold': { const u = unitOf(c.unit); sc.unitHold.set(u.id, Math.max(sc.unitHold.get(u.id) ?? 0, later(num(c.days, 'The days on hold', 0.5, 90)))); break; }
        case 'release': {
          const u = unitOf(c.unit);
          if (!w.unitHolds.get(u.id)?.length) throw new BadRequestException(`${u.serial} is not on hold`);
          sc.released.add(u.id);
          break;
        }
        case 'priority': { const o = orderOf(c.order); sc.priority.set(o.id, Math.round(num(c.priority, 'The priority', 1, 5))); break; }
        case 'order': {
          const qty = Math.round(num(c.quantity, 'The number of units', 1, 12));
          const fam = await this.prisma.productFamily.findFirst({ where: { factoryId: w.factoryId, code: String(c.family ?? '') }, select: { id: true, code: true, name: true } });
          if (!fam) throw new BadRequestException(`Unknown product family ${c.family ?? '(none given)'}`);
          // The released routing of the family (approved for construction); a draft is never planned on
          const routing = await this.prisma.routingTemplate.findFirst({
            where: { factoryId: w.factoryId, familyId: fam.id, status: { in: ['AFC', 'APPROVED'] } }, orderBy: [{ status: 'desc' }, { version: 'desc' }],
            select: { routingOperations: { orderBy: { opNo: 'asc' }, select: { id: true, opNo: true, name: true, nameAr: true, stdMinutes: true, department: true, clientStep: true, areaType: true, stationType: true, parallelGroup: true, stage: { select: { code: true, name: true, nameAr: true, color: true } } } } },
          });
          if (!routing?.routingOperations.length) throw new BadRequestException(`${fam.code} has no approved routing`);
          const date = (v: unknown, what: string) => { if (!v) return null; const d = new Date(String(v)); if (Number.isNaN(+d)) throw new BadRequestException(`${what} must be a date`); return d; };
          const start = date(c.start, 'The start'), due = date(c.due, 'The due date');
          const id = `x:${i}`;
          const order = {
            id, orderNo: `+ ${fam.code} × ${qty}`, jobNo: null, itemNo: null, status: 'PLANNED', priority: 3, quantity: qty, plannedStart: start, plannedEnd: due, fatDate: null, releasedAt: null,
            materialReadyAt: new Date(now), etaPurchased: null, edcSteelParts: null, prepStatus: 'PENDING_PREPARATION', holdReason: null, family: { code: fam.code, name: fam.name },
            salesOrderLine: { salesOrder: { project: { code: '', name: '', customer: { name: '', nameAr: null } } } },
          } as unknown as OrderRow;
          for (let n = 1; n <= qty; n++) {
            sc.extra.push({
              key: `${id}:${n}`, unitId: null, serial: qty > 1 ? `${fam.code} #${n}` : fam.code, tag: null, order, forecast: true, started: false, earliest: Math.max(now, start ? +start : now),
              ops: routing.routingOperations.map((r) => ({
                id: null, opNo: r.opNo, name: r.name, nameAr: r.nameAr, status: 'WAITING', std: r.stdMinutes ?? 60, actual: null, startedAt: null, completedAt: null, stationId: null, areaId: null,
                department: r.department, clientStep: r.clientStep, stage: r.stage, areaType: r.areaType, stationType: r.stationType, parallelGroup: r.parallelGroup, blocked: null, pin: null, routingOpId: r.id,
              })),
            });
          }
          break;
        }
        default: throw new BadRequestException(`Unknown kind of change: ${String((c as { kind?: unknown })?.kind)}`);
      }
    }
    return sc;
  }

  // ═════════════════════════════════════════════════════════ the forecast

  private async build(factoryId: string, changes: Change[], reuse?: World): Promise<Built> {
    const now = reuse?.now ?? Date.now();
    const w = reuse ?? (await this.world(factoryId, now));
    const sc = changes.length ? await this.apply(w, changes) : NOTHING;
    const { m, hist } = w;
    const cal = m.cal;
    const base = this.run(w, sc, null, true);

    // ── the range of every date: the same plant, run many times with values drawn from its history
    const seed = hash32(`${factoryId}|${cal.dayIndex(now)}`);
    const hashes = new Map<string, number>();
    const keyHash = (k: string) => { let h = hashes.get(k); if (h === undefined) { h = hash32(k); hashes.set(k, h); } return h; };
    const mcUnit = new Map<string, number[]>(), mcOrder = new Map<string, number[]>();
    for (let r = 0; r < this.runs; r++) {
      if (r % 8 === 7) await breathe();
      const salt = Math.imul(r + 1, 0x85ebca6b) ^ seed;
      const out = this.run(w, sc, { z: (k) => normal(keyHash(k) ^ salt), u: (k) => uniform(keyHash(k) ^ salt) }, false);
      for (const [k, v] of out.unitFinish) { const l = mcUnit.get(k); if (l) l.push(v); else mcUnit.set(k, [v]); }
      for (const [k, v] of out.orderFinish) { const l = mcOrder.get(k); if (l) l.push(v); else mcOrder.set(k, [v]); }
    }
    for (const l of mcUnit.values()) l.sort((a, b) => a - b);
    for (const l of mcOrder.values()) l.sort((a, b) => a - b);
    // ... and how far past forecasts were off: what the simulation cannot know (a crew that is short, a
    // drawing that comes late) shows in the record of its own misses, so the range covers both
    const margin = await this.margin(factoryId).catch(() => null);
    const range = (list: number[] | undefined, finish: number, due: number | null) => {
      const l = list?.length ? list : [finish];
      let early = Math.min(ranked(l, 0.1), finish), safe = Math.max(ranked(l, 0.8), finish);
      let late = due == null ? 0 : l.filter((x) => x > due).length / l.length;
      if (margin) {
        // the margin grows with the working time still ahead: a unit about to finish gets next to none
        const hours = cal.hours(now, finish);
        const at = (rel: number) => (Math.abs(rel * hours) < 1 / 60 ? finish : rel > 0 ? cal.after(finish, rel * hours * 60) : cal.before(finish, -rel * hours * 60));
        early = Math.min(early, at(margin.early));
        safe = Math.max(safe, at(margin.safe));
        if (due != null) {
          const slack = due >= finish ? cal.hours(finish, due) : -cal.hours(due, finish);
          late = Math.max(late, margin.rels.filter((r) => r * hours > slack).length / margin.rels.length);
        }
      }
      return { early, safe, risk: Math.round(late * 100) };
    };

    // ── units and orders
    const areaCode = new Map(w.areas.map((a) => [a.id, a.code]));
    const jobs = [...m.jobs, ...sc.extra];
    const stepsBy = new Map<string, PlanStep[]>();
    for (const s of base.steps) stepsBy.set(s.key, [...(stepsBy.get(s.key) ?? []), s]);
    const dueOf = (o: OrderRow) => (o.plannedEnd ?? o.fatDate)?.getTime() ?? null;
    const units: ForecastUnit[] = [];
    for (const j of jobs) {
      if (!j.unitId) continue;
      const finish = base.unitFinish.get(j.key);
      const info = w.units.get(j.unitId);
      if (!finish || !info) continue;
      const mine = stepsBy.get(j.key) ?? [];
      const due = dueOf(j.order);
      const r = range(mcUnit.get(j.key), finish, due);
      const next = mine.find((s) => s.kind === 'planned');
      const waiting: ForecastUnit['waiting'] = [];
      if (next?.why) waiting.push({ why: next.why, until: iso(next.asked) });
      if (next && next.queue >= 30) waiting.push({ why: 'queue', until: iso(next.start), station: next.station });
      units.push({
        id: j.unitId, serial: j.serial, tag: j.tag, jobNo: info.jobNo, orderId: j.order.id, orderNo: j.order.orderNo, area: info.area, status: info.status,
        finish: iso(finish), early: iso(r.early), safe: iso(r.safe), due: due ? iso(due) : null, late: due != null && finish > due, atRisk: due != null && finish <= due && r.safe > due, risk: r.risk,
        slackDays: due != null ? round1((due - finish) / DAY) : null,
        remainingHours: round1(mine.reduce((a, s) => a + s.left, 0) / 60),
        queueHours: round1(mine.reduce((a, s) => a + s.queue, 0) / 60), waiting,
        steps: mine.map((s) => ({ opNo: s.opNo, step: s.step, name: s.name, nameAr: s.nameAr, station: s.station, area: s.areaId ? areaCode.get(s.areaId) ?? null : null, start: iso(s.start), end: iso(s.end), live: s.kind === 'live', queueMin: Math.round(s.queue), why: s.why })),
      });
    }
    const byOrder = new Map<string, { order: OrderRow; jobs: Job[] }>();
    for (const j of jobs) { const cur = byOrder.get(j.order.id) ?? { order: j.order, jobs: [] }; cur.jobs.push(j); byOrder.set(j.order.id, cur); }
    // the order's own bottleneck: the kind of station (in one area) where its units wait longest, and whether for the station or for people
    const groupKey = new Map(m.stations.map((s) => [s.id, `${s.area.id}:${s.type}`]));
    const waitsOf = new Map<string, Map<string, { min: number; people: number }>>();
    for (const s of base.steps) {
      if (!s.stationId || s.queue < 1) continue;
      const g = groupKey.get(s.stationId);
      if (!g) continue;
      const by = waitsOf.get(s.orderId) ?? new Map<string, { min: number; people: number }>();
      const cur = by.get(g) ?? { min: 0, people: 0 };
      cur.min += s.queue;
      if (s.forPeople) cur.people += s.queue;
      by.set(g, cur);
      waitsOf.set(s.orderId, by);
    }
    const waitsAt = (orderId: string): ForecastOrder['waitsAt'] => {
      const by = waitsOf.get(orderId);
      if (!by) return null;
      const [g, v] = [...by].sort((a, b) => b[1].min - a[1].min)[0];
      if (v.min < 30) return null;
      const members = m.stations.filter((s) => groupKey.get(s.id) === g).map((s) => s.code).sort();
      const any = m.stations.find((s) => groupKey.get(s.id) === g)!;
      return { station: members[0], stations: members, area: any.area.code, hours: round1(v.min / 60), people: v.people >= v.min / 2 };
    };
    const orders: ForecastOrder[] = [];
    for (const { order, jobs: js } of byOrder.values()) {
      const finish = base.orderFinish.get(order.id);
      if (!finish) continue;
      const due = dueOf(order);
      const r = range(mcOrder.get(order.id), finish, due);
      const proj = order.salesOrderLine?.salesOrder?.project;
      orders.push({
        id: order.id, orderNo: order.orderNo, jobNo: order.jobNo, project: proj?.code || null, customer: proj?.customer?.name || null, customerAr: proj?.customer?.nameAr ?? null, family: order.family?.code ?? null,
        units: js.length, released: js.some((j) => !j.forecast), priority: sc.priority.get(order.id) ?? order.priority,
        finish: iso(finish), early: iso(r.early), safe: iso(r.safe), due: due ? iso(due) : null, late: due != null && finish > due, atRisk: due != null && finish <= due && r.safe > due, risk: r.risk,
        slackDays: due != null ? round1((due - finish) / DAY) : null,
        waitsAt: waitsAt(order.id),
      });
    }
    orders.sort((a, b) => Number(b.late) - Number(a.late) || Number(b.atRisk) - Number(a.atRisk) || (a.slackDays ?? 1e9) - (b.slackDays ?? 1e9) || a.orderNo.localeCompare(b.orderNo));
    units.sort((a, b) => a.serial.localeCompare(b.serial));

    // ── where work waits: the load of each station and the hours units stand in front of it
    const capOf = (s: PlanStation) => sc.capacity.get(s.id) ?? s.capacity;
    const load = loadOf(m.stations, base.lanes, cal, now, horizonOf(cal, now, 10), capOf);
    const queueBy = new Map<string, { hours: number; n: number }>();
    for (const s of base.steps) if (s.stationId && s.queue >= 1) { const q = queueBy.get(s.stationId) ?? { hours: 0, n: 0 }; q.hours += s.queue / 60; if (s.queue >= 30) q.n++; queueBy.set(s.stationId, q); }
    const stations = m.stations.map((s) => ({ id: s.id, code: s.code, area: s.area.code, capacity: capOf(s), utilization: load.stations.find((x) => x.stationId === s.id)?.utilization ?? 0, queueHours: round1(queueBy.get(s.id)?.hours ?? 0), waiting: queueBy.get(s.id)?.n ?? 0 }));
    const areas = load.areas.map((a) => ({ code: a.area, utilization: a.utilization, queueHours: round1(stations.filter((s) => s.area === a.area).reduce((n, s) => n + s.queueHours, 0)), waiting: stations.filter((s) => s.area === a.area).reduce((n, s) => n + s.waiting, 0) }));
    // Stations of one kind in one area take each other's work: a step goes to whichever of them is free first. The hours a
    // unit waits therefore belong to the group, not to the station the step happened to land on, and so does the bottleneck.
    const groupOf = (s: PlanStation) => `${s.area.id}:${s.type}`;
    const groups = [...new Set(m.stations.map(groupOf))].map((key) => {
      const members = m.stations.filter((s) => groupOf(s) === key).sort((a, b) => a.code.localeCompare(b.code));
      const rows = members.map((s) => stations.find((x) => x.id === s.id)!);
      const crews = rows.reduce((n, x) => n + x.capacity, 0);
      return {
        stations: rows.map((x) => x.code), area: rows[0].area, crews,
        utilization: Math.round(rows.reduce((n, x) => n + x.utilization * x.capacity, 0) / Math.max(1, crews)),
        queueHours: round1(members.reduce((n, s) => n + (queueBy.get(s.id)?.hours ?? 0), 0)), waiting: rows.reduce((n, x) => n + x.waiting, 0),
      };
    }).sort((a, b) => a.stations[0].localeCompare(b.stations[0]));
    const worst = [...groups].sort((a, b) => b.queueHours - a.queueHours)[0];
    let bottleneck: ForecastOut['bottleneck'] = null;
    if (worst && worst.queueHours >= 2) {
      // what one more crew there would give: the same plant, loaded again. Within a group it does not matter which station gets the crew.
      const st = m.stations.find((s) => s.code === worst.stations[0])!;
      const more = this.run(w, { ...sc, capacity: new Map([...sc.capacity, [st.id, capOf(st) + 1]]) }, null, false);
      let unitDays = 0, earlier = 0;
      for (const [k, v] of base.unitFinish) unitDays += Math.max(0, v - (more.unitFinish.get(k) ?? v)) / DAY;
      for (const [k, v] of base.orderFinish) if ((more.orderFinish.get(k) ?? v) < v - HOUR) earlier++;
      const last = Math.max(0, ...more.unitFinish.values());
      bottleneck = { station: st.code, stations: worst.stations, area: worst.area, crews: worst.crews, queueHours: worst.queueHours, utilization: worst.utilization, waiting: worst.waiting, gain: { unitDays: round1(unitDays), orders: earlier, lastFinish: last ? iso(last) : null } };
    }
    const waitBy = new Map<Why | 'queue', number>();
    for (const s of base.steps) {
      if (s.queue >= 1) waitBy.set('queue', (waitBy.get('queue') ?? 0) + s.queue / 60);
      if (s.why && s.held >= 1) waitBy.set(s.why, (waitBy.get(s.why) ?? 0) + s.held / 60);
    }
    const waits = [...waitBy].map(([why, hours]) => ({ why, hours: round1(hours) })).filter((x) => x.hours >= 0.5).sort((a, b) => b.hours - a.hours);

    // ── FAT dates booked with the customer against when the units will be ready for them
    const fatStation = new Set(m.stations.filter((x) => x.type === 'FAT').map((x) => x.id));
    const fats = w.fats.map((f) => {
      // the units the test is booked for: the ones it names, or every unit of its order while none is named
      const keys = f.units.length ? f.units : jobs.filter((j) => j.order.id === f.orderId).map((j) => j.key);
      const ready = keys.map((k) => base.steps.find((s) => s.key === k && s.kind === 'planned' && s.why === 'fat')?.ready ?? base.steps.find((s) => s.key === k && !!s.stationId && fatStation.has(s.stationId))?.ready ?? null);
      const late = ready.filter((t): t is number => t != null && t > f.at);
      const owners = new Set<string>(f.orderId ? [f.orderId] : []);
      for (const k of keys) { const o = jobs.find((j) => j.key === k)?.order.id; if (o) owners.add(o); }
      return { fatNo: f.fatNo, round: f.round, at: iso(f.at), units: keys.length, ready: ready.filter((t) => t != null && t <= f.at).length, lateDays: late.length ? round1((Math.max(...late) - f.at) / DAY) : 0, atRisk: late.length > 0, serials: keys.map((k) => w.units.get(k)?.serial ?? jobs.find((j) => j.key === k)?.serial ?? '').filter(Boolean), orderIds: [...owners] };
    });

    // ── what the forecast took for granted
    const assumptions: Assumption[] = [];
    if (hist.operations >= 30) assumptions.push({ code: 'history', values: { n: hist.operations, days: hist.days, factor: round2(hist.plant.factor), handover: Math.round(hist.plant.lag) } });
    else assumptions.push({ code: 'no-history', values: { n: hist.operations } });
    if (hist.pattern.whole) assumptions.push({ code: hist.pattern.runOn ? 'whole-steps-run-on' : 'whole-steps', values: { n: hist.pattern.n, minutes: hist.pattern.runOn } });
    else if (hist.pattern.runOn) assumptions.push({ code: 'run-on', values: { n: hist.pattern.ranOn, minutes: hist.pattern.runOn } });
    if (hist.pattern.throughBreak) assumptions.push({ code: 'through-break', values: { minutes: cal.breakMin } });
    if (w.wait >= 1) assumptions.push({ code: 'learned-wait', values: { minutes: Math.round(w.wait), n: margin?.rels.length ?? 0 } });
    for (const [unitId, list] of w.unitHolds) {
      if (sc.released.has(unitId)) continue;
      for (const h of list) assumptions.push({ code: hist.holdHours.length >= 3 ? 'hold' : 'hold-default', subject: w.units.get(unitId)?.serial ?? h.holdNo, values: { hold: h.holdNo, until: iso(base.holdEnds.get(h.holdNo) ?? now), n: hist.holdHours.length } });
    }
    for (const [orderId, s] of w.shortages) {
      const job = m.jobs.find((j) => j.order.id === orderId);
      if (job) assumptions.push({ code: job.started || job.order.materialReadyAt ? 'shortage-going' : s.eta ? 'shortage' : 'shortage-default', subject: job.order.orderNo, values: { items: s.items, eta: s.eta ? iso(s.eta) : null, days: DEFAULT_SHORTAGE_DAYS } });
    }
    for (const [orderId, t] of base.copperFinish) {
      const o = byOrder.get(orderId)?.order;
      if (o && base.steps.some((s) => s.orderId === orderId && s.why === 'busbars')) assumptions.push({ code: 'busbars', subject: o.orderNo, values: { at: iso(t) } });
    }
    for (const x of base.machineBack.filter((b) => !b.scenario)) {
      const known = w.stopped.find((s) => s.id === x.id && s.until);
      if (x.from > now + MIN) assumptions.push({ code: 'stop-booked', subject: x.code, values: { from: iso(x.from), until: iso(x.to) } });
      else assumptions.push({ code: known ? 'stopped-expected' : 'stopped', subject: x.code, values: { until: iso(x.to) } });
    }
    if (m.extraShifts.length) assumptions.push({ code: 'shifts', values: { shifts: m.extraShifts.join(', '), n: m.extraShifts.length } });
    if (m.overtime) assumptions.push({ code: 'overtime-planned', values: { n: m.overtime } });
    if (m.labour.size) assumptions.push({ code: 'labour', values: { pools: m.labour.size } });
    else if (!m.labourOn) assumptions.push({ code: 'labour-off', values: {} });
    const notReleased = orders.filter((o) => !o.released && !o.isNew).length;
    if (notReleased) assumptions.push({ code: 'not-released', values: { n: notReleased } });
    assumptions.push({ code: 'ship', values: { hours: round1(hist.shipHours) } });

    // ── the plan the twin plays forward: every unit in the plant and every unit the plan brings in
    const planJobs: PlanJob[] = [];
    for (const j of jobs) {
      const finish = base.unitFinish.get(j.key);
      const info = j.unitId ? w.units.get(j.unitId) : undefined;
      if (!finish || (j.unitId && !info)) continue;
      planJobs.push({
        key: j.key, unitId: j.unitId, serial: j.serial, tag: j.tag ?? null, jobNo: info?.jobNo ?? j.order.jobNo ?? null, orderId: j.order.id, orderNo: j.order.orderNo, planned: !j.unitId,
        area: info?.area ?? null, done: info?.done ?? 0, finish, leave: cal.after(finish, hist.shipHours * 60), due: dueOf(j.order),
      });
    }
    const inPlan = new Set(planJobs.map((j) => j.unitId));
    // a unit with no work left stays until it ships
    for (const u of w.units.values()) {
      if (!inPlan.has(u.id)) planJobs.push({ key: u.id, unitId: u.id, serial: u.serial, tag: u.tag, jobNo: u.jobNo, orderId: u.orderId, orderNo: u.orderNo, planned: false, area: u.area, done: u.done, finish: null, leave: cal.after(now, hist.shipHours * 60), due: null });
    }
    const to = Math.min(now + 60 * DAY, Math.max(cal.after(now, cal.dayMinutes), ...planJobs.map((j) => j.leave)));
    const holds: ForecastPlan['holds'] = [];
    for (const [unitId, list] of w.unitHolds) if (!sc.released.has(unitId)) for (const h of list) holds.push({ unitId, reason: h.reason, from: now, to: base.holdEnds.get(h.holdNo) ?? now });
    for (const [unitId, until] of sc.unitHold) holds.push({ unitId, reason: 'scenario', from: now, to: until });

    const top = [...hist.steps.values()].filter((s) => s.n >= 5).sort((a, b) => Math.abs(Math.log(b.factor)) - Math.abs(Math.log(a.factor))).slice(0, 6);
    const out: ForecastOut = {
      generatedAt: iso(now), timeZone: m.timeZone, level: 'T3', runs: this.runs, horizon: { from: iso(now), to: iso(to) }, changes,
      kpis: {
        units: units.length, orders: orders.length, late: orders.filter((o) => o.late).length, atRisk: orders.filter((o) => o.atRisk).length, onTime: orders.filter((o) => o.due && !o.late && !o.atRisk).length,
        lastFinish: orders.length ? iso(Math.max(...orders.map((o) => +new Date(o.finish)))) : null,
        // the work of the whole plan: units in the plant, units still to be released, and what a scenario adds
        remainingHours: round1(base.steps.reduce((a, x) => a + x.left, 0) / 60),
        lateDays: round1(orders.filter((o) => o.late).reduce((a, o) => a + (+new Date(o.finish) - +new Date(o.due!)) / DAY, 0)),
      },
      orders, units, stations, areas, groups, bottleneck, waits, fats, assumptions,
      calibration: {
        operations: hist.operations, days: hist.days, factor: round2(hist.plant.factor), handoverMin: Math.round(hist.plant.lag), unitSpread: round2(hist.unitSigma), holds: hist.holdHours.length,
        holdHours: hist.holdHours.length >= 3 ? round1(quantile(hist.holdHours, 0.5)) : null,
        steps: top.map((s) => ({ step: s.step, name: s.name, n: s.n, factor: round2(s.factor), handoverMin: Math.round(s.lag) })),
        pattern: { whole: hist.pattern.whole, runOnMin: hist.pattern.runOn, throughBreak: hist.pattern.throughBreak, steps: hist.pattern.n },
        margin: margin ? { forecasts: margin.rels.length, safePct: Math.round(margin.safe * 100), earlyPct: Math.round(margin.early * 100) } : null,
        waitMin: Math.round(w.wait),
      },
      options: {
        families: w.families,
        machines: w.machines.filter((x) => x.type !== 'CRANE').map((x) => ({ code: x.code, name: x.name, nameAr: x.nameAr })),
        areas: w.areas.filter((a) => m.stations.some((st) => st.area.id === a.id) || w.machines.some((x) => x.areaId === a.id && x.type !== 'CRANE')).map((a) => ({ code: a.code, name: a.name, nameAr: a.nameAr })),
        held: [...w.unitHolds.keys()].map((id) => w.units.get(id)?.serial ?? '').filter(Boolean).sort(),
      },
    };
    return { out, plan: { now, to, steps: base.steps, copper: base.copperSteps, stops: base.machineBack, holds, jobs: planJobs, cal }, world: w, base, mc: { unit: mcUnit, order: mcOrder } };
  }

  // ═════════════════════════════════════════════════════════ saved scenarios

  async scenarios(user: Actor) {
    requirePermission(user, 'production:read');
    const rows = await this.prisma.twinScenario.findMany({ where: { factoryId: factoryOf(user) }, orderBy: { createdAt: 'desc' }, take: 50 });
    return rows.map((r) => ({ id: r.id, name: r.name, note: r.note, changes: r.changes as unknown as Change[], result: r.result, createdAt: r.createdAt, createdBy: r.createdByName }));
  }

  /** Keep a scenario under a name; it is checked and run first, and its key figures are kept with it. */
  async saveScenario(user: Actor, body: { name?: string; note?: string; changes?: Change[] }) {
    if (!maySaveScenario(user)) throw new ForbiddenException('Keeping a scenario needs the right to change or release production');
    const factoryId = factoryOf(user);
    const name = String(body?.name ?? '').trim();
    if (!name) throw new BadRequestException('Give the scenario a name');
    if (name.length > 80) throw new BadRequestException('The name of a scenario holds at most 80 characters');
    const built = await this.scenario(factoryId, body?.changes ?? []);
    const result = { at: built.out.generatedAt, kpis: built.out.kpis, base: built.out.compare?.kpis ?? null, bottleneck: built.out.bottleneck?.station ?? null };
    const row = await this.prisma.twinScenario.create({
      data: { factoryId, name, note: body?.note ? String(body.note).slice(0, 500) : null, changes: built.out.changes as unknown as Prisma.InputJsonValue, result: result as unknown as Prisma.InputJsonValue, createdById: user.id, createdByName: user.name ?? null },
    });
    return { id: row.id, name: row.name, note: row.note, changes: built.out.changes, result, createdAt: row.createdAt, createdBy: row.createdByName };
  }

  async deleteScenario(user: Actor, id: string) {
    if (!maySaveScenario(user)) throw new ForbiddenException('Removing a scenario needs the right to change or release production');
    const row = await this.prisma.twinScenario.findFirst({ where: { id, factoryId: factoryOf(user) } });
    if (!row) throw new NotFoundException('Scenario not found');
    await this.prisma.twinScenario.delete({ where: { id } });
    return { ok: true, id };
  }

  // ═════════════════════════════════════════════════════════ the record of forecasts, and how right they were

  /** One forecast per unit and day is kept; when the unit finishes, the record says how far off each forecast was. */
  private async keep(factoryId: string, built: Built) {
    const { m, now } = built.world;
    const day = new Date(m.cal.dayIndex(now) * DAY);
    const have = await this.prisma.forecastSnapshot.findMany({ where: { factoryId, day }, select: { panelId: true } });
    const seen = new Set(have.map((h) => h.panelId));
    const rows = built.out.units.filter((u) => !seen.has(u.id)).map((u) => ({ factoryId, panelId: u.id, day, takenAt: new Date(now), finish: new Date(u.finish), safe: new Date(u.safe), due: u.due ? new Date(u.due) : null, remainingMin: Math.round(u.remainingHours * 60) }));
    if (rows.length) await this.prisma.forecastSnapshot.createMany({ data: rows, skipDuplicates: true });
    await this.settle(factoryId);
  }

  /** Fill in the actual finish of every unit that has finished since its forecasts were kept. */
  private async settle(factoryId: string) {
    const open = await this.prisma.forecastSnapshot.findMany({ where: { factoryId, actualFinish: null, panel: { panelOperations: { none: { status: { in: ['WAITING', 'READY', 'IN_PROGRESS', 'PAUSED', 'BLOCKED'] } } } } }, select: { id: true, panelId: true, finish: true } });
    if (!open.length) return 0;
    const ends = await this.prisma.panelOperation.groupBy({ by: ['panelId'], where: { panelId: { in: [...new Set(open.map((o) => o.panelId))] }, status: 'COMPLETED' }, _max: { completedAt: true } });
    const endOf = new Map(ends.map((e) => [e.panelId, e._max.completedAt]));
    for (const s of open) {
      const end = endOf.get(s.panelId);
      if (end) await this.prisma.forecastSnapshot.update({ where: { id: s.id }, data: { actualFinish: end, errorDays: round2((+s.finish - +end) / DAY) } });
    }
    return open.length;
  }

  /** Every working morning: keep the day's forecast of each plant that has units in work. */
  @Cron('0 15 4 * * *')
  async daily() {
    const factories = await this.prisma.factory.findMany({ where: { isActive: true, panelUnits: { some: { status: { in: [...LIVE] } } } }, select: { id: true } });
    for (const f of factories) await this.baseline(f.id, true).catch((e) => this.logger.warn(`daily forecast ${f.id}: ${(e as Error).message}`));
  }

  /**
   * How right the forecast is, two ways. The record: forecasts kept day by
   * day against the day each unit really finished. The backtest: the forecast
   * rebuilt at past moments from only what was known then, against what
   * happened next, beside what the plan at standard times would have said.
   */
  async accuracy(user: Actor, rerun = false) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    await this.settle(factoryId).catch(() => undefined);
    const [kept, settled] = await Promise.all([
      this.prisma.forecastSnapshot.count({ where: { factoryId } }),
      this.prisma.forecastSnapshot.findMany({ where: { factoryId, errorDays: { not: null } }, select: { errorDays: true, panelId: true, safe: true, actualFinish: true } }),
    ]);
    const { report } = await this.tested(factoryId, rerun);
    return { record: { kept, ...errorStats(settled.map((s) => s.errorDays!)), units: new Set(settled.map((s) => s.panelId)).size, safeHeld: settled.length ? Math.round((settled.filter((s) => +s.actualFinish! <= +s.safe).length / settled.length) * 100) : null }, backtest: report };
  }

  /** The backtest of the day: it is run once a day for each plant, and again when asked. */
  private async tested(factoryId: string, rerun = false) {
    const { cal } = await this.schedule.calendar(factoryId);
    const day = cal.dayIndex(Date.now());
    let bt = this.backtests.get(factoryId);
    if (!bt || bt.day !== day || rerun) {
      bt = { day, value: this.backtest(factoryId) };
      this.backtests.set(factoryId, bt);
      bt.value.catch(() => this.backtests.delete(factoryId));
    }
    return bt.value;
  }

  /**
   * How far past forecasts were off, as a share of the working time they
   * looked ahead: the margin that the early and the safe date add to the
   * simulation. None until the backtest holds enough forecasts.
   */
  private async margin(factoryId: string): Promise<{ rels: number[]; early: number; safe: number } | null> {
    const { report, rels } = await this.tested(factoryId);
    if (!report.margin) return null;
    return { rels, early: report.margin.early, safe: report.margin.safe };
  }

  /**
   * Rebuild the forecast at past moments. For each moment the plant is put
   * back as the records say it stood: which steps were finished, which were
   * in work, which holds were active; times are calibrated from what had been
   * finished by then. The forecast finish of every unit in work is then set
   * against the day it really finished.
   */
  private async backtest(factoryId: string): Promise<{ report: Backtest; rels: number[]; wait: number }> {
    const now = Date.now();
    const since = new Date(now - 180 * DAY);
    const m = await this.schedule.loadModel(factoryId, now);
    const cal = m.cal;
    const [rows, units, holds] = await Promise.all([
      this.historyRows(factoryId, new Date(now - HISTORY_DAYS * DAY), new Date(now)),
      this.prisma.panelUnit.findMany({
        where: { factoryId, panelOperations: { some: { startedAt: { gte: since } } } },
        select: {
          id: true, serialNo: true, tag: true, startedAt: true,
          productionOrder: { select: { id: true, orderNo: true, priority: true, plannedStart: true, plannedEnd: true, fatDate: true, materialReadyAt: true, releasedAt: true } },
          panelOperations: {
            orderBy: { opNo: 'asc' },
            select: { id: true, opNo: true, name: true, nameAr: true, status: true, stdMinutes: true, actualMinutes: true, startedAt: true, completedAt: true, routingOperationId: true, stationId: true, areaId: true, department: true, clientStep: true,
              stage: { select: { code: true, name: true, nameAr: true, color: true } }, routingOperation: { select: { areaType: true, stationType: true, parallelGroup: true } } },
          },
        },
      }),
      this.prisma.hold.findMany({ where: { factoryId, panelId: { not: null }, createdAt: { gte: since } }, select: { holdNo: true, reason: true, panelId: true, createdAt: true, releasedAt: true } }),
    ]);
    const off = calibrate(rows, cal, now).offCalendar;
    // a unit counts when its work is spread over real working time (a unit run through in one go, as demo data is, says nothing)
    const life = units.map((u) => {
      const done = u.panelOperations.filter((o) => o.status === 'COMPLETED' && o.startedAt && o.completedAt);
      const open = u.panelOperations.some((o) => !['COMPLETED', 'SKIPPED'].includes(o.status));
      const first = done.length ? Math.min(...done.map((o) => +o.startedAt!)) : null;
      const last = done.length ? Math.max(...done.map((o) => +o.completedAt!)) : null;
      return { u, first, last, finished: !open && done.length >= 3 && !!first && !!last && cal.between(first, last) >= 240 };
    });
    const leftOut = life.filter((x) => x.finished && off.has(x.u.id)).length;
    const finished = life.filter((x) => x.finished && !off.has(x.u.id));
    const none: Backtest = { moments: 0, forecasts: 0, units: 0, ...errorStats([]), ...workStats([], []), standard: { ...errorStats([]), ...workStats([], []) }, safeHeld: null, byHorizon: [], from: null, to: null, leftOut, margin: null, waitMin: 0, points: [] };
    if (finished.length < 3) return { report: none, rels: [], wait: 0 };
    const from = Math.min(...finished.map((x) => x.first!)), to = Math.max(...finished.map((x) => x.last!));
    // the moments: mid-morning of every second working day
    const moments: number[] = [];
    for (let d = cal.dayIndex(from), k = 0; d <= cal.dayIndex(to) && moments.length < 40; d++) {
      const win = cal.windows(d);
      if (!win.length) continue;
      if (k++ % 2 === 0) moments.push(win[0][0] + 3 * HOUR);
    }
    const cases: Array<{ unitId: string; at: number; hours: number; rel: number; days: number; std: number; off: number; stdOff: number; sameDay: boolean; stdSameDay: boolean; ahead: number; finish: number; actual: number; mcSafe: number | null; perStep: number }> = [];
    // What the forecast missed so far, per step still to do: each moment is forecast with what the
    // moments before it had already shown, so the test never uses an outcome it could not have known.
    const waitAt = (T: number) => {
      const known = cases.filter((c) => c.actual <= T).map((c) => c.perStep);
      return known.length >= 8 ? clamp(median(known), 0, MAX_WAIT) : 0;
    };
    const runs = Math.min(40, this.runs);
    let tested = 0;
    for (const T of moments) {
      const targets = finished.filter((x) => x.first! <= T && x.last! > T + 4 * HOUR);
      if (!targets.length) continue;
      tested++;
      await breathe();
      const jobs: Job[] = [];
      for (const { u, first, last } of life) {
        if (!first || first > T || (last && last <= T && !u.panelOperations.some((o) => o.startedAt && +o.startedAt > T))) continue;
        // a unit was in work then only if its order had been released by then
        if (u.productionOrder.releasedAt && +u.productionOrder.releasedAt > T) continue;
        const ops = u.panelOperations.map((o): JobOp => {
          const doneBy = o.completedAt && +o.completedAt <= T, going = o.startedAt && +o.startedAt <= T;
          return {
            id: o.id, opNo: o.opNo, name: o.name, nameAr: o.nameAr, status: doneBy ? 'COMPLETED' : going ? 'IN_PROGRESS' : 'WAITING', std: o.stdMinutes ?? 60,
            actual: doneBy ? o.actualMinutes : null, startedAt: going ? o.startedAt : null, completedAt: doneBy ? o.completedAt : null, stationId: going ? o.stationId : null, areaId: o.areaId, department: o.department,
            clientStep: o.clientStep, stage: o.stage, areaType: o.routingOperation.areaType, stationType: o.routingOperation.stationType, parallelGroup: o.routingOperation.parallelGroup, blocked: null, pin: null, routingOpId: o.routingOperationId,
          };
        });
        if (!ops.some((o) => o.status !== 'COMPLETED')) continue;
        jobs.push({ key: u.id, unitId: u.id, serial: u.serialNo, tag: u.tag, order: u.productionOrder as unknown as OrderRow, forecast: false, started: true, earliest: T, ops });
      }
      jobs.splice(0, jobs.length, ...inLoadingOrder(jobs));
      const unitHolds = new Map<string, Array<{ holdNo: string; reason: string; since: number }>>();
      for (const h of holds) if (+h.createdAt <= T && (!h.releasedAt || +h.releasedAt > T)) unitHolds.set(h.panelId!, [...(unitHolds.get(h.panelId!) ?? []), { holdNo: h.holdNo, reason: h.reason, since: +h.createdAt }]);
      const hist = calibrate(rows, cal, T);
      const wait = waitAt(T);
      const w: World = {
        factoryId, now: T, m: { ...m, now: T, jobs }, hist, cal: cal.withPattern(hist.pattern), wait, labour: new Map(), areas: [], machines: [], unitHolds, orderHolds: new Map(), shortages: new Map(), copperJobs: [], machineLanes: [], stopped: [], fatAt: new Map(), fatAtOrder: new Map(), fats: [], units: new Map(), families: [],
      };
      const typical = this.run(w, NOTHING, null, false);
      const plain = this.run(w, NOTHING, null, false, true);
      const lists = new Map<string, number[]>();
      const seed = hash32(`bt|${T}`);
      for (let r = 0; r < runs; r++) {
        if (r % 8 === 7) await breathe();
        const salt = Math.imul(r + 1, 0x85ebca6b) ^ seed;
        const out = this.run(w, NOTHING, { z: (k) => normal(hash32(k) ^ salt), u: (k) => uniform(hash32(k) ^ salt) }, false);
        for (const x of targets) { const v = out.unitFinish.get(x.u.id); if (v) { const l = lists.get(x.u.id); if (l) l.push(v); else lists.set(x.u.id, [v]); } }
      }
      for (const x of targets) {
        const f = typical.unitFinish.get(x.u.id), s = plain.unitFinish.get(x.u.id);
        if (!f || !s) continue;
        const hours = Math.max(MIN_HORIZON_H, cal.hours(T, f));
        // working hours from the forecast to what happened: positive when the unit finished later
        const late = (at: number) => (x.last! >= at ? cal.hours(at, x.last!) : -cal.hours(x.last!, at));
        const off = late(f);
        const l = sorted(lists.get(x.u.id) ?? []);
        const open = jobs.find((j) => j.key === x.u.id)?.ops.filter((o) => o.status === 'WAITING').length ?? 0;
        cases.push({ unitId: x.u.id, perStep: wait + (open ? (off * 60) / open : 0), at: T, hours, rel: clamp(off / hours, -1, 3), days: (f - x.last!) / DAY, std: (s - x.last!) / DAY, off, stdOff: late(s), sameDay: cal.dayIndex(f) === cal.dayIndex(x.last!), stdSameDay: cal.dayIndex(s) === cal.dayIndex(x.last!), ahead: (x.last! - T) / DAY, finish: f, actual: x.last!, mcSafe: l.length ? Math.max(ranked(l, 0.8), f) : null });
      }
    }
    // ── the margin: how far the forecasts were off, as a share of the working time they looked ahead
    const enough = cases.length >= 20 && new Set(cases.map((c) => c.unitId)).size >= 8;
    const rels = sorted(cases.map((c) => c.rel));
    const margin = enough ? { n: rels.length, early: Math.min(0, quantile(rels, 0.1)), safe: Math.max(0, quantile(rels, 0.8)) } : null;
    // Was the safe date kept? Each forecast is judged with the margin learned from the other units, so
    // a unit is never judged by its own outcome.
    let held = 0, ranged = 0;
    for (const c of cases) {
      if (c.mcSafe == null) continue;
      let safe = c.mcSafe;
      if (enough) {
        const others = sorted(cases.filter((o) => o.unitId !== c.unitId).map((o) => o.rel));
        const rel = Math.max(0, quantile(others, 0.8));
        const ahead = cal.hours(c.at, c.finish);
        if (rel * ahead >= 1 / 60) safe = Math.max(safe, cal.after(c.finish, rel * ahead * 60));
      }
      ranged++;
      if (c.actual <= safe) held++;
    }
    const bucket = (lo: number, hi: number) => ({ fromDays: lo, toDays: hi === Infinity ? null : hi, ...errorStats(cases.filter((c) => c.ahead > lo && c.ahead <= hi).map((c) => c.days)) });
    const report: Backtest = {
      moments: tested, forecasts: cases.length, units: new Set(cases.map((c) => c.unitId)).size,
      ...errorStats(cases.map((c) => c.days)), ...workStats(cases.map((c) => -c.off), cases.map((c) => c.sameDay)),
      standard: { ...errorStats(cases.map((c) => c.std)), ...workStats(cases.map((c) => -c.stdOff), cases.map((c) => c.stdSameDay)) },
      safeHeld: ranged ? Math.round((held / ranged) * 100) : null,
      byHorizon: [bucket(0, 2), bucket(2, 5), bucket(5, Infinity)].filter((b) => b.n > 0), from: iso(from), to: iso(to), leftOut, margin, waitMin: round1(waitAt(now)),
      points: cases.slice(0, 300).map((c) => ({ ahead: round1(c.ahead), error: round1(-c.off), standard: round1(-c.stdOff) })),
    };
    return { report, rels, wait: waitAt(now) };
  }
}

interface ErrorStats { n: number; meanAbsDays: number | null; biasDays: number | null; within1: number | null; within2: number | null }
/** The same errors on the plant's own clock: a forecast for 16:50 that came true at 07:10 the next morning is 20 working minutes off, not a day. */
interface WorkStats { meanAbsHours: number | null; biasHours: number | null; sameDay: number | null }
export interface Backtest extends ErrorStats, WorkStats {
  /** past moments at which the forecast was rebuilt, forecasts made at them, units they were made for */
  moments: number; forecasts: number; units: number;
  /** the same units by the plan at standard times */
  standard: ErrorStats & WorkStats;
  /** share of the forecasts whose safe date was kept */
  safeHeld: number | null;
  byHorizon: Array<ErrorStats & { fromDays: number; toDays: number | null }>; from: string | null; to: string | null;
  /** finished units left out: their records lie outside the working calendar */
  leftOut: number;
  /** minutes a step starts later than its hand-over time explains, learned from the misses and added to every step of the forecast */
  waitMin: number;
  /** what the misses add to the range of a date, as a share of the working time it looks ahead */
  margin: { n: number; early: number; safe: number } | null;
  /** each forecast: days it looked ahead, its error and the error of the standard plan in working hours (+ = later than what happened) */
  points: Array<{ ahead: number; error: number; standard: number }>;
}

/** Error of a set of forecasts in days: positive when the forecast was later than what happened. */
function errorStats(errors: number[]): ErrorStats {
  if (!errors.length) return { n: 0, meanAbsDays: null, biasDays: null, within1: null, within2: null };
  const abs = errors.map(Math.abs);
  return {
    n: errors.length, meanAbsDays: round2(abs.reduce((a, b) => a + b, 0) / abs.length), biasDays: round2(median(errors)),
    within1: Math.round((abs.filter((x) => x <= 1).length / abs.length) * 100), within2: Math.round((abs.filter((x) => x <= 2).length / abs.length) * 100),
  };
}

/** Errors in working hours (positive when the forecast was later than what happened) and the share of forecasts that named the right day. */
function workStats(hours: number[], sameDay: boolean[]): WorkStats {
  if (!hours.length) return { meanAbsHours: null, biasHours: null, sameDay: null };
  return { meanAbsHours: round1(hours.reduce((a, b) => a + Math.abs(b), 0) / hours.length), biasHours: round1(median(hours)), sameDay: Math.round((sameDay.filter(Boolean).length / sameDay.length) * 100) };
}
