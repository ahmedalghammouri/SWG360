'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, CheckCircle2, XCircle, AlertTriangle, Rocket, Loader2, ExternalLink } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { apiProblem, fmtDate, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Bar, DataTable, Empty, Loading, Mono, Page, PageHeader, Problems, Section, StatusPill } from '@/components/swg/ui';

interface Order {
  id: string; orderNo: string; status: string; quantity: number; priority: number; plannedStart?: string; plannedEnd?: string; fatDate?: string;
  progress: number; risk: string; family: { code: string; name: string; nameAr?: string };
  salesOrderLine: { tag?: string; description?: string; salesOrder: { orderNo: string; project: { code: string; name: string; customer: { name: string } } } };
  panels: Array<{ id: string; serialNo: string; tag: string; status: string }>;
}
interface GateCheck { key: string; label: string; ok: boolean; blocking: boolean; detail?: string; items?: Array<Record<string, unknown>> }

/** One reason the gate is shut, worded for the planner. */
function GateItem({ it }: { it: Record<string, any> }) {
  const { tx } = useTx();
  if ('short' in it) return (
    <span><Mono className="text-[12px]">{it.itemNo}</Mono> {it.description}: {tx('need')} {it.required}, {tx('have')} {it.available}, <b className="text-rose-600">{tx('short')} {it.short}</b>{it.poNo && <> · {it.poNo} {tx('promised')} {fmtDate(it.promisedDate)}</>}</span>
  );
  if ('docNo' in it) return <span><Mono className="text-[12px]">{it.docNo}</Mono> rev {it.revision} · {it.status}</span>;
  return <span>{Object.entries(it).filter(([k, v]) => v != null && typeof v !== 'object' && !/id$/i.test(k)).map(([, v]) => String(v)).join(' · ')}</span>;
}

function Orders() {
  const { tx, pick } = useTx();
  const qc = useQueryClient();
  const canRelease = useAuthStore((s) => s.hasPermission('production:release'));
  const sp = useSearchParams();
  const [sel, setSel] = useState<string | null>(sp.get('id'));
  const [filter, setFilter] = useState<'open' | 'all'>('open');

  const orders = useQuery({ queryKey: ['orders'], queryFn: () => api.get<Order[]>('/production/orders') });
  const list = (orders.data ?? []).filter((o) => filter === 'all' || !['COMPLETED', 'CLOSED'].includes(o.status));
  const current = list.find((o) => o.id === sel) ?? list[0];

  const gate = useQuery({
    queryKey: ['gate', current?.id],
    queryFn: () => api.get<{ checks: GateCheck[]; canRelease: boolean }>(`/production/orders/${current!.id}/gate`),
    enabled: !!current && ['PLANNED', 'RELEASE_BLOCKED'].includes(current.status),
  });
  const release = useMutation({
    mutationFn: () => api.post<{ released: boolean; panelsCreated?: number }>(`/production/orders/${current!.id}/release`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['orders'] }); qc.invalidateQueries({ queryKey: ['gate'] }); qc.invalidateQueries({ queryKey: ['sidebar-counts'] }); },
  });

  const counts = (s: string[]) => (orders.data ?? []).filter((o) => s.includes(o.status)).length;

  return (
    <Page>
      <PageHeader
        icon={ClipboardList}
        title={tx('Orders & release gate')}
        subtitle={tx('An order reaches the floor only when drawings, BOM, routing, ITP, test plan and material are ready (BR-01)')}
        actions={
          <div className="flex rounded-lg border p-0.5 text-sm">
            {(['open', 'all'] as const).map((f) => (
              <button key={f} onClick={() => setFilter(f)} className={cn('px-3 py-1 rounded-md', filter === f ? 'bg-brand-700 text-white' : 'text-muted-foreground')}>{f === 'open' ? tx('Open') : tx('All')}</button>
            ))}
          </div>
        }
      />
      <div className="flex flex-wrap gap-2 text-sm">
        <StatusPill status="PLANNED" label={`${tx('Planned')} · ${counts(['PLANNED'])}`} />
        <StatusPill status="RELEASE_BLOCKED" label={`${tx('Release blocked')} · ${counts(['RELEASE_BLOCKED'])}`} />
        <StatusPill status="IN_PROGRESS" label={`${tx('In progress')} · ${counts(['RELEASED', 'IN_PROGRESS'])}`} />
        <StatusPill status="COMPLETED" label={`${tx('Completed')} · ${counts(['COMPLETED'])}`} />
      </div>

      <div className="grid grid-cols-1 2xl:grid-cols-[1fr_440px] gap-4 items-start">
        <Section bodyClassName="p-0 px-4">
          <DataTable
            loading={orders.isLoading}
            rows={list}
            onRowClick={(o) => setSel(o.id)}
            rowClassName={(o) => (o.id === current?.id ? 'bg-brand-500/5' : undefined)}
            columns={[
              { key: 'orderNo', header: tx('Order'), cell: (o) => <div><Mono className="font-semibold">{o.orderNo}</Mono><div className="text-xs text-muted-foreground">{o.salesOrderLine.tag ?? o.salesOrderLine.description}</div></div> },
              { key: 'project', header: tx('Project'), cell: (o) => <div className="min-w-0"><Mono>{o.salesOrderLine.salesOrder.project.code}</Mono><div className="text-xs text-muted-foreground truncate max-w-[220px]">{o.salesOrderLine.salesOrder.project.name}</div></div> },
              { key: 'family', header: tx('Family'), cell: (o) => <span className="text-sm">{o.family.code}</span> },
              { key: 'qty', header: tx('Qty'), align: 'end', cell: (o) => <Mono>{o.quantity}</Mono> },
              { key: 'due', header: tx('Due'), cell: (o) => <span className="text-sm whitespace-nowrap">{fmtDate(o.plannedEnd)}</span> },
              { key: 'progress', header: tx('Progress'), cell: (o) => <div className="w-28"><Bar value={o.progress} tone={o.risk === 'LATE' ? 'bad' : o.risk === 'AT_RISK' ? 'warn' : 'good'} /><div className="text-[11px] text-muted-foreground mt-0.5">{o.progress}% · {o.panels.length}/{o.quantity} {tx('panels')}</div></div> },
              { key: 'risk', header: tx('Risk'), cell: (o) => <StatusPill status={o.risk} /> },
              { key: 'status', header: tx('Status'), cell: (o) => <StatusPill status={o.status} /> },
            ]}
          />
        </Section>

        <div className="2xl:sticky 2xl:top-4 space-y-4">
          {!current ? <Section><Empty>{tx('Pick an order')}</Empty></Section> : (
            <Section
              title={<span className="flex items-center gap-2"><Mono>{current.orderNo}</Mono><StatusPill status={current.status} /></span>}
              subtitle={`${current.salesOrderLine.salesOrder.project.customer.name} · ${pick(current.family)}`}
              actions={<Link href={`/data/production-orders/${current.id}`} className="text-muted-foreground hover:text-foreground"><ExternalLink className="w-4 h-4" /></Link>}
            >
              {['PLANNED', 'RELEASE_BLOCKED'].includes(current.status) ? (
                <div className="space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{tx('Release gate')}</div>
                  {gate.isLoading ? <Loading /> : (
                    <ul className="space-y-2">
                      {gate.data?.checks.map((c) => (
                        <li key={c.key} className={cn('rounded-lg border px-3 py-2', !c.ok && c.blocking && 'border-rose-500/30 bg-rose-500/5', !c.ok && !c.blocking && 'border-amber-500/30 bg-amber-500/5')}>
                          <div className="flex items-start gap-2">
                            {c.ok ? <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" /> : c.blocking ? <XCircle className="w-4 h-4 text-rose-600 mt-0.5 shrink-0" /> : <AlertTriangle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />}
                            <div className="min-w-0">
                              <div className="text-sm font-medium">{tx(c.label)}</div>
                              {c.detail && <div className="text-xs text-muted-foreground">{c.detail}</div>}
                              {!c.ok && !!c.items?.length && (
                                <ul className="mt-1 text-xs space-y-0.5">
                                  {c.items.filter((it) => it.ok !== true).slice(0, 6).map((it, i) => <li key={i} className="text-[12px] text-muted-foreground"><GateItem it={it} /></li>)}
                                </ul>
                              )}
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  {release.data && !release.data.released && <Problems title={tx('Release refused: the order is now marked release blocked')} />}
                  {release.data?.released && <Problems tone="good" title={tx('Released: {{n}} panels created with serials, QR codes and travelers', { n: release.data.panelsCreated })} />}
                  {release.isError && <Problems title={apiProblem(release.error).message} problems={apiProblem(release.error).problems} />}
                  {canRelease && (
                    <Button className="w-full" disabled={release.isPending || !gate.data} onClick={() => release.mutate()} variant={gate.data?.canRelease ? 'default' : 'outline'}>
                      {release.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Rocket className="w-4 h-4" />}
                      {gate.data?.canRelease ? tx('Release to the floor') : tx('Try release (will be blocked)')}
                    </Button>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{tx('Panels')}</div>
                  {current.panels.map((p) => (
                    <Link key={p.id} href={`/station/traveler/${p.id}`} className="flex items-center justify-between rounded-lg border px-3 py-2 hover:bg-muted/40">
                      <div><Mono className="font-semibold">{p.serialNo}</Mono><div className="text-xs text-muted-foreground">{p.tag}</div></div>
                      <StatusPill status={p.status} />
                    </Link>
                  ))}
                </div>
              )}
            </Section>
          )}
        </div>
      </div>
    </Page>
  );
}

export default function OrdersPage() {
  return <Suspense fallback={<Loading />}><Orders /></Suspense>;
}
