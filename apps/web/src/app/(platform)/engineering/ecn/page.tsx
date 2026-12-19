'use client';

/**
 * Engineering changes: every change to a panel type that is planned or on the
 * floor, from the impact review to its implementation. A change is raised here
 * or from an order, a unit or a document (?orderId=, ?panelId=, ?documentId=).
 */
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, FileSearch, GitPullRequest, PauseOctagon, Plus } from 'lucide-react';

import { api } from '@/services/api.client';
import { useRefusal } from '@/lib/said';
import { fmtDate, useCrumb, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DataTable, Kpi, Loading, Mono, Page, PageHeader, Problems, Section, StatusPill } from '@/components/swg/ui';
import { RaiseEcnDialog, type EcnFrom } from '@/components/engineering/raise-ecn-dialog';
import { ECN_STATUS_LABEL, ECN_TONE, type EcnList, type EcnRow } from '@/components/engineering/types';

function EcnListPage() {
  const { tx, pick } = useTx();
  const refusal = useRefusal();
  const sp = useSearchParams();
  const asked: EcnFrom | null = sp.get('orderId') || sp.get('panelId') || sp.get('documentId')
    ? { orderId: sp.get('orderId') ?? undefined, panelId: sp.get('panelId') ?? undefined, documentId: sp.get('documentId') ?? undefined } : null;
  const [scope, setScope] = useState<'open' | 'closed'>('open');
  const [raising, setRaising] = useState<EcnFrom | null | false>(asked ?? false);
  useCrumb('ecn', tx('Engineering changes'));
  const q = useQuery({ queryKey: ['ecns', scope], queryFn: () => api.get<EcnList>('/engineering/ecn', { params: { scope } }) });

  if (q.isLoading) return <Page><Loading /></Page>;
  if (q.error || !q.data) return <Page><Problems title={refusal(q.error).title} /></Page>;
  const d = q.data;
  const n = d.counts;
  const held = d.rows.reduce((s, r) => s + r.activeHolds, 0);

  return (
    <Page className="max-w-none">
      <PageHeader
        icon={GitPullRequest}
        title={tx('Engineering changes')}
        subtitle={tx('A design change mid-production is controlled: the impact on every order and unit is reviewed, approval holds what must not go on, and the floor works to the new revision once it is implemented')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border p-0.5 text-sm">
              {(['open', 'closed'] as const).map((s) => <button key={s} onClick={() => setScope(s)} className={cn('px-3 py-1 rounded-md', scope === s ? 'bg-brand-600 text-white' : 'text-muted-foreground')}>{s === 'open' ? tx('Open') : tx('Closed')}</button>)}
            </div>
            {d.may.raise && <Button onClick={() => setRaising(null)}><Plus className="w-4 h-4" />{tx('Raise an engineering change')}</Button>}
          </div>
        }
      />
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Kpi label={tx('In impact review')} value={(n.IMPACT_REVIEW ?? 0) + (n.DRAFT ?? 0)} tone={n.IMPACT_REVIEW ? 'warn' : 'good'} icon={FileSearch} hint={tx('Waiting for approval')} />
        <Kpi label={tx('Approved, not implemented')} value={n.APPROVED ?? 0} tone={n.APPROVED ? 'info' : 'good'} icon={GitPullRequest} hint={tx('Waiting for the new revision')} />
        <Kpi label={tx('Held by a change')} value={scope === 'open' ? held : '—'} tone={held ? 'bad' : 'good'} icon={PauseOctagon} hint={tx('Units and orders on engineering hold')} />
        <Kpi label={tx('Implemented')} value={n.IMPLEMENTED ?? 0} tone="good" icon={BadgeCheck} hint={tx('{{n}} cancelled', { n: n.CANCELLED ?? 0 })} />
      </div>
      <Section title={scope === 'open' ? tx('Open changes') : tx('Implemented and cancelled')} bodyClassName="pt-0">
        <DataTable<EcnRow>
          rows={d.rows}
          rowHref={(r) => `/engineering/ecn/${r.id}`}
          empty={scope === 'open' ? tx('No open engineering change') : tx('Nothing implemented or cancelled yet')}
          columns={[
            { key: 'ecnNo', header: tx('Change'), cell: (r) => <Link href={`/engineering/ecn/${r.id}`} className="hover:underline"><Mono className="font-semibold">{r.ecnNo}</Mono></Link> },
            { key: 'title', header: tx('What changes'), cell: (r) => <bdi className="line-clamp-2">{r.title}</bdi>, className: 'min-w-[240px]' },
            { key: 'tag', header: tx('Panel type'), cell: (r) => <span><bdi>{r.tag ?? '—'}</bdi>{r.project && <span className="block text-xs text-muted-foreground">{r.project.code}</span>}</span> },
            { key: 'status', header: tx('Status'), cell: (r) => <StatusPill tone={ECN_TONE[r.status]} label={tx(ECN_STATUS_LABEL[r.status])} /> },
            { key: 'units', header: tx('Units'), align: 'end', cell: (r) => r.units || '—' },
            { key: 'activeHolds', header: tx('On hold'), align: 'end', cell: (r) => (r.activeHolds ? <span className="font-semibold text-rose-600">{r.activeHolds}</span> : '—') },
            { key: 'requestedBy', header: tx('Raised by'), cell: (r) => <span>{r.requestedBy ? pick(r.requestedBy) : '—'}<span className="block text-xs text-muted-foreground">{fmtDate(r.createdAt)}</span></span> },
            { key: 'implementedAt', header: tx('Implemented'), cell: (r) => (r.implementedAt ? fmtDate(r.implementedAt) : r.approvedAt ? <span className="text-xs text-muted-foreground">{tx('approved')} {fmtDate(r.approvedAt)}</span> : '—') },
          ]}
        />
      </Section>
      {raising !== false && <RaiseEcnDialog from={raising} onClose={() => setRaising(false)} />}
    </Page>
  );
}

export default function Page_() {
  return <Suspense fallback={<Page><Loading /></Page>}><EcnListPage /></Suspense>;
}
