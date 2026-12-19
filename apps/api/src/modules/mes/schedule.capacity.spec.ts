import { DAY, MIN, WorkCalendar, labourBlocking, loadJobs, onShift, shiftOf, type EngineStation, type Job, type JobOp, type LabourPool, type Placed } from './schedule.engine';
import { calendarsOf, labourPools, skillKey, stopsOf } from './schedule.service';

/**
 * Capacity the plan is built on (workstream WS3): more than one shift a day,
 * planned overtime, qualified people on shift as a limit, and stations that
 * are stopped. Riyadh plant (UTC+3), Sunday to Thursday, as in the engine spec.
 */
const TZ = 'Asia/Riyadh';
const at = (s: string) => Date.parse(s);
const iso = (t: number) => new Date(t).toISOString().replace('.000', '');
const segsIso = (segs: Array<[number, number]>) => segs.map(([s, e]) => [iso(s), iso(e)]);

/** Sunday 20 December 2026, as days since 1970-01-01. */
const SUN = 20807;
const MON_0700 = at('2026-12-21T04:00:00Z');

const day = shiftOf('SUN,MON,TUE,WED,THU', '07:00', '16:00', 60);
const evening = shiftOf('SUN,MON,TUE,WED,THU', '16:00', '23:00', 30);
const night = shiftOf('SUN,MON,TUE,WED,THU', '22:00', '06:00', 0);

describe('WorkCalendar with several shifts', () => {
  it('with one shift and no overtime is the same as parse', () => {
    const one = WorkCalendar.of(TZ, [day]);
    const parsed = WorkCalendar.parse(TZ, 'SUN,MON,TUE,WED,THU', '07:00', '16:00', 60);
    expect(one.shifts).toBeNull();
    expect(one.windows(SUN)).toEqual(parsed.windows(SUN));
    expect(one.dayMinutes).toBe(parsed.dayMinutes);
  });

  it('works a day and an evening shift back to back, each with its own break', () => {
    const c = WorkCalendar.of(TZ, [day, evening]);
    // 07:00-12:00, 13:00-16:00 then 16:00-19:15, 19:45-23:00 (an evening break in the middle of the shift)
    expect(segsIso(c.windows(SUN))).toEqual([
      ['2026-12-20T04:00:00Z', '2026-12-20T09:00:00Z'],
      ['2026-12-20T10:00:00Z', '2026-12-20T16:15:00Z'],
      ['2026-12-20T16:45:00Z', '2026-12-20T20:00:00Z'],
    ]);
    expect(c.dayMinutes).toBe(8 * 60 + 6.5 * 60);
    expect(c.hours(at('2026-12-20T00:00:00Z'), at('2026-12-21T00:00:00Z'))).toBe(14.5);
  });

  it('cuts a night shift at plant midnight so no hour is counted twice', () => {
    const c = WorkCalendar.of(TZ, [day, night]);
    // Monday: the end of Sunday's night shift, the day shift, the start of Monday's night shift
    expect(segsIso(c.windows(SUN + 1))).toEqual([
      ['2026-12-20T21:00:00Z', '2026-12-21T03:00:00Z'],
      ['2026-12-21T04:00:00Z', '2026-12-21T09:00:00Z'],
      ['2026-12-21T10:00:00Z', '2026-12-21T13:00:00Z'],
      ['2026-12-21T19:00:00Z', '2026-12-21T21:00:00Z'],
    ]);
    expect(c.hours(at('2026-12-20T21:00:00Z'), at('2026-12-21T21:00:00Z'))).toBe(6 + 8 + 2);
    // work that starts at 02:00 Monday morning goes on in the night shift, not at 07:00
    expect(iso(c.next(at('2026-12-20T23:00:00Z')))).toBe('2026-12-20T23:00:00Z');
  });

  it('carries work from the day shift straight into the evening shift', () => {
    const c = WorkCalendar.of(TZ, [day, evening]);
    const segs = c.segments(at('2026-12-21T12:00:00Z'), 180); // 15:00 Monday, three hours
    expect(iso(segs[segs.length - 1][1])).toBe('2026-12-21T15:00:00Z'); // 18:00, not Tuesday morning
  });

  it('adds planned overtime on its dates only', () => {
    // Monday 16:00-18:00 and Saturday 07:00-12:00 (Friday and Saturday are off otherwise)
    const extra = new Map<number, Array<[number, number]>>([[SUN + 1, [[16 * 60, 18 * 60]]], [SUN + 6, [[7 * 60, 12 * 60]]]]);
    const c = WorkCalendar.of(TZ, [day], extra);
    expect(c.hours(at('2026-12-20T21:00:00Z'), at('2026-12-21T21:00:00Z'))).toBe(10);
    expect(c.hours(at('2026-12-21T21:00:00Z'), at('2026-12-22T21:00:00Z'))).toBe(8);
    expect(segsIso(c.windows(SUN + 6))).toEqual([['2026-12-26T04:00:00Z', '2026-12-26T09:00:00Z']]);
    expect(c.windows(SUN + 5)).toEqual([]);
    expect(c.dayMinutes).toBe(8 * 60); // overtime is not a normal day
  });

  it('keeps several shifts and overtime when worked through the break or with scenario overtime', () => {
    const extra = new Map<number, Array<[number, number]>>([[SUN + 6, [[7 * 60, 12 * 60]]]]);
    const c = WorkCalendar.of(TZ, [day, evening], extra);
    const p = c.withPattern({ whole: false, runOn: 0, throughBreak: true });
    expect(segsIso(p.windows(SUN))).toEqual([['2026-12-20T04:00:00Z', '2026-12-20T20:00:00Z']]);
    expect(p.windows(SUN + 6).length).toBe(1);
    // two hours more a day on the shift that ends last
    const ot = c.withOvertime(120, false, SUN + 6);
    expect(iso(ot.windows(SUN)[ot.windows(SUN).length - 1][1])).toBe('2026-12-20T21:00:00Z'); // past midnight is cut
    expect(ot.windows(SUN + 7)).toEqual(c.windows(SUN + 7));
  });
});

// ───────────────────────────────────────────────────────────── people

type St = EngineStation;
const station = (id: string, capacity = 1, area = 'MECH'): St => ({ id, code: id.toUpperCase(), capacity, type: 'BENCH', area: { id: `area-${area}`, type: area } });
const op = (opNo: number, std: number, extra: Partial<JobOp> = {}): JobOp => ({
  id: null, opNo, name: `Step ${opNo}`, nameAr: null, status: 'PENDING', std, actual: null, startedAt: null, completedAt: null,
  stationId: null, areaId: null, department: null, clientStep: null, stage: { code: 'S', name: 'S', nameAr: null, color: null },
  areaType: 'MECH', stationType: null, parallelGroup: null, blocked: null, pin: null, ...extra,
});
const job = (key: string, ops: JobOp[], earliest = MON_0700): Job<null> => ({ key, unitId: key, serial: key, tag: null, order: null, forecast: false, started: false, earliest, ops });

function run(stations: St[], jobs: Array<Job<null>>, opts: Parameters<typeof loadJobs<St, null>>[1] = {}, cal = WorkCalendar.of(TZ, [day])) {
  const out: Array<Placed<St, null>> = [];
  const lanes = loadJobs({ now: MON_0700, stations, jobs, calOf: () => cal }, opts, (p) => out.push(p));
  return { out, lanes, find: (key: string, opNo: number) => out.find((p) => p.job.key === key && p.op.opNo === opNo)! };
}

describe('qualified people as a limit', () => {
  const dayCal = WorkCalendar.of(TZ, [day]);
  const eveCal = WorkCalendar.of(TZ, [evening]);

  it('counts the people of a pool who are on shift at an instant', () => {
    const pool: LabourPool = { crews: [{ cal: dayCal, people: 2 }, { cal: eveCal, people: 1 }] };
    expect(onShift(pool, at('2026-12-21T05:00:00Z'))).toBe(2); // 08:00
    expect(onShift(pool, at('2026-12-21T15:00:00Z'))).toBe(1); // 18:00
    expect(onShift(pool, at('2026-12-21T09:30:00Z'))).toBe(2); // the lunch break does not send anyone home
    expect(onShift(pool, at('2026-12-21T22:00:00Z'))).toBe(0); // 01:00
    expect(onShift(pool, at('2026-12-21T13:30:00Z'))).toBe(1); // 16:30: the evening shift only
    // a step that runs on past the close keeps its person for the run-on the records show
    expect(onShift({ ...pool, runOn: 45 }, at('2026-12-21T20:30:00Z'))).toBe(1); // 23:30, after the evening shift
    expect(onShift({ crews: [{ cal: dayCal, people: 2 }], runOn: 45 }, at('2026-12-21T13:30:00Z'))).toBe(2);
  });

  it('lets no more steps of a skill run at once than people who have it', () => {
    // a station with three crews, but only two people qualified for the step
    const pool: LabourPool = { crews: [{ cal: dayCal, people: 2 }] };
    const jobs = ['A', 'B', 'C'].map((k) => job(k, [op(10, 120, { skill: 'WIRING:2' })]));
    const { find } = run([station('a', 3)], jobs, { labour: new Map([['WIRING:2', pool]]) });
    expect(find('A', 10).start).toBe(MON_0700);
    expect(find('B', 10).start).toBe(MON_0700);
    expect(iso(find('C', 10).start)).toBe('2026-12-21T06:00:00Z'); // when one of them is free
    expect(find('C', 10).waitedForPeople).toBe(true);
    expect(find('C', 10).free).toBe(MON_0700);
  });

  it('without the pool, the same steps run on the station alone', () => {
    const jobs = ['A', 'B', 'C'].map((k) => job(k, [op(10, 120, { skill: 'WIRING:2' })]));
    const { find } = run([station('a', 3)], jobs);
    expect(find('C', 10).start).toBe(MON_0700);
  });

  it('plans a step in a shift that has somebody who can do it', () => {
    // the plant works day and evening, but the only person with the skill works evenings
    const both = WorkCalendar.of(TZ, [day, evening]);
    const pool: LabourPool = { crews: [{ cal: eveCal, people: 1 }] };
    const { find } = run([station('a')], [job('A', [op(10, 60, { skill: 'HV:3' }), op(20, 60)])], { labour: new Map([['HV:3', pool]]) }, both);
    expect(iso(find('A', 10).start)).toBe('2026-12-21T13:00:00Z'); // 16:00 Monday
    expect(find('A', 10).waitedForPeople).toBe(true);
    expect(iso(find('A', 20).start)).toBe('2026-12-21T14:00:00Z');
  });

  it('books people for work in progress too', () => {
    const pool: LabourPool = { crews: [{ cal: dayCal, people: 1 }] };
    const live = op(10, 120, { status: 'IN_PROGRESS', stationId: 'a', startedAt: new Date(MON_0700), actual: 0, skill: 'W:1' });
    // station b is free, but the one person who can do the step is busy on unit A until it ends
    const { find } = run([station('a'), station('b')], [job('A', [live]), job('B', [op(10, 60, { skill: 'W:1' })])], { labour: new Map([['W:1', pool]]) });
    expect(find('B', 10).start).toBe(find('A', 10).end);
  });

  it('a pool with nobody in it does not hold work back', () => {
    const { find } = run([station('a')], [job('A', [op(10, 60, { skill: 'X:1' })])], { labour: new Map([['X:1', { crews: [{ cal: dayCal, people: 0 }] }]]) });
    expect(find('A', 10).start).toBe(MON_0700);
  });

  it('finds when somebody is free again', () => {
    const pool: LabourPool = { crews: [{ cal: dayCal, people: 1 }] };
    const lane = { pool, bookings: [{ s: MON_0700, e: MON_0700 + 90 * MIN }] };
    expect(labourBlocking(lane, [[MON_0700 + 30 * MIN, MON_0700 + 60 * MIN]])).toBe(MON_0700 + 90 * MIN);
    expect(labourBlocking(lane, [[MON_0700 + 90 * MIN, MON_0700 + 120 * MIN]])).toBeNull();
    // after the close nobody is on shift: look again when the shift starts the next morning
    expect(iso(labourBlocking({ pool, bookings: [] }, [[at('2026-12-21T13:30:00Z'), at('2026-12-21T14:30:00Z')]])!)).toBe('2026-12-22T04:00:00Z');
    // a step worked through the lunch break keeps its person
    expect(labourBlocking({ pool, bookings: [] }, [[at('2026-12-21T08:30:00Z'), at('2026-12-21T10:30:00Z')]])).toBeNull();
  });
});

// ───────────────────────────────────────────────────────────── the plant's records

const shiftRow = (id: string, code: string, start: string, end: string, extra: Partial<{ inSchedule: boolean; department: string | null; breakMinutes: number; isActive: boolean }> = {}) => ({
  id, code, startTime: start, endTime: end, breakMinutes: 60, workDays: 'SUN,MON,TUE,WED,THU', isActive: true, inSchedule: false, department: null, ...extra,
});

describe('calendars by department', () => {
  const patterns = [
    shiftRow('d', 'DAY', '07:00', '16:00'),
    shiftRow('c', 'CU-1', '07:00', '17:00'),
    shiftRow('ot', 'CU-OT', '07:00', '19:00'),
    shiftRow('b', 'B', '16:00', '23:00', { inSchedule: true, department: 'ELECTRICAL', breakMinutes: 30 }),
  ];
  const ot = [{ department: 'MECHANICAL', fromDate: new Date((SUN + 6) * DAY), toDate: new Date((SUN + 6) * DAY), startTime: '07:00', endTime: '12:00' }];

  it('gives the copper shop CU-1 and the others the day shift; a shift not in the schedule is left out', () => {
    const c = calendarsOf(TZ, 'SUN-THU', patterns, []);
    expect(c.calFor('COPPER').dayMinutes).toBe(9 * 60);
    expect(c.calFor('QUALITY').dayMinutes).toBe(8 * 60);
    expect(c.calFor(null)).toBe(c.calFor('QUALITY'));
  });

  it('adds a scheduled shift to the department it names', () => {
    const c = calendarsOf(TZ, 'SUN-THU', patterns, []);
    expect(c.calFor('ELECTRICAL').dayMinutes).toBe(8 * 60 + 6.5 * 60);
    expect(c.calFor('MECHANICAL').dayMinutes).toBe(8 * 60);
  });

  it('adds overtime to its department on its dates', () => {
    const c = calendarsOf(TZ, 'SUN-THU', patterns, ot);
    expect(c.calFor('MECHANICAL').windows(SUN + 6).length).toBe(1);
    expect(c.calFor('ELECTRICAL').windows(SUN + 6)).toEqual([]);
    expect(c.calFor(null).windows(SUN + 6)).toEqual([]);
  });

  it('counts each person on their own shift, with their department overtime', () => {
    const c = calendarsOf(TZ, 'SUN-THU', patterns, ot);
    const people = [
      { id: '1', department: 'ELECTRICAL', shiftPatternId: null, employeeSkills: [{ skillId: 'W', level: 3, validUntil: null }] },
      { id: '2', department: 'ELECTRICAL', shiftPatternId: 'b', employeeSkills: [{ skillId: 'W', level: 2, validUntil: null }] },
      { id: '3', department: 'ELECTRICAL', shiftPatternId: 'b', employeeSkills: [{ skillId: 'W', level: 1, validUntil: null }] },
      { id: '4', department: 'MECHANICAL', shiftPatternId: null, employeeSkills: [{ skillId: 'W', level: 4, validUntil: new Date(MON_0700 - DAY) }] },
    ];
    const pools = labourPools(new Set([skillKey('W', 2)!, skillKey('Z', 1)!]), people, c, MON_0700);
    const w = pools.get('W:2')!;
    expect(w.crews.map((x) => x.people).sort()).toEqual([1, 1]); // level 1 is not enough, an expired certificate does not count
    expect(onShift(w, at('2026-12-21T05:00:00Z'))).toBe(1);
    expect(onShift(w, at('2026-12-21T15:00:00Z'))).toBe(1);
    expect(pools.has('Z:1')).toBe(false); // nobody recorded: not counted
  });
});

// ───────────────────────────────────────────────────────────── stops

describe('stopped stations and machines', () => {
  const cal = WorkCalendar.of(TZ, [day]);
  const stations = [{ id: 'w1', code: 'WIR-01', area: { id: 'bayB' } }, { id: 'w2', code: 'WIR-02', area: { id: 'bayB' } }, { id: 'm1', code: 'MEC-01', area: { id: 'bayC' } }];
  const row = (extra: Partial<Parameters<typeof stopsOf>[0][number]>) => ({
    id: 'd', machineId: null, stationId: null, areaId: null, kind: 'BREAKDOWN', startAt: new Date(MON_0700 - 60 * MIN), endAt: null, expectedEndAt: null, note: null, machine: null, ...extra,
  });

  it('keeps an open breakdown closed until it is expected back', () => {
    const [d] = stopsOf([row({ stationId: 'w1', expectedEndAt: new Date(at('2026-12-22T08:00:00Z')) })], stations, MON_0700, { cal, copperCal: cal });
    expect(d).toMatchObject({ id: 'w1', code: 'WIR-01', machine: false, expected: true, from: MON_0700 });
    expect(iso(d.to)).toBe('2026-12-22T08:00:00Z');
  });

  it('without a time it is expected back, takes as long as stops of its kind have lasted, less what has passed', () => {
    const [d] = stopsOf([row({ stationId: 'w1' })], stations, MON_0700, { cal, copperCal: cal }, new Map([['BREAKDOWN', 180]]));
    expect(d.expected).toBe(false);
    expect(d.to).toBe(MON_0700 + 120 * MIN); // 3 h typical, 1 h already gone, in working time
    // too few records: four hours for a breakdown
    expect(stopsOf([row({ stationId: 'w1' })], stations, MON_0700, { cal, copperCal: cal })[0].to).toBe(MON_0700 + 180 * MIN);
  });

  it('closes every station of a bay stopped as a whole, and a machine as a machine', () => {
    const list = stopsOf([row({ areaId: 'bayB' }), row({ id: 'x', machineId: 'cnc', machine: { code: 'CU-CNC-01' } })], stations, MON_0700, { cal, copperCal: cal });
    expect(list.filter((x) => !x.machine).map((x) => x.code)).toEqual(['WIR-01', 'WIR-02']);
    expect(list.find((x) => x.machine)).toMatchObject({ id: 'cnc', code: 'CU-CNC-01' });
  });

  it('plans a stop booked ahead for its own dates', () => {
    const from = at('2026-12-23T04:00:00Z'), to = at('2026-12-23T08:00:00Z');
    const [d] = stopsOf([row({ stationId: 'm1', kind: 'PLANNED', startAt: new Date(from), endAt: new Date(to) })], stations, MON_0700, { cal, copperCal: cal });
    expect([d.from, d.to]).toEqual([from, to]);
  });

  it('keeps the work of a stopped station off it until it is back, and moves it to a free one of its kind', () => {
    const down = stopsOf([row({ stationId: 'a', expectedEndAt: new Date(MON_0700 + 120 * MIN) })], [{ id: 'a', code: 'A', area: { id: 'area-MECH' } }], MON_0700, { cal, copperCal: cal });
    const closed = down.map((d) => ({ stationId: d.id, from: d.from, to: d.to }));
    const alone = run([station('a')], [job('J', [op(10, 60)])], { closed });
    expect(alone.find('J', 10).start).toBe(MON_0700 + 120 * MIN);
    const two = run([station('a'), station('b')], [job('J', [op(10, 60)])], { closed });
    expect(two.find('J', 10).station!.id).toBe('b');
    expect(two.find('J', 10).start).toBe(MON_0700);
  });
});
