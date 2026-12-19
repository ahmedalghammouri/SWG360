'use client';

/**
 * One engineering change: the impact on every order and unit of the panel
 * type with the step each unit has reached, what happens to each unit, the
 * signed approval that holds and reworks, the new revision of the engineering
 * package, and the signed implementation that lets the floor go on.
 */
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Ban, Check, CircleDot, FileSignature, FileStack, GitPullRequest, History, Layers, PauseOctagon, Rocket, Save, Wrench } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAction } from '@/lib/actions';
import { useRefusal } from '@/lib/said';
import { fmtDate, humanize, useCrumb, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { SelectMenu } from '@/components/ui/select-menu';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Facts, Loading, Mono, Page, PageHeader, Problems, Section, SignDialog, StatusPill } from '@/components/swg/ui';
import { PinInput } from '@/components/swg/form-bits';
import { ApiRefusal } from '@/components/swg/refusal';
import { PackageDialog } from '@/components/orders/package-dialog';
import {
  DISPOSITION_HINT, DISPOSITION_LABEL, ECN_FLOW, ECN_STATUS_LABEL, ECN_TONE, STATE_LABEL, type Disposition, type Ecn,
} from '@/components/engineering/types';
import { InfoTip } from '@/components/swg/info-tip';

const ACTION_LABEL: Record<string, string> = {
  ECN_RAISE: 'Raised', ECN_REVIEW: 'Impact reviewed', ECN_APPROVE: 'Approved', ECN_IMPLEMENT: 'Implemented', ECN_CANCEL: 'Cancelled',
};

export default function EcnPage() {
  const { id } = useParams<{ id: string }>();
  const { tx, pick } = useTx();
  const refusal = useRefusal();
  const q = useQuery({ queryKey: ['ecn', id], queryFn: () => api.get<Ecn>(`/engineering/ecn/${id}`) });
  const e = q.data;
  useCrumb(id, e?.ecnNo);
  useCrumb('ecn', tx('Engineering changes'));

  const [choice, setChoice] = useState<Record<string, Disposition>>({});
  const [sign, setSign] = useState<null | 'approve' | 'implement'>(null);
  const [signErr, setSignErr] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [pkgOrder, setPkgOrder] = useState<string | null>(null);
  useEffect(() => { setChoice({}); }, [e?.status]);

  const changed = useMemo(() => {
    if (!e) return [];
    return e.orders.flatMap((o) => o.units).filter((u) => choice[u.id] && choice[u.id] !== u.disposition).map((u) => ({ panelId: u.id, disposition: choice[u.id] }));
  }, [e, choice]);
  const save = useAction(() => api.put<Ecn>(`/engineering/ecn/${id}/impact`, { units: changed }), { success: tx('Impact saved'), onDone: () => setChoice({}) });
  const approve = useAction((pin: string) => api.post<{ held: string[]; rework: string[]; ordersHeld: string[] }>(`/engineering/ecn/${id}/approve`, { pin }), {
    quiet: true, success: (r) => tx('Approved: {{h}} unit(s) held, {{r}} rework order(s), {{o}} order(s) held', { h: r.held.length, r: r.rework.length, o: r.ordersHeld.length }), onDone: () => setSign(null),
  });
  const implement = useAction((pin: string) => api.post<{ released: string[]; kept: string[] }>(`/engineering/ecn/${id}/implement`, { pin }), {
    quiet: true, success: (r) => tx('Implemented: {{n}} hold(s) lifted', { n: r.released.length }), onDone: () => setSign(null),
  });

  if (q.isLoading) return <Page><Loading /></Page>;
  if (q.error || !e) return <Page><Problems title={refusal(q.error).title} /></Page>;
  const step = e.status === 'CANCELLED' ? -1 : e.status === 'IMPLEMENTED' ? ECN_FLOW.length : ECN_FLOW.indexOf(e.status === 'DRAFT' ? 'IMPACT_REVIEW' : e.status);
  const units = e.orders.flatMap((o) => o.units);
  const plan = (d: Disposition) => units.filter((u) => (choice[u.id] ?? u.disposition) === d).length;

  return (
    <Page className="max-w-none">
      <PageHeader
        icon={GitPullRequest}
        eyebrow={<Link href="/engineering/ecn" className="hover:underline">{tx('Engineering changes')}</Link>}
        title={<span className="flex flex-wrap items-center gap-3"><Mono className="text-xl">{e.ecnNo}</Mono><StatusPill tone={ECN_TONE[e.status]} label={tx(ECN_STATUS_LABEL[e.status])} /></span>}
        subtitle={<bdi>{e.title}</bdi>}
        actions={
          <div className="flex flex-wrap gap-2">
            {e.can.cancel && <Button variant="outline" onClick={() => setCancelling(true)}><Ban className="w-4 h-4" />{tx('Cancel the change')}</Button>}
            {e.can.approve && <Button disabled={!!changed.length} title={changed.length ? tx('Save the impact first') : undefined} onClick={() => { setSignErr(null); setSign('approve'); }}><FileSignature className="w-4 h-4" />{tx('Approve the change')}</Button>}
            {e.can.implement && <Button disabled={!e.package.ready} onClick={() => { setSignErr(null); setSign('implement'); }}><Rocket className="w-4 h-4" />{tx('Implement')}</Button>}
          </div>
        }
      />

      {e.status === 'CANCELLED' ? (
        <Problems tone="warn" title={tx('Cancelled: {{reason}}', { reason: e.cancelledReason ?? '' })} />
      ) : (
        <ol className="flex items-center gap-1 overflow-x-auto">
          {ECN_FLOW.map((s, i) => (
            <li key={s} className="flex items-center gap-1 shrink-0">
              <span className={cn('flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium border', i < step ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300' : i === step ? 'bg-brand-600 text-white border-brand-600' : 'text-muted-foreground')}>
                {i < step ? <Check className="w-3 h-3" /> : <CircleDot className="w-3 h-3" />}{tx(ECN_STATUS_LABEL[s])}
              </span>
              {i < ECN_FLOW.length - 1 && <span className="w-6 h-px bg-border" />}
            </li>
          ))}
        </ol>
      )}

      <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
        <div className="space-y-4 min-w-0">
          <Section title={tx('The change')}>
            <Facts cols={3} items={[
              [tx('Panel type'), e.line ? <span key="l"><bdi>{e.line.tag}</bdi> <span className="text-xs text-muted-foreground">{e.line.salesOrder}</span></span> : '—'],
              [tx('Project'), e.project ? `${e.project.code} ${pick(e.project)}` : '—'],
              [tx('Raised'), <span key="r">{e.requestedBy ? pick(e.requestedBy) : '—'} · {fmtDate(e.createdAt, true)}{e.source ? ` · ${tx(humanize(e.source.type))}` : ''}</span>],
              [tx('Approved'), e.approvedAt ? `${e.approvedBy ? pick(e.approvedBy) : '—'} · ${fmtDate(e.approvedAt, true)}` : '—'],
              [tx('Effective from'), e.effectiveFrom ? fmtDate(e.effectiveFrom, true) : '—'],
              [tx('Implemented'), e.implementedAt ? `${e.implementedBy ? pick(e.implementedBy) : '—'} · ${fmtDate(e.implementedAt, true)}` : '—'],
            ]} />
            <div className="mt-4 grid gap-3 sm:grid-cols-2 text-sm">
              <div><div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">{tx('Why')}</div><p className="whitespace-pre-wrap"><bdi>{e.reason ?? '—'}</bdi></p></div>
              <div><div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">{tx('Instruction for units already built')}</div><p className="whitespace-pre-wrap"><bdi>{e.instruction ?? '—'}</bdi></p></div>
            </div>
          </Section>

          <Section
            title={tx('Impact')} icon={Layers}
            subtitle={tx('{{o}} order(s), {{u}} unit(s): {{s}} in work, {{sh}} shipped', { o: e.counts.orders, u: e.counts.units, s: e.counts.started, sh: e.counts.shipped })}
            actions={e.can.edit && changed.length ? <Button size="sm" disabled={save.isPending} onClick={() => save.mutate()}><Save className="w-4 h-4" />{tx('Save the impact')}</Button> : undefined}
            bodyClassName="p-0"
          >
            {e.can.edit && (
              <div className="flex flex-wrap gap-2 border-b px-4 py-2.5 text-xs">
                {(Object.keys(DISPOSITION_LABEL) as Disposition[]).map((d) => (
                  <span key={d} className="rounded-md border px-2 py-1" title={tx(DISPOSITION_HINT[d])}>{tx(DISPOSITION_LABEL[d])}: <b>{plan(d)}</b></span>
                ))}
                <span className="text-muted-foreground self-center">{tx('Approval holds every unit that is not used as is.')}</span>
              </div>
            )}
            {!e.orders.length ? <p className="px-4 py-6 text-sm text-muted-foreground">{tx('No open order of this panel type: the change reaches the next order entered for it.')}</p> : (
              <div className="divide-y">
                {e.orders.map((o) => (
                  <div key={o.id} className="px-4 py-3 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/orders?id=${o.id}`} className="hover:underline"><Mono className="font-semibold">{o.orderNo}</Mono></Link>
                      <StatusPill status={o.status} />
                      {o.bom && <span className="text-xs text-muted-foreground">{tx('BOM rev')} <Mono className="text-xs">{o.bom.revision}</Mono> <StatusPill status={o.bom.status} /></span>}
                      {o.hold && <StatusPill tone={o.hold.status === 'ACTIVE' ? 'bad' : 'muted'} label={`${o.hold.holdNo} ${tx(o.hold.status === 'ACTIVE' ? 'on hold' : 'released')}`} />}
                      <span className="flex-1" />
                      {e.can.editPackage && <Button size="sm" variant="outline" onClick={() => setPkgOrder(o.id)}><FileStack className="w-4 h-4" />{tx('New revision of the package')}</Button>}
                    </div>
                    {!o.units.length ? <p className="text-xs text-muted-foreground">{tx('Not released yet: no unit is built. On approval the order is held until the new package is approved.')}</p> : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead><tr className="text-[11px] uppercase tracking-wider text-muted-foreground">
                            <th className="text-start py-1.5 pe-3 font-semibold">{tx('Unit')}</th>
                            <th className="text-start py-1.5 pe-3 font-semibold">{tx('Where it stands')}</th>
                            <th className="text-start py-1.5 pe-3 font-semibold">{tx('Step reached')}</th>
                            <th className="text-start py-1.5 pe-3 font-semibold min-w-[200px]">{tx('What happens to it')}</th>
                            <th className="text-start py-1.5 pe-3 font-semibold">{tx('Rework')}</th>
                            <th className="text-start py-1.5 font-semibold">{tx('Hold')}</th>
                          </tr></thead>
                          <tbody>
                            {o.units.map((u) => {
                              const value = choice[u.id] ?? u.disposition;
                              return (
                                <tr key={u.id} className="border-t">
                                  <td className="py-2 pe-3"><Link href={`/station/traveler/${u.id}`} className="hover:underline"><Mono>{u.serialNo}</Mono></Link><span className="block text-xs text-muted-foreground"><bdi>{u.tag}</bdi></span></td>
                                  <td className="py-2 pe-3"><StatusPill tone={u.state === 'started' ? 'progress' : u.state === 'shipped' ? 'muted' : 'neutral'} label={tx(STATE_LABEL[u.state])} /><span className="block text-xs text-muted-foreground mt-0.5">{tx(humanize(u.status))}</span></td>
                                  <td className="py-2 pe-3 text-xs">
                                    <div>{tx('{{a}} of {{b}} steps done', { a: u.reached.done, b: u.reached.total })}</div>
                                    {u.reached.current ? <div className="text-muted-foreground">{tx('Now')}: {u.reached.current.opNo} {pick(u.reached.current)}</div>
                                      : u.reached.last ? <div className="text-muted-foreground">{tx('Last')}: {u.reached.last.opNo} {pick(u.reached.last)}</div> : null}
                                  </td>
                                  <td className="py-2 pe-3">
                                    {e.can.edit && u.allowed.length > 1 ? (
                                      <SelectMenu fullWidth size="sm" value={value} onValueChange={(v) => setChoice((c) => ({ ...c, [u.id]: v as Disposition }))}
                                        options={u.allowed.map((d) => ({ value: d, label: <span className="block py-0.5">{tx(DISPOSITION_LABEL[d])}{d === u.suggested && <span className="text-[11px] text-muted-foreground"> · {tx('proposed')}</span>}</span>, text: tx(DISPOSITION_LABEL[d]) }))} />
                                    ) : <span className={cn('text-sm', value !== 'USE_AS_IS' && 'font-medium')}>{tx(DISPOSITION_LABEL[value])}</span>}
                                  </td>
                                  <td className="py-2 pe-3 text-xs">{u.rework ? <span><Mono className="text-xs">{u.rework.reworkNo}</Mono> <StatusPill status={u.rework.status} />{u.rework.orderNo && <span className="block text-muted-foreground">{u.rework.orderNo}</span>}</span> : '—'}</td>
                                  <td className="py-2 text-xs">{u.hold ? <span><Mono className="text-xs">{u.hold.holdNo}</Mono> <StatusPill status={u.hold.status} /></span> : '—'}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            <div className="px-4 pb-3"><ApiRefusal error={save.error} /></div>
          </Section>

          {(e.status === 'APPROVED' || e.status === 'IMPLEMENTED') && (
            <Section title={tx('New revision')} icon={FileStack} info={e.status === 'APPROVED' ? tx('Enter the changed documents or BOM in the engineering package of the order and approve them for construction. Then implement the change.') : undefined}>
              {!e.package.revisions.length && !e.package.boms.length ? (
                <p className="text-sm text-muted-foreground">{tx('Nothing entered under this change yet.')}</p>
              ) : (
                <ul className="space-y-1.5 text-sm">
                  {e.package.revisions.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center gap-2"><Mono>{r.docNo}</Mono><span>{tx('rev')} <Mono>{r.revision}</Mono></span><StatusPill status={r.status} /><span className="text-xs text-muted-foreground"><bdi>{pick(r, 'title')}</bdi></span></li>
                  ))}
                  {e.package.boms.map((b) => <li key={b.orderNo} className="flex items-center gap-2"><span>{tx('BOM of')} <Mono>{b.orderNo}</Mono></span><span>{tx('rev')} <Mono>{b.revision}</Mono></span><StatusPill status="AFC" /></li>)}
                </ul>
              )}
              {e.status === 'APPROVED' && (
                <div className="mt-3">
                  {e.package.ready ? <Problems tone="good" title={tx('The new revision is approved for construction: the change can be implemented.')} />
                    : <Problems tone="warn" title={e.package.pending ? tx('{{n}} revision(s) wait for approval for construction', { n: e.package.pending }) : tx('No new revision is approved for construction yet')} />}
                  {!!e.counts.reworkOpen && <InfoTip className="self-start mt-1">{tx('Units waiting for their rework stay on hold after implementation until the rework is done.')}</InfoTip>}
                </div>
              )}
            </Section>
          )}
        </div>

        <div className="space-y-4">
          <Section title={tx('Holds and rework')} icon={PauseOctagon} bodyClassName="p-3">
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-lg border px-3 py-2"><div className="text-[11px] uppercase tracking-wider text-muted-foreground">{tx('On hold now')}</div><div className={cn('text-lg font-semibold', e.counts.held && 'text-rose-600')}>{e.counts.held}</div></div>
              <div className="rounded-lg border px-3 py-2"><div className="text-[11px] uppercase tracking-wider text-muted-foreground flex items-center gap-1"><Wrench className="w-3 h-3" />{tx('Rework open')}</div><div className="text-lg font-semibold">{e.counts.reworkOpen}</div></div>
            </div>
          </Section>
          <Section title={tx('Signatures')} icon={FileSignature} bodyClassName="p-3">
            {!e.signatures.length ? <p className="text-sm text-muted-foreground">{tx('Not signed yet')}</p> : (
              <ol className="space-y-2.5">{e.signatures.map((s) => (
                <li key={s.id} className="text-sm border-s-2 border-brand-600 ps-3">
                  <div className="font-medium">{s.by ? pick(s.by) : '—'} · {tx(humanize(s.meaning))}</div>
                  <div className="text-xs text-muted-foreground">{fmtDate(s.at, true)}{s.reason ? ` · ${s.reason}` : ''}</div>
                  <Mono className="text-[10px] text-muted-foreground">{s.recordHash.slice(0, 24)}…</Mono>
                </li>
              ))}</ol>
            )}
          </Section>
          <Section title={tx('History')} icon={History} bodyClassName="p-3">
            <ol className="space-y-2">{e.history.map((h) => (
              <li key={h.id} className="text-sm"><span className="font-medium">{tx(ACTION_LABEL[h.action] ?? humanize(h.action))}</span><span className="block text-xs text-muted-foreground">{h.by ? pick(h.by) : '—'} · {fmtDate(h.at, true)}</span></li>
            ))}</ol>
          </Section>
        </div>
      </div>

      <SignDialog
        open={!!sign} onOpenChange={(o) => !o && setSign(null)}
        title={sign === 'implement' ? `${tx('Implement')} ${e.ecnNo}` : `${tx('Approve')} ${e.ecnNo}`}
        meaning={sign === 'implement'
          ? tx('I confirm the new revision is approved for construction and release the units waiting for it.')
          : tx('I approve this engineering change and what it does to each unit: holds and rework orders are placed now.')}
        busy={approve.isPending || implement.isPending} error={signErr}
        onSign={(pin) => (sign === 'implement' ? implement : approve).mutate(pin, { onError: (x) => setSignErr(refusal(x).title) })}
      />
      {cancelling && <CancelEcnDialog ecn={e} onClose={() => setCancelling(false)} />}
      {pkgOrder && <PackageDialog orderId={pkgOrder} onClose={() => setPkgOrder(null)} />}
    </Page>
  );
}

function CancelEcnDialog({ ecn, onClose }: { ecn: Ecn; onClose: () => void }) {
  const { tx } = useTx();
  const [reason, setReason] = useState('');
  const [pin, setPin] = useState('');
  const signed = ecn.status === 'APPROVED';
  const cancel = useAction(() => api.post(`/engineering/ecn/${ecn.id}/cancel`, { reason: reason.trim(), pin: signed ? pin : undefined }), { quiet: true, success: tx('Change cancelled'), onDone: onClose });
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !cancel.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Ban className="w-4 h-4 text-rose-600" />{tx('Cancel')} {ecn.ecnNo}</DialogTitle>
          <DialogDescription>{signed ? tx('The change is approved: its holds are lifted and the rework orders nobody has started are cancelled. Signed with your PIN.') : tx('The change goes no further. Nothing on the floor was held for it yet.')}</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(x) => { x.preventDefault(); if (reason.trim() && (!signed || pin)) cancel.mutate(); }}>
          <Textarea rows={3} autoFocus value={reason} onChange={(x) => setReason(x.target.value)} maxLength={500} dir="auto" placeholder={tx('Why the change is cancelled')} />
          {signed && <PinInput value={pin} onChange={setPin} placeholder={tx('Signature PIN')} />}
          <ApiRefusal error={cancel.error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={cancel.isPending}>{tx('Keep it')}</Button>
            <Button type="submit" variant="destructive" disabled={cancel.isPending || !reason.trim() || (signed && !pin)}>{tx('Cancel the change')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
