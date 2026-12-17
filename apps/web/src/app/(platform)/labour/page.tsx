'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Clock, Factory, Gauge, Hourglass, RotateCcw, Timer, Users } from 'lucide-react';

import { api } from '@/services/api.client';
import { cn } from '@/lib/utils';
import { fmtNum, rowsOf, useTx } from '@/lib/swg';
import { Chart } from '@/components/swg/chart';
import { DataTable, Empty, Loading, Mono, Page, PageHeader, Section, StatusPill } from '@/components/swg/ui';
import { BAD, GOOD, INFO, Stagger, TrendCard, WARN } from '@/components/swg/dash';

type Any = Record<string, any>;
interface Labour {
  people: Array<{ employeeNo: string; name: string; nameAr: string | null; directH: number; reworkH: number; waitingH: number; indirectH: number; earnedH: number; steps: number; efficiency: number | null }>;
  waitingByReason: Array<{ reason: string; reasonAr: string | null; hours: number }>;
}
interface Cap { area: string; name: string; nameAr: string | null; hours: number; heads: number; weeklyCapacityH: number; weeksOfWork: number | null }
interface Trends {
  timeZone: string;
  series: Array<{ date: string; directH: number; reworkH: number; waitingH: number; earnedH: number; efficiency: number | null; steps: number }>;
  period: { directH: number; reworkH: number; waitingH: number; earnedH: number; directPrev: number; reworkPrev: number; waitingPrev: number; earnedPrev: number; efficiency: number | null; efficiencyPrev: number | null; reworkPct: number | null };
}
type SegType = 'DIRECT' | 'REWORK' | 'WAITING' | 'INDIRECT';
interface Seg {
  id: string; type: SegType; start: string; end: string; open: boolean; minutes: number; reason: string | null; reasonAr: string | null;
  operationId: string; unitId: string; serial: string; opNo: number; name: string; nameAr: string | null; clientStep: string | null; station: string | null;
}
interface TPerson {
  id: string; employeeNo: string; name: string; nameAr: string | null; jobTitle: string | null; team: string | null; clockIn: string | null; clockOut: string | null;
  direct: number; rework: number; waiting: number; indirect: number; utilisation: number | null; steps: number; segments: Seg[];
}
interface Timeline {
  date: string; fallback: boolean; timeZone: string; today: boolean; now: string; workingDay: boolean;
  shift: { start: string; end: string }; range: { from: string; to: string };
  totals: { people: number; clockedIn: number; direct: number; rework: number; waiting: number; indirect: number };
  people: TPerson[];
}

const RANGES = [7, 30, 90] as const;
const SEG_COLOR: Record<SegType, string> = { DIRECT: GOOD, REWORK: WARN, WAITING: BAD, INDIRECT: '#64748b' };
const SEG_LABEL: Record<SegType, string> = { DIRECT: 'Direct', REWORK: 'Rework', WAITING: 'Waiting', INDIRECT: 'Indirect' };
const delta = (a: number, b: number) => (b ? Math.round(((a - b) / b) * 1000) / 10 : null);
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export default function LabourPage() {
  const { tx, pick, lang } = useTx();
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const from = new Date(Date.now() - days * 86_400_000).toISOString();
  const labour = useQuery({ queryKey: ['labour', days], queryFn: () => api.get<Labour>('/cockpit/labour', { params: { from } }) });
  const trends = useQuery({ queryKey: ['dash-trends', Math.min(days, 60)], queryFn: () => api.get<Trends>('/dashboard/trends', { params: { days: Math.min(days, 60) } }) });
  const cap = useQuery({ queryKey: ['capacity'], queryFn: () => api.get<Cap[]>('/cockpit/capacity') });
  const skills = useQuery({ queryKey: ['emp-skills'], queryFn: () => api.get('/data/employee-skills', { params: { pageSize: 500 } }).then((d) => rowsOf<Any>(d)) });

  if (labour.isLoading || cap.isLoading) return <Page><Loading /></Page>;
  const L = labour.data!;
  const T = trends.data;
  const P = T?.period;
  const byEmp = new Map<string, Any[]>();
  (skills.data ?? []).forEach((s) => {
    const k = s.employee?.employeeNo ?? s.employee?.name ?? '?';
    byEmp.set(k, [...(byEmp.get(k) ?? []), s]);
  });
  const skillsOf = (p: Labour['people'][number]) => byEmp.get(p.employeeNo) ?? byEmp.get(p.name) ?? [];
  const dayLabel = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(lang === 'ar' ? 'ar-u-nu-latn-ca-gregory' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

  return (
    <Page className="max-w-none">
      <PageHeader
        icon={Users}
        title={tx('Labour tracking')}
        subtitle={tx('Who worked on what and when, hours against standard time, waiting and rework, and the load ahead of each bay')}
        actions={
          <div className="flex rounded-lg border p-0.5 text-sm">
            {RANGES.map((d) => (
              <button key={d} onClick={() => setDays(d)} className={cn('px-3 py-1 rounded-md', days === d ? 'bg-brand-600 text-white' : 'text-muted-foreground')}>{d} {tx('days')}</button>
            ))}
          </div>
        }
      />

      <Stagger className="grid gap-3 grid-cols-2 lg:grid-cols-5">
        <TrendCard label={tx('Direct hours')} value={fmtNum(P?.directH ?? 0, 1)} unit={tx('h')} delta={P ? delta(P.directH, P.directPrev) : null} spark={T?.series.map((s) => s.directH)} icon={Clock} color={GOOD} />
        <TrendCard label={tx('Standard hours earned')} value={fmtNum(P?.earnedH ?? 0, 1)} unit={tx('h')} delta={P ? delta(P.earnedH, P.earnedPrev) : null} spark={T?.series.map((s) => s.earnedH)} icon={Timer} color={INFO} />
        <TrendCard
          label={tx('Labour efficiency')} value={P?.efficiency == null ? '—' : fmtNum(P.efficiency, 1)} unit="%" target={95} current={P?.efficiency ?? null}
          delta={P?.efficiency != null && P.efficiencyPrev != null ? Math.round((P.efficiency - P.efficiencyPrev) * 10) / 10 : null}
          spark={T?.series.map((s) => s.efficiency)} icon={Gauge}
        />
        <TrendCard label={tx('Waiting hours')} value={fmtNum(P?.waitingH ?? 0, 1)} unit={tx('h')} delta={P ? delta(P.waitingH, P.waitingPrev) : null} upIsGood={false} spark={T?.series.map((s) => s.waitingH)} icon={Hourglass} color={WARN} />
        <TrendCard
          label={tx('Rework hours')} value={fmtNum(P?.reworkH ?? 0, 1)} unit={tx('h')} upIsGood={false} spark={T?.series.map((s) => s.reworkH)} icon={RotateCcw} color={BAD}
          hint={P?.reworkPct != null ? `${fmtNum(P.reworkPct, 1)}% ${tx('of hours worked')}` : undefined}
        />
      </Stagger>

      <DayTimeline />

      <Section title={tx('Hours per day')} subtitle={tx('Direct, rework and waiting hours booked, standard hours earned and efficiency')} icon={Clock}>
        {!T ? <Loading /> : (
          <Chart height={300} option={{
            tooltip: { trigger: 'axis' },
            legend: { top: 0 },
            grid: { left: 8, right: 8, top: 36, bottom: 8, containLabel: true },
            xAxis: { type: 'category', data: T.series.map((s) => dayLabel(s.date)) },
            yAxis: [{ type: 'value', name: tx('h') }, { type: 'value', name: '%', splitLine: { show: false }, max: (v: { max: number }) => Math.max(120, Math.ceil(v.max / 10) * 10) }],
            series: [
              { name: tx('Direct'), type: 'bar', stack: 'h', data: T.series.map((s) => s.directH), itemStyle: { color: GOOD }, barMaxWidth: 26 },
              { name: tx('Rework'), type: 'bar', stack: 'h', data: T.series.map((s) => s.reworkH), itemStyle: { color: WARN } },
              { name: tx('Waiting'), type: 'bar', stack: 'h', data: T.series.map((s) => s.waitingH), itemStyle: { color: BAD, borderRadius: [3, 3, 0, 0] } },
              { name: tx('Standard hours earned'), type: 'line', data: T.series.map((s) => s.earnedH), itemStyle: { color: INFO }, symbolSize: 5 },
              { name: tx('Efficiency'), type: 'line', yAxisIndex: 1, data: T.series.map((s) => s.efficiency), itemStyle: { color: '#8b5cf6' }, lineStyle: { type: 'dashed' }, symbolSize: 4, connectNulls: true, markLine: { silent: true, symbol: 'none', data: [{ yAxis: 95 }], lineStyle: { color: '#8b5cf6', opacity: 0.45 }, label: { position: 'insideEndTop', formatter: '95%', color: '#8b5cf6', textBorderWidth: 0 } } },
            ],
          }} />
        )}
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={tx('Waiting time by reason')} subtitle={tx('What people waited for, from the waiting time booked at the stations')} icon={Hourglass}>
          {!L.waitingByReason.some((w) => w.hours > 0) ? <Empty icon={Hourglass}>{tx('No waiting time booked in this period')}</Empty> : (
            <Chart height={Math.max(180, L.waitingByReason.length * 42)} option={{
              tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
              grid: { left: 8, right: 48, top: 8, bottom: 8, containLabel: true },
              xAxis: { type: 'value', name: tx('h') },
              yAxis: { type: 'category', inverse: true, data: L.waitingByReason.map((w) => (lang === 'ar' && w.reasonAr ? w.reasonAr : tx(w.reason))), axisLabel: { width: 190, overflow: 'truncate' } },
              series: [{ type: 'bar', data: L.waitingByReason.map((w) => w.hours), itemStyle: { color: WARN, borderRadius: [0, 4, 4, 0] }, barMaxWidth: 22, label: { show: true, position: 'right', formatter: `{c} ${tx('h')}`, color: '#94a3b8', textBorderWidth: 0, fontSize: 11 } }],
            }} />
          )}
        </Section>
        <Section title={tx('Load ahead by bay')} subtitle={tx('Standard hours of open operations against weekly capacity of the people qualified there')} icon={Factory}>
          <Chart height={Math.max(220, cap.data!.length * 56)} option={{
            tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
            legend: { top: 0 },
            grid: { left: 8, right: 24, top: 32, bottom: 8, containLabel: true },
            xAxis: { type: 'value', name: tx('h') },
            yAxis: { type: 'category', inverse: true, data: cap.data!.map((c) => pick(c)), axisLabel: { width: 230, overflow: 'truncate' } },
            series: [
              { name: tx('Open work (h)'), type: 'bar', data: cap.data!.map((c) => c.hours), itemStyle: { color: WARN, borderRadius: [0, 4, 4, 0] }, barMaxWidth: 16 },
              { name: tx('Weekly capacity (h)'), type: 'bar', data: cap.data!.map((c) => c.weeklyCapacityH), itemStyle: { color: GOOD, borderRadius: [0, 4, 4, 0] }, barMaxWidth: 16 },
            ],
          }} />
        </Section>
      </div>

      <Section title={tx('People')} subtitle={tx('Hours booked in the period, standard hours earned and efficiency per person')} icon={Users}>
        <DataTable rows={L.people} columns={[
          { key: 'name', header: tx('Name'), cell: (p) => <div><div className="font-medium">{lang === 'ar' && p.nameAr ? p.nameAr : p.name}</div><Mono className="text-[11px] text-muted-foreground">{p.employeeNo}</Mono></div> },
          { key: 'directH', header: tx('Direct h'), align: 'end', cell: (p) => fmtNum(p.directH, 1) },
          { key: 'reworkH', header: tx('Rework h'), align: 'end', cell: (p) => (p.reworkH ? <span className="text-amber-600">{fmtNum(p.reworkH, 1)}</span> : '0') },
          { key: 'waitingH', header: tx('Waiting h'), align: 'end', cell: (p) => (p.waitingH ? <span className="text-rose-600">{fmtNum(p.waitingH, 1)}</span> : '0') },
          { key: 'earnedH', header: tx('Earned h'), align: 'end', cell: (p) => fmtNum(p.earnedH, 1) },
          { key: 'steps', header: tx('Steps done'), align: 'end' },
          {
            key: 'efficiency', header: tx('Efficiency'), cell: (p) => p.efficiency == null ? '—' : (
              <div className="flex items-center gap-2 min-w-[120px]">
                <div className="h-1.5 flex-1 rounded-full bg-muted overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.min(100, p.efficiency / 1.3)}%`, background: p.efficiency >= 95 ? GOOD : p.efficiency >= 80 ? WARN : BAD }} /></div>
                <span className="tabular-nums text-xs w-10 text-end">{Math.round(p.efficiency)}%</span>
              </div>
            ),
          },
          { key: 'skills', header: tx('Qualified for'), cell: (p) => <div className="flex flex-wrap gap-1">{skillsOf(p).map((s) => <span key={s.id} className="rounded bg-muted px-1.5 py-0.5 text-[11px]">{s.skill ? pick(s.skill) || s.skill.code : '?'} · L{s.level}</span>)}</div> },
        ]} />
      </Section>

      <Section title={tx('Bays')} icon={Factory}>
        <DataTable rows={cap.data} columns={[
          { key: 'area', header: tx('Bay'), cell: (c) => <span><Mono>{c.area}</Mono> {pick(c)}</span> },
          { key: 'hours', header: tx('Open work h'), align: 'end', cell: (c) => fmtNum(c.hours, 1) },
          { key: 'heads', header: tx('Qualified people'), align: 'end' },
          { key: 'weeklyCapacityH', header: tx('Capacity h/week'), align: 'end', cell: (c) => fmtNum(c.weeklyCapacityH, 1) },
          { key: 'weeksOfWork', header: tx('Weeks of work'), align: 'end', cell: (c) => (c.weeksOfWork == null ? <StatusPill tone="warn" label={tx('No qualified people')} /> : fmtNum(c.weeksOfWork, 1)) },
        ]} />
      </Section>
    </Page>
  );
}

/** One day per person: each booking on a time axis against the clock-in, with the step it was for. */
function DayTimeline() {
  const { tx, lang, isRtl } = useTx();
  const [date, setDate] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['labour-timeline', date],
    queryFn: () => api.get<Timeline>('/shop-floor/timeline', { params: date ? { date } : {} }),
    refetchInterval: 60_000,
  });
  const d = q.data;
  const tz = d?.timeZone ?? 'Asia/Riyadh';
  const hm = (t: number | string) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz });
  const from = d ? +new Date(d.range.from) : 0;
  const to = d ? +new Date(d.range.to) : 1;
  const pct = (t: number) => `${(Math.max(0, Math.min(1, (t - from) / (to - from))) * 100).toFixed(3)}%`;
  const width = (a: number, b: number) => `max(3px, ${(Math.max(0, (Math.min(b, to) - Math.max(a, from)) / (to - from)) * 100).toFixed(3)}%)`;
  const hours: number[] = [];
  if (d) for (let t = from; t <= to; t += 3_600_000) hours.push(t);
  const now = d ? +new Date(d.now) : 0;
  const showNow = !!d?.today && now > from && now < to;
  const dateText = d ? new Date(`${d.date}T12:00:00Z`).toLocaleDateString(lang === 'ar' ? 'ar-u-nu-latn-ca-gregory' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
  const Prev = isRtl ? ChevronRight : ChevronLeft;
  const Next = isRtl ? ChevronLeft : ChevronRight;

  return (
    <Section
      title={tx('Day timeline')}
      subtitle={tx('Each person’s bookings on the day: direct work, rework, waiting and indirect time, with the unit and step, against their clock-in')}
      icon={Clock}
      actions={
        <div className="flex items-center gap-1.5">
          <button aria-label={tx('Previous day')} onClick={() => d && setDate(addDays(d.date, -1))} className="h-8 w-8 rounded-lg border flex items-center justify-center hover:bg-muted"><Prev className="w-4 h-4" /></button>
          <div className="min-w-[190px] text-center text-sm font-medium">{dateText}</div>
          <button aria-label={tx('Next day')} disabled={!d || d.today} onClick={() => d && setDate(addDays(d.date, 1))} className="h-8 w-8 rounded-lg border flex items-center justify-center hover:bg-muted disabled:opacity-40"><Next className="w-4 h-4" /></button>
          <button onClick={() => setDate(null)} className={cn('h-8 px-3 rounded-lg border text-sm hover:bg-muted', d?.today && 'bg-brand-600 text-white border-brand-600 hover:bg-brand-600')}>{tx('Today')}</button>
        </div>
      }
    >
      {!d ? <Loading /> : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            {(Object.keys(SEG_COLOR) as SegType[]).map((k) => (
              <span key={k} className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm" style={{ background: SEG_COLOR[k] }} />{tx(SEG_LABEL[k])}</span>
            ))}
            <span className="inline-flex items-center gap-1.5"><span className="w-5 h-3 rounded-sm border border-dashed border-brand-500/60 bg-brand-500/10" />{tx('Clocked in')}</span>
            {showNow && <span className="inline-flex items-center gap-1.5"><span className="w-0.5 h-3 bg-rose-500" />{tx('Now')} {hm(now)}</span>}
            <span className="ms-auto text-muted-foreground">
              {tx('{{p}} people · {{c}} clocked in · {{h}} h direct', { p: d.totals.people, c: d.totals.clockedIn, h: fmtNum(d.totals.direct, 1) })}
              {d.totals.waiting ? ` · ${tx('{{h}} h waiting', { h: fmtNum(d.totals.waiting, 1) })}` : ''}
            </span>
          </div>
          {d.fallback && <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">{tx('Nothing booked yet today; showing the last day with bookings.')}</div>}
          {!d.people.length ? <Empty icon={Clock}>{d.workingDay ? tx('No labour booked on this day') : tx('Not a working day')}</Empty> : (
            <div className="overflow-x-auto">
              <div className="min-w-[860px]">
                {/* hour scale */}
                <div className="grid grid-cols-[200px_minmax(0,1fr)_92px] gap-3 items-end h-6">
                  <div />
                  <div className="relative h-full">
                    {hours.map((t) => (
                      <span key={t} className="absolute bottom-0 text-[10px] text-muted-foreground tabular-nums" style={{ insetInlineStart: pct(t), transform: `translateX(${isRtl ? '50%' : '-50%'})` }}>{hm(t)}</span>
                    ))}
                  </div>
                  <div className="text-[10px] text-muted-foreground text-end">{tx('Direct h')} · {tx('Use')}</div>
                </div>
                <div className="divide-y divide-border/60">
                  {d.people.map((p) => {
                    const inAt = p.clockIn ? +new Date(p.clockIn) : null;
                    const outAt = p.clockOut ? +new Date(p.clockOut) : d.today ? now : to;
                    return (
                      <div key={p.id} className="grid grid-cols-[200px_minmax(0,1fr)_92px] gap-3 items-center py-1.5">
                        <div className="min-w-0">
                          <div className="text-sm font-medium truncate">{lang === 'ar' && p.nameAr ? p.nameAr : p.name}</div>
                          <div className="text-[11px] text-muted-foreground truncate"><Mono className="text-[11px]">{p.employeeNo}</Mono>{p.jobTitle ? ` · ${tx(p.jobTitle)}` : ''}</div>
                        </div>
                        <div className="relative h-9 rounded-md bg-muted/40">
                          {hours.map((t) => <span key={t} className="absolute inset-y-0 w-px bg-border/70" style={{ insetInlineStart: pct(t) }} />)}
                          {inAt != null && (
                            <span
                              className="absolute inset-y-0.5 rounded border border-dashed border-brand-500/50 bg-brand-500/10"
                              style={{ insetInlineStart: pct(inAt), width: width(inAt, outAt) }}
                              title={`${tx('Clocked in')} ${hm(inAt)}${p.clockOut ? ` → ${hm(outAt)}` : ''}`}
                            />
                          )}
                          {p.segments.map((g) => {
                            const a = +new Date(g.start);
                            const b = +new Date(g.end);
                            const wide = (b - a) / (to - from) > 0.07;
                            const label = `${g.serial} · ${g.clientStep ?? g.opNo}`;
                            const what = lang === 'ar' && g.nameAr ? g.nameAr : g.name;
                            const why = g.type === 'WAITING' ? ` · ${lang === 'ar' && g.reasonAr ? g.reasonAr : tx(g.reason ?? 'Waiting')}` : '';
                            return (
                              <Link
                                key={g.id}
                                href={`/station/traveler/${g.unitId}?op=${g.operationId}`}
                                className={cn('absolute top-1.5 bottom-1.5 rounded px-1.5 flex items-center overflow-hidden text-[10px] font-medium text-white shadow-sm hover:ring-2 hover:ring-white/60 transition', g.open && 'animate-pulse')}
                                style={{ insetInlineStart: pct(a), width: width(a, b), background: SEG_COLOR[g.type] }}
                                title={`${tx(SEG_LABEL[g.type])}${why}\n${label} ${what}\n${g.station ? `${g.station} · ` : ''}${hm(a)} → ${g.open ? tx('now') : hm(b)} · ${g.minutes} ${tx('min')}`}
                              >
                                {wide && <span className="truncate">{label}</span>}
                              </Link>
                            );
                          })}
                          {showNow && <span className="absolute -inset-y-1 w-0.5 bg-rose-500" style={{ insetInlineStart: pct(now) }} />}
                        </div>
                        <div className="text-end">
                          <div className="text-sm font-semibold tabular-nums">{fmtNum(p.direct, 1)} <span className="text-[11px] font-normal text-muted-foreground">{tx('h')}</span></div>
                          <div className={cn('text-[11px] tabular-nums', p.utilisation == null ? 'text-muted-foreground' : p.utilisation >= 85 ? 'text-emerald-600' : p.utilisation >= 60 ? 'text-amber-600' : 'text-rose-600')}>
                            {p.utilisation == null ? tx('no clock-in') : `${p.utilisation}%`}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}
