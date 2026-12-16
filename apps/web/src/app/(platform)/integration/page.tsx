'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowUpRight, Cable, Play, RotateCcw } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { fmtAgo, fmtDate, humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DataTable, Kpi, Loading, Mono, Page, PageHeader, Section, StatusPill } from '@/components/swg/ui';

type Any = Record<string, any>;
interface Monitor { byStatus: Array<{ status: string; count: number }>; byType: Array<{ messageType: string; status: string; count: number }>; recent: Any[]; endpoints: Any[] }

export default function IntegrationPage() {
  const { tx } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const m = useQuery({ queryKey: ['integration'], queryFn: () => api.get<Monitor>('/integration/monitor'), refetchInterval: 15_000 });
  const [open, setOpen] = useState<Any | null>(null);
  const process = useAction(() => api.post<Any>('/integration/process'), { success: (r) => `${tx('Outbox processed')} · ${r?.processed ?? r?.sent ?? ''}` });
  const retry = useAction((id: string) => api.post(`/integration/messages/${id}/retry`), { success: tx('Queued again') });
  if (m.isLoading) return <Page><Loading /></Page>;
  const d = m.data!;
  const n = (s: string) => d.byStatus.find((x) => x.status === s)?.count ?? 0;
  const types = [...new Set(d.byType.map((t) => t.messageType))];

  return (
    <Page className="max-w-none">
      <PageHeader icon={Cable} title={tx('Oracle integration')} subtitle={tx('Oracle stays the master of items, costs and stock; SWG360 sends what happened on the floor through an outbox that retries and never sends twice')}
        actions={has('governance:write') && <Button variant="outline" onClick={() => process.mutate()}><Play className="w-4 h-4" />{tx('Process outbox now')}</Button>} />
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
        <Kpi label={tx('Acknowledged')} value={n('ACKNOWLEDGED')} tone="good" />
        <Kpi label={tx('Sent')} value={n('SENT')} tone="info" />
        <Kpi label={tx('Waiting')} value={n('PENDING')} />
        <Kpi label={tx('Failed, retrying')} value={n('FAILED')} tone={n('FAILED') ? 'warn' : 'good'} />
        <Kpi label={tx('Parked')} value={n('DEAD_LETTER')} tone={n('DEAD_LETTER') ? 'bad' : 'good'} />
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
        <Section title={tx('Messages by type')}>
          <DataTable rows={types.map((t) => ({ id: t, t }))} columns={[
            { key: 't', header: tx('Message'), cell: (r) => <Mono>{r.t}</Mono> },
            ...['PENDING', 'SENT', 'ACKNOWLEDGED', 'FAILED', 'DEAD_LETTER'].map((s) => ({ key: s, header: tx(humanize(s)), align: 'end' as const, cell: (r: Any) => d.byType.find((x) => x.messageType === r.t && x.status === s)?.count ?? '' })),
          ]} />
        </Section>
        <Section title={tx('Connections')}>
          <ul className="space-y-2">{d.endpoints.map((e) => (
            <li key={e.id} className="rounded-lg border p-2.5">
              <div className="flex items-center justify-between"><span className="font-medium text-sm">{e.name}</span><StatusPill tone={e.isActive ? 'good' : 'muted'} label={e.system} /></div>
              <div className="text-xs text-muted-foreground mt-0.5 break-all">{e.baseUrl ?? e.config?.path ?? e.config?.mode ?? '—'}</div>
              <div className="text-[11px] text-muted-foreground">{tx('last success')}: {e.lastSuccessAt ? fmtAgo(e.lastSuccessAt) : '—'}</div>
            </li>
          ))}</ul>
        </Section>
      </div>
      <Section title={tx('Latest messages')} subtitle={tx('Click a message to see the payload and what Oracle receives')}>
        <DataTable rows={d.recent} onRowClick={setOpen} columns={[
          { key: 'dir', header: '', cell: (r) => (r.direction === 'INBOUND' ? <ArrowDownLeft className="w-4 h-4 text-sky-500" /> : <ArrowUpRight className="w-4 h-4 text-brand-600" />) },
          { key: 'messageType', header: tx('Message'), cell: (r) => <Mono>{r.messageType}</Mono> },
          { key: 'system', header: tx('System'), cell: (r) => r.system },
          { key: 'entity', header: tx('Record'), cell: (r) => <span className="text-xs">{r.entityType}</span> },
          { key: 'attempts', header: tx('Tries'), align: 'center' },
          { key: 'createdAt', header: tx('Created'), cell: (r) => fmtDate(r.createdAt, true) },
          { key: 'status', header: tx('Status'), cell: (r) => <StatusPill status={r.status} /> },
          { key: 'act', header: '', align: 'end', cell: (r) => ['FAILED', 'DEAD_LETTER'].includes(r.status) && has('governance:write') && <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); retry.mutate(r.id); }}><RotateCcw className="w-3.5 h-3.5" />{tx('Retry')}</Button> },
        ]} />
      </Section>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><Mono>{open?.messageType}</Mono><StatusPill status={open?.status} /></DialogTitle></DialogHeader>
          <div className="grid gap-3 md:grid-cols-2 text-xs">
            <div><div className="font-semibold mb-1">{tx('Event in SWG360')}</div><pre className={cn('rounded-md bg-muted p-2 overflow-x-auto font-mono')}>{JSON.stringify(open?.payload, null, 2)}</pre></div>
            <div><div className="font-semibold mb-1">{tx('Sent to Oracle')} {open?.mapped?.resource && <Mono className="text-[10px] font-normal">{open.mapped.resource}</Mono>}</div><pre className="rounded-md bg-muted p-2 overflow-x-auto font-mono">{JSON.stringify(open?.mapped?.body ?? open?.mapped, null, 2)}</pre></div>
          </div>
          {open?.lastError && <div className="text-sm text-rose-600">{open.lastError}</div>}
          <div className="text-xs text-muted-foreground">{tx('Idempotency key')}: <Mono className="text-xs">{open?.idempotencyKey}</Mono></div>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
