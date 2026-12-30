import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { word } from '../../common/say';
import { MesCore } from './core.service';
import { type Actor, can, factoryOf, requirePermission } from './common';
import { capability, controlChart, dayIn, dpmo, histogram, pareto, rolledYield, round, sigmaLevel, vitalFew, weekStart, yieldPct } from './quality.stats';

const DAY = 86_400_000;
const PERIODS = [30, 60, 90, 180];

/** The kinds of check the analysis counts, in the order a unit meets them. */
export type CheckKind = 'COPPER' | 'TORQUE' | 'WIRING' | 'IQI' | 'TEST' | 'FAT';
const KINDS: CheckKind[] = ['COPPER', 'TORQUE', 'WIRING', 'IQI', 'TEST', 'FAT'];

/** What a plant pays for an hour of rework and a kilogram of scrapped copper; it sets them, we do not guess them. */
export interface CostRates { labourSarPerHour: number; scrapSarPerKg: number; at?: string; byName?: string; byNameAr?: string }

/** What a group is called. `code` marks a label that is a code of the system (a source, a kind of circuit): the screen shows its word. */
interface Label { key: string; label: string; labelAr?: string | null; code?: boolean }

/** One check that was done, the first time it was done on that unit, joint, wire or test item. */
interface First { kind: CheckKind; at: Date; failed: boolean; opportunities: number; defects: number }

/** One check that failed, with everything it can be grouped by. */
interface Defect { kind: CheckKind; at: Date; panelId: string | null; operationId: string | null; userId: string | null; characteristic: Label }

const NONE: Label = { key: '-', label: 'Not recorded' };

/**
 * Quality analysis (QA-31, QA-32, QA-33): yield, defects per million, Pareto
 * and trend, torque capability and the cost of poor quality. Every figure is
 * counted from the records the plant already keeps at its checks; nothing is
 * typed in for the analysis except the two cost rates.
 */
@Injectable()
export class QualityAnalyticsService {
  constructor(private readonly core: MesCore) {}
  private get prisma() { return this.core.prisma; }

  async analytics(user: Actor, q: { days?: string }) {
    requirePermission(user, 'quality:read');
    return this.build(factoryOf(user), PERIODS.includes(Number(q?.days)) ? Number(q.days) : 30, can(user, 'quality:approve'));
  }

  /** The analysis of one plant over a period, for a caller that has already been checked (the screen above, the AI centre). */
  async build(factoryId: string, days = 30, setRates = false) {
    const factory = await this.prisma.factory.findUniqueOrThrow({ where: { id: factoryId }, select: { timezone: true, settings: true } });
    const timeZone = factory.timezone || 'Asia/Riyadh';
    const to = new Date();
    const from = new Date(+to - days * DAY);
    const before = new Date(+from - days * DAY);
    const inNow = (d: Date) => +d >= +from && +d < +to;
    const inBefore = (d: Date) => +d >= +before && +d < +from;
    const week = (d: Date) => weekStart(dayIn(d, timeZone));

    // ─────────────────────────────────────────── the checks, as the plant recorded them
    const [inspections, torque, wiring, tests, fats, ncrs, reworks, scrap, units] = await Promise.all([
      this.prisma.inspection.findMany({
        where: { factoryId, type: { in: ['INTEGRATED', 'COPPER'] }, result: { in: ['PASS', 'FAIL'] }, completedAt: { not: null } },
        select: { id: true, type: true, panelId: true, copperWorkOrderId: true, operationId: true, inspectorId: true, result: true, completedAt: true },
        orderBy: { completedAt: 'asc' },
      }),
      this.prisma.torqueRecord.findMany({
        where: { factoryId, createdAt: { gte: before, lt: to } },
        select: { id: true, panelId: true, operationId: true, jointRef: true, targetNm: true, toleranceP: true, actualNm: true, result: true, attempt: true, toolId: true, performedById: true, createdAt: true },
        orderBy: { createdAt: 'asc' }, take: 60_000,
      }),
      this.prisma.wiringCheckRecord.findMany({
        where: { factoryId, createdAt: { gte: before, lt: to } },
        select: { panelId: true, operationId: true, wireNo: true, circuitType: true, result: true, markerOk: true, checkedById: true, createdAt: true },
        orderBy: { createdAt: 'asc' }, take: 60_000,
      }),
      this.prisma.testResult.findMany({
        where: { result: { in: ['PASS', 'FAIL'] }, testRun: { factoryId, OR: [{ completedAt: { gte: before, lt: to } }, { completedAt: null, startedAt: { gte: before, lt: to } }] } },
        select: { result: true, retestOfId: true, recordedById: true, createdAt: true, testPlanItem: { select: { id: true, clause: true, name: true, nameAr: true } }, testRun: { select: { id: true, panelId: true, operationId: true, attempt: true, status: true, startedAt: true, completedAt: true } } },
        take: 60_000,
      }),
      this.prisma.fatPanel.findMany({
        where: { fat: { factoryId, round: 1, status: { in: ['PASSED', 'PASSED_WITH_PUNCH', 'FAILED'] }, completedAt: { gte: before, lt: to } } },
        select: { panelId: true, result: true, fat: { select: { id: true, completedAt: true, leadId: true, punchItems: { select: { panelId: true, category: true, department: true, description: true } } } } },
      }),
      this.prisma.ncr.findMany({
        where: { factoryId, status: { not: 'CANCELLED' }, OR: [{ createdAt: { gte: before, lt: to } }, { status: { notIn: ['CLOSED'] } }, { closedAt: { gte: before, lt: to } }] },
        select: {
          id: true, ncrNo: true, source: true, severity: true, status: true, disposition: true, createdAt: true, closedAt: true, costSar: true, panelId: true, operationId: true,
          defectCode: { select: { code: true, name: true, nameAr: true } }, supplier: { select: { code: true, name: true, nameAr: true } },
        },
      }),
      this.prisma.reworkOrder.findMany({
        where: { factoryId, status: { not: 'CANCELLED' }, createdAt: { gte: before, lt: to } },
        select: { reworkNo: true, panelId: true, labourMinutes: true, materialCostSar: true, createdAt: true, ncr: { select: { defectCode: { select: { code: true, name: true, nameAr: true } } } } },
      }),
      this.prisma.scrapRequest.findMany({
        where: { factoryId, kind: { in: ['SCRAP', 'REJECTED_PIECE'] }, status: { in: ['APPROVED', 'COMPLETED'] }, createdAt: { gte: before, lt: to } },
        select: { kind: true, weightKg: true, createdAt: true, panelId: true, productionOrderId: true, reasonCode: { select: { code: true, name: true, nameAr: true } }, cwo: { select: { jobNo: true } }, productionOrder: { select: { jobNo: true, orderNo: true } } },
      }),
      this.prisma.panelUnit.count({ where: { factoryId, OR: [{ testedAt: { gte: from, lt: to } }, { testedAt: null, shippedAt: { gte: from, lt: to } }] } }),
    ]);

    // ─────────────────────────────────────────── first time right, and what failed
    const firsts: First[] = [];
    const defects: Defect[] = [];

    // Inspections: the first one of a unit (integrated) or of a copper work order decides its yield.
    const seenInspection = new Set<string>();
    const firstInspections: typeof inspections = [];
    for (const i of inspections) {
      const key = i.type === 'INTEGRATED' ? i.panelId : i.copperWorkOrderId;
      if (!key || seenInspection.has(`${i.type}:${key}`)) continue;
      seenInspection.add(`${i.type}:${key}`);
      if (+i.completedAt! >= +before) firstInspections.push(i);
    }
    const windowInspections = inspections.filter((i) => +i.completedAt! >= +before);
    const items = windowInspections.length
      ? await this.prisma.inspectionResult.findMany({ where: { inspectionId: { in: windowInspections.map((i) => i.id) }, result: { in: ['PASS', 'FAIL'] } }, select: { inspectionId: true, fieldKey: true, label: true, result: true } })
      : [];
    const itemsOf = new Map<string, { all: number; failed: number }>();
    const inspectionById = new Map(windowInspections.map((i) => [i.id, i]));
    for (const it of items) {
      const c = itemsOf.get(it.inspectionId) ?? { all: 0, failed: 0 };
      c.all++;
      if (it.result === 'FAIL') {
        c.failed++;
        const insp = inspectionById.get(it.inspectionId)!;
        defects.push({ kind: insp.type === 'COPPER' ? 'COPPER' : 'IQI', at: insp.completedAt!, panelId: insp.panelId, operationId: insp.operationId, userId: insp.inspectorId, characteristic: { key: `I:${it.fieldKey}`, label: it.label ?? it.fieldKey } });
      }
      itemsOf.set(it.inspectionId, c);
    }
    for (const i of firstInspections) {
      const c = itemsOf.get(i.id) ?? { all: 1, failed: i.result === 'FAIL' ? 1 : 0 };
      firsts.push({ kind: i.type === 'COPPER' ? 'COPPER' : 'IQI', at: i.completedAt!, failed: i.result === 'FAIL', opportunities: Math.max(c.all, 1), defects: c.failed || (i.result === 'FAIL' ? 1 : 0) });
    }

    // Torque: the first reading of a joint; every reading out of tolerance is a defect found.
    for (const t of torque) {
      if (t.attempt === 1) firsts.push({ kind: 'TORQUE', at: t.createdAt, failed: t.result === 'FAIL', opportunities: 1, defects: t.result === 'FAIL' ? 1 : 0 });
      if (t.result === 'FAIL') defects.push({ kind: 'TORQUE', at: t.createdAt, panelId: t.panelId, operationId: t.operationId, userId: t.performedById, characteristic: { key: `J:${t.jointRef}`, label: t.jointRef } });
    }

    // Wiring: the first check of a wire or link. Of two records of one instant the failure is the first: the pass is its re-check.
    wiring.sort((a, b) => +a.createdAt - +b.createdAt || Number(b.result === 'FAIL') - Number(a.result === 'FAIL'));
    const seenWire = new Set<string>();
    for (const w of wiring) {
      const key = `${w.panelId}:${w.circuitType}:${w.wireNo}`;
      const bad = w.result === 'FAIL';
      if (!seenWire.has(key)) {
        seenWire.add(key);
        firsts.push({ kind: 'WIRING', at: w.createdAt, failed: bad, opportunities: 1, defects: bad ? 1 : 0 });
      }
      if (bad) defects.push({ kind: 'WIRING', at: w.createdAt, panelId: w.panelId, operationId: w.operationId, userId: w.checkedById, characteristic: w.markerOk ? { key: `W:${w.circuitType}`, label: w.circuitType, code: true } : { key: 'W:MARKER', label: 'Wire marker wrong or missing' } });
    }

    // Routine tests: a unit's first run decides its yield; each test item is an opportunity.
    const runs = new Map<string, { at: Date; attempt: number; failed: boolean; items: number; bad: number }>();
    for (const r of tests) {
      const at = r.testRun.completedAt ?? r.testRun.startedAt ?? r.createdAt;
      const bad = r.result === 'FAIL';
      if (r.testRun.attempt === 1 && !r.retestOfId) {
        const run = runs.get(r.testRun.id) ?? { at, attempt: 1, failed: false, items: 0, bad: 0 };
        run.items++;
        if (bad) { run.bad++; run.failed = true; }
        runs.set(r.testRun.id, run);
      }
      if (bad) defects.push({ kind: 'TEST', at, panelId: r.testRun.panelId, operationId: r.testRun.operationId, userId: r.recordedById, characteristic: { key: `T:${r.testPlanItem.id}`, label: `${r.testPlanItem.clause} ${r.testPlanItem.name}`.trim(), labelAr: r.testPlanItem.nameAr ? `${r.testPlanItem.clause} ${r.testPlanItem.nameAr}`.trim() : null } });
    }
    for (const run of runs.values()) firsts.push({ kind: 'TEST', at: run.at, failed: run.failed, opportunities: run.items, defects: run.bad });

    // FAT-1: a unit is right first time when it passed with no finding on it.
    for (const f of fats) {
      const at = f.fat.completedAt!;
      const found = f.fat.punchItems.filter((p) => p.panelId === f.panelId || !p.panelId);
      const bad = f.result !== 'PASS' || found.length > 0;
      firsts.push({ kind: 'FAT', at, failed: bad, opportunities: 1, defects: bad ? 1 : 0 });
      for (const p of found.filter((x) => x.panelId === f.panelId)) defects.push({ kind: 'FAT', at, panelId: f.panelId, operationId: null, userId: f.fat.leadId, characteristic: p.category === 'A' ? { key: 'F:A', label: 'FAT finding, category A' } : p.category === 'B' ? { key: 'F:B', label: 'FAT finding, category B' } : { key: 'F', label: 'FAT finding' } });
    }

    // ─────────────────────────────────────────── per kind of check
    const tally = (rows: First[]) => {
      const total = rows.length;
      const failed = rows.filter((r) => r.failed).length;
      const opportunities = rows.reduce((a, r) => a + r.opportunities, 0);
      const bad = rows.reduce((a, r) => a + r.defects, 0);
      return { total, failed, fpy: yieldPct(total - failed, total), opportunities, defects: bad, dpmo: dpmo(bad, opportunities) };
    };
    const now = firsts.filter((f) => inNow(f.at));
    const prev = firsts.filter((f) => inBefore(f.at));
    const checks = KINDS.map((kind) => ({ kind, ...tally(now.filter((f) => f.kind === kind)), previous: tally(prev.filter((f) => f.kind === kind)).fpy }));
    const all = tally(now);
    const allBefore = tally(prev);
    const stage = (k: CheckKind) => checks.find((c) => c.kind === k)!;
    const stages = (['IQI', 'TEST', 'FAT'] as CheckKind[]).map((k) => ({ kind: k, value: stage(k).fpy, total: stage(k).total }));
    const stagesBefore = (['IQI', 'TEST', 'FAT'] as CheckKind[]).map((k) => tally(prev.filter((f) => f.kind === k)).fpy);

    // ─────────────────────────────────────────── week by week
    const weeks = new Map<string, { week: string; checks: number; failed: number; opportunities: number; defects: number; ncrs: number; closed: number }>();
    for (let d = +from; d < +to + 7 * DAY; d += DAY) {
      const w = week(new Date(Math.min(d, +to - 1)));
      if (!weeks.has(w)) weeks.set(w, { week: w, checks: 0, failed: 0, opportunities: 0, defects: 0, ncrs: 0, closed: 0 });
    }
    for (const f of now) {
      const w = weeks.get(week(f.at));
      if (!w) continue;
      w.checks++;
      if (f.failed) w.failed++;
      w.opportunities += f.opportunities;
      w.defects += f.defects;
    }
    const ncrNow = ncrs.filter((n) => inNow(n.createdAt));
    for (const n of ncrNow) { const w = weeks.get(week(n.createdAt)); if (w) w.ncrs++; }
    for (const n of ncrs) if (n.closedAt && inNow(n.closedAt)) { const w = weeks.get(week(n.closedAt)); if (w) w.closed++; }
    const trend = [...weeks.values()].sort((a, b) => a.week.localeCompare(b.week)).map((w) => ({ ...w, fpy: yieldPct(w.checks - w.failed, w.checks), dpmo: dpmo(w.defects, w.opportunities) }));

    // ─────────────────────────────────────────── Pareto: what, where, which product, which supplier, which crew
    const defectsNow = defects.filter((d) => inNow(d.at));
    const panelIds = [...new Set([...defectsNow.map((d) => d.panelId), ...ncrNow.map((n) => n.panelId), ...reworks.map((r) => r.panelId), ...scrap.map((s) => s.panelId)].filter((x): x is string => !!x))];
    const opIds = [...new Set([...defectsNow.map((d) => d.operationId), ...ncrNow.map((n) => n.operationId)].filter((x): x is string => !!x))];
    const userIds = [...new Set(defectsNow.map((d) => d.userId).filter((x): x is string => !!x))];
    const [panels, ops, crews] = await Promise.all([
      panelIds.length ? this.prisma.panelUnit.findMany({ where: { id: { in: panelIds } }, select: { id: true, serialNo: true, productionOrder: { select: { orderNo: true, jobNo: true, family: { select: { code: true, name: true, nameAr: true } } } } } }) : [],
      opIds.length ? this.prisma.panelOperation.findMany({ where: { id: { in: opIds } }, select: { id: true, name: true, nameAr: true, clientStep: true, opNo: true } }) : [],
      userIds.length ? this.prisma.employee.findMany({ where: { userId: { in: userIds } }, select: { userId: true, teamMembers: { where: { toDate: null }, select: { team: { select: { code: true, name: true } } }, take: 1 } } }) : [],
    ]);
    const panelOf = new Map(panels.map((p) => [p.id, p]));
    const opOf = new Map(ops.map((o) => [o.id, o]));
    const crewOf = new Map(crews.map((c) => [c.userId!, c.teamMembers[0]?.team]));
    const familyLabel = (panelId: string | null): Label => {
      const f = panelId ? panelOf.get(panelId)?.productionOrder.family : null;
      return f ? { key: f.code, label: f.name, labelAr: f.nameAr } : NONE;
    };
    const stepLabel = (operationId: string | null, kind?: CheckKind): Label => {
      const o = operationId ? opOf.get(operationId) : null;
      if (o) return { key: o.clientStep ?? o.name, label: o.name, labelAr: o.nameAr };
      return kind === 'FAT' ? { key: 'FAT', label: 'Factory acceptance test' } : NONE;
    };
    const crewLabel = (userId: string | null): Label => {
      const t = userId ? crewOf.get(userId) : null;
      return t ? { key: t.code, label: t.name } : NONE;
    };
    const group = <T>(rows: T[], by: (r: T) => Label, top = 8) => {
      const m = new Map<string, { item: Label; count: number }>();
      for (const r of rows) {
        const l = by(r);
        const e = m.get(l.key) ?? { item: l, count: 0 };
        e.count++;
        m.set(l.key, e);
      }
      const p = pareto([...m.values()], top, { key: '+', label: 'Others' } as Label);
      return { total: rows.length, vitalFew: vitalFew(p), rows: p.map((r) => ({ ...r.item, count: r.count, share: r.share, cumulative: r.cumulative })) };
    };
    const paretoOf = {
      ncrCode: group(ncrNow, (n) => (n.defectCode ? { key: n.defectCode.code, label: n.defectCode.name, labelAr: n.defectCode.nameAr } : { key: '-', label: 'No defect code' })),
      ncrSource: group(ncrNow, (n) => ({ key: n.source, label: n.source, code: true })),
      ncrSupplier: group(ncrNow.filter((n) => n.supplier), (n) => ({ key: n.supplier!.code, label: n.supplier!.name, labelAr: n.supplier!.nameAr })),
      ncrFamily: group(ncrNow, (n) => familyLabel(n.panelId)),
      checkKind: group(defectsNow, (d) => ({ key: d.kind, label: d.kind, code: true })),
      step: group(defectsNow, (d) => stepLabel(d.operationId, d.kind)),
      family: group(defectsNow, (d) => familyLabel(d.panelId)),
      crew: group(defectsNow, (d) => crewLabel(d.userId)),
      characteristic: group(defectsNow, (d) => d.characteristic),
    };

    // ─────────────────────────────────────────── torque: is the process capable?
    const torqueNow = torque.filter((t) => inNow(t.createdAt) && t.targetNm > 0);
    const firstReadings = torqueNow.filter((t) => t.attempt === 1);
    const tolerances = new Map<number, number>();
    for (const t of firstReadings) tolerances.set(t.toleranceP, (tolerances.get(t.toleranceP) ?? 0) + 1);
    const tolerance = [...tolerances.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
    // Deviation from the target in percent of the target; a joint with another tolerance is scaled to the common one.
    const deviation = (t: (typeof torque)[number]) => ((t.actualNm - t.targetNm) / t.targetNm) * 100 * (tolerance / (t.toleranceP || tolerance));
    const values = firstReadings.map(deviation);
    const tools = await this.prisma.tool.findMany({ where: { factoryId, id: { in: [...new Set(torqueNow.map((t) => t.toolId).filter((x): x is string => !!x))] } }, select: { id: true, assetNo: true, name: true, calibrationDue: true, calibrationStatus: true } });
    const byTool = tools.map((tool) => {
      const mine = firstReadings.filter((t) => t.toolId === tool.id);
      const cap = capability(mine.map(deviation), -tolerance, tolerance);
      return { id: tool.id, assetNo: tool.assetNo, name: tool.name, calibrationDue: tool.calibrationDue, calibrationStatus: tool.calibrationStatus, readings: mine.length, failed: mine.filter((t) => t.result === 'FAIL').length, ...cap };
    }).sort((a, b) => (a.cpk ?? 9) - (b.cpk ?? 9));
    const joints = new Map<string, { joint: string; readings: number; failed: number }>();
    for (const t of firstReadings) {
      const j = joints.get(t.jointRef) ?? { joint: t.jointRef, readings: 0, failed: 0 };
      j.readings++;
      if (t.result === 'FAIL') j.failed++;
      joints.set(t.jointRef, j);
    }
    const lastReadings = firstReadings.slice(-120);
    const chart = controlChart(lastReadings.map(deviation));
    const serials = new Map((await this.prisma.panelUnit.findMany({ where: { id: { in: [...new Set(lastReadings.map((t) => t.panelId))] } }, select: { id: true, serialNo: true } })).map((p) => [p.id, p.serialNo]));
    const torqueOut = {
      tolerance,
      overall: capability(values, -tolerance, tolerance),
      failed: firstReadings.filter((t) => t.result === 'FAIL').length,
      histogram: values.length ? histogram(values, -1.5 * tolerance, 1.5 * tolerance, 24) : [],
      tools: byTool,
      joints: [...joints.values()].filter((j) => j.failed > 0).sort((a, b) => b.failed - a.failed).slice(0, 8).map((j) => ({ ...j, rate: round((j.failed / j.readings) * 100) })),
      chart: chart ? {
        ...chart,
        points: lastReadings.map((t, i) => ({ at: t.createdAt, value: round(deviation(t), 2), joint: t.jointRef, serial: serials.get(t.panelId) ?? '', tool: tools.find((x) => x.id === t.toolId)?.assetNo ?? '', flag: chart.beyond.includes(i) ? 'BEYOND' : chart.runs.includes(i) ? 'RUN' : null })),
      } : null,
    };

    // ─────────────────────────────────────────── cost of poor quality
    const rates = ratesOf(factory.settings);
    // Each record is priced on its own and the sums follow, so a line, a cause and a job never differ by a rounding.
    const labourSar = (r: (typeof reworks)[number]) => (rates ? ((r.labourMinutes ?? 0) / 60) * rates.labourSarPerHour : 0);
    const scrapSar = (s: (typeof scrap)[number]) => (rates ? (s.weightKg ?? 0) * rates.scrapSarPerKg : 0);
    const cost = (rows: { rw: typeof reworks; sc: typeof scrap; nc: typeof ncrs }) => {
      const hours = rows.rw.reduce((a, r) => a + (r.labourMinutes ?? 0), 0) / 60;
      const material = rows.rw.reduce((a, r) => a + Number(r.materialCostSar ?? 0), 0);
      const kg = rows.sc.reduce((a, s) => a + (s.weightKg ?? 0), 0);
      const direct = rows.nc.reduce((a, n) => a + Number(n.costSar ?? 0), 0);
      const lines = [
        { code: 'REWORK_LABOUR', quantity: round(hours), unit: 'h', sar: rates ? round(rows.rw.reduce((a, r) => a + labourSar(r), 0), 0) : null },
        { code: 'REWORK_MATERIAL', quantity: null, unit: null, sar: round(material, 0) },
        { code: 'SCRAP', quantity: round(kg), unit: 'kg', sar: rates ? round(rows.sc.reduce((a, s) => a + scrapSar(s), 0), 0) : null },
        { code: 'NCR_DIRECT', quantity: null, unit: null, sar: round(direct, 0) },
      ];
      return { lines, total: rates ? lines.reduce((a, l) => a + (l.sar ?? 0), 0) : null };
    };
    const rwNow = reworks.filter((r) => inNow(r.createdAt));
    const scNow = scrap.filter((s) => inNow(s.createdAt));
    const costNow = cost({ rw: rwNow, sc: scNow, nc: ncrNow });
    const costBefore = cost({ rw: reworks.filter((r) => inBefore(r.createdAt)), sc: scrap.filter((s) => inBefore(s.createdAt)), nc: ncrs.filter((n) => inBefore(n.createdAt)) });
    const sarOf = { rework: (r: (typeof reworks)[number]) => labourSar(r) + Number(r.materialCostSar ?? 0), scrap: scrapSar };
    const sum = (m: Map<string, { item: Label; sar: number }>, l: Label, sar: number) => { if (!sar) return; const e = m.get(l.key) ?? { item: l, sar: 0 }; e.sar += sar; m.set(l.key, e); };
    const byJob = new Map<string, { item: Label; sar: number }>();
    const byCause = new Map<string, { item: Label; sar: number }>();
    const byWeek = new Map<string, number>();
    const jobOfPanel = (id: string | null): Label => { const o = id ? panelOf.get(id)?.productionOrder : null; return o ? { key: o.jobNo ?? o.orderNo, label: o.jobNo ?? o.orderNo } : NONE; };
    for (const r of rwNow) {
      const sar = sarOf.rework(r);
      sum(byJob, jobOfPanel(r.panelId), sar);
      sum(byCause, r.ncr?.defectCode ? { key: r.ncr.defectCode.code, label: r.ncr.defectCode.name, labelAr: r.ncr.defectCode.nameAr } : { key: 'REWORK', label: 'Rework with no defect code' }, sar);
      byWeek.set(week(r.createdAt), (byWeek.get(week(r.createdAt)) ?? 0) + sar);
    }
    for (const s of scNow) {
      const sar = sarOf.scrap(s);
      const job = s.cwo?.jobNo ?? s.productionOrder?.jobNo ?? s.productionOrder?.orderNo;
      sum(byJob, job ? { key: job, label: job } : jobOfPanel(s.panelId), sar);
      sum(byCause, s.reasonCode ? { key: s.reasonCode.code, label: s.reasonCode.name, labelAr: s.reasonCode.nameAr } : { key: s.kind, label: s.kind === 'REJECTED_PIECE' ? 'Rejected copper piece' : 'Scrap' }, sar);
      byWeek.set(week(s.createdAt), (byWeek.get(week(s.createdAt)) ?? 0) + sar);
    }
    for (const n of ncrNow) {
      const sar = Number(n.costSar ?? 0);
      sum(byJob, jobOfPanel(n.panelId), sar);
      sum(byCause, n.defectCode ? { key: n.defectCode.code, label: n.defectCode.name, labelAr: n.defectCode.nameAr } : { key: '-', label: 'No defect code' }, sar);
      byWeek.set(week(n.createdAt), (byWeek.get(week(n.createdAt)) ?? 0) + sar);
    }
    const ranked = (m: Map<string, { item: Label; sar: number }>) => [...m.values()].sort((a, b) => b.sar - a.sar).slice(0, 8).map((e) => ({ ...e.item, sar: round(e.sar, 0) }));

    // ─────────────────────────────────────────── the NCRs themselves
    const openNcr = ncrs.filter((n) => n.status !== 'CLOSED');
    const closedNow = ncrs.filter((n) => n.closedAt && inNow(n.closedAt));
    const closeDays = closedNow.map((n) => (+n.closedAt! - +n.createdAt) / DAY);
    const age = (n: (typeof ncrs)[number]) => (+to - +n.createdAt) / DAY;
    const buckets = [{ code: '0-7', lo: 0, hi: 7 }, { code: '8-14', lo: 7, hi: 14 }, { code: '15-30', lo: 14, hi: 30 }, { code: '30+', lo: 30, hi: Infinity }];

    return {
      generatedAt: to, days, from, to, timeZone,
      headline: {
        rty: { value: rolledYield(stages.map((s) => s.value)), previous: rolledYield(stagesBefore), stages },
        firstTime: { value: all.fpy, previous: allBefore.fpy, passed: all.total - all.failed, total: all.total },
        dpmo: { value: all.dpmo, previous: allBefore.dpmo, defects: all.defects, opportunities: all.opportunities, sigma: sigmaLevel(all.dpmo) },
        ncr: {
          raised: ncrNow.length, previous: ncrs.filter((n) => inBefore(n.createdAt)).length, open: openNcr.length, closed: closedNow.length,
          avgCloseDays: closeDays.length ? round(closeDays.reduce((a, d) => a + d, 0) / closeDays.length) : null,
          overdue: openNcr.filter((n) => age(n) > 14).length,
        },
        copq: { total: costNow.total, previous: costBefore.total, units, perUnit: costNow.total != null && units ? round(costNow.total / units, 0) : null },
        torque: { cpk: torqueOut.overall.cpk, verdict: torqueOut.overall.verdict, readings: torqueOut.overall.n },
      },
      checks,
      trend,
      pareto: paretoOf,
      torque: torqueOut,
      copq: {
        rates, lines: costNow.lines, total: costNow.total,
        byWeek: trend.map((w) => ({ week: w.week, sar: round(byWeek.get(w.week) ?? 0, 0) })),
        byJob: ranked(byJob), byCause: ranked(byCause),
        recorded: { reworks: rwNow.length, withTime: rwNow.filter((r) => r.labourMinutes != null).length, scrapRequests: scNow.length, ncrsWithCost: ncrNow.filter((n) => n.costSar != null).length },
      },
      ncrs: {
        open: buckets.map((b) => ({ code: b.code, count: openNcr.filter((n) => age(n) >= b.lo && age(n) < b.hi).length })),
        bySeverity: (['CRITICAL', 'MAJOR', 'MINOR'] as const).map((s) => ({ severity: s, count: ncrNow.filter((n) => n.severity === s).length })),
        byDisposition: [...new Set(ncrNow.map((n) => n.disposition ?? 'NONE'))].map((d) => ({ disposition: d, count: ncrNow.filter((n) => (n.disposition ?? 'NONE') === d).length })).sort((a, b) => b.count - a.count),
      },
      may: { setRates },
    };
  }

  /** The two rates the cost of poor quality is counted with; the quality manager sets them. */
  async saveRates(user: Actor, body: { labourSarPerHour?: unknown; scrapSarPerKg?: unknown }) {
    requirePermission(user, 'quality:approve');
    const factoryId = factoryOf(user);
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100_000 ? Math.round(v * 100) / 100 : null);
    const labour = num(body?.labourSarPerHour);
    const kg = num(body?.scrapSarPerKg);
    if (labour == null || kg == null) throw new BadRequestException(word('Give both rates as numbers: the cost of an hour of rework and of a kilogram of scrapped copper'));
    const factory = await this.prisma.factory.findUniqueOrThrow({ where: { id: factoryId }, select: { settings: true } });
    const settings = (factory.settings && typeof factory.settings === 'object' && !Array.isArray(factory.settings) ? factory.settings : {}) as Record<string, unknown>;
    const quality = (settings.quality && typeof settings.quality === 'object' ? settings.quality : {}) as Record<string, unknown>;
    const me = await this.prisma.user.findUnique({ where: { id: user.id }, select: { name: true, nameAr: true } });
    const cost: CostRates = { labourSarPerHour: labour, scrapSarPerKg: kg, at: new Date().toISOString(), byName: me?.name ?? undefined, byNameAr: me?.nameAr ?? undefined };
    await this.prisma.factory.update({ where: { id: factoryId }, data: { settings: { ...settings, quality: { ...quality, cost } } as unknown as Prisma.InputJsonValue } });
    await this.prisma.auditLog.create({ data: { factoryId, userId: user.id, action: 'QUALITY_COST_RATES', module: 'quality', entityType: 'Factory', entityId: factoryId, oldValues: (quality.cost ?? null) as Prisma.InputJsonValue, newValues: cost as unknown as Prisma.InputJsonValue } });
    return { ok: true, rates: cost };
  }
}

/** The cost rates a plant has set, or none: no rate is assumed for it. */
export function ratesOf(settings: unknown): CostRates | null {
  const c = (settings as { quality?: { cost?: Partial<CostRates> } } | null)?.quality?.cost;
  if (!c || typeof c.labourSarPerHour !== 'number' || typeof c.scrapSarPerKg !== 'number') return null;
  return { labourSarPerHour: c.labourSarPerHour, scrapSarPerKg: c.scrapSarPerKg, at: c.at, byName: c.byName, byNameAr: c.byNameAr };
}
