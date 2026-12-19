'use client';

/**
 * Change what the schedule works to for one order: its priority, its planned
 * start and its due date; and, while nothing depends on them yet, its quantity
 * and its tag. The planner can ask the forecast what the change would do to
 * every other order before saving it.
 */
import React, { useMemo, useState } from 'react';
import { CalendarClock, Loader2, Save, Telescope } from 'lucide-react';

import { api } from '@/services/api.client';
import { useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/swg/form-bits';
import { Mono } from '@/components/swg/ui';
import type { ForecastChange, TwinForecast } from '@/components/twin/types';
import { ApiRefusal, FinishLine, ForecastEffect, useOrderAction, usePreview } from './forecast';
import { DAY_MS, PRIORITIES, dayOf, endOfDay, startOfDay, type PlanOrder, fmtDay } from './types';
import { InfoTip } from '@/components/swg/info-tip';

/** Five buttons, 1 first to 5 last: the order of work the schedule follows before the due date. */
export function PriorityPicker({ value, onChange, disabled }: { value: number; onChange: (p: number) => void; disabled?: boolean }) {
  const { tx } = useTx();
  return (
    <div className="grid grid-cols-5 gap-1.5" role="radiogroup">
      {PRIORITIES.map((p) => (
        <button key={p.value} type="button" role="radio" aria-checked={value === p.value} disabled={disabled} onClick={() => onChange(p.value)}
          className={cn('rounded-lg border px-1 py-1.5 text-center transition disabled:opacity-50',
            value === p.value ? 'border-brand-600 bg-brand-600 text-white shadow-sm' : 'bg-card hover:bg-muted')}>
          <div className="font-mono text-sm font-bold leading-none">{p.value}</div>
          <div className={cn('mt-1 text-[11px] leading-none', value === p.value ? 'text-white/85' : 'text-muted-foreground')}>{tx(p.label)}</div>
        </button>
      ))}
    </div>
  );
}

export function ChangePlanDialog({ order, base, maxQuantity = 12, onClose }: { order: PlanOrder; base?: TwinForecast; maxQuantity?: number; onClose: () => void }) {
  const { tx } = useTx();
  const was = useMemo(() => ({ start: dayOf(order.plannedStart), due: dayOf(order.plannedEnd), tag: order.tag ?? '', description: order.description ?? '' }), [order]);
  const [priority, setPriority] = useState(order.priority);
  const [start, setStart] = useState(was.start);
  const [due, setDue] = useState(was.due);
  const [quantity, setQuantity] = useState(String(order.quantity));
  const [tag, setTag] = useState(was.tag);
  const [description, setDescription] = useState(was.description);
  const [tried, setTried] = useState(false);
  const preview = usePreview();
  const now = base?.orders.find((o) => o.id === order.id);

  const qty = Number(quantity);
  const problems = {
    due: start && due && due <= start ? 'The due date must be after the planned start' : null,
    quantity: order.can.quantity && (!Number.isInteger(qty) || qty < 1 || qty > maxQuantity) ? 'The quantity is a whole number from 1 to {{max}}' : null,
    tag: order.can.tag && !tag.trim() ? 'The tag cannot be empty' : null,
  };
  const body: Record<string, unknown> = {};
  if (priority !== order.priority) body.priority = priority;
  // A date is sent only when its day changed, so a time of day set elsewhere (a drag on the Gantt) is kept.
  if (order.can.start && start !== was.start) body.plannedStart = start ? startOfDay(start) : null;
  if (due !== was.due) body.plannedEnd = due ? endOfDay(due) : null;
  if (order.can.quantity && qty !== order.quantity) body.quantity = qty;
  if (order.can.tag && tag.trim() !== was.tag) body.tag = tag.trim();
  if (description.trim() !== was.description) body.description = description.trim();
  const dirty = Object.keys(body).length > 0;
  const blocked = Object.values(problems).some(Boolean);

  // What the forecast can be asked: another priority, and a start put off to a later day.
  const changes: ForecastChange[] = [];
  if ('priority' in body) changes.push({ kind: 'priority', order: order.id, priority });
  const startAt = 'plannedStart' in body && start ? +new Date(startOfDay(start)) : null;
  if (startAt != null && startAt > Date.now() + DAY_MS / 2 && (!order.plannedStart || startAt > +new Date(order.plannedStart))) {
    changes.push({ kind: 'delay', order: order.id, days: Math.min(90, Math.max(0.5, Math.round(((startAt - Date.now()) / DAY_MS) * 10) / 10)) });
  }
  const unseen = ('plannedStart' in body && !changes.some((c) => c.kind === 'delay')) || 'quantity' in body;
  const touch = <T,>(set: (v: T) => void) => (v: T) => { set(v); preview.reset(); };

  const save = useOrderAction(() => api.patch<{ changed: string[] }>(`/production/orders/${order.id}`, body), {
    success: tx('{{order}}: the plan was changed', { order: order.orderNo }), onDone: onClose,
  });

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !save.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-2xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><CalendarClock className="w-5 h-5 text-brand-600" />{tx('Change the plan')} <Mono className="text-base">{order.orderNo}</Mono></DialogTitle>
          <DialogDescription>{tx('The schedule takes work in this order: what is already started, then the priority, then the due date. A change here moves the schedule and the forecast at once.')}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setTried(true); if (dirty && !blocked) save.mutate(); }}>
          {now && (
            <div className="rounded-lg border px-3 py-2">
              <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{tx('Expected finish as things stand')}</div>
              <FinishLine o={now} />
            </div>
          )}
          <Field label={tx('Priority')} hint={tx('1 is worked first. Orders of the same priority go by due date.')}>
            <PriorityPicker value={priority} onChange={touch(setPriority)} />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={tx('Planned start')} hint={order.can.start ? tx('The order is not started before this day') : tx('Work has started on the floor, so the start can no longer be moved')}>
              <Input type="date" value={start} onChange={(e) => touch(setStart)(e.target.value)} disabled={!order.can.start} />
            </Field>
            <Field label={tx('Due date')} hint={order.fatDate ? tx('A FAT is booked for {{date}}: the schedule works to that date', { date: fmtDay(order.fatDate) }) : tx('The date the customer expects it; the schedule works to it')} error={tried && problems.due ? tx(problems.due) : null}>
              <Input type="date" value={due} onChange={(e) => touch(setDue)(e.target.value)} />
            </Field>
          </div>
          {(order.can.quantity || order.can.tag) ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label={tx('Quantity')} hint={order.can.quantity ? tx('Units of this item, 1 to {{max}}', { max: maxQuantity }) : tx('Material was requested for this quantity, so it is fixed')} error={tried && problems.quantity ? tx(problems.quantity, { max: maxQuantity }) : null}>
                <Input type="number" min={1} max={maxQuantity} step={1} value={quantity} onChange={(e) => touch(setQuantity)(e.target.value)} disabled={!order.can.quantity} dir="ltr" />
              </Field>
              <Field label={tx('Unit tag')} hint={tx("The customer's name for the unit")} error={tried && problems.tag ? tx(problems.tag) : null}>
                <Input value={tag} onChange={(e) => setTag(e.target.value)} maxLength={60} disabled={!order.can.tag} dir="ltr" />
              </Field>
            </div>
          ) : (
            <p className="flex items-center gap-1 text-xs text-muted-foreground">{tx('Quantity and tag are fixed')}<InfoTip>{tx('The quantity and the tag are fixed once the order is released: its units carry them.')}</InfoTip></p>
          )}
          <Field label={tx('Description')}>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} dir="auto" />
          </Field>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" disabled={!changes.length || blocked || preview.isPending} onClick={() => preview.mutate(changes)}>
              {preview.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Telescope className="w-4 h-4" />}{tx('Check the effect on the plan')}
            </Button>
            <span className="text-xs text-muted-foreground">{changes.length ? tx('Nothing is saved by the check') : tx('Change the priority or put off the start to check the effect first')}</span>
          </div>
          {preview.data && (
            <ForecastEffect result={preview.data} base={base} focus={(o) => o.id === order.id}
              due={{ [order.id]: !order.fatDate && 'plannedEnd' in body && due ? endOfDay(due) : undefined }}
              note={unseen ? tx('The check covers the priority and a later start. An earlier start or another quantity shows on the board after saving.') : undefined} />
          )}
          <ApiRefusal error={preview.error} />
          <ApiRefusal error={save.error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>{tx('Cancel')}</Button>
            <Button type="submit" disabled={!dirty || save.isPending}>{save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}{tx('Save the plan')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
