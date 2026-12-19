'use client';

/**
 * Forecast (T3) and what-if scenarios (T2) of the digital twin.
 *
 * The forecast says when every order and unit is expected to finish, with the
 * range of each date, where work will wait, which FAT dates are at risk, what
 * it took for granted and how right it has been. A scenario is the same
 * forecast with changes (one more crew, overtime, a stop, work that waits, a
 * new order); its figures stand beside the figures as things stand, and the
 * scene plays either plan.
 */
import { memo, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle, CalendarClock, ChevronDown, ChevronRight, CircleCheck, Crosshair, FlaskConical, Gauge, HardHat, Hourglass, Info, Play, Plus, RefreshCw, Save, ShieldCheck, Target, Trash2, Undo2, Users, X,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useAction } from '@/lib/actions';
import { fmtDate, humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Bar, Mono } from '@/components/swg/ui';
import type {
  ForecastAccuracy, ForecastAssumption, ForecastChange, ForecastDates, ForecastOrder, ForecastPlay, ForecastWhy, TwinForecast, TwinPick, TwinScenario,
} from './types';
import type { Frame, ReplayIndex } from './frame';
import { Card, LinkBtn, Qty, Row, TextBtn, dayFace, fmtDay, fmtDayMonth, fmtTime, fmtWhen } from './panels';

type Tx = (key: string, vars?: Record<string, unknown>) => string;
const DAY = 86_400_000;
const round1 = (n: number) => Math.round(n * 10) / 10;
const when = (d: string | number) => `${fmtDay(d)} ${fmtTime(d)}`;
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}`;

const WHY: Record<ForecastWhy, string> = {
  queue: 'A free crew at the station', hold: 'A hold to be released', material: 'Material to arrive', delay: 'The date it was put off to', busbars: 'The busbar set from the copper shop', fat: 'The test date booked with the customer',
};

/** A change of a scenario in words. */
export function changeText(c: ForecastChange, tx: Tx, areaName: (code: string) => string): string {
  switch (c.kind) {
    case 'crew': return c.delta > 0 ? tx('{{n}} more crew(s) at {{station}}', { n: c.delta, station: c.station }) : tx('{{n}} crew(s) fewer at {{station}}', { n: -c.delta, station: c.station });
    case 'overtime': return [
      c.hours ? tx('Overtime {{hours}} h a day', { hours: c.hours }) : null, c.saturday ? tx('Saturdays worked') : null,
      tx('for {{days}} days', { days: c.days ?? 14 }), c.area ? areaName(c.area) : tx('all areas'),
    ].filter(Boolean).join(' · ');
    case 'down': return tx('{{code}} stopped for {{days}} working day(s)', { code: c.machine ?? c.station ?? '', days: c.days });
    case 'delay': return tx('{{order}} waits {{days}} day(s)', { order: c.order, days: c.days });
    case 'hold': return tx('{{unit}} on hold for {{days}} day(s)', { unit: c.unit, days: c.days });
    case 'release': return tx('Hold on {{unit}} released now', { unit: c.unit });
    case 'priority': return tx('{{order}}: priority {{p}}', { order: c.order, p: c.priority });
    case 'order': return [tx('New order: {{n}} × {{family}}', { n: c.quantity, family: c.family }), c.start ? `${tx('start')} ${fmtDate(c.start)}` : null, c.due ? `${tx('due')} ${fmtDate(c.due)}` : null].filter(Boolean).join(' · ');
    default: return '';
  }
}

/** What the forecast took for granted, in words. */
function assumptionText(a: ForecastAssumption, tx: Tx): string {
  const v = a.values ?? {};
  const s = a.subject ?? '';
  switch (a.code) {
    case 'history': return tx('Step times come from {{n}} finished steps of the last {{days}} days: on average {{factor}} × the standard time, with {{handover}} min between two steps.', v);
    case 'no-history': return tx('The plant has few finished steps on record ({{n}}): the forecast uses the standard times as they are.', v);
    case 'whole-steps-run-on': return tx('A step is not split over two days: it runs on up to {{minutes}} min past the end of the shift, or starts the next morning (read from {{n}} steps).', v);
    case 'whole-steps': return tx('A step is not split over two days: one that does not fit starts the next morning (read from {{n}} steps).', v);
    case 'run-on': return tx('A step that is nearly done runs on up to {{minutes}} min past the end of the shift (seen {{n}} times).', v);
    case 'through-break': return tx('Work goes on through the {{minutes}} min break, as the records show.', v);
    case 'learned-wait': return tx('Every step starts {{minutes}} min later than its hand-over time explains: learned from {{n}} past forecasts.', v);
    case 'hold': return tx('{{subject}}: hold {{hold}} is taken to end {{until}}, as past holds lasted ({{n}} on record).', { ...v, subject: s, until: when(String(v.until)) });
    case 'hold-default': return tx('{{subject}}: hold {{hold}} is taken to end {{until}} (too few past holds on record to say better).', { ...v, subject: s, until: when(String(v.until)) });
    case 'shortage': return tx('{{subject}}: {{items}} short item(s), promised for {{eta}}. The order starts then.', { ...v, subject: s, eta: v.eta ? fmtDate(v.eta) : '' });
    case 'shortage-default': return tx('{{subject}}: {{items}} short item(s) with no promised date. The forecast takes {{days}} working days.', { ...v, subject: s });
    case 'shortage-going': return tx('{{subject}}: {{items}} short item(s), but the order is in work, so the forecast does not wait for them.', { ...v, subject: s });
    case 'busbars': return tx('{{subject}}: busbar fitting waits for its set from the copper shop, expected {{at}}.', { subject: s, at: when(String(v.at)) });
    case 'stopped': return tx('{{subject}} is stopped now and taken to be back {{until}}.', { subject: s, until: when(String(v.until)) });
    case 'stopped-expected': return tx('{{subject}} is stopped now and expected back {{until}}, as reported.', { subject: s, until: when(String(v.until)) });
    case 'stop-booked': return tx('{{subject}} is booked to stop from {{from}} to {{until}}.', { subject: s, from: when(String(v.from)), until: when(String(v.until)) });
    case 'shifts': return tx('Besides the day shift the plan works shift(s) {{shifts}}.', v);
    case 'overtime-planned': return tx('{{n}} planned overtime window(s) add working hours.', v);
    case 'labour': return tx('A step that asks for a skill waits for a qualified person on shift ({{pools}} skill and level pairs counted).', v);
    case 'labour-off': return tx('People are not counted: each station works as many units as its crews.', v);
    case 'not-released': return tx('{{n}} order(s) are not released yet: each is taken to start on its planned start, or now when that has passed.', v);
    case 'ship': return tx('A finished unit stays {{hours}} working hours before it ships, as the records show.', v);
    default: return a.code;
  }
}

function Section({ title, icon: Icon, children, action, open: initial = true, count }: { title: string; icon?: React.ElementType; children: React.ReactNode; action?: React.ReactNode; open?: boolean; count?: number }) {
  const [open, setOpen] = useState(initial);
  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2">
        <button onClick={() => setOpen((x) => !x)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-1.5 text-start text-xs font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground">
          {open ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 rtl:rotate-180" />}
          {Icon && <Icon className="h-3.5 w-3.5 shrink-0" />}<span className="truncate">{title}</span>
          {count != null && <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-foreground">{count}</span>}
        </button>
        {action}
      </div>
      {open && children}
    </section>
  );
}

/** A key figure, with what it is as things stand when a scenario is shown. */
function Figure({ label, value, was, tone, better, date }: { label: string; value: string | number; was?: string | number | null; tone?: 'good' | 'bad' | 'warn'; better?: boolean | null; date?: boolean }) {
  const { tx } = useTx();
  const changed = was != null && String(was) !== String(value);
  return (
    <div className="rounded-lg border px-2.5 py-2">
      <div className="text-[11px] leading-tight text-muted-foreground">{label}</div>
      <div className="flex flex-wrap items-baseline gap-x-1.5">
        <span className={cn('font-bold tabular-nums', date ? 'whitespace-nowrap py-0.5 text-sm' : 'font-mono text-lg', tone === 'bad' && 'text-rose-600', tone === 'good' && 'text-emerald-600', tone === 'warn' && 'text-amber-600')} dir={date ? undefined : 'ltr'}>{value}</span>
        {changed && <span className={cn('whitespace-nowrap text-[11px]', better == null ? 'text-muted-foreground' : better ? 'text-emerald-600' : 'text-rose-600')} title={`${tx('As things stand')}: ${was}`} data-was={was}>{tx('was {{was}}', { was })}</span>}
      </div>
    </div>
  );
}

const toneOf = (d: ForecastDates) => (d.late ? 'late' : d.atRisk ? 'risk' : d.due ? 'ok' : 'none');
const TONE_BG = { late: 'bg-rose-600', risk: 'bg-amber-500', ok: 'bg-emerald-600', none: 'bg-slate-400' };
const TONE_LABEL = { late: 'Late', risk: 'At risk', ok: 'On time', none: 'No planned end' };

/** Early to safe as a line, the expected finish as a dot and the due date as a tick, on the time scale all the rows share. */
function RangeBar({ d, from, to }: { d: ForecastDates; from: number; to: number }) {
  const { tx } = useTx();
  const x = (s: string) => Math.max(0, Math.min(100, ((+new Date(s) - from) / Math.max(1, to - from)) * 100));
  const tone = TONE_BG[toneOf(d)];
  return (
    <div dir="ltr" className="relative h-3.5" title={`${tx('Earliest likely')} ${when(d.early)} · ${tx('Expected')} ${when(d.finish)} · ${tx('Safe date')} ${when(d.safe)}${d.due ? ` · ${tx('Planned end')} ${when(d.due)}` : ''}`}>
      <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-border" />
      <div className={cn('absolute top-1/2 h-1 -translate-y-1/2 rounded-full opacity-55', tone)} style={{ left: `${x(d.early)}%`, width: `${Math.max(1.5, x(d.safe) - x(d.early))}%` }} />
      {d.due && <div className="absolute top-0 h-full w-[2px] -translate-x-1/2 rounded bg-foreground" style={{ left: `${x(d.due)}%` }} />}
      <div className={cn('absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card', tone)} style={{ left: `${x(d.finish)}%` }} />
    </div>
  );
}

function StatusBadge({ d }: { d: ForecastDates }) {
  const { tx } = useTx();
  const k = toneOf(d);
  const Icon = k === 'late' ? AlertTriangle : k === 'risk' ? Hourglass : k === 'ok' ? CircleCheck : Info;
  return <span className={cn('inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold', k === 'late' ? 'bg-rose-600 text-white' : k === 'risk' ? 'bg-amber-500 text-black' : k === 'ok' ? 'bg-emerald-600 text-white' : 'bg-muted text-muted-foreground')}><Icon className="h-3 w-3" />{tx(TONE_LABEL[k])}</span>;
}

function Delta({ days }: { days: number | null | undefined }) {
  const { tx } = useTx();
  if (days == null || Math.abs(days) < 0.05) return null;
  return <span className={cn('shrink-0 rounded px-1 py-0.5 font-mono text-[10px] font-semibold', days < 0 ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300' : 'bg-rose-600/15 text-rose-700 dark:text-rose-300')} title={days < 0 ? tx('Earlier than as things stand') : tx('Later than as things stand')}><span dir="ltr">{signed(round1(days))}</span> {tx('d')}</span>;
}

// ─────────────────────────────────────────────────────────── the panel

export const ForecastPanel = memo(function ForecastPanel({ fc, loading, error, draft, setDraft, applied, onRun, onBase, showing, setShowing, onJump, onPick, areaName, onRefresh }: {
  fc: TwinForecast | undefined; loading: boolean; error: string | null;
  /** the changes being put together, and the ones the scenario on show was run with */
  draft: ForecastChange[]; setDraft: (c: ForecastChange[]) => void; applied: ForecastChange[] | null;
  onRun: (c: ForecastChange[]) => void; onBase: () => void;
  /** which plan the figures and the scene show while a scenario is run */
  showing: 'base' | 'scenario'; setShowing: (s: 'base' | 'scenario') => void;
  onJump: (ms: number) => void; onPick: (p: TwinPick) => void; areaName: (code: string | null | undefined) => string; onRefresh: () => void;
}) {
  const { tx, pick } = useTx();
  const [filter, setFilter] = useState<'all' | 'watch'>('all');
  const [openOrder, setOpenOrder] = useState<string | null>(null);
  const acc = useQuery({ queryKey: ['twin-forecast-accuracy'], queryFn: () => api.get<ForecastAccuracy>('/twin/forecast/accuracy'), staleTime: 300_000, retry: false });
  const scale = useMemo(() => {
    if (!fc) return { from: 0, to: 1 };
    const from = +new Date(fc.horizon.from);
    const to = Math.max(from + DAY, ...fc.orders.flatMap((o) => [+new Date(o.safe), o.due ? +new Date(o.due) : 0]));
    return { from, to: to + (to - from) * 0.03 };
  }, [fc]);
  if (!fc) return <div className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">{error ?? (loading ? tx('Working out the forecast...') : tx('No forecast yet'))}</div>;

  const scenario = fc.changes.length > 0;
  const base = fc.compare?.kpis;
  const k = fc.kpis;
  const orders = filter === 'watch' ? fc.orders.filter((o) => o.late || o.atRisk || o.isNew || Math.abs(o.deltaDays ?? 0) >= 0.05) : fc.orders;
  const unitsOf = (o: ForecastOrder) => fc.units.filter((u) => u.orderId === o.id);
  const better = (now: number, was: number | undefined) => (was == null || now === was ? null : now < was);
  const b = fc.bottleneck;
  // what the scenario moves: the orders that finish on another day, and whether any key figure differs
  const moved = { earlier: fc.orders.filter((o) => !o.isNew && (o.deltaDays ?? 0) <= -0.05).length, later: fc.orders.filter((o) => !o.isNew && (o.deltaDays ?? 0) >= 0.05).length };
  const figuresMoved = !!base && (base.onTime !== k.onTime || base.atRisk !== k.atRisk || base.late !== k.late || base.lateDays !== k.lateDays || Math.round(base.remainingHours) !== Math.round(k.remainingHours)
    || (base.lastFinish ? fmtDayMonth(base.lastFinish) : null) !== (k.lastFinish ? fmtDayMonth(k.lastFinish) : null));
  const maxWait = Math.max(1, ...fc.waits.map((w) => w.hours));
  const bt = acc.data?.backtest;
  const rec = acc.data?.record;

  return (
    <div className="space-y-5" data-testid="forecast-panel">
      {/* which plan is on show */}
      <div className={cn('rounded-lg border p-2.5 text-xs', scenario ? 'border-indigo-500/50 bg-indigo-500/5' : 'bg-muted/40')}>
        <div className="flex items-start gap-2">
          {scenario ? <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" /> : <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />}
          <div className="min-w-0 flex-1">
            <div className="font-semibold" data-testid="forecast-plan">{scenario ? tx('Scenario') : tx('Forecast as things stand')}</div>
            {scenario
              ? <ul className="mt-0.5 space-y-0.5 text-muted-foreground">{fc.changes.map((c, i) => <li key={i}>{changeText(c, tx, areaName)}</li>)}</ul>
              : <div className="text-muted-foreground">{tx('From the live records at {{time}}: the plan loaded on the stations with the times the plant really takes, run {{runs}} times for the range of each date.', { time: fmtTime(fc.generatedAt), runs: fc.runs })}</div>}
          </div>
          <button onClick={onRefresh} title={tx('Work the forecast out again from the records as they are now')} aria-label={tx('Work the forecast out again from the records as they are now')} className="grid h-7 w-7 shrink-0 place-items-center rounded-md border bg-background hover:bg-muted"><RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} /></button>
        </div>
        {applied && (
          <div className="mt-2 inline-flex h-7 overflow-hidden rounded-md border bg-background" role="group" aria-label={tx('Which plan to show')}>
            {([['base', 'As things stand'], ['scenario', 'Scenario']] as Array<['base' | 'scenario', string]>).map(([v, l]) => (
              <button key={v} onClick={() => setShowing(v)} aria-pressed={showing === v} className={cn('px-2.5 text-xs font-medium', showing === v ? 'bg-indigo-600 text-white' : 'hover:bg-muted')} data-testid={`forecast-show-${v}`}>{tx(l)}</button>
            ))}
          </div>
        )}
        {error && <div className="mt-2 rounded bg-rose-600 px-2 py-1 text-white" data-testid="forecast-error">{error}</div>}
      </div>

      {/* key figures */}
      <div className="grid grid-cols-3 gap-2" data-testid="forecast-kpis">
        <Figure label={tx('On time')} value={k.onTime} was={base?.onTime} tone="good" better={base ? better(base.onTime, k.onTime) : null} />
        <Figure label={tx('At risk')} value={k.atRisk} was={base?.atRisk} tone={k.atRisk ? 'warn' : undefined} better={better(k.atRisk, base?.atRisk)} />
        <Figure label={tx('Late')} value={k.late} was={base?.late} tone={k.late ? 'bad' : undefined} better={better(k.late, base?.late)} />
        <Figure date label={tx('Last finish')} value={k.lastFinish ? fmtDayMonth(k.lastFinish) : '—'} was={base?.lastFinish ? fmtDayMonth(base.lastFinish) : null} better={base?.lastFinish && k.lastFinish ? better(+new Date(k.lastFinish), +new Date(base.lastFinish)) : null} />
        <Figure label={tx('Days late in all')} value={k.lateDays} was={base?.lateDays} tone={k.lateDays ? 'bad' : undefined} better={better(k.lateDays, base?.lateDays)} />
        <Figure label={tx('Work left, hours')} value={Math.round(k.remainingHours)} was={base ? Math.round(base.remainingHours) : null} />
        {base && (
          <div className="col-span-3 -mt-0.5 text-[11px] text-muted-foreground" data-testid="forecast-moved">
            {moved.earlier && moved.later ? tx('{{earlier}} order(s) finish earlier and {{later}} later than as things stand.', moved)
              : moved.earlier ? tx('{{n}} order(s) finish earlier than as things stand, and none later.', { n: moved.earlier })
                : moved.later ? tx('{{n}} order(s) finish later than as things stand, and none earlier.', { n: moved.later })
                  : tx('No order finishes earlier or later than as things stand.')}
            {figuresMoved && <> {tx('The small figure beside a number is what it is as things stand.')}</>}
          </div>
        )}
      </div>

      {/* bottleneck */}
      <Section title={tx('Bottleneck')} icon={Gauge}>
        {b ? (
          <div className="rounded-lg border border-amber-500/50 bg-amber-500/5 p-2.5 text-xs space-y-1.5" data-testid="forecast-bottleneck">
            <div className="flex flex-wrap items-baseline gap-x-2"><Mono className="text-sm font-bold">{b.stations.join(' · ')}</Mono><span className="text-muted-foreground">{areaName(b.area)}</span>{fc.compare && fc.compare.bottleneck !== b.station && <span className="text-muted-foreground">({tx('as things stand')}: <span dir="ltr" className="font-mono">{fc.compare.bottleneckStations.join(' · ') || '—'}</span>)</span>}</div>
            <div>{b.stations.length > 1
              ? tx('Units stand {{hours}} working hours in all waiting for a free crew at these {{k}} stations, which share their work; {{n}} of them wait more than half an hour. Together the stations are loaded to {{pct}}% over the next 10 working days.', { hours: b.queueHours, k: b.stations.length, n: b.waiting, pct: Math.round(b.utilization) })
              : tx('Units stand {{hours}} working hours in all waiting for a free crew here; {{n}} of them wait more than half an hour. The station is loaded to {{pct}}% over the next 10 working days.', { hours: b.queueHours, n: b.waiting, pct: Math.round(b.utilization) })}</div>
            {b.gain && (b.gain.orders > 0 || b.gain.unitDays >= 0.1) && (
              <div className="flex items-start gap-1.5 rounded-md bg-background/70 p-1.5">
                <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span className="min-w-0 flex-1">{tx('One more crew here: {{orders}} order(s) finish earlier, {{days}} unit-days saved, last finish {{last}}.', { orders: b.gain.orders, days: b.gain.unitDays, last: b.gain.lastFinish ? fmtDay(b.gain.lastFinish) : '—' })}</span>
                <button onClick={() => { const c: ForecastChange[] = [...draft.filter((x) => !(x.kind === 'crew' && x.station === b.station)), { kind: 'crew', station: b.station, delta: 1 }]; setDraft(c); onRun(c); }} className="h-6 shrink-0 rounded bg-indigo-600 px-2 text-[11px] font-medium text-white hover:bg-indigo-700" data-testid="forecast-try-crew">{tx('Try it')}</button>
              </div>
            )}
          </div>
        ) : <div className="rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground"><ShieldCheck className="mx-auto mb-1 h-4 w-4 text-emerald-600" />{tx('No station holds work up for more than two hours in this plan')}</div>}
      </Section>

      {/* orders */}
      <Section title={tx('Orders')} icon={Target} count={fc.orders.length}
        action={<div className="inline-flex h-6 overflow-hidden rounded-md border text-[11px]" role="group">{([['all', 'All'], ['watch', scenario ? 'Changed or at risk' : 'Late or at risk']] as Array<['all' | 'watch', string]>).map(([v, l]) => <button key={v} onClick={() => setFilter(v)} aria-pressed={filter === v} className={cn('px-2 font-medium', filter === v ? 'bg-brand-700 text-white' : 'hover:bg-muted')}>{tx(l)}</button>)}</div>}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground">
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-foreground/70" />{tx('expected finish')}</span>
          <span className="inline-flex items-center gap-1"><span className="h-1 w-4 rounded-full bg-foreground/40" />{tx('earliest likely to safe date')}</span>
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-[2px] bg-foreground" />{tx('planned end')}</span>
        </div>
        <div dir="ltr" className={cn('flex justify-between text-[10px] text-muted-foreground', dayFace())}><span>{fmtDay(scale.from)}</span><span>{fmtDay(scale.to)}</span></div>
        <div className="space-y-1.5" data-testid="forecast-orders">
          {orders.map((o) => {
            const us = unitsOf(o);
            const open = openOrder === o.id;
            return (
              <div key={o.id} className={cn('rounded-md border', o.late ? 'border-rose-500/40' : o.atRisk ? 'border-amber-500/50' : '')} data-order={o.orderNo}>
                <button onClick={() => setOpenOrder(open ? null : o.id)} aria-expanded={open} className="w-full px-2 py-1.5 text-start hover:bg-muted/40">
                  <div className="flex items-center gap-1.5 text-xs">
                    <Mono className="truncate text-xs font-semibold">{o.orderNo}</Mono>
                    {o.isNew && <span className="shrink-0 rounded bg-indigo-600 px-1 py-0.5 text-[10px] font-semibold text-white">{tx('New')}</span>}
                    {!o.released && !o.isNew && <span className="shrink-0 rounded border px-1 py-0.5 text-[10px] text-muted-foreground">{tx('Not released')}</span>}
                    <span className="ms-auto flex shrink-0 items-center gap-1"><Delta days={o.deltaDays} /><StatusBadge d={o} /></span>
                  </div>
                  <RangeBar d={o} from={scale.from} to={scale.to} />
                  <div className="flex flex-wrap items-baseline gap-x-2 text-[11px] text-muted-foreground">
                    <span>{tx('Expected')} <b className="font-semibold text-foreground">{fmtDay(o.finish)}</b></span>
                    <span>{tx('safe')} {fmtDay(o.safe)}</span>
                    {o.due && <span>{tx('planned end')} {fmtDay(o.due)}</span>}
                    {o.due && !o.late && <span className="ms-auto" title={tx('Chance of finishing after the planned end: {{n}}%', { n: o.risk })}><span dir="ltr">{o.risk}%</span></span>}
                    {o.late && o.slackDays != null && <span className="ms-auto font-semibold text-rose-600">{tx('{{n}} day(s) late', { n: Math.ceil(-o.slackDays) })}</span>}
                  </div>
                </button>
                {open && (
                  <div className="space-y-1 border-t px-2 py-1.5 text-[11px]">
                    <div className="text-muted-foreground">{[o.customer ? pick(o, 'customer') : null, o.project, o.family, tx('{{n}} unit(s)', { n: o.units }), `${tx('priority')} ${o.priority}`].filter(Boolean).join(' · ')}</div>
                    {o.due && !o.late && <div className="text-muted-foreground">{tx('Chance of finishing after the planned end: {{n}}%', { n: o.risk })}</div>}
                    {us.map((u) => (
                      <button key={u.id} onClick={() => onPick({ kind: 'unit', id: u.id })} className="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-start hover:bg-muted/60">
                        <span className={cn('h-2 w-2 shrink-0 rounded-full', TONE_BG[toneOf(u)])} />
                        <Mono className="text-[11px] font-semibold">{u.serial}</Mono>
                        <span className="truncate text-muted-foreground">{u.waiting[0] ? `${tx('waits for')}: ${tx(WHY[u.waiting[0].why]).toLowerCase()}` : areaName(u.area)}</span>
                        <span className="ms-auto shrink-0">{fmtDay(u.finish)}</span>
                      </button>
                    ))}
                    {!us.length && <div className="text-muted-foreground">{o.isNew ? tx('Its units come onto the floor as the plan starts them') : tx('No unit is released yet: its units come onto the floor as the plan starts them')}</div>}
                    <button onClick={() => onJump(+new Date(o.finish) - 60_000)} className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 hover:bg-muted"><Play className="h-3 w-3 rtl:rotate-180" />{tx('Show the floor when it finishes')}</button>
                  </div>
                )}
              </div>
            );
          })}
          {!orders.length && <div className="rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground">{filter === 'watch' ? tx('No order is late or at risk in this plan') : tx('No open order')}</div>}
        </div>
      </Section>

      {/* where work waits */}
      {fc.waits.length > 0 && (
        <Section title={tx('Where work waits')} icon={Hourglass}>
          <div className="space-y-1.5" data-testid="forecast-waits">
            {fc.waits.map((w) => (
              <div key={w.why} className="text-xs">
                <div className="flex justify-between gap-2"><span>{tx(WHY[w.why])}</span><Qty n={w.hours} unit={tx('h')} /></div>
                <div className="mt-0.5 h-1.5 overflow-hidden rounded bg-muted"><div className="h-full rounded bg-[#2370cd]" style={{ width: `${Math.max(2, (w.hours / maxWait) * 100)}%` }} /></div>
              </div>
            ))}
            <div className="text-[11px] text-muted-foreground">{tx('Working hours that the steps of this plan stand waiting, by what they wait for.')}</div>
          </div>
        </Section>
      )}

      {/* FAT dates booked with the customer */}
      {fc.fats.length > 0 && (
        <Section title={tx('Booked FAT dates')} icon={CalendarClock} count={fc.fats.length}>
          <div className="space-y-1">
            {fc.fats.map((f) => (
              <div key={f.fatNo} className={cn('rounded-md border px-2 py-1.5 text-xs', f.atRisk && 'border-rose-500/40')}>
                <div className="flex items-center gap-1.5"><Mono className="text-xs font-semibold">{f.fatNo}</Mono><span className="text-muted-foreground">FAT-{f.round} · {when(f.at)}</span>
                  <span className={cn('ms-auto rounded px-1.5 py-0.5 text-[10px] font-semibold', f.atRisk ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white')}>{f.atRisk ? tx('At risk') : tx('On time')}</span></div>
                <div className="text-[11px] text-muted-foreground">{tx('{{ready}} of {{n}} unit(s) ready by then', { ready: f.ready, n: f.units })}{f.atRisk ? ` · ${tx('the last one {{n}} day(s) after', { n: f.lateDays })}` : ''}</div>
              </div>
            ))}
          </div>
        </Section>
      )}

      <ScenarioBuilder fc={fc} draft={draft} setDraft={setDraft} applied={applied} onRun={onRun} onBase={onBase} loading={loading} areaName={areaName} />

      {/* what the forecast took for granted */}
      <Section title={tx('What the forecast took for granted')} icon={Info} open={false} count={fc.assumptions.length}>
        <ul className="space-y-1 text-xs text-muted-foreground" data-testid="forecast-assumptions">
          {fc.assumptions.map((a, i) => <li key={i} className="flex gap-1.5"><span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-muted-foreground" /><span>{assumptionText(a, tx)}</span></li>)}
        </ul>
      </Section>

      {/* how right it has been */}
      <Section title={tx('How right the forecast has been')} icon={ShieldCheck} open={false}>
        {bt && bt.forecasts > 0 ? (
          <div className="space-y-2 text-xs" data-testid="forecast-accuracy">
            <div className="text-muted-foreground">{tx('The forecast was rebuilt at {{moments}} past moments from only what was known then: {{n}} forecasts of {{units}} units, set against the day each unit really finished.', { moments: bt.moments, n: bt.forecasts, units: bt.units })}</div>
            <table className="w-full text-start">
              <thead><tr className="text-[11px] text-muted-foreground"><th className="py-1 text-start font-medium" /><th className="py-1 text-end font-medium">{tx('Forecast')}</th><th className="py-1 text-end font-medium">{tx('Plan at standard times')}</th></tr></thead>
              <tbody className="[&_td]:border-t [&_td]:py-1">
                {/* the cell follows the page so that a figure stands under its heading in both languages; only the figure is written left to right */}
                {([['Mean error, working hours', bt.meanAbsHours, bt.standard.meanAbsHours, ''], ['Right day', bt.sameDay, bt.standard.sameDay, '%'], ['Within one day', bt.within1, bt.standard.within1, '%']] as Array<[string, number | null, number | null, string]>).map(([label, ours, std, unit]) => (
                  <tr key={label}><td>{tx(label)}</td><td className="ps-2 text-end font-mono font-semibold"><span dir="ltr">{ours ?? '—'}{unit}</span></td><td className="ps-2 text-end font-mono"><span dir="ltr">{std ?? '—'}{unit}</span></td></tr>
                ))}
              </tbody>
            </table>
            {bt.safeHeld != null && <div><div className="flex justify-between"><span>{tx('Safe date kept')}</span><span dir="ltr" className="font-mono font-semibold">{bt.safeHeld}%</span></div><Bar value={bt.safeHeld} tone="good" className="mt-1" /></div>}
            {bt.byHorizon.length > 1 && (
              <div className="space-y-0.5 text-[11px] text-muted-foreground">
                {bt.byHorizon.map((h) => <div key={h.fromDays} className="flex justify-between"><span>{h.toDays == null ? tx('More than {{n}} days ahead', { n: h.fromDays }) : tx('{{a}} to {{b}} days ahead', { a: h.fromDays, b: h.toDays })} ({h.n})</span><Qty n={h.meanAbsDays ?? '—'} unit={tx('d')} /></div>)}
              </div>
            )}
            {bt.leftOut > 0 && <div className="text-[11px] text-muted-foreground">{tx('{{n}} finished unit(s) are left out: their records lie outside the working calendar, so their timing teaches nothing about a working day.', { n: bt.leftOut })}</div>}
            {rec && <div className="text-[11px] text-muted-foreground">{rec.n > 0
              ? tx('Day by day the plant keeps one forecast per unit: {{kept}} kept, {{n}} of them checked against the real finish (mean error {{err}} days).', { kept: rec.kept, n: rec.n, err: rec.meanAbsDays ?? '—' })
              : tx('Day by day the plant keeps one forecast per unit ({{kept}} so far); each is checked when its unit finishes.', { kept: rec.kept })}</div>}
          </div>
        ) : <div className="rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground">{acc.isLoading ? tx('Checking past forecasts...') : tx('Too few finished units on record to check the forecast yet')}</div>}
        <div className="rounded-md bg-muted/50 p-2 text-[11px] text-muted-foreground">
          {tx('Times read from {{n}} finished steps over {{days}} days.', { n: fc.calibration.operations, days: fc.calibration.days })}{' '}
          {fc.calibration.margin ? tx('The safe date adds {{safe}}% of the working time still ahead, and the early date takes off {{early}}%: what {{n}} past forecasts missed.', { safe: fc.calibration.margin.safePct, early: Math.abs(fc.calibration.margin.earlyPct), n: fc.calibration.margin.forecasts }) : tx('The range of each date comes from the runs alone until enough past forecasts are on record.')}
        </div>
      </Section>
    </div>
  );
});

// ─────────────────────────────────────────────────────────── scenario builder

const KINDS: Array<[ForecastChange['kind'], string]> = [
  ['crew', 'Crews at a station'], ['overtime', 'Overtime'], ['down', 'A station or machine stops'], ['delay', 'Work on an order waits'],
  ['hold', 'A unit is put on hold'], ['release', 'A hold is released'], ['priority', 'Another priority for an order'], ['order', 'A new order'],
];
const field = 'h-7 w-full rounded-md border bg-background px-1.5 py-0 text-xs';
/** A drop-down: its arrow is drawn on the right in both languages, so the room for it is kept on that side. */
const pickField = 'h-7 w-full rounded-md border bg-background py-0 pl-1.5 pr-6 text-xs';

function ScenarioBuilder({ fc, draft, setDraft, applied, onRun, onBase, loading, areaName }: {
  fc: TwinForecast; draft: ForecastChange[]; setDraft: (c: ForecastChange[]) => void; applied: ForecastChange[] | null;
  onRun: (c: ForecastChange[]) => void; onBase: () => void; loading: boolean; areaName: (code: string | null | undefined) => string;
}) {
  const { tx, pick } = useTx();
  const [kind, setKind] = useState<ForecastChange['kind']>('crew');
  const [f, setF] = useState<Record<string, string>>({ delta: '1', hours: '2', days: '14', stop: '2', wait: '5', hold: '3', priority: '1', quantity: '4' });
  const [name, setName] = useState('');
  const set = (k: string, v: string) => setF((o) => ({ ...o, [k]: v }));
  const saved = useQuery({ queryKey: ['twin-scenarios'], queryFn: () => api.get<TwinScenario[]>('/twin/scenarios'), staleTime: 60_000, retry: false });
  const save = useAction((v: { name: string; changes: ForecastChange[] }) => api.post<TwinScenario>('/twin/scenarios', v), { success: tx('Scenario saved'), onDone: () => setName('') });
  const remove = useAction((id: string) => api.delete<{ ok: boolean }>(`/twin/scenarios/${id}`), { success: tx('Scenario removed') });
  const orders = fc.orders.filter((o) => !o.isNew);
  const num = (k: string) => Number(String(f[k] ?? '').replace(',', '.'));
  /** crews the chosen station has now: one cannot be taken from a station that has one */
  const crews = fc.stations.find((s) => s.code === f.station)?.capacity ?? 1;
  /** The change the form describes, or nothing while it is not complete. */
  const made = (): ForecastChange | null => {
    switch (kind) {
      case 'crew': return f.station && num('delta') && crews + num('delta') >= 1 ? { kind, station: f.station, delta: num('delta') } : null;
      case 'overtime': return num('hours') > 0 || f.saturday === '1' ? { kind, area: f.area || null, hours: num('hours') || 0, saturday: f.saturday === '1', days: num('days') || 14 } : null;
      case 'down': return f.target && num('stop') > 0 ? (f.target.startsWith('m:') ? { kind, machine: f.target.slice(2), days: num('stop') } : { kind, station: f.target.slice(2), days: num('stop') }) : null;
      case 'delay': return f.order && num('wait') > 0 ? { kind, order: f.order, days: num('wait') } : null;
      case 'hold': return f.unit && num('hold') > 0 ? { kind, unit: f.unit, days: num('hold') } : null;
      case 'release': return f.held ? { kind, unit: f.held } : null;
      case 'priority': return f.order && num('priority') ? { kind, order: f.order, priority: num('priority') } : null;
      case 'order': return f.family && num('quantity') > 0 ? { kind, family: f.family, quantity: num('quantity'), ...(f.start ? { start: f.start } : {}), ...(f.due ? { due: f.due } : {}) } : null;
      default: return null;
    }
  };
  const change = made();
  const same = applied != null && JSON.stringify(applied) === JSON.stringify(draft);
  const days = (k: string, label: string, max = 60) => <label className="block"><span className="text-[11px] text-muted-foreground">{tx(label)}</span><input value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} inputMode="decimal" type="number" min={0.5} max={max} step={0.5} dir="ltr" className={field} /></label>;
  const orderSelect = (
    <label className="block"><span className="text-[11px] text-muted-foreground">{tx('Order')}</span>
      <select value={f.order ?? ''} onChange={(e) => set('order', e.target.value)} className={pickField} dir="ltr" data-testid="sc-order"><option value="">—</option>{orders.map((o) => <option key={o.id} value={o.orderNo}>{o.orderNo}</option>)}</select>
    </label>
  );
  return (
    <Section title={tx('What if')} icon={FlaskConical} count={draft.length || undefined}>
      <div className="space-y-2 rounded-lg border p-2.5" data-testid="scenario-builder">
        {draft.length > 0 && (
          <ul className="space-y-1">
            {draft.map((c, i) => (
              <li key={i} className="flex items-start gap-1.5 rounded-md bg-indigo-500/10 px-2 py-1 text-xs">
                <span className="min-w-0 flex-1">{changeText(c, tx, (code) => areaName(code))}</span>
                <button onClick={() => setDraft(draft.filter((_, j) => j !== i))} title={tx('Take this change out')} aria-label={tx('Take this change out')} className="shrink-0 text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" /></button>
              </li>
            ))}
          </ul>
        )}
        <div className="grid grid-cols-2 gap-1.5">
          <label className="col-span-2 block"><span className="text-[11px] text-muted-foreground">{tx('Change')}</span>
            <select value={kind} onChange={(e) => setKind(e.target.value as ForecastChange['kind'])} className={pickField} data-testid="sc-kind">{KINDS.map(([v, l]) => <option key={v} value={v}>{tx(l)}</option>)}</select>
          </label>
          {kind === 'crew' && <>
            <label className="block"><span className="text-[11px] text-muted-foreground">{tx('Station')}</span>
              <select value={f.station ?? ''} onChange={(e) => set('station', e.target.value)} className={pickField} dir="ltr" data-testid="sc-station"><option value="">—</option>{fc.stations.map((s) => <option key={s.id} value={s.code}>{s.code} ({s.capacity})</option>)}</select></label>
            <label className="block"><span className="text-[11px] text-muted-foreground">{tx('Crews')}</span>
              <select value={f.delta} onChange={(e) => set('delta', e.target.value)} className={pickField} dir="ltr">{[['1', '+1'], ['2', '+2'], ['3', '+3'], ...(crews > 1 || f.delta === '-1' ? [['-1', '−1']] : [])].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          </>}
          {kind === 'overtime' && <>
            <label className="col-span-2 block"><span className="text-[11px] text-muted-foreground">{tx('Area')}</span>
              <select value={f.area ?? ''} onChange={(e) => set('area', e.target.value)} className={pickField}><option value="">{tx('All areas')}</option>{fc.options.areas.map((a) => <option key={a.code} value={a.code}>{pick(a)}</option>)}</select></label>
            <label className="block"><span className="text-[11px] text-muted-foreground">{tx('Hours a day')}</span><input value={f.hours ?? ''} onChange={(e) => set('hours', e.target.value)} type="number" min={0} max={6} step={0.5} dir="ltr" className={field} /></label>
            {days('days', 'For how many days')}
            <label className="col-span-2 flex items-center gap-2 text-xs"><input type="checkbox" className="rounded" checked={f.saturday === '1'} onChange={(e) => set('saturday', e.target.checked ? '1' : '')} />{tx('Saturdays worked')}</label>
          </>}
          {kind === 'down' && <>
            <label className="block"><span className="text-[11px] text-muted-foreground">{tx('Station or machine')}</span>
              <select value={f.target ?? ''} onChange={(e) => set('target', e.target.value)} className={pickField} dir="ltr" data-testid="sc-target"><option value="">—</option>
                <optgroup label={tx('Stations')}>{fc.stations.map((s) => <option key={s.id} value={`s:${s.code}`}>{s.code}</option>)}</optgroup>
                <optgroup label={tx('Machines')}>{fc.options.machines.map((m) => <option key={m.code} value={`m:${m.code}`}>{m.code}</option>)}</optgroup>
              </select></label>
            {days('stop', 'Working days stopped', 30)}
          </>}
          {kind === 'delay' && <>{orderSelect}{days('wait', 'Days it waits', 90)}</>}
          {kind === 'hold' && <>
            <label className="block"><span className="text-[11px] text-muted-foreground">{tx('Unit')}</span>
              <select value={f.unit ?? ''} onChange={(e) => set('unit', e.target.value)} className={pickField} dir="ltr"><option value="">—</option>{fc.units.map((u) => <option key={u.id} value={u.serial}>{u.serial}</option>)}</select></label>
            {days('hold', 'Days on hold', 90)}
          </>}
          {kind === 'release' && (
            <label className="col-span-2 block"><span className="text-[11px] text-muted-foreground">{tx('Unit on hold')}</span>
              <select value={f.held ?? ''} onChange={(e) => set('held', e.target.value)} className={pickField} dir="ltr"><option value="">{fc.options.held.length ? '—' : tx('No unit is on hold')}</option>{fc.options.held.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
          )}
          {kind === 'priority' && <>{orderSelect}
            <label className="block"><span className="text-[11px] text-muted-foreground">{tx('Priority (1 is first)')}</span>
              <select value={f.priority} onChange={(e) => set('priority', e.target.value)} className={pickField} dir="ltr">{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
          </>}
          {kind === 'order' && <>
            <label className="block"><span className="text-[11px] text-muted-foreground">{tx('Product family')}</span>
              <select value={f.family ?? ''} onChange={(e) => set('family', e.target.value)} className={pickField} data-testid="sc-family"><option value="">—</option>{fc.options.families.map((x) => <option key={x.code} value={x.code}>{x.code} · {pick(x)}</option>)}</select></label>
            <label className="block"><span className="text-[11px] text-muted-foreground">{tx('Units')}</span><input value={f.quantity ?? ''} onChange={(e) => set('quantity', e.target.value)} type="number" min={1} max={12} step={1} dir="ltr" className={field} /></label>
            <label className="block"><span className="text-[11px] text-muted-foreground">{tx('Start (empty: now)')}</span><input value={f.start ?? ''} onChange={(e) => set('start', e.target.value)} type="date" dir="ltr" className={field} /></label>
            <label className="block"><span className="text-[11px] text-muted-foreground">{tx('Planned end (optional)')}</span><input value={f.due ?? ''} onChange={(e) => set('due', e.target.value)} type="date" dir="ltr" className={field} /></label>
          </>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button disabled={!change || draft.length >= 12} onClick={() => change && setDraft([...draft, change])} className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs font-medium hover:bg-muted disabled:opacity-50" data-testid="sc-add"><Plus className="h-3.5 w-3.5" />{tx('Add the change')}</button>
          <button disabled={!draft.length || loading || same} onClick={() => onRun(draft)} className="inline-flex h-7 items-center gap-1 rounded-md bg-indigo-600 px-2.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50" data-testid="sc-run"><Play className="h-3.5 w-3.5 rtl:rotate-180" />{tx('Run the scenario')}</button>
          {(applied || draft.length > 0) && <button onClick={() => { setDraft([]); onBase(); }} className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs hover:bg-muted" data-testid="sc-clear"><Undo2 className="h-3.5 w-3.5" />{tx('Clear')}</button>}
        </div>
        {fc.canSave && draft.length > 0 && (
          <div className="flex items-center gap-1.5 border-t pt-2">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={tx('Name to keep it under')} aria-label={tx('Name to keep it under')} className={cn(field, 'flex-1')} data-testid="sc-name" />
            <button disabled={!name.trim() || save.isPending} onClick={() => save.mutate({ name: name.trim(), changes: draft })} className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-xs font-medium hover:bg-muted disabled:opacity-50" data-testid="sc-save"><Save className="h-3.5 w-3.5" />{tx('Save')}</button>
          </div>
        )}
        <div className="text-[11px] text-muted-foreground">{tx('A scenario changes nothing in the plant: it is the forecast worked out again with these changes, drawn with the same numbers, so the difference is the change and not chance.')}</div>
      </div>
      {(saved.data?.length ?? 0) > 0 && (
        <div className="space-y-1" data-testid="scenario-saved">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{tx('Saved scenarios')}</div>
          {saved.data!.map((s) => (
            <div key={s.id} className="flex items-stretch overflow-hidden rounded-md border text-xs">
              <button onClick={() => { setDraft(s.changes); onRun(s.changes); }} className="min-w-0 flex-1 px-2 py-1.5 text-start hover:bg-muted/50" title={tx('Run this scenario on the plant as it is now')}>
                <div className="truncate font-semibold">{s.name}</div>
                <div className="truncate text-[11px] text-muted-foreground">{s.changes.map((c) => changeText(c, tx, (code) => areaName(code))).join(' · ')}</div>
                {s.result && <div className="text-[11px] text-muted-foreground">{fmtDate(s.createdAt)}{s.createdBy ? ` · ${s.createdBy}` : ''} · {tx('late')} <span dir="ltr" className="font-mono">{s.result.base ? `${s.result.base.late} → ` : ''}{s.result.kpis.late}</span> · {tx('at risk')} <span dir="ltr" className="font-mono">{s.result.base ? `${s.result.base.atRisk} → ` : ''}{s.result.kpis.atRisk}</span></div>}
              </button>
              {fc.canSave && <button onClick={() => remove.mutate(s.id)} disabled={remove.isPending} title={tx('Remove')} aria-label={tx('Remove')} className="grid shrink-0 place-items-center border-s px-2 text-muted-foreground hover:bg-muted/50 hover:text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>}
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

// ─────────────────────────────────────────────────────────── what is selected, in the plan

/** A unit in the plan: where it is at the time shown, when it is expected to finish and how sure that is, and the steps still ahead of it. */
export function ForecastUnitCard({ id, fc, play, ix, t, frame, areaName, onClose, onZoom, onJump }: {
  id: string; fc: TwinForecast; play: ForecastPlay; ix: ReplayIndex; t: number; frame: Frame; areaName: (code: string) => string; onClose: () => void; onZoom: () => void; onJump: (ms: number) => void;
}) {
  const { tx, pick } = useTx();
  const u = play.units.find((x) => x.id === id);
  const fu = frame.units.find((x) => x.id === id);
  if (!u) return <Card title={tx('Unit')} onClose={onClose}><div className="text-xs text-muted-foreground">{tx('This unit is not in the plan')}</div></Card>;
  const dates: ForecastDates | undefined = fc.units.find((x) => x.id === id) ?? fc.orders.find((o) => o.orderNo === u.orderNo);
  const waiting = fc.units.find((x) => x.id === id)?.waiting ?? [];
  const steps = fc.units.find((x) => x.id === id)?.steps;
  const first = u.stays[0];
  const crews = ix.people.filter((p) => p.work.some((w) => w.unitId === id && w.from <= t && t < w.to));
  return (
    <Card title={<span dir="ltr" className="font-mono">{u.serial}</span>} onClose={onClose}>
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <span dir="ltr">{[u.tag, u.jobNo ?? u.orderNo].filter(Boolean).join(' · ')}</span>
        {u.planned && <span className="rounded bg-violet-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">{tx('Not released yet')}</span>}
        {dates && <StatusBadge d={dates} />}
      </div>
      {fu ? <Row k={tx('Position at this time')}>{areaName(fu.area)} · <Mono className="text-xs">{fu.slot}</Mono></Row>
        : <div className="text-xs text-muted-foreground">{first && t < +new Date(first.from) ? tx('Comes onto the floor {{when}}', { when: when(first.from) }) : u.leave && t >= +new Date(u.leave) ? tx('Has left the plant by this time') : tx('Not on the floor at this time')}</div>}
      {fu && <div><div className="flex justify-between text-xs text-muted-foreground"><span>{tx('Progress at this time')}</span><span dir="ltr">{fu.progress}%</span></div><Bar value={fu.progress} className="mt-1" /></div>}
      {u.finish && dates && (
        <div className="space-y-1 rounded-md border p-2 text-xs">
          <div className="flex justify-between gap-2"><span className="text-muted-foreground">{tx('Expected finish')}</span><b dir="ltr">{when(u.finish)}</b></div>
          {fc.units.some((x) => x.id === id) && <div className="flex justify-between gap-2"><span className="text-muted-foreground">{tx('Earliest likely to safe date')}</span><span dir="ltr">{fmtDay(dates.early)} – {fmtDay(dates.safe)}</span></div>}
          {u.due && <div className="flex justify-between gap-2"><span className="text-muted-foreground">{tx('Planned end')}</span><span dir="ltr">{when(u.due)}</span></div>}
          {u.due && !dates.late && <div className="flex justify-between gap-2"><span className="text-muted-foreground">{tx('Chance of being late')}</span><span dir="ltr">{dates.risk}%</span></div>}
          {u.leave && <div className="flex justify-between gap-2"><span className="text-muted-foreground">{tx('Leaves the plant')}</span><span dir="ltr">{when(u.leave)}</span></div>}
          {dates.deltaDays != null && Math.abs(dates.deltaDays) >= 0.05 && <div className="flex justify-between gap-2"><span className="text-muted-foreground">{tx('Against the plan as things stand')}</span><Delta days={dates.deltaDays} /></div>}
        </div>
      )}
      {!u.finish && <div className="rounded-md bg-muted/50 p-2 text-xs text-muted-foreground">{tx('All its steps are finished: it waits to ship.')}</div>}
      {waiting.length > 0 && <Row k={tx('Waits now for')}>{waiting.map((w) => <div key={w.why} className="text-xs">{tx(WHY[w.why])}{w.station ? <> <Mono className="text-xs">{w.station}</Mono></> : null} <span className="text-muted-foreground">{tx('until')} <span dir="ltr">{when(w.until)}</span></span></div>)}</Row>}
      {crews.length > 0 && <Row k={tx('Crews on it at this time')}><span className="inline-flex items-center gap-1 text-xs"><Users className="h-3.5 w-3.5" /><span dir="ltr" className="font-mono">{crews.map((p) => play.people.find((x) => x.id === p.id)?.no ?? '').join(' · ')}</span></span></Row>}
      {u.ops.length > 0 && (
        <Row k={tx('Steps ahead in the plan')}>
          <div className="max-h-64 space-y-0.5 overflow-y-auto pe-1" data-testid="forecast-steps">
            {u.ops.map((o) => {
              const from = +new Date(o.from), to = +new Date(o.to);
              const st = steps?.find((x) => x.opNo === o.opNo);
              return (
                <button key={o.opNo} onClick={() => onJump(from + 60_000)} className={cn('flex w-full items-baseline gap-1.5 rounded px-1 py-0.5 text-start text-xs hover:bg-muted/60', to <= t && 'opacity-45', from <= t && t < to && 'bg-emerald-500/15 font-semibold')} title={tx('Show the floor at this step')}>
                  <span dir="ltr" className={cn('shrink-0 text-[11px]', dayFace())}>{fmtWhen(from, true)}</span>
                  <Mono className="shrink-0 text-[11px]">{o.station ?? '—'}</Mono>
                  <span className="min-w-0 truncate text-muted-foreground">{pick(o)}</span>
                  {st && (st.queueMin >= 30 || st.why) && <span className="ms-auto shrink-0 rounded bg-amber-500/20 px-1 text-[10px] text-amber-700 dark:text-amber-300" title={tx(WHY[st.why ?? 'queue'])}>{st.why ? tx(humanize(st.why)) : `${round1(st.queueMin / 60)} h`}</span>}
                </button>
              );
            })}
          </div>
        </Row>
      )}
      <div className="flex flex-wrap gap-2 pt-1">
        {!u.planned && <LinkBtn href={`/station/traveler/${u.id}`}>{tx('Open traveler')}</LinkBtn>}
        {fu && <TextBtn onClick={onZoom} icon={Crosshair}>{tx('Zoom to unit')}</TextBtn>}
        {u.finish && <TextBtn onClick={() => onJump(+new Date(u.finish!) - 60_000)} icon={Play}>{tx('Go to its finish')}</TextBtn>}
      </div>
    </Card>
  );
}

/** A crew figure of the plan: the station or machine it stands for and the steps the plan gives it. */
export function ForecastCrewCard({ id, play, t, onClose, onJump }: { id: string; play: ForecastPlay; t: number; onClose: () => void; onJump: (ms: number) => void }) {
  const { tx, pick } = useTx();
  const p = play.people.find((x) => x.id === id);
  if (!p) return <Card title={tx('Crew')} onClose={onClose}><div className="text-xs text-muted-foreground">{tx('This crew has no work in the plan')}</div></Card>;
  const seg = p.work.find((w) => +new Date(w.from) <= t && t < +new Date(w.to));
  return (
    <Card title={pick(p)} onClose={onClose} icon={HardHat}>
      <div className="text-xs"><Mono className="text-xs">{p.no}</Mono> <span className="text-muted-foreground">{p.machine ? tx('Machine operator') : tx('Station crew')}{p.department ? ` · ${tx(humanize(p.department))}` : ''}</span></div>
      <Row k={tx('At this time')}>{seg ? <><Mono className="text-xs">{seg.subject}</Mono> {pick(seg, 'label')}</> : <span className="text-muted-foreground">{tx('No step at this time')}</span>}</Row>
      <Row k={tx('Its steps in the plan')}>
        <div className="max-h-56 space-y-0.5 overflow-y-auto pe-1">
          {p.work.map((w) => (
            <button key={w.from + w.subject} onClick={() => onJump(+new Date(w.from) + 60_000)} className={cn('flex w-full items-baseline gap-1.5 rounded px-1 py-0.5 text-start text-xs hover:bg-muted/60', +new Date(w.to) <= t && 'opacity-45', w === seg && 'bg-emerald-500/15 font-semibold')}>
              <span dir="ltr" className={cn('shrink-0 text-[11px]', dayFace())}>{fmtWhen(w.from, true)}–{fmtTime(w.to)}</span><Mono className="shrink-0 text-[11px]">{w.subject}</Mono><span className="min-w-0 truncate text-muted-foreground">{pick(w, 'label')}</span>
            </button>
          ))}
        </div>
      </Row>
      <div className="flex gap-1.5 rounded-md bg-muted/50 p-2 text-[11px] text-muted-foreground"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />{tx('The plan loads stations and machines, not named people: this figure stands for the crew, at the unit or machine of its step.')}</div>
    </Card>
  );
}

/** What the plan says about a station. Stations of one kind in one area share their work, so the figures are those of the group. */
export function StationPlan({ fc, code }: { fc: TwinForecast; code: string }) {
  const { tx } = useTx();
  const group = fc.groups.find((g) => g.stations.includes(code));
  const shared = !!group && group.stations.length > 1;
  return <ForecastLoad title={tx('In the plan')} row={shared ? group : fc.stations.find((x) => x.code === code)} note={shared ? tx('{{stations}} share their work: the figures are for all of them together.', { stations: group!.stations.join(' · ') }) : undefined} />;
}

/** What the plan says about an area or a station, shown above its live card. */
export function ForecastLoad({ title, row, note }: { title: string; row: { utilization: number; queueHours: number; waiting: number } | undefined; note?: string }) {
  const { tx } = useTx();
  if (!row) return null;
  return (
    <div className="rounded-lg border border-indigo-500/40 bg-indigo-500/5 p-2.5 text-xs" data-testid="forecast-load">
      <div className="mb-1 flex items-center gap-1.5 font-semibold"><CalendarClock className="h-3.5 w-3.5 text-indigo-600" />{title}</div>
      <div className="grid grid-cols-3 gap-2">
        <div><div className="text-[11px] leading-tight text-muted-foreground">{tx('Loaded, next 10 days')}</div><div className="font-mono text-base font-bold" dir="ltr">{Math.round(row.utilization)}%</div></div>
        <div><div className="text-[11px] leading-tight text-muted-foreground">{tx('Hours units wait here')}</div><div className={cn('font-mono text-base font-bold', row.queueHours >= 8 && 'text-amber-600')} dir="ltr">{row.queueHours}</div></div>
        <div><div className="text-[11px] leading-tight text-muted-foreground">{tx('Steps that wait')}</div><div className="font-mono text-base font-bold" dir="ltr">{row.waiting}</div></div>
      </div>
      {note && <div className="mt-1.5 text-[11px] leading-snug text-muted-foreground">{note}</div>}
    </div>
  );
}

