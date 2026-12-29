'use client';

/**
 * The journey of one Job: the PRIF, the work orders it made (one per item),
 * their units and the stages each goes through. For every order, the gate it
 * stands at now, who that gate waits on and since when, and the planned finish
 * beside the forecast finish of the plant forecast.
 */
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, CalendarClock, Check, CircleDot, Factory, Hourglass, Layers, Route, ShieldAlert, Users } from 'lucide-react';

import { api } from '@/services/api.client';
import { cn } from '@/lib/utils';
import { apiProblem, fmtAgo, fmtDate, sayIn, useTx } from '@/lib/swg';
import { type Gate, gatePeople, type Journey, type JourneyOrder, type JourneyStage, type PhaseState } from '@/lib/inbox';
import { Button } from '@/components/ui/button';
import { Bar, Empty, Facts, Kpi, Loading, Mono, Page, PageHeader, Section, StatusPill } from '@/components/swg/ui';

const PHASE_CLASS: Record<PhaseState, string> = {
  done: 'bg-emerald-500 text-white border-emerald-500',
  current: 'bg-brand-600 text-white border-brand-600',
  blocked: 'bg-rose-500 text-white border-rose-500',
  todo: 'bg-card text-muted-foreground border-border',
};

const STAGE_CLASS: Record<JourneyStage['state'], string> = {
  done: 'bg-emerald-500', approval: 'bg-amber-500', blocked: 'bg-rose-500', working: 'bg-brand-500', ready: 'bg-sky-400', waiting: 'bg-muted',
};

export default function JourneyPage() {
  const { tx, pick } = useTx();
  const { jobNo } = useParams<{ jobNo: string }>();
  const job = decodeURIComponent(String(jobNo ?? ''));
  const q = useQuery({ queryKey: ['journey', job], queryFn: () => api.get<Journey>(`/jobs/${encodeURIComponent(job)}`), refetchInterval: 60_000, retry: false });

  if (q.isLoading) return <Page><Loading /></Page>;
  if (q.isError || !q.data) {
    return (
      <Page>
        <PageHeader icon={Route} title={`${tx('Job')} ${job}`} actions={<Back />} />
        <Section><Empty icon={Route}>{apiProblem(q.error).message || tx('Job not found')}</Empty></Section>
      </Page>
    );
  }
  const d = q.data;
  const s = d.summary;
  const finishTone = s.late ? 'bad' : s.atRisk ? 'warn' : 'good';

  return (
    <Page>
      <PageHeader icon={Route} eyebrow={tx('Job journey')} title={<>{tx('Job')} {d.jobNo}</>}
        subtitle={[d.title, d.project && `${d.project.code} ${pick(d.project)}`, d.customer && pick(d.customer)].filter(Boolean).join(' · ')}
        actions={<Back />} />

      <div className="grid gap-3 grid-cols-2 md:grid-cols-5">
        <Kpi label={tx('Work orders')} value={s.orders} icon={Layers} />
        <Kpi label={tx('Units')} value={`${s.unitsDone}/${s.units}`} hint={tx('finished / all')} icon={Factory} />
        <Kpi label={tx('Progress')} value={s.progress} unit="%" tone="progress" />
        <Kpi label={tx('Planned finish')} value={<span className="text-base">{fmtDate(s.plannedFinish)}</span>} icon={CalendarClock} />
        <Kpi label={tx('Forecast finish')} value={<span className="text-base">{d.forecast.available ? fmtDate(s.forecastFinish) : '—'}</span>}
          hint={d.forecast.available ? `${tx('Safe date')} ${fmtDate(s.safeFinish)}` : tx('Forecast not available now')} tone={d.forecast.available ? finishTone : 'muted'} icon={Hourglass} />
      </div>

      {s.waitingOn.length > 0 && (
        <Section icon={Users} title={tx('Who the job waits on now')}>
          <div className="flex flex-wrap gap-2">
            {s.waitingOn.map((w) => <span key={w.waitsOn} className="rounded-full border px-3 py-1 text-xs">{tx(w.waitsOn)} <b>{w.count}</b></span>)}
            {s.blocked > 0 && <StatusPill tone="bad" label={tx('{{n}} order(s) stopped', { n: s.blocked })} />}
          </div>
        </Section>
      )}

      {d.prif && (
        <Section icon={CircleDot} title={`PRIF ${d.prif.prifNo}`} subtitle={d.prif.title} actions={<StatusPill status={d.prif.status} />}>
          <Facts cols={6} items={[
            [tx('Master planner'), d.prif.masterPlanner ? pick(d.prif.masterPlanner) : '—'],
            [tx('Scheduled'), fmtDate(d.prif.scheduledAt)],
            [tx('Required date'), fmtDate(d.prif.requiredDate)],
            [tx('Steel parts (EDC)'), fmtDate(d.prif.edcSteelParts)],
            [tx('Purchased material (ETA)'), fmtDate(d.prif.etaPurchased)],
            [tx('Priority'), d.prif.priority],
          ]} />
        </Section>
      )}

      {!d.orders.length ? <Section><Empty>{tx('No work order yet: the PRIF waits to be released')}</Empty></Section> : d.orders.map((o) => <OrderCard key={o.id} o={o} forecast={d.forecast.available} />)}
      {d.forecast.generatedAt && <p className="text-[11px] text-muted-foreground">{tx('Forecast of {{t}}, the same the digital twin shows', { t: fmtDate(d.forecast.generatedAt, true) })}</p>}
    </Page>
  );
}

function Back() {
  const { tx } = useTx();
  return <Button asChild variant="outline" size="sm"><Link href="/jobs"><ArrowLeft className="w-4 h-4 me-1 rtl:rotate-180" />{tx('All jobs')}</Link></Button>;
}

function OrderCard({ o, forecast }: { o: JourneyOrder; forecast: boolean }) {
  const { tx, pick } = useTx();
  return (
    <Section
      title={<span className="flex flex-wrap items-center gap-2"><Mono>{o.orderNo}</Mono><span className="font-normal text-muted-foreground">{o.tag} · {pick(o.family)} · {tx('Qty')} {o.quantity}</span></span>}
      subtitle={o.description ?? undefined}
      actions={<div className="flex gap-1.5"><StatusPill status={o.status} />{o.status === 'PLANNED' || o.status === 'RELEASE_BLOCKED' ? <StatusPill status={o.prepStatus} /> : null}{o.late && <StatusPill status="LATE" />}</div>}
    >
      <div className="space-y-4">
        <Phases phases={o.phases} />
        <GateBox gate={o.gate} />
        <div className="grid gap-3 sm:grid-cols-4 text-xs">
          <Fact label={tx('Planned start')} value={fmtDate(o.plannedStart)} />
          <Fact label={tx('Planned finish')} value={fmtDate(o.plannedEnd)} />
          <Fact label={tx('Forecast finish')} value={forecast && o.forecast ? `${fmtDate(o.forecast.finish)} (${tx('safe')} ${fmtDate(o.forecast.safe)})` : '—'} tone={o.forecast?.late ? 'bad' : o.forecast?.atRisk ? 'warn' : undefined} />
          <Fact label={tx('Progress')} value={<span className="flex items-center gap-2"><Bar value={o.progress} className="flex-1" />{o.progress}%</span>} />
        </div>

        {(o.holds.length > 0 || o.shortages.length > 0 || o.copper.length > 0 || o.fat.length > 0) && (
          <div className="flex flex-wrap gap-2 text-xs">
            {o.holds.map((h) => <StatusPill key={h.holdNo} tone="bad" label={`${h.holdNo} ${tx(h.type.charAt(0) + h.type.slice(1).toLowerCase())}: ${h.reason}`} />)}
            {o.shortages.map((x, i) => <StatusPill key={`s${i}`} status={x.status} label={`${tx('Short')} ${x.itemNo}${x.eta ? ` · ${tx('ETA')} ${fmtDate(x.eta)}` : ''}`} />)}
            {o.copper.map((c) => <StatusPill key={c.cwoNo} status={c.status} label={`${c.cwoNo} · ${tx(c.status.charAt(0) + c.status.slice(1).toLowerCase().replace(/_/g, ' '))}`} />)}
            {o.fat.map((f) => <Link key={f.id} href={`/fat?id=${f.id}`}><StatusPill status={f.status} label={`${f.fatNo}${f.openFindings ? ` · ${tx('{{n}} open finding(s)', { n: f.openFindings })}` : ''}`} /></Link>)}
          </div>
        )}

        {o.units.length > 0 && (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="text-start font-medium px-3 py-2">{tx('Unit')}</th>
                  <th className="text-start font-medium px-3 py-2">{tx('Stages')}</th>
                  <th className="text-start font-medium px-3 py-2">{tx('Now')}</th>
                  <th className="text-start font-medium px-3 py-2">{tx('Forecast finish')}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {o.units.map((u) => (
                  <tr key={u.id} className="align-top">
                    <td className="px-3 py-2 whitespace-nowrap">
                      <Link href={`/station/traveler/${u.id}`} className="font-mono font-semibold text-primary hover:underline">{u.serialNo}</Link>
                      <div className="text-[11px] text-muted-foreground">{u.tag}</div>
                      <div className="mt-1"><StatusPill status={u.status} /></div>
                    </td>
                    <td className="px-3 py-2 min-w-[260px]">
                      <div className="flex gap-0.5">
                        {u.stages.map((st) => (
                          <div key={st.code} className="flex-1 min-w-[18px]" title={`${pick(st)}: ${st.done}/${st.ops} · ${tx(st.state.charAt(0).toUpperCase() + st.state.slice(1))}`}>
                            <div className={cn('h-2.5 rounded-sm', STAGE_CLASS[st.state])} />
                            <div className={cn('mt-0.5 text-[9px] text-center font-mono', st.code === u.currentStage?.code ? 'text-foreground font-semibold' : 'text-muted-foreground')}>{st.code}</div>
                          </div>
                        ))}
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground"><Bar value={u.progress} className="flex-1" />{u.progress}%{u.currentStage && <span>· {pick(u.currentStage)}</span>}</div>
                    </td>
                    <td className="px-3 py-2 min-w-[240px]"><GateLine gate={u.gate} /></td>
                    <td className="px-3 py-2 whitespace-nowrap text-xs">
                      {u.forecast ? <><div className={cn(u.forecast.late && 'text-rose-600 dark:text-rose-300 font-medium')}>{fmtDate(u.forecast.finish)}</div><div className="text-muted-foreground">{tx('safe')} {fmtDate(u.forecast.safe)}</div></> : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Section>
  );
}

function Phases({ phases }: { phases: JourneyOrder['phases'] }) {
  const { tx } = useTx();
  return (
    <ol className="flex flex-wrap items-center gap-y-2">
      {phases.map((p, i) => (
        <li key={p.key} className="flex items-center">
          <span className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium', PHASE_CLASS[p.state])} title={p.units ? tx('{{n}} unit(s) here', { n: p.units }) : undefined}>
            {p.state === 'done' ? <Check className="w-3 h-3" /> : p.state === 'blocked' ? <ShieldAlert className="w-3 h-3" /> : null}
            {tx(p.label)}{p.units > 0 && p.state !== 'done' ? ` · ${p.units}` : ''}
          </span>
          {i < phases.length - 1 && <span className={cn('w-3 h-px mx-0.5', p.state === 'done' ? 'bg-emerald-500' : 'bg-border')} />}
        </li>
      ))}
    </ol>
  );
}

function GateBox({ gate }: { gate: Gate }) {
  const { tx, lang } = useTx();
  const people = gatePeople(gate, lang);
  const done = gate.key === 'done' || gate.key === 'cancelled';
  return (
    <div className={cn('rounded-lg border px-3 py-2.5 flex flex-wrap items-center gap-3', gate.blocked ? 'border-rose-500/40 bg-rose-500/5' : done ? 'bg-muted/40' : 'border-brand-500/30 bg-brand-500/5')}>
      <div className="flex-1 min-w-[220px]">
        <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{done ? tx('Status') : tx('Now at')}</div>
        <div className="text-sm font-semibold">{sayIn(gate.i18n)}</div>
        {!done && (
          <div className="text-xs text-muted-foreground mt-0.5">
            {tx('Waits on')}: <b className="text-foreground">{tx(gate.waitsOn)}</b>{people.length ? ` (${people.join(lang === 'ar' ? '، ' : ', ')})` : ''}{gate.since ? ` · ${tx('since {{t}}', { t: fmtAgo(gate.since) })}` : ''}
          </div>
        )}
      </div>
      {gate.link && !done && <Button asChild size="sm" variant={gate.blocked ? 'destructive' : 'default'}><Link href={gate.link}>{tx('Open screen')} <ArrowRight className="w-3.5 h-3.5 ms-1 rtl:rotate-180" /></Link></Button>}
    </div>
  );
}

function GateLine({ gate }: { gate: Gate }) {
  const { tx, lang } = useTx();
  const people = gatePeople(gate, lang);
  const done = gate.key === 'done' || gate.key === 'scrapped';
  const body = (
    <>
      <div className={cn('text-xs font-medium', gate.blocked && 'text-rose-600 dark:text-rose-300')}>{sayIn(gate.i18n)}</div>
      {!done && <div className="text-[11px] text-muted-foreground">{tx(gate.waitsOn)}{people.length ? ` · ${people.join(lang === 'ar' ? '، ' : ', ')}` : ''}{gate.since ? ` · ${fmtAgo(gate.since)}` : ''}</div>}
    </>
  );
  return gate.link && !done ? <Link href={gate.link} className="block hover:underline">{body}</Link> : <div>{body}</div>;
}

function Fact({ label, value, tone }: { label: string; value: React.ReactNode; tone?: 'bad' | 'warn' }) {
  return (
    <div>
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className={cn('font-medium', tone === 'bad' && 'text-rose-600 dark:text-rose-300', tone === 'warn' && 'text-amber-600 dark:text-amber-300')}>{value}</div>
    </div>
  );
}
