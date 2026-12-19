'use client';

/**
 * The team tablet: the tablet a crew carries from unit to unit. Choose the team
 * once (remembered on the device), or open any team's tablet from the twin
 * with ?team=CODE without changing the one this device goes with. It shows the
 * crew and what each person is on now, the units the team works on with how far
 * each has gone, the work given to the team or its members in order, and the
 * help calls in the team's area. A unit is opened by scanning it, as on the
 * station tablet, and every step is done on the step screen.
 */
import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Crown, Eye, Loader2, Lock, MapPin, Megaphone, PauseOctagon, ScanLine, Siren, Users } from 'lucide-react';

import { api } from '@/services/api.client';
import { useTeamChoice } from '@/lib/station';
import { apiProblem, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Mono, StatusPill } from '@/components/swg/ui';
import { MyCalls, useMyCalls } from '@/components/swg/andon';
import { InfoTip } from '@/components/swg/info-tip';

interface TeamRow { id: string; code: string; name: string; area: { code: string; name: string; nameAr: string | null } | null; leader: { name: string; nameAr: string | null } | null; members: number }
interface Board {
  generatedAt: string;
  shift: { start: string; end: string; working: boolean; elapsedPct: number; timeZone: string };
  team: { id: string; code: string; name: string; device: string; area: { code: string; name: string; nameAr: string | null } | null };
  crew: Array<{
    id: string; no: string; name: string; nameAr: string | null; jobTitle: string | null; leader: boolean; onShift: boolean; clockIn: string | null;
    state: 'working' | 'rework' | 'waiting' | 'idle' | 'off';
    now: null | { type: string; minutes: number; reason: string | null; reasonAr: string | null; operationId: string; opNo: number; name: string; nameAr: string | null; station: string | null; unit: { id: string; serial: string; tag: string } };
    hours: { direct: number; rework: number; waiting: number };
  }>;
  work: Array<{
    operationId: string; opNo: number; name: string; nameAr: string | null; status: string; blockedReason: string | null; std: number | null; startedAt: string | null; plannedStart: string | null;
    stage: { code: string; name: string; nameAr: string | null; color: string | null }; station: string | null; area: string | null;
    unit: { id: string; serial: string; tag: string; jobNo: string | null; orderNo: string; priority: number; held: boolean };
    to: { id: string; name: string; nameAr: string | null } | null; toTeam: boolean;
  }>;
  units: Array<{ id: string; serial: string; tag: string; progress: { done: number; total: number; pct: number }; people: Array<{ name: string; nameAr: string | null }>; open: number }>;
  andon: Array<{ id: string; status: string; station: string; reason: string; reasonAr: string | null; serial: string | null; minutes: number; answeredBy: string | null }>;
  today: { onShift: number; members: number; working: number; directH: number; reworkH: number; waitingH: number; stepsDone: number; open: number; running: number };
}

const STATE_TONE: Record<string, string> = {
  working: 'bg-emerald-500', rework: 'bg-rose-500', waiting: 'bg-amber-500', idle: 'bg-sky-500', off: 'bg-slate-400',
};
const STATE_LABEL: Record<string, string> = { working: 'Working', rework: 'Rework', waiting: 'Waiting', idle: 'Free', off: 'Not clocked in' };

export default function TeamTabletPage() {
  return <Suspense><TeamScreen /></Suspense>;
}

function TeamScreen() {
  const { tx, pick, lang } = useTx();
  const router = useRouter();
  const search = useSearchParams();
  const { teamCode, choose, ready } = useTeamChoice();
  const [choosing, setChoosing] = useState(false);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const shown = search.get('team');
  const key = shown ?? teamCode;
  const teams = useQuery({ queryKey: ['screen-teams'], queryFn: () => api.get<TeamRow[]>('/screens/teams') });
  const board = useQuery({ queryKey: ['team-board', key], queryFn: () => api.get<Board>(`/screens/teams/${encodeURIComponent(key!)}`), enabled: !!key && !choosing, refetchInterval: 15_000, retry: false });
  const calls = useMyCalls();
  const mirror = !!shown && shown !== teamCode;

  const open = async (e: React.FormEvent) => {
    e.preventDefault();
    const c = code.trim();
    if (!c) return;
    setBusy(true); setErr('');
    try {
      const r = await api.get<{ kind: string; id: string; label: string }>('/trace/resolve', { params: { code: c } });
      if (r.kind === 'panel') router.push(`/hub/unit/${r.id}`);
      else setErr(tx('{{c}} is a part or lot, not a unit. Scan the unit label.', { c: r.label ?? c }));
    } catch (x) { setErr(apiProblem(x).message); } finally { setBusy(false); setCode(''); }
  };

  if (!ready || teams.isLoading) return <div className="py-24 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-muted-foreground" /></div>;

  if (!key || choosing || board.isError) {
    return (
      <div className="mx-auto max-w-5xl p-4 sm:p-6 space-y-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-1.5">{tx('Which team does this tablet go with?')}<InfoTip size="md">{tx('Tap your team. The tablet remembers it and goes with the team from unit to unit.')}</InfoTip></h1>
          {board.isError && <p className="mt-2 text-sm text-rose-600">{apiProblem(board.error).message}</p>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(teams.data ?? []).map((t) => (
            <button key={t.id} type="button" onClick={() => { choose(t.code); setChoosing(false); if (shown) router.replace('/hub/team'); }}
              className={cn('min-h-24 rounded-2xl border-2 bg-card px-4 py-3 text-start shadow-sm hover:border-brand-500 hover:bg-brand-500/5 active:scale-[0.98] transition', t.code === teamCode && 'border-brand-500 bg-brand-500/10')}>
              <div className="flex items-center gap-2"><Users className="w-5 h-5 text-sky-600" /><Mono className="text-lg font-bold">{t.code}</Mono></div>
              <div className="font-semibold">{tx(t.name)}</div>
              <div className="text-sm text-muted-foreground">{t.area ? pick(t.area) : '—'} · {t.members} {tx('members')}{t.leader ? ` · ${pick(t.leader)}` : ''}</div>
            </button>
          ))}
        </div>
        {teamCode && choosing && <button type="button" onClick={() => setChoosing(false)} className="h-12 px-5 rounded-xl border font-semibold hover:bg-accent">{tx('Keep {{code}}', { code: teamCode })}</button>}
      </div>
    );
  }

  if (board.isLoading || !board.data) return <div className="py-24 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-muted-foreground" /></div>;
  const d = board.data;
  const tz = d.shift.timeZone;
  const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: tz });

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-sm text-muted-foreground flex items-center gap-1.5"><Users className="w-4 h-4" />{tx('Team tablet')} · <Mono className="text-xs">{d.team.device}</Mono></div>
          <h1 className="text-2xl sm:text-3xl font-bold"><Mono>{d.team.code}</Mono> · {tx(d.team.name)}</h1>
          {d.team.area && <div className="text-sm text-muted-foreground flex items-center gap-1"><MapPin className="w-4 h-4" />{pick(d.team.area)}</div>}
        </div>
        {mirror
          ? <button type="button" onClick={() => router.replace('/hub/team')} className="h-12 px-5 rounded-xl border text-sm font-semibold hover:bg-accent active:scale-95 transition">{teamCode ? tx('Back to this tablet\'s team') : tx('Choose this tablet\'s team')}</button>
          : <button type="button" onClick={() => setChoosing(true)} className="h-12 px-5 rounded-xl border text-sm font-semibold hover:bg-accent active:scale-95 transition">{tx('Change team')}</button>}
      </div>
      {mirror && (
        <div className="rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-2.5 text-sm text-sky-800 dark:text-sky-300 flex items-center gap-2">
          <Eye className="w-4 h-4 shrink-0" />{tx('You are looking at the tablet of the team {{code}}. The team this device goes with is not changed.', { code: d.team.code })}
        </div>
      )}

      <form onSubmit={open} className="rounded-2xl border-2 border-brand-500/40 bg-card p-3 sm:p-4 flex gap-3 items-center shadow-sm">
        <ScanLine className="w-8 h-8 text-brand-600 shrink-0" />
        <input value={code} onChange={(e) => setCode(e.target.value)} placeholder={tx('Scan or type the unit, cell or customer tag')}
          className="flex-1 min-w-0 h-14 bg-transparent text-xl font-mono placeholder:font-sans placeholder:text-base outline-none" />
        <button type="submit" disabled={busy || !code.trim()} className="h-14 px-6 rounded-xl bg-brand-600 text-white text-lg font-semibold disabled:opacity-50 active:scale-95 transition">
          {busy ? <Loader2 className="w-6 h-6 animate-spin" /> : tx('Open', { context: 'action' })}
        </button>
      </form>
      {err && <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-rose-700 dark:text-rose-300">{err}</div>}

      {/* the team today */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <Tile label={tx('On shift')} value={`${d.today.onShift} / ${d.today.members}`} />
        <Tile label={tx('At work now')} value={d.today.working} tone={d.today.working ? 'good' : undefined} />
        <Tile label={tx('Open steps given')} value={d.today.open} />
        <Tile label={tx('Steps done today')} value={d.today.stepsDone} />
        <Tile label={tx('Hours today')} value={`${d.today.directH} ${tx('h')}`} sub={d.today.reworkH || d.today.waitingH ? tx('{{r}} h rework · {{w}} h waiting', { r: d.today.reworkH, w: d.today.waitingH }) : undefined} />
      </div>

      {d.andon.length > 0 && (
        <div className="space-y-2">
          {d.andon.map((a) => (
            <div key={a.id} className={cn('flex flex-wrap items-center gap-3 rounded-xl border-2 px-4 py-3', a.status === 'OPEN' ? 'border-rose-600 bg-rose-600/10 text-rose-800 dark:text-rose-300' : 'border-amber-500 bg-amber-500/10 text-amber-800 dark:text-amber-300')}>
              <Siren className="w-6 h-6 shrink-0" /><span className="font-bold">{(lang === 'ar' ? a.reasonAr : null) ?? a.reason}</span>
              <Mono className="text-sm">{a.station}</Mono>{a.serial && <Mono className="text-sm">{a.serial}</Mono>}
              <span className="text-sm">{a.answeredBy ? tx('Answered by {{name}}', { name: a.answeredBy }) : tx('Waiting for an answer')}</span>
              <span className="ms-auto font-bold tabular-nums">{a.minutes} {tx('min')}</span>
            </div>
          ))}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-5 items-start">
        {/* the crew */}
        <div className="lg:col-span-2 rounded-2xl border bg-card p-4 shadow-sm space-y-3">
          <div className="font-semibold flex items-center gap-2"><Users className="w-5 h-5 text-sky-600" />{tx('The crew now')}</div>
          <ul className="space-y-2">
            {d.crew.map((c) => (
              <li key={c.id} className={cn('rounded-xl border p-3', c.state === 'off' && 'opacity-60')}>
                <div className="flex items-center gap-2">
                  <span className={cn('w-2.5 h-2.5 rounded-full', STATE_TONE[c.state])} />
                  <span className="font-semibold">{pick(c)}</span>
                  {c.leader && <span className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400"><Crown className="w-3.5 h-3.5" />{tx('Leader')}</span>}
                  <span className="ms-auto text-xs text-muted-foreground">{tx(STATE_LABEL[c.state])}</span>
                </div>
                {c.now ? (
                  <Link href={`/hub/unit/${c.now.unit.id}?op=${c.now.operationId}`} className="mt-1.5 flex items-center gap-2 text-sm hover:underline">
                    <Mono className="font-semibold">{c.now.unit.serial}</Mono><span className="truncate"><Mono className="text-xs">{c.now.opNo}</Mono> {pick(c.now)}</span>
                    <span className="ms-auto text-xs text-muted-foreground tabular-nums whitespace-nowrap">{c.now.minutes} {tx('min')}{c.now.station ? ` · ${c.now.station}` : ''}</span>
                  </Link>
                ) : <div className="mt-1 text-xs text-muted-foreground">{c.onShift ? tx('Not booked on a step') : c.no}</div>}
              </li>
            ))}
          </ul>
        </div>

        {/* units and the work given */}
        <div className="lg:col-span-3 space-y-5">
          <div className="rounded-2xl border bg-card p-4 shadow-sm">
            <div className="font-semibold">{tx('Units the team works on')}</div>
            {d.units.length ? (
              <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                {d.units.map((u) => (
                  <Link key={u.id} href={`/hub/unit/${u.id}`} className="rounded-xl border-2 p-3 hover:bg-muted/40 active:scale-[0.99] transition">
                    <div className="flex items-center gap-2"><Mono className="text-lg font-bold">{u.serial}</Mono><span className="text-sm text-muted-foreground truncate">{u.tag}</span></div>
                    <div className="mt-1.5 h-2 rounded-full bg-muted overflow-hidden"><div className="h-full bg-brand-600" style={{ width: `${u.progress.pct}%` }} /></div>
                    <div className="mt-1 text-xs text-muted-foreground flex justify-between gap-2">
                      <span>{u.progress.done}/{u.progress.total} {tx('steps')} · {u.open} {tx('open for the team')}</span>
                      <span className="truncate">{u.people.map((p) => pick(p)).join('، ')}</span>
                    </div>
                  </Link>
                ))}
              </div>
            ) : <div className="mt-3 rounded-xl border border-dashed p-6 text-center text-muted-foreground">{tx('No unit for the team now')}</div>}
          </div>

          <div className="rounded-2xl border bg-card p-4 shadow-sm">
            <div className="font-semibold flex items-center gap-1">{tx('Work given to the team')}<InfoTip>{tx('Steps given to the team or to one of its members, running first, then in the order of the plan')}</InfoTip></div>
            {d.work.length ? (
              <ul className="mt-3 space-y-2">
                {d.work.map((w) => (
                  <li key={w.operationId}>
                    <Link href={`/hub/unit/${w.unit.id}?op=${w.operationId}`} className={cn('flex items-center gap-3 rounded-xl border-2 px-4 py-3 min-h-[72px] hover:bg-muted/40 active:scale-[0.99] transition', w.unit.held && 'border-rose-500/40')}>
                      <span className="w-1.5 self-stretch rounded-full" style={{ background: w.stage.color ?? '#1f8a5c' }} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap"><Mono className="text-lg font-bold">{w.unit.serial}</Mono><span className="text-sm text-muted-foreground">{w.unit.tag} · {w.unit.orderNo}</span></div>
                        <div className="text-base"><span className="font-mono text-sm text-muted-foreground">{w.opNo}</span> {pick(w)}</div>
                        <div className="text-xs text-muted-foreground flex flex-wrap gap-x-2">
                          {w.station && <span>{w.station}</span>}
                          {w.plannedStart && w.status !== 'IN_PROGRESS' && <span dir="ltr">{when(w.plannedStart)}</span>}
                          <span>{w.to ? tx('Given to {{name}}', { name: pick(w.to) }) : tx('Given to the team')}</span>
                        </div>
                      </div>
                      {w.unit.held ? <span className="inline-flex items-center gap-1 text-sm font-semibold text-rose-600"><PauseOctagon className="w-4 h-4" />{tx('On hold')}</span> : <StatusPill status={w.status} className="text-xs" />}
                      {w.blockedReason && <Lock className="w-4 h-4 text-rose-600" />}
                      <ChevronRight className="w-5 h-5 text-muted-foreground rtl:rotate-180" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <div className="mt-3 rounded-xl border border-dashed p-6 text-center text-muted-foreground">{tx('Nothing given to the team yet')}</div>}
          </div>

          <div className="rounded-2xl border bg-card p-4 shadow-sm space-y-2">
            <div className="flex items-center gap-2 font-semibold"><Megaphone className="w-5 h-5 text-amber-600" />{tx('My calls')}</div>
            {calls.data ? <MyCalls calls={calls.data} /> : <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />}
            <Link href="/hub/station?andon=1" className="inline-flex h-11 items-center gap-2 rounded-xl border px-4 text-sm font-semibold hover:bg-accent"><Megaphone className="w-4 h-4 text-rose-600" />{tx('Call for help (andon)')}</Link>
          </div>
        </div>
      </div>
    </div>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: string; tone?: 'good' }) {
  return (
    <div className="rounded-2xl border bg-card p-3 shadow-sm">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn('text-2xl font-bold tabular-nums', tone === 'good' && 'text-emerald-600')}>{value}</div>
      {sub && <div className="text-[11px] text-muted-foreground">{sub}</div>}
    </div>
  );
}
