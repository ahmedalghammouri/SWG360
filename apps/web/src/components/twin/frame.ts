/**
 * What the 3D scene draws at one moment: every unit, person, machine and
 * terminal with its place and state. The live frame comes from GET /twin, a
 * replay frame from GET /twin/replay at a time of the day, and a forecast
 * frame from the days ahead of GET /twin/forecast, which have the shape of a
 * replay. So the same scene shows now, any moment of a past day and any
 * moment of the plan.
 */
import {
  HOLD_COLOR, PLANNED_COLOR, dueColor, jobColor, progressColor, unitColor,
  type AreaShare, type ColorMode, type ForecastPlay, type StationState, type TwinReplay, type TwinState,
} from './types';

const DAY = 86_400_000;

export type UnitForm = 'frame' | 'open' | 'closed' | 'kit' | 'wrapped' | 'crate';
export interface FrameUnit {
  id: string; serial: string; jobNo: string | null; x: number; z: number; facing: number; area: string; slot: string;
  form: UnitForm; color: string; held: boolean; blocked: boolean; late: boolean; testing: boolean; working: boolean; crew: number; progress: number;
  /** in a forecast: a unit of an order that is not released yet */
  planned?: boolean;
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
      form, color, held: u.holds.length > 0, blocked: u.current?.status === 'BLOCKED' || !!u.current?.blockedReason, late: u.late, testing: u.testing,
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
  /** the stretches worth playing (working hours and whatever happened outside them); the gaps between them are skipped */
  windows: Span[];
  /** played time in all: the sum of the windows */
  active: number;
  /** how many days the replay holds */
  span: number;
  units: Array<{ id: string; serial: string; jobNo: string | null; total: number; done0: number; planned: boolean;
    stays: Array<Span & { area: string; slot: { id: string; x: number; z: number; facing: number } }>;
    ops: Array<Span & { done: boolean }>; holds: Span[] }>;
  people: Array<{ id: string; name: string; nameAr: string | null; dept: string | null; home: string | null; homePos: { x: number; z: number } | null; present: Span[];
    work: Array<Span & { unitId: string | null; machineId: string | null; type: string; pos: { x: number; z: number } | null }> }>;
  machines: Array<{ id: string; runs: Span[]; down: Span[] }>;
  events: Array<TwinReplay['events'][number] & { ms: number }>;
  tests: Array<{ ms: number; on: boolean }>;
}

const QUARTER = 15 * 60_000;

/** Stretches joined into as few as cover them; two that are less than `gap` apart become one. */
function merge(spans: Span[], gap: number): Span[] {
  const out: Span[] = [];
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1];
    if (last && s.from <= last.to + gap) last.to = Math.max(last.to, s.to);
    else out.push({ ...s });
  }
  return out;
}

/** Played time from the start of the replay up to `t`: the gaps between the windows do not count. */
export function toPos(ix: Pick<ReplayIndex, 'windows'>, t: number): number {
  let p = 0;
  for (const w of ix.windows) { if (t <= w.from) break; p += Math.min(t, w.to) - w.from; }
  return p;
}
/** The moment that lies `p` of played time into the replay. */
export function fromPos(ix: Pick<ReplayIndex, 'windows' | 'end'>, p: number): number {
  let left = Math.max(0, p);
  for (const w of ix.windows) { const len = w.to - w.from; if (left < len) return w.from + left; left -= len; }
  return ix.end;
}
/** `t` moved on by `d` of played time; at the end of a window it goes on at the start of the next. */
export const advance = (ix: Pick<ReplayIndex, 'windows' | 'end'>, t: number, d: number) => fromPos(ix, toPos(ix, t) + d);

/** The replay with every time as a number, and the stretches of it worth playing. */
export function indexReplay(rp: TwinReplay | ForecastPlay): ReplayIndex {
  const ms = (s: string) => +new Date(s);
  const span = <T extends { from: string; to: string }>(x: T) => ({ ...x, from: ms(x.from), to: ms(x.to) });
  const events = rp.events.map((e) => ({ ...e, ms: ms(e.t) }));
  const from = ms(rp.from), to = ms(rp.to);
  const people = rp.people.map((p) => ({
    id: p.id, name: p.name, nameAr: p.nameAr, dept: p.department, home: p.home, homePos: p.homePos,
    present: p.present ? p.present.map((x) => ({ from: ms(x.from), to: ms(x.to) })) : p.in ? [{ from: ms(p.in), to: p.out ? ms(p.out) : to }] : [],
    work: p.work.map((w) => ({ from: ms(w.from), to: ms(w.to), unitId: w.unitId, machineId: w.machineId, type: w.type, pos: w.pos })),
  }));
  const machines = rp.machines.map((m) => ({ id: m.id, runs: m.runs.map((r) => ({ from: ms(r.from), to: ms(r.to) })), down: m.down.map((r) => ({ from: ms(r.from), to: ms(r.to) })) }));
  // what is worth playing: the working hours of each day, and anything that happened outside them, with a quarter of an hour around it
  const shifts = rp.shifts ?? (rp.shift ? [{ start: rp.shift.start, end: rp.shift.end }] : []);
  const ahead = 'forecast' in rp;
  const busy: Span[] = [
    ...shifts.map((x) => ({ from: ms(x.start), to: ms(x.end) })),
    // a planned end that passes is a date of the calendar and not something on the floor: it may fall in a night, and the night is not played for it
    ...events.filter((e) => e.kind !== 'due').map((e) => ({ from: e.ms, to: e.ms })),
    ...people.flatMap((p) => [...p.present, ...p.work]),
    ...machines.flatMap((m) => m.runs),
    // the days ahead begin with the plant as it stands now, also when it is closed at this hour
    ...(ahead ? [{ from, to: from }] : []),
  ].map((x) => ({ from: Math.max(from, x.from - QUARTER), to: Math.min(to, x.to + QUARTER) })).filter((x) => x.to > x.from);
  const windows = merge(busy, 2 * QUARTER);
  if (!windows.length) windows.push({ from, to: Math.max(to, from + 60_000) });
  const last = windows[windows.length - 1];
  if (windows.length === 1 && last.to - last.from < 60_000) last.to = last.from + 60_000;
  return {
    from, to, start: windows[0].from, end: last.to,
    windows, active: windows.reduce((n, w) => n + (w.to - w.from), 0), span: rp.span ?? 1,
    units: rp.units.map((u) => ({ id: u.id, serial: u.serial, jobNo: u.jobNo ?? ('orderNo' in u ? u.orderNo : null), total: u.total, done0: u.done0, planned: 'planned' in u && u.planned, stays: u.stays.map(span), ops: u.ops.map((o) => ({ from: ms(o.from), to: ms(o.to), done: o.done })), holds: u.holds.map((h) => ({ from: ms(h.from), to: ms(h.to) })) })),
    people, machines,
    events,
    tests: events.filter((e) => e.kind === 'test' || e.kind === 'tested').map((e) => ({ ms: e.ms, on: e.kind === 'test' })),
  };
}

const covers = (s: Span, t: number) => s.from <= t && t < s.to;

export function replayFrame(ix: ReplayIndex, time: number, ctx: { mode: ColorMode; jobs: string[]; areaType: Record<string, string>; machinePos: Record<string, { x: number; z: number }>; due: Record<string, string | null> }): Frame {
  // the last instant of the replay still shows what stood there: a stretch ends just before its end time
  const t = Math.min(time, ix.to - 1);
  const units: FrameUnit[] = [];
  const unitAt = new Map<string, { x: number; z: number }>();
  const crew = new Map<string, number>();
  const people: FramePerson[] = [];
  const placed: Array<{ p: ReplayIndex['people'][number]; seg: ReplayIndex['people'][number]['work'][number] | undefined; pos: { x: number; z: number } }> = [];
  for (const p of ix.people) {
    if (!p.present.some((x) => covers(x, t))) continue;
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
      : held ? HOLD_COLOR : working ? '#10b981' : u.planned ? PLANNED_COLOR : '#64748b';
    units.push({
      id: u.id, serial: u.serial, jobNo: u.jobNo, x: stay.slot.x, z: stay.slot.z, facing: stay.slot.facing, area: stay.area, slot: stay.slot.id,
      form: formOf(ctx.areaType[stay.area], progress), color, held, blocked: false, late: left != null && left < 0, testing: false, working, crew: crew.get(u.id) ?? 0, progress,
      planned: u.planned,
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

// ─────────────────────────────────────────────────────────── floor heat map

const shareOf = (n: number, of: number, basis: AreaShare['basis']): AreaShare => ({ n, of, pct: Math.round((n / of) * 100), basis });

/**
 * Load and delays of every area at the moment of the frame. Live, the figures
 * are the ones the API gives. In a replay they are counted from the frame by
 * the same rule: units against unit positions (or running machines against
 * machines), and the share of units late or on hold (or of machines down).
 */
export function areaHeat(data: TwinState, frame: Frame): Record<string, { load: AreaShare | null; delay: AreaShare | null; oee: AreaShare | null }> {
  if (frame.live) return Object.fromEntries(data.areas.map((a) => [a.code, { load: a.load, delay: a.delay, oee: a.oee ?? null }]));
  // OEE is measured on the live records only: a replay or the forecast shows the floor without it
  const out: Record<string, { load: AreaShare | null; delay: AreaShare | null; oee: AreaShare | null }> = {};
  for (const a of data.areas) {
    const units = frame.units.filter((u) => u.area === a.code);
    const machines = data.machines.filter((m) => m.area === a.code && m.type !== 'CRANE');
    const state = (m: { id: string; status: string }) => frame.machine[m.id] ?? 'IDLE';
    out[a.code] = {
      load: a.positions ? shareOf(units.filter((u) => u.form !== 'kit').length, a.positions, 'positions') : machines.length ? shareOf(machines.filter((m) => state(m) === 'RUNNING').length, machines.length, 'machines') : null,
      delay: units.length ? shareOf(units.filter((u) => u.held || u.late || u.blocked).length, units.length, 'units') : machines.length ? shareOf(machines.filter((m) => state(m) === 'DOWN').length, machines.length, 'machines') : null,
      oee: null,
    };
  }
  return out;
}
