'use client';

/**
 * One CAPA from problem to closure: the root cause, the actions with their
 * owners and due dates, the NCRs it answers, and the signed check that the
 * actions worked. Its status follows what is written down.
 */
import Link from 'next/link';
import { useParams } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Ban, Check, CircleDot, ClipboardCheck, FileSignature, History, Link2, Loader2, Plus, Unlink } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { useRefusal } from '@/lib/said';
import { fmtDate, humanize, useCrumb, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { SelectMenu } from '@/components/ui/select-menu';
import { Field } from '@/components/swg/form-bits';
import { Facts, Loading, Mono, Page, PageHeader, Problems, Section, SignDialog, StatusPill } from '@/components/swg/ui';
import { ApiRefusal } from '@/components/swg/refusal';
import { useQualityForm } from '@/components/quality/quality-dialogs';
import { CAPA_FLOW, CAPA_STEP, SOURCE_LABEL } from '@/components/quality/types';

type Person = { id: string; name: string; nameAr: string | null } | null;
interface CapaAction { id: string; title: string; status: string; dueDate: string | null; completedAt: string | null; ownerId: string | null; owner: Person; verifiedBy: Person; overdue: boolean }
interface Capa {
  id: string; capaNo: string; title: string; problem: string | null; rootCause: string | null; status: string; dueDate: string | null; closedAt: string | null; effectivenessCheck: string | null; createdAt: string;
  ownerId: string | null; owner: Person; overdue: boolean;
  ncrs: Array<{ id: string; ncrNo: string; title: string; status: string; severity: string; source: string; createdAt: string; panel: { serialNo: string } | null; defectCode: { code: string; name: string; nameAr: string | null } | null }>;
  correctiveActions: CapaAction[];
  signatures: Array<{ id: string; meaning: string; signedAt: string; reason: string | null; recordHash: string; user: { name: string; nameAr: string | null } }>;
  history: Array<{ action: string; at: string; by: Person; after: Record<string, unknown> | null }>;
  can: { edit: boolean; act: boolean; close: boolean };
}

const HISTORY_LABEL: Record<string, string> = {
  CAPA_OPEN: 'Opened', CAPA_UPDATE: 'Changed', CAPA_LINK_NCR: 'NCR linked', CAPA_UNLINK_NCR: 'NCR unlinked', CAPA_ACTION_ADD: 'Action added', CAPA_ACTION_DONE: 'Action done', CAPA_ACTION_CANCEL: 'Action cancelled', CAPA_CLOSE: 'Closed',
};

export default function CapaPage() {
  const { id } = useParams<{ id: string }>();
  const { tx, pick } = useTx();
  const me = useAuthStore((s) => s.user?.id);
  const refusal = useRefusal();
  const q = useQuery({ queryKey: ['capa', id], queryFn: () => api.get<Capa>(`/quality/capa/${id}`) });
  const form = useQualityForm();
  useCrumb(id, q.data?.capaNo);

  const [draft, setDraft] = useState<{ problem: string; rootCause: string; ownerId: string; dueDate: string } | null>(null);
  useEffect(() => {
    if (q.data && !draft) setDraft({ problem: q.data.problem ?? '', rootCause: q.data.rootCause ?? '', ownerId: q.data.ownerId ?? '', dueDate: q.data.dueDate?.slice(0, 10) ?? '' });
  }, [q.data, draft]);
  const [action, setAction] = useState({ title: '', ownerId: '', dueDate: '' });
  const [link, setLink] = useState('');
  const [effect, setEffect] = useState('');
  const [signing, setSigning] = useState(false);
  const [signErr, setSignErr] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<CapaAction | null>(null);
  const [why, setWhy] = useState('');

  const save = useAction(() => api.patch(`/quality/capa/${id}`, { problem: draft!.problem, rootCause: draft!.rootCause, ownerId: draft!.ownerId || null, dueDate: draft!.dueDate || null }), { quiet: true, success: tx('Saved') });
  const add = useAction(() => api.post(`/quality/capa/${id}/actions`, { title: action.title.trim(), ownerId: action.ownerId || undefined, dueDate: action.dueDate || undefined }), { quiet: true, success: tx('Action added'), onDone: () => setAction({ title: '', ownerId: '', dueDate: '' }) });
  const done = useAction((aid: string) => api.post(`/quality/actions/${aid}/done`, {}), { success: tx('Action done') });
  const cancel = useAction(() => api.post(`/quality/actions/${cancelling!.id}/cancel`, { note: why.trim() }), { quiet: true, success: tx('Action cancelled'), onDone: () => { setCancelling(null); setWhy(''); } });
  const linkNcr = useAction((v: { ncrId: string; unlink?: boolean }) => api.post(`/quality/capa/${id}/ncrs`, v), { onDone: () => setLink('') });
  const close = useAction((pin: string) => api.post(`/quality/capa/${id}/close`, { effectiveness: effect.trim(), pin }), { quiet: true, success: tx('CAPA closed'), onDone: () => setSigning(false) });
  const openNcrs = useQuery({
    queryKey: ['capa-ncr-choices'], enabled: !!q.data?.can.edit,
    queryFn: () => api.get<{ ncrs: Array<{ id: string; ncrNo: string; title: string; capa: { id: string } | null }> }>('/quality/centre', { params: { scope: 'open' } }).then((d) => d.ncrs.filter((n) => !n.capa)),
  });

  if (q.isLoading || !draft) return q.error ? <Page><Problems title={refusal(q.error).title} /></Page> : <Page><Loading /></Page>;
  if (q.error || !q.data) return <Page><Problems title={refusal(q.error).title} /></Page>;
  const c = q.data;
  const step = CAPA_FLOW.indexOf(c.status as (typeof CAPA_FLOW)[number]);
  const people = (form.data?.people ?? []).map((p) => ({ value: p.id, label: pick(p) }));
  const dirty = draft.problem !== (c.problem ?? '') || draft.rootCause !== (c.rootCause ?? '') || draft.ownerId !== (c.ownerId ?? '') || draft.dueDate !== (c.dueDate?.slice(0, 10) ?? '');
  const live = c.correctiveActions.filter((a) => a.status !== 'CANCELLED');

  return (
    <Page>
      <PageHeader
        icon={ClipboardCheck}
        eyebrow={<Link href="/quality" className="hover:underline">{tx('Quality control centre')}</Link>}
        title={<span className="flex flex-wrap items-center gap-3"><Mono className="text-xl">{c.capaNo}</Mono><StatusPill status={c.status} label={tx(CAPA_STEP[c.status] ?? humanize(c.status))} />{c.overdue && <StatusPill tone="bad" label={tx('Overdue')} />}</span>}
        subtitle={<bdi>{c.title}</bdi>}
      />

      <ol className="flex items-center gap-1 overflow-x-auto">
        {CAPA_FLOW.map((s, i) => (
          <li key={s} className="flex items-center gap-1 shrink-0">
            <span className={cn('flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium border', i < step || c.status === 'CLOSED' ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300' : i === step ? 'bg-brand-600 text-white border-brand-600' : 'text-muted-foreground')}>
              {i < step || c.status === 'CLOSED' ? <Check className="w-3 h-3" /> : <CircleDot className="w-3 h-3" />}{tx(CAPA_STEP[s])}
            </span>
            {i < CAPA_FLOW.length - 1 && <span className="w-6 h-px bg-border" />}
          </li>
        ))}
      </ol>

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <Section title={tx('Problem and root cause')}>
            {c.can.edit ? (
              <div className="space-y-4">
                <Field label={tx('What happens')}><Textarea value={draft.problem} onChange={(e) => setDraft({ ...draft, problem: e.target.value })} rows={3} maxLength={4000} dir="auto" /></Field>
                <Field label={tx('Root cause')} hint={tx('Why it happened, not what happened: ask why until the answer is something that can be changed')}>
                  <Textarea value={draft.rootCause} onChange={(e) => setDraft({ ...draft, rootCause: e.target.value })} rows={3} maxLength={4000} dir="auto" />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={tx('Responsible')}><SelectMenu fullWidth size="md" value={draft.ownerId} onValueChange={(v) => setDraft({ ...draft, ownerId: v })} options={people} placeholder={tx('Pick a person')} /></Field>
                  <Field label={tx('Due date')}><Input type="date" value={draft.dueDate} onChange={(e) => setDraft({ ...draft, dueDate: e.target.value })} /></Field>
                </div>
                <ApiRefusal error={save.error} />
                <div className="flex justify-end"><Button disabled={!dirty || save.isPending} onClick={() => save.mutate()}>{save.isPending && <Loader2 className="w-4 h-4 animate-spin" />}{tx('Save')}</Button></div>
              </div>
            ) : (
              <Facts cols={2} items={[
                [tx('What happens'), <span key="p" className="whitespace-pre-wrap">{c.problem ?? '—'}</span>],
                [tx('Root cause'), <span key="r" className="whitespace-pre-wrap">{c.rootCause ?? '—'}</span>],
                [tx('Responsible'), c.owner ? pick(c.owner) : '—'],
                [tx('Due date'), fmtDate(c.dueDate)],
              ]} />
            )}
          </Section>

          <Section title={tx('Actions')} subtitle={live.length ? tx('{{a}} of {{b}} done', { a: live.filter((a) => a.status === 'DONE' || a.status === 'VERIFIED').length, b: live.length }) : undefined}>
            {!c.correctiveActions.length && <p className="text-sm text-muted-foreground mb-3">{c.rootCause ? tx('No action yet: say what will remove the root cause.') : tx('Write down the root cause first: an action removes a cause.')}</p>}
            <ul className="space-y-2">
              {c.correctiveActions.map((a) => (
                <li key={a.id} className={cn('rounded-lg border p-3', a.status === 'CANCELLED' && 'opacity-60')}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className={cn('text-sm font-medium', a.status === 'CANCELLED' && 'line-through')}><bdi>{a.title}</bdi></div>
                      <div className="text-xs text-muted-foreground">{a.owner ? pick(a.owner) : '—'} · {tx('due')} <span className={cn(a.overdue && 'text-rose-600 font-medium')}>{fmtDate(a.dueDate)}</span>{a.completedAt ? ` · ${tx('done')} ${fmtDate(a.completedAt)}` : ''}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusPill status={a.status} />
                      {['OPEN', 'IN_PROGRESS'].includes(a.status) && c.status !== 'CLOSED' && (c.can.act || a.ownerId === me) && <Button size="sm" variant="outline" disabled={done.isPending} onClick={() => done.mutate(a.id)}><Check className="w-3.5 h-3.5" />{tx('Done')}</Button>}
                      {['OPEN', 'IN_PROGRESS'].includes(a.status) && c.can.act && <Button size="sm" variant="ghost" onClick={() => setCancelling(a)} aria-label={tx('Cancel the action')}><Ban className="w-3.5 h-3.5" /></Button>}
                    </div>
                  </div>
                  {cancelling?.id === a.id && (
                    <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (why.trim()) cancel.mutate(); }}>
                      <Input value={why} onChange={(e) => setWhy(e.target.value)} placeholder={tx('Why it is no longer needed')} dir="auto" autoFocus />
                      <Button type="submit" size="sm" variant="destructive" disabled={!why.trim() || cancel.isPending}>{tx('Cancel the action')}</Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => setCancelling(null)}>{tx('Keep it')}</Button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
            {cancelling && <div className="mt-2"><ApiRefusal error={cancel.error} /></div>}
            {c.can.act && (
              <form className="mt-4 grid gap-2 sm:grid-cols-[1fr_200px_150px_auto] items-end" onSubmit={(e) => { e.preventDefault(); if (action.title.trim()) add.mutate(); }}>
                <Field label={tx('New action')}><Input value={action.title} onChange={(e) => setAction({ ...action, title: e.target.value })} maxLength={300} dir="auto" placeholder={tx('What is to be done')} /></Field>
                <Field label={tx('Responsible')}><SelectMenu fullWidth size="md" value={action.ownerId} onValueChange={(v) => setAction({ ...action, ownerId: v })} options={people} placeholder={tx('Me')} /></Field>
                <Field label={tx('Due date')}><Input type="date" value={action.dueDate} onChange={(e) => setAction({ ...action, dueDate: e.target.value })} /></Field>
                <Button type="submit" disabled={!action.title.trim() || add.isPending}><Plus className="w-4 h-4" />{tx('Add')}</Button>
                <div className="sm:col-span-4"><ApiRefusal error={add.error} /></div>
              </form>
            )}
          </Section>

          {c.status === 'VERIFICATION' && (
            <Section title={tx('Check that it worked, and close')} icon={FileSignature}>
              {c.can.close ? (
                <div className="space-y-3">
                  <Field label={tx('How the actions were checked to work')} hint={tx('e.g. 20 units built since, no repeat of the defect')}>
                    <Textarea value={effect} onChange={(e) => setEffect(e.target.value)} rows={3} maxLength={2000} dir="auto" />
                  </Field>
                  <ApiRefusal error={close.error} />
                  <div className="flex justify-end"><Button disabled={!effect.trim()} onClick={() => { setSignErr(null); setSigning(true); }}><FileSignature className="w-4 h-4" />{tx('Sign and close')}</Button></div>
                </div>
              ) : <p className="text-sm text-muted-foreground">{tx('Every action is done. The quality manager checks that they worked and closes the CAPA.')}</p>}
            </Section>
          )}

          {c.status === 'CLOSED' && (
            <Section title={tx('Closed')} icon={Check}>
              <Facts cols={2} items={[[tx('Closed on'), fmtDate(c.closedAt, true)], [tx('How it was checked'), <span key="e" className="whitespace-pre-wrap">{c.effectivenessCheck ?? '—'}</span>]]} />
            </Section>
          )}
        </div>

        <div className="space-y-4">
          <Section title={tx('NCRs')} icon={Link2} bodyClassName="p-3">
            {!c.ncrs.length ? <p className="text-sm text-muted-foreground">{tx('No NCR linked')}</p> : (
              <ul className="space-y-2">{c.ncrs.map((n) => (
                <li key={n.id} className="text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <Link href={`/quality/ncr/${n.id}`} className="hover:underline"><Mono className="font-semibold">{n.ncrNo}</Mono></Link>
                    <span className="flex items-center gap-1"><StatusPill status={n.status} />{c.can.edit && <button className="rounded p-1 hover:bg-muted" onClick={() => linkNcr.mutate({ ncrId: n.id, unlink: true })} aria-label={tx('Unlink')}><Unlink className="w-3.5 h-3.5" /></button>}</span>
                  </div>
                  <div className="text-xs text-muted-foreground line-clamp-2"><bdi>{n.title}</bdi></div>
                  <div className="text-[11px] text-muted-foreground">{tx(SOURCE_LABEL[n.source] ?? humanize(n.source))}{n.panel ? ` · ${n.panel.serialNo}` : ''}{n.defectCode ? ` · ${n.defectCode.code}` : ''}</div>
                </li>
              ))}</ul>
            )}
            {c.can.edit && !!openNcrs.data?.length && (
              <div className="mt-3 flex gap-2">
                <SelectMenu fullWidth size="sm" value={link} onValueChange={setLink} placeholder={tx('Link an open NCR')} options={openNcrs.data.map((n) => ({ value: n.id, label: `${n.ncrNo} · ${n.title}`, text: n.ncrNo }))} />
                <Button size="sm" variant="outline" disabled={!link || linkNcr.isPending} onClick={() => linkNcr.mutate({ ncrId: link })}>{tx('Link')}</Button>
              </div>
            )}
          </Section>
          <Section title={tx('Signatures')} icon={FileSignature} bodyClassName="p-3">
            {!c.signatures.length ? <p className="text-sm text-muted-foreground">{tx('Not signed yet')}</p> : (
              <ol className="space-y-2.5">{c.signatures.map((s) => (
                <li key={s.id} className="text-sm border-s-2 border-brand-600 ps-3">
                  <div className="font-medium">{pick(s.user)} · {tx(humanize(s.meaning))}</div>
                  <div className="text-xs text-muted-foreground">{fmtDate(s.signedAt, true)}</div>
                  <Mono className="text-[10px] text-muted-foreground">{s.recordHash.slice(0, 24)}…</Mono>
                </li>
              ))}</ol>
            )}
          </Section>
          <Section title={tx('History')} icon={History} bodyClassName="p-3">
            <ol className="space-y-2">{c.history.map((h, i) => (
              <li key={i} className="text-xs"><span className="font-medium">{tx(HISTORY_LABEL[h.action] ?? humanize(h.action))}</span>{typeof h.after?.title === 'string' && h.action.includes('ACTION') ? <> · <bdi>{String(h.after.title)}</bdi></> : null}<div className="text-muted-foreground">{h.by ? pick(h.by) : '—'} · {fmtDate(h.at, true)}</div></li>
            ))}</ol>
          </Section>
        </div>
      </div>

      <SignDialog
        open={signing} onOpenChange={(o) => !o && setSigning(false)}
        title={`${tx('Close')} ${c.capaNo}`}
        meaning={tx('I checked that the actions removed the cause and approve closing this CAPA.')}
        busy={close.isPending} error={signErr}
        onSign={(pin) => close.mutate(pin, { onError: (e) => { setSignErr(refusal(e).title); } })}
      />
    </Page>
  );
}
