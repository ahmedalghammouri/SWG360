import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type CustomerCode, type DocType, type HoldType, type NameplatePosition, type RevisionStatus } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { MesCore } from './core.service';
import { ErpService, type ErpBom, type ErpDocument, type ErpNameplate, type ErpWorkOrderFeed } from './erp.service';
import { PrepService } from './prep.service';
import { QualityService, planningMayLift } from './quality.service';
import { ACTIVE_HOLD, type Actor, can, factoryOf, requirePermission } from './common';
import { refusal, say, word, type Said } from '../../common/say';

const UNRELEASED: string[] = ['PLANNED', 'RELEASE_BLOCKED'];
const OPEN: string[] = ['PLANNED', 'RELEASE_BLOCKED', 'RELEASED', 'IN_PROGRESS'];
/** Copper work nobody has started closes with a cancelled order; started work is left to the copper shop. */
const COPPER_NOT_STARTED: string[] = ['RECEIVED', 'DRAWING_CHECKED', 'MATERIAL_SHORT', 'MATERIAL_READY'];
/** Drawings without which nothing is built (the release gate asks for the same). */
const PRODUCTION_DOCS: DocType[] = ['SLD', 'GA', 'SCHEMATIC', 'WIRE_LIST'];
const DOC_TYPES: DocType[] = ['SLD', 'GA', 'SCHEMATIC', 'TERMINAL_DIAGRAM', 'WIRE_LIST', 'BOM', 'ITP', 'WORK_INSTRUCTION', 'DATASHEET', 'TEST_PROCEDURE', 'MANUAL', 'CERTIFICATE', 'OTHER'];
const CUSTOMER_CODES: CustomerCode[] = ['CODE_1', 'CODE_2', 'CODE_3', 'CODE_4'];
const PLATE_POSITIONS: NameplatePosition[] = ['PANEL', 'DOOR', 'COMPONENT', 'CT', 'BUSBAR'];
/** The schedule plans at most this many units of one order; a larger quantity is entered as more items. */
const MAX_QTY = 12;
const DAY = 86400000;

const ORDER_SELECT = {
  id: true, orderNo: true, jobNo: true, itemNo: true, status: true, prepStatus: true, priority: true, quantity: true, orderType: true,
  plannedStart: true, plannedEnd: true, fatDate: true, releasedAt: true, completedAt: true, createdAt: true, holdReason: true, packageApprovedAt: true,
  salesOrderLineId: true, oracleJobId: true,
  family: { select: { code: true, name: true, nameAr: true } },
  routing: { select: { code: true, version: true, status: true } },
  designBom: { select: { revision: true, status: true, lineCount: true } },
  prif: { select: { prifNo: true, title: true } },
  salesOrderLine: { select: { tag: true, description: true, salesOrder: { select: { orderNo: true, project: { select: { code: true, name: true, nameAr: true, customer: { select: { name: true, nameAr: true } } } } } } } },
  panelUnits: { select: { id: true, serialNo: true, tag: true, status: true, panelOperations: { select: { status: true, stdMinutes: true } } }, orderBy: { serialNo: 'asc' } },
  holds: { where: { ...ACTIVE_HOLD, panelId: null }, orderBy: { createdAt: 'asc' }, select: { id: true, holdNo: true, type: true, target: true, panelId: true, ncrId: true, ecnId: true, reason: true, createdAt: true, placedById: true, placedBy: { select: { name: true, nameAr: true } } } },
  copperWorkOrders: { select: { cwoNo: true, status: true } },
  materialRequests: { where: { status: { not: 'CANCELLED' } }, select: { id: true } },
} satisfies Prisma.ProductionOrderSelect;
type OrderRow = Prisma.ProductionOrderGetPayload<{ select: typeof ORDER_SELECT }>;

/**
 * What may still be changed on an order, read from its records. The board
 * shows a button only where the same rule lets the request through.
 */
export function orderRules(o: { status: string; orderType: string; units: number; packageApprovedAt: Date | null; requests: number }) {
  const rework = o.orderType === 'REWORK';
  const open = !rework && OPEN.includes(o.status);
  const unreleased = !rework && UNRELEASED.includes(o.status) && o.units === 0;
  return {
    /** priority and due date: until the order is complete */
    plan: open,
    /** planned start: until work has started on the floor */
    start: !rework && ['PLANNED', 'RELEASE_BLOCKED', 'RELEASED'].includes(o.status),
    /** tag: until units carry it */
    tag: unreleased,
    /** quantity: until material is requested for it */
    quantity: unreleased && !o.packageApprovedAt && o.requests === 0,
    hold: open,
    cancel: unreleased,
    reopen: !rework && o.status === 'CANCELLED',
    /** engineering package: until the Production Supervisor has approved it */
    pkg: unreleased && !o.packageApprovedAt,
  };
}

export interface ManualJob {
  jobNo: string;
  projectCode: string;
  title?: string;
  priority?: number;
  requiredDate?: string;
  edcSteelParts?: string;
  etaPurchased?: string;
  items: Array<{
    itemNo: string; tag: string; familyCode: string; quantity?: number; description?: string; ratedCurrentA?: number; shortCircuitKa?: number;
    plannedStart?: string; plannedEnd?: string; routingCode?: string;
    /** an earlier work order of the same product family whose engineering package this item starts from */
    copyPackageFrom?: string;
  }>;
}

export interface PackageInput {
  bom?: ErpBom | null;
  documents?: Array<{ docNo: string; title: string; titleAr?: string; type: DocType; revision: string; customerCode?: CustomerCode | null }>;
  nameplates?: ErpNameplate[];
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '');
const opt = (v: unknown, max: number) => str(v, max) || undefined;

function dateOf(v: unknown, what: Said): Date | null {
  if (v == null || v === '') return null;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) throw new BadRequestException(say`${what} must be a date`);
  if (d.getFullYear() < 2000 || d.getFullYear() > 2100) throw new BadRequestException(say`${what} is outside the calendar`);
  return d;
}

function intOf(v: unknown, what: Said, lo: number, hi: number): number {
  const n = Number(v);
  if (v == null || v === '' || !Number.isInteger(n) || n < lo || n > hi) throw new BadRequestException(say`${what} must be a whole number from ${lo} to ${hi}`);
  return n;
}

function numOf(v: unknown, what: Said, hi: number): number | undefined {
  if (v == null || v === '') return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > hi) throw new BadRequestException(say`${what} must be a number above 0, up to ${hi}`);
  return n;
}

/**
 * Order and schedule control for the planner: enter a job by hand, set the
 * priority and the dates the schedule works to, stop an order and resume it,
 * cancel one that has not reached the floor, and keep its engineering package.
 *
 * The schedule and the forecast read the same records (priority, planned
 * start, due date, active holds), so a change here moves the plan at once.
 * Every change is written to the audit trail with the values before and after.
 */
@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: MesCore,
    private readonly erp: ErpService,
    private readonly prep: PrepService,
    private readonly quality: QualityService,
  ) {}

  private may(user: Actor) {
    return {
      create: can(user, 'master:write'),
      plan: can(user, 'production:write'),
      hold: can(user, 'production:write'),
      // whoever may release work to the floor, by either road, may let a stopped order go again
      resume: can(user, 'production:release') || can(user, 'prep:approve'),
      cancel: can(user, 'production:release'),
      release: can(user, 'production:release'),
      pkg: can(user, 'engineering:write'),
      approvePkg: can(user, 'engineering:approve'),
    };
  }

  private async audit(user: Actor, action: string, entityId: string, oldValues: unknown, newValues: unknown, entityType = 'ProductionOrder') {
    await this.prisma.auditLog.create({
      data: {
        factoryId: user.factoryId, userId: user.id, action, module: 'production', entityType, entityId,
        oldValues: (oldValues ?? undefined) as Prisma.InputJsonValue | undefined, newValues: (newValues ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    }).catch(() => undefined);
  }

  // ═════════════════════════════════════════════════════════ the planning board

  private async rows(user: Actor, where: Prisma.ProductionOrderWhereInput, take = 500) {
    const factoryId = factoryOf(user);
    const may = this.may(user);
    const orders: OrderRow[] = await this.prisma.productionOrder.findMany({
      where: { factoryId, deletedAt: null, ...where }, select: ORDER_SELECT,
      orderBy: [{ priority: 'asc' }, { plannedEnd: { sort: 'asc', nulls: 'last' } }, { orderNo: 'asc' }], take,
    });
    // Drawings of the orders still to be released: what the release gate will ask for.
    const waiting = orders.filter((o) => UNRELEASED.includes(o.status));
    const docs = waiting.length
      ? await this.prisma.document.findMany({
          where: { factoryId, salesOrderLineId: { in: waiting.map((o) => o.salesOrderLineId) } },
          select: { salesOrderLineId: true, type: true, documentRevisions: { select: { status: true } } },
        })
      : [];
    const cancelled = orders.filter((o) => o.status === 'CANCELLED').map((o) => o.id);
    const cancels = cancelled.length
      ? await this.prisma.auditLog.findMany({ where: { factoryId, action: 'ORDER_CANCEL', entityId: { in: cancelled } }, orderBy: { createdAt: 'desc' }, select: { entityId: true, userId: true, createdAt: true, newValues: true } })
      : [];
    const people = cancels.length
      ? await this.prisma.user.findMany({ where: { id: { in: [...new Set(cancels.map((c) => c.userId).filter((x): x is string => !!x))] } }, select: { id: true, name: true, nameAr: true } })
      : [];

    return orders.map((o) => {
      const ops = o.panelUnits.flatMap((p) => p.panelOperations);
      const std = ops.reduce((a, x) => a + (x.stdMinutes ?? 0), 0);
      const done = ops.filter((x) => x.status === 'COMPLETED' || x.status === 'SKIPPED').reduce((a, x) => a + (x.stdMinutes ?? 0), 0);
      const rules = orderRules({ status: o.status, orderType: o.orderType, units: o.panelUnits.length, packageApprovedAt: o.packageApprovedAt, requests: o.materialRequests.length });
      const legacyHold = o.prepStatus === 'ON_HOLD' && !o.holds.length;
      const mine = docs.filter((d) => d.salesOrderLineId === o.salesOrderLineId);
      const approved = mine.filter((d) => d.documentRevisions.some((r) => r.status === 'AFC')).length;
      const missing = PRODUCTION_DOCS.filter((t) => !mine.some((d) => d.type === t));
      const bomOk = !!o.designBom && ['AFC', 'APPROVED'].includes(o.designBom.status);
      const cancel = cancels.find((c) => c.entityId === o.id);
      const by = cancel ? people.find((p) => p.id === cancel.userId) : null;
      return {
        id: o.id, orderNo: o.orderNo, jobNo: o.jobNo, itemNo: o.itemNo, status: o.status, prepStatus: o.prepStatus, priority: o.priority, quantity: o.quantity, orderType: o.orderType,
        plannedStart: o.plannedStart, plannedEnd: o.plannedEnd, fatDate: o.fatDate, releasedAt: o.releasedAt, completedAt: o.completedAt, createdAt: o.createdAt,
        tag: o.salesOrderLine.tag, description: o.salesOrderLine.description, prifNo: o.prif?.prifNo ?? null, title: o.prif?.title ?? null, fromErp: !!o.oracleJobId,
        project: { code: o.salesOrderLine.salesOrder.project.code, name: o.salesOrderLine.salesOrder.project.name, nameAr: o.salesOrderLine.salesOrder.project.nameAr },
        customer: o.salesOrderLine.salesOrder.project.customer, family: o.family, routing: o.routing,
        units: o.panelUnits.map((p) => ({ id: p.id, serialNo: p.serialNo, tag: p.tag, status: p.status })),
        unitsOnHold: o.panelUnits.filter((p) => p.status === 'ON_HOLD').length,
        progress: std ? Math.round((done / std) * 100) : 0,
        onHold: o.holds.length > 0 || legacyHold,
        holds: o.holds.map((h) => ({ id: h.id, holdNo: h.holdNo, type: h.type, reason: h.reason, since: h.createdAt, by: h.placedBy, planning: planningMayLift(h) })),
        // An order stopped from the preparation screen before holds were records carries only this note.
        holdNote: legacyHold ? o.holdReason : null,
        copper: o.copperWorkOrders,
        package: UNRELEASED.includes(o.status)
          ? { bom: o.designBom, documents: mine.length, approved, missing, supervisorApproved: !!o.packageApprovedAt, ready: bomOk && !missing.length && mine.length > 0 && approved === mine.length }
          : null,
        cancelled: cancel ? { at: cancel.createdAt, reason: String((cancel.newValues as { reason?: unknown } | null)?.reason ?? ''), by: by ? { name: by.name, nameAr: by.nameAr } : null } : null,
        can: {
          plan: rules.plan && may.plan, start: rules.start && may.plan, tag: rules.tag && may.plan, quantity: rules.quantity && may.plan,
          hold: rules.hold && may.hold, resume: may.resume ? o.holds.some(planningMayLift) || legacyHold : may.hold && o.holds.some((h) => planningMayLift(h) && h.placedById === user.id),
          cancel: rules.cancel && may.cancel, reopen: rules.reopen && may.cancel, release: rules.cancel && may.release,
          pkg: rules.pkg && may.pkg, approvePkg: rules.pkg && may.approvePkg,
        },
      };
    });
  }

  /** The planning board: every order in the sequence the plant works them, with what holds it and what may be done to it. */
  async planning(user: Actor, scope?: string) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const which = scope === 'done' || scope === 'cancelled' ? scope : 'open';
    const status: Prisma.ProductionOrderWhereInput['status'] = which === 'open' ? { in: OPEN as never } : which === 'done' ? { in: ['COMPLETED', 'CLOSED'] } : 'CANCELLED';
    const [orders, byStatus] = await Promise.all([
      this.rows(user, { status }, which === 'open' ? 500 : 300),
      this.prisma.productionOrder.groupBy({ by: ['status'], where: { factoryId, deletedAt: null }, _count: { _all: true } }),
    ]);
    const n = (list: string[]) => byStatus.filter((b) => list.includes(b.status)).reduce((a, b) => a + b._count._all, 0);
    return { scope: which, totals: { open: n(OPEN), done: n(['COMPLETED', 'CLOSED']), cancelled: n(['CANCELLED']) }, may: this.may(user), orders };
  }

  /** One order as the board shows it. */
  async one(user: Actor, id: string) {
    requirePermission(user, 'production:read');
    const [row] = await this.rows(user, { id }, 1);
    if (!row) throw new NotFoundException('Work order not found');
    return row;
  }

  /** What was done to an order, by whom and when: the entries of the audit trail that name it, newest first. */
  async history(user: Actor, id: string) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const o = await this.prisma.productionOrder.findFirst({ where: { id, factoryId, deletedAt: null }, select: { id: true, prifId: true } });
    if (!o) throw new NotFoundException('Work order not found');
    const rows = await this.prisma.auditLog.findMany({
      where: { factoryId, OR: [{ entityId: id }, ...(o.prifId ? [{ entityId: o.prifId, action: 'JOB_CREATE' }] : [])] },
      orderBy: { createdAt: 'desc' }, take: 60,
      select: { id: true, action: true, createdAt: true, oldValues: true, newValues: true, user: { select: { name: true, nameAr: true } } },
    });
    return rows.map((r) => ({ id: r.id, action: r.action, at: r.createdAt, by: r.user, before: r.oldValues, after: r.newValues }));
  }

  // ═════════════════════════════════════════════════════════ a job entered by hand

  /** What the "new job" form offers: projects, product families with what they bring, the jobs already known. */
  async form(user: Actor) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const [projects, families, known] = await Promise.all([
      this.prisma.project.findMany({ where: { factoryId, status: { in: ['ACTIVE', 'TENDER'] } }, select: { code: true, name: true, nameAr: true, customer: { select: { name: true, nameAr: true } } }, orderBy: { code: 'asc' } }),
      this.prisma.productFamily.findMany({ where: { factoryId, isActive: true }, select: { id: true, code: true, name: true, nameAr: true, standard: true, defaultRoutingId: true, defaultTestPlanId: true }, orderBy: { code: 'asc' } }),
      this.prisma.productionOrder.findMany({
        where: { factoryId, deletedAt: null, orderType: { not: 'REWORK' } },
        select: { id: true, orderNo: true, jobNo: true, itemNo: true, quantity: true, status: true, familyId: true, createdAt: true, designBom: { select: { lineCount: true, status: true } }, salesOrderLine: { select: { tag: true, salesOrder: { select: { project: { select: { code: true } } } } } } },
        orderBy: { createdAt: 'desc' }, take: 2000,
      }),
    ]);
    const routings = await this.prisma.routingTemplate.findMany({
      where: { id: { in: families.map((f) => f.defaultRoutingId).filter((x): x is string => !!x) } },
      select: { id: true, code: true, version: true, status: true, routingOperations: { select: { stdMinutes: true } } },
    });
    const plans = await this.prisma.testPlan.findMany({ where: { id: { in: families.map((f) => f.defaultTestPlanId).filter((x): x is string => !!x) } }, select: { id: true, code: true, status: true } });
    const itps = await this.prisma.itp.findMany({ where: { factoryId, familyId: { in: families.map((f) => f.id) }, status: { in: ['APPROVED', 'AFC'] } }, select: { familyId: true, code: true, version: true }, orderBy: { version: 'desc' } });

    const jobs = new Map<string, { jobNo: string; projectCode: string; items: string[]; next: string }>();
    for (const o of known) {
      if (!o.jobNo) continue;
      const j = jobs.get(o.jobNo) ?? { jobNo: o.jobNo, projectCode: o.salesOrderLine.salesOrder.project.code, items: [], next: '001' };
      if (o.itemNo) j.items.push(o.itemNo);
      const last = (parseInt(o.itemNo ?? '0', 10) || 0) + Math.max(1, o.quantity) - 1;
      if (last + 1 > parseInt(j.next, 10)) j.next = String(last + 1).padStart(3, '0');
      jobs.set(o.jobNo, j);
    }
    const numbers = [...jobs.keys()].filter((k) => /^\d{1,9}$/.test(k)).map(Number);
    const yy = String(new Date().getFullYear()).slice(2);
    return {
      may: this.may(user),
      maxQuantity: MAX_QTY,
      suggestedJobNo: numbers.length ? String(Math.max(...numbers) + 1) : `${yy}001`,
      projects,
      families: families.map((f) => {
        const r = routings.find((x) => x.id === f.defaultRoutingId);
        const tp = plans.find((x) => x.id === f.defaultTestPlanId);
        const itp = itps.find((x) => x.familyId === f.id);
        return {
          code: f.code, name: f.name, nameAr: f.nameAr, standard: f.standard,
          routing: r ? { code: r.code, version: r.version, status: r.status, steps: r.routingOperations.length, hours: Math.round(r.routingOperations.reduce((a, x) => a + (x.stdMinutes ?? 0), 0) / 6) / 10 } : null,
          testPlan: tp ? { code: tp.code, status: tp.status } : null,
          itp: itp ? { code: itp.code, version: itp.version } : null,
          // earlier orders of the family that carry a BOM: a repeat product copies its package from one of them
          sources: known.filter((o) => o.familyId === f.id && o.designBom && o.status !== 'CANCELLED').slice(0, 20)
            .map((o) => ({ id: o.id, orderNo: o.orderNo, tag: o.salesOrderLine.tag, lines: o.designBom!.lineCount, approved: ['AFC', 'APPROVED'].includes(o.designBom!.status) })),
        };
      }),
      jobs: [...jobs.values()].slice(0, 500).map((j) => ({ ...j, items: j.items.sort() })),
    };
  }

  /**
   * A job entered by hand, for a plant that does not get its jobs from the ERP
   * (or not yet). It is the same job the ERP message creates: PRIF, one work
   * order per item numbered by job and item, and the start of production
   * preparation. An item may start from the engineering package of an earlier
   * order of the same product family; a package entered this way waits for
   * Engineering to approve it for construction.
   */
  async createJob(user: Actor, body: ManualJob) {
    requirePermission(user, 'master:write');
    const factoryId = factoryOf(user);
    const jobNo = str(body?.jobNo, 20);
    if (!/^[0-9A-Za-z]{1,12}$/.test(jobNo)) throw new BadRequestException('The job number is 1 to 12 letters or digits, without spaces');
    const projectCode = str(body?.projectCode, 60);
    if (!projectCode) throw new BadRequestException('Pick the project of the job');
    const project = await this.prisma.project.findFirst({ where: { factoryId, code: projectCode }, select: { id: true, code: true, status: true } });
    if (!project) throw new NotFoundException(say`Project ${projectCode} was not found`);
    if (!['ACTIVE', 'TENDER'].includes(project.status)) throw new ConflictException(say`Project ${project.code} is ${word(project.status.toLowerCase().replace('_', ' '))}: a job cannot be added to it`);
    if (!Array.isArray(body.items) || !body.items.length) throw new BadRequestException('A job needs at least one item');
    if (body.items.length > 20) throw new BadRequestException('A job is entered with at most 20 items at a time');
    const priority = body.priority == null || (body.priority as unknown) === '' ? 3 : intOf(body.priority, word('The priority'), 1, 5);
    const requiredDate = dateOf(body.requiredDate, word('The required date'));

    const families = await this.prisma.productFamily.findMany({ where: { factoryId, isActive: true }, select: { id: true, code: true } });
    const feed: ErpWorkOrderFeed = {
      jobNo, projectCode: project.code, title: opt(body.title, 200), priority,
      requiredDate: requiredDate?.toISOString(), edcSteelParts: dateOf(body.edcSteelParts, word('The date steel parts are expected'))?.toISOString(), etaPurchased: dateOf(body.etaPurchased, word('The date purchased material is expected'))?.toISOString(),
      items: [],
    };
    const copied: Record<string, string> = {};
    for (const [n, raw] of body.items.entries()) {
      const where = say`Item ${n + 1}`;
      const digits = str(raw?.itemNo, 6);
      if (!/^\d{1,3}$/.test(digits) || Number(digits) < 1) throw new BadRequestException(say`${where}: the item number is a number from 1 to 999`);
      const itemNo = digits.padStart(3, '0');
      const tag = str(raw.tag, 60);
      if (!tag) throw new BadRequestException(say`${where}: the tag is required (the customer's name for the unit, for example SG-301)`);
      const family = families.find((f) => f.code === str(raw.familyCode, 60));
      if (!family) throw new BadRequestException(say`${where}: pick a product family`);
      const quantity = raw.quantity == null || (raw.quantity as unknown) === '' ? 1 : intOf(raw.quantity, say`${where}: the quantity`, 1, MAX_QTY);
      const start = dateOf(raw.plannedStart, say`${where}: the planned start`);
      const end = dateOf(raw.plannedEnd, say`${where}: the due date`) ?? requiredDate;
      if (start && end && end <= start) throw new BadRequestException(say`${where}: the due date must be after the planned start`);
      const rated = numOf(raw.ratedCurrentA, say`${where}: the rated current`, 20000);
      const item: ErpWorkOrderFeed['items'][number] = {
        itemNo, tag, familyCode: family.code, quantity, description: opt(raw.description, 200), ratedCurrentA: rated == null ? undefined : Math.round(rated),
        shortCircuitKa: numOf(raw.shortCircuitKa, say`${where}: the short-circuit rating`, 500), plannedStart: start?.toISOString(), plannedEnd: end?.toISOString(), routingCode: opt(raw.routingCode, 60),
      };
      if (raw.copyPackageFrom) {
        const pkg = await this.erp.packageFrom(factoryId, String(raw.copyPackageFrom), { jobNo, itemNo, tag });
        if (pkg.source.familyId !== family.id) throw new BadRequestException(say`${where}: the engineering package can only be copied from an order of the same product family`);
        if (!pkg.bom) throw new BadRequestException(say`${where}: ${pkg.source.orderNo} has no bill of materials to copy`);
        Object.assign(item, { bom: pkg.bom, documents: pkg.documents, nameplates: pkg.nameplates, itpCode: pkg.itpCode, busbar: pkg.busbar, routingCode: item.routingCode ?? pkg.routingCode });
        copied[itemNo] = pkg.source.orderNo;
      }
      feed.items.push(item);
    }
    // One work order per job and item, and one serial per unit: 12600M001, 12600M002 ... An item of several
    // units takes the item numbers that follow its own, so no other item of the job may sit on them.
    const existing = await this.prisma.productionOrder.findMany({ where: { factoryId, jobNo, orderType: { not: 'REWORK' } }, select: { orderNo: true, itemNo: true, quantity: true } });
    const spans = existing.map((o) => ({ label: o.orderNo, from: parseInt(o.itemNo ?? '0', 10) || 0, to: (parseInt(o.itemNo ?? '0', 10) || 0) + Math.max(1, o.quantity) - 1 }));
    for (const i of feed.items) {
      const from = Number(i.itemNo), to = from + (i.quantity ?? 1) - 1;
      if (to > 999) throw new BadRequestException(say`Item ${i.itemNo}: its ${i.quantity} units would pass item number 999`);
      const clash = spans.find((s) => from <= s.to && s.from <= to);
      if (clash) {
        throw new ConflictException(clash.from === from && existing.some((o) => o.orderNo === clash.label)
          ? say`Job ${jobNo} already has item ${i.itemNo} (${clash.label})`
          : say`Item ${i.itemNo} with ${i.quantity} unit(s) would take the serial numbers of ${clash.label}: give it another item number`);
      }
      spans.push({ label: `item ${i.itemNo}`, from, to });
    }
    const taken = await this.prisma.productionOrder.findFirst({ where: { factoryId, orderNo: { in: feed.items.map((i) => `WO-${jobNo}-${i.itemNo}`) } }, select: { orderNo: true } });
    if (taken) throw new ConflictException(say`${taken.orderNo} already exists`);

    let job: Awaited<ReturnType<ErpService['createJob']>>;
    try {
      job = await this.erp.createJob(user, feed, { source: 'MANUAL', packageStatus: 'IN_REVIEW' });
    } catch (e) {
      // Someone saved the same job or document number a moment before: nothing of this one was saved.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException(say`A work order or document of job ${jobNo} was saved by someone else a moment ago: open the board again and check`);
      throw e;
    }
    const { prif, prifNo, created } = job;
    await this.audit(user, 'JOB_CREATE', prif.id, null, {
      jobNo, project: project.code, priority, prifNo,
      items: feed.items.map((i) => ({ itemNo: i.itemNo, tag: i.tag, family: i.familyCode, quantity: i.quantity, plannedStart: i.plannedStart ?? null, due: i.plannedEnd ?? null, packageCopiedFrom: copied[i.itemNo] ?? null })),
      orders: created.map((o) => o.orderNo),
    }, 'Prif');
    this.core.emit('swg.job.created', {
      factoryId, title: `Job ${jobNo} entered: ${created.length} work order(s)`, link: `/orders?id=${created[0].id}`, data: { jobNo, prifNo },
      message: `${prifNo}, project ${project.code}: ${created.map((o) => o.orderNo).join(', ')}. ${Object.keys(copied).length ? 'The engineering package waits for approval for construction.' : 'The engineering package is still to be entered.'}`,
    });
    return { jobNo, prifNo, orders: created.map((o) => ({ ...o, packageCopiedFrom: copied[o.itemNo] ?? null })) };
  }

  // ═════════════════════════════════════════════════════════ priority, dates, quantity

  private async load(factoryId: string, id: string) {
    const o = await this.prisma.productionOrder.findFirst({
      where: { id, factoryId, deletedAt: null },
      include: {
        salesOrderLine: { select: { id: true, tag: true, description: true } },
        _count: { select: { panelUnits: true } },
        materialRequests: { where: { status: { not: 'CANCELLED' } }, select: { id: true, status: true } },
      },
    });
    if (!o) throw new NotFoundException('Work order not found');
    return { o, rules: orderRules({ status: o.status, orderType: o.orderType, units: o._count.panelUnits, packageApprovedAt: o.packageApprovedAt, requests: o.materialRequests.length }) };
  }

  /**
   * Change what the schedule works to: the priority (1 first), the planned
   * start, the due date; and, while nothing depends on them yet, the quantity
   * and the tag. The copper work order and the open material requests of the
   * order follow the new priority and start.
   */
  async update(user: Actor, id: string, body: { priority?: unknown; plannedStart?: unknown; plannedEnd?: unknown; quantity?: unknown; tag?: unknown; description?: unknown }) {
    requirePermission(user, 'production:write');
    const factoryId = factoryOf(user);
    const { o, rules } = await this.load(factoryId, id);
    const state = say`${o.orderNo} is ${word(o.status.toLowerCase().replace('_', ' '))}`;
    const data: Prisma.ProductionOrderUpdateInput = {};
    const line: Prisma.SalesOrderLineUpdateInput = {};
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const has = (k: string) => body != null && Object.prototype.hasOwnProperty.call(body, k) && (body as Record<string, unknown>)[k] !== undefined;

    if (has('priority')) {
      const p = intOf(body.priority, word('The priority'), 1, 5);
      if (p !== o.priority) {
        if (!rules.plan) throw new ConflictException(say`${state}: its priority can no longer be changed`);
        data.priority = p; before.priority = o.priority; after.priority = p;
      }
    }
    let start = o.plannedStart;
    let end = o.plannedEnd;
    if (has('plannedStart')) {
      const d = dateOf(body.plannedStart, word('The planned start'));
      if ((d?.getTime() ?? null) !== (o.plannedStart?.getTime() ?? null)) {
        if (!rules.start) throw new ConflictException(say`${state}: work has started, so its planned start can no longer be moved`);
        start = d; data.plannedStart = d; before.plannedStart = o.plannedStart; after.plannedStart = d;
      }
    }
    if (has('plannedEnd')) {
      const d = dateOf(body.plannedEnd, word('The due date'));
      if ((d?.getTime() ?? null) !== (o.plannedEnd?.getTime() ?? null)) {
        if (!rules.plan) throw new ConflictException(say`${state}: its due date can no longer be changed`);
        end = d; data.plannedEnd = d; before.plannedEnd = o.plannedEnd; after.plannedEnd = d;
      }
    }
    if (('plannedStart' in after || 'plannedEnd' in after) && start && end && end <= start) throw new BadRequestException('The due date must be after the planned start');
    if (has('quantity')) {
      const q = intOf(body.quantity, word('The quantity'), 1, MAX_QTY);
      if (q !== o.quantity) {
        if (!rules.quantity) {
          throw new ConflictException(o._count.panelUnits || !UNRELEASED.includes(o.status)
            ? say`${state}: the quantity can no longer be changed`
            : say`Material was already requested for ${o.quantity} unit(s) of ${o.orderNo}. To change the quantity, cancel the order and enter it again`);
        }
        if (o.jobNo && o.itemNo) {
          const from = parseInt(o.itemNo, 10) || 0;
          const others = await this.prisma.productionOrder.findMany({ where: { factoryId, jobNo: o.jobNo, orderType: { not: 'REWORK' }, id: { not: o.id } }, select: { orderNo: true, itemNo: true, quantity: true } });
          const clash = others.find((x) => { const f = parseInt(x.itemNo ?? '0', 10) || 0; return from <= f + Math.max(1, x.quantity) - 1 && f <= from + q - 1; });
          if (clash) throw new ConflictException(say`${q} units of item ${o.itemNo} would take the serial numbers of ${clash.orderNo}`);
        }
        data.quantity = q; line.quantity = q; before.quantity = o.quantity; after.quantity = q;
      }
    }
    if (has('tag')) {
      const tag = str(body.tag, 60);
      if (!tag) throw new BadRequestException('The tag cannot be empty');
      if (tag !== o.salesOrderLine.tag) {
        if (!rules.tag) throw new ConflictException(say`${state}: its units already carry the tag`);
        line.tag = tag; before.tag = o.salesOrderLine.tag; after.tag = tag;
      }
    }
    if (has('description')) {
      const text = str(body.description, 200) || null;
      if (text !== (o.salesOrderLine.description ?? null)) { line.description = text; before.description = o.salesOrderLine.description; after.description = text; }
    }
    const changed = Object.keys(after);
    if (!changed.length) return { changed, order: await this.one(user, id) };

    await this.prisma.$transaction(async (tx) => {
      if (Object.keys(data).length) await tx.productionOrder.update({ where: { id }, data });
      if (Object.keys(line).length) await tx.salesOrderLine.update({ where: { id: o.salesOrderLine.id }, data: line });
      // What was raised for the order follows its plan: copper nobody has started, material still to be confirmed.
      if ('priority' in after) await tx.copperWorkOrder.updateMany({ where: { productionOrderId: id, status: { notIn: ['PACKED', 'TRANSFERRED', 'CLOSED'] } }, data: { priority: after.priority as number } });
      if ('plannedStart' in after && start) {
        await tx.copperWorkOrder.updateMany({ where: { productionOrderId: id, status: { in: COPPER_NOT_STARTED as never } }, data: { plannedStart: new Date(+start - 7 * DAY), dueDate: new Date(+start - DAY) } });
        await tx.materialRequest.updateMany({ where: { productionOrderId: id, status: { in: ['ISSUED', 'IN_REVIEW'] } }, data: { neededBy: start } });
      }
    });
    await this.audit(user, 'ORDER_PLAN_UPDATE', id, before, after);
    if (['priority', 'plannedStart', 'plannedEnd'].some((k) => k in after)) {
      const day = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : 'none');
      const parts = [
        'priority' in after ? `priority ${before.priority} to ${after.priority}` : '',
        'plannedStart' in after ? `planned start ${day(before.plannedStart)} to ${day(after.plannedStart)}` : '',
        'plannedEnd' in after ? `due ${day(before.plannedEnd)} to ${day(after.plannedEnd)}` : '',
      ].filter(Boolean);
      this.core.emit('swg.order.replanned', { factoryId, title: `${o.orderNo} replanned`, message: parts.join('; '), link: `/orders?id=${id}`, data: { orderId: id, changed } });
    }
    return { changed, order: await this.one(user, id) };
  }

  // ═════════════════════════════════════════════════════════ hold, resume

  /** Stop an order: it cannot be released, and none of its units can start a step, until it is resumed. */
  async hold(user: Actor, id: string, body: { reason?: string; type?: HoldType }) {
    requirePermission(user, 'production:write');
    const { o, rules } = await this.load(factoryOf(user), id);
    if (!rules.hold) {
      throw new ConflictException(o.orderType === 'REWORK'
        ? say`${o.orderNo} is a rework order: it is stopped from the quality screen, with its NCR`
        : say`${o.orderNo} is ${word(o.status.toLowerCase().replace('_', ' '))} and cannot be put on hold`);
    }
    const hold = await this.quality.holdOrder(user, id, body?.type, body?.reason);
    await this.audit(user, 'ORDER_HOLD', id, null, { holdNo: hold.holdNo, type: hold.type, reason: hold.reason });
    return { ok: true, holdNo: hold.holdNo, order: await this.one(user, id) };
  }

  /**
   * Resume an order: planning's holds are lifted; a quality or safety hold
   * stays with quality. A role that may release work (or approve an order for
   * production) lifts every planning hold; a planner without that right lifts
   * the holds they placed themselves.
   */
  async resume(user: Actor, id: string, body: { note?: string }) {
    const all = this.may(user).resume;
    if (!all) requirePermission(user, can(user, 'production:write') ? 'production:write' : 'production:release');
    const res = await this.quality.resumeOrder(user, id, body?.note, all ? {} : { placedBy: user.id });
    if (res.legacy) await this.prep.restoreStage(id);
    await this.audit(user, 'ORDER_RESUME', id, { holds: res.released }, { note: typeof body?.note === 'string' ? body.note.trim().slice(0, 500) : null, remaining: res.remaining.map((h) => h.holdNo) });
    return { ...res, order: await this.one(user, id) };
  }

  // ═════════════════════════════════════════════════════════ cancel, reopen

  /**
   * Cancel an order that has not reached the floor. Its open material requests
   * are cancelled, its shortages closed, its holds lifted, and copper work
   * nobody has started is closed. Copper already in work is left to the copper
   * shop and named in the answer. The order keeps its number and its history,
   * and can be reopened. An order with units on the floor is stopped with a
   * hold instead: what happens to its units is a quality decision.
   */
  async cancel(user: Actor, id: string, body: { reason?: string }) {
    requirePermission(user, 'production:release');
    const factoryId = factoryOf(user);
    const reason = str(body?.reason, 500);
    if (!reason) throw new BadRequestException('Say why the order is cancelled');
    const { o, rules } = await this.load(factoryId, id);
    if (o.status === 'CANCELLED') throw new ConflictException(say`${o.orderNo} is already cancelled`);
    if (o.orderType === 'REWORK') throw new ConflictException(say`${o.orderNo} is a rework order: it closes with its NCR`);
    if (!rules.cancel) {
      throw new ConflictException(OPEN.includes(o.status)
        ? say`${o.orderNo} is on the floor with ${o._count.panelUnits} unit(s), so it cannot be cancelled. Put it on hold: what happens to its units is decided with quality`
        : say`${o.orderNo} is ${word(o.status.toLowerCase())} and cannot be cancelled`);
    }
    const copper = await this.prisma.copperWorkOrder.findMany({ where: { productionOrderId: id }, select: { id: true, cwoNo: true, status: true } });
    const idle = copper.filter((c) => COPPER_NOT_STARTED.includes(c.status));
    const running = copper.filter((c) => !COPPER_NOT_STARTED.includes(c.status) && c.status !== 'CLOSED');
    const now = new Date();
    const note = `Order cancelled: ${reason}`.slice(0, 500);
    const counts = await this.prisma.$transaction(async (tx) => {
      // Checked again where it is written: an order released a moment ago is not cancelled.
      const marked = await tx.productionOrder.updateMany({ where: { id, status: { in: UNRELEASED as never }, panelUnits: { none: {} } }, data: { status: 'CANCELLED', holdReason: null } });
      if (!marked.count) throw new ConflictException(say`${o.orderNo} changed while it was being cancelled: look at it again`);
      const scope = { OR: [{ productionOrderId: id }, ...(idle.length ? [{ copperWorkOrderId: { in: idle.map((c) => c.id) } }] : [])] };
      const requests = await tx.materialRequest.findMany({ where: { ...scope, status: { not: 'CANCELLED' } }, select: { id: true } });
      await tx.materialRequestLine.updateMany({ where: { requestId: { in: requests.map((r) => r.id) } }, data: { reservedQty: '0' } });
      await tx.materialRequest.updateMany({ where: { id: { in: requests.map((r) => r.id) } }, data: { status: 'CANCELLED', note } });
      const shortages = await tx.shortageItem.updateMany({ where: { ...scope, status: { not: 'RESOLVED' } }, data: { status: 'RESOLVED', resolvedAt: now, note } });
      const holds = await tx.hold.updateMany({ where: { productionOrderId: id, panelId: null, ...ACTIVE_HOLD }, data: { status: 'RELEASED', releasedById: user.id, releasedAt: now, releaseNote: note } });
      await tx.copperWorkOrder.updateMany({ where: { id: { in: idle.map((c) => c.id) } }, data: { status: 'CLOSED' } });
      // The PRIF closes with its last work order.
      if (o.prifId && !(await tx.productionOrder.count({ where: { prifId: o.prifId, status: { not: 'CANCELLED' } } }))) await tx.prif.update({ where: { id: o.prifId }, data: { status: 'CLOSED' } });
      return { requests: requests.length, shortages: shortages.count, holds: holds.count };
    });
    await this.audit(user, 'ORDER_CANCEL', id, { status: o.status, prepStatus: o.prepStatus }, { reason, ...counts, copperClosed: idle.map((c) => c.cwoNo), copperInWork: running.map((c) => c.cwoNo) });
    // An order that came from the ERP: the ERP hears that the MES will not build it.
    if (o.oracleJobId) await this.core.outbox(factoryId, 'WORK_ORDER_CANCEL', 'ProductionOrder', id, { workOrderNumber: o.orderNo, oracleJobId: o.oracleJobId, status: 'CANCELLED', reason });
    this.core.emit('swg.order.cancelled', {
      factoryId, title: `${o.orderNo} cancelled`, link: `/orders?id=${id}`, data: { orderId: id },
      message: [reason, counts.requests ? `${counts.requests} material request(s) cancelled` : '', running.length ? `Copper already in work: ${running.map((c) => c.cwoNo).join(', ')}` : ''].filter(Boolean).join('. '),
      roles: [...(counts.requests ? ['STOREKEEPER', 'WAREHOUSE_COORDINATOR', 'MATERIAL_PLANNER'] : []), ...(copper.length ? ['PRODUCTION_SUPERVISOR'] : [])],
    });
    return { ok: true, ...counts, copperClosed: idle.map((c) => c.cwoNo), copperInWork: running.map((c) => c.cwoNo), order: await this.one(user, id) };
  }

  /**
   * Bring a cancelled order back. It starts preparation again: the package is
   * checked afresh and reviewed by the supervisor, and material is requested
   * again (the cancelled requests stay cancelled). Copper work that was closed
   * with the order, before anybody started it, is open again.
   */
  async reopen(user: Actor, id: string, body: { note?: string }) {
    requirePermission(user, 'production:release');
    const factoryId = factoryOf(user);
    const { o, rules } = await this.load(factoryId, id);
    if (!rules.reopen) throw new ConflictException(say`${o.orderNo} is not cancelled`);
    const copper = await this.prisma.copperWorkOrder.findMany({ where: { productionOrderId: id, status: 'CLOSED', startedAt: null, receivedById: null, transferredAt: null }, select: { id: true, cwoNo: true } });
    await this.prisma.$transaction(async (tx) => {
      if (!(await tx.productionOrder.count({ where: { id, status: 'CANCELLED' } }))) throw new ConflictException(say`${o.orderNo} is not cancelled`);
      await tx.productionPackageItem.deleteMany({ where: { productionOrderId: id } });
      await tx.productionOrder.update({
        where: { id },
        data: {
          status: 'PLANNED', prepStatus: 'PENDING_PREPARATION', packageApprovedAt: null, packageApprovedById: null, materialReadyAt: null,
          readinessOverride: false, readinessOverrideById: null, readinessNote: null, holdReason: null, releaseChecks: Prisma.DbNull,
        },
      });
      await tx.copperWorkOrder.updateMany({ where: { id: { in: copper.map((c) => c.id) } }, data: { status: 'RECEIVED', drawingCheckedAt: null, drawingCheckedById: null } });
      if (o.prifId) await tx.prif.updateMany({ where: { id: o.prifId, status: 'CLOSED' }, data: { status: 'RELEASED' } });
    });
    const pkg = await this.prep.intake(user, id, { trusted: true });
    const note = str(body?.note, 500) || null;
    // The ERP heard that the order was cancelled: it hears that it is back.
    if (o.oracleJobId) await this.core.outbox(factoryId, 'ORDER_STATUS', 'ProductionOrder', id, { workOrderNumber: o.orderNo, oracleJobId: o.oracleJobId, jobNo: o.jobNo, status: 'REOPENED', note, at: new Date().toISOString() });
    await this.audit(user, 'ORDER_REOPEN', id, { status: 'CANCELLED' }, { status: 'PLANNED', note, copperReopened: copper.map((c) => c.cwoNo) });
    this.core.emit('swg.job.created', { factoryId, title: `${o.orderNo} reopened`, message: note ?? 'The cancelled order is back in preparation', link: `/orders?id=${id}`, data: { orderId: id } });
    return { ok: true, packageProblems: pkg.problems, copperReopened: copper.map((c) => c.cwoNo), order: await this.one(user, id) };
  }

  // ═════════════════════════════════════════════════════════ the engineering package

  private async pkgOrder(factoryId: string, id: string) {
    const o = await this.prisma.productionOrder.findFirst({
      where: { id, factoryId, deletedAt: null },
      include: {
        family: { select: { id: true, code: true, name: true, nameAr: true } }, routing: { select: { code: true, version: true, status: true } },
        itp: { select: { code: true, version: true, status: true } }, testPlan: { select: { code: true, version: true, status: true } },
        salesOrderLine: { select: { id: true, tag: true, salesOrder: { select: { projectId: true } } } },
        designBom: { include: { designBomLines: { include: { item: { select: { itemNo: true, description: true, descriptionAr: true } } }, orderBy: { lineNo: 'asc' } }, wireListLines: { orderBy: { wireNo: 'asc' } } } },
        nameplateLines: { where: { panelId: null }, orderBy: { createdAt: 'asc' } },
        productionPackageItems: { select: { type: true, title: true, status: true, isMandatory: true, revision: true, comment: true }, orderBy: { createdAt: 'asc' } },
        _count: { select: { panelUnits: true } },
        materialRequests: { where: { status: { not: 'CANCELLED' } }, select: { id: true } },
      },
    });
    if (!o) throw new NotFoundException('Work order not found');
    const rules = orderRules({ status: o.status, orderType: o.orderType, units: o._count.panelUnits, packageApprovedAt: o.packageApprovedAt, requests: o.materialRequests.length });
    // An approved engineering change opens the package of a released or approved order again, for the new revision only.
    const ecn = !rules.pkg && o.orderType !== 'REWORK' && !['CANCELLED', 'CLOSED'].includes(o.status)
      ? await this.prisma.ecn.findFirst({ where: { factoryId, salesOrderLineId: o.salesOrderLineId, status: 'APPROVED' }, orderBy: { approvedAt: 'desc' }, select: { id: true, ecnNo: true, title: true } })
      : null;
    return { o, rules, ecn };
  }

  /** The engineering package of an order as Engineering keeps it: BOM, wire marker table, documents with their revision, name plates. */
  async packageOf(user: Actor, id: string) {
    requirePermission(user, 'engineering:read');
    const factoryId = factoryOf(user);
    const { o, rules, ecn } = await this.pkgOrder(factoryId, id);
    const may = this.may(user);
    const docs = await this.prisma.document.findMany({
      where: { factoryId, salesOrderLineId: o.salesOrderLineId }, orderBy: { docNo: 'asc' },
      include: { documentRevisions: { orderBy: { createdAt: 'desc' }, select: { id: true, revision: true, status: true, customerCode: true, changeSummary: true, createdAt: true, attachment: { select: { id: true, originalName: true, mimeType: true, size: true } } } } },
    });
    const sources = await this.prisma.productionOrder.findMany({
      where: { factoryId, deletedAt: null, familyId: o.familyId, id: { not: o.id }, designBomId: { not: null }, status: { not: 'CANCELLED' }, orderType: { not: 'REWORK' } },
      select: { id: true, orderNo: true, salesOrderLine: { select: { tag: true } }, designBom: { select: { lineCount: true, status: true } } }, orderBy: { createdAt: 'desc' }, take: 20,
    });
    const locked = !rules.pkg && !ecn
      ? (o.status === 'CANCELLED' ? 'cancelled' : !UNRELEASED.includes(o.status) || o._count.panelUnits ? 'released' : 'approved')
      : null;
    return {
      order: { id: o.id, orderNo: o.orderNo, jobNo: o.jobNo, itemNo: o.itemNo, tag: o.salesOrderLine.tag, status: o.status, prepStatus: o.prepStatus, family: o.family, quantity: o.quantity, packageApprovedAt: o.packageApprovedAt },
      /** why the package can no longer be changed here: released, approved by the supervisor, or cancelled */
      locked, canEdit: !locked && may.pkg, canApprove: !locked && may.approvePkg,
      /** the approved engineering change the package is being changed under, when the order is past its own package stage */
      ecn,
      /** a locked package is changed through an engineering change: whether the caller may raise one */
      canRaiseEcn: !!locked && locked !== 'cancelled' && may.pkg,
      routing: o.routing, itp: o.itp, testPlan: o.testPlan,
      bom: o.designBom
        ? {
            revision: o.designBom.revision, status: o.designBom.status, releasedAt: o.designBom.releasedAt,
            lines: o.designBom.designBomLines.map((l) => ({ lineNo: l.lineNo, itemNo: l.item.itemNo, description: l.item.description, descriptionAr: l.item.descriptionAr, quantity: Number(l.quantity), position: l.position, section: l.section, operationCode: l.operationCode, mustScan: l.mustScan, torqueNm: l.torqueNm, notes: l.notes })),
            wires: o.designBom.wireListLines.map((w) => ({ wireNo: w.wireNo, fromTerminal: w.fromTerminal, toTerminal: w.toTerminal, crossSectionMm2: w.crossSectionMm2, color: w.color, markerText: w.markerText, ferrule: w.ferrule, lengthMm: w.lengthMm })),
          }
        : null,
      documents: docs.map((d) => {
        const latest = d.documentRevisions[0];
        const afc = d.documentRevisions.find((r) => r.status === 'AFC');
        return { docNo: d.docNo, title: d.title, titleAr: d.titleAr, type: d.type, revision: latest?.revision ?? '', status: latest?.status ?? 'DRAFT', customerCode: latest?.customerCode ?? null, approvedRevision: afc?.revision ?? null, revisions: d.documentRevisions.length,
          /** the drawing file of the latest revision, which the steps of the unit open */
          revisionId: latest?.id ?? null, file: latest?.attachment ?? null };
      }),
      missingTypes: PRODUCTION_DOCS.filter((t) => !docs.some((d) => d.type === t)),
      nameplates: o.nameplateLines.map((p) => ({ position: p.position, designation: p.designation, textEn: p.textEn, textAr: p.textAr, quantity: p.quantity })),
      checklist: o.productionPackageItems,
      sources: sources.map((s) => ({ id: s.id, orderNo: s.orderNo, tag: s.salesOrderLine.tag, lines: s.designBom?.lineCount ?? 0, approved: ['AFC', 'APPROVED'].includes(s.designBom?.status ?? '') })),
    };
  }

  /** The package of an earlier order of the same family, renumbered for this one: what the editor is filled with before it is saved. */
  async packageCopy(user: Actor, id: string, from?: string) {
    requirePermission(user, 'engineering:read');
    const factoryId = factoryOf(user);
    const { o } = await this.pkgOrder(factoryId, id);
    if (!from) throw new BadRequestException('Pick the order to copy from');
    const pkg = await this.erp.packageFrom(factoryId, from, { jobNo: o.jobNo ?? o.orderNo, itemNo: o.itemNo ?? '001', tag: o.salesOrderLine.tag });
    if (pkg.source.familyId !== o.familyId) throw new BadRequestException('The engineering package can only be copied from an order of the same product family');
    return { from: pkg.source.orderNo, bom: pkg.bom ?? null, documents: pkg.documents, nameplates: pkg.nameplates };
  }

  /**
   * Save the engineering package of an order that is still in preparation.
   * Each part that is given replaces that part: the BOM with its wire marker
   * table, the document register, the name plate schedule. What is saved waits
   * in review until Engineering approves it for construction; a BOM or a
   * document revision that is already approved is not overwritten, it gets a
   * new revision.
   */
  async savePackage(user: Actor, id: string, body: PackageInput) {
    requirePermission(user, 'engineering:write');
    const factoryId = factoryOf(user);
    const { o, rules, ecn } = await this.pkgOrder(factoryId, id);
    if (!rules.pkg && !ecn) {
      throw new ConflictException(o.status === 'CANCELLED' || o.orderType === 'REWORK'
        ? say`${o.orderNo} is ${word(o.status.toLowerCase().replace('_', ' '))}: its engineering package can no longer be changed here`
        : o.packageApprovedAt && UNRELEASED.includes(o.status) && !o._count.panelUnits
          ? say`The Production Supervisor has approved the production package of ${o.orderNo} and material is requested against it. A change now is an engineering change: raise an ECN, and the package opens for the new revision once the ECN is approved`
          : say`${o.orderNo} is released to the floor: its package is changed through an engineering change. Raise an ECN, and the package opens for the new revision once the ECN is approved`);
    }
    if (!body || (body.bom === undefined && body.documents === undefined && body.nameplates === undefined)) throw new BadRequestException('Nothing to save');
    const now = new Date();
    const summary: Record<string, unknown> = {};

    // ── checks first: nothing is written when any part is refused
    let bom: { revision: string; lines: Array<ErpBom['lines'][number] & { itemId: string }>; wires: NonNullable<ErpBom['wires']> } | null | undefined;
    if (body.bom === null) {
      if (o.designBom && ['AFC', 'APPROVED'].includes(o.designBom.status)) throw new ConflictException(say`BOM revision ${o.designBom.revision} is approved for construction and cannot be removed`);
      bom = null;
    } else if (body.bom !== undefined) {
      const revision = str(body.bom.revision, 10);
      if (!revision) throw new BadRequestException('Give the BOM a revision (for example 0 or A)');
      const lines = Array.isArray(body.bom.lines) ? body.bom.lines : [];
      if (!lines.length) throw new BadRequestException('The BOM has no lines');
      if (lines.length > 3000) throw new BadRequestException('A BOM holds at most 3,000 lines');
      const nos = [...new Set(lines.map((l) => str(l?.itemNo, 60)))];
      const known = await this.prisma.item.findMany({ where: { factoryId, itemNo: { in: nos } }, select: { id: true, itemNo: true } });
      const idOf = new Map(known.map((k) => [k.itemNo, k.id]));
      const unknown = nos.filter((n) => !idOf.has(n));
      if (unknown.length) throw new BadRequestException(refusal(say`${unknown.length} item number(s) of the BOM are not in the item master`, unknown.slice(0, 40).map((n) => (n ? say`Unknown item ${n}` : 'A line has no item number'))));
      const wires = Array.isArray(body.bom.wires) ? body.bom.wires : [];
      if (wires.length > 6000) throw new BadRequestException('A wire marker table holds at most 6,000 wires');
      bom = {
        revision,
        lines: lines.map((l, n) => {
          const quantity = Number(l.quantity);
          if (!Number.isFinite(quantity) || quantity <= 0) throw new BadRequestException(say`BOM line ${n + 1} (${l.itemNo}): the quantity must be above 0`);
          const op = l.operationCode == null || (l.operationCode as unknown) === '' ? undefined : intOf(l.operationCode, say`BOM line ${n + 1}: the routing step`, 1, 9999);
          return { itemNo: str(l.itemNo, 60), itemId: idOf.get(str(l.itemNo, 60))!, quantity, position: opt(l.position, 40), section: opt(l.section, 40), operationCode: op, mustScan: !!l.mustScan, torqueNm: numOf(l.torqueNm, say`BOM line ${n + 1}: the torque`, 5000), notes: opt(l.notes, 200) };
        }),
        wires: wires.map((w, n) => {
          const wireNo = str(w?.wireNo, 40), from = str(w?.fromTerminal, 60), to = str(w?.toTerminal, 60);
          if (!wireNo || !from || !to) throw new BadRequestException(say`Wire ${n + 1}: the wire number and both terminals are required`);
          return { wireNo, fromTerminal: from, toTerminal: to, crossSectionMm2: numOf(w.crossSectionMm2, say`Wire ${wireNo}: the cross-section`, 1000), color: opt(w.color, 30), markerText: opt(w.markerText, 60), ferrule: opt(w.ferrule, 30), lengthMm: w.lengthMm == null || (w.lengthMm as unknown) === '' ? undefined : intOf(w.lengthMm, say`Wire ${wireNo}: the length`, 1, 1000000) };
        }),
      };
      if (new Set(bom.wires.map((w) => w.wireNo)).size !== bom.wires.length) throw new BadRequestException('A wire number appears twice in the wire marker table');
      if (o.designBom && ['AFC', 'APPROVED'].includes(o.designBom.status) && o.designBom.revision === revision) {
        throw new ConflictException(say`BOM revision ${revision} is approved for construction. Give the changed BOM a new revision`);
      }
      if (o.designBom && !ecn) {
        const kitted = await this.prisma.kitLine.count({ where: { designBomLine: { designBomId: o.designBom.id } } });
        if (kitted) throw new ConflictException('Material is already kitted against this BOM');
      }
    }

    const current = await this.prisma.document.findMany({
      where: { factoryId, salesOrderLineId: o.salesOrderLineId },
      include: { documentRevisions: { orderBy: { createdAt: 'desc' }, include: { _count: { select: { documentApprovals: true, transmittalItems: true, panelOperations: true, documentViewLogs: true } } } } },
    });
    let documents: Array<{ docNo: string; title: string; titleAr?: string; type: DocType; revision: string; customerCode: CustomerCode | null }> | undefined;
    let removed: typeof current = [];
    if (body.documents !== undefined) {
      if (!Array.isArray(body.documents)) throw new BadRequestException('The documents are a list');
      if (body.documents.length > 80) throw new BadRequestException('An order holds at most 80 documents');
      documents = body.documents.map((d, n) => {
        const docNo = str(d?.docNo, 80), title = str(d?.title, 200), revision = str(d?.revision, 10);
        if (!docNo) throw new BadRequestException(say`Document ${n + 1}: the document number is required`);
        if (!title) throw new BadRequestException(say`${docNo}: the title is required`);
        if (!revision) throw new BadRequestException(say`${docNo}: the revision is required (for example A)`);
        if (!DOC_TYPES.includes(d.type)) throw new BadRequestException(say`${docNo}: pick the kind of document`);
        if (d.customerCode != null && (d.customerCode as string) !== '' && !CUSTOMER_CODES.includes(d.customerCode)) throw new BadRequestException(say`${docNo}: the customer code is 1 to 4`);
        return { docNo, title, titleAr: opt(d.titleAr, 200), type: d.type, revision, customerCode: d.customerCode && CUSTOMER_CODES.includes(d.customerCode) ? d.customerCode : null };
      });
      if (new Set(documents.map((d) => d.docNo.toLowerCase())).size !== documents.length) throw new BadRequestException('A document number appears twice');
      const elsewhere = await this.prisma.document.findMany({ where: { factoryId, docNo: { in: documents.map((d) => d.docNo) }, NOT: { salesOrderLineId: o.salesOrderLineId } }, select: { docNo: true } });
      if (elsewhere.length) throw new ConflictException(refusal('A document number is already used outside this order', elsewhere.map((d) => say`${d.docNo} belongs to another order or to the plant's general documents`)));
      removed = current.filter((c) => !documents!.some((d) => d.docNo === c.docNo));
      const kept = removed.filter((c) => c.documentRevisions.some((r) => r.status === 'AFC' || r.status === 'SUPERSEDED' || r._count.documentApprovals + r._count.transmittalItems + r._count.panelOperations + r._count.documentViewLogs > 0));
      if (kept.length) throw new ConflictException(refusal('A document that was approved or used stays in the register', kept.map((d) => say`${d.docNo}: keep it in the list (give it a new revision if it changed)`)));
    }

    let plates: Array<{ position: NameplatePosition; designation: string; textEn: string; textAr?: string; quantity: number }> | undefined;
    if (body.nameplates !== undefined) {
      if (!Array.isArray(body.nameplates)) throw new BadRequestException('The name plates are a list');
      if (body.nameplates.length > 600) throw new BadRequestException('A name plate schedule holds at most 600 plates');
      plates = body.nameplates.map((p, n) => {
        const designation = str(p?.designation, 60), textEn = str(p?.textEn, 200);
        if (!designation || !textEn) throw new BadRequestException(say`Name plate ${n + 1}: the designation and the English text are required`);
        const position = (p.position ?? 'PANEL') as NameplatePosition;
        if (!PLATE_POSITIONS.includes(position)) throw new BadRequestException(say`Name plate ${designation}: the position is one of ${PLATE_POSITIONS.join(', ')}`);
        return { position, designation, textEn, textAr: opt(p.textAr, 200), quantity: p.quantity == null || (p.quantity as unknown) === '' ? 1 : intOf(p.quantity, say`Name plate ${designation}: the quantity`, 1, 999) };
      });
    }

    // ── then the records
    try {
      await this.prisma.$transaction(async (tx) => {
        if (bom === null && o.designBom) {
          await tx.productionOrder.update({ where: { id }, data: { designBomId: null } });
          await tx.designBom.delete({ where: { id: o.designBom.id } });
          summary.bom = null;
        } else if (bom) {
          const content = {
            lineCount: bom.lines.length,
            designBomLines: { create: bom.lines.map((l, n) => ({ lineNo: n + 1, position: l.position, itemId: l.itemId, quantity: String(l.quantity), section: l.section, operationCode: l.operationCode, mustScan: !!l.mustScan, torqueNm: l.torqueNm, notes: l.notes })) },
            wireListLines: { create: bom.wires.map((w) => ({ wireNo: w.wireNo, fromTerminal: w.fromTerminal, toTerminal: w.toTerminal, crossSectionMm2: w.crossSectionMm2, color: w.color, markerText: w.markerText ?? w.wireNo, ferrule: w.ferrule, lengthMm: w.lengthMm })) },
          };
          const approved = !!o.designBom && ['AFC', 'APPROVED'].includes(o.designBom.status);
          if (o.designBom && !approved) {
            // still in work: the same record takes the new content
            await tx.designBomLine.deleteMany({ where: { designBomId: o.designBom.id } });
            await tx.wireListLine.deleteMany({ where: { designBomId: o.designBom.id } });
            await tx.designBom.update({ where: { id: o.designBom.id }, data: { revision: bom.revision, status: 'IN_REVIEW', releasedAt: null, releasedById: null, ...content } });
          } else {
            // none yet, or an approved revision that stays as it was: a new revision beside it
            if (o.designBom) await tx.designBom.update({ where: { id: o.designBom.id }, data: { status: 'SUPERSEDED' } });
            const created = await tx.designBom.create({ data: { factoryId, salesOrderLineId: o.salesOrderLineId, revision: bom.revision, status: 'IN_REVIEW', ...content } });
            await tx.productionOrder.update({ where: { id }, data: { designBomId: created.id } });
          }
          summary.bom = { revision: bom.revision, lines: bom.lines.length, wires: bom.wires.length };
        }
        if (documents) {
          for (const d of removed) await tx.document.delete({ where: { id: d.id } });
          for (const d of documents) {
            const had = current.find((c) => c.docNo === d.docNo);
            const doc = had
              ? await tx.document.update({ where: { id: had.id }, data: { title: d.title, titleAr: d.titleAr ?? null, type: d.type } })
              : await tx.document.create({ data: { factoryId, docNo: d.docNo, title: d.title, titleAr: d.titleAr, type: d.type, projectId: o.salesOrderLine.salesOrder.projectId, salesOrderLineId: o.salesOrderLineId, familyId: o.familyId, isControlled: true, ownerId: user.id } });
            const rev = had?.documentRevisions.find((r) => r.revision === d.revision);
            if (!rev) {
              await tx.documentRevision.create({ data: { documentId: doc.id, revision: d.revision, status: 'IN_REVIEW', customerCode: d.customerCode, ecnId: ecn?.id, changeSummary: ecn ? `${ecn.ecnNo}: ${ecn.title}`.slice(0, 500) : had ? 'New revision entered on the planning board' : 'Entered on the planning board', issuedAt: now } });
            } else if (rev.status !== 'SUPERSEDED' && rev.customerCode !== d.customerCode) {
              // the customer's review code often arrives after the revision was issued
              await tx.documentRevision.update({ where: { id: rev.id }, data: { customerCode: d.customerCode } });
            }
          }
          summary.documents = documents.length;
          summary.documentsRemoved = removed.map((d) => d.docNo);
        }
        if (plates) {
          await tx.nameplateLine.deleteMany({ where: { productionOrderId: id, panelId: null } });
          if (plates.length) await tx.nameplateLine.createMany({ data: plates.map((p) => ({ factoryId, productionOrderId: id, ...p })) });
          summary.nameplates = plates.length;
        }
      }, { timeout: 60_000 });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('This revision already exists for the order: give the changed BOM or document a new revision');
      throw e;
    }
    const checked = ['PENDING_PREPARATION', 'PACKAGE_REVIEW'].includes(o.prepStatus) ? await this.prep.intake(user, id, { trusted: true }) : { problems: [] as string[] };
    await this.audit(user, 'ORDER_PACKAGE_SAVE', id, null, ecn ? { ...summary, ecn: ecn.ecnNo } : summary);
    return { ok: true, saved: summary, packageProblems: checked.problems, package: await this.packageOf(user, id) };
  }

  /**
   * Engineering approves the package for construction, signed with the PIN:
   * the BOM and the latest revision of every document of the order become
   * AFC, and an earlier approved revision is superseded. The production
   * package checklist is rebuilt for the supervisor's review.
   */
  async approvePackage(user: Actor, id: string, body: { pin?: string }) {
    requirePermission(user, 'engineering:approve');
    const factoryId = factoryOf(user);
    const { o, rules, ecn } = await this.pkgOrder(factoryId, id);
    if (!rules.pkg && !ecn) throw new ConflictException(say`${o.orderNo}: the engineering package can no longer be changed here`);
    const docs = await this.prisma.document.findMany({ where: { factoryId, salesOrderLineId: o.salesOrderLineId }, include: { documentRevisions: { orderBy: { createdAt: 'desc' } } } });
    const pending = docs.map((d) => ({ doc: d, rev: d.documentRevisions[0] })).filter((x) => x.rev && ['DRAFT', 'IN_REVIEW', 'APPROVED'].includes(x.rev.status));
    const bomPending = !!o.designBom && ['DRAFT', 'IN_REVIEW'].includes(o.designBom.status);
    if (!pending.length && !bomPending) throw new ConflictException(o.designBom || docs.length ? 'Everything in the package is already approved for construction' : 'There is no engineering package to approve yet');
    if (bomPending && !o.designBom!.designBomLines.length) throw new ConflictException('The BOM has no lines');
    const record = { order: o.orderNo, bom: bomPending ? { revision: o.designBom!.revision, lines: o.designBom!.designBomLines.length } : null, documents: pending.map((x) => [x.doc.docNo, x.rev.revision]), ecn: ecn?.ecnNo ?? null };
    await this.core.sign(user, body?.pin, 'APPROVED', 'EngineeringPackage', id, record);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      if (bomPending) await tx.designBom.update({ where: { id: o.designBom!.id }, data: { status: 'AFC', releasedAt: now, releasedById: user.id } });
      for (const x of pending) {
        await tx.documentRevision.updateMany({ where: { documentId: x.doc.id, status: 'AFC', id: { not: x.rev.id } }, data: { status: 'SUPERSEDED', supersededAt: now } });
        await tx.documentRevision.update({ where: { id: x.rev.id }, data: { status: 'AFC', afcAt: now, issuedAt: x.rev.issuedAt ?? now } });
      }
    });
    const checked = ['PENDING_PREPARATION', 'PACKAGE_REVIEW'].includes(o.prepStatus) ? await this.prep.intake(user, id, { trusted: true }) : { problems: [] as string[] };
    await this.audit(user, 'ORDER_PACKAGE_APPROVE', id, null, record);
    return { ok: true, approved: { bom: bomPending, documents: pending.length }, packageProblems: checked.problems, package: await this.packageOf(user, id) };
  }
}
