import { DAY, distance, movedBetween, optimiseSequence, scoreOf, weightOf, type SeqOrder } from './schedule.optimise';

const T0 = Date.parse('2026-12-27T04:00:00Z');
const day = (n: number) => T0 + n * DAY;

/**
 * One station, one order after the other: an order finishes when the work
 * before it and its own are done. Enough to tell a good sequence from a bad
 * one, with the answer known by hand.
 */
const oneStation = (work: Record<string, number>) => (seq: string[]) => {
  const finish = new Map<string, number>();
  let t = T0;
  for (const id of seq) { t += work[id] * DAY; finish.set(id, t); }
  return finish;
};
const order = (id: string, dueDay: number | null, priority = 3, remaining = 480): SeqOrder => ({ id, due: dueDay == null ? null : day(dueDay), priority, remaining });

describe('scoreOf', () => {
  it('counts late orders, their days late and the weight of their priority', () => {
    const orders = [order('A', 2, 1), order('B', 5, 3), order('C', null)];
    const s = scoreOf(orders, new Map([['A', day(4)], ['B', day(4.5)], ['C', day(9)]]));
    expect(s.lateOrders).toBe(1);
    expect(s.lateDays).toBe(2);
    expect(s.weighted).toBe(weightOf(1) * 3); // two days late plus one for being late at all
    expect(s.atRisk).toBe(1); // B has half a day of margin
    expect(s.minSlackDays).toBe(-2);
    expect(s.lastFinish).toBe(day(9));
  });
  it('is nothing late for an empty plan', () => {
    expect(scoreOf([], new Map())).toEqual({ lateOrders: 0, lateDays: 0, weighted: 0, atRisk: 0, minSlackDays: null, lastFinish: null });
  });
});

describe('distance and movedBetween', () => {
  it('counts pairs the other way round', () => {
    expect(distance(['a', 'b', 'c'], ['a', 'b', 'c'])).toBe(0);
    expect(distance(['c', 'b', 'a'], ['a', 'b', 'c'])).toBe(3);
    expect(distance(['b', 'a', 'c'], ['a', 'b', 'c'])).toBe(1);
  });
  it('counts the fewest orders to move', () => {
    expect(movedBetween(['a', 'b', 'c', 'd'], ['a', 'b', 'c', 'd'])).toBe(0);
    expect(movedBetween(['d', 'a', 'b', 'c'], ['a', 'b', 'c', 'd'])).toBe(1);
    expect(movedBetween(['b', 'a', 'd', 'c'], ['a', 'b', 'c', 'd'])).toBe(2);
  });
});

describe('optimiseSequence', () => {
  it('proposes nothing when every order is on time with margin', () => {
    const orders = [order('A', 10), order('B', 12), order('C', 14)];
    const r = optimiseSequence(orders, ['A', 'B', 'C'], oneStation({ A: 1, B: 1, C: 1 }), { now: T0 });
    expect(r.improved).toBe(false);
    expect(r.sequence).toEqual(['A', 'B', 'C']);
    expect(r.moved).toBe(0);
    expect(r.after).toEqual(r.before);
  });

  it('moves a late order ahead of orders that can wait', () => {
    // C is due on day 2 but stands last: three days of work before it.
    const orders = [order('A', 10), order('B', 12), order('C', 2)];
    const r = optimiseSequence(orders, ['A', 'B', 'C'], oneStation({ A: 1.5, B: 1.5, C: 1 }), { now: T0 });
    expect(r.before.lateOrders).toBe(1);
    expect(r.improved).toBe(true);
    expect(r.sequence[0]).toBe('C');
    expect(r.after.lateOrders).toBe(0);
    expect(r.finishAfter.get('C')).toBe(day(1));
  });

  it('keeps the current sequence when no other one is better', () => {
    // Whatever goes first, the other is late by the same amount: the plan stays as it is.
    const orders = [order('A', 1), order('B', 1)];
    const r = optimiseSequence(orders, ['A', 'B'], oneStation({ A: 1, B: 1 }), { now: T0 });
    expect(r.improved).toBe(false);
    expect(r.sequence).toEqual(['A', 'B']);
  });

  it('lets the more urgent order be the one on time when only one can be', () => {
    const orders = [order('LOW', 1, 3), order('HIGH', 1, 1)];
    const r = optimiseSequence(orders, ['LOW', 'HIGH'], oneStation({ LOW: 1, HIGH: 1 }), { now: T0 });
    expect(r.improved).toBe(true);
    expect(r.sequence).toEqual(['HIGH', 'LOW']);
    expect(r.after.lateOrders).toBe(1);
  });

  it('changes as little as it can: an on-time plan that only needs one order moved moves one', () => {
    const orders = [order('A', 3), order('B', 6), order('C', 9), order('D', 12), order('E', 2.5)];
    const r = optimiseSequence(orders, ['A', 'B', 'C', 'D', 'E'], oneStation({ A: 1, B: 1, C: 1, D: 1, E: 1 }), { now: T0 });
    expect(r.improved).toBe(true);
    expect(r.after.lateOrders).toBe(0);
    expect(r.moved).toBe(1);
  });

  it('gives the same answer every time and says which rules it measured', () => {
    const orders = [order('A', 4), order('B', 2), order('C', 3), order('D', 1)];
    const work = { A: 1, B: 1, C: 1, D: 1 };
    const one = optimiseSequence(orders, ['A', 'B', 'C', 'D'], oneStation(work), { now: T0 });
    const two = optimiseSequence(orders, ['A', 'B', 'C', 'D'], oneStation(work), { now: T0 });
    expect(two.sequence).toEqual(one.sequence);
    expect(one.sequence).toEqual(['D', 'B', 'C', 'A']);
    expect(one.rules.map((x) => x.code)).toEqual(['CURRENT', 'EDD', 'PRIORITY_EDD', 'SLACK', 'CRITICAL_RATIO', 'PLAN_SLACK']);
    expect(one.rules.filter((x) => x.chosen)).toHaveLength(1);
    expect(one.evaluated).toBeGreaterThan(1);
  });

  it('stops when its allowance is spent and still never proposes a worse plan', () => {
    const orders = Array.from({ length: 12 }, (_, i) => order(`O${i}`, 12 - i));
    const work = Object.fromEntries(orders.map((o) => [o.id, 1]));
    const r = optimiseSequence(orders, orders.map((o) => o.id), oneStation(work), { now: T0, maxEvaluations: 3 });
    expect(r.evaluated).toBeLessThanOrEqual(8);
    expect(r.after.weighted).toBeLessThanOrEqual(r.before.weighted);
  });

  it('adds an order the current sequence does not name at the end', () => {
    const orders = [order('A', 5), order('B', 6)];
    const r = optimiseSequence(orders, ['A'], oneStation({ A: 1, B: 1 }), { now: T0 });
    expect(r.sequence).toEqual(['A', 'B']);
  });
});
