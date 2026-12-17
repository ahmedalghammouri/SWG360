'use client';

/**
 * Day replay controls: pick a day, play it at a chosen speed, drag the time,
 * and see the events of the day as marks on the time line. The scene shows
 * the plant as it was at the chosen time.
 */
import { useMemo } from 'react';
import { Pause, Play, Radio, SkipBack } from 'lucide-react';

import { fmtDate, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import type { ReplayEventKind, TwinReplay } from './types';
import type { ReplayIndex } from './frame';
import { fmtTime } from './panels';

type Tx = (key: string, vars?: Record<string, unknown>) => string;
type Ev = TwinReplay['events'][number];

export const EVENT_COLOR: Record<ReplayEventKind, string> = {
  move: '#0ea5e9', start: '#10b981', done: '#14b8a6', hold: '#e11d48', release: '#22c55e', andon: '#f59e0b', ncr: '#f97316', down: '#be123c', up: '#84cc16',
  safety: '#dc2626', test: '#eab308', tested: '#eab308', fat: '#6366f1', 'fat-closed': '#6366f1',
};

/** One event of the day in words. */
export function eventText(e: Ev, tx: Tx, lang: 'en' | 'ar', areaName: (code: string) => string): string {
  const text = (lang === 'ar' && e.textAr) || e.text || '';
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

const SPEEDS: Array<[number, string]> = [[60, '1 min/s'], [300, '5 min/s'], [900, '15 min/s'], [3600, '1 h/s']];

export function ReplayBar({ replay, ix, t, setT, playing, setPlaying, speed, setSpeed, setDate, onLive, onEvent, areaName, loading }: {
  replay: TwinReplay | undefined; ix: ReplayIndex | null; t: number; setT: (t: number) => void; playing: boolean; setPlaying: (p: boolean) => void;
  speed: number; setSpeed: (s: number) => void; setDate: (d: string) => void; onLive: () => void; onEvent: (e: Ev) => void; areaName: (code: string) => string; loading: boolean;
}) {
  const { tx, lang } = useTx();
  const span = ix ? ix.end - ix.start : 1;
  const ticks = useMemo(() => (ix ? ix.events.filter((e) => e.ms >= ix.start && e.ms <= ix.end) : []), [ix]);
  const recent = useMemo(() => (ix ? ix.events.filter((e) => e.ms <= t).slice(-2).reverse() : []), [ix, t]);
  const days = replay ? [...new Set([replay.date, ...replay.days])].sort().reverse() : [];
  return (
    <div className="w-full rounded-xl border bg-background/95 p-2.5 shadow-lg backdrop-blur-sm text-xs space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-1.5 py-0.5 font-semibold text-black"><SkipBack className="w-3 h-3" />{tx('Replay')}</span>
        <select value={replay?.date ?? ''} onChange={(e) => setDate(e.target.value)} className="h-7 rounded-md border bg-background py-0 pl-1.5 pr-6 text-xs" aria-label={tx('Day')} disabled={!replay}>
          {days.map((d) => <option key={d} value={d}>{fmtDate(`${d}T12:00:00Z`)}</option>)}
        </select>
        <button onClick={() => ix && setT(ix.start)} title={tx('Back to the start of the day')} className="grid h-7 w-7 place-items-center rounded-md border hover:bg-muted" disabled={!ix}><SkipBack className="w-3.5 h-3.5 rtl:rotate-180" /></button>
        <button onClick={() => { if (ix && t >= ix.end) setT(ix.start); setPlaying(!playing); }} title={playing ? tx('Pause') : tx('Play')} className="grid h-7 w-9 place-items-center rounded-md bg-brand-700 text-white hover:bg-brand-800" disabled={!ix}>
          {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 rtl:rotate-180" />}
        </button>
        <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="h-7 rounded-md border bg-background py-0 pl-1.5 pr-6 text-xs" aria-label={tx('Speed')} dir="ltr">
          {SPEEDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <span dir="ltr" className="font-mono text-base font-bold tabular-nums">{ix ? fmtTime(t, true) : '--:--:--'}</span>
        {loading && <span className="text-muted-foreground">{tx('Loading the day...')}</span>}
        {replay && !loading && <span className="text-muted-foreground">{tx('{{n}} events', { n: replay.events.length })}</span>}
        <button onClick={onLive} className="ms-auto inline-flex h-7 items-center gap-1 rounded-md border px-2 font-medium hover:bg-muted"><Radio className="w-3.5 h-3.5 text-emerald-600" />{tx('Back to live')}</button>
      </div>
      <div dir="ltr" className="relative h-6">
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded bg-muted" />
        {ix && <div className="absolute left-0 top-1/2 h-1.5 -translate-y-1/2 rounded bg-brand-700/60" style={{ width: `${Math.max(0, Math.min(100, ((t - ix.start) / span) * 100))}%` }} />}
        {ix && ticks.map((e, i) => <span key={i} className="absolute top-0 h-full w-[2px] rounded opacity-80" style={{ left: `${((e.ms - ix.start) / span) * 100}%`, background: EVENT_COLOR[e.kind] ?? '#64748b' }} />)}
        <input type="range" min={ix?.start ?? 0} max={ix?.end ?? 1} step={1000} value={t} disabled={!ix} aria-label={tx('Time of the day')}
          onChange={(e) => { setT(Number(e.target.value)); }} className="absolute inset-0 w-full cursor-pointer opacity-0" />
        {ix && <span className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-brand-700 shadow" style={{ left: `${Math.max(0, Math.min(100, ((t - ix.start) / span) * 100))}%` }} />}
      </div>
      {ix && (
        <div dir="ltr" className="flex justify-between font-mono text-[10px] text-muted-foreground"><span>{fmtTime(ix.start)}</span><span>{fmtTime(ix.start + span / 2)}</span><span>{fmtTime(ix.end)}</span></div>
      )}
      {recent.length > 0 && (
        <div className="space-y-0.5">
          {recent.map((e, i) => (
            <button key={e.t + e.subject + e.kind} onClick={() => onEvent(e)} className={cn('flex w-full items-center gap-1.5 truncate rounded px-1 py-0.5 text-start hover:bg-muted/60', i > 0 && 'opacity-60')}>
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: EVENT_COLOR[e.kind] ?? '#64748b' }} />
              <span dir="ltr" className="font-mono shrink-0">{fmtTime(e.t)}</span>
              <span dir="ltr" className="font-mono font-semibold shrink-0">{e.subject}</span>
              <span className="truncate text-muted-foreground">{eventText(e, tx, lang, areaName)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Every event of the replayed day, newest at the time cursor highlighted. */
export function EventList({ ix, t, onEvent, areaName }: { ix: ReplayIndex; t: number; onEvent: (e: Ev) => void; areaName: (code: string) => string }) {
  const { tx, lang } = useTx();
  if (!ix.events.length) return <div className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">{tx('No events were recorded on that day')}</div>;
  return (
    <div className="space-y-1">
      {ix.events.map((e, i) => (
        <button key={i} onClick={() => onEvent(e)} className={cn('flex w-full items-start gap-1.5 rounded-md border px-2 py-1 text-start text-xs hover:bg-muted/50', e.ms > t && 'opacity-45')}>
          <span className="mt-1 h-2 w-2 shrink-0 rounded-full" style={{ background: EVENT_COLOR[e.kind] ?? '#64748b' }} />
          <span dir="ltr" className="font-mono shrink-0">{fmtTime(e.t)}</span>
          <span className="min-w-0"><span dir="ltr" className="font-mono font-semibold">{e.subject}</span> <span className="text-muted-foreground">{eventText(e, tx, lang, areaName)}</span></span>
        </button>
      ))}
    </div>
  );
}
