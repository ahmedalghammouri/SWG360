#!/usr/bin/env node
/**
 * Sample files for the 3D models of the digital twin, to try the upload and
 * the placement tools before the real files arrive:
 *
 *   docs/twin/samples/sample-machine.glb   a machine as a supplier would send it: glTF 2.0 binary,
 *                                          in metres, Y up, standing on the floor at its centre
 *   docs/twin/samples/sample-building.glb  a hall as an architect's model gives it: walls on a plinth,
 *                                          doors, columns on the bay lines and a roof of five spans
 *                                          with skylights, in metres, Y up, its origin at the
 *                                          north-west inner corner on the floor; sized for the plant
 *                                          of the demo data, so there it fits as it is uploaded
 *   docs/twin/samples/sample-scan.ply      a piece of a bay as a capture program gives it: Gaussian
 *                                          splats in metres with Y pointing down (the usual way of
 *                                          captured scans), and with the scanner's own origin and
 *                                          heading, so it has to be laid on the plan with two points
 *
 * The scan shows the north end of a bay 24 m wide: floor, walkway lines, two
 * walls, columns, six panels and two survey marks on the floor, a red one at
 * the north-west corner and a blue one at the north-east corner. Lay the red
 * mark on the north-west corner of Bay D and the blue one on its north-east
 * corner and the scan sits where it belongs.
 *
 *   node scripts/twin-samples.mjs            writes the files
 *   node scripts/twin-samples.mjs --check    exits 1 when the files on disk differ from what the script writes
 *
 * The files are built from numbers only (no assets), and the same numbers
 * every time, so the files in the repository can be rebuilt and compared.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'docs', 'twin', 'samples');

// ─────────────────────────────────────────────────────────── the machine (GLB)

/** A box centred on c with size s: 24 corners with face normals. */
function box(c, s) {
  const [cx, cy, cz] = c; const [w, h, d] = s.map((v) => v / 2);
  const faces = [
    [[1, 0, 0], [[w, -h, d], [w, -h, -d], [w, h, -d], [w, h, d]]],
    [[-1, 0, 0], [[-w, -h, -d], [-w, -h, d], [-w, h, d], [-w, h, -d]]],
    [[0, 1, 0], [[-w, h, d], [w, h, d], [w, h, -d], [-w, h, -d]]],
    [[0, -1, 0], [[-w, -h, -d], [w, -h, -d], [w, -h, d], [-w, -h, d]]],
    [[0, 0, 1], [[-w, -h, d], [w, -h, d], [w, h, d], [-w, h, d]]],
    [[0, 0, -1], [[w, -h, -d], [-w, -h, -d], [-w, h, -d], [w, h, -d]]],
  ];
  const pos = []; const nor = []; const idx = [];
  for (const [n, corners] of faces) {
    const base = pos.length / 3;
    for (const p of corners) { pos.push(cx + p[0], cy + p[1], cz + p[2]); nor.push(...n); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { pos, nor, idx };
}

/** An upright cylinder centred on c, radius r, height h. */
function cylinder(c, r, h, n = 20) {
  const [cx, cy, cz] = c; const pos = []; const nor = []; const idx = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2; const x = Math.cos(a); const z = Math.sin(a);
    pos.push(cx + x * r, cy - h / 2, cz + z * r, cx + x * r, cy + h / 2, cz + z * r); nor.push(x, 0, z, x, 0, z);
  }
  for (let i = 0; i < n; i++) { const a = i * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  for (const [y, ny] of [[cy + h / 2, 1], [cy - h / 2, -1]]) {
    const centre = pos.length / 3; pos.push(cx, y, cz); nor.push(0, ny, 0);
    for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2; pos.push(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r); nor.push(0, ny, 0); }
    for (let i = 0; i < n; i++) idx.push(centre, ny > 0 ? centre + i + 2 : centre + i + 1, ny > 0 ? centre + i + 1 : centre + i + 2);
  }
  return { pos, nor, idx };
}

function merge(shapes) {
  const pos = []; const nor = []; const idx = [];
  for (const s of shapes) { const base = pos.length / 3; pos.push(...s.pos); nor.push(...s.nor); idx.push(...s.idx.map((i) => i + base)); }
  return { pos, nor, idx };
}

function machineGlb() {
  const materials = [
    { name: 'Frame', pbrMetallicRoughness: { baseColorFactor: [0.16, 0.18, 0.2, 1], metallicFactor: 0.7, roughnessFactor: 0.45 } },
    { name: 'Enclosure', pbrMetallicRoughness: { baseColorFactor: [0.84, 0.86, 0.86, 1], metallicFactor: 0.1, roughnessFactor: 0.55 } },
    { name: 'Glass', pbrMetallicRoughness: { baseColorFactor: [0.06, 0.1, 0.14, 1], metallicFactor: 0.2, roughnessFactor: 0.12 } },
    { name: 'Cabinet', pbrMetallicRoughness: { baseColorFactor: [0.72, 0.75, 0.76, 1], metallicFactor: 0.15, roughnessFactor: 0.6 } },
    { name: 'Screen', pbrMetallicRoughness: { baseColorFactor: [0.05, 0.16, 0.3, 1], metallicFactor: 0, roughnessFactor: 0.2 }, emissiveFactor: [0.1, 0.35, 0.6] },
    { name: 'Safety yellow', pbrMetallicRoughness: { baseColorFactor: [0.95, 0.72, 0.05, 1], metallicFactor: 0, roughnessFactor: 0.6 } },
    { name: 'Table', pbrMetallicRoughness: { baseColorFactor: [0.5, 0.52, 0.55, 1], metallicFactor: 0.85, roughnessFactor: 0.3 } },
    { name: 'Light red', pbrMetallicRoughness: { baseColorFactor: [0.8, 0.1, 0.1, 1], metallicFactor: 0, roughnessFactor: 0.4 } },
    { name: 'Light amber', pbrMetallicRoughness: { baseColorFactor: [0.95, 0.6, 0.05, 1], metallicFactor: 0, roughnessFactor: 0.4 } },
    { name: 'Light green', pbrMetallicRoughness: { baseColorFactor: [0.1, 0.7, 0.25, 1], metallicFactor: 0, roughnessFactor: 0.4 }, emissiveFactor: [0.05, 0.5, 0.15] },
  ];
  const m = Object.fromEntries(materials.map((x, i) => [x.name, i]));
  // metres, Y up, the machine stands on y = 0 with its footprint centred on the origin; the operator side faces +Z
  const parts = [
    { name: 'Base frame', material: m.Frame, shape: merge([box([-0.3, 0.2, 0], [1.9, 0.4, 1.1]), box([-0.3, 0.02, 0], [2.0, 0.04, 1.2])]) },
    { name: 'Enclosure', material: m.Enclosure, shape: merge([box([-0.3, 1.05, -0.05], [1.9, 1.3, 1.0]), box([-0.3, 1.74, -0.05], [1.7, 0.08, 0.8])]) },
    { name: 'Window', material: m.Glass, shape: box([-0.45, 1.15, 0.455], [1.1, 0.7, 0.02]) },
    { name: 'Feed table', material: m.Table, shape: merge([box([-0.3, 0.44, 0.75], [1.5, 0.05, 0.4]), box([-0.95, 0.22, 0.9], [0.06, 0.44, 0.06]), box([0.35, 0.22, 0.9], [0.06, 0.44, 0.06])]) },
    { name: 'Control cabinet', material: m.Cabinet, shape: box([0.95, 0.9, -0.2], [0.5, 1.8, 0.6]) },
    { name: 'Operator panel', material: m.Screen, shape: box([0.95, 1.35, 0.11], [0.36, 0.26, 0.02]) },
    { name: 'Guard rail', material: m['Safety yellow'], shape: merge([box([-0.3, 0.43, 0.56], [1.9, 0.06, 0.04]), box([0.95, 0.06, -0.2], [0.54, 0.12, 0.64])]) },
    { name: 'Stack light red', material: m['Light red'], shape: cylinder([0.95, 2.03, -0.2], 0.04, 0.08) },
    { name: 'Stack light amber', material: m['Light amber'], shape: cylinder([0.95, 1.94, -0.2], 0.04, 0.08) },
    { name: 'Stack light green', material: m['Light green'], shape: cylinder([0.95, 1.85, -0.2], 0.04, 0.08) },
  ];
  return writeGlb('Sample machine', materials, parts);
}

/** A glTF 2.0 binary of named parts, each a shape with one material, under one root node. */
function writeGlb(rootName, materials, parts) {
  const chunks = []; let offset = 0;
  const bufferViews = []; const accessors = []; const meshes = []; const nodes = [];
  const push = (typed, target) => {
    const bytes = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const pad = (4 - (bytes.length % 4)) % 4;
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target });
    chunks.push(bytes, Buffer.alloc(pad)); offset += bytes.length + pad;
    return bufferViews.length - 1;
  };
  for (const part of parts) {
    const pos = new Float32Array(part.shape.pos); const nor = new Float32Array(part.shape.nor);
    const wide = pos.length / 3 > 65535;
    const idx = wide ? new Uint32Array(part.shape.idx) : new Uint16Array(part.shape.idx);
    const min = [Infinity, Infinity, Infinity]; const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], pos[i + k]); max[k] = Math.max(max[k], pos[i + k]); }
    const p = accessors.push({ bufferView: push(pos, 34962), componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max }) - 1;
    const n = accessors.push({ bufferView: push(nor, 34962), componentType: 5126, count: nor.length / 3, type: 'VEC3' }) - 1;
    const i = accessors.push({ bufferView: push(idx, 34963), componentType: wide ? 5125 : 5123, count: idx.length, type: 'SCALAR' }) - 1;
    meshes.push({ name: part.name, primitives: [{ attributes: { POSITION: p, NORMAL: n }, indices: i, material: part.material }] });
    nodes.push({ name: part.name, mesh: meshes.length - 1 });
  }
  nodes.push({ name: rootName, children: parts.map((_, i) => i) });
  const bin = Buffer.concat(chunks);
  const gltf = {
    asset: { version: '2.0', generator: 'SWG360 twin samples', copyright: 'Sample model, free to use' },
    scene: 0, scenes: [{ name: 'Scene', nodes: [nodes.length - 1] }],
    nodes, meshes, materials, accessors, bufferViews, buffers: [{ byteLength: bin.length }],
  };
  let json = Buffer.from(JSON.stringify(gltf), 'utf8');
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
  const jsonHead = Buffer.alloc(8); jsonHead.writeUInt32LE(json.length, 0); jsonHead.writeUInt32LE(0x4e4f534a, 4);
  const binHead = Buffer.alloc(8); binHead.writeUInt32LE(bin.length, 0); binHead.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jsonHead, json, binHead, bin]);
}

// ─────────────────────────────────────────────────────────── the building (GLB)

/** A flat panel through four corners given in order; its normal follows the order of the corners. */
function quad(a, b, c, d) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const len = Math.hypot(...n) || 1;
  const nor = n.map((k) => k / len);
  return { pos: [...a, ...b, ...c, ...d], nor: [...nor, ...nor, ...nor, ...nor], idx: [0, 1, 2, 0, 2, 3] };
}

/**
 * The hall of the demo plant: 111.91 m wide and 114 m deep inside, 9.5 m to
 * the eaves. Metres, Y up, +X east and +Z south, the origin at the north-west
 * inner corner on the floor, so on the plan of the demo data it belongs at
 * x 0, y 0 and is not turned. It has no floor slab: the twin draws the floor
 * with its areas and markings.
 */
const HALL = { w: 111.91, d: 114, eaves: 9.5, pitch: 0.1, bays: [0, 16, 40, 64, 88, 111.91], south: 92 };

function buildingGlb() {
  const materials = [
    { name: 'Plinth', pbrMetallicRoughness: { baseColorFactor: [0.46, 0.48, 0.5, 1], metallicFactor: 0, roughnessFactor: 0.95 } },
    { name: 'Cladding', pbrMetallicRoughness: { baseColorFactor: [0.74, 0.79, 0.83, 1], metallicFactor: 0.35, roughnessFactor: 0.55 }, doubleSided: true },
    { name: 'Daylight band', pbrMetallicRoughness: { baseColorFactor: [0.9, 0.95, 1, 1], metallicFactor: 0, roughnessFactor: 0.3 }, emissiveFactor: [0.45, 0.5, 0.55] },
    { name: 'Steel', pbrMetallicRoughness: { baseColorFactor: [0.2, 0.27, 0.36, 1], metallicFactor: 0.75, roughnessFactor: 0.45 } },
    { name: 'Roof sheet', pbrMetallicRoughness: { baseColorFactor: [0.68, 0.71, 0.74, 1], metallicFactor: 0.4, roughnessFactor: 0.6 }, emissiveFactor: [0.12, 0.13, 0.15], doubleSided: true },
    { name: 'Skylight', pbrMetallicRoughness: { baseColorFactor: [0.93, 0.97, 1, 1], metallicFactor: 0, roughnessFactor: 0.25 }, emissiveFactor: [0.75, 0.8, 0.85], doubleSided: true },
    { name: 'Door', pbrMetallicRoughness: { baseColorFactor: [0.88, 0.89, 0.88, 1], metallicFactor: 0.3, roughnessFactor: 0.5 } },
    { name: 'Door frame', pbrMetallicRoughness: { baseColorFactor: [0.95, 0.72, 0.05, 1], metallicFactor: 0, roughnessFactor: 0.6 } },
  ];
  const m = Object.fromEntries(materials.map((x, i) => [x.name, i]));
  const { w: W, d: D, eaves: H, pitch, bays, south } = HALL;
  const T = 0.3;         // wall thickness, outside the inner face
  const PL = 1.2;        // plinth height
  const BAND = [6.3, 7.5];

  // the four walls as runs of boxes outside the inner faces: a plinth, cladding, a daylight band, cladding
  const wallRun = (along, from, to, at, out) => {
    const len = to - from; const mid = (from + to) / 2;
    const piece = (y0, y1, t = T) => along === 'x' ? box([mid, (y0 + y1) / 2, at + (out * t) / 2], [len, y1 - y0, t]) : box([at + (out * t) / 2, (y0 + y1) / 2, mid], [t, y1 - y0, len]);
    return { plinth: piece(0, PL, T + 0.1), low: piece(PL, BAND[0]), band: piece(BAND[0], BAND[1], T * 0.6), high: piece(BAND[1], H) };
  };
  const runs = [
    wallRun('x', -T, W + T, 0, -1),      // north
    wallRun('x', -T, W + T, D, 1),       // south
    wallRun('z', 0, D, 0, -1),           // west
    wallRun('z', 0, D, W, 1),            // east
  ];

  // columns on the bay lines, at most 7.6 m apart, and on the line between the bays and the south block
  const columns = [];
  const col = (x, z) => columns.push(box([x, H / 2, z], [0.4, H, 0.4]), box([x, 0.15, z], [0.7, 0.3, 0.7]));
  const steps = (from, to, max) => { const n = Math.max(1, Math.ceil((to - from) / max)); return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n); };
  const inset = (x) => Math.min(W - 0.25, Math.max(0.25, x));
  for (const x of bays) for (const z of steps(0.25, south, 7.6)) col(inset(x), z);
  for (const x of [0, 27.4, 39, 70.9, W]) for (const z of steps(south, D - 0.25, 7.4).slice(1)) col(inset(x), z);

  // eaves beams along every bay line and tie beams across at every second frame
  const beams = [];
  for (const x of bays) beams.push(box([inset(x), H - 0.25, D / 2], [0.3, 0.5, D]));
  for (const z of steps(0.25, D - 0.25, 15.2)) beams.push(box([W / 2, H - 0.3, z], [W, 0.36, 0.2]));

  // the roof: one ridge over each bay, running north to south; sheets, gables at both ends and skylight strips
  const sheets = []; const gables = []; const lights = [];
  for (let i = 0; i + 1 < bays.length; i++) {
    const x0 = bays[i] - (i === 0 ? T : 0); const x1 = bays[i + 1] + (i + 2 === bays.length ? T : 0);
    const xm = (x0 + x1) / 2; const ridge = H + ((x1 - x0) / 2) * pitch;
    const z0 = -T; const z1 = D + T;
    sheets.push(quad([x0, H, z1], [xm, ridge, z1], [xm, ridge, z0], [x0, H, z0]), quad([xm, ridge, z1], [x1, H, z1], [x1, H, z0], [xm, ridge, z0]));
    // the gable ends close the triangle between the eaves and the ridge
    gables.push({ pos: [x0, H, z0, x1, H, z0, xm, ridge, z0], nor: [0, 0, -1, 0, 0, -1, 0, 0, -1], idx: [0, 2, 1] }, { pos: [x0, H, z1, x1, H, z1, xm, ridge, z1], nor: [0, 0, 1, 0, 0, 1, 0, 0, 1], idx: [0, 1, 2] });
    // skylights: a strip 1.6 m wide half-way up each slope, in runs of 9 m with 6 m between them;
    // each lies just over the sheet and just under it, so it shows from outside and from the floor
    for (let z = 4; z + 9 < D; z += 15) {
      for (const side of [-1, 1]) for (const lift of [0.03, -0.03]) {
        const a = xm + side * (x1 - x0) * 0.2; const b = xm + side * ((x1 - x0) * 0.2 + 1.6);
        const ya = ridge - Math.abs(a - xm) * pitch + lift; const yb = ridge - Math.abs(b - xm) * pitch + lift;
        lights.push(side < 0 ? quad([b, yb, z + 9], [a, ya, z + 9], [a, ya, z], [b, yb, z]) : quad([a, ya, z + 9], [b, yb, z + 9], [b, yb, z], [a, ya, z]));
      }
    }
  }

  // doors: receiving in the north wall of the warehouse, three dock doors in the south wall of dispatch, and one for people in the office
  const doors = []; const frames = [];
  const door = (x, z, out, w, h) => {
    doors.push(box([x, h / 2, z + (out * T) / 2], [w, h, T + 0.16]));
    frames.push(box([x - w / 2 - 0.1, h / 2 + 0.1, z + (out * T) / 2], [0.2, h + 0.2, T + 0.2]), box([x + w / 2 + 0.1, h / 2 + 0.1, z + (out * T) / 2], [0.2, h + 0.2, T + 0.2]), box([x, h + 0.1, z + (out * T) / 2], [w, 0.2, T + 0.2]));
  };
  door(8, 0, -1, 5, 5.2);
  for (const x of [45.5, 55, 64.5]) door(x, D, 1, 4.5, 5);
  door(100, D, 1, 1.8, 2.3);

  const parts = [
    { name: 'Plinth', material: m.Plinth, shape: merge(runs.map((r) => r.plinth)) },
    { name: 'Wall cladding', material: m.Cladding, shape: merge([...runs.map((r) => r.low), ...runs.map((r) => r.high), ...gables]) },
    { name: 'Daylight band', material: m['Daylight band'], shape: merge(runs.map((r) => r.band)) },
    { name: 'Columns', material: m.Steel, shape: merge(columns) },
    { name: 'Beams', material: m.Steel, shape: merge(beams) },
    { name: 'Roof', material: m['Roof sheet'], shape: merge(sheets) },
    { name: 'Skylights', material: m.Skylight, shape: merge(lights) },
    { name: 'Doors', material: m.Door, shape: merge(doors) },
    { name: 'Door frames', material: m['Door frame'], shape: merge(frames) },
  ];
  return { file: writeGlb('Sample building', materials, parts), triangles: parts.reduce((n, p) => n + p.shape.idx.length / 3, 0) };
}

// ─────────────────────────────────────────────────────────── the scan (Gaussian splat PLY)

/** Where the scanner's own frame sits against the bay: the scan is turned by HEADING degrees and starts SHIFT metres away. */
const SCAN = { width: 24, depth: 18, heading: 24, shift: [7.5, -3.2], marks: { red: [0, 0], blue: [24, 0] } };

function scanPly() {
  // the same numbers every time
  let seed = 20261217;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const jitter = (v, by) => v + (rnd() - 0.5) * by;
  const splats = [];
  /** A splat at p (bay frame: x east, y up, z south, metres) with size s along x, y, z, colour c and opacity a. */
  const add = (p, s, c, a = 0.96) => splats.push({ p, s, c: c.map((v) => Math.max(0, Math.min(1, jitter(v, 0.05)))), a });

  const W = SCAN.width; const D = SCAN.depth;
  // floor: flat discs every 0.3 m, with the walkway painted on it
  for (let x = 0.15; x < W; x += 0.3) for (let z = 0.15; z < D; z += 0.3) {
    const line = Math.abs(x - 3) < 0.09 || Math.abs(x - 21) < 0.09 || (Math.abs(z - 15) < 0.09 && x > 3 && x < 21);
    const walk = x > 9.6 && x < 14.4;
    const c = line ? [0.92, 0.74, 0.08] : walk ? [0.34, 0.5, 0.4] : [0.56, 0.56, 0.54];
    add([jitter(x, 0.04), jitter(0, 0.004), jitter(z, 0.04)], [0.17, 0.012, 0.17], c);
  }
  // north wall and west wall, 6 m high
  for (let x = 0.2; x < W; x += 0.4) for (let y = 0.2; y < 6; y += 0.4) add([jitter(x, 0.05), y, jitter(-0.05, 0.01)], [0.23, 0.23, 0.02], y < 1.2 ? [0.42, 0.46, 0.5] : [0.82, 0.83, 0.8]);
  for (let z = 0.2; z < D; z += 0.4) for (let y = 0.2; y < 6; y += 0.4) add([jitter(-0.05, 0.01), y, jitter(z, 0.05)], [0.02, 0.23, 0.23], y < 1.2 ? [0.42, 0.46, 0.5] : [0.8, 0.81, 0.78]);
  // steel columns on a 6 m grid along both sides
  for (const cx of [0.35, W - 0.35]) for (const cz of [0.35, 6, 12, D - 0.35]) {
    for (let y = 0.15; y < 6; y += 0.3) for (const [dx, dz] of [[0.18, 0], [-0.18, 0], [0, 0.18], [0, -0.18]]) add([cx + dx, y, cz + dz], dx ? [0.02, 0.17, 0.13] : [0.13, 0.17, 0.02], [0.3, 0.36, 0.44]);
  }
  // six panels standing in a row, 0.8 x 2.2 x 0.9 m
  for (let k = 0; k < 6; k++) {
    const px = 4.4 + k * 0.82; const pz = 7; const w = 0.8; const h = 2.2; const d = 0.9;
    const body = [0.77, 0.79, 0.77]; const door = k % 2 ? [0.7, 0.72, 0.71] : [0.74, 0.76, 0.75];
    for (let y = 0.14; y < h; y += 0.24) {
      for (let x = -w / 2 + 0.1; x < w / 2; x += 0.2) { add([px + x, y, pz + d / 2], [0.11, 0.13, 0.015], door); add([px + x, y, pz - d / 2], [0.11, 0.13, 0.015], body); }
      for (let z = -d / 2 + 0.1; z < d / 2; z += 0.2) { if (k === 0) add([px - w / 2, y, pz + z], [0.015, 0.13, 0.11], body); if (k === 5) add([px + w / 2, y, pz + z], [0.015, 0.13, 0.11], body); }
    }
    for (let x = -w / 2 + 0.1; x < w / 2; x += 0.2) for (let z = -d / 2 + 0.1; z < d / 2; z += 0.2) add([px + x, h, pz + z], [0.11, 0.015, 0.11], body);
    // the handle and the name plate, so the panels read as panels
    add([px + 0.28, 1.1, pz + d / 2 + 0.02], [0.02, 0.09, 0.02], [0.1, 0.1, 0.1]);
    add([px - 0.1, 1.85, pz + d / 2 + 0.02], [0.1, 0.04, 0.01], [0.15, 0.3, 0.55]);
  }
  // survey marks on the floor: a red one at the north-west corner, a blue one at the north-east corner
  for (const [key, colour] of [['red', [0.9, 0.08, 0.08]], ['blue', [0.08, 0.25, 0.95]]]) {
    const [mx, mz] = SCAN.marks[key];
    const sx = mx === 0 ? 1 : -1;
    for (let i = 0; i < 6; i++) { add([mx + sx * (0.08 + i * 0.12), 0.012, mz + 0.06], [0.07, 0.012, 0.05], colour, 0.99); add([mx + sx * 0.06, 0.012, mz + 0.08 + i * 0.12], [0.05, 0.012, 0.07], colour, 0.99); }
    add([mx + sx * 0.06, 0.02, mz + 0.06], [0.05, 0.02, 0.05], [1, 1, 1], 0.99);
  }

  // into the scanner's own frame: turned about the vertical and shifted, as a capture is
  const a = (SCAN.heading * Math.PI) / 180; const cos = Math.cos(a); const sin = Math.sin(a);
  const [tx, tz] = SCAN.shift;
  // A turn by `a` about +Y takes (x, z) to (x cos + z sin, -x sin + z cos); as a quaternion (w, x, y, z) it is (cos a/2, 0, sin a/2, 0).
  // The file then stores everything with Y down: a half turn about X, which takes (x, y, z) to (x, -y, -z) and that
  // quaternion to (0, cos a/2, 0, sin a/2). The viewer's "Y down" setting turns it back upright.
  const qx = Math.cos(a / 2); const qz = Math.sin(a / 2);
  const props = ['x', 'y', 'z', 'nx', 'ny', 'nz', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'];
  const header = ['ply', 'format binary_little_endian 1.0', 'comment SWG360 sample site scan: Gaussian splats in metres, Y down', `element vertex ${splats.length}`, ...props.map((p) => `property float ${p}`), 'end_header', ''].join('\n');
  const body = Buffer.alloc(splats.length * props.length * 4);
  const C0 = 0.28209479177387814;
  let o = 0;
  for (const s of splats) {
    const x = s.p[0] * cos + s.p[2] * sin + tx; const z = -s.p[0] * sin + s.p[2] * cos + tz;
    const values = [
      x, -s.p[1], -z, 0, 0, 0,
      (s.c[0] - 0.5) / C0, (s.c[1] - 0.5) / C0, (s.c[2] - 0.5) / C0,
      Math.log(s.a / (1 - s.a)),
      Math.log(s.s[0]), Math.log(s.s[1]), Math.log(s.s[2]),
      0, qx, 0, qz,
    ];
    for (const v of values) { body.writeFloatLE(v, o); o += 4; }
  }
  return { file: Buffer.concat([Buffer.from(header, 'latin1'), body]), count: splats.length };
}

// ─────────────────────────────────────────────────────────── write or check

const glb = machineGlb();
const hall = buildingGlb();
const scan = scanPly();
const files = [['sample-machine.glb', glb], ['sample-building.glb', hall.file], ['sample-scan.ply', scan.file]];

if (process.argv.includes('--check')) {
  let same = true;
  for (const [name, bytes] of files) {
    const path = join(out, name);
    const ok = existsSync(path) && readFileSync(path).equals(bytes);
    console.log(`${ok ? 'same     ' : 'DIFFERENT'}  docs/twin/samples/${name}`);
    same &&= ok;
  }
  process.exit(same ? 0 : 1);
}

mkdirSync(out, { recursive: true });
for (const [name, bytes] of files) writeFileSync(join(out, name), bytes);
console.log(`docs/twin/samples/sample-machine.glb   ${(glb.length / 1024).toFixed(1)} KB  glTF 2.0 binary, metres, Y up`);
console.log(`docs/twin/samples/sample-building.glb  ${(hall.file.length / 1024).toFixed(1)} KB  glTF 2.0 binary, metres, Y up, ${hall.triangles} triangles, a hall ${HALL.w} x ${HALL.d} m`);
console.log(`docs/twin/samples/sample-scan.ply      ${(scan.file.length / 1024).toFixed(0)} KB  ${scan.count} Gaussian splats, metres, Y down, scanner frame turned ${SCAN.heading} degrees`);
