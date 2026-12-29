'use client';

/**
 * Day replay controls: pick a day, play it at a chosen speed, drag the time,
 * and see the events of the day as marks on the time line. The scene shows
 * the plant as it was at the chosen time. The same bar plays the days ahead
 * of a forecast: the time line then runs from now to the end of the plan.
 */
import { useMemo } from 'react';
import { CalendarClock, Pause, Play, Radio, SkipBack } from 'lucide-react';

import { fmtDate, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import type { ForecastPlay, ReplayEventKind, TwinReplay } from './types';
import { fromPos, toPos, type ReplayIndex } from './frame';
import { dayFace, fmtDay, fmtDayNumber, fmtDayShort, fmtTime, fmtWhen } from './panels';

type Tx = (key: string, vars?: Record<string, unknown>) => string;
type Ev = TwinReplay['events'][number];

export const EVENT_COLOR: Record<ReplayEventKind, string> = {
  move: '#0ea5e9', start: '#10b981', done: '#14b8a6', hold: '#e11d48', release: '#22c55e', andon: '#f59e0b', ncr: '#f97316', down: '#be123c', up: '#84cc16',
  safety: '#dc2626', test: '#eab308', tested: '#eab308', fat: '#6366f1', 'fat-closed': '#6366f1',
  enter: '#8b5cf6', finish: '#10b981', leave: '#0891b2', order: '#0B7A4D', due: '#e11d48',
};

/** One event of the day in words; `ahead` for an event the plan expects, which has not happened. */
export function eventText(e: Ev, tx: Tx, lang: 'en' | 'ar', areaName: (code: string) => string, ahead = false): string {
  const text = (lang === 'ar' && e.textAr) || e.text || '';
  if (ahead) {
    switch (e.kind) {
      case 'move': return tx('moves to {{area}}', { area: areaName(e.text ?? '') });
      case 'enter': return tx('comes onto the floor in {{area}}', { area: areaName(e.text ?? '') });
      case 'finish': return tx('all its steps are finished');
      case 'leave': return tx('leaves the plant');
      case 'release': return text ? `${tx('hold expected to end')}: ${text}` : tx('hold of the scenario ends');
      case 'down': return tx('stops in this scenario');
      case 'up': return tx('expected back in service');
      case 'test': return `${tx('test starts')}: ${text}`;
      case 'tested': return `${tx('test ends')}: ${text}`;
      case 'fat': return `${tx('FAT starts')}: ${text}`;
      case 'order': { const n = Number(e.text); return e.text == null ? tx('order complete') : n > 0 ? tx('order complete, {{n}} day(s) after its planned end', { n }) : tx('order complete, on time'); }
      case 'due': return tx('planned end passes and the order is not finished');
      default: return text;
    }
  }
  switch (e.kind) {
    case 'move': return tx('moved to {{area}}', { area: areaName(e.text ?? '') });
    case 'start': return `${tx('started')}: ${text}`;
    case 'done': return `${tx('finished')}: ${text}`;
    case 'hold': return `${tx('put on hold')}: ${text}`;
    case 'release': return tx('hold released');
    case 'andon': return `${tx('Andon call')}: ${text}`;
    case 'ncr': return `${tx('NCR raised')}: ${text}`;
    case 'down': return `${tx('went down')}${text ? `: ${text}` : ''}`;
    case 'up': return tx('back in service');
    case 'safety': return `${tx('Safety alert')}: ${text}`;
    case 'test': return `${tx('test started')} ${text}`;
    case 'tested': return `${tx('test finished')} ${text}`;
    case 'fat': return `${tx('FAT started')} ${text}`;
    case 'fat-closed': return `${tx('FAT closed')} ${text ? tx(text.charAt(0) + text.slice(1).toLowerCase()) : ''}`;
    default: return text;
  }
}

/** Plant time played in each second: [seconds, how many, of what]. */
export const SPEEDS: Array<[number, number, 'min/s' | 'h/s']> = [[60, 1, 'min/s'], [300, 5, 'min/s'], [900, 15, 'min/s'], [3600, 1, 'h/s'], [14400, 4, 'h/s']];
/** The days ahead are many: a working day in a second at the fastest. */
export const FORECAST_SPEEDS: typeof SPEEDS = [[300, 5, 'min/s'], [900, 15, 'min/s'], [3600, 1, 'h/s'], [14400, 4, 'h/s'], [36000, 10, 'h/s']];

export function ReplayBar({ replay, ix, t, setT, playing, setPlaying, speed, setSpeed, setDate, days: nDays, setDays, onLive, onEvent, areaName, loading, forecast }: {
  replay: TwinReplay | ForecastPlay | undefined; ix: ReplayIndex | null; t: number; setT: (t: number) => void; playing: boolean; setPlaying: (p: boolean) => void;
  speed: number; setSpeed: (s: number) => void; setDate: (d: string) => void; days: 1 | 7; setDays: (n: 1 | 7) => void;
  onLive: () => void; onEvent: (e: Ev) => void; areaName: (code: string) => string; loading: boolean;
  /** playing the days ahead of a forecast: what stands in place of the choice of day (which plan is on show, when there are two) */
  forecast?: { plan: React.ReactNode };
}) {
  const { tx, lang } = useTx();
  const ahead = !!forecast;
  // the slider runs over played time: the working hours of each day one after the other, without the nights between them
  const span = ix ? Math.max(1, ix.active) : 1;
  const pos = ix ? toPos(ix, t) : 0;
  const at = (ms: number) => (ix ? (toPos(ix, ms) / span) * 100 : 0);
  const multi = (ix?.span ?? nDays) > 1;
  const ticks = useMemo(() => (ix ? ix.events.filter((e) => e.ms >= ix.start && e.ms <= ix.end) : []), [ix]);
  const recent = useMemo(() => (ix ? ix.events.filter((e) => e.ms <= t).slice(-2).reverse() : []), [ix, t]);
  const days = replay ? [...new Set([replay.date, ...replay.days])].sort().reverse() : [];
  /** where each played stretch begins on the slider; in a week these are the days */
  const starts = useMemo(() => {
    if (!ix) return [];
    let p = 0;
    return ix.windows.map((w) => { const x = { ms: w.from, left: (p / Math.max(1, ix.active)) * 100, width: ((w.to - w.from) / Math.max(1, ix.active)) * 100 }; p += w.to - w.from; return x; });
  }, [ix]);
  /** how a stretch is named under the line: every day the same way, as long as the narrowest day allows; a second stretch of one day by its hour */
  const nameOf = useMemo(() => {
    const again = (i: number) => i > 0 && fmtDay(starts[i - 1].ms) === fmtDay(starts[i].ms);
    const widths = starts.filter((w, i) => w.width > 4 && !again(i)).map((w) => w.width);
    const least = widths.length ? Math.min(...widths) : 0;
    const day = least >= 19 ? fmtDay : least >= 8 ? fmtDayShort : fmtDayNumber;
    return (i: number) => { const w = starts[i]; return w.width > 4 ? (again(i) ? fmtTime(w.ms) : day(w.ms)) : w.width > 2.4 && !again(i) ? fmtDayNumber(w.ms) : ''; };
  }, [starts]);
  return (
    <div className={cn('w-full rounded-xl border bg-background/95 p-2.5 shadow-lg backdrop-blur-sm text-xs space-y-2', ahead && 'border-indigo-500/60')} data-testid={ahead ? 'forecast-bar' : 'replay-bar'}>
      <div className="flex flex-wrap items-center gap-2">
        {ahead
          ? <span className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-1.5 py-0.5 font-semibold text-white"><CalendarClock className="w-3 h-3" />{tx('Forecast')}</span>
          : <span className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-1.5 py-0.5 font-semibold text-black"><SkipBack className="w-3 h-3" />{tx('Replay')}</span>}
        {ahead ? forecast.plan : (
          <>
            <div className="inline-flex h-7 overflow-hidden rounded-md border" role="group" aria-label={tx('How much to replay')}>
              {([[1, 'Day'], [7, 'Week']] as Array<[1 | 7, string]>).map(([n, l]) => (
                <button key={n} onClick={() => setDays(n)} aria-pressed={nDays === n} className={cn('px-2 text-xs font-medium', nDays === n ? 'bg-brand-700 text-white' : 'hover:bg-muted')}>{tx(l)}</button>
              ))}
            </div>
            <select value={replay?.date ?? ''} onChange={(e) => setDate(e.target.value)} className="h-7 rounded-md border bg-background py-0 pl-1.5 pr-6 text-xs" aria-label={nDays > 1 ? tx('Week ending on') : tx('Day')} disabled={!replay}>
              {days.map((d) => <option key={d} value={d}>{nDays > 1 ? `${tx('to')} ` : ''}{fmtDate(`${d}T12:00:00Z`)}</option>)}
            </select>
          </>
        )}
        <button onClick={() => ix && setT(ix.start)} title={ahead ? tx('Back to now') : multi ? tx('Back to the start of the week') : tx('Back to the start of the day')} className="grid h-7 w-7 place-items-center rounded-md border hover:bg-muted" disabled={!ix}><SkipBack className="w-3.5 h-3.5 rtl:rotate-180" /></button>
        <button onClick={() => { if (ix && t >= ix.end) setT(ix.start); setPlaying(!playing); }} title={playing ? tx('Pause') : tx('Play')} aria-label={playing ? tx('Pause') : tx('Play')} className={cn('grid h-7 w-9 place-items-center rounded-md text-white', ahead ? 'bg-indigo-600 hover:bg-indigo-700' : 'bg-brand-700 hover:bg-brand-800')} disabled={!ix} data-testid="replay-play">
          {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 rtl:rotate-180" />}
        </button>
        <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="h-7 rounded-md border bg-background py-0 pl-1.5 pr-6 text-xs" aria-label={tx('Speed')} title={tx('Plant time played in each second')} data-testid="replay-speed">
          {(ahead ? FORECAST_SPEEDS : SPEEDS).map(([v, n, per]) => <option key={v} value={v}>{n} {tx(per)}</option>)}
        </select>
        <span className="inline-flex items-baseline gap-1.5">{multi && ix && <span className="font-semibold" data-testid="replay-day">{fmtDay(t)}</span>}<span dir="ltr" className="font-mono text-base font-bold tabular-nums" data-testid="replay-time">{ix ? fmtTime(t, !ahead) : ahead ? '--:--' : '--:--:--'}</span></span>
        {loading && <span className="text-muted-foreground">{ahead ? tx('Working out the forecast...') : multi ? tx('Loading the week...') : tx('Loading the day...')}</span>}
        {/* the days ahead name their events on the Events tab; the bar keeps its room for the choice of plan */}
        {replay && !loading && !ahead && <span className="text-muted-foreground">{tx('{{n}} events', { n: replay.events.length })}</span>}
        <button onClick={onLive} className="ms-auto inline-flex h-7 items-center gap-1 rounded-md border px-2 font-medium hover:bg-muted"><Radio className="w-3.5 h-3.5 text-emerald-600" />{tx('Back to live')}</button>
      </div>
      <div dir="ltr" className="relative h-6">
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded bg-muted" />
        {ix && <div className={cn('absolute left-0 top-1/2 h-1.5 -translate-y-1/2 rounded', ahead ? 'bg-indigo-600/60' : 'bg-brand-700/60')} style={{ width: `${Math.max(0, Math.min(100, (pos / span) * 100))}%` }} />}
        {/* where one played stretch ends and the next begins: the night between two days is not played */}
        {ix && starts.slice(1).map((w) => <span key={w.ms} className="absolute top-0 h-full w-px bg-foreground/50" style={{ left: `${w.left}%` }} />)}
        {ix && ticks.map((e, i) => <span key={i} className="absolute top-0 h-full w-[2px] rounded opacity-80" style={{ left: `${at(e.ms)}%`, background: EVENT_COLOR[e.kind] ?? '#64748b' }} />)}
        <input type="range" min={0} max={span} step={1000} value={pos} disabled={!ix} aria-label={ahead ? tx('Time of the plan') : multi ? tx('Time of the week') : tx('Time of the day')} data-testid="replay-slider"
          onChange={(e) => { if (ix) setT(fromPos(ix, Number(e.target.value))); }} className="absolute inset-0 w-full cursor-pointer opacity-0" />
        {ix && <span className={cn('pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow', ahead ? 'bg-indigo-600' : 'bg-brand-700')} style={{ left: `${Math.max(0, Math.min(100, (pos / span) * 100))}%` }} />}
      </div>
      {ix && (starts.length > 1 ? (
        // several stretches: each is named by its day (and its first hour when two fall on one day)
        <div dir="ltr" className={cn('relative h-3.5 text-[10px] text-muted-foreground', dayFace())} data-testid="replay-days">
          {starts.map((w, i) => (
            // the name starts where its stretch starts, in either language, and is cut short where the stretch is narrow
            <span key={w.ms} className="absolute top-0 truncate pl-0.5 text-left" style={{ left: `${w.left}%`, width: `${w.width}%` }} dir="auto">
              {nameOf(i)}
            </span>
          ))}
        </div>
      ) : (
        <div dir="ltr" className="flex justify-between font-mono text-[10px] text-muted-foreground"><span>{fmtTime(ix.start)}</span><span>{fmtTime(ix.start + (ix.end - ix.start) / 2)}</span><span>{fmtTime(ix.end)}</span></div>
      ))}
      {recent.length > 0 && (
        <div className="space-y-0.5">
          {recent.map((e, i) => (
            <button key={e.t + e.subject + e.kind} onClick={() => onEvent(e)} className={cn('flex w-full items-center gap-1.5 truncate rounded px-1 py-0.5 text-start hover:bg-muted/60', i > 0 && 'opacity-60')}>
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: EVENT_COLOR[e.kind] ?? '#64748b' }} />
              <span dir="ltr" className={cn(dayFace(), 'shrink-0')}>{fmtWhen(e.t, multi)}</span>
              <span dir="ltr" className="font-mono font-semibold shrink-0">{e.subject}</span>
              <span className="truncate text-muted-foreground">{eventText(e, tx, lang, areaName, ahead)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Every event of the replayed day, newest at the time cursor highlighted; with `ahead`, every event the plan expects. */
export function EventList({ ix, t, onEvent, areaName, ahead = false }: { ix: ReplayIndex; t: number; onEvent: (e: Ev) => void; areaName: (code: string) => string; ahead?: boolean }) {
  const { tx, lang } = useTx();
  const multi = ix.span > 1;
  if (!ix.events.length) return <div className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">{ahead ? tx('The plan expects no events') : multi ? tx('No events were recorded in that week') : tx('No events were recorded on that day')}</div>;
  return (
    <div className="space-y-1">
      {ix.events.map((e, i) => {
        const day = fmtDay(e.t);
        return (
          <div key={i} className="space-y-1">
            {/* in a week, each day starts with its name */}
            {multi && (i === 0 || fmtDay(ix.events[i - 1].t) !== day) && <div className="sticky top-0 z-10 -mx-1 bg-card px-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{day}</div>}
            <button onClick={() => onEvent(e)} className={cn('flex w-full items-start gap-1.5 rounded-md border px-2 py-1 text-start text-xs hover:bg-muted/50', e.ms > t && 'opacity-45')}>
              <span className="mt-1 h-2 w-2 shrink-0 rounded-full" style={{ background: EVENT_COLOR[e.kind] ?? '#64748b' }} />
              <span dir="ltr" className="font-mono shrink-0">{fmtTime(e.t)}</span>
              <span className="min-w-0"><span dir="ltr" className="font-mono font-semibold">{e.subject}</span> <span className="text-muted-foreground">{eventText(e, tx, lang, areaName, ahead)}</span></span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
