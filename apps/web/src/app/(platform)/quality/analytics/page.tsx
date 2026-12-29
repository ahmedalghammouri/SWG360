'use client';

/**
 * Quality analysis (QA-31, QA-32, QA-33): how right the plant is the first
 * time, what goes wrong most and where, whether torque is a capable process,
 * and what poor quality costs. Counted from the records of the checks.
 */
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { EChartsOption } from 'echarts';
import { Activity, BarChart3, Calculator, Coins, Gauge, LineChart, ShieldAlert, Wrench } from 'lucide-react';

import { api } from '@/services/api.client';
import { dateLocale, fmtDate, fmtNum, useTx } from '@/lib/swg';
import { useRefusal } from '@/lib/said';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Chart } from '@/components/swg/chart';
import { Empty, Loading, Mono, Page, PageHeader, Problems, Section, StatusPill } from '@/components/swg/ui';
import {
  type Analysis, type ParetoSet, COST_LABEL, CostRatesDialog, Delta, Figure, KIND_LABEL, N, QualityMethodDialog, VERDICT, useNamed,
} from '@/components/quality/analysis';

const GREEN = '#1f8a5c';
const AMBER = '#f5b800';
const BLUE = '#2a78d6';
const RED = '#e34948';
const SLATE = '#94a3b8';

type Lens = keyof Analysis['pareto'];
/** The ways the defects can be cut, each with what it counts: NCRs raised, or checks that failed. */
const LENSES: Array<{ key: Lens; label: string; of: 'ncr' | 'check' }> = [
  { key: 'ncrCode', label: 'Defect code', of: 'ncr' },
  { key: 'step', label: 'Step', of: 'check' },
  { key: 'family', label: 'Product family', of: 'check' },
  { key: 'crew', label: 'Crew', of: 'check' },
  { key: 'ncrSupplier', label: 'Supplier', of: 'ncr' },
  { key: 'characteristic', label: 'What failed', of: 'check' },
  { key: 'checkKind', label: 'Kind of check', of: 'check' },
  { key: 'ncrSource', label: 'Where found', of: 'ncr' },
];

export default function QualityAnalysisPage() {
  const { tx } = useTx();
  const refusal = useRefusal();
  const named = useNamed();
  const [days, setDays] = useState(30);
  const [lens, setLens] = useState<Lens>('ncrCode');
  const [dialog, setDialog] = useState<null | 'method' | 'rates'>(null);
  const q = useQuery({ queryKey: ['quality-analytics', days], queryFn: () => api.get<Analysis>('/quality/analytics', { params: { days } }), refetchInterval: 120_000 });
  const d = q.data;

  const weekLabel = (w: string) => new Date(`${w}T00:00:00`).toLocaleDateString(dateLocale(), { day: '2-digit', month: 'short' });

  const trend = useMemo<EChartsOption | null>(() => {
    if (!d) return null;
    const low = Math.min(...d.trend.map((w) => w.fpy ?? 100));
    return {
      legend: {},
      xAxis: { type: 'category', data: d.trend.map((w) => weekLabel(w.week)) },
      yAxis: [
        { type: 'value', min: Math.max(0, Math.floor(low - 2)), max: 100, axisLabel: { formatter: '{value}%', fontSize: 11 }, splitLine: { lineStyle: { color: 'rgba(100,116,139,0.15)' } } },
        { type: 'value', minInterval: 1, splitLine: { show: false }, axisLabel: { fontSize: 11 } },
      ],
      series: [
        { name: tx('NCRs raised'), type: 'bar', yAxisIndex: 1, data: d.trend.map((w) => w.ncrs), itemStyle: { color: AMBER, borderRadius: [3, 3, 0, 0] }, barMaxWidth: 18 },
        { name: tx('NCRs closed'), type: 'bar', yAxisIndex: 1, data: d.trend.map((w) => w.closed), itemStyle: { color: SLATE, borderRadius: [3, 3, 0, 0] }, barMaxWidth: 18 },
        { name: tx('Right first time'), type: 'line', data: d.trend.map((w) => w.fpy), smooth: true, symbolSize: 7, lineStyle: { width: 3, color: GREEN }, itemStyle: { color: GREEN }, connectNulls: true },
      ],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, tx]);

  const set: ParetoSet | undefined = d?.pareto[lens];
  const pareto = useMemo<EChartsOption | null>(() => {
    if (!set?.rows.length) return null;
    return {
      legend: {},
      grid: { left: 8, right: 12, top: 30, bottom: 8, containLabel: true },
      xAxis: { type: 'category', data: set.rows.map((r) => named(r)), axisLabel: { interval: 0, fontSize: 10, width: 92, overflow: 'break' } },
      yAxis: [
        { type: 'value', minInterval: 1, axisLabel: { fontSize: 11 }, splitLine: { lineStyle: { color: 'rgba(100,116,139,0.15)' } } },
        { type: 'value', min: 0, max: 100, axisLabel: { formatter: '{value}%', fontSize: 11 }, splitLine: { show: false } },
      ],
      series: [
        { name: tx('Count'), type: 'bar', data: set.rows.map((r, i) => ({ value: r.count, itemStyle: { color: i < set.vitalFew ? GREEN : '#a7d3c0', borderRadius: [4, 4, 0, 0] } })), barMaxWidth: 46, label: { show: true, position: 'top', fontSize: 11 } },
        {
          name: tx('Running share'), type: 'line', yAxisIndex: 1, data: set.rows.map((r) => r.cumulative), symbolSize: 7, lineStyle: { width: 2, color: AMBER }, itemStyle: { color: AMBER },
          markLine: { silent: true, symbol: 'none', lineStyle: { color: RED, type: 'dashed' }, label: { show: false }, data: [{ yAxis: 80 }] },
        },
      ],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [set, tx, named]);

  const histogram = useMemo<EChartsOption | null>(() => {
    if (!d?.torque.histogram.length) return null;
    const t = d.torque;
    return {
      legend: { show: false },
      tooltip: { trigger: 'item', formatter: (p: unknown) => { const v = (p as { value: [number, number] }).value; return `${v[0] > 0 ? '+' : ''}${v[0].toFixed(1)}% · ${v[1]}`; } },
      grid: { left: 8, right: 16, top: 28, bottom: 8, containLabel: true },
      xAxis: { type: 'value', min: -1.5 * t.tolerance, max: 1.5 * t.tolerance, axisLabel: { formatter: '{value}%', fontSize: 11 }, splitLine: { show: false } },
      yAxis: { type: 'value', minInterval: 1, axisLabel: { fontSize: 11 } },
      series: [{
        type: 'bar', barWidth: '92%',
        data: t.histogram.map((b) => { const mid = (b.from + b.to) / 2; return { value: [mid, b.count], itemStyle: { color: Math.abs(mid) > t.tolerance ? RED : GREEN, borderRadius: [2, 2, 0, 0] } }; }),
        markLine: {
          silent: true, symbol: 'none',
          data: [
            { xAxis: -t.tolerance, lineStyle: { color: RED, width: 2 }, label: { formatter: `−${t.tolerance}%`, color: RED, fontSize: 10 } },
            { xAxis: t.tolerance, lineStyle: { color: RED, width: 2 }, label: { formatter: `+${t.tolerance}%`, color: RED, fontSize: 10 } },
            { xAxis: t.overall.mean, lineStyle: { color: BLUE, type: 'dashed' }, label: { formatter: `${t.overall.mean > 0 ? '+' : ''}${t.overall.mean}%`, color: BLUE, fontSize: 10 } },
            { xAxis: 0, lineStyle: { color: SLATE, type: 'dotted' }, label: { show: false } },
          ],
        },
      }],
    };
  }, [d, tx]);

  const control = useMemo<EChartsOption | null>(() => {
    const c = d?.torque.chart;
    if (!d || !c) return null;
    const tol = d.torque.tolerance;
    const span = Math.max(tol * 1.5, Math.abs(c.ucl), Math.abs(c.lcl), ...c.points.map((p) => Math.abs(p.value))) + 1;
    return {
      legend: { show: false },
      tooltip: {
        trigger: 'axis',
        formatter: (ps: unknown) => {
          const i = (ps as Array<{ dataIndex: number }>)[0]?.dataIndex ?? 0;
          const p = c.points[i];
          return `${p.serial} · ${p.joint}<br/>${p.tool} · ${fmtDate(p.at, true)}<br/><b>${p.value > 0 ? '+' : ''}${p.value}%</b>${p.flag ? `<br/>${tx(p.flag === 'BEYOND' ? 'Beyond a control limit' : 'Eight in a row on one side')}` : ''}`;
        },
      },
      grid: { left: 8, right: 54, top: 16, bottom: 8, containLabel: true },
      xAxis: { type: 'category', data: c.points.map((_, i) => i + 1), axisLabel: { fontSize: 10, interval: 19 } },
      yAxis: { type: 'value', min: -Math.ceil(span), max: Math.ceil(span), axisLabel: { formatter: '{value}%', fontSize: 11 } },
      series: [{
        type: 'line', data: c.points.map((p) => ({ value: p.value, symbolSize: p.flag ? 9 : 4, itemStyle: { color: p.flag === 'BEYOND' ? RED : p.flag === 'RUN' ? AMBER : GREEN } })),
        lineStyle: { width: 1.5, color: GREEN },
        markLine: {
          silent: true, symbol: 'none',
          data: [
            { yAxis: c.ucl, lineStyle: { color: AMBER, type: 'dashed' }, label: { formatter: 'UCL', color: '#b45309', fontSize: 10 } },
            { yAxis: c.lcl, lineStyle: { color: AMBER, type: 'dashed' }, label: { formatter: 'LCL', color: '#b45309', fontSize: 10 } },
            { yAxis: c.centre, lineStyle: { color: BLUE, type: 'dotted' }, label: { formatter: tx('centre'), color: BLUE, fontSize: 10 } },
            { yAxis: tol, lineStyle: { color: RED }, label: { formatter: tx('tolerance'), position: 'insideStartTop', color: RED, fontSize: 10 } },
            { yAxis: -tol, lineStyle: { color: RED }, label: { show: false } },
          ],
        },
      }],
    };
  }, [d, tx]);

  const costWeeks = useMemo<EChartsOption | null>(() => {
    if (!d || d.copq.total == null) return null;
    return {
      legend: { show: false },
      xAxis: { type: 'category', data: d.copq.byWeek.map((w) => weekLabel(w.week)) },
      yAxis: { type: 'value', axisLabel: { fontSize: 11 } },
      series: [{ type: 'bar', name: tx('SAR'), data: d.copq.byWeek.map((w) => w.sar), itemStyle: { color: RED, borderRadius: [3, 3, 0, 0] }, barMaxWidth: 26 }],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, tx]);

  if (q.isLoading) return <Page className="max-w-none"><Loading /></Page>;
  if (q.error || !d) return <Page><Problems title={refusal(q.error).title} /></Page>;

  const h = d.headline;
  const t = d.torque;
  const flagged = t.chart?.points.filter((p) => p.flag).length ?? 0;
  const worstTool = t.tools.find((x) => x.verdict === 'NOT_CAPABLE') ?? null;
  const lensOf = LENSES.find((l) => l.key === lens)!;
  const maxCause = Math.max(1, ...d.copq.byCause.map((c) => c.sar));
  const maxJob = Math.max(1, ...d.copq.byJob.map((c) => c.sar));

  return (
    <Page className="max-w-none">
      <PageHeader
        icon={LineChart}
        eyebrow={<Link href="/quality" className="hover:underline">{tx('Quality control centre')}</Link>}
        title={tx('Quality analysis')}
        info={tx('How right the plant is the first time, what goes wrong most and where, whether torque is a capable process, and what poor quality costs. Every figure is counted from the records of the checks.')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border p-0.5 text-sm" role="group" aria-label={tx('Period')}>
              {[30, 60, 90, 180].map((n) => (
                <button key={n} onClick={() => setDays(n)} className={cn('px-3 py-1 rounded-md', days === n ? 'bg-brand-600 text-white' : 'text-muted-foreground hover:text-foreground')}>{tx('{{n}} days', { n })}</button>
              ))}
            </div>
            <Button variant="outline" onClick={() => setDialog('method')} data-guide="quality-method"><Calculator className="w-4 h-4" />{tx('How it is counted')}</Button>
            <Button variant="outline" asChild><Link href="/quality"><ShieldAlert className="w-4 h-4" />{tx('Quality control centre')}</Link></Button>
          </div>
        }
      />

      {/* ───────────── the opening figures */}
      <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-5" data-guide="quality-figures">
        <Figure label={tx('Rolled first-pass yield')} value={h.rty.value == null ? '—' : `${fmtNum(h.rty.value, 1)}%`} tone={h.rty.value == null ? 'neutral' : h.rty.value >= 90 ? 'good' : h.rty.value >= 75 ? 'warn' : 'bad'}
          delta={<Delta now={h.rty.value} before={h.rty.previous} higherIsBetter unit="%" />}>
          {h.rty.stages.map((s) => <div key={s.kind} className="flex justify-between gap-2"><span className="truncate">{tx(s.kind === 'FAT' ? 'FAT-1, no finding' : KIND_LABEL[s.kind])}</span><N>{s.value == null ? '—' : `${fmtNum(s.value, 1)}%`}</N></div>)}
        </Figure>
        <Figure label={tx('Defects per million opportunities')} value={fmtNum(h.dpmo.value)} tone={h.dpmo.sigma == null ? 'neutral' : h.dpmo.sigma >= 4 ? 'good' : h.dpmo.sigma >= 3 ? 'warn' : 'bad'}
          delta={<Delta now={h.dpmo.value} before={h.dpmo.previous} higherIsBetter={false} digits={0} />}>
          <div className="flex justify-between gap-2"><span>{tx('Sigma level')}</span><N className="font-semibold text-foreground">{h.dpmo.sigma == null ? '—' : `${fmtNum(h.dpmo.sigma, 2)} σ`}</N></div>
          <div className="flex justify-between gap-2"><span>{tx('Defects')}</span><N>{fmtNum(h.dpmo.defects)}</N></div>
          <div className="flex justify-between gap-2"><span>{tx('Opportunities checked')}</span><N>{fmtNum(h.dpmo.opportunities)}</N></div>
        </Figure>
        <Figure label={tx('NCRs raised')} value={fmtNum(h.ncr.raised)} tone={h.ncr.overdue ? 'bad' : 'neutral'}
          delta={<Delta now={h.ncr.raised} before={h.ncr.previous} higherIsBetter={false} digits={0} />}>
          <div className="flex justify-between gap-2"><span>{tx('Open now')}</span><N className={cn(h.ncr.open > 0 && 'font-semibold text-foreground')}>{fmtNum(h.ncr.open)}</N></div>
          <div className="flex justify-between gap-2"><span>{tx('Open for more than 14 days')}</span><N className={cn(h.ncr.overdue > 0 && 'font-semibold text-rose-600')}>{fmtNum(h.ncr.overdue)}</N></div>
          <div className="flex justify-between gap-2"><span>{tx('Average days to close')}</span><N>{fmtNum(h.ncr.avgCloseDays, 1)}</N></div>
        </Figure>
        <Figure label={tx('Cost of poor quality')} value={h.copq.total == null ? '—' : fmtNum(h.copq.total)} unit={h.copq.total == null ? undefined : tx('SAR')} tone="neutral"
          delta={h.copq.total == null ? <span className="text-[11px] text-amber-600">{tx('Set the two cost rates to see it in SAR')}</span> : <Delta now={h.copq.total} before={h.copq.previous} higherIsBetter={false} digits={0} />}>
          <div className="flex justify-between gap-2"><span>{tx('Per unit completed')}</span><N>{h.copq.perUnit == null ? '—' : fmtNum(h.copq.perUnit)}</N></div>
          <div className="flex justify-between gap-2"><span>{tx('Units completed')}</span><N>{fmtNum(h.copq.units)}</N></div>
        </Figure>
        <Figure label={tx('Torque capability, Cpk')} value={h.torque.cpk == null ? '—' : fmtNum(h.torque.cpk, 2)} tone={h.torque.verdict ? VERDICT[h.torque.verdict].tone : 'neutral'}
          delta={h.torque.verdict ? <StatusPill tone={VERDICT[h.torque.verdict].tone} label={tx(VERDICT[h.torque.verdict].label)} /> : <span className="text-[11px] text-muted-foreground">{tx('Fewer than 25 readings: not judged')}</span>}>
          <div className="flex justify-between gap-2"><span>{tx('First readings')}</span><N>{fmtNum(h.torque.readings)}</N></div>
          <div className="flex justify-between gap-2"><span>{tx('Out of tolerance')}</span><N>{fmtNum(t.failed)}</N></div>
        </Figure>
      </div>

      {/* ───────────── trend, and yield by kind of check */}
      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Section title={tx('Week by week')} subtitle={tx('Right first time against the NCRs raised and closed')} icon={Activity}>
          {trend && d.trend.some((w) => w.checks) ? <Chart option={trend} height={280} /> : <Empty>{tx('No check recorded in this period')}</Empty>}
        </Section>
        <Section title={tx('Right first time, by kind of check')} subtitle={tx('{{n}} of {{m}} first checks passed', { n: fmtNum(h.firstTime.passed), m: fmtNum(h.firstTime.total) })} icon={Gauge} bodyClassName="p-0">
          <table className="w-full text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr className="border-b"><th className="px-4 py-2 text-start font-medium">{tx('Check')}</th><th className="px-2 py-2 text-end font-medium">{tx('Done')}</th><th className="px-2 py-2 text-end font-medium">{tx('Failed')}</th><th className="px-4 py-2 text-end font-medium">{tx('Yield')}</th></tr>
            </thead>
            <tbody className="divide-y">
              {d.checks.map((c) => (
                <tr key={c.kind}>
                  <td className="px-4 py-2">{tx(KIND_LABEL[c.kind])}</td>
                  <td className="px-2 py-2 text-end"><N>{fmtNum(c.total)}</N></td>
                  <td className="px-2 py-2 text-end"><N className={cn(c.failed > 0 && 'text-rose-600 font-medium')}>{fmtNum(c.failed)}</N></td>
                  <td className="px-4 py-2">
                    <div className="flex items-center justify-end gap-2">
                      <div className="h-1.5 w-16 rounded-full bg-muted overflow-hidden" dir="ltr"><div className={cn('h-full rounded-full', c.fpy == null ? '' : c.fpy >= 95 ? 'bg-emerald-500' : c.fpy >= 90 ? 'bg-amber-500' : 'bg-rose-500')} style={{ width: `${c.fpy ?? 0}%` }} /></div>
                      <N className="w-14 text-end font-semibold">{c.fpy == null ? '—' : `${fmtNum(c.fpy, 1)}%`}</N>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      </div>

      {/* ───────────── Pareto */}
      <Section
        title={tx('What goes wrong most (Pareto)')} icon={BarChart3}
        subtitle={lensOf.of === 'ncr' ? tx('{{n}} NCRs raised in the period', { n: set?.total ?? 0 }) : tx('{{n}} checks failed in the period', { n: set?.total ?? 0 })}
        actions={
          <div className="flex flex-wrap rounded-lg border p-0.5 text-xs" data-guide="quality-pareto">
            {LENSES.map((l) => <button key={l.key} onClick={() => setLens(l.key)} className={cn('px-2.5 py-1 rounded-md whitespace-nowrap', lens === l.key ? 'bg-brand-600 text-white' : 'text-muted-foreground hover:text-foreground')}>{tx(l.label)}</button>)}
          </div>
        }
      >
        {pareto && set ? (
          <div className="grid gap-4 lg:grid-cols-[1.7fr_1fr] items-start">
            <Chart option={pareto} height={300} />
            <div>
              <p className="text-sm rounded-lg bg-brand-700/5 border border-brand-700/10 px-3 py-2">
                {tx('{{few}} of {{all}} causes make up 80% of the total. Acting on them first gives the most for the effort.', { few: set.vitalFew, all: set.rows.length })}
              </p>
              <ul className="mt-3 divide-y text-sm">
                {set.rows.map((r, i) => (
                  <li key={r.key} className="flex items-center gap-2 py-1.5">
                    <span className={cn('w-5 h-5 shrink-0 rounded-full text-[11px] flex items-center justify-center', i < set.vitalFew ? 'bg-brand-600 text-white' : 'bg-muted text-muted-foreground')}>{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate" title={named(r)}>{named(r)}</span>
                    <N className="font-semibold">{r.count}</N>
                    <N className="w-12 text-end text-xs text-muted-foreground">{fmtNum(r.share, 1)}%</N>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : <Empty>{lensOf.of === 'ncr' ? tx('No NCR of this kind in the period') : tx('No check failed in the period')}</Empty>}
      </Section>

      {/* ───────────── torque: capability and control */}
      <div className="grid gap-4 xl:grid-cols-2">
        <Section title={tx('Is torque a capable process?')} subtitle={tx('First reading of every joint against its target, tolerance ±{{t}}%', { t: t.tolerance })} icon={Wrench}>
          {histogram ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center" data-guide="quality-cpk">
                {[
                  { k: 'Cp', v: fmtNum(t.overall.cp, 2) }, { k: 'Cpk', v: fmtNum(t.overall.cpk, 2) },
                  { k: tx('Mean off target'), v: `${t.overall.mean > 0 ? '+' : ''}${fmtNum(t.overall.mean, 2)}%` }, { k: tx('Standard deviation'), v: `${fmtNum(t.overall.sd, 2)}%` },
                ].map((x) => <div key={x.k} className="rounded-lg border px-2 py-1.5"><div className="text-[11px] text-muted-foreground">{x.k}</div><div className="text-lg font-bold"><N>{x.v}</N></div></div>)}
              </div>
              <Chart option={histogram} height={230} />
              {t.overall.verdict && (
                <p className={cn('text-sm rounded-lg px-3 py-2 border', t.overall.verdict === 'CAPABLE' ? 'bg-emerald-500/5 border-emerald-500/20' : t.overall.verdict === 'MARGINAL' ? 'bg-amber-500/5 border-amber-500/25' : 'bg-rose-500/5 border-rose-500/20')}>
                  {t.overall.verdict === 'CAPABLE' ? tx('The spread of the readings fits the tolerance with room to spare.')
                    : t.overall.verdict === 'MARGINAL' ? tx('The readings fit the tolerance, with little room: a small drift produces failures.')
                      : tx('The spread of the readings is wider than the tolerance allows: joints out of tolerance are to be expected until the cause is removed.')}
                  {worstTool && <> {tx('Start with wrench {{tool}}: its Cpk is {{cpk}}.', { tool: worstTool.assetNo, cpk: fmtNum(worstTool.cpk, 2) })}</>}
                </p>
              )}
            </div>
          ) : <Empty>{tx('No torque reading in this period')}</Empty>}
        </Section>

        <Section title={tx('Control chart of the last readings')} subtitle={flagged ? tx('{{n}} reading(s) say the process has moved', { n: flagged }) : tx('The process is steady')} icon={Activity}>
          {control ? (
            <div className="space-y-3">
              <Chart option={control} height={230} />
              <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">{tx('By wrench')}</div>
                  <table className="w-full text-xs">
                    <thead className="text-muted-foreground">
                      <tr className="border-b">
                        <th className="py-1 text-start font-medium">{tx('Wrench')}</th><th className="py-1 px-2 text-end font-medium">{tx('Readings')}</th><th className="py-1 px-2 text-end font-medium">{tx('Failed')}</th>
                        <th className="py-1 px-2 text-end font-medium">Cpk</th><th className="py-1 text-end font-medium">{tx('Verdict')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {t.tools.map((x) => (
                        <tr key={x.id}>
                          <td className="py-1.5"><Mono>{x.assetNo}</Mono><div className="text-[10px] text-muted-foreground whitespace-nowrap">{tx('Calibration due')} {fmtDate(x.calibrationDue)}</div></td>
                          <td className="py-1.5 px-2 text-end"><N>{fmtNum(x.readings)}</N></td>
                          <td className="py-1.5 px-2 text-end"><N className={cn(x.failed > 0 && 'text-rose-600 font-medium')}>{fmtNum(x.failed)}</N></td>
                          <td className="py-1.5 px-2 text-end"><N className="font-semibold">{fmtNum(x.cpk, 2)}</N></td>
                          <td className="py-1.5 text-end whitespace-nowrap">{x.verdict ? <StatusPill tone={VERDICT[x.verdict].tone} label={tx(VERDICT[x.verdict].label)} /> : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">{tx('Joints that fail the first time')}</div>
                  {!t.joints.length ? <p className="text-xs text-muted-foreground">{tx('No joint failed')}</p> : (
                    <ul className="space-y-1.5">
                      {t.joints.map((j) => (
                        <li key={j.joint} className="text-xs">
                          <div className="flex justify-between gap-2"><Mono>{j.joint}</Mono><span className="whitespace-nowrap"><N className="font-semibold text-rose-600">{j.failed}</N> <span className="text-muted-foreground">{tx('of')}</span> <N>{j.readings}</N> <span className="text-muted-foreground">·</span> <N>{fmtNum(j.rate, 1)}%</N></span></div>
                          <div className="mt-0.5 h-1.5 rounded-full bg-muted overflow-hidden" dir="ltr"><div className="h-full rounded-full bg-rose-500" style={{ width: `${Math.min(100, j.rate)}%` }} /></div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          ) : <Empty>{tx('Not enough torque readings for a control chart (25 are needed)')}</Empty>}
        </Section>
      </div>

      {/* ───────────── cost of poor quality */}
      <Section
        title={tx('Cost of poor quality')} icon={Coins}
        subtitle={d.copq.rates ? tx('Counted with {{h}} SAR per hour of rework and {{k}} SAR per kg of scrapped copper', { h: fmtNum(d.copq.rates.labourSarPerHour, 2), k: fmtNum(d.copq.rates.scrapSarPerKg, 2) }) : tx('The plant has not set its cost rates yet')}
        actions={d.may.setRates ? <Button size="sm" variant="outline" onClick={() => setDialog('rates')} data-guide="quality-rates">{d.copq.rates ? tx('Change the rates') : tx('Set the cost rates')}</Button> : undefined}
      >
        <div className="grid gap-5 lg:grid-cols-3">
          <div>
            <table className="w-full text-sm">
              <tbody className="divide-y">
                {d.copq.lines.map((l) => (
                  <tr key={l.code}>
                    <td className="py-2">{tx(COST_LABEL[l.code])}{l.quantity != null && <div className="text-[11px] text-muted-foreground"><N>{fmtNum(l.quantity, 1)}</N> {tx(l.unit === 'h' ? 'hours' : 'kg')}</div>}</td>
                    <td className="py-2 text-end"><N className="font-semibold">{l.sar == null ? '—' : fmtNum(l.sar)}</N></td>
                  </tr>
                ))}
                <tr className="border-t-2"><td className="py-2 font-semibold">{tx('Total, SAR')}</td><td className="py-2 text-end"><N className="text-lg font-bold">{d.copq.total == null ? '—' : fmtNum(d.copq.total)}</N></td></tr>
              </tbody>
            </table>
            <p className="mt-2 text-[11px] text-muted-foreground">
              {tx('{{a}} of {{b}} rework orders have their time recorded; {{c}} scrap records; {{e}} NCRs with a direct cost.', { a: d.copq.recorded.withTime, b: d.copq.recorded.reworks, c: d.copq.recorded.scrapRequests, e: d.copq.recorded.ncrsWithCost })}
            </p>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1.5">{tx('By cause')}</div>
            {!d.copq.byCause.length ? <p className="text-xs text-muted-foreground">{d.copq.rates ? tx('No cost recorded in the period') : tx('Shown once the rates are set')}</p> : (
              <ul className="space-y-2">
                {d.copq.byCause.map((c) => (
                  <li key={c.key} className="text-xs">
                    <div className="flex justify-between gap-2"><span className="truncate">{named(c)}</span><N className="font-semibold">{fmtNum(c.sar)}</N></div>
                    <div className="mt-0.5 h-1.5 rounded-full bg-muted overflow-hidden" dir="ltr"><div className="h-full rounded-full bg-rose-500" style={{ width: `${(c.sar / maxCause) * 100}%` }} /></div>
                  </li>
                ))}
              </ul>
            )}
            <div className="text-[11px] uppercase tracking-wider text-muted-foreground mt-4 mb-1.5">{tx('By job')}</div>
            {!d.copq.byJob.length ? <p className="text-xs text-muted-foreground">{d.copq.rates ? tx('No cost recorded in the period') : tx('Shown once the rates are set')}</p> : (
              <ul className="space-y-2">
                {d.copq.byJob.slice(0, 5).map((c) => (
                  <li key={c.key} className="text-xs">
                    <div className="flex justify-between gap-2"><Mono>{named(c)}</Mono><N className="font-semibold">{fmtNum(c.sar)}</N></div>
                    <div className="mt-0.5 h-1.5 rounded-full bg-muted overflow-hidden" dir="ltr"><div className="h-full rounded-full bg-amber-500" style={{ width: `${(c.sar / maxJob) * 100}%` }} /></div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1.5">{tx('Week by week, SAR')}</div>
            {costWeeks ? <Chart option={costWeeks} height={220} /> : <Empty>{tx('Shown once the rates are set')}</Empty>}
          </div>
        </div>
      </Section>

      <p className="text-[11px] text-muted-foreground">
        {tx('Period: {{from}} to {{to}}, compared with the {{n}} days before it. Counted {{at}}.', { from: fmtDate(d.from), to: fmtDate(d.to), n: d.days, at: fmtDate(d.generatedAt, true) })}
      </p>

      <QualityMethodDialog open={dialog === 'method'} onOpenChange={(o) => setDialog(o ? 'method' : null)} d={d} />
      <CostRatesDialog open={dialog === 'rates'} onOpenChange={(o) => setDialog(o ? 'rates' : null)} rates={d.copq.rates} />
    </Page>
  );
}
