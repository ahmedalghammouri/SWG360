'use client';

/**
 * Measuring on the floor of the plant. Each click sets a point on the plan;
 * the lengths between the points, their total and, once the shape is closed,
 * its area are shown in metres. The cursor catches on what the drawing has:
 * corners and edges of the areas and the building, unit positions, machines
 * and the lines of the imported drawing, so a dimension of the approved
 * layout can be checked against the model to the centimetre.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useThree } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import * as THREE from 'three';

import { AMBER, CYL, Tag } from './kit';

export type Pt = [number, number];
export interface Measurement { pts: Pt[]; closed: boolean }
/** What the cursor caught on. */
export type SnapKind = 'corner' | 'edge' | 'position' | 'machine' | 'drawing' | 'point' | null;
export interface Hover { x: number; z: number; snap: SnapKind }

export interface SnapTargets {
  /** rectangles of the plan: the building and every area */
  rects: Array<{ x: number; z: number; w: number; d: number }>;
  /** single points: unit positions, machines, terminals */
  points: Array<{ x: number; z: number; kind: 'position' | 'machine' }>;
  /** lines of the imported drawing, each x1, z1, x2, z2 */
  lines: number[][];
}

export const dist = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
/** Length of the path, and of the closing side when the shape is closed. */
export function pathLength(m: Measurement): number {
  let s = 0;
  for (let i = 1; i < m.pts.length; i++) s += dist(m.pts[i - 1], m.pts[i]);
  if (m.closed && m.pts.length > 2) s += dist(m.pts[m.pts.length - 1], m.pts[0]);
  return s;
}
/** Area inside a closed shape (the surveyor's formula), in m². */
export function pathArea(pts: Pt[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return Math.abs(a) / 2;
}
export const metres = (v: number) => `${v.toFixed(2)} m`;

const nearestOnSegment = (px: number, pz: number, x1: number, z1: number, x2: number, z2: number): Pt => {
  const dx = x2 - x1, dz = z2 - z1;
  const l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / l2)) : 0;
  return [x1 + t * dx, z1 + t * dz];
};

/** The nearest thing of the plan within `r` metres: points win over lines, so a corner is caught before the edge it ends. */
export function snapTo(x: number, z: number, r: number, t: SnapTargets, own: Pt[]): Hover {
  let best: Hover | null = null, bd = r;
  const tryPoint = (qx: number, qz: number, snap: SnapKind) => { const d = Math.hypot(qx - x, qz - z); if (d < bd) { bd = d; best = { x: qx, z: qz, snap }; } };
  for (const p of own) tryPoint(p[0], p[1], 'point');
  for (const q of t.rects) for (const [cx, cz] of [[q.x, q.z], [q.x + q.w, q.z], [q.x, q.z + q.d], [q.x + q.w, q.z + q.d]]) tryPoint(cx, cz, 'corner');
  for (const l of t.lines) { tryPoint(l[0], l[1], 'drawing'); tryPoint(l[2], l[3], 'drawing'); }
  for (const p of t.points) tryPoint(p.x, p.z, p.kind);
  if (best) return best;
  bd = r * 0.7;
  const tryLine = (x1: number, z1: number, x2: number, z2: number, snap: SnapKind) => { const [qx, qz] = nearestOnSegment(x, z, x1, z1, x2, z2); const d = Math.hypot(qx - x, qz - z); if (d < bd) { bd = d; best = { x: qx, z: qz, snap }; } };
  for (const q of t.rects) {
    tryLine(q.x, q.z, q.x + q.w, q.z, 'edge'); tryLine(q.x, q.z + q.d, q.x + q.w, q.z + q.d, 'edge');
    tryLine(q.x, q.z, q.x, q.z + q.d, 'edge'); tryLine(q.x + q.w, q.z, q.x + q.w, q.z + q.d, 'edge');
  }
  for (const l of t.lines) tryLine(l[0], l[1], l[2], l[3], 'drawing');
  return best ?? { x, z, snap: null };
}

const Y = 0.09;
const DOT = new THREE.MeshBasicMaterial({ color: AMBER, depthTest: false, toneMapped: false });
const DOT_SNAP = new THREE.MeshBasicMaterial({ color: '#22d3ee', depthTest: false, toneMapped: false });
const chip = 'whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold shadow-md';

export function Measure({ m, targets, building, onPoint, onClose, onHover }: {
  m: Measurement; targets: SnapTargets; building: { w: number; d: number };
  onPoint: (p: Pt) => void; onClose: () => void; onHover?: (h: Hover | null) => void;
}) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const [hover, setHover] = useState<Hover | null>(null);
  const live = useRef({ m, targets, onPoint, onClose, onHover });
  live.current = { m, targets, onPoint, onClose, onHover };

  useEffect(() => {
    const dom = gl.domElement;
    const ray = new THREE.Raycaster();
    const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    const ndc = new THREE.Vector2();
    let down: { x: number; y: number } | null = null;
    let raf = 0;
    let last: Hover | null = null;
    /** The point of the plan under the cursor, caught on the nearest thing of the drawing unless Alt is held. */
    const at = (e: PointerEvent | MouseEvent): Hover | null => {
      const r = dom.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      if (!ray.ray.intersectPlane(floor, hit)) return null;
      const x = hit.x + building.w / 2, z = hit.z + building.d / 2;
      if (x < -20 || z < -20 || x > building.w + 20 || z > building.d + 20) return null;
      if (e.altKey) return { x, z, snap: null };
      // twelve screen points around the cursor, in metres at that distance
      const cam = camera as THREE.PerspectiveCamera;
      const perPx = (2 * Math.tan((cam.fov * Math.PI) / 360) * cam.position.distanceTo(hit)) / r.height;
      const { m: cur, targets: t } = live.current;
      // the first point closes the shape, so it is caught only once there is a shape to close
      return snapTo(x, z, Math.max(0.12, perPx * 12), t, cur.closed ? [] : cur.pts.length > 2 ? [cur.pts[0]] : []);
    };
    const move = (e: PointerEvent) => {
      last = at(e);
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; setHover(last); live.current.onHover?.(last); });
    };
    const leave = () => { last = null; setHover(null); live.current.onHover?.(null); };
    const pdown = (e: PointerEvent) => { if (e.button === 0) down = { x: e.clientX, y: e.clientY }; };
    const pup = (e: PointerEvent) => {
      const d = down; down = null;
      // a drag turns the camera; only a click sets a point
      if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return;
      const h = at(e);
      if (!h) return;
      const { m: cur, onPoint: add, onClose: close } = live.current;
      if (cur.closed) return;
      if (h.snap === 'point' && cur.pts.length > 2) return close();
      const prev = cur.pts[cur.pts.length - 1];
      if (prev && Math.hypot(prev[0] - h.x, prev[1] - h.z) < 0.005) return;
      add([h.x, h.z]);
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
      live.current.onHover?.(null);
    };
  }, [gl, camera, building.w, building.d]);

  const pts = m.pts;
  const path = useMemo(() => { const l = pts.map(([x, z]) => [x, Y, z] as [number, number, number]); if (m.closed && pts.length > 2) l.push([pts[0][0], Y, pts[0][1]]); return l; }, [pts, m.closed]);
  const sides = useMemo(() => {
    const out: Array<{ a: Pt; b: Pt }> = [];
    for (let i = 1; i < pts.length; i++) out.push({ a: pts[i - 1], b: pts[i] });
    if (m.closed && pts.length > 2) out.push({ a: pts[pts.length - 1], b: pts[0] });
    return out;
  }, [pts, m.closed]);
  const lastPt = pts[pts.length - 1];
  const band = !m.closed && lastPt && hover ? dist(lastPt, [hover.x, hover.z]) : 0;
  const centre = useMemo<Pt | null>(() => (m.closed && pts.length > 2 ? [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length] : null), [pts, m.closed]);

  return (
    <group>
      {path.length > 1 && <Line points={path} color={AMBER} lineWidth={3} depthTest={false} renderOrder={50} toneMapped={false} />}
      {!m.closed && lastPt && hover && band > 0.005 && (
        <Line points={[[lastPt[0], Y, lastPt[1]], [hover.x, Y, hover.z]]} color={AMBER} lineWidth={2} dashed dashSize={0.5} gapSize={0.35} depthTest={false} renderOrder={50} toneMapped={false} />
      )}
      {pts.map(([x, z], i) => <mesh key={i} geometry={CYL} material={DOT} position={[x, Y, z]} scale={[0.34, 0.02, 0.34]} renderOrder={51} />)}
      {hover && !m.closed && <mesh geometry={CYL} material={hover.snap ? DOT_SNAP : DOT} position={[hover.x, Y, hover.z]} scale={hover.snap ? [0.5, 0.02, 0.5] : [0.26, 0.02, 0.26]} renderOrder={52} />}
      {sides.map(({ a, b }, i) => (
        <Tag key={`${i}:${a[0]}:${a[1]}:${b[0]}:${b[1]}`} position={[(a[0] + b[0]) / 2, Y + 0.3, (a[1] + b[1]) / 2]} always z={60}>
          <div dir="ltr" className={chip} style={{ background: '#111827', color: AMBER, border: `1px solid ${AMBER}` }}>{metres(dist(a, b))}</div>
        </Tag>
      ))}
      {!m.closed && lastPt && hover && band > 0.05 && (
        <Tag position={[(lastPt[0] + hover.x) / 2, Y + 0.3, (lastPt[1] + hover.z) / 2]} always z={61}>
          <div dir="ltr" className={chip} style={{ background: AMBER, color: '#111827' }}>{metres(band)}</div>
        </Tag>
      )}
      {centre && (
        <Tag position={[centre[0], Y + 0.3, centre[1]]} always z={62}>
          <div dir="ltr" className={chip} style={{ background: AMBER, color: '#111827' }}>{pathArea(pts).toFixed(1)} m²</div>
        </Tag>
      )}
    </group>
  );
}
