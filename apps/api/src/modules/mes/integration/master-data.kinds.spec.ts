import { KINDS, MASTER_KINDS, idempotencyKey, normalise, stable } from './master-data.kinds';

describe('master data: normalise', () => {
  it('types each value and drops fields it does not know', () => {
    const r = normalise('items', [{ itemNo: 'CB-1', description: 'Breaker', uom: 'EA', tracking: 'serial', ratingA: '1,250', isActive: 'نعم', colour: 'red' }]);
    expect(r.problems).toEqual([]);
    expect(r.ignored).toEqual(['colour']);
    expect(r.records[0]).toEqual({ itemNo: 'CB-1', description: 'Breaker', uom: 'EA', tracking: 'SERIAL', ratingA: 1250, isActive: true });
  });

  it('names every problem by record and field, and keeps only the clean records', () => {
    const r = normalise('items', [
      { itemNo: 'A', description: 'ok', uom: 'EA' },
      { itemNo: 'B', uom: 'EA', tracking: 'BATCH' },
      { itemNo: 'A', description: 'twice', uom: 'EA' },
      'not a record',
    ]);
    expect(r.records.map((x) => x.itemNo)).toEqual(['A']);
    expect(r.problems).toEqual([
      { record: 2, field: 'description', code: 'REQUIRED' },
      { record: 2, field: 'tracking', code: 'NOT_ALLOWED', value: 'BATCH' },
      { record: 3, field: 'itemNo', code: 'DUPLICATE', value: 'A' },
      { record: 4, field: null, code: 'NOT_AN_OBJECT' },
    ]);
  });

  it('numbers records by their Excel row when given the rows', () => {
    const r = normalise('customers', [{ code: 'C1', name: 'x' }, { code: 'C2' }], [3, 7]);
    expect(r.numbers).toEqual([3]);
    expect(r.problems[0]).toMatchObject({ record: 7, field: 'name', code: 'REQUIRED' });
  });

  it('reads the skills of an employee from text or from a list', () => {
    const a = normalise('employees', [{ employeeNo: 'E1', name: 'Ali', skills: 'LV_WIRING:3, BUSBAR_TORQUE:2؛HV_TEST_AUTH' }]);
    const b = normalise('employees', [{ employeeNo: 'E1', name: 'Ali', skills: [{ skill: 'LV_WIRING', level: 3 }, 'BUSBAR_TORQUE:2', { code: 'HV_TEST_AUTH' }] }]);
    expect(a.problems).toEqual([]);
    expect(b.problems).toEqual([]);
    expect(a.records[0].skills).toEqual(b.records[0].skills);
    expect(b.records[0].skills).toEqual([{ skill: 'LV_WIRING', level: 3 }, { skill: 'BUSBAR_TORQUE', level: 2 }, { skill: 'HV_TEST_AUTH', level: 1 }]);
    const c = normalise('employees', [{ employeeNo: 'E2', name: 'Sara', skills: 'LV_WIRING:3، BUSBAR_TORQUE:2' }]);
    expect(c.records[0].skills).toEqual([{ skill: 'LV_WIRING', level: 3 }, { skill: 'BUSBAR_TORQUE', level: 2 }]);
    expect(normalise('employees', [{ employeeNo: 'E3', name: 'x', skills: 'A:1, A:2' }]).problems[0].code).toBe('BAD_SKILLS');
  });

  it('keys stock by item and location, and refuses a negative quantity', () => {
    const r = normalise('stock', [
      { itemNo: 'CB-1', location: 'WH-A', quantity: 4 },
      { itemNo: 'CB-1', location: 'WH-B', quantity: 0, warehouse: 'material' },
      { itemNo: 'CB-1', location: 'WH-A', quantity: 2 },
      { itemNo: 'CB-2', location: 'WH-A', quantity: -1 },
    ]);
    expect(r.records).toHaveLength(2);
    expect(r.records[1].warehouse).toBe('MATERIAL');
    expect(r.problems.map((p) => [p.record, p.code])).toEqual([[3, 'DUPLICATE'], [4, 'NEGATIVE']]);
  });

  it('describes every kind with a required key field', () => {
    for (const k of MASTER_KINDS) {
      const spec = KINDS[k];
      expect(spec.fields.find((f) => f.key === spec.key)?.required).toBe(true);
      for (const f of spec.fields) expect(f.help && f.helpAr).toBeTruthy();
    }
  });
});

describe('master data: idempotency key', () => {
  const rec = [{ code: 'C1', name: 'Acme' }];
  it('is the same for the same content, whatever the key order', () => {
    expect(idempotencyKey('f', 'customers', { records: [{ name: 'Acme', code: 'C1' }] })).toBe(idempotencyKey('f', 'customers', { records: rec }));
    expect(stable({ b: 1, a: [new Date('2026-01-01T00:00:00Z'), { y: 2, x: undefined }] })).toBe('{"a":["2026-01-01T00:00:00.000Z",{"y":2}],"b":1}');
  });
  it('changes with the content, the kind, the plant or the snapshot time', () => {
    const k = idempotencyKey('f', 'customers', { records: rec });
    expect(idempotencyKey('f', 'customers', { records: [{ code: 'C1', name: 'Acme Ltd' }] })).not.toBe(k);
    expect(idempotencyKey('g', 'customers', { records: rec })).not.toBe(k);
    expect(idempotencyKey('f', 'stock', { records: [], asOf: '2026-01-01' })).not.toBe(idempotencyKey('f', 'stock', { records: [], asOf: '2026-01-02' }));
  });
  it('uses the sender message id when there is one', () => {
    expect(idempotencyKey('f', 'items', { messageId: 'ERP-77', records: rec })).toBe('MD:f:items:id:ERP-77');
  });
});
