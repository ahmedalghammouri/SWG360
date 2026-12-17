'use client';

/**
 * The 3D models of the twin: what the plant has, and the tools to add one and
 * put it where it belongs.
 *
 * A model is a GLB file for the building, a machine or any other object, or a
 * Gaussian splat file for a scan of the site. Whoever may edit the plant
 * layout uploads it here (large files go up in parts and carry on after a
 * dropped line), says what it stands for, and places it on the plan: by
 * numbers, with a click on the floor, or with two points of the model and
 * the two points of the plan they belong on. Everyone else sees the list and
 * what is loading.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AxiosError } from 'axios';
import {
  AlertTriangle, Box, Building2, Check, Cog, Crosshair, Eye, EyeOff, FileUp, Loader2, LocateFixed, MousePointerClick, MoveVertical, Plus, RefreshCw, RotateCcw, RotateCw, Save, ScanLine, Trash2, Undo2, X,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useToast } from '@/components/ui/use-toast';
import { apiProblem, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import type { ModelKind, ModelPlace, TwinModel, TwinModels, TwinState } from './types';
import { alignTwoPoints, modelFloor, useModelStatus, type Alignment, type ModelStatus, type PickMark, type PickTool } from './scene/models';
import type { Pt } from './scene/measure';

/** A placement being tried out on the picture before it is saved. */
export type ModelDraft = { id: string } & Partial<Pick<TwinModel, 'name' | 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz' | 'scale' | 'replace' | 'opacity' | 'cut'>>;
/** A tool of this panel that takes clicks on the picture. */
export interface ModelTool { tool: PickTool; hint: string; cancel: () => void }

const SPLAT = ['ply', 'spz', 'splat', 'ksplat', 'sog'];
const ACCEPT = '.glb,.ply,.spz,.splat,.ksplat,.sog';
const KIND_LABEL: Record<ModelKind, string> = { building: 'The building', equipment: 'Equipment', object: 'Object', scan: 'Site scan' };
const KIND_ICON: Record<ModelKind, React.ElementType> = { building: Building2, equipment: Cog, object: Box, scan: ScanLine };
const PLACE_KEYS = ['name', 'x', 'y', 'z', 'rx', 'ry', 'rz', 'scale', 'replace', 'opacity', 'cut'] as const;

const ext = (name: string) => (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? '').toLowerCase();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export function fmtBytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(n >= 100 * 1024 ** 2 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

/**
 * Send a file in parts. A part that takes about four seconds is short enough
 * to send again cheaply and long enough to move fast, so the size of the
 * parts follows the speed of the line. A part whose answer was lost is sent
 * again and the server says where to go on.
 */
async function sendFile(file: File, signal: AbortSignal, onSent: (bytes: number) => void): Promise<string> {
  const begin = await api.post<{ id: string; partBytes: number }>('/twin/models/uploads', { name: file.name, size: file.size }, { signal });
  let sent = 0;
  let part = Math.min(begin.partBytes, 1024 * 1024);
  let fails = 0;
  try {
    while (sent < file.size) {
      const blob = file.slice(sent, sent + part);
      const form = new FormData();
      form.append('chunk', blob, 'part');
      const started = performance.now();
      const from = sent;
      try {
        const r = await api.upload<{ received: number }>(`/twin/models/uploads/${begin.id}/parts`, form, {
          params: { offset: from }, timeout: 0, signal, onUploadProgress: (e) => onSent(from + Math.min(blob.size, e.loaded)),
        });
        const secs = (performance.now() - started) / 1000;
        sent = r.received; fails = 0;
        onSent(sent);
        part = Math.round(Math.max(256 * 1024, Math.min(begin.partBytes, (blob.size / Math.max(secs, 0.05)) * 4)));
      } catch (e) {
        if (signal.aborted) throw e;
        const status = (e as AxiosError).response?.status;
        const at = /starts at byte (\d+)/.exec(apiProblem(e).message);
        // the server holds another number of bytes than this side thought: go on from what it has
        if (status === 409 && at) { sent = Number(at[1]); onSent(sent); continue; }
        // refused for what the file is: sending it again changes nothing
        if (status && status < 500 && status !== 408 && status !== 429) throw e;
        fails += 1;
        if (fails > 5) throw e;
        await wait(Math.min(15_000, 800 * 2 ** fails));
      }
    }
  } catch (e) {
    void api.delete(`/twin/models/uploads/${begin.id}`).catch(() => undefined);
    throw e;
  }
  return begin.id;
}

/** A number field that can be typed in freely ("-", "1.") and gives a number when it is one. */
function Num({ value, onChange, step = 0.1, label, unit, digits = 3, testid, disabled }: {
  value: number; onChange: (v: number) => void; step?: number; label: string; unit?: string; digits?: number; testid?: string; disabled?: boolean;
}) {
  const shown = (v: number) => String(Math.round(v * 10 ** digits) / 10 ** digits);
  const [text, setText] = useState(shown(value));
  const typed = useRef(false);
  // a value set from outside (a tool, a revert) shows at once; while typing, the field keeps what was typed
  useEffect(() => { if (!typed.current) setText(shown(value)); typed.current = false; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [value]);
  return (
    <label className="block min-w-0">
      <span className="block truncate text-[10px] text-muted-foreground">{label}</span>
      <span className="flex items-center gap-1">
        <input value={text} disabled={disabled} inputMode="decimal" dir="ltr" data-testid={testid} aria-label={label}
          onChange={(e) => { setText(e.target.value); const n = Number(e.target.value.replace(',', '.')); if (e.target.value.trim() !== '' && Number.isFinite(n)) { typed.current = true; onChange(n); } }}
          onBlur={() => setText(shown(value))}
          onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const n = value + (e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1); onChange(Math.round(n * 1e6) / 1e6); } if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
          className="h-7 w-full min-w-0 rounded border bg-background px-1.5 py-0 font-mono text-xs disabled:opacity-50" />
        {unit && <span className="shrink-0 text-[10px] text-muted-foreground">{unit}</span>}
      </span>
    </label>
  );
}

const btn = 'inline-flex h-7 items-center justify-center gap-1 rounded-md border bg-background px-2 text-xs hover:bg-muted disabled:opacity-40';
const primary = 'inline-flex h-7 items-center justify-center gap-1 rounded-md bg-brand-700 px-2.5 text-xs font-medium text-white disabled:opacity-50';

export function ModelsPanel({ data, models, draft, setDraft, onTool, onFly, layerOn, light }: {
  data: TwinState;
  /** the plant's models with the placement being tried out laid over them */
  models: TwinModel[];
  draft: ModelDraft | null;
  setDraft: (d: ModelDraft | null) => void;
  onTool: (t: ModelTool | null) => void;
  onFly: (m: TwinModel, s: ModelStatus | undefined) => void;
  /** whether the layer a model is on is shown now */
  layerOn: (m: TwinModel) => boolean;
  /** the picture is in its lightest mode, which leaves the scan out */
  light: boolean;
}) {
  const { tx, pick, lang } = useTx();
  const { toast } = useToast();
  const qc = useQueryClient();
  const status = useModelStatus();
  const canEdit = data.scene.canEdit;
  const info = useQuery({ queryKey: ['twin-models'], queryFn: () => api.get<TwinModels>('/twin/models'), staleTime: 30_000, enabled: canEdit });
  const saved = useMemo(() => data.models ?? [], [data.models]);

  const [sel, setSel] = useState<string | null>(null);
  const cur = models.find((m) => m.id === sel) ?? null;
  const was = saved.find((m) => m.id === sel) ?? null;
  const dirty = !!draft && !!was && draft.id === was.id && PLACE_KEYS.some((k) => draft[k] !== undefined && draft[k] !== was[k]);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const fail = useCallback((e: unknown) => { const p = apiProblem(e); toast({ title: tx(p.message), variant: 'destructive' }); }, [toast, tx]);
  const refresh = useCallback(async () => { await Promise.all([qc.invalidateQueries({ queryKey: ['twin'] }), qc.invalidateQueries({ queryKey: ['twin-models'] })]); }, [qc]);
  const nfmt = useMemo(() => new Intl.NumberFormat(lang === 'ar' ? 'ar-SA-u-nu-latn' : 'en-GB'), [lang]);

  const edit = (patch: Partial<Omit<ModelDraft, 'id'>>) => { if (cur) setDraft({ ...(draft?.id === cur.id ? draft : {}), ...patch, id: cur.id }); };
  const choose = (id: string | null) => { if (id !== sel) { setDraft(null); setAlign(null); setPlacing(false); setConfirm(false); } setSel(id); };

  // ── adding a model, or giving one a new file
  const input = useRef<HTMLInputElement>(null);
  const replacing = useRef<string | null>(null);
  const [pending, setPending] = useState<{ file: File; kind: ModelKind; machine: string; name: string; replaces: string | null } | null>(null);
  const [up, setUp] = useState<{ name: string; size: number; sent: number; checking: boolean } | null>(null);
  const [upError, setUpError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const taken = useMemo(() => new Map(saved.filter((m) => m.kind === 'equipment' && m.machine).map((m) => [m.machine!, m])), [saved]);
  const machines = useMemo(() => data.machines.filter((m) => m.pos && m.type !== 'CRANE').sort((a, b) => a.code.localeCompare(b.code)), [data.machines]);

  const onFile = (file: File | undefined) => {
    setUpError(null);
    if (!file) return;
    const e = ext(file.name);
    const replaces = replacing.current;
    replacing.current = null;
    const old = replaces ? saved.find((m) => m.id === replaces) : undefined;
    if (e !== 'glb' && !SPLAT.includes(e)) return setUpError(tx('Models are GLB files; site scans are Gaussian splat files (.ply, .spz, .splat, .ksplat or .sog)'));
    const max = info.data?.maxBytes;
    if (max && file.size > max) return setUpError(tx('The file is {{mb}} MB; the largest model this plant accepts is {{max}} MB', { mb: Math.ceil(file.size / 1048576), max: Math.round(max / 1048576) }));
    if (old && (old.kind === 'scan') !== (e !== 'glb')) return setUpError(tx('A site scan is replaced by a splat file, and a model by a GLB file'));
    if (old) return void start({ file, kind: old.kind, machine: old.machine ?? '', name: old.name, replaces: old.id });
    setPending({ file, kind: e === 'glb' ? 'equipment' : 'scan', machine: '', name: file.name.replace(/\.[a-z0-9]+$/i, ''), replaces: null });
  };

  const start = async (p: NonNullable<typeof pending>) => {
    setPending(null); setUpError(null);
    const ctl = new AbortController();
    abort.current = ctl;
    setUp({ name: p.file.name, size: p.file.size, sent: 0, checking: false });
    try {
      const id = await sendFile(p.file, ctl.signal, (sent) => setUp((u) => (u ? { ...u, sent } : u)));
      setUp((u) => (u ? { ...u, sent: u.size, checking: true } : u));
      const made = await api.post<TwinModel>(`/twin/models/uploads/${id}/complete`, {
        kind: p.kind, name: p.name.trim() || undefined, ...(p.kind === 'equipment' && p.machine ? { machine: p.machine } : {}), ...(p.replaces ? { replaces: p.replaces } : {}),
      }, { timeout: 120_000, signal: ctl.signal });
      await refresh();
      setDraft(null);
      setSel(made.id);
      toast({ title: p.replaces ? tx('The file of {{name}} was replaced', { name: made.name }) : tx('{{name}} was added to the twin', { name: made.name }), variant: 'success' });
    } catch (e) {
      if (!ctl.signal.aborted) setUpError(tx(apiProblem(e).message));
    } finally {
      setUp(null);
      abort.current = null;
    }
  };

  // ── saving, hiding, removing
  const save = async () => {
    if (!draft || !was) return;
    setBusy(true);
    try {
      const body = Object.fromEntries(PLACE_KEYS.filter((k) => draft[k] !== undefined && draft[k] !== was[k]).map((k) => [k, draft[k]]));
      await api.patch(`/twin/models/${was.id}`, body);
      // the picture keeps the placement tried out until the saved one has arrived, so the model does not jump back for a moment
      await refresh();
      setDraft(null);
      toast({ title: tx('Placement of {{name}} saved', { name: draft.name ?? was.name }), variant: 'success' });
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const patch = async (m: TwinModel, body: Record<string, unknown>) => {
    setBusy(true);
    try { await api.patch(`/twin/models/${m.id}`, body); await refresh(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const remove = async (m: TwinModel) => {
    setBusy(true);
    try {
      await api.delete(`/twin/models/${m.id}`);
      setDraft(null); setSel(null); setConfirm(false);
      await refresh();
      toast({ title: tx('{{name}} was removed from the twin', { name: m.name }), variant: 'success' });
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  // ── tools on the picture: a place by a click, and laying the model on the plan with two points
  const [placing, setPlacing] = useState(false);
  const [align, setAlign] = useState<{ base: ModelPlace; pts: Pt[]; keep: boolean | null } | null>(null);
  const linked = !!cur && cur.kind === 'equipment' && !!cur.machine;
  const st = cur ? status[cur.id] : undefined;
  const result = useMemo<Alignment | null>(() => {
    if (!align || align.pts.length < 4) return null;
    const [a1, b1, a2, b2] = align.pts;
    const free = alignTwoPoints(align.base, a1, b1, a2, b2, false);
    if (!free) return null;
    // a file in metres keeps its size when the two distances agree to within 2 %; otherwise it takes the size the plan gives
    const keep = align.keep ?? Math.abs(free.planDist / free.modelDist - 1) <= 0.02;
    return keep ? alignTwoPoints(align.base, a1, b1, a2, b2, true) : free;
  }, [align]);
  const keeping = align ? align.keep ?? (result ? Math.abs(result.planDist / result.modelDist - 1) <= 0.02 : true) : true;
  // the model moves to where the two points put it as soon as they are in, so the result is seen before it is used
  useEffect(() => { if (result && cur) setDraft({ ...(draft?.id === cur.id ? draft : {}), id: cur.id, ...result.place }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [result]);

  const stopTools = useCallback((revert: boolean) => {
    if (revert && align && cur) setDraft({ ...(draft?.id === cur.id ? draft : {}), id: cur.id, x: align.base.x, z: align.base.z, ry: align.base.ry, scale: align.base.scale });
    setAlign(null); setPlacing(false);
  }, [align, cur, draft, setDraft]);
  const live = useRef({ cur, st, draft, stopTools });
  live.current = { cur, st, draft, stopTools };

  const step = align ? Math.min(4, align.pts.length) : -1;
  const hint = placing
    ? tx('Click on the floor where the middle of the model goes. The cursor catches on corners, edges, unit positions and drawing lines; hold Alt to place it freely.')
    : step === 0 ? tx('Click a point of the model that you can also find on the plan: a corner of the hall, the foot of a column, a survey mark.')
    : step === 1 ? tx('Now click where that point belongs on the plan.')
    : step === 2 ? tx('Click a second point of the model, as far from the first as you can.')
    : step === 3 ? tx('Now click where the second point belongs on the plan.')
    : null;
  const marks = useMemo<PickMark[]>(() => (align ? align.pts.map((p, i) => ({ x: p[0], z: p[1], label: `${i < 2 ? 'A' : 'B'}${i % 2 ? '′' : ''}`, plan: i % 2 === 1 })) : []), [align]);
  useEffect(() => {
    if (!hint) { onTool(null); return; }
    const tool: PickTool = {
      snap: placing || step % 2 === 1,
      marks,
      onPoint: (p) => {
        const { cur: m, st: s, draft: d } = live.current;
        if (!m) return;
        if (placing) {
          const c = s?.centre ?? [0, 0];
          setDraft({ ...(d?.id === m.id ? d : {}), id: m.id, x: r3(p[0] - c[0]), z: r3(p[1] - c[1]) });
          setPlacing(false);
          return;
        }
        setAlign((a) => (a && a.pts.length < 4 ? { ...a, pts: [...a.pts, p] } : a));
      },
    };
    onTool({ tool, hint, cancel: () => live.current.stopTools(true) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hint, placing, step, marks]);
  useEffect(() => () => onTool(null), [onTool]);

  const toFloor = () => {
    if (!cur) return;
    const f = modelFloor(cur.id);
    if (f == null) return void toast({ title: tx('The model is not in the picture yet'), variant: 'destructive' });
    edit({ y: r3(cur.y - f) });
  };

  const up3 = cur ? (cur.rx === 0 && cur.rz === 0 ? 'y' : cur.rx === 180 && cur.rz === 0 ? '-y' : cur.rx === -90 && cur.rz === 0 ? 'z' : 'custom') : 'y';
  const [fine, setFine] = useState(false);

  const stateLine = (m: TwinModel): { text: string; tone?: 'bad' | 'busy' } => {
    const s = status[m.id];
    if (!m.visible) return { text: tx('Hidden') };
    if (!layerOn(m)) return { text: m.kind === 'scan' && light ? tx('Left out of the lightest picture') : tx('Its layer is off') };
    if (!s || s.state === 'loading') return { text: tx('Loading {{pct}}%', { pct: Math.round((s?.progress ?? 0) * 100) }), tone: 'busy' };
    if (s.state === 'error') return { text: tx(s.error ?? 'The model could not be read'), tone: 'bad' };
    if (s.state === 'off') return { text: tx('Its layer is off') };
    return { text: m.kind === 'scan' ? tx('{{n}} splats', { n: nfmt.format(s.count ?? 0) }) : tx('{{n}} triangles', { n: nfmt.format(s.count ?? 0) }) };
  };

  return (
    <div className="space-y-3 text-xs" data-testid="twin-models">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold">{tx('3D models')}</div>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{tx('Real models shown with what the system draws, or in its place: the building, machines and other objects as GLB files, and a scan of the site as Gaussian splats.')}</p>
        </div>
        {canEdit && (
          <button className={cn(primary, 'shrink-0')} disabled={!!up} onClick={() => { replacing.current = null; input.current?.click(); }} data-testid="model-add"><Plus className="h-3.5 w-3.5" />{tx('Add a model')}</button>
        )}
        <input ref={input} type="file" accept={ACCEPT} className="hidden" data-testid="model-file" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
      </div>

      {upError && (
        <div className="flex items-start gap-2 rounded-md border border-rose-500/50 bg-rose-500/10 p-2 text-rose-700 dark:text-rose-300" role="alert" data-testid="model-error">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span className="min-w-0 flex-1">{upError}</span>
          <button onClick={() => setUpError(null)} aria-label={tx('Close')}><X className="h-3.5 w-3.5" /></button>
        </div>
      )}

      {pending && (
        <div className="space-y-2 rounded-md border border-brand-700/40 bg-brand-700/5 p-2.5" data-testid="model-pending">
          <div className="flex items-center gap-1.5 font-medium"><FileUp className="h-3.5 w-3.5 shrink-0" /><span className="truncate" dir="ltr">{pending.file.name}</span><span className="shrink-0 text-muted-foreground">· <span dir="ltr">{fmtBytes(pending.file.size)}</span></span></div>
          {pending.kind === 'scan' ? (
            <p className="text-[11px] text-muted-foreground">{tx('A scan of the site as Gaussian splats. After the upload, lay it on the plan with two points.')}</p>
          ) : (
            <div className="space-y-1">
              <div className="text-[11px] text-muted-foreground">{tx('What does this model stand for?')}</div>
              {(['equipment', 'building', 'object'] as ModelKind[]).map((k) => (
                <label key={k} className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-muted/60">
                  <input type="radio" name="model-kind" checked={pending.kind === k} onChange={() => setPending({ ...pending, kind: k })} />
                  {tx(k === 'equipment' ? 'A machine or other equipment' : k === 'building' ? 'The building' : 'Another object')}
                </label>
              ))}
              {pending.kind === 'equipment' && (
                <label className="block pt-1">
                  <span className="block text-[10px] text-muted-foreground">{tx('The machine it stands for')}</span>
                  <select value={pending.machine} onChange={(e) => setPending({ ...pending, machine: e.target.value })} className="h-7 w-full rounded border bg-background py-0 pl-2 pr-7 text-xs" data-testid="model-machine">
                    <option value="">{tx('None: it stands on the plan on its own')}</option>
                    {machines.map((m) => <option key={m.id} value={m.code}>{m.code} · {pick(m)}{taken.has(m.code) ? ` (${tx('has a model')})` : ''}</option>)}
                  </select>
                  {pending.machine && taken.has(pending.machine) && <span className="mt-1 block text-[11px] text-amber-700 dark:text-amber-300">{tx('This file takes the place of the model the machine has; its placement is kept.')}</span>}
                </label>
              )}
            </div>
          )}
          <label className="block">
            <span className="block text-[10px] text-muted-foreground">{tx('Name')}</span>
            <input value={pending.name} onChange={(e) => setPending({ ...pending, name: e.target.value })} maxLength={120} className="h-7 w-full rounded border bg-background px-1.5 py-0 text-xs" />
          </label>
          <div className="flex justify-end gap-1.5">
            <button className={btn} onClick={() => setPending(null)}>{tx('Cancel')}</button>
            <button className={primary} onClick={() => void start(pending)} data-testid="model-upload"><FileUp className="h-3.5 w-3.5" />{tx('Upload')}</button>
          </div>
        </div>
      )}

      {up && (
        <div className="space-y-1.5 rounded-md border p-2.5" data-testid="model-progress">
          <div className="flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /><span className="truncate font-medium" dir="ltr">{up.name}</span></div>
          <div className="h-1.5 overflow-hidden rounded bg-muted"><div className="h-full bg-brand-700 transition-[width]" style={{ width: `${Math.round((up.sent / Math.max(1, up.size)) * 100)}%` }} /></div>
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>{up.checking ? tx('Checking the file...') : <span dir="ltr">{fmtBytes(up.sent)} / {fmtBytes(up.size)} · {Math.round((up.sent / Math.max(1, up.size)) * 100)}%</span>}</span>
            <button className="underline" onClick={() => abort.current?.abort()}>{tx('Cancel')}</button>
          </div>
        </div>
      )}

      {models.length === 0 && !pending && !up && (
        <div className="rounded-md border border-dashed p-3 text-[11px] leading-relaxed text-muted-foreground">
          {canEdit
            ? tx('No models yet: the building and the equipment are drawn by the system. Add a GLB of the building or of a machine, or a Gaussian splat scan of the site. Sample files to try it with are in docs/twin/samples.')
            : tx('No models yet: the building and the equipment are drawn by the system.')}
        </div>
      )}

      <div className="space-y-1.5">
        {models.map((m) => {
          const Icon = KIND_ICON[m.kind];
          const line = stateLine(m);
          const on = sel === m.id;
          return (
            <div key={m.id} className={cn('rounded-md border', on && 'border-brand-700 bg-brand-700/5')} data-testid="model-row">
              <div className="flex items-center gap-1 ps-2.5 pe-1 py-1.5">
                <button className="flex min-w-0 flex-1 items-start gap-2 text-start" onClick={() => choose(on ? null : m.id)} aria-expanded={on}>
                  <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{m.name}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {tx(KIND_LABEL[m.kind])}{m.machine ? <> · <span className="font-mono" dir="ltr">{m.machine}</span></> : null} · <span dir="ltr">{fmtBytes(m.size)}</span> · <span className={cn(line.tone === 'bad' && 'text-rose-600', line.tone === 'busy' && 'text-amber-600')} data-testid="model-state">{line.text}</span>
                    </span>
                  </span>
                </button>
                <button className="grid h-7 w-7 shrink-0 place-items-center rounded hover:bg-muted" onClick={() => onFly(m, status[m.id])} title={tx('Go to it')} aria-label={tx('Go to it')}><LocateFixed className="h-3.5 w-3.5" /></button>
                {canEdit && (
                  <button className="grid h-7 w-7 shrink-0 place-items-center rounded hover:bg-muted" disabled={busy} onClick={() => void patch(m, { visible: !m.visible })} title={m.visible ? tx('Hide it for everyone') : tx('Show it')} aria-label={m.visible ? tx('Hide it for everyone') : tx('Show it')} aria-pressed={m.visible} data-testid="model-eye">
                    {m.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />}
                  </button>
                )}
              </div>

              {on && cur && canEdit && (
                <div className="space-y-2.5 border-t p-2.5" data-testid="model-form">
                  {dirty && (
                    <div className="flex items-center justify-between gap-2 rounded-md bg-amber-500/15 px-2 py-1.5">
                      <span className="text-amber-800 dark:text-amber-200">{tx('Not saved yet')}</span>
                      <span className="flex gap-1.5">
                        <button className={btn} disabled={busy} onClick={() => { setDraft(null); setAlign(null); setPlacing(false); }} data-testid="model-revert"><Undo2 className="h-3.5 w-3.5" />{tx('Revert')}</button>
                        <button className={primary} disabled={busy} onClick={() => void save()} data-testid="model-save"><Save className="h-3.5 w-3.5" />{tx('Save')}</button>
                      </span>
                    </div>
                  )}

                  <label className="block">
                    <span className="block text-[10px] text-muted-foreground">{tx('Name')}</span>
                    <input value={cur.name} onChange={(e) => edit({ name: e.target.value })} maxLength={120} className="h-7 w-full rounded border bg-background px-1.5 py-0 text-xs" />
                  </label>

                  <div className="text-[11px] text-muted-foreground" data-testid="model-size">
                    {st?.size
                      ? <>{tx('As placed it measures')} <b className="font-mono text-foreground" dir="ltr">{st.size[0].toFixed(2)} × {st.size[1].toFixed(2)} × {st.size[2].toFixed(2)} m</b> <span>({tx('across, deep, high')})</span></>
                      : tx('Its size shows once it is in the picture')}
                  </div>

                  <div>
                    <div className="mb-1 font-medium">{linked ? tx('Offset from the place of {{machine}} on the layout', { machine: cur.machine }) : tx('Place on the plan')}</div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <Num label="X" unit="m" value={cur.x} onChange={(v) => edit({ x: v })} testid="model-x" />
                      <Num label="Y" unit="m" value={cur.z} onChange={(v) => edit({ z: v })} testid="model-z" />
                      <Num label={tx('Height')} unit="m" value={cur.y} onChange={(v) => edit({ y: v })} step={0.01} testid="model-y" />
                    </div>
                    <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                      <Num label={tx('Turned by')} unit="°" value={cur.ry} onChange={(v) => edit({ ry: v })} step={1} digits={2} testid="model-ry" />
                      <Num label={tx('Scale')} value={cur.scale} onChange={(v) => { if (v > 0) edit({ scale: v }); }} step={0.01} digits={6} testid="model-scale" />
                      <div className="flex items-end gap-1">
                        <button className={cn(btn, 'px-1.5')} onClick={() => edit({ ry: ((cur.ry - 90 + 540) % 360) - 180 })} title={tx('Quarter turn to the left')} aria-label={tx('Quarter turn to the left')}><RotateCcw className="h-3.5 w-3.5" /></button>
                        <button className={cn(btn, 'px-1.5')} onClick={() => edit({ ry: ((cur.ry + 90 + 540) % 360) - 180 })} title={tx('Quarter turn to the right')} aria-label={tx('Quarter turn to the right')}><RotateCw className="h-3.5 w-3.5" /></button>
                      </div>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                      <span>{tx('The file is in')}</span>
                      {([[1, 'm'], [0.01, 'cm'], [0.001, 'mm']] as Array<[number, string]>).map(([v, l]) => (
                        <button key={l} className={cn('rounded border px-1.5 py-0.5', Math.abs(cur.scale - v) < 1e-9 ? 'border-brand-700 text-brand-700 dark:text-brand-300' : 'hover:bg-muted')} onClick={() => edit({ scale: v })} dir="ltr">{l}</button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block">
                      <span className="block text-[10px] text-muted-foreground">{tx('Which way is up in the file')}</span>
                      <select value={up3} onChange={(e) => { const v = e.target.value; if (v === 'custom') return setFine(true); edit({ rx: v === '-y' ? 180 : v === 'z' ? -90 : 0, rz: 0 }); }} className="h-7 w-full rounded border bg-background py-0 pl-2 pr-7 text-xs" data-testid="model-up">
                        <option value="y">{tx('Y up (the GLB standard)')}</option>
                        <option value="-y">{tx('Y down (most captured scans)')}</option>
                        <option value="z">{tx('Z up (CAD and survey files)')}</option>
                        <option value="custom">{tx('Set by angles')}</option>
                      </select>
                    </label>
                    {(fine || up3 === 'custom') && (
                      <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                        <Num label={tx('Tilt about X')} unit="°" value={cur.rx} onChange={(v) => edit({ rx: v })} step={1} digits={2} />
                        <Num label={tx('Tilt about Z')} unit="°" value={cur.rz} onChange={(v) => edit({ rz: v })} step={1} digits={2} />
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <button className={btn} onClick={toFloor} disabled={st?.state !== 'ready'} title={tx('Lower or lift the model so that its own floor lies on the floor of the plant')} data-testid="model-floor"><MoveVertical className="h-3.5 w-3.5" />{tx('Put it on the floor')}</button>
                    {!linked && <button className={cn(btn, placing && 'border-brand-700 text-brand-700 dark:text-brand-300')} onClick={() => { setAlign(null); setPlacing((x) => !x); }} disabled={st?.state !== 'ready'} data-testid="model-place"><MousePointerClick className="h-3.5 w-3.5" />{tx('Place with a click')}</button>}
                    {!linked && <button className={cn(btn, align && 'border-brand-700 text-brand-700 dark:text-brand-300')} disabled={st?.state !== 'ready'} data-testid="model-align"
                      onClick={() => { setPlacing(false); setAlign((a) => (a ? null : { base: { x: cur.x, y: cur.y, z: cur.z, rx: cur.rx, ry: cur.ry, rz: cur.rz, scale: cur.scale }, pts: [], keep: null })); }}><Crosshair className="h-3.5 w-3.5" />{tx('Lay on the plan with two points')}</button>}
                  </div>

                  {align && (
                    <div className="space-y-1.5 rounded-md border border-cyan-600/50 bg-cyan-500/5 p-2" data-testid="model-align-box">
                      <ol className="space-y-0.5">
                        {[tx('A point of the model'), tx('Where it belongs on the plan'), tx('A second point of the model'), tx('Where the second belongs on the plan')].map((l, i) => (
                          <li key={i} className={cn('flex items-center gap-1.5', i === step && 'font-semibold text-foreground', i > step && 'text-muted-foreground')}>
                            {i < step ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <span className="grid h-3.5 w-3.5 place-items-center rounded-full border text-[9px]" dir="ltr">{i + 1}</span>}
                            <span>{l}</span>
                            {align.pts[i] && <span className="ms-auto font-mono text-[10px] text-muted-foreground"><span dir="ltr">{align.pts[i][0].toFixed(2)} · {align.pts[i][1].toFixed(2)}</span></span>}
                          </li>
                        ))}
                      </ol>
                      {result && (
                        <div className="space-y-1 border-t pt-1.5" data-testid="model-align-result">
                          <div>{tx('Between the two points')}: <b className="font-mono" dir="ltr">{result.modelDist.toFixed(2)} m</b> {tx('in the model')}, <b className="font-mono" dir="ltr">{result.planDist.toFixed(2)} m</b> {tx('on the plan')}</div>
                          <label className="flex cursor-pointer items-center gap-2">
                            <input type="checkbox" className="rounded" checked={keeping} onChange={() => setAlign((a) => (a ? { ...a, keep: !keeping } : a))} data-testid="model-keep" />{tx('Keep the size of the model')}
                          </label>
                          <div className="text-[11px] text-muted-foreground">
                            {keeping
                              ? (result.miss > 0.005 ? tx('Each point lands {{d}} m from where it belongs.', { d: result.miss.toFixed(2) }) : tx('Both points land where they belong.'))
                              : tx('The model is sized by {{k}} so that both points land where they belong.', { k: (result.place.scale / align.base.scale).toFixed(4) })}
                          </div>
                        </div>
                      )}
                      <div className="flex justify-end gap-1.5">
                        <button className={btn} onClick={() => stopTools(true)}>{tx('Cancel')}</button>
                        {align.pts.length > 0 && <button className={btn} onClick={() => { stopTools(true); setAlign({ base: align.base, pts: [], keep: null }); }}>{tx('Start again')}</button>}
                        {result && <button className={primary} onClick={() => stopTools(false)} data-testid="model-align-use">{tx('Use it')}</button>}
                      </div>
                    </div>
                  )}

                  {(cur.kind === 'building' || cur.kind === 'equipment') && (
                    <label className="flex cursor-pointer items-start gap-2">
                      <input type="checkbox" className="mt-0.5 rounded" checked={cur.replace} onChange={() => edit({ replace: !cur.replace })} data-testid="model-replace" />
                      <span>{cur.kind === 'building' ? tx('Show it in place of the walls, roof and columns the system draws') : tx('Show it in place of the machine the system draws')}</span>
                    </label>
                  )}

                  {cur.kind !== 'equipment' && (
                    <div className="flex items-end gap-2">
                      <label className="flex flex-1 cursor-pointer items-start gap-2">
                        <input type="checkbox" className="mt-0.5 rounded" checked={cur.cut != null} onChange={() => edit({ cut: cur.cut != null ? null : 3.5 })} data-testid="model-cut-on" />
                        <span>{tx('Cut it open when seen from above, so its roof does not hide the plant')}</span>
                      </label>
                      {cur.cut != null && <div className="w-20 shrink-0"><Num label={tx('Cut at')} unit="m" value={cur.cut} onChange={(v) => { if (v > 0) edit({ cut: v }); }} step={0.5} digits={2} testid="model-cut" /></div>}
                    </div>
                  )}

                  {cur.kind === 'scan' && (
                    <label className="block">
                      <span className="flex justify-between text-[10px] text-muted-foreground"><span>{tx('How solid the scan is drawn')}</span><span dir="ltr">{Math.round(cur.opacity * 100)}%</span></span>
                      <input type="range" min={10} max={100} step={5} value={Math.round(cur.opacity * 100)} onChange={(e) => edit({ opacity: Number(e.target.value) / 100 })} className="w-full" data-testid="model-opacity" />
                    </label>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-1.5 border-t pt-2">
                    <span className="min-w-0 truncate text-[11px] text-muted-foreground" title={cur.file}><span dir="ltr">{cur.file}</span>{cur.uploadedBy ? ` · ${cur.uploadedBy}` : ''}</span>
                    {confirm ? (
                      <span className="flex items-center gap-1.5">
                        <span className="text-rose-600">{tx('Remove the model and its file?')}</span>
                        <button className={btn} onClick={() => setConfirm(false)}>{tx('Keep')}</button>
                        <button className="inline-flex h-7 items-center gap-1 rounded-md bg-rose-600 px-2 text-xs font-medium text-white disabled:opacity-50" disabled={busy} onClick={() => void remove(cur)} data-testid="model-remove-yes">{tx('Remove')}</button>
                      </span>
                    ) : (
                      <span className="flex gap-1.5">
                        <button className={btn} disabled={!!up} onClick={() => { replacing.current = cur.id; input.current?.click(); }} title={tx('Give the model a new file; its placement is kept')}><RefreshCw className="h-3.5 w-3.5" />{tx('New file')}</button>
                        <button className={cn(btn, 'text-rose-600')} onClick={() => setConfirm(true)} data-testid="model-remove"><Trash2 className="h-3.5 w-3.5" />{tx('Remove')}</button>
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {canEdit && info.data && (
        <p className="text-[11px] leading-snug text-muted-foreground" data-testid="model-limits">
          {tx('Up to {{max}} MB a file. The models hold {{used}} on the server', { max: Math.round(info.data.maxBytes / 1048576), used: fmtBytes(info.data.usedBytes) })}
          {info.data.freeBytes != null ? `; ${tx('{{free}} are free', { free: fmtBytes(info.data.freeBytes) })}` : ''}.
        </p>
      )}
    </div>
  );
}
