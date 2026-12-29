'use client';

/**
 * Auto-schedule and the method behind the plan.
 *
 * AutoScheduleDialog asks the scheduler for a better loading sequence of the
 * open orders, shows what it gains against the plan on the screen (measured
 * with the same engine, nothing estimated) and lets a planner approve it or
 * leave the plan as it is. MethodDialog says, with the plant's own figures,
 * how the plan is built: what is loaded, in which order, on what, and what a
 * planner controls.
 */
import { useEffect } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  ArrowDown, ArrowRight, ArrowUp, CalendarClock, CheckCircle2, Factory, Gauge, ListOrdered, Loader2, RotateCcw, ShieldCheck, Sparkles, Users, Wand2, Wrench,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useAction } from '@/lib/actions';
import { dateLocale, fmtDate, fmtNum, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Mono, StatusPill } from '@/components/swg/ui';

export interface SeqScore { lateOrders: number; lateDays: number; atRisk: number; minSlackDays: number | null; lastFinish: string | null }
export interface SequenceState {
  mode: 'STANDARD' | 'APPROVED';
  orders: number;
  unranked: number;
  approved: { at: string; byName: string | null; byNameAr?: string | null; orders: number; from: string; before: SeqScore; after: SeqScore } | null;
}
type RuleCode = 'CURRENT' | 'EDD' | 'PRIORITY_EDD' | 'SLACK' | 'CRITICAL_RATIO' | 'PLAN_SLACK';
interface Side { finish: string | null; slackDays: number | null; late: boolean }
interface Proposal {
  generatedAt: string; tookMs: number; evaluated: number; cutShort: boolean; improved: boolean; from: RuleCode; moved: number; mode: 'STANDARD' | 'APPROVED';
  before: SeqScore; after: SeqScore;
  rules: Array<SeqScore & { code: RuleCode; chosen: boolean }>;
  sequence: string[];
  orders: Array<{
    id: string; orderNo: string; jobNo: string | null; status: string; priority: number; units: number; forecast: boolean; project: string; customer: string; customerAr: string | null;
    due: string | null; placeBefore: number; placeAfter: number; before: Side; after: Side;
  }>;
}

export const RULE_LABEL: Record<RuleCode, string> = {
  CURRENT: 'The plan as it is',
  EDD: 'Earliest due date first',
  PRIORITY_EDD: 'Priority, then due date',
  SLACK: 'Least slack first',
  CRITICAL_RATIO: 'Critical ratio (time left ÷ work left)',
  PLAN_SLACK: 'Least margin in the current plan first',
};

/** A number that keeps its sign in front on an Arabic screen. */
const N = ({ children }: { children: React.ReactNode }) => <bdi dir="ltr">{children}</bdi>;

/** 29 Dec 15:15: day and time without the year, for tables where the year is the same on every row. */
const shortDay = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(dateLocale(), { day: '2-digit', month: 'short' }) : '—');
const shortWhen = (iso: string | null) => (iso ? `${shortDay(iso)} ${new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : '—');

function Compare({ label, before, after, better, unit, text }: { label: string; before: React.ReactNode; after: React.ReactNode; better: 'good' | 'same' | 'worse'; unit?: string; text?: boolean }) {
  const { isRtl } = useTx();
  return (
    <div className="rounded-xl border bg-card px-4 py-3">
      <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className={cn('tabular-nums text-muted-foreground line-through decoration-1 whitespace-nowrap', text ? 'text-sm' : 'text-lg font-mono')}><N>{before}</N></span>
        <ArrowRight className={cn('w-4 h-4 self-center text-muted-foreground', isRtl && 'rotate-180')} />
        <span className={cn('font-bold tabular-nums whitespace-nowrap', text ? 'text-base' : 'text-2xl font-mono', better === 'good' ? 'text-emerald-600 dark:text-emerald-300' : better === 'worse' ? 'text-amber-600 dark:text-amber-300' : 'text-foreground')}><N>{after}</N></span>
        {unit && <span className="text-xs text-muted-foreground">{unit}</span>}
      </div>
    </div>
  );
}

export function AutoScheduleDialog({ open, onOpenChange, canPlan, state }: { open: boolean; onOpenChange: (o: boolean) => void; canPlan: boolean; state?: SequenceState }) {
  const { tx, lang } = useTx();
  const run = useMutation({ mutationFn: () => api.post<Proposal>('/schedule/optimise') });
  const approve = useAction((p: Proposal) => api.put('/schedule/sequence', { orderIds: p.sequence, from: p.from }), {
    success: tx('Sequence approved. The plan is loaded in it from now on.'), onDone: () => onOpenChange(false),
  });
  const reset = useAction(() => api.delete('/schedule/sequence'), { success: tx('Back to the standard rule: work in hand, priority, due date.'), onDone: () => onOpenChange(false) });
  const { mutate, reset: clear } = run;
  useEffect(() => { if (open) mutate(); else clear(); }, [open, mutate, clear]);

  const p = run.data;
  const days = (n: number | null) => (n == null ? '—' : fmtNum(n, 1));
  const tone = (a: number, b: number, lowerBetter = true): 'good' | 'same' | 'worse' => (a === b ? 'same' : (lowerBetter ? b < a : b > a) ? 'good' : 'worse');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-5xl max-h-[92vh] p-0 gap-0 flex flex-col overflow-hidden">
        <DialogHeader className="px-6 pt-5 pb-4 border-b">
          <DialogTitle className="flex items-center gap-2 text-lg"><Wand2 className="w-5 h-5 text-brand-600" />{tx('Auto-schedule')}</DialogTitle>
          <DialogDescription>{tx('The scheduler tries other loading sequences of the open orders and measures each one on the real plan: same stations, calendars, people, stops and pins.')}</DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-5">
          {run.isPending && (
            <div className="py-16 grid place-items-center gap-3 text-sm text-muted-foreground">
              <Loader2 className="w-7 h-7 animate-spin text-brand-600" />
              {tx('Measuring loading sequences on the plan…')}
            </div>
          )}
          {run.isError && <div className="rounded-xl border border-rose-500/40 bg-rose-500/5 p-4 text-sm">{tx('The auto-schedule could not run. Try again.')}</div>}

          {p && (
            <>
              <div className={cn('rounded-xl border p-4 flex items-start gap-3', p.improved ? 'border-emerald-500/40 bg-emerald-500/5' : 'bg-muted/30')}>
                {p.improved ? <Sparkles className="w-5 h-5 shrink-0 text-emerald-600 mt-0.5" /> : <CheckCircle2 className="w-5 h-5 shrink-0 text-muted-foreground mt-0.5" />}
                <div className="min-w-0">
                  <div className="font-semibold">
                    {p.improved
                      ? tx('A better sequence was found: {{a}} late order(s) become {{b}}.', { a: p.before.lateOrders, b: p.after.lateOrders })
                      : tx('The plan as it is is the best of the sequences measured.')}
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    {tx('{{n}} sequences measured in {{s}} s.', { n: p.evaluated, s: fmtNum(p.tookMs / 1000, 1) })}{' '}
                    {p.improved ? tx('{{n}} order(s) change place; nothing else in the plan is touched.', { n: p.moved }) : tx('Nothing is proposed, because no other sequence makes fewer late days.')}
                    {p.cutShort ? ` ${tx('The search stopped at its time allowance.')}` : ''}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <Compare label={tx('Late orders')} before={p.before.lateOrders} after={p.after.lateOrders} better={tone(p.before.lateOrders, p.after.lateOrders)} />
                <Compare label={tx('Days late, all orders')} before={days(p.before.lateDays)} after={days(p.after.lateDays)} better={tone(p.before.lateDays, p.after.lateDays)} />
                <Compare label={tx('Smallest margin')} before={days(p.before.minSlackDays)} after={days(p.after.minSlackDays)} better={tone(p.before.minSlackDays ?? 0, p.after.minSlackDays ?? 0, false)} unit={tx('days')} />
                <Compare text label={tx('Last unit finishes')} before={shortWhen(p.before.lastFinish)} after={shortWhen(p.after.lastFinish)} better="same" />
              </div>

              <div>
                <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2"><Gauge className="w-3.5 h-3.5" />{tx('Rules measured')}</h3>
                <div className="rounded-xl border overflow-hidden">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-muted/30 text-[11px] uppercase tracking-wider text-muted-foreground">
                        <th className="px-3 py-2 text-start">{tx('Rule')}</th>
                        <th className="px-3 py-2 text-end">{tx('Late orders')}</th>
                        <th className="px-3 py-2 text-end">{tx('Days late')}</th>
                        <th className="px-3 py-2 text-end">{tx('Under a day of margin')}</th>
                        <th className="px-3 py-2 text-end">{tx('Smallest margin')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.rules.map((r) => (
                        <tr key={r.code} className="border-b last:border-0">
                          <td className="px-3 py-2">{tx(RULE_LABEL[r.code])}</td>
                          <td className="px-3 py-2 text-end tabular-nums">{r.lateOrders}</td>
                          <td className="px-3 py-2 text-end tabular-nums"><N>{days(r.lateDays)}</N></td>
                          <td className="px-3 py-2 text-end tabular-nums">{r.atRisk}</td>
                          <td className="px-3 py-2 text-end tabular-nums"><N>{days(r.minSlackDays)}</N></td>
                        </tr>
                      ))}
                      {/* The proposal has a row of its own: the search may have improved the rule it started from,
                          so the mark never sits on a rule row whose figures are not those of the proposal. */}
                      {p.improved && (
                        <tr className="bg-emerald-500/5" data-guide="auto-proposed">
                          <td className="px-3 py-2">
                            <span className="font-semibold">{tx('The proposed sequence')}</span>
                            <StatusPill className="ms-2" tone="good" label={tx('Chosen')} />
                            <div className="text-xs text-muted-foreground mt-0.5">
                              {p.from === 'CURRENT'
                                ? tx('Built on the plan as it is: {{n}} order(s) change place.', { n: p.moved })
                                : tx('Built on the rule "{{rule}}": {{n}} order(s) change place against the plan as it is.', { rule: tx(RULE_LABEL[p.from]), n: p.moved })}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-end tabular-nums font-semibold">{p.after.lateOrders}</td>
                          <td className="px-3 py-2 text-end tabular-nums font-semibold"><N>{days(p.after.lateDays)}</N></td>
                          <td className="px-3 py-2 text-end tabular-nums font-semibold">{p.after.atRisk}</td>
                          <td className="px-3 py-2 text-end tabular-nums font-semibold"><N>{days(p.after.minSlackDays)}</N></td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2"><ListOrdered className="w-3.5 h-3.5" />{p.improved ? tx('Proposed loading sequence') : tx('Loading sequence')}</h3>
                <div className="rounded-xl border overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-muted/30 text-[11px] uppercase tracking-wider text-muted-foreground">
                        <th className="px-3 py-2 text-start">{tx('Place')}</th>
                        <th className="px-3 py-2 text-start">{tx('Order')}</th>
                        <th className="px-3 py-2 text-start">{tx('Customer')}</th>
                        <th className="px-3 py-2 text-center">{tx('Priority')}</th>
                        <th className="px-3 py-2 text-start">{tx('Due')}</th>
                        <th className="px-3 py-2 text-start">{tx('Finish now')}</th>
                        <th className="px-3 py-2 text-start">{tx('Finish after')}</th>
                        <th className="px-3 py-2 text-end">{tx('Slack (days)')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.orders.map((o) => {
                        const up = o.placeBefore - o.placeAfter;
                        return (
                          <tr key={o.id} className={cn('border-b last:border-0', up > 0 && 'bg-emerald-500/5')}>
                            <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                              <span className="font-semibold">{o.placeAfter}</span>
                              {up !== 0 && (
                                <span className={cn('ms-2 inline-flex items-center gap-0.5 text-xs', up > 0 ? 'text-emerald-600 dark:text-emerald-300' : 'text-muted-foreground')}>
                                  {up > 0 ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />}{Math.abs(up)}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2"><Mono className="font-semibold">{o.orderNo}</Mono><div className="text-[11px] text-muted-foreground">{o.forecast ? tx('Not released yet') : tx(o.status === 'IN_PROGRESS' ? 'In progress' : 'Released')}</div></td>
                            <td className="px-3 py-2"><div className="truncate max-w-[11rem]"><bdi>{lang === 'ar' && o.customerAr ? o.customerAr : o.customer}</bdi></div><div className="text-[11px] text-muted-foreground"><Mono className="text-[11px]">{o.project}</Mono></div></td>
                            <td className="px-3 py-2 text-center tabular-nums">{o.priority}</td>
                            <td className="px-3 py-2 whitespace-nowrap">{shortDay(o.due)}</td>
                            <td className={cn('px-3 py-2 whitespace-nowrap tabular-nums', o.before.late && 'text-rose-600 dark:text-rose-400')}>{shortWhen(o.before.finish)}</td>
                            <td className={cn('px-3 py-2 whitespace-nowrap tabular-nums font-medium', o.after.late && 'text-rose-600 dark:text-rose-400')}>{shortWhen(o.after.finish)}</td>
                            <td className="px-3 py-2 text-end whitespace-nowrap">
                              <span className="text-xs text-muted-foreground tabular-nums me-1.5"><N>{days(o.before.slackDays)}</N></span>
                              <span dir="ltr"><StatusPill tone={o.after.late ? 'bad' : (o.after.slackDays ?? 99) < 2 ? 'warn' : 'good'} label={days(o.after.slackDays)} /></span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>

        <DialogFooter className="px-6 py-4 border-t bg-muted/20 sm:justify-between gap-2">
          <div className="flex items-center gap-2">
            {canPlan && state?.mode === 'APPROVED' && (
              <Button variant="outline" size="sm" onClick={() => reset.mutate()} disabled={reset.isPending}><RotateCcw className="w-4 h-4" />{tx('Back to the standard rule')}</Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>{tx('Leave the plan as it is')}</Button>
            {canPlan && p?.improved && (
              <Button size="sm" onClick={() => approve.mutate(p)} disabled={approve.isPending}><ShieldCheck className="w-4 h-4" />{tx('Approve the sequence')}</Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface MethodFacts {
  stations: number; areas: number; units: number; forecastUnits: number; openOperations: number; pinned: number;
  state?: SequenceState;
}

/** How the plan is built, in the order the scheduler works, with the plant's own figures. */
export function MethodDialog({ open, onOpenChange, facts }: { open: boolean; onOpenChange: (o: boolean) => void; facts: MethodFacts }) {
  const { tx, pick } = useTx();
  const steps: Array<{ icon: React.ElementType; title: string; body: string; fact?: string }> = [
    {
      icon: Factory, title: tx('1. What is loaded'),
      body: tx('Every unit with open work, and every unit of an order still to be released, step by step from its routing. A step takes its standard time; a step already running keeps its start and is given the time still to do.'),
      fact: tx('{{a}} released units, {{b}} still to release, {{c}} open steps', { a: facts.units, b: facts.forecastUnits, c: facts.openOperations }),
    },
    {
      icon: ListOrdered, title: tx('2. In which sequence'),
      body: tx('Work in hand first, then released orders before orders not released, then the priority of the order, then its due date. Auto-schedule can propose another sequence; once a planner approves it, the orders are loaded in that sequence.'),
      fact: facts.state?.mode === 'APPROVED'
        ? tx('Now: a sequence approved by {{who}} on {{when}}', { who: pick(facts.state.approved, 'byName') || '—', when: facts.state.approved ? fmtDate(facts.state.approved.at, true) : '—' })
        : tx('Now: the standard rule'),
    },
    {
      icon: Wrench, title: tx('3. On which station'),
      body: tx('The routing step names the kind of bay and of station it needs. Among the stations able to do it, the step takes the one that is free first. A station works as many units at once as it has places; a stopped station or machine takes no work until it is expected back.'),
      fact: tx('{{a}} stations in {{b}} areas', { a: facts.stations, b: facts.areas }),
    },
    {
      icon: CalendarClock, title: tx('4. In which hours'),
      body: tx('Only inside the working hours of the department of the step: its shifts, its break, its days off, and the overtime planned for it. A step that does not fit in the day goes on the next working day.'),
    },
    {
      icon: Users, title: tx('5. With which people'),
      body: tx('A step that asks for a skill takes one qualified person on shift for as long as it runs. When nobody with the skill is free, the step waits, even if its station is free.'),
    },
    {
      icon: ShieldCheck, title: tx('6. What the planner decides'),
      body: tx('The priority and the dates of an order, its release, a step pinned by a drag on the Gantt, the approved plan of the day, overtime, and the loading sequence. The scheduler keeps every one of them and plans the rest around it.'),
      fact: tx('{{n}} step(s) pinned by a planner', { n: facts.pinned }),
    },
    {
      icon: Sparkles, title: tx('7. When it is recalculated'),
      body: tx('On every read, from the floor as it is at that moment: a step that ended early pulls the rest in, a breakdown or a late material pushes it out. Nobody runs a planning job.'),
    },
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[92vh] p-0 gap-0 flex flex-col overflow-hidden">
        <DialogHeader className="px-6 pt-5 pb-4 border-b">
          <DialogTitle className="text-lg">{tx('How the plan is built')}</DialogTitle>
          <DialogDescription>{tx('Finite-capacity scheduling: every step is placed on a real station, in real working hours, with real people. A step never starts where there is no room for it.')}</DialogDescription>
        </DialogHeader>
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-3">
          {steps.map((s) => (
            <div key={s.title} className="flex items-start gap-3 rounded-xl border p-4">
              <div className="w-9 h-9 shrink-0 rounded-lg bg-brand-500/10 text-brand-700 dark:text-brand-300 grid place-items-center"><s.icon className="w-4 h-4" /></div>
              <div className="min-w-0">
                <div className="text-sm font-semibold">{s.title}</div>
                <p className="text-sm text-muted-foreground mt-0.5">{s.body}</p>
                {s.fact && <div className="mt-2 inline-flex rounded-md bg-muted px-2 py-0.5 text-xs font-medium"><bdi>{s.fact}</bdi></div>}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
