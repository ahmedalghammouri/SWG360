/**
 * Auto-schedule: look for a better loading sequence of the open work orders.
 *
 * The schedule loads the orders one after the other on the stations, so the
 * only thing left to decide is who goes first when two orders want the same
 * station. This module tries other sequences and measures each one with the
 * real engine (the caller's `evaluate` loads the plant in that sequence and
 * says when every order finishes): nothing is estimated, the gain shown is
 * the gain the plan will have.
 *
 * What is tried, in this order and always the same way (no random numbers, so
 * the same plant gives the same answer):
 *   1. the well-known dispatching rules, each as a whole sequence: earliest
 *      due date, priority then due date, least slack, critical ratio, and the
 *      slack the current plan leaves;
 *   2. from the current sequence and from the best rule, a local search: an
 *      order that is late or about to be is moved ahead step by step, and a
 *      move is kept only when the plan gets better.
 *
 * Better means, in this order: fewer weighted late days (a late order costs
 * its days late plus one, times the weight of its priority), then fewer
 * orders with less than a day of margin, then the fewest changes of place.
 * A sequence that makes nothing better is never proposed.
 */

export const DAY = 86_400_000;

export interface SeqOrder {
  id: string;
  /** 1 is the most urgent */
  priority: number;
  /** the date the order is measured against (FAT date, else planned end) */
  due: number | null;
  /** standard minutes still to do */
  remaining: number;
}

export interface SeqScore {
  lateOrders: number;
  /** days late, added over the late orders */
  lateDays: number;
  /** what the search minimises first */
  weighted: number;
  /** orders on time with less than a day of margin */
  atRisk: number;
  minSlackDays: number | null;
  lastFinish: number | null;
}

export interface SeqResult {
  /** the best sequence found (the current one when nothing is better) */
  sequence: string[];
  improved: boolean;
  before: SeqScore;
  after: SeqScore;
  finishBefore: Map<string, number>;
  finishAfter: Map<string, number>;
  /** every whole-sequence rule that was measured, with its result */
  rules: Array<{ code: RuleCode; score: SeqScore; chosen: boolean }>;
  /** which start the best sequence grew from */
  from: RuleCode;
  evaluated: number;
  /** orders that change place against the current sequence */
  moved: number;
  /** the search stopped because it ran out of its allowance, not because nothing was left to try */
  cutShort: boolean;
}

export type RuleCode = 'CURRENT' | 'EDD' | 'PRIORITY_EDD' | 'SLACK' | 'CRITICAL_RATIO' | 'PLAN_SLACK';

/** What a late day of an order of this priority weighs. */
export const weightOf = (priority: number) => (priority <= 1 ? 3 : priority === 2 ? 2 : 1);

const AT_RISK_DAYS = 1;

export function scoreOf(orders: SeqOrder[], finish: Map<string, number>): SeqScore {
  let lateOrders = 0, lateDays = 0, weighted = 0, atRisk = 0;
  let minSlack: number | null = null, last: number | null = null;
  for (const o of orders) {
    const f = finish.get(o.id);
    if (f == null) continue;
    if (last == null || f > last) last = f;
    if (o.due == null) continue;
    const slack = (o.due - f) / DAY;
    if (minSlack == null || slack < minSlack) minSlack = slack;
    if (slack < 0) { lateOrders++; lateDays += -slack; weighted += weightOf(o.priority) * (1 - slack); }
    else if (slack < AT_RISK_DAYS) atRisk++;
  }
  const r = (n: number) => Math.round(n * 1000) / 1000;
  return { lateOrders, lateDays: r(lateDays), weighted: r(weighted), atRisk, minSlackDays: minSlack == null ? null : r(minSlack), lastFinish: last };
}

/** Pairs of orders that stand the other way round in the two sequences. */
export function distance(a: string[], b: string[]): number {
  const pos = new Map(b.map((id, i) => [id, i]));
  const p = a.map((id) => pos.get(id) ?? -1).filter((i) => i >= 0);
  let n = 0;
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) if (p[i] > p[j]) n++;
  return n;
}

/** Orders that are not where the current sequence has them, counted as the fewest moves that turn one into the other. */
export function movedBetween(a: string[], b: string[]): number {
  const pos = new Map(b.map((id, i) => [id, i]));
  const p = a.map((id) => pos.get(id) ?? -1).filter((i) => i >= 0);
  // longest increasing run: the orders that keep their place relative to each other
  const tails: number[] = [];
  for (const x of p) {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (tails[mid] < x) lo = mid + 1; else hi = mid; }
    tails[lo] = x;
  }
  return p.length - tails.length;
}

const EPS = 1e-6;

/** Negative when `a` is the better plan. */
function compare(a: { score: SeqScore; dist: number }, b: { score: SeqScore; dist: number }): number {
  if (Math.abs(a.score.weighted - b.score.weighted) > EPS) return a.score.weighted - b.score.weighted;
  if (a.score.atRisk !== b.score.atRisk) return a.score.atRisk - b.score.atRisk;
  return a.dist - b.dist;
}

export interface OptimiseOptions {
  now: number;
  /** most sequences measured (each one is a full load of the plant) */
  maxEvaluations?: number;
  /** stop after this many milliseconds */
  maxMs?: number;
  clock?: () => number;
}

export function optimiseSequence(
  orders: SeqOrder[],
  current: string[],
  evaluate: (sequence: string[]) => Map<string, number>,
  opts: OptimiseOptions,
): SeqResult {
  const clock = opts.clock ?? Date.now;
  const started = clock();
  const maxEval = opts.maxEvaluations ?? 400;
  const maxMs = opts.maxMs ?? 6000;
  const byId = new Map(orders.map((o) => [o.id, o]));
  const base = current.filter((id) => byId.has(id));
  for (const o of orders) if (!base.includes(o.id)) base.push(o.id);
  const place = new Map(base.map((id, i) => [id, i]));

  let evaluated = 0;
  let cutShort = false;
  const seen = new Map<string, { score: SeqScore; finish: Map<string, number>; dist: number }>();
  const spent = () => evaluated >= maxEval || clock() - started > maxMs;
  const measure = (seq: string[]) => {
    const key = seq.join('|');
    const hit = seen.get(key);
    if (hit) return hit;
    evaluated++;
    const finish = evaluate(seq);
    const r = { score: scoreOf(orders, finish), finish, dist: distance(seq, base) };
    seen.set(key, r);
    return r;
  };

  const first = measure(base);
  const sorted = (key: (o: SeqOrder) => number) =>
    [...base].sort((x, y) => key(byId.get(x)!) - key(byId.get(y)!) || place.get(x)! - place.get(y)!);
  const due = (o: SeqOrder) => o.due ?? Number.MAX_SAFE_INTEGER;
  const work = (o: SeqOrder) => Math.max(o.remaining, 1) * 60_000;
  const planSlack = (o: SeqOrder) => (o.due == null || !first.finish.has(o.id) ? Number.MAX_SAFE_INTEGER : o.due - first.finish.get(o.id)!);
  const rules: Array<{ code: RuleCode; seq: string[] }> = [
    { code: 'CURRENT', seq: base },
    { code: 'EDD', seq: sorted(due) },
    { code: 'PRIORITY_EDD', seq: [...base].sort((x, y) => byId.get(x)!.priority - byId.get(y)!.priority || due(byId.get(x)!) - due(byId.get(y)!) || place.get(x)! - place.get(y)!) },
    { code: 'SLACK', seq: sorted((o) => (o.due == null ? Number.MAX_SAFE_INTEGER : o.due - opts.now - work(o))) },
    { code: 'CRITICAL_RATIO', seq: sorted((o) => (o.due == null ? Number.MAX_SAFE_INTEGER : (o.due - opts.now) / work(o))) },
    { code: 'PLAN_SLACK', seq: sorted(planSlack) },
  ];
  const measured = rules.map((r) => ({ ...r, ...measure(r.seq) }));

  // Local search: move the orders that hurt ahead, keep a move only when the plan gets better.
  const climb = (start: string[]) => {
    let seq = start;
    let best = measure(seq);
    for (let improved = true; improved && !spent();) {
      improved = false;
      const targets = seq
        .map((id) => ({ id, o: byId.get(id)!, f: best.finish.get(id) }))
        .filter((x) => x.o.due != null && x.f != null && (x.o.due - x.f) / DAY < AT_RISK_DAYS)
        .sort((x, y) => weightOf(y.o.priority) * (y.f! - y.o.due!) - weightOf(x.o.priority) * (x.f! - x.o.due!));
      search: for (const t of targets) {
        const i = seq.indexOf(t.id);
        const steps = [...new Set([1, 2, 3, 5, 8, 13, i])].filter((s) => s >= 1 && s <= i);
        for (const s of steps) {
          if (spent()) { cutShort = true; break search; }
          const cand = [...seq];
          cand.splice(i, 1);
          cand.splice(i - s, 0, t.id);
          const r = measure(cand);
          if (compare(r, best) < 0) { seq = cand; best = r; improved = true; break search; }
        }
      }
    }
    return { seq, ...best };
  };

  const bestRule = [...measured].sort((a, b) => compare(a, b))[0];
  const tries = [{ from: 'CURRENT' as RuleCode, ...climb(base) }];
  if (bestRule.code !== 'CURRENT' && compare(bestRule, first) < 0) tries.push({ from: bestRule.code, ...climb(bestRule.seq) });
  const best = [...tries].sort((a, b) => compare(a, b))[0];
  const improved = compare(best, { score: first.score, dist: 0 }) < 0 && (first.score.weighted - best.score.weighted > EPS || first.score.atRisk > best.score.atRisk);
  const chosen = improved ? best : { from: 'CURRENT' as RuleCode, seq: base, ...first };

  return {
    sequence: chosen.seq,
    improved,
    before: first.score,
    after: chosen.score,
    finishBefore: first.finish,
    finishAfter: chosen.finish,
    rules: measured.map((r) => ({ code: r.code, score: r.score, chosen: improved && r.code === chosen.from })),
    from: chosen.from,
    evaluated,
    moved: movedBetween(chosen.seq, base),
    cutShort,
  };
}
