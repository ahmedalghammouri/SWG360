import { payloadOf, type ErpAdapter } from './types';

const FSCM = '/fscmRestApi/resources/11.13.18.05';

/**
 * Oracle Fusion Cloud SCM: REST resources of the manufacturing, inventory and
 * shipping modules. Mapping moved here unchanged from IntegrationService.map.
 */
export const oracleFusionAdapter: ErpAdapter = {
  system: 'ORACLE_FUSION',
  label: 'Oracle Fusion Cloud SCM (REST)',
  transport: 'rest',
  mapped: ['MATERIAL_ISSUE_TO_WIP', 'MATERIAL_RETURN_FROM_WIP', 'OPERATION_COMPLETION', 'WORK_ORDER_RELEASE', 'SHIP_CONFIRM'],
  map(m) {
    const p = payloadOf(m);
    switch (m.messageType) {
      case 'MATERIAL_ISSUE_TO_WIP':
      case 'MATERIAL_RETURN_FROM_WIP':
        return { resource: `${FSCM}/inventoryStagedTransactions`, body: { TransactionTypeName: m.messageType.endsWith('WIP') && m.messageType.includes('ISSUE') ? 'Work Order Issue' : 'Work Order Return', ItemNumber: p.itemNumber, TransactionQuantity: p.quantity, WorkOrderNumber: p.workOrderNumber, SerialNumber: p.serialNumber, LotNumber: p.lotNumber, SourceCode: 'SWG360', SourceLineId: p.sourceTransactionId } };
      case 'OPERATION_COMPLETION':
        return { resource: `${FSCM}/operationTransactions`, body: { WorkOrderNumber: p.workOrderNumber, OperationSequenceNumber: p.operationSequence, TransactionQuantity: p.quantity, TransactionType: 'COMPLETE', SourceSystemCode: 'SWG360' } };
      case 'WORK_ORDER_RELEASE':
        return { resource: `${FSCM}/workOrders`, body: { WorkOrderNumber: p.workOrderNumber, WorkOrderStatusCode: 'RELEASED' } };
      case 'SHIP_CONFIRM':
        return { resource: `${FSCM}/shipmentLines`, body: { Shipment: p.deliveryNumber, SerialNumbers: p.serials, ActualShipDate: p.shipDate } };
      default:
        return { resource: m.messageType, body: p };
    }
  },
  // The Fusion item, customer and on-hand resources are known, but the client's integration user and its scope are not granted yet (G-02).
  async pull() { return null; },
};
