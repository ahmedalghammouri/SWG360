'use client';

/**
 * The units and the people. A unit is drawn as what it is at that point of
 * its route: a kit of parts in the stores, an open frame in the mechanical
 * bay, a section with its doors open in the electrical bay, a complete
 * section afterwards, wrapped and then crated in dispatch. Its colour, its
 * hold light and its crew come from the live records. People stand at the
 * unit or machine of their current booking (a position by task, not tracking).
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';

import { DEPT_COLOR, HOLD_COLOR, type TwinPick, type TwinSlot } from '../types';
import type { FramePerson, FrameUnit, UnitForm } from '../frame';
import { plankTexture } from '../textures';
import { AMBER, B, BOX, C, Dome, M, Pulse, Ring, S, Tag, glow } from './kit';
import { Live, Part, useTouch } from './batch';

type Pick = (p: TwinPick | null) => void;
const damp = THREE.MathUtils.damp;

const padCache = new Map<string, THREE.MeshBasicMaterial>();
const pad = (color: string) => {
  let m = padCache.get(color);
  if (!m) { m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, depthWrite: false }); padCache.set(color, m); }
  return m;
};
let crateMat: THREE.MeshStandardMaterial | null = null;
const crate = () => (crateMat ??= new THREE.MeshStandardMaterial({ map: plankTexture(), roughness: 0.85, metalness: 0 }));

/** Complete section: breaker door, low-voltage door with relay and lamps, relief flaps and lifting lugs. */
function Closed({ status }: { status: THREE.Material }) {
  return (
    <group>
      <B s={[0.8, 0.1, 1.6]} p={[0, 0.05, 0]} m={M.plinth} />
      <B s={[0.8, 2.2, 1.6]} p={[0, 1.2, 0]} m={M.cabinet} shadow />
      <B s={[0.72, 1.22, 0.03]} p={[0, 0.8, 0.81]} m={M.door} />
      <B s={[0.3, 0.2, 0.01]} p={[0, 1.02, 0.83]} m={M.dark} />
      <C d={0.07} h={0.02} p={[0.2, 0.55, 0.83]} r={[Math.PI / 2, 0, 0]} m={M.steelDark} />
      <B s={[0.03, 0.22, 0.02]} p={[0.3, 0.86, 0.84]} m={M.dark} />
      <B s={[0.52, 0.05, 0.012]} p={[0, 1.49, 0.815]} m={status} />
      <B s={[0.72, 0.62, 0.03]} p={[0, 1.94, 0.81]} m={M.door} />
      <B s={[0.2, 0.15, 0.01]} p={[-0.17, 2.04, 0.83]} m={M.screen} />
      <B s={[0.12, 0.12, 0.01]} p={[0.15, 2.06, 0.83]} m={M.white} />
      {[['#dc2626', -0.2], ['#22c55e', -0.08], ['#f59e0b', 0.04]].map(([c, x]) => <S key={c as string} d={0.045} p={[x as number, 1.8, 0.83]} m={glow(c as string, 1.1)} />)}
      <C d={0.05} h={0.03} p={[0.2, 1.8, 0.83]} r={[Math.PI / 2, 0, 0]} m={M.dark} />
      <B s={[0.03, 0.16, 0.02]} p={[0.31, 1.94, 0.84]} m={M.dark} />
      <B s={[0.72, 1.9, 0.02]} p={[0, 1.15, -0.81]} m={M.door} />
      {[0.5, 0.62, 0.74].map((y) => <B key={y} s={[0.5, 0.03, 0.01]} p={[0, y, -0.825]} m={M.dark} />)}
      <B s={[0.8, 0.05, 1.6]} p={[0, 2.325, 0]} m={status} />
      {[-0.38, 0.38].map((z) => <B key={z} s={[0.5, 0.03, 0.44]} p={[0, 2.365, z]} m={M.steelLight} />)}
      {[[-0.34, -0.72], [0.34, -0.72], [-0.34, 0.72], [0.34, 0.72]].map(([x, z], i) => <B key={i} s={[0.05, 0.08, 0.05]} p={[x, 2.39, z]} m={M.steelDark} />)}
    </group>
  );
}

/** Enclosure under mechanical assembly: the frame with part of its sheets and the busbar chamber. */
function FrameOnly({ status }: { status: THREE.Material }) {
  return (
    <group>
      <B s={[0.8, 0.1, 1.6]} p={[0, 0.05, 0]} m={M.plinth} />
      {[[-0.375, -0.775], [0.375, -0.775], [-0.375, 0.775], [0.375, 0.775]].map(([x, z], i) => <B key={i} s={[0.05, 2.2, 0.05]} p={[x, 1.2, z]} m={M.steelLight} shadow />)}
      {[-0.775, 0.775].map((z) => <B key={z} s={[0.8, 0.05, 0.05]} p={[0, 2.275, z]} m={M.steelLight} />)}
      {[-0.375, 0.375].map((x) => <B key={x} s={[0.05, 0.05, 1.6]} p={[x, 2.275, 0]} m={M.steelLight} />)}
      {[-0.375, 0.375].map((x) => <B key={`m${x}`} s={[0.05, 0.05, 1.6]} p={[x, 1.5, 0]} m={M.steelLight} />)}
      <B s={[0.74, 2.1, 0.02]} p={[0, 1.2, -0.78]} m={M.cabinet} shadow />
      <B s={[0.02, 2.1, 1.5]} p={[-0.385, 1.2, 0]} m={M.cabinet} shadow />
      <B s={[0.72, 0.03, 1.5]} p={[0, 1.5, 0]} m={M.cabinet} />
      <B s={[0.7, 0.45, 0.5]} p={[0, 1.95, -0.45]} m={M.steelLight} />
      {[-0.2, 0.2].map((x) => <B key={`r${x}`} s={[0.05, 0.05, 1.3]} p={[x, 0.16, 0]} m={M.steelDark} />)}
      <B s={[0.8, 0.07, 0.1]} p={[0, 2.33, 0.78]} m={status} />
    </group>
  );
}

/** Section in electrical work: the low-voltage door stands open and the wiring shows. */
function Open({ status }: { status: THREE.Material }) {
  return (
    <group>
      <B s={[0.8, 0.1, 1.6]} p={[0, 0.05, 0]} m={M.plinth} />
      <B s={[0.8, 2.2, 1.6]} p={[0, 1.2, 0]} m={M.cabinet} shadow />
      <B s={[0.72, 1.22, 0.03]} p={[0, 0.8, 0.81]} m={M.door} />
      <B s={[0.3, 0.2, 0.01]} p={[0, 1.02, 0.83]} m={M.dark} />
      <B s={[0.03, 0.22, 0.02]} p={[0.3, 0.86, 0.84]} m={M.dark} />
      <B s={[0.52, 0.05, 0.012]} p={[0, 1.49, 0.815]} m={status} />
      <B s={[0.7, 0.6, 0.012]} p={[0, 1.94, 0.806]} m={M.dark} />
      {M.wire.map((w, i) => <B key={i} s={[0.5 - i * 0.05, 0.022, 0.012]} p={[-0.05 + i * 0.02, 2.14 - i * 0.1, 0.815]} m={w} />)}
      <B s={[0.56, 0.06, 0.02]} p={[0, 1.7, 0.815]} m={M.white} />
      <group position={[-0.36, 1.94, 0.82]} rotation-y={-1.95}>
        <B s={[0.72, 0.62, 0.03]} p={[0.36, 0, 0]} m={M.door} />
        <B s={[0.2, 0.15, 0.01]} p={[0.2, 0.1, 0.02]} m={M.screen} />
      </group>
      <B s={[0.72, 1.9, 0.02]} p={[0, 1.15, -0.81]} m={M.door} />
      <B s={[0.8, 0.05, 1.6]} p={[0, 2.325, 0]} m={status} />
      {[-0.38, 0.38].map((z) => <B key={z} s={[0.5, 0.03, 0.44]} p={[0, 2.365, z]} m={M.steelLight} />)}
    </group>
  );
}

/** The material kit of a released unit: a pallet of cartons and flat sheets with its tag. */
function Kit({ status }: { status: THREE.Material }) {
  return (
    <group>
      <B s={[1.0, 0.14, 1.2]} p={[0, 0.07, 0]} m={M.pallet} shadow />
      <B s={[0.9, 0.5, 0.55]} p={[0, 0.39, -0.28]} m={M.carton} shadow />
      <B s={[0.44, 0.4, 0.5]} p={[-0.23, 0.34, 0.3]} m={M.cartonDark} shadow />
      <B s={[0.4, 0.3, 0.45]} p={[0.25, 0.29, 0.32]} m={M.carton} />
      <B s={[0.8, 0.07, 0.5]} p={[0, 0.68, -0.28]} m={M.steelLight} />
      <B s={[0.4, 0.3, 0.4]} p={[0.2, 0.86, -0.3]} m={M.cartonDark} />
      <B s={[0.3, 0.2, 0.012]} p={[0, 0.42, 0.01]} r={[0, 0, 0]} m={status} />
      <B s={[0.34, 0.24, 0.012]} p={[0, 0.9, -0.09]} m={status} />
    </group>
  );
}

/** Being packed: the finished section on skids under stretch film. */
function Wrapped({ status }: { status: THREE.Material }) {
  return (
    <group>
      {[-0.28, 0.28].map((x) => <B key={x} s={[0.1, 0.1, 1.75]} p={[x, 0.05, 0]} m={M.wood} />)}
      <group position={[0, 0.06, 0]}><Closed status={status} /></group>
      <B s={[0.92, 2.36, 1.72]} p={[0, 1.27, 0]} m={M.film} />
    </group>
  );
}

/** Packed: the shipping crate on its skids, tagged in the unit's colour. */
function Crate({ status }: { status: THREE.Material }) {
  return (
    <group>
      {[-0.36, 0, 0.36].map((x) => <B key={x} s={[0.12, 0.12, 1.9]} p={[x, 0.06, 0]} m={M.wood} />)}
      <Part g={BOX} s={[1.06, 2.5, 1.86]} p={[0, 1.37, 0]} m={crate()} cast receive />
      {[0.55, 1.37, 2.2].map((y) => <B key={y} s={[1.1, 0.12, 1.9]} p={[0, y, 0]} m={M.wood} />)}
      {[[-0.53, -0.93], [0.53, -0.93], [-0.53, 0.93], [0.53, 0.93]].map(([x, z], i) => <B key={i} s={[0.1, 2.5, 0.1]} p={[x, 1.37, z]} m={M.wood} />)}
      <B s={[0.5, 0.3, 0.012]} p={[0, 1.8, 0.94]} m={status} />
      <B s={[1.06, 0.04, 1.86]} p={[0, 2.64, 0]} m={status} />
    </group>
  );
}

/** A tool trolley standing by a unit that has a crew on it. */
function ToolTrolley() {
  return (
    <group position={[0.95, 0, 1.9]} rotation-y={0.5}>
      <B s={[0.5, 0.75, 0.75]} p={[0, 0.5, 0]} m={M.red} shadow />
      <B s={[0.52, 0.03, 0.78]} p={[0, 0.89, 0]} m={M.steelDark} />
      {[0.3, 0.5, 0.7].map((y) => <B key={y} s={[0.02, 0.02, 0.6]} p={[-0.26, y, 0]} m={M.steelLight} />)}
      {[[-0.2, -0.3], [0.2, -0.3], [-0.2, 0.3], [0.2, 0.3]].map(([x, z], i) => <C key={i} d={0.1} h={0.05} p={[x, 0.07, z]} r={[0, 0, Math.PI / 2]} m={M.rubber} />)}
    </group>
  );
}

const FORMS: Record<UnitForm, (p: { status: THREE.Material }) => React.ReactElement> = { closed: Closed, frame: FrameOnly, open: Open, kit: Kit, wrapped: Wrapped, crate: Crate };
const TOP: Record<UnitForm, number> = { closed: 2.45, frame: 2.45, open: 2.45, kit: 1.2, wrapped: 2.6, crate: 2.75 };

export function Unit({ u, selected, onPick, labels, dim }: { u: FrameUnit; selected: boolean; onPick: Pick; labels: boolean; dim: boolean }) {
  const g = useRef<THREE.Group>(null);
  const touch = useTouch();
  const [hover, setHover] = useState(false);
  const status = glow(u.color, 0.85);
  const Form = FORMS[u.form];
  const top = TOP[u.form];
  // stand in place at once the first time, then travel to each new position (lifted, as a crane or trolley would)
  useLayoutEffect(() => { if (g.current) { g.current.position.set(u.x, 0, u.z); g.current.rotation.y = u.facing; } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  useFrame((_, dt) => {
    const o = g.current;
    if (!o) return;
    const dist = Math.hypot(u.x - o.position.x, u.z - o.position.z);
    if (dist < 0.002 && o.position.y < 0.002) { if (o.rotation.y !== u.facing) { o.rotation.y = u.facing; touch(o); } return; }
    o.position.x = damp(o.position.x, u.x, 2.2, dt);
    o.position.z = damp(o.position.z, u.z, 2.2, dt);
    o.position.y = damp(o.position.y, dist > 1.5 ? Math.min(3.2, dist * 0.35) : 0, 3.5, dt);
    o.rotation.y = damp(o.rotation.y, u.facing, 3, dt);
    touch(o);
  });
  useEffect(() => () => { document.body.style.cursor = ''; }, []);
  // neighbours in a row carry their labels at three heights, so the serials stay readable
  const tier = (Number(u.slot.slice(1)) || 0) % 3;
  return (
    <group ref={g} name={`unit:${u.serial}`}
      onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick({ kind: 'unit', id: u.id }); }}
      onPointerOver={(e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = 'pointer'; }}
      onPointerOut={() => { setHover(false); document.body.style.cursor = ''; }}>
      <Part g={BOX} s={[1.14, 0.012, 1.94]} p={[0, 0.018, 0]} m={pad(u.color)} />
      <group scale={hover ? 1.03 : 1}><Form status={status} /></group>
      {u.crew > 0 && u.form !== 'kit' && u.form !== 'crate' && <ToolTrolley />}
      {u.held && <Pulse color={HOLD_COLOR} y={top + 0.55} size={0.2} />}
      {!u.held && u.blocked && <Pulse color={AMBER} y={top + 0.55} size={0.17} speed={3} />}
      {u.testing && <Pulse color="#fde047" y={top + 0.5} size={0.16} speed={11} />}
      {selected && <Ring r={1.3} />}
      {labels && (
        <Tag position={[0, top + (u.held || u.blocked ? 0.95 : 0.45) + tier * 0.46, 0]} near={selected || u.held || hover ? 600 : dim ? 34 : 58} z={selected || hover ? 40 : 30}>
          <div dir="ltr" className="whitespace-nowrap rounded px-1.5 pt-0.5 pb-[3px] font-mono text-[10px] font-semibold text-white shadow-md" style={{ background: `${u.color}f0`, outline: selected ? '2px solid #F5B800' : u.planned ? '1px dashed rgba(255,255,255,0.95)' : undefined, outlineOffset: u.planned && !selected ? -2 : undefined }}>
            {u.serial}{u.crew ? <span className="ms-1 opacity-90">{u.crew}👷</span> : null}
            <div className="mt-[2px] h-[2px] w-full rounded bg-black/25"><div className="h-full rounded bg-white/90" style={{ width: `${u.progress}%` }} /></div>
          </div>
        </Tag>
      )}
    </group>
  );
}

// ─────────────────────────────────────────────────────────── people

const vestCache = new Map<string, THREE.MeshStandardMaterial>();
const vest = (dept: string | null) => {
  const color = DEPT_COLOR[(dept ?? '').toUpperCase()] ?? '#d9f99d';
  let m = vestCache.get(color);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.18, roughness: 0.6 }); vestCache.set(color, m); }
  return m;
};

/** The team tablet a person carries: which team's, so a click on it opens the team. */
export interface CarriedTablet { id: string; code: string; selected: boolean }

export function Person({ p, selected, onPick, labels, lang, tablet }: { p: FramePerson; selected: boolean; onPick: Pick; labels: boolean; lang: 'en' | 'ar'; tablet?: CarriedTablet | null }) {
  const g = useRef<THREE.Group>(null);
  const arms = useRef<THREE.Group>(null);
  const touch = useTouch();
  const busy = p.state === 'working' || p.state === 'rework';
  const phase = useMemo(() => (p.id.charCodeAt(0) + p.id.charCodeAt(p.id.length - 1)) % 7, [p.id]);
  useLayoutEffect(() => { if (g.current) { g.current.position.set(p.x, 0, p.z); g.current.rotation.y = p.face; } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  useFrame(({ clock }, dt) => {
    const o = g.current;
    if (!o) return;
    const dx = p.x - o.position.x, dz = p.z - o.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.01) {
      // walk to the new place, facing the way of travel
      o.position.x = damp(o.position.x, p.x, 1.6, dt);
      o.position.z = damp(o.position.z, p.z, 1.6, dt);
      o.rotation.y = dist > 0.6 ? Math.atan2(dx, dz) : p.face;
      o.position.y = dist > 0.6 ? Math.abs(Math.sin(clock.elapsedTime * 9 + phase)) * 0.05 : 0;
      touch(o);
    } else if (o.rotation.y !== p.face || o.position.y !== 0) { o.rotation.y = p.face; o.position.y = 0; touch(o); }
    if (arms.current) arms.current.rotation.x = busy && dist < 0.6 ? -1.05 + Math.sin(clock.elapsedTime * 3 + phase) * 0.22 : 0;
  });
  const helmet = p.lead ? M.helmetLead : (p.dept ?? '').toUpperCase() === 'QUALITY' ? M.helmetQc : M.helmet;
  return (
    <group ref={g} name={`person:${p.id}`}
      onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick({ kind: 'person', id: p.id }); }}
      onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = 'pointer'; }} onPointerOut={() => { document.body.style.cursor = ''; }}>
      <B s={[0.13, 0.85, 0.16]} p={[-0.09, 0.425, 0]} m={M.pants} shadow />
      <B s={[0.13, 0.85, 0.16]} p={[0.09, 0.425, 0]} m={M.pants} />
      <B s={[0.38, 0.6, 0.22]} p={[0, 1.15, 0]} m={vest(p.dept)} shadow />
      <B s={[0.39, 0.05, 0.23]} p={[0, 1.08, 0]} m={M.steelLight} />
      <group ref={arms} position={[0, 1.42, 0]}>
        {/* the arms of someone at work move all the time */}
        <Live>
          <B s={[0.1, 0.55, 0.1]} p={[-0.25, -0.27, 0]} m={vest(p.dept)} />
          <B s={[0.1, 0.55, 0.1]} p={[0.25, -0.27, 0]} m={vest(p.dept)} />
        </Live>
      </group>
      <S d={0.24} p={[0, 1.6, 0]} m={M.skin} />
      <Dome d={0.3} p={[0, 1.63, 0]} m={helmet} />
      <C d={0.34} h={0.02} p={[0, 1.64, 0.02]} m={helmet} />
      {p.state === 'waiting' && <S d={0.12} p={[0, 2.0, 0]} m={glow('#f59e0b', 1.4)} />}
      {p.state === 'rework' && <S d={0.12} p={[0, 2.0, 0]} m={glow('#e11d48', 1.4)} />}
      {selected && <Ring r={0.55} />}
      {tablet && <HeldTablet t={tablet} onPick={onPick} labels={labels} />}
      {labels && (
        <Tag position={[0, 2.15, 0]} near={selected ? 500 : 16} z={22}>
          <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="whitespace-nowrap rounded bg-slate-900/85 px-1.5 py-0.5 text-[10px] text-white shadow">{(lang === 'ar' && p.nameAr) || p.name}</div>
        </Tag>
      )}
    </group>
  );
}

// ─────────────────────────────────────────────────────────── team tablets

const TABLET = '#38bdf8';
const tabletPointer = {
  onPointerOver: (e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); document.body.style.cursor = 'pointer'; },
  onPointerOut: () => { document.body.style.cursor = ''; },
};

/** The tablet in a person's hands, its screen lit, with a chip that names the team above it. */
function HeldTablet({ t, onPick, labels }: { t: CarriedTablet; onPick: Pick; labels: boolean }) {
  return (
    <group onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick({ kind: 'team', id: t.id }); }} {...tabletPointer}>
      <group position={[0.16, 1.12, 0.2]} rotation={[-0.75, 0, 0]}>
        <B s={[0.28, 0.2, 0.025]} p={[0, 0, 0]} m={M.dark} />
        <B s={[0.25, 0.17, 0.006]} p={[0, 0, 0.015]} m={glow(TABLET, t.selected ? 1.6 : 0.9)} />
      </group>
      {/* a beacon over the carrier, so the tablet is found from afar */}
      <B s={[0.16, 0.22, 0.02]} p={[0, 2.5, 0]} m={glow(TABLET, 1.2)} />
      {t.selected && <Ring r={0.75} />}
      {labels && (
        <Tag position={[0, 2.82, 0]} near={t.selected ? 600 : 70} z={24}>
          <div dir="ltr" className="whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold text-white shadow" style={{ background: '#0284c7e6' }}>▣ {t.code}</div>
        </Tag>
      )}
    </group>
  );
}

/** A team tablet nobody carries: on its charging dock in the team's area. */
export function TabletDock({ id, code, x, z, selected, onPick, labels }: { id: string; code: string; x: number; z: number; selected: boolean; onPick: Pick; labels: boolean }) {
  return (
    <group position={[x, 0, z]} onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick({ kind: 'team', id }); }} {...tabletPointer}>
      <B s={[0.5, 0.04, 0.4]} p={[0, 0.02, 0]} m={M.steelDark} />
      <B s={[0.1, 0.9, 0.1]} p={[0, 0.47, 0]} m={M.steel} />
      <B s={[0.42, 0.08, 0.3]} p={[0, 0.94, 0]} m={M.steelDark} />
      <group position={[0, 1.02, 0]} rotation={[-0.35, 0, 0]}>
        <B s={[0.3, 0.21, 0.025]} p={[0, 0.08, 0]} m={M.dark} />
        <B s={[0.27, 0.18, 0.006]} p={[0, 0.08, 0.015]} m={glow(TABLET, 0.35)} />
      </group>
      <S d={0.07} p={[0.16, 0.99, 0.12]} m={glow('#10b981', 1.4)} />
      {selected && <Ring r={0.7} />}
      {labels && (
        <Tag position={[0, 1.6, 0]} near={selected ? 600 : 40} z={14}>
          <div dir="ltr" className="whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold text-white shadow" style={{ background: '#475569e6' }}>▣ {code}</div>
        </Tag>
      )}
    </group>
  );
}

// ─────────────────────────────────────────────────────────── free positions to move a unit to

/** While a unit is being moved on the screen: every free position lights up and takes a click. */
export function MovePads({ slots, onPick }: { slots: Array<TwinSlot & { area: string }>; onPick: (area: string, slot: string) => void }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 0.55, depthWrite: false }), []);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const o = new THREE.Object3D();
    slots.forEach((s, i) => { o.position.set(s.x, 0.05, s.z); o.rotation.set(0, s.facing, 0); o.scale.set(0.9, 0.06, 1.7); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [slots]);
  useFrame(({ clock }) => { mat.opacity = 0.4 + 0.25 * Math.sin(clock.elapsedTime * 4); });
  if (!slots.length) return null;
  return (
    <instancedMesh key={slots.length} ref={ref} args={[BOX, mat, slots.length]}
      onClick={(e) => { e.stopPropagation(); const s = e.instanceId != null ? slots[e.instanceId] : null; if (s) onPick(s.area, s.id); }}
      onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = 'copy'; }} onPointerOut={() => { document.body.style.cursor = ''; }} />
  );
}
