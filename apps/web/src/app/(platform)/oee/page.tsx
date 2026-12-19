'use client';

/**
 * OEE analysis: Availability × Performance × Quality for the mechanical and
 * electrical crews and the copper machines, as the client defines MECH-OEE,
 * ELEC-OEE and CU-OEE. For any period: the figure against its target, the time
 * model that explains it, where the availability went, how it moved day by
 * day, each station or machine, and the stops recorded. Today refreshes live.
 */
import { Suspense, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Activity, Cog, Download, Gauge, Info, ListTree, PauseOctagon, Printer, Sigma, TrendingUp } from 'lucide-react';

import { api, apiClient } from '@/services/api.client';
import { fmtDate, fmtNum, humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Chart } from '@/components/swg/chart';
import { BAD, GOOD, INFO } from '@/components/swg/dash';
import { Empty, Loading, Mono, Page, PageHeader, Section, StatusPill } from '@/components/swg/ui';
import {
  DEPT_LABEL, DeptOeeCard, FactorBars, LossPareto, OeeGauge, OeeTrend, TimeModel, hoursText, lossLabel, oeeColor, pctText, targetLabel,
  type OeeDept, type OeeDeptRow, type OeeFactors,
} from '@/components/swg/oee';

interface StationRow { id: string; code: string; name: string; nameAr: string | null; operatingH: number; earnedH: number; performance: number | null; quality: number | null }
interface MachineRow extends OeeFactors { id: string; code: string; name: string; nameAr: string | null; status: string; plannedH: number; operatingH: number; downH: number; pieces: number; good: number; statusVsTarget: string }
interface Stop { where: string; kind: string; reason: string; reasonAr: string | null; start: string; minutes: number; open: boolean }
type DeptPeriod = OeeDeptRow & { trend: Array<OeeFactors & { at: string }>; stops: Stop[]; stations?: StationRow[]; machines?: MachineRow[] };
interface Period { from: string; to: string; timeZone: string; bucket: 'day' | 'week'; day: string | null; isToday: boolean; departments: DeptPeriod[] }

const RANGES = [
  { key: 'today', label: 'Today' },
  { key: '7', label: '7 days' },
  { key: '30', label: '30 days' },
  { key: '90', label: '90 days' },
  { key: 'custom', label: 'Dates' },
] as const;
const DEPTS: OeeDept[] = ['MECHANICAL', 'ELECTRICAL', 'COPPER'];
const DEPT_COLOR: Record<OeeDept, string> = { MECHANICAL: INFO, ELECTRICAL: GOOD, COPPER: '#eb6834' };

function OeePage() {
  const { tx, pick, lang } = useTx();
  const router = useRouter();
  const sp = useSearchParams();
  const dept = (sp.get('department') as OeeDept | null) ?? null;
  const range = sp.get('range') ?? '7';
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const set = (k: string, v: string | null) => {
    const p = new URLSearchParams(sp.toString());
    if (v == null) p.delete(k); else p.set(k, v);
    router.replace(`/oee?${p.toString()}`);
  };
  const params = useMemo(() => {
    if (range === 'today') return { today: '1' };
    if (range === 'custom' && from && to) return { from: new Date(`${from}T00:00:00`).toISOString(), to: new Date(+new Date(`${to}T00:00:00`) + 86_400_000).toISOString() };
    return { days: range === 'custom' ? '7' : range };
  }, [range, from, to]);
  const q = useQuery({
    queryKey: ['oee-period', params], queryFn: () => api.get<Period>('/oee', { params }), placeholderData: keepPreviousData,
    refetchInterval: range === 'today' ? 30_000 : range === '7' ? 120_000 : false,
  });
  const [busy, setBusy] = useState(false);
  const csv = async () => {
    setBusy(true);
    try {
      const p = 'today' in params ? {} : 'days' in params ? { from: new Date(Date.now() - Number(params.days) * 86_400_000).toISOString() } : params;
      const r = await apiClient.get('/analytics/reports/oee/csv', { params: p, responseType: 'blob' });
      const url = URL.createObjectURL(r.data as Blob);
      const a = document.createElement('a');
      a.href = url; a.download = `oee-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
      URL.revokeObjectURL(url);
    } finally { setBusy(false); }
  };

  const d = q.data;
  const rows = d?.departments ?? [];
  const one = dept ? rows.find((r) => r.department === dept) : undefined;

  return (
    <Page className="max-w-none">
      <PageHeader
        icon={Gauge} eyebrow={tx('Performance')} title={tx('OEE')}
        subtitle={tx('Availability × Performance × Quality for each department, as the client defines MECH-OEE, ELEC-OEE and CU-OEE')}
        actions={(
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <div className="inline-flex rounded-lg border p-0.5 bg-muted/40">
              {RANGES.map((r) => (
                <button key={r.key} onClick={() => set('range', r.key)} className={cn('px-2.5 h-7 rounded-md text-xs font-medium', range === r.key ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground')}>{tx(r.label)}</button>
              ))}
            </div>
            {range === 'custom' && (
              <>
                <Input type="date" className="h-8 w-36" value={from} onChange={(e) => setFrom(e.target.value)} aria-label={tx('From')} />
                <Input type="date" className="h-8 w-36" value={to} onChange={(e) => setTo(e.target.value)} aria-label={tx('To')} />
              </>
            )}
            {range === 'today' && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 h-7 text-xs text-emerald-700 dark:text-emerald-300">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />{tx('Live')}
              </span>
            )}
            <Button size="sm" variant="outline" disabled={busy || !d} onClick={csv}><Download className="w-4 h-4" />CSV</Button>
            <Button size="sm" variant="outline" onClick={() => window.print()}><Printer className="w-4 h-4" />{tx('Print')}</Button>
          </div>
        )}
      />

      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <button onClick={() => set('department', null)} className={cn('rounded-lg border px-3 h-8 text-sm', !dept ? 'bg-brand-600/10 ring-1 ring-brand-600/40 font-medium' : 'hover:bg-muted')}>{tx('All departments')}</button>
        {DEPTS.map((x) => (
          <button key={x} onClick={() => set('department', x)} className={cn('rounded-lg border px-3 h-8 text-sm inline-flex items-center gap-2', dept === x ? 'bg-brand-600/10 ring-1 ring-brand-600/40 font-medium' : 'hover:bg-muted')}>
            <span className="w-2 h-2 rounded-full" style={{ background: DEPT_COLOR[x] }} />{tx(DEPT_LABEL[x])}
          </button>
        ))}
        {d && <span className="ms-auto text-xs text-muted-foreground">{range === 'today' && !d.isToday ? `${tx('Today is not a working day: showing the last working day')} · ` : ''}{fmtDate(d.from, true)} – {fmtDate(d.to, true)} · {d.timeZone}</span>}
      </div>

      {!d ? <Loading /> : !dept ? (
        <>
          <div className="grid gap-3 grid-cols-1 lg:grid-cols-3">
            {rows.map((r) => <DeptOeeCard key={r.department} row={r} href={`/oee?department=${r.department}&range=${range}`} />)}
          </div>
          <div className="grid gap-4 grid-cols-1 xl:grid-cols-3">
            <Section icon={TrendingUp} title={tx('OEE by department')} subtitle={d.bucket === 'week' ? tx('By week') : tx('By day')} className="xl:col-span-2">
              <CompareTrend rows={rows} />
            </Section>
            <Section icon={Sigma} title={tx('Where the planned time went')} subtitle={tx('Share of each department\'s planned production time')}>
              <div className="space-y-3">
                {rows.map((r) => <TimeShare key={r.department} row={r} />)}
              </div>
            </Section>
          </div>
          <Method />
        </>
      ) : !one ? <Empty>{tx('No data')}</Empty> : (
        <DeptView row={one} bucket={d.bucket} />
      )}
    </Page>
  );
}

function DeptView({ row, bucket }: { row: DeptPeriod; bucket: 'day' | 'week' }) {
    const { tx, pick, lang } = useTx();
    const r = row.result;
    return (
      <>
        <div className="grid gap-4 grid-cols-1 xl:grid-cols-[minmax(320px,1fr)_2fr]">
          <Section icon={Gauge} title={`${tx(DEPT_LABEL[row.department])} · ${row.code}`}
            subtitle={row.basis === 'machines' ? tx('{{n}} machines', { n: row.resources }) : tx('{{n}} people on the crew', { n: row.resources })}
            actions={<StatusPill tone={row.status === 'ON_TARGET' ? 'good' : row.status === 'NEAR' ? 'warn' : row.status === 'OFF_TARGET' ? 'bad' : 'muted'}
              label={row.status === 'ON_TARGET' ? tx('On target') : row.status === 'NEAR' ? tx('Near target') : row.status === 'OFF_TARGET' ? tx('Below target') : row.status === 'NO_TARGET' ? tx('Target to be confirmed') : tx('No data')} />}>
            <OeeGauge value={r.oee} target={row.target} height={200} label={`${tx('Target')} ${targetLabel(row.targetText, tx)}`} />
            <FactorBars f={r} />
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <Fig l={tx('Planned production time')} v={hoursText(r.time.planned)} />
              <Fig l={tx('Operating time')} v={hoursText(r.time.operating)} />
              <Fig l={r.count?.unit === 'pieces' ? tx('Pieces made') : tx('Steps finished')} v={fmtNum(r.count?.total ?? 0, r.count?.unit === 'pieces' ? 0 : 0)} />
              <Fig l={r.count?.unit === 'pieces' ? tx('Good pieces') : tx('Right first time')} v={fmtNum(r.count?.good ?? 0, 0)} />
            </div>
            {r.performanceRaw != null && r.performanceRaw > 100 && (
              <p className="mt-2 rounded-md bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200">{tx('The work was done faster than its standard time ({{p}}%). Performance is counted as 100%; the standard times may be too long.', { p: fmtNum(r.performanceRaw, 1) })}</p>
            )}
          </Section>
          <Section icon={ListTree} title={tx('Time model')} subtitle={tx('Planned production time less each loss, down to the fully productive time; OEE is the last bar ÷ the first')}>
            <TimeModel r={r} height={300} />
          </Section>
        </div>

        <div className="grid gap-4 grid-cols-1 xl:grid-cols-2">
          <Section icon={TrendingUp} title={tx('OEE trend')} subtitle={bucket === 'week' ? tx('By week') : tx('By day')}>
            <OeeTrend trend={row.trend} target={row.target} />
          </Section>
          <Section icon={PauseOctagon} title={tx('Availability losses')} subtitle={row.basis === 'machines' ? tx('Stops by reason, and time with no job on the machine') : tx('Waiting by reason, indirect work, and crew time not booked to any step')}>
            <LossPareto losses={r.losses} />
          </Section>
        </div>

        <div className="grid gap-4 grid-cols-1 xl:grid-cols-[2fr_1fr]">
          {row.machines ? (
            <Section icon={Cog} title={tx('Each machine')} subtitle={tx('OEE of each copper machine over the period')}>
              {row.machines.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="text-[11px] uppercase tracking-wide text-muted-foreground border-b">
                      <th className="text-start py-2 pe-2">{tx('Machine')}</th><th className="text-end px-2">OEE</th><th className="text-end px-2">{tx('Availability')}</th><th className="text-end px-2">{tx('Performance')}</th><th className="text-end px-2">{tx('Quality')}</th>
                      <th className="text-end px-2">{tx('Planned h')}</th><th className="text-end px-2">{tx('Run h')}</th><th className="text-end px-2">{tx('Down h')}</th><th className="text-end ps-2">{tx('Pieces')}</th>
                    </tr></thead>
                    <tbody>
                      {row.machines.map((m) => (
                        <tr key={m.id} className="border-b last:border-0">
                          <td className="py-2 pe-2"><Mono className="text-xs font-semibold">{m.code}</Mono> <span className="text-muted-foreground">{pick(m)}</span></td>
                          <td className="text-end px-2 font-mono font-semibold" style={{ color: oeeColor(m.oee, row.target) }}>{pctText(m.oee)}</td>
                          <td className="text-end px-2 font-mono">{pctText(m.availability)}</td><td className="text-end px-2 font-mono">{pctText(m.performance)}</td><td className="text-end px-2 font-mono">{pctText(m.quality)}</td>
                          <td className="text-end px-2 font-mono">{fmtNum(m.plannedH, 1)}</td><td className="text-end px-2 font-mono">{fmtNum(m.operatingH, 1)}</td><td className={cn('text-end px-2 font-mono', m.downH > 0 && 'text-rose-600')}>{fmtNum(m.downH, 1)}</td>
                          <td className="text-end ps-2 font-mono">{fmtNum(m.good, 0)}/{fmtNum(m.pieces, 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <Empty>{tx('No copper machines recorded')}</Empty>}
            </Section>
          ) : (
            <Section icon={Activity} title={tx('Each station')} subtitle={tx('Hours worked, standard hours earned, performance and right first time where the crew worked')}>
              {row.stations?.length ? (
                <Chart height={Math.max(200, row.stations.length * 34)} option={{
                  tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
                  legend: { top: 0 },
                  grid: { left: 8, right: 40, top: 28, bottom: 4, containLabel: true },
                  xAxis: [{ type: 'value', name: 'h' }, { type: 'value', max: 100, show: false }],
                  yAxis: { type: 'category', inverse: true, data: row.stations.map((s) => s.code), axisTick: { show: false } },
                  series: [
                    { name: tx('Hours worked'), type: 'bar', data: row.stations.map((s) => s.operatingH), barMaxWidth: 12, itemStyle: { color: INFO, borderRadius: 3 } },
                    { name: tx('Standard hours earned'), type: 'bar', data: row.stations.map((s) => s.earnedH), barMaxWidth: 12, itemStyle: { color: GOOD, borderRadius: 3 } },
                    { name: tx('Performance'), type: 'scatter', xAxisIndex: 1, data: row.stations.map((s) => s.performance), symbolSize: 9, itemStyle: { color: BAD } },
                  ],
                } as never} />
              ) : <Empty>{tx('No work booked at a station in this period')}</Empty>}
            </Section>
          )}
          <Section icon={PauseOctagon} title={tx('Stops recorded')} subtitle={row.basis === 'machines' ? tx('Machine downtime in the period') : tx('Stations stopped in the period')}>
            {row.stops.length ? (
              <ul className="divide-y -my-1 max-h-[300px] overflow-auto text-sm">
                {row.stops.map((s, i) => (
                  <li key={i} className="py-2 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium truncate"><Mono className="text-xs">{s.where}</Mono> · {lang === 'ar' && s.reasonAr ? s.reasonAr : tx(s.reason)}</div>
                      <div className="text-[11px] text-muted-foreground">{tx(humanize(s.kind))} · {fmtDate(s.start, true)}</div>
                    </div>
                    <span className={cn('font-mono text-xs shrink-0', s.open && 'text-rose-600 font-semibold')}>{s.open ? tx('Still down') : `${fmtNum(s.minutes, 0)} ${tx('min')}`}</span>
                  </li>
                ))}
              </ul>
            ) : <Empty>{tx('No stops recorded')}</Empty>}
          </Section>
        </div>
        <Method dept={row.department} />
      </>
    );
  }

function CompareTrend({ rows }: { rows: DeptPeriod[] }) {
    const { tx, lang } = useTx();
    const xs = rows[0]?.trend ?? [];
    if (!rows.some((r) => r.trend.some((p) => p.oee != null))) return <Empty>{tx('No OEE recorded in this period yet')}</Empty>;
    const label = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(lang === 'ar' ? 'ar-u-nu-latn-ca-gregory' : 'en-GB', { day: '2-digit', month: 'short' });
    return (
      <Chart height={280} option={{
        tooltip: { trigger: 'axis', valueFormatter: (v: number | null) => (v == null ? '—' : `${v}%`) },
        legend: { top: 0 },
        grid: { left: 8, right: 12, top: 34, bottom: 4, containLabel: true },
        xAxis: { type: 'category', data: xs.map((p) => label(p.at)), axisTick: { show: false } },
        yAxis: { type: 'value', min: 0, max: 100, axisLabel: { formatter: '{value}%' } },
        series: rows.map((r, i) => ({
          name: tx(DEPT_LABEL[r.department]), type: 'line', data: r.trend.map((p) => p.oee), smooth: 0.2, symbolSize: 6, lineStyle: { width: 2.5, color: DEPT_COLOR[r.department] }, itemStyle: { color: DEPT_COLOR[r.department] },
          ...(i === 0 ? { markLine: { silent: true, symbol: 'none', data: [{ yAxis: 70 }], lineStyle: { type: 'dashed', color: GOOD, opacity: 0.5 }, label: { formatter: `${tx('Target')} 70%`, fontSize: 10, position: 'insideEndTop' } } } : {}),
        })),
      } as never} />
    );
  }

function TimeShare({ row }: { row: DeptPeriod }) {
    const { tx, lang } = useTx();
    const t = row.result.time;
    const parts = [
      { k: tx('Fully productive'), v: t.productive, c: GOOD },
      { k: tx('Quality losses'), v: t.qualityLoss, c: '#7c5cd6' },
      { k: tx('Performance losses'), v: t.performanceLoss, c: '#f5b800' },
      { k: tx('Availability losses'), v: t.availabilityLoss, c: BAD },
    ];
    const top = row.result.losses[0];
    return (
      <div>
        <div className="flex justify-between text-xs"><span className="font-medium">{tx(DEPT_LABEL[row.department])}</span><span className="text-muted-foreground">{hoursText(t.planned)} {tx('planned')}</span></div>
        <div className="mt-1 flex h-3 rounded-full overflow-hidden bg-muted">
          {t.planned > 0 && parts.map((p) => <div key={p.k} title={`${p.k}: ${hoursText(p.v)}`} style={{ width: `${(p.v / t.planned) * 100}%`, background: p.c }} />)}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-3 text-[10px] text-muted-foreground">
          {parts.map((p) => <span key={p.k} className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-sm" style={{ background: p.c }} />{p.k} {t.planned ? `${fmtNum((p.v / t.planned) * 100, 0)}%` : '—'}</span>)}
        </div>
        {top && top.minutes > 0 && <div className="text-[11px] text-muted-foreground mt-0.5">{tx('Biggest loss')}: {lossLabel(top, lang, tx)} · {hoursText(top.minutes)}</div>}
      </div>
    );
  }

function Method({ dept: md }: { dept?: OeeDept }) {
    const { tx } = useTx();
    const crew = !md || md !== 'COPPER';
    const cu = !md || md === 'COPPER';
    return (
      <Section icon={Info} title={tx('How OEE is worked out')} subtitle={tx('The client\'s formula (KPIs and data sources): OEE = Availability × Performance × Quality × 100, the ISO 22400 definition')}>
        <div className="grid gap-4 md:grid-cols-2 text-sm">
          {crew && (
            <div className="space-y-1.5">
              <div className="font-semibold">{tx('Mechanical and electrical: the crew is the work centre')}</div>
              <p className="text-muted-foreground text-xs">{tx('A unit stays in its place and the crews move, so OEE is measured on the crew.')}</p>
              <ul className="list-disc ps-5 text-xs space-y-1">
                <li><b>{tx('Planned production time')}</b>: {tx('each person\'s shift hours and planned overtime, less breaks; on a day the department clocks in, only the hours each person was clocked in.')}</li>
                <li><b>{tx('Availability')}</b>: {tx('direct and rework labour booked on the department\'s steps inside those hours ÷ planned production time. Waiting (by reason), indirect work and time not booked to any step are the losses.')}</li>
                <li><b>{tx('Performance')}</b>: {tx('standard minutes earned ÷ operating time. A finished step shares its standard time over the days it was worked; a step in work earns what is worked on it up to its standard time.')}</li>
                <li><b>{tx('Quality')}</b>: {tx('standard minutes of steps right first time ÷ standard minutes earned. A step is not right first time when a check, torque, wiring point or inspection on it failed, an NCR names it, or rework was booked on it.')}</li>
              </ul>
            </div>
          )}
          {cu && (
            <div className="space-y-1.5">
              <div className="font-semibold">{tx('Copper: each CNC and machine')}</div>
              <ul className="list-disc ps-5 text-xs space-y-1">
                <li><b>{tx('Planned production time')}</b>: {tx('the copper shifts (both shifts and planned overtime), less breaks and planned stops.')}</li>
                <li><b>{tx('Availability')}</b>: {tx('run time of the machine\'s operations, less recorded downtime ÷ planned production time. Breakdowns and other stops by reason, and time with no job on the machine, are the losses.')}</li>
                <li><b>{tx('Performance')}</b>: {tx('ideal cycle time × pieces made ÷ operating time.')}</li>
                <li><b>{tx('Quality')}</b>: {tx('good pieces ÷ pieces made.')}</li>
              </ul>
            </div>
          )}
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground">{tx('A figure with nothing planned or nothing recorded shows as —, never as 0%. Performance above 100% is counted as 100%, and the page says so.')}</p>
      </Section>
    );
}

function Fig({ l, v }: { l: string; v: string }) {
  return <div className="rounded-lg border px-2.5 py-1.5"><div className="text-[10px] uppercase tracking-wide text-muted-foreground truncate">{l}</div><div className="font-mono font-semibold">{v}</div></div>;
}

export default function Page_() {
  return <Suspense fallback={<Page><Loading /></Page>}><OeePage /></Suspense>;
}
