import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type EcnDisposition, type EcnStatus, type Hold } from '@prisma/client';

import { MesCore } from './core.service';
import { QualityService } from './quality.service';
import { type Actor, can, factoryOf, requirePermission } from './common';
import { refusal, say, word } from '../../common/say';

/** Where a unit stands when an engineering change lands on it. */
export type UnitState = 'not-started' | 'started' | 'shipped';

const DISPOSITIONS: EcnDisposition[] = ['NOT_STARTED_ONLY', 'REWORK', 'USE_AS_IS', 'SCRAP_REPLACE'];
const STARTED_OPS = ['IN_PROGRESS', 'PAUSED', 'COMPLETED'];
const DONE_OPS = ['COMPLETED', 'SKIPPED'];
const OPEN_ECN: EcnStatus[] = ['DRAFT', 'IMPACT_REVIEW', 'APPROVED'];

/** What may happen to a unit, from where it stands: a unit not started is built to the new revision, one in work is reworked, one shipped is changed in the field. */
export function allowedDispositions(state: UnitState): EcnDisposition[] {
  if (state === 'not-started') return ['NOT_STARTED_ONLY', 'USE_AS_IS'];
  if (state === 'started') return ['REWORK', 'USE_AS_IS', 'SCRAP_REPLACE'];
  return ['USE_AS_IS'];
}
export const suggestedDisposition = (state: UnitState): EcnDisposition => allowedDispositions(state)[0];

/** A unit's state from its record and its traveler. */
export function unitState(u: { status: string; startedAt: Date | null; ops: Array<{ status: string }> }): UnitState {
  if (u.status === 'SHIPPED') return 'shipped';
  return u.startedAt || u.ops.some((o) => STARTED_OPS.includes(o.status)) ? 'started' : 'not-started';
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

const UNIT_SELECT = {
  id: true, serialNo: true, tag: true, status: true, startedAt: true,
  panelOperations: { select: { opNo: true, name: true, nameAr: true, status: true, completedAt: true }, orderBy: { opNo: 'asc' } },
} satisfies Prisma.PanelUnitSelect;

/**
 * Engineering change control (ECN). A change to a panel type that is already
 * planned or on the floor is raised from an order, a unit or a document; the
 * impact review lists every order and unit of that panel type with the step it
 * has reached and proposes what happens to each unit; approval, signed with the
 * PIN, stops the units that must not go on with the old revision (engineering
 * holds), raises the rework orders and opens the engineering package for the
 * new revision; implementation checks that the new revision is approved for
 * construction, lifts the holds and tells the ERP.
 */
@Injectable()
export class EcnService {
  constructor(private readonly core: MesCore, private readonly quality: QualityService) {}
  private get prisma() { return this.core.prisma; }

  private may(user: Actor) {
    return { raise: can(user, 'engineering:write'), edit: can(user, 'engineering:write'), approve: can(user, 'engineering:approve') };
  }

  private async audit(user: Actor, action: string, entityId: string, oldValues: unknown, newValues: unknown) {
    await this.prisma.auditLog.create({
      data: {
        factoryId: user.factoryId, userId: user.id, action, module: 'engineering', entityType: 'Ecn', entityId,
        oldValues: (oldValues ?? undefined) as Prisma.InputJsonValue | undefined, newValues: (newValues ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    }).catch(() => undefined);
  }

  private async load(factoryId: string, id: string) {
    const e = await this.prisma.ecn.findFirst({
      where: { id, factoryId },
      include: {
        project: { select: { code: true, name: true, nameAr: true } },
        salesOrderLine: { select: { id: true, tag: true, description: true, salesOrder: { select: { orderNo: true } } } },
        requestedBy: { select: { name: true, nameAr: true } }, approvedBy: { select: { name: true, nameAr: true } }, implementedBy: { select: { name: true, nameAr: true } },
        ecnImpacts: { include: { reworkOrder: { select: { id: true, reworkNo: true, status: true, productionOrderId: true, productionOrder: { select: { orderNo: true } } } } } },
      },
    });
    if (!e) throw new NotFoundException(word('Engineering change not found'));
    return e;
  }

  // ═════════════════════════════════════════════════════════ the impact

  /** Every open order of the panel type, and its units with the step they reached. Rework orders follow their parent. */
  private async affected(factoryId: string, salesOrderLineId: string | null) {
    if (!salesOrderLineId) return [];
    return this.prisma.productionOrder.findMany({
      where: { factoryId, deletedAt: null, salesOrderLineId, orderType: { not: 'REWORK' }, status: { notIn: ['CANCELLED', 'CLOSED'] } },
      orderBy: { orderNo: 'asc' },
      select: {
        id: true, orderNo: true, jobNo: true, itemNo: true, status: true, prepStatus: true, packageApprovedAt: true,
        designBom: { select: { revision: true, status: true, releasedAt: true } },
        panelUnits: { where: { status: { not: 'SCRAPPED' } }, select: UNIT_SELECT, orderBy: { serialNo: 'asc' } },
      },
    });
  }

  /** The impact as it stands now: what was decided for each unit, or what is proposed for it. */
  private async impactOf(factoryId: string, e: Awaited<ReturnType<EcnService['load']>>) {
    const orders = await this.affected(factoryId, e.salesOrderLineId);
    const chosen = new Map(e.ecnImpacts.map((i) => [i.panelId, i]));
    const review = e.status === 'DRAFT' || e.status === 'IMPACT_REVIEW';
    const holds = await this.prisma.hold.findMany({ where: { ecnId: e.id }, select: { id: true, holdNo: true, status: true, panelId: true, productionOrderId: true, target: true, reason: true } });
    // units the change already named that have left the open orders (shipped and closed, scrapped) stay on the record
    return orders.map((o) => ({
      id: o.id, orderNo: o.orderNo, jobNo: o.jobNo, itemNo: o.itemNo, status: o.status, prepStatus: o.prepStatus, released: o.panelUnits.length > 0,
      bom: o.designBom,
      hold: holds.find((h) => h.productionOrderId === o.id && !h.panelId) ?? null,
      units: o.panelUnits.map((u) => {
        const state = unitState({ status: u.status, startedAt: u.startedAt, ops: u.panelOperations });
        const allowed = allowedDispositions(state);
        const had = chosen.get(u.id);
        const done = u.panelOperations.filter((x) => DONE_OPS.includes(x.status));
        const last = [...u.panelOperations].filter((x) => x.status === 'COMPLETED').sort((a, b) => b.opNo - a.opNo)[0];
        const current = u.panelOperations.find((x) => x.status === 'IN_PROGRESS' || x.status === 'PAUSED');
        return {
          id: u.id, serialNo: u.serialNo, tag: u.tag, status: u.status, state,
          reached: { done: done.length, total: u.panelOperations.length, last: last ? { opNo: last.opNo, name: last.name, nameAr: last.nameAr } : null, current: current ? { opNo: current.opNo, name: current.name, nameAr: current.nameAr, status: current.status } : null },
          allowed, suggested: suggestedDisposition(state),
          // in review a decision that no longer fits where the unit stands falls back to the proposal; after approval the decision stands
          disposition: had && (!review || allowed.includes(had.disposition)) ? had.disposition : suggestedDisposition(state),
          decided: !!had, note: had?.note ?? null,
          rework: had?.reworkOrder ? { id: had.reworkOrder.id, reworkNo: had.reworkOrder.reworkNo, status: had.reworkOrder.status, orderNo: had.reworkOrder.productionOrder?.orderNo ?? null } : null,
          hold: holds.find((h) => h.panelId === u.id) ?? null,
        };
      }),
    }));
  }

  /** The new revision under this change: document revisions entered under it, and BOMs approved since it was approved. */
  private async packageOf(e: { id: string; approvedAt: Date | null }, orders: Array<{ orderNo: string; bom: { revision: string; status: string; releasedAt: Date | null } | null }>) {
    const revisions = await this.prisma.documentRevision.findMany({
      where: { ecnId: e.id }, orderBy: { createdAt: 'asc' },
      select: { id: true, revision: true, status: true, afcAt: true, document: { select: { docNo: true, title: true, titleAr: true, type: true } } },
    });
    const boms = orders.filter((o) => o.bom && e.approvedAt && o.bom.status === 'AFC' && o.bom.releasedAt && o.bom.releasedAt >= e.approvedAt)
      .map((o) => ({ orderNo: o.orderNo, revision: o.bom!.revision }));
    const pending = revisions.filter((r) => ['DRAFT', 'IN_REVIEW', 'APPROVED'].includes(r.status));
    const approved = revisions.filter((r) => r.status === 'AFC' || r.status === 'SUPERSEDED');
    return {
      revisions: revisions.map((r) => ({ id: r.id, docNo: r.document.docNo, title: r.document.title, titleAr: r.document.titleAr, type: r.document.type, revision: r.revision, status: r.status, afcAt: r.afcAt })),
      boms,
      /** implemented only once something of the new revision is approved for construction and nothing entered under the change waits */
      ready: (approved.length > 0 || boms.length > 0) && pending.length === 0,
      pending: pending.length,
    };
  }

  // ═════════════════════════════════════════════════════════ reading

  async list(user: Actor, scope?: string) {
    requirePermission(user, 'engineering:read');
    const factoryId = factoryOf(user);
    const closed = scope === 'closed';
    const rows = await this.prisma.ecn.findMany({
      where: { factoryId, status: { in: closed ? ['IMPLEMENTED', 'CANCELLED'] : OPEN_ECN } },
      orderBy: { createdAt: 'desc' }, take: 300,
      include: {
        salesOrderLine: { select: { tag: true, description: true } }, project: { select: { code: true, name: true, nameAr: true } },
        requestedBy: { select: { name: true, nameAr: true } }, _count: { select: { ecnImpacts: true, holds: true } },
      },
    });
    const byStatus = await this.prisma.ecn.groupBy({ by: ['status'], where: { factoryId }, _count: { _all: true } });
    const activeHolds = await this.prisma.hold.groupBy({ by: ['ecnId'], where: { factoryId, ecnId: { not: null }, status: 'ACTIVE' }, _count: { _all: true } });
    const heldBy = new Map(activeHolds.map((h) => [h.ecnId, h._count._all]));
    return {
      scope: closed ? 'closed' : 'open',
      counts: Object.fromEntries(byStatus.map((b) => [b.status, b._count._all])),
      may: this.may(user),
      rows: rows.map((e) => ({
        id: e.id, ecnNo: e.ecnNo, title: e.title, status: e.status, tag: e.salesOrderLine?.tag ?? null, description: e.salesOrderLine?.description ?? null,
        project: e.project, requestedBy: e.requestedBy, createdAt: e.createdAt, approvedAt: e.approvedAt, implementedAt: e.implementedAt,
        units: e._count.ecnImpacts, activeHolds: heldBy.get(e.id) ?? 0,
      })),
    };
  }

  /** What the raise form needs: the panel type the source names, or the open orders to pick from. */
  async form(user: Actor, q: { orderId?: string; panelId?: string; documentId?: string }) {
    requirePermission(user, 'engineering:read');
    const factoryId = factoryOf(user);
    const source = q.orderId || q.panelId || q.documentId ? await this.source(factoryId, q) : null;
    const orders = await this.prisma.productionOrder.findMany({
      where: { factoryId, deletedAt: null, orderType: { not: 'REWORK' }, status: { notIn: ['CANCELLED', 'CLOSED'] } },
      orderBy: { orderNo: 'asc' }, take: 400,
      select: { id: true, orderNo: true, status: true, salesOrderLine: { select: { tag: true } }, _count: { select: { panelUnits: true } } },
    });
    return {
      may: this.may(user), source,
      orders: orders.map((o) => ({ id: o.id, orderNo: o.orderNo, status: o.status, tag: o.salesOrderLine.tag, units: o._count.panelUnits })),
    };
  }

  /** The panel type (order line) a change is raised against, from the order, unit or document it was raised from. */
  private async source(factoryId: string, q: { orderId?: string; panelId?: string; documentId?: string }) {
    let lineId: string | null = null;
    let type: 'ORDER' | 'UNIT' | 'DOCUMENT';
    let id: string;
    let label: string;
    if (q.panelId) {
      const p = await this.prisma.panelUnit.findFirst({ where: { id: q.panelId, factoryId }, select: { id: true, serialNo: true, productionOrder: { select: { salesOrderLineId: true } } } });
      if (!p) throw new NotFoundException(word('Unit not found'));
      [type, id, label, lineId] = ['UNIT', p.id, p.serialNo, p.productionOrder.salesOrderLineId];
    } else if (q.orderId) {
      const o = await this.prisma.productionOrder.findFirst({ where: { id: q.orderId, factoryId, deletedAt: null }, select: { id: true, orderNo: true, salesOrderLineId: true } });
      if (!o) throw new NotFoundException(word('Work order not found'));
      [type, id, label, lineId] = ['ORDER', o.id, o.orderNo, o.salesOrderLineId];
    } else {
      const d = await this.prisma.document.findFirst({ where: { id: q.documentId, factoryId }, select: { id: true, docNo: true, salesOrderLineId: true } });
      if (!d) throw new NotFoundException(word('Document not found'));
      if (!d.salesOrderLineId) throw new BadRequestException(say`${d.docNo} belongs to no order: raise the change from the order or the unit it affects`);
      [type, id, label, lineId] = ['DOCUMENT', d.id, d.docNo, d.salesOrderLineId];
    }
    const line = await this.prisma.salesOrderLine.findUniqueOrThrow({
      where: { id: lineId! }, select: { id: true, tag: true, description: true, salesOrder: { select: { orderNo: true, projectId: true, project: { select: { code: true, name: true, nameAr: true } } } } },
    });
    const orders = await this.affected(factoryId, line.id);
    return {
      type, id, label,
      line: { id: line.id, tag: line.tag, description: line.description, salesOrder: line.salesOrder.orderNo, projectId: line.salesOrder.projectId, project: line.salesOrder.project },
      orders: orders.map((o) => ({ id: o.id, orderNo: o.orderNo, status: o.status, units: o.panelUnits.length, started: o.panelUnits.filter((u) => unitState({ status: u.status, startedAt: u.startedAt, ops: u.panelOperations }) !== 'not-started').length })),
    };
  }

  async one(user: Actor, id: string) {
    requirePermission(user, 'engineering:read');
    const factoryId = factoryOf(user);
    const e = await this.load(factoryId, id);
    const orders = await this.impactOf(factoryId, e);
    const pkg = await this.packageOf(e, orders);
    const may = this.may(user);
    const [signatures, history] = await Promise.all([
      this.prisma.eSignature.findMany({ where: { entityType: 'Ecn', entityId: id }, include: { user: { select: { name: true, nameAr: true } } }, orderBy: { signedAt: 'asc' } }),
      this.prisma.auditLog.findMany({ where: { factoryId, entityType: 'Ecn', entityId: id }, orderBy: { createdAt: 'desc' }, take: 40, select: { id: true, action: true, createdAt: true, newValues: true, user: { select: { name: true, nameAr: true } } } }),
    ]);
    const units = orders.flatMap((o) => o.units);
    const review = e.status === 'DRAFT' || e.status === 'IMPACT_REVIEW';
    return {
      id: e.id, ecnNo: e.ecnNo, title: e.title, reason: e.reason, instruction: e.instruction, status: e.status,
      source: e.sourceType ? { type: e.sourceType, id: e.sourceId } : null,
      line: e.salesOrderLine ? { id: e.salesOrderLine.id, tag: e.salesOrderLine.tag, description: e.salesOrderLine.description, salesOrder: e.salesOrderLine.salesOrder.orderNo } : null,
      project: e.project, requestedBy: e.requestedBy, approvedBy: e.approvedBy, implementedBy: e.implementedBy,
      createdAt: e.createdAt, approvedAt: e.approvedAt, effectiveFrom: e.effectiveFrom, implementedAt: e.implementedAt, cancelledReason: e.cancelledReason,
      orders,
      counts: {
        orders: orders.length, units: units.length, started: units.filter((u) => u.state === 'started').length, shipped: units.filter((u) => u.state === 'shipped').length,
        rework: units.filter((u) => u.disposition === 'REWORK').length, reworkOpen: units.filter((u) => u.rework && ['OPEN', 'IN_PROGRESS'].includes(u.rework.status)).length,
        held: units.filter((u) => u.hold?.status === 'ACTIVE').length + orders.filter((o) => o.hold?.status === 'ACTIVE').length,
      },
      package: pkg,
      can: {
        edit: review && may.edit,
        approve: review && may.approve,
        implement: e.status === 'APPROVED' && may.approve,
        cancel: (review && may.edit) || (e.status === 'APPROVED' && may.approve),
        editPackage: e.status === 'APPROVED' && can(user, 'engineering:write'),
      },
      signatures: signatures.map((s) => ({ id: s.id, meaning: s.meaning, at: s.signedAt, by: s.user, reason: s.reason, recordHash: s.recordHash })),
      history: history.map((h) => ({ id: h.id, action: h.action, at: h.createdAt, by: h.user, after: h.newValues })),
    };
  }

  // ═════════════════════════════════════════════════════════ raise, review

  /** Raise a change from an order, a unit or a document. It goes straight to the impact review, with a proposal for every unit. */
  async raise(user: Actor, body: Record<string, unknown>) {
    requirePermission(user, 'engineering:write');
    const factoryId = factoryOf(user);
    const title = text(body?.title, 200), reason = text(body?.reason, 2000), instruction = text(body?.instruction, 2000);
    if (!title) throw new BadRequestException(word('Say what changes: the title is required'));
    if (!reason) throw new BadRequestException(word('Say why the design changes: the reason is required'));
    const q = { orderId: text(body?.orderId, 60) || undefined, panelId: text(body?.panelId, 60) || undefined, documentId: text(body?.documentId, 60) || undefined };
    if (!q.orderId && !q.panelId && !q.documentId) throw new BadRequestException(word('Raise the change from an order, a unit or a document'));
    const src = await this.source(factoryId, q);
    let ecn: { id: string; ecnNo: string } | undefined;
    for (let i = 0; i < 3 && !ecn; i++) {
      try {
        const ecnNo = await this.nextEcnNo(factoryId);
        ecn = await this.prisma.ecn.create({
          data: {
            factoryId, ecnNo, title, reason, instruction: instruction || null, projectId: src.line.projectId, salesOrderLineId: src.line.id,
            status: 'IMPACT_REVIEW', requestedById: user.id, sourceType: src.type, sourceId: src.id,
          },
          select: { id: true, ecnNo: true },
        });
      } catch (e) {
        if (i === 2 || !(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
      }
    }
    await this.syncImpacts(factoryId, ecn!.id, []);
    await this.audit(user, 'ECN_RAISE', ecn!.id, null, { ecnNo: ecn!.ecnNo, title, source: `${src.type} ${src.label}`, orders: src.orders.map((o) => o.orderNo) });
    this.core.emit('swg.ecn.raised', {
      factoryId, title: `${ecn!.ecnNo} raised: ${title}`, message: `${src.line.tag}: ${src.orders.length} order(s), ${src.orders.reduce((n, o) => n + o.started, 0)} unit(s) already in work. Impact review.`,
      link: `/engineering/ecn/${ecn!.id}`, data: { ecnId: ecn!.id },
    });
    return this.one(user, ecn!.id);
  }

  /** ECN numbers follow the highest one in the plant, so an imported or seeded number is never taken again. */
  private async nextEcnNo(factoryId: string) {
    const nos = await this.prisma.ecn.findMany({ where: { factoryId, ecnNo: { startsWith: 'ECN-' } }, select: { ecnNo: true } });
    const top = nos.reduce((m, x) => Math.max(m, Number(x.ecnNo.slice(4)) || 0), 0);
    return `ECN-${String(top + 1).padStart(4, '0')}`;
  }

  /**
   * Write the impact: one row per unit of the open orders, with the disposition
   * asked for or, when none was asked, the one already decided or proposed.
   * Units that left the orders (shipped and closed) keep their row.
   */
  private async syncImpacts(factoryId: string, ecnId: string, asked: Array<{ panelId: string; disposition: EcnDisposition; note: string | null }>) {
    const e = await this.load(factoryId, ecnId);
    const orders = await this.impactOf(factoryId, e);
    const wanted = new Map(asked.map((a) => [a.panelId, a]));
    const units = orders.flatMap((o) => o.units);
    const wrong = asked.filter((a) => !units.some((u) => u.id === a.panelId));
    if (wrong.length) throw new BadRequestException(word('A unit named is not one of the units of this change'));
    const refused = units.filter((u) => wanted.has(u.id) && !u.allowed.includes(wanted.get(u.id)!.disposition));
    if (refused.length) {
      throw new BadRequestException(refusal('A disposition does not fit where the unit stands', refused.map((u) => say`${u.serialNo}: ${word(u.state === 'not-started' ? 'not started: it is built to the new revision or used as it is' : u.state === 'started' ? 'in work: it is reworked, used as it is, or scrapped and replaced' : 'shipped: it is used as it is and changed in the field')}`)));
    }
    await this.prisma.$transaction(async (tx) => {
      for (const u of units) {
        const a = wanted.get(u.id);
        const disposition = a?.disposition ?? u.disposition;
        const note = a ? a.note : u.note;
        await tx.ecnImpact.upsert({ where: { ecnId_panelId: { ecnId, panelId: u.id } }, create: { ecnId, panelId: u.id, disposition, note }, update: { disposition, note } });
      }
    });
    return units.length;
  }

  /** The impact review: dispositions per unit and the texts of the change, while it is still in review. */
  async review(user: Actor, id: string, body: Record<string, unknown>) {
    requirePermission(user, 'engineering:write');
    const factoryId = factoryOf(user);
    const e = await this.load(factoryId, id);
    if (e.status !== 'IMPACT_REVIEW' && e.status !== 'DRAFT') throw new ConflictException(say`${e.ecnNo} is ${word(e.status.toLowerCase().replace('_', ' '))}: its impact can no longer be changed`);
    const raw = Array.isArray(body?.units) ? (body.units as Array<Record<string, unknown>>) : [];
    if (raw.length > 2000) throw new BadRequestException(word('Too many units in one request'));
    const asked = raw.map((u) => {
      const disposition = u?.disposition as EcnDisposition;
      if (!DISPOSITIONS.includes(disposition)) throw new BadRequestException(word('Pick what happens to each unit'));
      return { panelId: text(u?.panelId, 60), disposition, note: text(u?.note, 500) || null };
    });
    const data: Prisma.EcnUpdateInput = {};
    if (body?.title !== undefined) { const t = text(body.title, 200); if (!t) throw new BadRequestException(word('Say what changes: the title is required')); data.title = t; }
    if (body?.reason !== undefined) { const r = text(body.reason, 2000); if (!r) throw new BadRequestException(word('Say why the design changes: the reason is required')); data.reason = r; }
    if (body?.instruction !== undefined) data.instruction = text(body.instruction, 2000) || null;
    if (e.status === 'DRAFT') data.status = 'IMPACT_REVIEW';
    await this.syncImpacts(factoryId, id, asked);
    if (Object.keys(data).length) await this.prisma.ecn.update({ where: { id }, data });
    await this.audit(user, 'ECN_REVIEW', id, null, { units: asked.map((a) => [a.panelId, a.disposition]), ...(data.title ? { title: data.title } : {}) });
    return this.one(user, id);
  }

  // ═════════════════════════════════════════════════════════ approve

  /**
   * Approve the change, signed with the PIN. On approval: units that must not
   * go on with the old revision are put on an engineering hold, rework orders
   * are raised for units to be reworked, orders not yet on the floor are held
   * until the new package is approved, and the engineering package of every
   * affected order opens for the new revision.
   */
  async approve(user: Actor, id: string, body: { pin?: string; effectiveFrom?: string; note?: string }) {
    requirePermission(user, 'engineering:approve');
    const factoryId = factoryOf(user);
    const before = await this.load(factoryId, id);
    if (before.status !== 'IMPACT_REVIEW' && before.status !== 'DRAFT') throw new ConflictException(say`${before.ecnNo} is ${word(before.status.toLowerCase().replace('_', ' '))}: only a change in its impact review is approved`);
    let effectiveFrom = new Date();
    if (body?.effectiveFrom) {
      effectiveFrom = new Date(String(body.effectiveFrom));
      if (Number.isNaN(effectiveFrom.getTime())) throw new BadRequestException(word('The effective date must be a date'));
    }
    // the floor may have moved since the review: the impact is taken again, decisions kept where they still fit
    await this.syncImpacts(factoryId, id, []);
    const e = await this.load(factoryId, id);
    const orders = await this.impactOf(factoryId, e);
    const units = orders.flatMap((o) => o.units.map((u) => ({ ...u, orderNo: o.orderNo })));
    const record = { ecn: e.ecnNo, title: e.title, line: e.salesOrderLine?.tag, units: units.map((u) => [u.serialNo, u.disposition]), orders: orders.map((o) => o.orderNo) };
    await this.core.sign(user, body?.pin, 'APPROVED', 'Ecn', id, record, text(body?.note, 500) || undefined);

    const now = new Date();
    const claimed = await this.prisma.ecn.updateMany({ where: { id, status: { in: ['IMPACT_REVIEW', 'DRAFT'] } }, data: { status: 'APPROVED', approvedById: user.id, approvedAt: now, effectiveFrom } });
    if (!claimed.count) throw new ConflictException(say`${e.ecnNo} was approved or cancelled meanwhile`);

    const instruction = e.instruction || e.title;
    const done = { held: [] as string[], rework: [] as string[], ordersHeld: [] as string[] };
    for (const u of units) {
      if (u.disposition === 'USE_AS_IS') continue;
      if (u.disposition === 'REWORK') {
        const made = await this.quality.reworkFor(user, { panelId: u.id, instruction: `${e.ecnNo}: ${instruction}`.slice(0, 2000), why: e.ecnNo });
        await this.prisma.ecnImpact.update({ where: { ecnId_panelId: { ecnId: id, panelId: u.id } }, data: { reworkOrderId: made.rework.id } });
        done.rework.push(`${made.rework.reworkNo} ${u.serialNo}`);
      }
      const reason = u.disposition === 'REWORK' ? say`${e.ecnNo}: rework to the new revision before work goes on`
        : u.disposition === 'SCRAP_REPLACE' ? say`${e.ecnNo}: to be scrapped and replaced (quality decides)`
          : say`${e.ecnNo}: waits for the new revision before it starts`;
      if (!u.hold || u.hold.status !== 'ACTIVE') {
        const h = await this.quality.holdFor(user, { type: 'ENGINEERING', target: 'PANEL', panelId: u.id, ecnId: id, reason: `${reason.message}. ${e.title}`.slice(0, 500) });
        done.held.push(`${h.holdNo} ${u.serialNo}`);
      }
    }
    for (const o of orders) {
      // an order not yet on the floor is not released with the old revision
      if (o.released || (o.hold && o.hold.status === 'ACTIVE')) continue;
      const holdNo = await this.orderHold(user, factoryId, o.id, id, `${e.ecnNo}: waits for the new revision of the engineering package. ${e.title}`.slice(0, 500));
      done.ordersHeld.push(`${holdNo} ${o.orderNo}`);
    }
    await this.audit(user, 'ECN_APPROVE', id, { status: e.status }, { status: 'APPROVED', effectiveFrom, ...done });
    this.core.emit('swg.ecn.approved', {
      factoryId, title: `${e.ecnNo} approved: ${e.title}`,
      message: `${e.salesOrderLine?.tag ?? ''}: ${done.held.length} unit(s) on engineering hold, ${done.rework.length} rework order(s), ${done.ordersHeld.length} order(s) held until the new package is approved.`,
      link: `/engineering/ecn/${id}`, data: { ecnId: id, orders: orders.map((o) => o.orderNo) },
      roles: ['PRODUCTION_SUPERVISOR', 'DEPARTMENT_LEADER', 'MASTER_PLANNER', 'QUALITY_MANAGER'],
    });
    return { ok: true, ...done, ecn: await this.one(user, id) };
  }

  /** An engineering hold on a whole order, tied to the change. */
  private async orderHold(user: Actor, factoryId: string, orderId: string, ecnId: string, reason: string) {
    const h = await this.quality.holdFor(user, { type: 'ENGINEERING', target: 'PRODUCTION_ORDER', productionOrderId: orderId, ecnId, reason });
    await this.prisma.productionOrder.update({ where: { id: orderId }, data: { holdReason: reason } });
    return h.holdNo;
  }

  // ═════════════════════════════════════════════════════════ implement, cancel

  /**
   * Implement the change, signed with the PIN: the new revision is approved
   * for construction, so the units waiting for it go back to work. A unit
   * waiting for its rework stays held until the rework is done; a unit to be
   * scrapped stays with quality. The ERP hears of it (ECN_IMPLEMENTED).
   */
  async implement(user: Actor, id: string, body: { pin?: string; note?: string }) {
    requirePermission(user, 'engineering:approve');
    const factoryId = factoryOf(user);
    const e = await this.load(factoryId, id);
    if (e.status !== 'APPROVED') throw new ConflictException(say`${e.ecnNo} is ${word(e.status.toLowerCase().replace('_', ' '))}: only an approved change is implemented`);
    const orders = await this.impactOf(factoryId, e);
    const pkg = await this.packageOf(e, orders);
    if (!pkg.ready) {
      throw new ConflictException(pkg.pending
        ? say`${e.ecnNo}: ${pkg.pending} revision(s) entered under the change wait for approval for construction. Approve the engineering package first`
        : say`${e.ecnNo}: no new revision is approved for construction yet. Enter the new revision in the engineering package of the order and approve it`);
    }
    const note = text(body?.note, 500) || undefined;
    await this.core.sign(user, body?.pin, 'RELEASED', 'Ecn', id, { ecn: e.ecnNo, revisions: pkg.revisions.map((r) => [r.docNo, r.revision]), boms: pkg.boms }, note);
    const claimed = await this.prisma.ecn.updateMany({ where: { id, status: 'APPROVED' }, data: { status: 'IMPLEMENTED', implementedById: user.id, implementedAt: new Date() } });
    if (!claimed.count) throw new ConflictException(say`${e.ecnNo} was implemented or cancelled meanwhile`);

    const impacts = new Map(e.ecnImpacts.map((i) => [i.panelId, i]));
    const active = await this.prisma.hold.findMany({ where: { ecnId: id, status: 'ACTIVE' } });
    const lift: Hold[] = [];
    const kept: string[] = [];
    for (const h of active) {
      const i = h.panelId ? impacts.get(h.panelId) : undefined;
      const waitsRework = i?.disposition === 'REWORK' && !!i.reworkOrder && !['DONE', 'VERIFIED', 'CANCELLED'].includes(i.reworkOrder.status);
      if (waitsRework || i?.disposition === 'SCRAP_REPLACE') kept.push(h.holdNo);
      else lift.push(h);
    }
    await this.quality.liftFor(user, lift, `${e.ecnNo} implemented`);
    const units = orders.flatMap((o) => o.units);
    await this.core.outbox(factoryId, 'ECN_IMPLEMENTED', 'Ecn', id, {
      ecnNo: e.ecnNo, title: e.title, reason: e.reason, panelType: e.salesOrderLine?.tag ?? null, project: e.project?.code ?? null,
      approvedAt: e.approvedAt?.toISOString() ?? null, effectiveFrom: e.effectiveFrom?.toISOString() ?? null, implementedAt: new Date().toISOString(),
      workOrders: orders.map((o) => ({ workOrderNumber: o.orderNo, jobNo: o.jobNo, itemNo: o.itemNo })),
      units: units.map((u) => ({ serialNumber: u.serialNo, disposition: u.disposition, reworkOrder: u.rework?.reworkNo ?? null })),
      revisions: pkg.revisions.filter((r) => r.status === 'AFC').map((r) => ({ documentNumber: r.docNo, revision: r.revision })),
      boms: pkg.boms.map((b) => ({ workOrderNumber: b.orderNo, revision: b.revision })),
    });
    await this.audit(user, 'ECN_IMPLEMENT', id, { status: 'APPROVED' }, { status: 'IMPLEMENTED', released: lift.map((h) => h.holdNo), kept, note });
    this.core.emit('swg.ecn.implemented', {
      factoryId, title: `${e.ecnNo} implemented: ${e.title}`,
      message: `${lift.length} hold(s) lifted; the floor works to the new revision.${kept.length ? ` Still held: ${kept.join(', ')} (rework or scrap).` : ''}`,
      link: `/engineering/ecn/${id}`, data: { ecnId: id },
    });
    return { ok: true, released: lift.map((h) => h.holdNo), kept, ecn: await this.one(user, id) };
  }

  /**
   * Cancel a change. In review, by Engineering, with a reason. Once approved,
   * only by an approver, signed: its holds are lifted and the rework orders
   * nobody has started are cancelled.
   */
  async cancel(user: Actor, id: string, body: { reason?: unknown; pin?: string }) {
    requirePermission(user, 'engineering:write');
    const factoryId = factoryOf(user);
    const e = await this.load(factoryId, id);
    const reason = text(body?.reason, 500);
    if (!reason) throw new BadRequestException(word('A reason is required'));
    if (e.status === 'IMPLEMENTED' || e.status === 'CANCELLED') throw new ConflictException(say`${e.ecnNo} is ${word(e.status.toLowerCase())}`);
    const approved = e.status === 'APPROVED';
    if (approved) {
      if (!can(user, 'engineering:approve')) throw new ForbiddenException(say`${e.ecnNo} is approved: only a role that approves changes may cancel it`);
      await this.core.sign(user, body?.pin, 'REJECTED', 'Ecn', id, { ecn: e.ecnNo, cancelled: reason }, reason);
    }
    const claimed = await this.prisma.ecn.updateMany({ where: { id, status: e.status }, data: { status: 'CANCELLED', cancelledReason: reason } });
    if (!claimed.count) throw new ConflictException(say`${e.ecnNo} changed meanwhile: open it again`);
    const holds = await this.prisma.hold.findMany({ where: { ecnId: id, status: 'ACTIVE' } });
    await this.quality.liftFor(user, holds, `${e.ecnNo} cancelled: ${reason}`);
    const open = e.ecnImpacts.filter((i) => i.reworkOrder && i.reworkOrder.status === 'OPEN').map((i) => i.reworkOrder!);
    if (open.length) {
      await this.prisma.reworkOrder.updateMany({ where: { id: { in: open.map((r) => r.id) } }, data: { status: 'CANCELLED' } });
      await this.prisma.productionOrder.updateMany({ where: { id: { in: open.map((r) => r.productionOrderId).filter((x): x is string => !!x) }, status: 'RELEASED' }, data: { status: 'CANCELLED' } });
    }
    // revisions entered under the change and not approved go no further
    await this.prisma.documentRevision.updateMany({ where: { ecnId: id, status: { in: ['DRAFT', 'IN_REVIEW', 'APPROVED'] } }, data: { status: 'REJECTED' } });
    await this.audit(user, 'ECN_CANCEL', id, { status: e.status }, { status: 'CANCELLED', reason, holdsReleased: holds.map((h) => h.holdNo), reworkCancelled: open.map((r) => r.reworkNo) });
    if (approved) this.core.emit('swg.ecn.cancelled', { factoryId, title: `${e.ecnNo} cancelled`, message: reason, link: `/engineering/ecn/${id}`, data: { ecnId: id } });
    return { ok: true, holdsReleased: holds.map((h) => h.holdNo), reworkCancelled: open.map((r) => r.reworkNo), ecn: await this.one(user, id) };
  }
}
