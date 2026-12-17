'use client';

/**
 * Digital twin of the whole plant (level T1, live status).
 *
 * The plant in 3D: every area on the plant layout, every unit where it
 * stands and as what it is at that point of its route, the crews, machines
 * with their work, cranes, terminals, cameras and restricted zones. It
 * refreshes every 5 seconds. From here a reader can go to any area, find a
 * unit, see what needs attention, walk through the plant, run it on a wall
 * screen, replay any day, move a unit and edit the layout or import the
 * approved drawing.
 */
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTheme } from 'next-themes';
import {
  ArrowBigDown, ArrowBigLeft, ArrowBigRight, ArrowBigUp, Box, Building2, Camera, Cog, Footprints, HardHat, History, Info, Layers as LayersIcon, LayoutGrid, Map as MapIcon,
  Maximize, Minimize, MonitorSmartphone, Move, Palette, PencilRuler, Play, Radio, RotateCcw, RotateCw, Search, Square, Tag as TagIcon, X,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useAction } from '@/lib/actions';
import { fmtDate, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Empty, Loading, Mono } from '@/components/swg/ui';
import {
  byFlow, type ColorMode, type TwinAlert, type TwinLayout, type TwinPick, type TwinReplay, type TwinState,
} from '@/components/twin/types';
import { indexReplay, jobsOf, liveFrame, replayFrame } from '@/components/twin/frame';
import { DEFAULT_LAYERS, type CamProbe, type Layers, type TwinView } from '@/components/twin/plant-scene';
import {
  AlertsList, AreaCard, CameraCard, Legend, MachineCard, PersonCard, ReplayPersonCard, ReplayUnitCard, Stat, StationCard, UnitCard, fmtTime, setPlantZone,
} from '@/components/twin/panels';
import { EventList, ReplayBar } from '@/components/twin/replay-bar';
import { Minimap } from '@/components/twin/minimap';

const PlantScene = dynamic(() => import('@/components/twin/plant-scene'), { ssr: false, loading: () => <div className="h-full grid place-items-center"><Loading /></div> });
const LayoutEditor = dynamic(() => import('@/components/twin/layout-editor'), { ssr: false, loading: () => <div className="h-full grid place-items-center"><Loading /></div> });

type Go = TwinView extends infer V ? (V extends { key: number } ? Omit<V, 'key'> : never) : never;
type Tab = 'overview' | 'alerts' | 'selection';
const PREFS = 'swg360-twin';

export default function TwinPage() {
  return <Suspense fallback={<div className="h-[60vh] grid place-items-center"><Loading /></div>}><Twin /></Suspense>;
}

function Twin() {
  const { tx, pick, lang } = useTx();
  const { resolvedTheme } = useTheme();
  const sp = useSearchParams();
  const q = useQuery({ queryKey: ['twin'], queryFn: () => api.get<TwinState>('/twin'), refetchInterval: 5_000, retry: false });
  const data = q.data;
  const rev = data?.scene.layout.rev;
  const lay = useQuery({ queryKey: ['twin-layout', rev], queryFn: () => api.get<TwinLayout>('/twin/layout'), enabled: !!data, staleTime: Infinity, placeholderData: keepPreviousData });

  const [picked, setPicked] = useState<TwinPick | null>(null);
  const [view, setView] = useState<TwinView>({ key: 1, mode: 'plant' });
  const go = useCallback((v: Go) => setView((o) => ({ ...v, key: o.key + 1 }) as TwinView), []);
  const [layers, setLayers] = useState<Layers>(DEFAULT_LAYERS);
  const [mode, setMode] = useState<ColorMode>('status');
  const [tab, setTab] = useState<Tab>('overview');
  const [walk, setWalk] = useState(false);
  const [tour, setTour] = useState(false);
  const [tv, setTv] = useState(false);
  const [editor, setEditor] = useState(false);
  const [menu, setMenu] = useState<'layers' | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [method, setMethod] = useState<'' | 'CRANE' | 'TROLLEY'>('');
  const [target, setTarget] = useState('');
  const [replayOn, setReplayOn] = useState(false);
  const [date, setDate] = useState<string | undefined>();
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(300);
  const keys = useRef(new Set<string>());
  const probe = useRef<CamProbe>({ x: 0, z: 0, yaw: 0, walk: false });
  const tRef = useRef(0);
  tRef.current = t;

  setPlantZone(data?.shift.timeZone);

  // viewer preferences stay on this browser
  useEffect(() => {
    try {
      const p = JSON.parse(window.localStorage.getItem(PREFS) ?? 'null') as { layers?: Partial<Layers>; mode?: ColorMode } | null;
      if (p?.layers) setLayers((l) => ({ ...l, ...p.layers }));
      if (p?.mode && ['status', 'job', 'progress', 'due'].includes(p.mode)) setMode(p.mode);
    } catch { /* nothing kept yet */ }
    if (sp.get('tv') === '1') { setTv(true); setTour(true); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { try { window.localStorage.setItem(PREFS, JSON.stringify({ layers, mode })); } catch { /* private window */ } }, [layers, mode]);

  // ── replay
  const rq = useQuery({ queryKey: ['twin-replay', date ?? 'today'], queryFn: () => api.get<TwinReplay>('/twin/replay', { params: date ? { date } : undefined }), enabled: replayOn, staleTime: 60_000, retry: false });
  const ix = useMemo(() => (rq.data ? indexReplay(rq.data) : null), [rq.data]);
  const day = ix?.from;
  useEffect(() => { if (ix) { setT(ix.start); setPlaying(true); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [day]);
  useEffect(() => {
    if (!replayOn || !playing || !ix) return;
    const id = window.setInterval(() => {
      const n = Math.min(ix.end, tRef.current + 100 * speed);
      setT(n);
      if (n >= ix.end) setPlaying(false);
    }, 100);
    return () => window.clearInterval(id);
  }, [replayOn, playing, speed, ix]);
  const replaying = replayOn && !!ix && !!rq.data;
  // what the page lays over the picture: the tool row on top, the legend, replay bar and small plan below
  const insets = useMemo(() => {
    const side = tv ? 24 : 20;
    // seen from above, the plan stands beside the small plan instead of under its corner
    const map = view.mode === 'top' ? 196 : 0;
    return { top: tv ? 116 : 64, bottom: tv ? 92 : replaying ? 136 : 108, left: side + (lang === 'ar' ? map : 0), right: side + (lang === 'ar' ? 0 : map) };
  }, [tv, replaying, view.mode, lang]);

  // ── the frame the scene draws
  const jobs = useMemo(() => [...new Set([...jobsOf(data), ...(rq.data && replayOn ? rq.data.units.map((u) => u.jobNo ?? '') : [])])].filter(Boolean).sort(), [data, rq.data, replayOn]);
  const frame = useMemo(() => {
    if (!data) return null;
    if (replaying && ix) {
      return replayFrame(ix, t, {
        mode, jobs,
        areaType: Object.fromEntries(data.areas.map((a) => [a.code, a.type])),
        machinePos: Object.fromEntries(data.machines.filter((m) => m.pos).map((m) => [m.id, m.pos!])),
        due: Object.fromEntries(data.units.map((u) => [u.id, u.plannedEnd])),
      });
    }
    return liveFrame(data, mode, jobs);
  }, [data, replaying, ix, t, mode, jobs]);

  const areaName = useCallback((code: string | null | undefined) => { const a = data?.areas.find((x) => x.code === code); return a ? pick(a) : code ?? '—'; }, [data, pick]);

  /** Select something and fly to it. */
  const locate = useCallback((p: TwinPick) => {
    setPicked(p); setTab('selection');
    if (!data || walk) return;
    if (p.kind === 'unit') return go({ mode: 'unit', unit: p.id });
    if (p.kind === 'area') return go({ mode: 'area', area: p.code });
    const pos = p.kind === 'machine' ? data.machines.find((m) => m.id === p.id)?.pos
      : p.kind === 'station' ? data.stations.find((s) => s.id === p.id)?.pos
      : p.kind === 'camera' ? data.cameras.find((c) => c.id === p.id)?.pos
      : frame?.people.find((x) => x.id === p.id);
    if (pos) go({ mode: 'point', x: pos.x, z: pos.z, dist: p.kind === 'person' ? 9 : 17 });
  }, [data, walk, go, frame]);
  const select = useCallback((p: TwinPick | null) => { setPicked(p); if (p) setTab('selection'); }, []);
  const locateAlert = (a: TwinAlert) => {
    if (a.target.kind === 'area') { if (a.target.area) locate({ kind: 'area', code: a.target.area }); }
    else locate({ kind: a.target.kind, id: a.target.id });
  };

  // ── moving a unit
  const move = useAction((v: { id: string; area?: string; slot?: string }) => api.post<{ serial: string; area: string; slot: string | null }>(`/twin/units/${v.id}/move`, { area: v.area, slot: v.slot, method: method || undefined }), {
    success: (r) => tx('{{serial}} moved to {{area}}', { serial: r.serial, area: `${areaName(r.area)}${r.slot ? ` ${r.slot}` : ''}` }),
    onDone: () => { setMoving(null); setTarget(''); },
  });

  // ── guided tour: the plant, then every area with something in it, then the plan
  const stops = useMemo<Go[]>(() => (data ? [{ mode: 'plant' }, ...byFlow(data.areas).filter((a) => a.units || a.attention || a.running).map((a) => ({ mode: 'area' as const, area: a.code })), { mode: 'top' }] : []), [data]);
  const stopsRef = useRef(stops);
  stopsRef.current = stops;
  const [stop, setStop] = useState(0);
  useEffect(() => {
    if (!tour) return;
    let i = 0;
    const step = () => {
      const list = stopsRef.current;
      if (!list.length) return;
      const s = list[i % list.length];
      go(s);
      setPicked(s.mode === 'area' ? { kind: 'area', code: s.area } : null);
      setStop(i % list.length);
      i += 1;
    };
    step();
    const id = window.setInterval(step, 11_000);
    return () => window.clearInterval(id);
  }, [tour, go]);

  // ── wall-screen mode
  const enterTv = () => { setTv(true); setTour(true); setWalk(false); setMoving(null); void document.documentElement.requestFullscreen?.().catch(() => undefined); };
  const exitTv = useCallback(() => { setTv(false); setTour(false); if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined); }, []);
  useEffect(() => {
    const on = () => { if (!document.fullscreenElement) { setTv(false); setTour(false); } };
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  // ── keys: walking, and Escape to leave whatever mode is on
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      const k = e.key.toLowerCase();
      if (k === 'escape') { if (moving) setMoving(null); else if (walk) setWalk(false); else if (tv) exitTv(); else setPicked(null); return; }
      if (walk) { keys.current.add(k); if (k.startsWith('arrow') || k === ' ') e.preventDefault(); }
    };
    const up = (e: KeyboardEvent) => { keys.current.delete(e.key.toLowerCase()); };
    const held = keys.current;
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); held.clear(); };
  }, [walk, moving, tv, exitTv]);

  if (q.isLoading) return <div className="h-[60vh] grid place-items-center"><Loading /></div>;
  if (q.isError || !data || !frame) return <div className="h-[60vh] grid place-items-center"><Empty>{tx('The digital twin needs production read access')}</Empty></div>;

  const dark = resolvedTheme === 'dark';
  const unit = picked?.kind === 'unit' ? data.units.find((u) => u.id === picked.id) : undefined;
  const area = picked?.kind === 'area' ? data.areas.find((a) => a.code === picked.code) : undefined;
  const station = picked?.kind === 'station' ? data.stations.find((s) => s.id === picked.id) : undefined;
  const machine = picked?.kind === 'machine' ? data.machines.find((m) => m.id === picked.id) : undefined;
  const person = picked?.kind === 'person' ? data.people.find((p) => p.id === picked.id) : undefined;
  const cam = picked?.kind === 'camera' ? data.cameras.find((c) => c.id === picked.id) : undefined;
  const movingUnit = moving ? data.units.find((u) => u.id === moving) : undefined;
  const alerts = data.alerts.filter((a) => a.severity !== 'info');
  const hot = alerts.filter((a) => a.severity === 'critical' || a.severity === 'high');
  const tourArea = tour && stops[stop]?.mode === 'area' ? data.areas.find((a) => a.code === (stops[stop] as { area: string }).area) : undefined;
  const src = data.scene.layout;

  if (editor && lay.data) {
    return (
      <div className="flex flex-col h-[calc(100vh-4rem)] min-h-[560px]">
        <LayoutEditor data={lay.data} dark={dark} onClose={() => setEditor(false)} />
      </div>
    );
  }

  return (
    <div className={cn('flex flex-col bg-background', tv ? 'fixed inset-0 z-[60]' : 'h-[calc(100vh-4rem)] min-h-[560px]')}>
      {!tv && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="mt-0.5 w-10 h-10 rounded-xl bg-brand-700/10 dark:bg-brand-400/10 border border-brand-700/15 flex items-center justify-center shrink-0"><Box className="w-5 h-5 text-brand-700 dark:text-brand-300" /></div>
            <div className="min-w-0">
              <h1 className="text-xl font-bold tracking-tight">{tx('Digital twin')} <span className="ms-1 align-middle rounded-md border px-1.5 py-0.5 text-[11px] font-semibold text-brand-700 dark:text-brand-300">{tx('Live')} · {data.scene.level}</span></h1>
              <p className="text-sm text-muted-foreground">{tx('The whole plant in 3D: every unit where it stands, crews, machines, cranes, tests and dispatch, from the live records')}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <HeadBtn active={replayOn} onClick={() => { setReplayOn((x) => !x); setMoving(null); if (replayOn) setPlaying(false); }} icon={History}>{tx('Replay a day')}</HeadBtn>
            {data.scene.canEdit && <HeadBtn onClick={() => { setEditor(true); setWalk(false); setTour(false); setMoving(null); }} icon={PencilRuler}>{tx('Plant layout')}</HeadBtn>}
            <HeadBtn onClick={enterTv} icon={Maximize}>{tx('Wall screen')}</HeadBtn>
          </div>
        </div>
      )}

      <div className={cn('flex-1 min-h-0 flex flex-col lg:flex-row', tv ? '' : 'gap-3 px-5 pb-5')}>
        {/* the buttons and panels on the picture stay above the labels drawn in it */}
        <div className={cn('relative isolate flex-1 min-h-[420px] overflow-hidden bg-muted/30 [&>div.absolute]:z-[60]', !tv && 'rounded-xl border')}>
          <PlantScene data={data} frame={frame} slots={lay.data?.slots ?? null} underlay={lay.data?.layout.underlay ?? []} dark={dark} lang={lang} picked={picked} onPick={select}
            view={view} layers={layers} walk={walk} keys={keys} probe={probe} moving={replaying ? null : moving} onMove={(a, s) => moving && move.mutate({ id: moving, area: a, slot: s })}
            onControl={() => { if (tour) setTour(false); }} insets={insets} />

          {/* top start: find and go */}
          {!tv && (
            <div className="absolute top-3 start-3 flex flex-wrap items-start gap-1.5 max-w-[calc(100%-14rem)]">
              <SearchBox data={data} onPick={locate} />
              <ViewBtn active={view.mode === 'plant' && !walk} onClick={() => { setWalk(false); go({ mode: 'plant' }); }} icon={Building2}>{tx('Whole plant')}</ViewBtn>
              <ViewBtn active={view.mode === 'top' && !walk} onClick={() => { setWalk(false); go({ mode: 'top' }); }} icon={MapIcon}>{tx('Plan view')}</ViewBtn>
              <select value={view.mode === 'area' ? view.area : ''} onChange={(e) => { if (e.target.value) { setWalk(false); locate({ kind: 'area', code: e.target.value }); } }}
                className={cn('h-8 max-w-[12rem] rounded-lg border bg-background/90 py-0 pl-2 pr-7 text-xs font-medium shadow-sm backdrop-blur-sm', view.mode === 'area' && 'border-brand-700 text-brand-700 dark:text-brand-300')} aria-label={tx('Go to an area')}>
                <option value="">{tx('Go to an area')}</option>
                {byFlow(data.areas).map((a) => <option key={a.code} value={a.code}>{pick(a)}{a.units ? ` (${a.units})` : ''}</option>)}
              </select>
            </div>
          )}

          {/* top end: state of the view and its tools */}
          <div className="absolute top-3 end-3 flex flex-col items-end gap-1.5">
            {!tv && (
              <div className="pointer-events-none rounded-lg bg-background/85 px-2.5 py-1.5 text-[11px] text-muted-foreground shadow backdrop-blur-sm">
                {replaying
                  ? <><span className="inline-block w-2 h-2 rounded-full me-1.5 align-middle bg-amber-500" />{tx('Replay')} · {fmtDate(`${rq.data!.date}T12:00:00Z`)} <span dir="ltr" className="font-mono">{fmtTime(t)}</span></>
                  : <><span className={cn('inline-block w-2 h-2 rounded-full me-1.5 align-middle', q.isFetching ? 'bg-amber-500' : 'bg-emerald-500')} />{tx('Live, every 5 s')} · <span dir="ltr" className="font-mono">{fmtTime(data.generatedAt, true)}</span></>}
              </div>
            )}
            {/* the bar for moving a unit takes this row while it is open */}
            <div className={cn('flex items-center gap-1 rounded-lg bg-background/85 p-1 shadow backdrop-blur-sm', movingUnit && !replaying && 'hidden')}>
              <Tool active={layers.labels} onClick={() => setLayers((l) => ({ ...l, labels: !l.labels }))} icon={TagIcon} title={tx('Labels')} />
              <div className="relative">
                <Tool active={menu === 'layers'} onClick={() => setMenu((m) => (m === 'layers' ? null : 'layers'))} icon={LayersIcon} title={tx('Layers')} />
                {menu === 'layers' && (
                  <div className="absolute end-0 top-9 z-20 w-56 rounded-lg border bg-background p-2 text-xs shadow-lg space-y-1">
                    {([['people', 'People'], ['cameras', 'Camera views'], ['positions', 'Unit positions'], ['fittings', 'Fittings and signs'], ['shell', 'Walls and roof'], ['tint', 'Area colours'], ['underlay', 'Drawing lines']] as Array<[keyof Layers, string]>).map(([k, l]) => (
                      <label key={k} className={cn('flex items-center gap-2 rounded px-1.5 py-1 hover:bg-muted/60 cursor-pointer', k === 'underlay' && !src.underlay && 'opacity-50')}>
                        <input type="checkbox" className="rounded" checked={layers[k]} onChange={() => setLayers((x) => ({ ...x, [k]: !x[k] }))} />{tx(l)}
                      </label>
                    ))}
                    <div className="border-t pt-1.5 mt-1">
                      <div className="px-1.5 pb-1 text-[11px] text-muted-foreground inline-flex items-center gap-1"><Palette className="w-3 h-3" />{tx('Colour the units by')}</div>
                      {([['status', 'Status'], ['job', 'Job'], ['progress', 'Progress'], ['due', 'Due date']] as Array<[ColorMode, string]>).map(([k, l]) => (
                        <label key={k} className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-muted/60 cursor-pointer"><input type="radio" name="twin-colour" checked={mode === k} onChange={() => setMode(k)} />{tx(l)}</label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <Tool active={walk} onClick={() => { setTour(false); setWalk((w) => !w); }} icon={Footprints} title={tx('Walk through the plant')} />
              <Tool active={tour} onClick={() => { setWalk(false); setTour((x) => !x); }} icon={tour ? Square : Play} title={tour ? tx('Stop the tour') : tx('Guided tour')} />
              {tv && <Tool onClick={exitTv} icon={Minimize} title={tx('Leave the wall screen')} />}
            </div>
          </div>

          {/* wall screen: plant name, time, key figures, what needs attention, the area on tour */}
          {tv && (
            <>
              <div className="pointer-events-none absolute top-3 start-3 max-w-[60%] rounded-xl bg-background/85 px-4 py-2.5 shadow backdrop-blur-sm">
                <div className="text-lg font-bold leading-tight">{(lang === 'ar' && data.scene.factoryAr) || data.scene.factory}</div>
                <div className="text-xs text-muted-foreground">{tx('Digital twin')} · <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 align-middle" /> {tx('Live')} · <span dir="ltr" className="font-mono">{fmtTime(data.generatedAt, true)}</span></div>
                <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                  <Figure v={data.kpis.unitsInWork} l={tx('Units in work')} />
                  <Figure v={data.kpis.running} l={tx('Steps running')} tone="good" />
                  <Figure v={data.kpis.onShift} l={tx('On shift')} />
                  <Figure v={data.kpis.onHold} l={tx('On hold')} tone={data.kpis.onHold ? 'bad' : undefined} />
                  <Figure v={data.kpis.late} l={tx('Late')} tone={data.kpis.late ? 'bad' : undefined} />
                  <Figure v={data.kpis.machinesDown} l={tx('Machines down')} tone={data.kpis.machinesDown ? 'bad' : undefined} />
                </div>
              </div>
              {hot.length > 0 && (
                <div className="absolute top-24 end-3 w-80 max-w-[40%] space-y-1.5">
                  <div className="rounded-md bg-rose-600 px-2 py-1 text-xs font-semibold text-white">{tx('Needs attention')} · {hot.length}</div>
                  <AlertsList alerts={hot.slice(0, 5)} onLocate={locateAlert} />
                </div>
              )}
              {tourArea && (
                <div className="pointer-events-none absolute bottom-3 start-3 w-[26rem] max-w-[55%] rounded-xl bg-background/90 px-4 py-3 shadow backdrop-blur-sm">
                  <div className="text-base font-bold">{pick(tourArea)}</div>
                  <div className="mt-1.5 grid grid-cols-3 gap-2">
                    {tourArea.facts.slice(0, 3).map((f) => <div key={f.k}><div className="text-[11px] leading-tight text-muted-foreground">{tx(f.k)}</div><div className="font-mono text-lg font-bold" dir="ltr">{f.v}</div></div>)}
                  </div>
                </div>
              )}
            </>
          )}

          {/* moving a unit */}
          {movingUnit && !replaying && (
            <div className="absolute top-14 inset-x-0 flex justify-center px-3">
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/60 bg-background/95 px-3 py-2 text-xs shadow-lg backdrop-blur-sm">
                <Move className="w-4 h-4 text-amber-600" />
                <span>{tx('Moving')} <Mono className="text-xs font-semibold">{movingUnit.serial}</Mono>: {tx('click a free position on the floor, or send it to')}</span>
                <select value={target} onChange={(e) => setTarget(e.target.value)} className="h-7 max-w-[13rem] rounded-md border bg-background py-0 pl-2 pr-7 text-xs" aria-label={tx('Area')}>
                  <option value="">{tx('Area')}</option>
                  {byFlow(data.areas).filter((a) => a.code !== (movingUnit.area ?? '')).map((a) => <option key={a.code} value={a.code}>{pick(a)}</option>)}
                </select>
                <select value={method} onChange={(e) => setMethod(e.target.value as typeof method)} className="h-7 rounded-md border bg-background py-0 pl-2 pr-7 text-xs" aria-label={tx('Moved with')}>
                  <option value="">{tx('Moved with')}</option><option value="CRANE">{tx('Crane')}</option><option value="TROLLEY">{tx('Trolley')}</option>
                </select>
                <button disabled={!target || move.isPending} onClick={() => move.mutate({ id: movingUnit.id, area: target })} className="h-7 rounded-md bg-brand-700 px-2.5 font-medium text-white disabled:opacity-50">{tx('Send')}</button>
                <button onClick={() => setMoving(null)} className="h-7 rounded-md border px-2 hover:bg-muted">{tx('Cancel')}</button>
              </div>
            </div>
          )}

          {/* bottom: legend, replay or walking controls, small plan */}
          <div className="pointer-events-none absolute bottom-3 inset-x-3 flex items-end justify-between gap-3">
            <div className={cn('min-w-0 max-w-[38%] hidden', !replayOn && 'md:block')}>{!(tv && tourArea) && <Legend mode={mode} jobs={jobs} replay={replaying} />}</div>
            <div className={cn('pointer-events-auto flex min-w-0 flex-col items-center gap-2', replayOn && 'flex-1 max-w-[780px]')}>
              {walk && <WalkPad keys={keys} />}
              {replayOn && <ReplayBar replay={rq.data} ix={ix} t={t} setT={(v) => { setT(v); }} playing={playing} setPlaying={setPlaying} speed={speed} setSpeed={setSpeed} setDate={(d) => { setPlaying(false); setDate(d); }}
                onLive={() => { setReplayOn(false); setPlaying(false); }} areaName={areaName} loading={rq.isLoading} onEvent={(e) => { setPlaying(false); setT(+new Date(e.t) + 1000); if (e.unitId) locate({ kind: 'unit', id: e.unitId }); else if (e.machineId) locate({ kind: 'machine', id: e.machineId }); else if (e.area) locate({ kind: 'area', code: e.area }); }} />}
              {replayOn && rq.isError && <div className="rounded-md bg-rose-600 px-2 py-1 text-xs text-white">{tx('That day cannot be replayed')}</div>}
            </div>
            <div className="pointer-events-auto hidden sm:block"><Minimap data={data} frame={frame} probe={probe} picked={picked} people={layers.people} onGo={(x, z) => { setWalk(false); go({ mode: 'point', x, z, dist: 34 }); }} /></div>
          </div>
        </div>

        {!tv && (
          <aside className="lg:w-[360px] shrink-0 rounded-xl border bg-card flex flex-col min-h-0 max-h-[50vh] lg:max-h-none">
            <div className="flex border-b text-xs font-medium">
              {([['overview', tx('Overview')], ['alerts', replaying ? tx('Events') : tx('Alerts')], ['selection', tx('Selection')]] as Array<[Tab, string]>).map(([k, l]) => (
                <button key={k} onClick={() => setTab(k)} className={cn('flex-1 px-2 py-2.5 border-b-2 -mb-px transition', tab === k ? 'border-brand-700 text-brand-700 dark:text-brand-300' : 'border-transparent text-muted-foreground hover:text-foreground')}>
                  {l}{k === 'alerts' && !replaying && alerts.length > 0 && <span className={cn('ms-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold text-white', hot.length ? 'bg-rose-600' : 'bg-amber-500')}>{alerts.length}</span>}
                  {k === 'alerts' && replaying && ix && <span className="ms-1.5 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-foreground">{ix.events.length}</span>}
                </button>
              ))}
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 text-sm">
              {tab === 'overview' && (
                <>
                  {replaying ? (
                    <div className="grid grid-cols-2 gap-2">
                      <Stat label={tx('Units on the floor')} value={frame.units.length} />
                      <Stat label={tx('Units in work')} value={frame.units.filter((u) => u.working).length} tone="good" />
                      <Stat label={tx('On hold')} value={frame.units.filter((u) => u.held).length} tone={frame.units.some((u) => u.held) ? 'bad' : undefined} />
                      <Stat label={tx('People on the floor')} value={frame.people.length} />
                      <Stat label={tx('Working now')} value={frame.people.filter((p) => p.state === 'working' || p.state === 'rework').length} tone="good" />
                      <Stat label={tx('Machines down')} value={Object.values(frame.machine).filter((s) => s === 'DOWN').length} tone={Object.values(frame.machine).some((s) => s === 'DOWN') ? 'bad' : undefined} />
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <Stat label={tx('Units in work')} value={data.kpis.unitsInWork} />
                        <Stat label={tx('Steps running')} value={data.kpis.running} tone="good" />
                        <Stat label={tx('On hold')} value={data.kpis.onHold} tone={data.kpis.onHold ? 'bad' : undefined} />
                        <Stat label={tx('Late')} value={data.kpis.late} tone={data.kpis.late ? 'bad' : undefined} />
                        <Stat label={tx('Andon calls')} value={data.kpis.openAndon} tone={data.kpis.openAndon ? 'bad' : undefined} />
                        <Stat label={tx('Machines down')} value={data.kpis.machinesDown} tone={data.kpis.machinesDown ? 'bad' : undefined} />
                        <Stat label={tx('On shift')} value={data.kpis.onShift} />
                        <Stat label={tx('Working now')} value={data.kpis.working} tone="good" />
                      </div>
                      <div>
                        <div className="flex justify-between text-[11px] text-muted-foreground"><span>{tx('Shift')} <span dir="ltr" className="font-mono">{fmtTime(data.shift.start)}–{fmtTime(data.shift.end)}</span></span><span>{data.shift.working ? `${data.shift.elapsedPct}%` : tx('Outside working hours')}</span></div>
                        <div className="mt-1 h-1.5 rounded bg-muted overflow-hidden"><div className="h-full bg-brand-700" style={{ width: `${data.shift.working ? data.shift.elapsedPct : 0}%` }} /></div>
                      </div>
                    </>
                  )}
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{tx('Areas')}</div>
                    {byFlow(data.areas).map((a) => {
                      const n = frame.units.filter((u) => u.area === a.code).length;
                      return (
                        <button key={a.code} onClick={() => locate({ kind: 'area', code: a.code })} className={cn('w-full flex items-center justify-between rounded-md border px-2.5 py-1.5 text-start hover:bg-muted/50', !replaying && a.attention > 0 && 'border-rose-500/40')}>
                          <span className="truncate">{pick(a)}</span>
                          <span className="flex items-center gap-2 text-xs shrink-0">
                            {n > 0 && <span className="font-mono">{n} ▣</span>}
                            {!replaying && a.people > 0 && <span className="font-mono text-muted-foreground inline-flex items-center gap-0.5">{a.people}<HardHat className="w-3 h-3" /></span>}
                            {!replaying && a.energised && <span className="rounded bg-amber-500 px-1 text-black font-semibold">HV</span>}
                            {!replaying && a.attention > 0 && <span className="rounded bg-rose-600 px-1.5 text-white font-semibold">{a.attention}</span>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="rounded-md bg-muted/50 p-2.5 text-[11px] text-muted-foreground flex gap-2">
                    <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      {src.source === 'dxf' ? tx('Layout from the imported drawing {{file}}.', { file: src.file ?? '' }) : src.source === 'editor' ? tx('Layout as set in the layout editor.') : tx('Default layout: the bay order of the client layout, each bay sized by its m². Import the approved drawing (DXF) to place every area where it really is.')}
                      {' '}{tx('The look of the building and equipment is drawn by the system; a site scan can replace it later.')}
                    </span>
                  </div>
                </>
              )}

              {tab === 'alerts' && (replaying && ix
                ? <EventList ix={ix} t={t} areaName={areaName} onEvent={(e) => { setPlaying(false); setT(+new Date(e.t) + 1000); if (e.unitId) locate({ kind: 'unit', id: e.unitId }); else if (e.machineId) locate({ kind: 'machine', id: e.machineId }); else if (e.area) locate({ kind: 'area', code: e.area }); }} />
                : <AlertsList alerts={data.alerts} onLocate={locateAlert} />)}

              {tab === 'selection' && (
                picked?.kind === 'unit' && replaying && ix ? <ReplayUnitCard id={picked.id} replay={rq.data!} ix={ix} t={t} frame={frame} areaName={areaName} onClose={() => setPicked(null)} onZoom={() => go({ mode: 'unit', unit: picked.id })} />
                : picked?.kind === 'person' && replaying ? <ReplayPersonCard id={picked.id} replay={rq.data!} t={t} onClose={() => setPicked(null)} />
                : unit ? <UnitCard unit={unit} data={data} onClose={() => setPicked(null)} onZoom={() => go({ mode: 'unit', unit: unit.id })} onMove={data.scene.canMove && !replaying ? () => { setWalk(false); setTour(false); setTarget(''); setMoving(unit.id); if (unit.slot) go({ mode: 'area', area: unit.slot.area }); } : undefined} />
                : area ? <AreaCard area={area} data={data} frame={frame} live={!replaying} canEdit={data.scene.canEdit} onClose={() => setPicked(null)} onPick={locate} onZoom={() => go({ mode: 'area', area: area.code })} />
                : station ? <StationCard station={station} areaName={areaName(station.area)} onClose={() => setPicked(null)} onPick={locate} />
                : machine ? <MachineCard machine={machine} status={frame.machine[machine.id] ?? machine.status} areaName={areaName(machine.area)} live={!replaying} onClose={() => setPicked(null)} />
                : person ? <PersonCard person={person} areaName={areaName(person.area)} onClose={() => setPicked(null)} onPick={locate} />
                : cam ? <CameraCard cam={cam} areaName={areaName(cam.area)} onClose={() => setPicked(null)} />
                : (
                  <div className="space-y-3 text-xs text-muted-foreground">
                    <p>{tx('Click a unit, an area, a machine, a terminal, a person or a camera for its details and a link to its record.')}</p>
                    <ul className="space-y-1.5">
                      <li className="flex gap-2"><LayoutGrid className="w-3.5 h-3.5 shrink-0 mt-0.5" />{tx('Drag to turn, scroll to zoom, right-drag to pan.')}</li>
                      <li className="flex gap-2"><Footprints className="w-3.5 h-3.5 shrink-0 mt-0.5" />{tx('Walk mode: W A S D or the arrows to walk, drag to look around, Shift to go faster.')}</li>
                      <li className="flex gap-2"><Cog className="w-3.5 h-3.5 shrink-0 mt-0.5" />{tx('A trolley before a machine is a busbar set waiting for it; a trolley after it is the set in work.')}</li>
                      <li className="flex gap-2"><MonitorSmartphone className="w-3.5 h-3.5 shrink-0 mt-0.5" />{tx('The lamp on a terminal is the state of its station; a beating red lamp is a hold, an andon call or a machine down.')}</li>
                      <li className="flex gap-2"><Camera className="w-3.5 h-3.5 shrink-0 mt-0.5" />{tx('Turn on Camera views in Layers to see what each camera covers.')}</li>
                      <li className="flex gap-2"><Radio className="w-3.5 h-3.5 shrink-0 mt-0.5" />{tx('People stand at the unit or machine they are booked on. It is a position by task, not tracking.')}</li>
                    </ul>
                  </div>
                )
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────── parts

function HeadBtn({ active, onClick, icon: Icon, children }: { active?: boolean; onClick: () => void; icon: React.ElementType; children: React.ReactNode }) {
  return <button onClick={onClick} className={cn('inline-flex items-center gap-1.5 rounded-lg border px-2.5 h-8 text-xs font-medium transition', active ? 'bg-amber-500 text-black border-amber-500' : 'hover:bg-muted')}><Icon className="w-3.5 h-3.5" />{children}</button>;
}

function ViewBtn({ active, onClick, icon: Icon, children }: { active: boolean; onClick: () => void; icon: React.ElementType; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={cn('inline-flex items-center gap-1.5 rounded-lg border px-2.5 h-8 text-xs font-medium shadow-sm backdrop-blur-sm transition', active ? 'bg-brand-700 text-white border-brand-700' : 'bg-background/90 hover:bg-muted')}>
      <Icon className="w-3.5 h-3.5" />{children}
    </button>
  );
}

function Tool({ active, onClick, icon: Icon, title }: { active?: boolean; onClick: () => void; icon: React.ElementType; title: string }) {
  return <button onClick={onClick} title={title} aria-label={title} aria-pressed={active} className={cn('grid h-7 w-7 place-items-center rounded-md transition', active ? 'bg-brand-700 text-white' : 'hover:bg-muted')}><Icon className="w-4 h-4" /></button>;
}

function Figure({ v, l, tone }: { v: number; l: string; tone?: 'good' | 'bad' }) {
  return <span className="inline-flex items-baseline gap-1.5"><span className={cn('font-mono text-2xl font-bold tabular-nums', tone === 'bad' && 'text-rose-600', tone === 'good' && 'text-emerald-600')}>{v}</span><span className="text-xs text-muted-foreground">{l}</span></span>;
}

/** Find a unit by serial, tag, job, order or project; a machine, terminal, person, camera or area by code or name. */
function SearchBox({ data, onPick }: { data: TwinState; onPick: (p: TwinPick) => void }) {
  const { tx, pick } = useTx();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const index = useMemo(() => {
    const rows: Array<{ key: string; pick: TwinPick; a: string; b: string; hay: string; icon: React.ElementType }> = [];
    for (const u of data.units) rows.push({ key: `u${u.id}`, pick: { kind: 'unit', id: u.id }, a: u.serial, b: `${u.tag} · ${u.jobNo ?? u.orderNo}`, hay: [u.serial, u.tag, u.jobNo, u.orderNo, u.project?.code, u.project?.name].join(' ').toLowerCase(), icon: Box });
    for (const m of data.machines) rows.push({ key: `m${m.id}`, pick: { kind: 'machine', id: m.id }, a: m.code, b: pick(m), hay: [m.code, m.name, m.nameAr].join(' ').toLowerCase(), icon: Cog });
    for (const s of data.stations) rows.push({ key: `s${s.id}`, pick: { kind: 'station', id: s.id }, a: s.code, b: pick(s), hay: [s.code, s.name, s.nameAr].join(' ').toLowerCase(), icon: MonitorSmartphone });
    for (const p of data.people) rows.push({ key: `p${p.id}`, pick: { kind: 'person', id: p.id }, a: pick(p), b: p.no, hay: [p.no, p.name, p.nameAr].join(' ').toLowerCase(), icon: HardHat });
    for (const a of data.areas) rows.push({ key: `a${a.code}`, pick: { kind: 'area', code: a.code }, a: a.code, b: pick(a), hay: [a.code, a.name, a.nameAr].join(' ').toLowerCase(), icon: LayoutGrid });
    for (const c of data.cameras) rows.push({ key: `c${c.id}`, pick: { kind: 'camera', id: c.id }, a: c.code, b: c.name, hay: [c.code, c.name].join(' ').toLowerCase(), icon: Camera });
    return rows;
  }, [data, pick]);
  const hits = useMemo(() => { const k = text.trim().toLowerCase(); return k ? index.filter((r) => r.hay.includes(k)).slice(0, 8) : []; }, [text, index]);
  const choose = (p: TwinPick) => { onPick(p); setText(''); setOpen(false); };
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute start-2 top-2 w-4 h-4 text-muted-foreground" />
      <input value={text} onChange={(e) => { setText(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) choose(hits[0].pick); if (e.key === 'Escape') { setText(''); (e.target as HTMLInputElement).blur(); } }}
        placeholder={tx('Find a unit, machine or person')} aria-label={tx('Find a unit, job, machine, terminal, person or area')}
        className="h-8 w-64 max-w-[62vw] rounded-lg border bg-background/90 ps-8 pe-7 text-xs shadow-sm backdrop-blur-sm focus:outline-none focus:ring-2 focus:ring-brand-700/40" />
      {text && <button onClick={() => setText('')} className="absolute end-1.5 top-2 text-muted-foreground hover:text-foreground" aria-label={tx('Clear')}><X className="w-4 h-4" /></button>}
      {open && text.trim() && (
        <div className="absolute start-0 top-9 z-20 w-72 rounded-lg border bg-background p-1 text-xs shadow-lg">
          {hits.length ? hits.map((h) => (
            <button key={h.key} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(h.pick)} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-start hover:bg-muted/60">
              <h.icon className="w-3.5 h-3.5 shrink-0 text-muted-foreground" /><span className="font-mono font-semibold shrink-0" dir="ltr">{h.a}</span><span className="truncate text-muted-foreground">{h.b}</span>
            </button>
          )) : <div className="px-2 py-2 text-muted-foreground">{tx('Nothing on the floor matches')}</div>}
        </div>
      )}
    </div>
  );
}

/** On-screen keys for walking on a touch screen; the keyboard works the same. */
function WalkPad({ keys }: { keys: React.MutableRefObject<Set<string>> }) {
  const { tx } = useTx();
  const hold = (k: string) => ({
    onPointerDown: (e: React.PointerEvent) => { e.preventDefault(); keys.current.add(k); },
    onPointerUp: () => { keys.current.delete(k); }, onPointerLeave: () => { keys.current.delete(k); }, onPointerCancel: () => { keys.current.delete(k); },
  });
  const btn = 'grid h-9 w-9 place-items-center rounded-lg border bg-background/90 shadow-sm backdrop-blur-sm active:bg-brand-700 active:text-white select-none touch-none';
  return (
    <div className="flex flex-col items-center gap-1.5" dir="ltr">
      <div className="whitespace-nowrap rounded-md bg-background/85 px-2 py-1 text-[11px] text-muted-foreground shadow backdrop-blur-sm" dir="auto">{tx('Walking: W A S D or arrows, drag to look, Shift to go faster, Esc to leave')}</div>
      <div className="flex items-end gap-1">
        <button className={btn} {...hold('q')} aria-label={tx('Turn left')}><RotateCcw className="w-4 h-4" /></button>
        <div className="flex flex-col items-center gap-1">
          <button className={btn} {...hold('w')} aria-label={tx('Forward')}><ArrowBigUp className="w-4 h-4" /></button>
          <div className="flex gap-1">
            <button className={btn} {...hold('a')} aria-label={tx('Step left')}><ArrowBigLeft className="w-4 h-4" /></button>
            <button className={btn} {...hold('s')} aria-label={tx('Back')}><ArrowBigDown className="w-4 h-4" /></button>
            <button className={btn} {...hold('d')} aria-label={tx('Step right')}><ArrowBigRight className="w-4 h-4" /></button>
          </div>
        </div>
        <button className={btn} {...hold('e')} aria-label={tx('Turn right')}><RotateCw className="w-4 h-4" /></button>
      </div>
    </div>
  );
}
