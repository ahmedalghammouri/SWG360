'use client';

/**
 * The areas of the plant: each one's floor, outline, sign and live label, and
 * the fittings that make it the place it is: racking in the stores, the bar
 * rack in the copper shop, the room around the plating line, benches in the
 * assembly bays, the fenced high-voltage cage with its test set, the witness
 * desk in the FAT bay, the packing floor and dock in dispatch, the offices.
 * Fittings are placed along the bay whichever way it lies on the plan.
 */
import { useMemo, useState } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';

import { ZONE_COLOR, type TwinArea, type TwinPick, type TwinRect, type TwinZone } from '../types';
import { floorTextTexture, hatchTexture, hazardTexture, signTexture } from '../textures';
import { AMBER, B, BOX, C, Instances, M, PLANE, Pulse, S, Tag, bay, glow, paint, spaced } from './kit';
import { Part } from './batch';

type V3 = [number, number, number];
/** A plane laid on the floor, facing up. */
const FLAT: V3 = [-Math.PI / 2, 0, 0];
type Item = { p: V3; s: V3; ry?: number };
type Pick = (p: TwinPick | null) => void;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const fact = (a: TwinArea, k: string) => Number(a.facts.find((f) => f.k === k)?.v ?? 0) || 0;

// ─────────────────────────────────────────────────────────── floor, outline, sign, label

function Outline({ r, color, width, y = 0.03 }: { r: TwinRect; color: string; width: number; y?: number }) {
  const bars: Array<[number, number, number, number]> = [
    [r.x + r.w / 2, r.z + width / 2, r.w, width], [r.x + r.w / 2, r.z + r.d - width / 2, r.w, width],
    [r.x + width / 2, r.z + r.d / 2, width, r.d], [r.x + r.w - width / 2, r.z + r.d / 2, width, r.d],
  ];
  const m = paint(color);
  return <group>{bars.map(([x, z, w, d], i) => <Part key={i} g={PLANE} r={FLAT} p={[x, y, z]} s={[w, d, 1]} m={m} />)}</group>;
}

/** A painted strip on the floor between two points of the plan. */
function Strip({ a, b, width, color, y = 0.026 }: { a: [number, number]; b: [number, number]; width: number; color: string; y?: number }) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const alongX = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]);
  return <Part g={PLANE} r={FLAT} p={[(a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2]} s={alongX ? [len, width, 1] : [width, len, 1]} m={paint(color)} />;
}

function Sign({ area, lang, h }: { area: TwinArea; lang: 'en' | 'ar'; h: number }) {
  const r = area.rect;
  const title = ((lang === 'ar' && area.nameAr) || area.name).split(' — ')[0];
  const sub = `${area.code}${area.areaM2 ? ` · ${area.areaM2.toLocaleString('en-US')} m²` : ''}${area.craneT ? ` · ${area.craneT} t` : ''}`;
  const tint = ZONE_COLOR[area.type] ?? '#64748b';
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ map: signTexture(title, sub, tint) }), [title, sub, tint]);
  const w = Math.min(7.2, r.w * 0.7), y = Math.min(h - 2.6, 6.4);
  return (
    <group position={[r.x + r.w / 2, y, r.z + 0.7]}>
      <mesh geometry={PLANE} scale={[w, w / 4, 1]} position={[0, 0, 0.04]} material={mat} />
      <mesh geometry={PLANE} scale={[w, w / 4, 1]} position={[0, 0, -0.04]} rotation-y={Math.PI} material={mat} />
      <B s={[w + 0.1, w / 4 + 0.1, 0.06]} p={[0, 0, 0]} m={M.steelDark} />
      {[-w / 2 + 0.4, w / 2 - 0.4].map((x) => <C key={x} d={0.04} h={h - y - w / 8} p={[x, (h - y + w / 8) / 2, 0]} m={M.steelDark} />)}
    </group>
  );
}

/** What the floor of an area shows in a heat map: its colour on the ramp and the figure in words. */
export interface ZoneHeat { color: string; pct: number | null; label: string }

export function Zone({ area, dark, selected, onPick, lang, labels, tint, signs, h, heat }: {
  area: TwinArea; dark: boolean; selected: boolean; onPick: Pick; lang: 'en' | 'ar'; labels: boolean; tint: boolean; signs: boolean; h: number; heat?: ZoneHeat | null;
}) {
  const r = area.rect;
  const color = ZONE_COLOR[area.type] ?? '#64748b';
  const [hover, setHover] = useState(false);
  const f = bay(r);
  const edge = Math.min(4, f.W * 0.2), margin = Math.min(8, f.L * 0.12);
  const text = useMemo(() => new THREE.MeshBasicMaterial({ map: floorTextTexture(area.code.replace('-', ' '), dark ? '#facc15' : '#ca8a04'), transparent: true, depthWrite: false, opacity: dark ? 0.75 : 0.85 }), [area.code, dark]);
  const click = (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick({ kind: 'area', code: area.code }); };
  const fill = selected ? 0.42 : hover ? 0.3 : tint ? (dark ? 0.24 : 0.15) : 0.02;
  return (
    <group>
      <mesh geometry={PLANE} rotation-x={-Math.PI / 2} position={[r.x + r.w / 2, 0.012, r.z + r.d / 2]} scale={[r.w - 0.3, r.d - 0.3, 1]} receiveShadow onClick={click}
        onPointerOver={(e) => { e.stopPropagation(); setHover(true); }} onPointerOut={() => setHover(false)}>
        {/* a heat map is read against its legend, so its colours are not shaded by the lights */}
        {heat
          ? <meshBasicMaterial color={heat.color} transparent opacity={selected || hover ? 1 : 0.93} depthWrite={false} toneMapped={false} />
          : <meshStandardMaterial color={color} transparent opacity={fill} roughness={0.9} depthWrite={false} />}
      </mesh>
      <Outline r={r} color={area.restricted ? '#e11d48' : AMBER} width={0.2} />
      {selected && <Outline r={{ x: r.x - 0.35, z: r.z - 0.35, w: r.w + 0.7, d: r.d + 0.7 }} color="#fde047" width={0.55} y={0.036} />}
      {area.slotKind === 'two-rows' && (
        <>
          <Strip a={f.at(margin - 2, edge + 3.1)} b={f.at(f.L - margin + 2, edge + 3.1)} width={0.12} color={AMBER} />
          <Strip a={f.at(margin - 2, f.W - edge - 3.1)} b={f.at(f.L - margin + 2, f.W - edge - 3.1)} width={0.12} color={AMBER} />
          <Strip a={f.at(1, 1.3)} b={f.at(f.L - 1, 1.3)} width={1.0} color={dark ? '#14532d' : '#4ade80'} y={0.02} />
          <Strip a={f.at(1, f.W - 1.3)} b={f.at(f.L - 1, f.W - 1.3)} width={1.0} color={dark ? '#14532d' : '#4ade80'} y={0.02} />
          <mesh geometry={PLANE} rotation-x={-Math.PI / 2} position={[r.x + r.w / 2, 0.028, r.z + r.d / 2]} scale={[Math.min(r.w - 2 * edge - 8, 9), Math.min(r.w - 2 * edge - 8, 9) / 4, 1]} material={text} />
        </>
      )}
      {signs && <Sign area={area} lang={lang} h={h} />}
      {labels && (
        <Tag
          position={[r.x + r.w / 2, r.d > 40 ? 11 : 7.5, r.z + Math.min(r.d / 2, 10)]} always z={20} compactBeyond={Math.max(105, Math.max(r.w, r.d) * 1.5)}
          compact={(
            <div dir="ltr" className="whitespace-nowrap rounded-md border border-white/20 bg-slate-900/80 px-1.5 py-0.5 text-[11px] leading-tight text-white shadow-lg backdrop-blur-sm">
              <span className="font-mono font-semibold">{area.code}</span>
              {area.units ? <span className="opacity-85"> · {area.units} ▣</span> : null}
              {heat && heat.pct != null ? <span className="ms-1 inline-flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-sm border border-white/50" style={{ background: heat.color }} />{heat.pct}%</span> : null}
              {area.energised ? <span className="ms-1 rounded bg-amber-500 px-1 font-semibold text-black">HV</span> : null}
              {area.attention ? <span className="ms-1 rounded bg-rose-600 px-1 font-semibold">{area.attention} !</span> : null}
            </div>
          )}
        >
          <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="whitespace-nowrap rounded-md border border-white/20 bg-slate-900/80 px-2 py-1 text-[11px] leading-tight text-white shadow-lg backdrop-blur-sm">
            <div className="font-semibold">{(lang === 'ar' && area.nameAr) || area.name}</div>
            <div className="opacity-80" dir="ltr">
              {area.areaM2 ? `${area.areaM2.toLocaleString('en-US')} m²` : ''}{area.units ? ` · ${area.units} ▣` : ''}{area.people ? ` · ${area.people} 👷` : ''}
              {area.energised ? <span className="ms-1 rounded bg-amber-500 px-1 font-semibold text-black">HV</span> : null}
              {area.attention ? <span className="ms-1 rounded bg-rose-600 px-1 font-semibold">{area.attention} !</span> : null}
            </div>
            {heat && (
              <div className="mt-0.5 flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm border border-white/50" style={{ background: heat.color }} />
                <span>{heat.label}</span>{heat.pct != null && <span dir="ltr" className="font-mono font-semibold">{heat.pct}%</span>}
              </div>
            )}
          </div>
        </Tag>
      )}
    </group>
  );
}

/** A restricted zone that is in force: its floor hatched in red. */
export function ZoneMark({ zone, area }: { zone: TwinZone; area: TwinArea }) {
  const r = area.rect;
  const f = bay(r);
  const whole = area.restricted;
  const [w, d] = whole ? [r.w - 0.6, r.d - 0.6] : f.long ? [Math.min(6, f.W * 0.3), r.d - 4] : [r.w - 4, Math.min(6, f.W * 0.3)];
  const mat = useMemo(() => {
    const t = hatchTexture('#e11d48').clone();
    t.repeat.set(w / 1.6, d / 1.6); t.needsUpdate = true;
    return new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.55, depthWrite: false });
  }, [w, d]);
  if (!zone.active) return null;
  return <mesh geometry={PLANE} rotation-x={-Math.PI / 2} position={[r.x + r.w / 2, 0.034, r.z + r.d / 2]} scale={[w, d, 1]} material={mat} />;
}

// ─────────────────────────────────────────────────────────── stores

function Stores({ area }: { area: TwinArea }) {
  const f = bay(area.rect);
  const { posts, beams, pallets, loads, loads2 } = useMemo(() => {
    const r = rng(area.code.length * 131 + 17);
    const posts: Item[] = [], beams: Item[] = [], pallets: Item[] = [], loads: Item[] = [], loads2: Item[] = [];
    const size = (u: number, y: number, v: number): V3 => (f.long ? [v, y, u] : [u, y, v]);
    const u0 = 4, u1 = Math.max(u0 + 2.8, f.L * 0.56);
    const mods = Math.max(1, Math.floor((u1 - u0) / 2.8));
    const runs: number[] = [];
    for (let v = 1.2; v <= f.W - 1.2; v += runs.length % 2 ? 4.2 : 1.25) runs.push(v);
    for (const v of runs) {
      for (let k = 0; k <= mods; k++) for (const dv of [-0.5, 0.5]) { const [x, z] = f.at(u0 + k * 2.8, v + dv); posts.push({ p: [x, 2.7, z], s: [0.09, 5.4, 0.09] }); }
      for (let k = 0; k < mods; k++) for (const y of [0.2, 1.6, 3.0, 4.4]) {
        const uc = u0 + k * 2.8 + 1.4;
        for (const dv of [-0.5, 0.5]) { const [x, z] = f.at(uc, v + dv); beams.push({ p: [x, y, z], s: size(2.8, 0.1, 0.06) }); }
        for (const du of [-0.68, 0.68]) {
          if (r() < 0.16) continue;
          const [x, z] = f.at(uc + du, v);
          pallets.push({ p: [x, y + 0.12, z], s: size(1.2, 0.12, 1.0) });
          const hgt = 0.5 + r() * 0.6;
          (r() < 0.55 ? loads : loads2).push({ p: [x, y + 0.18 + hgt / 2, z], s: size(1.05, hgt, 0.9) });
        }
      }
    }
    return { posts, beams, pallets, loads, loads2 };
  }, [area.code, f.L, f.W, f.long, area.rect.x, area.rect.z]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = Math.min(6, fact(area, 'In quarantine'));
  const [qx, qz] = f.at(f.L * 0.6, 2.6);
  const [fx, fz] = f.at(f.L * 0.59, f.W * 0.5);
  return (
    <group>
      <Instances material={M.blue} items={posts} shadow />
      <Instances material={M.orange} items={beams} />
      <Instances material={M.pallet} items={pallets} />
      <Instances material={M.carton} items={loads} shadow />
      <Instances material={M.cartonDark} items={loads2} shadow />
      {/* quarantine corner: one pallet per item held for incoming inspection */}
      <group position={[qx, 0, qz]}>
        <Outline r={{ x: -2.2, z: -1.6, w: 4.4, d: 5.2 }} color="#e11d48" width={0.12} />
        {Array.from({ length: q }, (_, i) => (
          <group key={i} position={[-1.1 + (i % 2) * 2.2, 0, -0.7 + Math.floor(i / 2) * 1.5]}>
            <B s={[1.2, 0.12, 1.0]} p={[0, 0.06, 0]} m={M.pallet} />
            <B s={[1.0, 0.7, 0.9]} p={[0, 0.47, 0]} m={M.carton} shadow />
            <B s={[0.5, 0.3, 0.02]} p={[0, 0.55, 0.46]} m={M.red} />
          </group>
        ))}
      </group>
      <Forklift p={[fx, 0, fz]} ry={f.yaw + 0.4} />
    </group>
  );
}

function Forklift({ p, ry = 0 }: { p: V3; ry?: number }) {
  return (
    <group position={p} rotation-y={ry}>
      <B s={[1.1, 0.7, 1.9]} p={[0, 0.6, 0]} m={M.yellow} shadow />
      <B s={[1.0, 0.5, 0.7]} p={[0, 1.1, -0.55]} m={M.steelDark} />
      {[[-0.5, -0.6], [0.5, -0.6], [-0.5, 0.65], [0.5, 0.65]].map(([x, z], i) => <C key={i} d={0.55} h={0.22} p={[x, 0.28, z]} r={[0, 0, Math.PI / 2]} m={M.rubber} />)}
      {[[-0.45, -0.1], [0.45, -0.1], [-0.45, 0.7], [0.45, 0.7]].map(([x, z], i) => <B key={`g${i}`} s={[0.06, 1.2, 0.06]} p={[x, 1.55, z]} m={M.steelDark} />)}
      <B s={[1.0, 0.05, 0.9]} p={[0, 2.15, 0.3]} m={M.steelDark} />
      {[-0.32, 0.32].map((x) => <B key={x} s={[0.1, 2.4, 0.12]} p={[x, 1.25, 1.05]} m={M.steel} />)}
      {[-0.28, 0.28].map((x) => <B key={`f${x}`} s={[0.1, 0.05, 1.1]} p={[x, 0.12, 1.65]} m={M.steelDark} />)}
      <B s={[0.8, 0.5, 0.06]} p={[0, 0.4, 1.12]} m={M.steelDark} />
      <S d={0.14} p={[0, 2.25, 0.3]} m={glow('#f59e0b', 1.2)} />
    </group>
  );
}

// ─────────────────────────────────────────────────────────── copper shop and plating room

function CopperShop({ area, dark }: { area: TwinArea; dark: boolean }) {
  const f = bay(area.rect);
  const { arms, bars, tin } = useMemo(() => {
    const arms: Item[] = [], bars: Item[] = [], tin: Item[] = [];
    const size = (u: number, y: number, v: number): V3 => (f.long ? [v, y, u] : [u, y, v]);
    const u0 = Math.max(2.5, f.L * 0.05);
    for (const du of [0, 2.1, 4.2, 6.3, 8.4]) {
      const [x, z] = f.at(u0 + du, 0.75);
      arms.push({ p: [x, 1.25, z], s: [0.12, 2.5, 0.12] });
      for (const y of [0.5, 1.1, 1.7, 2.3]) { const [ax, az] = f.at(u0 + du, 1.05); arms.push({ p: [ax, y, az], s: size(0.08, 0.08, 0.7) }); }
    }
    for (const base of [u0 + 2.1, u0 + 6.3]) for (const [li, y] of [0.5, 1.1, 1.7, 2.3].entries()) for (let k = 0; k < 5 - (li % 2); k++) {
      const [x, z] = f.at(base, 0.82 + k * 0.12);
      bars.push({ p: [x, y + 0.06 + (k % 2) * 0.012, z], s: size(4.0, 0.012, 0.1) });
    }
    // finished, plated pieces on a shelf by the terminals
    for (let k = 0; k < 6; k++) { const [x, z] = f.at(f.L * 0.8 - 1.2 + (k % 3) * 0.5, f.W - 1.0); tin.push({ p: [x, 0.95 + Math.floor(k / 3) * 0.5, z], s: size(0.35, 0.02, 0.6) }); }
    return { arms, bars, tin };
  }, [f.L, f.W, f.long, area.rect.x, area.rect.z]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sx, sz] = f.at(f.L * 0.8 - 0.7, f.W - 1.0);
  const shelf = (u: number, y: number, v: number): V3 => (f.long ? [v, y, u] : [u, y, v]);
  return (
    <group>
      <Strip a={f.at(2, 2.4)} b={f.at(f.L * 0.8, 2.4)} width={1.0} color={dark ? '#14532d' : '#4ade80'} y={0.02} />
      <Instances material={M.steel} items={arms} shadow />
      <Instances material={M.copper} items={bars} />
      <Instances material={M.tin} items={tin} />
      {[0.85, 1.35, 1.85].map((y) => <B key={y} s={shelf(1.7, 0.04, 0.7)} p={[sx, y, sz]} m={M.steelLight} />)}
      {[-0.8, 0.8].map((k) => { const [x, z] = f.at(f.L * 0.8 - 0.7 + k, f.W - 1.0); return <B key={k} s={[0.06, 1.9, 0.06]} p={[x, 0.95, z]} m={M.steel} />; })}
      {[0, 1].map((i) => { const [x, z] = f.at(f.L * 0.74 - i * 1.5, f.W - 1.1); return <group key={i} position={[x, 0, z]}><B s={[1.1, 0.9, 1.1]} p={[0, 0.45, 0]} m={i ? M.green : M.blue} shadow /><B s={[0.9, 0.02, 0.9]} p={[0, 0.91, 0]} m={M.copper} /></group>; })}
    </group>
  );
}

/** The room around the plating line: glazed partitions so the line shows from outside, and an eye-wash point. */
function PlatingRoom({ area }: { area: TwinArea }) {
  const r = area.rect;
  const walls: Array<[number, number, number, number]> = [
    [r.x + r.w / 2, r.z + 0.25, r.w - 0.5, 0.06], [r.x + r.w / 2, r.z + r.d - 0.25, r.w - 0.5, 0.06], [r.x + r.w - 0.25, r.z + r.d / 2, 0.06, r.d - 0.5],
  ];
  const f = bay(r);
  const [ex, ez] = f.at(2.2, 1.4);
  return (
    <group>
      {walls.map(([x, z, w, d], i) => (
        <group key={i}>
          <B s={[w, 1.0, d]} p={[x, 0.5, z]} m={M.machineLight} />
          <B s={[w, 1.9, d]} p={[x, 1.95, z]} m={M.glass} />
          <B s={[w + 0.06, 0.08, d + 0.06]} p={[x, 2.94, z]} m={M.steel} />
        </group>
      ))}
      <group position={[ex, 0, ez]}>
        <C d={0.06} h={2.2} p={[0, 1.1, 0]} m={M.green} />
        <C d={0.3} h={0.06} p={[0, 2.2, 0.15]} m={M.green} />
        <C d={0.4} h={0.12} p={[0, 1.0, 0.15]} m={M.green} />
      </group>
    </group>
  );
}

// ─────────────────────────────────────────────────────────── assembly bays

function AssemblyBay({ area }: { area: TwinArea }) {
  const f = bay(area.rect);
  const edge = Math.min(4, f.W * 0.2), margin = Math.min(8, f.L * 0.12);
  const { tops, bases, backs } = useMemo(() => {
    const tops: Item[] = [], bases: Item[] = [], backs: Item[] = [];
    if (area.slotKind !== 'two-rows' || f.W < 18) return { tops, bases, backs };
    const size = (u: number, y: number, v: number): V3 => (f.long ? [v, y, u] : [u, y, v]);
    for (const [k, v] of [edge + 3.75, f.W - edge - 3.75].entries()) for (const u of spaced(margin + 4.5 + k * 4.5, f.L - margin - 4.5, 9)) {
      const [x, z] = f.at(u, v);
      tops.push({ p: [x, 0.9, z], s: size(1.8, 0.05, 0.75) });
      bases.push({ p: [x, 0.44, z], s: size(1.65, 0.86, 0.62) });
      const [bx, bz] = f.at(u, v + (k ? 0.36 : -0.36));
      backs.push({ p: [bx, 1.35, bz], s: size(1.8, 0.85, 0.04) });
    }
    return { tops, bases, backs };
  }, [area.slotKind, f.L, f.W, f.long, edge, margin, area.rect.x, area.rect.z]); // eslint-disable-line react-hooks/exhaustive-deps
  const head = (v: number): [number, number] => f.at(Math.min(2.6, margin * 0.35), v);
  return (
    <group>
      <Instances material={M.wood} items={tops} />
      <Instances material={M.machine} items={bases} shadow />
      <Instances material={M.steelLight} items={backs} />
      {area.type === 'ELECTRICAL' && [-2.6, 0, 2.6].map((dv, i) => {
        const [x, z] = head(f.W / 2 + dv);
        return (
          <group key={dv} position={[x, 0, z]} rotation-y={f.yaw}>
            <C d={1.05} h={0.08} p={[-0.3, 0.55, 0]} r={[0, 0, Math.PI / 2]} m={M.wood} shadow />
            <C d={1.05} h={0.08} p={[0.3, 0.55, 0]} r={[0, 0, Math.PI / 2]} m={M.wood} />
            <C d={0.6} h={0.56} p={[0, 0.55, 0]} r={[0, 0, Math.PI / 2]} m={M.wire[i % 5 === 1 ? 4 : i * 2]} />
          </group>
        );
      })}
      {area.type === 'MECHANICAL' && [-3, 0, 3].map((dv, i) => {
        const [x, z] = head(f.W / 2 + dv);
        return (
          <group key={dv} position={[x, 0, z]} rotation-y={f.yaw}>
            <B s={[1.3, 0.14, 2.2]} p={[0, 0.07, 0]} m={M.pallet} />
            {Array.from({ length: 3 + i }, (_, k) => <B key={k} s={[1.2, 0.06, 2.1 - k * 0.1]} p={[0, 0.18 + k * 0.07, 0]} m={k % 2 ? M.cabinet : M.steelLight} shadow />)}
          </group>
        );
      })}
      {area.type === 'FINAL_ASSEMBLY' && [-2.4, 2.4].map((dv, i) => {
        const [x, z] = head(f.W / 2 + dv);
        return (
          <group key={dv} position={[x, 0, z]} rotation-y={f.yaw}>
            <B s={[1.2, 0.14, 1.0]} p={[0, 0.07, 0]} m={M.pallet} />
            <B s={[1.05, 0.8, 0.9]} p={[0, 0.54, 0]} m={i ? M.carton : M.cartonDark} shadow />
            <B s={[0.5, 0.4, 0.5]} p={[0.2, 1.14, 0.1]} m={M.carton} />
          </group>
        );
      })}
    </group>
  );
}

// ─────────────────────────────────────────────────────────── high-voltage test cage

function HvCage({ area, energised, lang }: { area: TwinArea; energised: boolean; lang: 'en' | 'ar' }) {
  const r = area.rect;
  const f = bay(r);
  const inset = 0.45, hgt = 2.4;
  const x0 = r.x + inset, x1 = r.x + r.w - inset, z0 = r.z + inset, z1 = r.z + r.d - inset;
  const posts = useMemo(() => {
    const out: Item[] = [];
    for (const x of spaced(x0, x1, 2.6)) for (const z of [z0, z1]) out.push({ p: [x, hgt / 2, z], s: [0.08, hgt, 0.08] });
    for (const z of spaced(z0, z1, 2.6).slice(1, -1)) for (const x of [x0, x1]) out.push({ p: [x, hgt / 2, z], s: [0.08, hgt, 0.08] });
    return out;
  }, [x0, x1, z0, z1]);
  const hazard = useMemo(() => {
    const mk = (len: number) => { const t = hazardTexture().clone(); t.repeat.set(len / 0.7, 0.5); t.needsUpdate = true; return new THREE.MeshBasicMaterial({ map: t }); };
    return { x: mk(x1 - x0), z: mk(z1 - z0) };
  }, [x0, x1, z0, z1]);
  const sign = useMemo(() => {
    const map = signTexture(lang === 'ar' ? 'خطر: جهد عالٍ' : 'DANGER HIGH VOLTAGE', energised ? (lang === 'ar' ? 'الاختبار جارٍ' : 'TEST IN PROGRESS') : (lang === 'ar' ? 'ممنوع الدخول بدون تصريح' : 'PERMIT REQUIRED'), '#b91c1c');
    return new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: energised ? 0.9 : 0.15 });
  }, [lang, energised]);
  const [tx, tz] = f.at(1.7, f.W * 0.24);
  const gx = (x0 + x1) / 2;
  return (
    <group>
      <Instances material={M.yellow} items={posts} />
      {/* mesh panels; the gate is the gap in the side towards the rest of the plant */}
      <B s={[x1 - x0, hgt, 0.03]} p={[gx, hgt / 2, z1]} m={M.mesh} />
      <B s={[0.03, hgt, z1 - z0]} p={[x0, hgt / 2, (z0 + z1) / 2]} m={M.mesh} />
      <B s={[0.03, hgt, z1 - z0]} p={[x1, hgt / 2, (z0 + z1) / 2]} m={M.mesh} />
      <B s={[(x1 - x0) / 2 - 1.1, hgt, 0.03]} p={[x0 + ((x1 - x0) / 2 - 1.1) / 2, hgt / 2, z0]} m={M.mesh} />
      <B s={[(x1 - x0) / 2 - 1.1, hgt, 0.03]} p={[x1 - ((x1 - x0) / 2 - 1.1) / 2, hgt / 2, z0]} m={M.mesh} />
      {[-1.1, 1.1].map((k) => <B key={k} s={[0.12, 2.9, 0.12]} p={[gx + k, 1.45, z0]} m={M.red} />)}
      <B s={[2.32, 0.12, 0.12]} p={[gx, 2.9, z0]} m={M.red} />
      <mesh geometry={PLANE} material={sign} position={[gx, 3.4, z0 - 0.02]} rotation-y={Math.PI} scale={[3.2, 0.8, 1]} />
      <mesh geometry={PLANE} material={sign} position={[gx, 3.4, z0 + 0.02]} scale={[3.2, 0.8, 1]} />
      {[-1.1, 1.1].map((k) => <group key={`b${k}`} position={[gx + k, 0, z0]}>{energised ? <Pulse color="#ef4444" y={3.15} size={0.14} speed={8} /> : <S d={0.2} p={[0, 3.12, 0]} m={glow('#10b981', 1.2)} />}</group>)}
      {/* hazard stripes inside the fence */}
      <mesh geometry={PLANE} material={hazard.x} rotation-x={-Math.PI / 2} position={[gx, 0.03, z0 + 0.35]} scale={[x1 - x0, 0.35, 1]} />
      <mesh geometry={PLANE} material={hazard.x} rotation-x={-Math.PI / 2} position={[gx, 0.03, z1 - 0.35]} scale={[x1 - x0, 0.35, 1]} />
      <mesh geometry={PLANE} material={hazard.z} rotation={[-Math.PI / 2, 0, Math.PI / 2]} position={[x0 + 0.35, 0.03, (z0 + z1) / 2]} scale={[z1 - z0, 0.35, 1]} />
      <mesh geometry={PLANE} material={hazard.z} rotation={[-Math.PI / 2, 0, Math.PI / 2]} position={[x1 - 0.35, 0.03, (z0 + z1) / 2]} scale={[z1 - z0, 0.35, 1]} />
      {/* the test set: transformer with its bushing, and the control desk outside the gate */}
      <group position={[tx, 0, tz]}>
        <C d={1.25} h={1.35} p={[0, 0.72, 0]} m={M.machineLight} shadow />
        <C d={1.35} h={0.1} p={[0, 1.42, 0]} m={M.steel} />
        <C d={0.22} h={1.7} p={[0, 2.3, 0]} m={paint('#7c2d12')} />
        {[1.8, 2.15, 2.5, 2.85].map((y) => <C key={y} d={0.46} h={0.05} p={[0, y, 0]} m={paint('#9a3412')} />)}
        <S d={0.55} p={[0, 3.35, 0]} m={energised ? glow('#fde047', 0.8) : M.steelLight} />
        <B s={[0.5, 0.8, 0.4]} p={[1.0, 0.4, 0.2]} m={M.cabinet} shadow />
      </group>
      <group position={[gx + 3.0, 0, z0 - 1.6]}>
        <B s={[1.5, 0.9, 0.7]} p={[0, 0.45, 0]} m={M.cabinet} shadow />
        <B s={[1.3, 0.4, 0.05]} p={[0, 1.15, -0.2]} r={[-0.3, 0, 0]} m={M.screen} />
        <S d={0.12} p={[0.55, 0.98, 0.15]} m={glow(energised ? '#ef4444' : '#10b981', 1.4)} />
      </group>
    </group>
  );
}

// ─────────────────────────────────────────────────────────── FAT bay

function FatBay({ area, dark }: { area: TwinArea; dark: boolean }) {
  const f = bay(area.rect);
  const u0 = f.L * 0.25, u1 = f.L * 0.75;
  const size = (u: number, y: number, v: number): V3 => (f.long ? [v, y, u] : [u, y, v]);
  const carpet = useMemo(() => new THREE.MeshStandardMaterial({ color: dark ? '#1e3a8a' : '#93c5fd', transparent: true, opacity: 0.55, roughness: 1, depthWrite: false }), [dark]);
  const [cx, cz] = f.at((u0 + u1) / 2, 4.4);
  const [dx, dz] = f.at((u0 + u1) / 2, 4.2);
  const posts = useMemo(() => spaced(u0, u1, 2).map((u) => { const [x, z] = f.at(u, 7.6); return { p: [x, 0.5, z] as V3, s: [0.07, 1.0, 0.07] as V3 }; }), [u0, u1, f.long, area.rect.x, area.rect.z]); // eslint-disable-line react-hooks/exhaustive-deps
  const [bx, bz] = f.at((u0 + u1) / 2, 7.6);
  const live = fact(area, 'FAT in progress') > 0;
  return (
    <group>
      <mesh geometry={PLANE} rotation-x={-Math.PI / 2} position={[cx, 0.024, cz]} scale={f.long ? [5.6, u1 - u0, 1] : [u1 - u0, 5.6, 1]} material={carpet} />
      <Instances material={M.steelLight} items={posts} />
      <B s={size(u1 - u0, 0.06, 0.03)} p={[bx, 0.92, bz]} m={M.red} />
      <group position={[dx, 0, dz]} rotation-y={f.yaw}>
        <B s={[0.9, 0.05, 3.2]} p={[0, 0.76, 0]} m={M.white} shadow />
        {[-1.4, 1.4].map((z) => <B key={z} s={[0.8, 0.74, 0.06]} p={[0, 0.37, z]} m={M.steelLight} />)}
        {[-0.9, 0, 0.9].map((z) => <group key={z}><B s={[0.04, 0.34, 0.56]} p={[0.2, 1.05, z]} m={M.screen} /><B s={[0.5, 0.45, 0.5]} p={[-0.85, 0.24, z]} m={M.steelDark} /><B s={[0.06, 0.5, 0.5]} p={[-1.08, 0.7, z]} m={M.steelDark} /></group>)}
        <S d={0.16} p={[0.3, 0.9, 1.45]} m={glow(live ? '#10b981' : '#64748b', live ? 1.6 : 0.2)} />
      </group>
    </group>
  );
}

// ─────────────────────────────────────────────────────────── dispatch

function Dispatch({ area, b, dark }: { area: TwinArea; b: { w: number; d: number; h: number }; dark: boolean }) {
  const r = area.rect;
  const f = bay(r);
  const cx = r.x + r.w / 2, cz = r.z + r.d / 2;
  // the dock is in the outside wall nearest to the area
  const sides: Array<{ d: number; p: [number, number]; out: [number, number] }> = [
    { d: b.d - (r.z + r.d), p: [cx, b.d + 0.6], out: [0, 1] }, { d: r.z, p: [cx, -0.6], out: [0, -1] },
    { d: b.w - (r.x + r.w), p: [b.w + 0.6, cz], out: [1, 0] }, { d: r.x, p: [-0.6, cz], out: [-1, 0] },
  ];
  const side = sides.reduce((a, s) => (s.d < a.d ? s : a));
  const ry = Math.atan2(side.out[0], side.out[1]);
  const truck = area.rows.some((x) => x.status === 'READY' || x.status === 'PACKING');
  const [mx, mz] = f.at(2.2, f.W - 2.4);
  const [kx, kz] = f.at(f.L - 3.2, f.W - 3.2);
  return (
    <group>
      {/* dock door in the wall, bollards and the apron outside */}
      <group position={[side.p[0], 0, side.p[1]]} rotation-y={ry}>
        <B s={[5.4, 5.0, 0.12]} p={[0, 2.5, -0.1]} m={M.steelDark} />
        <B s={[5.0, 2.2, 0.1]} p={[0, 3.7, -0.2]} m={M.steelLight} />
        {[-2.9, 2.9].map((x) => <B key={x} s={[0.3, 5.2, 0.3]} p={[x, 2.6, -0.1]} m={M.yellow} />)}
        {[-2.2, 2.2].map((x) => <C key={`c${x}`} d={0.22} h={1.0} p={[x, 0.5, -1.2]} m={M.yellow} />)}
        <B s={[14, 0.06, 20]} p={[0, -0.01, 10.4]} m={dark ? M.asphalt : M.concrete} />
        {[-3.2, 3.2].map((x) => <B key={`l${x}`} s={[0.16, 0.012, 17]} p={[x, 0.03, 10]} m={M.yellow} />)}
        {truck && <Truck />}
      </group>
      {/* packing materials: timber, film and the strapping bench */}
      <group position={[mx, 0, mz]} rotation-y={f.yaw}>
        {[0, 1, 2, 3].map((i) => <B key={i} s={[1.1, 0.12, 2.6]} p={[0, 0.2 + i * 0.13, 0]} m={i % 2 ? M.wood : M.pallet} shadow />)}
        {[0, 1, 2].map((i) => <C key={`r${i}`} d={0.32} h={0.5} p={[1.3 + (i % 2) * 0.4, 0.25, -0.8 + i * 0.6]} m={M.white} />)}
        <B s={[0.8, 0.85, 1.6]} p={[2.6, 0.42, 0]} m={M.machine} shadow />
        <B s={[0.85, 0.05, 1.7]} p={[2.6, 0.87, 0]} m={M.wood} />
      </group>
      <Forklift p={[kx, 0, kz]} ry={ry + 0.5} />
    </group>
  );
}

/** A flatbed truck backed onto the dock: shown while a shipment is being loaded. */
function Truck() {
  return (
    <group position={[0, 0, 2.2]}>
      <B s={[2.5, 0.3, 9.5]} p={[0, 1.2, 5.2]} m={M.steelDark} shadow />
      <B s={[2.5, 0.08, 9.5]} p={[0, 1.4, 5.2]} m={M.wood} />
      <B s={[2.4, 2.4, 2.2]} p={[0, 2.2, 11.3]} m={M.white} shadow />
      <B s={[2.2, 0.9, 0.05]} p={[0, 2.7, 12.42]} m={M.glass} />
      <B s={[2.45, 0.5, 0.3]} p={[0, 1.0, 12.3]} m={M.steelDark} />
      {[1.6, 3.0, 8.6, 11.0].map((z) => [-1.1, 1.1].map((x) => <C key={`${z}${x}`} d={1.0} h={0.32} p={[x, 0.5, z]} r={[0, 0, Math.PI / 2]} m={M.rubber} />))}
      {[1.5, 3.6].map((z) => <group key={z} position={[0, 1.44, z]}><B s={[1.06, 2.5, 1.86]} p={[0, 1.25, 0]} m={M.wood} shadow /></group>)}
    </group>
  );
}

// ─────────────────────────────────────────────────────────── offices

function Offices({ area }: { area: TwinArea }) {
  const r = area.rect;
  const inset = 0.35;
  const { desks, screens, legs } = useMemo(() => {
    const desks: Item[] = [], screens: Item[] = [], legs: Item[] = [];
    for (const x of spaced(r.x + 3, r.x + r.w - 3, 3.6)) for (const z of spaced(r.z + 3, r.z + r.d - 3, 3.4)) {
      desks.push({ p: [x, 0.74, z], s: [1.6, 0.05, 0.8] });
      legs.push({ p: [x, 0.36, z - 0.3], s: [1.5, 0.72, 0.04] });
      screens.push({ p: [x, 1.02, z - 0.2], s: [0.55, 0.34, 0.03] });
    }
    return { desks, screens, legs };
  }, [r.x, r.z, r.w, r.d]);
  const walls: Array<[number, number, number, number]> = [
    [r.x + r.w / 2, r.z + inset, r.w - 2 * inset, 0.08], [r.x + r.w / 2, r.z + r.d - inset, r.w - 2 * inset, 0.08],
    [r.x + inset, r.z + r.d / 2, 0.08, r.d - 2 * inset], [r.x + r.w - inset, r.z + r.d / 2, 0.08, r.d - 2 * inset],
  ];
  return (
    <group>
      {walls.map(([x, z, w, d], i) => (
        <group key={i}>
          <B s={[w, 1.0, d]} p={[x, 0.5, z]} m={M.white} />
          <B s={[w, 1.6, d]} p={[x, 1.8, z]} m={M.glass} />
          <B s={[w + 0.04, 0.1, d + 0.04]} p={[x, 2.65, z]} m={M.steel} />
        </group>
      ))}
      <Instances material={M.white} items={desks} shadow />
      <Instances material={M.steelLight} items={legs} />
      <Instances material={M.screen} items={screens} />
    </group>
  );
}

/** A plain see-through fence around a restricted area that has no cage of its own. */
function Fence({ r }: { r: TwinRect }) {
  const h = 2.2;
  const walls: Array<[number, number, number, number]> = [
    [r.x + r.w / 2, r.z, r.w, 0.05], [r.x + r.w / 2, r.z + r.d, r.w, 0.05], [r.x, r.z + r.d / 2, 0.05, r.d], [r.x + r.w, r.z + r.d / 2, 0.05, r.d],
  ];
  return <group>{walls.map(([x, z, w, d], i) => <mesh key={i} geometry={BOX} position={[x, h / 2, z]} scale={[w, h, d]}><meshStandardMaterial color="#e11d48" transparent opacity={0.16} side={THREE.DoubleSide} depthWrite={false} /></mesh>)}</group>;
}

/** The fittings of one area, by its kind. */
export function Fittings({ area, b, dark, energised, lang }: { area: TwinArea; b: { w: number; d: number; h: number }; dark: boolean; energised: boolean; lang: 'en' | 'ar' }) {
  switch (area.type) {
    case 'STORES': return <Stores area={area} />;
    case 'BUSBAR': case 'COPPER': return <CopperShop area={area} dark={dark} />;
    case 'PLATING': return <PlatingRoom area={area} />;
    case 'MECHANICAL': case 'ELECTRICAL': case 'FINAL_ASSEMBLY': return <AssemblyBay area={area} />;
    case 'HV_TEST': return <HvCage area={area} energised={energised} lang={lang} />;
    case 'FAT': return <FatBay area={area} dark={dark} />;
    case 'DISPATCH': return <Dispatch area={area} b={b} dark={dark} />;
    case 'OFFICE': return <Offices area={area} />;
    default: return area.restricted ? <Fence r={area.rect} /> : null;
  }
}
