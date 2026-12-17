/** Shape of GET /twin (live digital twin, level T1). Plan coordinates are metres. */
export interface TwinRect { x: number; z: number; w: number; d: number }
export interface TwinSlot { id: string; x: number; z: number; facing: number; area: string }
export type StationState = 'running' | 'paused' | 'blocked' | 'andon' | 'down' | 'planned' | 'idle';

export interface TwinArea {
  id: string; code: string; name: string; nameAr: string | null; type: string; areaM2: number | null; craneT: number | null; restricted: boolean;
  rect: TwinRect; slots: Array<{ id: string; x: number; z: number; facing: number }>; units: number; held: number; running: number; attention: number;
  tools: Array<{ assetNo: string; name: string; status: string; due: string | null }>;
}
export interface TwinStation {
  id: string; code: string; name: string; nameAr: string | null; type: string; area: string; state: StationState; pos: { x: number; z: number } | null;
  current: Array<{ panelId: string; serial: string; opNo: number; name: string; nameAr: string | null; status: string; people: string[]; peopleAr: string[]; pct: number | null; blockedReason: string | null }>;
  andon: { reason: string; reasonAr: string | null; minutes: number; serial: string | null } | null;
  downtime: { reason: string | null; reasonAr: string | null; minutes: number } | null;
}
export interface TwinMachine {
  id: string; code: string; name: string; nameAr: string | null; type: string; area: string | null; status: string; pos: { x: number; z: number } | null; span: number | null;
  downtime: { reason: string | null; reasonAr: string | null; minutes: number } | null; nextPmDue: string | null;
}
export interface TwinUnit {
  id: string; serial: string; tag: string; status: string; jobNo: string | null; orderNo: string; project: { code: string; name: string } | null; plannedEnd: string | null;
  progress: number; opsDone: number; opsTotal: number;
  current: { opNo: number; name: string; nameAr: string | null; status: string; startedAt: string | null } | null;
  stage: { code: string; name: string; nameAr: string | null; color: string | null } | null;
  holds: Array<{ holdNo: string; reason: string }>;
  area: string | null; station: string | null; slot: TwinSlot | null;
  crew: { people: string[]; peopleAr: string[]; stations: string[]; step: { opNo: number; name: string; nameAr: string | null; status: string; pct: number | null } } | null;
}
export interface TwinState {
  generatedAt: string;
  scene: { id: string; name: string; level: string; factory: string | null; source: string; building: { w: number; d: number } };
  shift: { start: string; end: string; working: boolean; elapsedPct: number };
  kpis: { unitsInWork: number; running: number; paused: number; blocked: number; openAndon: number; stationsDown: number; onShift: number; working: number; doneToday: number };
  areas: TwinArea[];
  stations: TwinStation[];
  machines: TwinMachine[];
  units: TwinUnit[];
}

export type TwinPick =
  | { kind: 'unit'; id: string }
  | { kind: 'area'; code: string }
  | { kind: 'station'; id: string }
  | { kind: 'machine'; id: string };

/** Unit colour by status; any active hold wins. */
export const UNIT_COLOR: Record<string, string> = {
  RELEASED: '#0ea5e9', KITTED: '#0ea5e9', IN_ASSEMBLY: '#10b981', INSPECTED: '#14b8a6', IN_TEST: '#f59e0b',
  TESTED: '#06b6d4', FAT_PASSED: '#6366f1', RELEASED_FOR_DISPATCH: '#8b5cf6', ON_HOLD: '#e11d48',
};
export const HOLD_COLOR = '#e11d48';
export const unitColor = (u: Pick<TwinUnit, 'status' | 'holds'>) => (u.holds.length ? HOLD_COLOR : UNIT_COLOR[u.status] ?? '#94a3b8');

export const STATION_COLOR: Record<StationState, string> = {
  running: '#10b981', paused: '#f59e0b', blocked: '#e11d48', andon: '#e11d48', down: '#be123c', planned: '#0ea5e9', idle: '#94a3b8',
};
export const MACHINE_COLOR: Record<string, string> = { RUNNING: '#10b981', IDLE: '#94a3b8', DOWN: '#e11d48', MAINTENANCE: '#f59e0b' };
