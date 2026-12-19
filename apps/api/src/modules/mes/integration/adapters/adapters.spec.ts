import { IntegrationService } from '../../integration.service';
import { ADAPTERS, OUTBOUND_TYPES, adapterFor } from './index';
import fixtures from './oracle-mapping.fixtures.json';

/**
 * The Oracle mappings moved out of IntegrationService.map into one adapter per
 * ERP. The fixtures were written by the old IntegrationService.map before the
 * move (same payloads, both Oracle products, every message type and an
 * unknown one): what Oracle receives must not change by one field.
 */
describe('Oracle adapters keep the mapping they had inside IntegrationService', () => {
  const cases = Object.entries(fixtures.out).map(([k, expected]) => {
    const [system, messageType] = k.split('/');
    return { system, messageType, expected };
  });

  it('covers both Oracle products and every outbound message type', () => {
    expect(cases).toHaveLength(12);
    for (const t of OUTBOUND_TYPES) expect(cases.filter((c) => c.messageType === t)).toHaveLength(2);
  });

  it.each(cases)('$system $messageType is unchanged', ({ system, messageType, expected }) => {
    const payload = (fixtures.payloads as Record<string, Record<string, unknown>>)[messageType];
    const m = { system: system as 'ORACLE_EBS' | 'ORACLE_FUSION', messageType, payload: payload as never };
    expect(IntegrationService.map(m)).toEqual(expected);
    expect(adapterFor(m.system).map(m)).toEqual(expected);
  });

  it('maps every outbound message type of the workflows for both Oracle products', () => {
    for (const s of ['ORACLE_EBS', 'ORACLE_FUSION'] as const) expect([...ADAPTERS[s]!.mapped].sort()).toEqual([...OUTBOUND_TYPES].sort());
  });

  it('keeps EBS on its interface tables (no REST posting) and Fusion on REST', () => {
    expect(ADAPTERS.ORACLE_EBS!.transport).toBe('interface-table');
    expect(ADAPTERS.ORACLE_FUSION!.transport).toBe('rest');
    expect(IntegrationService.map({ system: 'ORACLE_FUSION', messageType: 'WORK_ORDER_RELEASE', payload: {} }).resource.startsWith('/')).toBe(true);
    expect(IntegrationService.map({ system: 'ORACLE_EBS', messageType: 'WORK_ORDER_RELEASE', payload: {} }).resource.startsWith('/')).toBe(false);
  });
});

describe('ERP-neutral adapter', () => {
  it('sends the MES event as it is, under one path per type', () => {
    const m = { system: 'GENERIC_ERP' as const, messageType: 'SHIP_CONFIRM', payload: { deliveryNumber: 'DLV-1', serials: ['A'] } };
    expect(IntegrationService.map(m)).toEqual({ resource: '/swg360/events/SHIP_CONFIRM', body: { messageType: 'SHIP_CONFIRM', source: 'SWG360', deliveryNumber: 'DLV-1', serials: ['A'] } });
  });

  it('passes a message to a system that is not an ERP through unchanged', () => {
    expect(IntegrationService.map({ system: 'CAD', messageType: 'BOM_REQUEST', payload: { a: 1 } })).toEqual({ resource: 'BOM_REQUEST', body: { a: 1 } });
    expect(adapterFor('CAD').transport).toBe('none');
  });

  it('has no polling yet for any ERP: pull answers null until endpoints are agreed', async () => {
    for (const a of Object.values(ADAPTERS)) expect(await a!.pull!('items', { endpoint: {} as never, since: null })).toBeNull();
  });
});
