'use client';

/**
 * Parts of the AI centre: the answer of GET /analytics/ai, the words of its
 * briefing and of its recommendations in the reader's language, the card of
 * one recommendation, and the dialog that says how each engine works and how
 * its accuracy was measured on the plant's own history.
 */
import Link from 'next/link';
import { ArrowLeft, ArrowRight, BarChart3, BrainCircuit, CalendarClock, Gauge, ListOrdered, Scale, ScanEye, ShieldAlert, Siren } from 'lucide-react';

import { fmtDate, fmtNum, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { AssistantGlyph } from '@/components/assistant/mark';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { type CheckKind, KIND_LABEL, N, type Named, useNamed, type Verdict } from '@/components/quality/analysis';

export type Vars = Record<string, string | number | boolean | null | undefined>;
export type Method = 'FORECAST' | 'OPTIMISER' | 'QUALITY_MODEL' | 'SPC' | 'PARETO' | 'RULE';
export type Tone = 'good' | 'warn' | 'bad' | 'info';
export interface Recommendation {
  code: 'RESEQUENCE' | 'ORDER_LATE' | 'ADD_CREW' | 'WRENCH_NOT_CAPABLE' | 'CHECK_FAILS_OFTEN' | 'UNIT_STEP_RISK' | 'SHORTAGE' | 'MACHINE' | 'NCR_WAITING' | 'TOP_DEFECT';
  method: Method; priority: 1 | 2 | 3; vars: Vars; href: string;
}
export interface Briefing { code: 'DELIVERY' | 'LATE_ORDER' | 'BOTTLENECK' | 'SEQUENCE' | 'QUALITY' | 'QUALITY_RISK' | 'PROOF'; tone: Tone; vars: Vars }
interface Score { lateOrders: number; lateDays: number; atRisk: number; minSlackDays: number | null; lastFinish: string | null }
export interface RiskDriver extends Named { kind: CheckKind; checks: number; failed: number; rate: number }
export interface RiskStep {
  unitId: string; serial: string; jobNo: string | null; orderNo: string; family: string | null; earlier: boolean;
  opId: string; opNo: number; step: string; stepAr: string | null; clientStep: string | null; status: string; kind: CheckKind;
  p: number; checksLeft: number; drivers: Array<RiskDriver & { left: number; p: number }>;
}
export interface AiCentre {
  generatedAt: string; tookMs: number;
  briefing: Briefing[];
  recommendations: Recommendation[];
  delivery: null | {
    generatedAt: string; runs: number;
    kpis: { units: number; orders: number; late: number; atRisk: number; onTime: number; lastFinish: string | null; remainingHours: number; lateDays: number };
    orders: Array<{
      id: string; orderNo: string; jobNo: string | null; customer: string | null; customerAr: string | null; units: number; released: boolean;
      finish: string; early: string; safe: string; due: string | null; late: boolean; atRisk: boolean; risk: number; slackDays: number | null;
      waitsAt: { station: string; stations: string[]; area: string; hours: number; people: boolean } | null;
    }>;
    bottleneck: null | { station: string; stations: string[]; area: string; crews: number; queueHours: number; utilization: number; waiting: number; gain: { unitDays: number; orders: number; lastFinish: string | null } | null };
    learned: { operations: number; days: number; factor: number; handoverMin: number };
    proof: null | {
      forecasts: number; units: number; moments: number; from: string | null; to: string | null;
      within1: number | null; sameDay: number | null; meanAbsDays: number | null; meanAbsHours: number | null; safeHeld: number | null;
      standard: { within1: number | null; sameDay: number | null; meanAbsDays: number | null; meanAbsHours: number | null };
    };
  };
  sequence: null | { improved: boolean; evaluated: number; tookMs: number; moved: number; mode: string; before: Score; after: Score };
  quality: null | {
    days: number;
    headline: null | { firstTime: number | null; firstTimePrevious: number | null; checks: number; rty: number | null; rtyPrevious: number | null; dpmo: number | null; sigma: number | null; ncrOpen: number; ncrOverdue: number; cpk: number | null; verdict: Verdict; readings: number };
    wrenches: Array<{ assetNo: string; name: string; readings: number; failed: number; cpk: number | null; verdict: Verdict; calibrationDue: string | null }>;
    model: null | {
      checks: number; failures: number; auc: number | null; topFifth: number | null; brier: number | null; brierBase: number | null; skill: number | null; warmUp: number;
      learned: number; from: string | null; to: string | null; byKind: Array<{ kind: CheckKind; checks: number; failed: number }>;
    };
    settings: { prior: number; factorMin: number; liftPrior: number; liftBounds: [number, number] };
    drivers: Array<RiskDriver & { smoothed: number }>;
    steps: RiskStep[];
    unitsInWork: number;
  };
  vision: null | { cameras: number; inspections: number; byVerdict: Array<{ verdict: string; count: number }>; defects: number; alerts: number; openAlerts: number };
  signals: Record<string, any> | null;
  may: { plan: boolean; quality: boolean; schedule: boolean };
}

export const METHOD: Record<Method, { label: string; icon: React.ElementType; className: string }> = {
  FORECAST: { label: 'Learned forecast', icon: CalendarClock, className: 'bg-sky-500/10 text-sky-700 border-sky-500/20' },
  OPTIMISER: { label: 'Sequence optimiser', icon: ListOrdered, className: 'bg-violet-500/10 text-violet-700 border-violet-500/20' },
  QUALITY_MODEL: { label: 'Quality risk model', icon: BrainCircuit, className: 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20' },
  SPC: { label: 'Process capability', icon: Gauge, className: 'bg-teal-500/10 text-teal-700 border-teal-500/20' },
  PARETO: { label: 'Pareto of causes', icon: BarChart3, className: 'bg-amber-500/10 text-amber-700 border-amber-500/20' },
  RULE: { label: 'Alert rule', icon: Siren, className: 'bg-slate-500/10 text-slate-700 border-slate-500/20' },
};
export const PRIORITY: Record<1 | 2 | 3, { label: string; className: string; edge: string }> = {
  1: { label: 'Act today', className: 'bg-rose-500/10 text-rose-700 border-rose-500/25', edge: 'border-s-rose-500' },
  2: { label: 'This week', className: 'bg-amber-500/10 text-amber-700 border-amber-500/25', edge: 'border-s-amber-500' },
  3: { label: 'Keep in view', className: 'bg-slate-500/10 text-slate-600 border-slate-500/20', edge: 'border-s-slate-400' },
};
export const TONE_DOT: Record<Tone, string> = { good: 'bg-emerald-500', warn: 'bg-amber-500', bad: 'bg-rose-500', info: 'bg-sky-500' };

/** The colour of a chance: green below 10%, amber below 30%, red from there. */
export const riskColour = (p: number) => (p >= 30 ? '#e34948' : p >= 10 ? '#f5b800' : '#1f8a5c');

/** The sentences of the briefing and of the recommendations, in the reader's language, from the codes and numbers of the answer. */
export function useAiWords() {
  const { tx, lang } = useTx();
  const named = useNamed();
  const n = (v: unknown, digits = 0) => fmtNum(v, digits);
  const s = (v: unknown) => (v == null ? '' : String(v));
  const ar = (en: unknown, arabic: unknown) => (lang === 'ar' && arabic ? s(arabic) : s(en));
  /** A driver of risk: a joint by its reference, a kind of circuit by its word, anything else by its name. */
  const driver = (v: Vars) => named({ key: '', label: s(v.driver), labelAr: v.driverAr as string | null, code: !!v.driverIsCode });

  const briefing = (b: Briefing): string => {
    const v = b.vars;
    switch (b.code) {
      case 'DELIVERY':
        if (Number(v.late) > 0) return tx('{{orders}} orders are in the plan: the forecast sees {{onTime}} finished by their planned end and {{late}} after it.', { orders: n(v.orders), onTime: n(v.onTime), late: n(v.late) });
        if (Number(v.atRisk) > 0) return tx('{{orders}} orders are in the plan: the forecast sees all of them finished by their planned end, {{atRisk}} with little margin.', { orders: n(v.orders), atRisk: n(v.atRisk) });
        return tx('{{orders}} orders are in the plan: the forecast sees all of them finished by their planned end.', { orders: n(v.orders) });
      case 'LATE_ORDER':
        if (v.fatAt) return tx('Most pressing: {{orderNo}} is forecast {{lateDays}} days after its planned end, in {{risk}}% of the simulated runs. Its FAT with the customer is booked for {{fatAt}}, after the planned end: one of the two dates has to move, a sequence or a crew does not change it.', { orderNo: s(v.orderNo), lateDays: n(v.lateDays, 1), risk: n(v.risk), fatAt: fmtDate(v.fatAt) });
        return v.stations
          ? tx('Most pressing: {{orderNo}} is forecast {{lateDays}} days after its date, late in {{risk}}% of the simulated runs. It waits longest at {{stations}}.', { orderNo: s(v.orderNo), lateDays: n(v.lateDays, 1), risk: n(v.risk), stations: s(v.stations) })
          : tx('Most pressing: {{orderNo}} is forecast {{lateDays}} days after its date, late in {{risk}}% of the simulated runs.', { orderNo: s(v.orderNo), lateDays: n(v.lateDays, 1), risk: n(v.risk) });
      case 'BOTTLENECK':
        return v.unitDays != null && Number(v.unitDays) > 0
          ? tx('The limit of the plant is {{stations}} in {{area}}: units wait {{queueHours}} hours there. One more crew wins back {{unitDays}} unit-days and brings {{orders}} orders earlier.', { stations: s(v.stations), area: s(v.area), queueHours: n(v.queueHours, 1), unitDays: n(v.unitDays, 1), orders: n(v.orders) })
          : tx('The limit of the plant is {{stations}} in {{area}}: units wait {{queueHours}} hours there.', { stations: s(v.stations), area: s(v.area), queueHours: n(v.queueHours, 1) });
      case 'SEQUENCE':
        return v.improved
          ? tx('Counted by the plan, at standard times and against the FAT date of each order where one is booked, a better loading sequence exists: late orders go from {{lateBefore}} to {{lateAfter}} and late days from {{daysBefore}} to {{daysAfter}}.', { lateBefore: n(v.lateBefore), lateAfter: n(v.lateAfter), daysBefore: n(v.daysBefore, 1), daysAfter: n(v.daysAfter, 1) })
          : tx('The loading sequence in use is the best of the {{evaluated}} the optimiser measured.', { evaluated: n(v.evaluated) });
      case 'QUALITY':
        return v.verdict === 'NOT_CAPABLE'
          ? tx('Quality over {{days}} days: {{firstTime}}% of the checks were right the first time (sigma level {{sigma}}), but the torque process is not capable: Cpk {{cpk}}.', { days: n(v.days), firstTime: n(v.firstTime, 1), sigma: n(v.sigma, 2), cpk: n(v.cpk, 2) })
          : tx('Quality over {{days}} days: {{firstTime}}% of the checks were right the first time, sigma level {{sigma}}.', { days: n(v.days), firstTime: n(v.firstTime, 1), sigma: n(v.sigma, 2) });
      case 'QUALITY_RISK':
        return Number(v.steps) > 0
          ? tx('{{steps}} steps on {{units}} units in work carry a chance of 30% or more to fail the first time. The main reason is {{driver}}, which fails {{driverRate}}% of the time.', { steps: n(v.steps), units: n(v.units), driver: driver(v), driverRate: n(v.driverRate, 1) })
          : tx('No step of a unit in work carries a chance of 30% or more to fail the first time.');
      case 'PROOF':
        if (v.within1 != null && v.topFifth != null) return tx("Measured on the plant's own history: the forecast was within one day for {{within1}}% of {{forecasts}} past forecasts (the plan at standard times: {{standardWithin1}}%), and the riskiest fifth of the quality checks held {{topFifth}}% of the failures.", { within1: n(v.within1), forecasts: n(v.forecasts), standardWithin1: n(v.standardWithin1), topFifth: n(v.topFifth) });
        if (v.within1 != null) return tx("Measured on the plant's own history: the forecast was within one day for {{within1}}% of {{forecasts}} past forecasts (the plan at standard times: {{standardWithin1}}%).", { within1: n(v.within1), forecasts: n(v.forecasts), standardWithin1: n(v.standardWithin1) });
        return tx("Measured on the plant's own history: the riskiest fifth of the quality checks held {{topFifth}}% of the failures.", { topFifth: n(v.topFifth) });
    }
  };

  const rec = (r: Recommendation): { title: string; detail: string; action: string } => {
    const v = r.vars;
    switch (r.code) {
      case 'RESEQUENCE':
        return {
          title: tx('Load the orders in a better sequence'),
          detail: tx('Counted by the plan at standard times against FAT dates, late orders go from {{lateBefore}} to {{lateAfter}} and late days from {{daysBefore}} to {{daysAfter}}; {{moved}} orders change place. {{evaluated}} sequences were measured by the scheduling engine itself in {{seconds}} s.', { lateBefore: n(v.lateBefore), lateAfter: n(v.lateAfter), daysBefore: n(v.daysBefore, 1), daysAfter: n(v.daysAfter, 1), moved: n(v.moved), evaluated: n(v.evaluated), seconds: n(v.seconds, 1) }),
          action: tx('Open the auto-schedule'),
        };
      case 'ORDER_LATE':
        if (v.fatAt) return {
          title: tx('{{orderNo}}: the FAT is booked after the planned end', { orderNo: s(v.orderNo) }),
          detail: tx('Forecast finish {{finish}} against {{due}}: {{lateDays}} days late, in {{risk}}% of the simulated runs. Its FAT with the customer is booked for {{fatAt}}, after the planned end, so the order cannot end by it: move the planned end or bring the test forward.', { finish: fmtDate(v.finish), due: fmtDate(v.due), lateDays: n(v.lateDays, 1), risk: n(v.risk), fatAt: fmtDate(v.fatAt) })
            + (v.customer ? ` ${tx('Customer: {{customer}}.', { customer: ar(v.customer, v.customerAr) })}` : ''),
          action: tx('See it in the forecast'),
        };
        return {
          title: tx('{{orderNo}} is heading for a late delivery', { orderNo: s(v.orderNo) }),
          detail: (v.stations
            ? tx('Forecast finish {{finish}} against {{due}}: {{lateDays}} days late, in {{risk}}% of the simulated runs. Its units wait {{waitHours}} hours at {{stations}}.', { finish: fmtDate(v.finish), due: fmtDate(v.due), lateDays: n(v.lateDays, 1), risk: n(v.risk), waitHours: n(v.waitHours, 1), stations: s(v.stations) })
            : tx('Forecast finish {{finish}} against {{due}}: {{lateDays}} days late, in {{risk}}% of the simulated runs.', { finish: fmtDate(v.finish), due: fmtDate(v.due), lateDays: n(v.lateDays, 1), risk: n(v.risk) }))
            + (v.customer ? ` ${tx('Customer: {{customer}}.', { customer: ar(v.customer, v.customerAr) })}` : ''),
          action: tx('See it in the forecast'),
        };
      case 'ADD_CREW':
        return {
          title: tx('One more crew at {{stations}} pays most', { stations: s(v.stations) }),
          detail: tx('Units queue {{queueHours}} hours at this group in {{area}}; {{waiting}} are waiting now. The what-if run with one more crew wins back {{unitDays}} unit-days and brings {{orders}} orders earlier.', { queueHours: n(v.queueHours, 1), area: s(v.area), waiting: n(v.waiting), unitDays: n(v.unitDays, 1), orders: n(v.orders) }),
          action: tx('Try it as a scenario'),
        };
      case 'WRENCH_NOT_CAPABLE':
        return {
          title: tx('Wrench {{tool}} cannot hold the tolerance', { tool: s(v.tool) }),
          detail: tx('Cpk {{cpk}} over {{readings}} first readings, {{failed}} of them outside the tolerance. Check its calibration or take it out of use before the next busbar job.', { cpk: n(v.cpk, 2), readings: n(v.readings), failed: n(v.failed) }),
          action: tx('Open the capability study'),
        };
      case 'CHECK_FAILS_OFTEN': {
        const what = named({ key: '', label: s(v.label), labelAr: v.labelAr as string | null, code: !!v.isCode });
        return {
          title: v.kind === 'TORQUE' ? tx('Joint {{what}} fails the first time too often', { what }) : tx('{{what}} fails the first time too often', { what }),
          detail: tx('{{failed}} of {{checks}} first checks failed: {{rate}}%. Review the method, the tool and the target at this point.', { failed: n(v.failed), checks: n(v.checks), rate: n(v.rate, 1) }),
          action: tx('Open the quality analysis'),
        };
      }
      case 'UNIT_STEP_RISK':
        return {
          title: Number(v.units) > 1
            ? tx('{{units}} units of job {{job}} reach a step likely to fail', { units: n(v.units), job: s(v.jobNo ?? v.orderNo) })
            : tx('Unit {{serial}} reaches a step likely to fail', { serial: s(v.serials) }),
          detail: tx('Step: {{step}}. The chance that at least one of its {{checks}} checks fails the first time is {{p}}%. Main reason: {{driver}}, {{driverFailed}} of {{driverChecks}} failed.', { step: ar(v.step, v.stepAr), checks: n(v.checks), p: n(v.p), driver: driver(v), driverFailed: n(v.driverFailed), driverChecks: n(v.driverChecks) }),
          action: tx('Open the job'),
        };
      case 'SHORTAGE':
        return {
          title: tx('{{item}} is short for {{order}}', { item: s(v.item), order: s(v.order) }),
          detail: v.eta
            ? tx('Short by {{short}}. Needed by {{neededBy}}, expected {{eta}}: {{daysLate}} days too late.', { short: n(v.short), neededBy: fmtDate(v.neededBy), eta: fmtDate(v.eta), daysLate: n(v.daysLate, 1) })
            : tx('Short by {{short}}, with no arrival date. Needed by {{neededBy}}.', { short: n(v.short), neededBy: fmtDate(v.neededBy) }),
          action: tx('Open materials'),
        };
      case 'MACHINE':
        return {
          title: tx('{{machine}} is likely to stop again', { machine: ar(v.machine, v.machineAr) }),
          detail: tx('{{breakdowns}} breakdowns in 60 days, {{mtbf}} hours between failures on average.', { breakdowns: n(v.breakdowns), mtbf: n(v.mtbfHours) })
            + (v.pmDueInDays != null ? ` ${tx('Planned maintenance is due in {{days}} days.', { days: n(v.pmDueInDays, 1) })}` : ''),
          action: tx('Open equipment'),
        };
      case 'NCR_WAITING':
        return {
          title: tx('{{overdue}} nonconformances have waited more than 14 days', { overdue: n(v.overdue) }),
          detail: tx('{{open}} are open in all. Each one keeps a unit or a lot from moving.', { open: n(v.open) }),
          action: tx('Open the quality centre'),
        };
      case 'TOP_DEFECT':
        return {
          title: tx('One cause makes {{share}}% of the nonconformances', { share: n(v.share) }),
          detail: tx('{{label}}: {{count}} of {{total}} in 30 days. {{vitalFew}} causes make 80% of them.', { label: ar(v.label, v.labelAr), count: n(v.count), total: n(v.total), vitalFew: n(v.vitalFew) }),
          action: tx('Open the Pareto'),
        };
    }
  };

  return { briefing, rec, named };
}

/** One recommendation: how pressing, which engine, what to do, the numbers behind it, and where to act. */
export function RecommendationCard({ r }: { r: Recommendation }) {
  const { tx, isRtl } = useTx();
  const { rec } = useAiWords();
  const w = rec(r);
  const m = METHOD[r.method];
  const p = PRIORITY[r.priority];
  const Arrow = isRtl ? ArrowLeft : ArrowRight;
  return (
    <div className={cn('rounded-xl border border-s-4 bg-card p-4 shadow-sm flex flex-col gap-2', p.edge)} data-rec={r.code}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={cn('rounded-full border px-2 py-0.5 text-[11px] font-semibold', p.className)}>{tx(p.label)}</span>
        <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium', m.className)}><m.icon className="w-3 h-3" />{tx(m.label)}</span>
      </div>
      <h3 className="text-sm font-semibold leading-snug">{w.title}</h3>
      <p className="text-[13px] leading-relaxed text-muted-foreground">{w.detail}</p>
      <div className="mt-auto pt-1 flex justify-end">
        <Button asChild size="sm" variant="outline" className="h-8 gap-1.5 text-xs"><Link href={r.href}>{w.action}<Arrow className="w-3.5 h-3.5" /></Link></Button>
      </div>
    </div>
  );
}

/** Two bars side by side: what the engine reached and what it is compared with. */
export function ProofBars({ rows, unit = '%' }: { rows: Array<{ label: string; value: number | null; strong?: boolean }>; unit?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value ?? 0));
  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.label}>
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className={cn(r.strong ? 'font-medium text-foreground' : 'text-muted-foreground')}>{r.label}</span>
            <N className={cn('text-sm', r.strong ? 'font-bold text-emerald-600' : 'text-muted-foreground')}>{fmtNum(r.value, 1)}{unit}</N>
          </div>
          <div className="mt-1 h-2 rounded-full bg-muted overflow-hidden">
            <div className={cn('h-full rounded-full', r.strong ? 'bg-emerald-500' : 'bg-slate-400')} style={{ width: `${Math.max(2, ((r.value ?? 0) / (unit === '%' ? 100 : max)) * 100)}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** A chance as a bar with its figure, coloured by how high it is. */
export function Chance({ p, className }: { p: number; className?: string }) {
  return (
    <div className={cn('flex items-center gap-2 min-w-[110px]', className)}>
      <div className="h-1.5 flex-1 rounded-full bg-muted overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.max(2, Math.min(100, p))}%`, background: riskColour(p) }} /></div>
      <N className="w-11 text-end text-xs font-semibold" >{fmtNum(p, p < 10 ? 1 : 0)}%</N>
    </div>
  );
}

// ───────────────────────────────────────────────────────── how the engines work

export function AiMethodDialog({ open, onOpenChange, d }: { open: boolean; onOpenChange: (o: boolean) => void; d: AiCentre }) {
  const { tx } = useTx();
  const f = d.delivery;
  const q = d.quality;
  const m = q?.model;
  const blocks: Array<{ icon: React.ElementType; title: string; text: string; proof?: React.ReactNode }> = [
    {
      icon: BrainCircuit, title: tx('What the AI centre is'),
      text: tx("Five engines read the plant's own records and say what is likely to happen and what to do about it. Every recommendation shows the numbers it is built from and the engine behind it, so it can be checked. All of it runs on the plant's server from its own records; no record leaves it."),
    },
    {
      icon: CalendarClock, title: tx('Learned delivery forecast'),
      text: f
        ? tx('The plan is simulated {{runs}} times. Each run draws the time of every step from what that step really took in this plant ({{operations}} completed operations over {{days}} days), with hand-over time, holds and machine stops. The share of the runs in which an order ends after its date is its chance of being late.', { runs: fmtNum(f.runs), operations: fmtNum(f.learned.operations), days: fmtNum(f.learned.days) })
        : tx('The plan is simulated many times. Each run draws the time of every step from what that step really took in this plant, with hand-over time, holds and machine stops. The share of the runs in which an order ends after its date is its chance of being late.'),
      proof: f?.proof && (
        <>
          <p>{tx('Tested by going back in time: at {{moments}} past moments the forecast was rebuilt from what was known then, for {{units}} units that have since finished.', { moments: fmtNum(f.proof.moments), units: fmtNum(f.proof.units) })}</p>
          <ProofBars rows={[
            { label: tx('This forecast: within one day'), value: f.proof.within1, strong: true },
            { label: tx('The plan at standard times: within one day'), value: f.proof.standard.within1 },
          ]} />
          <p>{tx('Average miss: {{hours}} working hours, against {{standard}} for the plan at standard times.', { hours: fmtNum(f.proof.meanAbsHours, 1), standard: fmtNum(f.proof.standard.meanAbsHours, 1) })}</p>
        </>
      ),
    },
    {
      icon: ListOrdered, title: tx('Sequence optimiser'),
      text: tx('Dispatching rules and a local search propose loading sequences. Each one is measured by the same finite-capacity engine that builds the schedule, with its calendars, crews and material dates, and a sequence is proposed only when it cuts the late days. A planner approves it; nothing changes before that.'),
      proof: d.sequence && <p>{tx('Now: {{evaluated}} sequences measured in {{seconds}} s.', { evaluated: fmtNum(d.sequence.evaluated), seconds: fmtNum(d.sequence.tookMs / 1000, 1) })}</p>,
    },
    {
      icon: Scale, title: tx('Why the plan and the forecast can count differently'),
      text: tx('The plan loads every order at standard times and measures it against its due date: the FAT date where one is booked, else the planned end. The forecast replays the plant at the pace its own records show, keeps a FAT booked with the customer on its day, and measures every order against its planned end. So an order can be late in one and on time in the other. The plan is what the plant commits to; the forecast is what is most likely to happen, and how right each has been is shown above.'),
    },
    {
      icon: ShieldAlert, title: tx('Quality risk model'),
      text: q
        ? tx('For every joint, kind of circuit, test item and gate the model keeps how often the first check failed. A record with few checks is pulled towards the rate of its kind (the prior is worth {{prior}} checks), so one bad day does not make a prediction. The family of the unit and an earlier failure on it shift the chance by how many times more often such checks failed than expected, between ×{{lo}} and ×{{hi}} and only with {{min}} checks behind it. A step holds several checks: its chance is the chance that at least one of them fails.', { prior: fmtNum(q.settings.prior), lo: fmtNum(q.settings.liftBounds[0], 1), hi: fmtNum(q.settings.liftBounds[1], 1), min: fmtNum(q.settings.factorMin) })
        : tx('For every joint, kind of circuit, test item and gate the model keeps how often the first check failed, and gives each coming check its chance of failing the first time.'),
      proof: m && m.topFifth != null && (
        <>
          <p>{tx('Tested by replaying the history in the order it happened: each of {{checks}} checks was given its chance from the records before it only, then compared with what really happened.', { checks: fmtNum(m.checks) })}</p>
          <ProofBars rows={[
            { label: tx('Failures found in the riskiest fifth of the checks'), value: m.topFifth, strong: true },
            { label: tx('A blind pick of one check in five'), value: 20 },
          ]} />
          <p>{tx('Ranking score (AUC) {{auc}}: 0.5 is a coin, 1 is perfect.', { auc: fmtNum(m.auc, 2) })}</p>
        </>
      ),
    },
    {
      icon: Gauge, title: tx('Process capability and Pareto'),
      text: tx('Cp and Cpk of the torque readings per wrench, the control chart and the few causes that make most of the nonconformances come from the quality analysis, where each figure has its formula.'),
    },
    {
      icon: ScanEye, title: tx('AI vision'),
      text: d.vision
        ? tx('{{cameras}} cameras are connected. In 30 days: {{inspections}} vision inspections and {{alerts}} safety alerts. A finding becomes a nonconformance only when a person confirms it.', { cameras: fmtNum(d.vision.cameras), inspections: fmtNum(d.vision.inspections), alerts: fmtNum(d.vision.alerts) })
        : tx('Cameras check the work and watch the safety zones. A finding becomes a nonconformance only when a person confirms it.'),
    },
    {
      icon: AssistantGlyph, title: tx('The AI chat assistant is a separate part'),
      text: tx("Questions typed in plain words are answered by a language model at its provider, from readings of this system: the question and the figures read for it go to that provider. So it works only with the plant's own key, and the plant can switch it off. The engines above do not use it and send nothing."),
    },
    {
      icon: Siren, title: tx('What it does not do'),
      text: tx('It proposes; a planner, a supervisor or a quality engineer decides. Nothing is changed in the plan or on a unit without the action of a named person, and that action is kept in the audit trail.'),
    },
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{tx('How the AI works here')}</DialogTitle>
          <DialogDescription>{tx('Each engine, what it learns from, and how its accuracy was measured on this plant.')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {blocks.map((b, i) => (
            <div key={b.title} className="rounded-lg border p-3">
              <div className="flex items-center gap-2">
                <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-700/10 text-brand-700"><b.icon className="w-4 h-4" /></span>
                <h4 className="text-sm font-semibold"><span className="me-1.5 font-normal text-muted-foreground"><N>{i + 1}</N></span>{b.title}</h4>
              </div>
              <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">{b.text}</p>
              {b.proof && <div className="mt-2 rounded-md bg-muted/50 p-3 text-xs leading-relaxed text-muted-foreground space-y-2" data-guide="ai-proof">{b.proof}</div>}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export { KIND_LABEL };
