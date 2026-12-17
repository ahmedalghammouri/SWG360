import type { ForecastPlan, PlanStep } from './forecast.service';
import { type PlantLayout, type Slot, overflowSlot, slotsFor, stagingSlot } from './twin.layout';

const DAY = 86_400_000;
const MIN = 60_000;
const round2 = (n: number) => Math.round(n * 100) / 100;
const iso = (t: number) => new Date(t).toISOString();
/** Where the people of a crew stand beside one another at a unit or machine. */
const SIDE = [0, 0.75, -0.75, 1.5, -1.5, 2.25, -2.25];
/** The department a station's crew belongs to when its steps name none: by the kind of area the station stands in. */
const DEPARTMENT_OF: Record<string, string> = {
  STORES: 'WAREHOUSE', MECHANICAL: 'MECHANICAL', ELECTRICAL: 'ELECTRICAL', BUSBAR: 'COPPER', COPPER: 'COPPER', PLATING: 'COPPER',
  FINAL_ASSEMBLY: 'MECHANICAL', HV_TEST: 'QUALITY', FAT: 'QUALITY', DISPATCH: 'SHIPPING',
};

type Span = { from: string; to: string };
export interface ForecastPlay {
  /** the same shape as a replay, of the days ahead: the twin plays it with the same scene */
  forecast: true;
  date: string; first: string; span: number; timeZone: string; from: string; to: string; live: false;
  shift: { start: string; end: string } | null;
  shifts: Array<{ date: string; start: string; end: string }>;
  days: string[];
  units: Array<{
    id: string; serial: string; tag: string | null; jobNo: string | null; orderNo: string;
    /** a unit of an order that is not released yet: it comes onto the floor when the plan starts it */
    planned: boolean;
    due: string | null; finish: string | null; leave: string | null;
    total: number; done0: number;
    stays: Array<Span & { area: string; slot: Slot }>;
    ops: Array<Span & { opNo: number; name: string; nameAr: string | null; step: string | null; station: string | null; done: boolean }>;
    holds: Array<Span & { reason: string }>;
  }>;
  /** The crew of each station and machine the plan has work for. The plan loads stations, not named people. */
  people: Array<{
    id: string; no: string; name: string; nameAr: string | null; department: string | null; home: string | null; homePos: { x: number; z: number } | null;
    in: string | null; out: string | null; present: Span[]; crew: true; station: string | null; machine: string | null;
    work: Array<Span & { unitId: string | null; machineId: string | null; label: string; labelAr: string | null; subject: string; type: string; pos: { x: number; z: number } | null }>;
  }>;
  machines: Array<{ id: string; code: string; runs: Array<Span & { cwoNo: string; step: string; stepAr: string | null }>; down: Array<Span & { reason: string | null; reasonAr: string | null }> }>;
  events: Array<{ t: string; kind: string; subject: string; text?: string | null; textAr?: string | null; unitId?: string | null; area?: string | null; machineId?: string | null }>;
}

export interface PlayPlant {
  timeZone: string;
  layout: PlantLayout;
  areas: Array<{ id: string; code: string; type: string }>;
  stations: Array<{ id: string; code: string; name: string; nameAr: string | null; areaId: string }>;
  machines: Array<{ id: string; code: string; name: string; nameAr: string | null; areaId: string | null }>;
  /** where the twin shows each unit today: area and position name */
  kept: Map<string, { area?: string; slot?: string }>;
}

/**
 * The expected plan as the days ahead on the floor, in the shape of a replay.
 *
 * A unit stands where it stands today until a step of the plan starts in
 * another area; it then moves there and takes a free position. A unit of an
 * order still to be released comes onto the floor when its first step starts.
 * A finished unit stays until it ships. Each station (and each copper
 * machine) the plan has work for gets one figure for its crew: it stands at
 * the unit of the step in work, and by its own area between steps. The plan
 * loads stations and not named people, so the figures carry the name of the
 * station and nobody's own.
 */
export function forecastPlay(plan: ForecastPlan, plant: PlayPlant): ForecastPlay {
  const { now, to, cal } = plan;
  const { layout } = plant;
  const areaById = new Map(plant.areas.map((a) => [a.id, a]));
  const areaType = new Map(plant.areas.map((a) => [a.code, a.type]));
  const stores = plant.areas.find((a) => a.type === 'STORES')?.code ?? null;
  const events: ForecastPlay['events'] = [];
  const within = (t: number) => t >= now && t < to;

  const stepsBy = new Map<string, PlanStep[]>();
  for (const s of plan.steps) { const l = stepsBy.get(s.key); if (l) l.push(s); else stepsBy.set(s.key, [s]); }
  for (const l of stepsBy.values()) l.sort((a, b) => a.start - b.start || a.opNo - b.opNo);

  // ── where each unit stands through the days ahead
  type Stay = { from: number; to: number; area: string; unit: string; slot?: Slot };
  const stays: Stay[] = [];
  const staysOf = new Map<string, Stay[]>();
  const idOf = (j: { unitId: string | null; key: string }) => j.unitId ?? j.key;
  for (const j of plan.jobs) {
    const id = idOf(j);
    const end = Math.min(j.leave, to);
    const mine: Stay[] = [];
    // a released unit with no bay yet is a kit waiting in the stores
    const here = j.unitId ? j.area ?? stores : null;
    let cur: { area: string; from: number } | null = here && layout.areas[here] ? { area: here, from: now } : null;
    const steps = stepsBy.get(j.key) ?? [];
    const areaOf = (s: PlanStep) => (s.areaId ? areaById.get(s.areaId)?.code : undefined);
    for (const s of steps) {
      const a = areaOf(s);
      if (!a || !layout.areas[a] || cur?.area === a) continue;
      // a step already in work is worked where the unit stands; a step that starts now is a move the plan begins with
      if (s.kind === 'live' && cur) continue;
      const at = cur ? Math.max(s.start, now + MIN) : Math.max(s.start, now);
      if (at >= end) break;
      if (cur) {
        // while another step is in work on the unit where it stands, the unit stays and the crew of this step comes to it
        const here = cur.area;
        if (steps.some((o) => o !== s && o.start <= at && o.end > at && areaOf(o) === here)) continue;
        if (at > cur.from) mine.push({ from: cur.from, to: at, area: here, unit: id });
      }
      events.push({ t: iso(at), kind: cur || !j.planned ? 'move' : 'enter', subject: j.serial, text: a, unitId: id, area: a });
      cur = { area: a, from: at };
    }
    if (cur && end > cur.from) mine.push({ from: cur.from, to: end, area: cur.area, unit: id });
    stays.push(...mine);
    staysOf.set(id, mine);
    const last = mine[mine.length - 1];
    if (j.finish && within(j.finish)) events.push({ t: iso(j.finish), kind: 'finish', subject: j.serial, unitId: id, area: last?.area ?? null });
    if (last && j.leave < to) events.push({ t: iso(j.leave), kind: 'leave', subject: j.serial, unitId: id, area: last.area });
  }

  // positions: a unit keeps today's position while it stands in today's area; an arrival takes the first free one at the time
  const slotsByArea = new Map<string, Slot[]>();
  for (const a of plant.areas) if (layout.areas[a.code]) slotsByArea.set(a.code, slotsFor(layout.areas[a.code].slots, layout.areas[a.code]));
  const given = new Map<string, Array<{ slot: string; from: number; to: number }>>();
  const freeAt = (area: string, slot: string, from: number, until: number) => !(given.get(area) ?? []).some((g) => g.slot === slot && g.from < until && g.to > from);
  const give = (st: Stay, slot: Slot) => { st.slot = slot; const l = given.get(st.area); if (l) l.push({ slot: slot.id, from: st.from, to: st.to }); else given.set(st.area, [{ slot: slot.id, from: st.from, to: st.to }]); };
  const named = (area: string, id: string): Slot | undefined => {
    const r = layout.areas[area];
    const n = Number(id.slice(1)) - 1;
    if (/^X\d+$/.test(id)) return overflowSlot(r, n);
    if (/^K\d+$/.test(id)) return stagingSlot(r, n);
    return slotsByArea.get(area)?.find((x) => x.id === id);
  };
  const ordered = [...stays].sort((x, y) => x.from - y.from);
  for (const st of ordered) {
    const mine = plant.kept.get(st.unit);
    if (mine?.area !== st.area || !mine.slot || !freeAt(st.area, mine.slot, st.from, st.to)) continue;
    const slot = named(st.area, mine.slot);
    if (slot) give(st, slot);
  }
  for (const st of ordered) {
    if (st.slot) continue;
    const r = layout.areas[st.area];
    // a kit that arrives in the stores waits in the kitting rows, like a released unit with no bay yet
    const kit = areaType.get(st.area) === 'STORES';
    let slot = kit ? undefined : (slotsByArea.get(st.area) ?? []).find((x) => freeAt(st.area, x.id, st.from, st.to));
    for (let n = 0; !slot && n < 300; n++) { const x = kit ? stagingSlot(r, n) : overflowSlot(r, n); if (freeAt(st.area, x.id, st.from, st.to)) slot = x; }
    if (slot) give(st, slot);
  }
  const slotAt = (unit: string, t: number) => {
    const mine = (staysOf.get(unit) ?? []).filter((s) => s.slot);
    return (mine.find((s) => s.from <= t && s.to > t) ?? [...mine].sort((a, b) => Math.abs(a.from - t) - Math.abs(b.from - t))[0])?.slot ?? null;
  };

  const clip = (a: number, b: number): Span => ({ from: iso(Math.max(a, now)), to: iso(Math.min(b, to)) });
  const jobOf = new Map(plan.jobs.map((j) => [j.key, j]));
  const units: ForecastPlay['units'] = [];
  for (const j of plan.jobs) {
    const id = idOf(j);
    const mine = (staysOf.get(id) ?? []).filter((s) => s.slot);
    if (!mine.length) continue;
    const steps = (stepsBy.get(j.key) ?? []).filter((s) => s.end > now && s.start < to);
    units.push({
      id, serial: j.serial, tag: j.tag, jobNo: j.jobNo, orderNo: j.orderNo, planned: j.planned,
      due: j.due ? iso(j.due) : null, finish: j.finish ? iso(j.finish) : null, leave: j.leave < to ? iso(j.leave) : null,
      // progress runs over the steps done and the steps the plan still holds: a step the plant usually skips is not counted
      total: j.done + (stepsBy.get(j.key)?.length ?? 0), done0: j.done,
      stays: mine.map((s) => ({ from: iso(s.from), to: iso(s.to), area: s.area, slot: s.slot! })),
      ops: steps.map((s) => ({ opNo: s.opNo, name: s.name, nameAr: s.nameAr, step: s.step, station: s.station, ...clip(s.start, s.end), done: s.end <= to })),
      holds: plan.holds.filter((h) => h.unitId === j.unitId && h.to > now).map((h) => ({ reason: h.reason, ...clip(h.from, h.to) })),
    });
  }

  // ── the working hours of every day ahead; work outside them (a step that runs on, overtime) is played with its crew
  const shifts: ForecastPlay['shifts'] = [];
  const firstDay = cal.dayIndex(now), lastDay = cal.dayIndex(to - 1);
  const day = (d: number) => new Date(d * DAY).toISOString().slice(0, 10);
  for (let d = firstDay; d <= lastDay; d++) {
    const w = cal.windows(d);
    if (!w.length) continue;
    const start = Math.max(w[0][0], now), end = Math.min(w[w.length - 1][1], to);
    if (end > start) shifts.push({ date: day(d), start: iso(start), end: iso(end) });
  }
  const joined = (list: Array<{ from: number; to: number }>) => {
    const out: Array<{ from: number; to: number }> = [];
    for (const x of [...list].sort((p, q) => p.from - q.from)) {
      const last = out[out.length - 1];
      if (last && x.from <= last.to) last.to = Math.max(last.to, x.to); else out.push({ ...x });
    }
    return out;
  };
  /** On the floor: the working hours up to the last step of the crew, and whatever it works outside them. */
  const presence = (work: Array<{ from: number; to: number }>) => {
    const until = Math.max(...work.map((x) => x.to));
    const hours = shifts.map((s) => ({ from: +new Date(s.start), to: Math.min(+new Date(s.end), until) })).filter((s) => s.to > s.from);
    return joined([...hours, ...work]).map((x) => ({ from: iso(x.from), to: iso(x.to) }));
  };

  // ── crews: one figure for each crew a station has in work at a time
  const people: ForecastPlay['people'] = [];
  const rank = new Map<string, string[]>();
  const sideOf = (key: string, who: string) => { const l = rank.get(key) ?? []; if (!l.includes(who)) l.push(who); rank.set(key, l); return SIDE[l.indexOf(who) % SIDE.length]; };
  const homeCount = new Map<string, number>();
  const homeIn = (area: string | null) => {
    const r = area ? layout.areas[area] : undefined;
    if (!area || !r) return null;
    const k = homeCount.get(area) ?? 0;
    homeCount.set(area, k + 1);
    const col = (k % 5) - 2, row = Math.floor(k / 5);
    return r.d >= r.w
      ? { x: round2(r.x + r.w / 2 + col * 0.95), z: round2(r.z + r.d - Math.min(6, r.d * 0.2) - row * 0.95) }
      : { x: round2(r.x + r.w - Math.min(6, r.w * 0.2) - row * 0.95), z: round2(r.z + r.d / 2 + col * 0.95) };
  };
  const byStation = new Map<string, PlanStep[]>();
  for (const s of plan.steps) {
    if (!s.stationId || s.end <= now || s.start >= to || !jobOf.has(s.key)) continue;
    const l = byStation.get(s.stationId); if (l) l.push(s); else byStation.set(s.stationId, [s]);
  }
  for (const st of plant.stations) {
    const list = (byStation.get(st.id) ?? []).sort((a, b) => a.start - b.start || a.end - b.end);
    if (!list.length) continue;
    const area = areaById.get(st.areaId)?.code ?? null;
    // steps that overlap in time are worked by different crews of the station
    const lanes: PlanStep[][] = [];
    for (const s of list) { const lane = lanes.find((l) => l[l.length - 1].end <= s.start + 1000); if (lane) lane.push(s); else lanes.push([s]); }
    for (const [i, lane] of lanes.entries()) {
      const id = `crew:${st.code}:${i + 1}`;
      const dept = new Map<string, number>();
      for (const s of lane) if (s.department) dept.set(s.department, (dept.get(s.department) ?? 0) + 1);
      const work = lane.flatMap((s) => {
        const j = jobOf.get(s.key)!;
        const unit = idOf(j);
        const side = sideOf(`u:${unit}`, id);
        // a step that runs over several days is worked in the hours of each: the crew is not at the unit through the night
        return s.segs.map(([a, z]) => {
          const from = Math.max(a, now), until = Math.min(z, to);
          // the unit may still be on its way from the bay before when the step starts
          const slot = slotAt(unit, Math.min(from + 2 * MIN, until - 1));
          const pos = slot ? { x: round2(slot.x + Math.sin(slot.facing) * 1.35 + Math.cos(slot.facing) * side), z: round2(slot.z + Math.cos(slot.facing) * 1.35 - Math.sin(slot.facing) * side) } : null;
          return { from, to: until, unitId: unit, machineId: null, label: s.name, labelAr: s.nameAr, subject: j.serial, type: 'DIRECT', pos };
        });
      }).filter((x) => x.to > x.from);
      if (!work.length) continue;
      const present = presence(work);
      people.push({
        id, no: lanes.length > 1 ? `${st.code}/${i + 1}` : st.code, name: st.name, nameAr: st.nameAr, department: [...dept].sort((a, b) => b[1] - a[1])[0]?.[0] ?? DEPARTMENT_OF[areaType.get(area ?? '') ?? ''] ?? null,
        home: area, homePos: homeIn(area), in: present[0]?.from ?? null, out: present[present.length - 1]?.to ?? null, present, crew: true, station: st.code, machine: null,
        work: work.map((x) => ({ ...x, from: iso(x.from), to: iso(x.to) })),
      });
    }
  }

  // ── copper machines: their runs, their stops, and the operator at each machine that has work
  const runsBy = new Map<string, ForecastPlan['copper']>();
  for (const c of plan.copper) { if (!c.machineId || c.end <= now || c.start >= to) continue; const l = runsBy.get(c.machineId); if (l) l.push(c); else runsBy.set(c.machineId, [c]); }
  const machines: ForecastPlay['machines'] = plant.machines.map((m) => ({
    id: m.id, code: m.code,
    runs: (runsBy.get(m.id) ?? []).sort((a, b) => a.start - b.start).flatMap((c) => c.segs.filter(([a, z]) => z > now && a < to).map(([a, z]) => ({ ...clip(a, z), cwoNo: c.cwoNo, step: c.name, stepAr: c.nameAr }))),
    down: plan.stops.filter((x) => x.machine && x.id === m.id && x.to > now && x.from < to).map((x) => ({ ...clip(x.from, x.to), reason: x.scenario ? 'Stopped in this scenario' : null, reasonAr: null })),
  }));
  for (const m of plant.machines) {
    const runs = runsBy.get(m.id);
    const at = layout.machines[m.code];
    if (!runs?.length || !at) continue;
    const rot = ((at.r ?? 0) * Math.PI) / 180;
    const pos = { x: round2(at.x - Math.cos(rot) * 2.1), z: round2(at.z - Math.sin(rot) * 2.1) };
    const work = runs.flatMap((c) => c.segs.map(([a, z]) => ({ from: Math.max(a, now), to: Math.min(z, to), unitId: null, machineId: m.id, label: c.name, labelAr: c.nameAr, subject: c.cwoNo, type: 'DIRECT', pos }))).filter((x) => x.to > x.from).sort((a, b) => a.from - b.from);
    if (!work.length) continue;
    const present = presence(work);
    people.push({
      id: `crew:${m.code}`, no: m.code, name: m.name, nameAr: m.nameAr, department: 'COPPER', home: m.areaId ? areaById.get(m.areaId)?.code ?? null : null, homePos: pos,
      in: present[0]?.from ?? null, out: present[present.length - 1]?.to ?? null, present, crew: true, station: null, machine: m.code,
      work: work.map((x) => ({ ...x, from: iso(x.from), to: iso(x.to) })),
    });
  }

  // ── what the plan expects to happen, in order
  const stationById = new Map(plant.stations.map((s) => [s.id, s]));
  for (const x of plan.stops) {
    const area = x.machine ? plant.machines.find((m) => m.id === x.id)?.areaId : stationById.get(x.id)?.areaId;
    const code = area ? areaById.get(area)?.code ?? null : null;
    if (x.scenario && within(x.from) && x.from > now) events.push({ t: iso(x.from), kind: 'down', subject: x.code, machineId: x.machine ? x.id : null, area: code });
    if (within(x.to)) events.push({ t: iso(x.to), kind: 'up', subject: x.code, machineId: x.machine ? x.id : null, area: code });
  }
  const serialOf = new Map(plan.jobs.filter((j) => j.unitId).map((j) => [j.unitId!, j.serial]));
  for (const h of plan.holds) if (within(h.to) && serialOf.has(h.unitId)) events.push({ t: iso(h.to), kind: 'release', subject: serialOf.get(h.unitId)!, text: h.reason === 'scenario' ? null : h.reason, unitId: h.unitId });
  for (const s of plan.steps) {
    const j = jobOf.get(s.key);
    const type = s.areaId ? areaById.get(s.areaId)?.type : undefined;
    if (!j || (type !== 'HV_TEST' && type !== 'FAT')) continue;
    const area = areaById.get(s.areaId!)!.code;
    // the high voltage of the test bay is on while a test step runs
    if (type === 'HV_TEST') {
      if (s.start > now && s.start < to) events.push({ t: iso(s.start), kind: 'test', subject: j.serial, text: s.name, textAr: s.nameAr, unitId: idOf(j), area });
      else if (s.start <= now && s.end > now) events.push({ t: iso(now), kind: 'test', subject: j.serial, text: s.name, textAr: s.nameAr, unitId: idOf(j), area });
      if (s.end > now && s.end < to) events.push({ t: iso(s.end), kind: 'tested', subject: j.serial, text: s.name, textAr: s.nameAr, unitId: idOf(j), area });
    } else if (within(s.start) && s.start > now) events.push({ t: iso(s.start), kind: 'fat', subject: j.serial, text: s.name, textAr: s.nameAr, unitId: idOf(j), area });
  }
  // an order is done when its last unit is; its planned end passes when it is not done by then
  const orders = new Map<string, { orderNo: string; finish: number; due: number | null; open: boolean }>();
  for (const j of plan.jobs) {
    const o = orders.get(j.orderId) ?? { orderNo: j.orderNo, finish: 0, due: j.due, open: false };
    if (j.finish) { o.finish = Math.max(o.finish, j.finish); o.open = true; }
    o.due ??= j.due;
    orders.set(j.orderId, o);
  }
  for (const o of orders.values()) {
    if (!o.open) continue;
    if (within(o.finish)) events.push({ t: iso(o.finish), kind: 'order', subject: o.orderNo, text: o.due == null ? null : String(Math.max(0, Math.ceil((o.finish - o.due) / DAY))) });
    if (o.due != null && o.due > now && o.due < Math.min(o.finish, to)) events.push({ t: iso(o.due), kind: 'due', subject: o.orderNo });
  }
  events.sort((a, b) => a.t.localeCompare(b.t));

  const today = cal.windows(firstDay);
  return {
    forecast: true, date: day(firstDay), first: day(firstDay), span: lastDay - firstDay + 1, timeZone: plant.timeZone, from: iso(now), to: iso(to), live: false,
    shift: today.length ? { start: iso(today[0][0]), end: iso(today[today.length - 1][1]) } : null,
    shifts, days: [], units, people, machines, events,
  };
}
