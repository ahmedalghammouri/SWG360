'use client';

/**
 * Real 3D models in the twin.
 *
 * The plant is drawn from its records. Where a real model exists it is shown
 * with that drawing or in its place: the building, a machine or any other
 * object as a GLB file, and a scan of the site as Gaussian splats laid over
 * the plan. Every model has a placement on the plan in metres, so it follows
 * the same drawing as everything else. The tools here put it there: by
 * numbers, by a click on the floor, or by two points of the model and the two
 * points of the plan they belong on.
 *
 * Files are read from the API with the reader's session and released when the
 * model leaves the picture. The loaders are fetched only when a model needs
 * them, so a plant without models pays nothing for them.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import * as THREE from 'three';

import { apiClient } from '@/services/api.client';
import type { ModelPlace, TwinModel } from '../types';
import { CYL, Tag } from './kit';
import { snapTo, type Hover, type Pt, type SnapTargets } from './measure';

const RAD = Math.PI / 180;
/** Out of reach: a cut at this height cuts nothing. */
const FAR = 1e6;

// ─────────────────────────────────────────────────────────── placement

/**
 * How a model is turned. rx and rz say which way is up in the file (a GLB has
 * Y up; most captured scans have Y down; CAD and survey files often Z up). ry
 * is its heading on the plan in degrees, clockwise seen from above, the same
 * way the layout turns a machine.
 */
export function placeEuler(p: { rx: number; ry: number; rz: number }): THREE.Euler {
  return new THREE.Euler(p.rx * RAD, -p.ry * RAD, p.rz * RAD, 'YXZ');
}

const norm = (deg: number) => { const d = ((deg % 360) + 360) % 360; return d > 180 ? d - 360 : d; };
const round = (v: number, digits: number) => { const k = 10 ** digits; return Math.round(v * k) / k; };

export interface Alignment {
  place: Pick<ModelPlace, 'x' | 'z' | 'ry' | 'scale'>;
  /** distance between the two points in the model as it is now, and between the two points of the plan, in metres */
  modelDist: number; planDist: number;
  /** how far each point lands from where it belongs once the model is laid; 0 unless the size is kept and the distances differ */
  miss: number;
}

/**
 * Lay a model on the plan with two points. a1 and a2 are two points of the
 * model where they are now, b1 and b2 where they belong, all on the plan in
 * metres. The model is turned and moved, and sized too unless `keepSize`, so
 * that a1 lands on b1 and a2 on b2. When the size is kept and the distances
 * differ, the difference is shared between the two points.
 */
export function alignTwoPoints(p: ModelPlace, a1: Pt, b1: Pt, a2: Pt, b2: Pt, keepSize: boolean): Alignment | null {
  const modelDist = Math.hypot(a2[0] - a1[0], a2[1] - a1[1]);
  const planDist = Math.hypot(b2[0] - b1[0], b2[1] - b1[1]);
  if (modelDist < 0.01 || planDist < 0.01) return null;
  const k = keepSize ? 1 : planDist / modelDist;
  // the heading of a line on the plan, clockwise from north-to-south seen from above
  const heading = (from: Pt, to: Pt) => Math.atan2(to[0] - from[0], to[1] - from[1]);
  // a turn of the picture by `t` about the vertical takes (x, z) to (x cos t + z sin t, -x sin t + z cos t)
  const t = heading(b1, b2) - heading(a1, a2);
  const cos = Math.cos(t), sin = Math.sin(t);
  const turn = (x: number, z: number): Pt => [x * cos + z * sin, -x * sin + z * cos];
  // the middle of the model's two points goes to the middle of the plan's two points
  const am: Pt = [(a1[0] + a2[0]) / 2, (a1[1] + a2[1]) / 2], bm: Pt = [(b1[0] + b2[0]) / 2, (b1[1] + b2[1]) / 2];
  // the model's own origin, seen from the middle of its two points, turns and grows with it
  const [ox, oz] = turn((p.x - am[0]) * k, (p.z - am[1]) * k);
  return {
    place: { x: round(bm[0] + ox, 3), z: round(bm[1] + oz, 3), ry: round(norm(p.ry - t / RAD), 2), scale: round(p.scale * k, 6) },
    modelDist, planDist, miss: Math.abs(planDist - modelDist * k) / 2,
  };
}

/** The box of a model as it is turned and sized, around its own origin, in metres. */
function boxAsPlaced(box: THREE.Box3, p: Pick<ModelPlace, 'rx' | 'ry' | 'rz' | 'scale'>): Pick<ModelStatus, 'size' | 'centre' | 'base'> {
  if (box.isEmpty()) return { size: [0, 0, 0], centre: [0, 0], base: 0 };
  const m = new THREE.Matrix4().compose(new THREE.Vector3(), new THREE.Quaternion().setFromEuler(placeEuler(p)), new THREE.Vector3(p.scale, p.scale, p.scale));
  const b = box.clone().applyMatrix4(m);
  return { size: [b.max.x - b.min.x, b.max.z - b.min.z, b.max.y - b.min.y], centre: [(b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2], base: b.min.y };
}

// ─────────────────────────────────────────────────────────── what the screen knows about each model

export interface ModelStatus {
  /** arriving, in the picture, failed, or not shown now (its layer is off, or the picture is in its lightest mode) */
  state: 'loading' | 'ready' | 'error' | 'off';
  /** share of the file that has arrived, 0 to 1 */
  progress?: number;
  error?: string;
  /** triangles of a model, splats of a scan */
  count?: number;
  /** as turned and sized, in metres: across (east to west), deep (north to south), high */
  size?: [number, number, number];
  /** middle of its footprint, from its own origin, in metres on the plan */
  centre?: [number, number];
  /** height of its lowest point above its own origin */
  base?: number;
}
const NONE: Record<string, ModelStatus> = {};
let statuses: Record<string, ModelStatus> = NONE;
const watchers = new Set<() => void>();
function report(id: string, s: ModelStatus | null) {
  const next = { ...statuses };
  if (s) next[id] = s; else delete next[id];
  statuses = next;
  watchers.forEach((w) => w());
}
function reportBox(id: string, box: Pick<ModelStatus, 'size' | 'centre' | 'base'>) {
  const cur = statuses[id];
  if (cur) report(id, { ...cur, ...box });
}
const watch = (l: () => void) => { watchers.add(l); return () => { watchers.delete(l); }; };
/** The state of every model of the picture, for the panel and for whatever stands in for a model until it is there. */
export function useModelStatus(): Record<string, ModelStatus> {
  return useSyncExternalStore(watch, () => statuses, () => NONE);
}

/** Everything in the picture that came from a file, by model id. */
const registry = new Map<string, Loaded>();

/**
 * Height above the plant floor, in metres, at which the model's own floor is
 * now: the lowest point of a model, the densest low layer of a scan. Lower the
 * model by this much and it stands on the floor. Null while it is not in the
 * picture.
 */
export function modelFloor(id: string): number | null {
  return registry.get(id)?.floor() ?? null;
}

// ─────────────────────────────────────────────────────────── reading the files

interface Loaded {
  object: THREE.Object3D;
  splat: boolean;
  count: number;
  /** the model's own box, before it is turned, sized and placed */
  box: THREE.Box3;
  /** cut the model open above this height of the plant (world metres); null shows it whole */
  cutAt(y: number | null): void;
  /** heights of the model's points above the plant floor as it stands now, for finding its floor */
  floor(): number | null;
  dispose(): void;
}

function problem(e: unknown): string {
  const ax = e as { response?: { data?: unknown; status?: number }; message?: string };
  let body = ax?.response?.data;
  // the file is asked for as bytes, so a refusal arrives as bytes too
  if (body instanceof ArrayBuffer) { try { body = JSON.parse(new TextDecoder().decode(body)); } catch { body = null; } }
  const msg = (body as { message?: string | string[] } | null)?.message;
  return String((Array.isArray(msg) ? msg.join('; ') : msg) ?? ax?.message ?? 'The model could not be read');
}

async function download(m: TwinModel, signal: AbortSignal, onProgress: (share: number) => void): Promise<ArrayBuffer> {
  const r = await apiClient.get<ArrayBuffer>(`/twin/models/${m.id}/file`, {
    // the address changes with the file, so the browser can keep what it has read
    params: { v: m.rev }, responseType: 'arraybuffer', timeout: 0, signal, headers: { Accept: '*/*' },
    onDownloadProgress: (e) => onProgress(Math.min(1, e.loaded / (e.total || m.size || 1))),
  });
  return r.data;
}

function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry?.dispose();
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!mat) continue;
      for (const v of Object.values(mat)) if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose();
      mat.dispose();
    }
  });
}

type GltfLoader = { parseAsync(data: ArrayBuffer, path: string): Promise<{ scene: THREE.Group }> };
const gltfLoaders = new WeakMap<THREE.WebGLRenderer, Promise<GltfLoader>>();
/** The GLB reader with its decoders for compressed geometry (Draco, Meshopt) and textures (KTX2), all served by this app. */
function gltfLoader(gl: THREE.WebGLRenderer): Promise<GltfLoader> {
  let p = gltfLoaders.get(gl);
  if (!p) {
    p = (async () => {
      const [{ GLTFLoader }, { DRACOLoader }, { KTX2Loader }, { MeshoptDecoder }] = await Promise.all([
        import('three/examples/jsm/loaders/GLTFLoader.js'), import('three/examples/jsm/loaders/DRACOLoader.js'),
        import('three/examples/jsm/loaders/KTX2Loader.js'), import('three/examples/jsm/libs/meshopt_decoder.module.js'),
      ]);
      const loader = new GLTFLoader();
      loader.setDRACOLoader(new DRACOLoader().setDecoderPath('/twin/draco/'));
      loader.setKTX2Loader(new KTX2Loader().setTranscoderPath('/twin/basis/').detectSupport(gl));
      loader.setMeshoptDecoder(MeshoptDecoder);
      return loader;
    })();
    gltfLoaders.set(gl, p);
  }
  return p;
}

async function readGlb(bytes: ArrayBuffer, gl: THREE.WebGLRenderer): Promise<Loaded> {
  const loader = await gltfLoader(gl);
  const { scene: root } = await loader.parseAsync(bytes, '');
  const sharp = Math.min(8, gl.capabilities.getMaxAnisotropy());
  const drop: THREE.Object3D[] = [];
  const materials = new Set<THREE.Material>();
  let triangles = 0;
  root.traverse((o) => {
    // the twin lights the plant itself, and looks through its own camera
    if ((o as THREE.Light).isLight || (o as THREE.Camera).isCamera) { drop.push(o); return; }
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.receiveShadow = true;
    const g = mesh.geometry;
    triangles += (g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3;
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!mat) continue;
      materials.add(mat);
      for (const v of Object.values(mat)) if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).anisotropy = sharp;
    }
  });
  drop.forEach((o) => o.removeFromParent());
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  // one plane cuts the whole model open; out of reach until a cut is asked for
  const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), FAR);
  let cutting = false;
  return {
    object: root, splat: false, count: Math.round(triangles), box,
    cutAt(y) {
      const on = y != null;
      if (on !== cutting) {
        cutting = on;
        for (const mat of materials) { mat.clippingPlanes = on ? [plane] : null; mat.clipShadows = on; mat.needsUpdate = true; }
      }
      plane.constant = y ?? FAR;
    },
    floor() {
      root.updateWorldMatrix(true, true);
      const b = new THREE.Box3().setFromObject(root);
      return b.isEmpty() ? null : b.min.y;
    },
    dispose: () => disposeTree(root),
  };
}

type Spark = typeof import('@sparkjsdev/spark');
let sparkModule: Promise<Spark> | null = null;
/** The Gaussian splat renderer, fetched the first time a scan is shown. */
const spark = () => (sparkModule ??= import('@sparkjsdev/spark'));

async function readSplat(bytes: ArrayBuffer, m: TwinModel): Promise<Loaded> {
  const S = await spark();
  const types = { ply: S.SplatFileType.PLY, spz: S.SplatFileType.SPZ, splat: S.SplatFileType.SPLAT, ksplat: S.SplatFileType.KSPLAT, sog: S.SplatFileType.PCSOGSZIP } as const;
  const mesh = new S.SplatMesh({ fileBytes: bytes, fileType: types[m.format as keyof typeof types], fileName: m.file, raycastable: false });
  await mesh.initialized;
  // an edit of the scan that hides what lies above a level plane; the plane is in the plant's own space, so it stays level however the scan is turned
  const edit = new S.SplatEdit({ rgbaBlendMode: S.SplatEditRgbaBlendMode.MULTIPLY, softEdge: 0.1 });
  const above = new S.SplatEditSdf({ type: S.SplatEditSdfType.PLANE, opacity: 0 });
  // the plane hides what is behind it, and its back looks up
  above.rotation.x = Math.PI / 2;
  above.position.y = FAR;
  edit.addSdf(above);
  mesh.edits = [edit];
  const count = mesh.splats?.getNumSplats() ?? 0;
  return {
    object: mesh, splat: true, count, box: mesh.getBoundingBox(true),
    cutAt(y) { above.position.y = y ?? FAR; },
    floor() {
      // the floor is the densest level layer in the lower half of the scan
      mesh.updateWorldMatrix(true, false);
      const e = mesh.matrixWorld.elements;
      const ys: number[] = [];
      let lo = Infinity, hi = -Infinity;
      mesh.forEachSplat((_i, c) => { const y = e[1] * c.x + e[5] * c.y + e[9] * c.z + e[13]; ys.push(y); if (y < lo) lo = y; if (y > hi) hi = y; });
      if (!ys.length) return null;
      const step = 0.02;
      const bins = new Uint32Array(Math.max(1, Math.ceil((hi - lo) / 2 / step) + 1));
      for (const y of ys) { const i = Math.floor((y - lo) / step); if (i < bins.length) bins[i] += 1; }
      let best = 0;
      for (let i = 1; i < bins.length; i++) if (bins[i] > bins[best]) best = i;
      return lo + (best + 0.5) * step;
    },
    dispose: () => mesh.dispose(),
  };
}

/** Read a model's file and keep it while the model is shown; `on` false leaves it unread. */
function useLoaded(m: TwinModel, on: boolean): Loaded | null {
  const gl = useThree((s) => s.gl);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const { id, rev, format, file, size } = m;
  useEffect(() => {
    if (!on) { report(id, { state: 'off' }); return () => report(id, null); }
    const ctl = new AbortController();
    let made: Loaded | null = null;
    let shown = -1;
    report(id, { state: 'loading', progress: 0 });
    (async () => {
      const bytes = await download({ id, rev, size } as TwinModel, ctl.signal, (share) => {
        const pct = Math.round(share * 100);
        if (pct !== shown) { shown = pct; report(id, { state: 'loading', progress: share }); }
      });
      const l = format === 'glb' ? await readGlb(bytes, gl) : await readSplat(bytes, { format, file } as TwinModel);
      if (ctl.signal.aborted) { l.dispose(); return; }
      made = l;
      registry.set(id, l);
      setLoaded(l);
      report(id, { state: 'ready', count: l.count });
    })().catch((e) => { if (!ctl.signal.aborted) report(id, { state: 'error', error: problem(e) }); });
    return () => {
      ctl.abort();
      if (made) { if (registry.get(id) === made) registry.delete(id); made.dispose(); }
      setLoaded(null);
      report(id, null);
    };
  }, [id, rev, format, file, size, on, gl]);
  // its box as turned and sized, for the panel and for whatever is drawn around it
  const { rx, ry, rz, scale } = m;
  useEffect(() => { if (loaded) reportBox(id, boxAsPlaced(loaded.box, { rx, ry, rz, scale })); }, [loaded, id, rx, ry, rz, scale]);
  return loaded;
}

/**
 * Seen from above, a building or an indoor scan would hide the plant under its
 * roof, so it is cut open at `cut` metres above the floor. With the camera
 * below that height, inside, it is whole.
 */
function useCut(loaded: Loaded | null, cut: number | null) {
  const gl = useThree((s) => s.gl);
  useEffect(() => { if (loaded && !loaded.splat && cut != null) gl.localClippingEnabled = true; }, [gl, loaded, cut]);
  useEffect(() => { if (loaded && cut == null) loaded.cutAt(null); }, [loaded, cut]);
  useFrame(({ camera }) => {
    if (!loaded || cut == null) return;
    loaded.cutAt(camera.position.y > cut + 0.6 ? cut : FAR);
  });
}

function Shown({ m, loaded }: { m: TwinModel; loaded: Loaded }) {
  const { rx, ry, rz } = m;
  const turn = useMemo(() => placeEuler({ rx, ry, rz }), [rx, ry, rz]);
  useCut(loaded, m.cut);
  useEffect(() => {
    if (!loaded.splat) return;
    (loaded.object as THREE.Object3D & { opacity: number }).opacity = m.opacity;
  }, [loaded, m.opacity]);
  // a building keeps the daylight off its own floor, and the plant is lit as a hall is, from inside: its walls and roof cast no shadow
  const casts = m.kind !== 'building';
  useEffect(() => {
    if (loaded.splat) return;
    loaded.object.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = casts; });
  }, [loaded, casts]);
  return (
    <group name={`model:${m.id}`} position={[m.x, m.y, m.z]} rotation={turn} scale={m.scale}>
      <primitive object={loaded.object} dispose={null} />
    </group>
  );
}

/** A model in the frame it is given: the plan for most, the machine's own place for the model of a machine. */
export function Model({ m, on }: { m: TwinModel; on: boolean }) {
  const loaded = useLoaded(m, on);
  return loaded ? <Shown m={m} loaded={loaded} /> : null;
}

/** Draws the splats of every scan in the picture; there is one for the whole picture. */
function SplatRenderer() {
  const gl = useThree((s) => s.gl);
  const [host, setHost] = useState<THREE.Object3D | null>(null);
  useEffect(() => {
    let off = false;
    let made: (THREE.Object3D & { dispose?: () => void }) | null = null;
    void spark().then((S) => {
      if (off) return;
      made = new S.SparkRenderer({ renderer: gl });
      // after the floor markings, so a scan is not painted over by the tint of an area
      made.renderOrder = 4;
      setHost(made);
    });
    return () => { off = true; setHost(null); made?.dispose?.(); };
  }, [gl]);
  return host ? <primitive object={host} dispose={null} /> : null;
}

/**
 * The models that stand on the plan: the building, objects, equipment that is
 * not tied to a machine, and the site scan. The model of a machine is drawn
 * by the machine (see `Model`), so it moves with it on the layout.
 */
export function Models({ models, isOn }: { models: TwinModel[]; isOn: (m: TwinModel) => boolean }) {
  const scans = models.some((m) => m.kind === 'scan' && isOn(m));
  return (
    <group>
      {scans && <SplatRenderer />}
      {models.map((m) => <Model key={m.id} m={m} on={isOn(m)} />)}
    </group>
  );
}

// ─────────────────────────────────────────────────────────── setting points: a place for the model, or two points to lay it by

export interface PickMark { x: number; z: number; label: string; plan: boolean }
export interface PickTool {
  /** a point of the plan catches on corners, edges, unit positions and drawing lines; a point of the model is free */
  snap: boolean;
  marks: PickMark[];
  onPoint: (p: Pt) => void;
  onHover?: (h: Hover | null) => void;
}

const MODEL_DOT = new THREE.MeshBasicMaterial({ color: '#f59e0b', depthTest: false, toneMapped: false });
const PLAN_DOT = new THREE.MeshBasicMaterial({ color: '#22d3ee', depthTest: false, toneMapped: false });
const Y = 0.1;

/** Clicks on the floor set points for the placement tools; the camera still turns with a drag. */
export function ModelPick({ tool, targets, building }: { tool: PickTool; targets: SnapTargets; building: { w: number; d: number } }) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const [hover, setHover] = useState<Hover | null>(null);
  const live = useRef({ tool, targets });
  live.current = { tool, targets };

  useEffect(() => {
    const dom = gl.domElement;
    const ray = new THREE.Raycaster();
    const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    const ndc = new THREE.Vector2();
    let down: { x: number; y: number } | null = null;
    let raf = 0;
    let last: Hover | null = null;
    const at = (e: PointerEvent): Hover | null => {
      const r = dom.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      if (!ray.ray.intersectPlane(floor, hit)) return null;
      const x = hit.x + building.w / 2, z = hit.z + building.d / 2;
      // a scan can lie well outside the building until it is laid on the plan
      if (Math.abs(x) > 5000 || Math.abs(z) > 5000) return null;
      const { tool: t, targets: tg } = live.current;
      if (!t.snap || e.altKey) return { x, z, snap: null };
      const cam = camera as THREE.PerspectiveCamera;
      const perPx = (2 * Math.tan((cam.fov * Math.PI) / 360) * cam.position.distanceTo(hit)) / r.height;
      return snapTo(x, z, Math.max(0.12, perPx * 12), tg, []);
    };
    const move = (e: PointerEvent) => {
      last = at(e);
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; setHover(last); live.current.tool.onHover?.(last); });
    };
    const leave = () => { last = null; setHover(null); live.current.tool.onHover?.(null); };
    const pdown = (e: PointerEvent) => { if (e.button === 0) down = { x: e.clientX, y: e.clientY }; };
    const pup = (e: PointerEvent) => {
      const d = down; down = null;
      if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return;
      const h = at(e);
      if (h) live.current.tool.onPoint([h.x, h.z]);
    };
    dom.addEventListener('pointermove', move);
    dom.addEventListener('pointerleave', leave);
    dom.addEventListener('pointerdown', pdown);
    dom.addEventListener('pointerup', pup);
    const cursor = dom.style.cursor;
    dom.style.cursor = 'crosshair';
    return () => {
      dom.removeEventListener('pointermove', move); dom.removeEventListener('pointerleave', leave);
      dom.removeEventListener('pointerdown', pdown); dom.removeEventListener('pointerup', pup);
      dom.style.cursor = cursor;
      if (raf) cancelAnimationFrame(raf);
      live.current.tool.onHover?.(null);
    };
  }, [gl, camera, building.w, building.d]);

  // a model point and the point of the plan it belongs on come in pairs, one after the other
  const links = useMemo(() => {
    const out: Array<[PickMark, PickMark]> = [];
    for (let i = 0; i + 1 < tool.marks.length; i += 2) out.push([tool.marks[i], tool.marks[i + 1]]);
    return out;
  }, [tool.marks]);

  return (
    <group>
      {links.map(([a, b], i) => <Line key={i} points={[[a.x, Y, a.z], [b.x, Y, b.z]]} color="#22d3ee" lineWidth={2} dashed dashSize={0.5} gapSize={0.35} depthTest={false} renderOrder={50} toneMapped={false} />)}
      {tool.marks.map((p, i) => (
        <group key={i} position={[p.x, Y, p.z]}>
          <mesh geometry={CYL} material={p.plan ? PLAN_DOT : MODEL_DOT} scale={[0.4, 0.02, 0.4]} renderOrder={51} />
          <Tag position={[0, 0.35, 0]} always z={60}>
            <div dir="ltr" className="whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold shadow-md" style={{ background: p.plan ? '#0e7490' : '#b45309', color: '#fff' }}>{p.label}</div>
          </Tag>
        </group>
      ))}
      {hover && <mesh geometry={CYL} material={tool.snap ? PLAN_DOT : MODEL_DOT} position={[hover.x, Y, hover.z]} scale={hover.snap ? [0.5, 0.02, 0.5] : [0.26, 0.02, 0.26]} renderOrder={52} />}
    </group>
  );
}
