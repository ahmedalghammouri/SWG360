'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { FlaskConical, Play, ShieldCheck, Timer, Zap } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { fmtAgo, fmtDate, useTx } from '@/lib/swg';
import { Button } from '@/components/ui/button';
import { DataTable, Empty, Kpi, Loading, Mono, Page, PageHeader, Problems, Section, StatusPill } from '@/components/swg/ui';

type Any = Record<string, any>;
interface Bay { ready: Any[]; running: Any[]; recent: Any[]; permits: Any[] }

export default function TestBayPage() {
  const { tx } = useTx();
  const router = useRouter();
  const has = useAuthStore((s) => s.hasPermission);
  const bay = useQuery({ queryKey: ['test-bay'], queryFn: () => api.get<Bay>('/test/bay'), refetchInterval: 20_000 });
  const start = useAction((panelId: string) => api.post<Any>('/test/runs', { panelId, ambientC: 27.5, humidityPct: 48 }), {
    success: (r) => `${tx('Run')} ${r.runNo} ${tx('started')}`, onDone: (r) => router.push(`/test/runs/${r.id}`),
  });
  if (bay.isLoading) return <Page><Loading /></Page>;
  const b = bay.data!;
  const active = b.permits.find((p) => p.status === 'ACTIVE');
  const passed = b.recent.filter((r) => r.status === 'PASSED').length;

  return (
    <Page className="max-w-none">
      <PageHeader icon={FlaskConical} title={tx('Test bay')} subtitle={tx('Routine tests to the product standard (IEC 62271-200 for MV, IEC 61439-1 clause 11 for LV): readings straight from calibrated instruments, a failure opens an NCR by itself')} />
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Kpi label={tx('Ready for test')} value={b.ready.length} icon={Timer} />
        <Kpi label={tx('Running')} value={b.running.length} tone="info" icon={Play} />
        <Kpi label={tx('Passed, last 20 runs')} value={`${passed}/${b.recent.length}`} tone="good" icon={ShieldCheck} />
        <Kpi label={tx('HV permit')} value={active ? active.permitNo : tx('None active')} tone={active ? 'good' : 'warn'} icon={Zap} hint={active ? `${tx('valid to')} ${fmtDate(active.validTo, true)}` : tx('HV tests are blocked without one')} href="/safety" />
      </div>
      {!active && <Problems tone="warn" title={tx('No active HV test permit: insulation and dielectric tests cannot start. Request one under Permits, LOTO & alerts.')} />}

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={tx('Ready for routine test')} subtitle={tx('Assembly finished, no hold')}>
          {!b.ready.length ? <Empty>{tx('No panel is waiting for test')}</Empty> : (
            <ul className="divide-y">
              {b.ready.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div><Mono className="font-semibold">{p.serialNo}</Mono> <span className="text-sm text-muted-foreground">{p.tag}</span><div className="text-xs text-muted-foreground"><Mono className="text-xs">{p.productionOrder?.orderNo}</Mono> · {p.ratedCurrentA} A · {p.shortCircuitKa} kA</div></div>
                  {has('test:execute') && <Button size="sm" disabled={start.isPending} onClick={() => start.mutate(p.id)}><Play className="w-3.5 h-3.5" />{tx('Start run')}</Button>}
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title={tx('Running now')}>
          {!b.running.length ? <Empty>{tx('Nothing running')}</Empty> : (
            <ul className="divide-y">
              {b.running.map((r) => (
                <li key={r.id}><Link href={`/test/runs/${r.id}`} className="flex items-center justify-between gap-3 py-2.5 hover:bg-muted/50 -mx-2 px-2 rounded">
                  <div><Mono className="font-semibold">{r.runNo}</Mono> · <Mono>{r.panel?.serialNo}</Mono><div className="text-xs text-muted-foreground">{r.testPlan?.code} · {r.tester?.name} · {fmtAgo(r.startedAt)}</div></div>
                  <StatusPill status={r.status} />
                </Link></li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <Section title={tx('Recent results')}>
        <DataTable
          rows={b.recent} rowHref={(r) => `/test/runs/${r.id}`}
          columns={[
            { key: 'runNo', header: tx('Run'), cell: (r) => <Mono className="font-semibold">{r.runNo}</Mono> },
            { key: 'panel', header: tx('Panel'), cell: (r) => <span><Mono>{r.panel?.serialNo}</Mono> <span className="text-muted-foreground text-xs">{r.panel?.tag}</span></span> },
            { key: 'plan', header: tx('Test plan'), cell: (r) => <span className="text-xs">{r.testPlan?.code} v{r.testPlan?.version}</span> },
            { key: 'attempt', header: tx('Attempt'), align: 'center', cell: (r) => r.attempt },
            { key: 'completedAt', header: tx('Completed'), cell: (r) => fmtDate(r.completedAt, true) },
            { key: 'certificateNo', header: tx('Certificate'), cell: (r) => r.certificateNo ? <Mono>{r.certificateNo}</Mono> : '—' },
            { key: 'status', header: tx('Result'), cell: (r) => <StatusPill status={r.status} /> },
          ]}
        />
      </Section>
    </Page>
  );
}
