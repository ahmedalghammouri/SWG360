'use client';

/**
 * The quality control centre: what waits for quality and for whom, every NCR,
 * every hold that stops a unit, an order or a lot, the hold points waiting for
 * QC, incoming inspection, rework and CAPA, and the defects that come back.
 * Buttons show only where the role may act; the API applies the same rule.
 */
import Link from 'next/link';
import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertOctagon, BadgeCheck, ClipboardCheck, FileSignature, Hand, Inbox, LineChart, PackageSearch, PauseOctagon, Plus, ShieldAlert, Wrench,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { useRefusal } from '@/lib/said';
import { fmtAgo, fmtDate, humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DataTable, Empty, Kpi, Loading, Mono, Page, PageHeader, Problems, Section, SignDialog, StatusPill } from '@/components/swg/ui';
import { ApiRefusal } from '@/components/swg/refusal';
import { NewCapaDialog, PlaceHoldDialog, RaiseNcrDialog } from '@/components/quality/quality-dialogs';
import { holdTargetRef, holdTypeLabel, QUEUE_LABEL, SOURCE_LABEL, TARGET_LABEL, type Centre, type CentreHold, type CentreHoldPoint, type CentreIqc, type QueueItem } from '@/components/quality/types';

const QUEUE_ICON: Record<QueueItem['kind'], React.ElementType> = {
  disposition: FileSignature, close: BadgeCheck, rework: Wrench, 'hold-point': Hand, iqc: PackageSearch, capa: ClipboardCheck, action: ClipboardCheck,
};

export default function QualityCentrePage() {
  const { tx, pick } = useTx();
  const me = useAuthStore((s) => s.user?.id);
  const [scope, setScope] = useState<'open' | 'closed'>('open');
  const [tab, setTab] = useState('ncr');
  const [dialog, setDialog] = useState<null | 'ncr' | 'hold' | 'capa'>(null);
  const [releasing, setReleasing] = useState<CentreHold | null>(null);
  const [verifying, setVerifying] = useState<CentreHoldPoint | null>(null);
  const [inspecting, setInspecting] = useState<CentreIqc | null>(null);
  const [signErr, setSignErr] = useState<string | null>(null);
  const refusal = useRefusal();

  const q = useQuery({ queryKey: ['quality-centre', scope], queryFn: () => api.get<Centre>('/quality/centre', { params: { scope } }), refetchInterval: 60_000 });
  // the counters and the queue are those of what is open, whichever list is shown
  const live = useQuery({ queryKey: ['quality-centre', 'open'], queryFn: () => api.get<Centre>('/quality/centre', { params: { scope: 'open' } }), enabled: scope === 'closed', refetchInterval: 60_000 });
  const open = scope === 'open' ? q.data : live.data;
  const d = q.data;
  const c = open?.counts;
  const can = open?.can;

  const release = useAction((v: { id: string; pin: string }) => api.post(`/quality/holds/${v.id}/release`, { pin: v.pin, note: tx('Released from the quality control centre') }), {
    success: tx('Hold released'), quiet: true, onDone: () => setReleasing(null),
  });
  const verify = useAction((v: { id: string; pin: string }) => api.post(`/production/operations/${v.id}/verify`, { pin: v.pin, note: tx('Verified from the quality control centre') }), {
    success: tx('Hold point verified: the step can be completed'), quiet: true, onDone: () => setVerifying(null),
  });

  if (q.isLoading) return <Page className="max-w-none"><Loading /></Page>;
  if (q.error || !d) return <Page><Problems title={refusal(q.error).title} /></Page>;

  const go = (t: string) => { setTab(t); if (scope !== 'open') setScope('open'); };

  return (
    <Page className="max-w-none">
      <PageHeader
        icon={ShieldAlert}
        title={tx('Quality control centre')}
        info={tx('What waits for quality and for whom: NCRs and their disposition, holds, hold points, incoming inspection, rework and CAPA')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border p-0.5 text-sm">
              {(['open', 'closed'] as const).map((s) => <button key={s} onClick={() => setScope(s)} className={cn('px-3 py-1 rounded-md', scope === s ? 'bg-brand-600 text-white' : 'text-muted-foreground')}>{s === 'open' ? tx('Open') : tx('Closed')}</button>)}
            </div>
            <Button variant="outline" asChild data-guide="quality-analysis"><Link href="/quality/analytics"><LineChart className="w-4 h-4" />{tx('Quality analysis')}</Link></Button>
            {can?.capa && <Button variant="outline" onClick={() => setDialog('capa')}><ClipboardCheck className="w-4 h-4" />{tx('Open a CAPA')}</Button>}
            {!!can?.hold.length && <Button variant="outline" onClick={() => setDialog('hold')}><PauseOctagon className="w-4 h-4" />{tx('Place a hold')}</Button>}
            {can?.raise && <Button variant="destructive" onClick={() => setDialog('ncr')}><Plus className="w-4 h-4" />{tx('Raise an NCR')}</Button>}
          </div>
        }
      />

      {c && (
        <div className="grid gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
          <button className="text-start" onClick={() => go('ncr')}><Kpi label={tx('Open NCRs')} value={c.openNcrs} tone={c.critical ? 'bad' : c.openNcrs ? 'warn' : 'good'} icon={AlertOctagon} hint={c.critical ? tx('{{n}} critical', { n: c.critical }) : tx('None critical')} /></button>
          <button className="text-start" onClick={() => go('ncr')}><Kpi label={tx('Waiting for a decision')} value={c.awaitingDisposition} tone={c.awaitingDisposition ? 'warn' : 'good'} icon={FileSignature} hint={tx('{{n}} to verify and close', { n: c.awaitingClose })} /></button>
          <button className="text-start" onClick={() => go('holds')}><Kpi label={tx('Active holds')} value={c.activeHolds} tone={c.activeHolds ? 'bad' : 'good'} icon={PauseOctagon} hint={tx('{{n}} unit(s) stopped', { n: c.unitsOnHold })} /></button>
          <button className="text-start" onClick={() => go('points')}><Kpi label={tx('Hold points to verify')} value={c.holdPoints} tone={c.holdPoints ? 'warn' : 'good'} icon={Hand} hint={tx('Work waits for QC')} /></button>
          <button className="text-start" onClick={() => go('iqc')}><Kpi label={tx('Incoming inspection')} value={c.iqc} tone={c.iqc ? 'info' : 'good'} icon={PackageSearch} hint={tx('Lots and serials in quarantine')} /></button>
          <button className="text-start" onClick={() => go('capa')}><Kpi label={tx('CAPA open')} value={c.capasOpen} tone={c.capasOverdue ? 'bad' : 'neutral'} icon={ClipboardCheck} hint={c.capasOverdue ? tx('{{n}} overdue', { n: c.capasOverdue }) : tx('None overdue')} /></button>
        </div>
      )}

      {open && (
        <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
          <Section title={tx('Waiting')} subtitle={c?.mine ? tx('{{n}} for you, first', { n: c.mine }) : tx('Nothing waits for you')} icon={Inbox} bodyClassName="p-0">
            {!open.queue.length ? <Empty icon={BadgeCheck}>{tx('Nothing waits for quality')}</Empty> : (
              <ul className="divide-y max-h-[420px] overflow-y-auto">
                {open.queue.slice(0, 60).map((i) => {
                  const Icon = QUEUE_ICON[i.kind];
                  return (
                    <li key={`${i.kind}-${i.id}`}>
                      <Link href={i.link} className={cn('flex items-center gap-3 px-4 py-2.5 hover:bg-muted/50', !i.mine && 'opacity-70')}>
                        <Icon className={cn('w-4 h-4 shrink-0', i.urgent ? 'text-rose-600' : i.mine ? 'text-brand-600' : 'text-muted-foreground')} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="font-medium">{tx(QUEUE_LABEL[i.kind])}</span>
                            {i.ref && <Mono className="text-xs">{i.ref}</Mono>}
                            {i.urgent && <StatusPill tone="bad" label={i.kind === 'disposition' ? tx('Critical') : tx('Overdue')} />}
                            {!i.mine && <span className="text-[11px] text-muted-foreground">{tx('for others')}</span>}
                          </div>
                          <div className="text-xs text-muted-foreground truncate"><bdi>{i.title}</bdi></div>
                        </div>
                        <span className="text-[11px] text-muted-foreground whitespace-nowrap">{fmtAgo(i.since)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>
          <Section title={tx('Defects that come back')} subtitle={tx('NCRs of the last {{n}} days', { n: open.defects.days })} icon={AlertOctagon}>
            {!open.defects.total ? <p className="text-sm text-muted-foreground">{tx('No NCR in this time')}</p> : (
              <div className="space-y-4">
                <Pareto rows={open.defects.byCode.slice(0, 6).map((r) => ({ key: r.code ?? '-', label: r.code ? `${r.code} · ${pick(r)}` : tx('No defect code'), count: r.count }))} total={open.defects.total} />
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1.5">{tx('Where they were found')}</div>
                  <Pareto rows={open.defects.bySource.map((r) => ({ key: r.source, label: tx(SOURCE_LABEL[r.source] ?? humanize(r.source)), count: r.count }))} total={open.defects.total} tone="bg-sky-500" />
                </div>
                <p className="text-[11px] text-muted-foreground">{tx('{{n}} NCRs closed in this time', { n: c?.closed90 ?? 0 })}</p>
              </div>
            )}
          </Section>
        </div>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="ncr">{tx('NCRs')} <Count n={d.ncrs.length} /></TabsTrigger>
          <TabsTrigger value="holds">{tx('Holds')} <Count n={d.holds.length} /></TabsTrigger>
          {scope === 'open' && <TabsTrigger value="points">{tx('Hold points')} <Count n={d.holdPoints.length} /></TabsTrigger>}
          {scope === 'open' && <TabsTrigger value="iqc">{tx('Incoming inspection')} <Count n={d.iqc.length} /></TabsTrigger>}
          <TabsTrigger value="rework">{tx('Rework')} <Count n={d.rework.length} /></TabsTrigger>
          <TabsTrigger value="capa">{tx('CAPA')} <Count n={d.capas.length} /></TabsTrigger>
        </TabsList>

        <TabsContent value="ncr">
          <Section>
            <DataTable
              rows={d.ncrs} rowHref={(r) => `/quality/ncr/${r.id}`} empty={scope === 'open' ? tx('No open NCRs') : tx('No closed NCR')}
              rowClassName={(r) => (r.severity === 'CRITICAL' && scope === 'open' ? 'bg-rose-500/5' : undefined)}
              columns={[
                { key: 'ncrNo', header: tx('NCR'), cell: (r) => <Mono className="font-semibold">{r.ncrNo}</Mono> },
                { key: 'title', header: tx('Title'), cell: (r) => <div className="max-w-md"><div className="font-medium line-clamp-1"><bdi>{r.title}</bdi></div>{r.defectCode && <div className="text-xs text-muted-foreground line-clamp-1">{r.defectCode.code} · {pick(r.defectCode)}</div>}</div> },
                { key: 'severity', header: tx('Severity'), cell: (r) => <StatusPill status={r.severity} /> },
                { key: 'on', header: tx('Unit or material'), cell: (r) => r.panel ? <Mono>{r.panel.serialNo}</Mono> : r.inventoryUnit ? <Mono>{r.inventoryUnit.lotNo ?? r.inventoryUnit.serialNo}</Mono> : r.item ? <Mono>{r.item.itemNo}</Mono> : r.supplier ? pick(r.supplier) : '—' },
                { key: 'source', header: tx('Found at'), cell: (r) => tx(SOURCE_LABEL[r.source] ?? humanize(r.source)) },
                { key: 'disposition', header: tx('Disposition'), cell: (r) => r.disposition ? tx(humanize(r.disposition)) : <span className="text-amber-700 dark:text-amber-300">{tx('Waiting')}</span> },
                { key: 'holds', header: tx('Holds'), align: 'center', cell: (r) => r.activeHolds ? <StatusPill tone="bad" label={String(r.activeHolds)} /> : '—' },
                { key: 'status', header: tx('Status'), cell: (r) => <StatusPill status={r.status} /> },
                { key: 'age', header: scope === 'open' ? tx('Open for') : tx('Raised'), cell: (r) => <div className="text-xs"><div className={cn(scope === 'open' && r.ageDays > 14 && 'text-rose-600 font-medium')}>{scope === 'open' ? (r.ageDays < 1 ? tx('Today') : tx('{{n}} days', { n: r.ageDays })) : fmtDate(r.createdAt)}</div><div className="text-muted-foreground">{r.raisedBy ? pick(r.raisedBy) : '—'}</div></div> },
              ]}
            />
          </Section>
        </TabsContent>

        <TabsContent value="holds">
          <Section>
            <DataTable
              rows={d.holds} empty={scope === 'open' ? tx('No active holds') : tx('No hold released in the last 90 days')}
              columns={[
                { key: 'holdNo', header: tx('Hold'), cell: (r) => <Mono className="font-semibold">{r.holdNo}</Mono> },
                { key: 'type', header: tx('Kind'), cell: (r) => tx(holdTypeLabel(r.type)) },
                { key: 'target', header: tx('What is held'), cell: (r) => <div><div className="text-xs text-muted-foreground">{tx(TARGET_LABEL[r.target] ?? humanize(r.target))}</div><Mono>{holdTargetRef(r)}</Mono></div> },
                { key: 'reason', header: tx('Reason'), cell: (r) => <span className="line-clamp-2 max-w-md"><bdi>{r.reason}</bdi></span> },
                { key: 'ncr', header: tx('NCR'), cell: (r) => r.ncr ? <Link onClick={(e) => e.stopPropagation()} className="hover:underline" href={`/quality/ncr/${r.ncr.id}`}><Mono>{r.ncr.ncrNo}</Mono></Link> : '—' },
                scope === 'open'
                  ? { key: 'placed', header: tx('Placed'), cell: (r) => <div className="text-xs"><div>{r.placedBy ? pick(r.placedBy) : '—'}</div><div className="text-muted-foreground">{fmtDate(r.createdAt, true)}</div></div> }
                  : { key: 'released', header: tx('Released'), cell: (r) => <div className="text-xs"><div>{r.releasedBy ? pick(r.releasedBy) : '—'}</div><div className="text-muted-foreground">{fmtDate(r.releasedAt, true)}</div></div> },
                {
                  key: 'act', header: '', align: 'end',
                  cell: (r) => r.status === 'ACTIVE' && can?.approve && (r.ncr && !['CLOSED', 'CANCELLED', 'DISPOSITIONED', 'VERIFICATION'].includes(r.ncr.status)
                    ? <span className="text-[11px] text-muted-foreground">{tx('Waits for the NCR')}</span>
                    : <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); setSignErr(null); setReleasing(r); }}>{tx('Release')}</Button>),
                },
              ]}
            />
          </Section>
        </TabsContent>

        <TabsContent value="points">
          <Section>
            <DataTable
              rows={d.holdPoints} empty={tx('No hold point waits for QC')} rowHref={(r) => `/station/traveler/${r.panel.id}`}
              columns={[
                { key: 'panel', header: tx('Unit'), cell: (r) => <div><Mono className="font-semibold">{r.panel.serialNo}</Mono><div className="text-xs text-muted-foreground">{r.panel.tag} · {r.panel.productionOrder.orderNo}</div></div> },
                { key: 'op', header: tx('Step'), cell: (r) => <span>{r.opNo} {pick(r)}</span> },
                { key: 'station', header: tx('Station'), cell: (r) => (r.station ? pick(r.station) : '—') },
                { key: 'by', header: tx('Work done by'), cell: (r) => (r.performedBy ? pick(r.performedBy) : '—') },
                { key: 'since', header: tx('Waiting since'), cell: (r) => <span className="text-xs">{fmtAgo(r.startedAt)}</span> },
                {
                  key: 'act', header: '', align: 'end',
                  cell: (r) => can?.verify && (r.performedById === me
                    ? <span className="text-[11px] text-muted-foreground">{tx('Verified by another person')}</span>
                    : <Button size="sm" onClick={(e) => { e.stopPropagation(); setSignErr(null); setVerifying(r); }}><Hand className="w-3.5 h-3.5" />{tx('Verify')}</Button>),
                },
              ]}
            />
          </Section>
        </TabsContent>

        <TabsContent value="iqc">
          <Section>
            <DataTable
              rows={d.iqc} empty={tx('Nothing waits for incoming inspection')}
              columns={[
                { key: 'code', header: tx('Lot or serial'), cell: (r) => <Mono className="font-semibold">{r.lotNo ?? r.serialNo}</Mono> },
                { key: 'item', header: tx('Item'), cell: (r) => <div><Mono>{r.item.itemNo}</Mono><div className="text-xs text-muted-foreground line-clamp-1">{pick(r.item, 'description')}</div></div> },
                { key: 'supplier', header: tx('Supplier'), cell: (r) => (r.supplier ? pick(r.supplier) : '—') },
                { key: 'since', header: tx('Received'), cell: (r) => <span className="text-xs">{fmtAgo(r.createdAt)}</span> },
                { key: 'act', header: '', align: 'end', cell: (r) => can?.iqc && <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); setInspecting(r); }}>{tx('Inspect')}</Button> },
              ]}
            />
          </Section>
        </TabsContent>

        <TabsContent value="rework">
          <Section>
            <DataTable
              rows={d.rework} empty={tx('No rework open')} rowHref={(r) => (r.ncrId ? `/quality/ncr/${r.ncrId}` : `/data/rework-orders/${r.id}`)}
              columns={[
                { key: 'reworkNo', header: tx('Rework'), cell: (r) => <Mono className="font-semibold">{r.reworkNo}</Mono> },
                { key: 'panel', header: tx('Unit'), cell: (r) => <Mono>{r.panel.serialNo}</Mono> },
                { key: 'order', header: tx('Work order'), cell: (r) => <Mono>{r.productionOrder?.orderNo ?? '—'}</Mono> },
                { key: 'ncr', header: tx('NCR'), cell: (r) => <Mono>{r.ncr?.ncrNo ?? '—'}</Mono> },
                { key: 'instruction', header: tx('Instruction'), cell: (r) => <span className="line-clamp-2 max-w-lg"><bdi>{r.instruction}</bdi></span> },
                { key: 'status', header: tx('Status'), cell: (r) => <StatusPill status={r.status} label={r.status === 'DONE' ? tx('Done, to verify') : undefined} /> },
              ]}
            />
          </Section>
        </TabsContent>

        <TabsContent value="capa">
          <Section>
            <DataTable
              rows={d.capas} rowHref={(r) => `/quality/capa/${r.id}`} empty={scope === 'open' ? tx('No CAPA open') : tx('No CAPA closed')}
              columns={[
                { key: 'capaNo', header: tx('CAPA'), cell: (r) => <Mono className="font-semibold">{r.capaNo}</Mono> },
                { key: 'title', header: tx('Problem'), cell: (r) => <span className="line-clamp-2 max-w-lg"><bdi>{r.title}</bdi></span> },
                { key: 'ncrs', header: tx('NCRs'), align: 'center', cell: (r) => r.ncrs || '—' },
                { key: 'actions', header: tx('Actions'), cell: (r) => r.actions.total ? <span className="text-xs">{tx('{{a}} of {{b}} done', { a: r.actions.total - r.actions.open, b: r.actions.total })}{r.actions.overdue ? <span className="text-rose-600"> · {tx('{{n}} overdue', { n: r.actions.overdue })}</span> : null}</span> : '—' },
                { key: 'owner', header: tx('Responsible'), cell: (r) => (r.owner ? pick(r.owner) : '—') },
                { key: 'due', header: tx('Due'), cell: (r) => <span className={cn(r.overdue && 'text-rose-600 font-medium')}>{fmtDate(r.dueDate)}</span> },
                { key: 'status', header: tx('Status'), cell: (r) => <StatusPill status={r.status} /> },
              ]}
            />
          </Section>
        </TabsContent>
      </Tabs>

      {dialog === 'ncr' && <RaiseNcrDialog onClose={() => setDialog(null)} />}
      {dialog === 'hold' && <PlaceHoldDialog allowed={can?.hold ?? []} onClose={() => setDialog(null)} />}
      {dialog === 'capa' && <NewCapaDialog onClose={() => setDialog(null)} />}
      {inspecting && <IqcDialog unit={inspecting} onClose={() => setInspecting(null)} />}

      <SignDialog
        open={!!releasing} onOpenChange={(o) => !o && setReleasing(null)}
        title={`${tx('Release hold')} ${releasing?.holdNo ?? ''}`}
        meaning={tx('I confirm the cause of this hold is resolved and the item may move on.')}
        busy={release.isPending} error={signErr}
        onSign={(pin) => release.mutate({ id: releasing!.id, pin }, { onError: (e) => setSignErr(refusal(e).title) })}
      />
      <SignDialog
        open={!!verifying} onOpenChange={(o) => !o && setVerifying(null)}
        title={`${tx('Verify hold point')} ${verifying ? `${verifying.panel.serialNo} · ${verifying.opNo}` : ''}`}
        meaning={tx('I verified this step against its checks and drawings; the work may go on.')}
        busy={verify.isPending} error={signErr}
        onSign={(pin) => verify.mutate({ id: verifying!.id, pin }, { onError: (e) => setSignErr(refusal(e).title) })}
      />
    </Page>
  );
}

function Count({ n }: { n: number }) {
  return n ? <span className="ms-1.5 rounded-full bg-muted px-1.5 text-[10px] font-semibold tabular-nums">{n}</span> : null;
}

function Pareto({ rows, total, tone = 'bg-rose-500' }: { rows: Array<{ key: string; label: string; count: number }>; total: number; tone?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => (
        <li key={r.key} className="text-xs">
          <div className="flex justify-between gap-2"><span className="truncate"><bdi>{r.label}</bdi></span><span className="tabular-nums text-muted-foreground">{r.count} · {Math.round((r.count / total) * 100)}%</span></div>
          <div className="mt-0.5 h-1.5 rounded-full bg-muted overflow-hidden"><div className={cn('h-full rounded-full', tone)} style={{ width: `${(r.count / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

/** Incoming inspection of one lot or serial: accept, accept on concession, or reject (an NCR is raised). */
function IqcDialog({ unit, onClose }: { unit: CentreIqc; onClose: () => void }) {
  const { tx, pick } = useTx();
  const [result, setResult] = useState<'PASSED' | 'CONCESSION' | 'FAILED'>('PASSED');
  const [note, setNote] = useState('');
  const needNote = result !== 'PASSED';
  const done = useAction(() => api.post(`/quality/iqc/${unit.id}`, { result, note: note.trim() || undefined }), {
    quiet: true, success: result === 'FAILED' ? tx('Rejected: an NCR is raised for the supplier') : tx('Released for use'), onDone: onClose,
  });
  const choices = [
    { value: 'PASSED', label: 'Accept', hint: 'It conforms: released for use' },
    { value: 'CONCESSION', label: 'Accept on concession', hint: 'Used as it is, with the reason recorded' },
    { value: 'FAILED', label: 'Reject', hint: 'Not used; an NCR is raised for the supplier' },
  ] as const;
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !done.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><PackageSearch className="w-5 h-5 text-brand-600" />{tx('Incoming inspection')} <Mono className="text-base">{unit.lotNo ?? unit.serialNo}</Mono></DialogTitle>
          <DialogDescription>{unit.item.itemNo} · {pick(unit.item, 'description')}{unit.supplier ? ` · ${pick(unit.supplier)}` : ''}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!needNote || note.trim()) done.mutate(); }}>
          <div className="grid gap-2 sm:grid-cols-3" role="radiogroup">
            {choices.map((o) => (
              <button key={o.value} type="button" role="radio" aria-checked={result === o.value} onClick={() => setResult(o.value)}
                className={cn('rounded-lg border px-3 py-2 text-start', result === o.value ? (o.value === 'FAILED' ? 'border-rose-600 bg-rose-600/10' : 'border-brand-600 bg-brand-600/10') : 'hover:bg-muted')}>
                <div className="text-sm font-medium">{tx(o.label)}</div><div className="mt-0.5 text-[11px] text-muted-foreground">{tx(o.hint)}</div>
              </button>
            ))}
          </div>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} dir="auto" placeholder={needNote ? tx('What was found (required)') : tx('Note (optional)')} />
          <ApiRefusal error={done.error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={done.isPending}>{tx('Cancel')}</Button>
            <Button type="submit" variant={result === 'FAILED' ? 'destructive' : 'default'} disabled={done.isPending || (needNote && !note.trim())}>{tx('Record the result')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

