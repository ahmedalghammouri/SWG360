'use client';

/**
 * Integrated quality inspection (client steps IQI-01..IQI-09) and customer tags.
 * Quality adds the customer tag number to each unit before it starts; at the end
 * of assembly the inspector checks the unit against the IQI checklist with photo
 * evidence, signs the result, and the Quality Supervisor approves it for FAT or
 * the failure becomes an NCR with a rework order.
 */
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Camera, Check, ClipboardCheck, FileSignature, Minus, ScanSearch, Tag, X } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { apiProblem, fmtDate, rowsOf, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Attachments } from '@/components/ui/attachments';
import { Empty, Facts, Kpi, Loading, Mono, Page, PageHeader, Pager, Section, SignDialog, StatusPill, usePaged } from '@/components/swg/ui';

type Any = Record<string, any>;

function Iqi() {
  const { tx } = useTx();
  const router = useRouter();
  const sp = useSearchParams();
  const has = useAuthStore((s) => s.hasPermission);
  const q = useQuery({ queryKey: ['iqi-queue'], queryFn: () => api.get<Any>('/floor/iqi') });
  const units = useQuery({ queryKey: ['tag-candidates'], queryFn: () => api.get('/data/panel-units', { params: { pageSize: 200, sort: 'serialNo:asc' } }).then((d) => rowsOf<Any>(d)) });
  const [tags, setTags] = useState<Record<string, string>>({});
  const start = useAction((panelId: string) => api.post<Any>(`/floor/panels/${panelId}/iqi`), { success: (r) => `${r.inspectionNo} ${tx('started')}`, onDone: (r) => router.replace(`/iqi?id=${r.id}`) });
  const tag = useAction((v: { id: string; tag: string }) => api.post(`/floor/panels/${v.id}/customer-tag`, { tag: v.tag }), { success: tx('Customer tag added') });

  const pList = usePaged<Any>(q.data?.inspections, 10);
  const pReady = usePaged<Any>(q.data?.ready, 10);
  const pUntagged = usePaged<Any>((units.data ?? []).filter((u) => !u.customerTagAt && ['PLANNED', 'RELEASED', 'KITTED'].includes(u.status) && u.jobNo), 10);
  if (q.isLoading) return <Page><Loading /></Page>;
  const list: Any[] = q.data?.inspections ?? [];
  const ready: Any[] = q.data?.ready ?? [];
  const id = sp.get('id') ?? list[0]?.id;
  const untagged = (units.data ?? []).filter((u) => !u.customerTagAt && ['PLANNED', 'RELEASED', 'KITTED'].includes(u.status) && u.jobNo);
  const canWrite = has('quality:write');

  return (
    <Page className="max-w-none">
      <PageHeader icon={ScanSearch} eyebrow={tx('Prove')} title={tx('Integrated quality inspection')}
        subtitle={tx('Customer tag before the unit starts; IQI checklist with photos at the end of assembly; supervisor approval for FAT')} />
      <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
        <Kpi label={tx('Units ready for IQI')} value={ready.length} tone={ready.length ? 'warn' : 'muted'} />
        <Kpi label={tx('Waiting for approval')} value={list.filter((i) => i.approvalStatus === 'PENDING' && i.result !== 'PENDING').length} tone="info" />
        <Kpi label={tx('Passed (last 30)')} value={list.filter((i) => i.result === 'PASS').length} tone="good" />
        <Kpi label={tx('Failed, NCR raised')} value={list.filter((i) => i.result === 'FAIL').length} tone="bad" />
      </div>

      <div className="grid gap-4 xl:grid-cols-[360px_1fr]">
        <div className="space-y-4">
          <Section title={tx('Ready for inspection')} bodyClassName="p-2">
            {!ready.length ? <Empty>{tx('No unit waiting for IQI')}</Empty> : <>{pReady.pageRows.map((u) => (
              <div key={u.id} className="flex items-center justify-between gap-2 px-2 py-2">
                <div><Mono className="font-semibold">{u.serialNo}</Mono> <span className="text-xs text-muted-foreground">{u.tag}</span></div>
                {canWrite && <Button size="sm" onClick={() => start.mutate(u.id)}><ClipboardCheck className="w-4 h-4" />{tx('Start IQI')}</Button>}
              </div>
            ))}<Pager paged={pReady} /></>}
          </Section>
          <Section title={tx('Inspections')} bodyClassName="p-2">
            {!list.length ? <Empty>{tx('No inspection yet')}</Empty> : <>{pList.pageRows.map((i) => (
              <button key={i.id} onClick={() => router.replace(`/iqi?id=${i.id}`)} className={cn('w-full text-start rounded-lg px-3 py-2 mb-1', i.id === id ? 'bg-brand-600/10 ring-1 ring-brand-600/40' : 'hover:bg-muted')}>
                <div className="flex items-center justify-between gap-2"><Mono className="font-semibold">{i.inspectionNo}</Mono><StatusPill status={i.result} /></div>
                <div className="text-xs text-muted-foreground mt-0.5"><Mono>{i.panel?.serialNo}</Mono> · {i.panel?.tag} · {fmtDate(i.startedAt)}{i.approvalStatus === 'PENDING' && i.result !== 'PENDING' ? ` · ${tx('awaiting approval')}` : ''}</div>
              </button>
            ))}<Pager paged={pList} /></>}
          </Section>
          <Section title={tx('Customer tags')} icon={Tag} subtitle={tx('Quality adds the customer tag before the unit starts')}>
            {!untagged.length ? <p className="text-sm text-muted-foreground">{tx('Every released unit has its customer tag')}</p> : (
              <ul className="space-y-2">
                {<>{pUntagged.pageRows.map((u) => (
                  <li key={u.id} className="flex items-center gap-2">
                    <Mono className="w-24 shrink-0">{u.serialNo}</Mono>
                    <Input className="h-8" placeholder="G26-009-SG-3xx" value={tags[u.id] ?? ''} onChange={(e) => setTags({ ...tags, [u.id]: e.target.value })} />
                    {canWrite && <Button size="sm" variant="outline" disabled={!tags[u.id]?.trim()} onClick={() => tag.mutate({ id: u.id, tag: tags[u.id].trim() })}>{tx('Add')}</Button>}
                  </li>
                ))}<Pager paged={pUntagged} /></>}
              </ul>
            )}
          </Section>
        </div>
        {id ? <Inspection id={id} /> : <Empty>{tx('Pick an inspection')}</Empty>}
      </div>
    </Page>
  );
}

function Inspection({ id }: { id: string }) {
  const { tx, pick } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const q = useQuery({ queryKey: ['iqi', id], queryFn: () => api.get<Any>(`/floor/iqi/${id}`) });
  const [signing, setSigning] = useState<null | 'decide' | 'approve' | 'reject'>(null);
  const [signErr, setSignErr] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [vals, setVals] = useState<Record<string, string>>({});
  const record = useAction((v: { fieldKey: string; result: 'PASS' | 'FAIL' | 'NA'; valueNum?: number }) => api.post(`/floor/iqi/${id}/record`, v));
  const decide = useAction((pin: string) => api.post<Any>(`/floor/iqi/${id}/decide`, { pin, note: note || undefined }), { quiet: true, success: (r) => `${tx('Result')}: ${tx(r?.result ?? '')}`, onDone: () => setSigning(null) });
  const approve = useAction((v: { approve: boolean; pin: string }) => api.post(`/floor/iqi/${id}/approve`, { ...v, note: note || undefined }), { quiet: true, success: tx('Supervisor decision recorded'), onDone: () => setSigning(null) });

  if (q.isLoading) return <Loading />;
  const i = q.data;
  if (!i) return <Empty>{tx('Pick an inspection')}</Empty>;
  const res = new Map<string, Any>((i.inspectionResults ?? []).map((r: Any) => [r.fieldKey, r]));
  const checklist: Any[] = i.checklist ?? [];
  const open = i.result === 'PENDING';
  const done = checklist.filter((c) => res.has(c.key)).length;
  const fails = (i.inspectionResults ?? []).filter((r: Any) => r.result === 'FAIL').length;

  return (
    <div className="space-y-4 min-w-0">
      <Section title={<span className="flex items-center gap-2"><Mono>{i.inspectionNo}</Mono><StatusPill status={i.result} /><StatusPill status={i.approvalStatus} label={`${tx('Approval')}: ${tx(i.approvalStatus === 'PENDING' ? 'Pending' : i.approvalStatus === 'APPROVED' ? 'Approved' : i.approvalStatus === 'REJECTED' ? 'Rejected' : 'Not required')}`} /></span>}
        actions={
          <div className="flex gap-2">
            {open && has('quality:write') && <Button size="sm" disabled={done < checklist.length} onClick={() => { setSignErr(null); setSigning('decide'); }}><FileSignature className="w-4 h-4" />{tx('Sign the result')}</Button>}
            {!open && i.approvalStatus === 'PENDING' && has('quality:approve') && (
              <>
                <Button size="sm" onClick={() => { setSignErr(null); setSigning('approve'); }}><Check className="w-4 h-4" />{i.result === 'PASS' ? tx('Approve for FAT') : tx('Confirm and issue NCR')}</Button>
                {i.result === 'PASS' && <Button size="sm" variant="outline" className="text-rose-700" onClick={() => { setSignErr(null); setSigning('reject'); }}><X className="w-4 h-4" />{tx('Reject')}</Button>}
              </>
            )}
          </div>
        }>
        <Facts cols={4} items={[
          [tx('Unit'), <Mono key="u">{i.panel?.serialNo}</Mono>],
          [tx('Customer tag'), i.panel?.tag ?? '—'],
          [tx('Inspector'), i.inspector?.name ?? '—'],
          [tx('Started'), fmtDate(i.startedAt, true)],
          [tx('Checklist'), `${done} / ${checklist.length}`],
          [tx('Failures'), fails],
          [tx('Photos'), <span key="p" className="inline-flex items-center gap-1"><Camera className="w-3.5 h-3.5" />{i.photos ?? 0}</span>],
          [tx('Approved by'), i.approvedBy ? `${i.approvedBy.name} · ${fmtDate(i.approvedAt, true)}` : '—'],
        ]} />
        {i.ncr && <p className="mt-3 text-sm text-rose-600">{tx('Non-conformance')} <Mono>{i.ncr.ncrNo}</Mono> · <StatusPill status={i.ncr.status} /></p>}
        {i.note && <p className="mt-2 text-sm text-muted-foreground">{i.note}</p>}
      </Section>

      <Section title={tx('IQI checklist')} icon={ClipboardCheck} subtitle={tx('Any failed item blocks FAT until the NCR and rework are closed')}>
        <ul className="divide-y">
          {checklist.map((c) => {
            const r = res.get(c.key);
            return (
              <li key={c.key} className="py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0"><div className="text-sm">{pick(c, 'label')}{c.measure && r?.valueNum != null && <Mono className="ms-2 text-xs">{r.valueNum} {c.measure}</Mono>}</div><Mono className="text-[11px] text-muted-foreground">{c.step} · {c.key}</Mono></div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {r && <StatusPill status={r.result} />}
                  {open && c.measure && has('quality:write') && <Input className="h-8 w-24" type="number" placeholder={c.measure} value={vals[c.key] ?? ''} onChange={(e) => setVals({ ...vals, [c.key]: e.target.value })} />}
                  {open && has('quality:write') && (
                    <>
                      <Button size="sm" variant={r?.result === 'PASS' ? 'default' : 'outline'} className={r?.result === 'PASS' ? '' : 'text-emerald-700'} onClick={() => record.mutate({ fieldKey: c.key, result: 'PASS', valueNum: c.measure && vals[c.key] ? Number(vals[c.key]) : undefined })}><Check className="w-4 h-4" /></Button>
                      <Button size="sm" variant={r?.result === 'FAIL' ? 'destructive' : 'outline'} className={r?.result === 'FAIL' ? '' : 'text-rose-700'} onClick={() => record.mutate({ fieldKey: c.key, result: 'FAIL', valueNum: c.measure && vals[c.key] ? Number(vals[c.key]) : undefined })}><X className="w-4 h-4" /></Button>
                      <Button size="sm" variant="outline" onClick={() => record.mutate({ fieldKey: c.key, result: 'NA' })}><Minus className="w-4 h-4" /></Button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {(open || i.approvalStatus === 'PENDING') && <Input className="mt-3" placeholder={tx('Note for the record')} value={note} onChange={(e) => setNote(e.target.value)} />}
      </Section>

      <Section title={tx('Inspection photographs')} icon={Camera} subtitle={tx('Photo evidence is required before the result can be signed (IQI-07)')}>
        <Attachments entityType="Inspection" entityId={id} category="EVIDENCE" accept="image/*" readOnly={!open || !has('quality:write')} />
      </Section>

      <SignDialog open={!!signing} onOpenChange={(v) => !v && setSigning(null)} title={`${i.inspectionNo} · ${i.panel?.serialNo ?? ''}`}
        meaning={signing === 'decide' ? tx('I inspected this unit against the IQI checklist; the results and photos are as recorded.')
          : signing === 'reject' ? tx('The inspection is not acceptable; the unit goes back for correction.')
            : i.result === 'PASS' ? tx('I reviewed the inspection and approve this unit for the factory acceptance test.') : tx('I confirm the failed inspection; an NCR is issued and the unit is held for rework.')}
        busy={decide.isPending || approve.isPending} error={signErr}
        onSign={(pin) => {
          const onError = (e: unknown) => setSignErr(apiProblem(e).message);
          if (signing === 'decide') decide.mutate(pin, { onError });
          else approve.mutate({ approve: signing === 'approve', pin }, { onError });
        }} />
    </div>
  );
}

export default function IqiPage() {
  return <Suspense fallback={<Loading />}><Iqi /></Suspense>;
}
