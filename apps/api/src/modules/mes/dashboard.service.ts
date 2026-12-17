import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { type Actor, factoryOf, requirePermission, round1 } from './common';

const DAY = 86_400_000;

/**
 * Trends for the main dashboard: what the plant produced day by day and how
 * well (efficiency, first-pass quality, delivery). Days are the factory's own
 * calendar days, in its time zone.
 */
@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async trends(user: Actor, daysIn?: number) {
    requirePermission(user, 'cockpit:read');
    const factoryId = factoryOf(user);
    const days = Math.min(Math.max(Number(daysIn) || 14, 7), 60);
    const factory = await this.prisma.factory.findUnique({ where: { id: factoryId }, select: { timezone: true } });
    const tz = factory?.timezone || 'Asia/Riyadh';
    const key = (t: Date | number) => new Date(t).toLocaleDateString('en-CA', { timeZone: tz });
    const now = Date.now();
    const offsetMs = (() => {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(now).map((x) => [x.type, x.value]));
      const local = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
      return local - Math.floor(now / 60000) * 60000;
    })();
    const todayStart = Math.floor((now + offsetMs) / DAY) * DAY - offsetMs;
    const from = new Date(todayStart - (days - 1) * DAY);
    const prevFrom = new Date(from.getTime() - days * DAY);

    const [ops, labour, tested, shipped, ncrs, andon, firstRuns, copper] = await Promise.all([
      this.prisma.panelOperation.findMany({ where: { factoryId, status: 'COMPLETED', completedAt: { gte: prevFrom } }, select: { completedAt: true, stdMinutes: true, operationLabours: { where: { type: 'DIRECT' }, select: { minutes: true } } } }),
      this.prisma.operationLabour.findMany({ where: { factoryId, startAt: { gte: prevFrom } }, select: { startAt: true, type: true, minutes: true } }),
      this.prisma.panelUnit.findMany({ where: { factoryId, testedAt: { gte: prevFrom } }, select: { testedAt: true } }),
      this.prisma.panelUnit.findMany({ where: { factoryId, shippedAt: { gte: prevFrom } }, select: { shippedAt: true } }),
      this.prisma.ncr.findMany({ where: { factoryId, createdAt: { gte: prevFrom } }, select: { createdAt: true, severity: true } }),
      this.prisma.andonCall.findMany({ where: { factoryId, createdAt: { gte: prevFrom } }, select: { createdAt: true } }),
      this.prisma.testRun.findMany({ where: { factoryId, attempt: 1, status: { in: ['PASSED', 'FAILED'] }, completedAt: { gte: prevFrom } }, select: { completedAt: true, status: true } }),
      this.prisma.copperWorkOrder.findMany({ where: { factoryId, completedAt: { gte: prevFrom } }, select: { completedAt: true, goodQty: true, quantity: true } }),
    ]);

    type Day = { date: string; steps: number; earnedH: number; effStd: number; effDirect: number; directH: number; reworkH: number; waitingH: number; tested: number; shipped: number; ncrs: number; andon: number; fpyPass: number; fpyAll: number; copper: number };
    const series = new Map<string, Day>();
    for (let i = 0; i < days * 2; i++) {
      const k = key(prevFrom.getTime() + i * DAY + 12 * 3_600_000);
      series.set(k, { date: k, steps: 0, earnedH: 0, effStd: 0, effDirect: 0, directH: 0, reworkH: 0, waitingH: 0, tested: 0, shipped: 0, ncrs: 0, andon: 0, fpyPass: 0, fpyAll: 0, copper: 0 });
    }
    const at = (t: Date | null) => (t ? series.get(key(t)) : undefined);
    // Efficiency counts only steps with direct hours booked on them: their standard time against those hours.
    for (const o of ops) {
      const d = at(o.completedAt); if (!d) continue;
      d.steps++; d.earnedH += (o.stdMinutes ?? 0) / 60;
      const booked = o.operationLabours.reduce((a, l) => a + (l.minutes ?? 0), 0);
      if (booked > 0 && o.stdMinutes) { d.effStd += o.stdMinutes; d.effDirect += booked; }
    }
    for (const l of labour) {
      const d = at(l.startAt); if (!d) continue;
      const h = (l.minutes ?? 0) / 60;
      if (l.type === 'DIRECT') d.directH += h; else if (l.type === 'REWORK') d.reworkH += h; else if (l.type === 'WAITING') d.waitingH += h;
    }
    for (const u of tested) { const d = at(u.testedAt); if (d) d.tested++; }
    for (const u of shipped) { const d = at(u.shippedAt); if (d) d.shipped++; }
    for (const n of ncrs) { const d = at(n.createdAt); if (d) d.ncrs++; }
    for (const a of andon) { const d = at(a.createdAt); if (d) d.andon++; }
    for (const r of firstRuns) { const d = at(r.completedAt); if (d) { d.fpyAll++; if (r.status === 'PASSED') d.fpyPass++; } }
    for (const c of copper) { const d = at(c.completedAt); if (d) d.copper += c.goodQty ?? c.quantity; }

    const all = [...series.values()].sort((a, b) => a.date.localeCompare(b.date));
    const prev = all.slice(0, all.length - days);
    const cur = all.slice(-days);
    const sum = (rows: Day[], k: keyof Day) => rows.reduce((a, r) => a + (r[k] as number), 0);
    const pct = (a: number, b: number) => (b ? round1((a / b) * 100) : null);
    const delta = (a: number, b: number) => (b ? round1(((a - b) / b) * 100) : null);
    const eff = (rows: Day[]) => pct(sum(rows, 'effStd'), sum(rows, 'effDirect'));
    const fpy = (rows: Day[]) => pct(sum(rows, 'fpyPass'), sum(rows, 'fpyAll'));

    return {
      timeZone: tz,
      days,
      series: cur.map(({ effStd, effDirect, ...d }) => ({ ...d, earnedH: round1(d.earnedH), directH: round1(d.directH), reworkH: round1(d.reworkH), waitingH: round1(d.waitingH), efficiency: pct(effStd, effDirect), fpy: pct(d.fpyPass, d.fpyAll) })),
      period: {
        steps: sum(cur, 'steps'), stepsDelta: delta(sum(cur, 'steps'), sum(prev, 'steps')),
        earnedH: round1(sum(cur, 'earnedH')), earnedDelta: delta(sum(cur, 'earnedH'), sum(prev, 'earnedH')),
        directH: round1(sum(cur, 'directH')), reworkH: round1(sum(cur, 'reworkH')), waitingH: round1(sum(cur, 'waitingH')),
        directPrev: round1(sum(prev, 'directH')), reworkPrev: round1(sum(prev, 'reworkH')), waitingPrev: round1(sum(prev, 'waitingH')), earnedPrev: round1(sum(prev, 'earnedH')),
        efficiency: eff(cur), efficiencyPrev: eff(prev),
        fpy: fpy(cur), fpyPrev: fpy(prev),
        tested: sum(cur, 'tested'), testedDelta: delta(sum(cur, 'tested'), sum(prev, 'tested')),
        shipped: sum(cur, 'shipped'), shippedDelta: delta(sum(cur, 'shipped'), sum(prev, 'shipped')),
        ncrs: sum(cur, 'ncrs'), ncrsPrev: sum(prev, 'ncrs'),
        andon: sum(cur, 'andon'),
        copper: sum(cur, 'copper'),
        reworkPct: pct(sum(cur, 'reworkH'), sum(cur, 'directH') + sum(cur, 'reworkH')),
      },
    };
  }
}
