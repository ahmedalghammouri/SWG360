'use client';

/**
 * The parts of the AI chat assistant's screen: the questions offered before
 * the first one, a question with its answer as it arrives, the box the person
 * types in, the list of their earlier conversations, and what the screen says
 * about where a question goes.
 */
import Link from 'next/link';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity, AlertTriangle, ArrowUp, ArrowUpRight, Box, Brain, CalendarClock, ChartGantt, Check, ClipboardList, Copy, FileBarChart, Gauge, HardHat, Inbox,
  LineChart, Loader2, Lock, MessageSquarePlus, PackageSearch, RotateCcw, Route, Scissors, ShieldAlert, ShieldCheck, Square, Target, Trash2,
  Wand2, Waypoints,
} from 'lucide-react';

import { cn } from '@/lib/utils';
import { fmtAgo, useTx } from '@/lib/swg';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { parseMarkdown, plainOf } from '@/features/assistant/markdown';
import type { ChatReading, ChatTurn, Source } from '@/features/assistant/stream';
import type { Suggestion } from '@/features/assistant/suggestions';

import { AssistantMark } from './mark';
import { MarkdownView } from './markdown-view';

export interface AssistantStatus {
  /** The server holds a key and the plant has not switched the assistant off. */
  enabled: boolean;
  /** The server holds a key for the AI provider. */
  connected: boolean;
  /** The plant switched the assistant off (Administration, Modules). */
  switchedOff: boolean;
  model: string;
  provider: string;
  /** The address the requests go to when it is not the provider's own. */
  via?: string | null;
  limits: { questionChars: number; turns: number; perMinute: number; perHour: number };
  readings: Array<{ name: string; en: string; ar: string; open: boolean }>;
}

export interface ConversationRow { id: string; title: string; turns: number; lastAt: string; language: string }

/* ------------------------------------------------------------------ */
/* Small parts                                                        */
/* ------------------------------------------------------------------ */

const SUGGESTION_ICON: Record<Suggestion['icon'], React.ElementType> = {
  late: CalendarClock, auto: Wand2, quality: LineChart, cycle: Waypoints, forecast: Box, inbox: Inbox, plant: Gauge, ai: Brain, report: FileBarChart, materials: PackageSearch,
};

/** The icon of a screen, the same the menu shows for it. */
const SCREEN_ICON: Array<[string, React.ElementType]> = [
  ['/quality/analytics', LineChart], ['/quality', ShieldAlert], ['/schedule', ChartGantt], ['/cockpit', Gauge], ['/orders', ClipboardList], ['/cycle', Waypoints],
  ['/jobs', Route], ['/twin', Box], ['/insights', Brain], ['/kpis', Target], ['/reports', FileBarChart], ['/oee', Activity], ['/preparation', PackageSearch],
  ['/safety', HardHat], ['/inbox', Inbox],
];
const iconOf = (href: string) => SCREEN_ICON.find(([p]) => href === p || href.startsWith(`${p}/`) || href.startsWith(`${p}?`))?.[1] ?? ArrowUpRight;

function Dots() {
  return (
    <span className="inline-flex items-center gap-1" aria-hidden>
      {[0, 1, 2].map((i) => <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-700/60 dark:bg-brand-300/70" style={{ animationDelay: `${i * 140}ms`, animationDuration: '900ms' }} />)}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Before the first question                                          */
/* ------------------------------------------------------------------ */

export function Welcome({ suggestions, onAsk, disabled, compact }: { suggestions: Suggestion[]; onAsk: (q: string) => void; disabled?: boolean; compact?: boolean }) {
  const { tx, lang } = useTx();
  return (
    // on a low screen (a laptop in a browser window) the head of the welcome takes less room, so that the questions under it stay in view
    // compact: inside the window opened from the floating button, where the room is a narrow column
    <div className={cn('mx-auto flex w-full max-w-3xl flex-col items-center text-center', compact ? 'px-3 pb-4 pt-4' : 'px-4 pb-6 pt-[7vh] [@media(max-height:800px)]:pt-4')} data-testid="assistant-welcome">
      {/* the assistant itself: it floats, blinks and signals, and greets the pointer */}
      <span className={cn('aim-host relative grid place-items-center', compact ? 'h-[60px] w-[60px]' : 'h-[88px] w-[88px] [@media(max-height:800px)]:h-[66px] [@media(max-height:800px)]:w-[66px]')} data-testid="assistant-mark">
        <span className="absolute inset-1 rounded-full bg-[radial-gradient(closest-side,rgba(31,138,92,0.2),transparent)] dark:bg-[radial-gradient(closest-side,rgba(76,187,140,0.22),transparent)]" aria-hidden />
        <AssistantMark size={compact ? 44 : 64} state="live" float enter className={cn('relative drop-shadow-[0_6px_10px_rgba(11,81,52,0.22)]', !compact && '[@media(max-height:800px)]:h-12 [@media(max-height:800px)]:w-12')} />
      </span>
      <h2 className={cn('font-bold tracking-tight text-foreground', compact ? 'mt-1.5 text-[17px]' : 'mt-3 text-[22px] [@media(max-height:800px)]:mt-2 [@media(max-height:800px)]:text-xl')}>{tx('Ask about the plant in your own words')}</h2>
      <p className={cn('max-w-xl leading-relaxed text-muted-foreground', compact ? 'mt-1 text-[12px]' : 'mt-1.5 text-sm')}>
        {tx('Every answer is read from the figures of this system at that moment, within what your account may see, and names the screens it was read from.')}
      </p>
      {suggestions.length > 0 && (
        <div className={cn('grid w-full text-start', compact ? 'mt-3 gap-2' : 'mt-7 gap-2.5 sm:grid-cols-2 [@media(max-height:800px)]:mt-4')}>
          {suggestions.map((s) => {
            const Icon = SUGGESTION_ICON[s.icon];
            return (
              <button key={s.reading} type="button" disabled={disabled} onClick={() => onAsk(s.question[lang])} data-testid="assistant-suggestion"
                className="group flex items-start gap-3 rounded-xl border bg-card p-3 text-start shadow-sm transition hover:border-brand-700/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600/40 disabled:pointer-events-none disabled:opacity-60">
                <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-brand-700/15 bg-brand-700/[0.07] text-brand-700 transition group-hover:bg-brand-700 group-hover:text-white dark:text-brand-300">
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{s.title[lang]}</span>
                  <span className="mt-0.5 block text-[13.5px] leading-snug text-foreground">{s.question[lang]}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* A question and its answer                                          */
/* ------------------------------------------------------------------ */

function Readings({ readings }: { readings: ChatReading[] }) {
  const { lang } = useTx();
  return (
    <ul className="space-y-1" data-testid="assistant-readings">
      {readings.map((r) => (
        <li key={r.id} className={cn('flex items-center gap-2 text-[12.5px]', r.state === 'reading' ? 'text-foreground' : 'text-muted-foreground')}>
          {r.state === 'reading' ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-brand-700 dark:text-brand-300" />
            : r.state === 'ok' ? <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              : <Lock className="h-3.5 w-3.5 shrink-0 text-amber-600" />}
          <span>{lang === 'ar' ? r.ar : r.en}</span>
        </li>
      ))}
    </ul>
  );
}

function Sources({ sources }: { sources: Source[] }) {
  const { tx, lang } = useTx();
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="assistant-sources">
      <span className="text-[11.5px] font-medium text-muted-foreground">{tx('Read from')}</span>
      {sources.map((s) => {
        const Icon = iconOf(s.href);
        return (
          <Link key={s.href} href={s.href} className="inline-flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-[12px] font-medium text-foreground/80 shadow-sm transition hover:border-brand-700/40 hover:text-brand-700 dark:hover:text-brand-300">
            <Icon className="h-3.5 w-3.5 text-brand-700 dark:text-brand-300" />
            {lang === 'ar' ? s.ar : s.en}
          </Link>
        );
      })}
    </div>
  );
}

const NOTE_ICON: Record<string, React.ElementType> = { STOPPED: Square, CUT: Scissors, REFUSED: ShieldAlert, FAILED: AlertTriangle };

export function TurnView({ turn, last, onAgain, canAsk }: { turn: ChatTurn; last: boolean; onAgain: (q: string) => void; canAsk: boolean }) {
  const { tx, lang } = useTx();
  const [copied, setCopied] = useState(false);
  const asking = turn.status === 'ASKING';
  const copy = useCallback(() => {
    const text = plainOf(parseMarkdown(turn.answer));
    void navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }).catch(() => undefined);
  }, [turn.answer]);
  const NoteIcon = NOTE_ICON[turn.status] ?? AlertTriangle;
  const bad = turn.status === 'FAILED' || turn.status === 'REFUSED';

  return (
    <article className="space-y-4" data-testid="assistant-turn" data-status={turn.status}>
      {/* the question */}
      <div className="flex justify-end">
        <div dir="auto" className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-ee-md bg-brand-700 px-3.5 py-2 text-[14px] leading-relaxed text-white shadow-sm" data-testid="assistant-question">{turn.question}</div>
      </div>

      {/* the answer */}
      <div className="flex gap-3">
        {/* the assistant beside what it writes: reading while the answer is on its way, still once it is there */}
        <AssistantMark size={30} state={asking ? 'busy' : 'still'} className="-mt-0.5" />
        <div className="min-w-0 flex-1 space-y-3">
          {asking && turn.readings.length > 0 && <Readings readings={turn.readings} />}
          {asking && !turn.answer && !turn.readings.some((r) => r.state === 'reading') && (
            <div className="flex items-center gap-2 pt-1 text-[12.5px] text-muted-foreground"><Dots /><span>{turn.readings.length ? tx('Writing the answer') : tx('Thinking')}</span></div>
          )}
          {turn.answer && <div data-testid="assistant-answer"><MarkdownView text={turn.answer} streaming={asking} /></div>}

          {!asking && turn.note && (
            <div className={cn('flex items-start gap-2 rounded-lg border px-3 py-2 text-[12.5px]', bad ? 'border-rose-500/25 bg-rose-500/[0.06] text-rose-700 dark:text-rose-300' : 'border-amber-500/30 bg-amber-500/[0.07] text-amber-800 dark:text-amber-300')} data-testid="assistant-note">
              <NoteIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 flex-1">{lang === 'ar' ? turn.note.ar : turn.note.en}</span>
              {last && canAsk && turn.status !== 'REFUSED' && (
                <button type="button" onClick={() => onAgain(turn.question)} className="inline-flex shrink-0 items-center gap-1 font-semibold underline-offset-2 hover:underline">
                  <RotateCcw className="h-3 w-3" />{tx('Ask again')}
                </button>
              )}
            </div>
          )}

          {!asking && turn.sources.length > 0 && <Sources sources={turn.sources} />}

          {!asking && turn.answer && (
            <div className="flex items-center gap-3 text-[11.5px] text-muted-foreground">
              <button type="button" onClick={copy} className="inline-flex items-center gap-1 rounded px-1 py-0.5 transition hover:text-foreground" data-testid="assistant-copy">
                {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}{copied ? tx('Copied') : tx('Copy')}
              </button>
              {turn.model && <span className="font-mono text-[10.5px]" dir="ltr">{turn.model}</span>}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

/* ------------------------------------------------------------------ */
/* The box the person types in                                        */
/* ------------------------------------------------------------------ */

export function Composer({ onAsk, onStop, busy, disabled, limit, autoFocus }: {
  onAsk: (q: string) => void; onStop: () => void; busy: boolean; disabled?: boolean; limit: number; autoFocus?: boolean;
}) {
  const { tx } = useTx();
  const [text, setText] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);

  // the box grows with what is typed, up to a few lines
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);
  useEffect(() => { if (autoFocus && !busy) box.current?.focus(); }, [autoFocus, busy]);

  const send = () => {
    const q = text.trim();
    if (!q || busy || disabled) return;
    setText('');
    onAsk(q);
  };
  const near = text.length > limit * 0.85;

  return (
    <div data-guide="assistant-box" className={cn('rounded-2xl border bg-card shadow-sm transition focus-within:border-brand-700/60 focus-within:shadow-md focus-within:ring-2 focus-within:ring-brand-700/15', disabled && 'opacity-60')}>
      <textarea
        ref={box} dir="auto" rows={1} value={text} maxLength={limit} disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
        placeholder={tx('Ask about orders, the plan, quality, materials or performance')}
        aria-label={tx('Your question')}
        data-testid="assistant-input"
        className="block max-h-[180px] w-full resize-none rounded-t-2xl border-0 bg-transparent px-4 pb-1 pt-3 text-[14.5px] leading-relaxed text-foreground shadow-none outline-none ring-0 placeholder:text-muted-foreground/70 focus:border-0 focus:outline-none focus:ring-0"
      />
      <div className="flex items-center justify-between gap-3 px-3 pb-2.5 pt-1">
        <span className={cn('text-[11px] tabular-nums', near ? 'text-amber-600' : 'text-transparent')} aria-hidden={!near}>{text.length} / {limit}</span>
        {busy ? (
          <button type="button" onClick={onStop} title={tx('Stop the answer')} aria-label={tx('Stop the answer')} data-testid="assistant-stop"
            className="grid h-8 w-8 place-items-center rounded-full bg-foreground text-background shadow-sm transition hover:opacity-85">
            <Square className="h-3 w-3 fill-current" />
          </button>
        ) : (
          <button type="button" onClick={send} disabled={!text.trim() || disabled} title={tx('Ask')} aria-label={tx('Ask')} data-testid="assistant-send"
            className="grid h-8 w-8 place-items-center rounded-full bg-brand-700 text-white shadow-sm transition hover:bg-brand-600 disabled:bg-muted disabled:text-muted-foreground disabled:shadow-none">
            <ArrowUp className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Earlier conversations                                              */
/* ------------------------------------------------------------------ */

export function ConversationList({ rows, openId, onOpen, onNew, onRemove, busy, className, heading = true }: {
  rows: ConversationRow[] | undefined; openId: string | null; onOpen: (id: string) => void; onNew: () => void; onRemove: (row: ConversationRow) => void; busy: boolean; className?: string;
  /** The list names itself, unless what holds it already does. */
  heading?: boolean;
}) {
  const { tx } = useTx();
  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      <div className="p-3">
        <Button variant="outline" size="sm" className="w-full justify-start gap-2" onClick={onNew} disabled={busy} data-testid="assistant-new">
          <MessageSquarePlus className="h-4 w-4" />{tx('New conversation')}
        </Button>
      </div>
      {heading && <div className="px-4 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{tx('Your conversations')}</div>}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3" data-testid="assistant-conversations">
        {!rows?.length ? (
          <p className="px-2 py-3 text-[12.5px] leading-relaxed text-muted-foreground">{rows ? tx('Your conversations are kept here. Only you can open them.') : tx('Loading…')}</p>
        ) : rows.map((c) => (
          <div key={c.id} data-testid="assistant-conversation" data-id={c.id} data-open={c.id === openId || undefined} className={cn('group relative rounded-lg transition', c.id === openId ? 'bg-brand-700/[0.09] dark:bg-brand-400/15' : 'hover:bg-muted/60')}>
            <button type="button" onClick={() => onOpen(c.id)} disabled={busy} className="block w-full px-2.5 py-2 pe-8 text-start disabled:cursor-default" aria-current={c.id === openId}>
              <span dir="auto" className={cn('block truncate text-[13px]', c.id === openId ? 'font-semibold text-foreground' : 'text-foreground/85')}>{c.title}</span>
              <span className="mt-0.5 block text-[11px] text-muted-foreground">{fmtAgo(c.lastAt)} · {c.turns === 1 ? tx('1 question') : tx('{{n}} questions', { n: c.turns })}</span>
            </button>
            <button type="button" onClick={() => onRemove(c)} disabled={busy} title={tx('Delete this conversation')} aria-label={tx('Delete this conversation')} data-testid="assistant-delete"
              className="absolute end-1.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-md text-muted-foreground opacity-0 transition hover:bg-rose-500/10 hover:text-rose-600 focus-visible:opacity-100 group-hover:opacity-100 disabled:hidden [@media(hover:none)]:opacity-70">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Where a question goes                                              */
/* ------------------------------------------------------------------ */

export function PrivacyLine({ onMore }: { onMore: () => void }) {
  const { tx } = useTx();
  return (
    <p className="px-1 text-center text-[11px] leading-relaxed text-muted-foreground">
      {tx('Answers are written by an AI model from readings of this system. Your question and the figures read for it are sent to the model’s provider.')}{' '}
      <button type="button" onClick={onMore} className="font-medium text-foreground/80 underline underline-offset-2 hover:text-foreground" data-testid="assistant-privacy">{tx('What is sent')}</button>
    </p>
  );
}

export function PrivacyDialog({ open, onOpenChange, status }: { open: boolean; onOpenChange: (v: boolean) => void; status: AssistantStatus | undefined }) {
  const { tx } = useTx();
  const Row = ({ icon: Icon, title, children }: { icon: React.ElementType; title: string; children: React.ReactNode }) => (
    <div className="flex gap-3">
      <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-brand-700/15 bg-brand-700/[0.07] text-brand-700 dark:text-brand-300"><Icon className="h-4 w-4" /></span>
      <div className="min-w-0">
        <div className="text-[13.5px] font-semibold text-foreground">{title}</div>
        <div className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{children}</div>
      </div>
    </div>
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" data-testid="assistant-privacy-dialog">
        <DialogHeader><DialogTitle className="text-base">{tx('What the AI chat assistant sends and what stays in the plant')}</DialogTitle></DialogHeader>
        <div className="space-y-4 py-1">
          <Row icon={ArrowUpRight} title={tx('Sent to the AI model’s provider with each question')}>
            {tx('The question as you typed it, your role, the date and time at the plant, the screen you came from, and the readings the model asks for to answer: the same figures you can open on the screens named under each answer. Those readings can hold names of people, customers and orders as the system holds them.')}
          </Row>
          <Row icon={ShieldCheck} title={tx('Never sent')}>
            {tx('Passwords and PINs, drawings and files, camera footage, and anything your account is not allowed to see. Your name is not attached to the question. The assistant only reads; it cannot change a record.')}
          </Row>
          <Row icon={Lock} title={tx('Kept in the plant')}>
            {tx('The conversation itself is stored in the plant’s own database. Only you can open it, and you can delete it. The system’s log keeps that a question was asked and which readings it used, not its words.')}
          </Row>
          <Row icon={Brain} title={tx('The model')}>
            {status ? tx('{{provider}} model {{model}}, reached with the plant’s own key. What the provider does with what it receives follows the plant’s agreement with the provider.', { provider: status.provider, model: status.model })
              : tx('Reached with the plant’s own key. What the provider does with what it receives follows the plant’s agreement with the provider.')}
            {status?.via ? <span className="mt-1 block">{tx('On this server the requests go through {{via}}.', { via: status.via })}</span> : null}
          </Row>
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/[0.07] px-3 py-2 text-[12.5px] leading-relaxed text-amber-800 dark:text-amber-300">
            {tx('An AI model can be wrong. Before a decision, check the figure on the screen named under the answer.')}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The screen while no key is set on the server. */
export function Disconnected() {
  const { tx } = useTx();
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center px-4 pt-[12vh] text-center" data-testid="assistant-off">
      <AssistantMark size={60} state="off" />
      <h2 className="mt-4 text-lg font-bold tracking-tight text-foreground">{tx('The AI chat assistant is not connected on this server')}</h2>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        {tx('It answers questions about the plant from the figures of this system, through an AI model reached with the plant’s own key. Until a key is set, nothing is sent anywhere.')}
      </p>
      <div className="mt-5 w-full rounded-xl border bg-card p-4 text-start shadow-sm">
        <div className="text-[12px] font-semibold uppercase tracking-wider text-muted-foreground">{tx('For the system administrator')}</div>
        <p className="mt-1.5 text-[13px] leading-relaxed text-foreground/85">
          {tx('Add the key of the AI provider to the server’s settings file and restart the system:')}
        </p>
        <code dir="ltr" className="mt-2 block rounded-lg border bg-muted/50 px-3 py-2 text-start font-mono text-[12.5px]">ASSISTANT_API_KEY=…</code>
      </div>
    </div>
  );
}
