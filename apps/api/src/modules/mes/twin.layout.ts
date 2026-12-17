/**
 * Plant layout of the digital twin, in metres on the floor plan: x to the
 * right, z down the page, origin at the top-left corner of the building.
 *
 * The layout is data, kept on the twin scene. It starts from the order of the
 * bays on the client's layout drawing with each bay sized by its m² in master
 * data, and is replaced by the approved drawing when it is imported as DXF or
 * adjusted in the layout editor. This file holds the layout model, the default
 * layout, the unit positions and the DXF import and export.
 */
import DxfParser from 'dxf-parser';

export type SlotKind = 'two-rows' | 'one-row' | 'side' | 'none';
export interface Rect { x: number; z: number; w: number; d: number }
export interface LayoutArea extends Rect { slots: SlotKind }
/** A machine or terminal on the plan; `r` is its rotation about the vertical axis in degrees. */
export interface Placement { x: number; z: number; r?: number }
export interface Slot { id: string; x: number; z: number; /** direction the front door faces, radians about the vertical axis */ facing: number }

export interface PlantLayout {
  version: 1;
  /** Where the coordinates come from. */
  source: 'default' | 'editor' | 'dxf';
  building: { w: number; d: number; h: number };
  areas: Record<string, LayoutArea>;
  machines: Record<string, Placement>;
  stations: Record<string, Placement>;
  /** Lines of the imported drawing (walls, columns, grid), kept under the live objects: each entry is x1, z1, x2, z2, ... */
  underlay: number[][];
  file?: { attachmentId: string | null; name: string; units: string; importedAt: string; by: string | null } | null;
  updatedAt?: string | null;
  updatedBy?: string | null;
}

export interface AreaInfo { code: string; name: string; type: string; areaM2: number | null }
export interface MachineInfo { code: string; type: string; area: string | null }
export interface StationInfo { code: string; type: string; area: string }

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Footprint of one MV switchgear section (m): width along the line-up, depth, height. */
export const UNIT_SIZE = { w: 0.8, d: 1.6, h: 2.3 };
/** Spacing of unit positions along a row, and the gap left every 6 positions for access. */
export const SLOT_PITCH = 1.0;
export const SLOT_GROUP = 6;
export const SLOT_GROUP_GAP = 2.5;
export const BUILDING_HEIGHT = 9.5;

// ─────────────────────────────────────────────────────────── default layout

/** One side of each bay is fixed here; the other follows from the bay's m², so the model keeps the published areas. */
const DEFAULT_AREAS: Record<string, { x: number; z: number; w?: number; d?: number; slots: SlotKind }> = {
  WH: { x: 0, z: 0, w: 16, slots: 'none' },
  'BAY-D': { x: 16, z: 0, w: 24, slots: 'two-rows' },
  'BAY-C': { x: 40, z: 0, w: 24, slots: 'two-rows' },
  'BAY-B': { x: 64, z: 0, w: 24, slots: 'two-rows' },
  CU: { x: 88, z: 0, w: 10, slots: 'side' },
  PLT: { x: 98, z: 0, w: 10.5, slots: 'none' },
  FAT: { x: 0, z: 92, d: 22, slots: 'one-row' },
  HVT: { x: 27.5, z: 92, d: 22, slots: 'one-row' },
  DSP: { x: 39, z: 92, d: 22, slots: 'one-row' },
  OFF: { x: 71, z: 92, d: 22, slots: 'none' },
};

const SLOTS_BY_TYPE: Record<string, SlotKind> = {
  STORES: 'none', MECHANICAL: 'two-rows', ELECTRICAL: 'two-rows', FINAL_ASSEMBLY: 'two-rows', BUSBAR: 'side', COPPER: 'side', PLATING: 'none',
  HV_TEST: 'one-row', FAT: 'one-row', DISPATCH: 'one-row', OFFICE: 'none', UTILITY: 'none',
};

/** The layout before any drawing is imported: the bay order of the client's layout, each bay sized by its m². */
export function defaultLayout(areas: AreaInfo[], machines: MachineInfo[], stations: StationInfo[]): PlantLayout {
  const out: Record<string, LayoutArea> = {};
  let fallbackX = 0;
  for (const a of areas) {
    const spec = DEFAULT_AREAS[a.code];
    const m2 = a.areaM2 ?? 400;
    if (spec) {
      const w = spec.w ?? m2 / (spec.d ?? 20);
      const d = spec.d ?? m2 / (spec.w ?? 20);
      out[a.code] = { x: spec.x, z: spec.z, w: round2(w), d: round2(d), slots: spec.slots };
    } else {
      // An area added to master data later stands in a row below the plan until it is placed.
      const w = round2(m2 / 20);
      out[a.code] = { x: fallbackX, z: 120, w, d: 20, slots: SLOTS_BY_TYPE[a.type] ?? 'one-row' };
      fallbackX += w + 2;
    }
  }
  const layout: PlantLayout = { version: 1, source: 'default', building: { w: 0, d: 0, h: BUILDING_HEIGHT }, areas: out, machines: {}, stations: {}, underlay: [], file: null, updatedAt: null, updatedBy: null };
  layout.building = buildingOf(layout);
  fillPlacements(layout, areas, machines, stations);
  return layout;
}

export function buildingOf(layout: Pick<PlantLayout, 'areas' | 'building'>): PlantLayout['building'] {
  const rects = Object.values(layout.areas);
  return {
    w: round2(Math.max(1, ...rects.map((r) => r.x + r.w))),
    d: round2(Math.max(1, ...rects.map((r) => r.z + r.d))),
    h: layout.building?.h || BUILDING_HEIGHT,
  };
}

/**
 * A stored layout completed for the plant as it is now: an area, machine or
 * terminal added to master data after the layout was saved gets a default
 * position, and what is no longer in master data is dropped.
 */
export function completeLayout(stored: unknown, areas: AreaInfo[], machines: MachineInfo[], stations: StationInfo[]): PlantLayout {
  const base = defaultLayout(areas, machines, stations);
  const s = stored as Partial<PlantLayout> | null | undefined;
  if (!s || typeof s !== 'object' || !s.areas) return base;
  const layout: PlantLayout = {
    version: 1, source: s.source === 'dxf' || s.source === 'editor' ? s.source : 'editor',
    building: base.building, areas: {}, machines: {}, stations: {},
    underlay: Array.isArray(s.underlay) ? s.underlay.filter((l) => Array.isArray(l) && l.length >= 4) : [],
    file: s.file ?? null, updatedAt: s.updatedAt ?? null, updatedBy: s.updatedBy ?? null,
  };
  let strip = 0;
  const south = Math.max(0, ...Object.values(s.areas).filter(okRect).map((r) => r.z + r.d)) + 6;
  for (const a of areas) {
    const r = s.areas[a.code];
    if (okRect(r)) layout.areas[a.code] = { x: round2(r.x), z: round2(r.z), w: round2(r.w), d: round2(r.d), slots: isSlotKind(r.slots) ? r.slots : base.areas[a.code].slots };
    else { const b = base.areas[a.code]; layout.areas[a.code] = { ...b, x: strip, z: south }; strip += b.w + 2; }
  }
  layout.building = buildingOf({ areas: layout.areas, building: { w: 0, d: 0, h: Number(s.building?.h) || BUILDING_HEIGHT } });
  for (const m of machines) { const p = s.machines?.[m.code]; if (okPoint(p)) layout.machines[m.code] = { x: round2(p.x), z: round2(p.z), r: Number(p.r) || 0 }; }
  for (const t of stations) { const p = s.stations?.[t.code]; if (okPoint(p)) layout.stations[t.code] = { x: round2(p.x), z: round2(p.z), r: Number(p.r) || 0 }; }
  fillPlacements(layout, areas, machines, stations);
  return layout;
}

const okRect = (r: unknown): r is LayoutArea => !!r && typeof r === 'object' && ['x', 'z', 'w', 'd'].every((k) => Number.isFinite((r as Record<string, unknown>)[k])) && (r as Rect).w >= 2 && (r as Rect).d >= 2;
const okPoint = (p: unknown): p is Placement => !!p && typeof p === 'object' && Number.isFinite((p as Placement).x) && Number.isFinite((p as Placement).z);
const isSlotKind = (s: unknown): s is SlotKind => s === 'two-rows' || s === 'one-row' || s === 'side' || s === 'none';

/** The order machines stand in down a shop, following the route of the work. */
const MACHINE_ORDER = ['MANUAL_CUT', 'CNC_PUNCH_CUT', 'MANUAL_PUNCH', 'CNC_BEND', 'GRINDER', 'MILLING', 'PLATING_LINE', 'WIRE_CUT', 'HARNESS'];

/** Default positions for the machines and terminals the layout does not place. */
function fillPlacements(layout: PlantLayout, areas: AreaInfo[], machines: MachineInfo[], stations: StationInfo[]) {
  for (const a of areas) {
    const r = layout.areas[a.code];
    if (!r) continue;
    const long = r.d >= r.w;
    const L = long ? r.d : r.w;
    /** A point `along` the long side (0..1) and `across` the short side (0..1). */
    const at = (along: number, across: number): Placement => (long
      ? { x: round2(r.x + r.w * across), z: round2(r.z + L * along), r: 0 }
      : { x: round2(r.x + L * along), z: round2(r.z + r.d * across), r: 90 });
    const mine = machines.filter((m) => m.area === a.code && !layout.machines[m.code])
      .sort((x, y) => (MACHINE_ORDER.indexOf(x.type) + 99) % 99 - (MACHINE_ORDER.indexOf(y.type) + 99) % 99 || x.code.localeCompare(y.code));
    const cranes = mine.filter((m) => m.type === 'CRANE');
    const floor = mine.filter((m) => m.type !== 'CRANE');
    cranes.forEach((m, i) => { layout.machines[m.code] = at((i + 1) / (cranes.length + 1) * 0.6 + 0.2, 0.5); });
    const shop = a.type === 'BUSBAR' || a.type === 'COPPER' || a.type === 'PLATING';
    floor.forEach((m, i) => {
      // A fabrication shop is a line of machines down its length; in an assembly bay they stand at the head of the bay.
      layout.machines[m.code] = shop
        ? at(floor.length === 1 ? 0.5 : 0.14 + (0.62 * i) / Math.max(1, floor.length - 1), 0.62)
        : at(Math.min(0.08, 5 / L), 0.3 + (0.4 * i) / Math.max(1, floor.length - 1 || 1));
    });
    const st = stations.filter((s) => s.area === a.code && !layout.stations[s.code]).sort((x, y) => x.code.localeCompare(y.code));
    st.forEach((s, i) => {
      // Terminals stand across the foot of the area, where the crews pass.
      layout.stations[s.code] = shop ? at(0.86 + (0.08 * i) / Math.max(1, st.length), 0.3) : at(1 - Math.min(0.06, 2.5 / L), (i + 1) / (st.length + 1));
    });
  }
}

// ─────────────────────────────────────────────────────────── unit positions

/** Unit positions in an area: two rows facing a central aisle, one row along the area, or a short row at the side. */
export function slotsFor(kind: SlotKind, r: Rect): Slot[] {
  if (kind === 'none') return [];
  const long = r.d >= r.w;
  const L = long ? r.d : r.w;
  const W = long ? r.w : r.d;
  const along = (from: number, to: number) => {
    const out: number[] = [];
    let p = from, k = 0;
    while (p <= to) { out.push(p); k += 1; p += SLOT_PITCH + (k % SLOT_GROUP === 0 ? SLOT_GROUP_GAP : 0); }
    return out;
  };
  /** Plan point for a position `a` metres along the long side and `c` metres across. */
  const pt = (a: number, c: number) => (long ? { x: round2(r.x + c), z: round2(r.z + a) } : { x: round2(r.x + a), z: round2(r.z + c) });
  const id = (row: string, i: number) => `${row}${String(i + 1).padStart(2, '0')}`;
  if (kind === 'two-rows') {
    const margin = Math.min(8, L * 0.12);
    const edge = Math.min(4, W * 0.2);
    const as = along(margin, L - margin);
    return [
      ...as.map((a, i) => ({ id: id('A', i), ...pt(a, edge), facing: long ? Math.PI / 2 : 0 })),
      ...as.map((a, i) => ({ id: id('B', i), ...pt(a, W - edge), facing: long ? -Math.PI / 2 : Math.PI })),
    ];
  }
  if (kind === 'side') {
    const as = along(L * 0.82, L - 3).slice(0, 6);
    return as.map((a, i) => ({ id: id('S', i), ...pt(a, Math.min(2.2, W * 0.25)), facing: long ? Math.PI / 2 : 0 }));
  }
  return along(3, L - 3).map((a, i) => ({ id: id('R', i), ...pt(a, W / 2), facing: long ? -Math.PI / 2 : Math.PI }));
}

/** Extra positions for an area that is full or has no rows: a grid in its free end, so no unit is ever left off the floor. */
export function overflowSlot(r: Rect, n: number): Slot {
  const perRow = Math.max(1, Math.floor((r.w - 4) / 1.6));
  const row = Math.floor(n / perRow);
  const col = n % perRow;
  return { id: `X${String(n + 1).padStart(2, '0')}`, x: round2(r.x + 2.4 + col * 1.6), z: round2(r.z + r.d - 3 - row * 2.6), facing: Math.PI };
}

/** Where the material kits of released units wait in the stores: a row of pallets at the kit marshalling side. */
export function stagingSlot(r: Rect, n: number): Slot {
  const perRow = Math.max(1, Math.floor((r.d * 0.3) / 1.8));
  const row = Math.floor(n / perRow);
  const col = n % perRow;
  return { id: `K${String(n + 1).padStart(2, '0')}`, x: round2(r.x + r.w - 2.2 - row * 2.2), z: round2(r.z + r.d * 0.62 + col * 1.8), facing: -Math.PI / 2 };
}

// ─────────────────────────────────────────────────────────── DXF export

const DXF_LAYERS: Array<[string, number]> = [['SWG-BUILDING', 7], ['SWG-AREA', 3], ['SWG-AREA-NAME', 2], ['SWG-MACHINE', 1], ['SWG-STATION', 5], ['SWG-UNIT-POSITION', 8], ['SWG-UNDERLAY', 9], ['SWG-NOTE', 7]];

/**
 * The layout as a DXF drawing in metres (R12, opens in any CAD program): one
 * closed polyline per area with its code written inside, the machines and
 * terminals as points with their codes. Edit it in CAD and import it again.
 */
export function exportDxf(layout: PlantLayout, names: Record<string, string> = {}): string {
  const H = layout.building.d;
  const y = (z: number) => round2(H - z); // the drawing's y axis points up the page
  const out: string[] = [];
  const g = (code: number, value: string | number) => { out.push(String(code), String(value)); };
  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, 'AC1009');
  g(9, '$EXTMIN'); g(10, 0); g(20, 0);
  g(9, '$EXTMAX'); g(10, layout.building.w); g(20, layout.building.d);
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'TABLES');
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, DXF_LAYERS.length);
  for (const [name, color] of DXF_LAYERS) { g(0, 'LAYER'); g(2, name); g(70, 0); g(62, color); g(6, 'CONTINUOUS'); }
  g(0, 'ENDTAB'); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'ENTITIES');
  const poly = (layer: string, pts: Array<[number, number]>, closed: boolean) => {
    g(0, 'POLYLINE'); g(8, layer); g(66, 1); g(70, closed ? 1 : 0);
    for (const [px, pz] of pts) { g(0, 'VERTEX'); g(8, layer); g(10, round2(px)); g(20, y(pz)); }
    g(0, 'SEQEND'); g(8, layer);
  };
  const text = (layer: string, px: number, pz: number, height: number, value: string) => {
    g(0, 'TEXT'); g(8, layer); g(10, round2(px)); g(20, y(pz)); g(40, height); g(1, value.replace(/[\r\n]+/g, ' '));
  };
  const point = (layer: string, px: number, pz: number) => { g(0, 'POINT'); g(8, layer); g(10, round2(px)); g(20, y(pz)); };
  poly('SWG-BUILDING', [[0, 0], [layout.building.w, 0], [layout.building.w, layout.building.d], [0, layout.building.d]], true);
  text('SWG-NOTE', 0, layout.building.d + 3, 1.2, 'UNITS: METRES');
  text('SWG-NOTE', 0, layout.building.d + 5, 0.8, 'SWG360 plant layout. Keep the area codes inside their rectangles; machine and terminal codes mark where they stand.');
  for (const [code, r] of Object.entries(layout.areas)) {
    poly('SWG-AREA', [[r.x, r.z], [r.x + r.w, r.z], [r.x + r.w, r.z + r.d], [r.x, r.z + r.d]], true);
    text('SWG-AREA', r.x + 1, r.z + 2.5, 1.5, code);
    if (names[code]) text('SWG-AREA-NAME', r.x + 1, r.z + 4.5, 0.8, names[code]);
    for (const s of slotsFor(r.slots, r)) point('SWG-UNIT-POSITION', s.x, s.z);
  }
  for (const [code, p] of Object.entries(layout.machines)) { point('SWG-MACHINE', p.x, p.z); text('SWG-MACHINE', p.x, p.z, 0.5, code); }
  for (const [code, p] of Object.entries(layout.stations)) { point('SWG-STATION', p.x, p.z); text('SWG-STATION', p.x, p.z, 0.4, code); }
  for (const line of layout.underlay) {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i + 1 < line.length; i += 2) pts.push([line[i], line[i + 1]]);
    if (pts.length >= 2) poly('SWG-UNDERLAY', pts, false);
  }
  g(0, 'ENDSEC'); g(0, 'EOF');
  return out.join('\r\n') + '\r\n';
}

// ─────────────────────────────────────────────────────────── DXF import

type P2 = { x: number; y: number };
const UNIT_FACTOR: Record<string, number> = { mm: 0.001, cm: 0.01, m: 1, in: 0.0254, ft: 0.3048 };
const INSUNITS: Record<number, string> = { 1: 'in', 2: 'ft', 4: 'mm', 5: 'cm', 6: 'm' };
const TYPE_WORDS: Record<string, string[]> = {
  STORES: ['WAREHOUSE', 'STORE', 'STORES', 'WAREHOUSEANDKITTING'],
  MECHANICAL: ['MECHANICALASSEMBLY'], ELECTRICAL: ['ELECTRICALASSEMBLY'], FINAL_ASSEMBLY: ['FINALASSEMBLY'],
  BUSBAR: ['COPPER', 'COPPERSHOP', 'BUSBARSHOP', 'COPPERANDBUSBARSHOP'], COPPER: ['COPPER', 'COPPERSHOP'],
  PLATING: ['PLATING', 'TINPLATING'], HV_TEST: ['HVTEST', 'HVTESTCAGE', 'HVCAGE', 'HIGHVOLTAGETEST'],
  FAT: ['FAT', 'SAS', 'SASFAT', 'FATAREA', 'SASFATAREA'], DISPATCH: ['DISPATCH', 'PACKING', 'SHIPPING', 'PACKINGANDDISPATCH'], OFFICE: ['OFFICE', 'OFFICES'],
};
const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
/** MTEXT carries formatting codes; keep the words. */
const plain = (s: string) => s.replace(/\\P/g, ' ').replace(/\\[A-Za-z][^;\\]*;/g, '').replace(/[{}]/g, '').replace(/%%[A-Za-z]/g, '').trim();

export interface DxfImport {
  units: string;
  /** How the units were found: the drawing header, a note on the drawing, the size of the plan, or the caller. */
  unitsFrom: 'header' | 'note' | 'size' | 'given';
  extent: { w: number; d: number };
  matched: Array<{ code: string; name: string; label: string; by: 'text' | 'layer'; rect: Rect; m2: number; masterM2: number | null; deltaPct: number | null }>;
  unmatched: Array<{ code: string; name: string }>;
  machines: string[];
  stations: string[];
  underlayLines: number;
  warnings: string[];
  layout: PlantLayout;
}

/**
 * Read a DXF drawing of the plant and propose a layout from it.
 *
 * An area is the closed polyline that has the area's code or name written
 * inside it (the innermost one), or that is drawn on a layer named after the
 * area. A machine or terminal stands where its code is written (or where a
 * block with its code as name is inserted). Every line of the drawing inside
 * the plan is kept as an underlay. Units come from the drawing header, a
 * "UNITS: ..." note, or the size of the plan.
 */
export function importDxf(text: string, plant: { areas: AreaInfo[]; machines: MachineInfo[]; stations: StationInfo[] }, previous: PlantLayout, given?: string): DxfImport {
  let dxf: ReturnType<DxfParser['parseSync']>;
  try {
    dxf = new DxfParser().parseSync(text);
  } catch (e) {
    throw new Error(`The file could not be read as DXF: ${(e as Error).message}`);
  }
  if (!dxf || !Array.isArray(dxf.entities)) throw new Error('The file has no drawing entities. Save the drawing as DXF (ASCII) and try again.');

  // ── flatten: model-space entities, with block inserts expanded
  const polys: Array<{ pts: P2[]; layer: string; closed: boolean }> = [];
  const segs: P2[][] = [];
  const texts: Array<{ p: P2; text: string }> = [];
  type Tf = (p: P2) => P2;
  const arc = (c: P2, radius: number, a0: number, a1: number, tf: Tf) => {
    const span = a1 > a0 ? a1 - a0 : a1 - a0 + 360;
    const n = Math.max(4, Math.ceil(span / 15));
    return Array.from({ length: n + 1 }, (_, i) => { const a = ((a0 + (span * i) / n) * Math.PI) / 180; return tf({ x: c.x + radius * Math.cos(a), y: c.y + radius * Math.sin(a) }); });
  };
  const walk = (entities: unknown[], tf: Tf, depth: number) => {
    for (const raw of entities) {
      const e = raw as Record<string, any>;
      if (e.inPaperSpace) continue;
      const layer = String(e.layer ?? '0');
      if ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && Array.isArray(e.vertices) && e.vertices.length >= 2) {
        let pts: P2[] = e.vertices.map((v: P2) => tf({ x: Number(v.x), y: Number(v.y) }));
        let closed = !!e.shape;
        const a = pts[0], b = pts[pts.length - 1];
        if (!closed && pts.length > 3 && Math.hypot(a.x - b.x, a.y - b.y) < 1e-6) { closed = true; pts = pts.slice(0, -1); }
        polys.push({ pts, layer, closed });
      } else if (e.type === 'LINE' && Array.isArray(e.vertices) && e.vertices.length >= 2) {
        segs.push([tf(e.vertices[0]), tf(e.vertices[1])]);
      } else if (e.type === 'CIRCLE' && e.center && e.radius) {
        segs.push(arc(e.center, Number(e.radius), 0, 360, tf));
      } else if (e.type === 'ARC' && e.center && e.radius) {
        segs.push(arc(e.center, Number(e.radius), (Number(e.startAngle) * 180) / Math.PI, (Number(e.endAngle) * 180) / Math.PI, tf));
      } else if (e.type === 'TEXT' && e.startPoint && typeof e.text === 'string') {
        texts.push({ p: tf(e.startPoint), text: plain(e.text) });
      } else if (e.type === 'MTEXT' && e.position && typeof e.text === 'string') {
        texts.push({ p: tf(e.position), text: plain(e.text) });
      } else if (e.type === 'INSERT' && e.name && e.position) {
        const at = tf(e.position);
        texts.push({ p: at, text: String(e.name) });
        const block = (dxf!.blocks as Record<string, { entities?: unknown[]; position?: P2 }> | undefined)?.[e.name];
        if (block?.entities?.length && depth < 4) {
          const base = block.position ?? { x: 0, y: 0 };
          const sx = Number(e.xScale ?? 1) || 1, sy = Number(e.yScale ?? 1) || 1;
          const rot = ((Number(e.rotation ?? 0) || 0) * Math.PI) / 180;
          const cos = Math.cos(rot), sin = Math.sin(rot);
          const inner: Tf = (p) => {
            const lx = (p.x - base.x) * sx, ly = (p.y - base.y) * sy;
            return tf({ x: e.position.x + lx * cos - ly * sin, y: e.position.y + lx * sin + ly * cos });
          };
          walk(block.entities, inner, depth + 1);
        }
      }
    }
  };
  walk(dxf.entities, (p) => ({ x: Number(p.x), y: Number(p.y) }), 0);
  if (!polys.length && !segs.length) throw new Error('The drawing has no lines or polylines in model space.');

  // ── units
  const every = [...polys.flatMap((p) => p.pts), ...segs.flat()];
  const span = Math.max(Math.max(...every.map((p) => p.x)) - Math.min(...every.map((p) => p.x)), Math.max(...every.map((p) => p.y)) - Math.min(...every.map((p) => p.y)));
  const note = texts.map((t) => /UNITS?\s*[:=]\s*(MILLIMETRES?|MILLIMETERS?|MM|CENTIMETRES?|CENTIMETERS?|CM|METRES?|METERS?|M|INCH(?:ES)?|IN|FEET|FOOT|FT)\b/i.exec(t.text)?.[1]?.toUpperCase()).find(Boolean);
  const noteUnit = note ? (note.startsWith('MI') || note === 'MM' ? 'mm' : note.startsWith('C') ? 'cm' : note.startsWith('I') ? 'in' : note.startsWith('F') ? 'ft' : 'm') : null;
  const headerUnit = INSUNITS[Number((dxf.header as Record<string, unknown> | undefined)?.$INSUNITS)];
  let units: string, unitsFrom: DxfImport['unitsFrom'];
  if (given && UNIT_FACTOR[given]) { units = given; unitsFrom = 'given'; }
  else if (headerUnit) { units = headerUnit; unitsFrom = 'header'; }
  else if (noteUnit) { units = noteUnit; unitsFrom = 'note'; }
  else { units = span > 50000 ? 'mm' : span > 5000 ? 'cm' : 'm'; unitsFrom = 'size'; }
  const f = UNIT_FACTOR[units];

  // ── areas: the innermost closed polyline around the area's name, or the polyline on the area's layer
  const closed = polys.filter((p) => p.closed && p.pts.length >= 3).map((p) => ({ ...p, src: p, box: bbox(p.pts), m2: Math.abs(shoelace(p.pts)) * f * f })).filter((p) => p.m2 >= 12);
  const keysOf = (a: AreaInfo) => {
    const head = a.name.split(/[—–(]| - /)[0];
    return [...new Set([norm(a.code), norm(head), norm(a.name), ...(TYPE_WORDS[a.type] ?? [])].filter(Boolean))];
  };
  type Hit = { area: AreaInfo; poly: (typeof closed)[number]; score: number; off: number; label: string; by: 'text' | 'layer' };
  const hits: Hit[] = [];
  const scoreOf = (a: AreaInfo, n: string) => {
    const keys = keysOf(a);
    return n === norm(a.code) ? 5 : keys.includes(n) ? 4 : keys.some((k) => k.length >= 4 && n.startsWith(k)) ? 2 : keys.some((k) => k.length >= 6 && n.includes(k)) ? 1 : 0;
  };
  /** How far the outline's area is from the area's m² in master data (0 = the same). */
  const offOf = (a: AreaInfo, m2: number) => (a.areaM2 ? Math.abs(m2 - a.areaM2) / a.areaM2 : 0.5);
  for (const t of texts) {
    const n = norm(t.text);
    if (!n) continue;
    const named = plant.areas.map((a) => ({ a, score: scoreOf(a, n) })).filter((x) => x.score > 0);
    // A text that names several areas is a note or a legend, not the label of one of them.
    const best = Math.max(0, ...named.map((x) => x.score));
    if (!named.length || (best < 4 && new Set(plant.areas.filter((a) => n.includes(norm(a.name.split(/[—–(]| - /)[0])) || (norm(a.code).length >= 4 && n.includes(norm(a.code)))).map((a) => a.code)).size > 1)) continue;
    const around = closed.filter((p) => inside(t.p, p.pts)).sort((x, y) => x.m2 - y.m2)[0];
    if (!around) continue;
    for (const { a, score } of named) hits.push({ area: a, poly: around, score, off: offOf(a, around.m2), label: t.text, by: 'text' });
  }
  for (const a of plant.areas) {
    const keys = keysOf(a);
    for (const p of closed) {
      const layer = p.layer.toUpperCase();
      const n = norm(p.layer);
      if (n === norm(a.code) || keys.includes(n) || layer.endsWith(`-${a.code.toUpperCase()}`) || layer.endsWith(`_${a.code.toUpperCase()}`)) hits.push({ area: a, poly: p, score: 3, off: offOf(a, p.m2), label: p.layer, by: 'layer' });
    }
  }
  // The clearest name wins; between equal names, the outline whose area agrees with master data.
  hits.sort((x, y) => y.score - x.score || x.off - y.off || x.poly.m2 - y.poly.m2);
  const chosen = new Map<string, Hit>();
  const used = new Set<(typeof closed)[number]>();
  for (const h of hits) {
    if (chosen.has(h.area.code) || used.has(h.poly)) continue;
    chosen.set(h.area.code, h); used.add(h.poly);
  }
  if (!chosen.size) throw new Error('No area was found on the drawing. Write each area code (for example BAY-D) inside its closed polyline, or draw each area on a layer named after its code.');

  // ── plan extents: the matched areas, widened to the building outline when one encloses them
  let ext = bbox([...chosen.values()].flatMap((h) => h.poly.pts));
  const outline = closed
    .filter((p) => !used.has(p) && p.box.minX <= ext.minX + 1e-6 && p.box.minY <= ext.minY + 1e-6 && p.box.maxX >= ext.maxX - 1e-6 && p.box.maxY >= ext.maxY - 1e-6)
    .sort((x, y) => x.m2 - y.m2)[0];
  if (outline && outline.m2 <= (ext.maxX - ext.minX) * (ext.maxY - ext.minY) * f * f * 2.5) ext = outline.box;
  const X = (p: P2) => round2((p.x - ext.minX) * f);
  const Z = (p: P2) => round2((ext.maxY - p.y) * f);
  const W = round2((ext.maxX - ext.minX) * f), D = round2((ext.maxY - ext.minY) * f);
  if (W > 2000 || D > 2000) throw new Error(`The plan would be ${Math.round(W)} m by ${Math.round(D)} m with the drawing read in ${units}. Give the drawing units and try again.`);

  const warnings: string[] = [];
  const layout: PlantLayout = { version: 1, source: 'dxf', building: { w: W, d: D, h: previous.building.h || BUILDING_HEIGHT }, areas: {}, machines: {}, stations: {}, underlay: [], file: null, updatedAt: null, updatedBy: null };
  const matched: DxfImport['matched'] = [];
  const unmatched: DxfImport['unmatched'] = [];
  for (const a of plant.areas) {
    const h = chosen.get(a.code);
    if (!h) { unmatched.push({ code: a.code, name: a.name }); continue; }
    const b = h.poly.box;
    const rect = { x: X({ x: b.minX, y: 0 }), z: Z({ x: 0, y: b.maxY }), w: round2((b.maxX - b.minX) * f), d: round2((b.maxY - b.minY) * f) };
    layout.areas[a.code] = { ...rect, slots: previous.areas[a.code]?.slots ?? SLOTS_BY_TYPE[a.type] ?? 'one-row' };
    const m2 = Math.round(h.poly.m2);
    const delta = a.areaM2 ? Math.round(((m2 - a.areaM2) / a.areaM2) * 1000) / 10 : null;
    matched.push({ code: a.code, name: a.name, label: h.label, by: h.by, rect, m2, masterM2: a.areaM2, deltaPct: delta });
    if (delta != null && Math.abs(delta) > 15) warnings.push(`${a.code}: ${m2} m² on the drawing, ${a.areaM2} m² in master data`);
    if (h.poly.pts.length !== 4 || Math.abs(h.poly.m2 - rect.w * rect.d) > rect.w * rect.d * 0.03) warnings.push(`${a.code}: the outline is not a rectangle; its bounding rectangle is used`);
  }
  // Areas that are not on the drawing wait in a row below the plan until they are placed in the editor.
  let strip = 0;
  for (const u of unmatched) {
    const a = plant.areas.find((x) => x.code === u.code)!;
    const w = round2(Math.max(6, (a.areaM2 ?? 200) / 20));
    layout.areas[a.code] = { x: strip, z: round2(D + 6), w, d: 20, slots: previous.areas[a.code]?.slots ?? SLOTS_BY_TYPE[a.type] ?? 'one-row' };
    strip += w + 2;
  }
  if (unmatched.length) warnings.push(`Not found on the drawing: ${unmatched.map((u) => u.code).join(', ')}. They are placed below the plan; move them in the layout editor.`);

  // ── machines and terminals stand where their code is written
  const inPlan = (p: P2) => p.x >= ext.minX - 1e-6 && p.x <= ext.maxX + 1e-6 && p.y >= ext.minY - 1e-6 && p.y <= ext.maxY + 1e-6;
  const foundM: string[] = [], foundS: string[] = [];
  for (const t of texts) {
    if (!inPlan(t.p)) continue;
    const n = norm(t.text);
    const m = plant.machines.find((x) => norm(x.code) === n);
    if (m && !layout.machines[m.code]) { layout.machines[m.code] = { x: X(t.p), z: Z(t.p), r: previous.machines[m.code]?.r ?? 0 }; foundM.push(m.code); }
    const s = plant.stations.find((x) => norm(x.code) === n);
    if (s && !layout.stations[s.code]) { layout.stations[s.code] = { x: X(t.p), z: Z(t.p), r: previous.stations[s.code]?.r ?? 0 }; foundS.push(s.code); }
  }

  // ── underlay: the drawing's own lines inside the plan (not the area rectangles themselves)
  const drawn = new Set([...used].map((p) => p.src));
  const lines: P2[][] = [...segs, ...polys.filter((p) => !drawn.has(p) && p.layer.toUpperCase() !== 'SWG-BUILDING').map((p) => (p.closed ? [...p.pts, p.pts[0]] : p.pts))]
    .filter((l) => l.length >= 2 && l.every(inPlan));
  lines.sort((a, b) => length(b) - length(a));
  let budget = 60000;
  for (const l of lines) {
    if (length(l) * f < 0.2) continue;
    if (budget < l.length * 2 || layout.underlay.length >= 6000) { warnings.push('The drawing has more lines than the underlay keeps; the longest lines were kept.'); break; }
    budget -= l.length * 2;
    layout.underlay.push(l.flatMap((p) => [X(p), Z(p)]));
  }
  // The building is the plan of the drawing (its outer wall), widened by any area placed below it.
  layout.building = buildingOf({ areas: layout.areas, building: layout.building });
  layout.building.w = Math.max(layout.building.w, W);
  layout.building.d = Math.max(layout.building.d, D);
  fillPlacements(layout, plant.areas, plant.machines, plant.stations);
  return { units, unitsFrom, extent: { w: W, d: D }, matched, unmatched, machines: foundM, stations: foundS, underlayLines: layout.underlay.length, warnings, layout };
}

function bbox(pts: P2[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) { if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y; if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y; }
  return { minX, minY, maxX, maxY };
}
function shoelace(pts: P2[]) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a.x * b.y - b.x * a.y; }
  return s / 2;
}
function inside(p: P2, pts: P2[]) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}
function length(l: P2[]) {
  let s = 0;
  for (let i = 1; i < l.length; i++) s += Math.hypot(l[i].x - l[i - 1].x, l[i].y - l[i - 1].y);
  return s;
}
