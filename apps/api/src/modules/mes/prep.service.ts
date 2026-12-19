import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { HoldType, PackageItemType, PrepStatus, Prisma, ReplenishmentType, WarehouseType } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { MesCore } from './core.service';
import { QualityService } from './quality.service';
import { MasterDataService } from './integration/master-data.service';
import { ACTIVE_HOLD, type Actor, can, factoryOf, nextNo, requirePermission } from './common';

/** Documents a production package must hold before the supervisor may approve it (PP-02). */
const PACKAGE_TYPES: Array<{ type: PackageItemType; title: string; docTypes?: string[]; mandatory: boolean }> = [
  { type: 'BOM', title: 'Bill of materials', mandatory: true },
  { type: 'ROUTING', title: 'Routing and operation sequence', mandatory: true },
  { type: 'PRODUCT_CONFIG', title: 'Product configuration and ratings', mandatory: true },
  { type: 'DRAWING', title: 'Engineering drawings (GA, SLD, schematics)', docTypes: ['GA', 'SLD', 'SCHEMATIC'], mandatory: true },
  { type: 'WORK_INSTRUCTION', title: 'Digital work instructions', docTypes: ['WORK_INSTRUCTION'], mandatory: true },
  { type: 'QUALITY_REQUIREMENT', title: 'Quality requirements and ITP', mandatory: true },
  { type: 'CTQ_LIST', title: 'Critical-to-quality checkpoints', mandatory: true },
  { type: 'WIRE_MARKER_TABLE', title: 'Wire marker table', docTypes: ['WIRE_LIST'], mandatory: true },
  { type: 'NAMEPLATE_SCHEDULE', title: 'Name plate schedule', mandatory: true },
  { type: 'TORQUE_CHECKLIST', title: 'Torque checklist', mandatory: false },
  { type: 'FAT_PROCEDURE', title: 'FAT procedure (test database of the family)', mandatory: false },
];

/** Revision states of something still in Engineering's hands. */
const IN_WORK: string[] = ['DRAFT', 'IN_REVIEW'];
/** The note on a package item that is there but waits for Engineering's approval (the screens read it). */
export const WAITING_APPROVAL = 'Not approved for construction yet';

/** Which warehouse supplies an item: steel parts, copper bars, or purchased materials (PP-04). */
export function warehouseOf(classCode: string | null | undefined): WarehouseType {
  const c = (classCode ?? '').toUpperCase();
  if (c.startsWith('BUSBAR') || c.startsWith('CU')) return 'COPPER';
  if (c.startsWith('ENCL') || c.startsWith('STEEL') || c.startsWith('SHEET') || c.startsWith('HW') || c === 'MECH') return 'STEEL';
  return 'MATERIAL';
}

/**
 * Production preparation (PP-01..PP-11): the package review, warehouse
 * material requests, the Short Material Report and the readiness decision
 * that makes a work order available to the shop floor.
 */
@Injectable()
export class PrepService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: MesCore,
    private readonly quality: QualityService,
    private readonly master: MasterDataService,
  ) {}

  // ═════════════════════════════════════════════════════════ board

  async board(user: Actor) {
    requirePermission(user, 'prep:read');
    const factoryId = factoryOf(user);
    const orders = await this.prisma.productionOrder.findMany({
      // Orders that came from ERP with a job number and PRIF follow the preparation flow (PP-01..PP-11).
      where: { factoryId, deletedAt: null, status: { notIn: ['CLOSED', 'CANCELLED'] }, OR: [{ prifId: { not: null } }, { jobNo: { not: null } }] },
      include: {
        prif: true, family: { select: { code: true, name: true, nameAr: true } },
        salesOrderLine: { select: { tag: true, salesOrder: { select: { project: { select: { code: true, name: true } } } } } },
        productionPackageItems: { select: { status: true, isMandatory: true } },
        materialRequests: { select: { id: true, mrNo: true, warehouse: true, status: true } },
        shortageItems: { where: { status: { not: 'RESOLVED' } }, select: { id: true, status: true } },
        holds: { where: { ...ACTIVE_HOLD, panelId: null }, select: { holdNo: true, type: true, reason: true }, orderBy: { createdAt: 'asc' } },
      },
      orderBy: [{ priority: 'asc' }, { plannedStart: 'asc' }],
    });
    const prifs = await this.prisma.prif.findMany({ where: { factoryId, status: { not: 'CLOSED' } }, include: { project: { select: { code: true, name: true } } }, orderBy: { scheduledAt: 'asc' } });
    // An order on hold keeps its stage: the hold is a record of its own, counted beside the stages.
    const held = (o: (typeof orders)[number]) => o.holds.length > 0 || o.prepStatus === 'ON_HOLD';
    const counts: Record<string, number> = {};
    for (const o of orders) if (o.prepStatus !== 'ON_HOLD') counts[o.prepStatus] = (counts[o.prepStatus] ?? 0) + 1;
    counts.ON_HOLD = orders.filter(held).length;
    return {
      counts,
      prifs,
      orders: orders.map((o) => ({
        id: o.id, orderNo: o.orderNo, orderType: o.orderType, department: o.department, jobNo: o.jobNo, itemNo: o.itemNo, status: o.status,
        prepStatus: o.prepStatus, priority: o.priority, quantity: o.quantity, plannedStart: o.plannedStart, plannedEnd: o.plannedEnd,
        edcSteelParts: o.edcSteelParts ?? o.prif?.edcSteelParts ?? null, etaPurchased: o.etaPurchased ?? o.prif?.etaPurchased ?? null,
        prifNo: o.prif?.prifNo ?? null, family: o.family, tag: o.salesOrderLine.tag, project: o.salesOrderLine.salesOrder.project,
        package: { total: o.productionPackageItems.length, problems: o.productionPackageItems.filter((i) => i.isMandatory && ['MISSING', 'OBSOLETE', 'CORRECTION_REQUESTED'].includes(i.status)).length },
        requests: o.materialRequests, openShortages: o.shortageItems.length, criticalShortages: o.shortageItems.filter((s) => s.status === 'CRITICAL').length,
        holdReason: o.holds[0]?.reason ?? o.holdReason, holds: o.holds, onHold: held(o),
      })),
    };
  }

  async detail(user: Actor, orderId: string) {
    requirePermission(user, 'prep:read');
    const factoryId = factoryOf(user);
    const order = await this.prisma.productionOrder.findFirst({
      where: { id: orderId, factoryId },
      include: {
        prif: true, family: true, routing: true, packageApprovedBy: { select: { name: true } }, readinessOverrideBy: { select: { name: true } },
        salesOrderLine: { include: { salesOrder: { include: { project: { include: { customer: true } } } } } },
        productionPackageItems: { include: { documentRevision: { include: { document: true } }, reviewedBy: { select: { name: true } } }, orderBy: { createdAt: 'asc' } },
        materialRequests: { include: { materialRequestLines: { include: { item: { select: { itemNo: true, description: true } } } }, confirmedBy: { select: { name: true } } }, orderBy: { warehouse: 'asc' } },
        shortageItems: { include: { item: { select: { itemNo: true, description: true } }, owner: { select: { name: true } } }, orderBy: { createdAt: 'asc' } },
        holds: { where: { status: 'ACTIVE' }, include: { placedBy: { select: { name: true, nameAr: true } } } },
      },
    });
    if (!order) throw new NotFoundException('Work order not found');
    // What the ERP last reported on hand for each requested item: a suggestion for the warehouse (PP-05), never a reservation.
    const stock = await this.master.stockFor(factoryId, [...new Set(order.materialRequests.flatMap((r) => r.materialRequestLines.map((l) => l.itemId)))]);
    return { order, readiness: await this.readiness(user, orderId), stock };
  }

  // ═════════════════════════════════════════════════════════ PP-01 / PP-02: intake and package

  /**
   * Receive the released order from ERP and engineering (PP-01, PP-02):
   * validate the PRIF and build the production package from the documents,
   * routing, BOM, CTQs, wire list and nameplate schedule, flagging anything
   * missing or obsolete to Engineering.
   */
  async intake(user: Actor, orderId: string, opts: { trusted?: boolean; db?: Prisma.TransactionClient; later?: Array<() => void> } = {}) {
    // Inside a job being written, the records are read and written with it, and the notifications wait for it.
    const db = opts.db ?? this.prisma;
    const emit: MesCore['emit'] = (...a) => { if (opts.later) opts.later.push(() => this.core.emit(...a)); else this.core.emit(...a); };
    // A job entered by hand, or an engineering package changed, rebuilds the checklist on the system's behalf.
    if (!opts.trusted) requirePermission(user, 'prep:write');
    const factoryId = factoryOf(user);
    const order = await db.productionOrder.findFirst({
      where: { id: orderId, factoryId },
      include: { prif: true, routing: { include: { routingOperations: { include: { checkpointMatrices: true } } } }, designBom: { include: { _count: { select: { designBomLines: true, wireListLines: true } } } }, itp: true, testPlan: true, nameplateLines: true },
    });
    if (!order) throw new NotFoundException('Work order not found');
    if (!['PENDING_PREPARATION', 'PACKAGE_REVIEW'].includes(order.prepStatus)) throw new ConflictException(`Preparation is already ${order.prepStatus}`);
    if (order.jobNo && !order.prif) throw new ConflictException('PRIF information must be available before production preparation begins (PP-01)');

    const docs = await db.document.findMany({
      where: { factoryId, salesOrderLineId: order.salesOrderLineId },
      include: { documentRevisions: { orderBy: { createdAt: 'desc' } } },
    });
    const wi = await db.document.findMany({ where: { factoryId, type: 'WORK_INSTRUCTION', OR: [{ salesOrderLineId: order.salesOrderLineId }, { salesOrderLineId: null }] }, include: { documentRevisions: { orderBy: { createdAt: 'desc' } } } });
    const ctqCount = order.routing.routingOperations.reduce((n, r) => n + r.checkpointMatrices.length, 0);
    const now = new Date();

    await db.productionPackageItem.deleteMany({ where: { productionOrderId: orderId } });
    const problems: string[] = [];
    for (const def of PACKAGE_TYPES) {
      let status: 'PRESENT' | 'MISSING' | 'OBSOLETE' = 'PRESENT';
      let revisionId: string | null = null;
      let revision: string | null = null;
      // Entered but not released yet: it cannot be built from, and it is Engineering's approval that is missing, not the document.
      let waiting = false;
      if (def.docTypes) {
        const pool = def.type === 'WORK_INSTRUCTION' ? wi : docs.filter((d) => def.docTypes!.includes(d.type));
        if (!pool.length) status = 'MISSING';
        else {
          const afc = pool.map((d) => d.documentRevisions.find((r) => r.status === 'AFC')).filter(Boolean);
          if (afc.length < pool.length) {
            status = 'OBSOLETE';
            waiting = pool.filter((d) => !d.documentRevisions.some((r) => r.status === 'AFC')).every((d) => IN_WORK.includes(d.documentRevisions[0]?.status ?? ''));
          }
          revisionId = afc[0]?.id ?? null;
          revision = afc.map((r) => r!.revision).join(', ') || pool[0].documentRevisions[0]?.revision || null;
        }
      } else if (def.type === 'BOM') {
        if (!order.designBom) status = 'MISSING';
        else if (!['AFC', 'APPROVED'].includes(order.designBom.status)) { status = 'OBSOLETE'; waiting = IN_WORK.includes(order.designBom.status); }
        revision = order.designBom?.revision ?? null;
      } else if (def.type === 'ROUTING') {
        status = ['AFC', 'APPROVED'].includes(order.routing.status) ? 'PRESENT' : 'OBSOLETE';
        revision = `v${order.routing.version}`;
      } else if (def.type === 'QUALITY_REQUIREMENT') {
        status = order.itp ? 'PRESENT' : 'MISSING';
        revision = order.itp ? `${order.itp.code} v${order.itp.version}` : null;
      } else if (def.type === 'CTQ_LIST') {
        status = ctqCount ? 'PRESENT' : 'MISSING';
        revision = ctqCount ? `${ctqCount} checkpoints` : null;
      } else if (def.type === 'NAMEPLATE_SCHEDULE') {
        status = order.nameplateLines.length ? 'PRESENT' : 'MISSING';
        revision = order.nameplateLines.length ? `${order.nameplateLines.length} plates` : null;
      } else if (def.type === 'TORQUE_CHECKLIST') {
        const torque = order.routing.routingOperations.some((r) => r.clientStep?.startsWith('PX-1'));
        status = torque ? 'PRESENT' : 'MISSING';
      } else if (def.type === 'FAT_PROCEDURE') {
        status = order.testPlan ? 'PRESENT' : 'MISSING';
        revision = order.testPlan ? `${order.testPlan.code} v${order.testPlan.version}` : null;
      } else if (def.type === 'PRODUCT_CONFIG') {
        status = 'PRESENT';
      }
      if (def.type === 'WIRE_MARKER_TABLE' && status === 'PRESENT' && order.designBom && order.designBom._count.wireListLines === 0) status = 'MISSING';
      if (def.mandatory && status !== 'PRESENT') problems.push(`${def.title}: ${waiting ? 'not approved for construction yet' : status.toLowerCase()}`);
      await db.productionPackageItem.create({
        data: { productionOrderId: orderId, type: def.type, title: def.title, documentRevisionId: revisionId, revision, status, isMandatory: def.mandatory, checkedAt: now, comment: waiting ? WAITING_APPROVAL : undefined },
      });
    }
    await db.productionOrder.update({ where: { id: orderId }, data: { prepStatus: 'PACKAGE_REVIEW', edcSteelParts: order.edcSteelParts ?? order.prif?.edcSteelParts, etaPurchased: order.etaPurchased ?? order.prif?.etaPurchased } });
    if (problems.length) {
      emit('swg.package.incomplete', { factoryId, title: `${order.orderNo}: production package incomplete`, message: problems.join('; '), link: `/preparation?id=${orderId}` });
    } else {
      emit('swg.package.ready', { factoryId, title: `${order.orderNo}: production package ready for review`, message: 'All mandatory documents are present and approved', link: `/preparation?id=${orderId}` });
    }
    return { ok: true, problems };
  }

  /** Supervisor review of the production package (PP-03), then material requests (PP-04). */
  async reviewPackage(user: Actor, orderId: string, body: { decision: 'APPROVE' | 'CORRECTION'; comment?: string; itemId?: string; pin?: string }) {
    requirePermission(user, 'prep:approve');
    const factoryId = factoryOf(user);
    const order = await this.prisma.productionOrder.findFirst({ where: { id: orderId, factoryId }, include: { productionPackageItems: true } });
    if (!order) throw new NotFoundException('Work order not found');
    if (order.prepStatus !== 'PACKAGE_REVIEW') throw new ConflictException(`The package is not waiting for review (${order.prepStatus})`);
    const now = new Date();
    if (body.decision === 'CORRECTION') {
      if (!body.comment) throw new BadRequestException('Say what must be corrected');
      if (body.itemId) await this.prisma.productionPackageItem.update({ where: { id: body.itemId }, data: { status: 'CORRECTION_REQUESTED', reviewedById: user.id, reviewedAt: now, comment: body.comment } });
      this.core.emit('swg.package.correction', { factoryId, title: `${order.orderNo}: correction requested`, message: body.comment, link: `/preparation?id=${orderId}` });
      return { ok: true, prepStatus: order.prepStatus };
    }
    const blocking = order.productionPackageItems.filter((i) => i.isMandatory && i.status !== 'PRESENT' && i.status !== 'APPROVED');
    if (blocking.length) throw new ConflictException({ message: 'The package cannot be approved', problems: blocking.map((i) => `${i.title}: ${i.status.toLowerCase().replace('_', ' ')}`) });
    await this.core.sign(user, body.pin, 'APPROVED', 'ProductionPackage', orderId, { order: order.orderNo, items: order.productionPackageItems.map((i) => [i.type, i.revision, i.status]) });
    await this.prisma.productionPackageItem.updateMany({ where: { productionOrderId: orderId, status: 'PRESENT' }, data: { status: 'APPROVED', reviewedById: user.id, reviewedAt: now } });
    await this.prisma.productionOrder.update({ where: { id: orderId }, data: { prepStatus: 'PACKAGE_APPROVED', packageApprovedById: user.id, packageApprovedAt: now } });
    const requests = await this.issueMaterialRequests(user, orderId);
    return { ok: true, prepStatus: 'MATERIAL_REQUESTED', requests };
  }

  /** PP-04: one request per warehouse from the BOM of the approved order. */
  async issueMaterialRequests(user: Actor, orderId: string) {
    const factoryId = factoryOf(user);
    const order = await this.prisma.productionOrder.findFirstOrThrow({
      where: { id: orderId, factoryId },
      include: { designBom: { include: { designBomLines: { include: { item: { include: { itemClass: true } } } } } } },
    });
    if (!order.designBom?.designBomLines.length) {
      this.core.emit('swg.package.incomplete', { factoryId, title: `${order.orderNo}: BOM incomplete`, message: 'Material requests cannot be generated', link: `/preparation?id=${orderId}` });
      throw new ConflictException('The BOM is incomplete; material requests cannot be generated');
    }
    const byWh = new Map<WarehouseType, Map<string, number>>();
    for (const l of order.designBom.designBomLines) {
      const wh = warehouseOf(l.item.itemClass?.code);
      if (wh === 'COPPER') continue; // copper is requested by the copper work order (CS-03)
      const m = byWh.get(wh) ?? new Map<string, number>();
      m.set(l.itemId, (m.get(l.itemId) ?? 0) + Number(l.quantity) * order.quantity);
      byWh.set(wh, m);
    }
    const out: string[] = [];
    for (const [wh, lines] of byWh) {
      const mrNo = await nextNo(this.prisma, 'materialRequest', 'mrNo', factoryId, `MR-${wh === 'STEEL' ? 'S' : 'M'}`);
      await this.prisma.materialRequest.create({
        data: {
          factoryId, mrNo, productionOrderId: orderId, warehouse: wh, neededBy: order.plannedStart,
          materialRequestLines: { create: [...lines].map(([itemId, q]) => ({ itemId, requiredQty: String(q) })) },
        },
      });
      out.push(mrNo);
    }
    await this.prisma.productionOrder.update({ where: { id: orderId }, data: { prepStatus: 'MATERIAL_REQUESTED' } });
    this.core.emit('swg.material.requested', { factoryId, title: `${order.orderNo}: material requests issued`, message: out.join(', '), link: `/preparation?id=${orderId}` });
    return out;
  }

  // ═════════════════════════════════════════════════════════ PP-05..PP-08: warehouse confirmation

  async updateLine(user: Actor, lineId: string, body: { availability: 'AVAILABLE' | 'PARTIAL' | 'NO_STOCK'; confirmedQty?: number; storageLocation?: string }) {
    requirePermission(user, 'prep:write');
    const factoryId = factoryOf(user);
    const line = await this.prisma.materialRequestLine.findFirst({ where: { id: lineId, request: { factoryId } }, include: { request: true } });
    if (!line) throw new NotFoundException('Request line not found');
    if (['CONFIRMED', 'PARTIAL', 'CANCELLED'].includes(line.request.status)) throw new ConflictException(`${line.request.mrNo} is already ${line.request.status.toLowerCase()}`);
    const required = Number(line.requiredQty);
    let qty = body.availability === 'AVAILABLE' ? body.confirmedQty ?? required : body.availability === 'NO_STOCK' ? 0 : body.confirmedQty;
    if (qty == null || Number.isNaN(qty) || qty < 0) throw new BadRequestException('Enter the confirmed available quantity');
    if (qty > required) throw new BadRequestException(`Confirmed quantity ${qty} is more than the ${required} requested`);
    if (body.availability === 'PARTIAL' && (qty === 0 || qty >= required)) throw new BadRequestException('A partial quantity is more than zero and less than requested');
    if (body.availability === 'AVAILABLE' && qty < required) qty = required;
    await this.prisma.materialRequestLine.update({
      where: { id: lineId },
      data: { availability: body.availability, confirmedQty: String(qty), reservedQty: String(qty), storageLocation: body.storageLocation, updatedById: user.id },
    });
    await this.prisma.materialRequest.update({ where: { id: line.requestId }, data: { status: 'IN_REVIEW' } });
    return { ok: true };
  }

  /** The warehouse confirms the request: quantities are reserved for the work order. */
  async confirmRequest(user: Actor, requestId: string) {
    requirePermission(user, 'prep:write');
    const factoryId = factoryOf(user);
    const req = await this.prisma.materialRequest.findFirst({ where: { id: requestId, factoryId }, include: { materialRequestLines: true } });
    if (!req) throw new NotFoundException('Material request not found');
    const pending = req.materialRequestLines.filter((l) => l.availability === 'PENDING');
    if (pending.length) throw new ConflictException(`Every requested material needs an availability status (${pending.length} pending)`);
    const partial = req.materialRequestLines.some((l) => l.availability !== 'AVAILABLE');
    await this.prisma.materialRequest.update({ where: { id: requestId }, data: { status: partial ? 'PARTIAL' : 'CONFIRMED', confirmedById: user.id, confirmedAt: new Date() } });
    const orderId = req.productionOrderId;
    if (orderId) await this.evaluate(user, orderId);
    return { ok: true, status: partial ? 'PARTIAL' : 'CONFIRMED' };
  }

  // ═════════════════════════════════════════════════════════ PP-09 / PP-10: Short Material Report

  /** Compare required with confirmed quantities of every warehouse and write the Short Material Report. */
  async evaluate(user: Actor, orderId: string) {
    const factoryId = factoryOf(user);
    const order = await this.prisma.productionOrder.findFirstOrThrow({ where: { id: orderId, factoryId }, include: { materialRequests: { include: { materialRequestLines: true } } } });
    if (!order.materialRequests.length || order.materialRequests.some((r) => !['CONFIRMED', 'PARTIAL', 'CANCELLED'].includes(r.status))) return { complete: false };
    const existing = await this.prisma.shortageItem.findMany({ where: { productionOrderId: orderId } });
    let shortCount = 0;
    for (const r of order.materialRequests) {
      for (const l of r.materialRequestLines) {
        const short = Number(l.requiredQty) - Number(l.confirmedQty ?? 0);
        if (short <= 0) continue;
        shortCount++;
        if (existing.some((e) => e.requestLineId === l.id)) continue;
        await this.prisma.shortageItem.create({
          data: { factoryId, productionOrderId: orderId, requestLineId: l.id, itemId: l.itemId, warehouse: r.warehouse, requiredQty: l.requiredQty, availableQty: l.confirmedQty ?? '0', shortQty: String(short) },
        });
      }
    }
    const open = await this.prisma.shortageItem.count({ where: { productionOrderId: orderId, status: { not: 'RESOLVED' } } });
    if (!open) {
      await this.prisma.productionOrder.update({ where: { id: orderId }, data: { prepStatus: 'MATERIAL_READY', materialReadyAt: new Date() } });
      this.core.emit('swg.material.ready', { factoryId, title: `${order.orderNo}: material ready`, message: 'All requested materials are confirmed and reserved', link: `/preparation?id=${orderId}` });
    } else {
      await this.prisma.productionOrder.update({ where: { id: orderId }, data: { prepStatus: 'MATERIAL_SHORT' } });
      this.core.emit('swg.material.shortage', { factoryId, title: `${order.orderNo}: Short Material Report`, message: `${open} item(s) short; replenishment needed`, link: `/preparation?id=${orderId}` });
    }
    return { complete: true, shortCount, open };
  }

  /** Material Planner: Kanban work order or purchase request, and the ETA (PP-10). */
  async planShortage(user: Actor, id: string, body: { replenishment: ReplenishmentType; ref?: string; eta?: string; note?: string }) {
    requirePermission(user, 'prep:write');
    const factoryId = factoryOf(user);
    const s = await this.prisma.shortageItem.findFirst({ where: { id, factoryId }, include: { item: true, productionOrder: true, copperWorkOrder: true } });
    if (!s) throw new NotFoundException('Shortage not found');
    const eta = body.eta ? new Date(body.eta) : null;
    const critical = body.replenishment === 'NONE' || !eta;
    await this.prisma.shortageItem.update({
      where: { id },
      data: { replenishment: body.replenishment, replenishmentRef: body.ref, eta, ownerId: user.id, note: body.note, status: critical ? 'CRITICAL' : 'ACTION_ASSIGNED' },
    });
    const ref = s.productionOrder?.orderNo ?? s.copperWorkOrder?.cwoNo ?? '';
    if (critical) this.core.emit('swg.shortage.critical', { factoryId, title: `Critical shortage ${s.item.itemNo} for ${ref}`, message: 'No ETA or no replenishment possible', link: '/preparation' });
    return { ok: true, status: critical ? 'CRITICAL' : 'ACTION_ASSIGNED' };
  }

  /** Material arrived: the shortage is resolved and readiness re-evaluated. */
  async resolveShortage(user: Actor, id: string) {
    requirePermission(user, 'prep:write');
    const factoryId = factoryOf(user);
    const s = await this.prisma.shortageItem.findFirst({ where: { id, factoryId } });
    if (!s) throw new NotFoundException('Shortage not found');
    await this.prisma.shortageItem.update({ where: { id }, data: { status: 'RESOLVED', resolvedAt: new Date() } });
    if (s.requestLineId) {
      const l = await this.prisma.materialRequestLine.findUniqueOrThrow({ where: { id: s.requestLineId } });
      await this.prisma.materialRequestLine.update({ where: { id: l.id }, data: { availability: 'AVAILABLE', confirmedQty: l.requiredQty, reservedQty: l.requiredQty } });
    }
    if (s.productionOrderId) {
      const open = await this.prisma.shortageItem.count({ where: { productionOrderId: s.productionOrderId, status: { not: 'RESOLVED' } } });
      if (!open) {
        const o = await this.prisma.productionOrder.update({ where: { id: s.productionOrderId }, data: { prepStatus: 'MATERIAL_READY', materialReadyAt: new Date() } });
        this.core.emit('swg.material.ready', { factoryId, title: `${o.orderNo}: material ready`, message: 'Last shortage resolved', link: `/preparation?id=${o.id}` });
      }
    }
    if (s.copperWorkOrderId) {
      const open = await this.prisma.shortageItem.count({ where: { copperWorkOrderId: s.copperWorkOrderId, status: { not: 'RESOLVED' } } });
      if (!open) await this.prisma.copperWorkOrder.update({ where: { id: s.copperWorkOrderId }, data: { status: 'MATERIAL_READY' } });
    }
    return { ok: true };
  }

  // ═════════════════════════════════════════════════════════ PP-11: readiness and release

  async readiness(user: Actor, orderId: string) {
    const factoryId = factoryOf(user);
    const o = await this.prisma.productionOrder.findFirstOrThrow({
      where: { id: orderId, factoryId },
      include: {
        routing: { include: { routingOperations: { include: { skill: true } } } },
        shortageItems: { where: { status: { not: 'RESOLVED' } } }, holds: { where: { status: 'ACTIVE' } },
        productionPackageItems: true, copperWorkOrders: true,
      },
    });
    const skillIds = [...new Set(o.routing.routingOperations.map((r) => r.skillId).filter(Boolean) as string[])];
    const qualified = skillIds.length
      ? await this.prisma.employeeSkill.groupBy({ by: ['skillId'], where: { skillId: { in: skillIds }, employee: { isActive: true }, OR: [{ validUntil: null }, { validUntil: { gt: new Date() } }] }, _count: { _all: true } })
      : [];
    const missingSkills = skillIds.filter((s) => !qualified.some((q) => q.skillId === s && q._count._all > 0));
    const ecns = await this.prisma.ecn.count({ where: { factoryId, salesOrderLineId: o.salesOrderLineId, status: { in: ['IMPACT_REVIEW', 'APPROVED'] } } });
    const copperOpen = o.copperWorkOrders.filter((c) => !['ACCEPTED', 'PACKED', 'TRANSFERRED', 'CLOSED'].includes(c.status));
    const checks = [
      { key: 'package', label: 'Production package approved by the Production Supervisor', ok: !!o.packageApprovedAt, blocking: true },
      { key: 'material', label: 'Steel and material availability confirmed, no open shortage', ok: ['MATERIAL_READY', 'READY_FOR_PRODUCTION'].includes(o.prepStatus) && !o.shortageItems.length, blocking: true, detail: o.shortageItems.length ? `${o.shortageItems.length} shortage(s) open` : undefined },
      { key: 'manpower', label: 'Qualified operators available for every skill', ok: missingSkills.length === 0, blocking: true, detail: missingSkills.length ? `${missingSkills.length} skill(s) without a qualified person` : `${skillIds.length} skills covered` },
      { key: 'engineering', label: 'No open engineering change', ok: ecns === 0, blocking: false, detail: ecns ? `${ecns} ECN open` : undefined },
      { key: 'copper', label: 'Copper work orders on track', ok: copperOpen.length === 0, blocking: false, detail: copperOpen.length ? `${copperOpen.length} copper WO still in the shop (runs in parallel)` : undefined },
      { key: 'holds', label: 'No active hold', ok: o.holds.length === 0, blocking: true, detail: o.holds.map((h) => `${h.holdNo}: ${h.reason}`).join('; ') || undefined },
    ];
    const canApprove = checks.every((c) => c.ok || !c.blocking);
    return { checks, canApprove, prepStatus: o.prepStatus, priority: o.priority, override: o.readinessOverride };
  }

  /**
   * Approve the work order for execution (PP-11). Blocking criteria must be
   * met, or an authorized override is recorded with its reason. Approval
   * runs the release gate, which creates the units and their travelers.
   */
  async approve(user: Actor, orderId: string, body: { override?: boolean; note?: string; pin?: string }, release: (u: Actor, id: string) => Promise<{ released: boolean; checks: unknown }>) {
    requirePermission(user, 'prep:approve');
    requirePermission(user, 'production:release');
    const factoryId = factoryOf(user);
    const o = await this.prisma.productionOrder.findFirstOrThrow({ where: { id: orderId, factoryId } });
    const r = await this.readiness(user, orderId);
    if (!r.canApprove) {
      if (!body.override) {
        this.core.emit('swg.readiness.blocked', { factoryId, title: `${o.orderNo}: readiness criteria not met`, message: r.checks.filter((c) => c.blocking && !c.ok).map((c) => c.label).join('; '), link: `/preparation?id=${orderId}` });
        throw new ConflictException({ message: 'Readiness criteria are not met', problems: r.checks.filter((c) => c.blocking && !c.ok).map((c) => c.label) });
      }
      if (!can(user, 'prep:approve') || !body.note) throw new BadRequestException('An override needs an authorized approver and a reason');
    }
    await this.core.sign(user, body.pin, 'APPROVED', 'ProductionOrderReadiness', orderId, { order: o.orderNo, checks: r.checks.map((c) => [c.key, c.ok]), override: !!body.override });
    // The reason shown on the order is that of a hold still standing on it (the release gate then refuses), else none.
    const standing = await this.prisma.hold.findFirst({ where: { productionOrderId: orderId, panelId: null, ...ACTIVE_HOLD }, orderBy: { createdAt: 'desc' }, select: { reason: true } });
    await this.prisma.productionOrder.update({
      where: { id: orderId },
      data: { readinessOverride: !r.canApprove, readinessOverrideById: !r.canApprove ? user.id : null, readinessNote: body.note, holdReason: standing?.reason ?? null, ...(!r.canApprove ? { prepStatus: 'MATERIAL_READY' } : {}) },
    });
    const res = await release(user, orderId);
    if (!res.released) return { ok: false, ...res };
    await this.prisma.productionOrder.update({ where: { id: orderId }, data: { prepStatus: 'READY_FOR_PRODUCTION' } });
    return { ok: true, ...res };
  }

  /** The supervisor stops a work order during preparation: a hold on the order, lifted with Resume on the planning board. */
  async hold(user: Actor, orderId: string, body: { reason: string; type?: HoldType }) {
    requirePermission(user, 'prep:approve');
    const hold = await this.quality.holdOrder(user, orderId, body?.type, body?.reason);
    return { ok: true, holdNo: hold.holdNo };
  }

  /**
   * The preparation stage of an order, read from its records. Used for an
   * order that carried the old "on hold" stage: the stage it had was not kept.
   */
  async restoreStage(orderId: string): Promise<PrepStatus> {
    const o = await this.prisma.productionOrder.findUniqueOrThrow({
      where: { id: orderId },
      select: {
        status: true, prepStatus: true, packageApprovedAt: true,
        _count: { select: { productionPackageItems: true } },
        materialRequests: { select: { status: true } },
        shortageItems: { where: { status: { not: 'RESOLVED' } }, select: { id: true } },
      },
    });
    if (o.prepStatus !== 'ON_HOLD') return o.prepStatus;
    const live = o.materialRequests.filter((r) => r.status !== 'CANCELLED');
    let stage: PrepStatus;
    if (!['PLANNED', 'RELEASE_BLOCKED'].includes(o.status)) stage = 'READY_FOR_PRODUCTION';
    else if (!o.packageApprovedAt) stage = o._count.productionPackageItems ? 'PACKAGE_REVIEW' : 'PENDING_PREPARATION';
    else if (!live.length) stage = 'PACKAGE_APPROVED';
    else if (live.some((r) => !['CONFIRMED', 'PARTIAL'].includes(r.status))) stage = 'MATERIAL_REQUESTED';
    else stage = o.shortageItems.length ? 'MATERIAL_SHORT' : 'MATERIAL_READY';
    await this.prisma.productionOrder.update({ where: { id: orderId }, data: { prepStatus: stage } });
    return stage;
  }

  // ═════════════════════════════════════════════════════════ material exchange (Q34)

  async exchange(user: Actor, body: { fromOrderId: string; toOrderId: string; itemId: string; quantity: number; reason: string; inventoryUnitId?: string }) {
    requirePermission(user, 'prep:write');
    const factoryId = factoryOf(user);
    if (body.fromOrderId === body.toOrderId) throw new BadRequestException('Pick two different orders');
    const exchangeNo = await nextNo(this.prisma, 'materialExchange', 'exchangeNo', factoryId, 'MX');
    return this.prisma.materialExchange.create({ data: { factoryId, exchangeNo, fromOrderId: body.fromOrderId, toOrderId: body.toOrderId, itemId: body.itemId, inventoryUnitId: body.inventoryUnitId, quantity: String(body.quantity), reason: body.reason, requestedById: user.id } });
  }

  async decideExchange(user: Actor, id: string, body: { approve: boolean }) {
    // Client answer: material moves between work orders through material planning.
    if (!(user.role === 'MATERIAL_PLANNER' && can(user, 'materials:write'))) requirePermission(user, 'prep:approve');
    const factoryId = factoryOf(user);
    const x = await this.prisma.materialExchange.findFirst({ where: { id, factoryId }, include: { fromOrder: true, toOrder: true, item: true } });
    if (!x) throw new NotFoundException('Exchange not found');
    if (x.status !== 'REQUESTED') throw new ConflictException(`Exchange is ${x.status}`);
    await this.prisma.materialExchange.update({ where: { id }, data: { status: body.approve ? 'APPROVED' : 'REJECTED', approvedById: user.id, approvedAt: new Date() } });
    if (body.approve) {
      const data: Prisma.InputJsonValue = { item: x.item.itemNo, quantity: Number(x.quantity), from: x.fromOrder.orderNo, to: x.toOrder.orderNo };
      await this.core.outbox(factoryId, 'MATERIAL_EXCHANGE', 'MaterialExchange', x.id, data as Record<string, unknown>);
      this.core.emit('swg.material.exchanged', { factoryId, title: `${x.item.itemNo} moved ${x.fromOrder.orderNo} → ${x.toOrder.orderNo}`, message: x.reason, link: '/preparation' });
    }
    return { ok: true };
  }
}
