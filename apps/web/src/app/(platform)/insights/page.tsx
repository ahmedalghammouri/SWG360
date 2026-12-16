'use client';

/**
 * Phase 2 insights (UC-093..UC-099): risk of delay per order, material shortage
 * risk against the date the material is needed, quality hot spots, torque joints
 * that drift low, machine breakdown risk, a suggested work sequence and the
 * main time losses. Each score shows the numbers it is built from.
 */
import { useQuery } from '@tanstack/react-query';
import { Brain, CalendarClock, Clock, Cog, PackageX, ShieldAlert, Wrench } from 'lucide-react';

import { api } from '@/services/api.client';
import { fmtDate, fmtNum, useTx } from '@/lib/swg';
import { Chart, PALETTE } from '@/components/swg/chart';
import { DataTable, Loading, Mono, Page, PageHeader, Section, StatusPill } from '@/components/swg/ui';

type Any = Record<string, any>;
const human = (s?: string | null) => (s ?? '').replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

export default function InsightsPage() {
  const { tx, lang } = useTx();
  const q = useQuery({ queryKey: ['insights'], queryFn: () => api.get<Any>('/analytics/insights'), refetchInterval: 120_000 });
  if (q.isLoading) return <Page><Loading /></Page>;
  const d = q.data ?? {};
  const level = (l: string) => <StatusPill status={l} label={tx(l === 'HIGH' ? 'High' : l === 'MEDIUM' ? 'Medium' : 'Low')} />;

  return (
    <Page>
      <PageHeader icon={Brain} eyebrow={tx('Performance')} title={tx('Insights')}
        subtitle={`${tx('Risk scores and suggestions from the shop-floor data (Phase 2, UC-093..UC-099)')} · ${fmtDate(d.generatedAt, true)}`} />

      <div className="grid gap-4 xl:grid-cols-2">
        <Section title={tx('Delay risk by work order')} icon={CalendarClock} subtitle={tx('Remaining standard hours against working days left, plus open shortages')}>
          <DataTable dense rows={d.delay} empty={tx('No open order')} columns={[
            { key: 'orderNo', header: tx('Order'), cell: (r) => <Mono>{r.orderNo}</Mono> },
            { key: 'plannedEnd', header: tx('Planned end'), cell: (r) => fmtDate(r.plannedEnd) },
            { key: 'rem', header: tx('Remaining'), align: 'end', cell: (r) => `${fmtNum(r.remainingStdHours, 1)} ${tx('h')}` },
            { key: 'days', header: tx('Days needed / left'), align: 'end', cell: (r) => `${fmtNum(r.daysNeeded, 1)} / ${fmtNum(r.daysLeft, 1)}` },
            { key: 'shortages', header: tx('Shortages'), align: 'end' },
            { key: 'score', header: tx('Score'), align: 'end', cell: (r) => <Mono>{r.score}</Mono> },
            { key: 'level', header: tx('Risk'), cell: (r) => level(r.level) },
          ]} />
        </Section>

        <Section title={tx('Material shortage risk')} icon={PackageX} subtitle={tx('Replenishment ETA against the date the material is needed')}>
          <DataTable dense rows={d.shortageRisk} empty={tx('No open shortage')} columns={[
            { key: 'order', header: tx('Order'), cell: (r) => <Mono>{r.order}</Mono> },
            { key: 'item', header: tx('Item'), cell: (r) => <span><Mono>{r.item}</Mono> <span className="text-xs text-muted-foreground">{r.description}</span></span> },
            { key: 'short', header: tx('Short'), align: 'end' },
            { key: 'eta', header: tx('ETA'), cell: (r) => fmtDate(r.eta) },
            { key: 'neededBy', header: tx('Needed by'), cell: (r) => fmtDate(r.neededBy) },
            { key: 'daysLate', header: tx('Days late'), align: 'end', cell: (r) => <span className={r.daysLate > 0 ? 'text-rose-600 font-medium' : ''}>{fmtNum(r.daysLate, 1)}</span> },
            { key: 'level', header: tx('Risk'), cell: (r) => level(r.level) },
          ]} />
        </Section>

        <Section title={tx('Quality hot spots')} icon={ShieldAlert} subtitle={tx('Where checks fail most often (last 60 days)')}>
          {!d.quality?.length ? <p className="text-sm text-muted-foreground">{tx('No repeated failure')}</p> : (
            <Chart height={Math.max(160, d.quality.length * 34)} option={{
              tooltip: { trigger: 'axis', formatter: (p: any) => { const r = d.quality[p[0].dataIndex]; return `${r.area}<br/>${r.failures} / ${r.of} (${r.rate}%)`; } },
              grid: { left: 8, right: 24, top: 8, bottom: 8, containLabel: true },
              xAxis: { type: 'value', axisLabel: { formatter: '{value}%' } }, yAxis: { type: 'category', inverse: true, data: d.quality.map((x: Any) => x.area), axisLabel: { width: 180, overflow: 'truncate' } },
              series: [{ type: 'bar', data: d.quality.map((x: Any) => x.rate), itemStyle: { color: PALETTE[3] } }],
            }} />
          )}
        </Section>

        <Section title={tx('Torque joints drifting low')} icon={Wrench} subtitle={tx('Joints whose first reading is often below the minimum: check the method or the wrench')}>
          <DataTable dense rows={d.torqueRisk?.joints} empty={tx('No torque drift')} columns={[
            { key: 'joint', header: tx('Joint'), cell: (r) => <Mono>{r.joint}</Mono> },
            { key: 'step', header: tx('Step'), cell: (r) => <Mono>{r.step}</Mono> },
            { key: 'n', header: tx('Readings'), align: 'end' },
            { key: 'fail', header: tx('Low'), align: 'end' },
            { key: 'failRate', header: tx('Low rate'), align: 'end', cell: (r) => `${fmtNum(r.failRate, 1)}%` },
            { key: 'meanDeviationPct', header: tx('Mean deviation'), align: 'end', cell: (r) => `${fmtNum(r.meanDeviationPct, 1)}%` },
          ]} />
          {!!d.torqueRisk?.tools?.length && <p className="mt-2 text-xs text-muted-foreground">{tx('Wrenches involved')}: {d.torqueRisk.tools.map((t: Any) => t.assetNo ?? t.tool).join(', ')}</p>}
        </Section>

        <Section title={tx('Machine breakdown risk')} icon={Cog} subtitle={tx('Breakdowns in 60 days, mean time between failures and days to the next PM')}>
          <DataTable dense rows={d.maintenance} columns={[
            { key: 'machine', header: tx('Machine'), cell: (r) => (lang === 'ar' ? r.machineAr : r.machine) },
            { key: 'status', header: tx('Status'), cell: (r) => <StatusPill status={r.status} /> },
            { key: 'breakdowns60d', header: tx('Breakdowns'), align: 'end' },
            { key: 'mtbfHours', header: tx('MTBF'), align: 'end', cell: (r) => (r.mtbfHours == null ? '—' : `${fmtNum(r.mtbfHours)} ${tx('h')}`) },
            { key: 'pmDueInDays', header: tx('PM due in'), align: 'end', cell: (r) => (r.pmDueInDays == null ? '—' : `${fmtNum(r.pmDueInDays, 1)} ${tx('days')}`) },
            { key: 'level', header: tx('Risk'), cell: (r) => level(r.level) },
          ]} />
        </Section>

        <Section title={tx('Suggested work sequence')} icon={Clock} subtitle={tx('Ready operations by critical ratio (time left ÷ work left), lowest first')}>
          <DataTable dense rows={d.schedule} empty={tx('Nothing ready')} columns={[
            { key: 'unit', header: tx('Unit'), cell: (r) => <Mono>{r.unit}</Mono> },
            { key: 'operation', header: tx('Operation'), cell: (r) => <span className="text-xs">{lang === 'ar' ? r.operationAr : r.operation}</span> },
            { key: 'department', header: tx('Department'), cell: (r) => tx(human(r.department)) },
            { key: 'stdHours', header: tx('Std h'), align: 'end' },
            { key: 'criticalRatio', header: tx('Critical ratio'), align: 'end', cell: (r) => <Mono>{fmtNum(r.criticalRatio, 1)}</Mono> },
          ]} />
        </Section>
      </div>

      <Section title={tx('Main time losses (30 days)')} subtitle={tx('Waiting time booked by the crews, by reason')}>
        <DataTable dense rows={d.losses} empty={tx('No waiting time booked')} columns={[
          { key: 'reason', header: tx('Reason'), cell: (r) => (lang === 'ar' && r.reasonAr ? r.reasonAr : tx(r.reason)) },
          { key: 'events', header: tx('Events'), align: 'end' },
          { key: 'hours', header: tx('Hours'), align: 'end', cell: (r) => fmtNum(r.hours, 1) },
        ]} />
      </Section>
    </Page>
  );
}
