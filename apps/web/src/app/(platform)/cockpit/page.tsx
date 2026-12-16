'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Gauge, LayoutGrid, Activity, Truck, ShieldAlert, PauseOctagon, HardHat, Megaphone, FileKey2, PackageX, Wrench, ScanLine, ArrowRight,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useFactoryStore } from '@/store/factory-store';
import { fmtAgo, fmtPct, humanize, useTx } from '@/lib/swg';
import { Chart } from '@/components/swg/chart';
import { Bar, Empty, Kpi, Loading, Mono, Page, PageHeader, Section, StatusPill } from '@/components/swg/ui';

interface Cockpit {
  kpis: Record<string, number | null>;
  orders: { planned: number; blocked: number; active: number; completed: number };
  panelsByStatus: Array<{ status: string; count: number }>;
  wipByStage: Array<{ code: string; name: string; nameAr: string | null; color: string | null; panels: number }>;
  errorProofing: { scansAccepted: number; scansRejected: number; torquePass: number; torqueFail: number; torqueFirstTimeRight: number | null };
  labourToday: Array<{ type: string; hours: number }>;
  integration: Array<{ status: string; count: number }>;
  ncrBySeverity: Array<{ severity: string; count: number }>;
  ncrPareto: Array<{ defect: string; defectAr?: string | null; count: number }>;
  recentNcrs: Array<{ id: string; ncrNo: string; title: string; status: string; severity: string; createdAt: string; panel?: { serialNo: string } | null }>;
  andon: Array<{ id: string; status: string; note?: string; createdAt: string; station: { code: string }; reasonCode: { name: string; nameAr?: string } }>;
  safetyAlerts: Array<{ id: string; alertNo: string; type: string; severity: string; status: string; createdAt: string; area?: { name: string; nameAr?: string }; camera?: { code: string } }>;
  fpyTrend: Array<{ week: string; fpy: number; runs: number }>;
}

export default function CockpitPage() {
  const { tx, pick } = useTx();
  const factory = useFactoryStore((s) => s.selectedFactory);
  const { data, isLoading } = useQuery({ queryKey: ['cockpit'], queryFn: () => api.get<Cockpit>('/cockpit'), refetchInterval: 30_000 });

  if (isLoading || !data) return <Page><Loading /></Page>;
  const k = data.kpis;
  const ep = data.errorProofing;
  const scanTotal = ep.scansAccepted + ep.scansRejected;

  return (
    <Page>
      <PageHeader
        icon={Gauge}
        eyebrow={factory ? `${factory.code} · ${pick(factory as unknown as Record<string, unknown>)}` : undefined}
        title={tx('Plant cockpit')}
        subtitle={tx('What the plant is doing now, refreshed every 30 seconds')}
        actions={<Link href="/wip" className="text-sm text-brand-700 dark:text-brand-300 hover:underline inline-flex items-center gap-1">{tx('WIP board')}<ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" /></Link>}
      />

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <Kpi label={tx('Panels in work')} value={k.wipPanels ?? 0} icon={LayoutGrid} tone="progress" href="/wip" hint={`${data.orders.active} ${tx('active orders')}`} />
        <Kpi label={tx('First-pass yield 30d')} value={fmtPct(k.fpy)} icon={Activity} tone={k.fpy == null ? 'muted' : (k.fpy ?? 0) >= 90 ? 'good' : 'warn'} hint={tx('Routine tests passed at attempt 1')} href="/test" />
        <Kpi label={tx('On-time delivery 90d')} value={fmtPct(k.otd)} icon={Truck} tone={k.otd == null ? 'muted' : (k.otd ?? 0) >= 90 ? 'good' : 'warn'} hint={`${k.shippedPanels30d ?? 0} ${tx('panels shipped in 30 days')}`} href="/dispatch" />
        <Kpi label={tx('Open NCRs')} value={k.openNcrs ?? 0} icon={ShieldAlert} tone={(k.openNcrs ?? 0) ? 'bad' : 'good'} href="/quality" hint={`${k.activeHolds ?? 0} ${tx('active holds')}`} />
        <Kpi label={tx('Safety alerts')} value={k.safetyAlerts ?? 0} icon={HardHat} tone={(k.safetyAlerts ?? 0) ? 'bad' : 'good'} href="/safety" hint={`${k.activePermits ?? 0} ${tx('active permits')}`} />
        <Kpi label={tx('Release gate')} value={data.orders.blocked} icon={PauseOctagon} tone={data.orders.blocked ? 'bad' : 'good'} href="/orders" hint={`${data.orders.planned} ${tx('planned')} · ${tx('blocked orders')}`} />
        <Kpi label={tx('Andon calls')} value={k.openAndon ?? 0} icon={Megaphone} tone={(k.openAndon ?? 0) ? 'warn' : 'good'} href="/station" hint={tx('Open at stations')} />
        <Kpi label={tx('Material shortages')} value={k.shortages ?? 0} icon={PackageX} tone={(k.shortages ?? 0) ? 'warn' : 'good'} href="/materials" hint={tx('Kit lines short')} />
        <Kpi label={tx('Calibration due 14d')} value={k.calibrationDue ?? 0} icon={Wrench} tone={(k.calibrationDue ?? 0) ? 'warn' : 'good'} href="/data/tools" hint={tx('Tools and instruments')} />
        <Kpi label={tx('Scan-to-verify 30d')} value={scanTotal ? `${Math.round((ep.scansAccepted / scanTotal) * 100)}%` : '—'} icon={ScanLine} tone="info" hint={`${ep.scansRejected} ${tx('wrong parts blocked')}`} href="/trace" />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Section title={tx('WIP by stage')} subtitle={tx('Each panel counted once, at its earliest open stage')} className="xl:col-span-2">
          {data.wipByStage.length ? (
            <div className="space-y-2.5">
              {data.wipByStage.map((s) => {
                const max = Math.max(...data.wipByStage.map((x) => x.panels));
                return (
                  <div key={s.code} className="grid grid-cols-[150px_1fr_40px] items-center gap-3">
                    <span className="text-sm truncate">{pick(s)}</span>
                    <div className="h-6 rounded-md bg-muted overflow-hidden">
                      <div className="h-full rounded-md" style={{ width: `${(s.panels / max) * 100}%`, background: s.color ?? '#1f8a5c' }} />
                    </div>
                    <span className="font-mono text-sm text-end">{s.panels}</span>
                  </div>
                );
              })}
            </div>
          ) : <Empty>{tx('No panels in work')}</Empty>}
        </Section>

        <Section title={tx('Error-proofing, 30 days')}>
          <div className="space-y-4">
            <div>
              <div className="flex justify-between text-sm"><span>{tx('Scans accepted')}</span><Mono>{ep.scansAccepted}</Mono></div>
              <div className="flex justify-between text-sm text-rose-600"><span>{tx('Wrong or unreleased parts blocked')}</span><Mono>{ep.scansRejected}</Mono></div>
              <Bar value={scanTotal ? (ep.scansAccepted / scanTotal) * 100 : 0} tone="good" className="mt-2" />
            </div>
            <div>
              <div className="flex justify-between text-sm"><span>{tx('Torque in tolerance')}</span><Mono>{ep.torquePass}</Mono></div>
              <div className="flex justify-between text-sm text-rose-600"><span>{tx('Out of tolerance, re-torqued')}</span><Mono>{ep.torqueFail}</Mono></div>
              <Bar value={ep.torqueFirstTimeRight ?? 0} tone="good" className="mt-2" />
              <div className="text-xs text-muted-foreground mt-1">{tx('First-time right')} {fmtPct(ep.torqueFirstTimeRight)}</div>
            </div>
            <div className="pt-2 border-t">
              <div className="text-xs font-medium text-muted-foreground mb-1.5">{tx('Labour today (hours)')}</div>
              <div className="flex flex-wrap gap-2">
                {data.labourToday.length ? data.labourToday.map((l) => <StatusPill key={l.type} tone={l.type === 'DIRECT' ? 'good' : l.type === 'WAITING' ? 'warn' : 'info'} label={`${tx(humanize(l.type))} ${l.hours}`} />) : <span className="text-sm text-muted-foreground">—</span>}
              </div>
            </div>
          </div>
        </Section>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Section title={tx('First-pass yield by week')} subtitle={tx('Routine tests, first attempts only')}>
          {data.fpyTrend.length ? (
            <Chart height={230} option={{
              xAxis: { type: 'category', data: data.fpyTrend.map((w) => w.week.slice(5)) },
              yAxis: [{ type: 'value', min: 0, max: 100, axisLabel: { formatter: '{value}%' } }, { type: 'value', show: false }],
              series: [
                { name: tx('FPY %'), type: 'line', smooth: true, data: data.fpyTrend.map((w) => w.fpy), areaStyle: { opacity: 0.08 }, symbolSize: 7 },
                { name: tx('Runs'), type: 'bar', yAxisIndex: 1, data: data.fpyTrend.map((w) => w.runs), barWidth: 14, itemStyle: { opacity: 0.35, borderRadius: 3 } },
              ],
            }} />
          ) : <Empty>{tx('No test runs yet')}</Empty>}
        </Section>
        <Section title={tx('NCR Pareto, 90 days')} subtitle={tx('By defect code')}>
          {data.ncrPareto.length ? (
            <Chart height={230} option={{
              tooltip: { trigger: 'axis' },
              xAxis: { type: 'value' },
              yAxis: { type: 'category', inverse: true, data: data.ncrPareto.map((p) => pick({ name: p.defect, nameAr: p.defectAr })), axisLabel: { width: 160, overflow: 'truncate' } },
              series: [{ type: 'bar', data: data.ncrPareto.map((p) => p.count), barWidth: 14, itemStyle: { borderRadius: 3, color: '#e34948' } }],
            }} />
          ) : <Empty>{tx('No NCRs in 90 days')}</Empty>}
        </Section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Section title={tx('Andon calls')} icon={Megaphone}>
          {data.andon.length ? (
            <ul className="divide-y -my-2">
              {data.andon.map((a) => (
                <li key={a.id} className="py-2 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-medium"><Mono>{a.station.code}</Mono> · {pick(a.reasonCode)}</div>
                    {a.note && <div className="text-xs text-muted-foreground truncate">{a.note}</div>}
                  </div>
                  <div className="text-end shrink-0"><StatusPill status={a.status} /><div className="text-[11px] text-muted-foreground mt-0.5">{fmtAgo(a.createdAt)}</div></div>
                </li>
              ))}
            </ul>
          ) : <Empty>{tx('No open calls')}</Empty>}
        </Section>
        <Section title={tx('Safety alerts')} icon={HardHat} actions={<Link href="/safety" className="text-xs text-brand-700 dark:text-brand-300 hover:underline">{tx('Open')}</Link>}>
          {data.safetyAlerts.length ? (
            <ul className="divide-y -my-2">
              {data.safetyAlerts.map((a) => (
                <li key={a.id} className="py-2 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-medium"><Mono>{a.alertNo}</Mono> · {tx(humanize(a.type))}</div>
                    <div className="text-xs text-muted-foreground truncate">{a.area ? pick(a.area) : ''} {a.camera ? `· ${a.camera.code}` : ''}</div>
                  </div>
                  <div className="text-end shrink-0"><StatusPill status={a.severity} /><div className="text-[11px] text-muted-foreground mt-0.5">{fmtAgo(a.createdAt)}</div></div>
                </li>
              ))}
            </ul>
          ) : <Empty>{tx('No open alerts')}</Empty>}
        </Section>
        <Section title={tx('Latest NCRs')} icon={ShieldAlert} actions={<Link href="/quality" className="text-xs text-brand-700 dark:text-brand-300 hover:underline">{tx('Open')}</Link>}>
          <ul className="divide-y -my-2">
            {data.recentNcrs.map((n) => (
              <li key={n.id}>
                <Link href={`/quality/ncr/${n.id}`} className="py-2 flex items-start justify-between gap-2 hover:bg-muted/40 -mx-2 px-2 rounded">
                  <div className="min-w-0">
                    <div className="text-sm font-medium"><Mono>{n.ncrNo}</Mono>{n.panel ? <> · <Mono>{n.panel.serialNo}</Mono></> : null}</div>
                    <div className="text-xs text-muted-foreground truncate">{n.title}</div>
                  </div>
                  <StatusPill status={n.status} />
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      </div>

      <Section title={tx('Oracle integration')} actions={<Link href="/integration" className="text-xs text-brand-700 dark:text-brand-300 hover:underline">{tx('Monitor')}</Link>}>
        <div className="flex flex-wrap gap-2">
          {data.integration.length ? data.integration.map((i) => <StatusPill key={i.status} status={i.status} label={`${tx(humanize(i.status))} · ${i.count}`} />) : <span className="text-sm text-muted-foreground">{tx('No messages yet')}</span>}
        </div>
      </Section>
    </Page>
  );
}
