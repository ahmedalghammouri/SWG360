'use client';

/**
 * Shop floor, live: every bay and station with the unit and step in work and
 * who is on it, the crew on shift and what each person is doing, and today's
 * dispatch list from the production schedule with the person each task is
 * given to. Refreshes every 20 seconds.
 */
import Link from 'next/link';
import { Suspense, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  Activity, AlarmClock, AlertOctagon, CalendarRange, CheckCircle2, CircleDot, Clock, Factory, HardHat, ListChecks, MapPin,
  Lock, PauseCircle, PlayCircle, Siren, Timer, UserCheck, UserMinus, Users, Wrench,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useAction } from '@/lib/actions';
import { fmtDate, fmtNum, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AbsenceDialog, AssignDialog, BulkAssignBar, DayPlanBar, type DayPlan } from '@/components/swg/dispatch';
import { Bar, Empty, Kpi, Loading, Mono, Page, PageHeader, Section, StatusPill } from '@/components/swg/ui';

type StationState = 'running' | 'paused' | 'blocked' | 'andon' | 'down' | 'planned' | 'idle';
interface Current {
  operationId: string; panelId: string; serial: string; tag: string | null; orderNo: string; opNo: number; name: string; nameAr: string | null; clientStep: string | null;
  stage: { code: string; name: string; nameAr: string | null; color: string | null }; status: string; blockedReason: string | null;
  startedAt: string | null; elapsed: number; std: number | null; pct: number | null; people: string[]; peopleAr?: string[];
}
interface StationRow {
  id: string; code: string; name: string; nameAr: string | null; type: string; capacity: number; area: string; state: StationState;
  current: Current[];
  next: Array<{ taskId: string; operationId: string | null; serial: string; opNo: number; name: string; nameAr: string | null; start: string; end: string; status: string; assignee: string | null; assigneeAr?: string | null }>;
  loadToday: number;
  andon: { id: string; status: string; reason: string; reasonAr: string | null; serial: string | null; minutes: number; raisedBy?: { name: string; nameAr: string | null } | null; answeredBy?: { name: string; nameAr: string | null } | null } | null;
  downtime: { id: string; kind: string; reason: string | null; reasonAr: string | null; machine: string | null; minutes: number } | null;
}
interface Area { code: string; name: string; nameAr: string | null; type: string; stations: StationRow[]; running: number; attention: number; units: number }
interface CrewRow {
  id: string; employeeNo: string; name: string; nameAr: string | null; department: string | null; jobTitle: string | null;
  team: { code: string; name: string; area: string | null } | null; clockIn: string | null; clockOut: string | null; onShift: boolean;
  state: 'working' | 'rework' | 'waiting' | 'idle' | 'off';
  current: { type: string; since: string; minutes: number; reason: string | null; reasonAr: string | null; serial: string; opNo: number; name: string; nameAr: string | null; station: string | null } | null;
  hours: { direct: number; rework: number; waiting: number };
  skills: Array<{ code: string; name: string; nameAr: string | null; level: number; validUntil: string | null }>;
  expiringSkills: number; assigned: number; openTasks?: number;
}
interface TaskRow {
  taskId: string; operationId: string | null; unitId: string | null; serial: string; orderNo: string; opNo: number; name: string; nameAr: string | null; stage: string; color: string;
  station: string; stationId: string; department: string | null; start: string; end: string; minutes: number; status: string; pinned: boolean;
  /** held at its station and start by the approved day plan */
  frozen?: boolean;
  assignee: { id: string; name: string; nameAr?: string | null; employeeNo: string } | null;
  team?: { id: string; code: string; name: string } | null;
  workers?: string[];
  workersAr?: string[];
}
interface Board {
  generatedAt: string;
  shift: { start: string; end: string; working: boolean; elapsedPct: number; timeZone: string };
  kpis: Record<string, number>;
  areas: Area[]; crew: CrewRow[]; tasks: TaskRow[];
  orders: Array<{ id: string; orderNo: string; project: string; due: string | null; finish: string | null; late: boolean; slackDays: number | null; progress: number; units: number; forecast: boolean }>;
  canAssign: boolean;
  canAnswerAndon?: boolean;
  dayPlan?: DayPlan;
  canApprovePlan?: boolean;
  teams?: Array<{ id: string; code: string; name: string }>;
}

const STATE: Record<StationState, { label: string; ring: string; dot: string; icon: React.ElementType }> = {
  running: { label: 'Running', ring: 'border-emerald-500/50', dot: 'bg-emerald-500', icon: PlayCircle },
  paused: { label: 'Paused', ring: 'border-amber-500/50', dot: 'bg-amber-500', icon: PauseCircle },
  blocked: { label: 'Blocked', ring: 'border-rose-500/60', dot: 'bg-rose-500', icon: AlertOctagon },
  andon: { label: 'Andon call', ring: 'border-rose-500/70', dot: 'bg-rose-500 animate-pulse', icon: Siren },
  down: { label: 'Down', ring: 'border-rose-600/70', dot: 'bg-rose-600 animate-pulse', icon: Wrench },
  planned: { label: 'Work planned today', ring: 'border-sky-500/30', dot: 'bg-sky-500', icon: CalendarRange },
  idle: { label: 'Idle', ring: 'border-border', dot: 'bg-muted-foreground/40', icon: CircleDot },
};
const CREW_STATE: Record<CrewRow['state'], { label: string; dot: string; tone: 'good' | 'warn' | 'bad' | 'muted' | 'info' }> = {
  working: { label: 'Working', dot: 'bg-emerald-500', tone: 'good' },
  rework: { label: 'Rework', dot: 'bg-amber-500', tone: 'warn' },
  waiting: { label: 'Waiting', dot: 'bg-rose-500', tone: 'bad' },
  idle: { label: 'On shift, no task', dot: 'bg-sky-500', tone: 'info' },
  off: { label: 'Off shift', dot: 'bg-muted-foreground/40', tone: 'muted' },
};

const clock = (iso: string | null | undefined, tz: string) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }) : '—');
const dayKey = (t: number, tz: string) => new Date(t).toLocaleDateString('en-CA', { timeZone: tz });
/** "07:30" today, "Sun 08:30" on another day. */
const when = (iso: string, tz: string, lang: string) => {
  const t = new Date(iso).getTime();
  if (dayKey(t, tz) === dayKey(Date.now(), tz)) return clock(iso, tz);
  return new Date(t).toLocaleString(lang === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
};
const mins = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim() : `${m} min`);

function ShopFloor() {
  const { tx, pick, lang } = useTx();
  const router = useRouter();
  const sp = useSearchParams();
  const tab = sp.get('tab') ?? 'floor';
  const [area, setArea] = useState('');
  const { data, isLoading } = useQuery({ queryKey: ['shop-floor'], queryFn: () => api.get<Board>('/shop-floor'), refetchInterval: 20_000 });

  const [giving, setGiving] = useState<string | null>(null);
  const [absent, setAbsent] = useState<string | null>(null);
  const crewByShift = useMemo(() => [...(data?.crew ?? [])].sort((a, b) => Number(b.onShift) - Number(a.onShift)), [data]);
  const planToday = !data?.dayPlan || data.dayPlan.date === new Date(data.generatedAt).toLocaleDateString('en-CA', { timeZone: data.shift.timeZone });

  if (isLoading) return <Page><Loading /></Page>;
  if (!data) return <Page><Empty>{tx('No data')}</Empty></Page>;
  const k = data.kpis;
  const tz = data.shift.timeZone;
  const areas = area ? data.areas.filter((a) => a.code === area) : data.areas;

  return (
    <Page className="max-w-none">
      <PageHeader
        icon={HardHat}
        eyebrow={<span className="inline-flex items-center gap-1.5"><span className={cn('w-2 h-2 rounded-full', data.shift.working ? 'bg-emerald-500 animate-pulse' : 'bg-muted-foreground/50')} />{data.shift.working ? tx('Live · shift running') : tx('Live · outside shift hours')}</span>}
        title={tx('Shop floor')}
        subtitle={tx('Every bay and station now: the unit and step in work, who is on it, the crew on shift and today\'s tasks')}
        actions={
          <div className="w-72">
            <div className="flex items-center justify-between text-[11px] text-muted-foreground mb-1">
              <span>{tx('Shift')} {clock(data.shift.start, tz)}</span>
              <span>{fmtDate(data.generatedAt)}</span>
              <span>{clock(data.shift.end, tz)}</span>
            </div>
            <div className="relative h-2 rounded-full bg-muted overflow-hidden">
              <div className="absolute inset-y-0 start-0 bg-gradient-to-r from-brand-700 to-brand-400" style={{ width: `${data.shift.elapsedPct}%` }} />
            </div>
          </div>
        }
      />

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <Kpi label={tx('Units in work')} value={fmtNum(k.unitsInWork)} icon={Factory} href="/wip" hint={tx('{{n}} steps running · {{p}} paused', { n: k.running, p: k.paused })} />
        <Kpi label={tx('Done today')} value={fmtNum(k.doneToday)} icon={CheckCircle2} tone="good" hint={tx('{{e}} std h earned of {{p}} h planned', { e: fmtNum(k.earnedH, 1), p: fmtNum(k.plannedTodayH, 1) })} />
        <Kpi label={tx('Crew on shift')} value={fmtNum(k.onShift)} icon={Users} hint={tx('{{w}} working · {{i}} without a task', { w: k.working, i: k.idle })} />
        <Kpi label={tx('Waiting')} value={fmtNum(k.waiting)} icon={Timer} tone={k.waiting ? 'warn' : 'good'} hint={tx('People booked on waiting time now')} />
        <Kpi label={tx('Andon and downtime')} value={fmtNum(k.openAndon + k.stationsDown)} icon={Siren} tone={k.openAndon + k.stationsDown ? 'bad' : 'good'} hint={tx('{{a}} andon calls · {{d}} stations down', { a: k.openAndon, d: k.stationsDown })} />
        <Kpi label={tx('Late orders')} value={fmtNum(k.lateOrders)} icon={AlarmClock} tone={k.lateOrders ? 'bad' : 'good'} href="/schedule" hint={tx('From the production schedule')} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onValueChange={(v) => router.replace(`/shop-floor?tab=${v}`)}>
          <TabsList>
            <TabsTrigger value="floor"><MapPin className="w-4 h-4 me-1.5" />{tx('Floor')}</TabsTrigger>
            <TabsTrigger value="crew"><Users className="w-4 h-4 me-1.5" />{tx('Crew')} <span className="ms-1.5 text-[10px] text-muted-foreground">{k.onShift}</span></TabsTrigger>
            <TabsTrigger value="tasks"><ListChecks className="w-4 h-4 me-1.5" />{tx('Today\'s tasks')} <span className="ms-1.5 text-[10px] text-muted-foreground">{data.tasks.length}</span></TabsTrigger>
          </TabsList>
        </Tabs>
        {tab === 'floor' && (
          <div className="flex flex-wrap gap-1.5">
            <button onClick={() => setArea('')} className={cn('h-8 px-3 rounded-full border text-xs', !area ? 'bg-brand-600 text-white border-brand-600' : 'hover:bg-muted')}>{tx('All areas')}</button>
            {data.areas.map((a) => (
              <button key={a.code} onClick={() => setArea(a.code)} className={cn('h-8 px-3 rounded-full border text-xs inline-flex items-center gap-1.5', area === a.code ? 'bg-brand-600 text-white border-brand-600' : 'hover:bg-muted')}>
                {a.code}{a.attention > 0 && <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />}
              </button>
            ))}
          </div>
        )}
      </div>

      {tab === 'floor' && (
        <div className="grid grid-cols-1 2xl:grid-cols-4 gap-4">
          <div className="2xl:col-span-3 space-y-4">
            {areas.map((a) => (
              <section key={a.code} className="rounded-xl border bg-card/60">
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b">
                  <div className="flex items-center gap-2"><MapPin className="w-4 h-4 text-brand-500" /><span className="font-semibold">{pick(a)}</span><Mono className="text-xs text-muted-foreground">{a.code}</Mono></div>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" />{tx('{{n}} running', { n: a.running })}</span>
                    <span>{tx('{{n}} units', { n: a.units })}</span>
                    {a.attention > 0 && <span className="inline-flex items-center gap-1 text-rose-500"><AlertOctagon className="w-3.5 h-3.5" />{tx('{{n}} need attention', { n: a.attention })}</span>}
                  </div>
                </div>
                <div className="grid gap-3 p-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {a.stations.map((s) => <StationTile key={s.id} s={s} tz={tz} canAnswer={!!data.canAnswerAndon} />)}
                </div>
              </section>
            ))}
          </div>
          <div className="space-y-4">
            <Section title={tx('Crew now')} icon={Users} actions={<Link href="/shop-floor?tab=crew" className="text-xs text-brand-500 hover:underline">{tx('All')}</Link>} bodyClassName="p-0">
              <ul className="divide-y">
                {data.crew.filter((c) => c.onShift || c.current).slice(0, 12).map((c) => (
                  <li key={c.id} className="px-4 py-2 flex items-center gap-3">
                    <span className={cn('w-2 h-2 rounded-full shrink-0', CREW_STATE[c.state].dot)} />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">{lang === 'ar' && c.nameAr ? c.nameAr : c.name}</div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {c.current ? <><Mono className="text-[11px]">{c.current.serial}</Mono> · {c.current.opNo} · {c.current.station ?? ''}</> : tx(CREW_STATE[c.state].label)}
                      </div>
                    </div>
                    {c.current && <span className="text-[11px] text-muted-foreground tabular-nums">{mins(c.current.minutes)}</span>}
                  </li>
                ))}
                {!data.crew.some((c) => c.onShift || c.current) && <li className="px-4 py-6 text-sm text-muted-foreground text-center">{tx('Nobody has clocked in yet')}</li>}
              </ul>
            </Section>
            <Section title={tx('Orders at risk')} icon={AlarmClock} actions={<Link href="/schedule" className="text-xs text-brand-500 hover:underline">{tx('Schedule')}</Link>} bodyClassName="p-0">
              <ul className="divide-y">
                {data.orders.slice(0, 8).map((o) => (
                  <li key={o.id} className="px-4 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <Mono className="text-sm font-semibold">{o.orderNo}</Mono>
                      <StatusPill tone={o.late ? 'bad' : (o.slackDays ?? 99) < 2 ? 'warn' : 'good'} label={o.late ? tx('Late') : o.slackDays == null ? '—' : tx('{{n}} d slack', { n: fmtNum(o.slackDays, 1) })} />
                    </div>
                    <div className="flex items-center gap-2 mt-1.5"><Bar value={o.progress} tone={o.late ? 'bad' : 'progress'} className="flex-1" /><span className="text-[11px] tabular-nums text-muted-foreground">{o.progress}%</span></div>
                    <div className="text-[11px] text-muted-foreground mt-1">{tx('Due')} {o.due ? fmtDate(o.due) : '—'} · {tx('finish')} {o.finish ? fmtDate(o.finish) : '—'}</div>
                  </li>
                ))}
              </ul>
            </Section>
          </div>
        </div>
      )}

      {tab === 'crew' && (
        <Section title={tx('Crew and what each person is doing')} subtitle={tx('Clock-in from time attendance; work from the operations people start at the stations')} icon={UserCheck} bodyClassName="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-[11px] uppercase tracking-wider text-muted-foreground">
                  <th className="px-4 py-2 text-start">{tx('Person')}</th>
                  <th className="px-4 py-2 text-start">{tx('Team')}</th>
                  <th className="px-4 py-2 text-start">{tx('Now')}</th>
                  <th className="px-4 py-2 text-start">{tx('Clock-in')}</th>
                  <th className="px-4 py-2 text-start w-56">{tx('Hours today')}</th>
                  <th className="px-4 py-2 text-end">{tx('Tasks given')}</th>
                  {data.canAssign && <th className="px-4 py-2" />}
                  <th className="px-4 py-2 text-start">{tx('Skills')}</th>
                </tr>
              </thead>
              <tbody>
                {data.crew.map((c) => {
                  const total = c.hours.direct + c.hours.rework + c.hours.waiting;
                  return (
                    <tr key={c.id} className={cn('border-b last:border-0', !c.onShift && !c.current && 'opacity-60')}>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-full bg-brand-500/15 text-brand-500 text-xs font-bold flex items-center justify-center">{c.name.split(' ').map((x) => x[0]).slice(0, 2).join('')}</div>
                          <div><div className="font-medium">{lang === 'ar' && c.nameAr ? c.nameAr : c.name}</div><div className="text-[11px] text-muted-foreground"><Mono className="text-[11px]">{c.employeeNo}</Mono> · {c.jobTitle ? tx(c.jobTitle) : ''}</div></div>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-xs">{c.team ? <><div>{tx(c.team.name)}</div><Mono className="text-[11px] text-muted-foreground">{c.team.area ?? ''}</Mono></> : <span className="text-muted-foreground">—</span>}</td>
                      <td className="px-4 py-2.5">
                        <StatusPill tone={CREW_STATE[c.state].tone} label={tx(CREW_STATE[c.state].label)} />
                        {c.current && <div className="text-[11px] text-muted-foreground mt-1"><Mono className="text-[11px]">{c.current.serial}</Mono> · {c.current.opNo} {pick(c.current)} · {c.current.station ?? ''} · {mins(c.current.minutes)}{c.current.reason ? ` · ${lang === 'ar' && c.current.reasonAr ? c.current.reasonAr : c.current.reason}` : ''}</div>}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums">{clock(c.clockIn, tz)}{c.clockOut && <span className="text-muted-foreground"> – {clock(c.clockOut, tz)}</span>}</td>
                      <td className="px-4 py-2.5">
                        <div className="flex h-2 rounded-full overflow-hidden bg-muted">
                          {total > 0 && <>
                            <div className="bg-emerald-500" style={{ width: `${(c.hours.direct / Math.max(total, 8)) * 100}%` }} />
                            <div className="bg-amber-500" style={{ width: `${(c.hours.rework / Math.max(total, 8)) * 100}%` }} />
                            <div className="bg-rose-500" style={{ width: `${(c.hours.waiting / Math.max(total, 8)) * 100}%` }} />
                          </>}
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-1 tabular-nums">{tx('direct')} {c.hours.direct} · {tx('rework')} {c.hours.rework} · {tx('waiting')} {c.hours.waiting} h</div>
                      </td>
                      <td className="px-4 py-2.5 text-end tabular-nums" title={tx('{{n}} open steps given in all', { n: c.openTasks ?? c.assigned })}>{c.assigned}{c.openTasks != null && c.openTasks !== c.assigned && <span className="text-muted-foreground text-xs"> / {c.openTasks}</span>}</td>
                      {data.canAssign && (
                        <td className="px-4 py-2.5 text-end">
                          {!!c.openTasks && !c.current && (
                            <button type="button" onClick={() => setAbsent(c.id)} className="inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] hover:bg-muted whitespace-nowrap"><UserMinus className="w-3.5 h-3.5" />{tx('Absent? Cover the steps')}</button>
                          )}
                        </td>
                      )}
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap gap-1 max-w-xs">
                          {c.skills.slice(0, 4).map((s) => {
                            const expiring = s.validUntil && new Date(s.validUntil).getTime() < Date.now() + 30 * 86_400_000;
                            return <span key={s.code} title={s.validUntil ? `${tx('Valid until')} ${fmtDate(s.validUntil)}` : undefined} className={cn('rounded border px-1.5 py-0.5 text-[10px] font-mono', expiring ? 'border-amber-500/50 text-amber-500' : 'text-muted-foreground')}>{s.code} L{s.level}</span>;
                          })}
                          {c.skills.length > 4 && <span className="text-[10px] text-muted-foreground">+{c.skills.length - 4}</span>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      {tab === 'tasks' && data.dayPlan && <DayPlanBar plan={data.dayPlan} canApprove={!!data.canApprovePlan} today={planToday} />}
      {tab === 'tasks' && data.canAssign && <BulkAssignBar tasks={data.tasks} crew={crewByShift} teams={data.teams ?? []} />}
      {tab === 'tasks' && (
        <Section
          title={planToday ? tx('Today\'s dispatch list') : tx('Dispatch list for {{d}}', { d: fmtDate(data.dayPlan!.date) })}
          subtitle={tx('From the production schedule: each step planned for the day, where and when, and the person or team it is given to. Only qualified people can be given a step.')}
          icon={ListChecks} bodyClassName="p-0">
          {!data.tasks.length ? <Empty>{tx('No work planned today')}</Empty> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-[11px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-4 py-2 text-start">{tx('Time')}</th>
                    <th className="px-4 py-2 text-start">{tx('Station')}</th>
                    <th className="px-4 py-2 text-start">{tx('Unit')}</th>
                    <th className="px-4 py-2 text-start">{tx('Step')}</th>
                    <th className="px-4 py-2 text-end">{tx('Std min')}</th>
                    <th className="px-4 py-2 text-start">{tx('Status')}</th>
                    <th className="px-4 py-2 text-start w-72">{tx('Given to')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.tasks.map((t) => (
                    <tr key={t.taskId} className="border-b last:border-0">
                      <td className="px-4 py-2 tabular-nums whitespace-nowrap">{when(t.start, tz, lang)} <span className="text-muted-foreground">→</span> {when(t.end, tz, lang)}</td>
                      <td className="px-4 py-2"><span className="inline-flex items-center gap-1"><Mono>{t.station}</Mono>{t.frozen && <span title={tx('Held here by the approved day plan')}><Lock className="w-3 h-3 text-emerald-600" /></span>}</span></td>
                      <td className="px-4 py-2">{t.unitId ? <Link href={`/station/traveler/${t.unitId}`} className="hover:underline"><Mono className="font-semibold">{t.serial}</Mono></Link> : <Mono className="text-muted-foreground">{t.serial}</Mono>}<div className="text-[11px] text-muted-foreground">{t.orderNo}</div></td>
                      <td className="px-4 py-2"><div className="flex items-center gap-2"><span className="w-1.5 h-6 rounded-full" style={{ background: t.color }} /><div><Mono className="text-xs text-muted-foreground">{t.opNo}</Mono> {pick(t)}</div></div></td>
                      <td className="px-4 py-2 text-end tabular-nums">{fmtNum(t.minutes)}</td>
                      <td className="px-4 py-2"><StatusPill tone={t.status === 'running' ? 'progress' : t.status === 'paused' ? 'warn' : t.status === 'blocked' ? 'bad' : t.status === 'forecast' ? 'muted' : 'info'} label={tx(t.status === 'forecast' ? 'Not released' : t.status === 'planned' ? 'Planned' : t.status === 'running' ? 'Running' : t.status === 'paused' ? 'Paused' : 'Blocked')} /></td>
                      <td className="px-4 py-2">
                        {t.workers?.length ? (
                          <span className="inline-flex items-center gap-1.5 text-sm"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />{(lang === 'ar' && t.workersAr?.length ? t.workersAr : t.workers).join(lang === 'ar' ? '، ' : ', ')}</span>
                        ) : t.operationId && data.canAssign && t.status !== 'forecast' ? (
                          <button type="button" onClick={() => setGiving(t.operationId)} className={cn('h-8 min-w-[10rem] rounded-md border px-2.5 text-start text-sm hover:bg-muted inline-flex items-center gap-1.5', !t.assignee && !t.team && 'text-muted-foreground border-dashed')}>
                            {t.assignee ? (lang === 'ar' && t.assignee.nameAr ? t.assignee.nameAr : t.assignee.name) : t.team ? <><Users className="w-3.5 h-3.5" />{tx(t.team.name)}</> : tx('Give to…')}
                          </button>
                        ) : t.assignee ? <span>{lang === 'ar' && t.assignee.nameAr ? t.assignee.nameAr : t.assignee.name}</span>
                          : t.team ? <span className="inline-flex items-center gap-1"><Users className="w-3.5 h-3.5" />{tx(t.team.name)}</span> : <span className="text-muted-foreground">—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      )}
      <AssignDialog operationId={giving} open={!!giving} onOpenChange={(o) => !o && setGiving(null)} />
      <AbsenceDialog employeeId={absent} open={!!absent} onOpenChange={(o) => !o && setAbsent(null)} />
    </Page>
  );
}

function StationTile({ s, tz, canAnswer }: { s: StationRow; tz: string; canAnswer: boolean }) {
  const { tx, pick, lang } = useTx();
  const answer = useAction((v: { id: string; action: 'acknowledge' | 'resolve' }) => api.post(`/production/andon/${v.id}/${v.action}`), { success: tx('Andon call updated') });
  const st = STATE[s.state];
  const Icon = st.icon;
  return (
    <div className={cn('rounded-xl border-2 bg-card p-3 flex flex-col gap-2 min-h-[150px]', st.ring)}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Mono className="font-bold text-sm">{s.code}</Mono>
          <div className="text-[11px] text-muted-foreground truncate">{pick(s)}{s.capacity > 1 ? ` · ${tx('crew of {{n}}', { n: s.capacity })}` : ''}</div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium whitespace-nowrap"><span className={cn('w-1.5 h-1.5 rounded-full', st.dot)} />{tx(st.label)}</span>
      </div>

      {s.andon && (
        <div className="rounded-md bg-rose-500/10 border border-rose-500/30 px-2 py-1 text-[11px] text-rose-500">
          <div className="flex items-center gap-1.5"><Siren className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{lang === 'ar' && s.andon.reasonAr ? s.andon.reasonAr : s.andon.reason} · {mins(s.andon.minutes)}</span></div>
          <div className="text-muted-foreground truncate">
            {s.andon.raisedBy ? pick(s.andon.raisedBy) : ''}{s.andon.serial ? ` · ${s.andon.serial}` : ''}
          </div>
          {s.andon.status === 'ACKNOWLEDGED' && <div className="text-amber-600 truncate">{tx('answered by {{name}}', { name: s.andon.answeredBy ? pick(s.andon.answeredBy) : '' })}</div>}
          {canAnswer && (
            <div className="mt-1 flex gap-1.5">
              {s.andon.status === 'OPEN' && <button type="button" disabled={answer.isPending} onClick={() => answer.mutate({ id: s.andon!.id, action: 'acknowledge' })} className="rounded border border-rose-500/40 px-2 py-0.5 font-medium text-rose-600 hover:bg-rose-500/10 disabled:opacity-50">{tx('I am coming')}</button>}
              <button type="button" disabled={answer.isPending} onClick={() => answer.mutate({ id: s.andon!.id, action: 'resolve' })} className="rounded border px-2 py-0.5 font-medium text-foreground/80 hover:bg-muted disabled:opacity-50">{tx('Solved')}</button>
            </div>
          )}
        </div>
      )}
      {s.downtime && (
        <div className="rounded-md bg-rose-500/10 border border-rose-500/30 px-2 py-1 text-[11px] text-rose-500 flex items-center gap-1.5"><Wrench className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{tx('Down')} · {(lang === 'ar' && s.downtime.reasonAr ? s.downtime.reasonAr : s.downtime.reason) ?? ''} · {mins(s.downtime.minutes)}</span></div>
      )}

      {s.current.length ? s.current.map((c) => {
        const over = (c.pct ?? 0) > 100;
        return (
          <Link key={c.operationId} href={`/station/traveler/${c.panelId}`} className="block rounded-lg bg-muted/40 hover:bg-muted/70 px-2.5 py-2 transition">
            <div className="flex items-center justify-between gap-2"><Mono className="text-sm font-semibold">{c.serial}</Mono><span className="text-[10px] text-muted-foreground">{c.tag ?? c.orderNo}</span></div>
            <div className="text-xs mt-0.5 flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full" style={{ background: c.stage.color ?? '#1f8a5c' }} /><Mono className="text-[11px] text-muted-foreground">{c.clientStep ?? c.opNo}</Mono><span className="truncate">{pick(c)}</span></div>
            <div className="mt-1.5 flex items-center gap-2">
              <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden"><div className={cn('h-full rounded-full', over ? ((c.pct ?? 0) > 130 ? 'bg-rose-500' : 'bg-amber-500') : 'bg-emerald-500')} style={{ width: `${Math.min(100, c.pct ?? 0)}%` }} /></div>
              <span className={cn('text-[10px] tabular-nums', over ? 'text-amber-500' : 'text-muted-foreground')}>{mins(c.elapsed)}{c.std ? ` / ${mins(Math.round(c.std))}` : ''}</span>
            </div>
            {!!c.people.length && <div className="mt-1 text-[11px] text-muted-foreground flex items-center gap-1"><Users className="w-3 h-3" />{(lang === 'ar' && c.peopleAr?.length ? c.peopleAr : c.people).join(lang === 'ar' ? '، ' : ', ')}</div>}
            {c.blockedReason && <div className="mt-1 text-[11px] text-rose-500">{c.blockedReason}</div>}
          </Link>
        );
      }) : s.next.length ? (
        <div className="rounded-lg border border-dashed px-2.5 py-2 text-xs">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">{tx('Next')}</div>
          <div className="flex items-center justify-between gap-2"><Mono className="font-semibold">{s.next[0].serial}</Mono><span className="text-[11px] text-muted-foreground tabular-nums">{fmtDate(s.next[0].start) === fmtDate(new Date().toISOString()) ? clock(s.next[0].start, tz) : fmtDate(s.next[0].start)}</span></div>
          <div className="truncate text-muted-foreground"><Mono className="text-[11px]">{s.next[0].opNo}</Mono> {pick(s.next[0])}</div>
          {s.next[0].assignee && <div className="text-[11px] text-muted-foreground mt-0.5 flex items-center gap-1"><UserCheck className="w-3 h-3" />{lang === 'ar' && s.next[0].assigneeAr ? s.next[0].assigneeAr : s.next[0].assignee}</div>}
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center text-[11px] text-muted-foreground"><Icon className="w-3.5 h-3.5 me-1" />{tx('Nothing planned')}</div>
      )}

      <div className="mt-auto flex items-center gap-2 text-[10px] text-muted-foreground">
        <Activity className="w-3 h-3" />{tx('Load today')}
        <div className="flex-1 h-1 rounded-full bg-muted overflow-hidden"><div className={cn('h-full', s.loadToday > 90 ? 'bg-rose-500' : s.loadToday > 70 ? 'bg-amber-500' : 'bg-brand-500')} style={{ width: `${s.loadToday}%` }} /></div>
        <span className="tabular-nums">{s.loadToday}%</span>
        <Clock className="w-3 h-3 ms-1" />
      </div>
    </div>
  );
}

export default function ShopFloorPage() {
  return <Suspense fallback={<Page><Loading /></Page>}><ShopFloor /></Suspense>;
}
