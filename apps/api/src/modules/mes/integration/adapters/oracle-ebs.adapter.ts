import { payloadOf, type ErpAdapter } from './types';

/**
 * Oracle E-Business Suite: open interface tables, picked up by the EBS
 * concurrent programs (inventory transactions, WIP moves, WIP jobs, shipping).
 * Mapping moved here unchanged from IntegrationService.map.
 */
export const oracleEbsAdapter: ErpAdapter = {
  system: 'ORACLE_EBS',
  label: 'Oracle E-Business Suite (open interface tables)',
  transport: 'interface-table',
  mapped: ['MATERIAL_ISSUE_TO_WIP', 'MATERIAL_RETURN_FROM_WIP', 'OPERATION_COMPLETION', 'WORK_ORDER_RELEASE', 'SHIP_CONFIRM'],
  map(m) {
    const p = payloadOf(m);
    switch (m.messageType) {
      case 'MATERIAL_ISSUE_TO_WIP':
      case 'MATERIAL_RETURN_FROM_WIP':
        return { resource: 'MTL_TRANSACTIONS_INTERFACE', body: { SOURCE_CODE: 'SWG360', TRANSACTION_TYPE_ID: 35, ITEM_SEGMENT1: p.itemNumber, TRANSACTION_QUANTITY: -Number(p.quantity), TRANSACTION_SOURCE_NAME: p.workOrderNumber, SOURCE_LINE_ID: p.sourceTransactionId, PROCESS_FLAG: 1, TRANSACTION_MODE: 3 } };
      case 'OPERATION_COMPLETION':
        return { resource: 'WIP_MOVE_TXN_INTERFACE', body: { SOURCE_CODE: 'SWG360', WIP_ENTITY_NAME: p.workOrderNumber, FM_OPERATION_SEQ_NUM: p.operationSequence, TO_OPERATION_SEQ_NUM: Number(p.operationSequence) + 10, TRANSACTION_QUANTITY: p.quantity, PROCESS_PHASE: 1, PROCESS_STATUS: 1 } };
      case 'WORK_ORDER_RELEASE':
        return { resource: 'WIP_JOB_SCHEDULE_INTERFACE', body: { JOB_NAME: p.workOrderNumber, STATUS_TYPE: 3, LOAD_TYPE: 3, START_QUANTITY: p.quantity } };
      case 'SHIP_CONFIRM':
        return { resource: 'WSH_DELIVERIES (ship confirm API)', body: { DELIVERY_NAME: p.deliveryNumber, SERIALS: p.serials } };
      default:
        return { resource: m.messageType, body: p };
    }
  },
  // Pulling from EBS needs a database link or a REST layer the client's Oracle team has not opened yet.
  async pull() { return null; },
};
