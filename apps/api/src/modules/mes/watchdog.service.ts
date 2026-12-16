import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { Cron, CronExpression } from '@nestjs/schedule';

import { PrismaService } from '../../database/prisma.service';
import { MesCore } from './core.service';
import { AnalyticsService } from './analytics.service';
import { round1, requirePermission, factoryOf } from './common';
import type { Actor } from './common';

const DAY = 86400000;

/** Alert thresholds (SOR §14); each plant can change them in Notification rules. */
export const ALERT_DEFAULTS = {
  downtimeMin: 30, // open downtime longer than this
  andonMin: 15, // andon call not acknowledged within this
  slowFactor: 1.5, // operation running longer than standard x this ...
  slowExtraMin: 30, // ... and at least this many minutes over standard
  scrapPct: 3, // approved copper scrap over 24 h, % of copper issued
  shortageLeadDays: 3, // open shortage this close to the planned start
  lateStartDays: 1, // order not started this many days after its planned start
  pmLeadDays: 3, // preventive maintenance due within this
};
export type AlertSettings = typeof ALERT_DEFAULTS;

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

  async settings(factoryId: string): Promise<AlertSettings> {
    const f = await this.prisma.factory.findUnique({ where: { id: factoryId }, select: { settings: true } });
    const saved = ((f?.settings ?? {}) as { alerts?: Partial<AlertSettings> }).alerts ?? {};
    return { ...ALERT_DEFAULTS, ...saved };
  }

  async getSettings(user: Actor) {
    requirePermission(user, 'config:read');
    return this.settings(factoryOf(user));
  }

  async saveSettings(user: Actor, body: Partial<AlertSettings>) {
    requirePermission(user, 'config:write');
    const factoryId = factoryOf(user);
    const next: Partial<AlertSettings> = {};
    for (const k of Object.keys(ALERT_DEFAULTS) as Array<keyof AlertSettings>) {
      const v = body[k];
      if (v == null) continue;
      const n = Number(v);
      if (!Number.isFinite(n) || n <= 0 || n > 10000) throw new BadRequestException(`${k} must be a positive number`);
      next[k] = n;
    }
    const f = await this.prisma.factory.findUniqueOrThrow({ where: { id: factoryId }, select: { settings: true } });
    const settings = (f.settings ?? {}) as Record<string, unknown>;
    const alerts = { ...((settings.alerts as object) ?? {}), ...next };
    await this.prisma.factory.update({ where: { id: factoryId }, data: { settings: { ...settings, alerts } as Prisma.InputJsonValue } });
    return this.settings(factoryId);
  }

  /** Daily at 06:00 plant time: KPI snapshots and the off-target alert. */
  @Cron('0 6 * * *')
  async daily() {
    const factories = await this.prisma.factory.findMany({ where: { isActive: true }, select: { id: true } });
    for (const f of factories) {
      this.sent.delete(`kpi:${f.id}`);
      await this.kpiAlerts(f.id);
    }
  }

  /** KPI snapshot and the "KPI threshold exceeded" alert, at most once a day per plant (also on demand). */
  async kpiAlerts(factoryId: string) {
    if (!this.once(`kpi:${factoryId}`, 24)) return;
    {
      const f = { id: factoryId };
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
    const cfg = await this.settings(factoryId);

    // Orders not started on their planned start date (schedule delay).
    const late = await this.prisma.productionOrder.findMany({
      where: { factoryId, deletedAt: null, orderType: { not: 'REWORK' }, status: { in: ['PLANNED', 'RELEASE_BLOCKED', 'RELEASED'] }, plannedStart: { lt: new Date(+now - cfg.lateStartDays * DAY) } },
      select: { id: true, orderNo: true, plannedStart: true, status: true },
    });
    for (const o of late) if (this.once(`late:${o.id}`)) {
      this.core.emit('swg.order.latestart', { factoryId, title: `${o.orderNo} not started on its planned start date`, message: `Planned start ${o.plannedStart!.toISOString().slice(0, 10)}, still ${o.status.toLowerCase().replace('_', ' ')}`, link: `/orders?id=${o.id}` });
    }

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
    const machines = await this.prisma.machine.findMany({ where: { factoryId, isActive: true, nextPmDue: { lt: new Date(+now + cfg.pmLeadDays * DAY) } } });
    for (const m of machines) if (this.once(`pm:${m.id}`)) {
      this.core.emit('swg.pm.due', { factoryId, title: `PM due: ${m.code} ${m.name}`, message: `Next preventive maintenance ${m.nextPmDue!.toISOString().slice(0, 10)}`, link: '/equipment' });
    }

    // Downtime still open after 30 minutes.
    const downs = await this.prisma.machineDowntime.findMany({ where: { factoryId, endAt: null, startAt: { lt: new Date(+now - cfg.downtimeMin * 60000) } }, include: { machine: { select: { code: true, name: true } } } });
    for (const d of downs) if (this.once(`down:${d.id}`, 4)) {
      this.core.emit('swg.downtime.long', { factoryId, title: `${d.machine?.code ?? 'Line'} down for ${Math.round((+now - +d.startAt) / 60000)} min`, message: d.note ?? d.kind.toLowerCase(), link: '/equipment' });
    }

    // Production stops: andon not acknowledged within 15 minutes.
    const andon = await this.prisma.andonCall.findMany({ where: { factoryId, status: 'OPEN', createdAt: { lt: new Date(+now - cfg.andonMin * 60000) } }, include: { station: { select: { code: true } }, reasonCode: { select: { name: true } } } });
    for (const a of andon) if (this.once(`andon:${a.id}`, 2)) {
      this.core.emit('swg.andon.escalated', { factoryId, title: `Andon at ${a.station.code} unanswered for ${Math.round((+now - +a.createdAt) / 60000)} min`, message: a.reasonCode.name, link: '/cockpit' });
    }

    // Operations running far beyond standard (productivity below target / schedule delay).
    const slow = await this.prisma.panelOperation.findMany({ where: { factoryId, status: 'IN_PROGRESS', stdMinutes: { gt: 0 }, startedAt: { not: null } }, include: { panel: { select: { serialNo: true, id: true } } } });
    for (const o of slow) {
      const mins = (+now - +o.startedAt!) / 60000;
      if (mins > (o.stdMinutes ?? 0) * cfg.slowFactor && mins - (o.stdMinutes ?? 0) > cfg.slowExtraMin && this.once(`slow:${o.id}`, 8)) {
        this.core.emit('swg.op.delayed', { factoryId, title: `${o.panel.serialNo} ${o.clientStep ?? o.opNo}: ${Math.round(mins)} min vs ${o.stdMinutes} std`, message: o.name, link: `/station/traveler/${o.panel.id}` });
      }
    }

    // Excessive scrap: approved copper scrap in the last 24 h above 3 % of copper issued.
    const since = new Date(+now - DAY);
    const scrap = await this.prisma.scrapRequest.aggregate({ where: { factoryId, department: 'COPPER', status: { in: ['APPROVED', 'COMPLETED'] }, approvedAt: { gte: since } }, _sum: { weightKg: true } });
    const issued = await this.prisma.copperMaterialIssue.findMany({ where: { factoryId, issuedAt: { gte: since } }, select: { lengthMm: true } });
    const kg = issued.reduce((a, i) => a + (i.lengthMm / 1000) * 8.9, 0);
    const scrapKg = Number(scrap._sum.weightKg ?? 0);
    if (scrapKg > 0 && (!kg || scrapKg / kg > cfg.scrapPct / 100) && this.once(`scrap:${factoryId}`)) {
      this.core.emit('swg.scrap.excessive', { factoryId, title: `Copper scrap ${round1(scrapKg)} kg in 24 h`, message: kg ? `${round1((scrapKg / kg) * 100)} % of ${round1(kg)} kg issued (limit ${cfg.scrapPct} %)` : 'No copper issued in the period', link: '/copper' });
    }

    // Critical shortages close to the planned start.
    const short = await this.prisma.shortageItem.findMany({ where: { factoryId, status: { in: ['OPEN', 'CRITICAL'] }, productionOrder: { plannedStart: { lt: new Date(+now + cfg.shortageLeadDays * DAY) } } }, include: { item: { select: { itemNo: true } }, productionOrder: { select: { orderNo: true } } } });
    for (const s of short) if (this.once(`short:${s.id}`)) {
      this.core.emit('swg.shortage.critical', { factoryId, title: `${s.productionOrder?.orderNo}: ${s.item.itemNo} short before start`, message: s.eta ? `ETA ${s.eta.toISOString().slice(0, 10)}` : 'No ETA from material planning', link: '/preparation' });
    }
    await this.kpiAlerts(factoryId);
    return raised;
  }
}
