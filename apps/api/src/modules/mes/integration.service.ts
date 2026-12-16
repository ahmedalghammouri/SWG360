import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import type { IntegrationMessage, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';

import { MesCore } from './core.service';
import { type Actor, factoryOf, requirePermission } from './common';

const MAX_ATTEMPTS = 5;

/**
 * Oracle integration outbox (DT-10). Workflows write messages in the same
 * transaction as the fact; this worker delivers them in order with an
 * idempotency key, retries with back-off and parks poison messages as
 * DEAD_LETTER for a person to look at. The payload is mapped per Oracle
 * product: EBS open interface rows or Fusion Cloud REST resources (G-02).
 */
@Injectable()
export class IntegrationService {
  private readonly logger = new Logger(IntegrationService.name);
  private running = false;

  constructor(private readonly core: MesCore, private readonly config: ConfigService) {}
  private get prisma() { return this.core.prisma; }

  /** Map a neutral MES payload to what the target Oracle product expects. */
  static map(m: Pick<IntegrationMessage, 'system' | 'messageType' | 'payload'>): { resource: string; body: Record<string, unknown> } {
    const p = (m.payload ?? {}) as Record<string, unknown>;
    const fusion = m.system === 'ORACLE_FUSION';
    switch (m.messageType) {
      case 'MATERIAL_ISSUE_TO_WIP':
      case 'MATERIAL_RETURN_FROM_WIP':
        return fusion
          ? { resource: '/fscmRestApi/resources/11.13.18.05/inventoryStagedTransactions', body: { TransactionTypeName: m.messageType.endsWith('WIP') && m.messageType.includes('ISSUE') ? 'Work Order Issue' : 'Work Order Return', ItemNumber: p.itemNumber, TransactionQuantity: p.quantity, WorkOrderNumber: p.workOrderNumber, SerialNumber: p.serialNumber, LotNumber: p.lotNumber, SourceCode: 'SWG360', SourceLineId: p.sourceTransactionId } }
          : { resource: 'MTL_TRANSACTIONS_INTERFACE', body: { SOURCE_CODE: 'SWG360', TRANSACTION_TYPE_ID: 35, ITEM_SEGMENT1: p.itemNumber, TRANSACTION_QUANTITY: -Number(p.quantity), TRANSACTION_SOURCE_NAME: p.workOrderNumber, SOURCE_LINE_ID: p.sourceTransactionId, PROCESS_FLAG: 1, TRANSACTION_MODE: 3 } };
      case 'OPERATION_COMPLETION':
        return fusion
          ? { resource: '/fscmRestApi/resources/11.13.18.05/operationTransactions', body: { WorkOrderNumber: p.workOrderNumber, OperationSequenceNumber: p.operationSequence, TransactionQuantity: p.quantity, TransactionType: 'COMPLETE', SourceSystemCode: 'SWG360' } }
          : { resource: 'WIP_MOVE_TXN_INTERFACE', body: { SOURCE_CODE: 'SWG360', WIP_ENTITY_NAME: p.workOrderNumber, FM_OPERATION_SEQ_NUM: p.operationSequence, TO_OPERATION_SEQ_NUM: Number(p.operationSequence) + 10, TRANSACTION_QUANTITY: p.quantity, PROCESS_PHASE: 1, PROCESS_STATUS: 1 } };
      case 'WORK_ORDER_RELEASE':
        return fusion
          ? { resource: '/fscmRestApi/resources/11.13.18.05/workOrders', body: { WorkOrderNumber: p.workOrderNumber, WorkOrderStatusCode: 'RELEASED' } }
          : { resource: 'WIP_JOB_SCHEDULE_INTERFACE', body: { JOB_NAME: p.workOrderNumber, STATUS_TYPE: 3, LOAD_TYPE: 3, START_QUANTITY: p.quantity } };
      case 'SHIP_CONFIRM':
        return fusion
          ? { resource: '/fscmRestApi/resources/11.13.18.05/shipmentLines', body: { Shipment: p.deliveryNumber, SerialNumbers: p.serials, ActualShipDate: p.shipDate } }
          : { resource: 'WSH_DELIVERIES (ship confirm API)', body: { DELIVERY_NAME: p.deliveryNumber, SERIALS: p.serials } };
      default:
        return { resource: m.messageType, body: p };
    }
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
          // the client's Oracle team grants access, and in demos.
          response = { simulated: true, resource: mapped.resource, oracleTransactionId: `SIM-${randomUUID().slice(0, 8).toUpperCase()}` };
        }
        await this.prisma.integrationMessage.update({ where: { id: m.id }, data: { status: 'ACKNOWLEDGED', attempts: m.attempts + 1, sentAt: new Date(), ackAt: new Date(), response: { ...response, mapped } as Prisma.InputJsonValue, lastError: null } });
        if (m.entityType === 'MaterialTransaction' && m.entityId) await this.prisma.materialTransaction.updateMany({ where: { id: m.entityId }, data: { postingStatus: 'CONFIRMED' } });
        if (m.endpointId) await this.prisma.integrationEndpoint.update({ where: { id: m.endpointId }, data: { lastSuccessAt: new Date() } });
        sent++;
      } catch (e) {
        const attempts = m.attempts + 1;
        const dead = attempts >= MAX_ATTEMPTS;
        await this.prisma.integrationMessage.update({ where: { id: m.id }, data: { status: dead ? 'DEAD_LETTER' : 'FAILED', attempts, lastError: (e as Error).message } });
        if (m.entityType === 'MaterialTransaction' && m.entityId) await this.prisma.materialTransaction.updateMany({ where: { id: m.entityId }, data: { postingStatus: 'FAILED' } });
        if (dead) this.core.emit('swg.integration.failed', { factoryId: m.factoryId, title: `Oracle message parked: ${m.messageType}`, message: (e as Error).message, link: '/integration' });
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
