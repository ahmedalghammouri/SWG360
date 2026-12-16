'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertOctagon, ClipboardCheck, PauseOctagon, ShieldAlert, Wrench } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { apiProblem, fmtAgo, fmtDate, humanize, useTx } from '@/lib/swg';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DataTable, Kpi, Mono, Page, PageHeader, Section, SignDialog, StatusPill } from '@/components/swg/ui';

type Any = Record<string, any>;
const list = (res: string, params: Record<string, unknown>) => api.get(`/data/${res}`, { params: { pageSize: 100, sort: 'createdAt:desc', ...params } }).then((d) => d as { rows: Any[]; total: number });

export default function QualityPage() {
  const { tx } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const [scope, setScope] = useState<'open' | 'all'>('open');
  const [releasing, setReleasing] = useState<Any | null>(null);
  const [signErr, setSignErr] = useState<string | null>(null);

  const ncrs = useQuery({ queryKey: ['q-ncrs', scope], queryFn: () => list('ncrs', scope === 'open' ? { status__in: 'OPEN,UNDER_REVIEW,DISPOSITIONED,IN_REWORK,VERIFICATION' } : {}) });
  const holds = useQuery({ queryKey: ['q-holds', scope], queryFn: () => list('holds', scope === 'open' ? { status: 'ACTIVE' } : {}) });
  const capas = useQuery({ queryKey: ['q-capas'], queryFn: () => list('capas', {}) });
  const rework = useQuery({ queryKey: ['q-rework'], queryFn: () => list('rework-orders', { status__in: 'OPEN,IN_PROGRESS,DONE' }) });
  const stats = useQuery({ queryKey: ['q-stats'], queryFn: () => api.get<Array<{ value: string; count: number }>>('/data/ncrs/stats', { params: { groupBy: 'status' } }) });
  const openCount = (stats.data ?? []).filter((s) => !['CLOSED', 'CANCELLED'].includes(s.value)).reduce((n, s) => n + s.count, 0);

  const release = useAction((v: { id: string; pin: string }) => api.post(`/quality/holds/${v.id}/release`, { pin: v.pin, note: 'Released from NCR & holds' }), {
    success: tx('Hold released'), quiet: true, onDone: () => setReleasing(null),
  });

  return (
    <Page className="max-w-none">
      <PageHeader
        icon={ShieldAlert}
        title={tx('NCR & holds')}
        subtitle={tx('Nonconformances, their disposition and rework, and every hold that stops a panel, an order or a lot')}
        actions={
          <div className="flex rounded-lg border p-0.5 text-sm">
            {(['open', 'all'] as const).map((s) => <button key={s} onClick={() => setScope(s)} className={`px-3 py-1 rounded-md ${scope === s ? 'bg-brand-600 text-white' : 'text-muted-foreground'}`}>{s === 'open' ? tx('Open') : tx('All')}</button>)}
          </div>
        }
      />
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Kpi label={tx('Open NCRs')} value={openCount} tone={openCount ? 'warn' : 'good'} icon={AlertOctagon} />
        <Kpi label={tx('Active holds')} value={holds.data?.rows.filter((h) => h.status === 'ACTIVE').length ?? '—'} tone="bad" icon={PauseOctagon} />
        <Kpi label={tx('Rework in progress')} value={rework.data?.total ?? '—'} icon={Wrench} />
        <Kpi label={tx('CAPAs open')} value={capas.data?.rows.filter((c) => c.status !== 'CLOSED').length ?? '—'} icon={ClipboardCheck} />
      </div>

      <Tabs defaultValue="ncr">
        <TabsList>
          <TabsTrigger value="ncr">{tx('NCRs')}</TabsTrigger>
          <TabsTrigger value="holds">{tx('Holds')}</TabsTrigger>
          <TabsTrigger value="rework">{tx('Rework')}</TabsTrigger>
          <TabsTrigger value="capa">{tx('CAPA')}</TabsTrigger>
        </TabsList>

        <TabsContent value="ncr">
          <Section>
            <DataTable
              loading={ncrs.isLoading} rows={ncrs.data?.rows} rowHref={(r) => `/quality/ncr/${r.id}`} empty={tx('No open NCRs')}
              columns={[
                { key: 'ncrNo', header: tx('NCR'), cell: (r) => <Mono className="font-semibold">{r.ncrNo}</Mono> },
                { key: 'title', header: tx('Title'), cell: (r) => <div className="max-w-md"><div className="font-medium line-clamp-1">{r.title}</div><div className="text-xs text-muted-foreground line-clamp-1">{r.description}</div></div> },
                { key: 'source', header: tx('Source'), cell: (r) => tx(humanize(r.source)) },
                { key: 'severity', header: tx('Severity'), cell: (r) => <StatusPill status={r.severity} /> },
                { key: 'panel', header: tx('Panel / lot'), cell: (r) => r.panel ? <Mono>{r.panel.serialNo}</Mono> : r.inventoryUnit ? <Mono>{r.inventoryUnit.lotNo ?? r.inventoryUnit.serialNo}</Mono> : '—' },
                { key: 'disposition', header: tx('Disposition'), cell: (r) => r.disposition ? tx(humanize(r.disposition)) : '—' },
                { key: 'status', header: tx('Status'), cell: (r) => <StatusPill status={r.status} /> },
                { key: 'raisedBy', header: tx('Raised'), cell: (r) => <div className="text-xs"><div>{r.raisedBy?.name ?? '—'}</div><div className="text-muted-foreground">{fmtAgo(r.createdAt)}</div></div> },
              ]}
            />
          </Section>
        </TabsContent>

        <TabsContent value="holds">
          <Section>
            <DataTable
              loading={holds.isLoading} rows={holds.data?.rows} empty={tx('No active holds')}
              columns={[
                { key: 'holdNo', header: tx('Hold'), cell: (r) => <Mono className="font-semibold">{r.holdNo}</Mono> },
                { key: 'type', header: tx('Type'), cell: (r) => tx(humanize(r.type)) },
                { key: 'target', header: tx('On'), cell: (r) => <div><div className="text-xs text-muted-foreground">{tx(humanize(r.target))}</div><Mono>{r.panel?.serialNo ?? r.productionOrder?.orderNo ?? r.inventoryUnit?.lotNo ?? r.inventoryUnit?.serialNo ?? r.item?.itemNo ?? r.operation?.name ?? '—'}</Mono></div> },
                { key: 'reason', header: tx('Reason'), cell: (r) => <span className="line-clamp-2 max-w-md">{r.reason}</span> },
                { key: 'ncr', header: tx('NCR'), cell: (r) => r.ncr ? <Link onClick={(e) => e.stopPropagation()} className="hover:underline" href={`/quality/ncr/${r.ncrId}`}><Mono>{r.ncr.ncrNo}</Mono></Link> : '—' },
                { key: 'placedBy', header: tx('Placed'), cell: (r) => <div className="text-xs"><div>{r.placedBy?.name}</div><div className="text-muted-foreground">{fmtDate(r.createdAt, true)}</div></div> },
                { key: 'status', header: tx('Status'), cell: (r) => <StatusPill status={r.status} /> },
                { key: 'act', header: '', align: 'end', cell: (r) => r.status === 'ACTIVE' && has('quality:approve') && <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); setSignErr(null); setReleasing(r); }}>{tx('Release')}</Button> },
              ]}
            />
          </Section>
        </TabsContent>

        <TabsContent value="rework">
          <Section>
            <DataTable
              loading={rework.isLoading} rows={rework.data?.rows} empty={tx('No rework open')} rowHref={(r) => (r.ncrId ? `/quality/ncr/${r.ncrId}` : `/data/rework-orders/${r.id}`)}
              columns={[
                { key: 'reworkNo', header: tx('Rework'), cell: (r) => <Mono className="font-semibold">{r.reworkNo}</Mono> },
                { key: 'panel', header: tx('Panel'), cell: (r) => <Mono>{r.panel?.serialNo}</Mono> },
                { key: 'ncr', header: tx('NCR'), cell: (r) => <Mono>{r.ncr?.ncrNo ?? '—'}</Mono> },
                { key: 'instruction', header: tx('Instruction'), cell: (r) => <span className="line-clamp-2 max-w-lg">{r.instruction}</span> },
                { key: 'status', header: tx('Status'), cell: (r) => <StatusPill status={r.status} /> },
              ]}
            />
          </Section>
        </TabsContent>

        <TabsContent value="capa">
          <Section>
            <DataTable
              loading={capas.isLoading} rows={capas.data?.rows} empty={tx('No CAPA yet')} rowHref={(r) => `/data/capas/${r.id}`}
              columns={[
                { key: 'capaNo', header: tx('CAPA'), cell: (r) => <Mono className="font-semibold">{r.capaNo}</Mono> },
                { key: 'title', header: tx('Problem'), cell: (r) => <span className="line-clamp-2 max-w-lg">{r.title}</span> },
                { key: 'rootCause', header: tx('Root cause'), cell: (r) => <span className="line-clamp-2 max-w-sm text-muted-foreground">{r.rootCause ?? tx('Not yet found')}</span> },
                { key: 'owner', header: tx('Owner'), cell: (r) => r.owner?.name ?? '—' },
                { key: 'dueDate', header: tx('Due'), cell: (r) => fmtDate(r.dueDate) },
                { key: 'status', header: tx('Status'), cell: (r) => <StatusPill status={r.status} /> },
              ]}
            />
          </Section>
        </TabsContent>
      </Tabs>

      <SignDialog
        open={!!releasing} onOpenChange={(o) => !o && setReleasing(null)}
        title={`${tx('Release hold')} ${releasing?.holdNo ?? ''}`}
        meaning={tx('I confirm the cause of this hold is resolved and the item may move on.')}
        busy={release.isPending} error={signErr}
        onSign={(pin) => release.mutate({ id: releasing!.id, pin }, { onError: (e) => setSignErr(apiProblem(e).message) })}
      />
    </Page>
  );
}

