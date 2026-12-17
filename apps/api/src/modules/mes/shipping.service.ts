import { createHash } from 'node:crypto';

import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { ShippingKitItemType } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { MesCore } from './core.service';
import { type Actor, factoryOf, requirePermission, can } from './common';

const KIT: Array<{ type: ShippingKitItemType; description: string; required: boolean }> = [
  { type: 'FASTENING_FORMS', description: 'Fastening forms and installation hardware', required: true },
  { type: 'PACKING_LIST', description: 'Packing list', required: true },
  { type: 'QUALITY_DOCUMENTS', description: 'Quality documents (Manufacturing Record extract)', required: true },
  { type: 'SHIPPING_DOCUMENTS', description: 'Shipping documents', required: true },
  { type: 'CERTIFICATES', description: 'Test certificates and FAT report', required: true },
  { type: 'ACCESSORIES', description: 'Accessories (handles, racking tools, spare fuses)', required: false },
];

/**
 * Preparation for shipping (SH-01..SH-04): temporary interconnections removed,
 * split-shipment components tagged, the shipping kit and packing list checked,
 * packing recorded (accuracy and damage KPIs), then the Manufacturing Record is
 * archived and the work order closed.
 */
@Injectable()
export class ShippingService {
  constructor(private readonly prisma: PrismaService, private readonly core: MesCore) {}

  async board(user: Actor) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const units = await this.prisma.panelUnit.findMany({
      where: { factoryId, OR: [{ status: { in: ['FAT_PASSED', 'RELEASED_FOR_DISPATCH'] } }, { shippingPrep: { isNot: null }, archivedAt: null }] },
      include: {
        productionOrder: { select: { id: true, orderNo: true, jobNo: true, salesOrderLine: { select: { salesOrder: { select: { project: { select: { code: true, name: true } } } } } } } },
        dossier: { select: { id: true, status: true, completeness: true, archivedAt: true, recordHash: true } },
        shippingPrep: { include: { shippingKitItems: { orderBy: { type: 'asc' } }, splitShipmentTags: true, coordinator: { select: { name: true } } } },
      },
      orderBy: { serialNo: 'asc' },
      take: 120,
    });
    const archived = await this.prisma.panelUnit.findMany({ where: { factoryId, archivedAt: { not: null } }, select: { id: true, serialNo: true, tag: true, archivedAt: true, dossier: { select: { recordHash: true } } }, orderBy: { archivedAt: 'desc' }, take: 20 });
    return { units, archived };
  }

  private async prep(user: Actor, id: string) {
    const factoryId = factoryOf(user);
    const p = await this.prisma.shippingPrep.findFirst({ where: { id, factoryId }, include: { panel: true, shippingKitItems: true, splitShipmentTags: true } });
    if (!p) throw new NotFoundException('Shipping preparation not found');
    return { p, factoryId };
  }

  /** Open shipping preparation for a unit that passed FAT. */
  async open(user: Actor, panelId: string, body: { splitShipment?: boolean }) {
    requirePermission(user, 'dispatch:execute');
    const factoryId = factoryOf(user);
    const panel = await this.prisma.panelUnit.findFirst({ where: { id: panelId, factoryId }, include: { shippingPrep: true, panelOperations: { include: { stage: true } } } });
    if (!panel) throw new NotFoundException('Unit not found');
    if (panel.shippingPrep) return panel.shippingPrep;
    if (!['FAT_PASSED', 'RELEASED_FOR_DISPATCH'].includes(panel.status)) throw new ConflictException(`The unit must pass FAT first (now ${panel.status.toLowerCase().replace(/_/g, ' ')})`);
    const prep = await this.prisma.shippingPrep.create({
      data: { factoryId, panelId, splitShipment: !!body.splitShipment, coordinatorId: user.id, shippingKitItems: { create: KIT.map((k) => ({ type: k.type, description: k.description, isRequired: k.required })) } },
    });
    await this.prisma.panelUnit.update({ where: { id: panelId }, data: { shipPrepStatus: 'IN_PROGRESS' } });
    const pack = panel.panelOperations.find((o) => o.stage.code === 'PACK' && (o.status === 'READY' || o.status === 'WAITING'));
    if (pack) await this.prisma.panelOperation.update({ where: { id: pack.id }, data: { status: 'IN_PROGRESS', startedAt: new Date(), performedById: user.id } });
    return prep;
  }

  /** SH-01: temporary interconnections removed. */
  async removeTemporary(user: Actor, id: string) {
    // SH-01 is the operator's step in the client flow; the shipping coordinator may also record it.
    if (!can(user, 'production:execute')) requirePermission(user, 'dispatch:execute');
    const { p } = await this.prep(user, id);
    return this.prisma.shippingPrep.update({ where: { id: p.id }, data: { tempRemoved: true, tempRemovedById: user.id, tempRemovedAt: new Date() } });
  }

  /** SH-02: tag the components shipped separately. */
  async tag(user: Actor, id: string, body: { component: string; tagNo?: string }) {
    if (!can(user, 'production:execute')) requirePermission(user, 'dispatch:execute');
    const { p } = await this.prep(user, id);
    if (!body.component) throw new BadRequestException('Name the component');
    const tagNo = body.tagNo || `${p.panel.serialNo}-S${String(p.splitShipmentTags.length + 1).padStart(2, '0')}`;
    if (p.splitShipmentTags.some((t) => t.tagNo === tagNo)) throw new ConflictException(`Tag ${tagNo} is already used`);
    await this.prisma.shippingPrep.update({ where: { id: p.id }, data: { splitShipment: true } });
    return this.prisma.splitShipmentTag.create({ data: { prepId: p.id, tagNo, component: body.component, taggedById: user.id } });
  }

  /** SH-03: shipping kit and packing list items present. */
  async kitItem(user: Actor, itemId: string, body: { present: boolean }) {
    requirePermission(user, 'dispatch:execute');
    const factoryId = factoryOf(user);
    const k = await this.prisma.shippingKitItem.findFirst({ where: { id: itemId, prep: { factoryId } } });
    if (!k) throw new NotFoundException('Kit item not found');
    return this.prisma.shippingKitItem.update({ where: { id: itemId }, data: { isPresent: body.present, verifiedById: user.id, verifiedAt: new Date() } });
  }

  async startPacking(user: Actor, id: string) {
    requirePermission(user, 'dispatch:execute');
    const { p, factoryId } = await this.prep(user, id);
    if (!p.tempRemoved) throw new ConflictException('Remove the temporary interconnections first (SH-01)');
    // Packing is done in the dispatch area: the unit is taken there.
    await this.core.moveUnit({ factoryId, panelId: p.panelId, areaType: 'DISPATCH', stationType: 'PACKING', userId: user.id, method: 'CRANE' });
    return this.prisma.shippingPrep.update({ where: { id: p.id }, data: { packingStartedAt: p.packingStartedAt ?? new Date() } });
  }

  /** Packing done: accuracy and damage are recorded for the packing KPIs. */
  async completePacking(user: Actor, id: string, body: { packedCorrectly: boolean; damageFound?: boolean; damageNote?: string }) {
    requirePermission(user, 'dispatch:execute');
    const { p, factoryId } = await this.prep(user, id);
    if (!p.packingStartedAt) throw new ConflictException('Start packing first');
    if (body.damageFound && !body.damageNote) throw new BadRequestException('Describe the damage');
    const r = await this.prisma.shippingPrep.update({ where: { id: p.id }, data: { packingCompletedAt: new Date(), packedCorrectly: body.packedCorrectly, damageFound: !!body.damageFound, damageNote: body.damageNote } });
    if (body.damageFound || !body.packedCorrectly) {
      this.core.emit('swg.packing.issue', { factoryId, title: `${p.panel.serialNo}: ${body.damageFound ? 'damage found at packing' : 'packing not correct'}`, message: body.damageNote ?? 'Repack and verify', link: '/dispatch' });
    }
    return r;
  }

  /** Quality verifies that damage found at packing is repaired. */
  async verifyDamage(user: Actor, id: string) {
    requirePermission(user, 'quality:write');
    const { p } = await this.prep(user, id);
    if (!p.damageFound) throw new ConflictException('No damage recorded');
    return this.prisma.shippingPrep.update({ where: { id: p.id }, data: { damageVerifiedById: user.id } });
  }

  /** SH-03: ready for shipment once everything is in place and the Manufacturing Record is released. */
  async ready(user: Actor, id: string) {
    requirePermission(user, 'dispatch:execute');
    const { p, factoryId } = await this.prep(user, id);
    const dossier = await this.prisma.dossier.findUnique({ where: { panelId: p.panelId } });
    const problems = [
      !p.tempRemoved && 'Temporary interconnections not removed (SH-01)',
      p.splitShipment && !p.splitShipmentTags.length && 'Split-shipment components not tagged (SH-02)',
      ...p.shippingKitItems.filter((k) => k.isRequired && !k.isPresent).map((k) => `${k.description}: missing`),
      !p.packingCompletedAt && 'Packing not complete',
      p.packingCompletedAt && p.packedCorrectly === false && 'Packing not correct: repack',
      p.damageFound && !p.damageVerifiedById && 'Damage not verified by quality',
      dossier?.status !== 'RELEASED' && 'Manufacturing Record not released by the Quality Manager',
    ].filter(Boolean) as string[];
    if (problems.length) throw new ConflictException({ message: 'Not ready for shipment', problems });
    const now = new Date();
    await this.prisma.shippingPrep.update({ where: { id: p.id }, data: { status: 'READY_FOR_SHIPMENT', readyAt: now } });
    await this.prisma.panelUnit.update({ where: { id: p.panelId }, data: { shipPrepStatus: 'READY_FOR_SHIPMENT' } });
    const pack = await this.prisma.panelOperation.findFirst({ where: { panelId: p.panelId, stage: { code: 'PACK' }, status: { in: ['READY', 'IN_PROGRESS', 'PAUSED', 'WAITING'] } } });
    if (pack) await this.core.finishOperation(pack.id, user.id);
    await this.core.recomputePanel(p.panelId);
    const siblings = await this.prisma.panelUnit.findMany({ where: { productionOrderId: p.panel.productionOrderId }, select: { shipPrepStatus: true } });
    const order = await this.prisma.productionOrder.findUniqueOrThrow({ where: { id: p.panel.productionOrderId } });
    if (siblings.every((s) => s.shipPrepStatus === 'READY_FOR_SHIPMENT' || s.shipPrepStatus === 'RELEASED')) {
      await this.prisma.productionOrder.update({ where: { id: order.id }, data: { readyForShippingAt: now } });
      await this.core.outbox(factoryId, 'ORDER_STATUS', 'ProductionOrder', order.id, { workOrderNumber: order.orderNo, jobNo: order.jobNo, status: 'READY_FOR_SHIPPING', at: now.toISOString() });
    }
    this.core.emit('swg.shipping.ready', { factoryId, title: `${p.panel.serialNo} ready for shipment`, message: `${order.orderNo}: shipping coordinator notified`, link: '/dispatch' });
    return { ok: true };
  }

  /**
   * SH-04: archive the Manufacturing Record (hash of its content, read-only from
   * now on) and close the work order when every unit is archived.
   */
  async archive(user: Actor, panelId: string) {
    requirePermission(user, 'quality:approve');
    const factoryId = factoryOf(user);
    const panel = await this.prisma.panelUnit.findFirst({ where: { id: panelId, factoryId }, include: { dossier: { include: { dossierSections: { orderBy: { seq: 'asc' } } } }, shippingPrep: true, productionOrder: true } });
    if (!panel) throw new NotFoundException('Unit not found');
    if (panel.archivedAt) throw new ConflictException('Already archived');
    if (!panel.dossier || panel.dossier.status !== 'RELEASED') throw new ConflictException('Release the Manufacturing Record first');
    if (!panel.shippingPrep || !['READY_FOR_SHIPMENT', 'RELEASED'].includes(panel.shippingPrep.status)) throw new ConflictException('Finish shipping preparation first (SH-03)');

    const [ops, torque, wiring, inspections, ncrs, fat, cts, sigs, edges] = await Promise.all([
      this.prisma.panelOperation.findMany({ where: { panelId }, select: { opNo: true, clientStep: true, status: true, completedAt: true, performedById: true, approvedById: true }, orderBy: { opNo: 'asc' } }),
      this.prisma.torqueRecord.findMany({ where: { panelId }, select: { jointRef: true, actualNm: true, result: true, toolId: true, createdAt: true } }),
      this.prisma.wiringCheckRecord.findMany({ where: { panelId }, select: { wireNo: true, circuitType: true, result: true, createdAt: true } }),
      this.prisma.inspection.findMany({ where: { panelId }, select: { inspectionNo: true, type: true, result: true, approvalStatus: true } }),
      this.prisma.ncr.findMany({ where: { panelId }, select: { ncrNo: true, status: true, disposition: true } }),
      this.prisma.fatPanel.findMany({ where: { panelId }, select: { result: true, fat: { select: { fatNo: true, round: true, status: true } } } }),
      this.prisma.ctRecord.findMany({ where: { panelId }, select: { position: true, ratio: true, result: true } }),
      this.prisma.eSignature.findMany({ where: { OR: [{ entityId: panelId }, { entityId: panel.dossier.id }] }, select: { meaning: true, signedAt: true, userId: true, recordHash: true } }),
      this.prisma.genealogyEdge.count({ where: { OR: [{ parentId: panelId }, { childId: panelId }] } }),
    ]);
    const record = { serialNo: panel.serialNo, tag: panel.tag, jobNo: panel.jobNo, itemNo: panel.itemNo, sections: panel.dossier.dossierSections.map((s) => [s.code, s.status, s.itemCount]), ops, torque, wiring, inspections, ncrs, fat, cts, sigs, genealogyEdges: edges };
    const hash = createHash('sha256').update(JSON.stringify(record)).digest('hex');
    const now = new Date();
    await this.prisma.dossier.update({ where: { id: panel.dossier.id }, data: { status: 'ARCHIVED', archivedById: user.id, archivedAt: now, recordHash: hash } });
    await this.prisma.panelUnit.update({ where: { id: panelId }, data: { archivedAt: now, closedAt: now, shipPrepStatus: 'RELEASED' } });
    await this.prisma.shippingPrep.update({ where: { id: panel.shippingPrep.id }, data: { status: 'RELEASED', releasedAt: now } });
    await this.core.outbox(factoryId, 'TRACEABILITY', 'PanelUnit', panelId, { serialNo: panel.serialNo, jobNo: panel.jobNo, itemNo: panel.itemNo, recordHash: hash, archivedAt: now.toISOString() });

    const open = await this.prisma.panelUnit.count({ where: { productionOrderId: panel.productionOrderId, archivedAt: null, status: { not: 'SCRAPPED' } } });
    let orderClosed = false;
    if (!open) {
      await this.prisma.productionOrder.update({ where: { id: panel.productionOrderId }, data: { status: 'CLOSED', completedAt: panel.productionOrder.completedAt ?? now } });
      await this.core.outbox(factoryId, 'ORDER_STATUS', 'ProductionOrder', panel.productionOrderId, { workOrderNumber: panel.productionOrder.orderNo, jobNo: panel.productionOrder.jobNo, status: 'CLOSED', at: now.toISOString() });
      orderClosed = true;
    }
    this.core.emit('swg.record.archived', { factoryId, title: `${panel.serialNo}: Manufacturing Record archived`, message: orderClosed ? `${panel.productionOrder.orderNo} closed` : `sha256 ${hash.slice(0, 12)}…`, link: `/databook/${panelId}` });
    return { ok: true, recordHash: hash, orderClosed };
  }
}
