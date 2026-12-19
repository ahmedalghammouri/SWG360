'use client';

/**
 * Import of the plant layout drawing (DXF) into the digital twin: choose the
 * file, see what the drawing gives (areas found and their size against the
 * listed m², machines and terminals placed, lines kept as underlay), then
 * use it as the plant layout.
 */
import { useMemo, useRef, useState } from 'react';
import { CheckCircle2, FileUp, Loader2, PencilRuler, Upload } from 'lucide-react';

import { api } from '@/services/api.client';
import { apiProblem, fmtNum, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Mono, Problems } from '@/components/swg/ui';
import { ZONE_COLOR, type DxfImport, type PlantLayout, type TwinLayout } from './types';
import { InfoTip } from '@/components/swg/info-tip';

const UNITS = ['auto', 'mm', 'cm', 'm', 'in', 'ft'] as const;
const UNIT_NAME: Record<string, string> = { mm: 'millimetres', cm: 'centimetres', m: 'metres', in: 'inches', ft: 'feet' };
const UNITS_FROM: Record<DxfImport['unitsFrom'], string> = {
  header: 'from the drawing header', note: 'from the UNITS note on the drawing', size: 'guessed from the size of the plan', given: 'as chosen here',
};
export const metres = (n: number) => (Math.round(n * 100) / 100).toFixed(2).replace(/\.?0+$/, '');

/** Path of the drawing lines kept under the plan. */
export function underlayPath(lines: number[][] | undefined): string {
  if (!lines?.length) return '';
  const out: string[] = [];
  for (const l of lines) {
    if (l.length < 4) continue;
    out.push(`M${l[0]} ${l[1]}`);
    for (let i = 2; i + 1 < l.length; i += 2) out.push(`L${l[i]} ${l[i + 1]}`);
  }
  return out.join('');
}

/** A small plan of a layout: its areas over the lines of the drawing. */
export function PlanThumb({ layout, types, found, dark, className }: { layout: PlantLayout; types: Record<string, string>; found?: Set<string>; dark: boolean; className?: string }) {
  const lines = useMemo(() => underlayPath(layout.underlay), [layout.underlay]);
  const w = Math.max(1, layout.building.w), d = Math.max(1, layout.building.d);
  const pad = Math.max(w, d) * 0.03;
  return (
    <svg viewBox={`${-pad} ${-pad} ${w + pad * 2} ${d + pad * 2}`} className={cn('w-full rounded-lg border', className)} style={{ background: dark ? '#0b1220' : '#f8fafc' }} preserveAspectRatio="xMidYMid meet">
      <rect x={0} y={0} width={w} height={d} fill={dark ? '#111a2e' : '#ffffff'} stroke={dark ? '#cbd5e1' : '#0f172a'} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      {lines && <path d={lines} fill="none" stroke={dark ? 'rgba(148,163,184,.55)' : 'rgba(71,85,105,.55)'} strokeWidth={0.75} vectorEffect="non-scaling-stroke" />}
      {Object.entries(layout.areas).map(([code, r]) => {
        const ok = !found || found.has(code);
        const col = ZONE_COLOR[types[code]] ?? '#64748b';
        const fs = Math.max(1.4, Math.min(r.w, r.d) * 0.18);
        return (
          <g key={code} opacity={ok ? 1 : 0.55}>
            <rect x={r.x} y={r.z} width={r.w} height={r.d} fill={col} fillOpacity={ok ? 0.22 : 0.06} stroke={ok ? col : '#94a3b8'} strokeDasharray={ok ? undefined : '4 3'} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
            <text x={r.x + r.w / 2} y={r.z + r.d / 2 + fs * 0.35} fontSize={fs} fontWeight={700} textAnchor="middle" fill={dark ? '#f1f5f9' : '#0f172a'}>{code}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function DxfDialog({ plant, dark, onClose, onDone }: { plant: TwinLayout; dark: boolean; onClose: () => void; onDone: (fileName: string) => void }) {
  const { tx, pick } = useTx();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [units, setUnits] = useState<(typeof UNITS)[number]>('auto');
  const [report, setReport] = useState<DxfImport | null>(null);
  const [busy, setBusy] = useState<'check' | 'commit' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const types = useMemo(() => Object.fromEntries(plant.areas.map((a) => [a.code, a.type])), [plant.areas]);
  const names = useMemo(() => Object.fromEntries(plant.areas.map((a) => [a.code, pick(a, 'name')])), [plant.areas, pick]);

  const send = async (f: File, u: string, commit: boolean) => {
    setBusy(commit ? 'commit' : 'check');
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', f);
      const r = await api.upload<DxfImport>(`/twin/layout/import?commit=${commit}${u !== 'auto' ? `&units=${u}` : ''}`, fd, { timeout: 120_000 });
      if (commit) onDone(r.fileName);
      else setReport(r);
    } catch (e) {
      setError(apiProblem(e).message);
      if (!commit) setReport(null);
    } finally {
      setBusy(null);
    }
  };
  const choose = (f: File | null | undefined) => {
    if (!f) return;
    setFile(f);
    setReport(null);
    void send(f, units, false);
  };
  const found = useMemo(() => new Set(report?.matched.map((m) => m.code) ?? []), [report]);

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-4xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><FileUp className="w-5 h-5 text-brand-600" />{tx('Import the layout drawing (DXF)')}</DialogTitle>
        </DialogHeader>

        <div
          className="rounded-xl border-2 border-dashed p-4 text-center transition hover:bg-muted/40"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); choose(e.dataTransfer.files?.[0]); }}
        >
          <input ref={input} type="file" accept=".dxf" className="hidden" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
          <PencilRuler className="mx-auto mb-2 w-7 h-7 text-brand-600" />
          {file
            ? <div className="text-sm font-medium"><Mono>{file.name}</Mono> <span className="text-muted-foreground">· <bdi>{fmtNum(Math.max(1, Math.round(file.size / 1024)))} KB</bdi></span></div>
            : <div className="text-sm font-medium flex items-center gap-1">{tx('Choose the DXF file of the plant layout')}<InfoTip>{tx('In AutoCAD use Save As and pick DXF. Each area is the closed polyline with its code or name written inside it; a machine or a terminal stands where its code is written. Every other line is kept under the plan as a guide.')}</InfoTip></div>}
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <Button size="sm" onClick={() => input.current?.click()} disabled={!!busy}><Upload className="w-4 h-4" />{file ? tx('Choose another file') : tx('Choose file')}</Button>
            <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              {tx('Drawing units')}
              <select
                value={units}
                disabled={!!busy}
                onChange={(e) => { const u = e.target.value as (typeof UNITS)[number]; setUnits(u); if (file) void send(file, u, false); }}
                className="h-8 rounded-md border bg-background py-0 pl-2 pr-7 text-xs text-foreground"
              >
                {UNITS.map((u) => <option key={u} value={u}>{u === 'auto' ? tx('Find out from the drawing') : `${u} · ${tx(UNIT_NAME[u])}`}</option>)}
              </select>
            </label>
          </div>
        </div>

        {busy === 'check' && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" />{tx('Reading the drawing…')}</div>}
        {busy === 'commit' && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" />{tx('Saving…')}</div>}
        {error && <Problems title={error} />}

        {report && (
          <div className="space-y-3">
            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
              <PlanThumb layout={report.layout} types={types} found={found} dark={dark} className="max-h-[340px]" />
              <div className="space-y-2 text-sm">
                <div className="grid grid-cols-2 gap-2">
                  <Fact k={tx('Drawing units')} v={<><bdi>{report.units}</bdi> <span className="text-xs font-normal text-muted-foreground">({tx(UNITS_FROM[report.unitsFrom])})</span></>} />
                  <Fact k={tx('Plan size')} v={<bdi>{metres(report.extent.w)} × {metres(report.extent.d)} m</bdi>} />
                  <Fact k={tx('Areas found')} v={<bdi>{report.matched.length} / {report.matched.length + report.unmatched.length}</bdi>} tone={report.unmatched.length ? 'warn' : 'good'} />
                  <Fact k={tx('Lines kept under the plan')} v={fmtNum(report.underlayLines)} />
                  <Fact k={tx('Machines placed by the drawing')} v={<bdi>{report.machines.length} / {plant.machines.length}</bdi>} />
                  <Fact k={tx('Terminals placed by the drawing')} v={<bdi>{report.stations.length} / {plant.stations.length}</bdi>} />
                </div>
                {!!report.unmatched.length && (
                  <Problems tone="warn" title="Not found in the drawing: these areas keep the place they have now" problems={report.unmatched.map((u) => `${u.code} · ${names[u.code] ?? u.name}`)} />
                )}
                {!!report.warnings.length && <Problems tone="warn" title="Notes from reading the drawing" problems={report.warnings} />}
                {!report.unmatched.length && !report.warnings.length && (
                  <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-emerald-800 dark:text-emerald-200"><CheckCircle2 className="w-4 h-4 shrink-0" />{tx('Every area of the plant was found in the drawing.')}</div>
                )}
              </div>
            </div>

            {!!report.matched.length && (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-[13px]">
                  <thead className="bg-muted/50 text-xs text-muted-foreground">
                    <tr>
                      <th className="px-2.5 py-1.5 text-start font-medium">{tx('Area')}</th>
                      <th className="px-2.5 py-1.5 text-start font-medium">{tx('Found by')}</th>
                      <th className="whitespace-nowrap px-2.5 py-1.5 text-end font-medium">{tx('Size')}</th>
                      <th className="whitespace-nowrap px-2.5 py-1.5 text-end font-medium">{tx('In the drawing')}</th>
                      <th className="whitespace-nowrap px-2.5 py-1.5 text-end font-medium">{tx('Listed')}</th>
                      <th className="whitespace-nowrap px-2.5 py-1.5 text-end font-medium">{tx('Difference')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.matched.map((m) => (
                      <tr key={m.code} className="border-t">
                        <td className="px-2.5 py-1.5"><Mono>{m.code}</Mono> <span className="text-muted-foreground">{names[m.code] ?? m.name}</span></td>
                        <td className="px-2.5 py-1.5 text-muted-foreground">{m.by === 'layer' ? tx('its layer') : tx('its name inside')} <bdi className="text-foreground">“{m.label}”</bdi></td>
                        <td className="whitespace-nowrap px-2.5 py-1.5 text-end font-mono tabular-nums"><bdi>{metres(m.rect.w)} × {metres(m.rect.d)} m</bdi></td>
                        <td className="whitespace-nowrap px-2.5 py-1.5 text-end font-mono tabular-nums"><bdi>{fmtNum(m.m2)} m²</bdi></td>
                        <td className="whitespace-nowrap px-2.5 py-1.5 text-end font-mono tabular-nums text-muted-foreground"><bdi>{m.masterM2 != null ? `${fmtNum(m.masterM2)} m²` : '—'}</bdi></td>
                        <td className={cn('whitespace-nowrap px-2.5 py-1.5 text-end font-mono tabular-nums', m.deltaPct != null && Math.abs(m.deltaPct) > 10 ? 'text-amber-600' : 'text-muted-foreground')}><bdi>{m.deltaPct != null ? `${m.deltaPct > 0 ? '+' : ''}${m.deltaPct.toFixed(1)}%` : '—'}</bdi></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <DialogFooter className="gap-2 sm:space-x-0">
          <Button variant="outline" onClick={onClose} disabled={!!busy}>{tx('Cancel')}</Button>
          <Button onClick={() => file && send(file, units, true)} disabled={!file || !report || !report.matched.length || !!busy}>
            {busy === 'commit' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}{tx('Use this drawing as the plant layout')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Fact({ k, v, tone }: { k: string; v: React.ReactNode; tone?: 'good' | 'warn' }) {
  return (
    <div className="rounded-lg border px-2.5 py-1.5">
      <div className="text-[11px] leading-tight text-muted-foreground">{k}</div>
      <div className={cn('font-semibold', tone === 'good' && 'text-emerald-600', tone === 'warn' && 'text-amber-600')}>{v}</div>
    </div>
  );
}
