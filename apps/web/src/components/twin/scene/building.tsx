'use client';

/**
 * The building around the plant: yard and floor slab, walls that open towards
 * the camera, columns on the bay lines, the roof with its trusses and lamps
 * (seen only from inside), the lines of the imported drawing and the unit
 * positions painted on the floor.
 */
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

import type { TwinArea, TwinSlot } from '../types';
import { claddingTexture, concreteTexture } from '../textures';
import { BOX, CYL, Instances, M, PLANE, bay, glow, spaced } from './kit';

type Building = { w: number; d: number; h: number };
/** How far the walls stand outside the outermost area. */
export const WALL_MARGIN = 0.8;

export function Ground({ b, dark }: { b: Building; dark: boolean }) {
  const slab = useMemo(() => {
    const t = concreteTexture(dark).clone();
    t.repeat.set((b.w + 2 * WALL_MARGIN) / 6, (b.d + 2 * WALL_MARGIN) / 6);
    t.needsUpdate = true;
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.62, metalness: 0.05 });
  }, [b.w, b.d, dark]);
  return (
    <group>
      <mesh geometry={PLANE} rotation-x={-Math.PI / 2} position={[b.w / 2, -0.04, b.d / 2]} scale={[b.w + 260, b.d + 260, 1]} receiveShadow>
        <meshStandardMaterial color={dark ? '#111722' : '#c3cad1'} roughness={1} />
      </mesh>
      <mesh geometry={PLANE} rotation-x={-Math.PI / 2} position={[b.w / 2, 0, b.d / 2]} scale={[b.w + 2 * WALL_MARGIN, b.d + 2 * WALL_MARGIN, 1]} material={slab} receiveShadow />
    </group>
  );
}

/** Walls face inwards only, so the side nearest the camera never hides the floor. */
export function Walls({ b, dark }: { b: Building; dark: boolean }) {
  const m = WALL_MARGIN;
  const mats = useMemo(() => {
    const mk = (len: number) => {
      const t = claddingTexture(dark).clone();
      t.repeat.set(len / 1.1, 1);
      t.needsUpdate = true;
      return new THREE.MeshStandardMaterial({ map: t, roughness: 0.7, metalness: 0.25 });
    };
    return { x: mk(b.w + 2 * m), z: mk(b.d + 2 * m), base: new THREE.MeshStandardMaterial({ color: dark ? '#2b3340' : '#9aa3ac', roughness: 0.95 }), band: new THREE.MeshStandardMaterial({ color: dark ? '#64748b' : '#f1f5f9', emissive: dark ? '#93c5fd' : '#ffffff', emissiveIntensity: dark ? 0.12 : 0.35, roughness: 0.4 }) };
  }, [b.w, b.d, dark, m]);
  const walls: Array<{ p: [number, number]; ry: number; len: number; mat: THREE.Material }> = [
    { p: [b.w / 2, -m], ry: 0, len: b.w + 2 * m, mat: mats.x },
    { p: [b.w / 2, b.d + m], ry: Math.PI, len: b.w + 2 * m, mat: mats.x },
    { p: [-m, b.d / 2], ry: Math.PI / 2, len: b.d + 2 * m, mat: mats.z },
    { p: [b.w + m, b.d / 2], ry: -Math.PI / 2, len: b.d + 2 * m, mat: mats.z },
  ];
  return (
    <group>
      {walls.map((w, i) => (
        <group key={i} position={[w.p[0], 0, w.p[1]]} rotation-y={w.ry}>
          <mesh geometry={PLANE} position={[0, b.h / 2, 0]} scale={[w.len, b.h, 1]} material={w.mat} receiveShadow />
          <mesh geometry={PLANE} position={[0, 0.6, 0.02]} scale={[w.len, 1.2, 1]} material={mats.base} />
          <mesh geometry={PLANE} position={[0, b.h - 1.7, 0.02]} scale={[w.len, 1.1, 1]} material={mats.band} />
        </group>
      ))}
    </group>
  );
}

/**
 * Columns on the long sides of every area, at most 7.5 m apart. Seen from
 * above they turn to glass, so no column stands between the camera and what
 * it looks at; walking through the hall they are solid steel.
 */
export function Columns({ areas, h }: { areas: TwinArea[]; h: number }) {
  const items = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ p: [number, number, number]; s: [number, number, number] }> = [];
    for (const a of areas) {
      const f = bay(a.rect);
      for (const v of [0, f.W]) for (const u of spaced(0, f.L, 7.5)) {
        const [x, z] = f.at(u, v);
        const key = `${Math.round(x * 2)}:${Math.round(z * 2)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ p: [x, h / 2, z], s: [0.32, h, 0.32] });
      }
    }
    return out;
  }, [areas, h]);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#8b97a5', metalness: 0.35, roughness: 0.55, transparent: true }), []);
  const g = useRef<THREE.Group>(null);
  useFrame(({ camera }, dt) => {
    const low = camera.position.y < Math.min(4.2, h - 1);
    const to = low ? 1 : 0.16;
    if (Math.abs(mat.opacity - to) > 0.005) mat.opacity += (to - mat.opacity) * Math.min(1, dt * 6);
    mat.depthWrite = mat.opacity > 0.9;
    const mesh = g.current?.children[0] as THREE.Mesh | undefined;
    if (mesh) mesh.castShadow = low;
  });
  return <group ref={g}><Instances material={mat} items={items} shadow /></group>;
}

/** Roof sheeting, trusses, roof lights and lamps: drawn when the camera is low inside the hall. */
export function Roof({ b, dark }: { b: Building; dark: boolean }) {
  const g = useRef<THREE.Group>(null);
  // from above the roof would hide the floor; standing or hovering low inside, it closes the hall
  useFrame(({ camera }) => { if (g.current) g.current.visible = camera.position.y < Math.min(4.2, b.h - 1); });
  const trusses = useMemo(() => spaced(0, b.d, 7.5).map((z) => ({ p: [b.w / 2, b.h - 0.45, z] as [number, number, number], s: [b.w + 1.2, 0.7, 0.22] as [number, number, number] })), [b.w, b.d, b.h]);
  const lamps = useMemo(() => {
    const out: Array<{ p: [number, number, number]; s: [number, number, number] }> = [];
    for (const x of spaced(6, b.w - 6, 12)) for (const z of spaced(5, b.d - 5, 11)) out.push({ p: [x, b.h - 1.25, z], s: [0.55, 0.22, 0.55] });
    return out;
  }, [b.w, b.d, b.h]);
  const lights = useMemo(() => {
    const out: Array<{ p: [number, number, number]; s: [number, number, number] }> = [];
    for (const x of spaced(12, b.w - 12, 24)) for (const z of spaced(8, b.d - 8, 15)) out.push({ p: [x, b.h - 0.03, z], s: [1.6, 0.04, 7] });
    return out;
  }, [b.w, b.d, b.h]);
  return (
    <group ref={g} visible={false}>
      <mesh geometry={PLANE} rotation-x={Math.PI / 2} position={[b.w / 2, b.h, b.d / 2]} scale={[b.w + 2 * WALL_MARGIN, b.d + 2 * WALL_MARGIN, 1]}>
        {/* lit from below by nothing, so the sheeting carries a little light of its own */}
        <meshStandardMaterial color={dark ? '#3b475a' : '#d5dbe1'} emissive={dark ? '#2a3546' : '#aab4bd'} emissiveIntensity={0.55} roughness={0.8} />
      </mesh>
      <Instances material={M.steel} items={trusses} />
      <Instances geometry={CYL} material={glow(dark ? '#fde68a' : '#fff7d6', dark ? 1.6 : 1.1)} items={lamps} />
      <Instances geometry={BOX} material={glow(dark ? '#bfdbfe' : '#ffffff', dark ? 0.5 : 0.9)} items={lights} />
    </group>
  );
}

/** Lines of the imported drawing (walls, columns, grid) lying on the floor. */
export function Underlay({ lines, dark }: { lines: number[][]; dark: boolean }) {
  const geo = useMemo(() => {
    const pts: number[] = [];
    for (const l of lines) for (let i = 0; i + 3 < l.length; i += 2) pts.push(l[i], 0.022, l[i + 1], l[i + 2], 0.022, l[i + 3]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, [lines]);
  if (!lines.length) return null;
  return (
    <lineSegments geometry={geo}>
      <lineBasicMaterial color={dark ? '#7dd3fc' : '#1e3a8a'} transparent opacity={dark ? 0.55 : 0.5} />
    </lineSegments>
  );
}

/** Every unit position painted on the floor. */
export function Positions({ slots, dark }: { slots: TwinSlot[]; dark: boolean }) {
  const items = useMemo(() => slots.map((s) => ({ p: [s.x, 0.012, s.z] as [number, number, number], s: [0.86, 0.012, 1.66] as [number, number, number], ry: s.facing })), [slots]);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: dark ? '#4b5a70' : '#eef2f6', transparent: true, opacity: dark ? 0.75 : 0.9 }), [dark]);
  return <Instances material={mat} items={items} />;
}
