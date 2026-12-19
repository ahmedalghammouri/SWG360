'use client';

/**
 * OEE as the client defines it (MECH-OEE, ELEC-OEE, CU-OEE):
 * Availability × Performance × Quality. One set of pieces for the cockpit, the
 * dashboards, the OEE page and the digital twin, so every screen shows the same
 * number the same way: a gauge against the target, the three factors, the time
 * model that explains it, and the losses behind it.
 */
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useTheme } from 'next-themes';
import { ArrowRight, Cog, Gauge as GaugeIcon, Users } from 'lucide-react';

import { api } from '@/services/api.client';
import { fmtDate, fmtNum, humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Chart } from '@/components/swg/chart';
import { BAD, GOOD, INFO, WARN } from '@/components/swg/dash';
import { Empty, Loading, Mono, StatusPill } from '@/components/swg/ui';

export type OeeDept = 'MECHANICAL' | 'ELECTRICAL' | 'COPPER';
export interface OeeLoss { key: string; label: string; labelAr?: string | null; minutes: number; kind: 'stop' | 'waiting' | 'idle' }
export interface OeeResult {
  availability: number | null; performance: number | null; performanceRaw: number | null; quality: number | null; oee: number | null;
  time: { plannedStops: number; planned: number; availabilityLoss: number; operating: number; performanceLoss: number; net: number; qualityLoss: number; productive: number };
  losses: OeeLoss[];
  count: { total: number; good: number; unit: 'steps' | 'pieces' } | null;
}
export interface OeeFactors { oee: number | null; availability: number | null; performance: number | null; quality: number | null }
export interface OeeDeptRow {
  department: OeeDept; code: string; basis: 'crew' | 'machines'; resources: number;
  target: number | null; targetText: string | null; frequency: string; status: string; result: OeeResult;
}
export interface OeeLive {
  at: string; from: string; to: string; timeZone: string;
  /** the plant day shown: today, or the last working day when today is a day off */
  day: string; isToday: boolean;
  departments: Array<OeeDeptRow & { period: OeeFactors & { days: number; from: string } }>;
  machines: Array<OeeFactors & { id: string; code: string; area: string | null; status: string }>;
  stations: Array<OeeFactors & { id: string; code: string; area: string; department: OeeDept; status: string }>;
  areaDept: Record<string, OeeDept>;
}

export const DEPT_LABEL: Record<OeeDept, string> = { MECHANICAL: 'Mechanical', ELECTRICAL: 'Electrical', COPPER: 'Copper / busbar' };

/** Live OEE: today so far and over each department's KPI period; refreshed every 30 seconds. */
export function useOeeLive(enabled = true) {
  return useQuery({ queryKey: ['oee-live'], queryFn: () => api.get<OeeLive>('/oee/live'), refetchInterval: 30_000, enabled, retry: false });
}

/** Colour of a figure against its target: on target, within 10 points, below. */
/** The client's target text; "To be confirmed" (copper) shown in the user's language. */
export const targetLabel = (text: string | null | undefined, tx: (k: string) => string) =>
  !text ? '—' : /to be confirmed|tbc/i.test(text) ? tx('To be confirmed') : text;

export function oeeColor(value: number | null | undefined, target: number | null | undefined): string {
  if (value == null) return '#94a3b8';
  const t = target ?? 70;
  return value >= t ? GOOD : value >= t - 10 ? WARN : BAD;
}
/** The factors are judged against the usual world-class marks (A 90, P 95, Q 99), loosened a little. */
const FACTOR_MARK = { availability: 85, performance: 90, quality: 97 } as const;

export const pctText = (v: number | null | undefined) => (v == null ? '—' : `${fmtNum(v, 1)}%`);
export const hoursText = (min: number) => `${fmtNum(min / 60, 1)} h`;

/** A ring gauge for OEE with a mark at the target; the figure is written over it as text, so it stays sharp. */
export function OeeGauge({ value, target, height = 170, label }: { value: number | null; target: number | null; height?: number; label?: string }) {
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  const track = dark ? 'rgba(148,163,184,0.16)' : 'rgba(100,116,139,0.16)';
  const color = oeeColor(value, target);
  const ring = { type: 'gauge', center: ['50%', '55%'], radius: '86%', startAngle: 215, endAngle: -35, min: 0, max: 100 } as const;
  return (
    <div className="relative" style={{ height }}>
      <Chart height={height} option={{
        tooltip: { show: false },
        series: [
          {
            ...ring,
            progress: { show: true, width: 12, roundCap: true, itemStyle: { color } },
            axisLine: { roundCap: true, lineStyle: { width: 12, color: [[1, track]] } },
            pointer: { show: false }, axisTick: { show: false }, splitLine: { show: false }, axisLabel: { show: false }, anchor: { show: false },
            title: { show: false }, detail: { show: false },
            data: [{ value: value ?? 0 }],
          },
          ...(target != null ? [{
            ...ring,
            axisLine: { show: false }, progress: { show: false }, axisTick: { show: false }, splitLine: { show: false }, axisLabel: { show: false }, anchor: { show: false },
            pointer: { show: true, icon: 'triangle', length: 11, width: 9, offsetCenter: [0, '-100%'], itemStyle: { color: dark ? '#e2e8f0' : '#334155' } },
            title: { show: false }, detail: { show: false },
            data: [{ value: target }],
          }] : []),
        ],
      } as never} />
      <div className="pointer-events-none absolute inset-x-0 flex flex-col items-center" style={{ top: height * 0.55 - (height > 160 ? 22 : 18) }}>
        <span className={cn('font-bold tabular-nums leading-none', height > 160 ? 'text-3xl' : 'text-2xl')} style={{ color: value == null ? undefined : color }}>{value == null ? '—' : `${fmtNum(value, 1)}%`}</span>
        <span className="mt-0.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">OEE</span>
      </div>
      {label && <div className="pointer-events-none absolute inset-x-0 bottom-0 text-center text-[11px] text-muted-foreground truncate px-2">{label}</div>}
    </div>
  );
}

/** Availability, performance and quality as three bars. */
export function FactorBars({ f, compact }: { f: OeeFactors; compact?: boolean }) {
  const { tx } = useTx();
  const rows = [
    { k: 'availability' as const, l: tx('Availability'), hint: tx('Operating ÷ planned production time') },
    { k: 'performance' as const, l: tx('Performance'), hint: tx('Standard time of the work done ÷ operating time') },
    { k: 'quality' as const, l: tx('Quality'), hint: tx('Right first time ÷ all the work done') },
  ];
  return (
    <div className={cn('space-y-2', compact && 'space-y-1.5')}>
      {rows.map((r) => {
        const v = f[r.k];
        const color = v == null ? '#94a3b8' : v >= FACTOR_MARK[r.k] ? GOOD : v >= FACTOR_MARK[r.k] - 15 ? WARN : BAD;
        return (
          <div key={r.k} title={r.hint}>
            <div className="flex items-center justify-between text-[11px]"><span className="text-muted-foreground">{r.l}</span><span className="font-mono font-semibold tabular-nums" style={{ color }}>{pctText(v)}</span></div>
            <div className={cn('mt-0.5 rounded-full bg-muted overflow-hidden', compact ? 'h-1' : 'h-1.5')}><div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.max(0, Math.min(100, v ?? 0))}%`, background: color }} /></div>
          </div>
        );
      })}
    </div>
  );
}

/** One department: the gauge, the three factors, the KPI period and the biggest loss. */
export function DeptOeeCard({ row, period, href, live }: { row: OeeDeptRow; period?: OeeFactors & { days: number }; href?: string; live?: string }) {
  const { tx, lang } = useTx();
  const r = row.result;
  const top = r.losses[0];
  const body = (
    <div className={cn('relative h-full overflow-hidden rounded-xl border bg-card p-4 shadow-sm', href && 'hover:border-brand-500/40 hover:shadow-md transition')}>
      <div className="absolute inset-x-0 top-0 h-0.5" style={{ background: oeeColor(r.oee, row.target) }} />
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold truncate">{tx(DEPT_LABEL[row.department])}</div>
          <div className="text-[11px] text-muted-foreground flex items-center gap-1">
            {row.basis === 'machines' ? <Cog className="w-3 h-3" /> : <Users className="w-3 h-3" />}
            {row.basis === 'machines' ? tx('{{n}} machines', { n: row.resources }) : tx('{{n}} people on the crew', { n: row.resources })}
            <span className="font-mono">· {row.code}</span>
          </div>
        </div>
        <StatusPill tone={row.status === 'ON_TARGET' ? 'good' : row.status === 'NEAR' ? 'warn' : row.status === 'OFF_TARGET' ? 'bad' : 'muted'}
          label={row.status === 'ON_TARGET' ? tx('On target') : row.status === 'NEAR' ? tx('Near target') : row.status === 'OFF_TARGET' ? tx('Below target') : row.status === 'NO_TARGET' ? tx('Target to be confirmed') : tx('No data')} />
      </div>
      <div className="grid grid-cols-[1fr_1.1fr] items-center gap-3">
        <OeeGauge value={r.oee} target={row.target} height={150} label={live} />
        <FactorBars f={r} compact />
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t pt-2 text-[11px] text-muted-foreground">
        <span>{tx('Target')} <b className="text-foreground">{targetLabel(row.targetText, tx)}</b> · {tx(row.frequency === 'WEEKLY' ? 'weekly' : row.frequency === 'MONTHLY' ? 'monthly' : 'daily')}</span>
        {period && period.days > 1 && <span>{period.days === 7 ? tx('Last 7 days') : tx('Last {{n}} days', { n: period.days })} <b className="font-mono" style={{ color: oeeColor(period.oee, row.target) }}>{pctText(period.oee)}</b></span>}
      </div>
      {top && top.minutes > 0 && (
        <div className="mt-1 text-[11px] text-muted-foreground truncate" title={tx('Biggest loss of availability')}>
          {tx('Biggest loss')}: <span className="text-foreground">{lossLabel(top, lang, tx)}</span> · {hoursText(top.minutes)}
        </div>
      )}
    </div>
  );
  return href ? <Link href={href} className="block h-full">{body}</Link> : body;
}

export function lossLabel(l: OeeLoss, lang: string, tx: (k: string) => string) {
  return lang === 'ar' && l.labelAr ? l.labelAr : tx(l.label);
}

/** The three departments live, for the cockpit and the dashboards. */
export const dayText = (iso: string, lang: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(lang === 'ar' ? 'ar-u-nu-latn-ca-gregory' : 'en-GB', { weekday: 'short', day: '2-digit', month: 'short' });

export function OeeLiveStrip({ compact }: { compact?: boolean }) {
  const { tx, lang } = useTx();
  const q = useOeeLive();
  if (q.isError) return <Empty icon={GaugeIcon}>{tx('OEE needs access to the dashboards')}</Empty>;
  if (!q.data) return <Loading />;
  const label = q.data.isToday ? tx('Today so far') : tx('Last working day {{d}}', { d: dayText(q.data.day, lang) });
  return (
    <div className="space-y-2">
      {!q.data.isToday && <p className="text-xs text-muted-foreground">{tx('Today is not a working day: the gauges show the last working day, {{d}}.', { d: dayText(q.data.day, lang) })}</p>}
      <div className={cn('grid gap-3', compact ? 'grid-cols-1 md:grid-cols-3' : 'grid-cols-1 lg:grid-cols-3')}>
        {q.data.departments.map((d) => <DeptOeeCard key={d.department} row={d} period={d.period} live={label} href={`/oee?department=${d.department}&range=today`} />)}
      </div>
    </div>
  );
}

/** Where the planned time went, top to bottom: each level is the one above it less a loss. */
export function TimeModel({ r, height = 300 }: { r: OeeResult; height?: number }) {
  const { tx } = useTx();
  const t = r.time;
  const levels: Array<{ name: string; value: number; base: number; kind: 'base' | 'loss' | 'result' }> = [
    { name: tx('Planned production time'), value: t.planned, base: 0, kind: 'base' },
    { name: tx('Availability losses'), value: t.availabilityLoss, base: t.operating, kind: 'loss' },
    { name: tx('Operating time'), value: t.operating, base: 0, kind: 'base' },
    { name: tx('Performance losses'), value: t.performanceLoss, base: t.net, kind: 'loss' },
    { name: tx('Net operating time'), value: t.net, base: 0, kind: 'base' },
    { name: tx('Quality losses'), value: t.qualityLoss, base: t.productive, kind: 'loss' },
    { name: tx('Fully productive time'), value: t.productive, base: 0, kind: 'result' },
  ];
  if (!t.planned) return <Empty>{tx('No planned production time in this period')}</Empty>;
  const color = (k: string) => (k === 'loss' ? BAD : k === 'result' ? GOOD : INFO);
  return (
    <Chart height={height} option={{
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (ps: Array<{ seriesIndex: number; dataIndex: number }>) => { const p = ps.find((x) => x.seriesIndex === 1); if (!p) return ''; const l = levels[p.dataIndex]; return `${l.name}<br/><b>${fmtNum(l.value / 60, 1)} h</b> · ${fmtNum((l.value / t.planned) * 100, 1)}%`; } },
      grid: { left: 8, right: 56, top: 6, bottom: 6, containLabel: true },
      xAxis: { type: 'value', axisLabel: { formatter: (v: number) => `${Math.round(v / 60)} h` }, splitLine: { show: true } },
      yAxis: { type: 'category', inverse: true, data: levels.map((l) => l.name), axisTick: { show: false }, axisLabel: { width: 150, overflow: 'truncate' } },
      series: [
        { type: 'bar', stack: 't', silent: true, itemStyle: { color: 'transparent' }, data: levels.map((l) => l.base), barWidth: 18 },
        {
          type: 'bar', stack: 't', barWidth: 18,
          data: levels.map((l) => ({ value: l.value, itemStyle: { color: color(l.kind), opacity: l.kind === 'base' ? 0.85 : 1, borderRadius: 3 } })),
          label: { show: true, position: 'right', fontSize: 10, formatter: (p: { dataIndex: number }) => `${fmtNum((levels[p.dataIndex].value / t.planned) * 100, 0)}%` },
        },
      ],
    } as never} />
  );
}

/** The causes of lost availability, largest first, with their running share. */
export function LossPareto({ losses, height = 260 }: { losses: OeeLoss[]; height?: number }) {
  const { tx, lang } = useTx();
  const ls = losses.filter((l) => l.minutes > 0).slice(0, 10);
  if (!ls.length) return <Empty>{tx('No availability lost in this period')}</Empty>;
  const total = ls.reduce((n, l) => n + l.minutes, 0);
  let cum = 0;
  const cumPct = ls.map((l) => { cum += l.minutes; return Math.round((cum / total) * 1000) / 10; });
  return (
    <Chart height={height} option={{
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      legend: { show: false },
      grid: { left: 8, right: 8, top: 16, bottom: 4, containLabel: true },
      xAxis: { type: 'category', data: ls.map((l) => lossLabel(l, lang, tx)), axisLabel: { interval: 0, rotate: ls.length > 4 ? 28 : 0, fontSize: 10, width: 110, overflow: 'truncate' }, axisTick: { show: false } },
      yAxis: [{ type: 'value', name: 'h', nameTextStyle: { fontSize: 10 } }, { type: 'value', max: 100, axisLabel: { formatter: '{value}%' }, splitLine: { show: false } }],
      series: [
        { name: tx('Hours lost'), type: 'bar', barMaxWidth: 28, data: ls.map((l) => ({ value: Math.round((l.minutes / 60) * 10) / 10, itemStyle: { color: l.kind === 'idle' ? '#94a3b8' : l.kind === 'stop' ? BAD : WARN, borderRadius: [3, 3, 0, 0] } })) },
        { name: tx('Cumulative %'), type: 'line', yAxisIndex: 1, data: cumPct, smooth: true, symbolSize: 5, lineStyle: { color: INFO, width: 2 }, itemStyle: { color: INFO } },
      ],
    } as never} />
  );
}

/** OEE and its factors by day or week, with the target. */
export function OeeTrend({ trend, target, height = 260 }: { trend: Array<OeeFactors & { at: string }>; target: number | null; height?: number }) {
  const { tx, lang } = useTx();
  if (!trend.some((p) => p.oee != null)) return <Empty>{tx('No OEE recorded in this period yet')}</Empty>;
  const label = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(lang === 'ar' ? 'ar-u-nu-latn-ca-gregory' : 'en-GB', { day: '2-digit', month: 'short' });
  return (
    <Chart height={height} option={{
      tooltip: { trigger: 'axis', valueFormatter: (v: number | null) => (v == null ? '—' : `${v}%`) },
      legend: { top: 0 },
      grid: { left: 8, right: 12, top: 34, bottom: 4, containLabel: true },
      xAxis: { type: 'category', data: trend.map((p) => label(p.at)), axisTick: { show: false } },
      yAxis: { type: 'value', min: 0, max: 100, axisLabel: { formatter: '{value}%' } },
      series: [
        { name: 'OEE', type: 'line', data: trend.map((p) => p.oee), connectNulls: false, smooth: 0.2, symbolSize: 7, lineStyle: { width: 3, color: GOOD }, itemStyle: { color: GOOD }, areaStyle: { opacity: 0.08, color: GOOD },
          ...(target != null ? { markLine: { silent: true, symbol: 'none', data: [{ yAxis: target }], lineStyle: { type: 'dashed', color: GOOD, opacity: 0.6 }, label: { formatter: `${tx('Target')} ${target}%`, fontSize: 10, position: 'insideEndTop' } } } : {}) },
        { name: tx('Availability'), type: 'line', data: trend.map((p) => p.availability), symbolSize: 4, lineStyle: { width: 1.5, type: 'dashed', color: INFO }, itemStyle: { color: INFO } },
        { name: tx('Performance'), type: 'line', data: trend.map((p) => p.performance), symbolSize: 4, lineStyle: { width: 1.5, type: 'dashed', color: WARN }, itemStyle: { color: WARN } },
        { name: tx('Quality'), type: 'line', data: trend.map((p) => p.quality), symbolSize: 4, lineStyle: { width: 1.5, type: 'dashed', color: '#7c5cd6' }, itemStyle: { color: '#7c5cd6' } },
      ],
    } as never} />
  );
}

/** A link to the OEE page, for section headers. */
export function OeeLink({ department }: { department?: OeeDept }) {
  const { tx } = useTx();
  return (
    <Link href={department ? `/oee?department=${department}` : '/oee'} className="text-xs text-brand-700 dark:text-brand-300 hover:underline inline-flex items-center gap-1">
      {tx('OEE analysis')}<ArrowRight className="w-3 h-3 rtl:rotate-180" />
    </Link>
  );
}


// ── shared by the OEE page and the machine or workstation page

export const OEE_RANGES = [
  { key: 'today', label: 'Today' },
  { key: '7', label: '7 days' },
  { key: '30', label: '30 days' },
  { key: '90', label: '90 days' },
  { key: 'custom', label: 'Dates' },
] as const;

/** The query of a range: today so far, the last n days, or two dates (the last day included). */
export function oeeRangeParams(range: string, from: string, to: string): Record<string, string> {
  if (range === 'today') return { today: '1' };
  if (range === 'custom' && from && to) return { from: new Date(`${from}T00:00:00`).toISOString(), to: new Date(+new Date(`${to}T00:00:00`) + 86_400_000).toISOString() };
  return { days: range === 'custom' ? '7' : range };
}

export function OeeFig({ l, v }: { l: string; v: string }) {
  return <div className="rounded-lg border px-2.5 py-1.5"><div className="text-[10px] uppercase tracking-wide text-muted-foreground truncate">{l}</div><div className="font-mono font-semibold">{v}</div></div>;
}

export interface OeeStop { where?: string; kind: string; reason: string; reasonAr: string | null; start: string; minutes: number; open: boolean }

export function OeeStops({ stops }: { stops: OeeStop[] }) {
  const { tx, lang } = useTx();
  if (!stops.length) return <Empty>{tx('No stops recorded')}</Empty>;
  return (
    <ul className="divide-y -my-1 max-h-[300px] overflow-auto text-sm">
      {stops.map((s, i) => (
        <li key={i} className="py-2 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="font-medium truncate">{s.where && <><Mono className="text-xs">{s.where}</Mono> · </>}{lang === 'ar' && s.reasonAr ? s.reasonAr : tx(s.reason)}</div>
            <div className="text-[11px] text-muted-foreground">{tx(humanize(s.kind))} · {fmtDate(s.start, true)}</div>
          </div>
          <span className={cn('font-mono text-xs shrink-0', s.open && 'text-rose-600 font-semibold')}>{s.open ? tx('Still down') : `${fmtNum(s.minutes, 0)} ${tx('min')}`}</span>
        </li>
      ))}
    </ul>
  );
}

/** The status pill of a figure against its target. */
export function OeeStatusPill({ status }: { status: string }) {
  const { tx } = useTx();
  return <StatusPill tone={status === 'ON_TARGET' ? 'good' : status === 'NEAR' ? 'warn' : status === 'OFF_TARGET' ? 'bad' : 'muted'}
    label={status === 'ON_TARGET' ? tx('On target') : status === 'NEAR' ? tx('Near target') : status === 'OFF_TARGET' ? tx('Below target') : status === 'NO_TARGET' ? tx('Target to be confirmed') : tx('No data')} />;
}
