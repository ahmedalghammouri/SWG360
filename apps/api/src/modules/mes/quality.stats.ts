/**
 * The arithmetic of the quality analysis, kept apart from the database so it
 * can be checked on its own: process capability (Cp, Cpk), defects per million
 * opportunities and the sigma level, the Pareto order, the limits of an
 * individuals chart and the rolled yield of a chain of checks.
 *
 * Nothing here is an estimate of ours: each function is the textbook formula,
 * and the screen shows the formula beside the figure.
 */

export const round = (v: number, digits = 1) => {
  const f = 10 ** digits;
  return Math.round((v + Number.EPSILON) * f) / f;
};

export interface Capability {
  /** Readings counted. */
  n: number;
  mean: number;
  /** Sample standard deviation (n - 1). */
  sd: number;
  /** Width of the tolerance against the spread of the process: (USL - LSL) / 6 sd. */
  cp: number | null;
  /** The same, from the nearer limit: min(USL - mean, mean - LSL) / 3 sd. */
  cpk: number | null;
  /** Readings outside the limits. */
  outside: number;
  /** CAPABLE from 1.33, MARGINAL from 1.00, NOT_CAPABLE below; null when it cannot be judged. */
  verdict: 'CAPABLE' | 'MARGINAL' | 'NOT_CAPABLE' | null;
}

/** Fewer readings than this say nothing about a process. */
export const MIN_READINGS = 25;

export function capability(values: number[], lsl: number, usl: number): Capability {
  const n = values.length;
  if (!n) return { n: 0, mean: 0, sd: 0, cp: null, cpk: null, outside: 0, verdict: null };
  const mean = values.reduce((a, v) => a + v, 0) / n;
  const sd = n > 1 ? Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / (n - 1)) : 0;
  const outside = values.filter((v) => v < lsl || v > usl).length;
  if (n < MIN_READINGS || sd === 0) return { n, mean: round(mean, 2), sd: round(sd, 2), cp: null, cpk: null, outside, verdict: null };
  const cp = (usl - lsl) / (6 * sd);
  const cpk = Math.min(usl - mean, mean - lsl) / (3 * sd);
  return { n, mean: round(mean, 2), sd: round(sd, 2), cp: round(cp, 2), cpk: round(cpk, 2), outside, verdict: cpk >= 1.33 ? 'CAPABLE' : cpk >= 1 ? 'MARGINAL' : 'NOT_CAPABLE' };
}

/** Defects per million opportunities. */
export const dpmo = (defects: number, opportunities: number) => (opportunities > 0 ? Math.round((defects / opportunities) * 1_000_000) : null);

/**
 * Inverse of the standard normal distribution (Acklam's rational
 * approximation, relative error below 1.2e-9): the z with P(Z <= z) = p.
 */
export function normInv(p: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - lo) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/**
 * Sigma level of a defect rate, with the customary 1.5 sigma shift between the
 * short and the long term (3.4 DPMO reads 6.0, 66,807 reads 3.0). No defect at
 * all is shown as 6.0: a higher figure would claim more than the count shows.
 */
export function sigmaLevel(defectsPerMillion: number | null): number | null {
  if (defectsPerMillion == null) return null;
  if (defectsPerMillion <= 3.4) return 6;
  if (defectsPerMillion >= 933_193) return 0;
  return round(normInv(1 - defectsPerMillion / 1_000_000) + 1.5, 2);
}

export interface ParetoRow<T> { item: T; count: number; share: number; cumulative: number }

/**
 * Largest first, each with its share and the running share. Rows with nothing
 * counted are left out; `top` folds what is beyond it into one last row.
 */
export function pareto<T>(rows: Array<{ item: T; count: number }>, top?: number, other?: T): Array<ParetoRow<T>> {
  let sorted = rows.filter((r) => r.count > 0).sort((a, b) => b.count - a.count);
  const total = sorted.reduce((a, r) => a + r.count, 0);
  if (!total) return [];
  if (top && other !== undefined && sorted.length > top) {
    const rest = sorted.slice(top).reduce((a, r) => a + r.count, 0);
    sorted = [...sorted.slice(0, top), { item: other, count: rest }];
  }
  let run = 0;
  return sorted.map((r) => {
    run += r.count;
    return { item: r.item, count: r.count, share: round((r.count / total) * 100), cumulative: round((run / total) * 100) };
  });
}

/** How many of the leading causes make up `share` percent of the whole (the "vital few"). */
export const vitalFew = (rows: Array<ParetoRow<unknown>>, share = 80) => {
  const i = rows.findIndex((r) => r.cumulative >= share);
  return i < 0 ? rows.length : i + 1;
};

export interface ControlChart {
  centre: number;
  /** Upper and lower control limit: centre ± 2.66 × the average moving range (individuals chart). */
  ucl: number;
  lcl: number;
  /** Index of each reading outside the limits. */
  beyond: number[];
  /** Index of each reading that ends a run of eight on one side of the centre. */
  runs: number[];
}

/**
 * Individuals chart (I-MR). The limits come from the readings themselves, not
 * from the tolerance: a reading may be inside tolerance and still say the
 * process has moved.
 */
export function controlChart(values: number[]): ControlChart | null {
  const n = values.length;
  if (n < MIN_READINGS) return null;
  const centre = values.reduce((a, v) => a + v, 0) / n;
  let mr = 0;
  for (let i = 1; i < n; i++) mr += Math.abs(values[i] - values[i - 1]);
  const spread = 2.66 * (mr / (n - 1));
  const ucl = centre + spread;
  const lcl = centre - spread;
  const beyond: number[] = [];
  const runs: number[] = [];
  let side = 0;
  let len = 0;
  values.forEach((v, i) => {
    if (v > ucl || v < lcl) beyond.push(i);
    const s = v > centre ? 1 : v < centre ? -1 : 0;
    if (s !== 0 && s === side) len++;
    else { side = s; len = s === 0 ? 0 : 1; }
    if (len >= 8) runs.push(i);
  });
  return { centre: round(centre, 2), ucl: round(ucl, 2), lcl: round(lcl, 2), beyond, runs };
}

/** Counts per equal band between `lo` and `hi`; readings outside fall in the first or last band. */
export function histogram(values: number[], lo: number, hi: number, bins: number): Array<{ from: number; to: number; count: number }> {
  const width = (hi - lo) / bins;
  const out = Array.from({ length: bins }, (_, i) => ({ from: round(lo + i * width, 2), to: round(lo + (i + 1) * width, 2), count: 0 }));
  for (const v of values) out[Math.max(0, Math.min(bins - 1, Math.floor((v - lo) / width)))].count++;
  return out;
}

/** First-pass yield in percent; null when nothing was checked. */
export const yieldPct = (passed: number, total: number) => (total > 0 ? round((passed / total) * 100) : null);

/**
 * Rolled throughput yield: the share of units that go through every stage
 * right the first time, the product of the stage yields. Stages with nothing
 * checked are left out.
 */
export function rolledYield(stages: Array<number | null>): number | null {
  const known = stages.filter((s): s is number => s != null);
  if (!known.length) return null;
  return round(known.reduce((a, s) => a * (s / 100), 1) * 100);
}

/** Start of the plant's week (Sunday) that holds a calendar day given as yyyy-mm-dd. */
export function weekStart(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}

/** The calendar day of an instant in a time zone, as yyyy-mm-dd. */
export function dayIn(at: Date, timeZone: string): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at);
  const get = (t: string) => p.find((x) => x.type === t)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
