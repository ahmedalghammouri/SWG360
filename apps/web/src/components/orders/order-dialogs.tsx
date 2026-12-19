'use client';

/**
 * Stop an order, let it go again, cancel it, bring it back. The same dialogs
 * serve the planning board and the preparation screen, so an order is held and
 * resumed the same way wherever the person stands.
 */
import React, { useState } from 'react';
import { Ban, Loader2, PauseCircle, PlayCircle, RotateCcw } from 'lucide-react';

import { api } from '@/services/api.client';
import { fmtDate, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/swg/form-bits';
import { Mono, StatusPill } from '@/components/swg/ui';
import { ApiRefusal, useOrderAction } from './forecast';
import { HOLD_KINDS, holdKindLabel, type OrderHold, type PlanOrder } from './types';
import { InfoTip } from '@/components/swg/info-tip';

type OrderRef = Pick<PlanOrder, 'id' | 'orderNo'>;

/** One hold as a line: its number, kind, reason, who placed it and when. */
export function HoldLine({ h, className, children }: { h: Pick<OrderHold, 'holdNo' | 'type' | 'reason'> & Partial<Pick<OrderHold, 'since' | 'by'>>; className?: string; children?: React.ReactNode }) {
  const { tx, pick } = useTx();
  return (
    <div className={cn('rounded-lg border border-rose-500/30 bg-rose-500/5 px-3 py-2', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-medium text-rose-700 dark:text-rose-300"><PauseCircle className="w-4 h-4 shrink-0" />{h.holdNo ? tx(holdKindLabel(h.type)) : tx('On hold')}{h.holdNo && <Mono className="text-[12px] font-normal">{h.holdNo}</Mono>}</span>
        {children}
      </div>
      <p className="mt-1 text-sm"><bdi>{h.reason}</bdi></p>
      {(h.by || h.since) && <p className="mt-0.5 text-[11px] text-muted-foreground">{h.by ? pick(h.by) : ''}{h.by && h.since ? ' · ' : ''}{h.since ? fmtDate(h.since, true) : ''}</p>}
    </div>
  );
}

/** Stop an order with a reason. `via` picks the road: the planning board's, or the supervisor's on the preparation screen. */
export function HoldDialog({ order, unitsOnFloor = 0, via = 'planning', onClose }: { order: OrderRef; unitsOnFloor?: number; via?: 'planning' | 'preparation'; onClose: () => void }) {
  const { tx } = useTx();
  const [type, setType] = useState<(typeof HOLD_KINDS)[number]['value']>('CUSTOMER');
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const hold = useOrderAction(
    () => api.post<{ holdNo: string }>(via === 'preparation' ? `/prep/orders/${order.id}/hold` : `/production/orders/${order.id}/hold`, { reason: reason.trim(), type }),
    { success: (r) => tx('{{order}} is on hold ({{hold}})', { order: order.orderNo, hold: r.holdNo }), onDone: onClose },
  );
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !hold.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><PauseCircle className="w-5 h-5 text-rose-600" />{tx('Put on hold')} <Mono className="text-base">{order.orderNo}</Mono></DialogTitle>
          <DialogDescription>
            {tx('While it is on hold the order cannot be released and none of its units can start a step. The schedule plans around it until it is resumed.')}
            {unitsOnFloor > 0 && <> {tx('{{n}} unit(s) of this order are on the floor: a step that is running now is not interrupted.', { n: unitsOnFloor })}</>}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setTried(true); if (reason.trim()) hold.mutate(); }}>
          <Field label={tx('What holds it')}>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2" role="radiogroup">
              {HOLD_KINDS.map((k) => (
                <button key={k.value} type="button" role="radio" aria-checked={type === k.value} onClick={() => setType(k.value)}
                  className={cn('rounded-lg border px-3 py-2 text-start transition', type === k.value ? 'border-brand-600 bg-brand-600/10 ring-1 ring-brand-600/40' : 'hover:bg-muted')}>
                  <div className="text-sm font-medium">{tx(k.label)}</div>
                  <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{tx(k.hint)}</div>
                </button>
              ))}
            </div>
          </Field>
          <Field label={tx('Reason')} required hint={tx('Everyone who opens the order reads this')} error={tried && !reason.trim() ? tx('A reason is required') : null}>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} dir="auto" autoFocus />
          </Field>
          <InfoTip className="self-start">{tx('A quality or a safety hold is placed from the quality and safety screens.')}</InfoTip>
          <ApiRefusal error={hold.error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={hold.isPending}>{tx('Cancel')}</Button>
            <Button type="submit" variant="destructive" disabled={hold.isPending}>{hold.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <PauseCircle className="w-4 h-4" />}{tx('Put on hold')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface ResumeAnswer { released: string[]; remaining: Array<{ holdNo: string; type: string; reason: string }> }

/** Let a stopped order go again: planning's holds are lifted, a quality or safety hold stays with quality. */
export function ResumeDialog({ order, holds, legacyNote, onClose }: { order: OrderRef; holds: OrderHold[]; legacyNote?: string | null; onClose: () => void }) {
  const { tx } = useTx();
  const [note, setNote] = useState('');
  const stays = holds.filter((h) => !h.planning);
  const resume = useOrderAction(
    () => api.post<ResumeAnswer>(`/production/orders/${order.id}/resume`, { note: note.trim() || undefined }),
    {
      success: (r) => (r.remaining.length ? tx('{{order}}: {{n}} hold(s) lifted, {{m}} still on it', { order: order.orderNo, n: r.released.length, m: r.remaining.length }) : tx('{{order}} resumed', { order: order.orderNo })),
      onDone: onClose,
    },
  );
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !resume.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><PlayCircle className="w-5 h-5 text-emerald-600" />{tx('Resume')} <Mono className="text-base">{order.orderNo}</Mono></DialogTitle>
          <DialogDescription>{tx('The order goes back into the plan from now. Its place in the sequence follows its priority and its due date.')}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); resume.mutate(); }}>
          <div className="space-y-2">
            {holds.map((h) => (
              <HoldLine key={h.id} h={h}>
                <StatusPill tone={h.planning ? 'good' : 'warn'} label={h.planning ? tx('Will be lifted') : tx('Stays')} />
              </HoldLine>
            ))}
            {!holds.length && legacyNote && <HoldLine h={{ holdNo: '', type: 'CUSTOMER', reason: legacyNote }} />}
          </div>
          {!!stays.length && <InfoTip className="self-start">{tx('A quality or safety hold is released from the quality screen, after its cause is settled.')}</InfoTip>}
          <Field label={tx('Note')} hint={tx('What changed, so the hold can be lifted (optional)')}>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} dir="auto" />
          </Field>
          <ApiRefusal error={resume.error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={resume.isPending}>{tx('Cancel')}</Button>
            <Button type="submit" disabled={resume.isPending}>{resume.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <PlayCircle className="w-4 h-4" />}{tx('Resume')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface CancelAnswer { requests: number; shortages: number; holds: number; copperClosed: string[]; copperInWork: string[] }

/** Cancel an order that has not reached the floor. It keeps its number and history and can be reopened. */
export function CancelOrderDialog({ order, onClose }: { order: OrderRef & Pick<PlanOrder, 'copper' | 'fromErp'>; onClose: () => void }) {
  const { tx } = useTx();
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const cancel = useOrderAction(
    () => api.post<CancelAnswer>(`/production/orders/${order.id}/cancel`, { reason: reason.trim() }),
    {
      success: tx('{{order}} cancelled', { order: order.orderNo }),
      detail: (r) => [
        r.requests ? tx('{{n}} material request(s) cancelled', { n: r.requests }) : '',
        r.copperClosed.length ? tx('Copper work closed: {{list}}', { list: r.copperClosed.join(', ') }) : '',
        r.copperInWork.length ? tx('Copper already in work, left to the copper shop: {{list}}', { list: r.copperInWork.join(', ') }) : '',
      ].filter(Boolean).join(' · ') || undefined,
      onDone: onClose,
    },
  );
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !cancel.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Ban className="w-5 h-5 text-rose-600" />{tx('Cancel order')} <Mono className="text-base">{order.orderNo}</Mono></DialogTitle>
          <DialogDescription>{tx('The order leaves the plan. Its open material requests are cancelled, its shortages closed and its holds lifted. It keeps its number and its history, and it can be reopened later.')}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setTried(true); if (reason.trim()) cancel.mutate(); }}>
          {!!order.copper.length && (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
              {tx('Copper work order {{list}}: closed with the order if nobody has started it; work already started stays with the copper shop.', { list: order.copper.map((c) => c.cwoNo).join(', ') })}
            </p>
          )}
          {order.fromErp && <p className="text-xs text-muted-foreground">{tx('This order came from the ERP: the ERP is told that it will not be built.')}</p>}
          <Field label={tx('Reason')} required error={tried && !reason.trim() ? tx('Say why the order is cancelled') : null}>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} dir="auto" autoFocus />
          </Field>
          <ApiRefusal error={cancel.error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={cancel.isPending}>{tx('Keep the order')}</Button>
            <Button type="submit" variant="destructive" disabled={cancel.isPending}>{cancel.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Ban className="w-4 h-4" />}{tx('Cancel order')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Bring a cancelled order back into preparation. */
export function ReopenDialog({ order, onClose }: { order: OrderRef; onClose: () => void }) {
  const { tx } = useTx();
  const [note, setNote] = useState('');
  const reopen = useOrderAction(
    () => api.post<{ packageProblems: string[]; copperReopened: string[] }>(`/production/orders/${order.id}/reopen`, { note: note.trim() || undefined }),
    { success: tx('{{order}} is back in preparation', { order: order.orderNo }), onDone: onClose },
  );
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !reopen.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><RotateCcw className="w-5 h-5 text-brand-600" />{tx('Reopen')} <Mono className="text-base">{order.orderNo}</Mono></DialogTitle>
          <DialogDescription>{tx('The order starts preparation again: its package is checked afresh and reviewed by the supervisor, and material is requested again. Copper work that was closed with it, before anybody started it, is open again.')}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); reopen.mutate(); }}>
          <Field label={tx('Note')} hint={tx('Why the order is back (optional)')}>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} dir="auto" autoFocus />
          </Field>
          <ApiRefusal error={reopen.error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={reopen.isPending}>{tx('Cancel')}</Button>
            <Button type="submit" disabled={reopen.isPending}>{reopen.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}{tx('Reopen')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
