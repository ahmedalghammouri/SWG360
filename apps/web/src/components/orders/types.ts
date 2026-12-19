/**
 * Shapes of the planning board: what GET /production/planning, /order-form
 * and /orders/:id/package answer, and the small helpers its screens share.
 */
import { fromDateTimeLocal, toFactoryDayKey } from '@/lib/datetime';
import { dateLocale } from '@/lib/swg';

export type HoldKind = 'QUALITY' | 'CUSTOMER' | 'MATERIAL' | 'ENGINEERING' | 'SAFETY';
export interface Named { name: string; nameAr?: string | null }

export interface OrderHold {
  id: string; holdNo: string; type: HoldKind; reason: string; since: string; by: Named | null;
  /** planning may lift it (a quality or safety hold is released from the quality screen) */
  planning: boolean;
}

export interface OrderCan {
  plan: boolean; start: boolean; tag: boolean; quantity: boolean; hold: boolean; resume: boolean;
  cancel: boolean; reopen: boolean; release: boolean; pkg: boolean; approvePkg: boolean;
}

export interface PackageState {
  bom: { revision: string; status: string; lineCount: number } | null;
  documents: number; approved: number; missing: string[]; supervisorApproved: boolean; ready: boolean;
}

export interface PlanOrder {
  id: string; orderNo: string; jobNo: string | null; itemNo: string | null; status: string; prepStatus: string; priority: number; quantity: number; orderType: string;
  plannedStart: string | null; plannedEnd: string | null; fatDate: string | null; releasedAt: string | null; completedAt: string | null; createdAt: string;
  tag: string | null; description: string | null; prifNo: string | null; title: string | null; fromErp: boolean;
  project: { code: string; name: string; nameAr?: string | null }; customer: Named; family: { code: string; name: string; nameAr?: string | null };
  routing: { code: string; version: number; status: string };
  units: Array<{ id: string; serialNo: string; tag: string | null; status: string }>; unitsOnHold: number; progress: number;
  onHold: boolean; holds: OrderHold[]; holdNote: string | null;
  copper: Array<{ cwoNo: string; status: string }>;
  package: PackageState | null;
  cancelled: { at: string; reason: string; by: Named | null } | null;
  can: OrderCan;
}

export interface PlanningMay { create: boolean; plan: boolean; hold: boolean; resume: boolean; cancel: boolean; release: boolean; pkg: boolean; approvePkg: boolean }
export type Scope = 'open' | 'done' | 'cancelled';
export interface Planning { scope: Scope; totals: Record<Scope, number>; may: PlanningMay; orders: PlanOrder[] }

export interface PackageSource { id: string; orderNo: string; tag: string | null; lines: number; approved: boolean }
export interface FormFamily {
  code: string; name: string; nameAr?: string | null; standard: string | null;
  routing: { code: string; version: number; status: string; steps: number; hours: number } | null;
  testPlan: { code: string; status: string } | null; itp: { code: string; version: number } | null;
  sources: PackageSource[];
}
export interface OrderForm {
  may: PlanningMay; maxQuantity: number; suggestedJobNo: string;
  projects: Array<{ code: string; name: string; nameAr?: string | null; customer: Named }>;
  families: FormFamily[];
  jobs: Array<{ jobNo: string; projectCode: string; items: string[]; next: string }>;
}

export interface BomLine { itemNo: string; description?: string | null; descriptionAr?: string | null; quantity: number; position?: string | null; section?: string | null; operationCode?: number | null; mustScan?: boolean; torqueNm?: number | null; notes?: string | null }
export interface WireLine { wireNo: string; fromTerminal: string; toTerminal: string; crossSectionMm2?: number | null; color?: string | null; markerText?: string | null; ferrule?: string | null; lengthMm?: number | null }
export interface PackageDoc {
  docNo: string; title: string; titleAr?: string | null; type: string; revision: string; status?: string; customerCode?: string | null; approvedRevision?: string | null; revisions?: number;
  /** the latest saved revision and its drawing file, which the steps of the unit open */
  revisionId?: string | null; file?: { id: string; originalName: string; mimeType: string; size: number } | null;
}
export interface Plate { position: string; designation: string; textEn: string; textAr?: string | null; quantity: number }
export interface OrderPackage {
  order: { id: string; orderNo: string; jobNo: string | null; itemNo: string | null; tag: string | null; status: string; prepStatus: string; family: { code: string; name: string; nameAr?: string | null }; quantity: number; packageApprovedAt: string | null };
  locked: 'released' | 'approved' | 'cancelled' | null; canEdit: boolean; canApprove: boolean;
  /** the approved engineering change the package is changed under, and whether the caller may raise one when it is locked */
  ecn: { id: string; ecnNo: string; title: string } | null; canRaiseEcn: boolean;
  routing: { code: string; version: number; status: string } | null; itp: { code: string; version: number; status: string } | null; testPlan: { code: string; version: number; status: string } | null;
  bom: { revision: string; status: string; releasedAt: string | null; lines: BomLine[]; wires: WireLine[] } | null;
  documents: PackageDoc[]; missingTypes: string[]; nameplates: Plate[];
  checklist: Array<{ type: string; title: string; status: string; isMandatory: boolean; revision: string | null; comment: string | null }>;
  sources: PackageSource[];
}

export interface HistoryEntry { id: string; action: string; at: string; by: Named | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null }

/** The note the API puts on a package item that is entered but still waits for Engineering. */
export const WAITING_APPROVAL = 'Not approved for construction yet';

export const HOLD_KINDS: Array<{ value: 'CUSTOMER' | 'MATERIAL' | 'ENGINEERING'; label: string; hint: string }> = [
  { value: 'CUSTOMER', label: 'Customer', hint: 'The customer asked to wait, or an approval or a payment is open' },
  { value: 'MATERIAL', label: 'Material', hint: 'Material or a bought-out part will not be here in time' },
  { value: 'ENGINEERING', label: 'Engineering', hint: 'A drawing or the design is being changed' },
];
export const holdKindLabel = (t: string) => ({ CUSTOMER: 'Customer hold', MATERIAL: 'Material hold', ENGINEERING: 'Engineering hold', QUALITY: 'Quality hold', SAFETY: 'Safety hold' }[t] ?? 'Hold');

export const PRIORITIES: Array<{ value: number; label: string }> = [
  { value: 1, label: 'First' }, { value: 2, label: 'High' }, { value: 3, label: 'Normal' }, { value: 4, label: 'Low' }, { value: 5, label: 'Last' },
];
export const priorityLabel = (p: number) => PRIORITIES.find((x) => x.value === p)?.label ?? 'Normal';
export const priorityTone = (p: number) => (p <= 1 ? 'bad' : p === 2 ? 'warn' : p === 3 ? 'neutral' : 'muted') as 'bad' | 'warn' | 'neutral' | 'muted';

/** The due date the schedule works to: the FAT date where one is booked, else the planned end. */
export const dueOf = (o: { fatDate: string | null; plannedEnd: string | null }) => o.fatDate ?? o.plannedEnd;

// ── dates typed as a day: the planned start is the start of that day at the plant, the due date its end

export const dayOf = (iso: string | null | undefined) => (iso ? toFactoryDayKey(iso) : '');
/** A date shown as its day at the plant ("28 Dec 2026"), whatever the time zone of the browser. */
export function fmtDay(iso: string | null | undefined) {
  const key = iso ? toFactoryDayKey(iso) : '';
  return key ? new Date(`${key}T12:00:00Z`).toLocaleDateString(dateLocale(), { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—';
}
export const startOfDay = (day: string) => fromDateTimeLocal(`${day}T00:00`).toISOString();
export const endOfDay = (day: string) => fromDateTimeLocal(`${day}T23:59`).toISOString();
export const DAY_MS = 86_400_000;
