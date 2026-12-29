import { anyFails, backtest, FACTOR_MIN, LIFT_BOUNDS, type PastCheck, PRIOR, RiskModel } from './quality.risk';

/** A seeded generator: the same sequence on every run, with no pattern a model could learn. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A history with no randomness: joint BAD fails every third time, the others never; family X fails twice as often at the gate (40% against 20%). */
function history(): PastCheck[] {
  const out: PastCheck[] = [];
  let at = 0;
  for (let unit = 0; unit < 120; unit++) {
    for (const joint of ['J1', 'J2', 'J3', 'BAD']) out.push({ at: at++, kind: 'TORQUE', key: joint, factors: { family: 'A' }, failed: joint === 'BAD' && unit % 3 === 0 });
    const family = unit % 2 ? 'X' : 'A';
    out.push({ at: at++, kind: 'IQI', key: 'IQI', factors: { family }, failed: family === 'X' ? unit % 5 === 1 || unit % 5 === 3 : unit % 10 === 0 });
  }
  return out;
}

describe('RiskModel', () => {
  it('knows nothing before it has learned: every chance is zero', () => {
    const m = new RiskModel();
    expect(m.predict({ kind: 'TORQUE', key: 'J1', factors: {} }).p).toBe(0);
    expect(m.size).toBe(0);
  });

  it('gives the joint that fails a far higher chance than the joints that never do', () => {
    const m = new RiskModel();
    history().forEach((c) => m.learn(c));
    const bad = m.predict({ kind: 'TORQUE', key: 'BAD', factors: { family: 'A' } });
    const good = m.predict({ kind: 'TORQUE', key: 'J1', factors: { family: 'A' } });
    expect(bad.p).toBeGreaterThan(0.25);
    expect(bad.p).toBeLessThan(0.34); // 40 of 120, pulled a little towards the rate of torque as a whole
    expect(good.p).toBeLessThan(0.02);
    expect(bad.parts.find((p) => p.why === 'KEY')).toMatchObject({ value: 'BAD', checks: 120, failed: 40 });
  });

  it('pulls a rate with few checks towards the rate of its kind', () => {
    const m = new RiskModel();
    for (let i = 0; i < 200; i++) m.learn({ at: i, kind: 'WIRING', key: 'CONTROL', factors: {}, failed: i % 20 === 0 }); // 5%
    m.learn({ at: 300, kind: 'WIRING', key: 'NEW', factors: {}, failed: true }); // one check, one failure
    const p = m.predict({ kind: 'WIRING', key: 'NEW', factors: {} }).p;
    expect(p).toBeLessThan(0.15); // not 100%: one check does not make a prediction
    expect(p).toBeGreaterThan(0.05); // but more than a characteristic with a clean record
    // exactly (1 + PRIOR × rate of the kind) / (1 + PRIOR)
    const base = m.predict({ kind: 'WIRING', key: 'NEW', factors: {} }).parts[0].rate;
    expect(p).toBeCloseTo((1 + PRIOR * base) / (1 + PRIOR), 6);
  });

  it('a factor shifts the chance only with enough checks behind it, and within bounds', () => {
    const m = new RiskModel();
    history().forEach((c) => m.learn(c));
    const a = m.predict({ kind: 'IQI', key: 'IQI', factors: { family: 'A' } });
    const x = m.predict({ kind: 'IQI', key: 'IQI', factors: { family: 'X' } });
    expect(x.p).toBeGreaterThan(a.p);
    expect(x.parts.find((p) => p.why === 'family')!.lift!).toBeGreaterThan(1);
    // a family seen fewer than FACTOR_MIN times changes nothing
    const m2 = new RiskModel();
    history().forEach((c) => m2.learn(c));
    for (let i = 0; i < FACTOR_MIN - 1; i++) m2.learn({ at: 9000 + i, kind: 'IQI', key: 'IQI', factors: { family: 'RARE' }, failed: true });
    const rare = m2.predict({ kind: 'IQI', key: 'IQI', factors: { family: 'RARE' } });
    expect(rare.parts.some((p) => p.why === 'family')).toBe(false);
    // and a lift never goes beyond its bounds
    for (let i = 0; i < 50; i++) m2.learn({ at: 9500 + i, kind: 'IQI', key: 'IQI', factors: { family: 'RARE' }, failed: true });
    expect(m2.predict({ kind: 'IQI', key: 'IQI', factors: { family: 'RARE' } }).parts.find((p) => p.why === 'family')!.lift).toBeLessThanOrEqual(LIFT_BOUNDS[1]);
    for (let i = 0; i < 400; i++) m2.learn({ at: 9900 + i, kind: 'IQI', key: 'IQI', factors: { family: 'CLEAN' }, failed: false });
    expect(m2.predict({ kind: 'IQI', key: 'IQI', factors: { family: 'CLEAN' } }).parts.find((p) => p.why === 'family')!.lift).toBeGreaterThanOrEqual(LIFT_BOUNDS[0]);
  });

  it('a factor is measured against what was checked: a family that only has the difficult joint does not count twice', () => {
    const m = new RiskModel();
    // family HARD is the only one with joint BAD (fails one time in three); family EASY only has joint OK (never fails)
    for (let i = 0; i < 300; i++) {
      m.learn({ at: i * 2, kind: 'TORQUE', key: 'BAD', factors: { family: 'HARD' }, failed: i % 3 === 0 });
      m.learn({ at: i * 2 + 1, kind: 'TORQUE', key: 'OK', factors: { family: 'EASY' }, failed: false });
    }
    const hard = m.predict({ kind: 'TORQUE', key: 'BAD', factors: { family: 'HARD' } });
    const lift = hard.parts.find((p) => p.why === 'family')!.lift!;
    expect(lift).toBeGreaterThan(0.9);
    expect(lift).toBeLessThan(1.15); // the joint already explains the failures: the family adds almost nothing
    expect(hard.p).toBeGreaterThan(0.28);
    expect(hard.p).toBeLessThan(0.4); // near one in three, not one in three times the family's excess
  });

  it('a unit that already failed is not judged safer because the checks after a failure are the easy ones', () => {
    const m = new RiskModel();
    // on every unit joint A fails half the time and comes first; joints B..F follow and never fail
    for (let u = 0; u < 200; u++) {
      const bad = u % 2 === 0;
      m.learn({ at: u * 10, kind: 'TORQUE', key: 'A', factors: { earlier: 'NO' }, failed: bad });
      for (const [i, j] of ['B', 'C', 'D', 'E', 'F'].entries()) m.learn({ at: u * 10 + i + 1, kind: 'TORQUE', key: j, factors: { earlier: bad ? 'YES' : 'NO' }, failed: false });
    }
    const again = m.predict({ kind: 'TORQUE', key: 'A', factors: { earlier: 'YES' } });
    const fresh = m.predict({ kind: 'TORQUE', key: 'A', factors: { earlier: 'NO' } });
    // the record says nothing against a unit with an earlier failure, so its joint A stays near one in two
    expect(again.p).toBeGreaterThan(0.4);
    expect(Math.abs(again.p - fresh.p)).toBeLessThan(0.1);
  });

  it('never gives a certainty', () => {
    const m = new RiskModel();
    for (let i = 0; i < 500; i++) m.learn({ at: i, kind: 'FAT', key: 'FAT', factors: { family: 'A' }, failed: true });
    expect(m.predict({ kind: 'FAT', key: 'FAT', factors: { family: 'A' } }).p).toBeLessThanOrEqual(0.95);
  });

  it('lists the characteristics that fail most', () => {
    const m = new RiskModel();
    history().forEach((c) => m.learn(c));
    const w = m.worst('TORQUE');
    expect(w.map((x) => x.key)).toEqual(['BAD']);
    expect(w[0]).toMatchObject({ checks: 120, failed: 40 });
  });
});

describe('anyFails', () => {
  it('is the chance that at least one independent check fails', () => {
    expect(anyFails([])).toBe(0);
    expect(anyFails([0.5, 0.5])).toBeCloseTo(0.75, 9);
    expect(anyFails([0.1, 0, 0])).toBeCloseTo(0.1, 9);
  });
});

describe('backtest: the history replayed', () => {
  it('uses nothing of the future: the first scored check is predicted from the warm-up only', () => {
    const h = history();
    const { report } = backtest(h, 100);
    expect(report.warmUp).toBe(100);
    expect(report.checks).toBe(h.length - 100);
  });

  it('on a history with a pattern, ranks failures above passes and beats the plant average', () => {
    const { report, model } = backtest(history(), 100);
    expect(report.auc!).toBeGreaterThan(0.8);
    expect(report.topFifth!).toBeGreaterThan(45); // chance would be 20
    expect(report.skill!).toBeGreaterThan(0);
    expect(report.brier!).toBeLessThan(report.brierBase!);
    expect(model.size).toBe(history().length);
  });

  it('on a history with no pattern, does not pretend: the score stays near a coin', () => {
    // one check in four fails, whatever it is
    const rnd = seeded(7);
    const flat: PastCheck[] = Array.from({ length: 2000 }, (_, i) => ({ at: i, kind: 'WIRING', key: `C${i % 7}`, factors: { family: `F${i % 3}` }, failed: rnd() < 0.25 }));
    const { report } = backtest(flat, 200);
    expect(report.auc!).toBeGreaterThan(0.42);
    expect(report.auc!).toBeLessThan(0.58);
    expect(report.topFifth!).toBeLessThan(30);
    expect(Math.abs(report.skill!)).toBeLessThan(0.03);
  });

  it('says nothing when there is nothing to score, or when no check failed', () => {
    expect(backtest([], 10).report).toMatchObject({ checks: 0, auc: null, skill: null });
    const clean: PastCheck[] = Array.from({ length: 300 }, (_, i) => ({ at: i, kind: 'TORQUE', key: 'J', factors: {}, failed: false }));
    expect(backtest(clean, 100).report).toMatchObject({ failures: 0, auc: null, topFifth: null });
  });

  it('is the same on every run and does not depend on the order it is given', () => {
    const h = history();
    const a = backtest(h, 100).report;
    const b = backtest([...h].reverse(), 100).report;
    expect(b).toEqual(a);
  });
});
