import { shiftMoment } from './demo-cases';

/** The plant's clock is three hours ahead of UTC; its week runs Sunday to Thursday. */
const at = (iso: string) => Date.parse(iso);
const plant = (d: Date) => new Date(+d + 3 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ');

describe('shiftMoment: a moment of a working shift before now', () => {
  it('is today once that hour has passed on a working day', () => {
    // Tuesday 29 December 2026, 14:00 at the plant
    expect(plant(shiftMoment(at('2026-12-29T11:00:00Z'), 0, 9, 40))).toBe('2026-12-29 09:40');
  });

  it('is the working day before when that hour has not come yet', () => {
    expect(plant(shiftMoment(at('2026-12-29T05:00:00Z'), 0, 9, 40))).toBe('2026-12-28 09:40');
  });

  it('never lands on the weekend: Friday and Saturday are skipped', () => {
    // Sunday 27 December 2026, 08:00 at the plant: the hour has not come, and the two days before are the weekend
    expect(plant(shiftMoment(at('2026-12-27T05:00:00Z'), 0, 9, 40))).toBe('2026-12-24 09:40');
    // on a Saturday, "today" is the Thursday before
    expect(plant(shiftMoment(at('2026-12-26T12:00:00Z'), 0, 9, 40))).toBe('2026-12-24 09:40');
  });

  it('counts working days back, not calendar days', () => {
    // five working days before Tuesday 29 December is Tuesday 22 December
    expect(plant(shiftMoment(at('2026-12-29T11:00:00Z'), 5, 11, 5))).toBe('2026-12-22 11:05');
    expect(plant(shiftMoment(at('2026-12-29T11:00:00Z'), 2, 10, 20))).toBe('2026-12-27 10:20');
  });

  it('is always in the past', () => {
    for (let h = 0; h < 24 * 9; h += 5) {
      const now = at('2026-12-20T00:00:00Z') + h * 3_600_000;
      for (const days of [0, 1, 3, 6]) expect(+shiftMoment(now, days, 16, 0)).toBeLessThanOrEqual(now);
    }
  });
});
