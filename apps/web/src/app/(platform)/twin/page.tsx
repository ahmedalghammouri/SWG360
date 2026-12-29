'use client';

/**
 * Digital twin of the whole plant: live status (level T1), what-if
 * scenarios (T2) and the forecast of the days ahead (T3).
 *
 * The plant in 3D: every area on the plant layout, every unit where it
 * stands and as what it is at that point of its route, the crews, machines
 * with their work, cranes, terminals, cameras and restricted zones. It
 * follows the plant events as they happen (and reads every 5 seconds when the
 * live connection is down). From here a reader can go to any area, find a
 * unit, see what needs attention, walk through the plant, run it on a wall
 * screen, replay any day, move a unit and edit the layout or import the
 * approved drawing. The forecast plays the days ahead on the same floor:
 * when every order will finish, where work will wait, and what a change
 * (one more crew, overtime, a stop, a new order) would do to that.
 */
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTheme } from 'next-themes';
import {
  ArrowBigDown, ArrowBigLeft, ArrowBigRight, ArrowBigUp, Box, Building2, Camera, ChevronsUp, Cog, Footprints, HardHat, History, Info, Layers as LayersIcon, LayoutGrid, Map as MapIcon,
  Boxes, CalendarClock, Crosshair, Flame, Gauge, Home, Maximize, Minimize, MonitorSmartphone, Move, Palette, PencilRuler, Play, Radio, RotateCcw, RotateCw, Ruler, Search, Square, Tag as TagIcon, Undo2, X,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useAction } from '@/lib/actions';
import { useWebSocketStatus } from '@/hooks/use-websocket';
import Link from 'next/link';
import { apiProblem, fmtDate, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Empty, Loading, Mono } from '@/components/swg/ui';
import {
  byFlow, heatColor, heatText, type AreaMode, type ColorMode, type ForecastChange, type TwinAlert, type TwinForecast, type TwinLayout, type TwinModel, type TwinPick, type TwinReplay, type TwinState,
} from '@/components/twin/types';
import { advance, areaHeat, indexReplay, jobsOf, liveFrame, replayFrame } from '@/components/twin/frame';
import { DEFAULT_LAYERS, heatLabel, isDetail, type CamProbe, type Detail, type Layers, type Quality, type TwinView } from '@/components/twin/plant-scene';
import {
  AlertsList, AreaCard, CameraCard, Legend, MachineCard, PersonCard, ReplayPersonCard, ReplayUnitCard, Stat, StationCard, TeamCard, UnitCard, fmtDay, fmtTime, setPlantZone,
} from '@/components/twin/panels';
import { EventList, FORECAST_SPEEDS, ReplayBar, SPEEDS } from '@/components/twin/replay-bar';
import { RecordBar, RecordButton, RecordDialog, RecordFrame, useTwinRecorder } from '@/components/twin/record-control';
import { ForecastCrewCard, ForecastLoad, ForecastPanel, ForecastUnitCard, StationPlan } from '@/components/twin/forecast-panel';
import { Minimap } from '@/components/twin/minimap';
import { metres, pathArea, pathLength, dist as ptDist, type Hover, type Measurement } from '@/components/twin/scene/measure';
import { ModelsPanel, type ModelDraft, type ModelTool } from '@/components/twin/models-panel';
import type { ModelStatus } from '@/components/twin/scene/models';
import { FactorBars, dayText, oeeColor, targetLabel } from '@/components/swg/oee';

const PlantScene = dynamic(() => import('@/components/twin/plant-scene'), { ssr: false, loading: () => <div className="h-full grid place-items-center"><Loading /></div> });
const LayoutEditor = dynamic(() => import('@/components/twin/layout-editor'), { ssr: false, loading: () => <div className="h-full grid place-items-center"><Loading /></div> });

type Go = TwinView extends infer V ? (V extends { key: number } ? Omit<V, 'key'> : never) : never;
type Tab = 'overview' | 'alerts' | 'selection' | 'models' | 'forecast';
/** Played time for each second of the clock when the days ahead start to play: four hours. */
const FORECAST_SPEED = 14_400;
const NO_MODELS: TwinModel[] = [];
const PREFS = 'swg360-twin';
const EMPTY_LINES: number[][] = [];
const ignore = () => undefined;

export default function TwinPage() {
  return <Suspense fallback={<div className="h-[60vh] grid place-items-center"><Loading /></div>}><Twin /></Suspense>;
}

function Twin() {
  const { tx, pick, lang } = useTx();
  const { resolvedTheme } = useTheme();
  const sp = useSearchParams();
  // Plant events arrive on the live socket and refresh the picture within a second or two; reading on a timer is the fallback
  // when the socket is down, and keeps the clock-driven figures (shift progress, minutes on a task) moving when it is up.
  const pushed = useWebSocketStatus();
  const q = useQuery({ queryKey: ['twin'], queryFn: () => api.get<TwinState>('/twin'), refetchInterval: pushed ? 15_000 : 5_000, retry: false });
  const data = q.data;
  const rev = data?.scene.layout.rev;
  const lay = useQuery({ queryKey: ['twin-layout', rev], queryFn: () => api.get<TwinLayout>('/twin/layout'), enabled: !!data, staleTime: Infinity, placeholderData: keepPreviousData });

  const [picked, setPicked] = useState<TwinPick | null>(null);
  const [view, setView] = useState<TwinView>({ key: 1, mode: 'plant' });
  // whether the reader moved the view by hand since it was last framed: a view left alone is framed again when the picture changes shape
  const moved = useRef(false);
  const go = useCallback((v: Go) => { moved.current = false; setView((o) => ({ ...v, key: o.key + 1 }) as TwinView); }, []);
  const [layers, setLayers] = useState<Layers>(DEFAULT_LAYERS);
  const [mode, setMode] = useState<ColorMode>('status');
  const [areaMode, setAreaMode] = useState<AreaMode>('type');
  const [ready, setReady] = useState(false);
  const [quality, setQuality] = useState<Quality>('auto');
  const [startAt, setStartAt] = useState<'home' | 'plant'>('home');
  // the measuring tool: its points on the plan, and where the cursor is (kept out of this page's state, it changes with every move of the mouse)
  const [measure, setMeasure] = useState<Measurement | null>(null);
  const hoverBus = useMemo(() => {
    let v: Hover | null = null;
    const ls = new Set<() => void>();
    return { get: () => v, set: (h: Hover | null) => { v = h; ls.forEach((l) => l()); }, sub: (l: () => void) => { ls.add(l); return () => { ls.delete(l); }; } };
  }, []);
  // real 3D models: a placement being tried out on the picture, and the placement tool that takes the clicks
  const [draft, setDraft] = useState<ModelDraft | null>(null);
  const [modelTool, setModelTool] = useState<ModelTool | null>(null);
  // one tool takes the clicks on the floor at a time
  const onModelTool = useCallback((t: ModelTool | null) => { setModelTool(t); if (t) { setMeasure(null); setMoving(null); setTour(false); setWalk(false); } }, []);
  const opened = useRef(false);
  const [detail, setDetail] = useState<Detail>('high');
  const startDetail = useRef<Detail>('high');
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
  // the days ahead: the forecast as things stand, or a scenario set against it
  const [forecastOn, setForecastOn] = useState(false);
  const [changes, setChanges] = useState<ForecastChange[]>([]);
  const [applied, setApplied] = useState<ForecastChange[] | null>(null);
  const [showing, setShowing] = useState<'base' | 'scenario'>('base');
  const [refreshing, setRefreshing] = useState(false);
  const qc = useQueryClient();
  const [date, setDate] = useState<string | undefined>();
  /** how many days the replay holds: a day, or the week that ends on it */
  const [days, setDays] = useState<1 | 7>(1);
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
      const p = JSON.parse(window.localStorage.getItem(PREFS) ?? 'null') as { layers?: Partial<Layers>; mode?: ColorMode; areaMode?: AreaMode; quality?: Quality; detail?: Detail; startAt?: 'home' | 'plant' } | null;
      if (p?.layers) setLayers((l) => ({ ...l, ...p.layers }));
      if (p?.mode && ['status', 'job', 'progress', 'due'].includes(p.mode)) setMode(p.mode);
      if (p?.areaMode && ['type', 'load', 'delay', 'oee'].includes(p.areaMode)) setAreaMode(p.areaMode);
      if (p?.quality && ['auto', 'high', 'light'].includes(p.quality)) setQuality(p.quality);
      if (p?.startAt === 'plant' || p?.startAt === 'home') setStartAt(p.startAt);
      // the detail this device settled on last time is where the automatic quality starts
      if (isDetail(p?.detail)) { startDetail.current = p.detail; setDetail(p.detail); }
    } catch { /* nothing kept yet */ }
    if (sp.get('tv') === '1') { setTv(true); setTour(true); }
    else if (sp.get('forecast') === '1') { setForecastOn(true); setTab('forecast'); setSpeed(FORECAST_SPEED); }
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // kept only once what was stored has been read, so a first pass with the defaults cannot overwrite it
  useEffect(() => { if (!ready) return; try { window.localStorage.setItem(PREFS, JSON.stringify({ layers, mode, areaMode, quality, detail, startAt })); } catch { /* private window */ } }, [ready, layers, mode, areaMode, quality, detail, startAt]);

  // ── replay
  const rq = useQuery({ queryKey: ['twin-replay', date ?? 'today', days], queryFn: () => api.get<TwinReplay>('/twin/replay', { params: { ...(date ? { date } : {}), ...(days > 1 ? { days } : {}) } }), enabled: replayOn, staleTime: 60_000, retry: false, placeholderData: keepPreviousData });
  const rix = useMemo(() => (rq.data ? indexReplay(rq.data) : null), [rq.data]);

  // ── forecast: the plan as things stand, or with the changes of the scenario; both stay in memory, so going from one to the other is at once
  const scenarioOn = !!applied && showing === 'scenario';
  const fq = useQuery({
    queryKey: ['twin-forecast', scenarioOn ? JSON.stringify(applied) : 'base'],
    queryFn: () => (scenarioOn ? api.post<TwinForecast>('/twin/forecast', { changes: applied, play: true }) : api.get<TwinForecast>('/twin/forecast', { params: { play: 1 } })),
    enabled: forecastOn, staleTime: 60_000, retry: false, placeholderData: keepPreviousData,
  });
  // a scenario the plant cannot run (a station it does not have) leaves the last good plan on the screen with the reason
  const lastForecast = useRef<TwinForecast | undefined>(undefined);
  if (fq.data) lastForecast.current = fq.data;
  const fc = forecastOn ? fq.data ?? lastForecast.current : undefined;
  const play = fc?.play;
  const fix = useMemo(() => (play ? indexReplay(play) : null), [play]);
  const refreshForecast = useCallback(async () => {
    setRefreshing(true);
    try {
      qc.setQueryData(['twin-forecast', 'base'], await api.get<TwinForecast>('/twin/forecast', { params: { play: 1, fresh: 1 } }));
      await qc.invalidateQueries({ queryKey: ['twin-forecast'], predicate: (x) => x.queryKey[1] !== 'base' });
    } catch { /* the last forecast stays */ } finally { setRefreshing(false); }
  }, [qc]);

  // the time line: of the day replayed, or of the days ahead
  const ix = replayOn ? rix : forecastOn ? fix : null;
  const day = replayOn ? (rix ? `${rix.from}:${rix.span}` : undefined) : forecastOn && fix ? 'forecast' : undefined;
  useEffect(() => { if (ix) { setT(ix.start); setPlaying(true); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [day]);
  // another plan of the days ahead keeps the moment shown, as long as it holds it
  useEffect(() => { if (forecastOn && fix) setT((v) => (v ? Math.min(Math.max(v, fix.start), fix.end) : fix.start)); }, [forecastOn, fix]);
  useEffect(() => {
    if (!(replayOn || forecastOn) || !playing || !ix) return;
    let last = performance.now();
    const id = window.setInterval(() => {
      // by the clock, so a slow device plays at the chosen speed too; a tab that slept does not jump ahead
      const now = performance.now();
      const dt = Math.min(1000, now - last);
      last = now;
      // played time moves on; the nights and days off between the working hours are stepped over
      const n = advance(ix, tRef.current, dt * speed);
      setT(n);
      if (n >= ix.end) setPlaying(false);
    }, 100);
    return () => window.clearInterval(id);
  }, [replayOn, forecastOn, playing, speed, ix]);
  const past = replayOn && !!rix && !!rq.data;
  const future = forecastOn && !!fix && !!play;
  /** the picture is not the live one: a past day or the days ahead */
  const replaying = past || future;
  const timeBar = replayOn || forecastOn;
  const jump = useCallback((ms: number) => { setPlaying(false); setT(fix ? Math.min(Math.max(ms, fix.start), fix.end - 1) : ms); }, [fix]);
  const toggleReplay = () => {
    setMoving(null); setMeasure(null); setPlaying(false);
    if (!replayOn) { setForecastOn(false); setSpeed(days > 1 ? 3600 : 300); setTab((x) => (x === 'forecast' ? 'overview' : x)); }
    setReplayOn((x) => !x);
  };
  const toggleForecast = () => {
    setMoving(null); setMeasure(null); setPlaying(false);
    if (forecastOn) setTab((x) => (x === 'forecast' ? 'overview' : x));
    else { setReplayOn(false); setSpeed(FORECAST_SPEED); setTab('forecast'); }
    setForecastOn((x) => !x);
  };
  // ── a video of what the picture shows: live, a replayed day, or the days ahead
  const pictureRef = useRef<HTMLDivElement>(null);
  const rec = useTwinRecorder({
    picture: pictureRef,
    onFrame: () => { if (!moved.current) setView((o) => ({ ...o, key: o.key + 1 })); },
    plant: data?.scene.factory ?? '',
    zone: data?.shift.timeZone,
    background: resolvedTheme === 'dark' ? '#0b1220' : '#e8edf2',
    moment: () => new Date(replaying ? t : Date.now()),
    info: () => ({
      plant: (lang === 'ar' && data?.scene.factoryAr) || data?.scene.factory || '',
      title: tx('Digital twin'),
      mode: future ? 'forecast' : past ? 'replay' : 'live',
      modeLabel: future ? (fc?.changes.length ? tx('Scenario') : tx('Forecast')) : past ? tx('Replay') : tx('Live'),
      day: fmtDay(replaying ? t : Date.now()),
      time: replaying ? fmtTime(t) : fmtTime(Date.now(), true),
      progress: replaying && ix ? (t - ix.start) / Math.max(1, ix.end - ix.start) : null,
      rtl: lang === 'ar',
    }),
    timeline: replaying && ix ? {
      kind: future ? 'forecast' : 'replay',
      rewind: () => { setPlaying(false); setT(ix.start); },
      play: () => setPlaying(true),
      ended: !playing && t >= ix.end - 1,
      active: ix.active, speed, setSpeed,
      speeds: future ? FORECAST_SPEEDS : SPEEDS,
    } : null,
  });

  const shot = rec.shot;
  const onUserMove = useCallback(() => { moved.current = true; }, []);
  // what the page lays over the picture: the tool row on top, the legend, replay bar and small plan below
  const insets = useMemo(() => {
    const side = tv ? 24 : 20;
    // seen from above, the plan stands beside the small plan instead of under its corner
    const map = view.mode === 'top' ? 196 : 0;
    // a video shows none of the page's buttons: the view is framed for the video's own frame, with a little air around it
    if (shot) return { top: shot.height * 0.08, bottom: shot.height * 0.05, left: shot.width * 0.03, right: shot.width * 0.03 };
    return { top: tv ? 116 : 64, bottom: tv ? 92 : replaying ? 136 : 108, left: side + (lang === 'ar' ? map : 0), right: side + (lang === 'ar' ? 0 : map) };
  }, [tv, replaying, view.mode, lang, shot]);

  // ── the frame the scene draws
  const jobs = useMemo(() => [...new Set([...jobsOf(data), ...(rq.data && replayOn ? rq.data.units.map((u) => u.jobNo ?? '') : []), ...(play ? play.units.map((u) => u.jobNo ?? u.orderNo) : [])])].filter(Boolean).sort(), [data, rq.data, replayOn, play]);
  const frame = useMemo(() => {
    if (!data) return null;
    if (replaying && ix) {
      return replayFrame(ix, t, {
        mode, jobs,
        areaType: Object.fromEntries(data.areas.map((a) => [a.code, a.type])),
        machinePos: Object.fromEntries(data.machines.filter((m) => m.pos).map((m) => [m.id, m.pos!])),
        // in the days ahead the plan carries the planned end of every unit, also of those not released yet
        due: { ...Object.fromEntries(data.units.map((u) => [u.id, u.plannedEnd])), ...(future && play ? Object.fromEntries(play.units.filter((u) => u.due).map((u) => [u.id, u.due])) : {}) },
      });
    }
    return liveFrame(data, mode, jobs);
  }, [data, replaying, ix, t, mode, jobs, future, play]);

  // the plant's real models, with the placement being tried out laid over the saved one
  const savedModels = data?.models ?? NO_MODELS;
  const models = useMemo(() => (draft ? savedModels.map((m) => (m.id === draft.id ? { ...m, ...draft } : m)) : savedModels), [savedModels, draft]);
  const modelLayerOn = useCallback((m: TwinModel) => (m.kind === 'scan' ? layers.scan && detail !== 'light' : layers.models), [layers.scan, layers.models, detail]);

  // the floor heat map: load or delays of each area at the moment shown
  const heat = useMemo(() => (data && frame && areaMode !== 'type' ? areaHeat(data, frame) : null), [data, frame, areaMode]);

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
      : p.kind === 'team' ? (() => { const tm = data.teams?.find((x) => x.id === p.id); return (tm?.carrier ? frame?.people.find((x) => x.id === tm.carrier) : null) ?? tm?.dock; })()
      : frame?.people.find((x) => x.id === p.id);
    if (pos) go({ mode: 'point', x: pos.x, z: pos.z, dist: p.kind === 'person' || p.kind === 'team' ? 9 : 17 });
  }, [data, walk, go, frame]);
  const select = useCallback((p: TwinPick | null) => { setPicked(p); if (p) setTab('selection'); }, []);
  // the forecast panel does not change with the time shown: what it is given stays the same while the plan plays
  const locateRef = useRef(locate);
  locateRef.current = locate;
  const pickFromPlan = useCallback((p: TwinPick) => locateRef.current(p), []);
  const runScenario = useCallback((c: ForecastChange[]) => { setApplied(c); setShowing('scenario'); }, []);
  const backToBase = useCallback(() => { setApplied(null); setShowing('base'); }, []);
  /** An event of the time line: go to its moment and to what it is about. */
  const onEvent = (e: { t: string; unitId?: string | null; machineId?: string | null; area?: string | null }) => {
    setPlaying(false); setT(+new Date(e.t) + 1000);
    if (e.unitId) locate({ kind: 'unit', id: e.unitId }); else if (e.machineId) locate({ kind: 'machine', id: e.machineId }); else if (e.area) locate({ kind: 'area', code: e.area });
  };
  const locateAlert = (a: TwinAlert) => {
    if (a.target.kind === 'area') { if (a.target.area) locate({ kind: 'area', code: a.target.area }); }
    else locate({ kind: a.target.kind, id: a.target.id });
  };

  // ── where the twin opens: on what a link asks for, else on the user's own area, else on the whole plant
  const home = data?.scene.home ?? null;
  useEffect(() => {
    if (!ready || !data || !frame || opened.current) return;
    opened.current = true;
    if (sp.get('tv') === '1') return;
    const unit = sp.get('unit'), machine = sp.get('machine'), areaCode = sp.get('area'), stationCode = sp.get('station'), teamCode = sp.get('team');
    const st = stationCode ? data.stations.find((x) => x.code === stationCode || x.id === stationCode) : undefined;
    const tm = teamCode ? data.teams?.find((x) => x.code === teamCode || x.id === teamCode) : undefined;
    const u = unit ? data.units.find((x) => x.serial === unit || x.id === unit) : undefined;
    const m = machine ? data.machines.find((x) => x.code === machine || x.id === machine) : undefined;
    const a = areaCode ? data.areas.find((x) => x.code === areaCode) : undefined;
    // the picture needs a moment to stand before the camera can fly
    const id = window.setTimeout(() => {
      if (u) locate({ kind: 'unit', id: u.id });
      else if (st) locate({ kind: 'station', id: st.id });
      else if (tm) locate({ kind: 'team', id: tm.id });
      else if (m) locate({ kind: 'machine', id: m.id });
      else if (a) locate({ kind: 'area', code: a.code });
      else if (home && startAt === 'home' && data.areas.some((x) => x.code === home.area)) locate({ kind: 'area', code: home.area });
    }, 400);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, !!data, !!frame]);

  /** Fly to a model: to its machine when it stands for one, else to the middle of its footprint. */
  const flyToModel = useCallback((m: TwinModel, st: ModelStatus | undefined) => {
    if (!data) return;
    setWalk(false); setTour(false);
    const mc = m.kind === 'equipment' && m.machine ? data.machines.find((x) => x.code === m.machine && x.pos) : undefined;
    if (mc) return go({ mode: 'point', x: mc.pos!.x, z: mc.pos!.z, dist: 17 });
    const c = st?.centre ?? [0, 0];
    const reach = st?.size ? Math.max(st.size[0], st.size[1]) : 12;
    go({ mode: 'point', x: m.x + c[0], z: m.z + c[1], dist: Math.max(12, Math.min(220, reach * 1.15)) });
  }, [data, go]);

  // ── measuring
  const addPoint = useCallback((p: [number, number]) => setMeasure((m) => (m && !m.closed ? { ...m, pts: [...m.pts, p] } : m)), []);
  const closeShape = useCallback(() => setMeasure((m) => (m && m.pts.length > 2 ? { ...m, closed: true } : m)), []);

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
      // an open menu closes first, wherever the keyboard is
      if (e.key === 'Escape' && menu) { setMenu(null); el?.blur?.(); return; }
      // in a field the keys belong to the field; Escape only leaves it
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) { if (e.key === 'Escape') el.blur(); return; }
      const k = e.key.toLowerCase();
      if (k === 'escape') { if (modelTool) modelTool.cancel(); else if (measure) setMeasure(null); else if (moving) setMoving(null); else if (walk) setWalk(false); else if (tv) exitTv(); else setPicked(null); return; }
      if (measure) {
        if (k === 'backspace' || k === 'delete') { e.preventDefault(); setMeasure((m) => (m ? { pts: m.closed ? m.pts : m.pts.slice(0, -1), closed: false } : m)); return; }
        if (k === 'enter') { setMeasure((m) => (m && m.pts.length > 2 ? { ...m, closed: true } : m)); return; }
      }
      if (walk) {
        keys.current.add(k);
        if (k.startsWith('arrow') || k === ' ') e.preventDefault();
        // the space bar runs: it must not press the button that still has the keyboard (the walk button itself)
        if (k === ' ' && el && /^(BUTTON|A)$/.test(el.tagName)) el.blur();
      }
    };
    const up = (e: KeyboardEvent) => { const k = e.key.toLowerCase(); keys.current.delete(k); if (walk && k === ' ') e.preventDefault(); };
    const held = keys.current;
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); held.clear(); };
  }, [walk, moving, tv, exitTv, measure, modelTool, menu]);

  if (q.isLoading) return <div className="h-[60vh] grid place-items-center"><Loading /></div>;
  if (q.isError || !data || !frame) return <div className="h-[60vh] grid place-items-center"><Empty>{tx('The digital twin needs production read access')}</Empty></div>;

  const dark = resolvedTheme === 'dark';
  const unit = picked?.kind === 'unit' ? data.units.find((u) => u.id === picked.id) : undefined;
  const area = picked?.kind === 'area' ? data.areas.find((a) => a.code === picked.code) : undefined;
  const station = picked?.kind === 'station' ? data.stations.find((s) => s.id === picked.id) : undefined;
  const machine = picked?.kind === 'machine' ? data.machines.find((m) => m.id === picked.id) : undefined;
  const person = picked?.kind === 'person' ? data.people.find((p) => p.id === picked.id) : undefined;
  const cam = picked?.kind === 'camera' ? data.cameras.find((c) => c.id === picked.id) : undefined;
  const team = picked?.kind === 'team' && !replaying ? data.teams?.find((x) => x.id === picked.id) : undefined;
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
              <h1 className="text-xl font-bold tracking-tight">{tx('Digital twin')} <span className={cn('ms-1 align-middle rounded-md border px-1.5 py-0.5 text-[11px] font-semibold', forecastOn ? 'border-indigo-500/60 text-indigo-700 dark:text-indigo-300' : 'text-brand-700 dark:text-brand-300')} data-testid="twin-level">{forecastOn ? (fc?.changes.length ? `${tx('Scenario')} · T2` : `${tx('Forecast')} · T3`) : `${tx('Live')} · T1`}</span></h1>
              <p className="text-sm text-muted-foreground">{forecastOn
                ? tx('The days ahead on the same floor: when every order will finish, where work will wait, and what a change would do')
                : tx('The whole plant in 3D: every unit where it stands, crews, machines, cranes, tests and dispatch, from the live records')}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <HeadBtn active={forecastOn} tone="ahead" onClick={toggleForecast} icon={CalendarClock}>{tx('Forecast')}</HeadBtn>
            <HeadBtn active={replayOn} onClick={toggleReplay} icon={History}>{tx('Replay')}</HeadBtn>
            <RecordButton rec={rec} />
            {data.scene.canEdit && <HeadBtn active={tab === 'models'} onClick={() => { setTab((x) => (x === 'models' ? 'overview' : 'models')); setMoving(null); setMeasure(null); }} icon={Boxes}>{tx('3D models')}</HeadBtn>}
            {data.scene.canEdit && <HeadBtn onClick={() => { setEditor(true); setWalk(false); setTour(false); setMoving(null); }} icon={PencilRuler}>{tx('Plant layout')}</HeadBtn>}
            <HeadBtn onClick={enterTv} icon={Maximize}>{tx('Wall screen')}</HeadBtn>
          </div>
        </div>
      )}

      <div className={cn('flex-1 min-h-0 flex flex-col lg:flex-row', tv ? '' : 'gap-3 px-5 pb-5')}>
        {/* the buttons and panels on the picture stay above the labels drawn in it */}
        <div ref={pictureRef} className={cn('relative isolate flex-1 min-h-[420px] overflow-hidden [&>div.absolute]:z-[60]', shot ? 'bg-neutral-900' : 'bg-muted/30', !tv && 'rounded-xl border')}>
          {/* the 3D picture fills the space; while a video is made it stands in a box of the video's shape, so the video shows all of it */}
          <div style={shot ? { position: 'absolute', left: shot.left, top: shot.top, width: shot.width, height: shot.height } : { position: 'absolute', inset: 0 }}>
          {ready && <PlantScene data={data} frame={frame} slots={lay.data?.slots ?? null} underlay={lay.data?.layout.underlay ?? EMPTY_LINES} dark={dark} lang={lang} picked={picked} onPick={measure || modelTool ? ignore : select}
            models={models} modelPick={modelTool?.tool ?? null}
            measure={measure} onMeasurePoint={addPoint} onMeasureClose={closeShape} onMeasureHover={hoverBus.set}
            view={view} layers={layers} walk={walk} keys={keys} probe={probe} moving={replaying ? null : moving} onMove={(a, s) => moving && move.mutate({ id: moving, area: a, slot: s })}
            onControl={() => { if (tour) setTour(false); }} onUserMove={onUserMove} insets={insets} labelTop={tv || shot ? 0 : 68} pixelRatio={shot?.dpr} areaMode={areaMode} quality={quality} startDetail={startDetail.current} onDetail={setDetail} />}
          </div>
          <RecordFrame rec={rec} />

          {/* top start: find and go */}
          {!tv && (
            <div className="absolute top-3 start-3 flex flex-wrap items-start gap-1.5 max-w-[calc(100%-14rem)]">
              <SearchBox data={data} onPick={locate} />
              <ViewBtn active={view.mode === 'plant' && !walk} onClick={() => { setWalk(false); go({ mode: 'plant' }); }} icon={Building2}>{tx('Whole plant')}</ViewBtn>
              <ViewBtn active={view.mode === 'top' && !walk} onClick={() => { setWalk(false); go({ mode: 'top' }); }} icon={MapIcon}>{tx('Plan view')}</ViewBtn>
              {home && <ViewBtn active={view.mode === 'area' && view.area === home.area && !walk} onClick={() => { setWalk(false); locate({ kind: 'area', code: home.area }); }} icon={Home}>{tx('My area')}</ViewBtn>}
              <select value={view.mode === 'area' ? view.area : ''} onChange={(e) => { if (e.target.value) { setWalk(false); locate({ kind: 'area', code: e.target.value }); } }}
                className={cn('h-8 max-w-[12rem] rounded-lg border bg-background/90 py-0 pl-2 pr-7 text-xs font-medium shadow-sm backdrop-blur-sm', view.mode === 'area' && 'border-brand-700 text-brand-700 dark:text-brand-300')} aria-label={tx('Go to an area')}>
                <option value="">{tx('Go to an area')}</option>
                {byFlow(data.areas).map((a) => <option key={a.code} value={a.code}>{home?.area === a.code ? '⌂ ' : ''}{pick(a)}{a.units ? ` (${a.units})` : ''}</option>)}
              </select>
            </div>
          )}

          {/* a recording in progress: its time and its stop button. Part of the page, never of the video */}
          <RecordBar rec={rec} />

          {/* top end: state of the view and its tools */}
          <div className="absolute top-3 end-3 flex flex-col items-end gap-1.5">
            {!tv && (
              <div className="pointer-events-none rounded-lg bg-background/85 px-2.5 py-1.5 text-[11px] text-muted-foreground shadow backdrop-blur-sm">
                {replaying
                  ? <><span className={cn('inline-block w-2 h-2 rounded-full me-1.5 align-middle', future ? 'bg-indigo-600' : 'bg-amber-500')} />{future ? (fc?.changes.length ? tx('Scenario') : tx('Forecast')) : tx('Replay')} · {fmtDay(t)} <span dir="ltr" className="font-mono">{fmtTime(t)}</span></>
                  : <><span className={cn('inline-block w-2 h-2 rounded-full me-1.5 align-middle', q.isFetching ? 'bg-amber-500' : 'bg-emerald-500')} /><span title={pushed ? tx('Changes on the floor arrive as they happen') : tx('The live connection is down: reading every 5 seconds')}>{pushed ? tx('Live') : tx('Live, every 5 s')}</span> · <span dir="ltr" className="font-mono">{fmtTime(data.generatedAt, true)}</span></>}
              </div>
            )}
            {/* the bar for moving a unit takes this row while it is open */}
            <div className={cn('flex items-center gap-1 rounded-lg bg-background/85 p-1 shadow backdrop-blur-sm', movingUnit && !replaying && 'hidden')}>
              <Tool active={layers.labels} onClick={() => setLayers((l) => ({ ...l, labels: !l.labels }))} icon={TagIcon} title={tx('Labels')} />
              <div className="relative">
                <Tool active={menu === 'layers'} onClick={() => setMenu((m) => (m === 'layers' ? null : 'layers'))} icon={LayersIcon} title={tx('Layers')} />
                {menu === 'layers' && (
                  <div className="absolute end-0 top-9 z-20 w-56 max-h-[min(72vh,42rem)] overflow-y-auto rounded-lg border bg-background p-2 text-xs shadow-lg space-y-1">
                    {([['people', 'People'], ['cameras', 'Camera views'], ['positions', 'Unit positions'], ['fittings', 'Fittings and signs'], ['shell', 'Walls and roof'], ['tint', 'Area colours'], ['underlay', 'Drawing lines'], ['models', '3D models'], ['scan', 'Site scan']] as Array<[keyof Layers, string]>).map(([k, l]) => {
                      // a layer with nothing on it is shown faint: the drawing has no lines, or the plant has no models or no scan yet
                      const empty = (k === 'underlay' && !src.underlay) || (k === 'models' && !savedModels.some((m) => m.kind !== 'scan')) || (k === 'scan' && !savedModels.some((m) => m.kind === 'scan'));
                      return (
                        <label key={k} className={cn('flex items-center gap-2 rounded px-1.5 py-1 hover:bg-muted/60 cursor-pointer', empty && 'opacity-50')} title={k === 'scan' && detail === 'light' ? tx('Left out of the lightest picture') : undefined}>
                          <input type="checkbox" className="rounded" checked={layers[k]} onChange={() => setLayers((x) => ({ ...x, [k]: !x[k] }))} data-testid={`layer-${k}`} />{tx(l)}
                        </label>
                      );
                    })}
                    <div className="border-t pt-1.5 mt-1">
                      <div className="px-1.5 pb-1 text-[11px] text-muted-foreground inline-flex items-center gap-1"><Flame className="w-3 h-3" />{tx('Colour the areas by')}</div>
                      {([['type', 'Kind of area'], ['load', 'Load'], ['delay', 'Delays'], ['oee', 'Live OEE']] as Array<[AreaMode, string]>).map(([k, l]) => (
                        <label key={k} className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-muted/60 cursor-pointer"><input type="radio" name="twin-area-colour" checked={areaMode === k} onChange={() => setAreaMode(k)} />{tx(l)}</label>
                      ))}
                    </div>
                    <div className="border-t pt-1.5 mt-1">
                      <div className="px-1.5 pb-1 text-[11px] text-muted-foreground inline-flex items-center gap-1"><Palette className="w-3 h-3" />{tx('Colour the units by')}</div>
                      {([['status', 'Status'], ['job', 'Job'], ['progress', 'Progress'], ['due', 'Due date']] as Array<[ColorMode, string]>).map(([k, l]) => (
                        <label key={k} className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-muted/60 cursor-pointer"><input type="radio" name="twin-colour" checked={mode === k} onChange={() => setMode(k)} />{tx(l)}</label>
                      ))}
                    </div>
                    {home && (
                      <div className="border-t pt-1.5 mt-1">
                        <div className="px-1.5 pb-1 text-[11px] text-muted-foreground inline-flex items-center gap-1"><Home className="w-3 h-3" />{tx('My area')}: {areaName(home.area)}</div>
                        <label className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-muted/60 cursor-pointer" title={tx(home.by === 'assigned' ? 'The area given to you by the administrator' : home.by === 'team' ? 'The area of your team' : 'The area of your department')}>
                          <input type="checkbox" className="rounded" checked={startAt === 'home'} onChange={() => setStartAt((x) => (x === 'home' ? 'plant' : 'home'))} />{tx('Open the twin on my area')}
                        </label>
                      </div>
                    )}
                    <div className="border-t pt-1.5 mt-1">
                      <div className="px-1.5 pb-1 text-[11px] text-muted-foreground inline-flex items-center gap-1"><Gauge className="w-3 h-3" />{tx('Picture quality')}</div>
                      {([['auto', 'Automatic'], ['high', 'Full detail'], ['light', 'Light, for tablets']] as Array<[Quality, string]>).map(([k, l]) => (
                        <label key={k} className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-muted/60 cursor-pointer">
                          <input type="radio" name="twin-quality" checked={quality === k} onChange={() => setQuality(k)} />{tx(l)}
                          {k === 'auto' && quality === 'auto' && <span className="ms-auto text-[10px] text-muted-foreground" data-testid="twin-detail">{tx(detail === 'high' ? 'now: full' : detail === 'medium' ? 'now: medium' : 'now: light')}</span>}
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <Tool active={areaMode !== 'type'} onClick={() => setAreaMode((m) => (m === 'type' ? 'load' : m === 'load' ? 'delay' : m === 'delay' ? 'oee' : 'type'))} icon={Flame}
                title={areaMode === 'type' ? tx('Heat map: load of each area') : areaMode === 'load' ? tx('Heat map: delays in each area') : areaMode === 'delay' ? tx('Heat map: OEE of each department today') : tx('Back to the area colours')} />
              <Tool active={!!measure} onClick={() => { modelTool?.cancel(); setWalk(false); setTour(false); setMoving(null); setMeasure((m) => (m ? null : { pts: [], closed: false })); }} icon={Ruler} title={tx('Measure distances and areas')} />
              <Tool active={walk} onClick={() => { modelTool?.cancel(); setTour(false); setMeasure(null); setWalk((w) => !w); }} icon={Footprints} title={tx('Walk through the plant')} />
              <Tool active={tour} onClick={() => { setWalk(false); setMeasure(null); setTour((x) => !x); }} icon={tour ? Square : Play} title={tour ? tx('Stop the tour') : tx('Guided tour')} />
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
                  {data.oee?.departments.map((d) => (
                    <Figure key={d.department} v={d.oee == null ? '—' : `${Math.round(d.oee)}%`} l={`OEE ${tx(d.department === 'COPPER' ? 'Copper' : d.department === 'ELECTRICAL' ? 'Electrical' : 'Mechanical')}`}
                      tone={d.oee == null ? undefined : d.oee >= (d.target ?? 70) ? 'good' : 'bad'} />
                  ))}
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
            <div className={cn('min-w-0 max-w-[38%] hidden', !timeBar && !measure && !modelTool && 'md:block')}>{!(tv && tourArea) && <Legend mode={mode} jobs={jobs} replay={replaying} forecast={future} areaMode={areaMode} dark={dark} />}</div>
            <div className={cn('pointer-events-auto flex min-w-0 flex-col items-center gap-2', (timeBar || measure || modelTool) && 'flex-1 max-w-[780px]', measure && !timeBar && 'items-start')}>
              {walk && <WalkPad keys={keys} />}
              {/* a placement tool of the 3D models is taking the clicks: what to click next stands below the plan, clear of it */}
              {modelTool && (
                <div className="flex w-full items-center gap-2 rounded-xl border border-cyan-600/60 bg-background/95 px-3 py-2 text-xs shadow-lg backdrop-blur-sm" data-testid="model-hint">
                  <Crosshair className="h-4 w-4 shrink-0 text-cyan-600" />
                  <span className="min-w-0 flex-1">{modelTool.hint}</span>
                  <button onClick={modelTool.cancel} className="h-7 shrink-0 rounded-md border px-2 hover:bg-muted">{tx('Cancel')}</button>
                </div>
              )}
              {measure && !timeBar && <MeasureBar m={measure} bus={hoverBus} onUndo={() => setMeasure((m) => (m ? { pts: m.closed ? m.pts : m.pts.slice(0, -1), closed: false } : m))} onClose={closeShape} onClear={() => setMeasure({ pts: [], closed: false })} onDone={() => setMeasure(null)} />}
              {forecastOn && !tv && (
                <ReplayBar replay={play} ix={fix} t={t} setT={(v) => { setT(v); }} playing={playing} setPlaying={setPlaying} speed={speed} setSpeed={setSpeed} setDate={ignore} days={1} setDays={ignore}
                  onLive={toggleForecast} areaName={areaName} loading={fq.isFetching || refreshing} onEvent={onEvent}
                  forecast={{ plan: applied ? (
                    <div className="inline-flex h-7 overflow-hidden rounded-md border" role="group" aria-label={tx('Which plan to show')}>
                      {([['base', 'As things stand'], ['scenario', 'Scenario']] as Array<['base' | 'scenario', string]>).map(([v, l]) => (
                        <button key={v} onClick={() => setShowing(v)} aria-pressed={showing === v} className={cn('px-2 text-xs font-medium', showing === v ? 'bg-indigo-600 text-white' : 'hover:bg-muted')}>{tx(l)}</button>
                      ))}
                    </div>
                  ) : null }} />
              )}
              {replayOn && <ReplayBar replay={rq.data} ix={rix} t={t} setT={(v) => { setT(v); }} playing={playing} setPlaying={setPlaying} speed={speed} setSpeed={setSpeed} setDate={(d) => { setPlaying(false); setDate(d); }}
                days={days} setDays={(n) => { setPlaying(false); setDays(n); setSpeed(n > 1 ? 3600 : 300); }}
                onLive={() => { setReplayOn(false); setPlaying(false); }} areaName={areaName} loading={rq.isLoading} onEvent={onEvent} />}
              {replayOn && rq.isError && <div className="rounded-md bg-rose-600 px-2 py-1 text-xs text-white">{tx('That day cannot be replayed')}</div>}
            </div>
            <div className="pointer-events-auto hidden sm:block"><Minimap data={data} frame={frame} probe={probe} picked={picked} people={layers.people} heat={heat && areaMode !== 'type' ? Object.fromEntries(Object.entries(heat).map(([c, v]) => [c, heatColor(areaMode, v[areaMode], dark)])) : null} onGo={(x, z) => { setWalk(false); go({ mode: 'point', x, z, dist: 34 }); }} /></div>
          </div>
        </div>

        {!tv && (
          <aside className="lg:w-[360px] shrink-0 rounded-xl border bg-card flex flex-col min-h-0 max-h-[50vh] lg:max-h-none">
            <div className="flex border-b text-xs font-medium">
              {([...(forecastOn ? [['forecast', tx('Forecast')]] : []), ['overview', tx('Overview')], ['alerts', replaying ? tx('Events') : tx('Alerts')], ['selection', tx('Selection')], ...(data.scene.canEdit || savedModels.length ? [['models', tx('Models')]] : [])] as Array<[Tab, string]>).map(([k, l]) => (
                <button key={k} onClick={() => setTab(k)} data-testid={`twin-tab-${k}`} className={cn('flex-auto whitespace-nowrap px-1.5 py-2.5 border-b-2 -mb-px transition', tab === k ? 'border-brand-700 text-brand-700 dark:text-brand-300' : 'border-transparent text-muted-foreground hover:text-foreground')}>
                  {l}{k === 'alerts' && !replaying && alerts.length > 0 && <span className={cn('ms-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold text-white', hot.length ? 'bg-rose-600' : 'bg-amber-500')}>{alerts.length}</span>}
                  {k === 'alerts' && replaying && ix && <span className="ms-1.5 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-foreground">{ix.events.length}</span>}
                </button>
              ))}
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 text-sm">
              {tab === 'forecast' && forecastOn && (
                <ForecastPanel fc={fc} loading={fq.isFetching || refreshing}
                  error={fq.isError ? `${scenarioOn ? tx('The plant cannot run this scenario as it stands') : tx('The forecast could not be worked out')}: ${tx(apiProblem(fq.error).message)}` : null}
                  draft={changes} setDraft={setChanges} applied={applied} onRun={runScenario} onBase={backToBase}
                  showing={showing} setShowing={setShowing} onJump={jump} onPick={pickFromPlan} areaName={areaName} onRefresh={refreshForecast} />
              )}
              {tab === 'overview' && (
                <>
                  {replaying ? (
                    <div className="grid grid-cols-2 gap-2">
                      <Stat label={tx('Units on the floor')} value={frame.units.length} />
                      <Stat label={tx('Units in work')} value={frame.units.filter((u) => u.working).length} tone="good" />
                      <Stat label={tx('On hold')} value={frame.units.filter((u) => u.held).length} tone={frame.units.some((u) => u.held) ? 'bad' : undefined} />
                      <Stat label={future ? tx('Crews on the floor') : tx('People on the floor')} value={frame.people.length} />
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
                      {data.oee && <TwinOeeBlock oee={data.oee} onHeat={() => setAreaMode('oee')} />}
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
                          <span className="truncate">{home?.area === a.code && <Home className="inline w-3.5 h-3.5 me-1.5 -mt-0.5 text-brand-700 dark:text-brand-300" aria-label={tx('My area')} />}{pick(a)}</span>
                          <span className="flex items-center gap-2 text-xs shrink-0">
                            {heat && areaMode !== 'type' && (
                              <span className="inline-flex items-center gap-1 font-mono" title={heatLabel(tx, areaMode, heat[a.code]?.[areaMode])} dir="ltr">
                                <span className="h-2.5 w-2.5 rounded-sm border border-foreground/30" style={{ background: heatColor(areaMode, heat[a.code]?.[areaMode], dark) }} />{heatText(heat[a.code]?.[areaMode])}
                              </span>
                            )}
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
                      {' '}{savedModels.length
                        ? (savedModels.length === 1 ? tx('One real 3D model is in the picture; the rest of the building and equipment is drawn by the system.') : tx('{{n}} real 3D models are in the picture; the rest of the building and equipment is drawn by the system.', { n: savedModels.length }))
                        : tx('The look of the building and equipment is drawn by the system; real 3D models and a scan of the site can be added under Models.')}
                    </span>
                  </div>
                </>
              )}

              {tab === 'alerts' && (replaying && ix
                ? <EventList ix={ix} t={t} areaName={areaName} ahead={future} onEvent={onEvent} />
                : <AlertsList alerts={data.alerts} onLocate={locateAlert} />)}

              {tab === 'models' && <ModelsPanel data={data} models={models} draft={draft} setDraft={setDraft} onTool={onModelTool} onFly={flyToModel} layerOn={modelLayerOn} light={detail === 'light'} />}

              {tab === 'selection' && (
                picked?.kind === 'unit' && future && fc && play && fix ? <ForecastUnitCard id={picked.id} fc={fc} play={play} ix={fix} t={t} frame={frame} areaName={areaName} onClose={() => setPicked(null)} onZoom={() => go({ mode: 'unit', unit: picked.id })} onJump={jump} />
                : picked?.kind === 'person' && future && play ? <ForecastCrewCard id={picked.id} play={play} t={t} onClose={() => setPicked(null)} onJump={jump} />
                : picked?.kind === 'unit' && past && rix ? <ReplayUnitCard id={picked.id} replay={rq.data!} ix={rix} t={t} frame={frame} areaName={areaName} onClose={() => setPicked(null)} onZoom={() => go({ mode: 'unit', unit: picked.id })} />
                : picked?.kind === 'person' && past ? <ReplayPersonCard id={picked.id} replay={rq.data!} t={t} onClose={() => setPicked(null)} />
                : unit ? <UnitCard unit={unit} data={data} onClose={() => setPicked(null)} onZoom={() => go({ mode: 'unit', unit: unit.id })} onMove={data.scene.canMove && !replaying ? () => { setWalk(false); setTour(false); setTarget(''); setMoving(unit.id); if (unit.slot) go({ mode: 'area', area: unit.slot.area }); } : undefined} />
                : area ? <>{future && fc && <ForecastLoad title={tx('In the plan')} row={fc.areas.find((a) => a.code === area.code)} />}<AreaCard area={area} data={data} frame={frame} live={!replaying} canEdit={data.scene.canEdit} onClose={() => setPicked(null)} onPick={locate} onZoom={() => go({ mode: 'area', area: area.code })} /></>
                : station ? <>{future && fc && <StationPlan fc={fc} code={station.code} />}<StationCard station={station} areaName={areaName(station.area)} live={!replaying} onClose={() => setPicked(null)} onPick={locate} /></>
                : machine ? <MachineCard machine={machine} status={frame.machine[machine.id] ?? machine.status} areaName={areaName(machine.area)} live={!replaying} onClose={() => setPicked(null)} />
                : person ? <PersonCard person={person} areaName={areaName(person.area)} onClose={() => setPicked(null)} onPick={locate} tablet={replaying ? null : data.teams?.find((x) => x.carrier === person.id) ?? null} />
                : team ? <TeamCard team={team} data={data} areaName={areaName(team.area)} onClose={() => setPicked(null)} onPick={locate} />
                : cam ? <CameraCard cam={cam} areaName={areaName(cam.area)} onClose={() => setPicked(null)} />
                : (
                  <div className="space-y-3 text-xs text-muted-foreground">
                    <p>{tx('Click a unit, an area, a machine, a terminal, a person, a team tablet or a camera for its details and a link to its record.')}</p>
                    <ul className="space-y-1.5">
                      <li className="flex gap-2"><LayoutGrid className="w-3.5 h-3.5 shrink-0 mt-0.5" />{tx('Drag to turn, scroll to zoom, right-drag to pan.')}</li>
                      <li className="flex gap-2"><Footprints className="w-3.5 h-3.5 shrink-0 mt-0.5" />{tx('Walk mode: W A S D or the arrows to walk, drag to look around, hold Space to run.')}</li>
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
      <RecordDialog rec={rec} />
    </div>
  );
}

// ─────────────────────────────────────────────────────────── parts

function HeadBtn({ active, onClick, icon: Icon, children, tone }: { active?: boolean; onClick: () => void; icon: React.ElementType; children: React.ReactNode; tone?: 'ahead' }) {
  return <button onClick={onClick} aria-pressed={active} className={cn('inline-flex items-center gap-1.5 rounded-lg border px-2.5 h-8 text-xs font-medium transition', active ? (tone === 'ahead' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-amber-500 text-black border-amber-500') : 'hover:bg-muted')}><Icon className="w-3.5 h-3.5" />{children}</button>;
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

function Figure({ v, l, tone }: { v: number | string; l: string; tone?: 'good' | 'bad' }) {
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

/** How far the model may differ from the approved drawing and still pass (the acceptance gate of the layout). */
const TOLERANCE_M = 0.5;
const SNAP_LABEL: Record<string, string> = { corner: 'corner', edge: 'edge', position: 'unit position', machine: 'machine', drawing: 'drawing line', point: 'first point' };

/** The measuring tool's read-out: the points set, the lengths, the area, where the cursor is, and the check against a dimension of the drawing. */
function MeasureBar({ m, bus, onUndo, onClose, onClear, onDone }: {
  m: Measurement; bus: { get: () => Hover | null; sub: (l: () => void) => () => void };
  onUndo: () => void; onClose: () => void; onClear: () => void; onDone: () => void;
}) {
  const { tx } = useTx();
  const hover = useSyncExternalStore(bus.sub, bus.get, () => null);
  const [drawing, setDrawing] = useState('');
  const n = m.pts.length;
  const total = pathLength(m);
  const last = m.closed && n > 2 ? ptDist(m.pts[n - 1], m.pts[0]) : n > 1 ? ptDist(m.pts[n - 2], m.pts[n - 1]) : 0;
  const want = Number(drawing.replace(',', '.'));
  const has = drawing.trim() !== '' && Number.isFinite(want) && want > 0 && n > 1;
  const diff = has ? total - want : 0;
  const ok = Math.abs(diff) <= TOLERANCE_M;
  const btn = 'inline-flex h-7 items-center gap-1 rounded-md border bg-background px-2 text-xs hover:bg-muted disabled:opacity-40';
  return (
    <div className="w-full rounded-xl border border-amber-500/60 bg-background/95 px-3 py-2 text-xs shadow-lg backdrop-blur-sm" data-testid="twin-measure">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <span className="inline-flex items-center gap-1.5 font-semibold"><Ruler className="h-4 w-4 text-amber-600" />{tx('Measure')}</span>
        <span>{tx('Points')} <b className="font-mono" data-testid="measure-points">{n}</b></span>
        {n > 2 && <span>{tx('Last side')} <b className="font-mono" dir="ltr">{metres(last)}</b></span>}
        <span>{tx('Total')} <b className="font-mono" dir="ltr" data-testid="measure-total">{metres(total)}</b></span>
        {m.closed && <span>{tx('Enclosed area')} <b className="font-mono" dir="ltr" data-testid="measure-area">{pathArea(m.pts).toFixed(1)} m²</b></span>}
        <span className="ms-auto flex items-center gap-1">
          <button className={btn} onClick={onUndo} disabled={!n}><Undo2 className="h-3.5 w-3.5" />{tx('Undo')}</button>
          <button className={btn} onClick={onClose} disabled={n < 3 || m.closed}>{tx('Close the shape')}</button>
          <button className={btn} onClick={onClear} disabled={!n}>{tx('Clear')}</button>
          <button className="inline-flex h-7 items-center rounded-md bg-brand-700 px-2.5 text-xs font-medium text-white" onClick={onDone}>{tx('Done')}</button>
        </span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-muted-foreground">
        <span dir="ltr" className="font-mono" data-testid="measure-cursor">{hover ? `X ${hover.x.toFixed(2)} · Y ${hover.z.toFixed(2)} m` : 'X – · Y –'}</span>
        {hover?.snap && <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-cyan-700 dark:text-cyan-300">{tx('on')}: {tx(SNAP_LABEL[hover.snap])}</span>}
        <label className="inline-flex items-center gap-1.5">{tx('The drawing says')}
          <input value={drawing} onChange={(e) => setDrawing(e.target.value)} inputMode="decimal" placeholder="0.00" dir="ltr" aria-label={tx('The drawing says')} className="h-6 w-20 rounded border bg-background px-1.5 py-0 font-mono text-xs text-foreground" /> m
        </label>
        {has && (
          <span className={cn('rounded px-1.5 py-0.5 font-semibold', ok ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white')} data-testid="measure-check" dir="ltr">
            {diff >= 0 ? '+' : '−'}{Math.abs(diff).toFixed(2)} m · {ok ? tx('within {{t}} m', { t: TOLERANCE_M }) : tx('more than {{t}} m off', { t: TOLERANCE_M })}
          </span>
        )}
        {!n && <span>{tx('Click points on the floor. The cursor catches on corners, edges, unit positions and drawing lines; hold Alt to place a point freely.')}</span>}
      </div>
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
      <div className="whitespace-nowrap rounded-md bg-background/85 px-2 py-1 text-[11px] text-muted-foreground shadow backdrop-blur-sm" dir="auto">{tx('Walking: W A S D or arrows, drag to look, hold Space to run, Esc to leave')}</div>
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
        <button className={btn} {...hold(' ')} aria-label={tx('Hold to run')} title={tx('Hold to run')}><ChevronsUp className="w-4 h-4" /></button>
      </div>
    </div>
  );
}

/** OEE of each department today so far, from the live records, with its factors; a click colours the floor by it. */
function TwinOeeBlock({ oee, onHeat }: { oee: NonNullable<TwinState['oee']>; onHeat: () => void }) {
  const { tx, lang } = useTx();
  const label = (d: string) => tx(d === 'COPPER' ? 'Copper / busbar' : d === 'ELECTRICAL' ? 'Electrical' : 'Mechanical');
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{oee.isToday ? tx('OEE today') : `OEE · ${dayText(oee.day, lang)}`}</span>
        <span className="flex items-center gap-2 text-[11px]">
          <button onClick={onHeat} className="text-brand-700 dark:text-brand-300 hover:underline">{tx('On the floor')}</button>
          <Link href="/oee?range=today" className="text-brand-700 dark:text-brand-300 hover:underline">{tx('Analysis')}</Link>
        </span>
      </div>
      {oee.departments.map((d) => (
        <Link key={d.department} href={`/oee?department=${d.department}&range=today`} className="block rounded-md border px-2.5 py-2 hover:bg-muted/50">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium">{label(d.department)}</span>
            <span className="font-mono font-bold text-sm" style={{ color: oeeColor(d.oee, d.target) }}>{d.oee == null ? '—' : `${d.oee}%`}</span>
          </div>
          <div className="mt-1"><FactorBars f={d} compact /></div>
          <div className="mt-1 flex justify-between text-[10px] text-muted-foreground"><span>{tx('Target')} {targetLabel(d.targetText, tx)}</span>{d.period.days > 1 && <span>{d.period.days === 7 ? tx('Last 7 days') : tx('Last {{n}} days', { n: d.period.days })} {d.period.oee == null ? '—' : `${d.period.oee}%`}</span>}</div>
        </Link>
      ))}
    </div>
  );
}
