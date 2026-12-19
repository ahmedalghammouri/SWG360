import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import type { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';

import { MesCore } from './core.service';
import { adapterFor, type Mapped, type OutboundMessage } from './integration/adapters';
import { type Actor, factoryOf, requirePermission } from './common';

const MAX_ATTEMPTS = 5;

/**
 * ERP integration outbox (DT-10). Workflows write messages in the same
 * transaction as the fact; this worker delivers them in order with an
 * idempotency key, retries with back-off and parks poison messages as
 * DEAD_LETTER for a person to look at. The payload is mapped by the adapter
 * of the target ERP: Oracle EBS open interface rows, Oracle Fusion Cloud REST
 * resources (G-02), or neutral JSON events until the ERP is chosen.
 */
@Injectable()
export class IntegrationService {
  private readonly logger = new Logger(IntegrationService.name);
  private running = false;

  constructor(private readonly core: MesCore, private readonly config: ConfigService) {}
  private get prisma() { return this.core.prisma; }

  /**
   * Map a neutral MES payload to what the target ERP expects. The mapping
   * lives in one adapter per ERP (integration/adapters): Oracle EBS open
   * interface rows, Oracle Fusion REST resources, or the ERP-neutral JSON
   * event while the client has not chosen its ERP.
   */
  static map(m: OutboundMessage): Mapped {
    return adapterFor(m.system).map(m);
  }

  @Cron(CronExpression.EVERY_30_SECONDS)
  async tick() {
    if (this.running) return;
    this.running = true;
    try { await this.process(); } catch (e) { this.logger.warn(`outbox: ${(e as Error).message}`); } finally { this.running = false; }
  }

  async process(limit = 50) {
    const due = await this.prisma.integrationMessage.findMany({
      where: { direction: 'OUTBOUND', OR: [{ status: 'PENDING' }, { status: 'FAILED', attempts: { lt: MAX_ATTEMPTS } }] },
      orderBy: { createdAt: 'asc' }, take: limit, include: { endpoint: true },
    });
    let sent = 0;
    for (const m of due) {
      const mapped = IntegrationService.map(m);
      try {
        const mode = (m.endpoint?.config as { mode?: string } | null)?.mode ?? this.config.get<string>('integration.oracleMode', 'simulate');
        let response: Record<string, unknown>;
        if (mode === 'live' && m.endpoint?.baseUrl && mapped.resource.startsWith('/')) {
          const res = await fetch(new URL(mapped.resource, m.endpoint.baseUrl), {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': m.idempotencyKey }, body: JSON.stringify(mapped.body),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          response = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        } else {
          // Simulated acknowledgement: same mapping, no network. Used before
          // the client's ERP team grants access, and in demos.
          response = { simulated: true, resource: mapped.resource, oracleTransactionId: `SIM-${randomUUID().slice(0, 8).toUpperCase()}` };
        }
        await this.prisma.integrationMessage.update({ where: { id: m.id }, data: { status: 'ACKNOWLEDGED', attempts: m.attempts + 1, sentAt: new Date(), ackAt: new Date(), response: { ...response, mapped } as unknown as Prisma.InputJsonValue, lastError: null } });
        if (m.entityType === 'MaterialTransaction' && m.entityId) await this.prisma.materialTransaction.updateMany({ where: { id: m.entityId }, data: { postingStatus: 'CONFIRMED' } });
        if (m.endpointId) await this.prisma.integrationEndpoint.update({ where: { id: m.endpointId }, data: { lastSuccessAt: new Date() } });
        sent++;
      } catch (e) {
        const attempts = m.attempts + 1;
        const dead = attempts >= MAX_ATTEMPTS;
        await this.prisma.integrationMessage.update({ where: { id: m.id }, data: { status: dead ? 'DEAD_LETTER' : 'FAILED', attempts, lastError: (e as Error).message } });
        if (m.entityType === 'MaterialTransaction' && m.entityId) await this.prisma.materialTransaction.updateMany({ where: { id: m.entityId }, data: { postingStatus: 'FAILED' } });
        if (dead) this.core.emit('swg.integration.failed', { factoryId: m.factoryId, title: `ERP message parked: ${m.messageType}`, message: (e as Error).message, link: '/integration' });
      }
    }
    return { processed: due.length, sent };
  }

  async retry(user: Actor, id: string) {
    requirePermission(user, 'governance:write');
    const factoryId = factoryOf(user);
    const m = await this.prisma.integrationMessage.findFirst({ where: { id, factoryId } });
    if (!m) throw new NotFoundException('Message not found');
    await this.prisma.integrationMessage.update({ where: { id }, data: { status: 'PENDING', attempts: 0, lastError: null } });
    return this.process(10);
  }

  async monitor(user: Actor) {
    const factoryId = factoryOf(user);
    const [byStatus, byType, recent, endpoints] = await Promise.all([
      this.prisma.integrationMessage.groupBy({ by: ['status'], where: { factoryId }, _count: { _all: true } }),
      this.prisma.integrationMessage.groupBy({ by: ['messageType', 'status'], where: { factoryId }, _count: { _all: true } }),
      this.prisma.integrationMessage.findMany({ where: { factoryId }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.integrationEndpoint.findMany({ where: { factoryId } }),
    ]);
    return {
      byStatus: byStatus.map((b) => ({ status: b.status, count: b._count._all })),
      byType: byType.map((b) => ({ messageType: b.messageType, status: b.status, count: b._count._all })),
      recent: recent.map((m) => ({ ...m, mapped: IntegrationService.map(m) })),
      endpoints,
    };
  }
}
