'use client';

/**
 * Drawing the plant in few calls. Every part of the scene is one of a handful
 * of shapes (box, cylinder, ball) in one of the shared materials, scaled and
 * placed. Drawn one by one that is more than a thousand calls a frame, which
 * a tablet cannot keep up with. Here each part stays in the scene as an
 * unseen stand-in that keeps its place, its parents and its clicks, and all
 * parts of one shape and material are drawn together in a single call.
 *
 * A part follows its stand-in: when React moves it, when something that eases
 * it along calls `touch`, and on every frame for the parts inside `<Live>`
 * (a turning fan, a crane on its runway, an arm at work).
 */
import { createContext, useContext, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

interface Entry { o: THREE.Object3D; bucket: Bucket; i: number; live: boolean }
interface Bucket { key: string; geometry: THREE.BufferGeometry; material: THREE.Material; cast: boolean; receive: boolean; entries: Entry[]; mesh: THREE.InstancedMesh | null; cap: number; dirty: boolean }

export class Batcher {
  private buckets = new Map<string, Bucket>();
  private byObject = new Map<THREE.Object3D, Entry>();
  private pending = new Set<Entry>();
  private live = new Set<Entry>();
  private all = true;
  private frames = 0;
  holder: THREE.Group | null = null;

  /** Draw `o` (an unseen mesh that carries the transform) with all other parts of its shape and material. */
  add(o: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, cast: boolean, receive: boolean, live: boolean): () => void {
    const key = `${geometry.uuid}|${material.uuid}|${cast ? 1 : 0}${receive ? 1 : 0}`;
    let b = this.buckets.get(key);
    if (!b) { b = { key, geometry, material, cast, receive, entries: [], mesh: null, cap: 0, dirty: true }; this.buckets.set(key, b); }
    const e: Entry = { o, bucket: b, i: b.entries.length, live };
    b.entries.push(e);
    b.dirty = true;
    this.byObject.set(o, e);
    this.pending.add(e);
    if (live) this.live.add(e);
    return () => {
      const list = e.bucket.entries;
      const last = list.pop()!;
      if (last !== e) { list[e.i] = last; last.i = e.i; this.pending.add(last); }
      e.bucket.dirty = true;
      this.byObject.delete(o);
      this.pending.delete(e);
      this.live.delete(e);
    };
  }

  /** The part was moved by React. */
  mark(o: THREE.Object3D) { const e = this.byObject.get(o); if (e) this.pending.add(e); }

  /** Something moved `root` outside React (a unit travelling, a person walking): its parts follow. Without a root, every part is placed again. */
  touch(root?: THREE.Object3D | null) {
    if (!root) { this.all = true; return; }
    root.traverse((o) => { const e = this.byObject.get(o); if (e) this.pending.add(e); });
  }

  private ensure(b: Bucket): THREE.InstancedMesh | null {
    const n = b.entries.length;
    if (!this.holder) return null;
    if (!b.mesh || n > b.cap) {
      if (b.mesh) { this.holder.remove(b.mesh); b.mesh.dispose(); }
      b.cap = Math.max(8, Math.ceil(n * 1.5));
      const m = new THREE.InstancedMesh(b.geometry, b.material, b.cap);
      m.castShadow = b.cast; m.receiveShadow = b.receive;
      // the parts of one kind are spread over the whole plant; what is off the picture is dropped by the graphics card
      m.frustumCulled = false;
      // clicks go to the stand-ins, which know what they belong to
      m.raycast = () => undefined;
      m.count = 0;
      this.holder.add(m);
      b.mesh = m;
      for (const e of b.entries) this.pending.add(e);
    }
    return b.mesh;
  }

  private inv = new THREE.Matrix4();
  private mat = new THREE.Matrix4();

  /** Once a frame, before the picture is drawn. */
  flush() {
    const holder = this.holder;
    if (!holder) return;
    // a full pass every few seconds picks up anything that moved without telling
    this.frames += 1;
    if (this.frames % 240 === 0) this.all = true;
    const some = this.all || this.pending.size > 0 || this.live.size > 0;
    let resized = false;
    for (const b of this.buckets.values()) {
      if (!b.dirty) continue;
      const m = this.ensure(b);
      if (m) { m.count = b.entries.length; m.visible = b.entries.length > 0; b.dirty = false; resized = true; }
    }
    if (!some && !resized) return;
    holder.updateWorldMatrix(true, false);
    this.inv.copy(holder.matrixWorld).invert();
    const place = (e: Entry) => {
      const m = e.bucket.mesh;
      if (!m) return;
      e.o.updateWorldMatrix(true, false);
      this.mat.multiplyMatrices(this.inv, e.o.matrixWorld);
      m.setMatrixAt(e.i, this.mat);
      m.instanceMatrix.needsUpdate = true;
    };
    if (this.all) {
      for (const b of this.buckets.values()) for (const e of b.entries) place(e);
      this.all = false;
    } else {
      for (const e of this.pending) place(e);
      for (const e of this.live) place(e);
    }
    this.pending.clear();
  }

  dispose() {
    for (const b of this.buckets.values()) { if (b.mesh) { b.mesh.removeFromParent(); b.mesh.dispose(); b.mesh = null; b.cap = 0; b.dirty = true; } }
  }

  /** For the checks: how many parts are drawn in how many calls. */
  stats() { let parts = 0; for (const b of this.buckets.values()) parts += b.entries.length; return { parts, calls: [...this.buckets.values()].filter((b) => b.entries.length).length, live: this.live.size }; }
}

const BatchCtx = createContext<Batcher | null>(null);
const LiveCtx = createContext(false);

/** Everything inside is drawn by shape and material in as few calls as there are kinds. Place it at the root of the scene. */
export function Batch({ children }: { children: React.ReactNode }) {
  const batcher = useMemo(() => new Batcher(), []);
  const holder = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    batcher.holder = holder.current;
    batcher.touch();
    if (process.env.NODE_ENV !== 'production') (window as unknown as { __twinBatch?: Batcher }).__twinBatch = batcher;
    return () => { batcher.dispose(); batcher.holder = null; };
  }, [batcher]);
  // this frame handler is set up after those of everything inside, so it runs after whatever moved a part this frame
  useFrame(() => batcher.flush());
  return (
    <BatchCtx.Provider value={batcher}>
      <group ref={holder} />
      {children}
    </BatchCtx.Provider>
  );
}

/** Parts inside move on every frame (a fan, a hoist, an arm): they are placed again each frame. */
export function Live({ children }: { children: React.ReactNode }) {
  return <LiveCtx.Provider value>{children}</LiveCtx.Provider>;
}

/** For a component that eases a group along by itself: call the function with the group on each frame it moves. */
export function useTouch(): (root?: THREE.Object3D | null) => void {
  const batcher = useContext(BatchCtx);
  return useMemo(() => (root?: THREE.Object3D | null) => { if (root) batcher?.touch(root); }, [batcher]);
}

type V3 = [number, number, number];

/** One part: a shared shape in a shared material, scaled, placed and turned. */
export function Part({ g, m, s, p, r, cast = false, receive = false }: { g: THREE.BufferGeometry; m: THREE.Material; s: V3 | number; p: V3; r?: V3; cast?: boolean; receive?: boolean }) {
  const batcher = useContext(BatchCtx);
  const live = useContext(LiveCtx);
  const ref = useRef<THREE.Mesh>(null);
  // see-through parts are drawn one by one, so the picture can sort them from back to front
  const batched = !!batcher && !m.transparent;
  useLayoutEffect(() => {
    if (!batched || !batcher || !ref.current) return;
    return batcher.add(ref.current, g, m, cast, receive, live);
  }, [batched, batcher, g, m, cast, receive, live]);
  // React may have moved it, or something above it, on any render
  useLayoutEffect(() => { if (batched && batcher && ref.current) batcher.mark(ref.current); });
  if (!batched) return <mesh geometry={g} scale={s} position={p} rotation={r} material={m} castShadow={cast} receiveShadow={receive} />;
  return <mesh ref={ref} geometry={g} scale={s} position={p} rotation={r} material={m} visible={false} />;
}
