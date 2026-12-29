import { capability, controlChart, dayIn, dpmo, histogram, normInv, pareto, rolledYield, sigmaLevel, vitalFew, weekStart, yieldPct } from './quality.stats';

/** A repeatable spread of readings around a centre: no randomness in a test. */
const spread = (n: number, centre: number, half: number) => Array.from({ length: n }, (_, i) => centre + half * Math.sin(i * 1.7) * (0.4 + 0.6 * ((i * 7) % 10) / 10));

describe('capability (Cp, Cpk)', () => {
  it('is the textbook formula on a known set', () => {
    // 1..5 repeated: mean 3, sample sd about 1.4434 on 30 readings
    const v = Array.from({ length: 30 }, (_, i) => (i % 5) + 1);
    const c = capability(v, 0, 6);
    const sd = Math.sqrt(v.reduce((a, x) => a + (x - 3) ** 2, 0) / 29);
    expect(c.n).toBe(30);
    expect(c.mean).toBe(3);
    expect(c.cp).toBeCloseTo(6 / (6 * sd), 2);
    expect(c.cpk).toBeCloseTo(3 / (3 * sd), 2);
    expect(c.outside).toBe(0);
  });

  it('a process off centre has a Cpk below its Cp', () => {
    const c = capability(spread(60, 4, 2), -10, 10);
    expect(c.cp!).toBeGreaterThan(c.cpk!);
  });

  it('judges capable from 1.33, marginal from 1.00, not capable below', () => {
    expect(capability(spread(60, 0, 2), -10, 10).verdict).toBe('CAPABLE');
    expect(capability(spread(60, 0, 9.5), -10, 10).verdict).not.toBe('CAPABLE');
    expect(capability(spread(60, 8, 6), -10, 10).verdict).toBe('NOT_CAPABLE');
  });

  it('does not judge a process on a handful of readings, or on readings that never vary', () => {
    expect(capability([1, 2, 3], 0, 6)).toMatchObject({ n: 3, cp: null, cpk: null, verdict: null });
    expect(capability(Array(40).fill(5), 0, 10)).toMatchObject({ cp: null, cpk: null, verdict: null });
    expect(capability([], 0, 1)).toMatchObject({ n: 0, verdict: null });
  });

  it('counts the readings outside the limits', () => {
    expect(capability([...Array(28).fill(0), 12, -11], -10, 10).outside).toBe(2);
  });
});

describe('DPMO and the sigma level', () => {
  it('defects per million opportunities', () => {
    expect(dpmo(5, 1000)).toBe(5000);
    expect(dpmo(0, 1000)).toBe(0);
    expect(dpmo(3, 0)).toBeNull();
  });

  it('reads the customary table: 6.0 at 3.4, 5.0 at 233, 4.0 at 6,210, 3.0 at 66,807', () => {
    expect(sigmaLevel(3.4)).toBe(6);
    expect(sigmaLevel(233)).toBeCloseTo(5, 1);
    expect(sigmaLevel(6210)).toBeCloseTo(4, 1);
    expect(sigmaLevel(66807)).toBeCloseTo(3, 1);
    expect(sigmaLevel(308538)).toBeCloseTo(2, 1);
  });

  it('never claims more than six, and says nothing when nothing was checked', () => {
    expect(sigmaLevel(0)).toBe(6);
    expect(sigmaLevel(null)).toBeNull();
    expect(sigmaLevel(999_999)).toBe(0);
  });

  it('the inverse normal is right at the usual points', () => {
    expect(normInv(0.5)).toBeCloseTo(0, 6);
    expect(normInv(0.975)).toBeCloseTo(1.959964, 5);
    expect(normInv(0.001)).toBeCloseTo(-3.090232, 5);
  });
});

describe('Pareto', () => {
  const rows = [{ item: 'a', count: 5 }, { item: 'b', count: 50 }, { item: 'c', count: 0 }, { item: 'd', count: 30 }, { item: 'e', count: 15 }];

  it('orders largest first with the running share, and leaves out what has no count', () => {
    const p = pareto(rows);
    expect(p.map((r) => r.item)).toEqual(['b', 'd', 'e', 'a']);
    expect(p.map((r) => r.share)).toEqual([50, 30, 15, 5]);
    expect(p.map((r) => r.cumulative)).toEqual([50, 80, 95, 100]);
  });

  it('the vital few are the causes that reach 80%', () => {
    expect(vitalFew(pareto(rows))).toBe(2);
    expect(vitalFew(pareto([{ item: 'x', count: 3 }]))).toBe(1);
  });

  it('folds the tail into one last row', () => {
    const p = pareto(rows, 2, 'other');
    expect(p.map((r) => [r.item, r.count])).toEqual([['b', 50], ['d', 30], ['other', 20]]);
    expect(p[2].cumulative).toBe(100);
  });

  it('is empty when nothing was counted', () => {
    expect(pareto([{ item: 'a', count: 0 }])).toEqual([]);
  });
});

describe('individuals chart', () => {
  it('sets the limits from the moving range and flags a reading outside them', () => {
    const v = [...spread(40, 0, 1), 9];
    const c = controlChart(v)!;
    expect(c.ucl).toBeGreaterThan(c.centre);
    expect(c.lcl).toBeLessThan(c.centre);
    expect(c.beyond).toContain(40);
  });

  it('flags a run of eight on one side of the centre', () => {
    const v = [...Array.from({ length: 30 }, (_, i) => (i % 2 ? 1 : -1)), ...Array(10).fill(0.6)];
    const c = controlChart(v)!;
    // the run starts at the last +1 of the alternating part (index 29), so its eighth reading is index 36
    expect(c.runs[0]).toBe(36);
    expect(c.runs).toEqual([36, 37, 38, 39]);
  });

  it('needs enough readings', () => {
    expect(controlChart([1, 2, 3])).toBeNull();
  });
});

describe('small helpers', () => {
  it('histogram puts every reading in a band, the outliers in the end bands', () => {
    const h = histogram([-12, -9, 0, 0.1, 9.9, 15], -10, 10, 4);
    expect(h.map((b) => b.count)).toEqual([2, 0, 2, 2]);
    expect(h[0]).toMatchObject({ from: -10, to: -5 });
  });

  it('yield and rolled yield', () => {
    expect(yieldPct(19, 20)).toBe(95);
    expect(yieldPct(0, 0)).toBeNull();
    expect(rolledYield([90, 90, null])).toBe(81);
    expect(rolledYield([null, null])).toBeNull();
  });

  it('the plant week starts on Sunday', () => {
    expect(weekStart('2026-12-29')).toBe('2026-12-27'); // a Tuesday
    expect(weekStart('2026-12-27')).toBe('2026-12-27');
    expect(weekStart('2027-01-02')).toBe('2026-12-27'); // a Saturday
  });

  it('the day of an instant is read in the plant time zone', () => {
    expect(dayIn(new Date('2026-12-28T22:30:00Z'), 'Asia/Riyadh')).toBe('2026-12-29');
    expect(dayIn(new Date('2026-12-28T20:30:00Z'), 'Asia/Riyadh')).toBe('2026-12-28');
  });
});
