'use client';

/**
 * The four dashboards the client asked for (SOR §15): executive, shop floor,
 * supervisor and quality. Each one answers its audience's question in one screen
 * and refreshes every minute.
 */
import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Activity, AlertTriangle, BarChart3, Briefcase, HardHat, ShieldCheck, Users } from 'lucide-react';

import { api } from '@/services/api.client';
import { fmtAgo, fmtDate, fmtNum, useTx } from '@/lib/swg';
import { Chart, PALETTE } from '@/components/swg/chart';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Bar, DataTable, Empty, Kpi, Loading, Mono, Page, PageHeader, Section, StatusPill } from '@/components/swg/ui';

type Any = Record<string, any>;
const KINDS = [
  { key: 'executive', label: 'Executive', icon: Briefcase },
  { key: 'shopfloor', label: 'Shop floor', icon: HardHat },
  { key: 'supervisor', label: 'Supervisor', icon: Users },
  { key: 'quality', label: 'Quality', icon: ShieldCheck },
];
const human = (s?: string | null) => (s ?? '').replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

function KpiStrip({ kpis }: { kpis?: Any[] }) {
  const { tx, pick } = useTx();
  if (!kpis?.length) return null;
  return (
    <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
      {kpis.map((k) => (
        <Kpi key={k.code} label={pick(k)} value={k.value == null ? '—' : fmtNum(k.value, 1)} unit={k.unit}
          hint={`${tx('Target')} ${k.target ?? '—'}`} tone={k.status === 'ON_TARGET' ? 'good' : k.status === 'OFF_TARGET' ? 'bad' : 'muted'} href="/kpis" />
      ))}
    </div>
  );
}

function Dashboards() {
  const { tx, pick } = useTx();
  const router = useRouter();
  const sp = useSearchParams();
  const kind = sp.get('kind') ?? 'executive';
  const q = useQuery({ queryKey: ['dashboard', kind], queryFn: () => api.get<Any>(`/analytics/dashboards/${kind}`), refetchInterval: 60_000 });
  const d = q.data;

  return (
    <Page>
      <PageHeader icon={BarChart3} eyebrow={tx('Performance')} title={tx('Dashboards')} subtitle={tx('Executive, shop floor, supervisor and quality views, refreshed every minute')} />
      <Tabs value={kind} onValueChange={(v) => router.replace(`/dashboards?kind=${v}`)}>
        <TabsList>{KINDS.map((k) => <TabsTrigger key={k.key} value={k.key}><k.icon className="w-4 h-4 me-1.5" />{tx(k.label)}</TabsTrigger>)}</TabsList>
      </Tabs>

      {q.isLoading || !d ? <Loading /> : kind === 'executive' ? (
        <>
          <div className="grid gap-3 grid-cols-2 md:grid-cols-5">
            {(d.tiles ?? []).map((t: Any) => <Kpi key={t.key} label={tx(t.label)} value={t.value} hint={t.sub ? tx(t.sub, t.subVars) : undefined} tone={t.tone ?? 'neutral'} />)}
          </div>
          <KpiStrip kpis={d.kpis} />
          <Section title={tx('Delayed orders')} icon={AlertTriangle}>
            <DataTable rows={d.lists?.delayed} empty={tx('No order is past its planned end')} columns={[
              { key: 'orderNo', header: tx('Order'), cell: (r) => <Mono>{r.orderNo}</Mono> },
              { key: 'jobNo', header: tx('Job'), cell: (r) => <Mono>{r.jobNo ?? '—'}</Mono> },
              { key: 'plannedEnd', header: tx('Planned end'), cell: (r) => fmtDate(r.plannedEnd) },
              { key: 'late', header: tx('Late by'), cell: (r) => fmtAgo(r.plannedEnd) },
              { key: 'status', header: tx('Status'), cell: (r) => <StatusPill status={r.status} /> },
            ]} />
          </Section>
        </>
      ) : kind === 'shopfloor' ? (
        <>
          <div className="grid gap-3 grid-cols-2 md:grid-cols-5">
            <Kpi label={tx('Working now')} value={(d.current ?? []).length} tone="progress" icon={Activity} />
            <Kpi label={tx('Waiting / to approve')} value={(d.waiting ?? []).length} tone="warn" />
            <Kpi label={tx('Open shortages')} value={(d.shortages ?? []).length} tone={(d.shortages ?? []).length ? 'bad' : 'good'} />
            <Kpi label={tx('Machines down')} value={(d.downtime ?? []).filter((x: Any) => !x.endAt).length} tone={(d.downtime ?? []).some((x: Any) => !x.endAt) ? 'bad' : 'good'} />
            <Kpi label={tx('Operators at work')} value={(d.operators ?? []).filter((o: Any) => o.state === 'WORKING').length}
              hint={tx('{{p}} present, {{a}} absent', { p: (d.operators ?? []).filter((o: Any) => o.state === 'PRESENT').length, a: (d.operators ?? []).filter((o: Any) => o.state === 'ABSENT').length })} />
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            <Section title={tx('Work in progress now')}>
              <DataTable dense rows={d.current} empty={tx('Nothing running')} columns={[
                { key: 'panel', header: tx('Unit'), cell: (r) => <span><Mono>{r.panel?.serialNo}</Mono> <span className="text-xs text-muted-foreground">{r.panel?.tag}</span></span> },
                { key: 'op', header: tx('Operation'), cell: (r) => <span className="text-xs"><Mono>{r.opNo}</Mono> {pick(r)}</span> },
                { key: 'by', header: tx('By'), cell: (r) => r.performedBy?.name ?? '—' },
                { key: 'since', header: tx('Since'), cell: (r) => fmtAgo(r.startedAt) },
              ]} />
            </Section>
            <Section title={tx('Ready, blocked or waiting for approval')}>
              <DataTable dense rows={d.waiting} empty={tx('Nothing waiting')} columns={[
                { key: 'panel', header: tx('Unit'), cell: (r) => <Mono>{r.panel?.serialNo}</Mono> },
                { key: 'op', header: tx('Operation'), cell: (r) => <span className="text-xs"><Mono>{r.opNo}</Mono> {pick(r)}</span> },
                { key: 'status', header: tx('Status'), cell: (r) => <StatusPill status={r.status === 'COMPLETED' ? 'PENDING' : r.status} label={r.status === 'COMPLETED' ? tx('Awaiting approval') : undefined} /> },
              ]} />
            </Section>
            <Section title={tx('Material shortages')}>
              <DataTable dense rows={d.shortages} empty={tx('No shortage')} columns={[
                { key: 'item', header: tx('Item'), cell: (r) => <Mono>{r.item?.itemNo}</Mono> },
                { key: 'for', header: tx('For'), cell: (r) => <Mono>{r.productionOrder?.orderNo ?? r.copperWorkOrder?.cwoNo ?? '—'}</Mono> },
                { key: 'shortQty', header: tx('Short'), align: 'end', cell: (r) => fmtNum(r.shortQty) },
                { key: 'eta', header: tx('ETA'), cell: (r) => fmtDate(r.eta) },
                { key: 'status', header: tx('Status'), cell: (r) => <StatusPill status={r.status} /> },
              ]} />
            </Section>
            <Section title={tx('Machine downtime today')}>
              <DataTable dense rows={d.downtime} empty={tx('No downtime today')} columns={[
                { key: 'machine', header: tx('Machine'), cell: (r) => <span><Mono>{r.machine?.code}</Mono> <span className="text-xs text-muted-foreground">{r.machine?.name}</span></span> },
                { key: 'kind', header: tx('Kind'), cell: (r) => <StatusPill status={r.kind} /> },
                { key: 'startAt', header: tx('Since'), cell: (r) => fmtDate(r.startAt, true) },
                { key: 'endAt', header: tx('Status'), cell: (r) => (r.endAt ? <StatusPill status="RUNNING" label={tx('Back in service')} /> : <StatusPill status="DOWN" />) },
              ]} />
            </Section>
          </div>
          <Section title={tx('Operator status')} subtitle={tx('Who is working, on which unit, and who is present or absent today')}>
            <DataTable dense rows={d.operators} empty={tx('No production crew defined')} pageSize={12} columns={[
              { key: 'name', header: tx('Operator'), cell: (r) => <span>{pick(r)} <span className="text-xs text-muted-foreground"><Mono>{r.employeeNo}</Mono></span></span> },
              { key: 'department', header: tx('Department'), cell: (r) => tx(human(r.department)) },
              { key: 'state', header: tx('Status'), cell: (r) => <StatusPill status={r.state} tone={r.state === 'WORKING' ? 'progress' : r.state === 'PRESENT' ? 'good' : r.state === 'ABSENT' ? 'bad' : 'muted'} /> },
              { key: 'unit', header: tx('Assignment'), cell: (r) => (r.unit ? <span className="text-xs"><Mono>{r.unit}</Mono> {r.operation}</span> : '—') },
              { key: 'since', header: tx('Since'), cell: (r) => (r.since ? fmtAgo(r.since) : '—') },
            ]} />
          </Section>
          <Section title={tx('Units by status')}>
            <div className="flex flex-wrap gap-2">{(d.wip ?? []).map((w: Any) => <div key={w.status} className="rounded-lg border px-3 py-2 flex items-center gap-2"><StatusPill status={w.status} /><b className="font-mono">{w.count}</b></div>)}</div>
          </Section>
        </>
      ) : kind === 'supervisor' ? (
        <>
          <KpiStrip kpis={d.kpis} />
          <div className="grid gap-4 xl:grid-cols-2">
            <Section title={tx('Bottlenecks by stage')}>
              {!d.bottlenecks?.length ? <Empty>{tx('No queue')}</Empty> : (
                <Chart height={240} option={{
                  tooltip: { trigger: 'axis' }, legend: { bottom: 0 }, grid: { left: 8, right: 8, top: 8, bottom: 30, containLabel: true },
                  xAxis: { type: 'category', data: d.bottlenecks.map((b: Any) => b.code) }, yAxis: { type: 'value', minInterval: 1 },
                  series: [
                    { name: tx('Ready'), type: 'bar', stack: 'q', data: d.bottlenecks.map((b: Any) => b.ready), itemStyle: { color: PALETTE[2] } },
                    { name: tx('Running'), type: 'bar', stack: 'q', data: d.bottlenecks.map((b: Any) => b.running), itemStyle: { color: PALETTE[0] } },
                    { name: tx('Waiting'), type: 'bar', stack: 'q', data: d.bottlenecks.map((b: Any) => b.waiting), itemStyle: { color: PALETTE[7] } },
                  ],
                }} />
              )}
            </Section>
            <Section title={tx('Work center utilization (7 days)')} subtitle={tx('Hours booked against hours open: stations x net shift x working days')}>
              <DataTable dense rows={d.workCenters} empty={tx('No work centers')} pageSize={false} columns={[
                { key: 'code', header: tx('Work center'), cell: (r) => <span><Mono>{r.code}</Mono> <span className="text-xs text-muted-foreground">{pick(r)}</span></span> },
                { key: 'stations', header: tx('Stations'), align: 'end' },
                { key: 'bookedHours', header: tx('Booked h'), align: 'end', cell: (r) => fmtNum(r.bookedHours, 1) },
                { key: 'availableHours', header: tx('Open h'), align: 'end', cell: (r) => fmtNum(r.availableHours, 1) },
                { key: 'utilization', header: tx('Utilization'), cell: (r) => (r.utilization == null ? '—' : (
                  <div className="flex items-center gap-2 min-w-[120px]"><Bar className="flex-1" value={r.utilization} tone={r.utilization > 100 ? 'bad' : r.utilization >= 60 ? 'good' : 'warn'} /><span className="font-mono text-xs tabular-nums">{fmtNum(r.utilization, 1)}%</span></div>
                )) },
                { key: 'runningNow', header: tx('Running now'), align: 'end' },
                { key: 'units', header: tx('Units here'), align: 'end' },
              ]} />
            </Section>
            <Section title={tx('Operator performance (30 days)')}>
              <DataTable dense rows={d.performance} columns={[
                { key: 'name', header: tx('Operator') },
                { key: 'department', header: tx('Department'), cell: (r) => tx(human(r.department)) },
                { key: 'operations', header: tx('Ops'), align: 'end' },
                { key: 'hours', header: tx('Hours'), align: 'end', cell: (r) => fmtNum(r.hours, 1) },
                { key: 'efficiency', header: tx('Efficiency'), align: 'end', cell: (r) => <span className={r.efficiency >= 95 ? 'text-emerald-700' : r.efficiency < 80 ? 'text-rose-600' : ''}>{fmtNum(r.efficiency, 1)}%</span> },
              ]} />
            </Section>
            <Section title={tx('Stages waiting for approval')}>
              <DataTable dense rows={d.pending} empty={tx('Nothing waiting for approval')} rowHref={() => '/approvals'} columns={[
                { key: 'panel', header: tx('Unit'), cell: (r) => <Mono>{r.panel?.serialNo}</Mono> },
                { key: 'op', header: tx('Operation'), cell: (r) => <span className="text-xs"><Mono>{r.opNo}</Mono> {pick(r)}</span> },
                { key: 'by', header: tx('Done by'), cell: (r) => r.performedBy?.name ?? '—' },
              ]} />
            </Section>
            <Section title={tx('Overrunning operations')}>
              <DataTable dense rows={d.delayed} empty={tx('No operation is over 150% of its standard time')} columns={[
                { key: 'panel', header: tx('Unit'), cell: (r) => <Mono>{r.panel}</Mono> },
                { key: 'op', header: tx('Operation') },
                { key: 'overMin', header: tx('Over by'), align: 'end', cell: (r) => `${fmtNum(r.overMin)} ${tx('min')}` },
              ]} />
            </Section>
            <Section title={tx('Open rework')}>
              <DataTable dense rows={d.rework} empty={tx('No open rework')} columns={[
                { key: 'reworkNo', header: tx('Rework'), cell: (r) => <Mono>{r.reworkNo}</Mono> },
                { key: 'panel', header: tx('Unit'), cell: (r) => <Mono>{r.panel?.serialNo}</Mono> },
                { key: 'instruction', header: tx('Instruction'), cell: (r) => <span className="text-xs">{r.instruction}</span> },
                { key: 'status', header: tx('Status'), cell: (r) => <StatusPill status={r.status} /> },
              ]} />
            </Section>
            <Section title={tx('Inspections pending')}>
              <DataTable dense rows={d.inspections} empty={tx('No inspection pending')} rowHref={() => '/iqi'} columns={[
                { key: 'inspectionNo', header: tx('Inspection'), cell: (r) => <Mono>{r.inspectionNo}</Mono> },
                { key: 'panel', header: tx('Unit'), cell: (r) => <Mono>{r.panel?.serialNo ?? '—'}</Mono> },
                { key: 'result', header: tx('Result'), cell: (r) => <StatusPill status={r.result} /> },
              ]} />
            </Section>
          </div>
        </>
      ) : (
        <>
          <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
            <Kpi label={tx('CTQ compliance (30 days)')} value={d.ctqCompliance == null ? '—' : fmtNum(d.ctqCompliance, 1)} unit="%" tone={(d.ctqCompliance ?? 0) >= 98 ? 'good' : 'warn'} />
            <Kpi label={tx('Open NCRs')} value={(d.ncrs ?? []).filter((n: Any) => n.status !== 'CLOSED').reduce((a: number, n: Any) => a + n.count, 0)} tone="warn" href="/quality" />
            <Kpi label={tx('Closed NCRs')} value={(d.ncrs ?? []).filter((n: Any) => n.status === 'CLOSED').reduce((a: number, n: Any) => a + n.count, 0)} tone="good" />
            <Kpi label={tx('Inspection failures (30 days)')} value={(d.defects ?? []).reduce((a: number, x: Any) => a + x.count, 0)} tone="bad" />
          </div>
          <KpiStrip kpis={d.kpis} />
          <div className="grid gap-4 xl:grid-cols-2">
            <Section title={tx('NCRs by status')}>
              {!d.ncrs?.length ? <Empty>{tx('No NCR')}</Empty> : (
                <Chart height={220} option={{ tooltip: { trigger: 'item' }, series: [{ type: 'pie', radius: ['45%', '70%'], data: d.ncrs.map((n: Any, i: number) => ({ name: tx(human(n.status)), value: n.count, itemStyle: { color: PALETTE[i % PALETTE.length] } })) }] }} />
              )}
            </Section>
            <Section title={tx('Failed inspection items (30 days)')}>
              {!d.defects?.length ? <Empty>{tx('No failed inspection item')}</Empty> : (
                <Chart height={220} option={{ tooltip: { trigger: 'axis' }, grid: { left: 8, right: 16, top: 8, bottom: 8, containLabel: true }, xAxis: { type: 'value', minInterval: 1 }, yAxis: { type: 'category', inverse: true, data: d.defects.map((x: Any) => x.item) }, series: [{ type: 'bar', data: d.defects.map((x: Any) => x.count), itemStyle: { color: PALETTE[3] } }] }} />
              )}
            </Section>
          </div>
        </>
      )}
    </Page>
  );
}

export default function DashboardsPage() {
  return <Suspense fallback={<Loading />}><Dashboards /></Suspense>;
}
