import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';

import { PrismaService } from '../../database/prisma.service';
import { MesCore } from './core.service';
import { AnalyticsService } from './analytics.service';
import { round1 } from './common';

const DAY = 86400000;

/**
 * Time-based alerts from SOR §14 that no single transaction raises: overdue
 * work orders, calibration and preventive maintenance coming due, long
 * downtime, unanswered andon calls, operations running far past standard,
 * excessive scrap, and KPIs off target. Each alert is raised once per subject
 * per day, so a recurring check never floods the inbox.
 */
@Injectable()
export class WatchdogService {
  private readonly logger = new Logger(WatchdogService.name);
  private readonly sent = new Map<string, number>();
  private running = false;

  constructor(private readonly prisma: PrismaService, private readonly core: MesCore, private readonly analytics: AnalyticsService) {}

  private once(key: string, hours = 24) {
    const last = this.sent.get(key);
    if (last && Date.now() - last < hours * 3600000) return false;
    this.sent.set(key, Date.now());
    return true;
  }

  @Cron(CronExpression.EVERY_10_MINUTES)
  async tick() {
    if (this.running || process.env.WATCHDOG === 'off') return;
    this.running = true;
    try {
      const factories = await this.prisma.factory.findMany({ where: { isActive: true }, select: { id: true } });
      for (const f of factories) await this.check(f.id);
    } catch (e) {
      this.logger.warn(`watchdog: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  /** Daily at 06:00 plant time: KPI snapshots and the off-target alert. */
  @Cron('0 6 * * *')
  async daily() {
    const factories = await this.prisma.factory.findMany({ where: { isActive: true }, select: { id: true } });
    for (const f of factories) {
      try {
        const snaps = await this.analytics.snapshot(f.id);
        const off = snaps.filter((s) => s.status === 'OFF_TARGET');
        if (off.length) {
          const defs = await this.prisma.kpiDefinition.findMany({ where: { id: { in: off.map((o) => o.kpiId) } } });
          this.core.emit('swg.kpi.threshold', {
            factoryId: f.id, title: `${off.length} KPI(s) off target`,
            message: off.slice(0, 5).map((o) => { const d = defs.find((x) => x.id === o.kpiId); return `${d?.name} (${d?.department.toLowerCase()}): ${o.value ?? '-'} ${d?.unit} vs ${d?.targetText}`; }).join('; '),
            link: '/kpis',
          });
        }
      } catch (e) {
        this.logger.warn(`kpi snapshot: ${(e as Error).message}`);
      }
    }
  }

  async check(factoryId: string) {
    const now = new Date();
    const raised: string[] = [];

    // Overdue work orders.
    const overdue = await this.prisma.productionOrder.findMany({ where: { factoryId, deletedAt: null, plannedEnd: { lt: now }, status: { in: ['PLANNED', 'RELEASE_BLOCKED', 'RELEASED', 'IN_PROGRESS'] } }, select: { id: true, orderNo: true, jobNo: true, plannedEnd: true } });
    for (const o of overdue) if (this.once(`overdue:${o.id}`)) {
      this.core.emit('swg.order.overdue', { factoryId, title: `${o.orderNo} is overdue`, message: `Planned end ${o.plannedEnd!.toISOString().slice(0, 10)}, ${round1((+now - +o.plannedEnd!) / DAY)} day(s) late`, link: `/orders?id=${o.id}` });
      raised.push(o.orderNo);
    }

    // Calibration: alert ahead of expiry (per tool lead time, default 30 days); expired tools are taken out of use.
    const tools = await this.prisma.tool.findMany({ where: { factoryId, isActive: true, calibrationDue: { not: null } } });
    for (const t of tools) {
      const days = (+t.calibrationDue! - +now) / DAY;
      if (days < 0 && t.calibrationStatus !== 'OVERDUE' && t.calibrationStatus !== 'OUT_OF_SERVICE') {
        await this.prisma.tool.update({ where: { id: t.id }, data: { calibrationStatus: 'OVERDUE' } });
        this.core.emit('swg.calibration.expired', { factoryId, title: `${t.assetNo} calibration expired`, message: `${t.name}: blocked from use until recalibrated`, link: '/equipment' });
      } else if (days >= 0 && days <= t.alertDaysBefore && this.once(`cal:${t.id}`, 24 * 7)) {
        if (t.calibrationStatus === 'VALID') await this.prisma.tool.update({ where: { id: t.id }, data: { calibrationStatus: 'DUE_SOON' } });
        this.core.emit('swg.calibration.due', { factoryId, title: `${t.assetNo} calibration due in ${Math.ceil(days)} day(s)`, message: `${t.name}, due ${t.calibrationDue!.toISOString().slice(0, 10)}`, link: '/equipment' });
      }
    }

    // Preventive maintenance due.
    const machines = await this.prisma.machine.findMany({ where: { factoryId, isActive: true, nextPmDue: { lt: new Date(+now + 3 * DAY) } } });
    for (const m of machines) if (this.once(`pm:${m.id}`)) {
      this.core.emit('swg.pm.due', { factoryId, title: `PM due: ${m.code} ${m.name}`, message: `Next preventive maintenance ${m.nextPmDue!.toISOString().slice(0, 10)}`, link: '/equipment' });
    }

    // Downtime still open after 30 minutes.
    const downs = await this.prisma.machineDowntime.findMany({ where: { factoryId, endAt: null, startAt: { lt: new Date(+now - 30 * 60000) } }, include: { machine: { select: { code: true, name: true } } } });
    for (const d of downs) if (this.once(`down:${d.id}`, 4)) {
      this.core.emit('swg.downtime.long', { factoryId, title: `${d.machine?.code ?? 'Line'} down for ${Math.round((+now - +d.startAt) / 60000)} min`, message: d.note ?? d.kind.toLowerCase(), link: '/equipment' });
    }

    // Production stops: andon not acknowledged within 15 minutes.
    const andon = await this.prisma.andonCall.findMany({ where: { factoryId, status: 'OPEN', createdAt: { lt: new Date(+now - 15 * 60000) } }, include: { station: { select: { code: true } }, reasonCode: { select: { name: true } } } });
    for (const a of andon) if (this.once(`andon:${a.id}`, 2)) {
      this.core.emit('swg.andon.escalated', { factoryId, title: `Andon at ${a.station.code} unanswered for ${Math.round((+now - +a.createdAt) / 60000)} min`, message: a.reasonCode.name, link: '/cockpit' });
    }

    // Operations running far beyond standard (productivity below target / schedule delay).
    const slow = await this.prisma.panelOperation.findMany({ where: { factoryId, status: 'IN_PROGRESS', stdMinutes: { gt: 0 }, startedAt: { not: null } }, include: { panel: { select: { serialNo: true, id: true } } } });
    for (const o of slow) {
      const mins = (+now - +o.startedAt!) / 60000;
      if (mins > (o.stdMinutes ?? 0) * 1.5 && mins - (o.stdMinutes ?? 0) > 30 && this.once(`slow:${o.id}`, 8)) {
        this.core.emit('swg.op.delayed', { factoryId, title: `${o.panel.serialNo} ${o.clientStep ?? o.opNo}: ${Math.round(mins)} min vs ${o.stdMinutes} std`, message: o.name, link: `/station/traveler/${o.panel.id}` });
      }
    }

    // Excessive scrap: approved copper scrap in the last 24 h above 3 % of copper issued.
    const since = new Date(+now - DAY);
    const scrap = await this.prisma.scrapRequest.aggregate({ where: { factoryId, department: 'COPPER', status: { in: ['APPROVED', 'COMPLETED'] }, approvedAt: { gte: since } }, _sum: { weightKg: true } });
    const issued = await this.prisma.copperMaterialIssue.findMany({ where: { factoryId, issuedAt: { gte: since } }, select: { lengthMm: true } });
    const kg = issued.reduce((a, i) => a + (i.lengthMm / 1000) * 8.9, 0);
    const scrapKg = Number(scrap._sum.weightKg ?? 0);
    if (scrapKg > 0 && (!kg || scrapKg / kg > 0.03) && this.once(`scrap:${factoryId}`)) {
      this.core.emit('swg.scrap.excessive', { factoryId, title: `Copper scrap ${round1(scrapKg)} kg in 24 h`, message: kg ? `${round1((scrapKg / kg) * 100)} % of ${round1(kg)} kg issued (target < 3 %)` : 'No copper issued in the period', link: '/copper' });
    }

    // Critical shortages close to the planned start.
    const short = await this.prisma.shortageItem.findMany({ where: { factoryId, status: { in: ['OPEN', 'CRITICAL'] }, productionOrder: { plannedStart: { lt: new Date(+now + 3 * DAY) } } }, include: { item: { select: { itemNo: true } }, productionOrder: { select: { orderNo: true } } } });
    for (const s of short) if (this.once(`short:${s.id}`)) {
      this.core.emit('swg.shortage.critical', { factoryId, title: `${s.productionOrder?.orderNo}: ${s.item.itemNo} short before start`, message: s.eta ? `ETA ${s.eta.toISOString().slice(0, 10)}` : 'No ETA from material planning', link: '/preparation' });
    }
    return raised;
  }
}
