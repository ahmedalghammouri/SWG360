'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock, Gauge, Users } from 'lucide-react';

import { api } from '@/services/api.client';
import { fmtNum, rowsOf, useTx } from '@/lib/swg';
import { Chart, PALETTE } from '@/components/swg/chart';
import { DataTable, Kpi, Loading, Mono, Page, PageHeader, Section, StatusPill } from '@/components/swg/ui';

type Any = Record<string, any>;
interface Labour { people: Array<{ employeeNo: string; name: string; directH: number; reworkH: number; waitingH: number; earnedH: number; efficiency: number | null }>; waitingByReason: Array<{ reason: string; hours: number }> }
interface Cap { area: string; name: string; nameAr: string | null; hours: number; heads: number; weeklyCapacityH: number; weeksOfWork: number | null }

const RANGES = { '7': 7, '30': 30, '90': 90 } as const;

export default function LabourPage() {
  const { tx, pick } = useTx();
  const [days, setDays] = useState<keyof typeof RANGES>('30');
  const from = new Date(Date.now() - RANGES[days] * 86400000).toISOString();
  const labour = useQuery({ queryKey: ['labour', days], queryFn: () => api.get<Labour>('/cockpit/labour', { params: { from } }) });
  const cap = useQuery({ queryKey: ['capacity'], queryFn: () => api.get<Cap[]>('/cockpit/capacity') });
  const skills = useQuery({ queryKey: ['emp-skills'], queryFn: () => api.get('/data/employee-skills', { params: { pageSize: 200 } }).then((d) => rowsOf<Any>(d)) });

  if (labour.isLoading || cap.isLoading) return <Page><Loading /></Page>;
  const L = labour.data!;
  const sum = (k: 'directH' | 'reworkH' | 'waitingH' | 'earnedH') => L.people.reduce((n, p) => n + (p[k] ?? 0), 0);
  const booked = sum('directH') + sum('reworkH') + sum('waitingH');
  const eff = sum('directH') ? (sum('earnedH') / sum('directH')) * 100 : null;
  const byEmp = new Map<string, Any[]>();
  (skills.data ?? []).forEach((s) => byEmp.set(s.employee?.name ?? '?', [...(byEmp.get(s.employee?.name ?? '?') ?? []), s]));

  return (
    <Page className="max-w-none">
      <PageHeader icon={Users} title={tx('Labour & capacity')} subtitle={tx('Hours booked on the traveler against standard time, what people waited for, and the load ahead of each bay')}
        actions={<div className="flex rounded-lg border p-0.5 text-sm">{(Object.keys(RANGES) as Array<keyof typeof RANGES>).map((d) => <button key={d} onClick={() => setDays(d)} className={`px-3 py-1 rounded-md ${days === d ? 'bg-brand-600 text-white' : 'text-muted-foreground'}`}>{d} {tx('days')}</button>)}</div>} />
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Kpi label={tx('Hours booked')} value={fmtNum(booked, 1)} icon={Clock} />
        <Kpi label={tx('Earned hours')} value={fmtNum(sum('earnedH'), 1)} hint={tx('standard time of finished operations')} />
        <Kpi label={tx('Efficiency')} value={eff == null ? '—' : `${eff.toFixed(0)}%`} tone={eff == null ? 'neutral' : eff >= 85 ? 'good' : 'warn'} icon={Gauge} />
        <Kpi label={tx('Waiting')} value={`${fmtNum(sum('waitingH'), 1)} h`} tone={sum('waitingH') ? 'warn' : 'good'} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={tx('Load ahead by bay')} subtitle={tx('Standard hours of open operations against weekly capacity of the people qualified there')}>
          <Chart height={280} option={{
            grid: { left: 140, right: 30, top: 20, bottom: 30 },
            tooltip: { trigger: 'axis' },
            legend: { bottom: 0 },
            xAxis: { type: 'value', name: 'h' },
            yAxis: { type: 'category', data: cap.data!.map((c) => pick(c)) },
            series: [
              { name: tx('Open work (h)'), type: 'bar', data: cap.data!.map((c) => c.hours), itemStyle: { color: PALETTE[1] } },
              { name: tx('Weekly capacity (h)'), type: 'bar', data: cap.data!.map((c) => c.weeklyCapacityH), itemStyle: { color: PALETTE[0] } },
            ],
          }} />
        </Section>
        <Section title={tx('Waiting time by reason')}>
          {!L.waitingByReason.some((w) => w.hours > 0) ? <p className="text-sm text-muted-foreground py-8 text-center">{tx('No waiting time booked in this period')}</p> : (
            <Chart height={280} option={{
              tooltip: { trigger: 'item' },
              series: [{ type: 'pie', radius: ['45%', '75%'], data: L.waitingByReason.filter((w) => w.hours > 0).map((w, i) => ({ name: tx(w.reason), value: w.hours, itemStyle: { color: PALETTE[i % PALETTE.length] } })) }],
            }} />
          )}
        </Section>
      </div>
      <Section title={tx('People')}>
        <DataTable rows={L.people} columns={[
          { key: 'employeeNo', header: tx('No.'), cell: (p) => <Mono>{p.employeeNo}</Mono> },
          { key: 'name', header: tx('Name') },
          { key: 'directH', header: tx('Direct h'), align: 'end', cell: (p) => fmtNum(p.directH, 1) },
          { key: 'reworkH', header: tx('Rework h'), align: 'end', cell: (p) => fmtNum(p.reworkH, 1) },
          { key: 'waitingH', header: tx('Waiting h'), align: 'end', cell: (p) => fmtNum(p.waitingH, 1) },
          { key: 'earnedH', header: tx('Earned h'), align: 'end', cell: (p) => fmtNum(p.earnedH, 1) },
          { key: 'efficiency', header: tx('Efficiency'), align: 'end', cell: (p) => (p.efficiency == null ? '—' : `${Math.round(p.efficiency)}%`) },
          { key: 'skills', header: tx('Qualified for'), cell: (p) => <div className="flex flex-wrap gap-1">{(byEmp.get(p.name) ?? []).map((s) => <span key={s.id} className="rounded bg-muted px-1.5 py-0.5 text-[11px]">{s.skill?.code ?? s.skill?.name} L{s.level}</span>)}</div> },
        ]} />
      </Section>
      <Section title={tx('Bays')}>
        <DataTable rows={cap.data} columns={[
          { key: 'area', header: tx('Bay'), cell: (c) => <span><Mono>{c.area}</Mono> {pick(c)}</span> },
          { key: 'hours', header: tx('Open work h'), align: 'end', cell: (c) => fmtNum(c.hours, 1) },
          { key: 'heads', header: tx('Qualified people'), align: 'end' },
          { key: 'weeklyCapacityH', header: tx('Capacity h/week'), align: 'end', cell: (c) => fmtNum(c.weeklyCapacityH, 1) },
          { key: 'weeksOfWork', header: tx('Weeks of work'), align: 'end', cell: (c) => (c.weeksOfWork == null ? <StatusPill tone="warn" label={tx('No qualified people')} /> : fmtNum(c.weeksOfWork, 1)) },
        ]} />
      </Section>
    </Page>
  );
}
