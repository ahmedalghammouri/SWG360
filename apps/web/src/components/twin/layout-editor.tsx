'use client';

/**
 * Layout editor of the digital twin: the plan of the plant from above, in
 * metres. Drag an area to move it (what stands in it moves along) and its
 * handles to size it; drag machines and terminals to where they stand and
 * turn them; or import the approved drawing as DXF. Nothing changes for
 * anyone else until Save. The unit positions drawn are the ones the server
 * would give each area, asked for again as the plan changes.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, ArrowLeft, CheckCircle2, Cog, Download, FileUp, Info, Loader2, LocateFixed, Magnet, Maximize2, Minus, MonitorSmartphone, Plus, Redo2, RotateCcw, RotateCw,
  Save, Scaling, Undo2, XCircle,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useAction } from '@/lib/actions';
import { apiProblem, fmtDate, fmtNum, humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { Mono } from '@/components/swg/ui';
import { DxfDialog, metres, underlayPath } from './layout-import';
import { UNIT_FOOT, ZONE_COLOR, machineFoot, type LayoutArea, type PlantLayout, type SlotKind, type TwinLayout, type TwinPos, type TwinSlot } from './types';

type Pos = Required<TwinPos>;
interface Draft { areas: Record<string, LayoutArea>; machines: Record<string, Pos>; stations: Record<string, Pos>; h: number }
interface Change { areas?: Record<string, LayoutArea>; machines?: Record<string, Pos>; stations?: Record<string, Pos>; height?: number }
interface Preview { layout: PlantLayout; slots: Record<string, TwinSlot[]> }
type Sel = { kind: 'area' | 'machine' | 'station'; code: string };
type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
type Pt = { x: number; z: number };
type Drag =
  | { kind: 'pan'; sx: number; sy: number; cx: number; cz: number; moved: boolean }
  | { kind: 'area'; code: string; start: Pt; orig: LayoutArea; machines: Record<string, Pos>; stations: Record<string, Pos>; pushed: boolean }
  | { kind: 'size'; code: string; handle: Handle; orig: LayoutArea; pushed: boolean }
  | { kind: 'obj'; what: 'machine' | 'station'; code: string; start: Pt; orig: Pos; pushed: boolean }
  | { kind: 'turn'; what: 'machine' | 'station'; code: string; pushed: boolean };

const SLOT_TEXT: Record<SlotKind, string> = {
  'two-rows': 'Two rows facing a centre aisle',
  'one-row': 'One row along the area',
  side: 'A short row at one side',
  none: 'No unit positions',
};
const GRIDS = [0.1, 0.25, 0.5, 1];
const MIN_SIDE = 2;
const HANDLES: Array<[Handle, number, number]> = [['nw', 0, 0], ['n', 0.5, 0], ['ne', 1, 0], ['e', 1, 0.5], ['se', 1, 1], ['s', 0.5, 1], ['sw', 0, 1], ['w', 0, 0.5]];
const CURSOR: Record<Handle, string> = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' };

const r2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const norm = (deg: number) => ((Math.round(deg) % 360) + 360) % 360;

function fromLayout(l: PlantLayout): Draft {
  const pos = (all: Record<string, TwinPos>) => Object.fromEntries(Object.entries(all).map(([k, p]) => [k, { x: p.x, z: p.z, r: p.r ?? 0 }]));
  return {
    areas: Object.fromEntries(Object.entries(l.areas).map(([k, a]) => [k, { x: a.x, z: a.z, w: a.w, d: a.d, slots: a.slots }])),
    machines: pos(l.machines), stations: pos(l.stations), h: l.building.h,
  };
}
const stampOf = (l: PlantLayout) => `${l.source}|${l.updatedAt ?? ''}|${l.file?.importedAt ?? ''}|${Object.keys(l.areas).join(',')}`;
/** The widest stretch of [lo, hi] that the taken intervals leave free. */
function widestGap(lo: number, hi: number, taken: Array<[number, number]>): [number, number] {
  let best: [number, number] = [lo, lo], at = lo;
  for (const [s, e] of [...taken, [hi, hi] as [number, number]].sort((p, q) => p[0] - q[0])) {
    const to = Math.min(Math.max(s, lo), hi);
    if (to - at > best[1] - best[0]) best = [at, to];
    at = Math.max(at, Math.min(e, hi));
  }
  return best;
}
const sameRect = (a: LayoutArea | undefined, b: LayoutArea | undefined) => !!a && !!b && a.x === b.x && a.z === b.z && a.w === b.w && a.d === b.d && a.slots === b.slots;

/** What differs between the plan on the screen and the saved layout: only that is sent. */
function changeOf(d: Draft, base: PlantLayout): { change: Change; count: number } {
  const areas: Record<string, LayoutArea> = {};
  for (const [code, a] of Object.entries(d.areas)) if (!sameRect(a, base.areas[code])) areas[code] = a;
  const moved = (now: Record<string, Pos>, old: Record<string, TwinPos>) => {
    const out: Record<string, Pos> = {};
    for (const [code, p] of Object.entries(now)) {
      const o = old[code];
      if (!o || o.x !== p.x || o.z !== p.z || (o.r ?? 0) !== p.r) out[code] = p;
    }
    return out;
  };
  const machines = moved(d.machines, base.machines), stations = moved(d.stations, base.stations);
  const height = d.h !== base.building.h ? d.h : undefined;
  const change: Change = {};
  if (Object.keys(areas).length) change.areas = areas;
  if (Object.keys(machines).length) change.machines = machines;
  if (Object.keys(stations).length) change.stations = stations;
  if (height != null) change.height = height;
  return { change, count: Object.keys(areas).length + Object.keys(machines).length + Object.keys(stations).length + (height != null ? 1 : 0) };
}

/** The nearest edge of another area within reach of one of the moving edges. */
function magnet(edges: number[], targets: number[], reach: number): { off: number; line: number } | null {
  let best: { off: number; line: number } | null = null;
  for (const t of targets) for (const e of edges) {
    const off = t - e;
    if (Math.abs(off) <= reach && (!best || Math.abs(off) < Math.abs(best.off))) best = { off, line: t };
  }
  return best;
}

export default function LayoutEditor({ data, dark, onClose }: { data: TwinLayout; dark: boolean; onClose: () => void }) {
  const { tx, pick } = useTx();
  const qc = useQueryClient();
  const { toast } = useToast();

  // The layout as the server has it: replaced by what a save, an import or a reset gives back.
  const [server, setServer] = useState(data);
  const [hist, setHist] = useState(() => ({ past: [] as Draft[], now: fromLayout(data.layout), future: [] as Draft[] }));
  const draft = hist.now;
  const ro = !server.canEdit;

  const [sel, setSel] = useState<Sel | null>(null);
  const [grid, setGrid] = useState(0.5);
  const [snapOn, setSnapOn] = useState(true);
  const [show, setShow] = useState({ underlay: true, positions: true, objects: true });
  const [guides, setGuides] = useState<{ x?: number; z?: number }>({});
  const [dialog, setDialog] = useState<null | 'import' | 'reset' | 'leave'>(null);
  const [busy, setBusy] = useState<null | 'export' | 'reset'>(null);

  const wrap = useRef<HTMLDivElement>(null);
  const coords = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState({ cx: 50, cz: 50, k: 6 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const drag = useRef<Drag | null>(null);
  const lastEdit = useRef({ key: '', at: 0 });

  // ── history: every drag and every field is one step back
  const touch = useCallback((fn: (d: Draft) => Draft) => setHist((h) => ({ ...h, now: fn(h.now) })), []);
  const mark = useCallback(() => setHist((h) => ({ past: [...h.past.slice(-79), h.now], now: h.now, future: [] })), []);
  const edit = useCallback((fn: (d: Draft) => Draft, key?: string) => {
    const t = Date.now();
    const same = !!key && lastEdit.current.key === key && t - lastEdit.current.at < 1500;
    lastEdit.current = { key: key ?? '', at: t };
    if (!same) mark();
    touch(fn);
  }, [mark, touch]);
  const undo = useCallback(() => { lastEdit.current.key = ''; setHist((h) => (h.past.length ? { past: h.past.slice(0, -1), now: h.past[h.past.length - 1], future: [h.now, ...h.future] } : h)); }, []);
  const redo = useCallback(() => { lastEdit.current.key = ''; setHist((h) => (h.future.length ? { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1) } : h)); }, []);

  const { change, count } = useMemo(() => changeOf(draft, server.layout), [draft, server.layout]);
  const dirty = count > 0;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  const adopt = useCallback((r: TwinLayout) => {
    setServer(r);
    setHist({ past: [], now: fromLayout(r.layout), future: [] });
    lastEdit.current.key = '';
  }, []);

  // The layout changed on the server (someone else saved, or the drawing was imported): take it unless work is open here.
  useEffect(() => {
    if (stampOf(data.layout) === stampOf(server.layout)) return;
    if (dirtyRef.current) setServer(data);
    else adopt(data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // ── what stands in each area, so it moves with the area
  const members = useMemo(() => {
    const m: Record<string, { machines: string[]; stations: string[] }> = {};
    for (const a of server.areas) m[a.code] = { machines: [], stations: [] };
    for (const x of server.machines) if (x.area && m[x.area]) m[x.area].machines.push(x.code);
    for (const x of server.stations) if (x.area && m[x.area]) m[x.area].stations.push(x.code);
    return m;
  }, [server]);
  const floorMachines = useMemo(() => server.machines.filter((m) => m.type !== 'CRANE'), [server.machines]);
  const areaOf = useMemo(() => {
    const m: Record<string, string | null | undefined> = {};
    for (const x of server.machines) m[`machine:${x.code}`] = x.area;
    for (const x of server.stations) m[`station:${x.code}`] = x.area;
    return m;
  }, [server]);

  const pickOf = (d: Draft, all: 'machines' | 'stations', codes: string[]) => Object.fromEntries(codes.filter((c) => d[all][c]).map((c) => [c, d[all][c]]));
  /** The area at a new place, with its machines and terminals carried along from where they stood. */
  const moveArea = (d: Draft, code: string, x: number, z: number, from: { orig: LayoutArea; machines: Record<string, Pos>; stations: Record<string, Pos> }): Draft => {
    const dx = x - from.orig.x, dz = z - from.orig.z;
    const shift = (all: Record<string, Pos>, orig: Record<string, Pos>) => {
      const out = { ...all };
      for (const [k, p] of Object.entries(orig)) out[k] = { ...p, x: r2(p.x + dx), z: r2(p.z + dz) };
      return out;
    };
    return { ...d, areas: { ...d.areas, [code]: { ...d.areas[code], x: r2(x), z: r2(z) } }, machines: shift(d.machines, from.machines), stations: shift(d.stations, from.stations) };
  };
  const setArea = (code: string, patch: Partial<LayoutArea>, key: string) => edit((d) => {
    const cur = d.areas[code];
    if (!cur) return d;
    if (patch.x != null || patch.z != null) {
      const m = members[code] ?? { machines: [], stations: [] };
      return moveArea(d, code, Math.max(0, patch.x ?? cur.x), Math.max(0, patch.z ?? cur.z), { orig: cur, machines: pickOf(d, 'machines', m.machines), stations: pickOf(d, 'stations', m.stations) });
    }
    const next = { ...cur, ...patch };
    next.w = r2(Math.max(MIN_SIDE, next.w));
    next.d = r2(Math.max(MIN_SIDE, next.d));
    return { ...d, areas: { ...d.areas, [code]: next } };
  }, `area:${code}:${key}`);
  const setObj = (what: 'machine' | 'station', code: string, patch: Partial<Pos>, key: string) => edit((d) => {
    const all = what === 'machine' ? 'machines' : 'stations';
    const cur = d[all][code];
    if (!cur) return d;
    const next = { ...cur, ...patch };
    return { ...d, [all]: { ...d[all], [code]: { x: r2(Math.max(0, next.x)), z: r2(Math.max(0, next.z)), r: norm(next.r) } } };
  }, `${what}:${code}:${key}`);

  // ── plan size and view
  const ext = useMemo(() => {
    const rs = Object.values(draft.areas);
    return { w: r2(Math.max(1, ...rs.map((r) => r.x + r.w))), d: r2(Math.max(1, ...rs.map((r) => r.z + r.d))) };
  }, [draft.areas]);
  const extRef = useRef(ext);
  extRef.current = ext;

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro_ = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro_.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro_.disconnect();
  }, []);

  const fit = useCallback(() => {
    const el = wrap.current;
    if (!el || !el.clientWidth) return;
    const e = extRef.current;
    const pad = 56;
    const k = clamp(Math.min((el.clientWidth - pad * 2) / e.w, (el.clientHeight - pad * 2) / e.d), 1.2, 160);
    setView({ cx: e.w / 2, cz: e.d / 2, k });
  }, []);
  const fitted = useRef(false);
  useEffect(() => { if (!fitted.current && size.w > 0 && size.h > 0) { fitted.current = true; fit(); } }, [size, fit]);

  const zoomBy = useCallback((f: number) => setView((v) => ({ ...v, k: clamp(v.k * f, 1.2, 160) })), []);
  /** Bring a box of the plan into the picture; nothing moves when all of it already shows at a workable size. */
  const reveal = useCallback((x: number, z: number, w: number, d: number) => {
    const el = wrap.current;
    if (!el) return;
    const W = el.clientWidth, H = el.clientHeight;
    setView((v) => {
      const inside = (Math.abs(x - v.cx) + w / 2) * v.k <= W / 2 - 8 && (Math.abs(z - v.cz) + d / 2) * v.k <= H / 2 - 8;
      const small = Math.max(w, d) * v.k < 44;
      if (inside && !small) return v;
      const whole = clamp(Math.min((W - 96) / w, (H - 96) / d), 1.2, 160);
      return { cx: x, cz: z, k: small ? clamp(Math.min(W / (w * 4), H / (d * 4)), v.k, 40) : Math.min(v.k, whole) };
    });
  }, []);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const b = el.getBoundingClientRect();
      const px = e.clientX - b.left - b.width / 2, py = e.clientY - b.top - b.height / 2;
      const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016));
      // the point of the plan under the pointer stays under it
      setView((v) => { const k = clamp(v.k * f, 1.2, 160); return { k, cx: v.cx + px / v.k - px / k, cz: v.cz + py / v.k - py / k }; });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const toPlan = useCallback((e: { clientX: number; clientY: number }): Pt => {
    const el = wrap.current, v = viewRef.current;
    if (!el) return { x: 0, z: 0 };
    const b = el.getBoundingClientRect();
    return { x: v.cx + (e.clientX - b.left - b.width / 2) / v.k, z: v.cz + (e.clientY - b.top - b.height / 2) / v.k };
  }, []);
  /** A length of n pixels on the screen, in metres of the plan. */
  const px = (n: number) => n / view.k;

  // ── pointer: move, size, turn, pan
  const begin = (e: React.PointerEvent, d: Drag, s: Sel | null) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (s) setSel(s);
    if (ro && d.kind !== 'pan') return;
    wrap.current?.setPointerCapture(e.pointerId);
    drag.current = d;
  };
  const snapTo = (v: number, free: boolean) => (free || !snapOn ? r2(v) : r2(Math.round(v / grid) * grid));

  const onMove = (e: React.PointerEvent) => {
    const p = toPlan(e);
    if (coords.current) coords.current.textContent = `X ${p.x.toFixed(2)} · Z ${p.z.toFixed(2)} m`;
    const g = drag.current;
    if (!g) return;
    const free = e.altKey;
    const v = viewRef.current, d = draftRef.current;
    const step = () => { if (g.kind !== 'pan' && !g.pushed) { mark(); g.pushed = true; } };

    if (g.kind === 'pan') {
      const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
      if (!g.moved && Math.hypot(dx, dy) < 4) return;
      g.moved = true;
      setView((o) => ({ ...o, cx: g.cx - dx / o.k, cz: g.cz - dy / o.k }));
      return;
    }
    const others = Object.entries(d.areas).filter(([c]) => c !== (g.kind === 'area' || g.kind === 'size' ? g.code : '')).map(([, r]) => r);
    const xs = [0, ...others.flatMap((r) => [r.x, r.x + r.w])], zs = [0, ...others.flatMap((r) => [r.z, r.z + r.d])];
    const reach = Math.min(1.5, 9 / v.k);
    const gd: { x?: number; z?: number } = {};

    if (g.kind === 'area') {
      let x = g.orig.x + p.x - g.start.x, z = g.orig.z + p.z - g.start.z;
      if (!free && snapOn) {
        const mx = magnet([x, x + g.orig.w], xs, reach), mz = magnet([z, z + g.orig.d], zs, reach);
        if (mx) { x += mx.off; gd.x = mx.line; } else x = snapTo(x, false);
        if (mz) { z += mz.off; gd.z = mz.line; } else z = snapTo(z, false);
      }
      x = r2(Math.max(0, x)); z = r2(Math.max(0, z));
      const cur = d.areas[g.code];
      setGuides(gd);
      if (!cur || (cur.x === x && cur.z === z)) return;
      step();
      touch((o) => moveArea(o, g.code, x, z, g));
      return;
    }
    if (g.kind === 'size') {
      const o = g.orig;
      let x0 = o.x, x1 = o.x + o.w, z0 = o.z, z1 = o.z + o.d;
      const edge = (val: number, targets: number[], axis: 'x' | 'z') => {
        if (free || !snapOn) return val;
        const m = magnet([val], targets, reach);
        if (m) { gd[axis] = m.line; return val + m.off; }
        return snapTo(val, false);
      };
      if (g.handle.includes('w')) x0 = clamp(edge(p.x, xs, 'x'), 0, x1 - MIN_SIDE);
      if (g.handle.includes('e')) x1 = Math.max(edge(p.x, xs, 'x'), x0 + MIN_SIDE);
      if (g.handle.includes('n')) z0 = clamp(edge(p.z, zs, 'z'), 0, z1 - MIN_SIDE);
      if (g.handle.includes('s')) z1 = Math.max(edge(p.z, zs, 'z'), z0 + MIN_SIDE);
      const next = { x: r2(x0), z: r2(z0), w: r2(x1 - x0), d: r2(z1 - z0) };
      const cur = d.areas[g.code];
      setGuides(gd);
      if (!cur || (cur.x === next.x && cur.z === next.z && cur.w === next.w && cur.d === next.d)) return;
      step();
      touch((s) => ({ ...s, areas: { ...s.areas, [g.code]: { ...s.areas[g.code], ...next } } }));
      return;
    }
    const all = g.what === 'machine' ? 'machines' : 'stations';
    const cur = d[all][g.code];
    if (!cur) return;
    if (g.kind === 'obj') {
      const x = Math.max(0, snapTo(g.orig.x + p.x - g.start.x, free)), z = Math.max(0, snapTo(g.orig.z + p.z - g.start.z, free));
      if (cur.x === x && cur.z === z) return;
      step();
      touch((s) => ({ ...s, [all]: { ...s[all], [g.code]: { ...s[all][g.code], x, z } } }));
      return;
    }
    // turn: the handle sits at the front (the operator side of a machine, the screen of a terminal)
    const phi = (Math.atan2(p.z - cur.z, p.x - cur.x) * 180) / Math.PI;
    const raw = g.what === 'machine' ? phi + 180 : phi - 90;
    const r = norm(free ? raw : Math.round(raw / 15) * 15);
    if (cur.r === r) return;
    step();
    touch((s) => ({ ...s, [all]: { ...s[all], [g.code]: { ...s[all][g.code], r } } }));
  };
  const onUp = (e: React.PointerEvent) => {
    const g = drag.current;
    drag.current = null;
    if (wrap.current?.hasPointerCapture(e.pointerId)) wrap.current.releasePointerCapture(e.pointerId);
    setGuides({});
    if (g?.kind === 'pan' && !g.moved) setSel(null);
  };

  // ── what the server would make of the plan: unit positions, and anything it refuses
  const key = useMemo(() => JSON.stringify(change), [change]);
  const [preview, setPreview] = useState<{ key: string; data: Preview | null; error: string | null }>({ key: '{}', data: null, error: null });
  useEffect(() => {
    if (!dirty || ro) { setPreview({ key, data: null, error: null }); return; }
    let off = false;
    const id = window.setTimeout(() => {
      api.post<Preview>('/twin/layout/preview', change)
        .then((r) => { if (!off) setPreview({ key, data: r, error: null }); })
        .catch((e) => { if (!off) setPreview({ key, data: null, error: apiProblem(e).message }); });
    }, 280);
    return () => { off = true; window.clearTimeout(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ro]);
  const slotsOf = useCallback((code: string): TwinSlot[] | null => {
    const r = draft.areas[code];
    if (preview.data && sameRect(preview.data.layout.areas[code], r)) return preview.data.slots[code] ?? [];
    if (sameRect(server.layout.areas[code], r)) return server.slots[code] ?? [];
    return null;
  }, [draft.areas, preview.data, server]);

  // ── actions
  const save = useAction((c: Change) => api.put<TwinLayout>('/twin/layout', c), { success: tx('Plant layout saved'), onDone: adopt });
  const discard = () => { mark(); touch(() => fromLayout(server.layout)); };
  const leave = () => (dirty ? setDialog('leave') : onClose());
  const refresh = async () => {
    const fresh = await api.get<TwinLayout>('/twin/layout');
    adopt(fresh);
    fitted.current = false;
    setSize((s) => ({ ...s }));
    qc.invalidateQueries({ refetchType: 'active' });
  };
  const exportDxf = async () => {
    setBusy('export');
    try {
      const blob = await api.blob('/twin/layout/export');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'swg360-plant-layout.dxf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) {
      toast({ title: tx(apiProblem(e).message), variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };
  const resetLayout = async () => {
    setBusy('reset');
    try {
      await api.delete('/twin/layout');
      await refresh();
      setSel(null);
      setDialog(null);
      toast({ title: tx('Default layout restored'), variant: 'success' });
    } catch (e) {
      toast({ title: tx(apiProblem(e).message), variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  // ── keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (dialog || (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable))) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && k === 'y') { e.preventDefault(); redo(); return; }
      if (mod && k === 's') { e.preventDefault(); if (!ro && dirtyRef.current) document.getElementById('twin-layout-save')?.click(); return; }
      if (mod) return;
      if (k === 'escape') { setSel(null); return; }
      if (k === 'f') { fit(); return; }
      if (k === '+' || k === '=') { zoomBy(1.25); return; }
      if (k === '-') { zoomBy(0.8); return; }
      if (!sel || ro) return;
      const stepBy = (e.shiftKey ? 5 : 1) * (snapOn ? grid : 0.05);
      const dx = k === 'arrowleft' ? -stepBy : k === 'arrowright' ? stepBy : 0, dz = k === 'arrowup' ? -stepBy : k === 'arrowdown' ? stepBy : 0;
      if (dx || dz) {
        e.preventDefault();
        const d = draftRef.current;
        if (sel.kind === 'area') { const a = d.areas[sel.code]; if (a) setArea(sel.code, { x: r2(a.x + dx), z: r2(a.z + dz) }, 'nudge'); }
        else { const o = d[sel.kind === 'machine' ? 'machines' : 'stations'][sel.code]; if (o) setObj(sel.kind, sel.code, { x: o.x + dx, z: o.z + dz }, 'nudge'); }
        return;
      }
      if (k === 'r' && sel.kind !== 'area') {
        const o = draftRef.current[sel.kind === 'machine' ? 'machines' : 'stations'][sel.code];
        if (o) setObj(sel.kind, sel.code, { r: o.r + (e.shiftKey ? -90 : 90) }, 'turn');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, ro, dialog, grid, snapOn, members]);

  // ── drawing helpers
  const c = dark
    ? { bg: '#0b1220', floor: '#111a2e', line: '#cbd5e1', text: '#f1f5f9', dim: '#94a3b8', minor: 'rgba(148,163,184,.09)', major: 'rgba(148,163,184,.2)', underlay: 'rgba(148,163,184,.5)', slot: 'rgba(148,163,184,.6)', machine: '#475569', station: '#0ea5e9' }
    : { bg: '#f1f5f9', floor: '#ffffff', line: '#0f172a', text: '#0f172a', dim: '#64748b', minor: 'rgba(15,23,42,.06)', major: 'rgba(15,23,42,.14)', underlay: 'rgba(71,85,105,.5)', slot: 'rgba(71,85,105,.55)', machine: '#94a3b8', station: '#0284c7' };
  const vb = size.w ? { x: view.cx - size.w / 2 / view.k, z: view.cz - size.h / 2 / view.k, w: size.w / view.k, h: size.h / view.k } : { x: 0, z: 0, w: 100, h: 100 };

  const gridLines = useMemo(() => {
    const stepM = view.k >= 14 ? 1 : view.k >= 4 ? 5 : 10;
    const big = stepM === 1 ? 5 : stepM === 5 ? 10 : 50;
    let minor = '', major = '';
    const isBig = (n: number) => Math.abs(n / big - Math.round(n / big)) < 1e-6;
    for (let x = Math.ceil(vb.x / stepM) * stepM; x <= vb.x + vb.w; x += stepM) { const s = `M${x} ${vb.z}V${vb.z + vb.h}`; if (isBig(x)) major += s; else minor += s; }
    for (let z = Math.ceil(vb.z / stepM) * stepM; z <= vb.z + vb.h; z += stepM) { const s = `M${vb.x} ${z}H${vb.x + vb.w}`; if (isBig(z)) major += s; else minor += s; }
    return { minor, major };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, size]);
  const underlay = useMemo(() => underlayPath(server.layout.underlay), [server.layout.underlay]);
  const scale = useMemo(() => { const want = 130 / view.k; return [100, 50, 20, 10, 5, 2, 1, 0.5].find((n) => n <= want) ?? 0.5; }, [view.k]);

  const areas = useMemo(() => server.areas.filter((a) => draft.areas[a.code]).sort((a, b) => draft.areas[b.code].w * draft.areas[b.code].d - draft.areas[a.code].w * draft.areas[a.code].d), [server.areas, draft.areas]);
  const slotLayer = useMemo(() => {
    if (!show.positions) return null;
    const hw = UNIT_FOOT.w / 2, hd = UNIT_FOOT.d / 2;
    return areas.map((a) => (slotsOf(a.code) ?? []).map((s) => (
      <g key={`${a.code}${s.id}`} transform={`translate(${s.x} ${s.z}) rotate(${(-s.facing * 180) / Math.PI})`}>
        <rect x={-hw} y={-hd} width={UNIT_FOOT.w} height={UNIT_FOOT.d} fill="none" stroke={c.slot} strokeWidth={1} vectorEffect="non-scaling-stroke" />
        <line x1={-hw} y1={hd} x2={hw} y2={hd} stroke="#f59e0b" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </g>
    )));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areas, slotsOf, show.positions, dark]);

  // ── checks
  const checks = useMemo(() => {
    const out: Array<{ tone: 'bad' | 'warn' | 'info'; text: string; sel?: Sel; fix?: () => void }> = [];
    if (preview.error) out.push({ tone: 'bad', text: tx(preview.error) });
    const list = server.areas.filter((a) => draft.areas[a.code]);
    for (let i = 0; i < list.length; i += 1) for (let j = i + 1; j < list.length; j += 1) {
      const A = draft.areas[list[i].code], B = draft.areas[list[j].code];
      const ow = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x), od = Math.min(A.z + A.d, B.z + B.d) - Math.max(A.z, B.z);
      if (ow > 0.05 && od > 0.05 && ow * od >= 0.5) out.push({ tone: 'warn', text: tx('{{a}} and {{b}} overlap by {{m2}} m²', { a: list[i].code, b: list[j].code, m2: fmtNum(ow * od, ow * od < 10 ? 1 : 0) }), sel: { kind: 'area', code: list[j].code } });
    }
    const outside = (what: 'machine' | 'station', code: string, p: Pos | undefined) => {
      const ac = areaOf[`${what}:${code}`];
      const r = ac ? draft.areas[ac] : undefined;
      if (!p || !ac || !r) return;
      if (p.x >= r.x && p.x <= r.x + r.w && p.z >= r.z && p.z <= r.z + r.d) return;
      out.push({
        tone: 'warn', text: tx('{{code}} stands outside its area {{area}}', { code, area: ac }), sel: { kind: what, code },
        fix: () => setObj(what, code, { x: clamp(p.x, r.x + Math.min(1, r.w / 2), r.x + r.w - Math.min(1, r.w / 2)), z: clamp(p.z, r.z + Math.min(1, r.d / 2), r.z + r.d - Math.min(1, r.d / 2)) }, 'inside'),
      });
    };
    for (const m of floorMachines) outside('machine', m.code, draft.machines[m.code]);
    for (const s of server.stations) outside('station', s.code, draft.stations[s.code]);
    for (const a of list) {
      const r = draft.areas[a.code];
      if (!a.areaM2) continue;
      const pct = ((r.w * r.d) / a.areaM2 - 1) * 100;
      if (Math.abs(pct) > 10) out.push({ tone: 'info', text: tx(pct > 0 ? '{{a}} is {{pct}}% larger than its listed {{m2}} m²' : '{{a}} is {{pct}}% smaller than its listed {{m2}} m²', { a: a.code, pct: Math.abs(pct).toFixed(0), m2: fmtNum(a.areaM2) }), sel: { kind: 'area', code: a.code } });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, server, preview.error, floorMachines, areaOf, tx]);

  const select = (s: Sel) => {
    setSel(s);
    if (s.kind === 'area') { const r = draft.areas[s.code]; if (r) reveal(r.x + r.w / 2, r.z + r.d / 2, r.w, r.d); }
    else { const p = draft[s.kind === 'machine' ? 'machines' : 'stations'][s.code]; if (p) reveal(p.x, p.z, 10, 10); }
  };

  const selArea = sel?.kind === 'area' ? server.areas.find((a) => a.code === sel.code) : undefined;
  const selRect = selArea ? draft.areas[selArea.code] : undefined;
  const selObj = sel && sel.kind !== 'area' ? (sel.kind === 'machine' ? server.machines : server.stations).find((x) => x.code === sel.code) : undefined;
  const selPos = sel && sel.kind !== 'area' ? draft[sel.kind === 'machine' ? 'machines' : 'stations'][sel.code] : undefined;
  const src = server.layout;
  const floorM2 = Object.values(draft.areas).reduce((s, r) => s + r.w * r.d, 0);
  const labelFs = px(10.5);
  const showLabels = view.k >= 5;

  return (
    <div className="flex flex-1 min-h-0 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4 pb-3">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={leave} title={tx('Back to the twin')} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border hover:bg-muted"><ArrowLeft className="w-4 h-4 rtl:rotate-180" /></button>
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight">{tx('Plant layout')}</h1>
            <p className="text-sm text-muted-foreground">
              {src.source === 'dxf' ? tx('From the drawing {{file}}', { file: src.file?.name ?? 'DXF' }) : src.source === 'editor' ? tx('As set in this editor') : tx('Default layout: the bay order of the client layout, each bay sized by its m²')}
              {src.updatedAt && <> · <bdi>{fmtDate(src.updatedAt, true)}</bdi>{src.updatedBy ? ` · ${src.updatedBy}` : ''}</>}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {dirty && <span className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs font-medium text-amber-700 dark:text-amber-300">{tx('{{n}} change(s) not saved', { n: count })}</span>}
          {!ro && <IconBtn onClick={undo} disabled={!hist.past.length} title={`${tx('Undo')} (Ctrl+Z)`} icon={Undo2} />}
          {!ro && <IconBtn onClick={redo} disabled={!hist.future.length} title={`${tx('Redo')} (Ctrl+Y)`} icon={Redo2} />}
          {!ro && <Button variant="outline" size="sm" onClick={() => setDialog('import')}><FileUp />{tx('Import drawing (DXF)')}</Button>}
          <Button variant="outline" size="sm" onClick={exportDxf} disabled={busy === 'export'} title={dirty ? tx('The download holds the saved layout: save first to include your changes') : tx('The layout as a DXF drawing in metres: edit it in CAD and import it again')}>
            {busy === 'export' ? <Loader2 className="animate-spin" /> : <Download />}{tx('Download DXF')}
          </Button>
          {!ro && !server.isDefault && <Button variant="outline" size="sm" onClick={() => setDialog('reset')}><RotateCcw />{tx('Default layout')}</Button>}
          {!ro && dirty && <Button variant="outline" size="sm" onClick={discard}>{tx('Discard changes')}</Button>}
          {!ro && (
            <Button id="twin-layout-save" size="sm" onClick={() => save.mutate(change)} disabled={!dirty || save.isPending || !!preview.error}>
              {save.isPending ? <Loader2 className="animate-spin" /> : <Save />}{tx('Save layout')}
            </Button>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3 px-5 pb-5">
        <div
          ref={wrap}
          className="relative flex-1 min-h-[340px] overflow-hidden rounded-xl border touch-none select-none"
          style={{ background: c.bg, cursor: 'grab' }}
          onPointerDown={(e) => begin(e, { kind: 'pan', sx: e.clientX, sy: e.clientY, cx: view.cx, cz: view.cz, moved: false }, null)}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onPointerLeave={() => { if (coords.current && !drag.current) coords.current.textContent = ''; }}
        >
          <svg className="absolute inset-0 h-full w-full" viewBox={`${vb.x} ${vb.z} ${vb.w} ${vb.h}`} preserveAspectRatio="none" direction="ltr">
            <path d={gridLines.minor} fill="none" stroke={c.minor} strokeWidth={1} vectorEffect="non-scaling-stroke" />
            <path d={gridLines.major} fill="none" stroke={c.major} strokeWidth={1} vectorEffect="non-scaling-stroke" />
            <rect x={0} y={0} width={ext.w} height={ext.d} fill={c.floor} fillOpacity={0.9} stroke={c.line} strokeWidth={2.5} vectorEffect="non-scaling-stroke" pointerEvents="none" />
            {show.underlay && underlay && <path d={underlay} fill="none" stroke={c.underlay} strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" />}

            {areas.map((a) => {
              const r = draft.areas[a.code];
              const on = sel?.kind === 'area' && sel.code === a.code;
              const col = ZONE_COLOR[a.type] ?? '#64748b';
              // the code as large as the area allows, the name and the size under it only where they fit,
              // and all of it clear of the unit positions: along the aisle between two rows, beside a single row
              const long = r.d >= r.w;
              const turned = r.d > r.w * 1.6 && (r.w < 14 || r.slots === 'two-rows');
              let room = (turned ? r.d : r.w) * 0.9, tall = (turned ? r.w : r.d) * 0.9;
              let cx = r.x + r.w / 2, cz = r.z + r.d / 2;
              if (r.slots === 'two-rows') {
                const aisle = Math.max(3, (long ? r.w : r.d) - 10.6) * 0.9;
                if (long !== turned) room = Math.min(room, aisle); else tall = Math.min(tall, aisle);
              } else if (r.slots === 'one-row') {
                const strip = Math.max(2, (long ? r.w : r.d) / 2 - 1.2);
                if (long) cx = r.x + strip / 2; else cz = r.z + strip / 2;
                if (long !== turned) room = Math.min(room, strip * 0.9); else tall = Math.min(tall, strip * 0.9);
              }
              const name = pick(a, 'name');
              const size = `${metres(r.w)} × ${metres(r.d)} m · ${fmtNum(r.w * r.d)} m²`;
              const fit = () => {
                const fs = Math.max(px(9), Math.min(4.2, tall * 0.3, room / (a.code.length * 0.62)));
                const nameFs = Math.min(fs * 0.44, room / (name.length * 0.5)), sizeFs = Math.min(fs * 0.38, room / (size.length * 0.5));
                const lines = fs * 2.3 <= tall;
                const len = Math.max(a.code.length * 0.62 * fs, lines && nameFs >= px(7) ? name.length * 0.5 * nameFs : 0, lines && sizeFs >= px(6.5) ? size.length * 0.5 * sizeFs : 0);
                return { fs, nameFs, sizeFs, lines, len, high: lines ? fs * 2.3 : fs * 1.1 };
              };
              let f = fit();
              if (show.objects || show.positions) {
                // in a shop the name moves to the widest stretch of floor that its machines and positions leave free
                const along = long === turned ? f.len : f.high, across = long === turned ? f.high : f.len;
                const at = long ? cz : cx, line = long ? cx : cz;
                const taken: Array<[number, number]> = [];
                const block = (x0: number, x1: number, z0: number, z1: number) => {
                  const [k0, k1] = long ? [x0, x1] : [z0, z1];
                  if (k1 > line - across / 2 && k0 < line + across / 2) taken.push(long ? [z0, z1] : [x0, x1]);
                };
                if (show.objects) for (const code of members[a.code]?.machines ?? []) {
                  const m = floorMachines.find((x) => x.code === code), p = draft.machines[code];
                  if (!m || !p) continue;
                  const half = Math.max(...machineFoot(m.type)) / 2;
                  const word = showLabels ? Math.max(half, m.code.length * labelFs * 0.33) : half;
                  block(p.x - word, p.x + word, p.z - (showLabels ? Math.min(half, px(40)) + px(5) + labelFs : half), p.z + half);
                }
                if (show.objects) for (const code of members[a.code]?.stations ?? []) {
                  const p = draft.stations[code];
                  const w = Math.max(0.7, px(11));
                  if (p) block(p.x - w / 2, p.x + w / 2, p.z - w / 2 - (view.k >= 9 ? px(5) + labelFs : 0), p.z + w);
                }
                if (show.positions && r.slots === 'side') for (const u of slotsOf(a.code) ?? []) block(u.x - 0.9, u.x + 0.9, u.z - 0.9, u.z + 0.9);
                if (taken.some(([s, e]) => e > at - along / 2 && s < at + along / 2)) {
                  const lo = long ? r.z : r.x;
                  const [g0, g1] = widestGap(lo, lo + (long ? r.d : r.w), taken);
                  if (g1 - g0 > 1.5) {
                    if (long) cz = (g0 + g1) / 2; else cx = (g0 + g1) / 2;
                    if (long === turned) room = Math.min(room, (g1 - g0) * 0.88); else tall = Math.min(tall, (g1 - g0) * 0.88);
                    f = fit();
                  }
                }
              }
              const { fs, nameFs, sizeFs, lines } = f;
              return (
                <g key={a.code}>
                  <rect
                    x={r.x} y={r.z} width={r.w} height={r.d} fill={col} fillOpacity={on ? 0.3 : 0.15} stroke={on ? '#f59e0b' : col} strokeWidth={on ? 3 : 1.75} vectorEffect="non-scaling-stroke"
                    style={{ cursor: ro ? 'pointer' : 'move' }}
                    onPointerDown={(e) => begin(e, { kind: 'area', code: a.code, start: toPlan(e), orig: r, machines: pickOf(draft, 'machines', members[a.code]?.machines ?? []), stations: pickOf(draft, 'stations', members[a.code]?.stations ?? []), pushed: false }, { kind: 'area', code: a.code })}
                  />
                  <g pointerEvents="none" transform={turned ? `rotate(-90 ${cx} ${cz})` : undefined}>
                    <text x={cx} y={cz + (lines ? -fs * 0.15 : fs * 0.35)} fontSize={fs} fontWeight={800} textAnchor="middle" fill={c.text}>{a.code}</text>
                    {lines && nameFs >= px(7) && <text x={cx} y={cz + fs * 0.5} fontSize={nameFs} textAnchor="middle" fill={c.text} opacity={0.85}>{name}</text>}
                    {lines && sizeFs >= px(6.5) && <text x={cx} y={cz + fs * 1.05} fontSize={sizeFs} textAnchor="middle" fill={c.dim} direction="ltr">{size}</text>}
                  </g>
                </g>
              );
            })}

            <g pointerEvents="none">{slotLayer}</g>

            {show.objects && floorMachines.map((m) => {
              const p = draft.machines[m.code];
              if (!p) return null;
              const on = sel?.kind === 'machine' && sel.code === m.code;
              const [dp, ln] = machineFoot(m.type);
              const hitW = Math.max(dp, px(16)), hitL = Math.max(ln, px(16));
              return (
                <g key={m.code} transform={`translate(${p.x} ${p.z}) rotate(${p.r})`} style={{ cursor: ro ? 'pointer' : 'move' }}
                  onPointerDown={(e) => begin(e, { kind: 'obj', what: 'machine', code: m.code, start: toPlan(e), orig: p, pushed: false }, { kind: 'machine', code: m.code })}>
                  <rect x={-hitW / 2} y={-hitL / 2} width={hitW} height={hitL} fill="transparent" />
                  <rect x={-dp / 2} y={-ln / 2} width={dp} height={ln} rx={0.12} fill={on ? '#f59e0b' : c.machine} fillOpacity={0.92} stroke={on ? '#b45309' : c.line} strokeWidth={on ? 2.5 : 1.25} vectorEffect="non-scaling-stroke" />
                  <line x1={-dp / 2} y1={-ln / 2} x2={-dp / 2} y2={ln / 2} stroke="#f59e0b" strokeWidth={3.5} vectorEffect="non-scaling-stroke" />
                  {(showLabels || on) && <text transform={`rotate(${-p.r})`} y={-Math.min(Math.max(dp, ln) / 2, px(40)) - px(5)} fontSize={labelFs} fontWeight={700} textAnchor="middle" fill={c.text} pointerEvents="none" direction="ltr">{m.code}</text>}
                </g>
              );
            })}
            {show.objects && server.stations.map((s) => {
              const p = draft.stations[s.code];
              if (!p) return null;
              const on = sel?.kind === 'station' && sel.code === s.code;
              const w = Math.max(0.7, px(11));
              return (
                <g key={s.code} transform={`translate(${p.x} ${p.z}) rotate(${p.r})`} style={{ cursor: ro ? 'pointer' : 'move' }}
                  onPointerDown={(e) => begin(e, { kind: 'obj', what: 'station', code: s.code, start: toPlan(e), orig: p, pushed: false }, { kind: 'station', code: s.code })}>
                  <rect x={-Math.max(w, px(16)) / 2} y={-Math.max(w, px(16)) / 2} width={Math.max(w, px(16))} height={Math.max(w, px(16))} fill="transparent" />
                  <rect x={-w / 2} y={-w / 2} width={w} height={w} rx={w * 0.18} fill={on ? '#f59e0b' : c.station} stroke={on ? '#b45309' : '#ffffff'} strokeWidth={on ? 2.5 : 1.25} vectorEffect="non-scaling-stroke" />
                  <path d={`M${-w * 0.28} ${w / 2}L0 ${w * 0.95}L${w * 0.28} ${w / 2}Z`} fill={on ? '#f59e0b' : c.station} />
                  {(view.k >= 9 || on) && <text transform={`rotate(${-p.r})`} y={-w / 2 - px(5)} fontSize={labelFs * 0.92} fontWeight={600} textAnchor="middle" fill={c.text} pointerEvents="none" direction="ltr">{s.code}</text>}
                </g>
              );
            })}

            {guides.x != null && <line x1={guides.x} y1={vb.z} x2={guides.x} y2={vb.z + vb.h} stroke="#ec4899" strokeWidth={1.25} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" pointerEvents="none" />}
            {guides.z != null && <line x1={vb.x} y1={guides.z} x2={vb.x + vb.w} y2={guides.z} stroke="#ec4899" strokeWidth={1.25} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" pointerEvents="none" />}

            {!ro && selRect && sel && HANDLES.map(([h, fx, fz]) => (
              <rect
                key={h} x={selRect.x + selRect.w * fx - px(5)} y={selRect.z + selRect.d * fz - px(5)} width={px(10)} height={px(10)} rx={px(2)}
                fill="#ffffff" stroke="#f59e0b" strokeWidth={2} vectorEffect="non-scaling-stroke" style={{ cursor: CURSOR[h] }}
                onPointerDown={(e) => begin(e, { kind: 'size', code: sel.code, handle: h, orig: selRect, pushed: false }, null)}
              />
            ))}
            {!ro && selPos && sel && sel.kind !== 'area' && (() => {
              const reachM = (sel.kind === 'machine' ? machineFoot(selObj?.type ?? '')[0] / 2 : Math.max(0.7, px(11)) / 2) + px(26);
              const a = ((sel.kind === 'machine' ? selPos.r + 180 : selPos.r + 90) * Math.PI) / 180;
              const hx = selPos.x + Math.cos(a) * reachM, hz = selPos.z + Math.sin(a) * reachM;
              return (
                <g>
                  <line x1={selPos.x} y1={selPos.z} x2={hx} y2={hz} stroke="#f59e0b" strokeWidth={1.5} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" pointerEvents="none" />
                  <circle cx={hx} cy={hz} r={px(7)} fill="#ffffff" stroke="#f59e0b" strokeWidth={2.5} vectorEffect="non-scaling-stroke" style={{ cursor: 'grab' }}
                    onPointerDown={(e) => begin(e, { kind: 'turn', what: sel.kind as 'machine' | 'station', code: sel.code, pushed: false }, null)} />
                </g>
              );
            })()}
          </svg>

          <div className="absolute start-3 top-3 flex flex-wrap items-center gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
            <div className="flex overflow-hidden rounded-lg border bg-background/95 shadow-sm">
              <MapBtn onClick={() => zoomBy(0.8)} title={tx('Zoom out')} icon={Minus} />
              <MapBtn onClick={() => zoomBy(1.25)} title={tx('Zoom in')} icon={Plus} />
              <MapBtn onClick={fit} title={`${tx('Whole plan')} (F)`} icon={Maximize2} />
            </div>
            {!ro && (
              <div className="flex items-center overflow-hidden rounded-lg border bg-background/95 shadow-sm">
                <MapBtn onClick={() => setSnapOn((x) => !x)} active={snapOn} title={tx('Snap to the grid and to the edges of other areas (hold Alt to place freely)')} icon={Magnet} />
                <select value={grid} onChange={(e) => setGrid(Number(e.target.value))} disabled={!snapOn} title={tx('Grid step')} className="h-8 border-0 border-s bg-transparent py-0 pl-1.5 pr-6 text-xs focus:ring-0 disabled:opacity-50" dir="ltr">
                  {GRIDS.map((g) => <option key={g} value={g}>{g} m</option>)}
                </select>
              </div>
            )}
            <div className="flex overflow-hidden rounded-lg border bg-background/95 text-xs shadow-sm">
              {!!underlay && <Toggle on={show.underlay} onClick={() => setShow((s) => ({ ...s, underlay: !s.underlay }))}>{tx('Drawing lines')}</Toggle>}
              <Toggle on={show.positions} onClick={() => setShow((s) => ({ ...s, positions: !s.positions }))}>{tx('Unit positions')}</Toggle>
              <Toggle on={show.objects} onClick={() => setShow((s) => ({ ...s, objects: !s.objects }))}>{tx('Machines and terminals')}</Toggle>
            </div>
          </div>

          <div className="pointer-events-none absolute bottom-3 start-3 flex items-center gap-2 text-[11px]">
            <span className="rounded-md border bg-background/90 px-2 py-1 font-mono tabular-nums text-muted-foreground" dir="ltr"><span ref={coords} /></span>
          </div>
          <div className="pointer-events-none absolute bottom-3 end-3 flex flex-col items-end gap-1 text-[11px] text-muted-foreground" dir="ltr">
            <div className="rounded-md border bg-background/90 px-2 py-1">
              <div className="border-x-2 border-b-2 border-foreground/70 h-1.5" style={{ width: scale * view.k }} />
              <div className="text-center font-mono tabular-nums">{scale} m</div>
            </div>
          </div>
          {!ro && <div className="pointer-events-none absolute bottom-3 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded-md border bg-background/90 px-2.5 py-1 text-[11px] text-muted-foreground 2xl:block">{tx('Drag to move · handles to size · wheel to zoom · drag the floor to pan · arrows nudge · R turns')}</div>}
        </div>

        <aside className="lg:w-[390px] shrink-0 space-y-3 overflow-y-auto lg:max-h-full">
          {ro && <Note tone="info">{tx('You can look at the plan and download it. Changing it needs the plant administration permission.')}</Note>}
          {server.isDefault && !dirty && <Note tone="info">{tx('This is the default layout. Import the approved drawing (DXF) to place every area where it really is, or shape the areas here.')}</Note>}

          {selArea && selRect && (
            <Panel title={<><Mono>{selArea.code}</Mono> {pick(selArea, 'name')}</>} sub={tx(humanize(selArea.type))} onClose={() => setSel(null)}>
              <div className="grid grid-cols-2 gap-2">
                <Num label={tx('From the left wall (X)')} unit="m" value={selRect.x} min={0} step={grid} disabled={ro} onChange={(v) => setArea(selArea.code, { x: v }, 'x')} />
                <Num label={tx('From the top wall (Z)')} unit="m" value={selRect.z} min={0} step={grid} disabled={ro} onChange={(v) => setArea(selArea.code, { z: v }, 'z')} />
                <Num label={tx('Width')} unit="m" value={selRect.w} min={MIN_SIDE} step={grid} disabled={ro} onChange={(v) => setArea(selArea.code, { w: v }, 'w')} />
                <Num label={tx('Depth')} unit="m" value={selRect.d} min={MIN_SIDE} step={grid} disabled={ro} onChange={(v) => setArea(selArea.code, { d: v }, 'd')} />
              </div>
              <label className="block">
                <span className="text-[11px] text-muted-foreground">{tx('How units stand in this area')}</span>
                <select value={selRect.slots} disabled={ro} onChange={(e) => setArea(selArea.code, { slots: e.target.value as SlotKind }, 'slots')} className="mt-0.5 h-9 w-full rounded-md border bg-background py-0 pl-2 pr-8 text-sm disabled:opacity-60">
                  {(Object.keys(SLOT_TEXT) as SlotKind[]).map((k) => <option key={k} value={k}>{tx(SLOT_TEXT[k])}</option>)}
                </select>
              </label>
              <div className="grid grid-cols-3 gap-2 text-sm">
                <Mini k={tx('Floor area')} v={<bdi>{fmtNum(selRect.w * selRect.d)} m²</bdi>} />
                <Mini k={tx('Listed area')} v={<bdi>{selArea.areaM2 ? `${fmtNum(selArea.areaM2)} m²` : '—'}</bdi>} tone={selArea.areaM2 && Math.abs((selRect.w * selRect.d) / selArea.areaM2 - 1) > 0.1 ? 'warn' : undefined} />
                <Mini k={tx('Unit positions')} v={(() => { const s = slotsOf(selArea.code); return s ? fmtNum(s.length) : '…'; })()} />
              </div>
              {!ro && !!selArea.areaM2 && Math.abs(selRect.w * selRect.d - selArea.areaM2) > 1 && (
                <button
                  onClick={() => setArea(selArea.code, selRect.d >= selRect.w ? { d: r2(selArea.areaM2! / selRect.w) } : { w: r2(selArea.areaM2! / selRect.d) }, 'm2')}
                  className="inline-flex items-center gap-1.5 rounded-md border px-2.5 h-8 text-xs font-medium hover:bg-muted"
                ><Scaling className="w-3.5 h-3.5" />{tx('Size it to the listed {{m2}} m²', { m2: fmtNum(selArea.areaM2) })}</button>
              )}
              <p className="text-xs text-muted-foreground">{tx('{{m}} machine(s) and {{t}} terminal(s) stand here and move with the area.', { m: members[selArea.code]?.machines.length ?? 0, t: members[selArea.code]?.stations.length ?? 0 })}</p>
            </Panel>
          )}

          {selObj && selPos && sel && sel.kind !== 'area' && (
            <Panel title={<><Mono>{selObj.code}</Mono> {pick(selObj, 'name')}</>} sub={`${tx(sel.kind === 'machine' ? 'Machine' : 'Terminal')} · ${tx(humanize(selObj.type))}${selObj.area ? ` · ${selObj.area}` : ''}`} onClose={() => setSel(null)}>
              <div className="grid grid-cols-3 gap-2">
                <Num label="X" unit="m" value={selPos.x} min={0} step={grid} disabled={ro} onChange={(v) => setObj(sel.kind as 'machine' | 'station', sel.code, { x: v }, 'x')} />
                <Num label="Z" unit="m" value={selPos.z} min={0} step={grid} disabled={ro} onChange={(v) => setObj(sel.kind as 'machine' | 'station', sel.code, { z: v }, 'z')} />
                <Num label={tx('Turned')} unit="°" value={selPos.r} step={15} disabled={ro} onChange={(v) => setObj(sel.kind as 'machine' | 'station', sel.code, { r: v }, 'r')} />
              </div>
              {!ro && (
                <div className="flex flex-wrap gap-1.5">
                  <button onClick={() => setObj(sel.kind as 'machine' | 'station', sel.code, { r: selPos.r - 90 }, 'turn')} className="inline-flex items-center gap-1.5 rounded-md border px-2.5 h-8 text-xs font-medium hover:bg-muted"><RotateCcw className="w-3.5 h-3.5" />{tx('Quarter turn left')}</button>
                  <button onClick={() => setObj(sel.kind as 'machine' | 'station', sel.code, { r: selPos.r + 90 }, 'turn')} className="inline-flex items-center gap-1.5 rounded-md border px-2.5 h-8 text-xs font-medium hover:bg-muted"><RotateCw className="w-3.5 h-3.5" />{tx('Quarter turn right')}</button>
                </div>
              )}
              <p className="text-xs text-muted-foreground">{sel.kind === 'machine' ? tx('The amber edge is the operator side. Drag the round handle to turn the machine.') : tx('The pointer shows where the screen faces. Drag the round handle to turn the terminal.')}</p>
            </Panel>
          )}

          {!sel && (
            <div className="rounded-lg border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
              <LocateFixed className="mx-auto mb-1.5 w-5 h-5" />
              {tx('Select an area, a machine or a terminal on the plan to see and set its place.')}
            </div>
          )}

          <Panel title={tx('Checks')} sub={checks.length ? undefined : tx('Nothing to fix')}>
            {!checks.length && <div className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="w-4 h-4 shrink-0" />{tx('No overlaps, and everything stands inside its area.')}</div>}
            {checks.map((k, i) => (
              <div key={i} className="flex items-start gap-2 text-[13px]">
                {k.tone === 'bad' ? <XCircle className="mt-0.5 w-4 h-4 shrink-0 text-rose-600" /> : k.tone === 'warn' ? <AlertTriangle className="mt-0.5 w-4 h-4 shrink-0 text-amber-500" /> : <Info className="mt-0.5 w-4 h-4 shrink-0 text-sky-500" />}
                <div className="min-w-0 flex-1">
                  {k.sel ? <button className="text-start hover:underline" onClick={() => select(k.sel!)}>{k.text}</button> : <span>{k.text}</span>}
                  {k.fix && !ro && <button onClick={k.fix} className="ms-2 rounded border px-1.5 py-0.5 text-[11px] font-medium hover:bg-muted">{tx('Bring it inside')}</button>}
                </div>
              </div>
            ))}
          </Panel>

          <Panel title={tx('The building')}>
            <div className="grid grid-cols-3 gap-2">
              <Mini k={tx('Width')} v={<bdi>{metres(ext.w)} m</bdi>} />
              <Mini k={tx('Depth')} v={<bdi>{metres(ext.d)} m</bdi>} />
              <Num label={tx('Height')} unit="m" value={draft.h} min={3} max={40} step={0.5} disabled={ro} onChange={(v) => edit((d) => ({ ...d, h: r2(clamp(v, 3, 40)) }), 'height')} />
            </div>
            <p className="text-xs text-muted-foreground">{tx('The walls follow the areas. Floor in areas: {{m2}} m².', { m2: fmtNum(floorM2) })}</p>
            {src.file && <p className="text-xs text-muted-foreground">{tx('Layout drawing')}: <Mono>{src.file.name}</Mono> · <bdi>{src.file.units}</bdi> · <bdi>{fmtDate(src.file.importedAt, true)}</bdi>{src.file.by ? ` · ${src.file.by}` : ''}</p>}
          </Panel>

          <Panel title={tx('Areas')} sub={String(server.areas.length)}>
            <div className="-mx-1 overflow-x-auto">
              <table className="w-full text-[12.5px]">
                <thead className="text-[11px] text-muted-foreground">
                  <tr><th className="px-1 py-1 text-start font-medium">{tx('Area')}</th><th className="px-1 py-1 text-end font-medium">{tx('Size')}</th><th className="px-1 py-1 text-end font-medium">m²</th><th className="px-1 py-1 text-end font-medium">{tx('Listed')}</th><th className="px-1 py-1 text-end font-medium">{tx('Positions')}</th></tr>
                </thead>
                <tbody>
                  {server.areas.map((a) => {
                    const r = draft.areas[a.code];
                    if (!r) return null;
                    const on = sel?.kind === 'area' && sel.code === a.code;
                    const off = a.areaM2 ? ((r.w * r.d) / a.areaM2 - 1) * 100 : null;
                    const n = slotsOf(a.code);
                    return (
                      <tr key={a.code} onClick={() => select({ kind: 'area', code: a.code })} className={cn('cursor-pointer border-t hover:bg-muted/60', on && 'bg-amber-500/10')}>
                        <td className="px-1 py-1.5"><span className="me-1.5 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: ZONE_COLOR[a.type] ?? '#64748b' }} /><Mono>{a.code}</Mono></td>
                        <td className="px-1 py-1.5 text-end font-mono tabular-nums"><bdi>{metres(r.w)}×{metres(r.d)}</bdi></td>
                        <td className="px-1 py-1.5 text-end font-mono tabular-nums">{fmtNum(r.w * r.d)}</td>
                        <td className={cn('px-1 py-1.5 text-end font-mono tabular-nums', off != null && Math.abs(off) > 10 ? 'text-amber-600' : 'text-muted-foreground')}>{a.areaM2 ? fmtNum(a.areaM2) : '—'}</td>
                        <td className="px-1 py-1.5 text-end font-mono tabular-nums">{n ? n.length || '—' : '…'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel title={tx('Machines and terminals')} sub={String(floorMachines.length + server.stations.length)}>
            <div className="flex flex-wrap gap-1">
              {floorMachines.map((m) => (
                <button key={m.code} title={pick(m, 'name')} onClick={() => select({ kind: 'machine', code: m.code })} className={cn('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-mono hover:bg-muted', sel?.kind === 'machine' && sel.code === m.code && 'border-amber-500 bg-amber-500/10')}><Cog className="w-3 h-3 text-muted-foreground" />{m.code}</button>
              ))}
              {server.stations.map((s) => (
                <button key={s.code} title={pick(s, 'name')} onClick={() => select({ kind: 'station', code: s.code })} className={cn('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-mono hover:bg-muted', sel?.kind === 'station' && sel.code === s.code && 'border-amber-500 bg-amber-500/10')}><MonitorSmartphone className="w-3 h-3 text-sky-600" />{s.code}</button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{tx('Overhead cranes run the length of their bay and follow it.')}</p>
          </Panel>
        </aside>
      </div>

      {dialog === 'import' && <DxfDialog plant={server} dark={dark} onClose={() => setDialog(null)} onDone={async (name) => { setDialog(null); setSel(null); await refresh(); toast({ title: tx('Layout taken from the drawing {{file}}', { file: name }), variant: 'success' }); }} />}
      {dialog === 'reset' && (
        <Dialog open onOpenChange={(o) => !o && !busy && setDialog(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader><DialogTitle>{tx('Go back to the default layout?')}</DialogTitle></DialogHeader>
            <p className="text-sm text-muted-foreground">{tx('The areas, machines and terminals go back to the default plan, and the imported drawing is no longer used. Units keep their area and take the positions of the default plan.')}</p>
            <DialogFooter className="gap-2 sm:space-x-0">
              <Button variant="outline" onClick={() => setDialog(null)} disabled={!!busy}>{tx('Cancel')}</Button>
              <Button variant="destructive" onClick={resetLayout} disabled={!!busy}>{busy === 'reset' ? <Loader2 className="animate-spin" /> : <RotateCcw />}{tx('Default layout')}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {dialog === 'leave' && (
        <Dialog open onOpenChange={(o) => !o && setDialog(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader><DialogTitle>{tx('Leave without saving?')}</DialogTitle></DialogHeader>
            <p className="text-sm text-muted-foreground">{tx('{{n}} change(s) not saved', { n: count })}</p>
            <DialogFooter className="gap-2 sm:space-x-0">
              <Button variant="outline" onClick={() => setDialog(null)}>{tx('Keep editing')}</Button>
              <Button variant="destructive" onClick={onClose}>{tx('Leave without saving')}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────── small parts

function IconBtn({ onClick, disabled, title, icon: Icon }: { onClick: () => void; disabled?: boolean; title: string; icon: React.ElementType }) {
  return <button onClick={onClick} disabled={disabled} title={title} aria-label={title} className="inline-flex h-8 w-8 items-center justify-center rounded-md border hover:bg-muted disabled:opacity-40 disabled:hover:bg-transparent"><Icon className="w-4 h-4" /></button>;
}
function MapBtn({ onClick, title, icon: Icon, active }: { onClick: () => void; title: string; icon: React.ElementType; active?: boolean }) {
  return <button onClick={onClick} title={title} aria-label={title} aria-pressed={active} className={cn('inline-flex h-8 w-8 items-center justify-center hover:bg-muted', active && 'bg-amber-500 text-black hover:bg-amber-400')}><Icon className="w-4 h-4" /></button>;
}
function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button onClick={onClick} aria-pressed={on} className={cn('h-8 border-s px-2 first:border-s-0', on ? 'bg-brand-700 text-white' : 'text-muted-foreground hover:bg-muted')}>{children}</button>;
}
function Panel({ title, sub, onClose, children }: { title: React.ReactNode; sub?: string; onClose?: () => void; children: React.ReactNode }) {
  const { tx } = useTx();
  return (
    <section className="space-y-2.5 rounded-lg border p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-semibold break-words">{title}</div>
          {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
        </div>
        {onClose && <button onClick={onClose} title={tx('Close')} className="shrink-0 text-muted-foreground hover:text-foreground"><XCircle className="w-4 h-4" /></button>}
      </div>
      {children}
    </section>
  );
}
function Note({ tone, children }: { tone: 'info' | 'warn'; children: React.ReactNode }) {
  return (
    <div className={cn('flex items-start gap-2 rounded-lg border px-3 py-2 text-[13px]', tone === 'warn' ? 'border-amber-500/30 bg-amber-500/5' : 'border-sky-500/30 bg-sky-500/5')}>
      <Info className={cn('mt-0.5 w-4 h-4 shrink-0', tone === 'warn' ? 'text-amber-500' : 'text-sky-500')} /><span>{children}</span>
    </div>
  );
}
function Mini({ k, v, tone }: { k: string; v: React.ReactNode; tone?: 'warn' }) {
  return (
    <div className="rounded-md border px-2 py-1.5">
      <div className="text-[11px] leading-tight text-muted-foreground">{k}</div>
      <div className={cn('font-semibold font-mono tabular-nums', tone === 'warn' && 'text-amber-600')}>{v}</div>
    </div>
  );
}

/** A number of metres or degrees: what is typed stays as typed until the field is left. */
function Num({ label, unit, value, onChange, step = 0.5, min, max, disabled }: { label: string; unit: string; value: number; onChange: (n: number) => void; step?: number; min?: number; max?: number; disabled?: boolean }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <label className="block min-w-0">
      <span className="block truncate text-[11px] text-muted-foreground" title={label}>{label}</span>
      <span className="relative mt-0.5 block" dir="ltr">
        <input
          type="number" inputMode="decimal" step={step} min={min} max={max} disabled={disabled}
          value={text ?? String(value)}
          onFocus={() => setText(String(value))}
          onBlur={() => setText(null)}
          onChange={(e) => {
            setText(e.target.value);
            const n = Number(e.target.value);
            if (e.target.value.trim() === '' || !Number.isFinite(n)) return;
            onChange(max != null || min != null ? clamp(n, min ?? -Infinity, max ?? Infinity) : n);
          }}
          className="h-9 w-full rounded-md border bg-background pl-2 pr-7 text-sm font-mono tabular-nums disabled:opacity-60 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-muted-foreground">{unit}</span>
      </span>
    </label>
  );
}
