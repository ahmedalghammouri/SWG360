/**
 * Plant layout for the digital twin, in metres on the floor plan (x to the
 * right, z down the page, origin at the top-left corner of the building).
 *
 * Source: the order of the bays on the client's AutoCAD layout (warehouse,
 * Bay D, Bay C, Bay B, copper, tin plating; SAS/FAT, HV test, dispatch and
 * offices along the bottom). Only one side of each rectangle is fixed here;
 * the other is derived from the area's m² in master data, so the model keeps
 * the published areas. Replace with coordinates from the approved DWG when it
 * arrives (one place to change).
 */
export interface AreaSpec {
  x: number;
  z: number;
  /** fixed width across the plan; depth = areaM2 / w */
  w?: number;
  /** fixed depth down the plan; width = areaM2 / d */
  d?: number;
  /** slot layout for units standing in the area */
  slots?: 'two-rows' | 'one-row' | 'none';
}

export const LAYOUT_SOURCE = 'Published bay areas on the client layout; positions to be replaced by the approved DWG';

export const AREA_LAYOUT: Record<string, AreaSpec> = {
  WH: { x: 0, z: 0, w: 16, slots: 'none' },
  'BAY-D': { x: 16, z: 0, w: 24, slots: 'two-rows' },
  'BAY-C': { x: 40, z: 0, w: 24, slots: 'two-rows' },
  'BAY-B': { x: 64, z: 0, w: 24, slots: 'two-rows' },
  CU: { x: 88, z: 0, w: 10, slots: 'none' },
  PLT: { x: 98, z: 0, w: 10.5, slots: 'none' },
  FAT: { x: 0, z: 92, d: 22, slots: 'one-row' },
  HVT: { x: 27.5, z: 92, d: 22, slots: 'one-row' },
  DSP: { x: 39, z: 92, d: 22, slots: 'one-row' },
  OFF: { x: 71, z: 92, d: 22, slots: 'none' },
};

/** Footprint of one MV switchgear section (m): width along the line-up, depth, height. */
export const UNIT_SIZE = { w: 0.8, d: 1.6, h: 2.3 };
/** Spacing of unit positions along a row, and the gap left every 6 positions for access. */
export const SLOT_PITCH = 1.0;
export const SLOT_GROUP = 6;
export const SLOT_GROUP_GAP = 2.5;
