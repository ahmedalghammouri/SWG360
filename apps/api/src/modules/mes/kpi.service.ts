import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma.service';
import { round1 } from './common';

export interface FactoryKpis {
  wipPanels: number;
  /** First-pass yield of routine test, % of first attempts that passed (30 days). */
  fpy: number | null;
  /** On-time delivery, % of orders completed by their planned end (90 days). */
  otd: number | null;
  openNcrs: number;
  activeHolds: number;
  safetyAlerts: number;
  openAndon: number;
  employees: number;
  activeOrders: number;
  shippedPanels30d: number;
}

const WIP = ['RELEASED', 'KITTED', 'IN_ASSEMBLY', 'INSPECTED', 'IN_TEST', 'ON_HOLD', 'TESTED', 'FAT_PASSED'] as const;

/**
 * One engine for plant KPIs: the landing map, the cockpit and the reports read
 * the same definitions. A KPI with no data is null (shown as a dash), not 0.
 */
@Injectable()
export class KpiService {
  constructor(private readonly prisma: PrismaService) {}

  async factoryKpis(factoryIds: string[]): Promise<Map<string, FactoryKpis>> {
    const since30 = new Date(Date.now() - 30 * 86400000);
    const since90 = new Date(Date.now() - 90 * 86400000);
    const where = { factoryId: { in: factoryIds } };
    const [wip, firstRuns, orders, ncrs, holds, alerts, andon, emps, active, shipped] = await Promise.all([
      this.prisma.panelUnit.groupBy({ by: ['factoryId'], where: { ...where, status: { in: [...WIP] } }, _count: { _all: true } }),
      this.prisma.testRun.groupBy({ by: ['factoryId', 'status'], where: { ...where, attempt: 1, status: { in: ['PASSED', 'FAILED'] }, completedAt: { gte: since30 } }, _count: { _all: true } }),
      this.prisma.productionOrder.findMany({ where: { ...where, status: { in: ['COMPLETED', 'CLOSED'] }, completedAt: { gte: since90 }, plannedEnd: { not: null } }, select: { factoryId: true, completedAt: true, plannedEnd: true } }),
      this.prisma.ncr.groupBy({ by: ['factoryId'], where: { ...where, status: { notIn: ['CLOSED', 'CANCELLED'] } }, _count: { _all: true } }),
      this.prisma.hold.groupBy({ by: ['factoryId'], where: { ...where, status: 'ACTIVE' }, _count: { _all: true } }),
      this.prisma.safetyAlert.groupBy({ by: ['factoryId'], where: { ...where, status: { in: ['OPEN', 'ESCALATED', 'ACKNOWLEDGED'] } }, _count: { _all: true } }),
      this.prisma.andonCall.groupBy({ by: ['factoryId'], where: { ...where, status: { not: 'RESOLVED' } }, _count: { _all: true } }),
      this.prisma.employee.groupBy({ by: ['factoryId'], where: { ...where, isActive: true }, _count: { _all: true } }),
      this.prisma.productionOrder.groupBy({ by: ['factoryId'], where: { ...where, deletedAt: null, status: { in: ['RELEASED', 'IN_PROGRESS', 'RELEASE_BLOCKED'] } }, _count: { _all: true } }),
      this.prisma.panelUnit.groupBy({ by: ['factoryId'], where: { ...where, status: 'SHIPPED', shippedAt: { gte: since30 } }, _count: { _all: true } }),
    ]);
    const c = (rows: Array<{ factoryId: string; _count: { _all: number } }>, id: string) => rows.find((r) => r.factoryId === id)?._count._all ?? 0;
    const out = new Map<string, FactoryKpis>();
    for (const id of factoryIds) {
      const pass = firstRuns.filter((r) => r.factoryId === id && r.status === 'PASSED').reduce((a, r) => a + r._count._all, 0);
      const all = firstRuns.filter((r) => r.factoryId === id).reduce((a, r) => a + r._count._all, 0);
      const done = orders.filter((o) => o.factoryId === id);
      const onTime = done.filter((o) => o.completedAt! <= o.plannedEnd!).length;
      out.set(id, {
        wipPanels: c(wip, id),
        fpy: all ? round1((pass / all) * 100) : null,
        otd: done.length ? round1((onTime / done.length) * 100) : null,
        openNcrs: c(ncrs, id),
        activeHolds: c(holds, id),
        safetyAlerts: c(alerts, id),
        openAndon: c(andon, id),
        employees: c(emps, id),
        activeOrders: c(active, id),
        shippedPanels30d: c(shipped, id),
      });
    }
    return out;
  }

  /** Cockpit: the plant on one screen. */
  async cockpit(factoryId: string) {
    const kpis = (await this.factoryKpis([factoryId])).get(factoryId)!;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const since30 = new Date(Date.now() - 30 * 86400000);
    const [panels, stages, scans, torque, labourToday, shortages, integration, calDue, ncrBySev, ncrByDefect, recentNcr, andon, alerts, testTrend, permits] = await Promise.all([
      this.prisma.panelUnit.groupBy({ by: ['status'], where: { factoryId }, _count: { _all: true } }),
      this.prisma.panelOperation.findMany({
        where: { factoryId, status: { in: ['IN_PROGRESS', 'PAUSED', 'READY'] }, panel: { status: { in: [...WIP] } } },
        select: { status: true, stage: { select: { code: true, name: true, nameAr: true, sortOrder: true, color: true } }, panelId: true },
      }),
      this.prisma.scanEvent.groupBy({ by: ['result'], where: { factoryId, createdAt: { gte: since30 } }, _count: { _all: true } }),
      this.prisma.torqueRecord.groupBy({ by: ['result'], where: { factoryId, createdAt: { gte: since30 } }, _count: { _all: true } }),
      this.prisma.operationLabour.groupBy({ by: ['type'], where: { factoryId, startAt: { gte: today } }, _sum: { minutes: true } }),
      this.prisma.kitLine.count({ where: { isShort: true, kit: { factoryId, status: { in: ['PLANNED', 'PICKING', 'SHORT'] } } } }),
      this.prisma.integrationMessage.groupBy({ by: ['status'], where: { factoryId }, _count: { _all: true } }),
      this.prisma.tool.count({ where: { factoryId, isActive: true, calibrationDue: { lte: new Date(Date.now() + 14 * 86400000) } } }),
      this.prisma.ncr.groupBy({ by: ['severity'], where: { factoryId, status: { notIn: ['CLOSED', 'CANCELLED'] } }, _count: { _all: true } }),
      this.prisma.ncr.groupBy({ by: ['defectCodeId'], where: { factoryId, createdAt: { gte: new Date(Date.now() - 90 * 86400000) } }, _count: { _all: true } }),
      this.prisma.ncr.findMany({ where: { factoryId }, orderBy: { createdAt: 'desc' }, take: 6, include: { panel: { select: { serialNo: true } } } }),
      this.prisma.andonCall.findMany({ where: { factoryId, status: { not: 'RESOLVED' } }, include: { station: true, reasonCode: true }, orderBy: { createdAt: 'desc' } }),
      this.prisma.safetyAlert.findMany({ where: { factoryId, status: { in: ['OPEN', 'ESCALATED', 'ACKNOWLEDGED'] } }, include: { area: true, camera: true }, orderBy: { createdAt: 'desc' }, take: 10 }),
      this.prisma.testRun.findMany({ where: { factoryId, status: { in: ['PASSED', 'FAILED'] }, completedAt: { gte: new Date(Date.now() - 56 * 86400000) } }, select: { status: true, attempt: true, completedAt: true } }),
      this.prisma.permit.count({ where: { factoryId, status: 'ACTIVE' } }),
    ]);
    const orderStatus = await this.prisma.productionOrder.groupBy({ by: ['status'], where: { factoryId, deletedAt: null }, _count: { _all: true } });
    const oc = (s: string[]) => orderStatus.filter((o) => s.includes(o.status)).reduce((a, o) => a + o._count._all, 0);

    // WIP by stage: one panel counts once, at its earliest open stage.
    const byPanel = new Map<string, (typeof stages)[number]['stage']>();
    for (const s of stages) {
      const cur = byPanel.get(s.panelId);
      if (!cur || s.stage.sortOrder < cur.sortOrder) byPanel.set(s.panelId, s.stage);
    }
    const wipByStage = new Map<string, { code: string; name: string; nameAr: string | null; color: string | null; sortOrder: number; panels: number }>();
    for (const st of byPanel.values()) {
      const cur = wipByStage.get(st.code) ?? { ...st, panels: 0 };
      cur.panels++;
      wipByStage.set(st.code, cur);
    }
    const defects = await this.prisma.defectCode.findMany({ where: { id: { in: ncrByDefect.map((d) => d.defectCodeId).filter((x): x is string => !!x) } } });

    // Weekly first-pass yield for the trend line.
    const weeks = new Map<string, { pass: number; all: number }>();
    for (const r of testTrend) {
      if (r.attempt !== 1 || !r.completedAt) continue;
      const d = new Date(r.completedAt); d.setDate(d.getDate() - d.getDay()); d.setHours(0, 0, 0, 0);
      const k = d.toISOString().slice(0, 10);
      const w = weeks.get(k) ?? { pass: 0, all: 0 };
      w.all++; if (r.status === 'PASSED') w.pass++;
      weeks.set(k, w);
    }
    const accepted = scans.find((s) => s.result === 'ACCEPTED')?._count._all ?? 0;
    const rejected = scans.find((s) => s.result === 'REJECTED')?._count._all ?? 0;
    const tPass = torque.find((s) => s.result === 'PASS')?._count._all ?? 0;
    const tFail = torque.find((s) => s.result === 'FAIL')?._count._all ?? 0;
    return {
      kpis: { ...kpis, activePermits: permits, shortages, calibrationDue: calDue },
      orders: { planned: oc(['PLANNED']), blocked: oc(['RELEASE_BLOCKED']), active: oc(['RELEASED', 'IN_PROGRESS']), completed: oc(['COMPLETED']) },
      panelsByStatus: panels.map((p) => ({ status: p.status, count: p._count._all })),
      wipByStage: [...wipByStage.values()].sort((a, b) => a.sortOrder - b.sortOrder),
      errorProofing: { scansAccepted: accepted, scansRejected: rejected, torquePass: tPass, torqueFail: tFail, torqueFirstTimeRight: tPass + tFail ? round1((tPass / (tPass + tFail)) * 100) : null },
      labourToday: labourToday.map((l) => ({ type: l.type, hours: round1((l._sum.minutes ?? 0) / 60) })),
      integration: integration.map((i) => ({ status: i.status, count: i._count._all })),
      ncrBySeverity: ncrBySev.map((n) => ({ severity: n.severity, count: n._count._all })),
      ncrPareto: ncrByDefect.map((d) => { const x = defects.find((y) => y.id === d.defectCodeId); return { defect: x?.name ?? 'Unclassified', defectAr: x?.nameAr ?? (x ? null : 'غير مصنف'), count: d._count._all }; }).sort((a, b) => b.count - a.count).slice(0, 8),
      recentNcrs: recentNcr,
      andon,
      safetyAlerts: alerts,
      fpyTrend: [...weeks.entries()].sort().map(([week, w]) => ({ week, fpy: round1((w.pass / w.all) * 100), runs: w.all })),
    };
  }

  /** WIP board: every panel in the building with where it is and what it waits for. */
  async wipBoard(factoryId: string) {
    const panels = await this.prisma.panelUnit.findMany({
      where: { factoryId, status: { in: [...WIP] } },
      include: {
        productionOrder: { select: { id: true, orderNo: true, plannedEnd: true, priority: true, salesOrderLine: { select: { salesOrder: { select: { project: { select: { code: true, name: true } } } } } } } },
        currentArea: { select: { code: true, name: true, nameAr: true } },
        currentStation: { select: { code: true } },
        panelOperations: { select: { opNo: true, name: true, nameAr: true, status: true, startedAt: true, stdMinutes: true, stage: { select: { code: true, name: true, nameAr: true, sortOrder: true, color: true } } }, orderBy: { opNo: 'asc' } },
        holds: { where: { status: 'ACTIVE' }, select: { holdNo: true, reason: true } },
      },
      orderBy: { serialNo: 'asc' },
    });
    return panels.map((p) => {
      const ops = p.panelOperations;
      const open = ops.filter((o) => o.status !== 'COMPLETED' && o.status !== 'SKIPPED');
      const current = open.find((o) => o.status === 'IN_PROGRESS' || o.status === 'PAUSED') ?? open.find((o) => o.status === 'READY') ?? open[0];
      const done = ops.filter((o) => o.status === 'COMPLETED').length;
      const { panelOperations, ...rest } = p;
      return { ...rest, progress: ops.length ? Math.round((done / ops.length) * 100) : 0, opsDone: done, opsTotal: ops.length, current: current ?? null, stage: current?.stage ?? null };
    });
  }

  /**
   * Labour: hours by person and type, earned standard hours, efficiency.
   * A finished step's standard time is shared between the people who booked
   * direct time on it, in proportion to their minutes, so crews are not double counted.
   */
  async labour(factoryId: string, from: Date, to: Date) {
    const rows = await this.prisma.operationLabour.findMany({
      where: { factoryId, startAt: { gte: from, lt: to } },
      include: { employee: { select: { employeeNo: true, name: true, nameAr: true } }, operation: { select: { stdMinutes: true, status: true, opNo: true } }, reasonCode: true },
    });
    const opDirect = new Map<string, number>();
    for (const r of rows) if (r.type === 'DIRECT') opDirect.set(r.operationId, (opDirect.get(r.operationId) ?? 0) + (r.minutes ?? 0));
    const by = new Map<string, { employeeNo: string; name: string; nameAr: string | null; direct: number; rework: number; waiting: number; indirect: number; earned: number; ops: Set<string> }>();
    const waiting = new Map<string, { nameAr: string | null; m: number }>();
    for (const r of rows) {
      const e = by.get(r.employeeId) ?? { employeeNo: r.employee.employeeNo, name: r.employee.name, nameAr: r.employee.nameAr, direct: 0, rework: 0, waiting: 0, indirect: 0, earned: 0, ops: new Set<string>() };
      const m = r.minutes ?? 0;
      if (r.type === 'DIRECT') e.direct += m;
      if (r.type === 'REWORK') e.rework += m;
      if (r.type === 'INDIRECT') e.indirect += m;
      if (r.type === 'WAITING') {
        e.waiting += m;
        const k = r.reasonCode?.name ?? 'Unspecified';
        const w = waiting.get(k) ?? { nameAr: r.reasonCode?.nameAr ?? null, m: 0 };
        w.m += m; waiting.set(k, w);
      }
      if (r.type === 'DIRECT' && r.operation.status === 'COMPLETED') {
        const total = opDirect.get(r.operationId) ?? 0;
        e.earned += total ? (r.operation.stdMinutes ?? 0) * (m / total) : 0;
        e.ops.add(r.operationId);
      }
      by.set(r.employeeId, e);
    }
    const people = [...by.values()].map((e) => ({
      employeeNo: e.employeeNo, name: e.name, nameAr: e.nameAr,
      directH: round1(e.direct / 60), reworkH: round1(e.rework / 60), waitingH: round1(e.waiting / 60), indirectH: round1(e.indirect / 60), earnedH: round1(e.earned / 60),
      steps: e.ops.size,
      efficiency: e.direct ? round1((e.earned / e.direct) * 100) : null,
    })).sort((a, b) => b.directH - a.directH);
    return { people, waitingByReason: [...waiting.entries()].map(([reason, w]) => ({ reason, reasonAr: w.nameAr, hours: round1(w.m / 60) })).sort((a, b) => b.hours - a.hours) };
  }

  /** Load vs capacity by area, next weeks, from open operations' standard time. */
  async capacity(factoryId: string) {
    const ops = await this.prisma.panelOperation.findMany({
      where: { factoryId, status: { in: ['WAITING', 'READY', 'IN_PROGRESS', 'PAUSED'] } },
      select: { stdMinutes: true, area: { select: { code: true, name: true, nameAr: true } }, panel: { select: { productionOrder: { select: { plannedEnd: true } } } } },
    });
    const teams = await this.prisma.teamMember.findMany({ where: { team: { factoryId, isActive: true }, toDate: null }, include: { team: { include: { area: true } } } });
    const heads = new Map<string, number>();
    for (const t of teams) if (t.team.area) heads.set(t.team.area.code, (heads.get(t.team.area.code) ?? 0) + 1);
    const load = new Map<string, { area: string; name: string; nameAr: string | null; hours: number }>();
    for (const o of ops) {
      if (!o.area) continue;
      const cur = load.get(o.area.code) ?? { area: o.area.code, name: o.area.name, nameAr: o.area.nameAr, hours: 0 };
      cur.hours += (o.stdMinutes ?? 0) / 60;
      load.set(o.area.code, cur);
    }
    // 7.5 h x 5 days per head per week at 85% availability (heads counted over both shifts).
    return [...load.values()].map((l) => {
      const weekly = (heads.get(l.area) ?? 0) * 7.5 * 5 * 0.85;
      return { ...l, hours: round1(l.hours), heads: heads.get(l.area) ?? 0, weeklyCapacityH: round1(weekly), weeksOfWork: weekly ? round1(l.hours / weekly) : null };
    });
  }
}
