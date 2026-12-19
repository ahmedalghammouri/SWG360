'use client';

/**
 * The station HMI: one screen at a workstation that shows everything the
 * station holds at once. One position per unit of the station's capacity, each
 * with its unit, the step in work, the people on it and its time against
 * standard; what comes next; the help calls and stops; the tools and their
 * calibration; and the day so far. It refreshes itself and changes nothing:
 * the work is started and finished on the tablets.
 */
import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTheme } from 'next-themes';
import {
  AlertTriangle, CalendarClock, CheckCircle2, Clock, Expand, Gauge, Hourglass, Languages, LayoutGrid, Loader2, Lock, MonitorSmartphone, Moon,
  PauseOctagon, Siren, Sun, TabletSmartphone, Timer, Users, Wrench, XCircle,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useLocale } from '@/lib/use-locale';
import { apiProblem, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Mono, StatusPill } from '@/components/swg/ui';

type StationState = 'running' | 'paused' | 'blocked' | 'andon' | 'down' | 'planned' | 'idle';
interface Step {
  operationId: string; opNo: number; name: string; nameAr: string | null; clientStep: string | null; status: string; blockedReason: string | null;
  stage: { code: string; name: string; nameAr: string | null; color: string | null } | null;
  startedAt: string | null; elapsed: number; std: number | null; pct: number | null;
}
interface HmiUnit {
  id: string; serial: string; tag: string; jobNo: string | null; status: string; orderNo: string; priority: number; plannedEnd: string | null; lateDays: number;
  holds: Array<{ holdNo: string; reason: string }>; progress: { done: number; total: number; pct: number };
  steps: Step[]; people: Array<{ id: string; name: string; nameAr: string | null; no: string; type: string }>;
}
interface Hmi {
  generatedAt: string;
  shift: { start: string; end: string; working: boolean; elapsedPct: number; timeZone: string };
  station: { id: string; code: string; name: string; nameAr: string | null; type: string; capacity: number; deviceId: string | null; hasScanner: boolean; hasPrinter: boolean; hasCamera: boolean; area: { code: string; name: string; nameAr: string | null } };
  state: StationState;
  positions: Array<{ no: number; unit: HmiUnit | null }>;
  overflow: HmiUnit[];
  waiting: Array<{
    operationId: string; opNo: number; name: string; nameAr: string | null; status: string;
    unit: { id: string; serial: string; tag: string; orderNo: string; priority: number; held: boolean };
    stage: { code: string; name: string; nameAr: string | null; color: string | null };
    start: string | null; end: string | null; late: boolean; held: boolean;
    assignee: { name: string; nameAr: string | null } | null; team: { name: string } | null;
  }>;
  andon: Array<{ id: string; status: string; reason: string; reasonAr: string | null; serial: string | null; minutes: number; raisedBy: string | null; answeredBy: string | null }>;
  downtime: { kind: string; reason: string | null; reasonAr: string | null; minutes: number } | null;
  tools: Array<{ assetNo: string; name: string; calibrationStatus: string; dueDays: number | null }>;
  today: { stepsDone: number; earnedH: number; directH: number; stdH: number; actualH: number; reworkH: number; waitingH: number; efficiency: number | null; people: number; ncrs: number; occupancy: number; busy: number };
}

const STATE: Record<StationState, { label: string; bg: string; ring: string }> = {
  running: { label: 'Running', bg: 'bg-emerald-600', ring: 'ring-emerald-500' },
  paused: { label: 'Paused', bg: 'bg-amber-500', ring: 'ring-amber-500' },
  blocked: { label: 'Blocked', bg: 'bg-rose-600', ring: 'ring-rose-500' },
  andon: { label: 'Help called', bg: 'bg-rose-600', ring: 'ring-rose-500' },
  down: { label: 'Down', bg: 'bg-rose-800', ring: 'ring-rose-700' },
  planned: { label: 'Work planned', bg: 'bg-sky-600', ring: 'ring-sky-500' },
  idle: { label: 'Idle', bg: 'bg-slate-500', ring: 'ring-slate-400' },
};

export default function StationHmiPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const { tx, pick, lang } = useTx();
  const { locale, setLocale } = useLocale();
  const { resolvedTheme, setTheme } = useTheme();
  const canDesk = useAuthStore((s) => s.hasPermission('platform:access'));
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 10_000); return () => clearInterval(t); }, []);

  const q = useQuery({
    queryKey: ['hmi', code],
    queryFn: () => api.get<Hmi>(`/screens/stations/${encodeURIComponent(decodeURIComponent(code))}`),
    refetchInterval: 15_000,
  });

  if (q.isLoading) return <div className="h-screen grid place-items-center"><Loader2 className="w-10 h-10 animate-spin text-muted-foreground" /></div>;
  if (q.isError || !q.data) {
    return (
      <div className="h-screen grid place-items-center p-6 text-center">
        <div className="space-y-2">
          <XCircle className="w-10 h-10 mx-auto text-rose-600" />
          <div className="text-lg font-semibold">{tx('This station screen cannot be shown')}</div>
          <div className="text-sm text-muted-foreground">{apiProblem(q.error).message}</div>
        </div>
      </div>
    );
  }
  const d = q.data;
  const st = STATE[d.state];
  const tz = d.shift.timeZone;
  const clock = (x: string | Date) => new Date(x).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz });
  const busy = d.positions.filter((p) => p.unit).length;

  return (
    <div className="min-h-screen flex flex-col">
      {/* ── header: the station, its state, the clock and the shift */}
      <header className={cn('flex flex-wrap items-center gap-4 px-5 py-3 text-white', st.bg)}>
        <div className="flex items-center gap-3 min-w-0">
          <MonitorSmartphone className="w-8 h-8 shrink-0 opacity-90" />
          <div className="min-w-0 leading-tight">
            <div className="flex items-baseline gap-3"><Mono className="text-2xl font-black">{d.station.code}</Mono><span className="text-xl font-semibold truncate">{pick(d.station)}</span></div>
            <div className="text-sm opacity-90">{pick(d.station.area)} · {tx('Station screen (HMI)')}</div>
          </div>
        </div>
        <div className="flex items-center gap-2 rounded-full bg-white/20 px-4 py-1.5 text-lg font-bold">
          {d.state === 'andon' || d.state === 'down' || d.state === 'blocked' ? <Siren className="w-5 h-5 animate-pulse" /> : <span className="w-3 h-3 rounded-full bg-white" />}
          {tx(st.label)}
        </div>
        <div className="ms-auto flex items-center gap-4">
          <div className="text-end leading-tight">
            <div className="text-3xl font-black tabular-nums" dir="ltr">{clock(now)}</div>
            <div className="text-xs opacity-90">{d.shift.working ? tx('Shift {{a}}–{{b}}', { a: clock(d.shift.start), b: clock(d.shift.end) }) : tx('Outside the shift')}</div>
          </div>
          <div className="flex items-center gap-1.5">
            <HeadBtn onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')} label={tx('Language')}><Languages className="w-5 h-5" /><span className="text-xs font-bold">{locale === 'ar' ? 'EN' : 'ع'}</span></HeadBtn>
            <HeadBtn onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')} label={tx('Theme')}>{resolvedTheme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}</HeadBtn>
            <HeadBtn onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.(); }} label={tx('Full screen')}><Expand className="w-5 h-5" /></HeadBtn>
            <Link href={`/hub/station?station=${encodeURIComponent(d.station.code)}`} target="_blank" className="flex items-center gap-1.5 h-10 px-3 rounded-lg bg-white/15 hover:bg-white/25 text-sm font-semibold"><TabletSmartphone className="w-5 h-5" />{tx('Tablet')}</Link>
            {canDesk && <Link href="/twin" className="flex items-center gap-1.5 h-10 px-3 rounded-lg bg-white/15 hover:bg-white/25 text-sm font-semibold"><LayoutGrid className="w-5 h-5" />{tx('Desktop')}</Link>}
          </div>
        </div>
        {d.shift.working && <div className="basis-full h-1.5 rounded-full bg-white/25 overflow-hidden"><div className="h-full bg-white/90" style={{ width: `${d.shift.elapsedPct}%` }} /></div>}
      </header>

      {/* ── alarms first: a help call or a stop fills the line under the header */}
      {(d.andon.length > 0 || d.downtime) && (
        <div className="px-5 pt-4 space-y-2">
          {d.downtime && (
            <div className="flex items-center gap-3 rounded-xl border-2 border-rose-700 bg-rose-700/10 px-4 py-3 text-rose-800 dark:text-rose-300">
              <PauseOctagon className="w-7 h-7 shrink-0" />
              <div className="text-lg font-bold">{tx('Station stopped')}: {(lang === 'ar' ? d.downtime.reasonAr : null) ?? d.downtime.reason ?? tx(d.downtime.kind)}</div>
              <div className="ms-auto text-lg font-bold tabular-nums">{d.downtime.minutes} {tx('min')}</div>
            </div>
          )}
          {d.andon.map((a) => (
            <div key={a.id} className={cn('flex flex-wrap items-center gap-3 rounded-xl border-2 px-4 py-3', a.status === 'OPEN' ? 'border-rose-600 bg-rose-600/10 text-rose-800 dark:text-rose-300 animate-pulse' : 'border-amber-500 bg-amber-500/10 text-amber-800 dark:text-amber-300')}>
              <Siren className="w-7 h-7 shrink-0" />
              <div className="text-lg font-bold">{tx('Help called')}: {(lang === 'ar' ? a.reasonAr : null) ?? a.reason}</div>
              {a.serial && <Mono className="text-base">{a.serial}</Mono>}
              <div className="text-sm">{a.answeredBy ? tx('Answered by {{name}}', { name: a.answeredBy }) : tx('Waiting for an answer')}</div>
              <div className="ms-auto text-lg font-bold tabular-nums">{a.minutes} {tx('min')}</div>
            </div>
          ))}
        </div>
      )}

      {/* ── the day so far */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3 px-5 pt-4">
        <Kpi icon={LayoutGrid} label={tx('Positions in use')} value={`${busy} / ${d.station.capacity}`} sub={`${d.today.occupancy}%`} />
        <Kpi icon={CheckCircle2} label={tx('Steps done today')} value={d.today.stepsDone} />
        <Kpi icon={Gauge} label={tx('Efficiency today')} value={d.today.efficiency != null ? `${d.today.efficiency}%` : '—'} sub={tx('{{e}} h standard in {{d}} h taken', { e: d.today.stdH, d: d.today.actualH })} tone={d.today.efficiency == null ? undefined : d.today.efficiency >= 85 ? 'good' : d.today.efficiency >= 65 ? 'warn' : 'bad'} />
        <Kpi icon={Timer} label={tx('Rework today')} value={`${d.today.reworkH} ${tx('h')}`} tone={d.today.reworkH > 0 ? 'warn' : undefined} />
        <Kpi icon={Hourglass} label={tx('Waiting today')} value={`${d.today.waitingH} ${tx('h')}`} tone={d.today.waitingH > 0.5 ? 'warn' : undefined} />
        <Kpi icon={Users} label={tx('People today')} value={d.today.people} />
        <Kpi icon={AlertTriangle} label={tx('NCRs today')} value={d.today.ncrs} tone={d.today.ncrs ? 'bad' : 'good'} />
      </div>

      <div className="flex-1 grid xl:grid-cols-[1fr_380px] gap-4 p-5">
        {/* ── positions */}
        <div className="space-y-4 min-w-0">
          <div className={cn('grid gap-4', d.station.capacity === 1 ? 'grid-cols-1' : d.station.capacity === 2 ? 'md:grid-cols-2' : d.station.capacity === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2 2xl:grid-cols-4')}>
            {d.positions.map((p) => <Position key={p.no} no={p.no} unit={p.unit} single={d.station.capacity === 1} />)}
          </div>
          {d.overflow.length > 0 && (
            <Panel title={tx('Also at the station')} icon={LayoutGrid}>
              <div className="flex flex-wrap gap-2">{d.overflow.map((u) => <span key={u.id} className="rounded-lg border px-2.5 py-1 text-sm"><Mono>{u.serial}</Mono> <span className="text-muted-foreground">{u.tag}</span></span>)}</div>
            </Panel>
          )}
        </div>

        {/* ── what comes next, and the tools */}
        <div className="space-y-4 min-w-0">
          <Panel title={tx('Up next at this station')} icon={CalendarClock}>
            {d.waiting.length ? (
              <ol className="space-y-2">
                {d.waiting.map((w, i) => (
                  <li key={w.operationId} className="flex gap-3 rounded-lg border bg-background/60 p-2.5">
                    <span className="w-6 h-6 shrink-0 rounded-full bg-muted grid place-items-center text-xs font-bold">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2"><Mono className="font-semibold">{w.unit.serial}</Mono><span className="text-xs text-muted-foreground truncate">{w.unit.tag}</span>{w.unit.held && <Lock className="w-3.5 h-3.5 text-rose-600" />}{w.late && <StatusPill tone="bad" label={tx('Late')} />}</div>
                      <div className="text-sm truncate"><Mono className="text-xs">{w.opNo}</Mono> {pick(w)}</div>
                      <div className="text-xs text-muted-foreground">
                        {w.start ? <span>{new Date(w.start).toLocaleString(lang === 'ar' ? 'ar-u-nu-latn-ca-gregory' : 'en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: tz })}</span> : tx('Not planned yet')}
                        {(w.assignee || w.team) && <> · {w.assignee ? pick(w.assignee) : w.team!.name}</>}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            ) : <div className="text-sm text-muted-foreground py-4 text-center">{tx('Nothing planned here yet')}</div>}
          </Panel>

          {d.tools.length > 0 && (
            <Panel title={tx('Tools at the station')} icon={Wrench}>
              <ul className="space-y-1.5">
                {d.tools.map((t) => (
                  <li key={t.assetNo} className="flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate"><Mono className="text-xs">{t.assetNo}</Mono> {t.name}</span>
                    <StatusPill status={t.calibrationStatus} label={t.dueDays != null ? (t.dueDays < 0 ? tx('Overdue') : tx('{{n}} days', { n: t.dueDays })) : undefined} tone={t.calibrationStatus !== 'VALID' || (t.dueDays != null && t.dueDays < 0) ? 'bad' : t.dueDays != null && t.dueDays < 30 ? 'warn' : 'good'} />
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          <div className="rounded-xl border bg-card/60 p-3 text-xs text-muted-foreground flex gap-2">
            <Clock className="w-4 h-4 shrink-0" />
            <span>{tx('Updates by itself every 15 seconds. This screen only shows: steps are started and completed on the tablets.')} <span dir="ltr">{clock(d.generatedAt)}</span></span>
          </div>
        </div>
      </div>
    </div>
  );
}

function HeadBtn({ onClick, label, children }: { onClick: () => void; label: string; children: React.ReactNode }) {
  return <button onClick={onClick} aria-label={label} title={label} className="flex items-center gap-1 h-10 px-2.5 rounded-lg bg-white/15 hover:bg-white/25">{children}</button>;
}

function Kpi({ icon: Icon, label, value, sub, tone }: { icon: React.ElementType; label: string; value: React.ReactNode; sub?: string; tone?: 'good' | 'warn' | 'bad' }) {
  return (
    <div className="rounded-xl border bg-card p-3 shadow-sm">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="w-4 h-4" />{label}</div>
      <div className={cn('mt-1 text-2xl font-black tabular-nums', tone === 'good' && 'text-emerald-600', tone === 'warn' && 'text-amber-600', tone === 'bad' && 'text-rose-600')}>{value}</div>
      {sub && <div className="text-[11px] text-muted-foreground truncate">{sub}</div>}
    </div>
  );
}

function Panel({ title, icon: Icon, children }: { title: string; icon: React.ElementType; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card shadow-sm">
      <header className="flex items-center gap-2 px-4 py-2.5 border-b text-sm font-semibold"><Icon className="w-4 h-4 text-brand-600 dark:text-brand-300" />{title}</header>
      <div className="p-3">{children}</div>
    </section>
  );
}

/** One place of the station: the unit on it with its step, people and time, or free. */
function Position({ no, unit, single }: { no: number; unit: HmiUnit | null; single: boolean }) {
  const { tx, pick } = useTx();
  if (!unit) {
    return (
      <div className="rounded-2xl border-2 border-dashed bg-card/40 p-5 min-h-[220px] flex flex-col items-center justify-center text-muted-foreground">
        <div className="text-sm font-semibold uppercase tracking-wider">{tx('Position {{n}}', { n: no })}</div>
        <div className="mt-2 text-lg">{tx('Free')}</div>
      </div>
    );
  }
  const running = unit.steps.find((s) => s.status === 'IN_PROGRESS');
  const blocked = unit.steps.some((s) => s.status === 'BLOCKED' || s.blockedReason);
  const edge = unit.holds.length || blocked ? 'border-rose-500' : running ? 'border-emerald-500' : unit.steps.length ? 'border-amber-500' : 'border-slate-300 dark:border-slate-700';
  return (
    <div className={cn('rounded-2xl border-2 bg-card shadow-sm p-4 space-y-3', edge, single && 'xl:p-6')}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{tx('Position {{n}}', { n: no })}</div>
          <div className="flex flex-wrap items-baseline gap-x-3"><Mono className={cn('font-black', single ? 'text-4xl' : 'text-3xl')}>{unit.serial}</Mono><span className="text-lg font-semibold">{unit.tag}</span></div>
          <div className="text-sm text-muted-foreground">{tx('Order')} <Mono className="text-xs">{unit.orderNo}</Mono>{unit.jobNo && <> · {tx('Job')} <Mono className="text-xs">{unit.jobNo}</Mono></>} · P{unit.priority}</div>
        </div>
        <div className="flex flex-col items-end gap-1">
          {unit.lateDays > 0 && <StatusPill tone="bad" label={tx('{{n}} days late', { n: unit.lateDays })} />}
          {unit.holds.map((h) => <StatusPill key={h.holdNo} tone="bad" label={`${tx('Hold')} ${h.holdNo}`} />)}
        </div>
      </div>

      <div>
        <div className="flex justify-between text-xs text-muted-foreground"><span>{tx('Unit progress')}</span><span className="tabular-nums">{unit.progress.done} / {unit.progress.total} {tx('steps')} · {unit.progress.pct}%</span></div>
        <div className="mt-1 h-2.5 rounded-full bg-muted overflow-hidden"><div className="h-full rounded-full bg-brand-600" style={{ width: `${unit.progress.pct}%` }} /></div>
      </div>

      {unit.steps.length ? unit.steps.map((s) => {
        const over = s.pct != null && s.pct > 100;
        return (
          <div key={s.operationId} className="rounded-xl bg-muted/50 p-3 space-y-2">
            <div className="flex items-center gap-2">
              {s.stage?.color && <span className="w-2.5 h-2.5 rounded-full" style={{ background: s.stage.color }} />}
              <Mono className="text-sm font-semibold">{s.opNo}</Mono>
              {s.stage && <span className="text-xs text-muted-foreground truncate">{pick(s.stage)}</span>}
              <StatusPill status={s.status} className="ms-auto" />
            </div>
            <div className={cn('font-semibold leading-snug line-clamp-2', single ? 'text-xl' : 'text-base')}>{pick(s)}</div>
            {s.blockedReason && <div className="text-sm text-rose-700 dark:text-rose-300 flex gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{s.blockedReason}</div>}
            <div>
              <div className="flex justify-between gap-2 text-xs"><span className="text-muted-foreground">{tx('Time against standard')}</span><span className={cn('font-bold tabular-nums whitespace-nowrap', over ? 'text-rose-600' : 'text-foreground')}><bdi dir="ltr">{s.elapsed} / {s.std ?? '—'}</bdi> {tx('min')}{s.pct != null && <> · <bdi dir="ltr">{s.pct}%</bdi></>}</span></div>
              <div className="mt-1 h-2 rounded-full bg-background overflow-hidden"><div className={cn('h-full rounded-full', over ? 'bg-rose-600' : (s.pct ?? 0) > 80 ? 'bg-amber-500' : 'bg-emerald-500')} style={{ width: `${Math.min(100, s.pct ?? 0)}%` }} /></div>
            </div>
          </div>
        );
      }) : <div className="rounded-xl bg-muted/40 p-3 text-sm text-muted-foreground">{tx('Standing here between steps')}</div>}

      <div className="flex flex-wrap items-center gap-2">
        <Users className="w-4 h-4 text-muted-foreground" />
        {unit.people.length ? unit.people.map((p) => (
          <span key={p.id} className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm', p.type === 'WAITING' ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300' : p.type === 'REWORK' ? 'bg-rose-500/15 text-rose-800 dark:text-rose-300' : 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300')}>
            <span className="w-6 h-6 rounded-full bg-background grid place-items-center text-[10px] font-bold">{initials(pick(p))}</span>{pick(p)}
          </span>
        )) : <span className="text-sm text-muted-foreground">{tx('Nobody booked on it now')}</span>}
      </div>
    </div>
  );
}

const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
