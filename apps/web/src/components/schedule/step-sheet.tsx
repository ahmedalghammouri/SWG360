'use client';

/**
 * The panel that opens when a bar of the production schedule is clicked: one
 * step of one unit, when it runs, where, and what it means for its order and
 * its project. Laid out like the order panel: a header that says what it is,
 * blocks that read top to bottom, and the actions in a footer that stays put.
 */
import Link from 'next/link';
import {
  ArrowRight, CalendarClock, ClipboardList, Factory, FolderKanban, Hand, Info, Lightbulb, MapPin, PinOff, Timer, UserRound,
} from 'lucide-react';

import { fmtDate, fmtNum, humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/auth-store';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Bar, Mono, StatusPill } from '@/components/swg/ui';
import { InfoTip } from '@/components/swg/info-tip';

export type StepStatus = 'done' | 'running' | 'paused' | 'blocked' | 'planned' | 'forecast';

export interface StepTask {
  id: string; status: StepStatus; pinned: boolean; late: boolean; color: string; start: string; end: string;
  /** Share of the work done, 0 to 1. */
  progress?: number;
  operationId: string | null; unitId: string | null; orderId: string; orderKey?: string; opNo: number; name: string; nameAr: string | null;
  stage: string; stationCode: string; serial: string; minutes: number; department: string | null;
  /** Why a step still to do starts when it does: the instants the scheduler went through. */
  why?: StepWhy;
}
export interface StepWhy {
  ready: string; asked: string; free: string; first: boolean;
  cause: 'PINNED' | 'PEOPLE' | 'BUSY' | 'CLOSED' | 'DATE' | 'FLOW';
  behind?: string[];
}
export interface StepOrder {
  id: string; orderNo: string; jobNo: string | null; forecast: boolean; project: string; projectName: string; customer: string; customerAr: string | null;
  due: string | null; finish: string | null; late: boolean; slackDays: number | null; remainingHours: number; progress: number; units: number;
}

export const STEP_STATUS_LABEL: Record<StepStatus, string> = {
  done: 'Done', running: 'Running', paused: 'Paused', blocked: 'Blocked', planned: 'Planned', forecast: 'Forecast (not released)',
};
const STATUS_TONE = { done: 'muted', running: 'progress', paused: 'warn', blocked: 'bad', planned: 'info', forecast: 'neutral' } as const;

/** 95 → "1 h 35 min"; 2880 → "2 d 0 h". */
function useSpan() {
  const { tx } = useTx();
  return (minutes: number) => {
    const m = Math.max(0, Math.round(minutes));
    if (m < 60) return tx('{{m}} min', { m });
    if (m < 24 * 60) return m % 60 ? tx('{{h}} h {{m}} min', { h: Math.floor(m / 60), m: m % 60 }) : tx('{{h}} h', { h: m / 60 });
    return tx('{{d}} d {{h}} h', { d: Math.floor(m / 1440), h: Math.floor((m % 1440) / 60) });
  };
}

function Block({ title, icon: Icon, children, action }: { title: string; icon: React.ElementType; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"><Icon className="w-3.5 h-3.5" />{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

const WHY_SENTENCE: Record<StepWhy['cause'], string> = {
  FLOW: 'It starts as soon as the step before it ends: its station is free then.',
  DATE: 'It waits for a date: the planned start of the order, the day its material arrives, or a hand-over time.',
  CLOSED: 'It waits for the plant to open: the step before it ends at the close of a working day.',
  BUSY: 'It waits for its station: other units are loaded on it first.',
  PEOPLE: 'It waits for a qualified person: nobody with the skill it asks for is free on shift before.',
  PINNED: 'A planner pinned it to this time.',
};

/** The instants the scheduler went through to place a step, one line each, the last one is the start. */
function WhyBlock({ t }: { t: StepTask }) {
  const { tx } = useTx();
  const w = t.why!;
  const at = (iso: string) => new Date(iso).getTime();
  const later = (a: string, b: string) => at(b) - at(a) > 60_000;
  const rows: Array<{ at: string; label: string; note?: string; last?: boolean }> = [
    { at: w.ready, label: w.first ? tx('The unit may start') : tx('The step before it ends') },
  ];
  if (later(w.ready, w.asked)) rows.push({ at: w.asked, label: tx('It may be asked for'), note: w.first ? tx('Planned start of the order or arrival of its material') : tx('Hand-over time or a booked date') });
  if (later(w.asked, w.free)) rows.push({ at: w.free, label: tx('The plant is open'), note: tx('After a night, a break or days off') });
  if (later(w.free, t.start)) {
    rows.push(w.cause === 'PEOPLE'
      ? { at: t.start, label: tx('A qualified person is free') }
      : w.cause === 'PINNED'
        ? { at: t.start, label: tx('The time the planner pinned') }
        : { at: t.start, label: tx('{{station}} is free', { station: t.stationCode }), note: w.behind?.length ? tx('Loaded before it: {{units}}', { units: w.behind.join(', ') }) : undefined });
  }
  rows[rows.length - 1].last = true;
  return (
    <div className="rounded-xl border p-4 space-y-3">
      <p className="text-sm">{tx(WHY_SENTENCE[w.cause])}</p>
      <ol className="space-y-0">
        {rows.map((r, i) => (
          <li key={i} className="grid grid-cols-[auto_1fr_auto] items-start gap-x-3">
            <div className="flex flex-col items-center self-stretch">
              <span className={cn('mt-1 w-2.5 h-2.5 rounded-full border-2', r.last ? 'border-brand-600 bg-brand-600' : 'border-muted-foreground/50 bg-background')} />
              {i < rows.length - 1 && <span className="flex-1 w-px bg-border my-0.5" />}
            </div>
            <div className={cn('min-w-0 pb-3', r.last && 'pb-0')}>
              <div className={cn('text-sm', r.last && 'font-semibold')}>{r.label}</div>
              {r.note && <div className="text-[11px] text-muted-foreground"><bdi>{r.note}</bdi></div>}
            </div>
            <div className={cn('text-xs tabular-nums text-muted-foreground whitespace-nowrap pt-0.5', r.last && 'text-foreground font-semibold')}>{fmtDate(r.at, true)}</div>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Fact({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="text-sm font-medium truncate"><bdi>{children}</bdi></div>
    </div>
  );
}

export function StepSheet({ task, order, canPlan, onClose, onUnpin, unpinning }: {
  task: StepTask | null; order: StepOrder | null | undefined; canPlan: boolean; onClose: () => void; onUnpin: (operationId: string) => void; unpinning?: boolean;
}) {
  const { tx, pick, lang, isRtl } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const span = useSpan();
  const t = task;

  const calendarMin = t ? (new Date(t.end).getTime() - new Date(t.start).getTime()) / 60_000 : 0;
  const movable = !!t && canPlan && (t.status === 'planned' || t.status === 'blocked' || t.status === 'forecast');
  const slackTone = !order ? 'neutral' : order.late ? 'bad' : (order.slackDays ?? 99) < 2 ? 'warn' : 'good';

  return (
    <Sheet open={!!t} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side={isRtl ? 'left' : 'right'} className="w-full sm:max-w-lg p-0 gap-0 overflow-hidden">
        {t && (
          <>
            {/* what it is */}
            <SheetHeader className="pe-12 gap-2 py-5 relative">
              <span className="absolute inset-y-0 start-0 w-1" style={{ background: t.color }} aria-hidden />
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 rounded-md bg-muted px-1.5 py-0.5 font-medium text-foreground">
                  <span className="w-2 h-2 rounded-sm" style={{ background: t.color }} />{tx('Step {{n}}', { n: t.opNo })}
                </span>
                <Mono className="text-xs">{t.serial}</Mono>
                {t.stage && <><span aria-hidden>·</span><Mono className="text-xs">{t.stage}</Mono></>}
              </div>
              <SheetTitle className="text-lg leading-snug font-semibold"><bdi>{pick(t)}</bdi></SheetTitle>
              <SheetDescription asChild>
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  <StatusPill tone={STATUS_TONE[t.status]} label={tx(STEP_STATUS_LABEL[t.status])} />
                  {t.pinned && <StatusPill tone={t.late ? 'bad' : 'info'} label={t.late ? tx('Pinned before its predecessor ends') : tx('Pinned by a planner')} />}
                  {order?.late && <StatusPill tone="bad" label={tx('Order late')} />}
                </div>
              </SheetDescription>
            </SheetHeader>

            <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-6">
              {/* when */}
              <Block title={tx('When')} icon={CalendarClock}>
                <div className="rounded-xl border bg-muted/30 p-4">
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                    <div className="min-w-0">
                      <div className="text-[11px] text-muted-foreground">{tx('Start')}</div>
                      <div className="text-sm font-semibold tabular-nums">{fmtDate(t.start, true)}</div>
                    </div>
                    <ArrowRight className={cn('w-4 h-4 text-muted-foreground', isRtl && 'rotate-180')} />
                    <div className="min-w-0 text-end">
                      <div className="text-[11px] text-muted-foreground">{tx('End')}</div>
                      <div className="text-sm font-semibold tabular-nums">{fmtDate(t.end, true)}</div>
                    </div>
                  </div>
                  {t.status === 'running' || t.status === 'paused' ? (
                    <div className="mt-3 flex items-center gap-2"><Bar value={(t.progress ?? 0) * 100} tone={t.status === 'paused' ? 'warn' : 'progress'} className="flex-1" /><span className="text-xs tabular-nums w-9 text-end">{Math.round((t.progress ?? 0) * 100)}%</span></div>
                  ) : null}
                  <div className="mt-3 pt-3 border-t grid grid-cols-2 gap-3">
                    <Fact label={tx('Standard time')}><span className="inline-flex items-center gap-1"><Timer className="w-3.5 h-3.5 text-muted-foreground" />{span(t.minutes)}</span></Fact>
                    <Fact label={tx('On the calendar')}>{span(calendarMin)}</Fact>
                  </div>
                  {calendarMin > t.minutes * 1.5 && t.minutes > 0 && (
                    <InfoTip className="self-start mt-1">{tx('Longer on the calendar than the work itself: it runs across breaks, nights or days off.')}</InfoTip>
                  )}
                </div>
              </Block>

              {/* why then */}
              {t.why && (
                <Block title={tx('Why at this time')} icon={Lightbulb}>
                  <WhyBlock t={t} />
                </Block>
              )}

              {/* where */}
              <Block title={tx('Where')} icon={MapPin}>
                <div className="rounded-xl border p-4 grid grid-cols-2 gap-x-4 gap-y-3">
                  <Fact label={tx('Station')}><Mono>{t.stationCode}</Mono></Fact>
                  <Fact label={tx('Department')}>{t.department ? tx(humanize(t.department)) : '—'}</Fact>
                  <Fact label={tx('Work order')}><Link href={`/orders?id=${t.orderId}`} className="hover:underline underline-offset-2"><Mono>{t.orderKey ?? order?.orderNo ?? "—"}</Mono></Link></Fact>
                  <Fact label={tx('Unit')}>{t.unitId ? <Link href={`/station/traveler/${t.unitId}`} className="hover:underline underline-offset-2"><Mono>{t.serial}</Mono></Link> : <span className="text-muted-foreground">{tx('Not released yet')}</span>}</Fact>
                </div>
              </Block>

              {/* the order */}
              {order && (
                <Block title={tx('The order')} icon={Factory}>
                  <div className={cn('rounded-xl border p-4 space-y-3', order.late && 'border-rose-500/40 bg-rose-500/5')}>
                    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] gap-x-4 gap-y-3">
                      <Fact label={tx('Due')}>{order.due ? fmtDate(order.due) : '—'}</Fact>
                      <Fact label={tx('Projected finish')}><span className={cn(order.late && 'text-rose-600 dark:text-rose-400')}>{order.finish ? fmtDate(order.finish, true) : '—'}</span></Fact>
                      <div className="min-w-0">
                        <div className="text-[11px] text-muted-foreground">{tx('Slack (days)')}</div>
                        <StatusPill className="mt-0.5" tone={slackTone} label={order.slackDays == null ? '—' : fmtNum(order.slackDays, 1)} />
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground mb-1">
                        <span>{tx('Progress')} · {tx('{{n}} unit(s)', { n: order.units })}</span>
                        <span className="tabular-nums">{tx('{{h}} h to do', { h: fmtNum(order.remainingHours, 1) })}</span>
                      </div>
                      <div className="flex items-center gap-2"><Bar value={order.progress} tone={order.late ? 'bad' : 'progress'} className="flex-1" /><span className="text-xs tabular-nums w-9 text-end">{order.progress}%</span></div>
                    </div>
                  </div>
                </Block>
              )}

              {/* the project */}
              {order && (
                <Block title={tx('Project')} icon={FolderKanban}
                  action={has('master:read') ? <Link href={`/admin/business/projects?q=${encodeURIComponent(order.project)}`} className="text-xs font-medium text-brand-700 dark:text-brand-300 hover:underline underline-offset-2">{has('master:write') ? tx('Edit the project') : tx('Open the project')}</Link> : undefined}>
                  <div className="rounded-xl border p-4 flex items-start gap-3">
                    <div className="w-9 h-9 shrink-0 rounded-lg bg-brand-500/10 text-brand-700 dark:text-brand-300 grid place-items-center"><FolderKanban className="w-4 h-4" /></div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate"><Mono>{order.project}</Mono>{order.projectName && order.projectName !== order.project ? <> · <bdi>{order.projectName}</bdi></> : null}</div>
                      <div className="text-xs text-muted-foreground truncate"><bdi>{lang === 'ar' && order.customerAr ? order.customerAr : order.customer}</bdi>{order.jobNo ? <> · {tx('Job')} <Mono className="text-xs">{order.jobNo}</Mono></> : null}</div>
                    </div>
                  </div>
                </Block>
              )}

              {movable && (
                <div className="flex items-start gap-2.5 rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 text-xs text-sky-900 dark:text-sky-200">
                  <Hand className="w-4 h-4 shrink-0 mt-px" />
                  <p>{t.operationId ? tx('Drag the bar on the Gantt to pin this step to another time. The steps after it move with it.') : tx('This order is not released yet: dragging one of its bars moves the planned start of the whole order.')}</p>
                </div>
              )}
              {!movable && canPlan && (t.status === 'done' || t.status === 'running' || t.status === 'paused') && (
                <div className="flex items-start gap-2.5 rounded-xl border bg-muted/30 p-3 text-xs text-muted-foreground">
                  <Info className="w-4 h-4 shrink-0 mt-px" />
                  <p>{tx('This step has started on the floor, so it stays where it is.')}</p>
                </div>
              )}
            </div>

            {/* what can be done */}
            <SheetFooter className="justify-start flex-wrap bg-muted/20">
              {t.unitId && <Button asChild variant="outline" size="sm"><Link href={`/station/traveler/${t.unitId}`}><UserRound className="w-4 h-4" />{tx('Open traveler')}</Link></Button>}
              <Button asChild variant="outline" size="sm"><Link href={`/orders?id=${t.orderId}`}><ClipboardList className="w-4 h-4" />{tx('Open the order')}</Link></Button>
              {canPlan && t.pinned && t.operationId && (
                <Button variant="outline" size="sm" onClick={() => onUnpin(t.operationId!)} disabled={unpinning}><PinOff className="w-4 h-4" />{tx('Give back to the scheduler')}</Button>
              )}
            </SheetFooter>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
