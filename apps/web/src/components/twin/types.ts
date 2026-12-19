/**
 * Shapes of the digital-twin API: the live status (level T1) of GET /twin,
 * GET /twin/layout and GET /twin/replay, and the forecast and scenarios (T3, T2)
 * of GET and POST /twin/forecast. Plan coordinates are metres:
 * x to the right, z down the page, origin at the top-left of the building.
 */
export interface TwinRect { x: number; z: number; w: number; d: number }
export type SlotKind = 'two-rows' | 'one-row' | 'side' | 'none';
export interface TwinSlot { id: string; x: number; z: number; /** direction the front door faces, radians about the vertical axis */ facing: number }
export interface UnitSlot extends TwinSlot { kind: 'position' | 'extra' | 'kit'; area: string }
export interface TwinPos { x: number; z: number; /** rotation about the vertical axis, degrees */ r?: number }
export type StationState = 'running' | 'paused' | 'blocked' | 'andon' | 'down' | 'planned' | 'idle';
export type FactTone = 'good' | 'warn' | 'bad' | 'info';
export type AlertSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type AlertKind = 'hold' | 'lot-hold' | 'andon' | 'machine-down' | 'blocked' | 'shortage' | 'safety' | 'permit' | 'ncr' | 'late' | 'finding' | 'calibration' | 'maintenance';

export interface TwinFact { k: string; v: number | string; tone?: FactTone }
/** A share of an area for the floor heat map: n of `of` as a whole percentage, and what is counted. */
export interface AreaShare { n: number; of: number; pct: number; basis: 'positions' | 'machines' | 'units' | 'oee' }
/** OEE today and its three factors (Availability × Performance × Quality). */
export interface TwinOee { oee: number | null; availability: number | null; performance: number | null; quality: number | null }
export interface TwinInfoRow { code: string; text: string; textAr?: string | null; status?: string | null; link?: string | null }

export interface TwinArea {
  id: string; code: string; name: string; nameAr: string | null; type: string; areaM2: number | null; craneT: number | null; restricted: boolean;
  rect: TwinRect; slotKind: SlotKind; positions: number;
  units: number; held: number; people: number; running: number; attention: number; energised: boolean;
  /** How full the area is: units against unit positions, or running machines against machines. */
  load: AreaShare | null;
  /** Share of its units that are late, on hold or blocked, or of its machines that are down. */
  delay: AreaShare | null;
  /** OEE today of the department that works in this bay (mechanical, electrical or copper), when it is one. */
  oee?: AreaShare | null;
  oeeDept?: string | null;
  tools: Array<{ assetNo: string; name: string; status: string; due: string | null }>;
  facts: TwinFact[]; rows: TwinInfoRow[];
}

export interface TwinStation {
  id: string; code: string; name: string; nameAr: string | null; type: string; area: string; state: StationState; capacity: number | null; loadToday: number | null;
  pos: Required<TwinPos> | null;
  current: Array<{ panelId: string; serial: string; opNo: number; name: string; nameAr: string | null; status: string; people: string[]; peopleAr: string[]; pct: number | null; blockedReason: string | null }>;
  next: Array<{ serial: string; opNo: number; name: string; nameAr: string | null; start: string | null }>;
  andon: { id: string; status: string; reason: string; reasonAr: string | null; minutes: number; serial: string | null } | null;
  downtime: { reason: string | null; reasonAr: string | null; minutes: number } | null;
  /** Live OEE of the workstation as a work centre (mechanical and electrical). */
  oee?: TwinOee | null;
}

export interface TwinMachine {
  id: string; code: string; name: string; nameAr: string | null; type: string; make: string | null; area: string | null; status: string;
  pos: Required<TwinPos> | null; span: number | null;
  downtime: { id: string; kind: string; reason: string | null; reasonAr: string | null; note: string | null; since: string; minutes: number } | null;
  job: { cwoId: string; cwoNo: string; step: string; stepAr: string | null; qty: number; since: string | null; operator: string | null; operatorAr: string | null } | null;
  queue: Array<{ cwoId: string; cwoNo: string; step: string; stepAr: string | null }>;
  nextPmDue: string | null;
  /** OEE of the machine today so far (copper machines). */
  oee?: TwinOee | null;
}

export interface TwinUnit {
  id: string; serial: string; tag: string; status: string; jobNo: string | null; orderNo: string; priority: number | null;
  project: { code: string; name: string } | null; plannedEnd: string | null; ratedVoltageV: number | null; ratedCurrentA: number | null;
  progress: number; opsDone: number; opsTotal: number;
  current: { opNo: number; name: string; nameAr: string | null; step: string | null; status: string; startedAt: string | null; blockedReason: string | null } | null;
  next: { opNo: number; name: string; nameAr: string | null; step: string | null } | null;
  stage: { code: string; name: string; nameAr: string | null; color: string | null } | null;
  holds: Array<{ holdNo: string; reason: string; type: string | null }>;
  ncrs: Array<{ id: string; ncrNo: string; title: string; severity: string }>;
  findings: number; snags: number; late: boolean; lateDays: number; startedAt: string | null; daysInPlant: number | null;
  area: string | null; station: string | null; staged: boolean; slot: UnitSlot | null;
  testing: boolean;
  packing: { status: string; started: boolean; packed: boolean } | null;
  crew: { people: string[]; peopleAr: string[]; stations: string[] } | null;
}

export interface TwinPerson {
  id: string; no: string; name: string; nameAr: string | null; department: string | null; jobTitle: string | null; team: string | null;
  state: 'working' | 'rework' | 'waiting' | 'idle' | 'off'; onShift: boolean; clockIn: string | null;
  at: { kind: 'unit' | 'machine' | 'area'; id: string; code: string }; area: string | null; pos: { x: number; z: number } | null;
  task: { serial: string; opNo: number | null; name: string; nameAr: string | null; minutes: number | null; type: string; reason: string | null; reasonAr: string | null } | null;
}

/**
 * A team's tablet: it goes with the team leader, else with a member at work,
 * else it rests on its charging dock in the team's area.
 */
export interface TwinTeam {
  id: string; code: string; name: string; area: string | null; device: string;
  members: number; onShift: number; working: number;
  /** the person who carries the tablet now; null when it is on its dock */
  carrier: string | null; carrierName: string | null; carrierNameAr: string | null;
  dock: { x: number; z: number } | null;
  /** serials of the units the team is on now */
  units: string[];
}

export interface TwinCamera { id: string; code: string; name: string; purpose: string; area: string | null; pos: { x: number; z: number } | null; privacyOk: boolean; look: { x: number; z: number } | null }
export interface TwinZone { id: string; code: string; name: string; area: string | null; requiresPermit: boolean; active: boolean }
export interface TwinAlert {
  id: string; kind: AlertKind; severity: AlertSeverity; subject: string; text: string | null; textAr?: string | null; since: string | null;
  target: { kind: 'unit' | 'machine' | 'station' | 'area'; id: string; area: string | null }; link: string | null;
}

export interface TwinState {
  generatedAt: string;
  /** OEE of each department today so far and over its KPI period. */
  oee?: { at: string; day: string; isToday: boolean; departments: Array<TwinOee & { department: string; code: string; target: number | null; targetText: string | null; status: string; period: TwinOee & { days: number } }> } | null;
  scene: {
    id: string; name: string; level: string; factory: string | null; factoryAr: string | null;
    building: { w: number; d: number; h: number };
    layout: { source: 'default' | 'editor' | 'dxf'; rev: string; file: string | null; underlay: number };
    canEdit: boolean; canMove: boolean;
    /** the area this user's twin opens on, and where that comes from; null for whoever looks after the whole plant */
    home?: { area: string; by: 'assigned' | 'team' | 'department' } | null;
  };
  shift: { start: string; end: string; working: boolean; elapsedPct: number; timeZone?: string };
  kpis: {
    unitsInWork: number; running: number; paused: number; blocked: number; openAndon: number; stationsDown: number; onShift: number; working: number; doneToday: number;
    onHold: number; late: number; machinesDown: number; alerts: number; waiting?: number; idle?: number; earnedH?: number; plannedTodayH?: number;
  };
  areas: TwinArea[];
  stations: TwinStation[];
  machines: TwinMachine[];
  units: TwinUnit[];
  people: TwinPerson[];
  /** the team tablets: who carries each one, or where it is docked */
  teams?: TwinTeam[];
  cameras: TwinCamera[];
  zones: TwinZone[];
  alerts: TwinAlert[];
  /** real 3D models and the site scan, each with its placement on the plan */
  models?: TwinModel[];
}

// ─────────────────────────────────────────────────────────── real 3D models

/** What a model stands for: the building, a machine, any other object, or a scan of the site. */
export type ModelKind = 'building' | 'equipment' | 'object' | 'scan';
/** GLB for models; Gaussian splat files for the scan. */
export type ModelFormat = 'glb' | 'ply' | 'spz' | 'splat' | 'ksplat' | 'sog';
export interface TwinModel {
  id: string; name: string; kind: ModelKind; format: ModelFormat;
  /** code of the machine the model stands for, and of the area it is in */
  machine: string | null; area: string | null;
  file: string; size: number;
  /** changes when the file changes */
  rev: string;
  /**
   * Placement on the plan in metres: x to the east, z to the south from the
   * north-west corner, y up. For equipment that stands for a machine these are
   * measured from the machine's own place on the layout.
   */
  x: number; y: number; z: number;
  /** degrees: ry turns the model on the plan, clockwise seen from above; rx and rz set which way is up in the file */
  rx: number; ry: number; rz: number;
  /** 1 for a file in metres, 0.001 for millimetres */
  scale: number;
  visible: boolean;
  /** shown in place of what the system draws there */
  replace: boolean;
  /** how solid a scan is drawn, 0.1 to 1 */
  opacity: number;
  /** seen from above, the model is cut open at this height in metres; null shows it whole */
  cut: number | null;
  note: string | null;
  uploadedAt: string; uploadedBy: string | null;
}
/** The list of models with what the server accepts. */
export interface TwinModels { models: TwinModel[]; maxBytes: number; partBytes: number; usedBytes: number; freeBytes: number | null; canEdit: boolean }
/** The part of a model's record that says where it stands. */
export type ModelPlace = Pick<TwinModel, 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz' | 'scale'>;

// ─────────────────────────────────────────────────────────── layout

export interface LayoutArea extends TwinRect { slots: SlotKind }
export interface PlantLayout {
  version: 1;
  source: 'default' | 'editor' | 'dxf';
  building: { w: number; d: number; h: number };
  areas: Record<string, LayoutArea>;
  machines: Record<string, TwinPos>;
  stations: Record<string, TwinPos>;
  /** Lines of the imported drawing: each entry is x1, z1, x2, z2, ... */
  underlay: number[][];
  file?: { attachmentId: string | null; name: string; units: string; importedAt: string; by: string | null } | null;
  updatedAt?: string | null;
  updatedBy?: string | null;
}
export interface TwinLayout {
  layout: PlantLayout;
  slots: Record<string, TwinSlot[]>;
  isDefault: boolean;
  canEdit: boolean;
  areas: Array<{ code: string; name: string; nameAr: string | null; type: string; areaM2: number | null }>;
  machines: Array<{ code: string; name: string; nameAr: string | null; type: string; area?: string | null }>;
  stations: Array<{ code: string; name: string; nameAr: string | null; type: string; area?: string | null }>;
}
export interface DxfImport {
  committed: boolean; fileName: string;
  units: string; unitsFrom: 'header' | 'note' | 'size' | 'given';
  extent: { w: number; d: number };
  matched: Array<{ code: string; name: string; label: string; by: 'text' | 'layer'; rect: TwinRect; m2: number; masterM2: number | null; deltaPct: number | null }>;
  unmatched: Array<{ code: string; name: string }>;
  machines: string[]; stations: string[]; underlayLines: number; warnings: string[];
  layout: PlantLayout;
}

// ─────────────────────────────────────────────────────────── replay

export interface ReplaySpan { from: string; to: string }
export interface TwinReplay {
  /** the day replayed, or the last day of several */
  date: string; timeZone: string; from: string; to: string; live: boolean;
  /** first day of the window and how many days it holds (1 for a day, 7 for a week) */
  first?: string; span?: number;
  shift: { start: string; end: string } | null;
  /** working hours of each day of the window */
  shifts?: Array<{ date: string; start: string; end: string }>;
  days: string[];
  units: Array<{
    id: string; serial: string; tag: string; jobNo: string | null; total: number; done0: number;
    stays: Array<ReplaySpan & { area: string; slot: TwinSlot }>;
    ops: Array<ReplaySpan & { opNo: number; name: string; nameAr: string | null; done: boolean }>;
    holds: Array<ReplaySpan & { reason: string }>;
  }>;
  people: Array<{
    id: string; no: string; name: string; nameAr: string | null; department: string | null; home: string | null; homePos: { x: number; z: number } | null;
    in: string | null; out: string | null;
    /** when the person was on the floor during the window */
    present?: ReplaySpan[];
    work: Array<ReplaySpan & { unitId: string | null; machineId: string | null; label: string; labelAr: string | null; subject: string; type: string; pos: { x: number; z: number } | null }>;
  }>;
  machines: Array<{ id: string; code: string; runs: Array<ReplaySpan & { cwoNo: string; step: string; stepAr: string | null }>; down: Array<ReplaySpan & { reason: string | null; reasonAr: string | null }> }>;
  events: Array<{ t: string; kind: ReplayEventKind; subject: string; text?: string | null; textAr?: string | null; unitId?: string | null; area?: string | null; machineId?: string | null }>;
}
export type ReplayEventKind = 'move' | 'start' | 'done' | 'hold' | 'release' | 'andon' | 'ncr' | 'down' | 'up' | 'safety' | 'test' | 'tested' | 'fat' | 'fat-closed'
  /** only in a forecast: a unit of a planned order comes onto the floor, a unit is finished, a unit ships, an order is done, an order's planned end passes */
  | 'enter' | 'finish' | 'leave' | 'order' | 'due';

// ─────────────────────────────────────────────────────────── forecast (T3) and scenarios (T2)

/** One change of a what-if scenario. */
export type ForecastChange =
  | { kind: 'crew'; station: string; delta: number }
  | { kind: 'overtime'; area?: string | null; hours: number; saturday?: boolean; days?: number }
  | { kind: 'down'; station?: string; machine?: string; days: number }
  | { kind: 'delay'; order: string; days: number }
  | { kind: 'hold'; unit: string; days: number }
  | { kind: 'release'; unit: string }
  | { kind: 'priority'; order: string; priority: number }
  | { kind: 'order'; family: string; quantity: number; start?: string; due?: string };
/** What holds a step back: a hold, late material, a date it was put off to, the busbar set, the booked test date, or a busy station. */
export type ForecastWhy = 'hold' | 'material' | 'delay' | 'busbars' | 'fat' | 'queue';
export interface ForecastDates {
  /** most likely finish, the earliest that is likely, and the date reached in 8 of 10 runs */
  finish: string; early: string; safe: string; due: string | null;
  late: boolean; atRisk: boolean;
  /** chance of finishing after the due date, in per cent */
  risk: number;
  slackDays: number | null;
  /** in a scenario: days later (+) or earlier (−) than as things stand */
  deltaDays?: number | null;
}
export interface ForecastUnit extends ForecastDates {
  id: string; serial: string; tag: string | null; jobNo: string | null; orderId: string; orderNo: string; area: string | null; status: string;
  remainingHours: number; queueHours: number;
  waiting: Array<{ why: ForecastWhy; until: string; station?: string | null }>;
  steps: Array<{ opNo: number; step: string | null; name: string; nameAr: string | null; station: string | null; area: string | null; start: string; end: string; live: boolean; queueMin: number; why: Exclude<ForecastWhy, 'queue'> | null }>;
}
export interface ForecastOrder extends ForecastDates {
  id: string; orderNo: string; jobNo: string | null; project: string | null; customer: string | null; customerAr: string | null; family: string | null;
  units: number; released: boolean; isNew?: boolean; priority: number;
  /** where the order's units wait longest for a free station or a free qualified person */
  waitsAt?: { station: string; stations: string[]; area: string; hours: number; people: boolean } | null;
}
export interface ForecastKpis { units: number; orders: number; late: number; atRisk: number; onTime: number; lastFinish: string | null; remainingHours: number; lateDays: number }
export interface ForecastAssumption { code: string; subject?: string | null; values?: Record<string, string | number | null> }
/** The days ahead in the shape of a replay, so the same scene plays them. */
export interface ForecastPlay extends Omit<TwinReplay, 'units' | 'people'> {
  forecast: true;
  units: Array<Omit<TwinReplay['units'][number], 'ops' | 'tag'> & {
    tag: string | null; orderNo: string;
    /** a unit of an order not released yet: it comes onto the floor when the plan starts it */
    planned: boolean;
    due: string | null; finish: string | null; leave: string | null;
    ops: Array<TwinReplay['units'][number]['ops'][number] & { step: string | null; station: string | null }>;
  }>;
  /** one figure for the crew of each station and machine the plan has work for: the plan names no people */
  people: Array<TwinReplay['people'][number] & { crew: true; station: string | null; machine: string | null }>;
}
export interface TwinForecast {
  generatedAt: string; timeZone: string; level: 'T3';
  /** how many times the plant was run to find the range of each date */
  runs: number;
  horizon: { from: string; to: string };
  changes: ForecastChange[];
  kpis: ForecastKpis;
  orders: ForecastOrder[];
  units: ForecastUnit[];
  stations: Array<{ id: string; code: string; area: string; capacity: number; utilization: number; queueHours: number; waiting: number }>;
  areas: Array<{ code: string; utilization: number; queueHours: number; waiting: number }>;
  /** stations of one kind in one area share their work; the hours units wait are counted for the group */
  groups: Array<{ stations: string[]; area: string; crews: number; utilization: number; queueHours: number; waiting: number }>;
  /** the group of stations where units wait longest for a free crew; station is the one a crew is added to when that is tried */
  bottleneck: { station: string; stations: string[]; area: string; crews: number; queueHours: number; utilization: number; waiting: number; gain: { unitDays: number; orders: number; lastFinish: string | null } | null } | null;
  waits: Array<{ why: ForecastWhy; hours: number }>;
  fats: Array<{ fatNo: string; round: number; at: string; units: number; ready: number; lateDays: number; atRisk: boolean; serials: string[] }>;
  assumptions: ForecastAssumption[];
  calibration: {
    operations: number; days: number; factor: number; handoverMin: number; unitSpread: number; holds: number; holdHours: number | null;
    steps: Array<{ step: string | null; name: string; n: number; factor: number; handoverMin: number }>;
    pattern: { whole: boolean; runOnMin: number; throughBreak: boolean; steps: number };
    margin: { forecasts: number; safePct: number; earlyPct: number } | null;
    waitMin: number;
  };
  options: {
    families: Array<{ code: string; name: string; nameAr: string | null }>;
    machines: Array<{ code: string; name: string; nameAr: string | null }>;
    areas: Array<{ code: string; name: string; nameAr: string | null }>;
    held: string[];
  };
  /** in a scenario: the key figures as things stand, to set the scenario against */
  compare?: { kpis: ForecastKpis; bottleneck: string | null; bottleneckStations: string[] };
  canSave: boolean;
  play?: ForecastPlay;
}
export interface TwinScenario {
  id: string; name: string; note: string | null; changes: ForecastChange[];
  result: { at: string; kpis: ForecastKpis; base: ForecastKpis | null; bottleneck: string | null } | null;
  createdAt: string; createdBy: string | null;
}
interface ForecastErrors { n: number; meanAbsDays: number | null; biasDays: number | null; within1: number | null; within2: number | null }
interface ForecastWorkErrors { meanAbsHours: number | null; biasHours: number | null; sameDay: number | null }
export interface ForecastAccuracy {
  /** forecasts kept day by day, against the day each unit really finished */
  record: ForecastErrors & { kept: number; units: number; safeHeld: number | null };
  /** the forecast rebuilt at past moments from what was known then, beside the plan at standard times */
  backtest: ForecastErrors & ForecastWorkErrors & {
    moments: number; forecasts: number; units: number; standard: ForecastErrors & ForecastWorkErrors; safeHeld: number | null;
    /** by how far the forecast looked ahead, in days */
    byHorizon: Array<ForecastErrors & { fromDays: number; toDays: number | null }>;
    from: string | null; to: string | null;
    /** finished units left out because their records lie outside the working calendar */
    leftOut: number;
    margin: { n: number; early: number; safe: number } | null; waitMin: number;
    points: Array<{ ahead: number; error: number; standard: number }>;
  };
}

// ─────────────────────────────────────────────────────────── picking, colours

export type TwinPick =
  | { kind: 'unit'; id: string }
  | { kind: 'area'; code: string }
  | { kind: 'station'; id: string }
  | { kind: 'machine'; id: string }
  | { kind: 'person'; id: string }
  | { kind: 'team'; id: string }
  | { kind: 'camera'; id: string };

/** What the colour of a unit shows. */
export type ColorMode = 'status' | 'job' | 'progress' | 'due';

/** Unit colour by status; any active hold wins. */
export const UNIT_COLOR: Record<string, string> = {
  RELEASED: '#0ea5e9', KITTED: '#0ea5e9', IN_ASSEMBLY: '#10b981', INSPECTED: '#14b8a6', IN_TEST: '#f59e0b',
  TESTED: '#06b6d4', FAT_PASSED: '#6366f1', RELEASED_FOR_DISPATCH: '#8b5cf6', ON_HOLD: '#e11d48',
};
export const HOLD_COLOR = '#e11d48';
/** In a forecast: a unit of an order that is not released yet. */
export const PLANNED_COLOR = '#8b5cf6';
export const unitColor = (u: Pick<TwinUnit, 'status' | 'holds'>) => (u.holds.length ? HOLD_COLOR : UNIT_COLOR[u.status] ?? '#94a3b8');

export const STATION_COLOR: Record<StationState, string> = {
  running: '#10b981', paused: '#f59e0b', blocked: '#e11d48', andon: '#e11d48', down: '#be123c', planned: '#0ea5e9', idle: '#94a3b8',
};
export const MACHINE_COLOR: Record<string, string> = { RUNNING: '#10b981', IDLE: '#94a3b8', DOWN: '#e11d48', MAINTENANCE: '#f59e0b' };

/** Floor tint of each kind of area. */
export const ZONE_COLOR: Record<string, string> = {
  STORES: '#64748b', MECHANICAL: '#0ea5e9', ELECTRICAL: '#22c55e', FINAL_ASSEMBLY: '#0B5134', BUSBAR: '#b45309', COPPER: '#b45309', PLATING: '#a855f7',
  HV_TEST: '#e11d48', FAT: '#6366f1', DISPATCH: '#0891b2', OFFICE: '#94a3b8', UTILITY: '#78716c',
};

// ── floor heat map
/** What the floor of the areas shows: what kind of area it is, how full it is, or how much of its work is held up. */
export type AreaMode = 'type' | 'load' | 'delay' | 'oee';
export type HeatKind = Exclude<AreaMode, 'type'>;
/**
 * Five steps of one hue per figure, light to dark on the light floor and dark
 * to light on the dark one, so the order reads without telling hues apart.
 * Each ramp passes the ordinal checks (one hue, even lightness steps, the first
 * step clear of the floor it lies on) on HEAT_FLOOR.
 */
export const HEAT_RAMP: Record<HeatKind, { light: string[]; dark: string[] }> = {
  load: { light: ['#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'], dark: ['#1757ac', '#2370cd', '#338ced', '#84b9f3', '#cce3fd'] },
  delay: { light: ['#ee955c', '#dc701c', '#b85902', '#8d4302', '#622b00'], dark: ['#924500', '#bc5b03', '#e37725', '#fca169', '#fed4bb'] },
  // OEE reads bad to good: red below 40%, amber up to the 70% target, green at or above it
  oee: { light: ['#e5484d', '#f08c4b', '#f2c14e', '#52b788', '#1b7a50'], dark: ['#c93c41', '#d9773a', '#d6a73c', '#3f9f72', '#6cc497'] },
};
/** The floor an area shows in a heat map when there is nothing to colour. */
export const HEAT_FLOOR = { light: '#f8fafc', dark: '#1b2029' };
/** Upper edge of each step, in per cent; the last step is everything above. */
export const HEAT_EDGES: Record<HeatKind, number[]> = { load: [25, 50, 75, 100], delay: [10, 25, 50, 75], oee: [40, 55, 70, 85] };
export const HEAT_LABELS: Record<HeatKind, string[]> = { load: ['1–25%', '26–50%', '51–75%', '76–100%', '> 100%'], delay: ['1–10%', '11–25%', '26–50%', '51–75%', '> 75%'], oee: ['0–40%', '41–55%', '56–70%', '71–85%', '> 85%'] };
/** Step of a share on its ramp, or -1 when it is nothing (no positions, nothing standing, nothing held up). */
export function heatStep(kind: HeatKind, v: AreaShare | null | undefined): number {
  if (!v || (v.n <= 0 && v.basis !== 'oee')) return -1;
  const i = HEAT_EDGES[kind].findIndex((e) => v.pct <= e);
  return i < 0 ? HEAT_EDGES[kind].length : i;
}
export function heatColor(kind: HeatKind, v: AreaShare | null | undefined, dark: boolean): string {
  const i = heatStep(kind, v);
  return i < 0 ? (dark ? HEAT_FLOOR.dark : HEAT_FLOOR.light) : HEAT_RAMP[kind][dark ? 'dark' : 'light'][i];
}
/** The figure in a few characters, for a label on the floor: "4/6" positions taken, "2/5" held up. */
export const heatText = (v: AreaShare | null | undefined) => (v ? (v.basis === 'oee' ? `${Math.round(v.pct)}%` : `${v.n}/${v.of}`) : '—');

/** Vest colour of each department, so crews read at a glance. */
export const DEPT_COLOR: Record<string, string> = {
  MECHANICAL: '#38bdf8', ELECTRICAL: '#a3e635', COPPER: '#fb923c', QUALITY: '#f8fafc', WAREHOUSE: '#facc15', SHIPPING: '#22d3ee', PLANNING: '#c4b5fd', ENGINEERING: '#f0abfc',
};

export const SEVERITY_COLOR: Record<AlertSeverity, string> = { critical: '#be123c', high: '#e11d48', medium: '#f59e0b', low: '#0ea5e9', info: '#64748b' };

/** Twelve colours that stay apart on a light and a dark floor, for colouring by job. */
const JOB_PALETTE = ['#2563eb', '#f97316', '#16a34a', '#db2777', '#0891b2', '#ca8a04', '#7c3aed', '#dc2626', '#0d9488', '#9333ea', '#65a30d', '#e11d48'];
export function jobColor(job: string | null | undefined, jobs: string[]): string {
  const i = jobs.indexOf(job ?? '');
  return JOB_PALETTE[(i < 0 ? 0 : i) % JOB_PALETTE.length];
}

/** 0..100 → from pale to the brand green. */
export function progressColor(pct: number): string {
  const t = Math.max(0, Math.min(1, pct / 100));
  const a = [203, 213, 225], b = [11, 122, 77];
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

/** Days left to the planned end (negative when late) → colour. */
export function dueColor(days: number | null): string {
  if (days == null) return '#94a3b8';
  if (days < -5) return '#9f1239';
  if (days < 0) return '#e11d48';
  if (days <= 3) return '#f59e0b';
  return '#10b981';
}
export const DUE_LEGEND: Array<[string, string]> = [['#10b981', 'On time'], ['#f59e0b', 'Due within 3 days'], ['#e11d48', 'Late'], ['#9f1239', 'More than 5 days late'], ['#94a3b8', 'No planned end']];

/** What a person is doing, in words of their own (a station that is idle is not a person without a task). */
export const PERSON_STATE: Record<TwinPerson['state'], string> = { working: 'Working', rework: 'On rework', waiting: 'Waiting for work', idle: 'No task now', off: 'Off shift' };

export const ALERT_LABEL: Record<AlertKind, string> = {
  hold: 'Unit on hold', 'lot-hold': 'Material lot on hold', andon: 'Andon call', 'machine-down': 'Machine down', blocked: 'Step blocked', shortage: 'Material shortage',
  safety: 'Safety alert', permit: 'Work permit active', ncr: 'Open NCR', late: 'Late unit', finding: 'Open FAT findings', calibration: 'Calibration overdue', maintenance: 'Maintenance due',
};

/** Floor footprint of a machine in metres: depth (operator side to back) and length, as its 3D model stands. */
const MACHINE_FOOT: Record<string, [number, number]> = {
  MANUAL_CUT: [1.0, 5.2], CNC_PUNCH_CUT: [1.7, 9.3], MANUAL_PUNCH: [1.0, 1.0], CNC_BEND: [1.5, 2.9], MANUAL_BEND: [1.5, 2.9], GRINDER: [0.9, 1.8],
  MILLING: [1.3, 1.4], TAPPING: [1.3, 1.4], PLATING_LINE: [2.6, 14.2], HARNESS: [1.0, 4.0], WIRE_CUT: [1.1, 1.7], CRIMP: [1.1, 1.7],
};
export const machineFoot = (type: string): [number, number] => MACHINE_FOOT[type] ?? [1.4, 1.8];
/** Footprint of one switchgear section on the plan (m): width along the line-up and depth. */
export const UNIT_FOOT = { w: 0.8, d: 1.6 };

/** Order of the areas along the route of the work, for the tour and the lists. */
export const FLOW_ORDER = ['STORES', 'BUSBAR', 'COPPER', 'PLATING', 'MECHANICAL', 'ELECTRICAL', 'FINAL_ASSEMBLY', 'HV_TEST', 'FAT', 'DISPATCH', 'OFFICE', 'UTILITY'];
export const byFlow = <T extends { type: string; code: string }>(areas: T[]): T[] =>
  [...areas].sort((a, b) => (FLOW_ORDER.indexOf(a.type) + 99) % 99 - (FLOW_ORDER.indexOf(b.type) + 99) % 99 || a.code.localeCompare(b.code));
