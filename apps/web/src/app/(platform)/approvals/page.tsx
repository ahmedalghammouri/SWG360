'use client';

/**
 * Stage approvals and shift handover. A department leader or supervisor approves
 * a completed stage before the next department may start (UC-016/017; e.g. LVC-07,
 * AFL-08, PCA-07), and every shift hands over its open points, issues and safety
 * notes to the next one, which acknowledges them.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRightLeft, Check, ClipboardSignature, Plus, Trash2, X } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { apiProblem, fmtAgo, fmtDate, useTx } from '@/lib/swg';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { SelectMenu } from '@/components/ui/select-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Empty, Kpi, Loading, Mono, Page, PageHeader, Pager, Section, SignDialog, StatusPill, usePaged } from '@/components/swg/ui';

type Any = Record<string, any>;
const DEPTS = ['MECHANICAL', 'ELECTRICAL', 'COPPER', 'QUALITY', 'SHIPPING', 'WAREHOUSE'];
const human = (s?: string | null) => (s ?? '').replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

export default function ApprovalsPage() {
  const { tx, pick } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const approvals = useQuery({ queryKey: ['approvals'], queryFn: () => api.get<Any[]>('/floor/approvals') });
  const handovers = useQuery({ queryKey: ['handovers'], queryFn: () => api.get<Any[]>('/floor/handovers') });
  const [signing, setSigning] = useState<{ op: Any; approve: boolean } | null>(null);
  const [note, setNote] = useState('');
  const [signErr, setSignErr] = useState<string | null>(null);

  const [dept, setDept] = useState('MECHANICAL');
  const [fromShift, setFromShift] = useState('Day 07:00-17:00');
  const [toShift, setToShift] = useState('Day 07:00-17:00 (next day)');
  const [summary, setSummary] = useState('');
  const [safety, setSafety] = useState('');
  const [items, setItems] = useState<Array<{ kind: string; description: string }>>([{ kind: 'OUTSTANDING', description: '' }]);

  const decide = useAction((v: { id: string; approve: boolean; pin: string; note?: string }) => api.post(`/floor/ops/${v.id}/approve`, v), { quiet: true, success: tx('Approval recorded'), onDone: () => { setSigning(null); setNote(''); } });
  const ack = useAction((id: string) => api.post(`/floor/handovers/${id}/ack`), { success: tx('Handover acknowledged') });
  const create = useAction(() => api.post('/floor/handovers', { department: dept, fromShift, toShift, summary: summary || undefined, safetyNotes: safety || undefined, items: items.filter((i) => i.description.trim()) }), {
    success: tx('Handover recorded'), onDone: () => { setSummary(''); setSafety(''); setItems([{ kind: 'OUTSTANDING', description: '' }]); },
  });

  const pPend = usePaged<Any>(approvals.data, 10);
  const pHs = usePaged<Any>(handovers.data, 10);
  if (approvals.isLoading) return <Page><Loading /></Page>;
  const pend = approvals.data ?? [];
  const hs = handovers.data ?? [];
  const canApprove = has('production:approve');

  return (
    <Page>
      <PageHeader icon={ClipboardSignature} eyebrow={tx('Build')} title={tx('Approvals and shift handover')}
        subtitle={tx('A completed stage is released to the next department only after its leader approves it')} />
      <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
        <Kpi label={tx('Stages waiting for approval')} value={pend.length} tone={pend.length ? 'warn' : 'good'} />
        <Kpi label={tx('Oldest waiting')} value={pend[0]?.completedAt ? fmtAgo(pend[0].completedAt) : '—'} />
        <Kpi label={tx('Handovers open')} value={hs.filter((h) => h.status === 'OPEN').length} tone="info" />
        <Kpi label={tx('Open points handed over')} value={hs.reduce((a, h) => a + (h.shiftHandoverItems ?? []).filter((i: Any) => !i.isClosed).length, 0)} />
      </div>

      <Tabs defaultValue="approvals">
        <TabsList>
          <TabsTrigger value="approvals">{tx('Stage approvals')} {pend.length ? `(${pend.length})` : ''}</TabsTrigger>
          <TabsTrigger value="handover">{tx('Shift handover')}</TabsTrigger>
        </TabsList>

        <TabsContent value="approvals">
          <Section title={tx('Waiting for approval')} subtitle={tx('Next department cannot start until the stage is approved')}>
            {!pend.length ? <Empty>{tx('Nothing waiting for approval')}</Empty> : (
              <ul className="divide-y">
                {<>{pPend.pageRows.map((o) => (
                  <li key={o.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <Mono className="font-semibold">{o.panel?.serialNo}</Mono>{o.panel?.tag && <span className="text-muted-foreground">{o.panel.tag}</span>}
                        <Mono className="text-muted-foreground">{o.opNo}</Mono><span className="font-medium">{pick(o)}</span>
                        {o.clientStep && <Mono className="text-[11px] text-muted-foreground">{o.clientStep}</Mono>}
                      </div>
                      <div className="text-xs text-muted-foreground mt-0.5">
                        {pick(o.stage)} · {tx(human(o.department))} · {tx('done by')} {o.performedBy?.name ?? '—'} · {fmtDate(o.completedAt, true)} · {o.actualMinutes ?? '—'}/{o.stdMinutes ?? '—'} {tx('min')}
                      </div>
                    </div>
                    {canApprove && (
                      <div className="flex gap-2">
                        <Button size="sm" onClick={() => { setSignErr(null); setSigning({ op: o, approve: true }); }}><Check className="w-4 h-4" />{tx('Approve and release')}</Button>
                        <Button size="sm" variant="outline" className="text-rose-700" onClick={() => { setSignErr(null); setSigning({ op: o, approve: false }); }}><X className="w-4 h-4" />{tx('Return')}</Button>
                      </div>
                    )}
                  </li>
                ))}<Pager paged={pPend} /></>}
              </ul>
            )}
          </Section>
        </TabsContent>

        <TabsContent value="handover" className="space-y-4">
          {has('production:execute') && (
            <Section title={tx('New handover')} icon={ArrowRightLeft}>
              <div className="grid gap-3 md:grid-cols-3">
                <SelectMenu size="md" value={dept} onValueChange={setDept} options={DEPTS.map((d) => ({ value: d, label: tx(human(d)) }))} />
                <Input value={fromShift} onChange={(e) => setFromShift(e.target.value)} placeholder={tx('From shift')} />
                <Input value={toShift} onChange={(e) => setToShift(e.target.value)} placeholder={tx('To shift')} />
                <Textarea rows={2} className="md:col-span-2" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder={tx('Summary of the shift')} />
                <Textarea rows={2} value={safety} onChange={(e) => setSafety(e.target.value)} placeholder={tx('Safety notes')} />
              </div>
              <div className="mt-3 space-y-2">
                {items.map((it, i) => (
                  <div key={i} className="flex gap-2">
                    <SelectMenu size="md" value={it.kind} onValueChange={(v) => setItems(items.map((x, j) => (j === i ? { ...x, kind: v } : x)))} options={['OUTSTANDING', 'ISSUE', 'FOLLOW_UP'].map((k) => ({ value: k, label: tx(human(k)) }))} />
                    <Input className="flex-1" value={it.description} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} placeholder={tx('Open point')} />
                    <Button size="icon" variant="ghost" onClick={() => setItems(items.filter((_, j) => j !== i))}><Trash2 className="w-4 h-4" /></Button>
                  </div>
                ))}
                <div className="flex justify-between">
                  <Button size="sm" variant="ghost" onClick={() => setItems([...items, { kind: 'OUTSTANDING', description: '' }])}><Plus className="w-4 h-4" />{tx('Add point')}</Button>
                  <Button disabled={create.isPending || (!summary.trim() && !items.some((i) => i.description.trim()))} onClick={() => create.mutate()}>{tx('Hand over')}</Button>
                </div>
              </div>
            </Section>
          )}
          <Section title={tx('Handovers')}>
            {!hs.length ? <Empty>{tx('No handover yet')}</Empty> : (
              <ul className="space-y-3">
                {<>{pHs.pageRows.map((h) => (
                  <li key={h.id} className="rounded-lg border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-sm"><Mono className="font-semibold">{h.handoverNo}</Mono><StatusPill status={h.status} />{tx(human(h.department))} · {h.fromShift} → {h.toShift} · {fmtDate(h.shiftDate)}</div>
                      {h.status === 'OPEN' && has('production:execute') && <Button size="sm" variant="outline" onClick={() => ack.mutate(h.id)}>{tx('Acknowledge')}</Button>}
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">{tx('Handed by')} {h.handedBy?.name}{h.receivedBy ? ` · ${tx('received by')} ${h.receivedBy.name} ${fmtDate(h.receivedAt, true)}` : ''}</div>
                    {h.summary && <p className="text-sm mt-2">{h.summary}</p>}
                    {h.safetyNotes && <p className="text-sm mt-1 text-amber-700 dark:text-amber-300">⚠ {h.safetyNotes}</p>}
                    {!!h.shiftHandoverItems?.length && (
                      <ul className="mt-2 space-y-1 text-sm">
                        {h.shiftHandoverItems.map((i: Any, k: number) => (
                          <li key={k} className="flex items-center gap-2"><StatusPill status={i.kind === 'ISSUE' ? 'OPEN' : 'PENDING'} label={tx(human(i.kind))} />{i.description}{i.panel?.serialNo && <Mono className="text-xs text-muted-foreground">{i.panel.serialNo}</Mono>}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}<Pager paged={pHs} /></>}
              </ul>
            )}
          </Section>
        </TabsContent>
      </Tabs>

      <SignDialog open={!!signing} onOpenChange={(v) => !v && setSigning(null)}
        title={signing ? `${signing.approve ? tx('Approve') : tx('Return')} ${signing.op.panel?.serialNo} · ${signing.op.opNo}` : ''}
        meaning={signing?.approve ? tx('I checked this stage: the work, checks and records are complete. Release it to the next department.') : tx('This stage is not acceptable and goes back to the crew for correction.')}
        busy={decide.isPending} error={signErr}
        onSign={(pin) => signing && decide.mutate({ id: signing.op.id, approve: signing.approve, pin, note: note || undefined }, { onError: (e) => setSignErr(apiProblem(e).message) })} />
    </Page>
  );
}
