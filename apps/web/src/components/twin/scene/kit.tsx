'use client';

/**
 * Building blocks shared by the 3D scene: unit shapes scaled to size, the
 * material palette, status lights, the selection ring, labels that fade with
 * distance, and the frame of a bay (length and width whichever way it lies).
 */
import { useLayoutEffect, useMemo, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

import type { TwinRect } from '../types';
import { Part } from './batch';

export const AMBER = '#F5B800';

/** One box, cylinder and sphere geometry for the whole scene; every part is one of them scaled. */
export const BOX = new THREE.BoxGeometry(1, 1, 1);
export const CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 20);
export const SPH = new THREE.SphereGeometry(0.5, 18, 12);
export const DOME = new THREE.SphereGeometry(0.5, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2);
export const PLANE = new THREE.PlaneGeometry(1, 1);

const std = (color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.1, ...o });

/** The palette: one material per surface kind, shared by every mesh. */
export const M = {
  steel: std('#4b5563', { metalness: 0.55, roughness: 0.45 }),
  steelLight: std('#9ca3af', { metalness: 0.5, roughness: 0.4 }),
  steelDark: std('#1f2937', { metalness: 0.4, roughness: 0.5 }),
  machine: std('#2f4b66', { metalness: 0.35, roughness: 0.5 }),
  machineLight: std('#d5dce3', { metalness: 0.3, roughness: 0.45 }),
  cabinet: std('#d7dbde', { metalness: 0.25, roughness: 0.55 }),
  door: std('#e9ecee', { metalness: 0.2, roughness: 0.5 }),
  dark: std('#111827', { metalness: 0.2, roughness: 0.45 }),
  plinth: std('#334155', { roughness: 0.7 }),
  yellow: std(AMBER, { metalness: 0.25, roughness: 0.5 }),
  red: std('#dc2626', { roughness: 0.5 }),
  blue: std('#1d4ed8', { roughness: 0.5 }),
  green: std('#15803d', { roughness: 0.6 }),
  orange: std('#ea580c', { roughness: 0.55 }),
  white: std('#f8fafc', { roughness: 0.6 }),
  rubber: std('#0f172a', { roughness: 0.9, metalness: 0 }),
  copper: std('#c2703a', { metalness: 0.95, roughness: 0.28 }),
  tin: std('#cfd6dc', { metalness: 0.95, roughness: 0.22 }),
  wood: std('#b98b52', { roughness: 0.85, metalness: 0 }),
  pallet: std('#a07a48', { roughness: 0.9, metalness: 0 }),
  carton: std('#c9a26b', { roughness: 0.9, metalness: 0 }),
  cartonDark: std('#a8834f', { roughness: 0.9, metalness: 0 }),
  concrete: std('#8b949e', { roughness: 0.95, metalness: 0 }),
  asphalt: std('#2b3442', { roughness: 0.95, metalness: 0 }),
  plastic: std('#1e3a8a', { roughness: 0.5 }),
  glass: std('#9cc4dd', { transparent: true, opacity: 0.28, roughness: 0.1, metalness: 0.2, side: THREE.DoubleSide, depthWrite: false }),
  mesh: std('#94a3b8', { transparent: true, opacity: 0.22, roughness: 0.6, side: THREE.DoubleSide, depthWrite: false }),
  film: std('#e2e8f0', { transparent: true, opacity: 0.34, roughness: 0.2, depthWrite: false }),
  screen: std('#0b1220', { emissive: '#38bdf8', emissiveIntensity: 0.55, roughness: 0.3 }),
  skin: std('#c08a5b', { roughness: 0.8, metalness: 0 }),
  pants: std('#1e3a5f', { roughness: 0.85, metalness: 0 }),
  helmet: std('#facc15', { roughness: 0.4 }),
  helmetLead: std('#f8fafc', { roughness: 0.4 }),
  helmetQc: std('#2563eb', { roughness: 0.4 }),
  wire: [std('#dc2626'), std('#facc15'), std('#2563eb'), std('#16a34a'), std('#111827')],
  liquid: [std('#7dd3fc', { roughness: 0.15, metalness: 0.3 }), std('#bbf7d0', { roughness: 0.15, metalness: 0.3 }), std('#d4d4d8', { roughness: 0.1, metalness: 0.8 }), std('#fde68a', { roughness: 0.15, metalness: 0.3 })],
};

const glowCache = new Map<string, THREE.MeshStandardMaterial>();
/** A lit surface in a status colour. */
export function glow(color: string, intensity = 0.9): THREE.MeshStandardMaterial {
  const key = `${color}:${intensity}`;
  let m = glowCache.get(key);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.5 }); glowCache.set(key, m); }
  return m;
}
const flatCache = new Map<string, THREE.MeshStandardMaterial>();
/** A plain painted surface in any colour. */
export function paint(color: string): THREE.MeshStandardMaterial {
  let m = flatCache.get(color);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: 0.65, metalness: 0.05 }); flatCache.set(color, m); }
  return m;
}

type V3 = [number, number, number];
/** A box of size `s` centred at `p`. */
export function B({ s, p, m, r, shadow = false }: { s: V3; p: V3; m: THREE.Material; r?: V3; shadow?: boolean }) {
  return <Part g={BOX} s={s} p={p} r={r} m={m} cast={shadow} receive={shadow} />;
}
/** A cylinder of diameter `d` and height `h` centred at `p`. */
export function C({ d, h, p, m, r, shadow = false }: { d: number; h: number; p: V3; m: THREE.Material; r?: V3; shadow?: boolean }) {
  return <Part g={CYL} s={[d, h, d]} p={p} r={r} m={m} cast={shadow} />;
}
/** A ball of diameter `d` centred at `p`. */
export function S({ d, p, m }: { d: number; p: V3; m: THREE.Material }) {
  return <Part g={SPH} s={d} p={p} m={m} />;
}
/** The upper half of a ball of diameter `d`, its flat side at `p`. */
export function Dome({ d, p, m }: { d: number; p: V3; m: THREE.Material }) {
  return <Part g={DOME} s={d} p={p} m={m} />;
}

/** A light that beats: a hold, an andon call, a machine down. */
export function Pulse({ color, y, size = 0.28, speed = 5 }: { color: string; y: number; size?: number; speed?: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.5 }), [color]);
  useFrame(({ clock }) => {
    const m = ref.current;
    if (!m) return;
    const k = 0.5 + 0.5 * Math.sin(clock.elapsedTime * speed);
    mat.emissiveIntensity = 0.6 + k * 2.2;
    m.scale.setScalar(size * (1.7 + k * 0.7));
  });
  return <mesh ref={ref} geometry={SPH} position={[0, y, 0]} material={mat} />;
}

/** The turning ring under whatever is selected. */
export function Ring({ r, color = AMBER }: { r: number; color?: string }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => { if (ref.current) ref.current.rotation.z = clock.elapsedTime * 0.8; });
  return (
    <mesh ref={ref} rotation-x={-Math.PI / 2} position={[0, 0.05, 0]}>
      <ringGeometry args={[r, r + Math.max(0.1, r * 0.09), 48, 1, 0, Math.PI * 1.7]} />
      <meshBasicMaterial color={color} side={THREE.DoubleSide} />
    </mesh>
  );
}

/** Red, amber and green stack light of a machine; the lamp of its state is lit. */
export function StackLight({ status, p }: { status: string; p: V3 }) {
  const lit = status === 'DOWN' ? 0 : status === 'MAINTENANCE' ? 1 : status === 'RUNNING' ? 2 : -1;
  const cols = ['#e11d48', '#f59e0b', '#10b981'];
  return (
    <group position={p}>
      <C d={0.05} h={0.5} p={[0, 0.25, 0]} m={M.steelDark} />
      {cols.map((c, i) => <C key={c} d={0.11} h={0.11} p={[0, 0.78 - i * 0.12, 0]} m={i === lit ? glow(c, 1.6) : paint(i === 0 ? '#5b1522' : i === 1 ? '#5a3d0a' : '#0c4030')} />)}
    </group>
  );
}

/** The camera matrices are brought up to date once per frame (the clock reads the same for every label of a frame), by the first label that asks. */
let labelFrame = -1;
const camDir = new THREE.Vector3();
/** The top band of the picture that the page's tool row lies over, in pixels: a label there would show through the gaps between the buttons, so it fades out. */
let labelTop = 0;
export const keepLabelsBelow = (px: number) => { labelTop = px; };

/**
 * A label that follows a point of the scene and fades out when the camera is
 * far, so a whole-plant view stays readable and a close view shows every name.
 * The label is ordinary HTML laid over the picture: it keeps its size and stays
 * sharp at any distance. Each label owns its element and its React root for as
 * long as it is mounted, and a label that is hidden costs nothing per frame.
 */
export function Tag({ position, near = 60, always = false, z = 10, children, compact, compactBeyond = 150 }: {
  position: V3; near?: number; always?: boolean; z?: number; children: React.ReactNode;
  /** a shorter form shown instead when the camera is further away than `compactBeyond` */
  compact?: React.ReactNode; compactBeyond?: number;
}) {
  const group = useRef<THREE.Group>(null);
  const gl = useThree((s) => s.gl);
  const host = useRef<HTMLDivElement | null>(null);
  const root = useRef<Root | null>(null);
  const v = useMemo(() => new THREE.Vector3(), []);
  /** what the element shows now, so the page is only touched when something changes */
  const st = useRef({ off: true, shown: false, far: null as boolean | null, x: NaN, y: NaN, zi: NaN, t: 0 });

  useLayoutEffect(() => {
    const parent = gl.domElement.parentNode;
    if (!parent) return;
    const div = document.createElement('div');
    div.style.cssText = 'position:absolute;top:0;left:0;pointer-events:none;display:none;';
    parent.appendChild(div);
    const r = createRoot(div);
    host.current = div; root.current = r;
    st.current = { off: true, shown: false, far: null, x: NaN, y: NaN, zi: NaN, t: 0 };
    return () => {
      host.current = null; root.current = null;
      div.remove();
      // a root cannot be unmounted from inside a render that is under way
      window.setTimeout(() => r.unmount(), 0);
    };
  }, [gl]);

  useLayoutEffect(() => {
    root.current?.render(
      <div style={{ transform: 'translate3d(-50%,-50%,0)', opacity: 0, transition: 'opacity 0.25s' }}>
        <div>{children}</div>
        {compact != null && <div style={{ display: 'none' }}>{compact}</div>}
      </div>,
    );
  });

  useFrame(({ camera, size, clock }) => {
    const g = group.current, h = host.current;
    const d = h?.firstElementChild as HTMLElement | null | undefined;
    if (!g || !h || !d) return;
    const s = st.current;
    const now = clock.elapsedTime;
    if (now !== labelFrame) { labelFrame = now; camera.updateMatrixWorld(); camera.getWorldDirection(camDir); }
    g.updateWorldMatrix(true, false);
    v.setFromMatrixPosition(g.matrixWorld);
    const dist = camera.position.distanceTo(v);
    const ahead = (v.x - camera.position.x) * camDir.x + (v.y - camera.position.y) * camDir.y + (v.z - camera.position.z) * camDir.z > 0;
    const inReach = ahead && (always || dist < near);
    // hidden and already off the page: nothing to work out
    if (!inReach && s.off) return;
    v.project(camera);
    const x = Math.round((v.x * 0.5 + 0.5) * size.width * 10) / 10, y = Math.round((-v.y * 0.5 + 0.5) * size.height * 10) / 10;
    const show = inReach && y >= labelTop;
    if (!show) {
      if (s.shown) { d.style.opacity = '0'; s.shown = false; s.t = now; }
      // once it has faded (or at once when the point went behind the camera) the label leaves the page
      if (!s.off && (!ahead || now - s.t > 0.3)) { h.style.display = 'none'; s.off = true; }
      if (s.off) return;
    } else if (s.off) {
      h.style.display = ''; s.off = false;
    } else if (!s.shown) {
      d.style.opacity = '1'; s.shown = true;
    }
    if (compact != null && d.children.length > 1) {
      const isFar = dist > compactBeyond;
      if (isFar !== s.far) { s.far = isFar; (d.children[0] as HTMLElement).style.display = isFar ? 'none' : ''; (d.children[1] as HTMLElement).style.display = isFar ? '' : 'none'; }
    }
    if (x !== s.x || y !== s.y) { s.x = x; s.y = y; h.style.transform = `translate3d(${x}px,${y}px,0)`; }
    // nearer labels lie over the ones behind them
    const zi = Math.max(0, Math.round(z * (1 - dist / camera.far)));
    if (zi !== s.zi) { s.zi = zi; h.style.zIndex = String(zi); }
  });
  return <group ref={group} position={position} />;
}

/**
 * The frame of a bay: `u` runs along its long side from the head, `v` across
 * it, so fittings are placed the same way whether the bay lies down or across
 * the plan. `yaw` turns a part modelled along z to lie along the bay.
 */
export function bay(r: TwinRect) {
  const long = r.d >= r.w;
  const L = long ? r.d : r.w;
  const W = long ? r.w : r.d;
  const at = (u: number, v: number): [number, number] => (long ? [r.x + v, r.z + u] : [r.x + u, r.z + v]);
  return { long, L, W, at, yaw: long ? 0 : Math.PI / 2 };
}

/** Evenly spaced points from `a` to `b`, at most `step` apart. */
export function spaced(a: number, b: number, step: number): number[] {
  const n = Math.max(1, Math.round((b - a) / step));
  return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
}

/** Many copies of one geometry (pallets, cartons, columns, lamps) drawn in one call. */
export function Instances({ geometry = BOX, material, items, shadow = false }: {
  geometry?: THREE.BufferGeometry; material: THREE.Material; shadow?: boolean;
  /** position, scale and rotation about the vertical axis of each copy */
  items: Array<{ p: V3; s: V3; ry?: number }>;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const o = new THREE.Object3D();
    items.forEach((it, i) => { o.position.set(...it.p); o.scale.set(...it.s); o.rotation.set(0, it.ry ?? 0, 0); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [items]);
  if (!items.length) return null;
  return <instancedMesh key={items.length} ref={ref} args={[geometry, material, items.length]} castShadow={shadow} receiveShadow={shadow} />;
}
