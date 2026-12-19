import { MINUTE, addTotals, clip, computeOee, earnedIn, intersect, merge, minutesOf, oeeStatus, overlapMin, subtract, windowsOf } from './oee.calc';
import { WorkCalendar } from './schedule.engine';

/**
 * OEE as the client wrote it (Availability × Performance × Quality) on made-up
 * minutes with a known answer, and the interval arithmetic the planned time is
 * built from.
 */
const H = 60 * MINUTE;
const t0 = Date.parse('2026-12-13T04:00:00Z'); // Sunday 07:00 in Riyadh

describe('intervals', () => {
  it('merges, intersects and subtracts', () => {
    expect(merge([[5, 8], [1, 3], [2, 4], [8, 9]])).toEqual([[1, 4], [5, 9]]);
    expect(intersect([[0, 10], [20, 30]], [[5, 25]])).toEqual([[5, 10], [20, 25]]);
    expect(subtract([[0, 10]], [[2, 3], [5, 7]])).toEqual([[0, 2], [3, 5], [7, 10]]);
    expect(clip([[0, 10]], 4, 6)).toEqual([[4, 6]]);
    expect(minutesOf([[0, 2 * MINUTE]])).toBe(2);
    expect(overlapMin([0, 10 * MINUTE], [[2 * MINUTE, 4 * MINUTE], [8 * MINUTE, 20 * MINUTE]])).toBe(4);
  });

  it('reads the working windows of a plant calendar: 9 net hours a day, nothing on Friday', () => {
    const cal = WorkCalendar.parse('Asia/Riyadh', 'SUN,MON,TUE,WED,THU', '07:00', '17:00', 60);
    expect(minutesOf(windowsOf(cal, t0, t0 + 24 * H))).toBe(540);
    const friday = Date.parse('2026-12-18T00:00:00Z');
    expect(minutesOf(windowsOf(cal, friday, friday + 20 * H))).toBe(0);
  });
});

describe('computeOee', () => {
  it('is A × P × Q and equals fully productive ÷ planned', () => {
    // 480 planned, 400 worked, 360 standard minutes earned, 342 of them right first time
    const r = computeOee({ planned: 480, operating: 400, earned: 360, good: 342 });
    expect(r.availability).toBeCloseTo(83.3, 1);
    expect(r.performance).toBe(90);
    expect(r.quality).toBe(95);
    expect(r.oee).toBeCloseTo(71.3, 1);
    expect(r.time.productive).toBeCloseTo(342, 0);
    expect((r.time.productive / r.time.planned) * 100).toBeCloseTo(r.oee!, 0);
    expect(r.time.availabilityLoss + r.time.operating).toBeCloseTo(r.time.planned, 5);
  });

  it('caps performance at 100% and keeps the raw figure', () => {
    const r = computeOee({ planned: 100, operating: 50, earned: 60, good: 60 });
    expect(r.performance).toBe(100);
    expect(r.performanceRaw).toBe(120);
    expect(r.oee).toBe(50);
  });

  it('is null when nothing was planned or nothing was recorded, and 0 when the crew only waited', () => {
    expect(computeOee({ planned: 0, operating: 0, earned: 0, good: 0 }).oee).toBeNull();
    expect(computeOee({ planned: 540, operating: 0, earned: 0, good: 0 }).oee).toBeNull();
    const waited = computeOee({ planned: 540, operating: 0, earned: 0, good: 0, losses: [{ key: 'w', label: 'Waiting for material', minutes: 60, kind: 'waiting' }] });
    expect(waited.oee).toBe(0);
    expect(waited.availability).toBe(0);
    expect(waited.performance).toBeNull();
  });

  it('explains lost availability by cause and puts what nobody recorded last', () => {
    const r = computeOee({
      planned: 540, operating: 400, earned: 400, good: 400,
      losses: [{ key: 'w', label: 'Waiting for material', minutes: 60, kind: 'waiting' }, { key: 'idle', label: 'Not booked', minutes: 0, kind: 'idle' }],
    });
    expect(r.losses.map((l) => [l.key, l.minutes])).toEqual([['w', 60], ['idle', 80]]);
  });

  it('adds totals of machines or days', () => {
    const sum = addTotals([
      { planned: 100, operating: 80, earned: 70, good: 70, losses: [{ key: 'b', label: 'Breakdown', minutes: 20, kind: 'stop' }] },
      { planned: 100, operating: 60, earned: 60, good: 54, losses: [{ key: 'b', label: 'Breakdown', minutes: 10, kind: 'stop' }] },
    ]);
    expect(sum.planned).toBe(200);
    expect(sum.losses).toEqual([{ key: 'b', label: 'Breakdown', minutes: 30, kind: 'stop' }]);
    expect(computeOee(sum).oee).toBeCloseTo(62, 0);
  });
});

describe('earnedIn', () => {
  it('shares a finished step over the days it was worked', () => {
    // 600 standard minutes, 300 of 750 booked minutes fell in this window
    expect(earnedIn({ std: 600, done: true, labourAll: 750, labourBefore: 0, labourIn: 300 })).toBe(240);
  });
  it('lets a step in work earn up to what is left of its standard time', () => {
    expect(earnedIn({ std: 120, done: false, labourAll: 0, labourBefore: 0, labourIn: 90 })).toBe(90);
    expect(earnedIn({ std: 120, done: false, labourAll: 0, labourBefore: 90, labourIn: 90 })).toBe(30);
    expect(earnedIn({ std: 120, done: false, labourAll: 0, labourBefore: 200, labourIn: 60 })).toBe(0);
  });
});

describe('oeeStatus', () => {
  it('judges against the target and says when there is none', () => {
    expect(oeeStatus(72, 70)).toBe('ON_TARGET');
    expect(oeeStatus(65, 70)).toBe('NEAR');
    expect(oeeStatus(40, 70)).toBe('OFF_TARGET');
    expect(oeeStatus(40, null)).toBe('NO_TARGET');
    expect(oeeStatus(null, 70)).toBe('NO_DATA');
  });
});
