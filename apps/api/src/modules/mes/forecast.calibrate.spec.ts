import { calibrate } from './forecast.service';
import { DAY, MIN, WorkCalendar } from './schedule.engine';

/**
 * calibrate() reads the plant's own records into the times and rates the
 * forecast runs on. These tests feed it made-up records with a known answer.
 * Plant: Riyadh, Sunday-Thursday, 07:00-16:00 local (04:00-13:00Z), break at noon.
 */
const cal = WorkCalendar.parse('Asia/Riyadh', 'SUN,MON,TUE,WED,THU', '07:00', '16:00', 60);
const SINCE = new Date('2026-01-01T00:00:00Z');
const AS_OF = Date.parse('2026-12-18T00:00:00Z');

type Rows = Parameters<typeof calibrate>[0];
type OpRow = Rows['ops'][number];
const empty = (): Rows => ({ since: SINCE, ops: [], skipped: [], holds: [], downs: [], copper: [], shipped: [] });

/** The first `n` working days before AS_OF, oldest first, as plant-local day numbers. */
function workingDays(n: number): number[] {
  const out: number[] = [];
  for (let d = cal.dayIndex(AS_OF) - 1; out.length < n; d--) if (cal.windows(d).length) out.unshift(d);
  return out;
}

/**
 * One unit worked on one day: three routing steps of 60 standard minutes,
 * each taking `factor` times standard, with `gap` working minutes of
 * hand-over between them. Starts at 07:00 local.
 */
function unit(id: string, day: number, factor: number, gap = 30, startOffsetMin = 0): OpRow[] {
  const ops: OpRow[] = [];
  let t = cal.windows(day)[0][0] + startOffsetMin * MIN;
  for (const opNo of [10, 20, 30]) {
    const actual = 60 * factor;
    const start = t, end = start + actual * MIN;
    ops.push({
      panelId: id, opNo, routingOperationId: `r${opNo}`, name: `Step ${opNo}`, clientStep: null,
      stdMinutes: 60, actualMinutes: actual, startedAt: new Date(start), completedAt: new Date(end),
      routingOperation: { parallelGroup: null },
    });
    t = end + gap * MIN;
  }
  return ops;
}

describe('calibrate', () => {
  it('falls back to neutral values when there are no records', () => {
    const h = calibrate(empty(), cal, AS_OF);
    expect(h.operations).toBe(0);
    expect(h.plant).toEqual({ n: 0, factor: 1, sigma: 0.15, lag: 0, gaps: [] });
    expect(h.steps.size).toBe(0);
    expect(h.unitSigma).toBe(0);
    expect(h.holdRate).toBe(0);
    expect(h.holdHours).toEqual([]);
    expect(h.shipHours).toBe(9);
    expect(h.pattern).toMatchObject({ n: 0, whole: false, runOn: 0, throughBreak: false });
    expect(h.days).toBe(Math.round((AS_OF - +SINCE) / DAY));
  });

  it('learns that steps take longer than standard, shrunk towards standard while records are few', () => {
    const rows = empty();
    const days = workingDays(20);
    days.forEach((d, i) => rows.ops.push(...unit(`u${i}`, d, 1.5)));
    const h = calibrate(rows, cal, AS_OF);
    const n = 60;
    expect(h.operations).toBe(n);
    // the plant factor is the median log ratio, pulled towards 1 as if 20 records said "on standard"
    expect(h.plant.factor).toBeCloseTo(Math.exp((n * Math.log(1.5)) / (n + 20)), 6);
    // each step is pulled towards the plant factor as if 4 records said so
    const r10 = h.steps.get('r10')!;
    expect(r10.n).toBe(20);
    expect(r10.factor).toBeCloseTo(Math.exp((20 * Math.log(1.5) + 4 * Math.log(h.plant.factor)) / 24), 6);
    expect(r10.factor).toBeGreaterThan(h.plant.factor);
    expect(r10.factor).toBeLessThan(1.5);
    expect(r10.name).toBe('Step 10');
    // every step took the same: the spread is the floor
    expect(r10.sigma).toBe(0.03);
    expect(h.plant.sigma).toBe(0.03);
  });

  it('reads the hand-over time between steps', () => {
    const rows = empty();
    workingDays(10).forEach((d, i) => rows.ops.push(...unit(`u${i}`, d, 1, 30)));
    const h = calibrate(rows, cal, AS_OF);
    expect(h.plant.gaps).toHaveLength(20);
    expect(h.plant.lag).toBeCloseTo(30, 6);
    expect(h.steps.get('r20')!.lag).toBeCloseTo(30, 6);
    expect(h.steps.get('r10')!.lag).toBeCloseTo(30, 6); // too few of its own: the plant's
  });

  it('reads nothing recorded after the as-of instant', () => {
    const rows = empty();
    const days = workingDays(10);
    days.forEach((d, i) => rows.ops.push(...unit(`u${i}`, d, 1.2)));
    const cut = cal.windows(days[5])[0][0] - 1; // before the sixth unit started
    const h = calibrate(rows, cal, cut);
    expect(h.operations).toBe(15);
  });

  it('leaves out actual times that cannot be right', () => {
    const rows = empty();
    const days = workingDays(4);
    rows.ops.push(...unit('ok', days[0], 1));
    rows.ops.push(...unit('typo-high', days[1], 6));
    rows.ops.push(...unit('typo-low', days[2], 0.1));
    rows.ops.push(...unit('no-std', days[3], 1).map((o) => ({ ...o, stdMinutes: null })));
    expect(calibrate(rows, cal, AS_OF).operations).toBe(3);
  });

  it('learns how often a step is skipped, once a later step shows it', () => {
    const rows = empty();
    const days = workingDays(10);
    days.forEach((d, i) => {
      const ops = unit(`u${i}`, d, 1);
      // step 20 is skipped on the first four units
      if (i < 4) { rows.ops.push(ops[0], ops[2]); rows.skipped.push({ panelId: `u${i}`, opNo: 20, routingOperationId: 'r20' }); }
      else rows.ops.push(...ops);
    });
    // a unit where step 20 was skipped but nothing after it is done yet: not counted
    rows.ops.push(unit('open', workingDays(11)[0], 1)[0]);
    rows.skipped.push({ panelId: 'open', opNo: 20, routingOperationId: 'r20' });
    const h = calibrate(rows, cal, AS_OF);
    expect(h.steps.get('r20')!.skip).toBeCloseTo(4 / 10, 6);
    expect(h.steps.get('r10')!.skip).toBe(0);
  });

  it('does not read the working day from units booked outside working hours', () => {
    const rows = empty();
    const days = workingDays(6);
    days.slice(0, 5).forEach((d, i) => rows.ops.push(...unit(`u${i}`, d, 1)));
    // 18:00 UTC is 21:00 in Riyadh: after the shift
    rows.ops.push(...unit('night', days[5], 1, 30, 14 * 60));
    const h = calibrate(rows, cal, AS_OF);
    expect([...h.offCalendar]).toEqual(['night']);
    // its times still count
    expect(h.operations).toBe(18);
  });

  it('sees that steps are finished on the day they start', () => {
    const rows = empty();
    workingDays(20).forEach((d, i) => rows.ops.push(...unit(`u${i}`, d, 1)));
    const h = calibrate(rows, cal, AS_OF);
    expect(h.pattern.n).toBe(60);
    expect(h.pattern.carried).toBe(0);
    expect(h.pattern.whole).toBe(true);
  });

  it('sees that steps run on past the close of the shift', () => {
    const rows = empty();
    // three steps of an hour back to back from 14:00 local: the last starts at the close and runs an hour past it
    workingDays(20).forEach((d, i) => rows.ops.push(...unit(`u${i}`, d, 1, 0, 7 * 60)));
    const h = calibrate(rows, cal, AS_OF);
    expect(h.offCalendar.size).toBe(0);
    expect(h.pattern.ranOn).toBe(20);
    expect(h.pattern.runOn).toBe(60);
  });

  it('reads holds, machine stops and the stay before shipping', () => {
    const rows = empty();
    const days = workingDays(60);
    days.forEach((d, i) => rows.ops.push(...unit(`u${i}`, d, 1)));
    const h0 = cal.windows(days[0])[0][0];
    // a hold of 2 working hours, one of 5, and one still open
    rows.holds.push({ createdAt: new Date(h0), releasedAt: new Date(h0 + 2 * 60 * MIN) });
    rows.holds.push({ createdAt: new Date(h0), releasedAt: new Date(h0 + 5 * 60 * MIN + 60 * MIN) }); // over the break
    rows.holds.push({ createdAt: new Date(h0), releasedAt: null });
    rows.downs.push({ kind: 'BREAKDOWN', startAt: new Date(h0), endAt: new Date(h0 + 30 * MIN) });
    rows.downs.push({ kind: 'BREAKDOWN', startAt: new Date(h0), endAt: new Date(h0 + 90 * MIN) });
    rows.downs.push({ kind: 'BREAKDOWN', startAt: new Date(h0), endAt: new Date(h0 + 50 * MIN) });
    rows.downs.push({ kind: 'SETUP', startAt: new Date(h0), endAt: null });
    // three units ship the next working morning at 09:00 local: the rest of the day plus 2 hours
    for (const i of [0, 1, 2]) {
      const last = rows.ops.filter((o) => o.panelId === `u${i}`).reduce((a, o) => Math.max(a, +o.completedAt!), 0);
      rows.shipped.push({ id: `u${i}`, shippedAt: new Date(cal.windows(days[i + 1])[0][0] + 2 * 60 * MIN) });
      expect(last).toBeGreaterThan(0);
    }
    const h = calibrate(rows, cal, AS_OF);
    expect(h.holdHours).toEqual([2, 5]);
    expect(h.holdRate).toBeCloseTo(3 / 180, 6);
    expect(h.downMinutes.get('BREAKDOWN')).toBe(50);
    expect(h.downMinutes.has('SETUP')).toBe(false);
    // each unit ends 10:30 local (3 x 60 + 2 x 30 min after 07:00, less the break) ... then 2 h the next day
    const firstLast = rows.ops.filter((o) => o.panelId === 'u0').reduce((a, o) => Math.max(a, +o.completedAt!), 0);
    const expected = cal.hours(firstLast, cal.windows(days[1])[0][0] + 2 * 60 * MIN);
    expect(h.shipHours).toBeCloseTo(expected, 6);
  });

  it('caps the hold rate at one in twenty', () => {
    const rows = empty();
    const days = workingDays(20);
    days.forEach((d, i) => rows.ops.push(...unit(`u${i}`, d, 1)));
    for (let i = 0; i < 30; i++) rows.holds.push({ createdAt: new Date(cal.windows(days[0])[0][0]), releasedAt: null });
    expect(calibrate(rows, cal, AS_OF).holdRate).toBe(0.05);
  });

  it('learns copper machine times by kind of work', () => {
    const rows = empty();
    const t = new Date(AS_OF - DAY);
    for (let i = 0; i < 6; i++) rows.copper.push({ type: 'CUT', stdMinutes: 10, actualMinutes: 20, completedAt: t });
    rows.copper.push({ type: 'BEND', stdMinutes: 10, actualMinutes: 10, completedAt: new Date(AS_OF + DAY) }); // after as-of
    const h = calibrate(rows, cal, AS_OF);
    expect(h.copper.get('CUT')!.n).toBe(6);
    expect(h.copper.get('CUT')!.factor).toBeCloseTo(Math.exp((6 * Math.log(2)) / 10), 6);
    expect(h.copper.has('BEND')).toBe(false);
  });
});
