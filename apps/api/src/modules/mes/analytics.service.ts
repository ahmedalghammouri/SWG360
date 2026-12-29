import { BadRequestException, Injectable } from '@nestjs/common';
import type { Department, KpiDirection } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { type Actor, factoryOf, requirePermission, round1 } from './common';
import { KPI_CATALOG, type KpiDef } from './kpi.catalog';
import { OeeService } from './oee.service';
import { reportWorkbook } from './report.excel';
import { presentReport, type PresentedReport } from './report.present';

type Val = { value: number | null; numerator?: number | null; denominator?: number | null; note?: string };
const pct = (n: number, d: number): Val => ({ value: d ? round1((n / d) * 100) : null, numerator: n, denominator: d });
const DAY = 86400000;
const WIP = ['RELEASED', 'KITTED', 'IN_ASSEMBLY', 'INSPECTED', 'IN_TEST', 'ON_HOLD', 'TESTED', 'FAT_PASSED'] as const;
const SHIFT_MIN: Record<string, number> = { MECHANICAL: 540, ELECTRICAL: 540, COPPER: 540, QUALITY: 540, SHIPPING: 540 };

/** Working days (Sunday to Thursday) between two dates. */
export function workDays(from: Date, to: Date) {
  let n = 0;
  for (let t = new Date(from); t < to; t = new Date(+t + DAY)) if (t.getDay() <= 4) n++;
  return Math.max(n, 1);
}

export function kpiStatus(value: number | null, target: number | null, direction: KpiDirection) {
  if (value == null) return 'NO_DATA';
  if (target == null) return 'NO_TARGET';
  if (direction === 'LOWER_BETTER') return value <= target ? 'ON_TARGET' : 'OFF_TARGET';
  if (direction === 'HIGHER_BETTER') return value >= target ? 'ON_TARGET' : 'OFF_TARGET';
  return Math.abs(value - target) <= Math.abs(target) * 0.05 ? 'ON_TARGET' : 'OFF_TARGET';
}

interface ReportCol { key: string; label: string }
export interface Report { code: string; title: string; titleAr: string; frequency: string; from: string; to: string; columns: ReportCol[]; rows: Array<Record<string, unknown>>; summary?: Record<string, unknown> }

export const REPORTS: Array<{ code: string; title: string; titleAr: string; frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'ON_DEMAND'; days: number }> = [
  { code: 'daily-production', title: 'Daily Production Report', titleAr: 'تقرير الإنتاج اليومي', frequency: 'DAILY', days: 1 },
  { code: 'shift', title: 'Shift Report', titleAr: 'تقرير الوردية', frequency: 'DAILY', days: 1 },
  { code: 'downtime', title: 'Downtime Report', titleAr: 'تقرير التوقفات', frequency: 'DAILY', days: 1 },
  { code: 'oee', title: 'OEE Report', titleAr: 'تقرير الفعالية الكلية (OEE)', frequency: 'WEEKLY', days: 7 },
  { code: 'material-consumption', title: 'Material Consumption Report', titleAr: 'تقرير استهلاك المواد', frequency: 'DAILY', days: 1 },
  { code: 'operator-productivity', title: 'Operator Productivity Report', titleAr: 'تقرير إنتاجية المشغلين', frequency: 'DAILY', days: 1 },
  { code: 'rework', title: 'Rework Report', titleAr: 'تقرير إعادة العمل', frequency: 'DAILY', days: 1 },
  { code: 'short-material', title: 'Short Material Report', titleAr: 'تقرير نقص المواد', frequency: 'ON_DEMAND', days: 30 },
  { code: 'weekly-production', title: 'Weekly Production Summary', titleAr: 'ملخص الإنتاج الأسبوعي', frequency: 'WEEKLY', days: 7 },
  { code: 'machine-utilization', title: 'Machine Utilization Report', titleAr: 'تقرير استغلال الماكينات', frequency: 'WEEKLY', days: 7 },
  { code: 'capacity-utilization', title: 'Capacity Utilization Report', titleAr: 'تقرير استغلال الطاقة', frequency: 'WEEKLY', days: 7 },
  { code: 'delayed-orders', title: 'Delayed Orders Report', titleAr: 'تقرير الأوامر المتأخرة', frequency: 'WEEKLY', days: 7 },
  { code: 'monthly-production', title: 'Monthly Production Performance Report', titleAr: 'تقرير أداء الإنتاج الشهري', frequency: 'MONTHLY', days: 30 },
  { code: 'inventory-consumption', title: 'Inventory Consumption Report', titleAr: 'تقرير استهلاك المخزون', frequency: 'MONTHLY', days: 30 },
  { code: 'quality-summary', title: 'Quality Performance Summary', titleAr: 'ملخص أداء الجودة', frequency: 'MONTHLY', days: 30 },
  { code: 'delivery-performance', title: 'Delivery Performance Report', titleAr: 'تقرير أداء التسليم', frequency: 'MONTHLY', days: 30 },
  { code: 'orders-summary', title: 'Orders Summary', titleAr: 'ملخص أوامر الإنتاج', frequency: 'MONTHLY', days: 30 },
];

/**
 * KPIs, dashboards, reports and Phase-2 insights from one set of records.
 * Every figure is computed from what the floor recorded; a KPI with no data
 * is null, never 0. Calculations follow the client's "MES Calculation"
 * column; where the client leaves a choice, the formula text says which.
 */
@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService, private readonly oee: OeeService) {}

  private range(q: { from?: string; to?: string }, days = 30) {
    const to = q.to ? new Date(q.to) : new Date();
    const from = q.from ? new Date(q.from) : new Date(+to - days * DAY);
    if (isNaN(+from) || isNaN(+to) || from >= to) throw new BadRequestException('Invalid period');
    return { from, to };
  }

  // ═════════════════════════════════════════════════════════ calculators

  private async deptOps(factoryId: string, dept: Department, from: Date, to: Date) {
    return this.prisma.panelOperation.findMany({
      where: { factoryId, department: dept, status: 'COMPLETED', completedAt: { gte: from, lt: to } },
      select: { id: true, panelId: true, stdMinutes: true, actualMinutes: true, startedAt: true, completedAt: true, approvalStatus: true },
    });
  }

  private async labour(factoryId: string, dept: Department | null, from: Date, to: Date) {
    const rows = await this.prisma.operationLabour.groupBy({
      by: ['type'], where: { factoryId, startAt: { gte: from, lt: to }, ...(dept ? { operation: { department: dept } } : {}) }, _sum: { minutes: true },
    });
    const m = (t: string) => Number(rows.find((r) => r.type === t)?._sum.minutes ?? 0);
    return { direct: m('DIRECT'), waiting: m('WAITING'), rework: m('REWORK'), indirect: m('INDIRECT') };
  }

  private async iqiFirst(factoryId: string, from: Date, to: Date) {
    const all = await this.prisma.inspection.findMany({ where: { factoryId, type: 'INTEGRATED', result: { in: ['PASS', 'FAIL'] } }, select: { panelId: true, result: true, completedAt: true }, orderBy: { completedAt: 'asc' } });
    const first = new Map<string, { result: string; at: Date | null }>();
    for (const i of all) if (i.panelId && !first.has(i.panelId)) first.set(i.panelId, { result: i.result, at: i.completedAt });
    const inPeriod = [...first.entries()].filter(([, v]) => v.at && v.at >= from && v.at < to);
    return { total: inPeriod.length, passed: inPeriod.filter(([, v]) => v.result === 'PASS').length, panels: inPeriod.map(([k]) => k) };
  }

  private async copperRun(factoryId: string, from: Date, to: Date) {
    const ops = await this.prisma.copperOperation.findMany({
      where: { factoryId, completedAt: { gte: from, lt: to }, status: 'COMPLETED' },
      select: { machineId: true, actualMinutes: true, stdMinutes: true, qtyDone: true, qtyRejected: true, type: true, machine: { select: { idealCycleMin: true } } },
    });
    const machines = await this.prisma.machine.findMany({ where: { factoryId, department: 'COPPER', isActive: true, status: { not: 'RETIRED' } } });
    const downs = await this.prisma.machineDowntime.findMany({ where: { factoryId, startAt: { gte: from, lt: to }, machine: { department: 'COPPER' } }, select: { kind: true, minutes: true, startAt: true, endAt: true, machineId: true } });
    const dmin = (d: (typeof downs)[number]) => d.minutes ?? (d.endAt ? (+d.endAt - +d.startAt) / 60000 : (Math.min(Date.now(), +to) - +d.startAt) / 60000);
    const days = workDays(from, to);
    const available = machines.reduce((a, m) => a + m.plannedHoursPerDay * 60 * days, 0);
    const machineOps = ops.filter((o) => o.machineId);
    const run = machineOps.reduce((a, o) => a + (o.actualMinutes ?? 0), 0);
    const allRun = ops.reduce((a, o) => a + (o.actualMinutes ?? 0), 0);
    const unplanned = downs.filter((d) => d.kind !== 'PLANNED').reduce((a, d) => a + dmin(d), 0);
    const breakdowns = downs.filter((d) => d.kind === 'BREAKDOWN').length;
    const ideal = machineOps.reduce((a, o) => a + (o.machine?.idealCycleMin ?? 0) * o.qtyDone, 0);
    const total = machineOps.reduce((a, o) => a + o.qtyDone, 0);
    const good = machineOps.reduce((a, o) => a + Math.max(0, o.qtyDone - o.qtyRejected), 0);
    return { ops, machines, downs, available, run, allRun, unplanned, breakdowns, ideal, total, good, days };
  }

  async compute(factoryId: string, def: Pick<KpiDef, 'calcKey' | 'department'>, from: Date, to: Date): Promise<Val> {
    const dept = def.department;
    switch (def.calcKey) {
      case 'productivity': {
        const ops = await this.deptOps(factoryId, dept, from, to);
        const lab = await this.labour(factoryId, dept, from, to);
        const std = ops.reduce((a, o) => a + (o.stdMinutes ?? 0), 0);
        return pct(std, lab.direct || ops.reduce((a, o) => a + (o.actualMinutes ?? 0), 0));
      }
      case 'std_adherence': {
        const ops = (await this.deptOps(factoryId, dept, from, to)).filter((o) => o.actualMinutes);
        return pct(ops.reduce((a, o) => a + (o.stdMinutes ?? 0), 0), ops.reduce((a, o) => a + (o.actualMinutes ?? 0), 0));
      }
      case 'cycle_time': {
        const ops = await this.deptOps(factoryId, dept, from, to);
        const by = new Map<string, { s: number; e: number }>();
        for (const o of ops) {
          if (!o.startedAt || !o.completedAt) continue;
          const c = by.get(o.panelId) ?? { s: +o.startedAt, e: +o.completedAt };
          c.s = Math.min(c.s, +o.startedAt); c.e = Math.max(c.e, +o.completedAt);
          by.set(o.panelId, c);
        }
        const hrs = [...by.values()].map((v) => (v.e - v.s) / 3600000);
        return { value: hrs.length ? round1(hrs.reduce((a, b) => a + b, 0) / hrs.length) : null, numerator: round1(hrs.reduce((a, b) => a + b, 0)), denominator: hrs.length };
      }
      case 'wo_completion': {
        const due = await this.prisma.productionOrder.findMany({ where: { factoryId, deletedAt: null, plannedEnd: { gte: from, lt: to }, status: { not: 'CANCELLED' } }, select: { completedAt: true, status: true } });
        return pct(due.filter((o) => o.completedAt || ['COMPLETED', 'CLOSED'].includes(o.status)).length, due.length);
      }
      case 'fpy_iqi': {
        const f = await this.iqiFirst(factoryId, from, to);
        return pct(f.passed, f.total);
      }
      case 'rework_rate': {
        const f = await this.iqiFirst(factoryId, from, to);
        const rw = await this.prisma.reworkOrder.findMany({ where: { factoryId, createdAt: { gte: from, lt: to }, ...(dept === 'MECHANICAL' || dept === 'ELECTRICAL' ? { OR: [{ ncr: { operation: { department: dept } } }, { ncr: null }] } : {}) }, select: { panelId: true } });
        const failedIqi = f.total - f.passed;
        const panels = new Set(rw.map((r) => r.panelId));
        return pct(Math.max(panels.size, dept === 'MECHANICAL' || dept === 'ELECTRICAL' ? 0 : failedIqi), f.total || (await this.prisma.panelUnit.count({ where: { factoryId, startedAt: { gte: from, lt: to } } })));
      }
      case 'scrap_rate': {
        const scrap = await this.prisma.scrapRequest.aggregate({ where: { factoryId, department: dept, status: { in: ['APPROVED', 'COMPLETED'] }, createdAt: { gte: from, lt: to } }, _sum: { quantity: true } });
        const issued = await this.prisma.materialTransaction.aggregate({ where: { factoryId, type: 'ISSUE_TO_WIP', createdAt: { gte: from, lt: to } }, _sum: { quantity: true } });
        return pct(Number(scrap._sum.quantity ?? 0), Number(issued._sum.quantity ?? 0));
      }
      case 'labour_util': {
        // Productive task time ÷ available (attended) time; without attendance records the
        // department headcount × shift length is used (client definition, Labor Utilization).
        const lab = await this.labour(factoryId, dept, from, to);
        const att = await this.prisma.attendance.findMany({ where: { factoryId, clockIn: { gte: from, lt: to }, clockOut: { not: null }, employee: { department: { equals: dept, mode: 'insensitive' } } }, select: { clockIn: true, clockOut: true } });
        if (att.length) {
          const attended = att.reduce((a, r) => a + Math.max(0, (+r.clockOut! - +r.clockIn) / 60000 - 60), 0);
          return { ...pct(lab.direct, attended), note: 'attended time' };
        }
        const emps = await this.prisma.employee.count({ where: { factoryId, isActive: true, department: { equals: dept, mode: 'insensitive' } } });
        const avail = emps * (SHIFT_MIN[dept] ?? 540) * workDays(from, to);
        return { ...pct(lab.direct, avail), note: 'headcount × shift' };
      }
      case 'oee':
        // Availability × Performance × Quality against the crew's planned shift hours (OeeService)
        return this.oee.kpiValue(factoryId, dept, from, to);
      case 'wiring_error': {
        const recs = await this.prisma.wiringCheckRecord.findMany({ where: { factoryId, createdAt: { gte: from, lt: to } }, select: { panelId: true, result: true } });
        const panels = new Set(recs.map((r) => r.panelId));
        return pct(recs.filter((r) => r.result === 'FAIL').length, panels.size);
      }
      case 'eng_change': {
        const orders = await this.prisma.productionOrder.findMany({ where: { factoryId, deletedAt: null, releasedAt: { gte: from, lt: to } }, select: { salesOrderLineId: true } });
        const ecns = await this.prisma.ecn.findMany({ where: { factoryId, salesOrderLineId: { in: orders.map((o) => o.salesOrderLineId) }, status: { not: 'DRAFT' } }, select: { salesOrderLineId: true } });
        const hit = new Set(ecns.map((e) => e.salesOrderLineId));
        return pct(orders.filter((o) => hit.has(o.salesOrderLineId)).length, orders.length);
      }
      case 'wip':
        return { value: await this.prisma.panelUnit.count({ where: { factoryId, status: { in: [...WIP] } } }) };
      case 'cu_prod_time': {
        const r = await this.copperRun(factoryId, from, to);
        return { value: round1(r.allRun / 60), numerator: round1(r.allRun), note: 'hours of copper operations' };
      }
      case 'cu_prod_util': {
        const r = await this.copperRun(factoryId, from, to);
        const ops = await this.prisma.employee.count({ where: { factoryId, isActive: true, department: { equals: 'COPPER', mode: 'insensitive' } } });
        return pct(r.allRun, ops * 540 * r.days || r.available);
      }
      case 'cu_unplanned': {
        const r = await this.copperRun(factoryId, from, to);
        return pct(r.unplanned, r.available);
      }
      case 'cu_breakdowns': {
        const r = await this.copperRun(factoryId, from, to);
        const months = Math.max((+to - +from) / (30 * DAY), 1 / 30);
        return { value: round1(r.breakdowns / months), numerator: r.breakdowns, denominator: round1(months) };
      }
      case 'cu_cycle': {
        const wos = await this.prisma.copperWorkOrder.findMany({ where: { factoryId, completedAt: { gte: from, lt: to } }, select: { quantity: true, actualMinutes: true, stdMinutes: true } });
        const q = wos.reduce((a, w) => a + w.quantity, 0);
        const act = wos.reduce((a, w) => a + (w.actualMinutes ?? 0), 0);
        const std = wos.reduce((a, w) => a + (w.stdMinutes ?? 0), 0);
        return { value: q ? round1(act / q) : null, numerator: round1(act), denominator: q, note: q ? `standard ${round1(std / q)} min/pc` : undefined };
      }
      case 'cu_fpy': {
        const ins = await this.prisma.inspection.findMany({ where: { factoryId, type: 'COPPER', result: { in: ['PASS', 'FAIL'] } }, orderBy: { completedAt: 'asc' }, select: { copperWorkOrderId: true, result: true, completedAt: true } });
        const first = new Map<string, { r: string; at: Date | null }>();
        for (const i of ins) if (i.copperWorkOrderId && !first.has(i.copperWorkOrderId)) first.set(i.copperWorkOrderId, { r: i.result, at: i.completedAt });
        const inP = [...first.values()].filter((v) => v.at && v.at >= from && v.at < to);
        return pct(inP.filter((v) => v.r === 'PASS').length, inP.length);
      }
      case 'cu_scrap': {
        const scrap = await this.prisma.scrapRequest.aggregate({ where: { factoryId, department: 'COPPER', status: { in: ['APPROVED', 'COMPLETED'] }, createdAt: { gte: from, lt: to } }, _sum: { weightKg: true } });
        // Bar weight: 8.9 kg per metre for the standard 100 × 10 mm busbar section.
        const issues = await this.prisma.copperMaterialIssue.findMany({ where: { factoryId, issuedAt: { gte: from, lt: to } }, select: { lengthMm: true, returnedLengthMm: true } });
        const kg = issues.reduce((a, i) => a + ((i.lengthMm - (i.returnedLengthMm ?? 0)) / 1000) * 8.9, 0);
        return pct(Number(scrap._sum.weightKg ?? 0), round1(kg));
      }
      case 'cu_rework': {
        const wos = await this.prisma.copperWorkOrder.findMany({ where: { factoryId, completedAt: { gte: from, lt: to } }, select: { quantity: true, reworkQty: true } });
        return pct(wos.reduce((a, w) => a + w.reworkQty, 0), wos.reduce((a, w) => a + w.quantity, 0));
      }
      case 'cu_machine_util': {
        const r = await this.copperRun(factoryId, from, to);
        return pct(r.run, r.available);
      }
      case 'cu_oee':
        // Availability × Performance × Quality of the copper machines against the copper shifts (OeeService)
        return this.oee.kpiValue(factoryId, 'COPPER', from, to);
      case 'fat_fpy':
      case 'fat_rework': {
        const fps = await this.prisma.fatPanel.findMany({ where: { fat: { factoryId, round: 1, status: { in: ['PASSED', 'PASSED_WITH_PUNCH', 'FAILED'] }, completedAt: { gte: from, lt: to } } }, include: { fat: { include: { punchItems: { select: { panelId: true } } } } } });
        const clean = fps.filter((f) => f.result === 'PASS' && !f.fat.punchItems.some((p) => p.panelId === f.panelId || !p.panelId)).length;
        return def.calcKey === 'fat_fpy' ? pct(clean, fps.length) : pct(fps.length - clean, fps.length);
      }
      case 'defect_density': {
        const f = await this.iqiFirst(factoryId, from, to);
        const failedItems = await this.prisma.inspectionResult.count({ where: { result: 'FAIL', inspection: { factoryId, type: 'INTEGRATED', completedAt: { gte: from, lt: to } } } });
        const findings = await this.prisma.punchItem.count({ where: { fat: { factoryId }, createdAt: { gte: from, lt: to } } });
        const panels = f.total || (await this.prisma.fatPanel.count({ where: { fat: { factoryId, completedAt: { gte: from, lt: to } } } }));
        return { value: panels ? round1((failedItems + findings) / panels * 100) / 100 : null, numerator: failedItems + findings, denominator: panels };
      }
      case 'test_cycle': {
        const fats = await this.prisma.fatEvent.findMany({ where: { factoryId, completedAt: { gte: from, lt: to }, startedAt: { not: null } }, select: { startedAt: true, completedAt: true, _count: { select: { fatPanels: true } } } });
        const hrs = fats.reduce((a, f) => a + (+f.completedAt! - +f.startedAt!) / 3600000, 0);
        const n = fats.reduce((a, f) => a + f._count.fatPanels, 0);
        return { value: n ? round1(hrs / n) : null, numerator: round1(hrs), denominator: n };
      }
      case 'customer_acceptance': {
        const fps = await this.prisma.fatPanel.findMany({ where: { fat: { factoryId, completedAt: { gte: from, lt: to } } }, select: { panelId: true, result: true, fat: { select: { customerAccepted: true, round: true } } } });
        const presented = new Set(fps.map((f) => f.panelId));
        const accepted = new Set(fps.filter((f) => f.result === 'PASS' && f.fat.customerAccepted !== false).map((f) => f.panelId));
        return pct(accepted.size, presented.size);
      }
      case 'ncr_rate': {
        const n = await this.prisma.ncr.count({ where: { factoryId, createdAt: { gte: from, lt: to }, panelId: { not: null } } });
        const f = await this.iqiFirst(factoryId, from, to);
        const tested = await this.prisma.fatPanel.count({ where: { fat: { factoryId, completedAt: { gte: from, lt: to } } } });
        return pct(n, Math.max(f.total, tested));
      }
      case 'on_time_release': {
        const os = await this.prisma.productionOrder.findMany({ where: { factoryId, readyForShippingAt: { gte: from, lt: to } }, select: { readyForShippingAt: true, plannedEnd: true } });
        return pct(os.filter((o) => !o.plannedEnd || +o.readyForShippingAt! <= +o.plannedEnd + DAY - 1).length, os.length);
      }
      case 'packing_accuracy': {
        const ps = await this.prisma.shippingPrep.findMany({ where: { factoryId, packingCompletedAt: { gte: from, lt: to } }, select: { packedCorrectly: true } });
        return pct(ps.filter((p) => p.packedCorrectly).length, ps.length);
      }
      case 'packing_lead': {
        const ps = await this.prisma.shippingPrep.findMany({ where: { factoryId, packingCompletedAt: { gte: from, lt: to }, packingStartedAt: { not: null } }, select: { packingStartedAt: true, packingCompletedAt: true } });
        const hrs = ps.map((p) => (+p.packingCompletedAt! - +p.packingStartedAt!) / 3600000);
        return { value: hrs.length ? round1(hrs.reduce((a, b) => a + b, 0) / hrs.length) : null, numerator: round1(hrs.reduce((a, b) => a + b, 0)), denominator: hrs.length, note: hrs.length ? `min ${round1(Math.min(...hrs))} h, max ${round1(Math.max(...hrs))} h` : undefined };
      }
      case 'packing_damage': {
        const ps = await this.prisma.shippingPrep.findMany({ where: { factoryId, packingCompletedAt: { gte: from, lt: to } }, select: { damageFound: true, damageVerifiedById: true } });
        return pct(ps.filter((p) => p.damageFound).length, ps.length);
      }
      case 'doc_completeness': {
        const ds = await this.prisma.dossier.findMany({ where: { factoryId, OR: [{ releasedAt: { gte: from, lt: to } }, { panel: { shippingPrep: { readyAt: { gte: from, lt: to } } } }] }, select: { completeness: true, status: true } });
        return pct(ds.filter((d) => d.completeness >= 100 && ['RELEASED', 'ARCHIVED'].includes(d.status)).length, ds.length);
      }
      default:
        return { value: null, note: `No calculator for ${def.calcKey}` };
    }
  }

  // ═════════════════════════════════════════════════════════ KPI board

  private async definitions(factoryId: string) {
    const defs = await this.prisma.kpiDefinition.findMany({ where: { factoryId, isActive: true }, orderBy: [{ department: 'asc' }, { sortOrder: 'asc' }] });
    if (defs.length) return defs;
    return KPI_CATALOG.map((d, i) => ({ ...d, id: d.code, factoryId, sortOrder: i, isActive: true, createdAt: new Date(), updatedAt: new Date() }));
  }

  async kpis(user: Actor, q: { department?: string; from?: string; to?: string }) {
    requirePermission(user, 'cockpit:read');
    const factoryId = factoryOf(user);
    const { from, to } = this.range(q, 30);
    const defs = (await this.definitions(factoryId)).filter((d) => !q.department || d.department === q.department);
    const out = [];
    for (const d of defs) {
      const v = await this.compute(factoryId, d, from, to);
      const trend = d.id.length === 36
        ? (await this.prisma.kpiSnapshot.findMany({ where: { kpiId: d.id }, orderBy: { periodEnd: 'desc' }, take: 12, select: { periodEnd: true, value: true } })).reverse()
        : [];
      out.push({ ...d, ...v, status: kpiStatus(v.value, d.target, d.direction), trend });
    }
    return { from, to, kpis: out };
  }

  /** Store one value per KPI and period, for trends and the KPI threshold alert. */
  async snapshot(factoryId: string, end = new Date()) {
    const defs = await this.prisma.kpiDefinition.findMany({ where: { factoryId, isActive: true } });
    const made = [];
    for (const d of defs) {
      const days = d.frequency === 'MONTHLY' ? 30 : d.frequency === 'WEEKLY' ? 7 : d.frequency === 'DAILY' ? 1 : 30;
      const from = new Date(+end - days * DAY);
      const v = await this.compute(factoryId, d, from, end);
      const status = kpiStatus(v.value, d.target, d.direction);
      made.push(await this.prisma.kpiSnapshot.create({ data: { factoryId, kpiId: d.id, periodStart: from, periodEnd: end, value: v.value, numerator: v.numerator ?? null, denominator: v.denominator ?? null, status } }));
    }
    return made;
  }

  // ═════════════════════════════════════════════════════════ dashboards (SOR §15)

  async dashboard(user: Actor, kind: string) {
    requirePermission(user, 'cockpit:read');
    const factoryId = factoryOf(user);
    const now = new Date();
    const today = new Date(now); today.setHours(0, 0, 0, 0);
    const d30 = new Date(+now - 30 * DAY);
    const kpi = async (code: string) => {
      const def = KPI_CATALOG.find((x) => x.code === code)!;
      const v = await this.compute(factoryId, def, d30, now);
      return { code, name: def.name, nameAr: def.nameAr, unit: def.unit, target: def.targetText, value: v.value, status: kpiStatus(v.value, def.target, def.direction) };
    };
    if (kind === 'executive') {
      const [todayOps, completed, open, late] = await Promise.all([
        this.prisma.panelOperation.findMany({ where: { factoryId, completedAt: { gte: today } }, select: { stdMinutes: true, department: true } }),
        this.prisma.productionOrder.count({ where: { factoryId, status: { in: ['COMPLETED', 'CLOSED'] }, completedAt: { gte: d30 } } }),
        this.prisma.productionOrder.count({ where: { factoryId, deletedAt: null, status: { in: ['RELEASED', 'IN_PROGRESS'] } } }),
        this.prisma.productionOrder.findMany({ where: { factoryId, deletedAt: null, status: { in: ['PLANNED', 'RELEASED', 'IN_PROGRESS', 'RELEASE_BLOCKED'] }, plannedEnd: { lt: now } }, select: { id: true, orderNo: true, jobNo: true, plannedEnd: true, status: true }, orderBy: { plannedEnd: 'asc' }, take: 15 }),
      ]);
      const unitsToday = await this.prisma.panelUnit.count({ where: { factoryId, OR: [{ testedAt: { gte: today } }, { releasedAt: { gte: today } }] } });
      // Schedule adherence (SOR §15): work orders finished in the last 30 days by their planned end date (one day of grace).
      const finished = await this.prisma.productionOrder.findMany({ where: { factoryId, orderType: { not: 'REWORK' }, completedAt: { gte: d30 }, plannedEnd: { not: null } }, select: { completedAt: true, plannedEnd: true } });
      const onTime = finished.filter((o) => +o.completedAt! <= +o.plannedEnd! + DAY).length;
      const adherence = finished.length ? round1((onTime / finished.length) * 100) : null;
      return {
        kind, tiles: [
          { key: 'today', label: "Today's production", value: todayOps.length, sub: '{{h}} std h earned, {{u}} unit(s) finished', subVars: { h: round1(todayOps.reduce((a, o) => a + (o.stdMinutes ?? 0), 0) / 60), u: unitsToday } },
          { key: 'completed', label: 'Orders completed (30 days)', value: completed },
          { key: 'open', label: 'Orders in production', value: open },
          { key: 'late', label: 'Delayed orders', value: late.length, tone: late.length ? 'bad' : 'good' },
          { key: 'schedule', label: 'Schedule adherence (30 days)', value: adherence == null ? '—' : `${adherence}%`, sub: '{{on}} of {{n}} orders finished by their planned date', subVars: { on: onTime, n: finished.length }, tone: adherence == null ? 'muted' : adherence >= 90 ? 'good' : adherence >= 75 ? 'warn' : 'bad' },
        ],
        kpis: await Promise.all(['MECH-PROD', 'ELEC-PROD', 'MECH-OEE', 'ELEC-STA', 'MECH-WOC', 'SH-OTR', 'QA-FPYF', 'QA-CA'].map(kpi)),
        lists: { delayed: late },
      };
    }
    if (kind === 'shopfloor') {
      const [current, waiting, shortages, downtime, quality, operators, wip] = await Promise.all([
        this.prisma.panelOperation.findMany({ where: { factoryId, status: { in: ['IN_PROGRESS', 'PAUSED'] } }, include: { panel: { select: { serialNo: true, tag: true } }, performedBy: { select: { name: true } } }, take: 50, orderBy: { startedAt: 'asc' } }),
        this.prisma.panelOperation.findMany({ where: { factoryId, OR: [{ status: 'READY' }, { status: 'COMPLETED', approvalStatus: 'PENDING' }, { status: 'BLOCKED' }] }, include: { panel: { select: { serialNo: true } } }, take: 50, orderBy: { opNo: 'asc' } }),
        this.prisma.shortageItem.findMany({ where: { factoryId, status: { not: 'RESOLVED' } }, include: { item: { select: { itemNo: true, description: true } }, productionOrder: { select: { orderNo: true } }, copperWorkOrder: { select: { cwoNo: true } } }, take: 50 }),
        this.prisma.machineDowntime.findMany({ where: { factoryId, OR: [{ endAt: null }, { startAt: { gte: today } }] }, include: { machine: { select: { code: true, name: true } } }, take: 30, orderBy: { startAt: 'desc' } }),
        this.prisma.inspection.findMany({ where: { factoryId, OR: [{ result: 'PENDING' }, { approvalStatus: 'PENDING' }] }, include: { panel: { select: { serialNo: true } } }, take: 30 }),
        this.prisma.operationLabour.findMany({ where: { factoryId, endAt: null }, include: { employee: { select: { name: true, department: true } }, operation: { select: { name: true, panel: { select: { serialNo: true } } } } }, take: 60 }),
        this.prisma.panelUnit.groupBy({ by: ['status'], where: { factoryId, status: { in: [...WIP] } }, _count: { _all: true } }),
      ]);
      // Operator status (SOR §15): every production crew member, with where they are now.
      const [crew, attend, bookedToday] = await Promise.all([
        this.prisma.employee.findMany({ where: { factoryId, isActive: true, department: { in: ['MECHANICAL', 'ELECTRICAL', 'COPPER', 'QUALITY'] } }, select: { id: true, employeeNo: true, name: true, nameAr: true, department: true }, orderBy: [{ department: 'asc' }, { name: 'asc' }] }),
        this.prisma.attendance.findMany({ where: { factoryId, clockIn: { gte: today } }, select: { employeeId: true, clockIn: true, clockOut: true } }),
        this.prisma.operationLabour.findMany({ where: { factoryId, startAt: { gte: today } }, select: { employeeId: true } }),
      ]);
      const onJob = new Map(operators.map((l) => [l.employeeId, l]));
      const booked = new Set(bookedToday.map((l) => l.employeeId));
      const status = crew.map((e) => {
        const job = onJob.get(e.id);
        const a = attend.filter((x) => x.employeeId === e.id).sort((x, y) => +y.clockIn - +x.clockIn)[0];
        const state = job ? 'WORKING' : a && (!a.clockOut || +a.clockOut > +now) ? 'PRESENT' : a ? 'CLOCKED_OUT' : booked.has(e.id) ? 'PRESENT' : 'ABSENT';
        return { employeeId: e.id, employeeNo: e.employeeNo, name: e.name, nameAr: e.nameAr, department: e.department, state, unit: job?.operation.panel?.serialNo ?? null, operation: job?.operation.name ?? null, since: job?.startAt ?? a?.clockIn ?? null };
      });
      return { kind, current, waiting, shortages, downtime, quality, operators: status, wip: wip.map((w) => ({ status: w.status, count: w._count._all })) };
    }
    if (kind === 'supervisor') {
      const [ops, pending, rework, inspections] = await Promise.all([
        this.prisma.panelOperation.findMany({ where: { factoryId, status: { in: ['READY', 'IN_PROGRESS', 'PAUSED', 'WAITING'] } }, select: { stageId: true, status: true, startedAt: true, stdMinutes: true, stage: { select: { code: true, name: true } }, panel: { select: { serialNo: true, productionOrder: { select: { plannedEnd: true, orderNo: true } } } }, name: true, opNo: true } }),
        this.prisma.panelOperation.findMany({ where: { factoryId, approvalStatus: 'PENDING' }, include: { panel: { select: { id: true, serialNo: true } }, performedBy: { select: { name: true } } } }),
        this.prisma.reworkOrder.findMany({ where: { factoryId, status: { not: 'DONE' } }, include: { panel: { select: { serialNo: true } } }, take: 30 }),
        this.prisma.inspection.findMany({ where: { factoryId, OR: [{ result: 'PENDING' }, { approvalStatus: 'PENDING' }] }, include: { panel: { select: { serialNo: true } } }, take: 30 }),
      ]);
      const stages = new Map<string, { code: string; name: string; ready: number; running: number; waiting: number }>();
      for (const o of ops) {
        const s = stages.get(o.stage.code) ?? { code: o.stage.code, name: o.stage.name, ready: 0, running: 0, waiting: 0 };
        if (o.status === 'READY') s.ready++; else if (o.status === 'WAITING') s.waiting++; else s.running++;
        stages.set(o.stage.code, s);
      }
      const bottlenecks = [...stages.values()].sort((a, b) => b.ready - a.ready).slice(0, 5);
      const delayed = ops.filter((o) => o.status === 'IN_PROGRESS' && o.startedAt && o.stdMinutes && (Date.now() - +o.startedAt) / 60000 > o.stdMinutes * 1.5).map((o) => ({ panel: o.panel.serialNo, op: `${o.opNo} ${o.name}`, overMin: round1((Date.now() - +o.startedAt!) / 60000 - (o.stdMinutes ?? 0)) }));
      const performance = await this.operatorPerformance(factoryId, d30, now);
      const workCenters = await this.workCenterUtilization(factoryId, new Date(+now - 7 * DAY), now);
      return { kind, bottlenecks, delayed, pending, rework, inspections, performance, workCenters, kpis: await Promise.all(['MECH-LU', 'ELEC-STA', 'MECH-RWK', 'CU-MU'].map(kpi)) };
    }
    if (kind === 'quality') {
      const [ncrs, defects, ctq] = await Promise.all([
        this.prisma.ncr.groupBy({ by: ['status'], where: { factoryId }, _count: { _all: true } }),
        this.prisma.inspectionResult.groupBy({ by: ['fieldKey'], where: { result: 'FAIL', inspection: { factoryId, completedAt: { gte: d30 } } }, _count: { _all: true } }),
        this.prisma.checkpointResult.groupBy({ by: ['result'], where: { factoryId, createdAt: { gte: d30 }, checkpoint: { isCtq: true } }, _count: { _all: true } }),
      ]);
      const cnt = (c: (typeof ctq)[number]) => (typeof c._count === 'object' ? c._count._all ?? 0 : 0);
      const ctqPass = ctq.filter((c) => c.result === 'PASS').reduce((a, c) => a + cnt(c), 0);
      const ctqAll = ctq.reduce((a, c) => a + cnt(c), 0);
      return {
        kind, ncrs: ncrs.map((n) => ({ status: n.status, count: n._count._all })), defects: defects.map((d) => ({ item: d.fieldKey, count: d._count._all })).sort((a, b) => b.count - a.count),
        ctqCompliance: ctqAll ? round1((ctqPass / ctqAll) * 100) : null,
        kpis: await Promise.all(['MECH-FPY', 'QA-FPYF', 'QA-DD', 'MECH-RWK', 'QA-NCR', 'ELEC-WER', 'CU-FPY', 'SH-DOC'].map(kpi)),
      };
    }
    throw new BadRequestException('Unknown dashboard');
  }

  /**
   * Work center utilization (SOR §15): hours booked at each production area against the hours
   * its stations are open (stations x net shift hours x working days). Copper uses the
   * machine time of its operations. Above 100% means more crews than stations worked there.
   */
  private async workCenterUtilization(factoryId: string, from: Date, to: Date) {
    const [areas, labour, copper, running, units] = await Promise.all([
      this.prisma.area.findMany({ where: { factoryId, isActive: true, type: { notIn: ['OFFICE', 'STORES', 'UTILITY'] } }, select: { id: true, code: true, name: true, nameAr: true, type: true, stations: { where: { isActive: true }, select: { capacity: true } } }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.operationLabour.findMany({ where: { factoryId, type: 'DIRECT', startAt: { gte: from, lt: to } }, select: { minutes: true, startAt: true, endAt: true, operation: { select: { areaId: true } } } }),
      this.prisma.copperOperation.findMany({ where: { factoryId, completedAt: { gte: from, lt: to } }, select: { actualMinutes: true } }),
      this.prisma.panelOperation.groupBy({ by: ['areaId'], where: { factoryId, status: 'IN_PROGRESS' }, _count: { _all: true } }),
      this.prisma.panelUnit.groupBy({ by: ['currentAreaId'], where: { factoryId, status: { in: [...WIP] } }, _count: { _all: true } }),
    ]);
    const days = workDays(from, to);
    return areas.filter((a) => a.stations.length).map((a) => {
      const stations = a.stations.reduce((n, s) => n + (s.capacity ?? 1), 0);
      const isCopper = a.type === 'BUSBAR' || a.type === 'COPPER';
      const availMin = stations * (isCopper ? SHIFT_MIN.COPPER : SHIFT_MIN.MECHANICAL) * days;
      let bookedMin = labour.filter((l) => l.operation.areaId === a.id).reduce((n, l) => n + (l.minutes ?? (l.endAt ? 0 : (+to - +l.startAt) / 60000)), 0);
      if (isCopper) bookedMin += copper.reduce((n, c) => n + (c.actualMinutes ?? 0), 0);
      return {
        code: a.code, name: a.name, nameAr: a.nameAr, type: a.type, stations,
        availableHours: round1(availMin / 60), bookedHours: round1(bookedMin / 60),
        utilization: availMin ? round1((bookedMin / availMin) * 100) : null,
        runningNow: running.find((r) => r.areaId === a.id)?._count._all ?? 0,
        units: units.find((u) => u.currentAreaId === a.id)?._count._all ?? 0,
      };
    });
  }

  private async operatorPerformance(factoryId: string, from: Date, to: Date) {
    const lab = await this.prisma.operationLabour.findMany({ where: { factoryId, type: 'DIRECT', startAt: { gte: from, lt: to }, endAt: { not: null } }, select: { employeeId: true, minutes: true, operationId: true, employee: { select: { name: true, department: true } }, operation: { select: { stdMinutes: true, status: true } } } });
    const by = new Map<string, { name: string; department: string | null; minutes: number; std: number; ops: Set<string> }>();
    for (const l of lab) {
      const c = by.get(l.employeeId) ?? { name: l.employee.name, department: l.employee.department, minutes: 0, std: 0, ops: new Set<string>() };
      c.minutes += l.minutes ?? 0;
      if (!c.ops.has(l.operationId) && l.operation.status === 'COMPLETED') c.std += l.operation.stdMinutes ?? 0;
      c.ops.add(l.operationId);
      by.set(l.employeeId, c);
    }
    return [...by.values()].map((c) => ({ name: c.name, department: c.department, operations: c.ops.size, hours: round1(c.minutes / 60), earnedHours: round1(c.std / 60), efficiency: c.minutes ? round1((c.std / c.minutes) * 100) : null })).sort((a, b) => (b.efficiency ?? 0) - (a.efficiency ?? 0));
  }

  // ═════════════════════════════════════════════════════════ reports (SOR §15)

  catalogue() { return REPORTS; }

  /** A report with what the screen, the PDF and the Excel file need to lay it out: typed columns, opening figures, a chart, totals. */
  async report(user: Actor, code: string, q: { from?: string; to?: string }): Promise<PresentedReport> {
    return presentReport(await this.build(user, code, q));
  }

  /**
   * The report as a formatted Excel workbook. The reader's screen sends the
   * words it shows (labels: English → shown) so the file reads in the same
   * language, and its chart as a picture.
   */
  async reportXlsx(user: Actor, code: string, body: { from?: string; to?: string; lang?: string; labels?: unknown; chartPng?: unknown }) {
    const r = await this.report(user, code, { from: body.from, to: body.to });
    const [f, me] = await Promise.all([
      this.prisma.factory.findUnique({ where: { id: factoryOf(user) }, select: { name: true, nameAr: true, timezone: true } }),
      this.prisma.user.findUnique({ where: { id: user.id }, select: { name: true, nameAr: true } }),
    ]);
    const lang = body.lang === 'ar' ? 'ar' : 'en';
    const labels: Record<string, string> = {};
    if (body.labels && typeof body.labels === 'object') for (const [k, v] of Object.entries(body.labels as Record<string, unknown>).slice(0, 2000)) if (typeof v === 'string' && v.length <= 200) labels[k] = v;
    const buffer = await reportWorkbook(r, {
      lang, labels, plant: (lang === 'ar' && f?.nameAr ? f.nameAr : f?.name) ?? '', by: (lang === 'ar' && me?.nameAr ? me.nameAr : me?.name) ?? user.name ?? '', timeZone: f?.timezone || 'Asia/Riyadh', generatedAt: new Date(),
      chartPng: typeof body.chartPng === 'string' && body.chartPng.length < 3_000_000 ? body.chartPng : null,
    });
    return { filename: `${r.code}_${r.from.slice(0, 10)}_${r.to.slice(0, 10)}.xlsx`, buffer };
  }

  private async build(user: Actor, code: string, q: { from?: string; to?: string }): Promise<Report> {
    requirePermission(user, 'cockpit:read');
    const factoryId = factoryOf(user);
    const meta = REPORTS.find((r) => r.code === code);
    if (!meta) throw new BadRequestException('Unknown report');
    const { from, to } = this.range(q, meta.days);
    const base = { code, title: meta.title, titleAr: meta.titleAr, frequency: meta.frequency, from: from.toISOString(), to: to.toISOString() };
    const c = (...pairs: Array<[string, string]>) => pairs.map(([key, label]) => ({ key, label }));

    switch (code) {
      case 'daily-production':
      case 'weekly-production':
      case 'monthly-production': {
        const ops = await this.prisma.panelOperation.findMany({ where: { factoryId, completedAt: { gte: from, lt: to } }, select: { department: true, stdMinutes: true, actualMinutes: true, stage: { select: { code: true } }, panelId: true } });
        const groups = new Map<string, { dept: string; ops: number; units: Set<string>; std: number; act: number }>();
        for (const o of ops) {
          const k = o.department ?? o.stage.code;
          const g = groups.get(k) ?? { dept: k, ops: 0, units: new Set<string>(), std: 0, act: 0 };
          g.ops++; g.units.add(o.panelId); g.std += o.stdMinutes ?? 0; g.act += o.actualMinutes ?? 0;
          groups.set(k, g);
        }
        const finished = await this.prisma.panelUnit.count({ where: { factoryId, OR: [{ testedAt: { gte: from, lt: to } }, { releasedAt: { gte: from, lt: to } }] } });
        const copper = await this.prisma.copperWorkOrder.aggregate({ where: { factoryId, completedAt: { gte: from, lt: to } }, _sum: { quantity: true, goodQty: true }, _count: { _all: true } });
        return {
          ...base, columns: c(['dept', 'Department / stage'], ['operations', 'Operations completed'], ['units', 'Units worked'], ['stdHours', 'Standard hours'], ['actualHours', 'Actual hours'], ['efficiency', 'Efficiency %']),
          rows: [...groups.values()].map((g) => ({ dept: g.dept, operations: g.ops, units: g.units.size, stdHours: round1(g.std / 60), actualHours: round1(g.act / 60), efficiency: g.act ? round1((g.std / g.act) * 100) : null })),
          summary: { unitsFinished: finished, copperWorkOrders: copper._count._all, busbarPieces: copper._sum.quantity ?? 0 },
        };
      }
      case 'shift': {
        const lab = await this.prisma.operationLabour.findMany({ where: { factoryId, startAt: { gte: from, lt: to } }, select: { startAt: true, minutes: true, type: true, employee: { select: { department: true } } } });
        const handovers = await this.prisma.shiftHandover.findMany({ where: { factoryId, createdAt: { gte: from, lt: to } }, select: { handoverNo: true, department: true, fromShift: true, toShift: true, status: true, _count: { select: { shiftHandoverItems: true } } } });
        const groups = new Map<string, { shift: string; dept: string; direct: number; waiting: number; rework: number }>();
        for (const l of lab) {
          const h = l.startAt.getHours();
          const shift = h >= 7 && h < 17 ? 'Day 07:00-17:00' : h >= 17 && h < 19 ? 'Overtime 17:00-19:00' : 'Off-shift';
          const k = `${shift}|${l.employee.department ?? '-'}`;
          const g = groups.get(k) ?? { shift, dept: l.employee.department ?? '-', direct: 0, waiting: 0, rework: 0 };
          if (l.type === 'DIRECT') g.direct += l.minutes ?? 0; else if (l.type === 'WAITING') g.waiting += l.minutes ?? 0; else if (l.type === 'REWORK') g.rework += l.minutes ?? 0;
          groups.set(k, g);
        }
        return { ...base, columns: c(['shift', 'Shift'], ['dept', 'Department'], ['directHours', 'Direct hours'], ['waitingHours', 'Waiting hours'], ['reworkHours', 'Rework hours']), rows: [...groups.values()].map((g) => ({ shift: g.shift, dept: g.dept, directHours: round1(g.direct / 60), waitingHours: round1(g.waiting / 60), reworkHours: round1(g.rework / 60) })), summary: { handovers: handovers.map((h) => `${h.handoverNo} ${h.department} ${h.fromShift}→${h.toShift} (${h._count.shiftHandoverItems} open points, ${h.status})`) } };
      }
      case 'downtime': {
        const ds = await this.prisma.machineDowntime.findMany({ where: { factoryId, startAt: { gte: from, lt: to } }, include: { machine: { select: { code: true, name: true } }, reasonCode: { select: { code: true, name: true } }, station: { select: { code: true } } }, orderBy: { startAt: 'asc' } });
        const waits = await this.prisma.operationLabour.findMany({ where: { factoryId, type: 'WAITING', startAt: { gte: from, lt: to } }, include: { reasonCode: { select: { name: true } }, operation: { select: { department: true } } } });
        const rows = [
          ...ds.map((d) => ({ start: d.startAt.toISOString(), source: d.machine ? `${d.machine.code} ${d.machine.name}` : d.station?.code ?? '-', kind: d.kind, cause: d.reasonCode?.name ?? d.note ?? '-', minutes: round1(d.minutes ?? (((d.endAt ? +d.endAt : Date.now()) - +d.startAt) / 60000)), open: !d.endAt })),
          ...waits.map((w) => ({ start: w.startAt.toISOString(), source: `Crew ${w.operation.department?.toLowerCase() ?? ''}`.trim(), kind: 'WAITING', cause: w.reasonCode?.name ?? w.note ?? '-', minutes: round1(w.minutes ?? 0), open: !w.endAt })),
        ].sort((a, b) => a.start.localeCompare(b.start));
        return { ...base, columns: c(['start', 'Start'], ['source', 'Machine / crew'], ['kind', 'Type'], ['cause', 'Cause'], ['minutes', 'Minutes'], ['open', 'Still open']), rows, summary: { events: rows.length, hours: round1(rows.reduce((a, r) => a + r.minutes, 0) / 60) } };
      }
      case 'oee': {
        const r = await this.oee.period(user, { from: from.toISOString(), to: to.toISOString() });
        const rows: Array<Record<string, unknown>> = [];
        for (const d of r.departments) {
          const top = d.result.losses[0];
          rows.push({ date: 'Period', department: d.department, plannedH: round1(d.result.time.planned / 60), operatingH: round1(d.result.time.operating / 60), availability: d.result.availability, performance: d.result.performance, quality: d.result.quality, oee: d.result.oee, target: d.targetText ?? '-', status: d.status, topLoss: top ? `${top.label} (${round1(top.minutes / 60)} h)` : '-' });
          for (const t of d.trend) rows.push({ date: t.at, department: d.department, plannedH: null, operatingH: null, availability: t.availability, performance: t.performance, quality: t.quality, oee: t.oee, target: d.targetText ?? '-', status: kpiStatus(t.oee, d.target, 'HIGHER_BETTER'), topLoss: '' });
        }
        return {
          ...base, columns: c(['date', 'Day'], ['department', 'Department'], ['plannedH', 'Planned production h'], ['operatingH', 'Operating h'], ['availability', 'Availability %'], ['performance', 'Performance %'], ['quality', 'Quality %'], ['oee', 'OEE %'], ['target', 'Target'], ['status', 'Status'], ['topLoss', 'Biggest loss']),
          rows,
          summary: Object.fromEntries(r.departments.map((d) => [`OEE ${d.department}`, d.result.oee ?? '—'])),
        };
      }
      case 'material-consumption':
      case 'inventory-consumption': {
        const tx = await this.prisma.materialTransaction.groupBy({ by: ['itemId', 'type'], where: { factoryId, createdAt: { gte: from, lt: to }, type: { in: ['ISSUE_TO_WIP', 'RETURN_FROM_WIP', 'SCRAP'] } }, _sum: { quantity: true } });
        const items = await this.prisma.item.findMany({ where: { id: { in: [...new Set(tx.map((t) => t.itemId))] } }, select: { id: true, itemNo: true, description: true, uom: true } });
        const by = new Map<string, Record<string, unknown>>();
        for (const t of tx) {
          const it = items.find((i) => i.id === t.itemId);
          const r = by.get(t.itemId) ?? { itemNo: it?.itemNo, description: it?.description, uom: it?.uom, issued: 0, returned: 0, scrapped: 0 };
          const q = Number(t._sum.quantity ?? 0);
          if (t.type === 'ISSUE_TO_WIP') r.issued = round1((r.issued as number) + q); else if (t.type === 'RETURN_FROM_WIP') r.returned = round1((r.returned as number) + q); else r.scrapped = round1((r.scrapped as number) + q);
          by.set(t.itemId, r);
        }
        const rows = [...by.values()].map((r) => ({ ...r, net: round1((r.issued as number) - (r.returned as number)) }));
        return { ...base, columns: c(['itemNo', 'Item'], ['description', 'Description'], ['uom', 'UoM'], ['issued', 'Issued'], ['returned', 'Returned'], ['scrapped', 'Scrapped'], ['net', 'Net consumed']), rows };
      }
      case 'operator-productivity': {
        const rows = await this.operatorPerformance(factoryId, from, to);
        return { ...base, columns: c(['name', 'Operator'], ['department', 'Department'], ['operations', 'Activities'], ['hours', 'Hours booked'], ['earnedHours', 'Standard hours earned'], ['efficiency', 'Efficiency %']), rows };
      }
      case 'rework': {
        const rw = await this.prisma.reworkOrder.findMany({ where: { factoryId, createdAt: { gte: from, lt: to } }, include: { panel: { select: { serialNo: true } }, ncr: { select: { ncrNo: true } }, productionOrder: { select: { orderNo: true, parentOrder: { select: { orderNo: true } } } } } });
        const cu = await this.prisma.copperWorkOrder.findMany({ where: { factoryId, reworkQty: { gt: 0 }, updatedAt: { gte: from, lt: to } }, select: { cwoNo: true, reworkQty: true, status: true } });
        return {
          ...base, columns: c(['ref', 'Rework'], ['unit', 'Unit / copper WO'], ['ncr', 'NCR'], ['order', 'Rework WO (parent)'], ['qty', 'Quantity'], ['hours', 'Labour h'], ['status', 'Status']),
          rows: [
            ...rw.map((r) => ({ ref: r.reworkNo, unit: r.panel.serialNo, ncr: r.ncr?.ncrNo ?? '-', order: r.productionOrder ? `${r.productionOrder.orderNo}${r.productionOrder.parentOrder ? ` (${r.productionOrder.parentOrder.orderNo})` : ''}` : '-', qty: 1, hours: round1((r.labourMinutes ?? 0) / 60), status: r.status })),
            ...cu.map((w) => ({ ref: `${w.cwoNo} rework`, unit: w.cwoNo, ncr: '-', order: '-', qty: w.reworkQty, hours: null, status: w.status })),
          ],
        };
      }
      case 'short-material': {
        const s = await this.prisma.shortageItem.findMany({ where: { factoryId, status: { not: 'RESOLVED' } }, include: { item: { select: { itemNo: true, description: true, uom: true } }, productionOrder: { select: { orderNo: true, jobNo: true, plannedStart: true } }, copperWorkOrder: { select: { cwoNo: true } }, owner: { select: { name: true } } }, orderBy: [{ status: 'asc' }, { eta: 'asc' }] });
        return {
          ...base, columns: c(['order', 'Work order'], ['job', 'Job'], ['warehouse', 'Warehouse'], ['itemNo', 'Item'], ['description', 'Description'], ['required', 'Required'], ['available', 'Available'], ['short', 'Short'], ['replenishment', 'Replenishment'], ['ref', 'Kanban / PR'], ['eta', 'ETA'], ['status', 'Status'], ['owner', 'Material planner']),
          rows: s.map((x) => ({ order: x.productionOrder?.orderNo ?? x.copperWorkOrder?.cwoNo ?? '-', job: x.productionOrder?.jobNo ?? '-', warehouse: x.warehouse, itemNo: x.item.itemNo, description: x.item.description, required: Number(x.requiredQty), available: Number(x.availableQty), short: Number(x.shortQty), replenishment: x.replenishment, ref: x.replenishmentRef ?? '-', eta: x.eta?.toISOString().slice(0, 10) ?? 'no ETA', status: x.status, owner: x.owner?.name ?? '-' })),
          summary: { open: s.length, critical: s.filter((x) => x.status === 'CRITICAL').length },
        };
      }
      case 'machine-utilization': {
        const r = await this.copperRun(factoryId, from, to);
        const rows = r.machines.map((m) => {
          const run = r.ops.filter((o) => o.machineId === m.id).reduce((a, o) => a + (o.actualMinutes ?? 0), 0);
          const down = r.downs.filter((d) => d.machineId === m.id && d.kind !== 'PLANNED').reduce((a, d) => a + (d.minutes ?? 0), 0);
          const avail = m.plannedHoursPerDay * 60 * r.days;
          return { machine: `${m.code} ${m.name}`, type: m.type, availableHours: round1(avail / 60), runHours: round1(run / 60), downHours: round1(down / 60), utilization: avail ? round1((run / avail) * 100) : null, breakdowns: r.downs.filter((d) => d.machineId === m.id && d.kind === 'BREAKDOWN').length, nextPm: m.nextPmDue?.toISOString().slice(0, 10) ?? '-' };
        });
        return { ...base, columns: c(['machine', 'Machine'], ['type', 'Type'], ['availableHours', 'Available h'], ['runHours', 'Run h'], ['downHours', 'Unplanned down h'], ['utilization', 'Utilization %'], ['breakdowns', 'Breakdowns'], ['nextPm', 'Next PM']), rows };
      }
      case 'capacity-utilization': {
        const days = workDays(from, to);
        const rows = [];
        for (const dept of ['MECHANICAL', 'ELECTRICAL', 'COPPER', 'QUALITY'] as Department[]) {
          const emps = await this.prisma.employee.count({ where: { factoryId, isActive: true, department: { equals: dept, mode: 'insensitive' } } });
          const lab = await this.labour(factoryId, dept, from, to);
          const cap = emps * (SHIFT_MIN[dept] ?? 540) * days;
          const load = await this.prisma.panelOperation.aggregate({ where: { factoryId, department: dept, status: { in: ['READY', 'WAITING', 'IN_PROGRESS', 'PAUSED'] } }, _sum: { stdMinutes: true } });
          rows.push({ dept, people: emps, capacityHours: round1(cap / 60), bookedHours: round1(lab.direct / 60), utilization: cap ? round1((lab.direct / cap) * 100) : null, openLoadHours: round1(Number(load._sum.stdMinutes ?? 0) / 60) });
        }
        return { ...base, columns: c(['dept', 'Department'], ['people', 'People'], ['capacityHours', 'Capacity h'], ['bookedHours', 'Booked h'], ['utilization', 'Utilization %'], ['openLoadHours', 'Open load (std h)']), rows };
      }
      case 'delayed-orders': {
        const os = await this.prisma.productionOrder.findMany({ where: { factoryId, deletedAt: null, plannedEnd: { lt: to }, OR: [{ completedAt: null }, { completedAt: { gt: this.prisma.productionOrder.fields.plannedEnd } }], status: { notIn: ['CANCELLED'] } }, include: { salesOrderLine: { select: { tag: true, salesOrder: { select: { project: { select: { code: true } } } } } } }, orderBy: { plannedEnd: 'asc' } });
        return {
          ...base, columns: c(['orderNo', 'Work order'], ['job', 'Job'], ['project', 'Project'], ['tag', 'Tag'], ['plannedEnd', 'Planned end'], ['status', 'Status'], ['prep', 'Preparation'], ['daysLate', 'Days late'], ['reason', 'Hold / reason']),
          rows: os.map((o) => ({ orderNo: o.orderNo, job: o.jobNo ?? '-', project: o.salesOrderLine.salesOrder.project.code, tag: o.salesOrderLine.tag, plannedEnd: o.plannedEnd!.toISOString().slice(0, 10), status: o.status, prep: o.prepStatus, daysLate: round1(((o.completedAt ? +o.completedAt : Date.now()) - +o.plannedEnd!) / DAY), reason: o.holdReason ?? '-' })),
        };
      }
      case 'quality-summary': {
        const defs = KPI_CATALOG.filter((d) => d.department === 'QUALITY' || ['MECH-FPY', 'ELEC-WER', 'CU-FPY', 'MECH-RWK', 'CU-SCR'].includes(d.code));
        const rows = [];
        for (const d of defs) {
          const v = await this.compute(factoryId, d, from, to);
          rows.push({ kpi: d.name, department: d.department, value: v.value, unit: d.unit, target: d.targetText, status: kpiStatus(v.value, d.target, d.direction), basis: v.denominator ?? '-' });
        }
        const ncr = await this.prisma.ncr.groupBy({ by: ['status'], where: { factoryId, createdAt: { gte: from, lt: to } }, _count: { _all: true } });
        return { ...base, columns: c(['kpi', 'KPI'], ['department', 'Department'], ['value', 'Value'], ['unit', 'Unit'], ['target', 'Target'], ['status', 'Status'], ['basis', 'Basis']), rows, summary: Object.fromEntries(ncr.map((n) => [`NCR ${n.status}`, n._count._all])) };
      }
      case 'delivery-performance': {
        const os = await this.prisma.productionOrder.findMany({ where: { factoryId, OR: [{ readyForShippingAt: { gte: from, lt: to } }, { completedAt: { gte: from, lt: to } }] }, include: { salesOrderLine: { select: { requiredDate: true, tag: true, salesOrder: { select: { project: { select: { code: true } } } } } } } });
        const rows = os.map((o) => {
          const done = o.readyForShippingAt ?? o.completedAt!;
          const req = o.salesOrderLine.requiredDate ?? o.plannedEnd;
          return { orderNo: o.orderNo, project: o.salesOrderLine.salesOrder.project.code, tag: o.salesOrderLine.tag, required: req?.toISOString().slice(0, 10) ?? '-', ready: done.toISOString().slice(0, 10), onTime: req ? +done <= +req + DAY - 1 : null, daysVariance: req ? round1((+done - +req) / DAY) : null };
        });
        const judged = rows.filter((r) => r.onTime != null);
        return { ...base, columns: c(['orderNo', 'Work order'], ['project', 'Project'], ['tag', 'Tag'], ['required', 'Required'], ['ready', 'Ready'], ['onTime', 'On time'], ['daysVariance', 'Days +/-']), rows, summary: { onTimePct: judged.length ? round1((judged.filter((r) => r.onTime).length / judged.length) * 100) : null } };
      }
      case 'orders-summary': {
        const os = await this.prisma.productionOrder.findMany({ where: { factoryId, deletedAt: null, OR: [{ createdAt: { gte: from, lt: to } }, { status: { notIn: ['CLOSED', 'CANCELLED'] } }] }, include: { _count: { select: { panelUnits: true } }, salesOrderLine: { select: { tag: true } } }, orderBy: { orderNo: 'asc' } });
        const rows = os.map((o) => ({ orderNo: o.orderNo, job: o.jobNo ?? '-', item: o.itemNo ?? '-', type: o.orderType, tag: o.salesOrderLine.tag, quantity: o.quantity, units: o._count.panelUnits, prep: o.prepStatus, status: o.status, plannedEnd: o.plannedEnd?.toISOString().slice(0, 10) ?? '-' }));
        const byStatus: Record<string, number> = {};
        for (const r of rows) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
        return { ...base, columns: c(['orderNo', 'Work order'], ['job', 'Job'], ['item', 'Item'], ['type', 'Type'], ['tag', 'Tag'], ['quantity', 'Qty'], ['units', 'Units released'], ['prep', 'Preparation'], ['status', 'Status'], ['plannedEnd', 'Planned end']), rows, summary: byStatus };
      }
    }
    throw new BadRequestException('Unknown report');
  }

  async reportCsv(user: Actor, code: string, q: { from?: string; to?: string }) {
    const r = await this.report(user, code, q);
    const esc = (v: unknown) => {
      const s = v == null ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [r.columns.map((c) => esc(c.label)).join(','), ...r.rows.map((row) => r.columns.map((c) => esc(row[c.key])).join(','))];
    return { filename: `${r.code}_${r.from.slice(0, 10)}_${r.to.slice(0, 10)}.csv`, csv: '﻿' + lines.join('\r\n') };
  }

  // ═════════════════════════════════════════════════════════ Phase 2 insights (UC-093..UC-099)

  /**
   * Statistical early warnings from the records the MES already holds. Each
   * insight shows its evidence so a planner can check it; the models are
   * transparent rules and rates, ready to be swapped for trained models once
   * enough history exists.
   */
  async insights(user: Actor) {
    requirePermission(user, 'cockpit:read');
    const factoryId = factoryOf(user);
    const now = Date.now();
    const d60 = new Date(now - 60 * DAY);

    // UC-094 predictive delay: remaining standard hours against the crew capacity left before the planned end.
    const orders = await this.prisma.productionOrder.findMany({
      where: { factoryId, deletedAt: null, status: { in: ['PLANNED', 'RELEASE_BLOCKED', 'RELEASED', 'IN_PROGRESS'] } },
      include: { panelUnits: { include: { panelOperations: { select: { status: true, stdMinutes: true, department: true } } } }, routing: { include: { routingOperations: { select: { stdMinutes: true } } } }, shortageItems: { where: { status: { not: 'RESOLVED' } } } },
    });
    const people = await this.prisma.employee.count({ where: { factoryId, isActive: true, department: { in: ['MECHANICAL', 'ELECTRICAL'], mode: 'insensitive' } } });
    const lab30 = await this.labour(factoryId, null, new Date(now - 30 * DAY), new Date(now));
    const util = people ? Math.min(1, lab30.direct / (people * 540 * workDays(new Date(now - 30 * DAY), new Date(now)))) || 0.6 : 0.6;
    const openLoad = orders.reduce((a, o) => a + o.panelUnits.flatMap((p) => p.panelOperations).filter((x) => x.status !== 'COMPLETED' && x.status !== 'SKIPPED').reduce((s, x) => s + (x.stdMinutes ?? 0), 0), 0);
    const dailyCapacity = Math.max(people * 540 * util, 1);
    const delay = orders.filter((o) => o.plannedEnd).map((o) => {
      const ops = o.panelUnits.flatMap((p) => p.panelOperations);
      const remaining = ops.length ? ops.filter((x) => x.status !== 'COMPLETED' && x.status !== 'SKIPPED').reduce((a, x) => a + (x.stdMinutes ?? 0), 0) : o.routing.routingOperations.reduce((a, r) => a + (r.stdMinutes ?? 0), 0) * o.quantity;
      // Share of the plant's capacity this order gets = its share of the open load.
      const share = openLoad ? Math.max(remaining / openLoad, 0.05) : 1;
      const daysNeeded = remaining / (dailyCapacity * share);
      const daysLeft = (+o.plannedEnd! - now) / DAY;
      const shortages = o.shortageItems.length;
      const score = Math.max(0, Math.min(100, Math.round((daysNeeded / Math.max(daysLeft, 0.5)) * 60 + (shortages ? 25 : 0) + (o.status === 'RELEASE_BLOCKED' ? 15 : 0))));
      return { orderNo: o.orderNo, jobNo: o.jobNo, plannedEnd: o.plannedEnd, remainingStdHours: round1(remaining / 60), daysNeeded: round1(daysNeeded), daysLeft: round1(daysLeft), shortages, score, level: score >= 70 ? 'HIGH' : score >= 40 ? 'MEDIUM' : 'LOW' };
    }).sort((a, b) => b.score - a.score);

    // UC-097 predictive shortage: open shortages with no ETA or an ETA after the planned start.
    const shortages = await this.prisma.shortageItem.findMany({ where: { factoryId, status: { not: 'RESOLVED' } }, include: { item: { select: { itemNo: true, description: true } }, productionOrder: { select: { orderNo: true, plannedStart: true } }, copperWorkOrder: { select: { cwoNo: true, plannedStart: true } } } });
    const shortageRisk = shortages.map((s) => {
      const need = s.productionOrder?.plannedStart ?? s.copperWorkOrder?.plannedStart ?? null;
      const late = s.eta && need ? (+s.eta - +need) / DAY : null;
      const level = !s.eta ? 'HIGH' : late != null && late > 0 ? (late > 5 ? 'HIGH' : 'MEDIUM') : 'LOW';
      return { order: s.productionOrder?.orderNo ?? s.copperWorkOrder?.cwoNo, item: s.item.itemNo, description: s.item.description, short: Number(s.shortQty), eta: s.eta, neededBy: need, daysLate: late != null ? round1(late) : null, level };
    }).sort((a, b) => (a.level === b.level ? 0 : a.level === 'HIGH' ? -1 : 1));

    // UC-096 predictive quality: failure rate by client step against the plant average (last 60 days).
    const [torque, wiring, iqiFails, iqiAll] = await Promise.all([
      this.prisma.torqueRecord.findMany({ where: { factoryId, createdAt: { gte: d60 } }, select: { result: true, jointRef: true, toolId: true, operation: { select: { clientStep: true, name: true } }, tool: { select: { assetNo: true } }, actualNm: true, targetNm: true } }),
      this.prisma.wiringCheckRecord.findMany({ where: { factoryId, createdAt: { gte: d60 } }, select: { result: true, circuitType: true } }),
      this.prisma.inspectionResult.groupBy({ by: ['fieldKey'], where: { result: 'FAIL', inspection: { factoryId, type: 'INTEGRATED', createdAt: { gte: d60 } } }, _count: { _all: true } }),
      this.prisma.inspection.count({ where: { factoryId, type: 'INTEGRATED', createdAt: { gte: d60 } } }),
    ]);
    const quality = [
      ...iqiFails.map((f) => ({ area: `Inspection item ${f.fieldKey}`, failures: f._count._all, of: iqiAll, rate: iqiAll ? round1((f._count._all / iqiAll) * 100) : null })),
      ...Object.entries(wiring.reduce<Record<string, { f: number; n: number }>>((a, w) => { const k = w.circuitType; a[k] = a[k] ?? { f: 0, n: 0 }; a[k].n++; if (w.result === 'FAIL') a[k].f++; return a; }, {})).map(([k, v]) => ({ area: `Wiring ${k.toLowerCase().replace('_', ' ')}`, failures: v.f, of: v.n, rate: round1((v.f / v.n) * 100) })),
    ].filter((x) => x.failures > 0).sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0));

    // UC-099 torque risk: joints and wrenches with repeated failures or a drift from target.
    const joints = new Map<string, { joint: string; step: string; n: number; fail: number; dev: number }>();
    const tools = new Map<string, { tool: string; n: number; dev: number }>();
    for (const t of torque) {
      const k = `${t.operation?.clientStep ?? ''}|${t.jointRef}`;
      const j = joints.get(k) ?? { joint: t.jointRef, step: t.operation?.clientStep ?? t.operation?.name ?? '-', n: 0, fail: 0, dev: 0 };
      j.n++; if (t.result === 'FAIL') j.fail++; j.dev += ((t.actualNm - t.targetNm) / t.targetNm) * 100;
      joints.set(k, j);
      if (t.tool) { const w = tools.get(t.tool.assetNo) ?? { tool: t.tool.assetNo, n: 0, dev: 0 }; w.n++; w.dev += ((t.actualNm - t.targetNm) / t.targetNm) * 100; tools.set(t.tool.assetNo, w); }
    }
    const torqueRisk = {
      joints: [...joints.values()].filter((j) => j.fail > 0).map((j) => ({ ...j, failRate: round1((j.fail / j.n) * 100), meanDeviationPct: round1(j.dev / j.n) })).sort((a, b) => b.failRate - a.failRate).slice(0, 15),
      tools: [...tools.values()].map((w) => ({ tool: w.tool, readings: w.n, meanDeviationPct: round1(w.dev / w.n) })).filter((w) => Math.abs(w.meanDeviationPct) >= 3).sort((a, b) => Math.abs(b.meanDeviationPct) - Math.abs(a.meanDeviationPct)),
    };

    // UC-098 predictive maintenance: breakdowns, MTBF and PM due per machine.
    const machines = await this.prisma.machine.findMany({ where: { factoryId, isActive: true }, include: { machineDowntimes: { where: { startAt: { gte: d60 } } } } });
    const maintenance = machines.map((m) => {
      const br = m.machineDowntimes.filter((d) => d.kind === 'BREAKDOWN');
      const runHours = m.plannedHoursPerDay * workDays(d60, new Date(now));
      const mtbf = br.length ? round1(runHours / br.length) : null;
      const pmDays = m.nextPmDue ? round1((+m.nextPmDue - now) / DAY) : null;
      const score = Math.min(100, br.length * 25 + (pmDays != null && pmDays < 0 ? 40 : pmDays != null && pmDays < 7 ? 20 : 0) + (m.status === 'DOWN' ? 30 : 0));
      return { machine: `${m.code} ${m.name}`, machineAr: `${m.code} ${m.nameAr ?? m.name}`, status: m.status, breakdowns60d: br.length, mtbfHours: mtbf, pmDueInDays: pmDays, score, level: score >= 60 ? 'HIGH' : score >= 30 ? 'MEDIUM' : 'LOW' };
    }).sort((a, b) => b.score - a.score);

    // UC-095 scheduling optimisation: ready work ranked by critical ratio (time left ÷ work left).
    const ready = await this.prisma.panelOperation.findMany({ where: { factoryId, status: 'READY' }, include: { panel: { select: { serialNo: true, productionOrder: { select: { orderNo: true, plannedEnd: true, priority: true } } } } }, take: 200 });
    const schedule = ready.map((o) => {
      const end = o.panel.productionOrder.plannedEnd;
      const left = end ? (+end - now) / 3600000 : 9999;
      const cr = round1(left / Math.max((o.stdMinutes ?? 60) / 60, 0.25));
      return { unit: o.panel.serialNo, order: o.panel.productionOrder.orderNo, operation: `${o.clientStep ?? o.opNo} ${o.name}`, operationAr: `${o.clientStep ?? o.opNo} ${o.nameAr ?? o.name}`, department: o.department, stdHours: round1((o.stdMinutes ?? 0) / 60), priority: o.panel.productionOrder.priority, criticalRatio: cr };
    }).sort((a, b) => a.priority - b.priority || a.criticalRatio - b.criticalRatio).slice(0, 30);

    // UC-093 optimisation: where waiting time accumulates.
    const waits = await this.prisma.operationLabour.groupBy({ by: ['reasonCodeId'], where: { factoryId, type: 'WAITING', startAt: { gte: d60 } }, _sum: { minutes: true }, _count: { _all: true } });
    const reasons = await this.prisma.reasonCode.findMany({ where: { id: { in: waits.map((w) => w.reasonCodeId).filter(Boolean) as string[] } } });
    const losses = waits.map((w) => ({ reason: reasons.find((r) => r.id === w.reasonCodeId)?.name ?? 'Unspecified', reasonAr: reasons.find((r) => r.id === w.reasonCodeId)?.nameAr ?? null, events: w._count._all, hours: round1(Number(w._sum.minutes ?? 0) / 60) })).sort((a, b) => b.hours - a.hours);

    return { generatedAt: new Date(), delay, shortageRisk, quality, torqueRisk, maintenance, schedule, losses };
  }
}
