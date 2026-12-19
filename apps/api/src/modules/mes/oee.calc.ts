/**
 * OEE as the client wrote it in "WESCOSA KPIs and data sources" (MECH-OEE,
 * ELEC-OEE, CU-OEE), which is the ISO 22400 definition:
 *
 *   Availability = Operating Time ÷ Planned Production Time
 *   Performance  = Ideal Cycle Time × Total Count ÷ Operating Time
 *   Quality      = Good Count ÷ Total Count
 *   OEE          = Availability × Performance × Quality × 100
 *
 * Pure arithmetic over minutes and counts: no database and no clock, so the
 * same numbers come out of the KPI board, the cockpit, the twin and the
 * reports. A figure that was not measured is null, never 0: a crew nobody
 * planned has no availability, and saying 0% would claim it was asked to work
 * and did not.
 *
 * The time model reads top to bottom, each level the one above it less a loss:
 *   Planned production time  − availability losses (stops, waiting, idle)
 *   = Operating time         − performance losses (slower than the standard)
 *   = Net operating time     − quality losses (work that failed first time)
 *   = Fully productive time,  and OEE = fully productive ÷ planned.
 */

export type Iv = [number, number];
export const MINUTE = 60_000;

// ───────────────────────────────────────────────────────────── intervals (ms)

/** Sorted, non-overlapping copy of a list of intervals; empty ones dropped. */
export function merge(ivs: Iv[]): Iv[] {
  const s = ivs.filter(([a, b]) => b > a).map(([a, b]) => [a, b] as Iv).sort((x, y) => x[0] - y[0]);
  const out: Iv[] = [];
  for (const w of s) {
    const last = out[out.length - 1];
    if (last && w[0] <= last[1]) last[1] = Math.max(last[1], w[1]);
    else out.push(w);
  }
  return out;
}

/** Intersection of two merged lists. */
export function intersect(a: Iv[], b: Iv[]): Iv[] {
  const out: Iv[] = [];
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    const s = Math.max(a[i][0], b[j][0]);
    const e = Math.min(a[i][1], b[j][1]);
    if (e > s) out.push([s, e]);
    if (a[i][1] < b[j][1]) i++; else j++;
  }
  return out;
}

/** `a` less everything in `b` (both merged). */
export function subtract(a: Iv[], b: Iv[]): Iv[] {
  const out: Iv[] = [];
  for (const [s0, e0] of a) {
    let s = s0;
    for (const [bs, be] of b) {
      if (be <= s) continue;
      if (bs >= e0) break;
      if (bs > s) out.push([s, bs]);
      s = Math.max(s, be);
      if (s >= e0) break;
    }
    if (s < e0) out.push([s, e0]);
  }
  return out;
}

export const clip = (ivs: Iv[], from: number, to: number): Iv[] => intersect(ivs, [[from, to]]);

/** Total length in minutes. */
export const minutesOf = (ivs: Iv[]) => ivs.reduce((n, [a, b]) => n + (b - a), 0) / MINUTE;

/** Minutes of one segment that fall inside a merged list. */
export function overlapMin(seg: Iv, ivs: Iv[]): number {
  if (seg[1] <= seg[0]) return 0;
  let n = 0;
  for (const [a, b] of ivs) {
    if (b <= seg[0]) continue;
    if (a >= seg[1]) break;
    n += Math.min(b, seg[1]) - Math.max(a, seg[0]);
  }
  return n / MINUTE;
}

/** Working windows of a calendar between two instants. */
export function windowsOf(cal: { dayIndex(t: number): number; windows(day: number): Array<[number, number]> }, from: number, to: number): Iv[] {
  if (to <= from) return [];
  const out: Iv[] = [];
  for (let d = cal.dayIndex(from) - 1; d <= cal.dayIndex(to); d++) out.push(...cal.windows(d));
  return clip(merge(out), from, to);
}

// ───────────────────────────────────────────────────────────── the model

/** One cause of lost availability, in minutes. */
export interface Loss { key: string; label: string; labelAr?: string | null; minutes: number; kind: 'stop' | 'waiting' | 'idle' }

export interface OeeTotals {
  /** Planned production time: shift hours (and planned overtime) of the crew or machine, less planned stops. */
  planned: number;
  /** Operating time: minutes actually worked or run inside the planned time. */
  operating: number;
  /** Ideal cycle time × total count, in minutes: the standard time of the work done. */
  earned: number;
  /** The same for the work that passed first time. */
  good: number;
  /** Planned stops taken out of the shift before planned production time (planned maintenance). */
  plannedStops?: number;
  /** Where the lost availability went; what is not explained is "idle or not recorded". */
  losses?: Loss[];
  /** Pieces or steps, as the client counts them. */
  count?: { total: number; good: number; unit: 'steps' | 'pieces' };
}

export interface OeeResult {
  availability: number | null;
  performance: number | null;
  /** Performance before it is capped at 100%: above 100 means the standard time is too long. */
  performanceRaw: number | null;
  quality: number | null;
  oee: number | null;
  /** The time model, in minutes. */
  time: { plannedStops: number; planned: number; availabilityLoss: number; operating: number; performanceLoss: number; net: number; qualityLoss: number; productive: number };
  losses: Loss[];
  count: { total: number; good: number; unit: 'steps' | 'pieces' } | null;
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const pct = (n: number, d: number) => (d > 0 ? (n / d) * 100 : null);

/**
 * The three factors and the time model from summed minutes.
 *
 * Nothing planned → nothing to measure (all null). Planned but nothing worked
 * and nothing recorded → null too: the plant has not started recording yet.
 * Worked nothing while stops or waiting were recorded → 0%, which is true.
 */
export function computeOee(t: OeeTotals): OeeResult {
  const planned = Math.max(0, t.planned);
  const operating = Math.max(0, Math.min(t.operating, planned));
  const earned = Math.max(0, t.earned);
  const good = Math.max(0, Math.min(t.good, earned));
  const recorded = (t.losses ?? []).filter((l) => l.kind !== 'idle').reduce((n, l) => n + l.minutes, 0);

  const nothing = planned <= 0 || (operating <= 0 && earned <= 0 && recorded <= 0);
  const A = nothing ? null : pct(operating, planned);
  const Praw = nothing || operating <= 0 ? null : pct(earned, operating);
  const P = Praw == null ? null : Math.min(100, Praw);
  const Q = nothing || earned <= 0 ? null : pct(good, earned);
  const oee = A == null ? null : A === 0 || P === 0 ? 0 : P == null || Q == null ? null : (A / 100) * (P / 100) * (Q / 100) * 100;

  // the losses are drawn from the factors, so the bars always reconcile with the percentages
  const net = P == null ? 0 : operating * (P / 100);
  const productive = Q == null ? 0 : net * (Q / 100);
  const availabilityLoss = Math.max(0, planned - operating);

  // causes of lost availability: what was recorded, then what nobody explained
  const named = (t.losses ?? []).filter((l) => l.kind !== 'idle' && l.minutes > 0);
  const namedSum = named.reduce((n, l) => n + l.minutes, 0);
  const scale = namedSum > availabilityLoss && namedSum > 0 ? availabilityLoss / namedSum : 1;
  const losses: Loss[] = named.map((l) => ({ ...l, minutes: r1(l.minutes * scale) })).sort((a, b) => b.minutes - a.minutes);
  const unexplained = availabilityLoss - namedSum * scale;
  const idle = (t.losses ?? []).find((l) => l.kind === 'idle');
  if (unexplained > 0.5) losses.push({ key: idle?.key ?? 'idle', label: idle?.label ?? 'Idle or not recorded', labelAr: idle?.labelAr ?? null, minutes: r1(unexplained), kind: 'idle' });

  return {
    availability: A == null ? null : r1(A),
    performance: P == null ? null : r1(P),
    performanceRaw: Praw == null ? null : r1(Praw),
    quality: Q == null ? null : r1(Q),
    oee: oee == null ? null : r1(oee),
    time: {
      plannedStops: r1(t.plannedStops ?? 0), planned: r1(planned), availabilityLoss: r1(availabilityLoss), operating: r1(operating),
      performanceLoss: r1(Math.max(0, operating - net)), net: r1(net), qualityLoss: r1(Math.max(0, net - productive)), productive: r1(productive),
    },
    losses,
    count: t.count ? { total: r1(t.count.total), good: r1(t.count.good), unit: t.count.unit } : null,
  };
}

/** Sum of several totals (the machines of a shop, the days of a week). */
export function addTotals(list: OeeTotals[]): OeeTotals {
  const losses = new Map<string, Loss>();
  for (const t of list) for (const l of t.losses ?? []) {
    const c = losses.get(l.key);
    if (c) c.minutes += l.minutes; else losses.set(l.key, { ...l });
  }
  const counted = list.filter((t) => t.count);
  return {
    planned: list.reduce((n, t) => n + t.planned, 0),
    operating: list.reduce((n, t) => n + t.operating, 0),
    earned: list.reduce((n, t) => n + t.earned, 0),
    good: list.reduce((n, t) => n + t.good, 0),
    plannedStops: list.reduce((n, t) => n + (t.plannedStops ?? 0), 0),
    losses: [...losses.values()],
    count: counted.length ? { total: counted.reduce((n, t) => n + t.count!.total, 0), good: counted.reduce((n, t) => n + t.count!.good, 0), unit: counted[0].count!.unit } : undefined,
  };
}

/**
 * Standard minutes a step earns in a window, from the labour booked on it.
 *
 * A finished step shares its standard time across the windows its labour fell
 * in, in proportion. A step still in work earns the minutes worked on it, up
 * to what is left of its standard time, so a step that overruns stops earning
 * once its standard time is spent.
 */
export function earnedIn(step: { std: number; done: boolean; labourAll: number; labourBefore: number; labourIn: number }): number {
  if (!(step.std > 0) || step.labourIn <= 0) return 0;
  if (step.done) return step.labourAll > 0 ? step.std * Math.min(1, step.labourIn / step.labourAll) : 0;
  return Math.min(step.labourIn, Math.max(0, step.std - step.labourBefore));
}

/** How a figure stands against its target: higher is better for OEE and its factors. */
export function oeeStatus(value: number | null, target: number | null): 'ON_TARGET' | 'NEAR' | 'OFF_TARGET' | 'NO_TARGET' | 'NO_DATA' {
  if (value == null) return 'NO_DATA';
  if (target == null) return 'NO_TARGET';
  return value >= target ? 'ON_TARGET' : value >= target - 10 ? 'NEAR' : 'OFF_TARGET';
}
