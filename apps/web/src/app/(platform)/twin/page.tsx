'use client';

/**
 * Digital twin (level T1, live status): the plant in 3D with every unit in
 * work standing in its position, coloured by status, crews at the units,
 * stations, machines and cranes. Refreshes every 5 seconds. Click a unit,
 * a bay, a terminal or a machine for its details and a link to its record.
 */
import { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useTheme } from 'next-themes';
import { AlertTriangle, ArrowRight, Box, Building2, Cog, Eye, EyeOff, Focus, GitBranch, Info, MonitorSmartphone, PauseOctagon, Users, Wrench } from 'lucide-react';

import { api } from '@/services/api.client';
import { fmtAgo, fmtDate, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Bar, Empty, Loading, Mono, StatusPill } from '@/components/swg/ui';
import { MACHINE_COLOR, STATION_COLOR, UNIT_COLOR, HOLD_COLOR, unitColor, type TwinPick, type TwinState } from '@/components/twin/types';
import type { TwinView } from '@/components/twin/plant-scene';

const PlantScene = dynamic(() => import('@/components/twin/plant-scene'), { ssr: false, loading: () => <div className="h-full grid place-items-center"><Loading /></div> });

const LEGEND: Array<[string, string]> = [
  ['IN_ASSEMBLY', 'In assembly'], ['INSPECTED', 'Inspected'], ['IN_TEST', 'In test'], ['TESTED', 'Tested'], ['FAT_PASSED', 'FAT passed'], ['RELEASED_FOR_DISPATCH', 'Released for dispatch'], ['RELEASED', 'Released / kitted'],
];

export default function TwinPage() {
  const { tx, pick, lang } = useTx();
  const { resolvedTheme } = useTheme();
  const q = useQuery({ queryKey: ['twin'], queryFn: () => api.get<TwinState>('/twin'), refetchInterval: 5_000, retry: false });
  const data = q.data;
  const [picked, setPicked] = useState<TwinPick | null>(null);
  const [view, setView] = useState<TwinView>({ key: 1, mode: 'area', area: 'BAY-D' });
  const [labels, setLabels] = useState(true);
  const go = (v: Omit<TwinView, 'key'>) => setView((o) => ({ ...v, key: o.key + 1 }));

  const unit = picked?.kind === 'unit' ? data?.units.find((u) => u.id === picked.id) : undefined;
  const area = picked?.kind === 'area' ? data?.areas.find((a) => a.code === picked.code) : undefined;
  const station = picked?.kind === 'station' ? data?.stations.find((s) => s.id === picked.id) : undefined;
  const machine = picked?.kind === 'machine' ? data?.machines.find((m) => m.id === picked.id) : undefined;
  const areaName = (code: string | null | undefined) => { const a = data?.areas.find((x) => x.code === code); return a ? pick(a) : code ?? '—'; };
  const held = useMemo(() => (data?.units ?? []).filter((u) => u.holds.length).length, [data]);

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] min-h-[560px]">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="mt-0.5 w-10 h-10 rounded-xl bg-brand-700/10 dark:bg-brand-400/10 border border-brand-700/15 flex items-center justify-center shrink-0"><Box className="w-5 h-5 text-brand-700 dark:text-brand-300" /></div>
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight">{tx('Digital twin')} <span className="ms-1 align-middle rounded-md border px-1.5 py-0.5 text-[11px] font-semibold text-brand-700 dark:text-brand-300">{tx('Live')} · {data?.scene.level ?? 'T1'}</span></h1>
            <p className="text-sm text-muted-foreground">{tx('The plant in 3D: every unit in its position with its live status, crews, stations, machines and cranes')}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <ViewBtn active={view.mode === 'plant'} onClick={() => go({ mode: 'plant' })} icon={Building2}>{tx('Whole plant')}</ViewBtn>
          {(data?.areas ?? []).filter((a) => a.slots.length && a.rect.z === 0).map((a) => (
            <ViewBtn key={a.code} active={view.mode === 'area' && view.area === a.code} onClick={() => go({ mode: 'area', area: a.code })} icon={Focus}>{a.code.replace('BAY-', tx('Bay') + ' ')}</ViewBtn>
          ))}
          <ViewBtn active={labels} onClick={() => setLabels((x) => !x)} icon={labels ? Eye : EyeOff}>{tx('Labels')}</ViewBtn>
        </div>
      </div>

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3 px-5 pb-5">
        <div className="relative flex-1 min-h-[420px] rounded-xl border overflow-hidden bg-muted/30">
          {q.isLoading ? <div className="h-full grid place-items-center"><Loading /></div>
            : q.isError || !data ? <div className="h-full grid place-items-center"><Empty>{tx('The digital twin needs production read access')}</Empty></div>
            : <PlantScene data={data} dark={resolvedTheme === 'dark'} lang={lang} picked={picked} onPick={setPicked} view={view} labels={labels} />}
          {data && (
            <div className="pointer-events-none absolute bottom-3 start-3 flex flex-wrap gap-x-3 gap-y-1 rounded-lg bg-background/85 px-3 py-2 text-[11px] shadow backdrop-blur-sm max-w-[calc(100%-1.5rem)]">
              {LEGEND.map(([k, l]) => <span key={k} className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: UNIT_COLOR[k] }} />{tx(l)}</span>)}
              <span className="inline-flex items-center gap-1 font-semibold text-rose-600"><span className="w-2.5 h-2.5 rounded-full" style={{ background: HOLD_COLOR }} />{tx('On hold')}</span>
            </div>
          )}
          {data && (
            <div className="pointer-events-none absolute top-3 end-3 rounded-lg bg-background/85 px-2.5 py-1.5 text-[11px] text-muted-foreground shadow backdrop-blur-sm">
              <span className={cn('inline-block w-2 h-2 rounded-full me-1.5 align-middle', q.isFetching ? 'bg-amber-500' : 'bg-emerald-500')} />
              {tx('Live, every 5 s')} · {fmtDate(data.generatedAt, true)}
            </div>
          )}
        </div>

        <aside className="lg:w-[340px] shrink-0 rounded-xl border bg-card overflow-y-auto">
          {!data ? null : (
            <div className="p-4 space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-2">
                <Stat label={tx('Units in work')} value={data.kpis.unitsInWork} />
                <Stat label={tx('Steps running')} value={data.kpis.running} tone="good" />
                <Stat label={tx('On hold')} value={held} tone={held ? 'bad' : undefined} />
                <Stat label={tx('Andon calls')} value={data.kpis.openAndon} tone={data.kpis.openAndon ? 'bad' : undefined} />
                <Stat label={tx('On shift')} value={data.kpis.onShift} />
                <Stat label={tx('Stations down')} value={data.kpis.stationsDown} tone={data.kpis.stationsDown ? 'bad' : undefined} />
              </div>

              {unit ? (
                <Card title={<span dir="ltr" className="font-mono">{unit.serial}</span>} onClose={() => setPicked(null)}>
                  <div className="flex items-center gap-2"><span className="w-3 h-3 rounded-sm" style={{ background: unitColor(unit) }} /><StatusPill status={unit.status} /><span className="text-xs text-muted-foreground">{unit.tag}</span></div>
                  <Row k={tx('Order')}><Mono className="text-xs">{unit.orderNo}</Mono>{unit.jobNo && <> · <Mono className="text-xs">{unit.jobNo}</Mono></>}</Row>
                  {unit.project && <Row k={tx('Project')}><Mono className="text-xs">{unit.project.code}</Mono> {unit.project.name}</Row>}
                  <Row k={tx('Position')}>{areaName(unit.area)}{unit.slot && <> · <Mono className="text-xs">{unit.slot.id}</Mono></>}</Row>
                  <div>
                    <div className="flex justify-between text-xs text-muted-foreground"><span>{tx('Progress')}</span><span dir="ltr">{unit.opsDone}/{unit.opsTotal} · {unit.progress}%</span></div>
                    <Bar value={unit.progress} className="mt-1" />
                  </div>
                  {unit.current && <Row k={tx('Current step')}><Mono className="text-xs">{unit.current.opNo}</Mono> {pick(unit.current)} <StatusPill status={unit.current.status} className="ms-1" /></Row>}
                  {unit.stage && <Row k={tx('Stage')}>{pick(unit.stage)}</Row>}
                  {unit.crew && (
                    <Row k={tx('Crew on it')}>
                      <span className="inline-flex items-center gap-1"><Users className="w-3.5 h-3.5" />{(lang === 'ar' ? unit.crew.peopleAr : unit.crew.people).join('، ')}</span>
                      <div className="text-xs text-muted-foreground" dir="ltr">{unit.crew.stations.join(' · ')}{unit.crew.step.pct != null ? ` · ${unit.crew.step.pct}% ${tx('of standard')}` : ''}</div>
                    </Row>
                  )}
                  {unit.holds.length > 0 && (
                    <div className="rounded-md border border-rose-500/40 bg-rose-500/5 p-2 text-xs space-y-1">
                      {unit.holds.map((h) => <div key={h.holdNo} className="flex gap-1.5"><PauseOctagon className="w-3.5 h-3.5 text-rose-600 shrink-0" /><Mono className="text-xs">{h.holdNo}</Mono> {h.reason}</div>)}
                    </div>
                  )}
                  {unit.plannedEnd && <Row k={tx('Planned end')}>{fmtDate(unit.plannedEnd)}</Row>}
                  <div className="flex flex-wrap gap-2 pt-1">
                    <LinkBtn href={`/station/traveler/${unit.id}`}>{tx('Open traveler')}</LinkBtn>
                    <LinkBtn href={`/genealogy?code=${encodeURIComponent(unit.serial)}`} icon={GitBranch}>{tx('Genealogy')}</LinkBtn>
                    <button className="text-xs underline text-muted-foreground" onClick={() => go({ mode: 'unit', unit: unit.id, area: unit.area ?? undefined })}>{tx('Zoom to unit')}</button>
                  </div>
                </Card>
              ) : area ? (
                <Card title={pick(area)} onClose={() => setPicked(null)}>
                  <Row k={tx('Area')}><span dir="ltr">{area.areaM2?.toLocaleString() ?? '—'} m²{area.craneT ? ` · ${tx('crane')} ${area.craneT} t` : ''}</span>{area.restricted && <span className="ms-2 text-rose-600 text-xs font-semibold">{tx('Restricted')}</span>}</Row>
                  <Row k={tx('Units')}>{area.units} {area.slots.length ? <span className="text-muted-foreground">/ {area.slots.length} {tx('positions')}</span> : null}</Row>
                  <div className="space-y-1">
                    {data.units.filter((u) => u.area === area.code).map((u) => (
                      <button key={u.id} onClick={() => setPicked({ kind: 'unit', id: u.id })} className="w-full flex items-center justify-between rounded-md border px-2 py-1 hover:bg-muted/50">
                        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: unitColor(u) }} /><Mono className="text-xs">{u.serial}</Mono></span>
                        <StatusPill status={u.status} />
                      </button>
                    ))}
                  </div>
                  <div className="space-y-1">
                    {data.stations.filter((s) => s.area === area.code).map((s) => (
                      <button key={s.id} onClick={() => setPicked({ kind: 'station', id: s.id })} className="w-full flex items-center justify-between text-xs hover:underline">
                        <span className="inline-flex items-center gap-1.5"><MonitorSmartphone className="w-3.5 h-3.5" /><Mono className="text-xs">{s.code}</Mono> <span className="truncate max-w-[150px]">{pick(s)}</span></span>
                        <span className="font-medium" style={{ color: STATION_COLOR[s.state] }}>{tx(s.state.charAt(0).toUpperCase() + s.state.slice(1))}</span>
                      </button>
                    ))}
                  </div>
                  {area.tools.length > 0 && (
                    <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-xs space-y-1">
                      <div className="font-semibold inline-flex items-center gap-1"><Wrench className="w-3.5 h-3.5" />{tx('Tools due for calibration')}</div>
                      {area.tools.map((t) => <div key={t.assetNo}><Mono className="text-xs">{t.assetNo}</Mono> {t.name} · {fmtDate(t.due)}</div>)}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2 pt-1">
                    <LinkBtn href={`/shop-floor?area=${area.code}`}>{tx('Shop floor')}</LinkBtn>
                    <button className="text-xs underline text-muted-foreground" onClick={() => go({ mode: 'area', area: area.code })}>{tx('Zoom to area')}</button>
                  </div>
                </Card>
              ) : station ? (
                <Card title={<><Mono>{station.code}</Mono> {pick(station)}</>} onClose={() => setPicked(null)}>
                  <Row k={tx('State')}><span className="font-semibold" style={{ color: STATION_COLOR[station.state] }}>{tx(station.state.charAt(0).toUpperCase() + station.state.slice(1))}</span> · {areaName(station.area)}</Row>
                  {station.andon && <div className="rounded-md border border-rose-500/40 bg-rose-500/5 p-2 text-xs"><AlertTriangle className="inline w-3.5 h-3.5 text-rose-600 me-1" />{tx('Andon call')}: {lang === 'ar' ? station.andon.reasonAr ?? station.andon.reason : station.andon.reason} · {station.andon.minutes} {tx('min')}</div>}
                  {station.downtime && <div className="rounded-md border border-rose-500/40 bg-rose-500/5 p-2 text-xs">{tx('Down')}: {lang === 'ar' ? station.downtime.reasonAr ?? station.downtime.reason : station.downtime.reason} · {station.downtime.minutes} {tx('min')}</div>}
                  {station.current.length ? station.current.map((c) => (
                    <button key={c.panelId + c.opNo} onClick={() => setPicked({ kind: 'unit', id: c.panelId })} className="w-full text-start rounded-md border p-2 hover:bg-muted/50 text-xs space-y-0.5">
                      <div><Mono className="text-xs font-semibold">{c.serial}</Mono> · <Mono className="text-xs">{c.opNo}</Mono> {pick(c)}</div>
                      <div className="text-muted-foreground">{(lang === 'ar' ? c.peopleAr : c.people).join('، ') || '—'}{c.pct != null ? ` · ${c.pct}% ${tx('of standard')}` : ''}</div>
                    </button>
                  )) : <div className="text-xs text-muted-foreground">{tx('Nothing in work on this station now')}</div>}
                  <LinkBtn href="/station">{tx('Station terminal')}</LinkBtn>
                </Card>
              ) : machine ? (
                <Card title={<><Mono>{machine.code}</Mono> {pick(machine)}</>} onClose={() => setPicked(null)}>
                  <Row k={tx('State')}><span className="font-semibold" style={{ color: MACHINE_COLOR[machine.status] ?? undefined }}>{tx(machine.status.charAt(0) + machine.status.slice(1).toLowerCase())}</span> · {areaName(machine.area)}</Row>
                  {machine.downtime && <div className="rounded-md border border-rose-500/40 bg-rose-500/5 p-2 text-xs">{lang === 'ar' ? machine.downtime.reasonAr ?? machine.downtime.reason : machine.downtime.reason} · {fmtAgo(new Date(Date.now() - machine.downtime.minutes * 60000))}</div>}
                  {machine.nextPmDue && <Row k={tx('Next PM')}>{fmtDate(machine.nextPmDue)}</Row>}
                  <LinkBtn href="/equipment" icon={Cog}>{tx('Equipment')}</LinkBtn>
                </Card>
              ) : (
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{tx('Areas')}</div>
                  {data.areas.map((a) => (
                    <button key={a.code} onClick={() => { setPicked({ kind: 'area', code: a.code }); go({ mode: 'area', area: a.code }); }}
                      className={cn('w-full flex items-center justify-between rounded-md border px-2.5 py-1.5 text-start hover:bg-muted/50', a.attention && 'border-rose-500/40')}>
                      <span className="truncate">{pick(a)}</span>
                      <span className="flex items-center gap-2 text-xs shrink-0">
                        {a.units > 0 && <span className="font-mono">{a.units} ▣</span>}
                        {a.attention > 0 && <span className="rounded bg-rose-600 px-1.5 text-white font-semibold">{a.attention}</span>}
                        {a.tools.length > 0 && <Wrench className="w-3.5 h-3.5 text-amber-600" />}
                      </span>
                    </button>
                  ))}
                  <p className="text-xs text-muted-foreground pt-1">{tx('Click a unit, a bay, a terminal or a machine for its details. Drag to turn, scroll to zoom, right-drag to pan.')}</p>
                </div>
              )}

              <div className="rounded-md bg-muted/50 p-2.5 text-[11px] text-muted-foreground flex gap-2">
                <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{tx('Layout from the published bay areas on the client layout. Positions will be replaced by the approved DWG; a site scan will add the real look.')}</span>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function ViewBtn({ active, onClick, icon: Icon, children }: { active: boolean; onClick: () => void; icon: React.ElementType; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={cn('inline-flex items-center gap-1.5 rounded-lg border px-2.5 h-8 text-xs font-medium transition', active ? 'bg-brand-700 text-white border-brand-700' : 'hover:bg-muted')}>
      <Icon className="w-3.5 h-3.5" />{children}
    </button>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'good' | 'bad' }) {
  return (
    <div className="rounded-lg border px-2.5 py-2">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className={cn('text-lg font-bold font-mono tabular-nums', tone === 'bad' && 'text-rose-600', tone === 'good' && 'text-emerald-600')}>{value}</div>
    </div>
  );
}

function Card({ title, onClose, children }: { title: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  const { tx } = useTx();
  return (
    <div className="rounded-lg border p-3 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="font-semibold">{title}</div>
        <button onClick={onClose} className="text-xs text-muted-foreground hover:underline shrink-0">{tx('Close')}</button>
      </div>
      {children}
    </div>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] text-muted-foreground">{k}</div>
      <div>{children}</div>
    </div>
  );
}

function LinkBtn({ href, children, icon: Icon = ArrowRight }: { href: string; children: React.ReactNode; icon?: React.ElementType }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 rounded-md bg-brand-700 px-2.5 h-7 text-xs font-medium text-white hover:bg-brand-800">
      {children}<Icon className="w-3.5 h-3.5 rtl:rotate-180" />
    </Link>
  );
}
