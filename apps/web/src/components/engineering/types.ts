import type { Tone } from '@/lib/swg';

export interface Named { name: string; nameAr?: string | null }
export type EcnStatus = 'DRAFT' | 'IMPACT_REVIEW' | 'APPROVED' | 'IMPLEMENTED' | 'CANCELLED';
export type Disposition = 'NOT_STARTED_ONLY' | 'REWORK' | 'USE_AS_IS' | 'SCRAP_REPLACE';
export type UnitState = 'not-started' | 'started' | 'shipped';

/** What happens to a unit, as the people on the floor say it. */
export const DISPOSITION_LABEL: Record<Disposition, string> = {
  NOT_STARTED_ONLY: 'Build to the new revision',
  REWORK: 'Rework',
  USE_AS_IS: 'Use as is',
  SCRAP_REPLACE: 'Scrap and replace',
};
export const DISPOSITION_HINT: Record<Disposition, string> = {
  NOT_STARTED_ONLY: 'Held until the change is implemented, then built to the new revision',
  REWORK: 'Held, and a rework order is raised on approval',
  USE_AS_IS: 'Goes on as it is',
  SCRAP_REPLACE: 'Held for quality to scrap and replace it',
};
export const STATE_LABEL: Record<UnitState, string> = { 'not-started': 'Not started', started: 'In work', shipped: 'Shipped' };

export const ECN_FLOW: EcnStatus[] = ['IMPACT_REVIEW', 'APPROVED', 'IMPLEMENTED'];
export const ECN_STATUS_LABEL: Record<EcnStatus, string> = {
  DRAFT: 'Draft', IMPACT_REVIEW: 'Impact review', APPROVED: 'Approved', IMPLEMENTED: 'Implemented', CANCELLED: 'Cancelled',
};
export const ECN_TONE: Record<EcnStatus, Tone> = { DRAFT: 'neutral', IMPACT_REVIEW: 'warn', APPROVED: 'info', IMPLEMENTED: 'good', CANCELLED: 'muted' };

export interface EcnRow {
  id: string; ecnNo: string; title: string; status: EcnStatus; tag: string | null; description: string | null;
  project: (Named & { code: string }) | null; requestedBy: Named | null; createdAt: string; approvedAt: string | null; implementedAt: string | null;
  units: number; activeHolds: number;
}
export interface EcnMay { raise: boolean; edit: boolean; approve: boolean }
export interface EcnList { scope: 'open' | 'closed'; counts: Partial<Record<EcnStatus, number>>; may: EcnMay; rows: EcnRow[] }

export interface EcnSource {
  type: 'ORDER' | 'UNIT' | 'DOCUMENT'; id: string; label: string;
  line: { id: string; tag: string; description: string | null; salesOrder: string; project: (Named & { code: string }) | null };
  orders: Array<{ id: string; orderNo: string; status: string; units: number; started: number }>;
}
export interface EcnForm { may: EcnMay; source: EcnSource | null; orders: Array<{ id: string; orderNo: string; status: string; tag: string; units: number }> }

export interface EcnHold { id: string; holdNo: string; status: string; reason: string }
export interface EcnUnit {
  id: string; serialNo: string; tag: string; status: string; state: UnitState;
  reached: { done: number; total: number; last: (Named & { opNo: number }) | null; current: (Named & { opNo: number; status: string }) | null };
  allowed: Disposition[]; suggested: Disposition; disposition: Disposition; decided: boolean; note: string | null;
  rework: { id: string; reworkNo: string; status: string; orderNo: string | null } | null;
  hold: EcnHold | null;
}
export interface EcnOrder {
  id: string; orderNo: string; jobNo: string | null; itemNo: string | null; status: string; prepStatus: string; released: boolean;
  bom: { revision: string; status: string; releasedAt: string | null } | null; hold: EcnHold | null; units: EcnUnit[];
}
export interface Ecn {
  id: string; ecnNo: string; title: string; reason: string | null; instruction: string | null; status: EcnStatus;
  source: { type: string; id: string } | null;
  line: { id: string; tag: string; description: string | null; salesOrder: string } | null;
  project: (Named & { code: string }) | null; requestedBy: Named | null; approvedBy: Named | null; implementedBy: Named | null;
  createdAt: string; approvedAt: string | null; effectiveFrom: string | null; implementedAt: string | null; cancelledReason: string | null;
  orders: EcnOrder[];
  counts: { orders: number; units: number; started: number; shipped: number; rework: number; reworkOpen: number; held: number };
  package: {
    revisions: Array<{ id: string; docNo: string; title: string; titleAr: string | null; type: string; revision: string; status: string; afcAt: string | null }>;
    boms: Array<{ orderNo: string; revision: string }>; ready: boolean; pending: number;
  };
  can: { edit: boolean; approve: boolean; implement: boolean; cancel: boolean; editPackage: boolean };
  signatures: Array<{ id: string; meaning: string; at: string; by: Named | null; reason: string | null; recordHash: string }>;
  history: Array<{ id: string; action: string; at: string; by: Named | null; after: Record<string, unknown> | null }>;
}
