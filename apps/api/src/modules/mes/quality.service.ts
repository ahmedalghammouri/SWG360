import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { HoldTarget, HoldType, NcrDisposition, NcrSeverity, NcrSource } from '@prisma/client';

import { MesCore } from './core.service';
import { type Actor, can, factoryOf, nextNo, requirePermission } from './common';

export interface HoldInput {
  type: HoldType;
  target: HoldTarget;
  reason: string;
  panelId?: string;
  productionOrderId?: string;
  inventoryUnitId?: string;
  itemId?: string;
  operationId?: string;
  ncrId?: string;
}

export interface OpenNcrInput {
  source: NcrSource;
  severity?: NcrSeverity;
  title: string;
  description?: string;
  panelId?: string;
  operationId?: string;
  inventoryUnitId?: string;
  itemId?: string;
  supplierId?: string;
  testResultId?: string;
  defectCodeId?: string;
  /** Put the panel or unit on hold (default true; BR-12). */
  hold?: boolean;
}

@Injectable()
export class QualityService {
  constructor(private readonly core: MesCore) {}
  private get prisma() { return this.core.prisma; }

  // ═════════════════════════════════════════════════════════ holds

  /**
   * Who may stop work by hand. Quality may place any hold; the owner of a
   * material, engineering or safety problem may place a hold of that kind.
   */
  private static readonly HOLD_PERMISSION: Record<HoldType, string[]> = {
    QUALITY: ['quality:write'],
    CUSTOMER: ['quality:write', 'production:write'],
    MATERIAL: ['quality:write', 'materials:write'],
    ENGINEERING: ['quality:write', 'engineering:write'],
    SAFETY: ['quality:write', 'safety:write'],
  };

  /** A hold placed by a person from a screen: checked, and the target must be in the caller's plant. */
  async placeHold(user: Actor, input: HoldInput) {
    const factoryId = factoryOf(user);
    const allowed = QualityService.HOLD_PERMISSION[input?.type];
    if (!allowed) throw new BadRequestException('Hold type is required');
    if (!allowed.some((p) => can(user, p))) throw new ForbiddenException(`Missing permission ${allowed[0]}`);
    if (!input.reason?.trim()) throw new BadRequestException('Reason is required');
    const target: Partial<Record<HoldTarget, [string | undefined, () => Promise<number>]>> = {
      PANEL: [input.panelId, () => this.prisma.panelUnit.count({ where: { id: input.panelId, factoryId } })],
      PRODUCTION_ORDER: [input.productionOrderId, () => this.prisma.productionOrder.count({ where: { id: input.productionOrderId, factoryId } })],
      INVENTORY_UNIT: [input.inventoryUnitId, () => this.prisma.inventoryUnit.count({ where: { id: input.inventoryUnitId, factoryId } })],
      ITEM: [input.itemId, () => this.prisma.item.count({ where: { id: input.itemId, factoryId } })],
      OPERATION: [input.operationId, () => this.prisma.panelOperation.count({ where: { id: input.operationId, factoryId } })],
    };
    const t = target[input.target];
    if (!t) throw new BadRequestException('Hold target is required');
    if (!t[0] || !(await t[1]())) throw new NotFoundException('The record to hold was not found');
    if (input.ncrId && !(await this.prisma.ncr.count({ where: { id: input.ncrId, factoryId } }))) throw new NotFoundException('The NCR named on the hold was not found');
    // Only the fields of a hold: nothing else from the request body reaches the record.
    return this.hold(user, {
      type: input.type, target: input.target, reason: input.reason.trim(), panelId: input.panelId, productionOrderId: input.productionOrderId,
      inventoryUnitId: input.inventoryUnitId, itemId: input.itemId, operationId: input.operationId, ncrId: input.ncrId,
    });
  }

  /** The hold itself, for workflows that have already checked the actor (NCR, forward trace). */
  private async hold(user: Actor, input: HoldInput) {
    const factoryId = factoryOf(user);
    const holdNo = await nextNo(this.prisma, 'hold', 'holdNo', factoryId, 'HLD');
    const hold = await this.prisma.hold.create({ data: { factoryId, holdNo, ...input, placedById: user.id } });
    if (input.inventoryUnitId) await this.prisma.inventoryUnit.update({ where: { id: input.inventoryUnitId }, data: { status: 'ON_HOLD' } });
    if (input.panelId) await this.core.recomputePanel(input.panelId);
    this.core.emit('swg.hold.placed', { factoryId, title: `${holdNo} ${input.type.toLowerCase()} hold`, message: input.reason, link: '/quality' });
    return hold;
  }

  async releaseHold(user: Actor, id: string, note?: string, pin?: string) {
    requirePermission(user, 'quality:approve');
    const factoryId = factoryOf(user);
    const h = await this.prisma.hold.findFirst({ where: { id, factoryId } });
    if (!h) throw new NotFoundException('Hold not found');
    if (h.status !== 'ACTIVE') throw new ConflictException('Hold is already released');
    if (h.ncrId) {
      const ncr = await this.prisma.ncr.findUnique({ where: { id: h.ncrId } });
      if (ncr && !['CLOSED', 'VERIFICATION', 'DISPOSITIONED', 'CANCELLED'].includes(ncr.status)) {
        throw new ConflictException(`${ncr.ncrNo} has no disposition yet`);
      }
    }
    if (pin) await this.core.sign(user, pin, 'RELEASED', 'Hold', h.id, h, note);
    await this.prisma.hold.update({ where: { id }, data: { status: 'RELEASED', releasedById: user.id, releasedAt: new Date(), releaseNote: note } });
    if (h.inventoryUnitId) {
      const unit = await this.prisma.inventoryUnit.findUnique({ where: { id: h.inventoryUnitId } });
      const others = await this.prisma.hold.count({ where: { inventoryUnitId: h.inventoryUnitId, status: 'ACTIVE' } });
      if (unit?.status === 'ON_HOLD' && !others) await this.prisma.inventoryUnit.update({ where: { id: unit.id }, data: { status: Number(unit.remainingQty) > 0 ? 'AVAILABLE' : 'INSTALLED' } });
    }
    if (h.panelId) await this.core.recomputePanel(h.panelId);
    this.core.emit('swg.hold.released', { factoryId, title: `${h.holdNo} released`, message: note ?? h.reason, link: '/quality' });
    return { ok: true };
  }

  /**
   * Lot or serial hold with forward trace: everything built from it is put
   * on hold too, and panels already shipped are listed for a customer notice.
   */
  async holdWithTrace(user: Actor, input: { inventoryUnitId: string; reason: string; type?: HoldType }) {
    requirePermission(user, 'quality:write');
    if (!input?.reason?.trim()) throw new BadRequestException('Reason is required');
    const factoryId = factoryOf(user);
    const unit = await this.prisma.inventoryUnit.findFirst({ where: { id: input.inventoryUnitId, factoryId }, include: { item: true } });
    if (!unit) throw new NotFoundException('Serial or lot not found');
    const family = [unit.id, ...(await this.prisma.inventoryUnit.findMany({ where: { parentLotId: unit.id }, select: { id: true } })).map((u) => u.id)];
    const unitHold = await this.hold(user, { type: input.type ?? 'QUALITY', target: 'INVENTORY_UNIT', inventoryUnitId: unit.id, reason: input.reason });
    const installs = await this.prisma.installedComponent.findMany({
      where: { inventoryUnitId: { in: family }, removedAt: null },
      include: { panel: { include: { productionOrder: { include: { salesOrderLine: { include: { salesOrder: { include: { project: { include: { customer: true } } } } } } } } } } },
    });
    const held: string[] = [];
    const shipped: Array<{ serialNo: string; project: string; customer: string }> = [];
    const seen = new Set<string>();
    for (const i of installs) {
      if (seen.has(i.panelId)) continue;
      seen.add(i.panelId);
      const p = i.panel;
      const proj = p.productionOrder.salesOrderLine.salesOrder.project;
      if (p.status === 'SHIPPED') { shipped.push({ serialNo: p.serialNo, project: proj.code, customer: proj.customer.name }); continue; }
      await this.hold(user, { type: input.type ?? 'QUALITY', target: 'PANEL', panelId: p.id, reason: `${input.reason} (contains ${unit.lotNo ?? unit.serialNo})` });
      held.push(p.serialNo);
    }
    return { hold: unitHold, item: unit.item.itemNo, code: unit.lotNo ?? unit.serialNo, panelsHeld: held, panelsShipped: shipped };
  }

  // ═════════════════════════════════════════════════════════ NCR

  async openNcr(user: Actor, input: OpenNcrInput) {
    requirePermission(user, 'quality:write');
    const factoryId = factoryOf(user);
    if (!input.title) throw new BadRequestException('Title is required');
    let ncr;
    for (let i = 0; i < 3; i++) {
      try {
        const ncrNo = await nextNo(this.prisma, 'ncr', 'ncrNo', factoryId, 'NCR');
        ncr = await this.prisma.ncr.create({
          data: {
            factoryId, ncrNo, source: input.source, severity: input.severity ?? 'MAJOR', title: input.title, description: input.description,
            panelId: input.panelId, operationId: input.operationId, inventoryUnitId: input.inventoryUnitId, itemId: input.itemId,
            supplierId: input.supplierId, testResultId: input.testResultId, defectCodeId: input.defectCodeId, raisedById: user.id,
          },
        });
        break;
      } catch (e) { if (i === 2) throw e; }
    }
    if (!ncr) throw new ConflictException('Could not number the NCR');
    if (input.hold !== false) {
      if (input.panelId) await this.hold(user, { type: 'QUALITY', target: 'PANEL', panelId: input.panelId, ncrId: ncr.id, reason: `${ncr.ncrNo}: ${ncr.title}` });
      else if (input.inventoryUnitId) await this.hold(user, { type: 'QUALITY', target: 'INVENTORY_UNIT', inventoryUnitId: input.inventoryUnitId, ncrId: ncr.id, reason: `${ncr.ncrNo}: ${ncr.title}` });
    }
    this.core.emit('swg.ncr.opened', { factoryId, title: `${ncr.ncrNo} ${ncr.severity.toLowerCase()}`, message: ncr.title, link: `/quality/ncr/${ncr.id}` });
    return ncr;
  }

  /**
   * Disposition by the quality manager, signed: rework and repair raise a
   * rework order; use-as-is and concession go to verification; scrap and
   * return-to-vendor take the material out of use.
   */
  async disposition(user: Actor, id: string, body: { disposition: NcrDisposition; note?: string; instruction?: string; pin?: string; capa?: boolean }) {
    requirePermission(user, 'quality:approve');
    const factoryId = factoryOf(user);
    const ncr = await this.prisma.ncr.findFirst({ where: { id, factoryId } });
    if (!ncr) throw new NotFoundException('NCR not found');
    if (['CLOSED', 'CANCELLED'].includes(ncr.status)) throw new ConflictException(`${ncr.ncrNo} is ${ncr.status}`);
    await this.core.sign(user, body.pin, 'APPROVED', 'Ncr', ncr.id, { ncr: ncr.ncrNo, disposition: body.disposition }, body.note);

    let status: 'IN_REWORK' | 'VERIFICATION' | 'DISPOSITIONED' = 'DISPOSITIONED';
    let rework = null;
    if (body.disposition === 'REWORK' || body.disposition === 'REPAIR') {
      if (!ncr.panelId) throw new BadRequestException('Rework needs a panel');
      const reworkNo = await nextNo(this.prisma, 'reworkOrder', 'reworkNo', factoryId, 'RW');
      // Client rule (Q8): rework runs on its own work order, charged to the parent work order.
      const panel = await this.prisma.panelUnit.findUniqueOrThrow({ where: { id: ncr.panelId }, include: { productionOrder: true } });
      const parent = panel.productionOrder;
      const seq = (await this.prisma.productionOrder.count({ where: { parentOrderId: parent.id } })) + 1;
      const now = new Date();
      const rwo = await this.prisma.productionOrder.create({
        data: {
          factoryId, orderNo: `${parent.orderNo}-RW${seq}`, salesOrderLineId: parent.salesOrderLineId, familyId: parent.familyId, routingId: parent.routingId,
          designBomId: parent.designBomId, itpId: parent.itpId, testPlanId: parent.testPlanId, quantity: 1, priority: 1, status: 'RELEASED', releasedAt: now, releasedById: user.id,
          plannedStart: now, orderType: 'REWORK', department: parent.department, jobNo: parent.jobNo, itemNo: parent.itemNo, parentOrderId: parent.id,
          prepStatus: 'READY_FOR_PRODUCTION', readinessNote: `Rework of ${panel.serialNo} for ${ncr.ncrNo}`,
        },
      });
      rework = await this.prisma.reworkOrder.create({ data: { factoryId, reworkNo, panelId: ncr.panelId, ncrId: ncr.id, productionOrderId: rwo.id, instruction: body.instruction ?? body.note ?? ncr.title } });
      status = 'IN_REWORK';
      this.core.emit('swg.rework.required', {
        factoryId, title: `Rework required on ${panel.serialNo}: ${rwo.orderNo}`, message: `${ncr.ncrNo}: ${body.instruction ?? ncr.title}. Charged to ${parent.orderNo}.`,
        link: `/quality/ncr/${ncr.id}`,
      });
    } else if (body.disposition === 'USE_AS_IS' || body.disposition === 'CONCESSION') {
      status = 'VERIFICATION';
    } else if (body.disposition === 'SCRAP') {
      if (ncr.inventoryUnitId) await this.prisma.inventoryUnit.update({ where: { id: ncr.inventoryUnitId }, data: { status: 'SCRAPPED' } });
      else if (ncr.panelId) await this.prisma.panelUnit.update({ where: { id: ncr.panelId }, data: { status: 'SCRAPPED' } });
      status = 'VERIFICATION';
    } else if (body.disposition === 'RETURN_TO_VENDOR') {
      if (ncr.inventoryUnitId) await this.prisma.inventoryUnit.update({ where: { id: ncr.inventoryUnitId }, data: { status: 'REJECTED' } });
      status = 'VERIFICATION';
    }
    let capaId: string | undefined;
    if (body.capa) {
      const capaNo = await nextNo(this.prisma, 'capa', 'capaNo', factoryId, 'CAPA');
      capaId = (await this.prisma.capa.create({ data: { factoryId, capaNo, title: ncr.title, problem: ncr.description, ownerId: user.id } })).id;
    }
    const updated = await this.prisma.ncr.update({
      where: { id }, data: { disposition: body.disposition, dispositionNote: body.note, dispositionById: user.id, dispositionAt: new Date(), status, capaId },
    });
    return { ncr: updated, rework };
  }

  async completeRework(user: Actor, id: string, body: { note?: string; labourMinutes?: number; materialCostSar?: number }) {
    requirePermission(user, 'production:execute');
    const factoryId = factoryOf(user);
    const rw = await this.prisma.reworkOrder.findFirst({ where: { id, factoryId } });
    if (!rw) throw new NotFoundException('Rework order not found');
    if (rw.status === 'DONE') throw new ConflictException(`${rw.reworkNo} is already done`);
    const now = new Date();
    const minutes = body.labourMinutes ?? Math.round(((+now - +rw.createdAt) / 60000) * 10) / 10;
    await this.prisma.reworkOrder.update({ where: { id }, data: { status: 'DONE', completedAt: now, labourMinutes: minutes, materialCostSar: body.materialCostSar != null ? String(body.materialCostSar) : undefined } });
    // The rework work order closes with its hours; reports charge them to the parent order (Q8).
    if (rw.productionOrderId) await this.prisma.productionOrder.update({ where: { id: rw.productionOrderId }, data: { status: 'COMPLETED', completedAt: now } });
    if (rw.ncrId) await this.prisma.ncr.update({ where: { id: rw.ncrId }, data: { status: 'VERIFICATION', dispositionNote: body.note } });
    return { ok: true };
  }

  /** Close: verified, signed, holds linked to the NCR released. */
  async closeNcr(user: Actor, id: string, body: { pin?: string; note?: string }) {
    requirePermission(user, 'quality:approve');
    const factoryId = factoryOf(user);
    const ncr = await this.prisma.ncr.findFirst({ where: { id, factoryId }, include: { reworkOrders: true } });
    if (!ncr) throw new NotFoundException('NCR not found');
    if (!ncr.disposition) throw new ConflictException('Give a disposition before closing');
    if (ncr.reworkOrders.some((r) => r.status !== 'DONE' && r.status !== 'VERIFIED' && r.status !== 'CANCELLED')) throw new ConflictException('Rework is not finished');
    await this.core.sign(user, body.pin, 'APPROVED', 'Ncr', ncr.id, { ncr: ncr.ncrNo, close: true }, body.note);
    await this.prisma.reworkOrder.updateMany({ where: { ncrId: id, status: 'DONE' }, data: { status: 'VERIFIED', verifiedById: user.id } });
    await this.prisma.ncr.update({ where: { id }, data: { status: 'CLOSED', closedById: user.id, closedAt: new Date() } });
    const holds = await this.prisma.hold.findMany({ where: { ncrId: id, status: 'ACTIVE' } });
    for (const h of holds) {
      await this.prisma.hold.update({ where: { id: h.id }, data: { status: 'RELEASED', releasedById: user.id, releasedAt: new Date(), releaseNote: `${ncr.ncrNo} closed` } });
      if (h.inventoryUnitId) {
        const u = await this.prisma.inventoryUnit.findUnique({ where: { id: h.inventoryUnitId } });
        if (u?.status === 'ON_HOLD') await this.prisma.inventoryUnit.update({ where: { id: u.id }, data: { status: 'AVAILABLE' } });
      }
      if (h.panelId) await this.core.recomputePanel(h.panelId);
    }
    this.core.emit('swg.ncr.closed', { factoryId, title: `${ncr.ncrNo} closed`, message: ncr.title, link: `/quality/ncr/${ncr.id}` });
    return { ok: true, holdsReleased: holds.length };
  }

  async ncrDetail(user: Actor, id: string) {
    const factoryId = factoryOf(user);
    const ncr = await this.prisma.ncr.findFirst({
      where: { id, factoryId },
      include: {
        panel: true, operation: true, inventoryUnit: { include: { item: true } }, item: true, supplier: true, defectCode: true,
        testResult: { include: { testPlanItem: true, testRun: true } }, raisedBy: { select: { name: true } }, dispositionBy: { select: { name: true } },
        closedBy: { select: { name: true } }, reworkOrders: true, holds: true, capa: true, correctiveActions: true, visionFindings: true,
      },
    });
    if (!ncr) throw new NotFoundException('NCR not found');
    const signatures = await this.prisma.eSignature.findMany({ where: { entityType: 'Ncr', entityId: id }, include: { user: { select: { name: true } } }, orderBy: { signedAt: 'asc' } });
    return { ...ncr, signatures };
  }

  /** Incoming inspection decision on a received serial or lot. */
  async iqc(user: Actor, inventoryUnitId: string, body: { result: 'PASSED' | 'FAILED' | 'CONCESSION'; note?: string }) {
    requirePermission(user, 'quality:write');
    const factoryId = factoryOf(user);
    const unit = await this.prisma.inventoryUnit.findFirst({ where: { id: inventoryUnitId, factoryId }, include: { item: true } });
    if (!unit) throw new NotFoundException('Serial or lot not found');
    const inspectionNo = await nextNo(this.prisma, 'inspection', 'inspectionNo', factoryId, 'IQC');
    await this.prisma.inspection.create({ data: { factoryId, inspectionNo, type: 'IQC', inventoryUnitId: unit.id, receiptLineId: unit.receiptLineId, result: body.result === 'FAILED' ? 'FAIL' : 'PASS', inspectorId: user.id, completedAt: new Date(), note: body.note } });
    await this.prisma.inventoryUnit.update({ where: { id: unit.id }, data: { iqcStatus: body.result, status: body.result === 'FAILED' ? 'REJECTED' : unit.status === 'QUARANTINE' ? 'AVAILABLE' : unit.status } });
    if (body.result === 'FAILED') {
      await this.openNcr(user, { source: 'IQC', severity: 'MAJOR', title: `IQC reject ${unit.item.itemNo} ${unit.serialNo ?? unit.lotNo}`, description: body.note, inventoryUnitId: unit.id, itemId: unit.itemId, supplierId: unit.supplierId ?? undefined, hold: false });
    }
    return { ok: true };
  }
}
