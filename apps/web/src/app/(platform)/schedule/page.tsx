'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle, CalendarRange, ClipboardList, Clock, Factory, Gauge, Layers, Pin, PinOff, RefreshCw, Timer, Truck, UserRound,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { fmtDate, fmtNum, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Bar, Empty, Facts, Kpi, Loading, Mono, Page, PageHeader, Section, StatusPill } from '@/components/swg/ui';
import { Chart } from '@/components/swg/chart';
import { FactoryGantt, type FactoryTask, type FactoryZoom } from '@/components/swg/factory-gantt';
import { CapacityPanel } from '@/components/schedule/capacity-panel';

interface PlanTask extends FactoryTask {
  jobKey: string; status: 'done' | 'running' | 'paused' | 'blocked' | 'planned' | 'forecast'; pinned: boolean; late: boolean;
  operationId: string | null; unitId: string | null; orderId: string; opNo: number; name: string; nameAr: string | null; stage: string;
  stationCode: string; serial: string; minutes: number; department: string | null;
}
interface PlanOrder {
  id: string; orderNo: string; jobNo: string | null; status: string; priority: number; units: number; forecast: boolean; project: string; projectName: string;
  customer: string; customerAr: string | null; family: string; due: string | null; plannedStart: string | null; start: string | null; finish: string | null;
  late: boolean; slackDays: number | null; remainingHours: number; progress: number; color: string; shortage: boolean;
}
interface Plan {
  generatedAt: string; range: { from: string; to: string }; timeZone: string; nonWorkingDays: number[];
  resources: Array<{ id: string; name: string; sub: string; area: string; areaName: string; areaNameAr: string | null; capacity: number }>;
  tasks: PlanTask[];
  tree: Array<{ id: string; label: string; sub?: string; children?: Array<{ id: string; label: string; sub?: string; children?: Array<{ id: string; label: string; sub?: string; taskId?: string }> }> }>;
  demand: Array<{ id: string; orderKey: string; color: string; dueDate: string | null; finish: string; late: boolean; label: string }>;
  supply: Array<{ id: string; date: string; color: string; label: string }>;
  orders: PlanOrder[];
  load: { horizonDays: number; areas: Array<{ area: string; name: string; nameAr: string | null; bookedH: number; capacityH: number; utilization: number; stations: number }>; stations: Array<{ stationId: string; code: string; area: string; bookedH: number; capacityH: number; utilization: number }> };
  kpis: { units: number; forecastUnits: number; openOperations: number; remainingHours: number; lateOrders: number; onTimeOrders: number; pinned: number; conflicts: number; blocked: number; busiestArea: { area: string; name: string; nameAr: string | null; utilization: number } | null; lastFinish: string | null };
}

const STATUS_LABEL: Record<PlanTask['status'], string> = {
  done: 'Done', running: 'Running', paused: 'Paused', blocked: 'Blocked', planned: 'Planned', forecast: 'Forecast (not released)',
};

export default function SchedulePage() {
  const { tx, pick, lang } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const canPlan = has('production:write');
  const [zoom, setZoom] = useState<FactoryZoom>('day');
  const [selected, setSelected] = useState<PlanTask | null>(null);

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['schedule'],
    queryFn: () => api.get<Plan>('/schedule'),
    refetchInterval: 60_000,
  });

  const moveOp = useAction((a: { id: string; start: string }) => api.patch(`/schedule/operations/${a.id}`, { start: a.start }), { success: tx('Moved. The schedule was recalculated around it.') });
  const moveOrder = useAction((a: { id: string; start: string }) => api.post(`/schedule/orders/${a.id}/start`, { start: a.start }), { success: tx('Planned start of the order moved.') });
  const unpin = useAction((id: string) => api.delete(`/schedule/operations/${id}/pin`), { success: tx('Given back to the scheduler.'), onDone: () => setSelected(null) });

  const tasks = useMemo(() => (data?.tasks ?? []).map((t) => ({
    ...t,
    label: t.label,
    tooltip: `${t.tooltip ?? ''}\n${tx(STATUS_LABEL[t.status])}`,
  })), [data, tx]);

  const resources = useMemo(() => (data?.resources ?? []).map((r) => ({ id: r.id, name: r.name, sub: `${r.sub}${r.capacity > 1 ? ` · ${tx('crew of {{n}}', { n: r.capacity })}` : ''}` })), [data, tx]);

  const onMove = (task: FactoryTask, start: Date) => {
    const t = data?.tasks.find((x) => x.id === task.id);
    if (!t) return;
    if (t.status === 'done' || t.status === 'running' || t.status === 'paused') return;
    if (!t.operationId) {
      const order = data?.orders.find((o) => o.id === t.orderId);
      const base = order?.plannedStart ? new Date(order.plannedStart).getTime() : new Date(t.start).getTime();
      moveOrder.mutate({ id: t.orderId, start: new Date(base + (start.getTime() - new Date(t.start).getTime())).toISOString() });
      return;
    }
    moveOp.mutate({ id: t.operationId, start: start.toISOString() });
  };

  if (isLoading) return <Page><Loading /></Page>;
  if (!data) return <Page><Empty>{tx('No schedule')}</Empty></Page>;
  const k = data.kpis;
  const sel = selected ? data.tasks.find((t) => t.id === selected.id) ?? selected : null;
  const selOrder = sel ? data.orders.find((o) => o.id === sel.orderId) : null;

  return (
    <Page className="max-w-none">
      <PageHeader
        icon={CalendarRange}
        eyebrow={tx('Planning')}
        title={tx('Production schedule')}
        subtitle={tx('Finite-capacity plan of every unit on the stations and crews, recalculated from the floor every minute. Drag a bar to move it.')}
        actions={
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">{tx('Updated')} {fmtDate(data.generatedAt, true)}</span>
            <Button asChild variant="outline" size="sm" title={tx('Priority, dates, hold and cancel of an order are changed on the planning board')}><Link href="/orders"><ClipboardList className="w-4 h-4" />{tx('Orders and planning')}</Link></Button>
            <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}><RefreshCw className={cn('w-4 h-4', isFetching && 'animate-spin')} />{tx('Recalculate')}</Button>
          </div>
        }
      />

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <Kpi label={tx('Units in the plan')} value={fmtNum(k.units + k.forecastUnits)} hint={tx('{{a}} released · {{b}} still to release', { a: k.units, b: k.forecastUnits })} icon={Layers} />
        <Kpi label={tx('Work to do')} value={fmtNum(k.remainingHours, 1)} unit="h" hint={tx('{{n}} operations open', { n: k.openOperations })} icon={Timer} />
        <Kpi label={tx('Late orders')} value={fmtNum(k.lateOrders)} tone={k.lateOrders ? 'bad' : 'good'} hint={tx('{{n}} on time', { n: k.onTimeOrders })} icon={AlertTriangle} />
        <Kpi label={tx('Busiest area, next 10 days')} value={k.busiestArea ? `${k.busiestArea.utilization}%` : '—'} tone={(k.busiestArea?.utilization ?? 0) > 90 ? 'bad' : (k.busiestArea?.utilization ?? 0) > 75 ? 'warn' : 'good'} hint={k.busiestArea ? pick(k.busiestArea) : undefined} icon={Gauge} />
        <Kpi label={tx('Planner moves')} value={fmtNum(k.pinned)} tone={k.conflicts ? 'warn' : 'neutral'} hint={k.conflicts ? tx('{{n}} start before the step before them ends', { n: k.conflicts }) : tx('Pinned operations kept by the scheduler')} icon={Pin} />
        <Kpi label={tx('Last unit finishes')} value={k.lastFinish ? fmtDate(k.lastFinish) : '—'} hint={tx('Projected from the plan')} icon={Truck} />
      </div>

      <FactoryGantt
        title={tx('Stations and crews')}
        tasks={tasks}
        resources={resources}
        tree={data.tree}
        demand={data.demand}
        supply={data.supply}
        rangeFrom={data.range.from}
        rangeTo={data.range.to}
        zoom={zoom}
        onZoomChange={setZoom}
        nonWorkingDays={data.nonWorkingDays}
        defaultView="resource"
        onTaskClick={(t) => setSelected(data.tasks.find((x) => x.id === t.id) ?? null)}
        onTaskMove={canPlan ? onMove : undefined}
        statusExtra={`${tx('Hatched')}: ${tx('order not released yet')} · ${tx('White outline')}: ${tx('moved by a planner')}`}
      />

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <Section className="xl:col-span-3" title={tx('Orders: projected finish against due date')} subtitle={tx('Due date is the FAT date where there is one, else the planned end')} icon={Factory} bodyClassName="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-[11px] uppercase tracking-wider text-muted-foreground">
                  <th className="px-4 py-2 text-start">{tx('Order')}</th>
                  <th className="px-4 py-2 text-start">{tx('Project')}</th>
                  <th className="px-4 py-2 text-end">{tx('Units')}</th>
                  <th className="px-4 py-2 text-start w-40">{tx('Progress')}</th>
                  <th className="px-4 py-2 text-start">{tx('Due')}</th>
                  <th className="px-4 py-2 text-start">{tx('Projected finish')}</th>
                  <th className="px-4 py-2 text-end">{tx('Slack (days)')}</th>
                </tr>
              </thead>
              <tbody>
                {data.orders.map((o) => (
                  <tr key={o.id} className="border-b last:border-0">
                    <td className="px-4 py-2.5">
                      <Link href={`/orders?id=${o.id}`} className="flex items-center gap-2 hover:underline underline-offset-2" title={tx('Open the order: priority, dates, hold')}><span className="w-2.5 h-2.5 rounded-sm" style={{ background: o.color }} /><Mono className="font-semibold">{o.orderNo}</Mono></Link>
                      <div className="text-[11px] text-muted-foreground mt-0.5">{o.forecast ? tx('Not released yet') : tx(o.status === 'IN_PROGRESS' ? 'In progress' : 'Released')}{o.shortage ? ` · ${tx('waiting for material')}` : ''}</div>
                    </td>
                    <td className="px-4 py-2.5"><div className="font-medium">{o.project}</div><div className="text-[11px] text-muted-foreground">{lang === 'ar' && o.customerAr ? o.customerAr : o.customer}</div></td>
                    <td className="px-4 py-2.5 text-end tabular-nums">{o.units}</td>
                    <td className="px-4 py-2.5"><div className="flex items-center gap-2"><Bar value={o.progress} tone={o.late ? 'bad' : 'progress'} className="flex-1" /><span className="text-xs tabular-nums w-9 text-end">{o.progress}%</span></div><div className="text-[11px] text-muted-foreground mt-0.5">{fmtNum(o.remainingHours, 1)} h {tx('to do')}</div></td>
                    <td className="px-4 py-2.5 whitespace-nowrap">{o.due ? fmtDate(o.due) : '—'}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">{o.finish ? fmtDate(o.finish, true) : '—'}</td>
                    <td className="px-4 py-2.5 text-end"><StatusPill tone={o.late ? 'bad' : (o.slackDays ?? 99) < 2 ? 'warn' : 'good'} label={o.slackDays == null ? '—' : fmtNum(o.slackDays, 1)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section className="xl:col-span-2" title={tx('Load, next {{n}} working days', { n: data.load.horizonDays })} subtitle={tx('Booked hours against the hours the stations and crews can work')} icon={Clock}>
          <Chart height={Math.max(220, data.load.areas.length * 34)} option={{
            grid: { left: 8, right: 40, top: 8, bottom: 8, containLabel: true },
            tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (v) => `${v}%` },
            xAxis: { type: 'value', max: (v: { max: number }) => Math.max(100, Math.ceil(v.max / 10) * 10), axisLabel: { formatter: '{value}%' } },
            yAxis: { type: 'category', inverse: true, data: data.load.areas.map((a) => (lang === 'ar' && a.nameAr ? a.nameAr : a.name)), axisLabel: { width: 170, overflow: 'truncate' } },
            series: [{
              type: 'bar', barWidth: 14,
              data: data.load.areas.map((a) => ({ value: a.utilization, itemStyle: { color: a.utilization > 90 ? '#e34948' : a.utilization > 75 ? '#f5b800' : '#1f8a5c', borderRadius: 4 } })),
              label: { show: true, position: 'right', formatter: '{c}%', fontSize: 11 },
              markLine: { silent: true, symbol: 'none', lineStyle: { type: 'dashed', color: '#94a3b8' }, data: [{ xAxis: 85 }], label: { formatter: '85%' } },
            }],
          }} />
        </Section>
      </div>

      <CapacityPanel />

      <Sheet open={!!sel} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent className="w-full sm:max-w-md overflow-y-auto">
          {sel && (
            <>
              <SheetHeader>
                <SheetTitle className="flex items-center gap-2"><span className="w-3 h-3 rounded-sm" style={{ background: sel.color }} /><Mono>{sel.serial}</Mono> · {sel.opNo}</SheetTitle>
              </SheetHeader>
              <div className="mt-4 space-y-4">
                <div className="text-base font-semibold">{pick(sel)}</div>
                <div className="flex flex-wrap gap-2">
                  <StatusPill tone={sel.status === 'done' ? 'muted' : sel.status === 'running' ? 'progress' : sel.status === 'paused' ? 'warn' : sel.status === 'blocked' ? 'bad' : sel.status === 'forecast' ? 'neutral' : 'info'} label={tx(STATUS_LABEL[sel.status])} />
                  {sel.pinned && <StatusPill tone={sel.late ? 'bad' : 'info'} label={sel.late ? tx('Pinned before its predecessor ends') : tx('Pinned by a planner')} />}
                </div>
                <Facts cols={2} items={[
                  [tx('Order'), <Mono key="o">{sel.orderKey}</Mono>],
                  [tx('Station'), <Mono key="s">{sel.stationCode}</Mono>],
                  [tx('Start'), fmtDate(sel.start, true)],
                  [tx('End'), fmtDate(sel.end, true)],
                  [tx('Standard time'), `${fmtNum(sel.minutes)} min`],
                  [tx('Due'), selOrder?.due ? fmtDate(selOrder.due) : '—'],
                ]} />
                {selOrder && (
                  <div className="rounded-lg border p-3 text-sm">
                    <div className="flex items-center justify-between"><span className="text-muted-foreground">{tx('Order projected finish')}</span><span className={cn('font-medium', selOrder.late && 'text-rose-500')}>{selOrder.finish ? fmtDate(selOrder.finish, true) : '—'}</span></div>
                    <div className="flex items-center justify-between mt-1"><span className="text-muted-foreground">{tx('Slack (days)')}</span><span>{selOrder.slackDays ?? '—'}</span></div>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  {sel.unitId && <Button asChild variant="outline" size="sm"><Link href={`/station/traveler/${sel.unitId}`}><UserRound className="w-4 h-4" />{tx('Open traveler')}</Link></Button>}
                  <Button asChild variant="outline" size="sm"><Link href={`/orders?id=${sel.orderId}`}><ClipboardList className="w-4 h-4" />{tx('Open the order')}</Link></Button>
                  {canPlan && sel.pinned && sel.operationId && <Button variant="outline" size="sm" onClick={() => unpin.mutate(sel.operationId!)} disabled={unpin.isPending}><PinOff className="w-4 h-4" />{tx('Give back to the scheduler')}</Button>}
                </div>
                {canPlan && (sel.status === 'planned' || sel.status === 'blocked' || sel.status === 'forecast') && (
                  <p className="text-xs text-muted-foreground">{sel.operationId ? tx('Drag the bar on the Gantt to pin this step to another time. The steps after it move with it.') : tx('This order is not released yet: dragging one of its bars moves the planned start of the whole order.')}</p>
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </Page>
  );
}
