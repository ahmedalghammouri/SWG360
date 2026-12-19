import type { IntegrationSystem } from '@prisma/client';

import { OUTBOUND_TYPES, payloadOf, type ErpAdapter } from './types';

/**
 * The ERP-neutral profile, used until the client picks its ERP: every MES
 * event goes out as it is, as JSON, to `<baseUrl>/swg360/events/<TYPE>`. Any
 * ERP or middleware (an iPaaS flow, a small bridge service) can take it from
 * there without a change in the MES.
 */
export const neutralAdapter: ErpAdapter = {
  system: 'GENERIC_ERP',
  label: 'ERP-neutral JSON events (ERP not chosen yet)',
  transport: 'rest',
  mapped: OUTBOUND_TYPES,
  map(m) {
    return { resource: `/swg360/events/${m.messageType}`, body: { messageType: m.messageType, source: 'SWG360', ...payloadOf(m) } };
  },
  async pull() { return null; },
};

/** Systems that are not an ERP (CAD, test sets, attendance): the event passes through as it is. */
export const passThrough = (system: IntegrationSystem): ErpAdapter => ({
  system,
  label: system,
  transport: 'none',
  mapped: [],
  map: (m) => ({ resource: m.messageType, body: payloadOf(m) }),
});
