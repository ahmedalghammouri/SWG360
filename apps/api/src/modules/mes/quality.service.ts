import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type Hold, type HoldTarget, type HoldType, type NcrDisposition, type NcrSeverity, type NcrSource } from '@prisma/client';

import { MesCore } from './core.service';
import { type Actor, can, factoryOf, nextNo, requirePermission } from './common';
import { refusal, type Said, say, word } from '../../common/say';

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
  /** Placed by an engineering change: only implementing or cancelling the change lifts it. */
  ecnId?: string;
}

const NCR_SOURCES: NcrSource[] = ['IQC', 'IN_PROCESS', 'TEST', 'FAT', 'CUSTOMER', 'SUPPLIER', 'VISION', 'AUDIT'];
const NCR_SEVERITIES: NcrSeverity[] = ['MINOR', 'MAJOR', 'CRITICAL'];
const DISPOSITIONS: NcrDisposition[] = ['REWORK', 'REPAIR', 'USE_AS_IS', 'CONCESSION', 'RETURN_TO_VENDOR', 'SCRAP'];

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

/** Holds planning and preparation place on a whole order, and lift themselves. */
export const PLANNING_HOLDS: HoldType[] = ['CUSTOMER', 'MATERIAL', 'ENGINEERING'];

/** Planning may lift its own kind of hold on an order; one tied to an NCR or an engineering change waits for it. */
export const planningMayLift = (h: { type: HoldType; target: HoldTarget; panelId: string | null; ncrId: string | null; ecnId: string | null }) =>
  h.target === 'PRODUCTION_ORDER' && !h.panelId && !h.ncrId && !h.ecnId && PLANNING_HOLDS.includes(h.type);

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
    if (!allowed) throw new BadRequestException(word('Hold type is required'));
    if (!allowed.some((p) => can(user, p))) throw new ForbiddenException(say`You may not place a ${word(input.type.toLowerCase())} hold`);
    if (typeof input.reason !== 'string' || !input.reason.trim()) throw new BadRequestException(word('A reason is required'));
    if (input.reason.trim().length > 500) throw new BadRequestException(word('The reason holds at most 500 characters'));
    const target: Partial<Record<HoldTarget, [string | undefined, () => Promise<number>]>> = {
      PANEL: [input.panelId, () => this.prisma.panelUnit.count({ where: { id: input.panelId, factoryId } })],
      PRODUCTION_ORDER: [input.productionOrderId, () => this.prisma.productionOrder.count({ where: { id: input.productionOrderId, factoryId } })],
      INVENTORY_UNIT: [input.inventoryUnitId, () => this.prisma.inventoryUnit.count({ where: { id: input.inventoryUnitId, factoryId } })],
      ITEM: [input.itemId, () => this.prisma.item.count({ where: { id: input.itemId, factoryId } })],
      OPERATION: [input.operationId, () => this.prisma.panelOperation.count({ where: { id: input.operationId, factoryId } })],
    };
    const t = target[input.target];
    if (!t) throw new BadRequestException(word('Say what is held: a unit, an order, a lot or serial, an item or a step'));
    if (!t[0] || !(await t[1]())) throw new NotFoundException(word('The record to hold was not found'));
    if (input.target === 'PANEL' && (await this.prisma.panelUnit.count({ where: { id: input.panelId, status: { in: ['SHIPPED', 'SCRAPPED'] } } }))) throw new ConflictException(word('A unit that has shipped or was scrapped cannot be put on hold'));
    const same = await this.prisma.hold.findFirst({ where: { factoryId, status: 'ACTIVE', target: input.target, type: input.type, ncrId: input.ncrId ?? null, panelId: input.panelId ?? null, productionOrderId: input.target === 'PRODUCTION_ORDER' ? input.productionOrderId : undefined, inventoryUnitId: input.inventoryUnitId ?? undefined, itemId: input.target === 'ITEM' ? input.itemId : undefined, operationId: input.target === 'OPERATION' ? input.operationId : undefined }, select: { holdNo: true } });
    if (same) throw new ConflictException(say`It is already on hold for this reason (${same.holdNo})`);
    if (input.ncrId && !(await this.prisma.ncr.count({ where: { id: input.ncrId, factoryId } }))) throw new NotFoundException(word('The NCR named on the hold was not found'));
    // Only the fields of a hold: nothing else from the request body reaches the record.
    return this.hold(user, {
      type: input.type, target: input.target, reason: input.reason.trim(), panelId: input.panelId, productionOrderId: input.productionOrderId,
      inventoryUnitId: input.inventoryUnitId, itemId: input.itemId, operationId: input.operationId, ncrId: input.ncrId,
    });
  }

  /** The hold itself, for workflows that have already checked the actor (NCR, forward trace, engineering change). */
  async holdFor(user: Actor, input: HoldInput) { return this.hold(user, input); }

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
    if (!h) throw new NotFoundException(word('Hold not found'));
    if (h.status !== 'ACTIVE') throw new ConflictException(say`${h.holdNo} is already released`);
    if (h.ecnId) {
      const ecn = await this.prisma.ecn.findUnique({ where: { id: h.ecnId }, select: { ecnNo: true, status: true } });
      if (ecn && !['IMPLEMENTED', 'CANCELLED'].includes(ecn.status)) {
        throw new ConflictException(say`${h.holdNo} waits for the engineering change ${ecn.ecnNo}: it is released when Engineering implements the change`);
      }
    }
    if (h.ncrId) {
      const ncr = await this.prisma.ncr.findUnique({ where: { id: h.ncrId } });
      if (ncr && !['CLOSED', 'VERIFICATION', 'DISPOSITIONED', 'CANCELLED'].includes(ncr.status)) {
        throw new ConflictException(say`${h.holdNo} waits for ${ncr.ncrNo}: it is released when the NCR has its disposition`);
      }
    }
    if (pin) await this.core.sign(user, pin, 'RELEASED', 'Hold', h.id, h, note);
    await this.lift(user, h, note);
    this.core.emit('swg.hold.released', { factoryId, title: `${h.holdNo} released`, message: note ?? h.reason, link: '/quality' });
    return { ok: true };
  }

  /** Release holds for a workflow that has already checked the actor (an engineering change implemented or cancelled). */
  async liftFor(user: Actor, holds: Hold[], note?: string) { for (const h of holds) await this.lift(user, h, note); }

  /** The release itself: the record, and the status of what was held follows. */
  private async lift(user: Actor, h: Hold, note?: string) {
    await this.prisma.hold.update({ where: { id: h.id }, data: { status: 'RELEASED', releasedById: user.id, releasedAt: new Date(), releaseNote: note } });
    if (h.inventoryUnitId) {
      const unit = await this.prisma.inventoryUnit.findUnique({ where: { id: h.inventoryUnitId } });
      const others = await this.prisma.hold.count({ where: { inventoryUnitId: h.inventoryUnitId, status: 'ACTIVE' } });
      if (unit?.status === 'ON_HOLD' && !others) await this.prisma.inventoryUnit.update({ where: { id: unit.id }, data: { status: Number(unit.remainingQty) > 0 ? 'AVAILABLE' : 'INSTALLED' } });
    }
    if (h.panelId) await this.core.recomputePanel(h.panelId);
    if (h.productionOrderId && !h.panelId) {
      // The order shows the reason of the hold that is still on it, or none.
      const left = await this.prisma.hold.findFirst({ where: { productionOrderId: h.productionOrderId, panelId: null, status: 'ACTIVE' }, orderBy: { createdAt: 'desc' }, select: { reason: true } });
      await this.prisma.productionOrder.updateMany({ where: { id: h.productionOrderId }, data: { holdReason: left?.reason ?? null } });
    }
  }

  // ═════════════════════════════════════════════════════════ holds on a whole order

  /**
   * A hold on a whole order, placed by planning or by production preparation
   * (the caller has checked who is asking). While it stands the order cannot be
   * released and none of its units can start a step. Quality and safety holds
   * are not placed this way: they belong to the quality and safety screens.
   */
  async holdOrder(user: Actor, orderId: string, type: HoldType | undefined, reason: string | undefined) {
    const factoryId = factoryOf(user);
    const kind = type ?? 'CUSTOMER';
    if (!PLANNING_HOLDS.includes(kind)) throw new BadRequestException(word('Planning places customer, material and engineering holds; a quality or safety hold is placed by quality or safety'));
    const text = typeof reason === 'string' ? reason.trim() : '';
    if (!text) throw new BadRequestException(word('A reason is required'));
    if (text.length > 500) throw new BadRequestException(word('The reason holds at most 500 characters'));
    const o = await this.prisma.productionOrder.findFirst({ where: { id: orderId, factoryId, deletedAt: null }, select: { id: true, orderNo: true, status: true, _count: { select: { panelUnits: true } } } });
    if (!o) throw new NotFoundException(word('Work order not found'));
    if (['COMPLETED', 'CLOSED', 'CANCELLED'].includes(o.status)) throw new ConflictException(say`${o.orderNo} is ${word(o.status.toLowerCase())} and cannot be put on hold`);
    const same = await this.prisma.hold.findFirst({ where: { productionOrderId: orderId, panelId: null, status: 'ACTIVE', type: kind }, select: { holdNo: true } });
    if (same) throw new ConflictException(say`${o.orderNo} is already on hold for this reason (${same.holdNo}): resume it first, or pick another kind of hold`);
    let hold: Hold | undefined;
    for (let i = 0; i < 3 && !hold; i++) {
      try {
        const holdNo = await nextNo(this.prisma, 'hold', 'holdNo', factoryId, 'HLD');
        hold = await this.prisma.hold.create({ data: { factoryId, holdNo, type: kind, target: 'PRODUCTION_ORDER', productionOrderId: orderId, reason: text, placedById: user.id } });
      } catch (e) { if (i === 2) throw e; }
    }
    if (!hold) throw new ConflictException(word('Could not number the hold'));
    await this.prisma.productionOrder.update({ where: { id: orderId }, data: { holdReason: text } });
    this.core.emit('swg.order.held', {
      factoryId, title: `${o.orderNo} put on hold (${hold.holdNo})`, message: text, link: `/orders?id=${orderId}`, data: { orderId, holdNo: hold.holdNo, type: kind },
      // people on the floor hear it when units of the order are already there
      roles: o._count.panelUnits ? ['DEPARTMENT_LEADER'] : [],
    });
    return hold;
  }

  /**
   * Resume an order: the holds planning placed on it are lifted (the caller
   * has checked who is asking). A quality or safety hold, or one tied to an
   * NCR, stays until quality releases it; the answer names what is left.
   * With `placedBy`, only the holds that person placed are lifted: whoever
   * stopped an order may let it go again without the right to release work.
   */
  async resumeOrder(user: Actor, orderId: string, note: string | undefined, opts: { placedBy?: string } = {}) {
    const factoryId = factoryOf(user);
    const o = await this.prisma.productionOrder.findFirst({ where: { id: orderId, factoryId, deletedAt: null }, select: { id: true, orderNo: true, prepStatus: true } });
    if (!o) throw new NotFoundException(word('Work order not found'));
    const active = await this.prisma.hold.findMany({ where: { productionOrderId: orderId, panelId: null, status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } });
    const mine = active.filter((h) => planningMayLift(h) && (!opts.placedBy || h.placedById === opts.placedBy));
    const left = active.filter((h) => !mine.includes(h));
    // An order held from the preparation screen before holds were records has only its stage to show for it.
    const legacy = o.prepStatus === 'ON_HOLD' && !opts.placedBy;
    if (!mine.length && !legacy) {
      const others = left.filter(planningMayLift);
      if (others.length) throw new ForbiddenException(say`${o.orderNo} was put on hold by someone else (${others.map((h) => h.holdNo).join(', ')}): it is resumed by whoever placed the hold, or by a role that may release work`);
      if (left.length && left.every((h) => h.ecnId)) throw new ConflictException(say`${o.orderNo} waits for an engineering change (${left.map((h) => h.holdNo).join(', ')}): the hold is lifted when Engineering implements the change`);
      if (left.length) throw new ConflictException(refusal(say`${o.orderNo} is held by quality or safety: the hold is released from the quality screen`, left.map((h) => say`${h.holdNo} ${word(h.type.toLowerCase())}: ${h.reason}`)));
      throw new ConflictException(say`${o.orderNo} is not on hold`);
    }
    const text = typeof note === 'string' && note.trim() ? note.trim().slice(0, 500) : undefined;
    for (const h of mine) await this.lift(user, h, text);
    if (!mine.length) await this.prisma.productionOrder.update({ where: { id: orderId }, data: { holdReason: left[0]?.reason ?? null } });
    this.core.emit('swg.order.resumed', {
      factoryId, title: `${o.orderNo} resumed`, link: `/orders?id=${orderId}`, data: { orderId },
      message: [text ?? mine.map((h) => h.reason).join('; '), left.length ? `Still held: ${left.map((h) => h.holdNo).join(', ')}` : ''].filter(Boolean).join('. ') || 'Hold lifted',
    });
    return { ok: true, released: mine.map((h) => h.holdNo), remaining: left.map((h) => ({ holdNo: h.holdNo, type: h.type, reason: h.reason })), legacy };
  }

  /**
   * Lot or serial hold with forward trace: everything built from it is put
   * on hold too, and panels already shipped are listed for a customer notice.
   */
  async holdWithTrace(user: Actor, input: { inventoryUnitId: string; reason: string; type?: HoldType }) {
    requirePermission(user, 'quality:write');
    if (typeof input?.reason !== 'string' || !input.reason.trim()) throw new BadRequestException(word('A reason is required'));
    const factoryId = factoryOf(user);
    const unit = await this.prisma.inventoryUnit.findFirst({ where: { id: input.inventoryUnitId, factoryId }, include: { item: true } });
    if (!unit) throw new NotFoundException(word('Serial or lot not found'));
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

  /**
   * The NCR itself, for a workflow that has already checked its actor: a
   * third failed torque, a failed inspection, a failed test, a confirmed
   * camera finding. The person at the station raises it by doing their own
   * job, so no quality permission is asked of them here (PX-14, BR-12).
   * A person who raises one by hand comes through raiseNcr, which checks.
   */
  async openNcr(user: Actor, input: OpenNcrInput) {
    const factoryId = factoryOf(user);
    if (!input.title) throw new BadRequestException(word('Say what is wrong in the title'));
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
    if (!ncr) throw new ConflictException(word('Could not number the NCR'));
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
    if (!ncr) throw new NotFoundException(word('NCR not found'));
    if (['CLOSED', 'CANCELLED'].includes(ncr.status)) throw new ConflictException(say`${ncr.ncrNo} is ${word(ncr.status.toLowerCase())}`);
    if (ncr.disposition) throw new ConflictException(say`${ncr.ncrNo} already has its disposition`);
    if (!DISPOSITIONS.includes(body?.disposition)) throw new BadRequestException(word('Pick a disposition'));
    if (![body.note, body.instruction].some((x) => typeof x === 'string' && x.trim())) throw new BadRequestException(word('Say why: the reason of the decision is required'));
    if ((body.disposition === 'REWORK' || body.disposition === 'REPAIR') && !ncr.panelId) throw new BadRequestException(say`${word(body.disposition === 'REWORK' ? 'Rework' : 'Repair')} is done on a unit, and ${ncr.ncrNo} names none`);
    await this.core.sign(user, body.pin, 'APPROVED', 'Ncr', ncr.id, { ncr: ncr.ncrNo, disposition: body.disposition }, body.note);

    let status: 'IN_REWORK' | 'VERIFICATION' | 'DISPOSITIONED' = 'DISPOSITIONED';
    let rework = null;
    if ((body.disposition === 'REWORK' || body.disposition === 'REPAIR') && ncr.panelId) {
      const made = await this.reworkFor(user, { panelId: ncr.panelId, ncrId: ncr.id, instruction: body.instruction ?? body.note ?? ncr.title, why: ncr.ncrNo });
      rework = made.rework;
      const { panel, parent, rwo } = made;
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

  /**
   * A rework order on a unit (client rule Q8): the rework runs on a work order
   * of its own, released at once and charged to the parent work order. Used by
   * an NCR disposition and by an approved engineering change.
   */
  async reworkFor(user: Actor, input: { panelId: string; instruction: string; why: string; ncrId?: string }) {
    const factoryId = factoryOf(user);
    const panel = await this.prisma.panelUnit.findFirstOrThrow({ where: { id: input.panelId, factoryId }, include: { productionOrder: true } });
    const parent = panel.productionOrder;
    const now = new Date();
    for (let i = 0; ; i++) {
      try {
        const reworkNo = await nextNo(this.prisma, 'reworkOrder', 'reworkNo', factoryId, 'RW');
        const seq = (await this.prisma.productionOrder.count({ where: { parentOrderId: parent.id } })) + 1;
        return await this.prisma.$transaction(async (tx) => {
          const rwo = await tx.productionOrder.create({
            data: {
              factoryId, orderNo: `${parent.orderNo}-RW${seq}`, salesOrderLineId: parent.salesOrderLineId, familyId: parent.familyId, routingId: parent.routingId,
              designBomId: parent.designBomId, itpId: parent.itpId, testPlanId: parent.testPlanId, quantity: 1, priority: 1, status: 'RELEASED', releasedAt: now, releasedById: user.id,
              plannedStart: now, orderType: 'REWORK', department: parent.department, jobNo: parent.jobNo, itemNo: parent.itemNo, parentOrderId: parent.id,
              prepStatus: 'READY_FOR_PRODUCTION', readinessNote: `Rework of ${panel.serialNo} for ${input.why}`,
            },
          });
          const rework = await tx.reworkOrder.create({ data: { factoryId, reworkNo, panelId: panel.id, ncrId: input.ncrId, productionOrderId: rwo.id, instruction: input.instruction } });
          return { rework, rwo, panel, parent };
        });
      } catch (e) {
        // two rework orders numbered in the same moment: number again
        if (i < 2 && e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue;
        throw e;
      }
    }
  }

  async completeRework(user: Actor, id: string, body: { note?: string; labourMinutes?: number; materialCostSar?: number }) {
    requirePermission(user, 'production:execute');
    const factoryId = factoryOf(user);
    const rw = await this.prisma.reworkOrder.findFirst({ where: { id, factoryId } });
    if (!rw) throw new NotFoundException(word('Rework order not found'));
    if (rw.status !== 'OPEN' && rw.status !== 'IN_PROGRESS') throw new ConflictException(say`${rw.reworkNo} is already ${word(rw.status.toLowerCase())}`);
    const now = new Date();
    const minutes = body.labourMinutes ?? Math.round(((+now - +rw.createdAt) / 60000) * 10) / 10;
    await this.prisma.reworkOrder.update({ where: { id }, data: { status: 'DONE', completedAt: now, labourMinutes: minutes, materialCostSar: body.materialCostSar != null ? String(body.materialCostSar) : undefined } });
    // The rework work order closes with its hours; reports charge them to the parent order (Q8).
    if (rw.productionOrderId) await this.prisma.productionOrder.update({ where: { id: rw.productionOrderId }, data: { status: 'COMPLETED', completedAt: now } });
    if (rw.ncrId) await this.prisma.ncr.update({ where: { id: rw.ncrId }, data: { status: 'VERIFICATION', dispositionNote: body.note } });
    // Rework for an engineering change that is already implemented: the unit goes back to work with it.
    const impact = await this.prisma.ecnImpact.findFirst({ where: { reworkOrderId: id }, include: { ecn: { select: { id: true, ecnNo: true, status: true } } } });
    if (impact?.ecn.status === 'IMPLEMENTED') {
      const held = await this.prisma.hold.findMany({ where: { ecnId: impact.ecn.id, panelId: rw.panelId, status: 'ACTIVE' } });
      for (const h of held) await this.lift(user, h, `${rw.reworkNo} done for ${impact.ecn.ecnNo}`);
    }
    return { ok: true };
  }

  /** Close: verified, signed, holds linked to the NCR released. */
  async closeNcr(user: Actor, id: string, body: { pin?: string; note?: string; costSar?: unknown }) {
    requirePermission(user, 'quality:approve');
    const factoryId = factoryOf(user);
    const ncr = await this.prisma.ncr.findFirst({ where: { id, factoryId }, include: { reworkOrders: true } });
    if (!ncr) throw new NotFoundException(word('NCR not found'));
    if (['CLOSED', 'CANCELLED'].includes(ncr.status)) throw new ConflictException(say`${ncr.ncrNo} is ${word(ncr.status.toLowerCase())}`);
    if (!ncr.disposition) throw new ConflictException(say`${ncr.ncrNo} has no disposition yet: decide it before closing`);
    const unfinished = ncr.reworkOrders.filter((r) => r.status !== 'DONE' && r.status !== 'VERIFIED' && r.status !== 'CANCELLED');
    if (unfinished.length) throw new ConflictException(say`The rework of ${ncr.ncrNo} is not finished (${unfinished.map((r) => r.reworkNo).join(', ')})`);
    await this.core.sign(user, body.pin, 'APPROVED', 'Ncr', ncr.id, { ncr: ncr.ncrNo, close: true }, body.note);
    await this.prisma.reworkOrder.updateMany({ where: { ncrId: id, status: 'DONE' }, data: { status: 'VERIFIED', verifiedById: user.id } });
    // What the nonconformance cost beyond the rework and scrap already on record (a customer charge, a return): QA-33.
    const cost = typeof body.costSar === 'number' && Number.isFinite(body.costSar) && body.costSar >= 0 && body.costSar < 1e9 ? String(Math.round(body.costSar * 100) / 100) : undefined;
    await this.prisma.ncr.update({ where: { id }, data: { status: 'CLOSED', closedById: user.id, closedAt: new Date(), costSar: cost } });
    const holds = await this.prisma.hold.findMany({ where: { ncrId: id, status: 'ACTIVE' } });
    for (const h of holds) await this.lift(user, h, `${ncr.ncrNo} closed`);
    this.core.emit('swg.ncr.closed', { factoryId, title: `${ncr.ncrNo} closed`, message: ncr.title, link: `/quality/ncr/${ncr.id}` });
    return { ok: true, holdsReleased: holds.length };
  }

  /**
   * An NCR raised by a person from the quality centre. Only the fields of an
   * NCR are read from the request, and every record it names must be in the
   * caller's plant. The unit or the lot is put on hold unless the person says
   * not to (BR-12).
   */
  async raiseNcr(user: Actor, body: Record<string, unknown>) {
    requirePermission(user, 'quality:write');
    const factoryId = factoryOf(user);
    const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
    const id = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
    const title = text(body?.title, 200);
    const problems: Said[] = [];
    if (!title) problems.push(word('Say what is wrong in the title'));
    const source = body?.source ?? 'IN_PROCESS';
    if (!NCR_SOURCES.includes(source as NcrSource)) problems.push(word('Pick where the nonconformance was found'));
    const severity = body?.severity ?? 'MAJOR';
    if (!NCR_SEVERITIES.includes(severity as NcrSeverity)) problems.push(word('Pick the severity: minor, major or critical'));
    const panelId = id(body?.panelId);
    const inventoryUnitId = id(body?.inventoryUnitId);
    let itemId = id(body?.itemId);
    let supplierId = id(body?.supplierId);
    const operationId = id(body?.operationId);
    const defectCodeId = id(body?.defectCodeId);
    if (!panelId && !inventoryUnitId && !itemId && !supplierId) problems.push(word('Name what is nonconforming: a unit, a lot or serial, an item or a supplier'));
    if (panelId && inventoryUnitId) problems.push(word('An NCR names a unit or a lot, not both'));
    if (panelId) {
      const p = await this.prisma.panelUnit.findFirst({ where: { id: panelId, factoryId }, select: { serialNo: true, status: true } });
      if (!p) problems.push(word('The unit was not found in this plant'));
      else if (body?.hold !== false && ['SHIPPED', 'SCRAPPED'].includes(p.status)) problems.push(say`${p.serialNo} is ${word(p.status.toLowerCase())}: it cannot be put on hold. Raise the NCR without a hold`);
    }
    if (inventoryUnitId) {
      const u = await this.prisma.inventoryUnit.findFirst({ where: { id: inventoryUnitId, factoryId }, select: { itemId: true, supplierId: true } });
      if (!u) problems.push(word('The lot or serial was not found in this plant'));
      else { itemId = itemId ?? u.itemId; supplierId = supplierId ?? u.supplierId ?? undefined; }
    }
    if (itemId && !(await this.prisma.item.count({ where: { id: itemId, factoryId } }))) problems.push(word('The item was not found in this plant'));
    if (supplierId && !(await this.prisma.supplier.count({ where: { id: supplierId, factoryId } }))) problems.push(word('The supplier was not found in this plant'));
    if (operationId && !(await this.prisma.panelOperation.count({ where: { id: operationId, factoryId, ...(panelId ? { panelId } : {}) } }))) problems.push(word('The step was not found on this unit'));
    if (defectCodeId && !(await this.prisma.defectCode.count({ where: { id: defectCodeId, factoryId } }))) problems.push(word('The defect code was not found in this plant'));
    if (problems.length) throw new BadRequestException(refusal(problems.length === 1 ? problems[0] : word('The NCR cannot be raised yet'), problems.length === 1 ? [] : problems));
    return this.openNcr(user, {
      source: source as NcrSource, severity: severity as NcrSeverity, title: title!, description: text(body?.description, 2000),
      panelId, inventoryUnitId, itemId, supplierId, operationId, defectCodeId, hold: body?.hold !== false,
    });
  }

  /** Classify an NCR again while it waits for its disposition: title, description, severity, defect code. */
  async updateNcr(user: Actor, id: string, body: Record<string, unknown>) {
    requirePermission(user, 'quality:write');
    const factoryId = factoryOf(user);
    const ncr = await this.prisma.ncr.findFirst({ where: { id, factoryId } });
    if (!ncr) throw new NotFoundException(word('NCR not found'));
    if (ncr.disposition || !['OPEN', 'UNDER_REVIEW'].includes(ncr.status)) throw new ConflictException(say`${ncr.ncrNo} has its disposition: what it says is kept as it was decided`);
    const data: { title?: string; description?: string | null; severity?: NcrSeverity; defectCodeId?: string | null; status?: 'UNDER_REVIEW' } = {};
    if (body?.title !== undefined) {
      const t = typeof body.title === 'string' ? body.title.trim() : '';
      if (!t) throw new BadRequestException(word('Say what is wrong in the title'));
      data.title = t.slice(0, 200);
    }
    if (body?.description !== undefined) data.description = typeof body.description === 'string' && body.description.trim() ? body.description.trim().slice(0, 2000) : null;
    if (body?.severity !== undefined) {
      if (!NCR_SEVERITIES.includes(body.severity as NcrSeverity)) throw new BadRequestException(word('Pick the severity: minor, major or critical'));
      data.severity = body.severity as NcrSeverity;
    }
    if (body?.defectCodeId !== undefined) {
      const d = typeof body.defectCodeId === 'string' && body.defectCodeId ? body.defectCodeId : null;
      if (d && !(await this.prisma.defectCode.count({ where: { id: d, factoryId } }))) throw new BadRequestException(word('The defect code was not found in this plant'));
      data.defectCodeId = d;
    }
    if (!Object.keys(data).length) throw new BadRequestException(word('Nothing to change'));
    data.status = 'UNDER_REVIEW';
    const before = { title: ncr.title, description: ncr.description, severity: ncr.severity, defectCodeId: ncr.defectCodeId };
    const updated = await this.prisma.ncr.update({ where: { id }, data });
    await this.audit(user, 'NCR_UPDATE', 'Ncr', id, before, data);
    return updated;
  }

  /**
   * Cancel an NCR raised in error, with a reason, before it has a
   * disposition. The holds it placed are lifted; the NCR keeps its number.
   */
  async cancelNcr(user: Actor, id: string, body: { reason?: unknown }) {
    requirePermission(user, 'quality:approve');
    const factoryId = factoryOf(user);
    const ncr = await this.prisma.ncr.findFirst({ where: { id, factoryId } });
    if (!ncr) throw new NotFoundException(word('NCR not found'));
    if (['CLOSED', 'CANCELLED'].includes(ncr.status)) throw new ConflictException(say`${ncr.ncrNo} is ${word(ncr.status.toLowerCase())}`);
    if (ncr.disposition) throw new ConflictException(say`${ncr.ncrNo} has its disposition: it is closed after verification, not cancelled`);
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
    if (!reason) throw new BadRequestException(word('A reason is required'));
    await this.prisma.ncr.update({ where: { id }, data: { status: 'CANCELLED', closedById: user.id, closedAt: new Date(), dispositionNote: `Cancelled: ${reason}` } });
    const holds = await this.prisma.hold.findMany({ where: { ncrId: id, status: 'ACTIVE' } });
    for (const h of holds) await this.lift(user, h, `${ncr.ncrNo} cancelled: ${reason}`);
    await this.audit(user, 'NCR_CANCEL', 'Ncr', id, { status: ncr.status }, { status: 'CANCELLED', reason, holdsReleased: holds.map((h) => h.holdNo) });
    this.core.emit('swg.ncr.closed', { factoryId, title: `${ncr.ncrNo} cancelled`, message: reason, link: `/quality/ncr/${ncr.id}` });
    return { ok: true, holdsReleased: holds.map((h) => h.holdNo) };
  }

  private async audit(user: Actor, action: string, entityType: string, entityId: string, oldValues: unknown, newValues: unknown) {
    await this.prisma.auditLog.create({
      data: {
        factoryId: user.factoryId, userId: user.id, action, module: 'quality', entityType, entityId,
        oldValues: (oldValues ?? undefined) as Prisma.InputJsonValue | undefined, newValues: (newValues ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    }).catch(() => undefined);
  }

  async ncrDetail(user: Actor, id: string) {
    const factoryId = factoryOf(user);
    const ncr = await this.prisma.ncr.findFirst({
      where: { id, factoryId },
      include: {
        panel: true, operation: true, inventoryUnit: { include: { item: true } }, item: true, supplier: true, defectCode: true,
        testResult: { include: { testPlanItem: true, testRun: true } }, raisedBy: { select: { name: true, nameAr: true } }, dispositionBy: { select: { name: true, nameAr: true } },
        closedBy: { select: { name: true, nameAr: true } }, reworkOrders: true, holds: true, capa: true, correctiveActions: true, visionFindings: true,
      },
    });
    if (!ncr) throw new NotFoundException(word('NCR not found'));
    const signatures = await this.prisma.eSignature.findMany({ where: { entityType: 'Ncr', entityId: id }, include: { user: { select: { name: true, nameAr: true } } }, orderBy: { signedAt: 'asc' } });
    return { ...ncr, signatures };
  }

  /** Incoming inspection decision on a received serial or lot. */
  async iqc(user: Actor, inventoryUnitId: string, body: { result: 'PASSED' | 'FAILED' | 'CONCESSION'; note?: string }) {
    requirePermission(user, 'quality:write');
    const factoryId = factoryOf(user);
    const unit = await this.prisma.inventoryUnit.findFirst({ where: { id: inventoryUnitId, factoryId }, include: { item: true } });
    if (!unit) throw new NotFoundException(word('Serial or lot not found'));
    const inspectionNo = await nextNo(this.prisma, 'inspection', 'inspectionNo', factoryId, 'IQC');
    await this.prisma.inspection.create({ data: { factoryId, inspectionNo, type: 'IQC', inventoryUnitId: unit.id, receiptLineId: unit.receiptLineId, result: body.result === 'FAILED' ? 'FAIL' : 'PASS', inspectorId: user.id, completedAt: new Date(), note: body.note } });
    await this.prisma.inventoryUnit.update({ where: { id: unit.id }, data: { iqcStatus: body.result, status: body.result === 'FAILED' ? 'REJECTED' : unit.status === 'QUARANTINE' ? 'AVAILABLE' : unit.status } });
    if (body.result === 'FAILED') {
      await this.openNcr(user, { source: 'IQC', severity: 'MAJOR', title: `IQC reject ${unit.item.itemNo} ${unit.serialNo ?? unit.lotNo}`, description: body.note, inventoryUnitId: unit.id, itemId: unit.itemId, supplierId: unit.supplierId ?? undefined, hold: false });
    }
    return { ok: true };
  }
}
