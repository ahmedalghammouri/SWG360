import { departmentOf, type InboxItem, sortInbox } from './inbox.service';
import { JourneyService } from './journey.service';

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
