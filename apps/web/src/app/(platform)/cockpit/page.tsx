'use client';

/**
 * Main dashboard: the plant on one screen, built like MES360's command centre.
 * Top: output, hours earned, efficiency, first-pass yield and delivery with the
 * change against the previous period. Then the performance gauges and the
 * output trend, the live floor and the shift, orders at risk, WIP, quality and
 * everything that needs attention now.
 */
import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity, AlarmClock, ArrowRight, BadgeCheck, Boxes, CalendarRange, Clock, Factory, FlaskConical, Gauge, HardHat, LayoutGrid, Megaphone,
  PackageX, PauseOctagon, ScanLine, ShieldAlert, Timer, Truck, Users, Wrench,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useFactoryStore } from '@/store/factory-store';
import { fmtAgo, fmtNum, fmtPct, humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Chart } from '@/components/swg/chart';
import { BAD, FloorMap, GOOD, GaugeTrio, INFO, Stagger, TrendCard, WARN, type FloorState } from '@/components/swg/dash';
import { Bar, Empty, Loading, Mono, Page, PageHeader, Section, StatusPill } from '@/components/swg/ui';
import { SetupNotice } from '@/components/swg/setup-notice';
import { OeeLink, OeeLiveStrip } from '@/components/swg/oee';

interface Cockpit {
  kpis: Record<string, number | null>;
  orders: { planned: number; blocked: number; active: number; completed: number };
  wipByStage: Array<{ code: string; name: string; nameAr: string | null; color: string | null; panels: number }>;
  errorProofing: { scansAccepted: number; scansRejected: number; torquePass: number; torqueFail: number; torqueFirstTimeRight: number | null };
  integration: Array<{ status: string; count: number }>;
  ncrPareto: Array<{ defect: string; defectAr?: string | null; count: number }>;
  recentNcrs: Array<{ id: string; ncrNo: string; title: string; status: string; severity: string; createdAt: string; panel?: { serialNo: string } | null }>;
  andon: Array<{ id: string; status: string; note?: string; createdAt: string; station: { code: string }; reasonCode: { name: string; nameAr?: string } }>;
  safetyAlerts: Array<{ id: string; alertNo: string; type: string; severity: string; status: string; createdAt: string; area?: { name: string; nameAr?: string }; camera?: { code: string } }>;
  fpyTrend: Array<{ week: string; fpy: number; runs: number }>;
}
interface Trends {
  timeZone: string; days: number;
  series: Array<{ date: string; steps: number; earnedH: number; directH: number; reworkH: number; waitingH: number; tested: number; shipped: number; ncrs: number; andon: number; copper: number; efficiency: number | null; fpy: number | null }>;
  period: {
    steps: number; stepsDelta: number | null; earnedH: number; earnedDelta: number | null; directH: number; reworkH: number; waitingH: number;
    efficiency: number | null; efficiencyPrev: number | null; fpy: number | null; fpyPrev: number | null; tested: number; testedDelta: number | null;
    shipped: number; shippedDelta: number | null; ncrs: number; ncrsPrev: number; andon: number; copper: number; reworkPct: number | null;
  };
}
interface Floor {
  shift: { start: string; end: string; working: boolean; elapsedPct: number; timeZone: string };
  kpis: { unitsInWork: number; running: number; paused: number; blocked: number; doneToday: number; earnedH: number; plannedTodayH: number; onShift: number; working: number; waiting: number; idle: number; openAndon: number; stationsDown: number; lateOrders: number };
  areas: Array<{ code: string; name: string; nameAr: string | null; running: number; attention: number; units: number; stations: Array<{ id: string; code: string; state: FloorState }> }>;
  orders: Array<{ id: string; orderNo: string; customer: string; customerAr?: string | null; project: string; due: string | null; finish: string | null; late: boolean; slackDays: number | null; progress: number; forecast: boolean; color: string; shortage: boolean }>;
}

const rel = (a: number | null | undefined, b: number | null | undefined) => (a != null && b ? Math.round(((a - b) / b) * 1000) / 10 : null);

export default function MainDashboard() {
  const { tx, pick, lang } = useTx();
  const factory = useFactoryStore((s) => s.selectedFactory);
  const [days, setDays] = useState(14);
  const cockpit = useQuery({ queryKey: ['cockpit'], queryFn: () => api.get<Cockpit>('/cockpit'), refetchInterval: 30_000 });
  const trends = useQuery({ queryKey: ['dashboard-trends', days], queryFn: () => api.get<Trends>('/dashboard/trends', { params: { days } }), refetchInterval: 120_000 });
  const floor = useQuery({ queryKey: ['shop-floor'], queryFn: () => api.get<Floor>('/shop-floor'), refetchInterval: 30_000, retry: false });

  if (cockpit.isLoading || !cockpit.data) return <Page><Loading /></Page>;
  const d = cockpit.data;
  const k = d.kpis;
  const t = trends.data;
  const p = t?.period;
  const f = floor.data;
  const ep = d.errorProofing;
  const scanTotal = ep.scansAccepted + ep.scansRejected;
  const effNow = p?.efficiency ?? null;
  const index = effNow != null && k.fpy != null && k.otd != null ? Math.round((Math.min(effNow, 100) * (k.fpy as number) * (k.otd as number)) / 1000) / 10 : null;
  const dayLabel = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(lang === 'ar' ? 'ar-u-nu-latn-ca-gregory' : 'en-GB', { day: '2-digit', month: 'short' });
  const tz = f?.shift.timeZone ?? 'Asia/Riyadh';
  const hm = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  const atRisk = (f?.orders ?? []).filter((o) => o.slackDays != null).sort((a, b) => (a.slackDays ?? 0) - (b.slackDays ?? 0)).slice(0, 6);
  const pareto = d.ncrPareto;
  const paretoTotal = pareto.reduce((a, x) => a + x.count, 0);
  let cum = 0;
  const paretoCum = pareto.map((x) => { cum += x.count; return paretoTotal ? Math.round((cum / paretoTotal) * 1000) / 10 : 0; });
  const attention = [
    ...d.andon.map((a) => ({ key: `a${a.id}`, icon: Megaphone, tone: 'bad' as const, title: `${a.station.code} · ${pick(a.reasonCode)}`, sub: a.note ?? tx('Andon call'), at: a.createdAt, href: '/shop-floor' })),
    ...d.safetyAlerts.map((a) => ({ key: `s${a.id}`, icon: HardHat, tone: 'bad' as const, title: `${a.alertNo} · ${tx(humanize(a.type))}`, sub: a.area ? pick(a.area) : tx('Safety alert'), at: a.createdAt, href: '/safety' })),
    ...d.recentNcrs.filter((n) => n.status !== 'CLOSED' && n.status !== 'CANCELLED').map((n) => ({ key: `n${n.id}`, icon: ShieldAlert, tone: 'warn' as const, title: `${n.ncrNo}${n.panel ? ` · ${n.panel.serialNo}` : ''}`, sub: n.title, at: n.createdAt, href: `/quality/ncr/${n.id}` })),
  ];

  return (
    <Page>
      <PageHeader
        icon={Gauge}
        eyebrow={factory ? `${factory.code} · ${pick(factory as unknown as Record<string, unknown>)}` : undefined}
        title={tx('Main dashboard')}
        subtitle={tx('Output, efficiency, quality and delivery, the floor right now and what needs attention')}
        actions={(
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border p-0.5 bg-muted/40">
              {[7, 14, 30].map((n) => (
                <button key={n} onClick={() => setDays(n)} className={cn('px-2.5 h-7 rounded-md text-xs font-medium', days === n ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                  {n} {tx('days')}
                </button>
              ))}
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 h-7 text-xs text-emerald-700 dark:text-emerald-300">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />{tx('Live')}
            </span>
          </div>
        )}
      />

      <SetupNotice />

      {/* Headline numbers */}
      <Stagger className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 gap-3">
        <TrendCard label={tx('Units in work')} value={k.wipPanels ?? 0} icon={LayoutGrid} color={INFO} href="/wip"
          hint={`${d.orders.active} ${tx('active orders')} · ${d.orders.planned} ${tx('planned')}`} />
        <TrendCard label={tx('Steps completed')} value={fmtNum(p?.steps)} icon={BadgeCheck} delta={p?.stepsDelta} href="/shop-floor"
          spark={t?.series.map((s) => s.steps)} hint={`${days} ${tx('days')}`} />
        <TrendCard label={tx('Standard hours earned')} value={fmtNum(p?.earnedH, 1)} unit="h" icon={Timer} delta={p?.earnedDelta} href="/labour"
          spark={t?.series.map((s) => s.earnedH)} hint={`${fmtNum(p?.directH, 1)} h ${tx('direct')}`} />
        <TrendCard label={tx('Labour efficiency')} value={fmtNum(effNow, 1)} unit="%" icon={Activity} delta={rel(effNow, p?.efficiencyPrev)} target={95} current={effNow} href="/labour"
          spark={t?.series.map((s) => s.efficiency)} />
        <TrendCard label={tx('First-pass yield 30d')} value={fmtNum(k.fpy, 1)} unit="%" icon={FlaskConical} target={95} current={k.fpy} href="/test"
          spark={d.fpyTrend.map((w) => w.fpy)} hint={tx('Routine tests passed at attempt 1')} />
        <TrendCard label={tx('On-time delivery 90d')} value={fmtNum(k.otd, 1)} unit="%" icon={Truck} target={95} current={k.otd} href="/dispatch"
          hint={`${k.shippedPanels30d ?? 0} ${tx('panels shipped in 30 days')}`} />
      </Stagger>

      {/* OEE of each department, live (the client's MECH-OEE, ELEC-OEE, CU-OEE) */}
      <Section icon={Gauge} title={tx('OEE by department, live')} subtitle={tx('Availability × Performance × Quality today so far, against the target; the KPI period below each gauge')} actions={<OeeLink />}>
        <OeeLiveStrip />
      </Section>

      {/* Performance and output */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Section icon={Gauge} title={tx('Plant performance')} subtitle={tx('Efficiency × quality × delivery: a plant index beside OEE')}>
          <GaugeTrio items={[
            { label: tx('Efficiency'), value: effNow, max: 120, target: 95 },
            { label: tx('Quality (FPY)'), value: k.fpy ?? null, target: 95 },
            { label: tx('Delivery (OTD)'), value: k.otd ?? null, target: 95 },
          ]} />
          <div className="mt-1 flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2.5">
            <div>
              <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{tx('Performance index')}</div>
              <div className="text-[11px] text-muted-foreground">{tx('Efficiency (max 100%) × FPY × OTD')}</div>
            </div>
            <div className={cn('text-2xl font-bold tabular-nums', index == null ? 'text-muted-foreground' : index >= 85 ? 'text-emerald-600 dark:text-emerald-400' : index >= 60 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400')}>
              {index == null ? '—' : `${fmtNum(index, 1)}%`}
            </div>
          </div>
        </Section>
        <Section icon={Activity} title={tx('Output trend')} subtitle={tx('Standard hours earned against direct hours booked, and efficiency, per day')} className="xl:col-span-2">
          {t ? (
            <Chart height={300} option={{
              tooltip: { trigger: 'axis' },
              legend: { top: 0 },
              grid: { left: 8, right: 12, top: 34, bottom: 4, containLabel: true },
              xAxis: { type: 'category', data: t.series.map((s) => dayLabel(s.date)), axisTick: { show: false } },
              yAxis: [{ type: 'value', name: 'h', nameTextStyle: { fontSize: 10 } }, { type: 'value', min: 0, max: 150, axisLabel: { formatter: '{value}%' }, splitLine: { show: false } }],
              series: [
                { name: tx('Earned hours'), type: 'bar', data: t.series.map((s) => s.earnedH), barMaxWidth: 16, itemStyle: { color: GOOD, borderRadius: [3, 3, 0, 0] } },
                { name: tx('Direct hours'), type: 'bar', data: t.series.map((s) => s.directH), barMaxWidth: 16, itemStyle: { color: '#64748b', opacity: 0.55, borderRadius: [3, 3, 0, 0] } },
                { name: tx('Efficiency %'), type: 'line', yAxisIndex: 1, smooth: true, connectNulls: true, data: t.series.map((s) => s.efficiency), symbolSize: 6, lineStyle: { width: 2.5, color: WARN }, itemStyle: { color: WARN },
                  markLine: { silent: true, symbol: 'none', data: [{ yAxis: 95 }], lineStyle: { type: 'dashed', color: WARN, opacity: 0.5 }, label: { formatter: '95%', fontSize: 10, position: 'insideEndTop' } } },
                { name: tx('Units tested'), type: 'scatter', data: t.series.map((s) => (s.tested ? s.tested : null)), symbolSize: 12, itemStyle: { color: INFO }, yAxisIndex: 0 },
              ],
            } as never} />
          ) : <Loading />}
        </Section>
      </div>

      {/* Floor now */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Section icon={Factory} title={tx('Live floor')} subtitle={tx('Every station by its state now; click an area to open it on the shop floor')} className="xl:col-span-2"
          actions={(
            <div className="flex flex-wrap items-center gap-2.5 text-[10px] text-muted-foreground">
              {(['running', 'planned', 'paused', 'andon', 'idle'] as FloorState[]).map((s) => (
                <span key={s} className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full" style={{ background: s === 'running' ? '#10b981' : s === 'planned' ? '#0ea5e9' : s === 'paused' ? '#f59e0b' : s === 'andon' ? '#e11d48' : '#94a3b8' }} />{tx(s === 'andon' ? 'Andon or down' : s === 'planned' ? 'Work planned' : s.charAt(0).toUpperCase() + s.slice(1))}</span>
              ))}
            </div>
          )}>
          {f ? <FloorMap areas={f.areas} pick={pick} /> : floor.isError ? <Empty>{tx('The floor view needs production read access')}</Empty> : <Loading />}
        </Section>
        <Section icon={Clock} title={tx('Shift now')} subtitle={f ? `${hm(f.shift.start)} – ${hm(f.shift.end)} · ${f.shift.working ? tx('In shift hours') : tx('Outside shift hours')}` : undefined}
          actions={<Link href="/shop-floor" className="text-xs text-brand-700 dark:text-brand-300 hover:underline inline-flex items-center gap-1">{tx('Shop floor')}<ArrowRight className="w-3 h-3 rtl:rotate-180" /></Link>}>
          {f ? (
            <div className="space-y-3">
              <div>
                <div className="flex justify-between text-[11px] text-muted-foreground mb-1"><span>{tx('Shift progress')}</span><span>{f.shift.elapsedPct}%</span></div>
                <Bar value={f.shift.elapsedPct} tone="info" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { l: tx('Crew on shift'), v: f.kpis.onShift, i: Users },
                  { l: tx('Working now'), v: f.kpis.working, i: Activity },
                  { l: tx('Steps done today'), v: f.kpis.doneToday, i: BadgeCheck },
                  { l: tx('Steps running'), v: f.kpis.running, i: Timer },
                  { l: tx('Open andon'), v: f.kpis.openAndon, i: Megaphone, bad: f.kpis.openAndon > 0 },
                  { l: tx('Late orders'), v: f.kpis.lateOrders, i: AlarmClock, bad: f.kpis.lateOrders > 0 },
                ].map((x) => (
                  <div key={x.l} className="rounded-lg border px-2.5 py-2">
                    <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-muted-foreground"><x.i className="w-3 h-3" />{x.l}</div>
                    <div className={cn('text-xl font-bold tabular-nums', x.bad && 'text-rose-600 dark:text-rose-400')}>{x.v}</div>
                  </div>
                ))}
              </div>
              <div>
                <div className="flex justify-between text-[11px] text-muted-foreground mb-1"><span>{tx('Hours earned today against the plan')}</span><span>{fmtNum(f.kpis.earnedH, 1)} / {fmtNum(f.kpis.plannedTodayH, 1)} h</span></div>
                <Bar value={f.kpis.plannedTodayH ? Math.min(100, (f.kpis.earnedH / f.kpis.plannedTodayH) * 100) : 0} tone="good" />
              </div>
            </div>
          ) : <Loading />}
        </Section>
      </div>

      {/* Plan, WIP, quality */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Section icon={CalendarRange} title={tx('Orders at risk')} subtitle={tx('Projected finish from the schedule against the due date')}
          actions={<Link href="/schedule" className="text-xs text-brand-700 dark:text-brand-300 hover:underline inline-flex items-center gap-1">{tx('Schedule')}<ArrowRight className="w-3 h-3 rtl:rotate-180" /></Link>}>
          {atRisk.length ? (
            <ul className="space-y-2.5">
              {atRisk.map((o) => (
                <li key={o.id} className="rounded-lg border px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 min-w-0"><span className="w-1.5 h-5 rounded-full shrink-0" style={{ background: o.color }} /><Mono className="font-semibold truncate">{o.orderNo}</Mono></span>
                    <StatusPill tone={o.late ? 'bad' : (o.slackDays ?? 0) < 2 ? 'warn' : 'good'} label={o.late ? tx('Late') : `${fmtNum(o.slackDays, 1)} ${tx('d slack')}`} />
                  </div>
                  <div className="mt-1.5 flex items-center gap-2"><Bar value={o.progress} tone={o.late ? 'bad' : 'progress'} className="flex-1" /><span className="text-[10px] tabular-nums text-muted-foreground w-8 text-end">{o.progress}%</span></div>
                  <div className="mt-1 text-[11px] text-muted-foreground truncate">{pick({ name: o.customer, nameAr: o.customerAr })}{o.shortage ? ` · ${tx('material short')}` : ''}{o.forecast ? ` · ${tx('not released')}` : ''}</div>
                </li>
              ))}
            </ul>
          ) : <Empty>{tx('No open orders')}</Empty>}
        </Section>

        <Section icon={Boxes} title={tx('WIP by stage')} subtitle={tx('Each panel counted once, at its earliest open stage')}
          actions={<Link href="/wip" className="text-xs text-brand-700 dark:text-brand-300 hover:underline">{tx('WIP board')}</Link>}>
          {d.wipByStage.length ? (
            <Chart height={Math.max(160, d.wipByStage.length * 44)} option={{
              tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
              grid: { left: 8, right: 30, top: 6, bottom: 6, containLabel: true },
              xAxis: { type: 'value', minInterval: 1, splitLine: { show: false }, axisLabel: { show: false } },
              yAxis: { type: 'category', inverse: true, data: d.wipByStage.map((s) => pick(s)), axisTick: { show: false }, axisLabel: { width: 130, overflow: 'truncate' } },
              series: [{ type: 'bar', barWidth: 18, data: d.wipByStage.map((s) => ({ value: s.panels, itemStyle: { color: s.color ?? GOOD, borderRadius: 4 } })), label: { show: true, position: 'right', fontWeight: 600, color: 'inherit' } }],
            } as never} />
          ) : <Empty>{tx('No panels in work')}</Empty>}
        </Section>

        <Section icon={ShieldAlert} title={tx('NCR Pareto, 90 days')} subtitle={tx('By defect code, with the cumulative share')}
          actions={<Link href="/quality" className="text-xs text-brand-700 dark:text-brand-300 hover:underline">{tx('NCRs')}</Link>}>
          {pareto.length ? (
            <Chart height={270} option={{
              tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
              legend: { show: false },
              grid: { left: 34, right: 8, top: 14, bottom: 4, containLabel: true },
              xAxis: { type: 'category', data: pareto.map((x) => pick({ name: x.defect, nameAr: x.defectAr })), axisLabel: { interval: 0, rotate: 32, fontSize: 10, width: 90, overflow: 'truncate' }, axisTick: { show: false } },
              yAxis: [{ type: 'value', minInterval: 1 }, { type: 'value', max: 100, axisLabel: { formatter: '{value}%' }, splitLine: { show: false } }],
              series: [
                { name: tx('NCRs'), type: 'bar', data: pareto.map((x) => x.count), barMaxWidth: 22, itemStyle: { color: BAD, borderRadius: [3, 3, 0, 0] } },
                { name: tx('Cumulative %'), type: 'line', yAxisIndex: 1, data: paretoCum, smooth: true, symbolSize: 5, lineStyle: { color: WARN, width: 2 }, itemStyle: { color: WARN },
                  markLine: { silent: true, symbol: 'none', data: [{ yAxis: 80 }], lineStyle: { type: 'dashed', color: WARN, opacity: 0.45 }, label: { formatter: '80%', fontSize: 10, position: 'insideEndTop' } } },
              ],
            } as never} />
          ) : <Empty>{tx('No NCRs in 90 days')}</Empty>}
        </Section>
      </div>

      {/* Quality, error-proofing, attention */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Section icon={FlaskConical} title={tx('First-pass yield by week')} subtitle={tx('Routine tests, first attempts only')}>
          {d.fpyTrend.length ? (
            <Chart height={240} option={{
              tooltip: { trigger: 'axis' },
              grid: { left: 8, right: 12, top: 28, bottom: 4, containLabel: true },
              xAxis: { type: 'category', data: d.fpyTrend.map((w) => dayLabel(w.week)), axisTick: { show: false } },
              yAxis: [{ type: 'value', min: 0, max: 100, axisLabel: { formatter: '{value}%' } }, { type: 'value', show: false }],
              series: [
                { name: tx('FPY %'), type: 'line', smooth: 0.25, data: d.fpyTrend.map((w) => w.fpy), areaStyle: { opacity: 0.12, color: GOOD }, lineStyle: { color: GOOD, width: 2.5 }, itemStyle: { color: GOOD }, symbolSize: 7,
                  markLine: { silent: true, symbol: 'none', data: [{ yAxis: 95 }], lineStyle: { type: 'dashed', color: GOOD, opacity: 0.5 }, label: { formatter: tx('Target') + ' 95%', fontSize: 10, position: 'insideEndTop' } } },
                { name: tx('Runs'), type: 'bar', yAxisIndex: 1, data: d.fpyTrend.map((w) => w.runs), barWidth: 12, itemStyle: { color: INFO, opacity: 0.3, borderRadius: 3 } },
              ],
            } as never} />
          ) : <Empty>{tx('No test runs yet')}</Empty>}
        </Section>

        <Section icon={ScanLine} title={tx('Error-proofing, 30 days')} subtitle={tx('Wrong parts stopped at the scan and joints torqued right first time')}>
          <GaugeTrio height={180} items={[
            { label: tx('Scan accepted'), value: scanTotal ? (ep.scansAccepted / scanTotal) * 100 : null, target: 95 },
            { label: tx('Torque first time'), value: ep.torqueFirstTimeRight, target: 95 },
          ]} />
          <div className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-lg border px-3 py-2"><div className="text-[11px] text-muted-foreground">{tx('Wrong or unreleased parts blocked')}</div><div className="text-lg font-bold tabular-nums text-rose-600 dark:text-rose-400">{ep.scansRejected}</div></div>
            <div className="rounded-lg border px-3 py-2"><div className="text-[11px] text-muted-foreground">{tx('Out of tolerance, re-torqued')}</div><div className="text-lg font-bold tabular-nums text-amber-600 dark:text-amber-400">{ep.torqueFail}</div></div>
          </div>
        </Section>

        <Section icon={AlarmClock} title={tx('Needs attention')} subtitle={tx('Andon calls, safety alerts and open NCRs')}>
          <div className="grid grid-cols-3 gap-2 mb-3">
            <Link href="/orders" className="rounded-lg border px-2.5 py-2 hover:bg-muted/40"><div className="flex items-center gap-1 text-[10px] uppercase text-muted-foreground"><PauseOctagon className="w-3 h-3" />{tx('Blocked orders')}</div><div className={cn('text-lg font-bold', d.orders.blocked && 'text-rose-600')}>{d.orders.blocked}</div></Link>
            <Link href="/materials" className="rounded-lg border px-2.5 py-2 hover:bg-muted/40"><div className="flex items-center gap-1 text-[10px] uppercase text-muted-foreground"><PackageX className="w-3 h-3" />{tx('Short kit lines')}</div><div className={cn('text-lg font-bold', (k.shortages ?? 0) > 0 && 'text-amber-600')}>{k.shortages ?? 0}</div></Link>
            <Link href="/equipment" className="rounded-lg border px-2.5 py-2 hover:bg-muted/40"><div className="flex items-center gap-1 text-[10px] uppercase text-muted-foreground"><Wrench className="w-3 h-3" />{tx('Calibration due')}</div><div className={cn('text-lg font-bold', (k.calibrationDue ?? 0) > 0 && 'text-amber-600')}>{k.calibrationDue ?? 0}</div></Link>
          </div>
          {attention.length ? (
            <ul className="divide-y -my-1 max-h-[220px] overflow-auto">
              {attention.map((a) => (
                <li key={a.key}>
                  <Link href={a.href} className="flex items-start gap-2.5 py-2 hover:bg-muted/40 -mx-2 px-2 rounded">
                    <span className={cn('mt-0.5 w-7 h-7 rounded-md flex items-center justify-center shrink-0', a.tone === 'bad' ? 'bg-rose-500/12 text-rose-600' : 'bg-amber-500/12 text-amber-600')}><a.icon className="w-3.5 h-3.5" /></span>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">{a.title}</div>
                      <div className="text-xs text-muted-foreground truncate">{a.sub}</div>
                    </div>
                    <span className="text-[11px] text-muted-foreground shrink-0">{fmtAgo(a.at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <Empty>{tx('Nothing open')}</Empty>}
        </Section>
      </div>

      <Section title={tx('ERP integration')} actions={<Link href="/integration" className="text-xs text-brand-700 dark:text-brand-300 hover:underline">{tx('Monitor')}</Link>}>
        <div className="flex flex-wrap gap-2">
          {d.integration.length ? d.integration.map((i) => <StatusPill key={i.status} status={i.status} label={`${tx(humanize(i.status))} · ${i.count}`} />) : <span className="text-sm text-muted-foreground">{tx('No messages yet')}</span>}
          <span className="text-xs text-muted-foreground ms-auto">{tx('First-pass yield')} {fmtPct(k.fpy)} · {tx('Copper pieces made')} {fmtNum(p?.copper)}</span>
        </div>
      </Section>
    </Page>
  );
}
