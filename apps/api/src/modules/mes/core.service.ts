import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Prisma, type AreaType, type GenealogyNodeType, type PanelStatus, type SignatureMeaning, type StationType, type TxnType } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash, randomUUID } from 'crypto';

import { PrismaService } from '../../database/prisma.service';
import type { SwgEvent } from '../notifications/notifications.listener';
import type { Actor } from './common';

/**
 * Shared machinery of every workflow: events, panel status, e-signatures,
 * the Oracle outbox, the inventory ledger and the genealogy graph.
 */
@Injectable()
export class MesCore {
  constructor(
    readonly prisma: PrismaService,
    private readonly events: EventEmitter2,
  ) {}

  /** Workflow event: notifications, live screens and rules all hang off this. */
  emit(event: string, payload: SwgEvent) {
    this.events.emit(event, { ...payload, event });
    this.events.emit('live.changed', { factoryId: payload.factoryId, event, data: payload.data ?? {} });
  }

  // ─────────────────────────────────────────────────────────── unit location

  /**
   * The unit is moved on the floor (crane or trolley) to another area: its
   * location changes and the move goes into its location history, which the
   * digital twin and the traceability record read. Nothing happens when it
   * already stands there. The area is named by id or by its type (the HV test
   * cage, the FAT area, dispatch); the station is the one given, else the
   * area's station of the given type.
   */
  async moveUnit(input: { factoryId: string; panelId: string; areaId?: string | null; areaType?: AreaType; stationId?: string | null; stationType?: StationType; userId?: string | null; method?: 'SCAN' | 'CRANE' | 'TROLLEY' }) {
    const panel = await this.prisma.panelUnit.findFirst({ where: { id: input.panelId, factoryId: input.factoryId }, select: { id: true, serialNo: true, currentAreaId: true, currentStationId: true } });
    if (!panel) return null;
    const area = input.areaId
      ? await this.prisma.area.findFirst({ where: { id: input.areaId, factoryId: input.factoryId, isActive: true } })
      : input.areaType ? await this.prisma.area.findFirst({ where: { factoryId: input.factoryId, type: input.areaType, isActive: true }, orderBy: { sortOrder: 'asc' } }) : null;
    if (!area) return null;
    const station = input.stationId
      ? await this.prisma.station.findFirst({ where: { id: input.stationId, factoryId: input.factoryId, areaId: area.id } })
      : input.stationType ? await this.prisma.station.findFirst({ where: { factoryId: input.factoryId, areaId: area.id, type: input.stationType, isActive: true }, orderBy: { code: 'asc' } }) : null;
    if (panel.currentAreaId === area.id) {
      if (station && station.id !== panel.currentStationId) await this.prisma.panelUnit.update({ where: { id: panel.id }, data: { currentStationId: station.id } });
      return { moved: false, areaId: area.id, areaCode: area.code };
    }
    await this.prisma.panelLocationEvent.create({ data: { factoryId: input.factoryId, panelId: panel.id, areaId: area.id, stationId: station?.id ?? null, movedById: input.userId ?? null, method: input.method ?? 'TROLLEY' } });
    await this.prisma.panelUnit.update({ where: { id: panel.id }, data: { currentAreaId: area.id, currentStationId: station?.id ?? null } });
    this.emit('swg.unit.moved', { factoryId: input.factoryId, title: `${panel.serialNo} moved to ${area.name}`, message: area.code, data: { panelId: panel.id, areaCode: area.code } });
    return { moved: true, areaId: area.id, areaCode: area.code };
  }

  // ─────────────────────────────────────────────────────────── panel status

  /**
   * A panel's status is derived from facts, never typed in: holds, operations,
   * test runs, FAT, data book and shipment. Every workflow that changes one of
   * those facts calls this, so the status cannot disagree with the records.
   */
  async recomputePanel(panelId: string): Promise<PanelStatus> {
    const p = await this.prisma.panelUnit.findUniqueOrThrow({
      where: { id: panelId },
      include: {
        panelOperations: { include: { stage: true } },
        holds: { where: { status: 'ACTIVE' } },
        testRuns: { orderBy: { createdAt: 'desc' }, take: 1 },
        fatPanels: true,
        dossier: true,
        shippingUnitContents: { include: { shippingUnit: { include: { shipment: true } } } },
        kits: true,
      },
    });
    if (p.status === 'SCRAPPED') return p.status;

    let status: PanelStatus;
    const ops = p.panelOperations;
    const done = (o: (typeof ops)[number]) => o.status === 'COMPLETED' || o.status === 'SKIPPED';
    // Assembly and test are done when everything before FAT and packing is.
    const builtAndTested = ops.length > 0 && ops.filter((o) => !['FAT', 'PACK'].includes(o.stage.code)).every(done);
    // Client flow (MV): no routine-test stage; the integrated inspection (IQI) is the last gate before FAT.
    const hasTestStage = ops.some((o) => o.stage.code === 'TEST');
    const hasIqi = ops.some((o) => o.stage.code === 'IQI');
    // FAT-1 with findings is followed by FAT-2; the unit has passed FAT only when every FAT operation is done.
    const fatOps = ops.filter((o) => o.stage.code === 'FAT');
    const fatPassed = p.fatPanels.some((f) => f.result === 'PASS') && (fatOps.length <= 1 || fatOps.every(done));
    const lastRun = p.testRuns[0];
    const shipped = p.shippingUnitContents.some((c) => c.shippingUnit.shipment.status === 'DISPATCHED' || c.shippingUnit.shipment.status === 'DELIVERED');

    if (shipped) status = 'SHIPPED';
    else if (p.holds.length) status = 'ON_HOLD';
    else if (p.dossier?.status === 'RELEASED') status = 'RELEASED_FOR_DISPATCH';
    else if (fatPassed) status = 'FAT_PASSED';
    else if (lastRun?.status === 'PASSED' && builtAndTested) status = 'TESTED';
    else if (!hasTestStage && hasIqi && builtAndTested && !ops.some((o) => o.stage.code === 'FAT' && (o.status === 'IN_PROGRESS' || o.status === 'PAUSED'))) status = 'INSPECTED';
    else if (
      lastRun?.status === 'IN_PROGRESS' ||
      ops.some((o) => (o.status === 'IN_PROGRESS' || o.status === 'PAUSED') && ['TEST', 'FAT'].includes(o.stage.code))
    ) status = 'IN_TEST';
    else if (ops.some((o) => o.status === 'IN_PROGRESS' || o.status === 'PAUSED' || o.status === 'COMPLETED')) status = 'IN_ASSEMBLY';
    else if (p.kits.some((k) => k.status === 'ISSUED' || k.status === 'COMPLETE')) status = 'KITTED';
    else if (ops.length) status = 'RELEASED';
    else status = 'PLANNED';

    const current = ops
      .filter((o) => o.status === 'IN_PROGRESS' || o.status === 'PAUSED')
      .sort((a, b) => a.opNo - b.opNo)[0]
      ?? ops.filter((o) => o.status === 'READY').sort((a, b) => a.opNo - b.opNo)[0];

    await this.prisma.panelUnit.update({
      where: { id: panelId },
      data: {
        status,
        currentOperationNo: current?.opNo ?? null,
        ...(status === 'TESTED' && !p.testedAt ? { testedAt: new Date() } : {}),
        ...(status === 'RELEASED_FOR_DISPATCH' && !p.releasedAt ? { releasedAt: new Date() } : {}),
        ...(status === 'SHIPPED' && !p.shippedAt ? { shippedAt: new Date() } : {}),
        ...(status === 'IN_ASSEMBLY' && !p.startedAt ? { startedAt: new Date() } : {}),
      },
    });
    return status;
  }

  /** Successors whose predecessors are all done become READY. */
  async readySuccessors(opId: string) {
    const succ = await this.prisma.panelOperationDependency.findMany({
      where: { predecessorId: opId },
      include: { operation: { include: { panelOperationDependenciesAsOperation: { include: { predecessor: true } } } } },
    });
    for (const s of succ) {
      // A stage waiting for supervisor approval (or rejected) does not release its successors (UC-016/017).
      const allDone = s.operation.panelOperationDependenciesAsOperation.every((d) =>
        (d.predecessor.status === 'COMPLETED' && d.predecessor.approvalStatus !== 'PENDING' && d.predecessor.approvalStatus !== 'REJECTED') || d.predecessor.status === 'SKIPPED');
      if (allDone && s.operation.status === 'WAITING') await this.prisma.panelOperation.update({ where: { id: s.operationId }, data: { status: 'READY' } });
    }
  }

  /**
   * Close an operation that another workflow finishes (a passed test run, a
   * witnessed FAT): labour is closed, successors are readied, Oracle is told.
   */
  async finishOperation(opId: string, userId: string) {
    const op = await this.prisma.panelOperation.findUnique({ where: { id: opId }, include: { panel: { include: { productionOrder: true } } } });
    if (!op || op.status === 'COMPLETED' || op.status === 'SKIPPED') return;
    const now = new Date();
    for (const l of await this.prisma.operationLabour.findMany({ where: { operationId: opId, endAt: null } })) {
      await this.prisma.operationLabour.update({ where: { id: l.id }, data: { endAt: now, minutes: Math.round(((+now - +l.startAt) / 60000) * 10) / 10 } });
    }
    const labour = await this.prisma.operationLabour.aggregate({ where: { operationId: opId, type: 'DIRECT' }, _sum: { minutes: true } });
    // Without booked labour (e.g. a step closed by a decision), the elapsed time of the step is its actual time.
    const elapsed = op.startedAt ? Math.round(((+now - +op.startedAt) / 60000) * 10) / 10 : null;
    await this.prisma.panelOperation.update({
      where: { id: opId },
      data: { status: 'COMPLETED', startedAt: op.startedAt ?? now, completedAt: now, performedById: op.performedById ?? userId, actualMinutes: labour._sum.minutes ?? elapsed },
    });
    await this.readySuccessors(opId);
    const order = op.panel.productionOrder;
    await this.outbox(op.factoryId, 'OPERATION_COMPLETION', 'PanelOperation', op.id, {
      workOrderNumber: order.orderNo, oracleJobId: order.oracleJobId, operationSequence: op.opNo, panelSerial: op.panel.serialNo, quantity: 1, completedAt: now.toISOString(),
    });
  }

  // ─────────────────────────────────────────────────────────── e-signature

  /**
   * Electronic signature: re-authentication by PIN, the meaning of the
   * signature and a hash of the record as it was signed.
   */
  async sign(user: Actor, pin: string | undefined, meaning: SignatureMeaning, entityType: string, entityId: string, record: unknown, reason?: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!u.pinHash) throw new BadRequestException('Set a signature PIN in your profile before signing');
    if (!pin || !(await bcrypt.compare(pin, u.pinHash))) throw new UnauthorizedException('Signature PIN is not correct');
    const recordHash = createHash('sha256').update(JSON.stringify(record ?? {})).digest('hex');
    return this.prisma.eSignature.create({
      data: { factoryId: user.factoryId!, userId: user.id, meaning, entityType, entityId, reason, recordHash },
    });
  }

  // ─────────────────────────────────────────────────────────── outbox

  /** Queue a message for Oracle; the integration worker delivers it with retries. */
  async outbox(factoryId: string, messageType: string, entityType: string, entityId: string, payload: Record<string, unknown>) {
    const factory = await this.prisma.factory.findUniqueOrThrow({ where: { id: factoryId } });
    const system = factory.erpProfile ?? 'ORACLE_FUSION';
    const endpoint = await this.prisma.integrationEndpoint.findFirst({ where: { factoryId, system, isActive: true } });
    return this.prisma.integrationMessage.create({
      data: {
        factoryId,
        endpointId: endpoint?.id,
        direction: 'OUTBOUND',
        system,
        messageType,
        entityType,
        entityId,
        payload: payload as Prisma.InputJsonValue,
        idempotencyKey: `${messageType}:${entityId}:${randomUUID().slice(0, 8)}`,
      },
    });
  }

  /** Inventory ledger line, posted to Oracle through the outbox. */
  async ledger(input: {
    factoryId: string; type: TxnType; itemId: string; quantity: number | string; inventoryUnitId?: string | null;
    fromLocationId?: string | null; toLocationId?: string | null; productionOrderId?: string | null; panelId?: string | null;
    reference?: string; userId?: string;
  }) {
    const item = await this.prisma.item.findUniqueOrThrow({ where: { id: input.itemId } });
    const order = input.productionOrderId ? await this.prisma.productionOrder.findUnique({ where: { id: input.productionOrderId } }) : null;
    const unit = input.inventoryUnitId ? await this.prisma.inventoryUnit.findUnique({ where: { id: input.inventoryUnitId } }) : null;
    const txn = await this.prisma.materialTransaction.create({
      data: {
        factoryId: input.factoryId,
        type: input.type,
        itemId: input.itemId,
        inventoryUnitId: input.inventoryUnitId ?? null,
        quantity: String(input.quantity),
        fromLocationId: input.fromLocationId ?? null,
        toLocationId: input.toLocationId ?? null,
        productionOrderId: input.productionOrderId ?? null,
        panelId: input.panelId ?? null,
        reference: input.reference,
        performedById: input.userId,
        idempotencyKey: `TXN-${randomUUID()}`,
      },
    });
    const msg = await this.outbox(input.factoryId, `MATERIAL_${input.type}`, 'MaterialTransaction', txn.id, {
      transactionType: input.type,
      itemNumber: item.itemNo,
      quantity: Number(input.quantity),
      serialNumber: unit?.serialNo ?? undefined,
      lotNumber: unit?.lotNo ?? undefined,
      workOrderNumber: order?.orderNo ?? undefined,
      oracleJobId: order?.oracleJobId ?? undefined,
      reference: input.reference,
      sourceTransactionId: txn.idempotencyKey,
    });
    await this.prisma.materialTransaction.update({ where: { id: txn.id }, data: { integrationMessageId: msg.id } });
    return txn;
  }

  /** Edge of the trace graph (parent contains / produced child). */
  async edge(factoryId: string, parentType: GenealogyNodeType, parentId: string, childType: GenealogyNodeType, childId: string, relation: string, sourceRef?: string) {
    return this.prisma.genealogyEdge.create({ data: { factoryId, parentType, parentId, childType, childId, relation, sourceRef } });
  }

  /**
   * The hold that keeps a lot or serial out of use: one on the lot or serial
   * itself, or one on its item. A hold on an item holds every lot and serial
   * of it, wherever it is asked for: the scan at a station, a tagged CT, a
   * copper issue (BR-12).
   */
  async materialHold(factoryId: string, unit: { id: string; itemId: string }) {
    return this.prisma.hold.findFirst({
      where: { factoryId, status: 'ACTIVE', OR: [{ inventoryUnitId: unit.id }, { target: 'ITEM', itemId: unit.itemId }] },
      orderBy: { createdAt: 'asc' },
      select: { id: true, holdNo: true, target: true, reason: true },
    });
  }

  async employeeOf(user: Actor) {
    return this.prisma.employee.findFirst({ where: { userId: user.id } });
  }
}
