import { DAY, MIN, WorkCalendar, loadJobs, type EngineStation, type Job, type JobOp, type Placed } from './schedule.engine';

/**
 * The plant used throughout: Riyadh (UTC+3, no daylight saving), Sunday to
 * Thursday, 07:00 to 16:00 with an hour's break at noon. On the UTC clock a
 * working day is 04:00-09:00 and 10:00-13:00.
 */
const TZ = 'Asia/Riyadh';
const plant = () => WorkCalendar.parse(TZ, 'SUN,MON,TUE,WED,THU', '07:00', '16:00', 60);
const at = (s: string) => Date.parse(s);
const iso = (t: number) => new Date(t).toISOString().replace('.000', '');
const segsIso = (segs: Array<[number, number]>) => segs.map(([s, e]) => [iso(s), iso(e)]);

/** Sunday 20 December 2026, as days since 1970-01-01. */
const SUN = 20807;

describe('WorkCalendar', () => {
  describe('parse', () => {
    it('reads work days, shift hours and the break', () => {
      const c = plant();
      expect([...c.workDays].sort()).toEqual([0, 1, 2, 3, 4]);
      expect(c.startMin).toBe(7 * 60);
      expect(c.endMin).toBe(16 * 60);
      expect(c.breakMin).toBe(60);
      expect(c.dayMinutes).toBe(8 * 60);
    });

    it('takes day names in any case and with other separators, and defaults to Sunday-Thursday', () => {
      expect([...WorkCalendar.parse(TZ, 'mon tue-Wednesday', '08:00', '17:00', 0).workDays].sort()).toEqual([1, 2, 3]);
      expect([...WorkCalendar.parse(TZ, null, '08:00', '17:00', 0).workDays].sort()).toEqual([0, 1, 2, 3, 4]);
      expect([...WorkCalendar.parse(TZ, 'XYZ,SAT', '08:00', '17:00', 0).workDays]).toEqual([6]);
    });

    it('treats an end at or before the start as the next day (a night shift)', () => {
      const c = WorkCalendar.parse(TZ, 'SUN', '22:00', '06:00', 0);
      expect(c.startMin).toBe(22 * 60);
      expect(c.endMin).toBe(30 * 60);
      expect(c.dayMinutes).toBe(8 * 60);
      expect(segsIso(c.windows(SUN))).toEqual([['2026-12-20T19:00:00Z', '2026-12-21T03:00:00Z']]);
    });

    it('does not count a break that falls outside the shift', () => {
      expect(WorkCalendar.parse(TZ, 'SUN', '13:00', '18:00', 30).dayMinutes).toBe(5 * 60);
    });
  });

  describe('time zone', () => {
    it('reads the plant clock whatever the server time zone is', () => {
      const c = plant();
      expect(c.offset(at('2026-12-20T04:00:00Z'))).toBe(3 * 60 * MIN);
      expect(c.dayIndex(at('2026-12-20T21:30:00Z'))).toBe(SUN + 1); // 00:30 Monday in Riyadh
      expect(c.minuteOfDay(at('2026-12-20T04:00:00Z'))).toBe(7 * 60);
    });

    it('follows daylight saving in a zone that has it', () => {
      const c = WorkCalendar.parse('Europe/Berlin', 'SUN,MON,TUE,WED,THU,FRI,SAT', '08:00', '16:00', 0);
      expect(c.offset(at('2026-01-15T12:00:00Z'))).toBe(60 * MIN);
      expect(c.offset(at('2026-07-15T12:00:00Z'))).toBe(120 * MIN);
      // 08:00 local on a summer day is 06:00Z, on a winter day 07:00Z
      const summer = Math.floor(at('2026-07-15T12:00:00Z') / DAY);
      const winter = Math.floor(at('2026-01-15T12:00:00Z') / DAY);
      expect(iso(c.windows(summer)[0][0])).toBe('2026-07-15T06:00:00Z');
      expect(iso(c.windows(winter)[0][0])).toBe('2026-01-15T07:00:00Z');
    });
  });

  describe('windows', () => {
    it('splits a working day at the midday break', () => {
      expect(segsIso(plant().windows(SUN))).toEqual([
        ['2026-12-20T04:00:00Z', '2026-12-20T09:00:00Z'],
        ['2026-12-20T10:00:00Z', '2026-12-20T13:00:00Z'],
      ]);
    });

    it('has no windows on a day off', () => {
      expect(plant().windows(SUN - 2)).toEqual([]); // Friday
      expect(plant().windows(SUN - 1)).toEqual([]); // Saturday
    });

    it('has one window when there is no break', () => {
      const c = WorkCalendar.parse(TZ, 'SUN', '07:00', '16:00', 0);
      expect(segsIso(c.windows(SUN))).toEqual([['2026-12-20T04:00:00Z', '2026-12-20T13:00:00Z']]);
    });
  });

  describe('next', () => {
    const c = plant();
    it('keeps an instant that is already in working time', () => {
      expect(iso(c.next(at('2026-12-20T05:30:00Z')))).toBe('2026-12-20T05:30:00Z');
    });
    it('moves an instant in the break to the end of the break', () => {
      expect(iso(c.next(at('2026-12-20T09:20:00Z')))).toBe('2026-12-20T10:00:00Z');
    });
    it('moves an instant after the shift to the next morning', () => {
      expect(iso(c.next(at('2026-12-20T14:00:00Z')))).toBe('2026-12-21T04:00:00Z');
    });
    it('moves an instant over the weekend to Sunday morning', () => {
      expect(iso(c.next(at('2026-12-18T08:00:00Z')))).toBe('2026-12-20T04:00:00Z'); // Friday
      expect(iso(c.next(at('2026-12-24T13:00:00Z')))).toBe('2026-12-27T04:00:00Z'); // Thursday at the close
    });
  });

  describe('segments (no working pattern)', () => {
    const c = plant();
    it('holds short work in one stretch', () => {
      expect(segsIso(c.segments(at('2026-12-20T04:00:00Z'), 120))).toEqual([['2026-12-20T04:00:00Z', '2026-12-20T06:00:00Z']]);
    });
    it('carries work over the break', () => {
      expect(segsIso(c.segments(at('2026-12-20T08:00:00Z'), 120))).toEqual([
        ['2026-12-20T08:00:00Z', '2026-12-20T09:00:00Z'],
        ['2026-12-20T10:00:00Z', '2026-12-20T11:00:00Z'],
      ]);
    });
    it('carries work over the night and the weekend', () => {
      expect(segsIso(c.segments(at('2026-12-24T12:00:00Z'), 120))).toEqual([
        ['2026-12-24T12:00:00Z', '2026-12-24T13:00:00Z'],
        ['2026-12-27T04:00:00Z', '2026-12-27T05:00:00Z'],
      ]);
    });
    it('loads at least one minute', () => {
      expect(segsIso(c.segments(at('2026-12-20T04:00:00Z'), 0))).toEqual([['2026-12-20T04:00:00Z', '2026-12-20T04:01:00Z']]);
    });
    it('holds exactly the minutes asked for in working time', () => {
      const segs = c.segments(at('2026-12-20T07:13:00Z'), 1234);
      const worked = segs.reduce((a, [s, e]) => a + (e - s), 0) / MIN;
      expect(worked).toBe(1234);
      expect(c.between(segs[0][0], segs[segs.length - 1][1])).toBe(1234);
    });
  });

  describe('between, hours, after and before', () => {
    const c = plant();
    it('counts working minutes only', () => {
      expect(c.between(at('2026-12-20T00:00:00Z'), at('2026-12-21T00:00:00Z'))).toBe(480);
      expect(c.between(at('2026-12-18T00:00:00Z'), at('2026-12-20T00:00:00Z'))).toBe(0); // the weekend
      expect(c.between(at('2026-12-20T08:30:00Z'), at('2026-12-20T10:30:00Z'))).toBe(60);
      expect(c.hours(at('2026-12-20T00:00:00Z'), at('2026-12-27T00:00:00Z'))).toBe(40);
    });
    it('is zero for an empty or reversed span', () => {
      expect(c.between(at('2026-12-20T06:00:00Z'), at('2026-12-20T05:00:00Z'))).toBe(0);
    });
    it('after() lands where that much working time has passed', () => {
      expect(iso(c.after(at('2026-12-20T08:00:00Z'), 90))).toBe('2026-12-20T10:30:00Z');
      expect(iso(c.after(at('2026-12-20T14:00:00Z'), 0))).toBe('2026-12-21T04:00:00Z');
    });
    it('before() is the inverse of after()', () => {
      const t = at('2026-12-22T06:00:00Z');
      for (const m of [30, 300, 480, 1000]) expect(c.after(c.before(t, m), m)).toBe(t);
      expect(iso(c.before(at('2026-12-20T05:00:00Z'), 120))).toBe('2026-12-17T12:00:00Z'); // back over the weekend
    });
  });

  describe('withOvertime', () => {
    const c = plant();
    const ot = c.withOvertime(120, true, SUN + 6);
    it('lengthens the days and works Saturday up to the last day', () => {
      expect(iso(ot.windows(SUN)[1][1])).toBe('2026-12-20T15:00:00Z');
      expect(ot.windows(SUN + 6).length).toBeGreaterThan(0); // Saturday 26th
      expect(ot.hours(at('2026-12-20T00:00:00Z'), at('2026-12-21T00:00:00Z'))).toBe(10);
    });
    it('goes back to normal hours after the last day', () => {
      expect(ot.windows(SUN + 7)).toEqual(c.windows(SUN + 7));
      expect(ot.windows(SUN + 13)).toEqual([]); // the next Saturday
    });
    it('without Saturday keeps the weekend off', () => {
      expect(c.withOvertime(60, false, SUN + 6).windows(SUN + 6)).toEqual([]);
    });
  });

  describe('withPattern', () => {
    const c = plant();
    it('works through the break when the records show it', () => {
      const p = c.withPattern({ whole: false, runOn: 0, throughBreak: true });
      expect(segsIso(p.windows(SUN))).toEqual([['2026-12-20T04:00:00Z', '2026-12-20T13:00:00Z']]);
    });
    it('keeps a step whole: one that does not fit in the rest of the day starts the next morning', () => {
      const p = c.withPattern({ whole: true, runOn: 0, throughBreak: false });
      expect(segsIso(p.segments(at('2026-12-20T12:00:00Z'), 120))).toEqual([['2026-12-21T04:00:00Z', '2026-12-21T06:00:00Z']]);
    });
    it('lets a step run on past the close when that is how the crews work', () => {
      const p = c.withPattern({ whole: true, runOn: 60, throughBreak: false });
      expect(segsIso(p.segments(at('2026-12-20T12:00:00Z'), 120))).toEqual([['2026-12-20T12:00:00Z', '2026-12-20T14:00:00Z']]);
    });
    it('carries over a step no day can hold', () => {
      const p = c.withPattern({ whole: true, runOn: 0, throughBreak: false });
      const segs = p.segments(at('2026-12-20T04:00:00Z'), 600);
      expect(iso(segs[0][0])).toBe('2026-12-20T04:00:00Z');
      expect(iso(segs[segs.length - 1][1])).toBe('2026-12-21T06:00:00Z');
    });
    it('resumes work in progress now rather than the next morning', () => {
      const p = c.withPattern({ whole: true, runOn: 0, throughBreak: false });
      expect(iso(p.resume(at('2026-12-20T12:00:00Z'), 120)[0][0])).toBe('2026-12-20T12:00:00Z');
    });
  });
});

// ───────────────────────────────────────────────────────────── loadJobs

type St = EngineStation;
const station = (id: string, capacity = 1, area = 'MECH', type = 'BENCH'): St => ({ id, code: id.toUpperCase(), capacity, type, area: { id: `area-${area}`, type: area } });

const op = (opNo: number, std: number, extra: Partial<JobOp> = {}): JobOp => ({
  id: null, opNo, name: `Step ${opNo}`, nameAr: null, status: 'PENDING', std, actual: null, startedAt: null, completedAt: null,
  stationId: null, areaId: null, department: null, clientStep: null, stage: { code: 'S', name: 'S', nameAr: null, color: null },
  areaType: 'MECH', stationType: null, parallelGroup: null, blocked: null, pin: null, ...extra,
});

const job = (key: string, ops: JobOp[], earliest: number, extra: Partial<Job<null>> = {}): Job<null> => ({
  key, unitId: key, serial: key, tag: null, order: null, forecast: false, started: false, earliest, ops, ...extra,
});

const MON_0700 = at('2026-12-21T04:00:00Z');

function run(stations: St[], jobs: Array<Job<null>>, opts: Parameters<typeof loadJobs<St, null>>[1] = {}, now = MON_0700) {
  const cal = plant();
  const out: Array<Placed<St, null>> = [];
  const lanes = loadJobs({ now, stations, jobs, calOf: () => cal }, opts, (p) => out.push(p));
  const find = (key: string, opNo: number) => out.find((p) => p.job.key === key && p.op.opNo === opNo)!;
  return { out, lanes, find, cal };
}

describe('loadJobs', () => {
  it('runs the steps of a job one after the other', () => {
    const { find } = run([station('a')], [job('J1', [op(10, 60), op(20, 90)], MON_0700)]);
    expect(iso(find('J1', 10).start)).toBe('2026-12-21T04:00:00Z');
    expect(iso(find('J1', 10).end)).toBe('2026-12-21T05:00:00Z');
    expect(iso(find('J1', 20).start)).toBe('2026-12-21T05:00:00Z');
    expect(iso(find('J1', 20).end)).toBe('2026-12-21T06:30:00Z');
    expect(find('J1', 20).predecessorId).toBe('J1:10');
    expect(find('J1', 20).predecessorType).toBe('FS');
    expect(find('J1', 10).kind).toBe('planned');
  });

  it('queues a second job behind the first on a station with one crew', () => {
    const { find } = run([station('a')], [job('J1', [op(10, 120)], MON_0700), job('J2', [op(10, 120)], MON_0700)]);
    expect(iso(find('J2', 10).start)).toBe('2026-12-21T06:00:00Z');
    expect(find('J2', 10).free).toBe(MON_0700); // it would have started now had the station been free
  });

  it('works two jobs at once on a station with two crews', () => {
    const { find } = run([station('a', 2)], [job('J1', [op(10, 120)], MON_0700), job('J2', [op(10, 120)], MON_0700)]);
    expect(find('J2', 10).start).toBe(MON_0700);
  });

  it('lets the caller change the capacity of a station', () => {
    const { find } = run([station('a', 2)], [job('J1', [op(10, 120)], MON_0700), job('J2', [op(10, 120)], MON_0700)], { capacity: () => 1 });
    expect(iso(find('J2', 10).start)).toBe('2026-12-21T06:00:00Z');
  });

  it('picks the candidate station that finishes the step first', () => {
    const { find } = run([station('a'), station('b')], [job('J1', [op(10, 120)], MON_0700), job('J2', [op(10, 120)], MON_0700)]);
    expect(find('J1', 10).station!.id).toBe('a');
    expect(find('J2', 10).station!.id).toBe('b');
    expect(find('J2', 10).start).toBe(MON_0700);
  });

  it('only uses stations of the right area and station type', () => {
    const stations = [station('mech', 1, 'MECH'), station('elec', 1, 'ELEC'), station('elec-test', 1, 'ELEC', 'TEST')];
    const { find } = run(stations, [job('J1', [op(10, 60), op(20, 60, { areaType: 'ELEC', stationType: 'TEST' })], MON_0700)]);
    expect(find('J1', 10).station!.id).toBe('mech');
    expect(find('J1', 20).station!.id).toBe('elec-test');
  });

  it('drops a step no station can do and goes on with the next', () => {
    const { out, find } = run([station('a')], [job('J1', [op(10, 60, { areaType: 'NONE' }), op(20, 60)], MON_0700)]);
    expect(out.map((p) => p.op.opNo)).toEqual([20]);
    expect(find('J1', 20).start).toBe(MON_0700);
  });

  it('starts the steps of a parallel group together and the next step after the last of them', () => {
    const { find } = run(
      [station('a'), station('b')],
      [job('J1', [op(10, 60), op(20, 60, { parallelGroup: 'P' }), op(30, 180, { parallelGroup: 'P' }), op(40, 30)], MON_0700)],
    );
    expect(find('J1', 20).start).toBe(find('J1', 10).end);
    expect(find('J1', 30).start).toBe(find('J1', 10).end);
    expect(find('J1', 20).predecessorType).toBe('SS');
    expect(find('J1', 30).predecessorId).toBe('J1:10');
    expect(find('J1', 40).start).toBe(find('J1', 30).end);
    expect(find('J1', 40).predecessorId).toBe('J1:30');
  });

  it('shows finished steps as done and starts the rest when the last one ended', () => {
    const done = op(10, 60, { id: 'op-10', status: 'COMPLETED', stationId: 'a', startedAt: new Date('2026-12-20T05:00:00Z'), completedAt: new Date('2026-12-20T06:10:00Z'), actual: 70 });
    // callers give a job an earliest start no sooner than now
    const { find } = run([station('a')], [job('J1', [done, op(20, 60)], MON_0700)]);
    expect(find('J1', 10).kind).toBe('done');
    expect(find('J1', 10).minutes).toBe(70);
    expect(iso(find('J1', 10).end)).toBe('2026-12-20T06:10:00Z');
    expect(find('J1', 20).predecessorId).toBe('op-10');
    expect(find('J1', 20).start).toBe(MON_0700);
  });

  it('extends work in progress by the time still to do and books its station', () => {
    const live = op(10, 240, { id: 'op-10', status: 'IN_PROGRESS', stationId: 'a', startedAt: new Date('2026-12-20T12:00:00Z') });
    const { find, lanes } = run([station('a')], [job('J1', [live, op(20, 60)], MON_0700), job('J2', [op(10, 60)], MON_0700)]);
    const p = find('J1', 10);
    expect(p.kind).toBe('live');
    expect(p.worked).toBe(60); // Sunday 15:00 to the close
    expect(p.remaining).toBe(180);
    expect(iso(p.end)).toBe('2026-12-21T07:00:00Z');
    expect(lanes.get('a')!.bookings.length).toBeGreaterThan(0);
    expect(find('J1', 20).start).toBe(p.end);
    expect(find('J2', 10).start).toBe(find('J1', 20).end); // the other job waits for the station
  });

  it('gives work in progress at least a quarter of an hour still to do', () => {
    const live = op(10, 60, { status: 'IN_PROGRESS', stationId: 'a', startedAt: new Date('2026-12-20T04:00:00Z'), actual: 500 });
    expect(run([station('a')], [job('J1', [live], MON_0700)]).find('J1', 10).remaining).toBe(15);
  });

  it('keeps a step off a station while it is closed', () => {
    const { find } = run([station('a')], [job('J1', [op(10, 60)], MON_0700)], { closed: [{ stationId: 'a', from: MON_0700, to: at('2026-12-21T06:00:00Z') }] });
    expect(iso(find('J1', 10).start)).toBe('2026-12-21T06:00:00Z');
  });

  it('holds a step until its not-before instant', () => {
    const { find } = run([station('a')], [job('J1', [op(10, 60)], MON_0700)], { notBefore: () => at('2026-12-22T08:30:00Z') });
    expect(find('J1', 10).asked).toBe(at('2026-12-22T08:30:00Z'));
    expect(iso(find('J1', 10).start)).toBe('2026-12-22T08:30:00Z');
    expect(iso(find('J1', 10).end)).toBe('2026-12-22T10:30:00Z'); // over the break
  });

  it('leaves out a skipped step without moving the next one', () => {
    const { out, find } = run([station('a')], [job('J1', [op(10, 60), op(20, 60), op(30, 60)], MON_0700)], { skip: (o) => o.opNo === 20 });
    expect(out.map((p) => p.op.opNo)).toEqual([10, 30]);
    expect(find('J1', 30).start).toBe(find('J1', 10).end);
  });

  it('uses the minutes the caller gives instead of the standard time', () => {
    const { find } = run([station('a')], [job('J1', [op(10, 60)], MON_0700)], { minutes: (o) => o.std * 2 });
    expect(find('J1', 10).end - find('J1', 10).start).toBe(120 * MIN);
  });

  it('puts the hand-over time between steps', () => {
    const { find } = run([station('a'), station('b')], [job('J1', [op(10, 60), op(20, 60)], MON_0700)], { lag: (o) => (o.opNo === 20 ? 30 : 0) });
    expect(find('J1', 20).start - find('J1', 10).end).toBe(30 * MIN);
  });

  it('lets the night take up a short hand-over', () => {
    // step 10 ends at the close on Monday; a 60-minute hand-over is taken up by the night
    const jobs = [job('J1', [op(10, 480), op(20, 60)], MON_0700)];
    const lag = (o: JobOp) => (o.opNo === 20 ? 60 : 0);
    const short = run([station('a')], jobs, { lag, shortLag: 90 }).find('J1', 20);
    expect(iso(short.start)).toBe('2026-12-22T04:00:00Z');
    const long = run([station('a')], jobs, { lag }).find('J1', 20);
    expect(iso(long.start)).toBe('2026-12-22T05:00:00Z');
  });

  it('keeps a pinned step where the planner put it and flags a clash with the step before', () => {
    const pinned = op(20, 60, { pin: { start: new Date('2026-12-21T04:30:00Z'), stationId: 'b', pinned: true, employee: null } });
    const { find } = run([station('a'), station('b')], [job('J1', [op(10, 120), pinned], MON_0700)]);
    const p = find('J1', 20);
    expect(iso(p.start)).toBe('2026-12-21T04:30:00Z');
    expect(p.station!.id).toBe('b');
    expect(p.pinned).toBe(true);
    expect(p.conflict).toBe(true);
  });

  it('loads a step that needs no station on the calendar alone', () => {
    const { find } = run([station('a')], [job('J1', [op(10, 60), op(20, 60, { free: true }), op(30, 60)], MON_0700), job('J2', [op(10, 60)], MON_0700)]);
    expect(find('J1', 20).station).toBeNull();
    expect(find('J1', 20).start).toBe(find('J1', 10).end);
    expect(find('J1', 30).start).toBe(find('J1', 20).end);
  });

  it('never books more units on a station than its crews can work', () => {
    const jobs = Array.from({ length: 12 }, (_, i) => job(`J${i}`, [op(10, 50 + i * 17), op(20, 30 + i * 11)], MON_0700 + i * 7 * MIN));
    const { lanes } = run([station('a', 2), station('b', 1)], jobs);
    for (const [, lane] of lanes) {
      const points = lane.bookings.map((b) => b.s);
      for (const p of points) expect(lane.bookings.filter((b) => b.s <= p && b.e > p).length).toBeLessThanOrEqual(lane.cap);
    }
  });
});
