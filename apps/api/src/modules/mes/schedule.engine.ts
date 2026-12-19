/**
 * Finite-capacity loading of jobs on stations: the part of the schedule that
 * needs no database. The Gantt (ScheduleService) and the forecast of the
 * digital twin (ForecastService) both run it, so the two never disagree on how
 * work is loaded: the forecast only changes what goes in (calibrated times,
 * holds, late material, a scenario's changes).
 */

export const MIN = 60_000;
export const DAY = 86_400_000;
const QUARTER = 15 * MIN;
const DOW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

// ───────────────────────────────────────────────────────────── calendar

/** One shift a calendar works: its days (0 = Sunday), its hours in minutes since plant midnight, its break. */
export interface ShiftDef { days: Set<number>; startMin: number; endMin: number; breakMin: number }

/** Working days written as SUN,MON,... (any case, other separators allowed); Sunday to Thursday when empty. */
export function parseDays(workDays: string | null | undefined): Set<number> {
  return new Set((workDays || 'SUN,MON,TUE,WED,THU').split(/[,\s-]+/).map((d) => DOW.indexOf(d.trim().slice(0, 3).toUpperCase())).filter((d) => d >= 0));
}

/** Minutes since midnight of an HH:mm clock time. */
export function clockMin(s: string) { const [h, m] = String(s ?? '').split(':').map((x) => parseInt(x, 10)); return (h || 0) * 60 + (m || 0); }

/** A shift pattern as the calendar reads it. An end at or before the start is the next morning (a night shift). */
export function shiftOf(workDays: string | null | undefined, start: string, end: string, breakMinutes: number): ShiftDef {
  const s = clockMin(start);
  let e = clockMin(end);
  if (e <= s) e += 24 * 60;
  return { days: parseDays(workDays), startMin: s, endMin: e, breakMin: breakMinutes || 0 };
}

/** Net working minutes of a shift: its break is taken at noon when noon falls in the shift, otherwise in its middle. */
const shiftNet = (sh: ShiftDef) => Math.max(0, sh.endMin - sh.startMin - (sh.breakMin && sh.breakMin < sh.endMin - sh.startMin ? sh.breakMin : 0));

/**
 * Working time of one shift pattern in plant time. Windows are computed per
 * plant-local day and returned as UTC instants, so a 07:00 Riyadh start is
 * 04:00Z whatever the server's own time zone is.
 */
export class WorkCalendar {
  private cache = new Map<number, Array<[number, number]>>();
  private offsets = new Map<number, number>();
  private fmt: Intl.DateTimeFormat;
  /** How the plant really works its day, when its records have been read (the forecast); none for the plan. */
  pattern: WorkPattern | null = null;

  constructor(
    readonly timeZone: string,
    readonly workDays: Set<number>,
    readonly startMin: number,
    readonly endMin: number,
    readonly breakMin: number,
  ) {
    this.fmt = new Intl.DateTimeFormat('en-US', { timeZone, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  static parse(timeZone: string, workDays: string | null | undefined, start: string, end: string, breakMinutes: number) {
    const sh = shiftOf(workDays, start, end, breakMinutes);
    return new WorkCalendar(timeZone, sh.days, sh.startMin, sh.endMin, sh.breakMin);
  }

  /**
   * A calendar of several shifts and planned overtime. The first shift is the
   * main one (its hours and break are the ones `startMin`, `endMin` and
   * `breakMin` report). `extra` holds overtime by plant-local day: stretches in
   * minutes since that day's midnight, an end past 24:00 running into the next
   * morning. Windows of shifts that overlap or touch are merged, and every
   * window is cut at plant midnight, so a working day is the plant's calendar
   * day. With one shift and no overtime this is the same as `parse`.
   */
  static of(timeZone: string, shifts: ShiftDef[], extra?: Map<number, Array<[number, number]>>): WorkCalendar {
    const main = shifts[0] ?? shiftOf(null, '07:00', '17:00', 60);
    const days = new Set<number>(shifts.flatMap((x) => [...x.days]));
    const c = new WorkCalendar(timeZone, days.size ? days : main.days, main.startMin, main.endMin, main.breakMin);
    if (shifts.length > 1 || (extra && extra.size)) {
      c.shifts = shifts.length ? shifts : [main];
      c.extra = extra && extra.size ? extra : null;
    }
    return c;
  }

  /** More than one shift, or planned overtime: the windows are built from `shifts` and `extra` instead of the main shift alone. */
  shifts: ShiftDef[] | null = null;
  extra: Map<number, Array<[number, number]>> | null = null;

  /** Plant midnight of a plant-local day, as a UTC instant. */
  midnight(day: number) { const guess = day * DAY; return guess - this.offset(guess); }

  /** The stretches of one shift that starts on a plant-local day, before they are merged and cut at midnight. */
  private shiftWindows(day: number, sh: ShiftDef): Array<[number, number]> {
    if (!sh.days.has(((day % 7) + 11) % 7)) return [];
    const base = this.midnight(day);
    const s = base + sh.startMin * MIN;
    const e = base + sh.endMin * MIN;
    const len = sh.endMin - sh.startMin;
    if (!sh.breakMin || sh.breakMin >= len) return [[s, e]];
    // the break is at noon when noon falls in the shift, otherwise in its middle (on a quarter of an hour)
    const at = 12 * 60 > sh.startMin && 12 * 60 + sh.breakMin < sh.endMin ? 12 * 60 : sh.startMin + Math.round((len - sh.breakMin) / 2 / 15) * 15;
    return [[s, base + at * MIN], [base + (at + sh.breakMin) * MIN, e]];
  }

  private mergedWindows(day: number): Array<[number, number]> {
    const raw: Array<[number, number]> = [];
    for (const d of [day - 1, day]) {
      for (const sh of this.shifts ?? []) raw.push(...this.shiftWindows(d, sh));
      const base = this.midnight(d);
      for (const [a, b] of this.extra?.get(d) ?? []) if (b > a) raw.push([base + a * MIN, base + b * MIN]);
    }
    const lo = this.midnight(day), hi = this.midnight(day + 1);
    const cut = raw.map(([a, b]) => [Math.max(a, lo), Math.min(b, hi)] as [number, number]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
    const out: Array<[number, number]> = [];
    for (const w of cut) {
      const last = out[out.length - 1];
      if (last && w[0] <= last[1]) last[1] = Math.max(last[1], w[1]);
      else out.push([w[0], w[1]]);
    }
    return out;
  }

  /**
   * Offset of the plant clock from UTC at instant t, in ms. Read once per
   * quarter of an hour: every time zone changes its offset on a quarter.
   */
  offset(t: number): number {
    const q = Math.floor(t / QUARTER);
    const hit = this.offsets.get(q);
    if (hit !== undefined) return hit;
    const at = q * QUARTER;
    const f = this.fmt.formatToParts(new Date(at));
    const g = (k: string) => Number(f.find((x) => x.type === k)?.value ?? 0);
    const v = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute')) - at;
    this.offsets.set(q, v);
    return v;
  }

  dayIndex(t: number) { return Math.floor((t + this.offset(t)) / DAY); }

  /** Minutes since midnight on the plant clock. */
  minuteOfDay(t: number) { const local = t + this.offset(t); return (local - Math.floor(local / DAY) * DAY) / MIN; }

  /** Working windows of a plant-local day (days since 1970-01-01, a Thursday). */
  windows(day: number): Array<[number, number]> {
    const hit = this.cache.get(day);
    if (hit) return hit;
    let out: Array<[number, number]> = [];
    if (this.shifts) out = this.mergedWindows(day);
    else if (this.workDays.has((day + 4) % 7)) {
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

  /**
   * The working-time segments that hold `minutes` of work starting at t. With a
   * working pattern, a step is loaded the way the plant's records show steps
   * are worked: finished on the day it starts, running on past the end of the
   * shift when that is what the crews do.
   */
  segments(t: number, minutes: number): Array<[number, number]> {
    return this.pattern ? this.patterned(t, minutes, true) : this.split(t, minutes);
  }

  /** The segments of work that is in progress: it goes on now, and over the night when it must. */
  resume(t: number, minutes: number): Array<[number, number]> {
    return this.pattern ? this.patterned(t, minutes, false) : this.split(t, minutes);
  }

  private patterned(t: number, minutes: number, fresh: boolean): Array<[number, number]> {
    const p = this.pattern!;
    const need = Math.max(1, minutes) * MIN;
    const runOn = Math.max(0, p.runOn) * MIN;
    // a step no day can hold is carried over like any other
    const whole = fresh && p.whole && need <= this.dayMinutes * MIN + runOn;
    let cur = this.next(t);
    for (let guard = 0; guard < 40; guard++) {
      const out: Array<[number, number]> = [];
      let left = need;
      let dayEnd = cur;
      for (const [s, e] of this.windows(this.dayIndex(cur))) {
        if (e <= cur) continue;
        dayEnd = e;
        if (left <= 0) continue;
        const from = Math.max(s, cur);
        const take = Math.min(e - from, left);
        out.push([from, from + take]);
        left -= take;
      }
      if (left <= 0) return out;
      if (out.length && left <= runOn) { out[out.length - 1][1] += left; return out; }
      if (!whole) break;
      const tomorrow = this.next(dayEnd + 1);
      if (tomorrow <= cur) break;
      cur = tomorrow;
    }
    return this.split(t, minutes);
  }

  private split(t: number, minutes: number): Array<[number, number]> {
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

  /** The instant `minutes` of working time before t. */
  before(t: number, minutes: number): number {
    let left = Math.max(0, minutes) * MIN;
    let cur = t;
    for (let d = this.dayIndex(t), guard = 0; guard < 400 && left > 0; d--, guard++) {
      const wins = this.windows(d);
      for (let i = wins.length - 1; i >= 0 && left > 0; i--) {
        const [s, e] = wins[i];
        if (s >= cur) continue;
        const to = Math.min(e, cur);
        const take = Math.min(to - s, left);
        left -= take;
        cur = to - take;
      }
    }
    return cur;
  }

  /** The instant at which `minutes` of working time have passed since t. */
  after(t: number, minutes: number): number {
    if (minutes <= 0) return this.next(t);
    const segs = this.split(t, minutes);
    return segs.length ? segs[segs.length - 1][1] : t + minutes * MIN;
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

  /** Net working minutes of a working day (of every shift worked on the main shift's days, without overtime). */
  get dayMinutes() {
    if (this.shifts) {
      const main = this.shifts[0];
      return this.shifts.filter((x) => x === main || [...x.days].some((d) => main.days.has(d))).reduce((a, x) => a + shiftNet(x), 0);
    }
    return Math.max(0, this.endMin - this.startMin - (this.breakMin && 12 * 60 > this.startMin && 12 * 60 + this.breakMin < this.endMin ? this.breakMin : 0));
  }

  /** The same calendar with its shifts (and its overtime) changed. */
  private remade(shift: (sh: ShiftDef, i: number) => ShiftDef): WorkCalendar {
    const shifts = (this.shifts ?? [{ days: this.workDays, startMin: this.startMin, endMin: this.endMin, breakMin: this.breakMin }]).map(shift);
    if (!this.shifts) { const m = shifts[0]; return new WorkCalendar(this.timeZone, m.days, m.startMin, m.endMin, m.breakMin); }
    return WorkCalendar.of(this.timeZone, shifts, this.extra ?? undefined);
  }

  /**
   * The same calendar with overtime up to (and including) a plant-local day:
   * longer days, and Saturday worked when asked. After that day the normal
   * hours apply again.
   */
  withOvertime(extraMinutes: number, saturday: boolean, untilDay: number): WorkCalendar {
    // the shift that ends last is the one that stays on; Saturday is worked on the main shift's hours
    const list = this.shifts ?? [{ days: this.workDays, startMin: this.startMin, endMin: this.endMin, breakMin: this.breakMin }];
    const last = list.reduce((a, x, i) => (x.endMin > list[a].endMin ? i : a), 0);
    const long = this.remade((sh, i) => ({
      ...sh,
      days: saturday && i === 0 ? new Set([...sh.days, 6]) : sh.days,
      endMin: i === last ? sh.endMin + Math.max(0, extraMinutes) : sh.endMin,
    }));
    long.pattern = this.pattern;
    return new OvertimeCalendar(this, long, untilDay);
  }

  /** The same hours, worked the way the records show: with or without the midday break, steps kept whole or carried over. */
  withPattern(pattern: WorkPattern): WorkCalendar {
    const c = this.remade((sh) => ({ ...sh, breakMin: pattern.throughBreak ? 0 : sh.breakMin }));
    c.pattern = pattern;
    return c;
  }
}

/** How a plant works its day, read from its own records. */
export interface WorkPattern {
  /** a step is finished on the day it starts: one that does not fit in what is left of the day starts the next morning */
  whole: boolean;
  /** minutes past the end of the shift a step in work is taken to run on */
  runOn: number;
  /** work goes on through the midday break */
  throughBreak: boolean;
}

class OvertimeCalendar extends WorkCalendar {
  constructor(private readonly normal: WorkCalendar, private readonly long: WorkCalendar, private readonly untilDay: number) {
    super(normal.timeZone, long.workDays, normal.startMin, normal.endMin, normal.breakMin);
    this.pattern = normal.pattern;
    this.shifts = normal.shifts;
    this.extra = normal.extra;
  }
  override windows(day: number): Array<[number, number]> { return day <= this.untilDay ? this.long.windows(day) : this.normal.windows(day); }
}

// ───────────────────────────────────────────────────────────── jobs and stations

export interface EngineStation { id: string; code: string; capacity: number; type: string; area: { id: string; type: string } }

export interface JobOp {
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
  /** the routing step this operation was made from: the key its history of actual times is kept under */
  routingOpId?: string | null;
  /** the one station or machine that can do this step, when the step names it */
  lane?: string | null;
  /** a step that takes time but no station or machine (a manual step in the copper shop) */
  free?: boolean;
  /** the pool of qualified people the step takes one person from (the skill and level the routing step asks for) */
  skill?: string | null;
}

export interface Job<O = unknown> {
  key: string;
  unitId: string | null;
  serial: string;
  tag: string | null;
  order: O;
  forecast: boolean;
  started: boolean;
  earliest: number;
  ops: JobOp[];
}

export interface Lane { cap: number; bookings: Array<{ s: number; e: number }> }

/**
 * The people who can do steps that ask for one skill at one level, by the
 * shift they work: a step takes one of them for as long as it runs, and a
 * stretch with nobody of the skill on shift takes none of these steps. A
 * person is on shift from the start of their shift to its end: the midday
 * break does not send them home, and `runOn` minutes past the end a step that
 * runs on keeps its person (the plant's records say how long steps run on).
 */
export interface LabourPool { crews: Array<{ cal: WorkCalendar; people: number }>; runOn?: number }

/** A pool as the engine books it. */
export interface LabourLane { pool: LabourPool; bookings: Array<{ s: number; e: number }> }

/** A break this long or shorter between two windows of a day is still on shift. */
const BREAK_GAP = 120 * MIN;

/** The stretches a crew is on shift that touch a plant-local day: its windows with the breaks filled in, and the run-on added at the end. */
function onShiftSpans(cal: WorkCalendar, day: number, runOn: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const [s, e] of [...cal.windows(day - 1), ...cal.windows(day)]) {
    const last = out[out.length - 1];
    if (last && s - last[1] <= BREAK_GAP) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out.map(([s, e]) => [s, e + runOn]);
}

/** People of the pool on shift at instant t. */
export function onShift(pool: LabourPool, t: number): number {
  const runOn = Math.max(0, pool.runOn ?? 0) * MIN;
  let n = 0;
  for (const c of pool.crews) if (c.people > 0 && onShiftSpans(c.cal, c.cal.dayIndex(t), runOn).some(([s, e]) => s <= t && t < e)) n += c.people;
  return n;
}

/**
 * Where work of the pool loaded in `segs` first finds nobody free, and the
 * instant from which to look again: when a person comes off another step or
 * the next shift starts. Null when every stretch has a free person.
 */
export function labourBlocking(lane: LabourLane, segs: Array<[number, number]>): number | null {
  const runOn = Math.max(0, lane.pool.runOn ?? 0) * MIN;
  for (const [s, e] of segs) {
    const over = lane.bookings.filter((x) => x.s < e && x.e > s);
    const points = new Set<number>([s]);
    for (const x of over) { if (x.s > s && x.s < e) points.add(x.s); if (x.e > s && x.e < e) points.add(x.e); }
    for (const c of lane.pool.crews) {
      for (let d = c.cal.dayIndex(s); d <= c.cal.dayIndex(e); d++) {
        for (const [a, b] of onShiftSpans(c.cal, d, runOn)) { if (a > s && a < e) points.add(a); if (b > s && b < e) points.add(b); }
      }
    }
    for (const p of [...points].sort((a, b) => a - b)) {
      const busy = over.filter((x) => x.s <= p && x.e > p);
      if (busy.length < onShift(lane.pool, p)) continue;
      // nobody free at p: look again when one of them comes off a step, or when a shift starts
      const next: number[] = busy.map((x) => x.e).filter((t) => t > p);
      for (const c of lane.pool.crews) {
        if (c.people <= 0) continue;
        const d = c.cal.dayIndex(p);
        const start = [...onShiftSpans(c.cal, d, runOn), ...onShiftSpans(c.cal, d + 1, runOn)].find(([a]) => a > p);
        const t = start ? start[0] : c.cal.next(p);
        if (t > p) next.push(t);
      }
      return next.length ? Math.min(...next) : e;
    }
  }
  return null;
}

/** One operation as the engine loaded it. */
export interface Placed<S extends EngineStation, O> {
  job: Job<O>;
  op: JobOp;
  /** the operation's id, or job key and operation number for a unit not released yet */
  id: string;
  kind: 'done' | 'live' | 'planned';
  station: S | null;
  start: number;
  end: number;
  /** when the step before it ended (for the first step, when the job may start) */
  ready: number;
  /** from when the step looked for a station: `ready`, moved on by the hand-over time, a hold, late material or a booked date */
  asked: number;
  /** when the step would have started had its station been free: later than `asked` over a night, a weekend or a break */
  free: number;
  /** minutes the step was loaded with */
  minutes: number;
  /** the stretches of working time the step is worked in from now on: one for each day it runs over */
  segs?: Array<[number, number]>;
  /** live steps: minutes already worked and minutes still to do */
  worked: number;
  remaining: number;
  pinned: boolean;
  /** a pinned step that starts before the step before it ends */
  conflict: boolean;
  /** the step started later than it could because nobody qualified was free or on shift (not its station) */
  waitedForPeople?: boolean;
  predecessorId: string | null;
  predecessorType: 'FS' | 'SS';
}

/** What a caller may change about the load. With none of them the engine loads standard times on the stations as they are. */
export interface EngineOptions<S extends EngineStation, O> {
  /** minutes a step that is not finished takes in all (default: its standard time) */
  minutes?: (op: JobOp, job: Job<O>) => number;
  /** how many units a station works at once (default: its own capacity) */
  capacity?: (station: S) => number;
  /** stretches in which a station or machine does no work */
  closed?: Array<{ stationId: string; from: number; to: number }>;
  /** a step cannot start, or go on, before this instant (a hold, late material, a booked test date) */
  notBefore?: (op: JobOp, job: Job<O>) => number | undefined;
  /** working minutes between the end of the step before and the start of this one when its station is free (hand-over time) */
  lag?: (op: JobOp, job: Job<O>) => number;
  /** a hand-over up to this many minutes is taken up by a night or a weekend: the step starts when the plant opens */
  shortLag?: number;
  /** an open step that will not be done (a conditional step, such as the second test round) */
  skip?: (op: JobOp, job: Job<O>) => boolean;
  /** qualified people by the pool a step names in `skill`: a step whose pool is not here needs no one counted */
  labour?: Map<string, LabourPool>;
}

/**
 * Load every job, in the order given, operation by operation on the stations
 * able to do it. The routing step's area type and station type pick the
 * candidates, the station's capacity says how many units its crew works at
 * once, and the calendar of the step gives the working hours. Operations
 * follow the routing sequence; steps of one parallel group start together.
 * Work in progress keeps its start and is extended by the time still to do.
 * A pinned operation stays where the planner put it.
 */
export function loadJobs<S extends EngineStation, O>(
  input: { now: number; stations: S[]; jobs: Array<Job<O>>; calOf: (op: JobOp, job: Job<O>) => WorkCalendar },
  opts: EngineOptions<S, O>,
  emit: (p: Placed<S, O>) => void,
): Map<string, Lane> {
  const { now, stations, jobs } = input;
  const lanes = new Map<string, Lane>(stations.map((s) => [s.id, { cap: Math.max(1, opts.capacity ? opts.capacity(s) : s.capacity), bookings: [] }]));
  for (const c of opts.closed ?? []) {
    const lane = lanes.get(c.stationId);
    if (!lane || c.to <= c.from) continue;
    for (let i = 0; i < lane.cap; i++) lane.bookings.push({ s: c.from, e: c.to });
  }
  const stationById = new Map(stations.map((s) => [s.id, s]));
  const candidates = (op: JobOp) => stations.filter((s) =>
    (op.areaId ? s.area.id === op.areaId : !op.areaType || s.area.type === op.areaType) && (!op.stationType || s.type === op.stationType));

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
  const people = new Map<string, LabourLane>([...(opts.labour ?? [])].filter(([, p]) => p.crews.some((c) => c.people > 0)).map(([k, pool]) => [k, { pool, bookings: [] }]));
  const crewOf = (op: JobOp) => (op.skill ? people.get(op.skill) : undefined);
  /** what held the last step placed back the last time it had to wait */
  let heldBy: 'station' | 'people' | null = null;
  const place = (lane: Lane, c: WorkCalendar, t: number, minutes: number, crew?: LabourLane) => {
    let start = c.next(t);
    heldBy = null;
    for (let guard = 0; guard < 600; guard++) {
      const segs = c.segments(start, minutes);
      let b = blocking(lane, segs);
      if (b != null) heldBy = 'station';
      else if (crew) { b = labourBlocking(crew, segs); if (b != null) heldBy = 'people'; }
      if (b == null) return segs;
      start = c.next(b);
    }
    return c.segments(start, minutes);
  };
  const book = (lane: { bookings: Array<{ s: number; e: number }> }, segs: Array<[number, number]>) => { for (const [s, e] of segs) lane.bookings.push({ s, e }); };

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
      const c = input.calOf(op, job);
      if (group && op.parallelGroup !== group.key) {
        ready = Math.max(ready, group.end);
        prevId = group.lastId ?? prevId;
        group = null;
      }
      if (op.parallelGroup && !group) group = { key: op.parallelGroup, ready, predId: prevId, end: ready, lastId: null };
      const opReady = group ? group.ready : ready;
      const id = op.id ?? `${job.key}:${op.opNo}`;
      const base = { job, op, id, predecessorId: group ? group.predId : prevId, predecessorType: (group ? 'SS' : 'FS') as 'FS' | 'SS' };

      if (op.status === 'COMPLETED' || op.status === 'SKIPPED') {
        const end = op.completedAt?.getTime() ?? null;
        let shown = false;
        if (op.status === 'COMPLETED' && end) {
          const start = op.startedAt?.getTime() ?? end - op.std * MIN;
          const st = (op.stationId && stationById.get(op.stationId)) || candidates(op)[0];
          if (st) {
            emit({ ...base, kind: 'done', station: st, start, end, ready: start, asked: start, free: start, minutes: op.actual ?? op.std, worked: op.actual ?? op.std, remaining: 0, pinned: false, conflict: false });
            shown = true;
          }
        }
        finish(shown ? id : null, end ?? opReady);
        continue;
      }

      const total = opts.minutes ? opts.minutes(op, job) : op.std;
      const notBefore = opts.notBefore?.(op, job) ?? 0;

      if (op.status === 'IN_PROGRESS' || op.status === 'PAUSED') {
        const st = (op.lane && stationById.get(op.lane)) || (op.stationId && stationById.get(op.stationId)) || (op.free ? undefined : candidates(op)[0]);
        const startedAt = op.startedAt?.getTime() ?? now;
        const worked = op.actual ?? c.between(startedAt, now);
        const remaining = Math.max(15, total - worked);
        const segs = c.resume(Math.max(now, startedAt, notBefore), remaining);
        if (st) book(lanes.get(st.id)!, segs);
        const crew = crewOf(op);
        if (crew) book(crew, segs);
        const end = segs.length ? segs[segs.length - 1][1] : now + remaining * MIN;
        if (st || op.free) emit({ ...base, kind: 'live', station: st ?? null, start: startedAt, end, ready: startedAt, asked: startedAt, free: startedAt, minutes: total, segs, worked, remaining, pinned: false, conflict: false });
        finish(st || op.free ? id : null, end);
        continue;
      }

      if (opts.skip?.(op, job)) { finish(null, opReady); continue; }

      // Not started: load it on the station that finishes it first.
      const pinned = !!op.pin?.pinned && !!op.pin.start;
      let want = pinned ? Math.max(now, op.pin!.start!.getTime()) : opReady;
      const lag = !pinned && opts.lag ? opts.lag(op, job) : 0;
      if (lag > 0) {
        // The hand-over takes working time. A night or a weekend takes a short one up: a step that
        // ends at the close of the day is followed at the opening of the next one.
        const short = lag <= (opts.shortLag ?? 0);
        const open = c.next(want);
        if (short && open > want) want = open;
        else {
          const handed = c.after(want, lag);
          want = short && c.dayIndex(handed) !== c.dayIndex(want) ? c.windows(c.dayIndex(handed))[0]?.[0] ?? handed : handed;
        }
      }
      if (notBefore > want) want = notBefore;
      const crew = crewOf(op);
      if (op.free && !op.lane) {
        const segs = crew ? place({ cap: Number.MAX_SAFE_INTEGER, bookings: [] }, c, want, total, crew) : c.segments(want, total);
        if (crew) book(crew, segs);
        const start = segs.length ? segs[0][0] : want;
        const end = segs.length ? segs[segs.length - 1][1] : want + total * MIN;
        const idle = crew ? c.segments(want, total) : segs;
        emit({ ...base, kind: 'planned', station: null, start, end, ready: opReady, asked: want, free: Math.min(start, idle.length ? idle[0][0] : start), minutes: total, segs, worked: 0, remaining: total, pinned: false, conflict: false, waitedForPeople: crew ? heldBy === 'people' : false });
        finish(id, end);
        continue;
      }
      const fixed = op.lane ? stationById.get(op.lane) : op.pin?.stationId ? stationById.get(op.pin.stationId) : undefined;
      const cands = fixed ? [fixed] : candidates(op);
      let best: { st: S; segs: Array<[number, number]>; people: boolean } | null = null;
      for (const st of cands) {
        const segs = place(lanes.get(st.id)!, c, want, total, crew);
        if (!segs.length) continue;
        if (!best || segs[segs.length - 1][1] < best.segs[best.segs.length - 1][1]) best = { st, segs, people: heldBy === 'people' };
      }
      if (!best) { finish(null, opReady); continue; }
      book(lanes.get(best.st.id)!, best.segs);
      if (crew) book(crew, best.segs);
      const start = best.segs[0][0];
      const end = best.segs[best.segs.length - 1][1];
      const idle = c.segments(want, total);
      emit({ ...base, kind: 'planned', station: best.st, start, end, ready: opReady, asked: want, free: Math.min(start, idle.length ? idle[0][0] : start), minutes: total, segs: best.segs, worked: 0, remaining: total, pinned, conflict: pinned && start < opReady, waitedForPeople: best.people });
      finish(id, end);
    }
  }
  return lanes;
}
