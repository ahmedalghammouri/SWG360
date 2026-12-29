'use client';

/**
 * Parts of the quality analysis screen: the answer of GET /quality/analytics,
 * the words of its codes, the dialog that says how each figure is counted and
 * the dialog of the two cost rates.
 */
import { useEffect, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Calculator, Minus } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAction } from '@/lib/actions';
import { fmtDate, fmtNum, humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { SOURCE_LABEL } from '@/components/quality/types';

export type CheckKind = 'COPPER' | 'TORQUE' | 'WIRING' | 'IQI' | 'TEST' | 'FAT';
export type Verdict = 'CAPABLE' | 'MARGINAL' | 'NOT_CAPABLE' | null;

export interface Named { key: string; label: string; labelAr?: string | null; code?: boolean }
export interface ParetoRow extends Named { count: number; share: number; cumulative: number }
export interface ParetoSet { total: number; vitalFew: number; rows: ParetoRow[] }
export interface Capability { n: number; mean: number; sd: number; cp: number | null; cpk: number | null; outside: number; verdict: Verdict }

export interface Analysis {
  generatedAt: string; days: number; from: string; to: string; timeZone: string;
  headline: {
    rty: { value: number | null; previous: number | null; stages: Array<{ kind: CheckKind; value: number | null; total: number }> };
    firstTime: { value: number | null; previous: number | null; passed: number; total: number };
    dpmo: { value: number | null; previous: number | null; defects: number; opportunities: number; sigma: number | null };
    ncr: { raised: number; previous: number; open: number; closed: number; avgCloseDays: number | null; overdue: number };
    copq: { total: number | null; previous: number | null; units: number; perUnit: number | null };
    torque: { cpk: number | null; verdict: Verdict; readings: number };
  };
  checks: Array<{ kind: CheckKind; total: number; failed: number; fpy: number | null; opportunities: number; defects: number; dpmo: number | null; previous: number | null }>;
  trend: Array<{ week: string; checks: number; failed: number; fpy: number | null; dpmo: number | null; ncrs: number; closed: number }>;
  pareto: Record<'ncrCode' | 'ncrSource' | 'ncrSupplier' | 'ncrFamily' | 'checkKind' | 'step' | 'family' | 'crew' | 'characteristic', ParetoSet>;
  torque: {
    tolerance: number; overall: Capability; failed: number;
    histogram: Array<{ from: number; to: number; count: number }>;
    tools: Array<Capability & { id: string; assetNo: string; name: string; calibrationDue: string | null; calibrationStatus: string; readings: number; failed: number }>;
    joints: Array<{ joint: string; readings: number; failed: number; rate: number }>;
    chart: null | { centre: number; ucl: number; lcl: number; points: Array<{ at: string; value: number; joint: string; serial: string; tool: string; flag: 'BEYOND' | 'RUN' | null }> };
  };
  copq: {
    rates: { labourSarPerHour: number; scrapSarPerKg: number; at?: string; byName?: string; byNameAr?: string } | null;
    lines: Array<{ code: 'REWORK_LABOUR' | 'REWORK_MATERIAL' | 'SCRAP' | 'NCR_DIRECT'; quantity: number | null; unit: string | null; sar: number | null }>;
    total: number | null;
    byWeek: Array<{ week: string; sar: number }>;
    byJob: Array<Named & { sar: number }>;
    byCause: Array<Named & { sar: number }>;
    recorded: { reworks: number; withTime: number; scrapRequests: number; ncrsWithCost: number };
  };
  ncrs: { open: Array<{ code: string; count: number }>; bySeverity: Array<{ severity: string; count: number }>; byDisposition: Array<{ disposition: string; count: number }> };
  may: { setRates: boolean };
}

export const KIND_LABEL: Record<CheckKind, string> = {
  COPPER: 'Copper inspection', TORQUE: 'Torque of joints', WIRING: 'Wiring checks', IQI: 'Integrated inspection', TEST: 'Routine tests', FAT: 'Factory acceptance test (FAT-1)',
};
export const COST_LABEL: Record<Analysis['copq']['lines'][number]['code'], string> = {
  REWORK_LABOUR: 'Rework labour', REWORK_MATERIAL: 'Rework material', SCRAP: 'Scrapped copper', NCR_DIRECT: 'Direct cost recorded on NCRs',
};
export const VERDICT: Record<NonNullable<Verdict>, { label: string; tone: 'good' | 'warn' | 'bad' }> = {
  CAPABLE: { label: 'Capable', tone: 'good' }, MARGINAL: { label: 'Marginal', tone: 'warn' }, NOT_CAPABLE: { label: 'Not capable', tone: 'bad' },
};

/** The word a group is shown with: its Arabic name when it has one, the word of a code, or the text itself translated. */
export function useNamed() {
  const { tx, lang } = useTx();
  return (r: Named) => {
    if (r.code) return tx(KIND_LABEL[r.label as CheckKind] ?? SOURCE_LABEL[r.label] ?? humanize(r.label));
    if (lang === 'ar' && r.labelAr) return r.labelAr;
    return tx(r.label);
  };
}

/** A number that keeps its sign and its order on an Arabic screen. */
export const N = ({ children, className }: { children: React.ReactNode; className?: string }) => <bdi dir="ltr" className={cn('font-mono tabular-nums', className)}>{children}</bdi>;

/** Change against the period before: green when it went the right way. */
export function Delta({ now, before, higherIsBetter, digits = 1, unit = '' }: { now: number | null; before: number | null; higherIsBetter: boolean; digits?: number; unit?: string }) {
  const { tx } = useTx();
  if (now == null || before == null) return <span className="text-[11px] text-muted-foreground">{tx('No earlier period to compare')}</span>;
  const diff = now - before;
  const flat = Math.abs(diff) < 10 ** -digits / 2;
  const good = flat ? null : diff > 0 === higherIsBetter;
  const Icon = flat ? Minus : diff > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn('inline-flex items-center gap-1 text-[11px] font-medium', good == null ? 'text-muted-foreground' : good ? 'text-emerald-600' : 'text-rose-600')}>
      <Icon className="w-3 h-3" />
      <N>{diff > 0 ? '+' : ''}{fmtNum(diff, digits)}{unit}</N>
      <span className="font-normal text-muted-foreground">{tx('vs the period before')}</span>
    </span>
  );
}

/** One of the opening figures. */
export function Figure({ label, value, unit, tone = 'neutral', children, delta, dataGuide }: {
  label: string; value: React.ReactNode; unit?: string; tone?: 'neutral' | 'good' | 'warn' | 'bad'; children?: React.ReactNode; delta?: React.ReactNode; dataGuide?: string;
}) {
  const colour = { neutral: 'text-foreground', good: 'text-emerald-600', warn: 'text-amber-600', bad: 'text-rose-600' }[tone];
  return (
    <div className="rounded-xl border bg-card px-4 py-3 shadow-sm h-full flex flex-col" data-guide={dataGuide}>
      <div className="text-[11px] font-medium tracking-wide text-muted-foreground">{label}</div>
      <div className={cn('mt-1 text-[26px] leading-8 font-bold', colour)}><N>{value}</N>{unit && <span className="ms-1.5 text-xs font-normal text-muted-foreground">{unit}</span>}</div>
      {delta && <div className="mt-0.5">{delta}</div>}
      {children && <div className="mt-2 pt-2 border-t text-xs text-muted-foreground space-y-0.5">{children}</div>}
    </div>
  );
}

// ───────────────────────────────────────────────────────── how each figure is counted

export function QualityMethodDialog({ open, onOpenChange, d }: { open: boolean; onOpenChange: (o: boolean) => void; d: Analysis }) {
  const { tx } = useTx();
  const h = d.headline;
  const stage = (k: CheckKind) => h.rty.stages.find((s) => s.kind === k)?.value;
  const blocks: Array<{ title: string; text: string; formula?: string; live?: React.ReactNode }> = [
    {
      title: tx('Where the figures come from'),
      text: tx('Every figure is counted from the records made at the stations: torque readings, wiring checks, inspection items, test results, FAT findings, NCRs, rework and scrap. Nothing is typed in for this screen.'),
    },
    {
      title: tx('Right first time'),
      text: tx('A check is counted once, the first time it is done on a unit, a joint, a wire or a test item. A repeat after a correction does not improve the figure.'),
      formula: tx('checks passed the first time ÷ all first checks × 100'),
      live: <><N>{fmtNum(h.firstTime.passed)}</N> ÷ <N>{fmtNum(h.firstTime.total)}</N> = <N>{fmtNum(h.firstTime.value, 1)}%</N></>,
    },
    {
      title: tx('Rolled first-pass yield'),
      text: tx('The share of units that go through the integrated inspection, the routine tests and FAT-1 without a single finding, all three the first time. It is always lower than each stage, and it is the figure the customer feels.'),
      formula: tx('yield of the inspection × yield of the tests × yield of FAT-1'),
      live: <><N>{fmtNum(stage('IQI'), 1)}%</N> × <N>{fmtNum(stage('TEST'), 1)}%</N> × <N>{fmtNum(stage('FAT'), 1)}%</N> = <N>{fmtNum(h.rty.value, 1)}%</N></>,
    },
    {
      title: tx('Defects per million opportunities and the sigma level'),
      text: tx('An opportunity is every characteristic that was checked: an inspection item, a joint, a wire, a test item. The sigma level is read from the customary table, with the 1.5 sigma shift between the short and the long term.'),
      formula: tx('defects ÷ opportunities × 1,000,000'),
      live: <><N>{fmtNum(h.dpmo.defects)}</N> ÷ <N>{fmtNum(h.dpmo.opportunities)}</N> × <N>1,000,000</N> = <N>{fmtNum(h.dpmo.value)}</N> · <N>{fmtNum(h.dpmo.sigma, 2)} σ</N></>,
    },
    {
      title: tx('Pareto'),
      text: tx('Causes are put largest first with their running share. The few causes that reach 80% of the whole are the ones to act on first; the rest can wait.'),
    },
    {
      title: tx('Process capability of torque (Cp, Cpk)'),
      text: tx('Each first torque reading is taken as its deviation from the target, in percent of the target. From 1.33 the process is capable, from 1.00 it is marginal, below 1.00 it is not capable. Fewer than 25 readings are not judged.'),
      formula: tx('Cp = tolerance width ÷ 6 standard deviations · Cpk = distance from the mean to the nearer limit ÷ 3 standard deviations'),
      live: <><N>Cp {fmtNum(d.torque.overall.cp, 2)}</N> · <N>Cpk {fmtNum(d.torque.overall.cpk, 2)}</N> · {tx('mean')} <N>{fmtNum(d.torque.overall.mean, 2)}%</N> · {tx('standard deviation')} <N>{fmtNum(d.torque.overall.sd, 2)}%</N> · {tx('tolerance')} <N>±{d.torque.tolerance}%</N></>,
    },
    {
      title: tx('Control chart'),
      text: tx('Its limits come from the readings themselves, not from the tolerance. A reading beyond a limit, or eight readings in a row on one side of the centre, says the process has moved, even while every reading is still in tolerance. That is the moment to check the wrench, before a joint fails.'),
      formula: tx('centre ± 2.66 × the average change from one reading to the next'),
    },
    {
      title: tx('Cost of poor quality'),
      text: tx('What was spent because something was not right the first time. The two rates are set by the quality manager of the plant; no rate is assumed.'),
      formula: tx('rework hours × hourly rate + rework material + scrapped copper kg × rate per kg + direct cost recorded when an NCR is closed'),
      live: d.copq.rates ? <><N>{fmtNum(d.copq.total)}</N> {tx('SAR')}</> : tx('The rates are not set yet'),
    },
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Calculator className="w-4 h-4 text-brand-600" />{tx('How each figure is counted')}</DialogTitle>
          <DialogDescription>{tx('The formulas are the standard ones of quality engineering. The figures beside them are those of this plant in the period on screen.')}</DialogDescription>
        </DialogHeader>
        <ol className="space-y-3">
          {blocks.map((b, i) => (
            <li key={b.title} className="flex gap-3">
              <span className="mt-0.5 w-6 h-6 shrink-0 rounded-full bg-brand-700/10 text-brand-700 text-xs font-semibold flex items-center justify-center">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">{b.title}</div>
                <p className="text-sm text-muted-foreground leading-relaxed">{b.text}</p>
                {b.formula && <div className="mt-1.5 rounded-md bg-muted/60 px-2.5 py-1.5 text-xs">{b.formula}</div>}
                {b.live && <div className="mt-1 text-xs text-brand-700 font-medium">{tx('Here')}: {b.live}</div>}
              </div>
            </li>
          ))}
        </ol>
        <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>{tx('Close')}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ───────────────────────────────────────────────────────── the two cost rates

export function CostRatesDialog({ open, onOpenChange, rates }: { open: boolean; onOpenChange: (o: boolean) => void; rates: Analysis['copq']['rates'] }) {
  const { tx, pick } = useTx();
  const [labour, setLabour] = useState('');
  const [kg, setKg] = useState('');
  useEffect(() => { if (open) { setLabour(rates ? String(rates.labourSarPerHour) : ''); setKg(rates ? String(rates.scrapSarPerKg) : ''); } }, [open, rates]);
  const save = useAction(() => api.put('/quality/cost-rates', { labourSarPerHour: Number(labour), scrapSarPerKg: Number(kg) }), { success: tx('Cost rates saved'), onDone: () => onOpenChange(false) });
  const valid = labour.trim() !== '' && kg.trim() !== '' && Number(labour) >= 0 && Number(kg) >= 0;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tx('Cost rates')}</DialogTitle>
          <DialogDescription>{tx('The cost of poor quality is counted with these two rates. They are the plant’s own figures; the change is kept in the audit trail.')}</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (valid) save.mutate(undefined); }}>
          <label className="block text-sm">
            <span className="block mb-1 text-muted-foreground">{tx('An hour of rework, SAR')}</span>
            <Input type="number" min={0} step="0.01" inputMode="decimal" value={labour} onChange={(e) => setLabour(e.target.value)} autoFocus />
          </label>
          <label className="block text-sm">
            <span className="block mb-1 text-muted-foreground">{tx('A kilogram of scrapped copper, SAR')}</span>
            <Input type="number" min={0} step="0.01" inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)} />
          </label>
          {rates?.at && <p className="text-[11px] text-muted-foreground">{tx('Last set by {{who}} on {{when}}', { who: pick(rates, 'byName') || '—', when: fmtDate(rates.at) })}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{tx('Cancel')}</Button>
            <Button type="submit" disabled={!valid || save.isPending}>{tx('Save the rates')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
