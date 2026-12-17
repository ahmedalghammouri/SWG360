'use client';

/**
 * The plant in 3D (React Three Fiber): bays and zones laid out in metres from
 * the area master data, building shell and crane runways, every unit in work
 * standing in its position coloured by status, crews at the units, station
 * terminals and machines with their live state. Click anything to select it.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, type ThreeEvent } from '@react-three/fiber';
import { CameraControls, Html } from '@react-three/drei';
import * as THREE from 'three';

import {
  HOLD_COLOR, MACHINE_COLOR, STATION_COLOR, unitColor,
  type TwinArea, type TwinMachine, type TwinPick, type TwinRect, type TwinState, type TwinStation, type TwinUnit,
} from './types';

export type TwinView = { key: number; mode: 'plant' | 'area' | 'unit'; area?: string; unit?: string };

interface Props {
  data: TwinState;
  dark: boolean;
  lang: 'en' | 'ar';
  picked: TwinPick | null;
  onPick: (p: TwinPick | null) => void;
  view: TwinView;
  labels: boolean;
}

const AMBER = '#F5B800';
const ZONE: Record<string, string> = {
  STORES: '#64748b', MECHANICAL: '#0ea5e9', ELECTRICAL: '#22c55e', FINAL_ASSEMBLY: '#0B5134', BUSBAR: '#b45309', PLATING: '#a855f7',
  HV_TEST: '#e11d48', FAT: '#6366f1', DISPATCH: '#0891b2', OFFICE: '#94a3b8',
};

export default function PlantScene(props: Props) {
  const { data, dark } = props;
  const B = data.scene.building;
  return (
    <Canvas shadows dpr={[1, 2]} camera={{ fov: 42, near: 0.5, far: 1200, position: [0, 120, 130] }} onPointerMissed={() => props.onPick(null)}>
      <color attach="background" args={[dark ? '#0b1220' : '#e8edf2']} />
      <fog attach="fog" args={[dark ? '#0b1220' : '#e8edf2', 220, 520]} />
      <hemisphereLight args={[dark ? '#b6c6dc' : '#ffffff', dark ? '#334155' : '#94a3b8', dark ? 1.1 : 0.95]} />
      <directionalLight position={[-60, 120, 70]} intensity={dark ? 1.6 : 1.6} castShadow
        shadow-mapSize={[2048, 2048]} shadow-camera-left={-80} shadow-camera-right={80} shadow-camera-top={80} shadow-camera-bottom={-80} shadow-camera-far={300} />
      <Rig {...props} />
      <group position={[-B.w / 2, 0, -B.d / 2]}>
        <Ground w={B.w} d={B.d} dark={dark} />
        <Shell areas={data.areas} dark={dark} />
        {data.areas.map((a) => <Zone key={a.code} area={a} dark={dark} selected={props.picked?.kind === 'area' && props.picked.code === a.code} onPick={props.onPick} lang={props.lang} labels={props.labels} />)}
        <Cranes areas={data.areas} machines={data.machines} />
        {data.stations.map((s) => s.pos && <Terminal key={s.id} st={s} selected={props.picked?.kind === 'station' && props.picked.id === s.id} onPick={props.onPick} labels={props.labels && props.view.mode !== 'plant'} />)}
        {data.machines.filter((m) => m.type !== 'CRANE' && m.pos).map((m) => <MachineBox key={m.id} m={m} selected={props.picked?.kind === 'machine' && props.picked.id === m.id} onPick={props.onPick} />)}
        {data.units.map((u) => u.slot && <Unit key={u.id} u={u} selected={props.picked?.kind === 'unit' && props.picked.id === u.id} onPick={props.onPick} labels={props.labels} />)}
      </group>
    </Canvas>
  );
}

/* ── camera: plant overview, one area, or one unit ─────────────────────────── */

function Rig({ data, view }: Props) {
  const ref = useRef<CameraControls>(null);
  const B = data.scene.building;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const w = (x: number, z: number): [number, number] => [x - B.w / 2, z - B.d / 2];
    if (view.mode === 'unit') {
      const u = data.units.find((x) => x.id === view.unit);
      if (u?.slot) {
        const [x, z] = w(u.slot.x, u.slot.z);
        const fx = Math.sin(u.slot.facing), fz = Math.cos(u.slot.facing);
        void c.setLookAt(x + fx * 7 + fz * 3, 4.5, z + fz * 7 - fx * 3, x, 1.2, z, true);
        return;
      }
    }
    if (view.mode === 'area' || view.mode === 'unit') {
      const a = data.areas.find((x) => x.code === (view.area ?? 'BAY-D'));
      if (a) {
        const r = a.rect;
        // aim at the units standing in the area (else its middle), seen from the aisle at three-quarter height
        const us = data.units.filter((u) => u.area === a.code && u.slot);
        const px = us.length ? us.reduce((t, u) => t + u.slot!.x, 0) / us.length : r.x + r.w / 2;
        const pz = us.length ? us.reduce((t, u) => t + u.slot!.z, 0) / us.length : r.z + r.d / 2;
        const [tx, tz] = w(Math.max(r.x + 6, Math.min(r.x + r.w - 6, px)), Math.max(r.z + 10, Math.min(r.z + r.d - 10, pz)));
        const far = Math.min(Math.max(r.w, 24), 40);
        const [mx] = w(r.x + r.w / 2, 0);
        void c.setLookAt(mx + far * 0.25, far * 0.85, tz + far * 1.3, tx, 0.5, tz + 3, true);
        return;
      }
    }
    void c.setLookAt(-B.w * 0.15, Math.max(B.w, B.d) * 0.95, B.d * 1.05, 0, 0, 0, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.key]);
  return <CameraControls ref={ref} makeDefault minDistance={3} maxDistance={400} maxPolarAngle={Math.PI / 2.08} dollySpeed={0.6} />;
}

/* ── ground, building shell, runways ───────────────────────────────────────── */

function Ground({ w, d, dark }: { w: number; d: number; dark: boolean }) {
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[w / 2, -0.02, d / 2]} receiveShadow>
        <planeGeometry args={[w + 120, d + 120]} />
        <meshStandardMaterial color={dark ? '#151c28' : '#cfd6dc'} roughness={1} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[w / 2, 0, d / 2]} receiveShadow>
        <planeGeometry args={[w + 2, d + 2]} />
        <meshStandardMaterial color={dark ? '#2f3a4b' : '#b9c0c7'} roughness={0.85} />
      </mesh>
    </group>
  );
}

function Shell({ areas, dark }: { areas: TwinArea[]; dark: boolean }) {
  // columns on every bay line of the main hall, every 7.5 m, plus the perimeter
  const hall = areas.filter((a) => a.rect.z === 0);
  const lines = [...new Set(hall.flatMap((a) => [a.rect.x, a.rect.x + a.rect.w]).map((x) => Math.round(x * 100) / 100))].sort((a, b) => a - b);
  const depth = Math.max(...hall.map((a) => a.rect.z + a.rect.d), 0);
  const cols: Array<[number, number]> = [];
  for (const x of lines) for (let z = 0; z <= depth + 0.01; z += 7.5) cols.push([x, Math.min(z, depth)]);
  const mesh = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const o = new THREE.Object3D();
    cols.forEach(([x, z], i) => { o.position.set(x, 5, z); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
    m.instanceMatrix.needsUpdate = true;
  });
  const steel = dark ? '#475569' : '#3f4b57';
  return (
    <group>
      <instancedMesh ref={mesh} args={[undefined, undefined, cols.length]} castShadow>
        <boxGeometry args={[0.45, 10, 0.45]} />
        <meshStandardMaterial color={steel} metalness={0.4} roughness={0.5} />
      </instancedMesh>
      {/* crane runway beams along each bay line */}
      {lines.map((x) => (
        <mesh key={`rw${x}`} position={[x, 8.4, depth / 2]} castShadow>
          <boxGeometry args={[0.35, 0.5, depth]} />
          <meshStandardMaterial color={steel} metalness={0.4} roughness={0.5} />
        </mesh>
      ))}
    </group>
  );
}

/* ── zones (bays and areas) ────────────────────────────────────────────────── */

function Zone({ area, dark, selected, onPick, lang, labels }: { area: TwinArea; dark: boolean; selected: boolean; onPick: Props['onPick']; lang: 'en' | 'ar'; labels: boolean }) {
  const r = area.rect;
  const tint = ZONE[area.type] ?? '#64748b';
  const [hover, setHover] = useState(false);
  const edge = area.restricted ? '#e11d48' : AMBER;
  const two = area.slots.length && area.slots.some((s) => s.id.startsWith('B'));
  const click = (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick({ kind: 'area', code: area.code }); };
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[r.x + r.w / 2, 0.012, r.z + r.d / 2]} receiveShadow onClick={click}
        onPointerOver={(e) => { e.stopPropagation(); setHover(true); }} onPointerOut={() => setHover(false)}>
        <planeGeometry args={[r.w - 0.3, r.d - 0.3]} />
        <meshStandardMaterial color={tint} transparent opacity={selected ? 0.45 : hover ? 0.32 : dark ? 0.26 : 0.16} roughness={0.9} />
      </mesh>
      <Outline r={r} color={edge} width={0.22} />
      {two ? (
        <>
          <Line x={r.x + 6.4} z0={r.z + 6} z1={r.z + r.d - 6} color={AMBER} />
          <Line x={r.x + r.w - 6.4} z0={r.z + 6} z1={r.z + r.d - 6} color={AMBER} />
        </>
      ) : null}
      {area.restricted && <Fence r={r} />}
      <Slots area={area} dark={dark} />
      {labels && (
        <Html position={[r.x + r.w / 2, r.d > 40 ? 11 : 6, r.z + Math.min(r.d / 2, 10)]} center zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
          <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="whitespace-nowrap rounded-md border border-white/20 bg-slate-900/80 px-2 py-1 text-[11px] leading-tight text-white shadow-lg backdrop-blur-sm">
            <div className="font-semibold">{(lang === 'ar' && area.nameAr) || area.name}</div>
            <div className="opacity-75" dir="ltr">
              {area.areaM2 ? `${area.areaM2.toLocaleString()} m²` : ''}{area.craneT ? ` · ${area.craneT} t` : ''}{area.units ? ` · ${area.units} ▣` : ''}
              {area.attention ? <span className="ml-1 rounded bg-rose-600 px-1 font-semibold">{area.attention} !</span> : null}
            </div>
          </div>
        </Html>
      )}
    </group>
  );
}

function Outline({ r, color, width }: { r: TwinRect; color: string; width: number }) {
  const y = 0.03;
  const bars: Array<[number, number, number, number]> = [
    [r.x + r.w / 2, r.z + width / 2, r.w, width], [r.x + r.w / 2, r.z + r.d - width / 2, r.w, width],
    [r.x + width / 2, r.z + r.d / 2, width, r.d], [r.x + r.w - width / 2, r.z + r.d / 2, width, r.d],
  ];
  return (
    <group>
      {bars.map(([x, z, w, d], i) => (
        <mesh key={i} rotation-x={-Math.PI / 2} position={[x, y, z]}>
          <planeGeometry args={[w, d]} />
          <meshBasicMaterial color={color} />
        </mesh>
      ))}
    </group>
  );
}

function Line({ x, z0, z1, color }: { x: number; z0: number; z1: number; color: string }) {
  return (
    <mesh rotation-x={-Math.PI / 2} position={[x, 0.025, (z0 + z1) / 2]}>
      <planeGeometry args={[0.12, z1 - z0]} />
      <meshBasicMaterial color={color} />
    </mesh>
  );
}

function Fence({ r }: { r: TwinRect }) {
  const h = 2.2;
  const walls: Array<[number, number, number, number]> = [
    [r.x + r.w / 2, r.z, r.w, 0.05], [r.x + r.w / 2, r.z + r.d, r.w, 0.05], [r.x, r.z + r.d / 2, 0.05, r.d], [r.x + r.w, r.z + r.d / 2, 0.05, r.d],
  ];
  return (
    <group>
      {walls.map(([x, z, w, d], i) => (
        <mesh key={i} position={[x, h / 2, z]}>
          <boxGeometry args={[w, h, d]} />
          <meshStandardMaterial color="#e11d48" transparent opacity={0.18} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  );
}

/** Empty unit positions painted on the floor. */
function Slots({ area, dark }: { area: TwinArea; dark: boolean }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const o = new THREE.Object3D();
    area.slots.forEach((s, i) => { o.position.set(s.x, 0.02, s.z); o.rotation.set(-Math.PI / 2, 0, s.facing); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
    m.instanceMatrix.needsUpdate = true;
  }, [area.slots]);
  if (!area.slots.length) return null;
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, area.slots.length]}>
      <planeGeometry args={[0.86, 1.66]} />
      <meshBasicMaterial color={dark ? '#334155' : '#e2e8f0'} transparent opacity={dark ? 0.7 : 0.85} />
    </instancedMesh>
  );
}

/* ── cranes ────────────────────────────────────────────────────────────────── */

function Cranes({ areas, machines }: { areas: TwinArea[]; machines: TwinMachine[] }) {
  const out = areas.filter((a) => a.craneT && a.rect.z === 0).map((a) => {
    const m = machines.find((x) => x.type === 'CRANE' && x.area === a.code);
    return { a, m };
  });
  return <>{out.map(({ a, m }) => <Crane key={a.code} r={a.rect} m={m ?? null} />)}</>;
}

function Crane({ r, m }: { r: TwinRect; m: TwinMachine | null }) {
  const z = m?.pos?.z ?? r.z + r.d * 0.35;
  const cx = r.x + r.w / 2;
  const light = m ? MACHINE_COLOR[m.status] ?? '#94a3b8' : null;
  return (
    <group position={[0, 0, z]}>
      <mesh position={[cx, 8.95, 0]} castShadow>
        <boxGeometry args={[r.w - 0.2, 0.75, 0.5]} />
        <meshStandardMaterial color={AMBER} metalness={0.3} roughness={0.45} />
      </mesh>
      <mesh position={[cx, 8.95, 1.1]} castShadow>
        <boxGeometry args={[r.w - 0.2, 0.75, 0.5]} />
        <meshStandardMaterial color={AMBER} metalness={0.3} roughness={0.45} />
      </mesh>
      <mesh position={[cx + r.w * 0.12, 9.45, 0.55]} castShadow>
        <boxGeometry args={[1.4, 0.7, 1.6]} />
        <meshStandardMaterial color="#334155" metalness={0.4} roughness={0.5} />
      </mesh>
      <mesh position={[cx + r.w * 0.12, 6.6, 0.55]}>
        <cylinderGeometry args={[0.025, 0.025, 4.6]} />
        <meshStandardMaterial color="#1f2937" />
      </mesh>
      <mesh position={[cx + r.w * 0.12, 4.25, 0.55]}>
        <boxGeometry args={[0.35, 0.35, 0.35]} />
        <meshStandardMaterial color={AMBER} />
      </mesh>
      {light && (
        <mesh position={[cx + r.w * 0.12, 9.95, 0.55]}>
          <sphereGeometry args={[0.22, 16, 16]} />
          <meshStandardMaterial color={light} emissive={light} emissiveIntensity={1.4} />
        </mesh>
      )}
    </group>
  );
}

/* ── station terminals and machines ────────────────────────────────────────── */

function Pulse({ color, y, size = 0.28 }: { color: string; y: number; size?: number }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const m = ref.current;
    if (!m) return;
    const k = 0.5 + 0.5 * Math.sin(clock.elapsedTime * 5);
    (m.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.6 + k * 2.2;
    m.scale.setScalar(0.85 + k * 0.35);
  });
  return (
    <mesh ref={ref} position={[0, y, 0]}>
      <sphereGeometry args={[size, 20, 20]} />
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.5} />
    </mesh>
  );
}

function Terminal({ st, selected, onPick, labels }: { st: TwinStation; selected: boolean; onPick: Props['onPick']; labels: boolean }) {
  const c = STATION_COLOR[st.state];
  const alarm = st.state === 'andon' || st.state === 'down' || st.state === 'blocked';
  return (
    <group position={[st.pos!.x, 0, st.pos!.z]} onClick={(e) => { e.stopPropagation(); onPick({ kind: 'station', id: st.id }); }}>
      <mesh position={[0, 0.65, 0]} castShadow>
        <boxGeometry args={[0.18, 1.3, 0.18]} />
        <meshStandardMaterial color="#475569" />
      </mesh>
      <mesh position={[0, 1.42, 0.05]} rotation-x={-0.35} castShadow>
        <boxGeometry args={[0.62, 0.42, 0.06]} />
        <meshStandardMaterial color="#0f172a" emissive={c} emissiveIntensity={0.35} />
      </mesh>
      {alarm ? <Pulse color={c} y={2.1} /> : (
        <mesh position={[0, 1.85, 0]}>
          <sphereGeometry args={[0.13, 16, 16]} />
          <meshStandardMaterial color={c} emissive={c} emissiveIntensity={1.2} />
        </mesh>
      )}
      {selected && <Ring r={0.9} />}
      {labels && (
        <Html position={[0, 2.5, 0]} center zIndexRange={[15, 0]} style={{ pointerEvents: 'none' }}>
          <div dir="ltr" className="whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white shadow" style={{ background: `${c}e6` }}>{st.code}</div>
        </Html>
      )}
    </group>
  );
}

const MACHINE_SIZE: Record<string, [number, number, number]> = {
  CNC_PUNCH_CUT: [3.2, 2.0, 2.0], CNC_BEND: [3.0, 1.8, 1.6], MANUAL_CUT: [2.4, 1.3, 0.9], MANUAL_PUNCH: [1.2, 1.5, 1.0], GRINDER: [1.4, 1.2, 1.0],
  MILLING: [1.8, 1.7, 1.4], PLATING_LINE: [7.5, 1.4, 1.4], HARNESS: [4.0, 1.9, 0.4], WIRE_CUT: [1.6, 1.3, 1.0],
};

function MachineBox({ m, selected, onPick }: { m: TwinMachine; selected: boolean; onPick: Props['onPick'] }) {
  const [w, h, d] = MACHINE_SIZE[m.type] ?? [2, 1.5, 1.5];
  const c = MACHINE_COLOR[m.status] ?? '#94a3b8';
  return (
    <group position={[m.pos!.x, 0, m.pos!.z]} onClick={(e) => { e.stopPropagation(); onPick({ kind: 'machine', id: m.id }); }}>
      <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, h, d]} />
        <meshStandardMaterial color="#2f4b66" metalness={0.35} roughness={0.55} />
      </mesh>
      <mesh position={[0, h + 0.04, 0]}>
        <boxGeometry args={[w * 0.6, 0.08, d * 0.3]} />
        <meshStandardMaterial color="#cbd5e1" />
      </mesh>
      {m.status === 'DOWN' ? <Pulse color={c} y={h + 0.5} /> : (
        <mesh position={[w / 2 - 0.15, h + 0.25, 0]}>
          <cylinderGeometry args={[0.09, 0.09, 0.4]} />
          <meshStandardMaterial color={c} emissive={c} emissiveIntensity={1.2} />
        </mesh>
      )}
      {selected && <Ring r={Math.max(w, d) * 0.75} />}
    </group>
  );
}

/* ── units (switchgear sections) and crews ─────────────────────────────────── */

function Ring({ r }: { r: number }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => { if (ref.current) ref.current.rotation.z = clock.elapsedTime * 0.8; });
  return (
    <mesh ref={ref} rotation-x={-Math.PI / 2} position={[0, 0.04, 0]}>
      <ringGeometry args={[r, r + 0.12, 48, 1, 0, Math.PI * 1.7]} />
      <meshBasicMaterial color={AMBER} side={THREE.DoubleSide} />
    </mesh>
  );
}

const BODY = new THREE.MeshStandardMaterial({ color: '#d7dbde', metalness: 0.25, roughness: 0.55 });
const DOOR = new THREE.MeshStandardMaterial({ color: '#e6e9eb', metalness: 0.2, roughness: 0.5 });
const DARK = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.2, roughness: 0.4 });
const PLINTH = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.7 });

function Unit({ u, selected, onPick, labels }: { u: TwinUnit; selected: boolean; onPick: Props['onPick']; labels: boolean }) {
  const s = u.slot!;
  const c = unitColor(u);
  const held = u.holds.length > 0;
  const [hover, setHover] = useState(false);
  const status = useMemo(() => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.9 }), [c]);
  useEffect(() => () => status.dispose(), [status]);
  const people = Math.min(4, u.crew?.people.length ?? 0);
  return (
    <group position={[s.x, 0, s.z]} rotation-y={s.facing}
      onClick={(e) => { e.stopPropagation(); onPick({ kind: 'unit', id: u.id }); }}
      onPointerOver={(e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = 'pointer'; }}
      onPointerOut={() => { setHover(false); document.body.style.cursor = ''; }}>
      <group scale={hover ? 1.03 : 1}>
        <mesh position={[0, 0.05, 0]} material={PLINTH} castShadow><boxGeometry args={[0.8, 0.1, 1.6]} /></mesh>
        <mesh position={[0, 1.2, 0]} material={BODY} castShadow receiveShadow><boxGeometry args={[0.8, 2.2, 1.6]} /></mesh>
        {/* front: circuit-breaker door, LV compartment, relay screen, mimic strip */}
        <mesh position={[0, 0.82, 0.81]} material={DOOR}><boxGeometry args={[0.72, 1.25, 0.03]} /></mesh>
        <mesh position={[0, 1.92, 0.81]} material={DOOR}><boxGeometry args={[0.72, 0.62, 0.03]} /></mesh>
        <mesh position={[-0.12, 1.98, 0.83]} material={DARK}><boxGeometry args={[0.24, 0.16, 0.01]} /></mesh>
        <mesh position={[0, 1.02, 0.83]} material={status}><boxGeometry args={[0.5, 0.05, 0.01]} /></mesh>
        <mesh position={[0.28, 0.82, 0.84]} material={DARK}><boxGeometry args={[0.03, 0.22, 0.02]} /></mesh>
        {/* status bar on the roof */}
        <mesh position={[0, 2.33, 0]} material={status}><boxGeometry args={[0.8, 0.06, 1.6]} /></mesh>
      </group>
      {held && <Pulse color={HOLD_COLOR} y={3.0} size={0.22} />}
      {selected && <Ring r={1.25} />}
      {Array.from({ length: people }, (_, i) => <Person key={i} x={(i - (people - 1) / 2) * 0.55} z={1.45} />)}
      {labels && (
        <Html position={[0, (held ? 3.55 : 2.85) + (Number(s.id.slice(1)) % 2 ? 0 : 0.5), 0]} center zIndexRange={[30, 0]} style={{ pointerEvents: 'none' }}>
          <div dir="ltr" className="whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white shadow-md" style={{ background: `${c}f0` }}>
            {u.serial}{u.crew ? ` · ${u.crew.people.length}👷` : ''}
          </div>
        </Html>
      )}
    </group>
  );
}

const VEST = new THREE.MeshStandardMaterial({ color: '#d9f99d', emissive: '#a3e635', emissiveIntensity: 0.15, roughness: 0.6 });
const PANTS = new THREE.MeshStandardMaterial({ color: '#1e3a5f', roughness: 0.8 });
const SKIN = new THREE.MeshStandardMaterial({ color: '#c08a5b', roughness: 0.8 });
const HELMET = new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.4 });

function Person({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 0.45, 0]} material={PANTS} castShadow><boxGeometry args={[0.3, 0.9, 0.2]} /></mesh>
      <mesh position={[0, 1.22, 0]} material={VEST} castShadow><boxGeometry args={[0.4, 0.65, 0.24]} /></mesh>
      <mesh position={[0, 1.68, 0]} material={SKIN}><sphereGeometry args={[0.13, 16, 16]} /></mesh>
      <mesh position={[0, 1.76, 0]} material={HELMET}><sphereGeometry args={[0.15, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
    </group>
  );
}
