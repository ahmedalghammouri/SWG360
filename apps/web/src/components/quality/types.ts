/**
 * The quality control centre as the API answers it (GET /quality/centre), and
 * the words the screens use for its kinds and states.
 */
type Person = { id: string; name: string; nameAr?: string | null } | null;

export interface QueueItem {
  kind: 'disposition' | 'close' | 'rework' | 'hold-point' | 'iqc' | 'capa' | 'action';
  id: string; ref: string; title: string; since: string; link: string; urgent: boolean; mine: boolean;
}

export interface CentreNcr {
  id: string; ncrNo: string; title: string; description: string | null; source: string; severity: string; status: string; disposition: string | null;
  createdAt: string; updatedAt: string; ageDays: number; activeHolds: number;
  panel: { id: string; serialNo: string; tag: string } | null; inventoryUnit: { id: string; lotNo: string | null; serialNo: string | null } | null;
  item: { itemNo: string } | null; supplier: { name: string; nameAr: string | null } | null; defectCode: { code: string; name: string; nameAr: string | null } | null;
  raisedBy: Person; capa: { id: string; capaNo: string } | null; reworkOrders: Array<{ reworkNo: string; status: string }>;
}

export interface CentreHold {
  id: string; holdNo: string; type: string; target: string; reason: string; status: string; createdAt: string; releasedAt: string | null; releaseNote: string | null;
  panel: { id: string; serialNo: string; tag: string } | null; productionOrder: { id: string; orderNo: string } | null;
  inventoryUnit: { id: string; lotNo: string | null; serialNo: string | null; item: { itemNo: string } } | null; item: { itemNo: string } | null;
  operation: { opNo: number; name: string; nameAr: string | null; panel: { serialNo: string } } | null; ncr: { id: string; ncrNo: string; status: string } | null;
  ncrId: string | null; placedBy: Person; releasedBy: Person;
}

export interface CentreHoldPoint {
  id: string; opNo: number; name: string; nameAr: string | null; status: string; startedAt: string | null; performedById: string | null; performedBy: Person;
  panel: { id: string; serialNo: string; tag: string; productionOrder: { orderNo: string } }; station: { code: string; name: string; nameAr: string | null } | null;
}

export interface CentreRework {
  id: string; reworkNo: string; instruction: string; status: string; createdAt: string; ncrId: string | null;
  panel: { id: string; serialNo: string; tag: string }; ncr: { id: string; ncrNo: string } | null; productionOrder: { orderNo: string } | null;
}

export interface CentreCapa {
  id: string; capaNo: string; title: string; status: string; dueDate: string | null; closedAt: string | null; rootCause: string | null; createdAt: string;
  owner: Person; ownerId: string | null; ncrs: number; overdue: boolean; actions: { total: number; open: number; overdue: number };
}

export interface CentreIqc {
  id: string; serialNo: string | null; lotNo: string | null; createdAt: string;
  item: { itemNo: string; description: string; descriptionAr: string | null }; supplier: { name: string; nameAr: string | null } | null;
}

export interface Centre {
  scope: 'open' | 'closed';
  can: { raise: boolean; approve: boolean; verify: boolean; rework: boolean; capa: boolean; iqc: boolean; hold: string[]; trace: boolean };
  counts: null | {
    openNcrs: number; critical: number; awaitingDisposition: number; awaitingClose: number; activeHolds: number; holdsByType: Record<string, number>; unitsOnHold: number;
    holdPoints: number; iqc: number; rework: number; reworkToVerify: number; capasOpen: number; capasOverdue: number; actionsOverdue: number; closed90: number; mine: number;
  };
  queue: QueueItem[];
  ncrs: CentreNcr[]; holds: CentreHold[]; holdPoints: CentreHoldPoint[]; rework: CentreRework[]; capas: CentreCapa[]; iqc: CentreIqc[];
  defects: { days: number; total: number; byCode: Array<{ code: string | null; name: string | null; nameAr: string | null; count: number }>; bySource: Array<{ source: string; count: number }> };
}

export interface QualityForm {
  defectCodes: Array<{ id: string; code: string; name: string; nameAr: string | null; category: string | null; severity: string }>;
  people: Array<{ id: string; name: string; nameAr: string | null; role: string }>;
  suppliers: Array<{ id: string; code: string; name: string; nameAr: string | null }>;
  can: Centre['can'];
}

export const NCR_SOURCES = ['IN_PROCESS', 'IQC', 'TEST', 'FAT', 'CUSTOMER', 'SUPPLIER', 'AUDIT', 'VISION'] as const;
export const SOURCE_LABEL: Record<string, string> = {
  IN_PROCESS: 'On the floor', IQC: 'Incoming inspection', TEST: 'Test bay', FAT: 'Factory acceptance', CUSTOMER: 'Customer', SUPPLIER: 'Supplier', AUDIT: 'Audit', VISION: 'AI vision',
};
export const SEVERITIES = [
  { value: 'MINOR', label: 'Minor', hint: 'No effect on safety or function' },
  { value: 'MAJOR', label: 'Major', hint: 'Function or a requirement is affected' },
  { value: 'CRITICAL', label: 'Critical', hint: 'Safety, or the unit must not leave' },
] as const;

/** Every kind of hold, and what it is for. Who may place which is answered by the API (can.hold). */
export const HOLD_TYPES = [
  { value: 'QUALITY', label: 'Quality', hint: 'A nonconformance or a doubt about the product' },
  { value: 'MATERIAL', label: 'Material', hint: 'Material missing, damaged or suspect' },
  { value: 'ENGINEERING', label: 'Engineering', hint: 'Drawing, BOM or change awaited' },
  { value: 'SAFETY', label: 'Safety', hint: 'Unsafe to work on' },
  { value: 'CUSTOMER', label: 'Customer', hint: 'The customer asked to stop' },
] as const;
export const holdTypeLabel = (t: string) => HOLD_TYPES.find((h) => h.value === t)?.label ?? t;

export const TARGET_LABEL: Record<string, string> = { PANEL: 'Unit', PRODUCTION_ORDER: 'Work order', INVENTORY_UNIT: 'Lot or serial', ITEM: 'Item', OPERATION: 'Step' };

export const QUEUE_LABEL: Record<QueueItem['kind'], string> = {
  disposition: 'Decide the disposition', close: 'Verify and close', rework: 'Rework to do', 'hold-point': 'Hold point to verify', iqc: 'Incoming inspection', capa: 'CAPA', action: 'CAPA action',
};

export const CAPA_FLOW = ['OPEN', 'ROOT_CAUSE', 'ACTION', 'VERIFICATION', 'CLOSED'] as const;
export const CAPA_STEP: Record<string, string> = { OPEN: 'Find the root cause', ROOT_CAUSE: 'Plan the actions', ACTION: 'Actions in work', VERIFICATION: 'Check they worked', CLOSED: 'Closed' };

/** The record a hold stops, as one short reference. */
export const holdTargetRef = (h: CentreHold) =>
  h.panel?.serialNo ?? h.productionOrder?.orderNo ?? h.inventoryUnit?.lotNo ?? h.inventoryUnit?.serialNo ?? h.item?.itemNo ?? (h.operation ? `${h.operation.panel.serialNo} · ${h.operation.opNo}` : '—');

/** What the targets search answers (GET /quality/targets). */
export interface Targets {
  panels: Array<{ id: string; serialNo: string; tag: string; status: string; productionOrder: { orderNo: string }; panelOperations: Array<{ id: string; opNo: number; name: string; nameAr: string | null; status: string }> }>;
  orders: Array<{ id: string; orderNo: string; status: string; quantity: number }>;
  units: Array<{ id: string; lotNo: string | null; serialNo: string | null; status: string; iqcStatus: string; item: { id: string; itemNo: string; description: string }; supplier: { id: string; name: string } | null }>;
  items: Array<{ id: string; itemNo: string; description: string; descriptionAr: string | null }>;
}

export type TargetKind = 'PANEL' | 'PRODUCTION_ORDER' | 'INVENTORY_UNIT' | 'ITEM';
export interface Target { kind: TargetKind; id: string; ref: string; detail: string; status?: string; itemId?: string; supplierId?: string; steps?: Targets['panels'][number]['panelOperations'] }
