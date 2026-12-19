'use client';

/**
 * The client's KPI catalogue per department (Mechanical, Electrical, Copper/CNC,
 * Quality & Testing, Packing & Dispatch): current value over the last 30 days,
 * target, status, weekly trend, and the definition, formula and data source
 * exactly as the client wrote them.
 */
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Camera, Info, Target } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { fmtDate, fmtNum, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Chart, PALETTE } from '@/components/swg/chart';
import { Loading, Mono, Page, PageHeader, StatusPill } from '@/components/swg/ui';

type Any = Record<string, any>;
const DEPTS = ['MECHANICAL', 'ELECTRICAL', 'COPPER', 'QUALITY', 'SHIPPING'];
const DEPT_LABEL: Record<string, string> = { MECHANICAL: 'Mechanical', ELECTRICAL: 'Electrical', COPPER: 'Copper / CNC', QUALITY: 'Quality and testing', SHIPPING: 'Packing and dispatch' };

export default function KpisPage() {
  const { tx, pick } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const [dept, setDept] = useState('MECHANICAL');
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['kpis'], queryFn: () => api.get<Any>('/analytics/kpis') });
  const snap = useAction(() => api.post('/analytics/kpis/snapshot'), { success: tx('KPI snapshot saved') });
  const kpis: Any[] = q.data?.kpis ?? [];
  const byDept = useMemo(() => Object.fromEntries(DEPTS.map((d) => [d, kpis.filter((k) => k.department === d)])), [kpis]);

  if (q.isLoading) return <Page><Loading /></Page>;
  const list: Any[] = byDept[dept] ?? [];
  const score = (d: string) => {
    const ks = (byDept[d] ?? []).filter((k: Any) => k.status === 'ON_TARGET' || k.status === 'OFF_TARGET');
    return ks.length ? `${ks.filter((k: Any) => k.status === 'ON_TARGET').length}/${ks.length}` : '—';
  };

  return (
    <Page>
      <PageHeader icon={Target} eyebrow={tx('Performance')} title={tx('KPIs')}
        subtitle={q.data ? `${fmtDate(q.data.from)} – ${fmtDate(q.data.to)}` : undefined}
        info={tx('The client KPI catalogue, last 30 days')}
        actions={has('config:write') && <Button variant="outline" onClick={() => snap.mutate()} disabled={snap.isPending}><Camera className="w-4 h-4" />{tx('Save weekly snapshot')}</Button>} />

      <div className="flex flex-wrap gap-2">
        {DEPTS.map((d) => (
          <button key={d} onClick={() => setDept(d)} className={cn('rounded-lg border px-3 py-2 text-sm text-start', d === dept ? 'bg-brand-600/10 border-brand-600/40' : 'bg-card hover:bg-muted')}>
            <div className="font-medium">{tx(DEPT_LABEL[d])}</div>
            <div className="text-xs text-muted-foreground">{(byDept[d] ?? []).length} {tx('KPIs')} · {tx('on target')} {score(d)}</div>
          </button>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {list.map((k) => {
          const trend: Any[] = k.trend ?? [];
          const tone = k.status === 'ON_TARGET' ? PALETTE[0] : k.status === 'OFF_TARGET' ? PALETTE[3] : PALETTE[7];
          return (
            <div key={k.code} className="rounded-xl border bg-card shadow-sm p-4 flex flex-col">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <Mono className="text-[11px] text-muted-foreground">{k.code}</Mono>
                  <div className="font-semibold leading-tight">{pick(k)}</div>
                </div>
                <StatusPill status={k.status} label={tx(k.status === 'ON_TARGET' ? 'On target' : k.status === 'OFF_TARGET' ? 'Off target' : k.status === 'NO_DATA' ? 'No data' : 'No target')} />
              </div>
              <div className="mt-2 flex items-end justify-between gap-2">
                <div className="text-3xl font-bold font-mono tabular-nums" style={{ color: tone }}>{k.value == null ? '—' : fmtNum(k.value, 1)}<span className="ms-1 text-sm font-normal text-muted-foreground">{k.unit}</span></div>
                <div className="text-xs text-muted-foreground text-end">{tx('Target')} <b className="text-foreground">{k.targetText ?? '—'}</b><br />{tx(({ DAILY: 'Daily', WEEKLY: 'Weekly', MONTHLY: 'Monthly', PER_BATCH: 'Per batch', PER_PROJECT: 'Per project' } as Record<string, string>)[k.frequency] ?? k.frequency)}</div>
              </div>
              {trend.length > 1 && (
                <Chart height={70} option={{
                  grid: { left: 0, right: 0, top: 6, bottom: 0 }, xAxis: { type: 'category', show: false, data: trend.map((t) => fmtDate(t.periodEnd)) }, yAxis: { type: 'value', show: false, scale: true },
                  tooltip: { trigger: 'axis' },
                  series: [{ type: 'line', data: trend.map((t) => t.value), smooth: true, symbol: 'none', lineStyle: { color: tone, width: 2 }, areaStyle: { color: tone, opacity: 0.08 } }],
                }} />
              )}
              {k.note && <div className="text-[11px] text-muted-foreground mt-1">{tx(k.note)}</div>}
              {String(k.code).endsWith('-OEE') && <Link href={`/oee?department=${k.department}`} className="mt-2 text-xs text-brand-700 dark:text-brand-300 hover:underline self-start">{tx('OEE analysis')} →</Link>}
              <button className="mt-2 text-xs text-brand-700 dark:text-brand-300 flex items-center gap-1 self-start" onClick={() => setOpen(open === k.code ? null : k.code)}><Info className="w-3.5 h-3.5" />{open === k.code ? tx('Hide definition') : tx('Definition and data source')}</button>
              {open === k.code && (
                <dl className="mt-2 text-xs space-y-1.5 border-t pt-2">
                  <div><dt className="text-muted-foreground">{tx('Definition')}</dt><dd>{k.definition}</dd></div>
                  <div><dt className="text-muted-foreground">{tx('Formula')}</dt><dd className="font-mono">{k.formula}</dd></div>
                  <div className="grid grid-cols-2 gap-2">
                    <div><dt className="text-muted-foreground">{tx('Data source')}</dt><dd>{k.dataSource}</dd></div>
                    <div><dt className="text-muted-foreground">{tx('Owner')}</dt><dd>{k.owner}</dd></div>
                    <div><dt className="text-muted-foreground">{tx('Process step')}</dt><dd>{k.processStep}</dd></div>
                    <div><dt className="text-muted-foreground">{tx('Dashboard')}</dt><dd>{k.dashboard}</dd></div>
                  </div>
                </dl>
              )}
            </div>
          );
        })}
      </div>
    </Page>
  );
}
