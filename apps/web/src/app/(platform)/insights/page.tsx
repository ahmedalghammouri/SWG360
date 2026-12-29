'use client';

/**
 * AI centre (MES-06, EL-26): what the plant's own records say will happen and
 * what to do about it. The briefing puts the plant in a few sentences; the
 * recommendations are ranked and each one shows the numbers it is built from
 * and the engine behind it; below them the delivery forecast, the quality
 * risk per unit and step, and the rule-based signals of UC-093..UC-099.
 */
import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BrainCircuit, CalendarClock, HelpCircle, ListChecks, RefreshCw, ScanEye, ShieldAlert, Siren, Sparkles, Target, Wrench } from 'lucide-react';

import { api } from '@/services/api.client';
import { dateLocale, fmtDate, fmtNum, humanize, useTx } from '@/lib/swg';
import { useRefusal } from '@/lib/said';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DataTable, Empty, Loading, Mono, Page, PageHeader, Problems, Section, StatusPill } from '@/components/swg/ui';
import { Figure, KIND_LABEL, N, VERDICT } from '@/components/quality/analysis';
import { type AiCentre, AiMethodDialog, Chance, ProofBars, RecommendationCard, type RiskStep, TONE_DOT, useAiWords } from '@/components/ai/centre';
import { Signals } from '@/components/ai/signals';

type View = 'delivery' | 'quality' | 'signals';

export default function AiCentrePage() {
  const { tx, lang } = useTx();
  const refusal = useRefusal();
  const { briefing, named } = useAiWords();
  const [view, setView] = useState<View | null>(null);
  const [method, setMethod] = useState(false);
  const q = useQuery({ queryKey: ['ai-centre'], queryFn: () => api.get<AiCentre>('/analytics/ai'), refetchInterval: 120_000 });
  const d = q.data;

  if (q.isLoading) return <Page><Loading /></Page>;
  if (!d) return <Page><Problems title={refusal(q.error).title} /></Page>;

  const views: Array<{ key: View; label: string; icon: React.ElementType; on: boolean }> = [
    { key: 'delivery', label: 'Delivery forecast', icon: CalendarClock, on: !!d.delivery },
    { key: 'quality', label: 'Quality risk', icon: ShieldAlert, on: !!d.quality },
    { key: 'signals', label: 'Signals and rules', icon: Siren, on: !!d.signals },
  ];
  const shown = view && views.find((v) => v.key === view)?.on ? view : views.find((v) => v.on)?.key ?? null;
  const f = d.delivery;
  const ql = d.quality;
  const local = (en?: string | null, ar?: string | null) => (lang === 'ar' && ar ? ar : en ?? '');
  /** A date in a table: day and month, the year only when it is not this one. */
  const day = (v?: string | null) => {
    if (!v) return '—';
    const at = new Date(v);
    return at.toLocaleDateString(dateLocale(), at.getFullYear() === new Date().getFullYear() ? { day: '2-digit', month: 'short' } : { day: '2-digit', month: 'short', year: 'numeric' });
  };

  return (
    <Page>
      <PageHeader icon={Sparkles} eyebrow={tx('Performance')} title={tx('AI centre')} subtitle={fmtDate(d.generatedAt, true)}
        info={tx("What is likely to happen in the plant and what to do about it, read from the plant's own records. Every recommendation shows the numbers it is built from.")}
        actions={<>
          <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setMethod(true)} data-guide="ai-method"><HelpCircle className="w-4 h-4" />{tx('How the AI works here')}</Button>
          <Button variant="outline" size="sm" className="gap-1.5" onClick={() => q.refetch()} disabled={q.isFetching}><RefreshCw className={cn('w-4 h-4', q.isFetching && 'animate-spin')} />{tx('Read again')}</Button>
        </>} />

      {/* ───────────── the plant in a few sentences */}
      <section className="rounded-xl border bg-gradient-to-br from-brand-700/[0.07] via-card to-card p-4 shadow-sm" data-guide="ai-briefing">
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-700 text-white"><BrainCircuit className="w-4 h-4" /></span>
          <div>
            <h2 className="text-sm font-semibold">{tx('Briefing of the plant')}</h2>
            <p className="text-[11px] text-muted-foreground">{tx('Written from the records as they stand, in {{s}} s', { s: fmtNum(d.tookMs / 1000, 1) })}</p>
          </div>
        </div>
        {d.briefing.length ? (
          <ul className="mt-3 grid gap-x-6 gap-y-2 lg:grid-cols-2">
            {d.briefing.map((b) => (
              <li key={b.code} className="flex gap-2.5 text-[13.5px] leading-relaxed">
                <span className={cn('mt-[7px] h-2 w-2 shrink-0 rounded-full', TONE_DOT[b.tone])} />
                <span>{briefing(b)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="mt-3 text-sm text-muted-foreground">{tx('Nothing to report yet: the plant has no open order and no check on record.')}</p>}
      </section>

      {/* ───────────── what to do */}
      <Section title={tx('What to do, most pressing first')} icon={ListChecks}
        subtitle={d.recommendations.length ? tx('{{n}} recommendations, each with its evidence and the engine behind it', { n: d.recommendations.length }) : undefined}>
        {d.recommendations.length ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" data-guide="ai-recommendations">
            {d.recommendations.map((r, i) => <RecommendationCard key={`${r.code}-${i}`} r={r} />)}
          </div>
        ) : <Empty icon={Target}>{tx('Nothing calls for action: the plan holds and no check stands out.')}</Empty>}
      </Section>

      {/* ───────────── the views behind the recommendations */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg border bg-card p-1 w-fit">
        {views.filter((v) => v.on).map((v) => (
          <button key={v.key} onClick={() => setView(v.key)} data-guide={`ai-view-${v.key}`}
            className={cn('inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition', shown === v.key ? 'bg-brand-700 text-white shadow-sm' : 'text-muted-foreground hover:bg-muted')}>
            <v.icon className="w-3.5 h-3.5" />{tx(v.label)}
          </button>
        ))}
      </div>

      {shown === 'delivery' && f && (
        <div className="space-y-4">
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
            <Figure label={tx('Orders in the plan')} value={fmtNum(f.kpis.orders)}>{tx('{{n}} units still to finish', { n: fmtNum(f.kpis.units) })}</Figure>
            <Figure label={tx('On time by the forecast')} value={fmtNum(f.kpis.orders - f.kpis.late)} tone="good">{tx('of {{n}} orders', { n: fmtNum(f.kpis.orders) })}</Figure>
            <Figure label={tx('Late by the forecast')} value={fmtNum(f.kpis.late)} tone={f.kpis.late ? 'bad' : 'good'}>{tx('{{n}} late days in all', { n: fmtNum(f.kpis.lateDays, 1) })}</Figure>
            <Figure label={tx('With little margin')} value={fmtNum(f.kpis.atRisk)} tone={f.kpis.atRisk ? 'warn' : 'good'}>{tx('on time, but the safe date is past the planned end')}</Figure>
            <Figure label={tx('Work left in the plan')} value={fmtNum(f.kpis.remainingHours)} unit={tx('h')}>{tx('the last order ends on {{date}}', { date: fmtDate(f.kpis.lastFinish) })}</Figure>
          </div>

          <Section title={tx('Chance of a late delivery, by order')} icon={CalendarClock}
            info={tx('The share of the simulated runs in which the order ends after its planned end. The safe date is the one to promise.')}
            actions={<Button asChild size="sm" variant="outline" className="h-7 text-xs"><Link href="/twin?forecast=1">{tx('Play it in the twin')}</Link></Button>}>
            <DataTable dense rows={f.orders} empty={tx('No open order')} pageSize={12} columns={[
              { key: 'orderNo', header: tx('Order'), cell: (r) => <div><Mono>{r.orderNo}</Mono><div className="text-[11px] text-muted-foreground truncate max-w-[180px]">{local(r.customer, r.customerAr)}</div></div> },
              { key: 'units', header: tx('Units'), align: 'end' },
              { key: 'due', header: tx('Planned end'), cell: (r) => <span className="whitespace-nowrap">{day(r.due)}</span> },
              { key: 'finish', header: tx('Expected end'), cell: (r) => <span className={cn('whitespace-nowrap', r.late && 'font-medium text-rose-600')}>{day(r.finish)}</span> },
              { key: 'safe', header: tx('Safe date'), cell: (r) => <span className="whitespace-nowrap">{day(r.safe)}</span> },
              { key: 'slackDays', header: tx('Margin, days'), align: 'end', cell: (r) => (r.slackDays == null ? '—' : <N className={r.slackDays < 0 ? 'text-rose-600 font-semibold' : ''}>{fmtNum(r.slackDays, 1)}</N>) },
              { key: 'risk', header: tx('Chance of being late'), cell: (r) => <Chance p={r.risk} /> },
              { key: 'waitsAt', header: tx('Waits longest at'), cell: (r) => (r.waitsAt ? <span className="text-xs"><Mono>{r.waitsAt.stations.join(', ')}</Mono> <span className="text-muted-foreground"><N>{fmtNum(r.waitsAt.hours, 1)}</N> {tx('h')}</span></span> : '—') },
            ]} />
          </Section>

          <div className="grid gap-4 lg:grid-cols-2">
            {f.bottleneck && (
              <Section title={tx('The limit of the plant')} icon={Target} info={tx('The group of stations where units wait longest for a free crew, and what one more crew there would bring: measured by running the plan again with it.')}>
                <div className="text-lg font-bold"><Mono>{f.bottleneck.stations.join(', ')}</Mono></div>
                <div className="text-xs text-muted-foreground">{f.bottleneck.area} · {tx('{{n}} crews', { n: fmtNum(f.bottleneck.crews) })}</div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-muted/50 p-2"><dt className="text-muted-foreground">{tx('Hours units wait there')}</dt><dd className="text-base font-bold"><N>{fmtNum(f.bottleneck.queueHours, 1)}</N></dd></div>
                  <div className="rounded-lg bg-muted/50 p-2"><dt className="text-muted-foreground">{tx('Units waiting now')}</dt><dd className="text-base font-bold"><N>{fmtNum(f.bottleneck.waiting)}</N></dd></div>
                  {f.bottleneck.gain && <>
                    <div className="rounded-lg bg-emerald-500/10 p-2"><dt className="text-muted-foreground">{tx('One more crew wins back')}</dt><dd className="text-base font-bold text-emerald-700"><N>{fmtNum(f.bottleneck.gain.unitDays, 1)}</N> <span className="text-xs font-normal">{tx('unit-days')}</span></dd></div>
                    <div className="rounded-lg bg-emerald-500/10 p-2"><dt className="text-muted-foreground">{tx('Orders that end earlier')}</dt><dd className="text-base font-bold text-emerald-700"><N>{fmtNum(f.bottleneck.gain.orders)}</N></dd></div>
                  </>}
                </dl>
              </Section>
            )}
            {f.proof && (
              <Section title={tx('How right the forecast has been')} icon={ShieldAlert} info={tx('The forecast was rebuilt at past moments from what was known then and compared with when the units really finished.')}>
                <div data-guide="ai-forecast-proof">
                  <ProofBars rows={[
                    { label: tx('This forecast: within one day'), value: f.proof.within1, strong: true },
                    { label: tx('The plan at standard times: within one day'), value: f.proof.standard.within1 },
                  ]} />
                  <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                    {tx('{{forecasts}} forecasts for {{units}} finished units. Average miss {{hours}} working hours, against {{standard}} at standard times. Learned from {{operations}} completed operations.', { forecasts: fmtNum(f.proof.forecasts), units: fmtNum(f.proof.units), hours: fmtNum(f.proof.meanAbsHours, 1), standard: fmtNum(f.proof.standard.meanAbsHours, 1), operations: fmtNum(f.learned.operations) })}
                  </p>
                </div>
              </Section>
            )}
          </div>
        </div>
      )}

      {shown === 'quality' && ql && (
        <div className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)]">
            <Section className="min-w-0" title={tx('Units and steps most likely to fail the first time')} icon={ShieldAlert}
              subtitle={tx('{{n}} units in work', { n: fmtNum(ql.unitsInWork) })}
              info={tx('For each unit in work, the quality steps still ahead of it and the chance that at least one check of the step fails the first time. The reason is the check that weighs most, with its own record.')}>
              <div data-guide="ai-quality-steps">
                <DataTable<RiskStep> dense rows={ql.steps} empty={tx('No unit in work has a quality step with a record to learn from')} pageSize={10} rowHref={(r) => (r.jobNo ? `/jobs/${encodeURIComponent(r.jobNo)}` : undefined) as any} columns={[
                  { key: 'serial', header: tx('Unit'), cell: (r) => <div><Mono>{r.serial}</Mono><div className="text-[11px] text-muted-foreground">{tx(humanize(r.status))}{r.earlier && <span className="text-amber-600"> · {tx('already failed a check')}</span>}</div></div> },
                  { key: 'step', header: tx('Step'), cell: (r) => <div className="max-w-[300px]"><div className="truncate text-xs" title={local(r.step, r.stepAr)}>{local(r.step, r.stepAr)}</div><div className="text-[11px] text-muted-foreground">{tx(KIND_LABEL[r.kind])}{r.clientStep ? <> · <Mono>{r.clientStep}</Mono></> : null} · {tx('{{n}} checks', { n: fmtNum(r.checksLeft) })}</div></div> },
                  { key: 'p', header: tx('Chance of failing'), cell: (r) => <Chance p={r.p} /> },
                  { key: 'why', header: tx('Main reason'), cell: (r) => (r.drivers[0] ? <div className="text-xs whitespace-nowrap"><span className="font-medium">{named(r.drivers[0])}</span><div className="text-[11px] text-muted-foreground">{tx('{{failed}} of {{checks}} failed', { failed: fmtNum(r.drivers[0].failed), checks: fmtNum(r.drivers[0].checks) })}</div></div> : '—') },
                ]} />
              </div>
            </Section>

            <div className="space-y-4">
              {ql.model && (
                <Section title={tx('How right the model has been')} icon={Target} info={tx('The history was replayed in the order it happened: each check was given its chance from the records before it only, then compared with what really happened.')}>
                  <div data-guide="ai-quality-proof">
                    {ql.model.topFifth != null ? (
                      <ProofBars rows={[
                        { label: tx('Failures found in the riskiest fifth of the checks'), value: ql.model.topFifth, strong: true },
                        { label: tx('A blind pick of one check in five'), value: 20 },
                      ]} />
                    ) : <p className="text-xs text-muted-foreground">{tx('Not enough failures on record yet to measure the model.')}</p>}
                    <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                      {tx('Learned from {{n}} first checks between {{from}} and {{to}}.', { n: fmtNum(ql.model.learned), from: fmtDate(ql.model.from), to: fmtDate(ql.model.to) })}
                      {ql.model.auc != null && <> {tx('Ranking score (AUC) {{auc}}: 0.5 is a coin, 1 is perfect.', { auc: fmtNum(ql.model.auc, 2) })}</>}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {ql.model.byKind.map((k) => (
                        <span key={k.kind} className="rounded-md border bg-muted/40 px-2 py-1 text-[11px] text-muted-foreground">{tx(KIND_LABEL[k.kind])}: <N className="text-foreground">{fmtNum(k.failed)}</N> / <N>{fmtNum(k.checks)}</N></span>
                      ))}
                    </div>
                  </div>
                </Section>
              )}
              <Section title={tx('What fails most the first time')} icon={BrainCircuit} info={tx('The checks the model has learned to expect a failure from, with their own record.')}>
                {ql.drivers.length ? (
                  <ul className="space-y-2.5">
                    {ql.drivers.map((x) => (
                      <li key={`${x.kind}-${x.key}`}>
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="truncate"><span className="font-medium">{named(x)}</span>{x.kind !== 'IQI' && x.kind !== 'FAT' && <span className="text-muted-foreground"> · {tx(KIND_LABEL[x.kind])}</span>}</span>
                          <span className="shrink-0 text-muted-foreground"><N>{fmtNum(x.failed)}</N> / <N>{fmtNum(x.checks)}</N></span>
                        </div>
                        <Chance p={x.rate} className="mt-1" />
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-xs text-muted-foreground">{tx('No check stands out.')}</p>}
              </Section>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Section title={tx('Torque wrenches: can they hold the tolerance?')} icon={Wrench}
              actions={<Button asChild size="sm" variant="outline" className="h-7 text-xs"><Link href="/quality/analytics">{tx('Quality analysis')}</Link></Button>}>
              <DataTable dense rows={ql.wrenches} empty={tx('No torque reading in the period')} columns={[
                { key: 'assetNo', header: tx('Wrench'), cell: (r) => <div><Mono>{r.assetNo}</Mono><div className="text-[11px] text-muted-foreground">{r.name}</div></div> },
                { key: 'readings', header: tx('First readings'), align: 'end', cell: (r) => fmtNum(r.readings) },
                { key: 'failed', header: tx('Outside'), align: 'end', cell: (r) => fmtNum(r.failed) },
                { key: 'cpk', header: <span className="normal-case">Cpk</span>, align: 'end', cell: (r) => <N className="font-semibold">{fmtNum(r.cpk, 2)}</N> },
                { key: 'verdict', header: tx('Verdict'), cell: (r) => (r.verdict ? <StatusPill tone={VERDICT[r.verdict].tone} label={tx(VERDICT[r.verdict].label)} /> : <span className="text-xs text-muted-foreground">{tx('Too few readings')}</span>) },
              ]} />
            </Section>
            {d.vision && (
              <Section title={tx('AI vision')} icon={ScanEye} actions={<Button asChild size="sm" variant="outline" className="h-7 text-xs"><Link href="/vision">{tx('Open AI vision')}</Link></Button>}>
                <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                  {([[tx('Cameras connected'), d.vision.cameras], [tx('Vision inspections, 30 days'), d.vision.inspections], [tx('Defects found by vision'), d.vision.defects], [tx('Safety alerts, 30 days'), d.vision.alerts]] as Array<[string, number]>).map(([label, value]) => (
                    <div key={label} className="rounded-lg bg-muted/50 p-2"><dt className="text-muted-foreground">{label}</dt><dd className="text-base font-bold"><N>{fmtNum(value)}</N></dd></div>
                  ))}
                </dl>
                {!!d.vision.byVerdict.length && <p className="mt-2 text-xs text-muted-foreground">{d.vision.byVerdict.map((v) => `${tx(humanize(v.verdict))}: ${fmtNum(v.count)}`).join(' · ')}</p>}
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{tx('A finding becomes a nonconformance only when a person confirms it.')}</p>
              </Section>
            )}
          </div>
        </div>
      )}

      {shown === 'signals' && d.signals && <Signals d={d.signals} />}

      <AiMethodDialog open={method} onOpenChange={setMethod} d={d} />
    </Page>
  );
}
