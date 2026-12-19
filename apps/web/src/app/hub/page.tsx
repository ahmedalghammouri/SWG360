'use client';

/**
 * Operator tablet home. Scan a unit, cell or part to open its traveler; see the
 * step you are on now and the tasks the supervisor gave you today; and open
 * the floor apps your role may use, as big touch tiles.
 */
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  BadgeCheck, CalendarRange, ClipboardSignature, Cog, Factory, Flame, Gauge, Loader2, Megaphone, PlayCircle, ScanLine, ScanSearch,
  TabletSmartphone, Timer, Workflow, ListChecks, Clock, Award, LogIn, LogOut, Users,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { routePermission } from '@/lib/nav-permissions';
import { useModules } from '@/lib/plant';
import { apiProblem, fmtNum, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { useAction } from '@/lib/actions';
import { MyCalls, useMyCalls } from '@/components/swg/andon';
import { sendAction, useOutbox } from '@/lib/offline/outbox';
import { overlayAttendance } from '@/lib/offline/queue';

interface Me {
  employee: null | { id: string; employeeNo: string; name: string; nameAr: string | null; jobTitle: string | null; team: { code: string; name: string; area: { code: string; name: string; nameAr: string | null } | null } | null; skills: Array<{ code: string; name: string; nameAr: string | null; level: number; validUntil: string | null }> };
  shift: { start: string | null; end: string | null; working: boolean; dayOff?: boolean; timeZone: string };
  current: Array<{ labourType: string; since: string; operationId: string; opNo: number; name: string; nameAr: string | null; clientStep: string | null; std: number | null; elapsed: number; station: string | null; unitId: string; serial: string; tag: string; status: string }>;
  tasks: Array<{ operationId: string; unitId: string | null; serial: string; orderNo: string; opNo: number; name: string; nameAr: string | null; station: string; start: string; end: string; minutes: number; status: string; color: string; team?: { name: string | null } | null }>;
  hours: { direct: number; rework: number; waiting: number };
  attendance: { clockIn: string; clockOut: string | null } | null;
}

const TILES = [
  { href: '/hub/station', label: 'My station', sub: 'The work waiting at your station; start, pause and finish steps', icon: TabletSmartphone, color: '#1f8a5c', perm: '/station' },
  { href: '/hub/team', label: 'Team tablet', sub: 'Your crew, who is on what, the work given to the team and its units', icon: Users, color: '#0284c7', perm: '/station' },
  { href: '/hub/station?andon=1', label: 'Call for help (andon)', sub: 'Material, quality, tool or power problem at your station', icon: Megaphone, color: '#e11d48', perm: '/station' },
  { href: '/copper', label: 'Copper and busbar shop', sub: 'Copper work orders, heat numbers, CNC steps', icon: Flame, color: '#b45309' },
  { href: '/iqi', label: 'Quality inspection', sub: 'In-process and integrated inspection', icon: ScanSearch, color: '#0891b2' },
  { href: '/approvals', label: 'Approvals and handover', sub: 'Stage approvals and the shift handover', icon: ClipboardSignature, color: '#6366f1' },
  { href: '/equipment', label: 'Tools and calibration', sub: 'Is my tool in calibration?', icon: Cog, color: '#475569' },
  { href: '/shop-floor', label: 'Shop floor', sub: 'Stations, crew and today’s dispatch list', icon: Factory, color: '#0f766e' },
  { href: '/schedule', label: 'Production schedule', sub: 'Gantt of stations and crews', icon: CalendarRange, color: '#2a78d6' },
  { href: '/genealogy', label: 'Genealogy', sub: 'Unit, cells, devices and lots', icon: Workflow, color: '#7c3aed' },
  { href: '/cockpit', label: 'Main dashboard', sub: 'Output, quality and delivery', icon: Gauge, color: '#d99a00' },
];

export default function HubHome() {
  const { tx, pick, lang } = useTx();
  const router = useRouter();
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const user = useAuthStore((s) => s.user);
  const locked = !hasPermission('platform:access');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const me = useQuery({ queryKey: ['hub-me'], queryFn: () => api.get<Me>('/shop-floor/me'), refetchInterval: 30_000, retry: false, enabled: hasPermission('station:operate') });
  const calls = useMyCalls();
  // Without network the clock is kept on the tablet with the time of the tap, and sent when the network returns.
  const clock = useAction((dir: 'in' | 'out') => sendAction<{ clockIn: string; clockOut: string | null }>({ kind: dir === 'in' ? 'clock-in' : 'clock-out', path: `/shop-floor/me/clock-${dir}` }), {
    success: (r) => (r.queued ? tx('No network: kept on the tablet and sent when the network returns. Your time counts from when you tapped.') : r.data.clockOut ? tx('Clocked out. Have a good rest.') : tx('Clocked in. Have a safe shift.')),
  });
  // A step given to the person's team: whoever takes it first does it.
  const take = useAction((operationId: string) => api.post(`/shop-floor/tasks/${operationId}/take`), { success: tx('The step is yours') });
  const kept = useOutbox((st) => st.items);
  // Today's clock as it will be once a kept clock-in or clock-out is sent.
  const m = useMemo(() => (me.data ? { ...me.data, attendance: overlayAttendance(me.data.attendance, kept.filter((a) => a.userId === user?.id)) } : undefined), [me.data, kept, user?.id]);
  const tz = m?.shift.timeZone ?? 'Asia/Riyadh';
  const hm = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' });

  // Locked operators reach only the station terminal; others by their route permission.
  const { isOn } = useModules();
  const allowed = (href: string, perm?: string) => {
    const path = (perm ?? href).split('?')[0];
    if (!isOn(path)) return false; // the plant switched this module off
    if (locked) return path.startsWith('/station');
    const need = routePermission(path);
    return !need || hasPermission(need);
  };
  const tiles = TILES.filter((t) => allowed(t.href, t.perm));

  const scan = async (e: React.FormEvent) => {
    e.preventDefault();
    const c = code.trim();
    if (!c) return;
    setBusy(true); setErr('');
    try {
      const r = await api.get<{ kind: string; id: string; label: string }>('/trace/resolve', { params: { code: c } });
      if (r.kind === 'panel') router.push(`/hub/unit/${r.id}`);
      else if (!locked) router.push(`/genealogy?code=${encodeURIComponent(c)}`);
      else setErr(tx('{{c}} is a part or lot, not a unit. Scan the unit label.', { c: r.label ?? c }));
    } catch (x) {
      setErr(apiProblem(x).message);
    } finally { setBusy(false); setCode(''); }
  };

  const shiftLeft = m?.shift.end ? Math.max(0, Math.round((new Date(m.shift.end).getTime() - Date.now()) / 60000)) : 0;
  const clockedIn = !!m?.attendance && !m.attendance.clockOut;

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6 space-y-5">
      {/* Greeting and shift */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-sm text-muted-foreground">{tx('Welcome')}</div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">{m?.employee ? pick(m.employee) : user?.name}</h1>
          {m?.employee && <div className="text-sm text-muted-foreground mt-0.5">{m.employee.employeeNo}{m.employee.jobTitle ? ` · ${tx(m.employee.jobTitle)}` : ''}{m.employee.team ? ` · ${tx(m.employee.team.name)}` : ''}</div>}
        </div>
        {m && (
          <div className="flex flex-wrap items-center gap-2.5">
            <div className={cn('rounded-2xl border px-4 py-2.5 flex items-center gap-3', m.shift.working ? 'border-emerald-500/40 bg-emerald-500/10' : 'bg-muted/40')}>
              <Clock className={cn('w-6 h-6', m.shift.working ? 'text-emerald-600' : 'text-muted-foreground')} />
              <div className="leading-tight">
                <div className="text-sm font-semibold">{m.shift.start && m.shift.end ? `${tx('Shift')} ${hm(m.shift.start)} – ${hm(m.shift.end)}` : tx('No shift today')}</div>
                <div className="text-xs text-muted-foreground">
                  {m.shift.working ? `${Math.floor(shiftLeft / 60)} ${tx('h')} ${shiftLeft % 60} ${tx('min left')}` : m.shift.dayOff ? tx('A day off in the plant calendar') : tx('Outside shift hours')}
                  {m.attendance ? ` · ${tx('Clocked in')} ${hm(m.attendance.clockIn)}${m.attendance.clockOut ? ` · ${tx('Clocked out')} ${hm(m.attendance.clockOut)}` : ''}` : ''}
                </div>
              </div>
            </div>
            {m.employee && (
              <button type="button" disabled={clock.isPending} onClick={() => clock.mutate(clockedIn ? 'out' : 'in')}
                className={cn('h-14 px-5 rounded-2xl border-2 flex items-center gap-2 text-base font-bold active:scale-95 disabled:opacity-50 transition', clockedIn ? 'hover:bg-accent' : 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700')}>
                {clockedIn ? <LogOut className="w-5 h-5 rtl:rotate-180" /> : <LogIn className="w-5 h-5 rtl:rotate-180" />}{clockedIn ? tx('Clock out') : tx('Clock in')}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Calls for help that are still open */}
      {calls.data && calls.data.some((c) => c.status !== 'RESOLVED') && (
        <div className="space-y-2">
          <div className="text-sm font-semibold flex items-center gap-2"><Megaphone className="w-4 h-4 text-amber-600" />{tx('My calls for help')}</div>
          <MyCalls calls={calls.data} compact />
        </div>
      )}

      {/* Scan */}
      <form onSubmit={scan} className="rounded-2xl border-2 border-brand-500/40 bg-card p-3 sm:p-4 flex gap-3 items-center shadow-sm">
        <ScanLine className="w-8 h-8 text-brand-600 shrink-0" />
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoFocus
          placeholder={tx('Scan or type the unit, cell or customer tag')}
          className="flex-1 h-14 bg-transparent text-xl font-mono placeholder:font-sans placeholder:text-base outline-none"
        />
        <button type="submit" disabled={busy || !code.trim()} className="h-14 px-6 rounded-xl bg-brand-600 text-white text-lg font-semibold disabled:opacity-50 active:scale-95 transition">
          {busy ? <Loader2 className="w-6 h-6 animate-spin" /> : tx('Open', { context: 'action' })}
        </button>
      </form>
      {err && <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-rose-700 dark:text-rose-300">{err}</div>}

      {/* My work */}
      <div className="grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-2 space-y-4">
          <div className="rounded-2xl border bg-card p-4 shadow-sm">
            <div className="flex items-center gap-2 text-sm font-semibold"><PlayCircle className="w-5 h-5 text-emerald-600" />{tx('My work now')}</div>
            {me.isLoading ? <div className="py-6 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div> : m?.current.length ? (
              <div className="mt-3 space-y-3">
                {m.current.map((c) => {
                  const pct = c.std ? Math.min(100, Math.round((c.elapsed / c.std) * 100)) : null;
                  return (
                    <Link key={c.operationId} href={`/hub/unit/${c.unitId}?op=${c.operationId}`} className="block rounded-xl border p-3 hover:bg-muted/40 active:scale-[0.99] transition">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-lg font-bold">{c.serial}</span>
                        <span className="text-xs text-muted-foreground">{c.station ?? ''}</span>
                      </div>
                      <div className="text-sm mt-0.5"><span className="font-mono text-muted-foreground">{c.opNo}</span> {lang === 'ar' && c.nameAr ? c.nameAr : c.name}</div>
                      {pct != null && (
                        <div className="mt-2">
                          <div className="h-2 rounded-full bg-muted overflow-hidden"><div className={cn('h-full rounded-full', pct >= 100 ? 'bg-rose-500' : pct >= 80 ? 'bg-amber-500' : 'bg-emerald-500')} style={{ width: `${pct}%` }} /></div>
                          <div className="mt-1 text-xs text-muted-foreground">{c.elapsed} / {fmtNum(c.std)} {tx('min')}{c.labourType !== 'DIRECT' ? ` · ${tx(c.labourType === 'WAITING' ? 'Waiting' : 'Rework')}` : ''}</div>
                        </div>
                      )}
                    </Link>
                  );
                })}
              </div>
            ) : (
              <div className="mt-3 rounded-xl border border-dashed p-5 text-center text-muted-foreground">
                {m?.employee === null ? tx('Your sign-in is not linked to an employee record yet') : tx('No step running. Scan a unit or open the station terminal to start.')}
              </div>
            )}
          </div>

          {m?.employee && (
            <div className="rounded-2xl border bg-card p-4 shadow-sm">
              <div className="flex items-center gap-2 text-sm font-semibold"><Timer className="w-5 h-5 text-sky-600" />{tx('My hours today')}</div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {([['Direct', m.hours.direct, 'text-emerald-600'], ['Rework', m.hours.rework, 'text-amber-600'], ['Waiting', m.hours.waiting, 'text-rose-600']] as const).map(([l, v, c]) => (
                  <div key={l} className="rounded-xl border px-3 py-2"><div className="text-xs text-muted-foreground">{tx(l)}</div><div className={cn('text-2xl font-bold tabular-nums', c)}>{fmtNum(v, 1)}</div></div>
                ))}
              </div>
              {m.employee.skills.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {m.employee.skills.map((k) => {
                    const exp = k.validUntil && new Date(k.validUntil).getTime() - Date.now() < 30 * 86_400_000;
                    return <span key={k.code} className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs', exp && 'border-amber-500/50 text-amber-700 dark:text-amber-300')}><Award className="w-3.5 h-3.5" />{pick(k)} L{k.level}</span>;
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="lg:col-span-3 rounded-2xl border bg-card p-4 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-semibold"><ListChecks className="w-5 h-5 text-brand-600" />{tx('My tasks')}<span className="text-xs font-normal text-muted-foreground">· {tx('given to you or your team, in the order of the plan')}</span></div>
          {m?.tasks.length ? (
            <ul className="mt-3 space-y-2">
              {m.tasks.map((t) => (
                <li key={t.operationId} className="flex items-stretch gap-2">
                  <Link href={t.unitId ? `/hub/unit/${t.unitId}?op=${t.operationId}` : '/hub/station'} className={cn('flex-1 min-w-0 flex items-center gap-3 rounded-xl border p-3 hover:bg-muted/40 active:scale-[0.99] transition', t.team && 'border-dashed')}>
                    <span className="w-1.5 self-stretch rounded-full" style={{ background: t.color }} />
                    <div className="w-24 shrink-0 tabular-nums">
                      <div className="text-base font-semibold">{hm(t.start)}</div>
                      <div className="text-xs text-muted-foreground">{new Date(t.start).toLocaleDateString(lang === 'ar' ? 'ar-u-nu-latn-ca-gregory' : 'en-GB', { timeZone: tz, weekday: 'short', day: 'numeric' })}</div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2"><span className="font-mono font-bold">{t.serial}</span><span className="text-xs text-muted-foreground font-mono">{t.station}</span></div>
                      <div className="text-sm truncate"><span className="font-mono text-muted-foreground">{t.opNo}</span> {lang === 'ar' && t.nameAr ? t.nameAr : t.name}</div>
                      {t.team && <div className="text-xs text-brand-600">{tx('Given to your team {{team}}: the first to take it does it', { team: tx(t.team.name ?? '') })}</div>}
                    </div>
                    <div className="text-end shrink-0">
                      <div className="text-sm tabular-nums">{fmtNum(t.minutes)} {tx('min')}</div>
                      <div className={cn('text-xs', t.status === 'running' ? 'text-emerald-600' : t.status === 'blocked' ? 'text-rose-600' : 'text-muted-foreground')}>{tx(t.status === 'running' ? 'Running' : t.status === 'blocked' ? 'Blocked' : t.status === 'paused' ? 'Paused' : 'Planned')}</div>
                    </div>
                  </Link>
                  {t.team && (
                    <button type="button" disabled={take.isPending} onClick={() => take.mutate(t.operationId)} className="shrink-0 min-w-24 rounded-xl bg-brand-600 px-4 text-white font-semibold disabled:opacity-50 active:scale-95 transition">{tx('Take it')}</button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-3 rounded-xl border border-dashed p-6 text-center text-muted-foreground">{tx('No task given to you yet. Your supervisor gives tasks on the shop floor page.')}</div>
          )}
        </div>
      </div>

      {/* Apps */}
      <div>
        <div className="text-sm font-semibold mb-2.5">{tx('Floor apps')}</div>
        <div className="grid gap-3 grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {tiles.map((t) => (
            <Link key={t.href} href={t.href} className="group rounded-2xl border bg-card p-4 min-h-[132px] flex flex-col justify-between shadow-sm hover:shadow-md hover:-translate-y-0.5 active:scale-[0.98] transition">
              <span className="w-12 h-12 rounded-xl flex items-center justify-center" style={{ background: `${t.color}1a`, color: t.color }}><t.icon className="w-6 h-6" /></span>
              <div>
                <div className="text-base font-semibold leading-tight">{tx(t.label)}</div>
                <div className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{tx(t.sub)}</div>
              </div>
            </Link>
          ))}
        </div>
      </div>
      <div className="text-center text-[11px] text-muted-foreground pb-2 flex items-center justify-center gap-1.5"><BadgeCheck className="w-3.5 h-3.5" />{tx('Every action is recorded with your name and time')}</div>
    </div>
  );
}
