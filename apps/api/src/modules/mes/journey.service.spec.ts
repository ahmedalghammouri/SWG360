import { departmentOf, type InboxItem, sortInbox } from './inbox.service';
import { cycleDurations, type FinishedUnit, JourneyService } from './journey.service';

// ─────────────────────────────────────────────────────────── inbox helpers

const item = (over: Partial<InboxItem>): InboxItem => ({
  kind: 'package-review', area: 'preparation', id: 'x', ref: 'R', title: 't', i18n: { key: 't', vars: {} }, jobNo: null, link: '/', since: '2026-12-10T00:00:00.000Z',
  due: null, ageHours: 0, overdue: false, urgent: false, mine: false, waitsOn: 'Planner', ...over,
});

describe('sortInbox', () => {
  it('puts the caller’s own first, then what is urgent or late, then the oldest', () => {
    const out = sortInbox([
      item({ ref: 'old', since: '2026-12-01T00:00:00.000Z' }),
      item({ ref: 'late', overdue: true, since: '2026-12-15T00:00:00.000Z' }),
      item({ ref: 'mine', mine: true, since: '2026-12-18T00:00:00.000Z' }),
      item({ ref: 'new', since: '2026-12-17T00:00:00.000Z' }),
    ]);
    expect(out.map((i) => i.ref)).toEqual(['mine', 'late', 'old', 'new']);
  });
});

describe('departmentOf', () => {
  it('reads the department of a department leader only', () => {
    expect(departmentOf('DEPARTMENT_LEADER', 'Mechanical')).toBe('MECHANICAL');
    expect(departmentOf('DEPARTMENT_LEADER', ' electrical ')).toBe('ELECTRICAL');
    expect(departmentOf('DEPARTMENT_LEADER', 'Bay B')).toBeNull();
    expect(departmentOf('PRODUCTION_SUPERVISOR', 'Mechanical')).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────── journey gates

const T = new Date('2026-12-18T08:00:00Z');
const stage = (code: string, sortOrder: number) => ({ code, name: code, nameAr: null, color: null, sortOrder });
let opNo = 0;
const op = (code: string, sort: number, status: string, over: Record<string, unknown> = {}) => ({
  id: `op${++opNo}`, opNo: opNo * 10, name: `Step ${opNo}`, nameAr: null, status, department: 'MECHANICAL', clientStep: null, approvalStatus: 'NOT_REQUIRED',
  isHoldPoint: false, verifiedById: null, startedAt: status === 'READY' || status === 'WAITING' ? null : T, completedAt: status === 'COMPLETED' ? T : null, updatedAt: T, stdMinutes: 60,
  stage: stage(code, sort), performedBy: null, taskAssignments: [], ...over,
});
const unit = (ops: unknown[], over: Record<string, unknown> = {}) => ({
  id: 'u1', serialNo: '12579M001', tag: 'SG-301', status: 'IN_ASSEMBLY', shipPrepStatus: 'NOT_STARTED', archivedAt: null, shippedAt: null, customerTagAt: T, startedAt: T, updatedAt: T,
  dossier: null, shippingPrep: null, holds: [], ncrs: [], inspections: [], fatPanels: [], panelOperations: ops, ...over,
});
const order = (units: unknown[], over: Record<string, unknown> = {}) => ({
  id: 'o1', orderNo: 'WO-12579-001', itemNo: '001', jobNo: '12579', status: 'IN_PROGRESS', prepStatus: 'READY_FOR_PRODUCTION', priority: 2, quantity: 1, orderType: 'COMBINED',
  plannedStart: T, plannedEnd: new Date('2027-01-03T06:00:00Z'), fatDate: null, releasedAt: T, completedAt: null, createdAt: T, updatedAt: T, materialReadyAt: T, packageApprovedAt: T,
  family: { code: 'MV', name: 'MV', nameAr: null, requiresCustomerTag: true }, salesOrderLine: { tag: 'SG-301', description: null, salesOrder: { project: { code: 'P', name: 'P', nameAr: null, customer: null } } },
  prif: null, packageApprovedBy: null, productionPackageItems: [], materialRequests: [], shortageItems: [], holds: [], copperWorkOrders: [], panelUnits: units, ...over,
});

// the gate logic needs neither the database nor the forecast
const svc = new JourneyService(null as never, null as never) as unknown as { order: (o: unknown, fc: null, now: number) => { gate: { key: string; waitsOn: string; blocked: boolean }; phases: Array<{ key: string; state: string }>; units: Array<{ phase: string; gate: { key: string; waitsOn: string }; stages: Array<{ code: string; state: string }> }> } };
const run = (o: unknown) => svc.order(o, null, +T);
const phase = (r: ReturnType<typeof run>, key: string) => r.phases.find((p) => p.key === key)?.state;

describe('Job journey gates', () => {
  it('an order in preparation waits on the step its records are at', () => {
    expect(run(order([], { status: 'PLANNED', prepStatus: 'PACKAGE_REVIEW', packageApprovedAt: null })).gate).toMatchObject({ key: 'package-review', waitsOn: 'Production supervisor' });
    expect(run(order([], { status: 'PLANNED', prepStatus: 'PACKAGE_REVIEW', packageApprovedAt: null, productionPackageItems: [{ status: 'MISSING', isMandatory: true, updatedAt: T }] })).gate).toMatchObject({ key: 'package-correction', waitsOn: 'Engineering', blocked: true });
    expect(run(order([], { status: 'PLANNED', prepStatus: 'MATERIAL_REQUESTED', materialRequests: [{ mrNo: 'MR-S-0001', status: 'ISSUED', createdAt: T }] })).gate).toMatchObject({ key: 'material-confirm', waitsOn: 'Warehouse' });
    const short = run(order([], { status: 'PLANNED', prepStatus: 'MATERIAL_SHORT', materialRequests: [{ mrNo: 'MR-S-0001', status: 'PARTIAL', createdAt: T }], shortageItems: [{ status: 'OPEN', eta: null, createdAt: T, owner: null, item: { itemNo: 'X' } }] }));
    expect(short.gate).toMatchObject({ key: 'shortage', waitsOn: 'Material planner', blocked: true });
    expect(phase(short, 'package')).toBe('done');
    expect(run(order([], { status: 'PLANNED', prepStatus: 'MATERIAL_READY', materialRequests: [{ mrNo: 'MR-S-0001', status: 'CONFIRMED', createdAt: T }] })).gate.key).toBe('readiness');
  });

  it('a hold on the order comes before everything else', () => {
    const r = run(order([], { status: 'PLANNED', prepStatus: 'PACKAGE_REVIEW', packageApprovedAt: null, holds: [{ holdNo: 'H-1', type: 'CUSTOMER', reason: 'Customer asked', createdAt: T, placedBy: { name: 'Reem', nameAr: null } }] }));
    expect(r.gate).toMatchObject({ key: 'hold', waitsOn: 'Planner', blocked: true });
  });

  it('a released unit waits for its customer tag, then for the work in hand, then for the stage approval', () => {
    const fresh = run(order([unit([op('PCA', 11, 'READY'), op('IQI', 75, 'WAITING')], { customerTagAt: null, startedAt: null })]));
    expect(fresh.gate).toMatchObject({ key: 'customer-tag', waitsOn: 'QC inspector' });
    expect(phase(fresh, 'release')).toBe('done');
    expect(phase(fresh, 'build')).toBe('current');

    const working = run(order([unit([op('PCA', 11, 'IN_PROGRESS', { performedBy: { name: 'Rajesh Nair', nameAr: null } }), op('IQI', 75, 'WAITING')])]));
    expect(working.gate).toMatchObject({ key: 'working', waitsOn: 'Operator' });

    const approval = run(order([unit([op('PCA', 11, 'COMPLETED', { approvalStatus: 'PENDING', department: 'ELECTRICAL' }), op('IQI', 75, 'WAITING')])]));
    expect(approval.gate).toMatchObject({ key: 'stage-approval', waitsOn: 'Electrical leader' });
    expect(approval.units[0].stages.map((s) => `${s.code}:${s.state}`)).toEqual(['PCA:approval', 'IQI:waiting']);
  });

  it('after the build the unit moves through inspection, FAT, data book and shipping', () => {
    const built = [op('PCA', 11, 'COMPLETED'), op('IQI', 75, 'COMPLETED'), op('FAT', 80, 'READY'), op('PACK', 90, 'WAITING')];
    const fat = run(order([unit(built, { status: 'TESTED' })]));
    expect(fat.units[0].phase).toBe('fat');
    expect(fat.gate).toMatchObject({ key: 'fat-schedule', waitsOn: 'Test engineer' });
    expect(['build', 'inspection', 'test'].map((k) => phase(fat, k))).toEqual(['done', 'done', 'done']);

    const finding = run(order([unit(built, { status: 'TESTED', fatPanels: [{ result: 'FAIL', fat: { id: 'f1', fatNo: 'FAT-0001', round: 1, status: 'PASSED_WITH_PUNCH', scheduledAt: T, punchItems: [{ panelId: 'u1', status: 'OPEN', department: 'MECHANICAL', createdAt: T }] } }] })]));
    expect(finding.gate).toMatchObject({ key: 'fat-finding', waitsOn: 'Mechanical leader' });

    const book = run(order([unit(built, { status: 'FAT_PASSED', dossier: { status: 'COMPLETE', completeness: 100 } })]));
    expect(book.gate).toMatchObject({ key: 'databook', waitsOn: 'Quality manager' });

    const ship = run(order([unit(built, { status: 'FAT_PASSED', dossier: { status: 'RELEASED', completeness: 100 } })]));
    expect(ship.gate).toMatchObject({ key: 'shipping', waitsOn: 'Logistics' });

    const done = run(order([unit(built, { status: 'SHIPPED', archivedAt: T, dossier: { status: 'ARCHIVED', completeness: 100 } })], { status: 'CLOSED' }));
    expect(done.units[0].phase).toBe('closed');
    expect(done.gate.key).toBe('done');
  });

  it('the order stands where its least advanced unit stands, and a stop on any unit comes first', () => {
    const ahead = unit([op('PCA', 11, 'COMPLETED'), op('IQI', 75, 'COMPLETED'), op('FAT', 80, 'READY')], { id: 'u2', status: 'TESTED' });
    const behind = unit([op('PCA', 11, 'READY'), op('IQI', 75, 'WAITING')], { id: 'u3' });
    expect(run(order([ahead, behind])).gate.key).toBe('ready');
    const held = unit([op('PCA', 11, 'COMPLETED'), op('IQI', 75, 'COMPLETED'), op('FAT', 80, 'READY')], { id: 'u4', status: 'TESTED', holds: [{ holdNo: 'H-2', type: 'QUALITY', reason: 'Torque', createdAt: T }] });
    expect(run(order([held, behind])).gate).toMatchObject({ key: 'hold', waitsOn: 'Quality manager', blocked: true });
  });
});

// ─────────────────────────────────────────────────────────── the work cycle

describe('Work cycle', () => {
  const day = (n: number) => new Date(+T + n * 86_400_000);
  const done = (code: string, from: number, to: number) => ({ startedAt: day(from), completedAt: day(to), stage: { code } });
  const shipped = (over: Partial<FinishedUnit> = {}): FinishedUnit => ({
    shippedAt: day(12), productionOrder: { releasedAt: day(0), packageApprovedAt: day(-2) },
    panelOperations: [done('PCA', 1, 3), done('WIRING', 3, 6), done('IQI', 6, 6.5), done('TEST', 6.5, 7), done('FAT', 8, 8.5), done('PACK', 10, 10.5)], ...over,
  });

  it('measures each part from the end of the part before it', () => {
    const d = cycleDurations([shipped()]);
    expect(d.units).toBe(1);
    expect(d.total).toBe(12);
    expect(Object.fromEntries(d.parts.map((p) => [p.key, p.days]))).toEqual({ prepare: 2, queue: 1, build: 5, inspection: 0.5, test: 0.5, fat: 1.5, ship: 3.5 });
    // the parts after release add up to the whole: nothing is counted twice and nothing is lost
    expect(d.parts.filter((p) => p.key !== 'prepare').reduce((a, p) => a + p.days, 0)).toBe(d.total);
  });

  it('gives the median, so that one unit that waited months does not move the figure', () => {
    const slow = shipped({ shippedAt: day(200) });
    const d = cycleDurations([shipped(), shipped(), slow]);
    expect(d.total).toBe(12);
    expect(d.parts.find((p) => p.key === 'ship')?.days).toBe(3.5);
    // an even number of units: the middle of the two in the middle
    expect(cycleDurations([shipped(), shipped({ shippedAt: day(14) })]).total).toBe(13);
  });

  it('leaves a unit out of a part it never met, and counts no unit without a release or a shipment', () => {
    const noFat = shipped({ panelOperations: [done('PCA', 1, 3), done('IQI', 3, 4), done('PACK', 5, 6)] });
    const d = cycleDurations([noFat, shipped({ shippedAt: null }), shipped({ productionOrder: { releasedAt: null, packageApprovedAt: null } }), shipped({ panelOperations: [] })]);
    expect(d.units).toBe(1);
    expect(d.parts.map((p) => p.key)).toEqual(['prepare', 'queue', 'build', 'inspection', 'ship']);
    expect(d.parts.find((p) => p.key === 'ship')).toMatchObject({ days: 8, units: 1 });
    expect(cycleDurations([])).toEqual({ units: 0, total: null, parts: [] });
  });

  it('a step still open on a shipped unit does not count as finished', () => {
    const open = shipped({ panelOperations: [done('PCA', 1, 3), { startedAt: day(3), completedAt: null, stage: { code: 'FAT' } }] });
    expect(cycleDurations([open]).parts.map((p) => p.key)).toEqual(['prepare', 'queue', 'build', 'ship']);
  });

  it('puts each open order and unit at its phase, the stopped ones first, with who it waits on', async () => {
    const waiting = order([], { id: 'o-pkg', orderNo: 'WO-1', status: 'PLANNED', prepStatus: 'PACKAGE_REVIEW', packageApprovedAt: null });
    const short = order([], { id: 'o-short', orderNo: 'WO-2', status: 'PLANNED', prepStatus: 'MATERIAL_SHORT', materialRequests: [{ mrNo: 'MR-S-0001', status: 'PARTIAL', createdAt: T }], shortageItems: [{ status: 'OPEN', eta: null, createdAt: T, owner: null, item: { itemNo: 'X' } }] });
    const building = unit([op('PCA', 11, 'IN_PROGRESS', { nameAr: 'تجميع الهيكل' }), op('IQI', 75, 'WAITING')], { id: 'u-build', serialNo: 'A1' });
    const held = unit([op('PCA', 11, 'READY'), op('IQI', 75, 'WAITING')], { id: 'u-held', serialNo: 'A2', holds: [{ holdNo: 'H-9', type: 'QUALITY', reason: 'Torque', createdAt: T }] });
    const atFat = unit([op('PCA', 11, 'COMPLETED'), op('IQI', 75, 'COMPLETED'), op('FAT', 80, 'READY')], { id: 'u-fat', serialNo: 'B1', status: 'TESTED' });
    const archived = unit([op('PCA', 11, 'COMPLETED')], { id: 'u-old', serialNo: 'B0', status: 'SHIPPED', archivedAt: T, dossier: { status: 'ARCHIVED', completeness: 100 } });
    const rows = [waiting, short, order([building, held], { id: 'o-a', orderNo: 'WO-3', jobNo: '100' }), order([atFat, archived], { id: 'o-b', orderNo: 'WO-4', jobNo: '200' })];
    const prisma = {
      productionOrder: { findMany: async () => rows },
      panelUnit: { count: async () => 7, findMany: async () => [shipped()] },
    };
    const live = new JourneyService(prisma as never, null as never) as unknown as {
      forecastOf: () => Promise<null>;
      cycle: (u: unknown) => Promise<{
        totals: Record<string, number>; follow: { jobNo: string } | null; durations: { total: number | null };
        phases: Array<{ key: string; of: string; count: number; blocked: number; waitsOn: Array<{ role: string; count: number }>; stages: Array<{ code: string; units: number }>; items: Array<{ serialNo: string | null; orderNo: string; gate: { key: string; i18n: { vars: Record<string, { ar?: string } | string | number> } } }> }>;
      }>;
    };
    live.forecastOf = async () => null;
    const out = await live.cycle({ id: 'p', role: 'PLANNER', factoryId: 'f', permissions: ['production:read'] });
    const at = (key: string) => out.phases.find((p) => p.key === key)!;

    expect(out.phases.map((p) => p.key)).toEqual(['package', 'material', 'release', 'build', 'inspection', 'test', 'fat', 'databook', 'shipping']);
    expect(out.totals).toMatchObject({ orders: 4, ordersWaiting: 2, units: 3, blocked: 2, shipped30: 7 });
    expect(at('package')).toMatchObject({ of: 'orders', count: 1, waitsOn: [{ role: 'Production supervisor', count: 1 }] });
    expect(at('material')).toMatchObject({ of: 'orders', count: 1, blocked: 1 });
    expect(at('build')).toMatchObject({ of: 'units', count: 2, blocked: 1, stages: [{ code: 'PCA', units: 2 }] });
    // the stopped unit is listed before the one in work
    expect(at('build').items.map((i) => i.serialNo)).toEqual(['A2', 'A1']);
    // the step in work is named in Arabic on an Arabic screen
    expect(at('build').items[1].gate).toMatchObject({ key: 'working', i18n: { vars: { '2': { ar: 'تجميع الهيكل' } } } });
    expect(at('fat').items.map((i) => i.serialNo)).toEqual(['B1']);
    // an archived unit stands nowhere in the cycle
    expect(out.phases.flatMap((p) => p.items).some((i) => i.serialNo === 'B0')).toBe(false);
    expect(out.durations.total).toBe(12);
    expect(['100', '200']).toContain(out.follow?.jobNo);
  });

  it('is refused without the right to read production', async () => {
    const svcNoRight = new JourneyService({} as never, null as never);
    await expect(svcNoRight.cycle({ id: 'x', role: 'OPERATOR', factoryId: 'f', permissions: [] })).rejects.toThrow('Missing permission production:read');
  });
});
