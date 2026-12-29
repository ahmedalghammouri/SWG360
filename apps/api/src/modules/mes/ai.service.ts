import { Injectable, Logger } from '@nestjs/common';

import { AnalyticsService } from './analytics.service';
import { Actor, can, factoryOf, requirePermission } from './common';
import { MesCore } from './core.service';
import { ForecastService } from './forecast.service';
import { QualityAnalyticsService } from './quality-analytics.service';
import { anyFails, backtest, type Backtest, FACTOR_MIN, LIFT_BOUNDS, LIFT_PRIOR, type PastCheck, PRIOR, type RiskKind, RiskModel } from './quality.risk';
import { round } from './quality.stats';
import { ScheduleService } from './schedule.service';

const DAY = 86_400_000;
/** The most first checks of one kind the quality model reads: the latest ones. */
const HISTORY = 80_000;
/** Units still in the plant: the ones a quality step can still fail on. */
const IN_WORK = ['RELEASED', 'KITTED', 'IN_ASSEMBLY', 'INSPECTED', 'IN_TEST', 'ON_HOLD'] as const;

export interface Label { label: string; labelAr?: string | null; code?: boolean }
/** One first check of the plant's history, with what the unit-level forecast needs on top of the model's own fields. */
interface Row extends PastCheck { panelId: string; operationId: string | null; routingOpId: string | null }

/** Records in the order they happened; a failure and its re-check saved at the same instant: the failure first. */
export const firstCheckFirst = (a: { createdAt: Date; result: string }, b: { createdAt: Date; result: string }) =>
  +a.createdAt - +b.createdAt || Number(b.result === 'FAIL') - Number(a.result === 'FAIL');

export type Method = 'FORECAST' | 'OPTIMISER' | 'QUALITY_MODEL' | 'SPC' | 'PARETO' | 'RULE';
/**
 * The test booked with the customer for an order, when it is booked after the
 * date the order is measured against. The forecast keeps a booked test on its
 * day, so such an order ends after its date whatever the sequence or the crews:
 * the test or the date has to move. With several tests booked, the last one.
 */
export function fatBookedAfter(order: { id: string; due: string | null }, fats: Array<{ fatNo: string; at: string; orderIds: string[] }>): { fatNo: string; fatAt: string } | Record<string, never> {
  if (!order.due) return {};
  const due = +new Date(order.due);
  const booked = fats.filter((f) => f.orderIds.includes(order.id) && +new Date(f.at) > due).sort((a, b) => +new Date(b.at) - +new Date(a.at))[0];
  return booked ? { fatNo: booked.fatNo, fatAt: booked.at } : {};
}

export interface Recommendation {
  code: 'RESEQUENCE' | 'ORDER_LATE' | 'ADD_CREW' | 'WRENCH_NOT_CAPABLE' | 'CHECK_FAILS_OFTEN' | 'UNIT_STEP_RISK' | 'SHORTAGE' | 'MACHINE' | 'NCR_WAITING' | 'TOP_DEFECT';
  method: Method;
  /** 1 act today, 2 this week, 3 keep an eye on it */
  priority: 1 | 2 | 3;
  /** what the sentence and its evidence are built from; the screen words them in the reader's language */
  vars: Record<string, string | number | boolean | null | undefined>;
  /** where the reader acts on it */
  href: string;
}
export interface Briefing { code: 'DELIVERY' | 'LATE_ORDER' | 'BOTTLENECK' | 'SEQUENCE' | 'QUALITY' | 'QUALITY_RISK' | 'PROOF'; tone: 'good' | 'warn' | 'bad' | 'info'; vars: Recommendation['vars'] }

interface Learned {
  at: number;
  model: RiskModel;
  report: Backtest & { from: string | null; to: string | null; learned: number; byKind: Array<{ kind: RiskKind; checks: number; failed: number }> };
  rows: Row[];
  labels: Map<string, Label>;
  families: Map<string, string | null>;
  /** units that already failed a check the first time */
  failedUnits: Set<string>;
}

/**
 * AI centre (MES-06, EL-26): what the plant's own records say will happen and
 * what to do about it. Nothing here is a black box: every recommendation
 * carries the numbers it is built from and the engine that produced them.
 *
 *   FORECAST       the twin's learned simulation of the plan (forecast.service)
 *   OPTIMISER      the search for a better loading sequence (schedule.optimise)
 *   QUALITY_MODEL  the chance that a check fails the first time (quality.risk)
 *   SPC            capability of the torque process (quality.stats)
 *   PARETO, RULE   the vital few causes and the plant's alert rules
 *
 * All of it runs on the plant's own server from its own records; no record
 * is sent anywhere. A part the reader's role may not see is left out, the
 * rest still answers.
 */
@Injectable()
export class AiService {
  private readonly log = new Logger(AiService.name);
  private learned = new Map<string, Promise<Learned>>();

  constructor(
    private readonly core: MesCore,
    private readonly forecast: ForecastService,
    private readonly schedule: ScheduleService,
    private readonly analytics: AnalyticsService,
    private readonly quality: QualityAnalyticsService,
  ) {}
  private get prisma() { return this.core.prisma; }

  async centre(user: Actor) {
    requirePermission(user, 'cockpit:read');
    const factoryId = factoryOf(user);
    const started = Date.now();
    const plan = can(user, 'production:read');
    const qual = can(user, 'quality:read');
    // one part that cannot answer does not take the others with it
    const soft = <T>(p: Promise<T>): Promise<T | null> => p.catch((e) => { this.log.warn(`A part of the AI centre did not answer: ${e?.message ?? e}`); return null; });

    const [built, accuracy, optimised, analysis, risk, signals, vision] = await Promise.all([
      plan ? soft(this.forecast.baseline(factoryId)) : null,
      plan ? soft(this.forecast.accuracy(user)) : null,
      plan ? soft(this.schedule.optimise(user)) : null,
      qual ? soft(this.quality.build(factoryId, 30)) : null,
      qual ? soft(this.qualityRisk(factoryId)) : null,
      soft(this.analytics.insights(user)),
      soft(this.vision(factoryId)),
    ]);

    // ─────────────────────────────────────────── delivery, as the learned simulation sees it
    const out = built?.out ?? null;
    const bt = accuracy?.backtest ?? null;
    const delivery = out && {
      generatedAt: out.generatedAt,
      runs: out.runs,
      kpis: out.kpis,
      orders: [...out.orders]
        .sort((a, b) => b.risk - a.risk || (a.slackDays ?? 1e9) - (b.slackDays ?? 1e9))
        .slice(0, 12)
        .map((o) => ({ id: o.id, orderNo: o.orderNo, jobNo: o.jobNo, customer: o.customer, customerAr: o.customerAr, units: o.units, released: o.released, finish: o.finish, early: o.early, safe: o.safe, due: o.due, late: o.late, atRisk: o.atRisk, risk: o.risk, slackDays: o.slackDays, waitsAt: o.waitsAt })),
      bottleneck: out.bottleneck,
      learned: { operations: out.calibration.operations, days: out.calibration.days, factor: out.calibration.factor, handoverMin: out.calibration.handoverMin },
      proof: bt && bt.n ? {
        forecasts: bt.forecasts, units: bt.units, moments: bt.moments, from: bt.from, to: bt.to,
        within1: bt.within1, sameDay: bt.sameDay, meanAbsDays: bt.meanAbsDays, meanAbsHours: bt.meanAbsHours, safeHeld: bt.safeHeld,
        standard: { within1: bt.standard.within1, sameDay: bt.standard.sameDay, meanAbsDays: bt.standard.meanAbsDays, meanAbsHours: bt.standard.meanAbsHours },
      } : null,
    };

    // ─────────────────────────────────────────── the loading sequence
    const sequence = optimised && {
      improved: optimised.improved, evaluated: optimised.evaluated, tookMs: optimised.tookMs, moved: optimised.moved, mode: optimised.mode,
      before: optimised.before, after: optimised.after,
    };

    // ─────────────────────────────────────────── quality
    const qualityOut = (analysis || risk) ? {
      days: analysis?.days ?? 30,
      headline: analysis ? {
        firstTime: analysis.headline.firstTime.value, firstTimePrevious: analysis.headline.firstTime.previous, checks: analysis.headline.firstTime.total, rty: analysis.headline.rty.value, rtyPrevious: analysis.headline.rty.previous,
        dpmo: analysis.headline.dpmo.value, sigma: analysis.headline.dpmo.sigma, ncrOpen: analysis.headline.ncr.open, ncrOverdue: analysis.headline.ncr.overdue,
        cpk: analysis.headline.torque.cpk, verdict: analysis.headline.torque.verdict, readings: analysis.headline.torque.readings,
      } : null,
      wrenches: analysis ? analysis.torque.tools.map((t) => ({ assetNo: t.assetNo, name: t.name, readings: t.readings, failed: t.failed, cpk: t.cpk, verdict: t.verdict, calibrationDue: t.calibrationDue })) : [],
      model: risk?.report ?? null,
      settings: { prior: PRIOR, factorMin: FACTOR_MIN, liftPrior: LIFT_PRIOR, liftBounds: LIFT_BOUNDS },
      drivers: risk?.drivers ?? [],
      steps: risk?.steps ?? [],
      unitsInWork: risk?.unitsInWork ?? 0,
    } : null;

    // ─────────────────────────────────────────── what to do, most pressing first
    const recs: Recommendation[] = [];
    const late = delivery ? delivery.orders.filter((o) => o.late || o.risk >= 50) : [];
    // a test booked with the customer after the date its order is measured against: the forecast keeps the test on its
    // day, so the order ends late whatever the plant does, and the reader is told that the date is what has to move
    const bookedAfter = (o: { id: string; due: string | null }) => fatBookedAfter(o, out?.fats ?? []);
    if (sequence?.improved) {
      recs.push({
        code: 'RESEQUENCE', method: 'OPTIMISER', priority: sequence.after.lateOrders < sequence.before.lateOrders ? 1 : 2, href: '/schedule?auto=1',
        vars: { lateBefore: sequence.before.lateOrders, lateAfter: sequence.after.lateOrders, daysBefore: sequence.before.lateDays, daysAfter: sequence.after.lateDays, moved: sequence.moved, evaluated: sequence.evaluated, seconds: round(sequence.tookMs / 1000, 1) },
      });
    }
    for (const o of late.slice(0, 3)) {
      recs.push({
        code: 'ORDER_LATE', method: 'FORECAST', priority: o.risk >= 70 ? 1 : 2, href: '/twin?forecast=1',
        vars: { orderNo: o.orderNo, jobNo: o.jobNo, customer: o.customer, customerAr: o.customerAr, risk: o.risk, lateDays: o.slackDays == null ? null : round(-o.slackDays, 1), finish: o.finish, due: o.due, stations: o.waitsAt?.stations.join(', ') ?? null, area: o.waitsAt?.area ?? null, waitHours: o.waitsAt ? round(o.waitsAt.hours, 1) : null, people: o.waitsAt?.people ?? false, ...bookedAfter(o) },
      });
    }
    const neck = delivery?.bottleneck;
    if (neck?.gain && neck.gain.unitDays > 0) {
      recs.push({
        code: 'ADD_CREW', method: 'FORECAST', priority: neck.gain.orders > 0 && late.length ? 1 : 2, href: '/twin?forecast=1',
        vars: { stations: neck.stations.join(', '), area: neck.area, crews: neck.crews, queueHours: round(neck.queueHours, 1), utilization: Math.round(neck.utilization), waiting: neck.waiting, unitDays: round(neck.gain.unitDays, 1), orders: neck.gain.orders },
      });
    }
    for (const t of (qualityOut?.wrenches ?? []).filter((x) => x.verdict === 'NOT_CAPABLE').slice(0, 2)) {
      recs.push({ code: 'WRENCH_NOT_CAPABLE', method: 'SPC', priority: 1, href: '/quality/analytics', vars: { tool: t.assetNo, name: t.name, cpk: t.cpk, readings: t.readings, failed: t.failed, calibrationDue: t.calibrationDue ? t.calibrationDue.toISOString() : null } });
    }
    for (const d of (qualityOut?.drivers ?? []).filter((x) => x.rate >= 10 && x.failed >= 5).slice(0, 2)) {
      recs.push({ code: 'CHECK_FAILS_OFTEN', method: 'QUALITY_MODEL', priority: 2, href: '/quality/analytics', vars: { kind: d.kind, label: d.label, labelAr: d.labelAr, isCode: !!d.code, rate: d.rate, failed: d.failed, checks: d.checks } });
    }
    // units of one job at one step share the reason, so they make one recommendation
    const atRisk = new Map<string, NonNullable<typeof qualityOut>['steps']>();
    for (const s of (qualityOut?.steps ?? []).filter((x) => x.p >= 30)) atRisk.set(`${s.jobNo ?? s.orderNo}|${s.opNo}`, [...(atRisk.get(`${s.jobNo ?? s.orderNo}|${s.opNo}`) ?? []), s]);
    for (const group of [...atRisk.values()].slice(0, 3)) {
      const s = group[0];
      const top = s.drivers[0];
      const now = group.some((x) => x.status === 'IN_PROGRESS' || x.status === 'READY');
      recs.push({
        code: 'UNIT_STEP_RISK', method: 'QUALITY_MODEL', priority: now ? 1 : 2, href: s.jobNo ? `/jobs/${encodeURIComponent(s.jobNo)}` : '/quality',
        vars: { units: group.length, serials: group.slice(0, 4).map((x) => x.serial).join(', '), jobNo: s.jobNo, orderNo: s.orderNo, step: s.step, stepAr: s.stepAr, clientStep: s.clientStep, p: Math.max(...group.map((x) => x.p)), checks: s.checksLeft, driver: top?.label ?? null, driverAr: top?.labelAr ?? null, driverIsCode: !!top?.code, driverRate: top?.rate ?? null, driverFailed: top?.failed ?? null, driverChecks: top?.checks ?? null },
      });
    }
    for (const s of (signals?.shortageRisk ?? []).filter((x) => x.level === 'HIGH').slice(0, 2)) {
      recs.push({ code: 'SHORTAGE', method: 'RULE', priority: 1, href: '/materials', vars: { order: s.order ?? null, item: s.item, description: s.description, short: s.short, eta: s.eta ? new Date(s.eta).toISOString() : null, neededBy: s.neededBy ? new Date(s.neededBy).toISOString() : null, daysLate: s.daysLate } });
    }
    for (const m of ((signals?.maintenance ?? []) as Array<Record<string, any>>).filter((x) => x.level === 'HIGH').slice(0, 2)) {
      recs.push({ code: 'MACHINE', method: 'RULE', priority: 2, href: '/equipment', vars: { machine: m.machine, machineAr: m.machineAr ?? null, breakdowns: m.breakdowns60d, mtbfHours: m.mtbfHours ?? null, pmDueInDays: m.pmDueInDays ?? null } });
    }
    if (qualityOut?.headline && qualityOut.headline.ncrOverdue > 0) {
      recs.push({ code: 'NCR_WAITING', method: 'RULE', priority: 2, href: '/quality', vars: { open: qualityOut.headline.ncrOpen, overdue: qualityOut.headline.ncrOverdue } });
    }
    const topDefect = analysis?.pareto.ncrCode;
    if (topDefect && topDefect.total >= 5 && topDefect.rows[0]?.share >= 25) {
      const r = topDefect.rows[0];
      recs.push({ code: 'TOP_DEFECT', method: 'PARETO', priority: 3, href: '/quality/analytics', vars: { label: r.label, labelAr: r.labelAr ?? null, share: r.share, count: r.count, total: topDefect.total, vitalFew: topDefect.vitalFew } });
    }
    recs.sort((a, b) => a.priority - b.priority);

    // ─────────────────────────────────────────── the briefing: the plant in a few sentences
    const briefing: Briefing[] = [];
    if (delivery) {
      const k = delivery.kpis;
      briefing.push({ code: 'DELIVERY', tone: k.late ? 'bad' : k.atRisk ? 'warn' : 'good', vars: { orders: k.orders, units: k.units, onTime: k.orders - k.late, late: k.late, atRisk: k.atRisk, lastFinish: k.lastFinish, runs: delivery.runs } });
      const worst = late[0];
      if (worst) briefing.push({ code: 'LATE_ORDER', tone: 'bad', vars: { orderNo: worst.orderNo, risk: worst.risk, lateDays: worst.slackDays == null ? null : round(-worst.slackDays, 1), stations: worst.waitsAt?.stations.join(', ') ?? null, ...bookedAfter(worst) } });
      if (neck) briefing.push({ code: 'BOTTLENECK', tone: 'info', vars: { stations: neck.stations.join(', '), area: neck.area, queueHours: round(neck.queueHours, 1), unitDays: neck.gain ? round(neck.gain.unitDays, 1) : null, orders: neck.gain?.orders ?? null } });
    }
    if (sequence) briefing.push({ code: 'SEQUENCE', tone: sequence.improved ? 'warn' : 'good', vars: { improved: sequence.improved, lateBefore: sequence.before.lateOrders, lateAfter: sequence.after.lateOrders, daysBefore: sequence.before.lateDays, daysAfter: sequence.after.lateDays, evaluated: sequence.evaluated } });
    if (qualityOut?.headline) {
      const h = qualityOut.headline;
      briefing.push({ code: 'QUALITY', tone: h.verdict === 'NOT_CAPABLE' ? 'warn' : 'good', vars: { firstTime: h.firstTime, rty: h.rty, sigma: h.sigma, cpk: h.cpk, verdict: h.verdict, days: qualityOut.days } });
    }
    if (qualityOut?.model && qualityOut.steps.length) {
      const hot = qualityOut.steps.filter((s) => s.p >= 30);
      const top = qualityOut.drivers[0];
      briefing.push({ code: 'QUALITY_RISK', tone: hot.length ? 'warn' : 'good', vars: { steps: hot.length, units: new Set(hot.map((s) => s.serial)).size, driver: top?.label ?? null, driverAr: top?.labelAr ?? null, driverIsCode: !!top?.code, driverRate: top?.rate ?? null } });
    }
    if (delivery?.proof || qualityOut?.model?.topFifth != null) {
      briefing.push({ code: 'PROOF', tone: 'info', vars: { within1: delivery?.proof?.within1 ?? null, standardWithin1: delivery?.proof?.standard.within1 ?? null, forecasts: delivery?.proof?.forecasts ?? null, topFifth: qualityOut?.model?.topFifth ?? null, checks: qualityOut?.model?.checks ?? null } });
    }

    return {
      generatedAt: new Date(started).toISOString(),
      tookMs: Date.now() - started,
      briefing,
      recommendations: recs,
      delivery,
      sequence,
      quality: qualityOut,
      vision,
      signals,
      may: { plan, quality: qual, schedule: can(user, 'production:plan') },
    };
  }

  // ═════════════════════════════════════════════════════════ quality risk (EL-26)

  /**
   * The chance that a quality step of a unit in work fails the first time.
   *
   * The model learns from every first check the plant has recorded: how often
   * each joint, circuit, test item and gate fails, pulled towards the rate of
   * its kind where the record is short, and shifted by what the unit carries
   * (its family, whether it already failed a check). A step holds several
   * checks, so its chance is the chance that at least one of them fails.
   * Which checks a step holds is read from the units that passed it before.
   */
  private async qualityRisk(factoryId: string) {
    const L = await this.learn(factoryId);
    const { model, rows, labels } = L;

    // what each routing step checks, from the units that went through it
    const stepsSeen = new Map<string, { units: Set<string>; keys: Map<string, { kind: RiskKind; key: string; units: Set<string>; n: number }> }>();
    const doneAt = new Map<string, number>();
    for (const r of rows) {
      if (!r.routingOpId) continue;
      const s = stepsSeen.get(r.routingOpId) ?? { units: new Set<string>(), keys: new Map() };
      s.units.add(r.panelId);
      const id = `${r.kind}|${r.key}`;
      const k = s.keys.get(id) ?? { kind: r.kind, key: r.key, units: new Set<string>(), n: 0 };
      k.units.add(r.panelId);
      k.n++;
      s.keys.set(id, k);
      stepsSeen.set(r.routingOpId, s);
      if (r.operationId) doneAt.set(`${r.operationId}|${id}`, (doneAt.get(`${r.operationId}|${id}`) ?? 0) + 1);
    }

    const units = await this.prisma.panelUnit.findMany({
      where: { factoryId, status: { in: [...IN_WORK] } },
      select: {
        id: true, serialNo: true, status: true,
        productionOrder: { select: { orderNo: true, jobNo: true, family: { select: { code: true } } } },
        panelOperations: { where: { status: { notIn: ['COMPLETED', 'SKIPPED'] } }, select: { id: true, opNo: true, name: true, nameAr: true, clientStep: true, status: true, routingOperationId: true }, orderBy: { opNo: 'asc' } },
      },
      take: 2000,
    });

    const steps: Array<{
      unitId: string; serial: string; jobNo: string | null; orderNo: string; family: string | null; earlier: boolean;
      opId: string; opNo: number; step: string; stepAr: string | null; clientStep: string | null; status: string; kind: RiskKind;
      p: number; checksLeft: number;
      drivers: Array<Label & { kind: RiskKind; key: string; left: number; p: number; rate: number; checks: number; failed: number }>;
    }> = [];
    for (const u of units) {
      const family = u.productionOrder.family?.code ?? null;
      const earlier = L.failedUnits.has(u.id);
      for (const op of u.panelOperations) {
        const seen = stepsSeen.get(op.routingOperationId);
        if (!seen || seen.units.size < 3) continue;
        const ps: number[] = [];
        const drivers: (typeof steps)[number]['drivers'] = [];
        for (const k of seen.keys.values()) {
          if (k.units.size / seen.units.size < 0.5) continue; // a check only some units carried is not expected of this one
          const usual = Math.max(1, Math.round(k.n / k.units.size));
          const left = Math.max(0, usual - (doneAt.get(`${op.id}|${k.kind}|${k.key}`) ?? 0));
          if (!left) continue;
          const pred = model.predict({ kind: k.kind, key: k.key, factors: { family, earlier: earlier ? 'YES' : 'NO' } });
          for (let i = 0; i < left; i++) ps.push(pred.p);
          const own = pred.parts.find((x) => x.why === 'KEY')!;
          drivers.push({ kind: k.kind, key: k.key, ...(labels.get(`${k.kind}|${k.key}`) ?? { label: k.key, code: true }), left, p: round(anyFails(Array(left).fill(pred.p)) * 100, 1), rate: own.checks ? round((own.failed / own.checks) * 100, 1) : 0, checks: own.checks, failed: own.failed });
        }
        if (!ps.length) continue;
        drivers.sort((a, b) => b.p - a.p);
        steps.push({
          unitId: u.id, serial: u.serialNo, jobNo: u.productionOrder.jobNo, orderNo: u.productionOrder.orderNo, family, earlier,
          opId: op.id, opNo: op.opNo, step: op.name, stepAr: op.nameAr, clientStep: op.clientStep, status: op.status, kind: drivers[0].kind,
          p: round(anyFails(ps) * 100, 1), checksLeft: ps.length, drivers: drivers.slice(0, 3),
        });
      }
    }
    steps.sort((a, b) => b.p - a.p || a.opNo - b.opNo);

    // what the model has learned fails most
    const kinds: RiskKind[] = ['TORQUE', 'WIRING', 'IQI', 'TEST', 'FAT'];
    const drivers = kinds
      .flatMap((kind) => model.worst(kind, FACTOR_MIN, 6).map((w) => ({ kind, key: w.key, ...(labels.get(`${kind}|${w.key}`) ?? { label: w.key, code: true }), checks: w.checks, failed: w.failed, rate: round((w.failed / w.checks) * 100, 1), smoothed: round(w.rate * 100, 1) })))
      .sort((a, b) => b.smoothed - a.smoothed)
      .slice(0, 8);

    return { report: L.report, steps: steps.slice(0, 15), drivers, unitsInWork: units.length };
  }

  /** The model of one plant, learned from its history and tested on it; kept for five minutes. */
  private learn(factoryId: string): Promise<Learned> {
    const hit = this.learned.get(factoryId);
    if (hit) return hit;
    const value = this.learnNow(factoryId);
    this.learned.set(factoryId, value);
    value.then(() => setTimeout(() => this.learned.delete(factoryId), 5 * 60_000).unref?.(), () => this.learned.delete(factoryId));
    return value;
  }

  private async learnNow(factoryId: string): Promise<Learned> {
    const [torque, wiring, inspections, tests, fats] = await Promise.all([
      this.prisma.torqueRecord.findMany({
        where: { factoryId, attempt: 1 },
        select: { panelId: true, operationId: true, jointRef: true, result: true, createdAt: true, operation: { select: { routingOperationId: true } } },
        orderBy: { createdAt: 'desc' }, take: HISTORY,
      }),
      this.prisma.wiringCheckRecord.findMany({
        where: { factoryId },
        select: { panelId: true, operationId: true, wireNo: true, circuitType: true, result: true, createdAt: true, operation: { select: { routingOperationId: true } } },
        orderBy: { createdAt: 'desc' }, take: HISTORY,
      }),
      this.prisma.inspection.findMany({
        where: { factoryId, type: 'INTEGRATED', result: { in: ['PASS', 'FAIL'] }, completedAt: { not: null }, panelId: { not: null } },
        select: { panelId: true, operationId: true, result: true, completedAt: true, operation: { select: { routingOperationId: true } } },
        orderBy: { completedAt: 'asc' },
      }),
      this.prisma.testResult.findMany({
        where: { result: { in: ['PASS', 'FAIL'] }, retestOfId: null, testRun: { factoryId, attempt: 1 } },
        select: { result: true, createdAt: true, testPlanItem: { select: { id: true, clause: true, name: true, nameAr: true } }, testRun: { select: { panelId: true, operationId: true, startedAt: true, completedAt: true, operation: { select: { routingOperationId: true } } } } },
        orderBy: { createdAt: 'desc' }, take: HISTORY,
      }),
      this.prisma.fatPanel.findMany({
        where: { fat: { factoryId, round: 1, status: { in: ['PASSED', 'PASSED_WITH_PUNCH', 'FAILED'] }, completedAt: { not: null } } },
        select: { panelId: true, result: true, fat: { select: { completedAt: true, punchItems: { select: { panelId: true } } } } },
      }),
    ]);

    const labels = new Map<string, Label>();
    const rows: Array<Omit<Row, 'factors'>> = [];
    for (const t of torque) {
      rows.push({ kind: 'TORQUE', key: t.jointRef, at: +t.createdAt, failed: t.result === 'FAIL', panelId: t.panelId, operationId: t.operationId, routingOpId: t.operation?.routingOperationId ?? null });
      labels.set(`TORQUE|${t.jointRef}`, { label: t.jointRef, code: false });
    }
    // the first check of a wire is the one that counts; of two records of one instant the failure is the first (the pass is its re-check)
    wiring.sort(firstCheckFirst);
    const seenWire = new Set<string>();
    for (const w of wiring) {
      const id = `${w.panelId}|${w.circuitType}|${w.wireNo}`;
      if (seenWire.has(id)) continue;
      seenWire.add(id);
      rows.push({ kind: 'WIRING', key: w.circuitType, at: +w.createdAt, failed: w.result === 'FAIL', panelId: w.panelId, operationId: w.operationId, routingOpId: w.operation?.routingOperationId ?? null });
      labels.set(`WIRING|${w.circuitType}`, { label: w.circuitType, code: true });
    }
    const inspected = new Set<string>();
    for (const i of inspections) {
      if (inspected.has(i.panelId!)) continue;
      inspected.add(i.panelId!);
      rows.push({ kind: 'IQI', key: 'IQI', at: +i.completedAt!, failed: i.result === 'FAIL', panelId: i.panelId!, operationId: i.operationId, routingOpId: i.operation?.routingOperationId ?? null });
    }
    labels.set('IQI|IQI', { label: 'Integrated quality inspection' });
    for (const r of tests) {
      if (!r.testRun.panelId) continue;
      const item = r.testPlanItem;
      rows.push({ kind: 'TEST', key: item.id, at: +(r.testRun.completedAt ?? r.testRun.startedAt ?? r.createdAt), failed: r.result === 'FAIL', panelId: r.testRun.panelId, operationId: r.testRun.operationId, routingOpId: r.testRun.operation?.routingOperationId ?? null });
      labels.set(`TEST|${item.id}`, { label: `${item.clause ?? ''} ${item.name}`.trim(), labelAr: item.nameAr ? `${item.clause ?? ''} ${item.nameAr}`.trim() : null });
    }
    for (const f of fats) {
      const found = f.fat.punchItems.some((p) => p.panelId === f.panelId || !p.panelId);
      rows.push({ kind: 'FAT', key: 'FAT', at: +f.fat.completedAt!, failed: f.result !== 'PASS' || found, panelId: f.panelId, operationId: null, routingOpId: null });
    }
    labels.set('FAT|FAT', { label: 'First factory acceptance test' });
    rows.sort((a, b) => a.at - b.at);

    const panelIds = [...new Set(rows.map((r) => r.panelId))];
    const families = new Map<string, string | null>();
    for (let i = 0; i < panelIds.length; i += 5000) {
      const part = await this.prisma.panelUnit.findMany({ where: { id: { in: panelIds.slice(i, i + 5000) } }, select: { id: true, productionOrder: { select: { family: { select: { code: true } } } } } });
      for (const p of part) families.set(p.id, p.productionOrder.family?.code ?? null);
    }

    // what was known of the unit when the check was made: its family, and whether it had already failed one
    const failedUnits = new Set<string>();
    const history: Row[] = [];
    for (const r of rows) {
      history.push({ ...r, factors: { family: families.get(r.panelId) ?? null, earlier: failedUnits.has(r.panelId) ? 'YES' : 'NO' } });
      if (r.failed) failedUnits.add(r.panelId);
    }

    const warmUp = Math.min(200, Math.floor(history.length / 4));
    const { report, model } = backtest(history, warmUp);
    const byKind = (['TORQUE', 'WIRING', 'IQI', 'TEST', 'FAT'] as RiskKind[])
      .map((kind) => { const mine = history.filter((r) => r.kind === kind); return { kind, checks: mine.length, failed: mine.filter((r) => r.failed).length }; })
      .filter((k) => k.checks);
    return {
      at: Date.now(), model, rows: history, labels, families, failedUnits,
      report: { ...report, learned: history.length, byKind, from: history.length ? new Date(history[0].at).toISOString() : null, to: history.length ? new Date(history[history.length - 1].at).toISOString() : null },
    };
  }

  // ═════════════════════════════════════════════════════════ vision

  /** What the cameras and the vision models reported in the last 30 days. */
  private async vision(factoryId: string) {
    const since = new Date(Date.now() - 30 * DAY);
    const [cameras, inspections, defects, alerts, openAlerts] = await Promise.all([
      this.prisma.camera.count({ where: { factoryId, isActive: true } }),
      this.prisma.visionInspection.groupBy({ by: ['verdict'], where: { factoryId, createdAt: { gte: since } }, _count: { _all: true } }),
      this.prisma.visionFinding.count({ where: { isDefect: true, inspection: { factoryId, createdAt: { gte: since } } } }),
      this.prisma.safetyAlert.count({ where: { factoryId, createdAt: { gte: since } } }),
      this.prisma.safetyAlert.count({ where: { factoryId, status: { notIn: ['CLOSED', 'FALSE_POSITIVE'] } } }),
    ]);
    return {
      cameras,
      inspections: inspections.reduce((a, r) => a + r._count._all, 0),
      byVerdict: inspections.map((r) => ({ verdict: r.verdict as string, count: r._count._all })),
      defects, alerts, openAlerts,
    };
  }
}
