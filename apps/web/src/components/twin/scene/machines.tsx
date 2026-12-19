'use client';

/**
 * Equipment on the floor: each machine drawn by its kind with the work on it
 * and the work waiting for it, overhead cranes on their runways, workstation
 * terminals and the cameras with what they see. Every one is a record of the
 * MES and shows its live state.
 */
import { useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';

import { MACHINE_COLOR, STATION_COLOR, type StationState, type TwinArea, type TwinCamera, type TwinMachine, type TwinModel, type TwinPick, type TwinStation } from '../types';
import { signTexture } from '../textures';
import { B, C, M, PLANE, Pulse, Ring, S, StackLight, Tag, bay, glow } from './kit';
import { Live } from './batch';
import { Model, useModelStatus } from './models';

type Pick = (p: TwinPick | null) => void;
const pointer = { onPointerOver: (e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); document.body.style.cursor = 'pointer'; }, onPointerOut: () => { document.body.style.cursor = ''; } };

/** Turns its children about an axis while `on`. */
function Spin({ on, axis = 'z', speed = 9, children, p }: { on: boolean; axis?: 'x' | 'y' | 'z'; speed?: number; p?: [number, number, number]; children: React.ReactNode }) {
  const g = useRef<THREE.Group>(null);
  useFrame((_, dt) => { if (on && g.current) g.current.rotation[axis] += dt * speed; });
  return <group ref={g} position={p}><Live>{children}</Live></group>;
}
/** Moves its children back and forth along an axis while `on`. */
function Slide({ on, axis = 'z', range = 1, speed = 1.4, children }: { on: boolean; axis?: 'x' | 'y' | 'z'; range?: number; speed?: number; children: React.ReactNode }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => { if (g.current) g.current.position[axis] = on ? Math.sin(clock.elapsedTime * speed) * range : 0; });
  return <group ref={g}><Live>{children}</Live></group>;
}

/** Roller table: a frame on legs with rollers across it, `len` metres along z. */
function RollerTable({ len, z, x = 0 }: { len: number; z: number; x?: number }) {
  const n = Math.max(2, Math.round(len / 0.45));
  return (
    <group position={[x, 0, z]}>
      <B s={[0.62, 0.07, len]} p={[0, 0.82, 0]} m={M.steelLight} shadow />
      {[-1, 1].map((k) => <B key={k} s={[0.06, 0.8, 0.06]} p={[0.24, 0.4, (k * len) / 2.2]} m={M.steel} />)}
      {[-1, 1].map((k) => <B key={`b${k}`} s={[0.06, 0.8, 0.06]} p={[-0.24, 0.4, (k * len) / 2.2]} m={M.steel} />)}
      {Array.from({ length: n }, (_, i) => <C key={i} d={0.07} h={0.56} p={[0, 0.88, -len / 2 + (len * (i + 0.5)) / n]} r={[0, 0, Math.PI / 2]} m={M.steel} />)}
    </group>
  );
}

/** Operator panel on a post, screen towards the operator's side (-x). */
function Pendant({ z, x = -1.0 }: { z: number; x?: number }) {
  return (
    <group position={[x, 0, z]}>
      <C d={0.07} h={1.25} p={[0, 0.62, 0]} m={M.steelDark} />
      <B s={[0.1, 0.42, 0.5]} p={[0, 1.4, 0]} m={M.machineLight} />
      <B s={[0.02, 0.26, 0.36]} p={[-0.06, 1.44, 0]} m={M.screen} />
    </group>
  );
}

/** A trolley of copper pieces: the set in work, or a set waiting for the machine. */
function WipTrolley({ p, done = false }: { p: [number, number, number]; done?: boolean }) {
  return (
    <group position={p}>
      <B s={[0.7, 0.06, 1.25]} p={[0, 0.3, 0]} m={M.blue} shadow />
      {[[-0.28, -0.5], [0.28, -0.5], [-0.28, 0.5], [0.28, 0.5]].map(([x, z], i) => <C key={i} d={0.16} h={0.06} p={[x, 0.12, z]} r={[0, 0, Math.PI / 2]} m={M.rubber} />)}
      <B s={[0.04, 0.7, 0.04]} p={[0.3, 0.68, -0.58]} m={M.steel} />
      <B s={[0.04, 0.7, 0.04]} p={[-0.3, 0.68, -0.58]} m={M.steel} />
      <B s={[0.64, 0.04, 0.04]} p={[0, 1.02, -0.58]} m={M.steel} />
      {[0, 1, 2].map((i) => <B key={i} s={[0.1, 0.012, 1.0 - i * 0.12]} p={[-0.2 + i * 0.2, 0.345 + (i % 2) * 0.014, 0.02]} m={done ? M.tin : M.copper} />)}
      <B s={[0.45, 0.012, 0.5]} p={[0, 0.37, -0.2]} m={done ? M.tin : M.copper} />
    </group>
  );
}

/** Half length along z of each kind of machine, for what stands next to it. */
const HALF: Record<string, number> = { MANUAL_CUT: 2.6, CNC_PUNCH_CUT: 4.7, MANUAL_PUNCH: 0.7, CNC_BEND: 1.5, MANUAL_BEND: 1.5, GRINDER: 1.7, MILLING: 0.9, TAPPING: 0.9, PLATING_LINE: 6.8, HARNESS: 2.1, WIRE_CUT: 1.0, CRIMP: 1.0 };

function Body({ type, run }: { type: string; run: boolean }) {
  switch (type) {
    case 'MANUAL_CUT':
      return (
        <group>
          <RollerTable len={2.1} z={-1.5} />
          <RollerTable len={2.1} z={1.5} />
          <B s={[0.95, 0.8, 0.8]} p={[0.1, 0.4, 0]} m={M.machine} shadow />
          <B s={[0.5, 0.6, 0.14]} p={[0.15, 1.2, 0]} m={M.yellow} shadow />
          <Spin on={run} axis="z" p={[0.05, 1.05, 0]}><C d={0.62} h={0.02} p={[0, 0, 0]} r={[Math.PI / 2, 0, 0]} m={M.steelLight} /></Spin>
          <C d={0.28} h={0.4} p={[0.4, 1.2, 0.25]} r={[Math.PI / 2, 0, 0]} m={M.machine} />
          <B s={[0.03, 0.03, 4.4]} p={[-0.02, 0.92, 0]} m={M.copper} />
        </group>
      );
    case 'CNC_PUNCH_CUT':
      return (
        <group>
          <B s={[1.5, 0.3, 3.2]} p={[0.1, 0.15, 0]} m={M.steelDark} />
          <B s={[1.5, 1.55, 3.2]} p={[0.1, 1.08, 0]} m={M.machineLight} shadow />
          <B s={[0.02, 0.62, 2.3]} p={[-0.66, 1.25, 0]} m={M.dark} />
          <B s={[1.52, 0.1, 3.22]} p={[0.1, 1.9, 0]} m={M.machine} />
          <RollerTable len={3.0} z={-3.15} x={-0.2} />
          <RollerTable len={3.0} z={3.15} x={-0.2} />
          <Slide on={run} axis="z" range={1.1} speed={1.7}><B s={[0.5, 0.2, 0.3]} p={[-0.2, 1.0, -3.1]} m={M.yellow} /></Slide>
          <B s={[0.1, 0.014, 2.6]} p={[-0.2, 0.93, -3.1]} m={M.copper} />
          <Pendant z={2.0} x={-1.05} />
        </group>
      );
    case 'MANUAL_PUNCH':
      return (
        <group>
          <B s={[0.9, 0.85, 0.9]} p={[0.1, 0.42, 0]} m={M.machine} shadow />
          <B s={[0.36, 1.15, 0.5]} p={[0.36, 1.42, 0]} m={M.machine} shadow />
          <B s={[0.82, 0.3, 0.5]} p={[0.12, 1.92, 0]} m={M.machine} />
          <Slide on={run} axis="y" range={0.09} speed={6}><C d={0.14} h={0.5} p={[-0.14, 1.5, 0]} m={M.steelLight} /></Slide>
          <B s={[0.5, 0.06, 0.7]} p={[-0.14, 0.9, 0]} m={M.steelLight} />
        </group>
      );
    case 'CNC_BEND':
    case 'MANUAL_BEND':
      return (
        <group>
          {[-1, 1].map((k) => <B key={k} s={[1.3, 2.0, 0.22]} p={[0.15, 1.0, k * 1.32]} m={M.machine} shadow />)}
          <B s={[0.34, 0.85, 2.42]} p={[-0.28, 0.42, 0]} m={M.machine} shadow />
          <Slide on={run} axis="y" range={0.12} speed={2.4}><B s={[0.3, 0.68, 2.42]} p={[-0.28, 1.5, 0]} m={M.yellow} shadow /></Slide>
          <B s={[0.85, 0.45, 2.2]} p={[0.42, 0.62, 0]} m={M.steelDark} />
          <B s={[0.6, 0.05, 0.25]} p={[-0.7, 0.86, -0.7]} m={M.steelLight} />
          <B s={[0.6, 0.05, 0.25]} p={[-0.7, 0.86, 0.7]} m={M.steelLight} />
          <Pendant z={1.75} x={-0.9} />
        </group>
      );
    case 'GRINDER':
      return (
        <group>
          <B s={[0.8, 0.82, 1.7]} p={[0.1, 0.41, -0.3]} m={M.machine} shadow />
          {[-0.75, 0.15].map((z) => (
            <group key={z} position={[0.1, 1.0, z]}>
              <B s={[0.3, 0.3, 0.4]} p={[0, 0, 0]} m={M.steelDark} />
              <Spin on={run} axis="z" speed={20}><C d={0.3} h={0.06} p={[0, 0, 0.26]} r={[Math.PI / 2, 0, 0]} m={M.steelLight} /><C d={0.3} h={0.06} p={[0, 0, -0.26]} r={[Math.PI / 2, 0, 0]} m={M.steelLight} /></Spin>
            </group>
          ))}
          <C d={0.62} h={1.5} p={[0.15, 0.75, 1.25]} m={M.machineLight} shadow />
          <C d={0.2} h={0.5} p={[0.15, 1.75, 1.25]} m={M.steel} />
        </group>
      );
    case 'MILLING':
    case 'TAPPING':
      return (
        <group>
          <B s={[1.0, 0.7, 1.2]} p={[0.2, 0.35, 0]} m={M.machine} shadow />
          <B s={[0.5, 1.5, 0.55]} p={[0.42, 1.45, 0]} m={M.machine} shadow />
          <B s={[0.85, 0.42, 0.45]} p={[0.05, 2.0, 0]} m={M.machineLight} />
          <Spin on={run} axis="y" speed={24} p={[-0.2, 1.55, 0]}><C d={0.1} h={0.5} p={[0, 0, 0]} m={M.steelLight} /></Spin>
          <Slide on={run} axis="z" range={0.3} speed={1.2}><B s={[0.5, 0.12, 1.4]} p={[-0.2, 0.98, 0]} m={M.steelLight} /></Slide>
          <B s={[0.5, 0.25, 0.5]} p={[-0.2, 0.8, 0]} m={M.steelDark} />
        </group>
      );
    case 'PLATING_LINE':
      return <PlatingLine run={run} />;
    case 'HARNESS':
      return (
        <group>
          {[-1.6, 0, 1.6].map((z) => <B key={z} s={[0.9, 0.06, 0.06]} p={[0.25, 0.03, z]} m={M.steel} />)}
          {[-1.6, 0, 1.6].map((z) => <B key={`p${z}`} s={[0.06, 2.3, 0.06]} p={[0.5, 1.15, z]} r={[0, 0, 0.14]} m={M.steel} />)}
          <B s={[0.05, 1.9, 4.0]} p={[0.3, 1.32, 0]} r={[0, 0, 0.14]} m={M.wood} shadow />
          {M.wire.map((w, i) => <B key={i} s={[0.03, 0.035, 3.4 - i * 0.45]} p={[0.2 + i * 0.045, 1.95 - i * 0.3, -0.2 + i * 0.2]} m={w} />)}
          {[-1.2, -0.2, 0.9].map((z, i) => <B key={`b${z}`} s={[0.03, 0.9 - i * 0.2, 0.035]} p={[0.27, 1.25, z]} m={M.wire[(i + 2) % 5]} />)}
          <B s={[0.5, 0.05, 3.6]} p={[-0.1, 0.72, 0]} m={M.steelLight} />
        </group>
      );
    case 'WIRE_CUT':
    case 'CRIMP':
      return (
        <group>
          <B s={[0.8, 0.05, 1.7]} p={[0, 0.8, 0]} m={M.steelLight} shadow />
          {[[-0.34, -0.78], [0.34, -0.78], [-0.34, 0.78], [0.34, 0.78]].map(([x, z], i) => <B key={i} s={[0.05, 0.8, 0.05]} p={[x, 0.4, z]} m={M.steel} />)}
          <B s={[0.6, 0.5, 0.9]} p={[0.05, 1.08, 0.2]} m={M.machineLight} shadow />
          <B s={[0.02, 0.22, 0.34]} p={[-0.26, 1.14, 0.3]} m={M.screen} />
          <B s={[0.06, 1.5, 0.06]} p={[0.75, 0.75, -0.6]} m={M.steel} />
          <B s={[0.06, 1.5, 0.06]} p={[0.75, 0.75, 0.6]} m={M.steel} />
          {M.wire.slice(0, 4).map((w, i) => <Spin key={i} on={run} axis="x" speed={3 + i} p={[0.75, 0.5 + (i % 2) * 0.6, -0.36 + Math.floor(i / 2) * 0.72]}><C d={0.44} h={0.2} p={[0, 0, 0]} r={[0, 0, Math.PI / 2]} m={w} /></Spin>)}
        </group>
      );
    default:
      return (
        <group>
          <B s={[1.4, 1.4, 1.8]} p={[0.1, 0.7, 0]} m={M.machine} shadow />
          <B s={[0.02, 0.4, 0.6]} p={[-0.61, 1.0, 0]} m={M.screen} />
        </group>
      );
  }
}

/** Tin plating: a row of tanks with a hoist that carries the busbars from bath to bath. */
function PlatingLine({ run }: { run: boolean }) {
  const tanks = 6, pitch = 2.1, len = tanks * pitch;
  const carrier = useRef<THREE.Group>(null);
  const bar = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!carrier.current || !bar.current) return;
    const t = run ? clock.elapsedTime * 0.25 : 0.6;
    // the hoist stops over each tank in turn and lowers the load into it
    const k = Math.floor(t) % tanks, f = t - Math.floor(t);
    const z0 = -len / 2 + pitch * (k + 0.5), z1 = -len / 2 + pitch * (((k + 1) % tanks) + 0.5);
    carrier.current.position.z = f < 0.7 ? z0 : z0 + ((z1 - z0) * (f - 0.7)) / 0.3;
    bar.current.position.y = f < 0.7 ? -0.95 * Math.sin((f / 0.7) * Math.PI) : 0;
  });
  return (
    <group>
      {Array.from({ length: tanks }, (_, i) => {
        const z = -len / 2 + pitch * (i + 0.5);
        return (
          <group key={i} position={[0.15, 0, z]}>
            <B s={[1.3, 0.95, 1.8]} p={[0, 0.475, 0]} m={i % 2 ? M.steelLight : M.machineLight} shadow />
            <B s={[1.12, 0.02, 1.62]} p={[0, 0.94, 0]} m={M.liquid[i === 4 ? 2 : i % 2 ? 0 : i === 0 ? 3 : 1]} />
          </group>
        );
      })}
      <B s={[0.85, 0.2, len + 0.6]} p={[-1.05, 0.1, 0]} m={M.steel} />
      <B s={[0.04, 1.0, len + 0.6]} p={[-1.46, 0.7, 0]} m={M.mesh} />
      {[-len / 2 - 0.4, 0, len / 2 + 0.4].map((z) => (
        <group key={z} position={[0.15, 0, z]}>
          <B s={[0.12, 3.2, 0.12]} p={[-0.85, 1.6, 0]} m={M.steel} />
          <B s={[0.12, 3.2, 0.12]} p={[0.85, 1.6, 0]} m={M.steel} />
          <B s={[1.82, 0.12, 0.12]} p={[0, 3.2, 0]} m={M.steel} />
        </group>
      ))}
      <B s={[0.16, 0.16, len + 1.0]} p={[0.15, 3.05, 0]} m={M.yellow} />
      <group ref={carrier} position={[0.15, 0, 0]}>
        <Live>
        <B s={[0.5, 0.3, 0.6]} p={[0, 2.85, 0]} m={M.orange} />
        <group ref={bar}>
          <C d={0.02} h={0.9} p={[0, 2.3, 0.5]} m={M.steelDark} />
          <C d={0.02} h={0.9} p={[0, 2.3, -0.5]} m={M.steelDark} />
          <B s={[0.06, 0.06, 1.4]} p={[0, 1.85, 0]} m={M.steel} />
          {[-0.5, -0.25, 0, 0.25, 0.5].map((z) => <B key={z} s={[0.1, 0.62, 0.012]} p={[0, 1.52, z]} m={M.copper} />)}
        </group>
        </Live>
      </group>
      <C d={0.45} h={len} p={[0.95, 2.55, 0]} r={[Math.PI / 2, 0, 0]} m={M.steelLight} />
      <C d={0.45} h={2.6} p={[0.95, 3.85, len / 2 - 0.4]} m={M.steelLight} />
      <B s={[0.7, 1.8, 1.0]} p={[0.25, 0.9, len / 2 + 1.5]} m={M.cabinet} shadow />
      <B s={[0.02, 0.3, 0.4]} p={[-0.11, 1.3, len / 2 + 1.5]} m={M.screen} />
      {[0, 1, 2].map((i) => <C key={i} d={0.58} h={0.9} p={[0.5 - (i % 2) * 0.62, 0.45, -len / 2 - 1.3 - Math.floor(i / 2) * 0.64]} m={M.plastic} shadow />)}
    </group>
  );
}

export function Machine({ m, status, selected, onPick, labels, lang, model, modelOn = false }: {
  m: TwinMachine; status: string; selected: boolean; onPick: Pick; labels: boolean; lang: 'en' | 'ar';
  /** the real model of this machine, and whether models are shown now */
  model?: TwinModel | null; modelOn?: boolean;
}) {
  const real = useModelStatus()[model?.id ?? ''];
  if (!m.pos) return null;
  const c = MACHINE_COLOR[status] ?? '#94a3b8';
  const half = HALF[m.type] ?? 1.1;
  const run = status === 'RUNNING';
  // once its file is in the picture, the real model stands where the drawn machine stood; its state stays on the label and the ring
  const stands = !!model && modelOn && model.replace && real?.state === 'ready';
  const top = stands && real?.size ? model!.y + (real.base ?? 0) + real.size[2] : null;
  const reach = stands && real?.size ? Math.hypot(real.size[0], real.size[1]) / 2 : null;
  return (
    <group name={`machine:${m.code}`} position={[m.pos.x, 0, m.pos.z]} rotation-y={(-m.pos.r * Math.PI) / 180}
      onClick={(e) => { e.stopPropagation(); onPick({ kind: 'machine', id: m.id }); }} {...pointer}>
      {model && <Model m={model} on={modelOn} />}
      {!stands && <Body type={m.type} run={run} />}
      {!stands && <StackLight status={status} p={[0.75, m.type === 'PLATING_LINE' ? 0 : 1.0, -Math.min(half, 1.4) + 0.2]} />}
      {status === 'DOWN' && <Pulse color={c} y={top != null ? top + 0.45 : m.type === 'PLATING_LINE' ? 3.9 : 2.9} size={0.2} />}
      {m.job && status !== 'DOWN' && <WipTrolley p={[-1.25, 0, (reach ?? half) + 0.95]} done={m.type === 'PLATING_LINE'} />}
      {m.queue.slice(0, 4).map((q, i) => <WipTrolley key={q.cwoId} p={[-1.25 - (i % 2) * 0.95, 0, -(reach ?? half) - 0.95 - Math.floor(i / 2) * 1.5]} />)}
      {selected && <Ring r={Math.max(1.6, (reach ?? half) + 0.6)} />}
      {labels && (
        <Tag position={[0, top != null ? Math.max(1.8, top + 0.9) : m.type === 'PLATING_LINE' ? 4.4 : 3.3, 0]} near={selected ? 400 : 55} z={14}>
          <div dir="ltr" className="whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-semibold text-white shadow" style={{ background: `${c}e6` }}>
            <span className="font-mono">{m.code}</span>{m.job ? <span className="ms-1 opacity-90">· {m.job.cwoNo}</span> : null}
            {m.queue.length ? <span className="ms-1 rounded bg-black/25 px-1">+{m.queue.length}</span> : null}
            {m.oee?.oee != null && <span className="ms-1 rounded bg-black/30 px-1 font-mono" title="OEE">OEE {Math.round(m.oee.oee)}%</span>}
          </div>
          {selected && <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="mt-0.5 text-center text-[10px] text-white/90 drop-shadow">{(lang === 'ar' && m.nameAr) || m.name}</div>}
        </Tag>
      )}
    </group>
  );
}

// ─────────────────────────────────────────────────────────── cranes

/** The overhead crane of a bay on its runway; it travels while the crane is in use. */
export function Crane({ area, machine, status, h, selected, onPick }: { area: TwinArea; machine: TwinMachine | null; status: string | null; h: number; selected: boolean; onPick: Pick }) {
  const f = bay(area.rect);
  const u0 = machine?.pos ? (f.long ? machine.pos.z - area.rect.z : machine.pos.x - area.rect.x) : f.L * 0.35;
  const travel = useRef<THREE.Group>(null);
  const hook = useRef<THREE.Group>(null);
  const run = status === 'RUNNING';
  useFrame(({ clock }) => {
    if (!travel.current || !hook.current) return;
    const s = run ? Math.sin(clock.elapsedTime * 0.25) : 0;
    const off = s * Math.min(8, f.L * 0.1);
    if (f.long) travel.current.position.z = off; else travel.current.position.x = off;
    hook.current.position.y = run ? -1.2 - Math.sin(clock.elapsedTime * 0.5) * 1.2 : 0;
  });
  const plate = useMemo(() => new THREE.MeshBasicMaterial({ map: signTexture(`${area.craneT} t`, '', '#1f2937', '#F5B800') }), [area.craneT]);
  const y = h - 1.0;
  const size = (u: number, v: number): [number, number] => (f.long ? [v, u] : [u, v]);
  const [bx, bz] = size(0.45, f.W - 0.5);
  const [ex, ez] = size(2.4, 0.5);
  const [cx, cz] = f.at(u0, f.W / 2);
  const [tx, tz] = f.at(u0, f.W * 0.62);
  const light = status ? MACHINE_COLOR[status] ?? '#94a3b8' : null;
  const click = (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(machine ? { kind: 'machine', id: machine.id } : { kind: 'area', code: area.code }); };
  return (
    <group>
      {[0.35, f.W - 0.35].map((v) => {
        const [x, z] = f.at(f.L / 2, v);
        const [sx, sz] = size(f.L, 0.3);
        return <B key={v} s={[sx, 0.5, sz]} p={[x, h - 1.55, z]} m={M.steel} shadow />;
      })}
      <group ref={travel} onClick={click} {...pointer}>
        <Live>
        {[-0.6, 0.6].map((k) => {
          const [x, z] = f.at(u0 + k, f.W / 2);
          return <B key={k} s={[bx, 0.7, bz]} p={[x, y, z]} m={M.yellow} shadow />;
        })}
        {[0.3, f.W - 0.3].map((v) => {
          const [x, z] = f.at(u0, v);
          return <B key={v} s={[ex, 0.5, ez]} p={[x, y - 0.15, z]} m={M.steelDark} />;
        })}
        <mesh geometry={PLANE} material={plate} position={[cx + (f.long ? 0 : 0.85), y, cz + (f.long ? 0.85 : 0)]} rotation-y={f.long ? 0 : Math.PI / 2} scale={[2.6, 0.62, 1]} />
        <group position={[tx, 0, tz]}>
          <B s={[1.5, 0.6, 1.5]} p={[0, y + 0.55, 0]} m={M.steelDark} shadow />
          <C d={0.03} h={3.4} p={[0, y - 1.45, 0]} m={M.dark} />
          <group ref={hook}>
            <B s={[0.36, 0.42, 0.36]} p={[0, y - 3.3, 0]} m={M.yellow} />
            <C d={0.22} h={0.06} p={[0, y - 3.62, 0]} r={[Math.PI / 2, 0, 0]} m={M.steelDark} />
          </group>
          {light && <S d={0.36} p={[0, y + 1.0, 0]} m={glow(light, 1.5)} />}
          {selected && <group position={[0, 0, 0]}><Ring r={2.2} /></group>}
        </group>
        </Live>
      </group>
    </group>
  );
}

// ─────────────────────────────────────────────────────────── terminals

export function Terminal({ st, state, selected, onPick, labels }: { st: TwinStation; state: StationState; selected: boolean; onPick: Pick; labels: boolean }) {
  if (!st.pos) return null;
  const c = STATION_COLOR[state];
  const alarm = state === 'andon' || state === 'down' || state === 'blocked';
  return (
    <group position={[st.pos.x, 0, st.pos.z]} rotation-y={(-st.pos.r * Math.PI) / 180} onClick={(e) => { e.stopPropagation(); onPick({ kind: 'station', id: st.id }); }} {...pointer}>
      <B s={[0.5, 0.04, 0.4]} p={[0, 0.02, 0]} m={M.steelDark} />
      <B s={[0.12, 1.25, 0.12]} p={[0, 0.64, 0]} m={M.steel} shadow />
      <B s={[0.62, 0.42, 0.06]} p={[0, 1.42, 0.05]} r={[-0.35, 0, 0]} m={M.dark} />
      <B s={[0.54, 0.34, 0.01]} p={[0, 1.43, 0.085]} r={[-0.35, 0, 0]} m={glow(c, 0.45)} />
      <B s={[0.3, 0.03, 0.16]} p={[0, 1.12, 0.14]} r={[-0.5, 0, 0]} m={M.steelDark} />
      <C d={0.04} h={0.5} p={[0, 1.85, -0.02]} m={M.steelDark} />
      {alarm ? <Pulse color={c} y={2.2} size={0.16} /> : <S d={0.2} p={[0, 2.16, -0.02]} m={glow(c, 1.2)} />}
      {selected && <Ring r={0.9} />}
      {labels && (
        <Tag position={[0, 2.65, 0]} near={alarm || selected ? 400 : 42} z={15}>
          <div dir="ltr" className="whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white shadow" style={{ background: `${c}e6` }}>{st.code}{st.oee?.oee != null && <span className="ms-1 rounded bg-black/30 px-1" title="OEE">OEE {Math.round(st.oee.oee)}%</span>}</div>
        </Tag>
      )}
    </group>
  );
}

// ─────────────────────────────────────────────────────────── cameras

const CONE = new THREE.ConeGeometry(1, 1, 4, 1, true);

/** A camera on a drop rod from the roof, with the floor it watches as a cone when asked. */
export function Cam({ cam, h, selected, cone, onPick }: { cam: TwinCamera; h: number; selected: boolean; cone: boolean; onPick: Pick }) {
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: cam.privacyOk ? '#38bdf8' : '#f59e0b', transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false }), [cam.privacyOk]);
  if (!cam.pos) return null;
  const y = Math.min(5, h - 2);
  const dx = (cam.look?.x ?? cam.pos.x) - cam.pos.x, dz = (cam.look?.z ?? cam.pos.z + 6) - cam.pos.z;
  const flat = Math.max(4, Math.min(16, Math.hypot(dx, dz)));
  const yaw = Math.atan2(dx, dz);
  const pitch = Math.atan2(y, flat);
  const len = Math.hypot(y, flat);
  return (
    <group position={[cam.pos.x, 0, cam.pos.z]}>
      <C d={0.05} h={h - 0.5 - y} p={[0, (h - 0.5 + y) / 2, 0]} m={M.steelDark} />
      <group position={[0, y, 0]} rotation-y={yaw} onClick={(e) => { e.stopPropagation(); onPick({ kind: 'camera', id: cam.id }); }} {...pointer}>
        <group rotation-x={pitch}>
          <B s={[0.2, 0.16, 0.42]} p={[0, 0, 0.1]} m={M.white} />
          <C d={0.12} h={0.1} p={[0, 0, 0.36]} r={[Math.PI / 2, 0, 0]} m={M.dark} />
          <S d={0.05} p={[0.07, 0.06, 0.3]} m={glow(cam.privacyOk ? '#10b981' : '#f59e0b', 1.6)} />
          {(cone || selected) && <mesh geometry={CONE} material={mat} position={[0, 0, len / 2]} rotation={[-Math.PI / 2, Math.PI / 4, 0]} scale={[len * 0.42, len, len * 0.3]} />}
        </group>
      </group>
      {selected && <Ring r={0.8} />}
    </group>
  );
}
