'use client';

/**
 * The planning board reads the plant's forecast (the one the digital twin
 * shows) for the expected finish of every order, and asks it "what if" before
 * a change is saved: nothing is written until the planner saves.
 */
import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CalendarCheck, CalendarClock, Handshake, Hourglass, Loader2, TrendingDown, TrendingUp } from 'lucide-react';

import { api } from '@/services/api.client';
import { useToast } from '@/components/ui/use-toast';
import { fmtNum, useTx } from '@/lib/swg';
import { fmtDay } from './types';
import { cn } from '@/lib/utils';
import { Mono, StatusPill } from '@/components/swg/ui';
import type { ForecastChange, ForecastOrder, TwinForecast } from '@/components/twin/types';

// After a change the forecast is worked out again instead of read from the minute-old copy the server keeps.
let wantFresh = false;

/** The forecast as things stand; the board works without it (a plant with nothing to plan yet has none). */
export function useOrdersForecast(enabled = true) {
  return useQuery({
    queryKey: ['orders-forecast'],
    queryFn: () => {
      const fresh = wantFresh;
      wantFresh = false;
      return api.get<TwinForecast>('/twin/forecast', fresh ? { params: { fresh: 1 } } : undefined);
    },
    staleTime: 30_000, refetchInterval: 120_000, retry: false, enabled,
  });
}

/**
 * A change to an order behind a button: runs the call, refreshes the open
 * screens with a forecast worked out afresh, and says what happened. A refusal
 * stays on the mutation, for the dialog to show beside the form.
 */
export function useOrderAction<A = void, R = unknown>(fn: (a: A) => Promise<R>, opts?: { success?: string | ((r: R) => string); detail?: (r: R) => string | undefined; onDone?: (r: R) => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      wantFresh = true;
      qc.invalidateQueries({ refetchType: 'active' });
      if (opts?.success) toast({ title: typeof opts.success === 'function' ? opts.success(r) : opts.success, description: opts.detail?.(r), variant: 'success' });
      opts?.onDone?.(r);
    },
  });
}

/** Ask the forecast what a change would do. Nothing is saved. */
export function usePreview() {
  return useMutation({ mutationFn: (changes: ForecastChange[]) => api.post<TwinForecast>('/twin/forecast', { changes }) });
}

// Why the API refused, in the language of the screen: shared with the quality centre.
export { ApiRefusal } from '@/components/swg/refusal';

const signed = (n: number) => `${n > 0 ? '+' : '−'}${fmtNum(Math.abs(n), 1)}`;

/** One order of a forecast: when it is expected, between which dates, and how that sits against its due date. */
export function FinishLine({ o, due, className }: { o: Pick<ForecastOrder, 'finish' | 'early' | 'safe' | 'late' | 'atRisk' | 'risk' | 'slackDays'>; due?: string | null; className?: string }) {
  const { tx } = useTx();
  // A due date still in the form, not saved yet, is judged here; a saved one was judged by the forecast.
  const late = due ? +new Date(o.finish) > +new Date(due) : o.late;
  const slack = due ? (+new Date(due) - +new Date(o.finish)) / 86_400_000 : o.slackDays;
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 text-sm', className)}>
      <span className="font-medium whitespace-nowrap">{fmtDay(o.finish)}</span>
      <span className="text-xs text-muted-foreground whitespace-nowrap">{tx('between {{a}} and {{b}}', { a: fmtDay(o.early), b: fmtDay(o.safe) })}</span>
      {slack != null && (
        <StatusPill tone={late ? 'bad' : o.atRisk && !due ? 'warn' : 'good'}
          label={late ? tx('{{n}} days late', { n: fmtNum(Math.abs(slack), 1) }) : o.atRisk && !due ? tx('At risk: {{n}}% chance of being late', { n: o.risk }) : tx('{{n}} days to spare', { n: fmtNum(slack, 1) })} />
      )}
    </div>
  );
}

/**
 * The date to promise a customer and what holds the order back: the safe date
 * is the one the plan reaches in 8 of 10 runs, and the bottleneck is where the
 * order's units wait longest, for a station or for a qualified person.
 */
export function PromiseLine({ o, className }: { o: Pick<ForecastOrder, 'safe' | 'waitsAt'>; className?: string }) {
  const { tx } = useTx();
  const w = o.waitsAt;
  return (
    <div className={cn('space-y-0.5 text-xs', className)}>
      <div className="flex flex-wrap items-center gap-x-2">
        <Handshake className="w-3.5 h-3.5 text-brand-600" />
        <span className="text-muted-foreground">{tx('Date to promise')}</span>
        <span className="font-semibold">{fmtDay(o.safe)}</span>
        <span className="text-[11px] text-muted-foreground">{tx('reached in 8 of 10 runs of the plan')}</span>
      </div>
      {w && (
        <div className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
          <Hourglass className="w-3.5 h-3.5" />
          <span>{w.people
            ? tx('Waits longest for a qualified person at {{stations}} ({{area}}): {{h}} h in all', { stations: w.stations.join(', '), area: w.area, h: fmtNum(w.hours, 1) })
            : tx('Waits longest for {{stations}} ({{area}}): {{h}} h in all', { stations: w.stations.join(', '), area: w.area, h: fmtNum(w.hours, 1) })}</span>
        </div>
      )}
    </div>
  );
}

/**
 * What a change would do to the plan: the orders in question first, then every
 * other order whose finish moves, and the count of late orders before and after.
 */
export function ForecastEffect({ result, base, focus, due, label, note }: {
  result: TwinForecast;
  /** the forecast as things stand, to tell which orders were late already */
  base?: TwinForecast;
  focus: (o: ForecastOrder) => boolean;
  /** a due date typed in the form for a focus order, by its id */
  due?: Record<string, string | null | undefined>;
  /** the name of a focus order that does not exist yet */
  label?: (o: ForecastOrder) => React.ReactNode;
  note?: React.ReactNode;
}) {
  const { tx } = useTx();
  const mine = result.orders.filter(focus);
  const wasLate = new Set((base?.orders ?? []).filter((o) => o.late).map((o) => o.id));
  const moved = result.orders.filter((o) => !focus(o) && Math.abs(o.deltaDays ?? 0) >= 0.1).sort((a, b) => (b.deltaDays ?? 0) - (a.deltaDays ?? 0));
  const newlyLate = result.orders.filter((o) => !focus(o) && o.late && !wasLate.has(o.id));
  const before = result.compare?.kpis.late;
  return (
    <div className="rounded-lg border bg-muted/30 p-3 space-y-3">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground"><CalendarClock className="w-4 h-4" />{tx('What the plan would look like')}</div>
      {mine.map((o) => (
        <div key={o.id} className="rounded-md border bg-card px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex flex-wrap items-center gap-2 min-w-0">{label?.(o) ?? <Mono className="font-semibold">{o.isNew ? o.orderNo.replace(/^\+\s*/, '') : o.orderNo}</Mono>}</span>
            {o.deltaDays != null && Math.abs(o.deltaDays) >= 0.1 && (
              <span className={cn('inline-flex items-center gap-1 text-xs font-medium', o.deltaDays > 0 ? 'text-rose-600' : 'text-emerald-600')}>
                {o.deltaDays > 0 ? <TrendingDown className="w-3.5 h-3.5" /> : <TrendingUp className="w-3.5 h-3.5" />}
                {o.deltaDays > 0 ? tx('{{n}} days later', { n: fmtNum(o.deltaDays, 1) }) : tx('{{n}} days earlier', { n: fmtNum(-o.deltaDays, 1) })}
              </span>
            )}
          </div>
          <div className="mt-1 text-[11px] uppercase tracking-wider text-muted-foreground">{tx('Expected finish')}</div>
          <FinishLine o={o} due={due?.[o.id]} />
          <PromiseLine o={o} className="mt-1.5 border-t pt-1.5" />
        </div>
      ))}
      <div>
        <div className="text-xs font-medium">{moved.length ? tx('{{n}} other order(s) move', { n: moved.length }) : tx('No other order moves')}</div>
        {!!moved.length && (
          <ul className="mt-1.5 space-y-1">
            {moved.slice(0, 8).map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                <span className="flex items-center gap-2 min-w-0"><Mono>{o.orderNo}</Mono><span className="text-xs text-muted-foreground truncate">{o.project}</span></span>
                <span className="flex items-center gap-2">
                  <span className={cn('text-xs font-medium tabular-nums', (o.deltaDays ?? 0) > 0 ? 'text-rose-600' : 'text-emerald-600')} dir="ltr">{signed(o.deltaDays ?? 0)} {tx('d')}</span>
                  <ArrowRight className="w-3 h-3 text-muted-foreground rtl:rotate-180" />
                  <span className="text-xs whitespace-nowrap">{fmtDay(o.finish)}</span>
                  {o.late && <StatusPill tone="bad" label={wasLate.has(o.id) ? tx('Late') : tx('Becomes late')} />}
                </span>
              </li>
            ))}
            {moved.length > 8 && <li className="text-xs text-muted-foreground">{tx('and {{n}} more', { n: moved.length - 8 })}</li>}
          </ul>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <CalendarCheck className="w-3.5 h-3.5" />
        {before != null && before !== result.kpis.late
          ? <span>{tx('Late orders: {{a}} now, {{b}} after the change', { a: before, b: result.kpis.late })}</span>
          : <span>{tx('Late orders stay at {{n}}', { n: result.kpis.late })}</span>}
        {!!newlyLate.length && <span className="text-rose-600 font-medium">{tx('{{n}} order(s) would become late', { n: newlyLate.length })}</span>}
      </div>
      {result.bottleneck && (
        <p className="text-[11px] text-muted-foreground">{tx('The plant bottleneck after the change: {{stations}} ({{area}}), {{h}} h of waiting in front of it.', { stations: result.bottleneck.stations.join(', '), area: result.bottleneck.area, h: fmtNum(result.bottleneck.queueHours, 1) })}</p>
      )}
      {note && <p className="text-[11px] text-muted-foreground">{note}</p>}
    </div>
  );
}

export function PreviewBusy({ busy, children }: { busy: boolean; children: React.ReactNode }) {
  return <>{busy && <Loader2 className="w-4 h-4 animate-spin" />}{children}</>;
}
