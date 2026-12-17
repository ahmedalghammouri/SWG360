'use client';

/**
 * The plant in 3D (React Three Fiber). Everything drawn is a record of the
 * MES: the areas on the plant layout, every unit where it stands and as what
 * it is at that point of its route, crews at the units and machines they are
 * booked on, machines with the work on them and waiting for them, cranes,
 * terminals, cameras and restricted zones. The same scene shows the live
 * state and any moment of a replayed day, from above or walked through at
 * eye height.
 */
import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { CameraControls, Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';

import type { TwinPick, TwinSlot, TwinState } from './types';
import type { Frame } from './frame';
import { Columns, Ground, Positions, Roof, Underlay, Walls } from './scene/building';
import { Fittings, Zone, ZoneMark } from './scene/areas';
import { Cam, Crane, Machine, Terminal } from './scene/machines';
import { MovePads, Person, Unit } from './scene/units';
import { bay } from './scene/kit';

export type TwinView =
  | { key: number; mode: 'plant' | 'top' }
  | { key: number; mode: 'area'; area: string }
  | { key: number; mode: 'unit'; unit: string }
  | { key: number; mode: 'point'; x: number; z: number; dist?: number };

export interface Layers { labels: boolean; people: boolean; cameras: boolean; positions: boolean; underlay: boolean; fittings: boolean; shell: boolean; tint: boolean }
export const DEFAULT_LAYERS: Layers = { labels: true, people: true, cameras: false, positions: true, underlay: true, fittings: true, shell: true, tint: true };

/** Where the camera is on the plan, for the small map. */
export interface CamProbe { x: number; z: number; yaw: number; walk: boolean }

export interface SceneProps {
  data: TwinState;
  frame: Frame;
  slots: Record<string, TwinSlot[]> | null;
  underlay: number[][];
  dark: boolean;
  lang: 'en' | 'ar';
  picked: TwinPick | null;
  onPick: (p: TwinPick | null) => void;
  view: TwinView;
  layers: Layers;
  walk: boolean;
  /** keys held down in walk mode, from the keyboard and the on-screen pad */
  keys: React.MutableRefObject<Set<string>>;
  probe: React.MutableRefObject<CamProbe>;
  /** unit being moved on the screen: free positions take a click */
  moving: string | null;
  onMove: (area: string, slot: string) => void;
  /** the user took the camera in hand */
  onControl?: () => void;
  /** room the page keeps free around the picture for its buttons and panels */
  insets?: Insets;
}

export default function PlantScene(props: SceneProps) {
  const { data, frame, dark, layers, lang, picked, onPick } = props;
  const B = data.scene.building;
  const allSlots = useMemo(() => Object.values(props.slots ?? {}).flat(), [props.slots]);
  const free = useMemo(() => {
    if (!props.moving || !props.slots) return [];
    const taken = new Set(frame.units.map((u) => `${u.area}:${u.slot}`));
    return Object.entries(props.slots).flatMap(([area, list]) => list.filter((s) => !taken.has(`${area}:${s.id}`)).map((s) => ({ ...s, area })));
  }, [props.moving, props.slots, frame.units]);
  // In a replay the area tags count what stood in the area at that moment; what needs attention is of now, so it is left off.
  const zones = useMemo(() => {
    if (frame.live) return data.areas;
    const count = <T,>(list: T[], inArea: (x: T) => boolean) => list.reduce((n, x) => n + (inArea(x) ? 1 : 0), 0);
    return data.areas.map((a) => {
      const r = a.rect;
      return {
        ...a,
        units: count(frame.units, (u) => u.area === a.code),
        people: count(frame.people, (p) => p.x >= r.x && p.x <= r.x + r.w && p.z >= r.z && p.z <= r.z + r.d),
        energised: !!frame.energised[a.code], attention: 0, held: count(frame.units, (u) => u.area === a.code && u.held),
      };
    });
  }, [data.areas, frame]);
  const bg = dark ? '#0b1220' : '#e8edf2';
  const is = (kind: TwinPick['kind'], id: string) => picked?.kind === kind && (picked.kind === 'area' ? picked.code === id : (picked as { id: string }).id === id);
  const areaLabels = layers.labels && !props.walk;
  return (
    <Canvas shadows dpr={[1, 1.75]} camera={{ fov: 42, near: 0.5, far: 1600, position: [0, 120, 130] }} onPointerMissed={() => onPick(null)}
      onCreated={({ gl }) => { if (process.env.NODE_ENV !== 'production') (window as unknown as { __twinGl?: THREE.WebGLRenderer }).__twinGl = gl; }}>
      <color attach="background" args={[bg]} />
      <fog attach="fog" args={[bg, 260, 640]} />
      <hemisphereLight args={[dark ? '#b6c6dc' : '#ffffff', dark ? '#334155' : '#94a3b8', dark ? 0.95 : 0.85]} />
      <directionalLight position={[-70, 130, 80]} intensity={dark ? 1.45 : 1.55} castShadow shadow-bias={-0.0004}
        shadow-mapSize={[2048, 2048]} shadow-camera-left={-95} shadow-camera-right={95} shadow-camera-top={95} shadow-camera-bottom={-95} shadow-camera-far={420} />
      {/* soft light boxes for the reflections on metal; nothing is downloaded */}
      <Environment resolution={64} frames={1} environmentIntensity={dark ? 0.3 : 0.4}>
        <Lightformer form="rect" intensity={2.2} position={[0, 12, 0]} rotation-x={Math.PI / 2} scale={[40, 40, 1]} color="#ffffff" />
        <Lightformer form="rect" intensity={1.2} position={[-20, 4, 0]} rotation-y={Math.PI / 2} scale={[40, 8, 1]} color="#dbeafe" />
        <Lightformer form="rect" intensity={1.2} position={[20, 4, 0]} rotation-y={-Math.PI / 2} scale={[40, 8, 1]} color="#fef3c7" />
        <Lightformer form="rect" intensity={0.8} position={[0, 4, -20]} scale={[40, 8, 1]} color="#ffffff" />
      </Environment>
      <Rig {...props} />
      <ShadowPacer />
      <group position={[-B.w / 2, 0, -B.d / 2]}>
        <Ground b={B} dark={dark} />
        {layers.shell && <Walls b={B} dark={dark} />}
        {layers.shell && <Roof b={B} dark={dark} />}
        <Columns areas={data.areas} h={B.h} />
        {layers.underlay && <Underlay lines={props.underlay} dark={dark} />}
        {layers.positions && <Positions slots={allSlots} dark={dark} />}
        {zones.map((a) => <Zone key={a.code} area={a} dark={dark} selected={is('area', a.code)} onPick={onPick} lang={lang} labels={areaLabels} tint={layers.tint} signs={layers.fittings} h={B.h} />)}
        {layers.fittings && data.areas.map((a) => <Fittings key={a.code} area={a} b={B} dark={dark} energised={!!frame.energised[a.code]} lang={lang} />)}
        {data.zones.map((z) => { const a = data.areas.find((x) => x.code === z.area); return a ? <ZoneMark key={z.id} zone={z} area={a} /> : null; })}
        {data.areas.filter((a) => a.craneT).map((a) => {
          const m = data.machines.find((x) => x.type === 'CRANE' && x.area === a.code) ?? null;
          return <Crane key={a.code} area={a} machine={m} status={m ? frame.machine[m.id] ?? m.status : null} h={B.h} selected={!!m && is('machine', m.id)} onPick={onPick} />;
        })}
        {data.stations.map((s) => <Terminal key={s.id} st={s} state={frame.live ? frame.station[s.id] ?? s.state : 'idle'} selected={is('station', s.id)} onPick={onPick} labels={layers.labels} />)}
        {data.machines.filter((m) => m.type !== 'CRANE').map((m) => (
          <Machine key={m.id} m={frame.live ? m : { ...m, job: null, queue: [], downtime: null }} status={frame.machine[m.id] ?? m.status} selected={is('machine', m.id)} onPick={onPick} labels={layers.labels} lang={lang} />
        ))}
        {data.cameras.map((c) => <Cam key={c.id} cam={c} h={B.h} selected={is('camera', c.id)} cone={layers.cameras} onPick={onPick} />)}
        {frame.units.map((u) => <Unit key={u.id} u={u} selected={is('unit', u.id)} onPick={onPick} labels={layers.labels} dim={props.walk} />)}
        {layers.people && frame.people.map((p) => <Person key={p.id} p={p} selected={is('person', p.id)} onPick={onPick} labels={layers.labels} lang={lang} />)}
        {props.moving && <MovePads slots={free} onPick={props.onMove} />}
      </group>
    </Canvas>
  );
}

/** The plant is mostly still, so its shadows are redrawn a few times a second instead of on every frame. */
function ShadowPacer() {
  const gl = useThree((s) => s.gl);
  const n = useRef(0);
  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    return () => { gl.shadowMap.autoUpdate = true; };
  }, [gl]);
  useFrame(() => { n.current = (n.current + 1) % 8; if (n.current === 0) gl.shadowMap.needsUpdate = true; });
  return null;
}

/* ── the camera: views of the plant, an area, a unit or a point; walking at eye height ── */

const EYE = 1.7;
const UP = new THREE.Vector3(0, 1, 0);

/** Room the page keeps free around the picture for its own buttons and panels, in pixels. */
export interface Insets { top: number; bottom: number; left: number; right: number }
export const DEFAULT_INSETS: Insets = { top: 64, bottom: 108, left: 20, right: 20 };

/**
 * Where the camera stands, and the point on the floor it looks at, for a box on
 * the floor to fill the picture when seen from `dir` (unit vector towards the
 * camera). `pad` is the share of each half of the picture the box may reach:
 * across, up and down, which leaves room for the buttons and the small map.
 * With the direction fixed, each edge of the picture is a plane the box must
 * stay behind; the nearest camera is the one where opposite planes touch the
 * box together, so the box sits in the free middle of the picture.
 */
function fitBox(camera: THREE.PerspectiveCamera, dir: THREE.Vector3, c: [number, number], half: [number, number, number], pad: { left: number; right: number; top: number; bottom: number }) {
  const fwd = dir.clone().negate();
  const right = new THREE.Vector3().crossVectors(fwd, UP).normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
  const t = Math.tan((camera.fov * Math.PI) / 360);
  const al = t * camera.aspect * pad.left, ar = t * camera.aspect * pad.right, bt = t * pad.top, bb = t * pad.bottom;
  const p = new THREE.Vector3();
  let R = -Infinity, L = -Infinity, U = -Infinity, D = -Infinity;
  for (const sx of [-1, 1]) for (const sy of [0, 1]) for (const sz of [-1, 1]) {
    p.set(c[0] + sx * half[0], sy * half[1], c[1] + sz * half[2]);
    const x = p.dot(right), y = p.dot(up), z = p.dot(fwd);
    R = Math.max(R, x - ar * z); L = Math.max(L, -x - al * z);
    U = Math.max(U, y - bt * z); D = Math.max(D, -y - bb * z);
  }
  const depth = Math.min(-(R + L) / (al + ar), -(U + D) / (bt + bb));
  // across and up, the camera stands in the middle of what the two edges allow at that depth
  const cx = (R + ar * depth - L - al * depth) / 2, cy = (U + bt * depth - D - bb * depth) / 2;
  const pos = right.multiplyScalar(cx).addScaledVector(up, cy).addScaledVector(fwd, depth);
  // the camera turns around the point of the floor in the middle of the picture
  const reach = fwd.y < -0.05 ? Math.max(3, -pos.y / fwd.y) : 60;
  return { pos, target: pos.clone().addScaledVector(fwd, reach) };
}

function Rig({ data, frame, view, walk, keys, probe, picked, onControl, insets = DEFAULT_INSETS }: SceneProps) {
  const ref = useRef<CameraControls>(null);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const B = data.scene.building;
  const v = useMemo(() => new THREE.Vector3(), []);
  const dir = useMemo(() => new THREE.Vector3(), []);
  const world = (x: number, z: number): [number, number] => [x - B.w / 2, z - B.d / 2];

  // enter and leave walk mode: the same controls, turned into a first-person view
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ACTION = (c.constructor as unknown as { ACTION: Record<'NONE' | 'TRUCK' | 'DOLLY' | 'TOUCH_DOLLY_TRUCK' | 'TOUCH_TRUCK', never> }).ACTION;
    if (walk) {
      const code = picked?.kind === 'area' ? picked.code : view.mode === 'area' ? view.area : undefined;
      const a = data.areas.find((x) => x.code === code) ?? data.areas.find((x) => x.slotKind === 'two-rows') ?? data.areas[0];
      const f = bay(a.rect);
      // in the middle aisle, a few steps in from the foot of the bay, clear of the terminals and whoever stands at them
      const [sx, sz] = world(...f.at(Math.max(f.L / 2, f.L - 9), f.W / 2));
      const [lx, lz] = world(...f.at(0, f.W / 2));
      const n = Math.hypot(lx - sx, lz - sz) || 1;
      c.minDistance = 0.01; c.maxDistance = 0.01;
      c.minPolarAngle = Math.PI * 0.22; c.maxPolarAngle = Math.PI * 0.78;
      c.azimuthRotateSpeed = -0.35; c.polarRotateSpeed = -0.35;
      c.mouseButtons.right = ACTION.NONE; c.mouseButtons.middle = ACTION.NONE; c.mouseButtons.wheel = ACTION.NONE;
      c.touches.two = ACTION.NONE; c.touches.three = ACTION.NONE;
      void c.setLookAt(sx, EYE, sz, sx + ((lx - sx) / n) * 0.01, EYE, sz + ((lz - sz) / n) * 0.01, false);
    } else {
      c.minDistance = 3; c.maxDistance = 420;
      c.minPolarAngle = 0; c.maxPolarAngle = Math.PI / 2.08;
      c.azimuthRotateSpeed = 1; c.polarRotateSpeed = 1;
      c.mouseButtons.right = ACTION.TRUCK; c.mouseButtons.middle = ACTION.DOLLY; c.mouseButtons.wheel = ACTION.DOLLY;
      c.touches.two = ACTION.TOUCH_DOLLY_TRUCK; c.touches.three = ACTION.TOUCH_TRUCK;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walk]);

  // fly to the asked view
  useEffect(() => {
    const c = ref.current;
    if (!c || walk) return;
    const go = (px: number, py: number, pz: number, tx: number, ty: number, tz: number) => void c.setLookAt(px, py, pz, tx, ty, tz, true);
    if (view.mode === 'unit') {
      const u = frame.units.find((x) => x.id === view.unit);
      if (u) {
        const [x, z] = world(u.x, u.z);
        const fx = Math.sin(u.facing), fz = Math.cos(u.facing);
        return go(x + fx * 7 + fz * 3, 4.6, z + fz * 7 - fx * 3, x, 1.2, z);
      }
    }
    if (view.mode === 'point') {
      const [x, z] = world(view.x, view.z);
      const d = view.dist ?? 14;
      return go(x + d * 0.3, d * 0.95, z + d * 0.78, x, 1, z);
    }
    /** Look at a box on the floor from the south, turned `az` towards the east, `el` above the floor, from as near as it still fits. */
    // the box may reach as far as the page's own buttons and panels leave the picture free
    const share = (px: number, of: number) => Math.max(0.45, 1 - (2 * px) / Math.max(of, 1));
    const pad = { left: share(insets.left, size.width), right: share(insets.right, size.width), top: share(insets.top, size.height), bottom: share(insets.bottom, size.height) };
    const frameBox = (cx: number, cz: number, half: [number, number, number], az: number, el: number) => {
      const d3 = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
      const { pos, target } = fitBox(camera, d3, [cx, cz], half, pad);
      go(pos.x, pos.y, pos.z, target.x, 0, target.z);
    };
    const wide = camera.aspect > 1.45;
    if (view.mode === 'area') {
      const a = data.areas.find((x) => x.code === view.area);
      if (a) {
        const r = a.rect;
        const [cx, cz] = world(r.x + r.w / 2, r.z + r.d / 2);
        // from the south and from the side of the building the area is nearest to, so its own floor is in front
        const side = r.x + r.w / 2 < B.w / 2 ? -1 : 1;
        const long = r.d >= r.w * 1.6;
        // up to its sign and its label, which stand above the floor
        return frameBox(cx, cz, [r.w / 2 + 1, r.d > 40 ? 11.5 : 8, r.d / 2 + 1], side * (long ? (wide ? 0.95 : 0.5) : 0.32), long ? 0.62 : 0.72);
      }
    }
    if (view.mode === 'top') {
      // straight down with the north wall at the top; the walls count too, they lean outwards in the picture
      return frameBox(0, 0, [B.w / 2 + 1, B.h, B.d / 2 + 1], 0, Math.PI / 2 - 0.0004);
    }
    frameBox(0, 0, [B.w / 2 + 2, B.h + 2, B.d / 2 + 2], wide ? -0.62 : -0.5, wide ? 0.62 : 0.8);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.key, walk]);

  useFrame((_, dt) => {
    const c = ref.current;
    if (!c) return;
    if (walk) {
      const k = keys.current;
      const step = (k.has('shift') ? 9 : 3.4) * Math.min(dt, 0.1);
      if (k.has('w') || k.has('arrowup')) void c.forward(step, false);
      if (k.has('s') || k.has('arrowdown')) void c.forward(-step, false);
      if (k.has('a')) void c.truck(-step, 0, false);
      if (k.has('d')) void c.truck(step, 0, false);
      if (k.has('q') || k.has('arrowleft')) void c.rotate(1.4 * Math.min(dt, 0.1), 0, false);
      if (k.has('e') || k.has('arrowright')) void c.rotate(-1.4 * Math.min(dt, 0.1), 0, false);
      // stay inside the building, at eye height
      c.getTarget(v);
      const x = Math.max(-B.w / 2 + 0.6, Math.min(B.w / 2 - 0.6, v.x)), z = Math.max(-B.d / 2 + 0.6, Math.min(B.d / 2 - 0.6, v.z));
      if (x !== v.x || z !== v.z || Math.abs(v.y - EYE) > 0.001) void c.moveTo(x, EYE, z, false);
    }
    // a near plane that follows the distance keeps the floor markings clean from far away
    const near = walk ? 0.15 : Math.max(0.5, Math.min(6, camera.position.y * 0.03));
    if (Math.abs(camera.near - near) > near * 0.15) { camera.near = near; camera.updateProjectionMatrix(); }
    camera.getWorldDirection(dir);
    probe.current = { x: camera.position.x + B.w / 2, z: camera.position.z + B.d / 2, yaw: Math.atan2(dir.x, dir.z), walk };
  });

  return <CameraControls ref={ref} makeDefault minDistance={3} maxDistance={420} maxPolarAngle={Math.PI / 2.08} dollySpeed={0.6} onStart={onControl} />;
}
