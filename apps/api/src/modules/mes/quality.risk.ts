/**
 * Predictive quality (EL-26, UC-096): how likely is a check to fail, learned
 * from the checks the plant has already done.
 *
 * The model is deliberately a simple one that can be read and explained on the
 * shop floor. It keeps counts: how often a characteristic (a joint, a kind of
 * circuit, a gate) failed the first time, and how much more or less often
 * checks fail for a product family or on a unit that already had a failure
 * than the record of what was checked predicted. A rate with few checks
 * behind it is pulled towards the rate of its kind (shrinkage), so one bad
 * day does not make a prediction.
 *
 * Its accuracy is not asserted, it is measured: `backtest` replays the history
 * in the order it happened, predicts every check from what was known before it
 * and compares with what really happened.
 */
import { round } from './quality.stats';

export type RiskKind = 'COPPER' | 'TORQUE' | 'WIRING' | 'IQI' | 'TEST' | 'FAT';

/** One check as the model sees it. */
export interface RiskCheck {
  kind: RiskKind;
  /** What was checked: the joint, the kind of circuit; for a gate of a whole unit, the kind itself. */
  key: string;
  /** What may shift the rate: the product family, whether the unit already had a failure. */
  factors: Record<string, string | null | undefined>;
}
export interface PastCheck extends RiskCheck { at: number; failed: boolean }

export interface RiskPart {
  /** KIND: the rate of the kind of check; KEY: of the characteristic; anything else: a factor. */
  why: string;
  value: string;
  checks: number;
  failed: number;
  /** First-time failure rate, 0..1: smoothed for the kind and the characteristic, as recorded for a factor. */
  rate: number;
  /** For a factor: failures its checks were expected to have from what was checked alone. */
  expected?: number;
  /** For a factor: how many times more often its checks failed than expected. */
  lift?: number;
}
export interface Prediction { p: number; parts: RiskPart[] }

interface Tally { n: number; f: number }
/** A factor also keeps what its checks were made on, so that the failures expected of them can be counted. */
interface FactorTally extends Tally { keys: Map<string, number> }

/** How many checks a rate is worth before it is believed over the rate of its kind. */
export const PRIOR = 20;
/** A factor shifts the rate only with this many checks behind it, and never beyond these bounds. */
export const FACTOR_MIN = 20;
export const LIFT_BOUNDS: [number, number] = [0.5, 3];
/** How many failures a factor is worth before its shift is believed over "no shift". */
export const LIFT_PRIOR = 5;

export class RiskModel {
  private all: Tally = { n: 0, f: 0 };
  private kinds = new Map<string, Tally>();
  private keys = new Map<string, Tally>();
  private factors = new Map<string, FactorTally>();

  get size() { return this.all.n; }

  learn(c: PastCheck) {
    const add = (m: Map<string, Tally>, k: string) => {
      const t = m.get(k) ?? { n: 0, f: 0 };
      t.n++;
      if (c.failed) t.f++;
      m.set(k, t);
    };
    for (const [name, value] of Object.entries(c.factors)) {
      if (value == null) continue;
      const id = `${c.kind}|${name}|${value}`;
      const t = this.factors.get(id) ?? { n: 0, f: 0, keys: new Map<string, number>() };
      t.n++;
      if (c.failed) t.f++;
      t.keys.set(c.key, (t.keys.get(c.key) ?? 0) + 1);
      this.factors.set(id, t);
    }
    this.all.n++;
    if (c.failed) this.all.f++;
    add(this.kinds, c.kind);
    add(this.keys, `${c.kind}|${c.key}`);
  }

  /** The rate of a kind of check, pulled towards the rate of all checks while it has little behind it. */
  private kindRate(kind: string) {
    const overall = this.all.n ? this.all.f / this.all.n : 0;
    const t = this.kinds.get(kind) ?? { n: 0, f: 0 };
    return (t.f + PRIOR * overall) / (t.n + PRIOR);
  }

  /** The rate of a characteristic, pulled towards the rate of its kind while it has little behind it. */
  private keyRate(kind: string, key: string) {
    const t = this.keys.get(`${kind}|${key}`) ?? { n: 0, f: 0 };
    return (t.f + PRIOR * this.kindRate(kind)) / (t.n + PRIOR);
  }

  /** Failures the checks of a factor would have had if each had failed at the recorded rate of its own characteristic. */
  private expected(kind: string, t: FactorTally) {
    let e = 0;
    for (const [key, n] of t.keys) {
      const k = this.keys.get(`${kind}|${key}`);
      if (k?.n) e += n * (k.f / k.n);
    }
    return e;
  }

  /**
   * The chance that this check fails the first time.
   *
   * It starts from the record of the characteristic. A factor then shifts it
   * by how many times more often the checks that carried it failed than the
   * records of their own characteristics predicted (observed over expected,
   * the standardised ratio): measured that way, a family that simply has the
   * difficult joints does not count twice, and a unit that already failed is
   * not judged safer because the checks that follow a failure are easy ones.
   */
  predict(c: RiskCheck): Prediction {
    const base = this.kindRate(c.kind);
    const kindTally = this.kinds.get(c.kind) ?? { n: 0, f: 0 };
    const key = this.keys.get(`${c.kind}|${c.key}`) ?? { n: 0, f: 0 };
    const keyRate = this.keyRate(c.kind, c.key);
    const parts: RiskPart[] = [
      { why: 'KIND', value: c.kind, checks: kindTally.n, failed: kindTally.f, rate: base },
      { why: 'KEY', value: c.key, checks: key.n, failed: key.f, rate: keyRate },
    ];
    let p = keyRate;
    for (const [name, value] of Object.entries(c.factors)) {
      if (value == null) continue;
      const t = this.factors.get(`${c.kind}|${name}|${value}`);
      if (!t || t.n < FACTOR_MIN) continue;
      const e = this.expected(c.kind, t);
      const lift = Math.max(LIFT_BOUNDS[0], Math.min(LIFT_BOUNDS[1], (t.f + LIFT_PRIOR) / (e + LIFT_PRIOR)));
      p *= lift;
      parts.push({ why: name, value, checks: t.n, failed: t.f, rate: t.f / t.n, expected: round(e, 1), lift: round(lift, 2) });
    }
    return { p: Math.max(0, Math.min(0.95, p)), parts };
  }

  /** The characteristics that fail most, with enough checks behind them to say so. */
  worst(kind: RiskKind, min = FACTOR_MIN, top = 8) {
    const base = this.kindRate(kind);
    const out: Array<{ key: string; checks: number; failed: number; rate: number }> = [];
    for (const [k, t] of this.keys) {
      const [kd, ...rest] = k.split('|');
      if (kd !== kind || t.n < min || !t.f) continue;
      out.push({ key: rest.join('|'), checks: t.n, failed: t.f, rate: (t.f + PRIOR * base) / (t.n + PRIOR) });
    }
    return out.sort((a, b) => b.rate - a.rate).slice(0, top);
  }
}

/** The chance that at least one of several independent checks fails. */
export const anyFails = (ps: number[]) => 1 - ps.reduce((a, p) => a * (1 - p), 1);

export interface Backtest {
  /** Checks scored (after the warm-up) and how many of them failed. */
  checks: number;
  failures: number;
  /** Chance that a check that failed was given a higher risk than one that passed (0.5 is a coin). */
  auc: number | null;
  /** Share of all failures that sat in the fifth of the checks the model called riskiest (20% is chance). */
  topFifth: number | null;
  /** Mean squared error of the predicted chance, and of always predicting the plant's average so far. */
  brier: number | null;
  brierBase: number | null;
  /** 1 - brier / brierBase: above zero the model says more than the plant average does. */
  skill: number | null;
  /** Checks used to learn before the scoring starts. */
  warmUp: number;
}

/**
 * Replay of the history: each check is predicted from the checks before it,
 * then learned. Nothing of the future is used, so the score is the one the
 * model would have had on the day.
 */
export function backtest(history: PastCheck[], warmUp = 200): { report: Backtest; model: RiskModel } {
  const sorted = [...history].sort((a, b) => a.at - b.at);
  const model = new RiskModel();
  const scored: Array<{ p: number; base: number; failed: boolean }> = [];
  let seen = 0;
  let failedSoFar = 0;
  for (const c of sorted) {
    if (seen >= warmUp) scored.push({ p: model.predict(c).p, base: seen ? failedSoFar / seen : 0, failed: c.failed });
    model.learn(c);
    seen++;
    if (c.failed) failedSoFar++;
  }
  const n = scored.length;
  const failures = scored.filter((s) => s.failed).length;
  if (!n || !failures || failures === n) return { report: { checks: n, failures, auc: null, topFifth: null, brier: null, brierBase: null, skill: null, warmUp }, model };

  // AUC from the ranks (ties share their rank).
  const ranked = scored.map((s, i) => ({ ...s, i })).sort((a, b) => a.p - b.p);
  let rankSum = 0;
  for (let i = 0; i < ranked.length;) {
    let j = i;
    while (j + 1 < ranked.length && ranked[j + 1].p === ranked[i].p) j++;
    const rank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) if (ranked[k].failed) rankSum += rank;
    i = j + 1;
  }
  const auc = (rankSum - (failures * (failures + 1)) / 2) / (failures * (n - failures));

  const top = [...scored].sort((a, b) => b.p - a.p).slice(0, Math.max(1, Math.round(n / 5)));
  const brier = scored.reduce((a, s) => a + (s.p - (s.failed ? 1 : 0)) ** 2, 0) / n;
  const brierBase = scored.reduce((a, s) => a + (s.base - (s.failed ? 1 : 0)) ** 2, 0) / n;
  return {
    report: {
      checks: n, failures, auc: round(auc, 3), topFifth: round((top.filter((s) => s.failed).length / failures) * 100),
      brier: round(brier, 4), brierBase: round(brierBase, 4), skill: brierBase > 0 ? round(1 - brier / brierBase, 3) : null, warmUp,
    },
    model,
  };
}
