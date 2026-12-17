/**
 * What the 3D scene draws at one moment: every unit, person, machine and
 * terminal with its place and state. The live frame comes from GET /twin, a
 * replay frame from GET /twin/replay at a time of the day, so the same scene
 * shows now and any moment of a past day.
 */
import {
  HOLD_COLOR, dueColor, jobColor, progressColor, unitColor,
  type ColorMode, type StationState, type TwinReplay, type TwinState,
} from './types';

const DAY = 86_400_000;

export type UnitForm = 'frame' | 'open' | 'closed' | 'kit' | 'wrapped' | 'crate';
export interface FrameUnit {
  id: string; serial: string; jobNo: string | null; x: number; z: number; facing: number; area: string; slot: string;
  form: UnitForm; color: string; held: boolean; blocked: boolean; testing: boolean; working: boolean; crew: number; progress: number;
}
export interface FramePerson {
  id: string; x: number; z: number; face: number; state: 'working' | 'rework' | 'waiting' | 'idle'; dept: string | null; lead: boolean;
  name: string; nameAr: string | null; area: string | null;
}
export interface Frame {
  live: boolean;
  units: FrameUnit[];
  people: FramePerson[];
  /** machine id → RUNNING, IDLE, DOWN or MAINTENANCE */
  machine: Record<string, string>;
  /** station id → state; empty in a replay, where terminals are not replayed */
  station: Record<string, StationState>;
  /** area code → high voltage is on */
  energised: Record<string, boolean>;
}

const hash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };
const faceTo = (x: number, z: number, tx: number, tz: number) => Math.atan2(tx - x, tz - z);

function formOf(areaType: string | undefined, progress: number): UnitForm {
  if (areaType === 'STORES') return 'kit';
  if (areaType === 'MECHANICAL') return 'frame';
  if (areaType === 'ELECTRICAL') return 'open';
  if (areaType === 'FINAL_ASSEMBLY') return progress < 45 ? 'open' : 'closed';
  return 'closed';
}

export function jobsOf(data: TwinState | undefined): string[] {
  return [...new Set((data?.units ?? []).map((u) => u.jobNo ?? u.orderNo))].sort();
}

export function liveFrame(data: TwinState, mode: ColorMode, jobs: string[]): Frame {
  const now = +new Date(data.generatedAt);
  const typeOf: Record<string, string> = Object.fromEntries(data.areas.map((a) => [a.code, a.type]));
  const units: FrameUnit[] = [];
  const unitAt = new Map<string, { x: number; z: number }>();
  for (const u of data.units) {
    if (!u.slot) continue;
    unitAt.set(u.id, u.slot);
    const left = u.late ? -u.lateDays : u.plannedEnd ? Math.floor((+new Date(u.plannedEnd) - now) / DAY) : null;
    const color = mode === 'job' ? jobColor(u.jobNo ?? u.orderNo, jobs) : mode === 'progress' ? progressColor(u.progress) : mode === 'due' ? dueColor(left) : unitColor(u);
    const form: UnitForm = u.slot.kind === 'kit' ? 'kit' : u.packing?.packed ? 'crate' : u.packing?.started ? 'wrapped' : formOf(typeOf[u.slot.area], u.progress);
    units.push({
      id: u.id, serial: u.serial, jobNo: u.jobNo, x: u.slot.x, z: u.slot.z, facing: u.slot.facing, area: u.slot.area, slot: u.slot.id,
      form, color, held: u.holds.length > 0, blocked: u.current?.status === 'BLOCKED' || !!u.current?.blockedReason, testing: u.testing,
      working: u.current?.status === 'IN_PROGRESS', crew: u.crew?.people.length ?? 0, progress: u.progress,
    });
  }
  const machineAt = new Map(data.machines.filter((m) => m.pos).map((m) => [m.id, m.pos!]));
  const people: FramePerson[] = [];
  for (const p of data.people) {
    if (!p.pos) continue;
    const target = p.at.kind === 'unit' ? unitAt.get(p.at.id) : p.at.kind === 'machine' ? machineAt.get(p.at.id) : undefined;
    people.push({
      id: p.id, x: p.pos.x, z: p.pos.z, face: target ? faceTo(p.pos.x, p.pos.z, target.x, target.z) : (hash(p.id) % 628) / 100,
      state: p.state === 'off' ? 'idle' : p.state, dept: p.department, lead: /supervisor|leader|manager|engineer/i.test(p.jobTitle ?? ''),
      name: p.name, nameAr: p.nameAr, area: p.area,
    });
  }
  return {
    live: true, units, people,
    machine: Object.fromEntries(data.machines.map((m) => [m.id, m.status])),
    station: Object.fromEntries(data.stations.map((s) => [s.id, s.state])),
    energised: Object.fromEntries(data.areas.map((a) => [a.code, a.energised])),
  };
}

// ─────────────────────────────────────────────────────────── replay

type Span = { from: number; to: number };
export interface ReplayIndex {
  from: number; to: number; start: number; end: number;
  units: Array<{ id: string; serial: string; jobNo: string | null; total: number; done0: number;
    stays: Array<Span & { area: string; slot: { id: string; x: number; z: number; facing: number } }>;
    ops: Array<Span & { done: boolean }>; holds: Span[] }>;
  people: Array<{ id: string; name: string; nameAr: string | null; dept: string | null; home: string | null; homePos: { x: number; z: number } | null; in: number | null; out: number | null;
    work: Array<Span & { unitId: string | null; machineId: string | null; type: string; pos: { x: number; z: number } | null }> }>;
  machines: Array<{ id: string; runs: Span[]; down: Span[] }>;
  events: Array<TwinReplay['events'][number] & { ms: number }>;
  tests: Array<{ ms: number; on: boolean }>;
}

/** The replay with every time as a number, and the part of the day worth showing on the slider. */
export function indexReplay(rp: TwinReplay): ReplayIndex {
  const ms = (s: string) => +new Date(s);
  const span = <T extends { from: string; to: string }>(x: T) => ({ ...x, from: ms(x.from), to: ms(x.to) });
  const events = rp.events.map((e) => ({ ...e, ms: ms(e.t) }));
  const from = ms(rp.from), to = ms(rp.to);
  const marks = [
    ...events.map((e) => e.ms),
    ...rp.people.flatMap((p) => [p.in ? ms(p.in) : NaN, ...p.work.map((w) => ms(w.from))]),
    ...(rp.shift ? [ms(rp.shift.start)] : []),
  ].filter((n) => Number.isFinite(n) && n >= from && n <= to);
  const ends = [
    ...events.map((e) => e.ms),
    ...rp.people.flatMap((p) => [p.out ? ms(p.out) : NaN, ...p.work.map((w) => ms(w.to))]),
    ...(rp.shift ? [ms(rp.shift.end)] : []),
  ].filter((n) => Number.isFinite(n) && n >= from);
  const start = Math.max(from, (marks.length ? Math.min(...marks) : from) - 15 * 60_000);
  const end = Math.min(to, (ends.length ? Math.max(...ends) : to) + 15 * 60_000);
  return {
    from, to, start, end: Math.max(end, start + 60_000),
    units: rp.units.map((u) => ({ id: u.id, serial: u.serial, jobNo: u.jobNo, total: u.total, done0: u.done0, stays: u.stays.map(span), ops: u.ops.map((o) => ({ from: ms(o.from), to: ms(o.to), done: o.done })), holds: u.holds.map((h) => ({ from: ms(h.from), to: ms(h.to) })) })),
    people: rp.people.map((p) => ({ id: p.id, name: p.name, nameAr: p.nameAr, dept: p.department, home: p.home, homePos: p.homePos, in: p.in ? ms(p.in) : null, out: p.out ? ms(p.out) : null, work: p.work.map((w) => ({ from: ms(w.from), to: ms(w.to), unitId: w.unitId, machineId: w.machineId, type: w.type, pos: w.pos })) })),
    machines: rp.machines.map((m) => ({ id: m.id, runs: m.runs.map((r) => ({ from: ms(r.from), to: ms(r.to) })), down: m.down.map((r) => ({ from: ms(r.from), to: ms(r.to) })) })),
    events,
    tests: events.filter((e) => e.kind === 'test' || e.kind === 'tested').map((e) => ({ ms: e.ms, on: e.kind === 'test' })),
  };
}

const covers = (s: Span, t: number) => s.from <= t && t < s.to;

export function replayFrame(ix: ReplayIndex, t: number, ctx: { mode: ColorMode; jobs: string[]; areaType: Record<string, string>; machinePos: Record<string, { x: number; z: number }>; due: Record<string, string | null> }): Frame {
  const units: FrameUnit[] = [];
  const unitAt = new Map<string, { x: number; z: number }>();
  const crew = new Map<string, number>();
  const people: FramePerson[] = [];
  const placed: Array<{ p: ReplayIndex['people'][number]; seg: ReplayIndex['people'][number]['work'][number] | undefined; pos: { x: number; z: number } }> = [];
  for (const p of ix.people) {
    if (p.in == null || t < p.in || (p.out != null && t >= p.out)) continue;
    const seg = p.work.find((w) => covers(w, t));
    const pos = seg?.pos ?? p.homePos;
    if (!pos) continue;
    if (seg?.unitId) crew.set(seg.unitId, (crew.get(seg.unitId) ?? 0) + 1);
    placed.push({ p, seg, pos });
  }
  for (const u of ix.units) {
    const stay = u.stays.find((s) => covers(s, t));
    if (!stay) continue;
    unitAt.set(u.id, stay.slot);
    const held = u.holds.some((h) => covers(h, t));
    const working = u.ops.some((o) => covers(o, t));
    const done = u.done0 + u.ops.filter((o) => o.done && o.to <= t).length;
    const progress = u.total ? Math.round((done / u.total) * 100) : 0;
    const end = ctx.due[u.id];
    const left = end ? Math.floor((+new Date(end) - t) / DAY) : null;
    const color = ctx.mode === 'job' ? jobColor(u.jobNo, ctx.jobs) : ctx.mode === 'progress' ? progressColor(progress) : ctx.mode === 'due' ? dueColor(left)
      : held ? HOLD_COLOR : working ? '#10b981' : '#64748b';
    units.push({
      id: u.id, serial: u.serial, jobNo: u.jobNo, x: stay.slot.x, z: stay.slot.z, facing: stay.slot.facing, area: stay.area, slot: stay.slot.id,
      form: formOf(ctx.areaType[stay.area], progress), color, held, blocked: false, testing: false, working, crew: crew.get(u.id) ?? 0, progress,
    });
  }
  for (const { p, seg, pos } of placed) {
    const target = seg?.unitId ? unitAt.get(seg.unitId) : seg?.machineId ? ctx.machinePos[seg.machineId] : undefined;
    people.push({
      id: p.id, x: pos.x, z: pos.z, face: target ? faceTo(pos.x, pos.z, target.x, target.z) : (hash(p.id) % 628) / 100,
      state: seg ? (seg.type === 'WAITING' ? 'waiting' : seg.type === 'REWORK' ? 'rework' : 'working') : 'idle', dept: p.dept, lead: false, name: p.name, nameAr: p.nameAr, area: p.home,
    });
  }
  const machine: Record<string, string> = {};
  for (const m of ix.machines) machine[m.id] = m.down.some((d) => covers(d, t)) ? 'DOWN' : m.runs.some((r) => covers(r, t)) ? 'RUNNING' : 'IDLE';
  let testing = 0;
  for (const e of ix.tests) { if (e.ms > t) break; testing += e.on ? 1 : -1; }
  const energised: Record<string, boolean> = {};
  for (const [code, type] of Object.entries(ctx.areaType)) if (type === 'HV_TEST') energised[code] = testing > 0;
  return { live: false, units, people, machine, station: {}, energised };
}
