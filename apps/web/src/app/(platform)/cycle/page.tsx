'use client';

/**
 * Work cycle: the way of an order through the plant on one screen, from the
 * production package to the archived record. Each phase shows what stands at
 * it now and who it waits on; a click opens what happens there: who does it,
 * what the system enforces before the next phase, what is recorded, and the
 * screens where it is done. Below, how long shipped units took through each
 * part of the cycle. Built from the same gates as the journey of one job.
 */
import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Archive, ArrowLeft, ArrowRight, BadgeCheck, BookOpen, Boxes, ChevronLeft, ChevronRight, FileCheck2, FileStack, FlaskConical, Hammer, Hourglass,
  PlayCircle, Route, ScanSearch, ShieldCheck, Truck, Users, Waypoints,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { fmtAgo, fmtNum, sayIn, useTx } from '@/lib/swg';
import { useRefusal } from '@/lib/said';
import { type Gate, gatePeople } from '@/lib/inbox';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Empty, Loading, Mono, Page, PageHeader, Problems, Section } from '@/components/swg/ui';
import { Figure, N } from '@/components/quality/analysis';

type Key = 'package' | 'material' | 'release' | 'build' | 'inspection' | 'test' | 'fat' | 'databook' | 'shipping';
interface Item {
  kind: 'order' | 'unit'; id: string; orderId: string; orderNo: string; jobNo: string | null; serialNo: string | null; family: string; customer: string | null; customerAr: string | null;
  stage: { code: string; name: string; nameAr: string | null } | null; progress: number; late: boolean; plannedEnd: string | null; gate: Gate;
}
interface PhaseNow {
  key: Key; label: string; of: 'orders' | 'units'; count: number; orders: number; blocked: number;
  waitsOn: Array<{ role: string; count: number }>; oldestSince: string | null;
  stages: Array<{ code: string; name: string; nameAr: string | null; units: number }>;
  items: Item[];
}
interface Cycle {
  generatedAt: string;
  totals: { orders: number; ordersWaiting: number; units: number; blocked: number; lateOrders: number; shipped30: number };
  phases: PhaseNow[];
  durations: { units: number; total: number | null; parts: Array<{ key: 'prepare' | 'queue' | 'build' | 'inspection' | 'test' | 'fat' | 'ship'; days: number; units: number }> };
  follow: { jobNo: string; title: string | null; units: number; progress: number } | null;
}

/**
 * What happens at each phase: who does it, what the system enforces, what is
 * recorded, and where. Each sentence states a rule the API applies (the
 * refusals of prep, production, floor, test, dossier and shipping services).
 */
const PHASE: Record<Key, { icon: React.ElementType; what: string; who: string[]; gate: string[]; record: string; screens: Array<{ label: string; href: string }> }> = {
  package: {
    icon: FileStack,
    what: 'The production package of the order is put together and checked: bill of materials, routing, drawings, work instructions, quality requirements and the other documents, each with its revision.',
    who: ['Engineering', 'Planner', 'Production supervisor'],
    gate: [
      'The production supervisor approves the package with a signature, and only when no mandatory document is missing, obsolete or under correction.',
      'On approval the material requests go to the warehouses by themselves.',
    ],
    record: 'Each document with its revision, the corrections asked for, who approved the package and when.',
    screens: [{ label: 'Orders and planning', href: '/orders' }, { label: 'Production preparation', href: '/preparation' }, { label: 'Engineering changes', href: '/engineering/ecn' }],
  },
  material: {
    icon: Boxes,
    what: 'The warehouses confirm the material of the order line by line. What is short goes on the short material report with a replenishment plan and its date.',
    who: ['Warehouse', 'Material planner', 'QC inspector'],
    gate: [
      'An open shortage keeps the order from release.',
      'A serial or lot can be fitted only after incoming inspection has released it.',
    ],
    record: 'Material requests, the short material report with the replenishment and its date, incoming inspection results, serial and lot numbers.',
    screens: [{ label: 'Production preparation', href: '/preparation' }, { label: 'Materials & IQC', href: '/materials' }],
  },
  release: {
    icon: PlayCircle,
    what: 'The production supervisor approves the readiness of the order and releases it: its units are created with their serial numbers and their travelers.',
    who: ['Production supervisor', 'Planner'],
    gate: [
      'Release is refused until the package is approved, material is confirmed with no open shortage, a qualified person exists for every skill and no hold is active.',
      'An exception needs an authorised approver and a written reason.',
    ],
    record: 'The readiness check with the result of each criterion, the signature of who released the order, the units created.',
    screens: [{ label: 'Production preparation', href: '/preparation' }, { label: 'Production schedule', href: '/schedule' }],
  },
  build: {
    icon: Hammer,
    what: 'The crews build the unit step by step on the tablet: copper and busbars, mechanical assembly, devices and wiring.',
    who: ['Operator', 'Department leader', 'Production supervisor'],
    gate: [
      'A step opens only after the steps before it and only for a person with the skill.',
      'A scanned part must be the one the bill of materials expects at this step.',
      'A joint out of torque tolerance must be tightened again before the step can be completed, and three failures in a row raise a nonconformance.',
      'A hold stops the unit at once.',
    ],
    record: 'Who did each step and when, the parts fitted with their serial or lot, torque values with the wrench used, wiring checks, photographs and the approvals of the leaders.',
    screens: [{ label: 'Shop floor', href: '/shop-floor' }, { label: 'WIP board', href: '/wip' }, { label: 'Copper and busbar shop', href: '/copper' }, { label: 'Operator tablet', href: '/hub' }],
  },
  inspection: {
    icon: ScanSearch,
    what: 'Quality inspects the finished unit against the integrated inspection checklist.',
    who: ['QC inspector', 'Quality supervisor'],
    gate: [
      'The inspection starts only when manufacturing is complete.',
      'Its result is recorded once every item is answered and the photographs are attached.',
      'A second person, the quality supervisor, approves the unit for FAT, or a nonconformance is raised and the unit is held.',
    ],
    record: 'The checklist item by item with its values and photographs, the two signatures, the nonconformance and its disposition.',
    screens: [{ label: 'Integrated quality inspection', href: '/iqi' }, { label: 'Quality control centre', href: '/quality' }],
  },
  test: {
    icon: FlaskConical,
    what: 'The unit is tested against the approved test plan of its product family.',
    who: ['Test engineer'],
    gate: [
      'A test run starts only on a unit whose assembly is complete and that is not on hold, and high-voltage tests need an active permit to work.',
      'An instrument out of calibration is refused.',
      'The run closes only when every item has a result: all passed gives the certificate, a failure sends the unit to rework and retest.',
    ],
    record: 'Each test item with its value and result, the instrument used, the test engineer and the certificate number.',
    screens: [{ label: 'Test bay', href: '/test' }],
  },
  fat: {
    icon: BadgeCheck,
    what: 'The units are presented to the customer in the factory acceptance test.',
    who: ['Test engineer', 'Customer witness', 'Department leader', 'Quality'],
    gate: [
      'Only a unit whose inspection is approved is presented to the customer.',
      'Each finding gets a corrective action, verified by a person other than the one who corrected it.',
      'The second FAT is booked only when every finding is verified and its nonconformance is closed.',
    ],
    record: 'The FAT with its units and results, the findings, the corrective actions and who verified them.',
    screens: [{ label: 'Factory acceptance', href: '/fat' }],
  },
  databook: {
    icon: BookOpen,
    what: 'The manufacturing record of the unit is put together from what was recorded on the way.',
    who: ['Quality manager'],
    gate: [
      'The data book is released only when it is complete: a missing or partial section is named and blocks the release.',
    ],
    record: 'The data book of the unit: parts, checks, tests, certificates and signatures.',
    screens: [{ label: 'Data books', href: '/databook' }],
  },
  shipping: {
    icon: Truck,
    what: 'The unit is prepared, packed and shipped, and its record is archived.',
    who: ['Logistics', 'Quality'],
    gate: [
      'Shipping preparation opens only for a unit that passed FAT.',
      'The temporary interconnections are removed before packing, and damage found at packing is described and its repair verified by quality.',
      'The record is archived only with a released data book and a finished preparation, and is read-only from then on.',
    ],
    record: 'The preparation checklist, the tags of components shipped separately, packing and damage records, the shipment.',
    screens: [{ label: 'Shipping preparation', href: '/shipping' }, { label: 'Dispatch', href: '/dispatch' }],
  },
};

const PART: Record<Cycle['durations']['parts'][number]['key'], { label: string; colour: string }> = {
  prepare: { label: 'Approved package to release', colour: '#94a3b8' },
  queue: { label: 'Release to first step', colour: '#cbd5e1' },
  build: { label: 'Manufacturing', colour: '#1f8a5c' },
  inspection: { label: 'Integrated inspection', colour: '#2a78d6' },
  test: { label: 'Routine test', colour: '#7c5cd6' },
  fat: { label: 'FAT', colour: '#0ea5a4' },
  ship: { label: 'Data book, packing and shipping', colour: '#f5b800' },
};

export default function WorkCyclePage() {
  const { tx, lang, isRtl } = useTx();
  const refusal = useRefusal();
  const [picked, setPicked] = useState<Key | null>(null);
  const [all, setAll] = useState(false);
  const q = useQuery({ queryKey: ['work-cycle'], queryFn: () => api.get<Cycle>('/jobs/cycle'), refetchInterval: 60_000 });
  const d = q.data;

  if (q.isLoading) return <Page><Loading /></Page>;
  if (q.error || !d) return <Page><Problems title={refusal(q.error).title} /></Page>;

  const key: Key = picked ?? d.phases.find((p) => p.key === 'build' && p.count)?.key ?? d.phases.find((p) => p.count)?.key ?? 'package';
  const now = d.phases.find((p) => p.key === key)!;
  const info = PHASE[key];
  const Next = isRtl ? ChevronLeft : ChevronRight;
  const Arrow = isRtl ? ArrowLeft : ArrowRight;
  const local = (en?: string | null, ar?: string | null) => (lang === 'ar' && ar ? ar : en ?? '');
  const span = d.durations.parts.reduce((a, p) => a + p.days, 0);
  const people = (g: Gate) => { const ps = gatePeople(g, lang); return ps.length ? ` (${ps.slice(0, 2).join(lang === 'ar' ? '، ' : ', ')}${ps.length > 2 ? ` +${ps.length - 2}` : ''})` : ''; };

  return (
    <Page>
      <PageHeader icon={Waypoints} eyebrow={tx('Planning')} title={tx('Work cycle')}
        info={tx('The way of an order through the plant, from the production package to the archived record: what stands at each phase now, who it waits on, what the system enforces there and what is recorded.')}
        actions={<>
          {d.follow && (
            <Button asChild size="sm" className="gap-1.5" data-guide="cycle-follow">
              <Link href={`/jobs/${encodeURIComponent(d.follow.jobNo)}`}><Route className="w-4 h-4" />{tx('Follow job {{job}}', { job: d.follow.jobNo })}</Link>
            </Button>
          )}
          <Button asChild variant="outline" size="sm"><Link href="/jobs">{tx('All jobs')}</Link></Button>
        </>} />

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
        <Figure label={tx('Open orders')} value={fmtNum(d.totals.orders)}>{tx('{{n}} forecast to end late', { n: fmtNum(d.totals.lateOrders) })}</Figure>
        <Figure label={tx('Orders before release')} value={fmtNum(d.totals.ordersWaiting)}>{tx('package, material or readiness still open')}</Figure>
        <Figure label={tx('Units in the plant')} value={fmtNum(d.totals.units)}>{tx('from the first step to shipping')}</Figure>
        <Figure label={tx('Stopped at a gate')} value={fmtNum(d.totals.blocked)} tone={d.totals.blocked ? 'bad' : 'good'}>{tx('a hold, a nonconformance or a shortage with no date')}</Figure>
        <Figure label={tx('Shipped in 30 days')} value={fmtNum(d.totals.shipped30)} tone="good">{d.durations.total != null ? tx('{{n}} days from release to shipping', { n: fmtNum(d.durations.total, 1) }) : tx('units')}</Figure>
      </div>

      {/* ───────────── the cycle */}
      <Section title={tx('The cycle, phase by phase')} icon={Waypoints} subtitle={tx('Choose a phase to see what happens there and what stands at it now')}>
        <ol className="grid gap-2 grid-cols-2 md:grid-cols-3 xl:grid-cols-5" data-guide="cycle-map">
          {d.phases.map((p, i) => {
            const Icon = PHASE[p.key].icon;
            const on = p.key === key;
            return (
              <li key={p.key} className="relative">
                <button onClick={() => { setPicked(p.key); setAll(false); }} data-guide={`cycle-phase-${p.key}`}
                  className={cn('w-full h-full rounded-xl border p-3 text-start transition', on ? 'border-brand-700 bg-brand-700/[0.06] shadow-sm ring-1 ring-brand-700/30' : 'bg-card hover:border-brand-500/40 hover:shadow-sm')}>
                  <div className="flex items-center gap-2">
                    <span className={cn('grid h-7 w-7 shrink-0 place-items-center rounded-lg', on ? 'bg-brand-700 text-white' : 'bg-muted text-muted-foreground')}><Icon className="w-4 h-4" /></span>
                    <span className="text-[11px] font-medium text-muted-foreground"><N>{i + 1}</N></span>
                    <span className="line-clamp-2 text-[13px] font-semibold leading-tight">{tx(p.label)}</span>
                  </div>
                  <div className="mt-2 flex items-baseline gap-1.5">
                    <N className={cn('text-2xl font-bold', !p.count && 'text-muted-foreground/50')}>{fmtNum(p.count)}</N>
                    <span className="text-xs text-muted-foreground">{tx(p.of === 'orders' ? 'orders' : 'units')}</span>
                    {p.blocked > 0 && <span className="ms-auto rounded-full bg-rose-500/10 px-2 py-0.5 text-[11px] font-semibold text-rose-600">{tx('{{n}} stopped', { n: fmtNum(p.blocked) })}</span>}
                  </div>
                  <div className="mt-1 min-h-[18px] truncate text-[11px] text-muted-foreground">
                    {p.waitsOn[0] ? <>{tx('Waits on')}: <span className="text-foreground">{tx(p.waitsOn[0].role)}</span>{p.oldestSince ? <> · {fmtAgo(p.oldestSince)}</> : null}</> : tx('Nothing stands here now')}
                  </div>
                </button>
                {i < d.phases.length - 1 && <Next className="pointer-events-none absolute -end-2.5 top-1/2 z-10 hidden h-4 w-4 -translate-y-1/2 text-muted-foreground/60 xl:block" />}
              </li>
            );
          })}
          <li>
            <Link href="/genealogy" className="block h-full rounded-xl border border-dashed bg-muted/30 p-3 transition hover:border-brand-500/40">
              <div className="flex items-center gap-2">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-emerald-500/10 text-emerald-700"><Archive className="w-4 h-4" /></span>
                <span className="text-[11px] font-medium text-muted-foreground"><N>{d.phases.length + 1}</N></span>
                <span className="truncate text-[13px] font-semibold">{tx('Archived')}</span>
              </div>
              <div className="mt-2 flex items-baseline gap-1.5"><N className="text-2xl font-bold text-emerald-700">{fmtNum(d.totals.shipped30)}</N><span className="text-xs text-muted-foreground">{tx('units in 30 days')}</span></div>
              <div className="mt-1 text-[11px] text-muted-foreground">{tx('The record stays retrievable by serial number')}</div>
            </Link>
          </li>
        </ol>
      </Section>

      {/* ───────────── the phase chosen */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]" data-guide="cycle-phase">
        <Section title={tx(now.label)} icon={info.icon} subtitle={tx('What happens at this phase')}>
          <p className="text-sm leading-relaxed">{tx(info.what)}</p>
          <dl className="mt-3 space-y-3 text-[13px]">
            <div className="flex gap-2.5">
              <Users className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" />
              <div><dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{tx('Who does it')}</dt>
                <dd className="mt-1 flex flex-wrap gap-1.5">{info.who.map((w) => <span key={w} className="rounded-full border bg-muted/40 px-2 py-0.5 text-xs">{tx(w)}</span>)}</dd></div>
            </div>
            <div className="flex gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" />
              <div><dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{tx('What the system enforces')}</dt>
                <dd className="mt-1"><ul className="space-y-1.5">{info.gate.map((g) => <li key={g} className="flex gap-2 leading-relaxed"><span className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-brand-700" />{tx(g)}</li>)}</ul></dd></div>
            </div>
            <div className="flex gap-2.5">
              <FileCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" />
              <div><dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{tx('What is recorded')}</dt><dd className="mt-1 leading-relaxed">{tx(info.record)}</dd></div>
            </div>
          </dl>
          <div className="mt-4 flex flex-wrap gap-2 border-t pt-3">
            {info.screens.map((s) => <Button key={s.href} asChild variant="outline" size="sm" className="h-8 gap-1.5 text-xs"><Link href={s.href}>{tx(s.label)}<Arrow className="w-3.5 h-3.5" /></Link></Button>)}
          </div>
        </Section>

        <Section title={tx('Standing here now')} icon={Hourglass}
          subtitle={now.count ? (now.of === 'orders' ? tx('{{n}} orders', { n: fmtNum(now.count) }) : tx('{{n}} units of {{orders}} orders', { n: fmtNum(now.count), orders: fmtNum(now.orders) })) : undefined}>
          {!!now.stages.length && (
            <div className="mb-3 flex flex-wrap gap-1.5">
              {now.stages.map((s) => <span key={s.code} className="rounded-md border bg-muted/40 px-2 py-1 text-[11px]">{local(s.name, s.nameAr)} <N className="ms-1 font-semibold">{fmtNum(s.units)}</N></span>)}
            </div>
          )}
          {now.items.length ? (
            <ul className="-my-1 divide-y">
              {now.items.slice(0, all ? 60 : 7).map((it) => (
                <li key={`${it.kind}-${it.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <div className="min-w-[130px]">
                    <Mono className="text-[13px] font-semibold">{it.serialNo ?? it.orderNo}</Mono>
                    <div className="truncate text-[11px] text-muted-foreground max-w-[190px]">{it.family}{it.customer ? <> · {local(it.customer, it.customerAr)}</> : null}</div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className={cn('line-clamp-2 text-[13px] font-medium leading-snug', it.gate.blocked && 'text-rose-600')}>{sayIn(it.gate.i18n)}</div>
                    <div className="text-[11px] text-muted-foreground">{tx('Waits on')}: <span className="text-foreground">{tx(it.gate.waitsOn)}</span>{people(it.gate)}{it.gate.since ? <> · {fmtAgo(it.gate.since)}</> : null}{it.late ? <span className="text-rose-600"> · {tx('order forecast late')}</span> : null}</div>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    {it.jobNo && <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs"><Link href={`/jobs/${encodeURIComponent(it.jobNo)}`}>{tx('Job {{job}}', { job: it.jobNo })}</Link></Button>}
                    {it.gate.link && <Button asChild variant="outline" size="sm" className="h-7 px-2 text-xs"><Link href={it.gate.link}>{tx('Open screen')}</Link></Button>}
                  </div>
                </li>
              ))}
            </ul>
          ) : <Empty>{tx('Nothing stands at this phase now')}</Empty>}
          {now.items.length > 7 && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2">
              <p className="text-[11px] text-muted-foreground">{all ? tx('The stopped ones first, then the ones waiting longest.') : tx('The first {{shown}} of {{n}}: the stopped ones first, then the ones waiting longest.', { shown: 7, n: fmtNum(now.count) })}</p>
              <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setAll((v) => !v)}>{all ? tx('Show fewer') : tx('Show all {{n}}', { n: fmtNum(now.count) })}</Button>
            </div>
          )}
        </Section>
      </div>

      {/* ───────────── how long the cycle takes */}
      {!!d.durations.parts.length && (
        <Section title={tx('How long the cycle takes')} icon={Hourglass}
          subtitle={tx('Median of {{n}} units shipped in the last 90 days, in calendar days', { n: fmtNum(d.durations.units) })}
          info={tx('For each unit that shipped: the time between the end of one part of the cycle and the end of the next, read from the timestamps of its steps. The median is the unit in the middle: half took less, half took more.')}>
          <div data-guide="cycle-durations">
            <div dir={isRtl ? 'rtl' : 'ltr'} className="flex h-7 w-full overflow-hidden rounded-lg">
              {d.durations.parts.map((p) => (
                <div key={p.key} title={`${tx(PART[p.key].label)}: ${fmtNum(p.days, 1)}`} style={{ width: `${Math.max(1.5, (p.days / span) * 100)}%`, background: PART[p.key].colour }} />
              ))}
            </div>
            <ul className="mt-3 grid gap-x-6 gap-y-1.5 text-xs sm:grid-cols-2 lg:grid-cols-4">
              {d.durations.parts.map((p) => (
                <li key={p.key} className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: PART[p.key].colour }} />
                  <span className="truncate text-muted-foreground">{tx(PART[p.key].label)}</span>
                  <span className="ms-auto whitespace-nowrap"><N className="font-semibold">{fmtNum(p.days, 1)}</N> <span className="text-muted-foreground">{tx('d')}</span></span>
                </li>
              ))}
            </ul>
            {d.durations.total != null && <p className="mt-3 text-[13px]">{tx('From release to shipping, a unit takes {{n}} days.', { n: fmtNum(d.durations.total, 1) })}</p>}
          </div>
        </Section>
      )}
    </Page>
  );
}
