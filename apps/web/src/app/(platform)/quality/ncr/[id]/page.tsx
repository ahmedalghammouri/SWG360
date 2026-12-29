'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertOctagon, Ban, Check, CircleDot, ClipboardCheck, Eye, FileSignature, PauseOctagon, Tags, Wrench } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { fmtDate, humanize, useCrumb, useTx } from '@/lib/swg';
import { useRefusal } from '@/lib/said';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { SelectMenu } from '@/components/ui/select-menu';
import { Facts, Loading, Mono, Page, PageHeader, Problems, Section, SignDialog, StatusPill } from '@/components/swg/ui';
import { ApiRefusal } from '@/components/swg/refusal';
import { CancelNcrDialog, NewCapaDialog, useQualityForm } from '@/components/quality/quality-dialogs';
import { SEVERITIES, SOURCE_LABEL } from '@/components/quality/types';

type Any = Record<string, any>;
const FLOW = ['OPEN', 'DISPOSITIONED', 'IN_REWORK', 'VERIFICATION', 'CLOSED'];
const DISPOSITIONS = ['REWORK', 'REPAIR', 'USE_AS_IS', 'CONCESSION', 'RETURN_TO_VENDOR', 'SCRAP'];

export default function NcrPage() {
  const { id } = useParams<{ id: string }>();
  const { tx, pick } = useTx();
  const refusal = useRefusal();
  const has = useAuthStore((s) => s.hasPermission);
  const q = useQuery({ queryKey: ['ncr', id], queryFn: () => api.get<Any>(`/quality/ncr/${id}`) });
  useCrumb(id, q.data?.ncrNo);

  const [disp, setDisp] = useState('REWORK');
  const [note, setNote] = useState('');
  const [instruction, setInstruction] = useState('');
  const [capa, setCapa] = useState(false);
  const [sign, setSign] = useState<null | 'disposition' | 'close'>(null);
  const [signErr, setSignErr] = useState<string | null>(null);
  const [reworkNote, setReworkNote] = useState('');
  const [cost, setCost] = useState('');
  const [dialog, setDialog] = useState<null | 'cancel' | 'capa'>(null);
  const form = useQualityForm();

  const classify = useAction((v: { severity?: string; defectCodeId?: string | null }) => api.patch(`/quality/ncr/${id}`, v), { quiet: true, success: tx('Saved') });
  const dispose = useAction((pin: string) => api.post(`/quality/ncr/${id}/disposition`, { disposition: disp, note, instruction: instruction || undefined, capa, pin }), { success: tx('Disposition signed'), quiet: true, onDone: () => setSign(null) });
  const close = useAction((pin: string) => api.post<{ holdsReleased: number }>(`/quality/ncr/${id}/close`, { pin, costSar: cost.trim() && Number(cost) >= 0 ? Number(cost) : undefined }), { success: (r) => `${tx('NCR closed')} · ${r.holdsReleased} ${tx('holds released')}`, quiet: true, onDone: () => setSign(null) });
  const finishRework = useAction((rwId: string) => api.post(`/quality/rework/${rwId}/complete`, { note: reworkNote || undefined }), { success: tx('Rework done, waiting for verification') });

  if (q.isLoading) return <Page><Loading /></Page>;
  if (q.error || !q.data) return <Page><Problems title={refusal(q.error).title} /></Page>;
  const n = q.data;
  const step = n.status === 'CLOSED' ? 4 : FLOW.indexOf(n.status === 'UNDER_REVIEW' ? 'OPEN' : n.status);
  const canApprove = has('quality:approve');
  const open = !['CLOSED', 'CANCELLED'].includes(n.status);
  const reworkOpen = (n.reworkOrders ?? []).some((r: Any) => ['OPEN', 'IN_PROGRESS'].includes(r.status));

  return (
    <Page>
      <PageHeader
        icon={AlertOctagon}
        eyebrow={<Link href="/quality" className="hover:underline">{tx('Quality control centre')}</Link>}
        title={<span className="flex items-center gap-3"><Mono className="text-xl">{n.ncrNo}</Mono><StatusPill status={n.severity} /><StatusPill status={n.status} /></span>}
        subtitle={<bdi>{n.title}</bdi>}
        actions={
          <div className="flex gap-2">
            {has('quality:write') && !n.capa && n.status !== 'CANCELLED' && <Button variant="outline" onClick={() => setDialog('capa')}><ClipboardCheck className="w-4 h-4" />{tx('Open a CAPA')}</Button>}
            {canApprove && open && !n.disposition && <Button variant="outline" onClick={() => setDialog('cancel')}><Ban className="w-4 h-4" />{tx('Cancel the NCR')}</Button>}
          </div>
        }
      />

      <ol className="flex items-center gap-1 overflow-x-auto">
        {FLOW.map((s, i) => (
          <li key={s} className="flex items-center gap-1 shrink-0">
            <span className={cn('flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium border', i < step ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300' : i === step ? 'bg-brand-600 text-white border-brand-600' : 'text-muted-foreground')}>
              {i < step ? <Check className="w-3 h-3" /> : <CircleDot className="w-3 h-3" />}{tx(humanize(s))}
            </span>
            {i < FLOW.length - 1 && <span className="w-6 h-px bg-border" />}
          </li>
        ))}
      </ol>

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <Section title={tx('Nonconformance')}>
            <p className="text-sm mb-4 whitespace-pre-wrap"><bdi>{n.description}</bdi></p>
            <Facts items={[
              [tx('Found at'), tx(SOURCE_LABEL[n.source] ?? humanize(n.source))],
              [tx('Panel'), n.panel ? <Link className="hover:underline" href={`/station/traveler/${n.panel.id}`}><Mono>{n.panel.serialNo}</Mono> {n.panel.tag}</Link> : '—'],
              [tx('Operation'), n.operation ? `${n.operation.opNo} ${n.operation.name}` : '—'],
              [tx('Material'), n.inventoryUnit ? <span><Mono>{n.inventoryUnit.lotNo ?? n.inventoryUnit.serialNo}</Mono> {n.inventoryUnit.item?.itemNo}</span> : n.item?.itemNo ?? '—'],
              [tx('Supplier'), n.supplier?.name ?? '—'],
              [tx('Defect code'), n.defectCode ? `${n.defectCode.code} ${n.defectCode.name}` : '—'],
              [tx('Test result'), n.testResult ? <span>{n.testResult.testPlanItem?.clause} {n.testResult.testPlanItem?.name}: <b>{n.testResult.valueNum ?? n.testResult.valueText}</b> {n.testResult.testPlanItem?.unit} · <Link className="hover:underline" href={`/test/runs/${n.testResult.testRunId}`}><Mono>{n.testResult.testRun?.runNo}</Mono></Link></span> : '—'],
              [tx('Raised by'), <span key="r">{n.raisedBy ? pick(n.raisedBy) : '—'} · {fmtDate(n.createdAt, true)}</span>],
              [tx('CAPA'), n.capa ? <Link className="hover:underline" href={`/quality/capa/${n.capa.id}`}><Mono>{n.capa.capaNo}</Mono> <StatusPill status={n.capa.status} /></Link> : '—'],
            ]} cols={2} />
          </Section>

          {open && !n.disposition && has('quality:write') && (
            <Section title={tx('Classification')} icon={Tags}>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1.5">{tx('Severity')}</div>
                  <div className="flex gap-2">{SEVERITIES.map((s) => (
                    <button key={s.value} disabled={classify.isPending} onClick={() => s.value !== n.severity && classify.mutate({ severity: s.value })} className={cn('rounded-lg border px-3 py-1.5 text-sm', n.severity === s.value ? 'border-brand-600 bg-brand-600/10 font-semibold' : 'hover:bg-muted')}>{tx(s.label)}</button>
                  ))}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1.5">{tx('Defect code')}</div>
                  <SelectMenu fullWidth size="md" value={n.defectCodeId ?? ''} disabled={!form.data?.defectCodes.length || classify.isPending} onValueChange={(v) => classify.mutate({ defectCodeId: v || null })} placeholder={tx('Pick a defect code')}
                    options={[{ value: '', label: tx('None') }, ...(form.data?.defectCodes ?? []).map((c) => ({ value: c.id, label: `${c.code} · ${pick(c)}`, text: c.code }))]} />
                </div>
              </div>
              <div className="mt-3"><ApiRefusal error={classify.error} /></div>
            </Section>
          )}

          {!!n.visionFindings?.length && (
            <Section title={tx('AI vision evidence')} icon={Eye}>
              <ul className="space-y-1 text-sm">{n.visionFindings.map((f: Any) => <li key={f.id} className="flex justify-between"><span>{f.label}</span><span className="text-muted-foreground">{Math.round(f.confidence * 100)}% · {f.confirmed ? tx('confirmed by QC') : tx('not reviewed')}</span></li>)}</ul>
            </Section>
          )}

          {(n.disposition || open) && (
            <Section title={tx('Disposition')} icon={FileSignature}>
              {n.disposition ? (
                <Facts items={[
                  [tx('Decision'), <b key="d">{tx(humanize(n.disposition))}</b>],
                  [tx('By'), `${n.dispositionBy ? pick(n.dispositionBy) : '—'} · ${fmtDate(n.dispositionAt, true)}`],
                  [tx('Note'), n.dispositionNote ?? '—'],
                  [tx('CAPA'), n.capa ? <Link className="hover:underline" href={`/quality/capa/${n.capa.id}`}><Mono>{n.capa.capaNo}</Mono></Link> : tx('Not required')],
                ]} cols={2} />
              ) : canApprove ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    {DISPOSITIONS.map((d) => (
                      <button key={d} onClick={() => setDisp(d)} className={cn('rounded-lg border px-3 py-1.5 text-sm', disp === d ? 'border-brand-600 bg-brand-600/10 font-semibold' : 'hover:bg-muted')}>{tx(humanize(d))}</button>
                    ))}
                  </div>
                  <Textarea rows={2} placeholder={tx('Why this decision')} value={note} onChange={(e) => setNote(e.target.value)} />
                  {(disp === 'REWORK' || disp === 'REPAIR') && <Textarea rows={2} placeholder={tx('Rework instruction for the floor')} value={instruction} onChange={(e) => setInstruction(e.target.value)} />}
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-600" checked={capa} onChange={(e) => setCapa(e.target.checked)} />{tx('Open a CAPA to remove the root cause')}</label>
                  <Button disabled={!note.trim()} onClick={() => { setSignErr(null); setSign('disposition'); }}><FileSignature className="w-4 h-4" />{tx('Sign disposition')}</Button>
                </div>
              ) : <p className="text-sm text-muted-foreground">{tx('Waiting for the quality manager to decide.')}</p>}
            </Section>
          )}

          {!!n.reworkOrders?.length && (
            <Section title={tx('Rework')} icon={Wrench}>
              <div className="space-y-3">
                {n.reworkOrders.map((r: Any) => (
                  <div key={r.id} className="rounded-lg border p-3">
                    <div className="flex items-center justify-between gap-2"><Mono className="font-semibold">{r.reworkNo}</Mono><StatusPill status={r.status} /></div>
                    <p className="text-sm mt-1">{r.instruction}</p>
                    {['OPEN', 'IN_PROGRESS'].includes(r.status) && has('production:execute') && (
                      <div className="mt-2 flex gap-2">
                        <Textarea rows={1} className="min-h-9" placeholder={tx('What was done')} value={reworkNote} onChange={(e) => setReworkNote(e.target.value)} />
                        <Button variant="outline" disabled={finishRework.isPending} onClick={() => finishRework.mutate(r.id)}>{tx('Rework done')}</Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </Section>
          )}

          {open && n.disposition && canApprove && (
            <Section title={tx('Verify and close')} info={tx('Closing signs the verification and releases every hold this NCR placed.')}>
              {reworkOpen
                ? <Problems tone="warn" title={tx('Rework is not finished yet')} />
                : (
                  <div className="flex flex-wrap items-end justify-end gap-3">
                    <label className="text-xs text-muted-foreground">
                      <span className="block mb-1">{tx('Direct cost of this nonconformance, SAR (optional)')}</span>
                      <Input type="number" min={0} inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0" className="h-9 w-40" />
                    </label>
                    <Button onClick={() => { setSignErr(null); setSign('close'); }}><Check className="w-4 h-4" />{tx('Close NCR')}</Button>
                  </div>
                )}
            </Section>
          )}
        </div>

        <div className="space-y-4">
          <Section title={tx('Holds')} icon={PauseOctagon} bodyClassName="p-3">
            {!n.holds?.length ? <p className="text-sm text-muted-foreground">{tx('No hold placed')}</p> : (
              <ul className="space-y-2">{n.holds.map((h: Any) => (
                <li key={h.id} className="text-sm"><div className="flex justify-between"><Mono>{h.holdNo}</Mono><StatusPill status={h.status} /></div><div className="text-xs text-muted-foreground">{tx(humanize(h.target))} · {h.reason}</div></li>
              ))}</ul>
            )}
          </Section>
          <Section title={tx('Signatures')} icon={FileSignature} bodyClassName="p-3">
            {!n.signatures?.length ? <p className="text-sm text-muted-foreground">{tx('Not signed yet')}</p> : (
              <ol className="space-y-2.5">{n.signatures.map((s: Any) => (
                <li key={s.id} className="text-sm border-s-2 border-brand-600 ps-3">
                  <div className="font-medium">{s.user ? pick(s.user) : '—'} · {tx(humanize(s.meaning))}</div>
                  <div className="text-xs text-muted-foreground">{fmtDate(s.signedAt, true)}{s.reason ? ` · ${s.reason}` : ''}</div>
                  <Mono className="text-[10px] text-muted-foreground">{String(s.recordHash ?? '').slice(0, 24)}…</Mono>
                </li>
              ))}</ol>
            )}
          </Section>
          {!!n.correctiveActions?.length && (
            <Section title={tx('Corrective actions')} bodyClassName="p-3">
              <ul className="space-y-1.5 text-sm">{n.correctiveActions.map((a: Any) => <li key={a.id} className="flex justify-between gap-2"><span>{a.title}</span><StatusPill status={a.status} /></li>)}</ul>
            </Section>
          )}
        </div>
      </div>

      {dialog === 'cancel' && <CancelNcrDialog ncr={{ id: n.id, ncrNo: n.ncrNo, holds: n.holds }} onClose={() => setDialog(null)} />}
      {dialog === 'capa' && <NewCapaDialog ncrs={[{ id: n.id, ncrNo: n.ncrNo, title: n.title }]} onClose={() => setDialog(null)} />}

      <SignDialog
        open={!!sign} onOpenChange={(o) => !o && setSign(null)}
        title={sign === 'close' ? `${tx('Close')} ${n.ncrNo}` : `${tx('Disposition')}: ${tx(humanize(disp))}`}
        meaning={sign === 'close' ? tx('I verified the correction and approve closing this nonconformance.') : tx('I approve this disposition of the nonconforming product.')}
        busy={dispose.isPending || close.isPending} error={signErr}
        onSign={(pin) => (sign === 'close' ? close : dispose).mutate(pin, { onError: (e) => setSignErr(refusal(e).title) })}
      />
    </Page>
  );
}

