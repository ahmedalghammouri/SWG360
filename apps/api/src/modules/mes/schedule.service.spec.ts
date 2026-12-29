import { WorkCalendar, type Lane } from './schedule.engine';
import { byLoadingOrder, horizonOf, inLoadingOrder, jobsInSequence, loadOf, orderSequence, type Job, type OrderRow, type PlanStation } from './schedule.service';

/** Riyadh, Sunday-Thursday, 07:00-16:00 local with an hour's break: 8 working hours a day. */
const cal = WorkCalendar.parse('Asia/Riyadh', 'SUN,MON,TUE,WED,THU', '07:00', '16:00', 60);
const MON_0700 = Date.parse('2026-12-21T04:00:00Z');
const iso = (t: number) => new Date(t).toISOString().replace('.000', '');

describe('horizonOf', () => {
  it('ends at the close of the n-th working day, skipping the weekend', () => {
    expect(iso(horizonOf(cal, MON_0700, 1))).toBe('2026-12-21T13:00:00Z');
    expect(iso(horizonOf(cal, MON_0700, 4))).toBe('2026-12-24T13:00:00Z'); // Thursday
    expect(iso(horizonOf(cal, MON_0700, 5))).toBe('2026-12-27T13:00:00Z'); // the next Sunday
    expect(cal.hours(MON_0700, horizonOf(cal, MON_0700, 10))).toBe(80);
  });

  it('counts from a day off as from the next working day', () => {
    expect(iso(horizonOf(cal, Date.parse('2026-12-18T08:00:00Z'), 1))).toBe('2026-12-20T13:00:00Z');
  });

  it('is now for zero days', () => {
    expect(horizonOf(cal, MON_0700, 0)).toBe(MON_0700);
  });
});

describe('byLoadingOrder', () => {
  const order = (o: Partial<OrderRow>) => ({ priority: 5, fatDate: null, plannedEnd: null, ...o }) as unknown as OrderRow;
  const job = (serial: string, j: Partial<Job> = {}, o: Partial<OrderRow> = {}): Job =>
    ({ key: serial, unitId: serial, serial, tag: null, order: order(o), forecast: false, started: false, earliest: MON_0700, ops: [], ...j }) as Job;
  const sort = (...jobs: Job[]) => [...jobs].sort(byLoadingOrder).map((j) => j.serial);

  it('loads work already started first', () => {
    expect(sort(job('A'), job('B', { started: true }))).toEqual(['B', 'A']);
  });
  it('loads released units before units of orders not released yet', () => {
    expect(sort(job('A', { forecast: true }), job('B'))).toEqual(['B', 'A']);
  });
  it('then by order priority, lower first, with no priority last', () => {
    expect(sort(job('A', {}, { priority: 3 }), job('B', {}, { priority: 1 }), job('C', {}, { priority: null as unknown as number }))).toEqual(['B', 'A', 'C']);
  });
  it('then by due date: the FAT date when booked, else the planned end, else never', () => {
    const d = (s: string) => new Date(s);
    expect(sort(
      job('A', {}, { plannedEnd: d('2027-02-01') }),
      job('B', {}, { fatDate: d('2027-03-01'), plannedEnd: d('2027-01-01') }),
      job('C'),
      job('D', {}, { plannedEnd: d('2027-01-15') }),
    )).toEqual(['D', 'A', 'B', 'C']);
  });
  it('then by earliest start, then by serial', () => {
    expect(sort(job('B'), job('A'), job('C', { earliest: MON_0700 - 1 }))).toEqual(['C', 'A', 'B']);
  });
});

describe('inLoadingOrder: a sequence a planner approved', () => {
  const order = (id: string, o: Partial<OrderRow> = {}) => ({ id, priority: 3, fatDate: null, plannedEnd: null, planRank: null, ...o }) as unknown as OrderRow;
  const job = (serial: string, o: OrderRow, j: Partial<Job> = {}): Job =>
    ({ key: serial, unitId: serial, serial, tag: null, order: o, forecast: false, started: false, earliest: MON_0700, ops: [], ...j }) as Job;
  const serials = (jobs: Job[]) => jobs.map((j) => j.serial);
  const d = (s: string) => new Date(s);

  it('is the standard rule while no order carries a place', () => {
    const a = order('a', { priority: 2 }), b = order('b', { priority: 1 });
    expect(serials(inLoadingOrder([job('A', a), job('B', b), job('C', a, { started: true })]))).toEqual(['C', 'B', 'A']);
  });

  it('loads the ranked orders in their sequence, ahead of the standard rule: a planned order may pass work in hand', () => {
    const a = order('a', { planRank: 2 }), b = order('b', { planRank: 1 });
    expect(serials(inLoadingOrder([job('A', a, { started: true }), job('B', b, { forecast: true })]))).toEqual(['B', 'A']);
  });

  it('keeps the standard rule among the units of one order', () => {
    const a = order('a', { planRank: 1 });
    expect(serials(inLoadingOrder([job('A2', a), job('A1', a), job('A3', a, { started: true })]))).toEqual(['A3', 'A1', 'A2']);
  });

  it('puts an order that came later ahead of the first ranked order the standard rule puts it before', () => {
    const a = order('a', { planRank: 1, priority: 2, plannedEnd: d('2027-01-10') });
    const b = order('b', { planRank: 2, priority: 3, plannedEnd: d('2027-01-05') });
    const c = order('c', { planRank: 3, priority: 3, plannedEnd: d('2027-01-20') });
    const urgent = order('n1', { priority: 1 });
    const middle = order('n2', { priority: 3, plannedEnd: d('2027-01-12') });
    const last = order('n3', { priority: 5 });
    const jobs = [job('A', a), job('B', b), job('C', c), job('N1', urgent), job('N2', middle), job('N3', last)];
    expect(serials(inLoadingOrder(jobs))).toEqual(['N1', 'A', 'B', 'N2', 'C', 'N3']);
  });

  it('reads the sequence of orders back from the jobs and loads jobs in a given one', () => {
    const a = order('a'), b = order('b'), c = order('c');
    const jobs = [job('A1', a), job('B1', b), job('A2', a), job('C1', c)];
    expect(orderSequence(jobs)).toEqual(['a', 'b', 'c']);
    expect(serials(jobsInSequence(jobs, ['c', 'a']))).toEqual(['C1', 'A1', 'A2', 'B1']);
  });
});

describe('loadOf', () => {
  const st = (id: string, area: string, capacity = 1) =>
    ({ id, code: id.toUpperCase(), capacity, area: { id: `a-${area}`, code: area, name: area, nameAr: null, type: area, sortOrder: 0 } }) as unknown as PlanStation;
  const H = 3_600_000;

  it('sets booked hours against open hours per station and per area, within the horizon only', () => {
    const end = horizonOf(cal, MON_0700, 1); // 8 open hours
    const stations = [st('a', 'MECH'), st('b', 'MECH', 2), st('c', 'ELEC')];
    const lanes = new Map<string, Lane>([
      ['a', { cap: 1, bookings: [{ s: MON_0700, e: MON_0700 + 4 * H }] }],
      // half of this booking lies before now, and some after the horizon
      ['b', { cap: 2, bookings: [{ s: MON_0700 - 2 * H, e: MON_0700 + 2 * H }, { s: end - H, e: end + 5 * H }] }],
    ]);
    const out = loadOf(stations, lanes, cal, MON_0700, end);
    expect(out.stations).toEqual([
      { stationId: 'a', code: 'A', area: 'MECH', bookedH: 4, capacityH: 8, utilization: 50 },
      { stationId: 'b', code: 'B', area: 'MECH', bookedH: 3, capacityH: 16, utilization: 19 },
      { stationId: 'c', code: 'C', area: 'ELEC', bookedH: 0, capacityH: 8, utilization: 0 },
    ]);
    expect(out.areas).toEqual([
      { area: 'MECH', name: 'MECH', nameAr: null, bookedH: 7, capacityH: 24, stations: 2, utilization: 29 },
      { area: 'ELEC', name: 'ELEC', nameAr: null, bookedH: 0, capacityH: 8, stations: 1, utilization: 0 },
    ]);
  });

  it('uses the capacity the caller gives', () => {
    const end = horizonOf(cal, MON_0700, 1);
    const out = loadOf([st('a', 'MECH')], new Map(), cal, MON_0700, end, () => 3);
    expect(out.stations[0].capacityH).toBe(24);
  });
});
