import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Department, Prisma, ScanRejectReason, WiringCircuitType } from '@prisma/client';

import { eventNow, notBefore } from '../../common/event-time';
import { MesCore } from './core.service';
import { FloorService } from './floor.service';
import { GuideService } from './guide.service';
import { QualityService } from './quality.service';
import { ScheduleService } from './schedule.service';
import { type Actor, can, factoryOf, judge, minutesBetween, nextNo, requirePermission, round1 } from './common';
import { refusal, say, word, type Said } from '../../common/say';
import { isAdmin } from '../../common/rbac/admin';

export interface GateCheck {
  key: string;
  label: string;
  ok: boolean;
  blocking: boolean;
  detail?: string;
  items?: Array<Record<string, unknown>>;
}

const RELEASED_DOC_STATUS = ['APPROVED', 'AFC'] as const;
const PRODUCTION_DOC_TYPES = ['SLD', 'GA', 'SCHEMATIC', 'WIRE_LIST'] as const;

/** Client step prefix → the sub-assembly it builds (Power Cell, LV compartment, Front Line, door). */
const SUB_ASSEMBLY_OF: Record<string, { kind: 'POWER_CELL' | 'LV_COMPARTMENT' | 'FRONT_LINE' | 'DOOR'; suffix: string; label: string }> = {
  PCA: { kind: 'POWER_CELL', suffix: 'PC', label: 'Power cell' },
  LVC: { kind: 'LV_COMPARTMENT', suffix: 'LV', label: 'LV compartment' },
  AFL: { kind: 'FRONT_LINE', suffix: 'FL', label: 'Front line' },
  DA: { kind: 'DOOR', suffix: 'DR', label: 'Door' },
};

/** G26-009-SG-301 + 2 → G26-009-SG-303; tags without a trailing number get /n. */
export function nthTag(tag: string, i: number) {
  const m = /^(.*?)(\d+)$/.exec(tag);
  if (!m) return `${tag}/${i + 1}`;
  return `${m[1]}${String(parseInt(m[2], 10) + i).padStart(m[2].length, '0')}`;
}

@Injectable()
export class ProductionService {
  constructor(private readonly core: MesCore, private readonly floor: FloorService, private readonly quality: QualityService, private readonly schedule: ScheduleService, private readonly guides: GuideService) {}

  private get prisma() { return this.core.prisma; }

  // ═════════════════════════════════════════════════════════ release gate

  /**
   * The release gate (BR-01): an order reaches the floor only with approved
   * drawings, a released BOM and routing, an approved ITP and test plan,
   * materials for the first stage and no active hold. Each check says why.
   */
  async gate(user: Actor, orderId: string): Promise<{ order: unknown; checks: GateCheck[]; canRelease: boolean }> {
    const factoryId = factoryOf(user);
    const order = await this.prisma.productionOrder.findFirst({
      where: { id: orderId, factoryId, deletedAt: null },
      include: {
        salesOrderLine: { include: { salesOrder: { include: { project: true } } } },
        routing: true, designBom: { include: { designBomLines: { include: { item: true } } } },
        itp: true, testPlan: true, family: true,
        holds: { where: { status: 'ACTIVE' } },
        kits: { include: { kitLines: { include: { item: true } } } },
      },
    });
    if (!order) throw new NotFoundException('Production order not found');

    const checks: GateCheck[] = [];
    const ok = (s: string | null | undefined) => !!s && (RELEASED_DOC_STATUS as readonly string[]).includes(s);

    checks.push({ key: 'routing', label: 'Routing approved', ok: ok(order.routing.status), blocking: true,
      detail: `${order.routing.code} v${order.routing.version}: ${order.routing.status}` });
    checks.push({ key: 'bom', label: 'Design BOM released from CAD', ok: ok(order.designBom?.status), blocking: true,
      detail: order.designBom ? `Rev ${order.designBom.revision}: ${order.designBom.status}, ${order.designBom.designBomLines.length} lines` : 'No design BOM linked' });

    // Drawings: every production document of the order line must have an AFC
    // revision with customer code 1 or 2 (BR-10).
    const docs = await this.prisma.document.findMany({
      where: { factoryId, salesOrderLineId: order.salesOrderLineId, type: { in: [...PRODUCTION_DOC_TYPES] } },
      include: { documentRevisions: { orderBy: { createdAt: 'desc' } } },
    });
    const docItems = docs.map((d) => {
      const afc = d.documentRevisions.find((r) => r.status === 'AFC');
      const codeOk = !afc?.customerCode || afc.customerCode === 'CODE_1' || afc.customerCode === 'CODE_2';
      return { docNo: d.docNo, type: d.type, revision: afc?.revision ?? d.documentRevisions[0]?.revision ?? '-', status: afc ? afc.status : d.documentRevisions[0]?.status ?? 'NONE', customerCode: afc?.customerCode ?? null, ok: !!afc && codeOk };
    });
    const missingTypes = PRODUCTION_DOC_TYPES.filter((t) => !docs.some((d) => d.type === t));
    checks.push({
      key: 'drawings', label: 'Drawings approved for construction (customer code 1 or 2)',
      ok: docItems.length > 0 && docItems.every((d) => d.ok) && missingTypes.length === 0, blocking: true,
      detail: missingTypes.length ? `Missing: ${missingTypes.join(', ')}` : `${docItems.filter((d) => d.ok).length}/${docItems.length} AFC`,
      items: docItems,
    });

    checks.push({ key: 'itp', label: 'Inspection and test plan approved', ok: !order.itp || ok(order.itp.status), blocking: true,
      detail: order.itp ? `${order.itp.code} v${order.itp.version}: ${order.itp.status}` : 'Family default (no project ITP)' });
    checks.push({ key: 'testplan', label: 'Test plan approved', ok: !!order.testPlan && ok(order.testPlan.status), blocking: true,
      detail: order.testPlan ? `${order.testPlan.code}: ${order.testPlan.status}` : 'No test plan linked' });

    if (order.prifId || order.jobNo) {
      // Client flow (PP-01..PP-11): the package is approved by the supervisor and the
      // warehouses confirm the kit; the Short Material Report replaces the stock check.
      const short = await this.prisma.shortageItem.findMany({ where: { productionOrderId: order.id, status: { not: 'RESOLVED' } }, include: { item: true } });
      checks.push({ key: 'package', label: 'Production package approved by the Production Supervisor', ok: !!order.packageApprovedAt, blocking: true,
        detail: order.packageApprovedAt ? `Approved ${order.packageApprovedAt.toISOString().slice(0, 10)}` : `Preparation: ${order.prepStatus.toLowerCase().replace(/_/g, ' ')}` });
      checks.push({ key: 'materials', label: 'Material availability confirmed by the warehouses (kit per work order)',
        ok: order.readinessOverride || (['MATERIAL_READY', 'READY_FOR_PRODUCTION'].includes(order.prepStatus) && short.length === 0), blocking: true,
        detail: order.readinessOverride ? `Authorized override: ${order.readinessNote ?? ''}` : short.length ? `${short.length} item(s) on the Short Material Report` : 'Kit confirmed',
        items: short.map((x) => ({ itemNo: x.item.itemNo, description: x.item.description, short: Number(x.shortQty), status: x.status, eta: x.eta })) });
    } else {
      // Materials: shortage against the released BOM, by item, using available
      // stock that passed incoming inspection (BR-03).
      const shortages = await this.shortages(factoryId, order.designBom?.designBomLines ?? [], order.quantity);
      checks.push({ key: 'materials', label: 'Materials available for the first build stages', ok: shortages.length === 0, blocking: true,
        detail: shortages.length ? `${shortages.length} item(s) short` : 'All BOM items covered', items: shortages });
    }

    checks.push({ key: 'holds', label: 'No active hold on the order', ok: order.holds.length === 0, blocking: true,
      detail: order.holds.map((h) => `${h.holdNo}: ${h.reason}`).join('; ') || undefined });

    const ecns = await this.prisma.ecn.findMany({ where: { factoryId, salesOrderLineId: order.salesOrderLineId, status: { in: ['IMPACT_REVIEW', 'APPROVED'] } } });
    checks.push({ key: 'ecn', label: 'No open engineering change on this panel type', ok: ecns.length === 0, blocking: false,
      detail: ecns.map((e) => `${e.ecnNo} ${e.status}`).join(', ') || undefined });
    const tqs = await this.prisma.technicalQuery.count({ where: { factoryId, projectId: order.salesOrderLine.salesOrder.projectId, status: 'OPEN', blocksWork: true } });
    checks.push({ key: 'tq', label: 'No blocking technical query', ok: tqs === 0, blocking: false, detail: tqs ? `${tqs} open` : undefined });

    const canRelease = checks.every((c) => c.ok || !c.blocking);
    return { order, checks, canRelease };
  }

  private async shortages(factoryId: string, lines: Array<{ itemId: string; quantity: Prisma.Decimal; item: { itemNo: string; description: string } }>, qty: number) {
    const need = new Map<string, { itemNo: string; description: string; required: number }>();
    for (const l of lines) {
      const cur = need.get(l.itemId) ?? { itemNo: l.item.itemNo, description: l.item.description, required: 0 };
      cur.required += Number(l.quantity) * qty;
      need.set(l.itemId, cur);
    }
    if (!need.size) return [];
    const stock = await this.prisma.inventoryUnit.groupBy({
      by: ['itemId'],
      where: { factoryId, itemId: { in: [...need.keys()] }, status: { in: ['AVAILABLE', 'RESERVED'] }, iqcStatus: { in: ['PASSED', 'NOT_REQUIRED', 'CONCESSION'] } },
      _sum: { remainingQty: true },
    });
    const have = new Map(stock.map((s) => [s.itemId, Number(s._sum.remainingQty ?? 0)]));
    const out: Array<Record<string, unknown>> = [];
    for (const [itemId, n] of need) {
      const available = have.get(itemId) ?? 0;
      if (available < n.required) {
        const po = await this.prisma.purchaseOrderLine.findFirst({
          where: { itemId, purchaseOrder: { factoryId, status: { in: ['OPEN', 'PARTIAL'] } } },
          include: { purchaseOrder: true }, orderBy: { promisedDate: 'asc' },
        });
        out.push({ itemId, itemNo: n.itemNo, description: n.description, required: n.required, available, short: round1(n.required - available), poNo: po?.purchaseOrder.poNo ?? null, promisedDate: po?.promisedDate ?? null });
      }
    }
    return out;
  }

  /**
   * Release: run the gate, then create the panels and their electronic
   * traveler from the routing (operations, precedence, hold points), and tell
   * Oracle the job is released. A blocked release records why.
   */
  async release(user: Actor, orderId: string) {
    requirePermission(user, 'production:release');
    const factoryId = factoryOf(user);
    const { order, checks, canRelease } = await this.gate(user, orderId);
    const o = order as Awaited<ReturnType<typeof this.prisma.productionOrder.findFirstOrThrow>> & { salesOrderLine: { tag: string; ratedCurrentA: number | null; shortCircuitKa: number | null; ipRating: string | null; formOfSeparation: string | null } };
    if (!['PLANNED', 'RELEASE_BLOCKED'].includes(o.status)) throw new ConflictException(`Order is ${o.status}`);

    if (!canRelease) {
      await this.prisma.productionOrder.update({ where: { id: orderId }, data: { status: 'RELEASE_BLOCKED', releaseChecks: checks as unknown as Prisma.InputJsonValue } });
      const failed = checks.filter((c) => c.blocking && !c.ok).map((c) => c.label);
      this.core.emit('swg.order.blocked', { factoryId, title: `${o.orderNo} release blocked`, message: failed.join('; '), link: `/orders?id=${orderId}` });
      return { released: false, checks };
    }

    const ops = await this.prisma.routingOperation.findMany({
      where: { routingId: o.routingId }, include: { routingOpDependenciesAsOperation: true, stage: true }, orderBy: { opNo: 'asc' },
    });
    if (!ops.length) throw new BadRequestException('Routing has no operations');
    const areas = await this.prisma.area.findMany({ where: { factoryId } });

    const existing = await this.prisma.panelUnit.count({ where: { productionOrderId: orderId } });
    const yy = String(new Date().getFullYear()).slice(2);
    const created: string[] = [];
    const itemBase = parseInt(o.itemNo ?? '1', 10) || 1;
    await this.prisma.$transaction(async (tx) => {
      for (let i = existing; i < o.quantity; i++) {
        // Client rule (Q31): the serial comes from the ERP job and item number, e.g.
        // 12579M001; otherwise serials run on per year: YY-NNNNN.
        let serialNo: string;
        let itemNo: string | null = null;
        if (o.jobNo) {
          itemNo = String(itemBase + i).padStart(3, '0');
          serialNo = `${o.jobNo}M${itemNo}`;
        } else {
          const last = await tx.panelUnit.findFirst({ where: { factoryId, serialNo: { startsWith: `${yy}-` } }, orderBy: { serialNo: 'desc' }, select: { serialNo: true } });
          const seq = (last ? parseInt(last.serialNo.slice(3), 10) || 0 : 0) + 1;
          serialNo = `${yy}-${String(seq).padStart(5, '0')}`;
        }
        const panel = await tx.panelUnit.create({
          data: {
            factoryId, productionOrderId: orderId, serialNo, jobNo: o.jobNo, itemNo,
            tag: o.quantity > 1 ? (o.jobNo ? nthTag(o.salesOrderLine.tag, i) : `${o.salesOrderLine.tag}/${i + 1}`) : o.salesOrderLine.tag,
            status: 'RELEASED', ratedCurrentA: o.salesOrderLine.ratedCurrentA, shortCircuitKa: o.salesOrderLine.shortCircuitKa,
            ipRating: o.salesOrderLine.ipRating, formOfSeparation: o.salesOrderLine.formOfSeparation,
            qrCode: `SWG360:P:${serialNo}`,
          },
        });
        created.push(panel.id);
        // Hierarchy (Q31): unit serial > sub-assemblies (power cell, LV compartment, front line, door).
        const subs = new Map<string, string>();
        for (const prefix of new Set(ops.map((r) => r.clientStep?.split('-')[0]).filter(Boolean) as string[])) {
          const def = SUB_ASSEMBLY_OF[prefix];
          if (!def) continue;
          const sa = await tx.subAssembly.create({ data: { factoryId, panelId: panel.id, kind: def.kind, serialNo: `${serialNo}-${def.suffix}`, description: def.label, approvalStatus: 'PENDING' } });
          subs.set(prefix, sa.id);
        }
        const byRoutingOp = new Map<string, string>();
        for (const r of ops) {
          const area = areas.find((a) => a.type === r.areaType);
          const op = await tx.panelOperation.create({
            data: {
              factoryId, panelId: panel.id, routingOperationId: r.id, opNo: r.opNo, name: r.name, nameAr: r.nameAr,
              stageId: r.stageId, areaId: area?.id, stdMinutes: r.stdMinutes, isHoldPoint: r.isHoldPoint,
              status: r.routingOpDependenciesAsOperation.length ? 'WAITING' : 'READY',
              department: r.department, clientStep: r.clientStep, approvalStatus: 'NOT_REQUIRED',
              subAssemblyId: r.clientStep ? subs.get(r.clientStep.split('-')[0]) : undefined,
            },
          });
          byRoutingOp.set(r.id, op.id);
        }
        for (const r of ops) {
          for (const d of r.routingOpDependenciesAsOperation) {
            await tx.panelOperationDependency.create({
              data: { operationId: byRoutingOp.get(r.id)!, predecessorId: byRoutingOp.get(d.predecessorId)!, type: d.type },
            });
          }
        }
      }
      await tx.productionOrder.update({
        where: { id: orderId },
        data: {
          status: 'RELEASED', releasedAt: new Date(), releasedById: user.id, releaseChecks: checks as unknown as Prisma.InputJsonValue,
          ...(o.prifId || o.jobNo ? { prepStatus: 'READY_FOR_PRODUCTION' as const } : {}),
        },
      });
    });

    await this.core.outbox(factoryId, 'WORK_ORDER_RELEASE', 'ProductionOrder', orderId, {
      workOrderNumber: o.orderNo, quantity: o.quantity, status: 'RELEASED', oracleJobId: o.oracleJobId,
    });
    this.core.emit('swg.order.released', {
      factoryId, title: `${o.orderNo} released`, message: `${o.quantity} panel(s) of ${o.salesOrderLine.tag} on the floor`, link: `/orders?id=${orderId}`,
    });
    return { released: true, checks, panelsCreated: created.length };
  }

  // ═════════════════════════════════════════════════════════ traveler

  /** Everything a station needs for one panel: operations, checks, BOM, records. */
  async traveler(user: Actor, panelRef: string) {
    const factoryId = factoryOf(user);
    const panel = await this.prisma.panelUnit.findFirst({
      where: { factoryId, OR: [{ id: panelRef.length === 36 ? panelRef : undefined }, { serialNo: panelRef }, { qrCode: panelRef }] },
      include: {
        productionOrder: { include: { salesOrderLine: { include: { salesOrder: { include: { project: { include: { customer: true } } } } } }, family: true, designBom: true } },
        currentArea: true, currentStation: true,
        holds: { where: { status: 'ACTIVE' } },
        ncrs: { where: { status: { notIn: ['CLOSED', 'CANCELLED'] } } },
      },
    });
    if (!panel) throw new NotFoundException('Panel not found');

    const ops = await this.prisma.panelOperation.findMany({
      where: { panelId: panel.id },
      include: {
        stage: true, area: true, station: true, performedBy: { select: { id: true, name: true } }, verifiedBy: { select: { id: true, name: true } },
        routingOperation: { include: { skill: true, checkpointMatrices: { include: { checkpoint: true }, orderBy: { sortOrder: 'asc' } } } },
        checkpointResults: { include: { checkpoint: true, performedBy: { select: { name: true } } } },
        panelOperationDependenciesAsOperation: { include: { predecessor: { select: { opNo: true, status: true } } } },
        operationLabours: { include: { employee: { select: { name: true } } } },
      },
      orderBy: { opNo: 'asc' },
    });

    const bomLines = panel.productionOrder.designBomId
      ? await this.prisma.designBomLine.findMany({ where: { designBomId: panel.productionOrder.designBomId }, include: { item: true }, orderBy: { lineNo: 'asc' } })
      : [];
    const installed = await this.prisma.installedComponent.findMany({
      where: { panelId: panel.id, removedAt: null }, include: { item: true, inventoryUnit: true, installedBy: { select: { name: true } } },
    });
    const torque = await this.prisma.torqueRecord.findMany({ where: { panelId: panel.id }, include: { tool: true }, orderBy: { createdAt: 'asc' } });
    const docs = await this.prisma.documentRevision.findMany({
      where: { status: 'AFC', document: { salesOrderLineId: panel.productionOrder.salesOrderLineId } },
      include: { document: true },
    });
    const scans = await this.prisma.scanEvent.findMany({ where: { panelId: panel.id }, orderBy: { createdAt: 'desc' }, take: 30, include: { expectedItem: true, inventoryUnit: { include: { item: true } } } });

    const operations = ops.map((o) => {
      const required = o.routingOperation.checkpointMatrices.filter((m) => m.isMandatory);
      const lines = bomLines.filter((l) => l.operationCode === o.opNo);
      return {
        ...o,
        bomLines: lines.map((l) => {
          const inst = installed.filter((i) => i.designBomLineId === l.id);
          return { ...l, installed: inst, done: inst.reduce((a, i) => a + Number(i.quantity), 0) >= Number(l.quantity) };
        }),
        requiredCheckpoints: required.map((m) => ({
          ...m.checkpoint,
          result: o.checkpointResults.filter((r) => r.checkpointId === m.checkpointId).sort((a, b) => +b.createdAt - +a.createdAt)[0] ?? null,
        })),
        torque: torque.filter((t) => t.operationId === o.id),
      };
    });
    return { panel, operations, bomLines, installed, torque, documents: docs, scans };
  }

  /**
   * Work waiting at a station, in the order of the plan.
   *
   * A step whose station is fixed (started here, moved here by the planner, or
   * held here by the approved day plan) shows only at that station. A step the
   * schedule has not fixed shows at every station of its area able to do it,
   * the ones the schedule puts here first. Running and paused steps come first,
   * then the plan's order (planned start), then order priority.
   */
  async stationQueue(user: Actor, stationId: string) {
    const factoryId = factoryOf(user);
    const st = await this.prisma.station.findFirst({ where: { id: stationId, factoryId }, include: { area: true } });
    if (!st) throw new NotFoundException('Station not found');
    const heldElsewhere = { isActive: true, AND: [{ stationId: { not: null } }, { stationId: { not: stationId } }] };
    const ops = await this.prisma.panelOperation.findMany({
      where: {
        factoryId,
        status: { in: ['READY', 'IN_PROGRESS', 'PAUSED', 'BLOCKED'] },
        OR: [
          { stationId },
          { stationId: null, taskAssignments: { some: { isActive: true, stationId } } },
          { stationId: null, areaId: st.areaId, routingOperation: { OR: [{ stationType: st.type }, { stationType: null }] }, taskAssignments: { none: heldElsewhere } },
        ],
        panel: { status: { notIn: ['SCRAPPED', 'SHIPPED'] } },
      },
      include: {
        panel: { include: { productionOrder: { select: { orderNo: true, priority: true, plannedEnd: true } }, holds: { where: { status: 'ACTIVE' } } } },
        stage: true, performedBy: { select: { name: true, nameAr: true } },
        taskAssignments: {
          where: { isActive: true }, orderBy: { updatedAt: 'desc' }, take: 1,
          select: { stationId: true, pinned: true, frozenAt: true, plannedStart: true, employee: { select: { id: true, name: true, nameAr: true } }, team: { select: { id: true, name: true } } },
        },
      },
      orderBy: [{ status: 'asc' }, { opNo: 'asc' }],
      take: 100,
    });
    const plan = await this.schedule.compute(factoryId);
    const planned = new Map(plan.tasks.filter((t) => t.operationId).map((t) => [t.operationId!, t]));
    const live = (s: string) => (s === 'IN_PROGRESS' ? 0 : s === 'PAUSED' ? 1 : 2);
    const queue = ops.map(({ taskAssignments, ...o }) => {
      const ta = taskAssignments[0];
      const t = planned.get(o.id);
      const fixed = o.stationId ?? ta?.stationId ?? null;
      return {
        ...o,
        plan: {
          start: t?.start ?? ta?.plannedStart?.toISOString() ?? null,
          end: t?.end ?? null,
          station: t ? { id: t.resourceId, code: t.stationCode } : null,
          /** the schedule (or a fixed station) puts the step here */
          here: fixed ? fixed === stationId : t?.resourceId === stationId,
          /** the station is fixed: started here, a planner's pin or the approved day plan */
          fixed: !!fixed,
          held: !!ta?.frozenAt,
          late: !!t?.late,
        },
        assignee: ta?.employee ?? null,
        team: ta?.team ?? null,
      };
    });
    const at = (x: string | null) => (x ? +new Date(x) : Number.MAX_SAFE_INTEGER);
    queue.sort((a, b) => live(a.status) - live(b.status) || Number(b.plan.here) - Number(a.plan.here) || at(a.plan.start) - at(b.plan.start)
      || (a.panel.productionOrder.priority ?? 9) - (b.panel.productionOrder.priority ?? 9) || a.opNo - b.opNo);
    return { station: st, queue };
  }

  private async loadOp(user: Actor, opId: string) {
    const factoryId = factoryOf(user);
    const op = await this.prisma.panelOperation.findFirst({
      where: { id: opId, factoryId },
      include: {
        panel: { include: { holds: { where: { status: 'ACTIVE' } }, productionOrder: { include: { holds: { where: { status: 'ACTIVE' } } } } } },
        routingOperation: { include: { checkpointMatrices: true, skill: true } },
        panelOperationDependenciesAsOperation: { include: { predecessor: true } },
        stage: true,
      },
    });
    if (!op) throw new NotFoundException('Operation not found');
    return { op, factoryId };
  }

  /**
   * Start an operation. Refuses with a reason when the panel is on hold, a
   * predecessor is open, the person lacks the skill (BR-05) or the operation
   * needs a permit that is not active (BR-19).
   */
  async start(user: Actor, opId: string, body: { stationId?: string; employeeId?: string }) {
    requirePermission(user, 'production:execute');
    const { op, factoryId } = await this.loadOp(user, opId);
    if (!['READY', 'PAUSED'].includes(op.status)) throw new ConflictException(say`Operation ${op.opNo} is ${word(statusWord(op.status))}`);
    const holds = [...op.panel.holds, ...op.panel.productionOrder.holds];
    if (holds.length) throw new ConflictException(say`On hold: ${holds.map((h) => `${h.holdNo} ${h.reason}`).join('; ')}`);
    const open = op.panelOperationDependenciesAsOperation.filter((d) => d.predecessor.status !== 'COMPLETED' && d.predecessor.status !== 'SKIPPED');
    if (open.length) throw new ConflictException(say`Waiting for operation ${open.map((d) => d.predecessor.opNo).join(', ')}`);
    // Client rule: the customer tag (one complete unit) is added by quality before the unit starts.
    if (!op.panel.customerTagAt) {
      const fam = await this.prisma.productFamily.findUnique({ where: { id: op.panel.productionOrder.familyId }, select: { requiresCustomerTag: true } });
      if (fam?.requiresCustomerTag) throw new ConflictException(refusal('Quality must add the customer tag before the unit starts', [say`${op.panel.serialNo}: customer tag not confirmed by quality`]));
    }

    const employee = body.employeeId
      ? await this.prisma.employee.findFirst({ where: { id: body.employeeId, factoryId } })
      : await this.core.employeeOf(user);

    // An administrator may start a skilled step without holding the skill.
    const skillId = isAdmin(user.role) ? null : op.routingOperation.skillId;
    if (skillId) {
      if (!employee) throw new ConflictException(say`Needs skill ${op.routingOperation.skill?.code ?? ''}; no employee record for this user`);
      const es = await this.prisma.employeeSkill.findFirst({ where: { employeeId: employee.id, skillId } });
      if (!es || es.level < op.routingOperation.minSkillLevel || (es.validUntil && es.validUntil < new Date())) {
        throw new ConflictException(say`${employee.name} is not qualified for ${op.routingOperation.skill?.name ?? ''} (level ${op.routingOperation.minSkillLevel} needed)`);
      }
    }
    if (op.routingOperation.requiresPermit) {
      const now = new Date();
      const permit = await this.prisma.permit.findFirst({
        where: { factoryId, type: op.routingOperation.requiresPermit, status: 'ACTIVE', areaId: op.areaId ?? undefined, OR: [{ validTo: null }, { validTo: { gt: now } }] },
      });
      if (!permit) throw new ConflictException(say`An active ${word(humanWord(op.routingOperation.requiresPermit))} permit is required in this area`);
    }
    // OP-01..OP-05: in the client flow the operator reviews the documents, verifies the
    // tools and acknowledges safety before the unit can start.
    if (op.department || op.routingOperation.department) await this.floor.assertReady(user, { panelId: op.panelId, operationId: op.id });

    // Without a terminal choice, the step starts where it is fixed: its own station, or the
    // station the planner moved it to or the approved day plan holds it at.
    const held = body.stationId || op.stationId ? null : await this.prisma.taskAssignment.findFirst({ where: { operationId: op.id, isActive: true, stationId: { not: null } }, orderBy: { updatedAt: 'desc' }, select: { stationId: true } });
    const stationId = body.stationId ?? op.stationId ?? held?.stationId ?? null;
    let station = stationId ? await this.prisma.station.findFirst({ where: { id: stationId, factoryId } }) : null;
    // ST-02: the workstation is always recorded. Without a terminal choice, the station of
    // the operation's area for this kind of work is used.
    if (!station && op.areaId) {
      const type = op.routingOperation.stationType;
      station = (type ? await this.prisma.station.findFirst({ where: { factoryId, areaId: op.areaId, type, isActive: true }, orderBy: { code: 'asc' } }) : null)
        ?? await this.prisma.station.findFirst({ where: { factoryId, areaId: op.areaId, isActive: true }, orderBy: { code: 'asc' } });
    }
    await this.prisma.panelOperation.update({
      where: { id: op.id },
      data: { status: 'IN_PROGRESS', startedAt: op.startedAt ?? eventNow(), performedById: user.id, stationId: station?.id ?? op.stationId, areaId: station?.areaId ?? op.areaId },
    });
    if (employee) {
      // A step started on the tablet while the network was down is booked from when it was tapped.
      await this.prisma.operationLabour.create({ data: { factoryId, operationId: op.id, employeeId: employee.id, type: 'DIRECT', startAt: eventNow() } });
    }
    const areaId = station?.areaId ?? op.areaId;
    if (areaId && areaId !== op.panel.currentAreaId) {
      await this.prisma.panelLocationEvent.create({ data: { factoryId, panelId: op.panelId, areaId, stationId: station?.id, movedById: user.id, method: 'SCAN' } });
    }
    await this.prisma.panelUnit.update({ where: { id: op.panelId }, data: { currentAreaId: areaId, currentStationId: station?.id ?? null } });
    const status = await this.core.recomputePanel(op.panelId);
    this.core.emit('swg.op.started', { factoryId, title: `${op.panel.serialNo} op ${op.opNo} started`, message: op.name });
    return { ok: true, panelStatus: status };
  }

  async pause(user: Actor, opId: string, body: { reasonCodeId?: string; note?: string }) {
    requirePermission(user, 'production:execute');
    const { op, factoryId } = await this.loadOp(user, opId);
    if (op.status !== 'IN_PROGRESS') throw new ConflictException(say`Operation is ${word(statusWord(op.status))}`);
    await this.closeLabour(op.id, body.reasonCodeId, body.note);
    await this.prisma.panelOperation.update({ where: { id: op.id }, data: { status: 'PAUSED', blockedReason: body.note ?? null } });
    // Waiting time is labour too: open a WAITING segment so lost time has a cause.
    const employee = await this.core.employeeOf(user);
    if (employee && body.reasonCodeId) {
      await this.prisma.operationLabour.create({ data: { factoryId, operationId: op.id, employeeId: employee.id, type: 'WAITING', reasonCodeId: body.reasonCodeId, startAt: eventNow(), note: body.note } });
    }
    await this.core.recomputePanel(op.panelId);
    return { ok: true };
  }

  private async closeLabour(opId: string, reasonCodeId?: string, note?: string) {
    const open = await this.prisma.operationLabour.findMany({ where: { operationId: opId, endAt: null } });
    const at = eventNow();
    for (const l of open) {
      const now = notBefore(at, l.startAt);
      await this.prisma.operationLabour.update({ where: { id: l.id }, data: { endAt: now, minutes: round1(minutesBetween(l.startAt, now)), note: note ?? l.note, reasonCodeId: l.reasonCodeId ?? reasonCodeId } });
    }
  }

  /** QC verification of a hold point, signed. */
  async verify(user: Actor, opId: string, body: { pin?: string; note?: string }) {
    requirePermission(user, 'quality:write');
    const { op, factoryId } = await this.loadOp(user, opId);
    if (op.performedById === user.id) throw new ConflictException(word('The person who did the work cannot verify it (four-eyes rule)'));
    await this.core.sign(user, body.pin, 'VERIFIED', 'PanelOperation', op.id, { panel: op.panel.serialNo, opNo: op.opNo }, body.note);
    await this.prisma.panelOperation.update({ where: { id: op.id }, data: { verifiedById: user.id, holdReleasedById: op.isHoldPoint ? user.id : undefined } });
    this.core.emit('swg.op.verified', { factoryId, title: `${op.panel.serialNo} op ${op.opNo} verified`, message: op.name });
    return { ok: true };
  }

  /**
   * What still stands between a step and its completion, in the words complete()
   * refuses with: an active hold, a mandatory checkpoint not passed or not
   * witnessed, a part not scanned in, a joint out of torque, a record of the
   * client process, a photo the step guide asks for, the self-inspection and the QC hold point. The tablet shows
   * it before the operator presses Complete; nothing is changed by asking.
   */
  async completionLeft(user: Actor, opId: string) {
    requirePermission(user, 'production:read');
    const { op } = await this.loadOp(user, opId);
    const open = op.status === 'IN_PROGRESS' || op.status === 'PAUSED';
    const problems = open ? await this.completionProblems(op, user) : [];
    const head = !open ? say`Operation is ${word(statusWord(op.status))}` : problems.length ? word('Before this step can be completed') : word('Nothing left: the step can be completed');
    return { operationId: op.id, status: op.status, canComplete: op.status === 'IN_PROGRESS' && !problems.length, ...refusal(head, problems) };
  }

  private async completionProblems(op: LoadedOp, user: Actor): Promise<Said[]> {
    const problems: Said[] = [];
    const activeHolds = [...op.panel.holds, ...op.panel.productionOrder.holds];
    if (activeHolds.length) problems.push(say`On hold: ${activeHolds.map((h) => `${h.holdNo} ${h.reason}`).join('; ')}`);

    const mandatory = op.routingOperation.checkpointMatrices.filter((m) => m.isMandatory);
    if (mandatory.length) {
      const results = await this.prisma.checkpointResult.findMany({ where: { operationId: op.id }, include: { checkpoint: true }, orderBy: { createdAt: 'desc' } });
      const defs = await this.prisma.checkpointDefinition.findMany({ where: { id: { in: mandatory.map((m) => m.checkpointId) } }, select: { id: true, name: true } });
      for (const m of mandatory) {
        const latest = results.find((r) => r.checkpointId === m.checkpointId);
        const name = defs.find((d) => d.id === m.checkpointId)?.name ?? m.checkpointId.slice(0, 8);
        if (!latest) problems.push(say`${name} not recorded`);
        else if (latest.result !== 'PASS' && latest.result !== 'NA') problems.push(say`${latest.checkpoint.name}: ${word(latest.result === 'FAIL' ? 'Fail' : latest.result)}`);
        else if (latest.checkpoint.requiresSecondPerson && !latest.verifiedById) problems.push(say`${latest.checkpoint.name}: needs second-person verification`);
      }
    }

    const order = await this.prisma.productionOrder.findUniqueOrThrow({ where: { id: op.panel.productionOrderId }, select: { designBomId: true } });
    if (order.designBomId) {
      const lines = await this.prisma.designBomLine.findMany({ where: { designBomId: order.designBomId, operationCode: op.opNo, mustScan: true }, include: { item: true } });
      for (const l of lines) {
        const inst = await this.prisma.installedComponent.aggregate({ where: { panelId: op.panelId, designBomLineId: l.id, removedAt: null }, _sum: { quantity: true } });
        if (Number(inst._sum.quantity ?? 0) < Number(l.quantity)) problems.push(say`${l.position ?? l.item.itemNo} not scanned in`);
      }
    }

    const torque = await this.prisma.torqueRecord.findMany({ where: { operationId: op.id }, orderBy: { createdAt: 'asc' } });
    const latestByJoint = new Map<string, (typeof torque)[number]>();
    for (const t of torque) latestByJoint.set(t.jointRef, t);
    for (const [joint, t] of latestByJoint) if (t.result !== 'PASS') problems.push(say`Torque ${joint} not in tolerance (${Number(t.actualNm)} Nm)`);

    if (op.clientStep) problems.push(...(await this.floor.completionProblems(op)));
    // The photos the step guide asks for (ME-16, AS-17, EL-17: self-inspection with photo capture).
    problems.push(...(await this.guides.missing(op)));
    // Self-inspection (UC-064): on a step marked for self-inspection, the operator who did
    // the work records the self-inspection checklist before the step can close. A step with
    // no checklist configured cannot be self-inspected, so the rule waits for one.
    if (op.routingOperation.selfInspection && op.routingOperation.checkpointMatrices.length) {
      const own = await this.prisma.checkpointResult.count({ where: { operationId: op.id, performedById: op.performedById ?? user.id, result: { in: ['PASS', 'NA'] } } });
      if (!own) problems.push(word('Self-inspection not recorded: the operator who did the work records the self-inspection checklist first'));
    }
    if (op.isHoldPoint && !op.verifiedById) problems.push(word('Hold point: QC verification required'));
    return problems;
  }

  /**
   * Complete an operation. Every mandatory checkpoint must pass, every
   * scan-to-verify line of the operation must be installed, the latest torque
   * of every joint must pass, and a hold point needs QC verification first.
   */
  async complete(user: Actor, opId: string) {
    requirePermission(user, 'production:execute');
    const { op, factoryId } = await this.loadOp(user, opId);
    if (op.status !== 'IN_PROGRESS') throw new ConflictException(say`Operation is ${word(statusWord(op.status))}`);
    const problems = await this.completionProblems(op, user);
    if (op.isHoldPoint && !op.verifiedById) {
      this.core.emit('swg.holdpoint.waiting', { factoryId, title: `Hold point ${op.panel.serialNo} op ${op.opNo}`, message: `${op.name} is waiting for QC`, link: `/station/traveler/${op.panelId}` });
    }
    if (problems.length) throw new ConflictException(refusal('Operation cannot be completed', problems));
    const order = await this.prisma.productionOrder.findUniqueOrThrow({ where: { id: op.panel.productionOrderId } });

    await this.closeLabour(op.id);
    const labour = await this.prisma.operationLabour.aggregate({ where: { operationId: op.id, type: 'DIRECT' }, _sum: { minutes: true } });
    const needsApproval = op.routingOperation.requiresApproval;
    await this.prisma.panelOperation.update({
      where: { id: op.id },
      data: { status: 'COMPLETED', completedAt: notBefore(eventNow(), op.startedAt ?? new Date(0)), actualMinutes: labour._sum.minutes ?? null, ...(needsApproval ? { approvalStatus: 'PENDING' as const, approvedById: null, approvedAt: null } : {}) },
    });
    if (op.subAssemblyId) {
      const open = await this.prisma.panelOperation.count({ where: { subAssemblyId: op.subAssemblyId, status: { notIn: ['COMPLETED', 'SKIPPED'] } } });
      if (!open) await this.prisma.subAssembly.update({ where: { id: op.subAssemblyId }, data: { completedAt: eventNow() } });
    }

    if (needsApproval) {
      // UC-016/017: the supervisor reviews and approves before the next stage is released.
      this.core.emit('swg.approval.pending', {
        factoryId, title: `${op.panel.serialNo} ${op.clientStep ?? 'op ' + op.opNo}: approval needed`, message: `${op.name} is complete and waiting for supervisor approval`,
        link: '/approvals', data: { department: op.department },
      });
    } else {
      await this.core.readySuccessors(op.id);
    }

    await this.core.outbox(factoryId, 'OPERATION_COMPLETION', 'PanelOperation', op.id, {
      workOrderNumber: order.orderNo, oracleJobId: order.oracleJobId, operationSequence: op.opNo, panelSerial: op.panel.serialNo, quantity: 1, completedAt: eventNow().toISOString(),
    });
    const status = await this.core.recomputePanel(op.panelId);
    await this.rollupOrder(order.id);
    this.core.emit('swg.op.completed', { factoryId, title: `${op.panel.serialNo} op ${op.opNo} done`, message: op.name });
    await this.notifyCompletion(factoryId, op, needsApproval);
    return { ok: true, panelStatus: status };
  }

  /**
   * Completion alerts (UC-015): the role a routing operation names in
   * notifyOnComplete hears when that step is done, and the department leaders,
   * supervisors and planners hear when a department finishes its last step on a unit.
   */
  private async notifyCompletion(
    factoryId: string,
    op: { id: string; panelId: string; opNo: number; name: string; clientStep: string | null; department: Department | null; panel: { serialNo: string }; routingOperation: { notifyOnComplete: string | null } },
    needsApproval: boolean,
  ) {
    const link = `/station/traveler/${op.panelId}`;
    const step = op.clientStep ?? `op ${op.opNo}`;
    const role = op.routingOperation.notifyOnComplete;
    if (role) {
      this.core.emit('swg.stage.completed', {
        factoryId, roles: [role], link, data: { department: op.department, clientStep: op.clientStep },
        title: `${op.panel.serialNo} ${step} complete`,
        message: `${op.name} is complete${needsApproval ? ' and waiting for approval' : ''}`,
      });
    }
    if (op.department === 'MECHANICAL' || op.department === 'ELECTRICAL') {
      const open = await this.prisma.panelOperation.count({ where: { panelId: op.panelId, department: op.department, status: { notIn: ['COMPLETED', 'SKIPPED'] } } });
      if (!open) {
        const dept = op.department === 'MECHANICAL' ? 'Mechanical' : 'Electrical';
        this.core.emit('swg.stage.completed', {
          factoryId, link, data: { department: op.department, clientStep: op.clientStep },
          title: `${op.panel.serialNo}: ${dept} work complete`,
          message: `Every ${dept.toLowerCase()} step on ${op.panel.serialNo} is done (last: ${step} ${op.name})`,
        });
      }
    }
  }

  /** Order status follows its panels. */
  async rollupOrder(orderId: string) {
    const panels = await this.prisma.panelUnit.findMany({ where: { productionOrderId: orderId }, select: { status: true } });
    const order = await this.prisma.productionOrder.findUniqueOrThrow({ where: { id: orderId } });
    if (!panels.length || ['CANCELLED', 'CLOSED'].includes(order.status)) return;
    const done = ['TESTED', 'FAT_PASSED', 'RELEASED_FOR_DISPATCH', 'SHIPPED'];
    // The order is complete when its units are; it is closed when every Manufacturing Record is archived (SH-04).
    let status = order.status;
    if (panels.every((p) => done.includes(p.status))) status = 'COMPLETED';
    else if (panels.some((p) => !['RELEASED', 'PLANNED'].includes(p.status))) status = 'IN_PROGRESS';
    if (status !== order.status) {
      await this.prisma.productionOrder.update({ where: { id: orderId }, data: { status, completedAt: status === 'COMPLETED' ? new Date() : null } });
    }
  }

  // ═════════════════════════════════════════════════════════ checkpoints

  async recordCheckpoint(user: Actor, opId: string, body: { checkpointId: string; valueNum?: number; valueText?: string; result?: 'PASS' | 'FAIL' | 'NA'; toolId?: string; note?: string }) {
    requirePermission(user, 'production:execute');
    const { op, factoryId } = await this.loadOp(user, opId);
    if (op.status !== 'IN_PROGRESS') throw new ConflictException(word('Start the operation first'));
    const cp = await this.prisma.checkpointDefinition.findFirst({ where: { id: body.checkpointId, factoryId } });
    if (!cp) throw new NotFoundException('Checkpoint not found');
    if (body.toolId) await this.assertToolUsable(factoryId, body.toolId, op.id, user.id);
    let result = body.result ?? 'PASS';
    if (cp.type === 'MEASUREMENT' || cp.type === 'TORQUE') {
      if (body.valueNum == null) throw new BadRequestException(word('Enter the measured value'));
      result = judge(body.valueNum, cp.lowerLimit, cp.upperLimit);
    }
    const r = await this.prisma.checkpointResult.create({
      data: {
        factoryId, operationId: op.id, checkpointId: cp.id, result, valueNum: body.valueNum, valueText: body.valueText,
        lowerLimit: cp.lowerLimit, upperLimit: cp.upperLimit, unit: cp.unit, toolId: body.toolId, performedById: user.id, note: body.note,
      },
    });
    if (result === 'FAIL') {
      // SOR §14: CTQ failures and failed checks are alerted at once; the step stays blocked until it passes.
      this.core.emit('swg.ctq.failed', {
        factoryId, title: `${cp.isCtq ? 'CTQ' : 'Check'} failed on ${op.panel.serialNo} ${op.clientStep ?? 'op ' + op.opNo}: ${cp.name}`,
        message: body.valueNum != null ? `Measured ${body.valueNum} ${cp.unit ?? ''} (limits ${cp.lowerLimit ?? '-'} to ${cp.upperLimit ?? '-'})` : body.note ?? 'Marked FAIL',
        link: `/station/traveler/${op.panelId}`,
      });
    }
    return r;
  }

  async verifyCheckpoint(user: Actor, resultId: string, body: { pin?: string }) {
    requirePermission(user, 'quality:write');
    const factoryId = factoryOf(user);
    const r = await this.prisma.checkpointResult.findFirst({ where: { id: resultId, factoryId } });
    if (!r) throw new NotFoundException('Result not found');
    if (r.performedById === user.id) throw new ConflictException(word('Second person must be someone else'));
    await this.core.sign(user, body.pin, 'VERIFIED', 'CheckpointResult', r.id, r);
    return this.prisma.checkpointResult.update({ where: { id: r.id }, data: { verifiedById: user.id, verifiedAt: new Date() } });
  }

  /** A tool out of calibration cannot produce a record (BR-08). */
  private async assertToolUsable(factoryId: string, toolId: string, opId: string | null, userId: string) {
    const tool = await this.prisma.tool.findFirst({ where: { id: toolId, factoryId } });
    if (!tool) throw new NotFoundException('Tool not found');
    const overdue = tool.calibrationDue && tool.calibrationDue < new Date();
    if (overdue || tool.calibrationStatus === 'OVERDUE' || tool.calibrationStatus === 'OUT_OF_SERVICE') {
      throw new ConflictException(say`${tool.assetNo} is out of calibration (due ${tool.calibrationDue?.toISOString().slice(0, 10) ?? '-'}) and cannot be used`);
    }
    if (opId) await this.prisma.operationToolUse.create({ data: { operationId: opId, toolId, calibrationStatus: tool.calibrationStatus, usedById: userId } });
    return tool;
  }

  // ═════════════════════════════════════════════════════════ scan-to-verify

  /**
   * Scan-to-verify (FR-CP-02): the scanned serial or lot must be the item
   * the design BOM expects at this operation (or an approved alternate, or an
   * item covered by an approved deviation), released by IQC, not on hold and
   * not already fitted. Every attempt is recorded; a mismatch never installs.
   */
  async scan(user: Actor, opId: string, body: { code: string; designBomLineId?: string }) {
    requirePermission(user, 'production:execute');
    const { op, factoryId } = await this.loadOp(user, opId);
    if (op.status !== 'IN_PROGRESS') throw new ConflictException(word('Start the operation before scanning'));
    const code = (body.code ?? '').trim();
    if (!code) throw new BadRequestException(word('Nothing scanned'));
    const order = await this.prisma.productionOrder.findUniqueOrThrow({ where: { id: op.panel.productionOrderId } });
    const lines = order.designBomId
      ? await this.prisma.designBomLine.findMany({ where: { designBomId: order.designBomId, operationCode: op.opNo }, include: { item: true } })
      : [];

    const reject = async (reason: ScanRejectReason, said: Said, extra: { inventoryUnitId?: string; expectedItemId?: string; lineId?: string } = {}) => {
      const message = said.message;
      const ev = await this.prisma.scanEvent.create({
        data: { factoryId, stationId: op.stationId, panelId: op.panelId, operationId: op.id, designBomLineId: extra.lineId, scannedCode: code, inventoryUnitId: extra.inventoryUnitId, expectedItemId: extra.expectedItemId, result: 'REJECTED', rejectReason: reason, message, userId: user.id },
      });
      if (reason === 'WRONG_ITEM' || reason === 'WRONG_RATING') {
        this.core.emit('swg.scan.rejected', { factoryId, title: `Wrong part blocked on ${op.panel.serialNo}`, message, link: `/station/traveler/${op.panelId}` });
      }
      return { result: 'REJECTED' as const, reason, message, i18n: said.i18n, scanEventId: ev.id };
    };

    const raw = code.replace(/^SWG360:(IU|L):/i, '');
    const unit = await this.prisma.inventoryUnit.findFirst({
      where: { factoryId, OR: [{ serialNo: raw }, { lotNo: raw }] },
      include: { item: { include: { itemClass: true } }, holds: { where: { status: 'ACTIVE' } } },
    });
    if (!unit) return reject('UNKNOWN_SERIAL', say`${raw} is not a received serial or lot`);

    // Open lines of this operation, the one picked on screen first.
    const remaining: typeof lines = [];
    for (const l of lines) {
      const inst = await this.prisma.installedComponent.aggregate({ where: { panelId: op.panelId, designBomLineId: l.id, removedAt: null }, _sum: { quantity: true } });
      if (Number(inst._sum.quantity ?? 0) < Number(l.quantity)) remaining.push(l);
    }
    remaining.sort((a, b) => a.lineNo - b.lineNo);
    if (!remaining.length) return reject('NOT_IN_KIT', say`Nothing left to fit at operation ${op.opNo}`, { inventoryUnitId: unit.id });
    // A position picked on the screen is binding: the part must suit that position,
    // even if it would fit another open position of the same operation.
    if (body.designBomLineId) {
      const picked = remaining.find((l) => l.id === body.designBomLineId);
      if (!picked) {
        const done = lines.find((l) => l.id === body.designBomLineId);
        return reject('NOT_IN_KIT', done ? say`${done.position ?? 'Line ' + done.lineNo} is already fitted` : word('That position is not part of this operation'), { inventoryUnitId: unit.id });
      }
      remaining.splice(0, remaining.length, picked);
    }

    let line = remaining.find((l) => l.itemId === unit.itemId);
    let deviationId: string | undefined;
    if (!line) {
      const alts = await this.prisma.itemAlternate.findMany({ where: { alternateId: unit.itemId, itemId: { in: remaining.map((l) => l.itemId) } } });
      line = remaining.find((l) => alts.some((a) => a.itemId === l.itemId));
    }
    if (!line) {
      const dev = await this.prisma.deviation.findFirst({
        where: { factoryId, status: 'APPROVED', alternateItemId: unit.itemId, itemId: { in: remaining.map((l) => l.itemId) }, OR: [{ panelId: op.panelId }, { productionOrderId: order.id }], AND: [{ OR: [{ validUntil: null }, { validUntil: { gt: new Date() } }] }] },
      });
      if (dev) { line = remaining.find((l) => l.itemId === dev.itemId); deviationId = dev.id; }
    }
    if (!line) {
      const expected = remaining.find((l) => l.item.itemClassId && l.item.itemClassId === unit.item.itemClassId) ?? remaining[0];
      const sameClass = expected.item.itemClassId && expected.item.itemClassId === unit.item.itemClassId;
      const want = `${expected.item.itemNo} ${expected.item.description}`;
      const where = expected.position ?? `line ${expected.lineNo}`;
      const got = `${unit.item.itemNo} ${unit.item.description}`;
      return reject(sameClass ? 'WRONG_RATING' : 'WRONG_ITEM',
        sameClass && expected.item.ratingA !== unit.item.ratingA
          ? say`Expected ${want} at ${where}; scanned ${got} (${unit.item.ratingA ?? '?'} A scanned, ${expected.item.ratingA ?? '?'} A required)`
          : say`Expected ${want} at ${where}; scanned ${got}`,
        { inventoryUnitId: unit.id, expectedItemId: expected.itemId, lineId: expected.id });
    }

    if (unit.status === 'INSTALLED' || unit.status === 'CONSUMED') return reject('ALREADY_INSTALLED', say`${raw} is already fitted in another panel`, { inventoryUnitId: unit.id, expectedItemId: line.itemId, lineId: line.id });
    if (unit.status === 'ON_HOLD' || unit.holds.length) return reject('ON_HOLD', unit.holds[0] ? say`${raw} is on hold (${unit.holds[0].holdNo})` : say`${raw} is on hold`, { inventoryUnitId: unit.id, expectedItemId: line.itemId, lineId: line.id });
    // A hold on the item holds every lot and serial of it (BR-12).
    const held = await this.core.materialHold(factoryId, unit);
    if (held) return reject('ON_HOLD', say`${unit.item.itemNo} is on hold (${held.holdNo}): no lot or serial of it can be fitted until quality releases it`, { inventoryUnitId: unit.id, expectedItemId: line.itemId, lineId: line.id });
    if (unit.status === 'QUARANTINE' || unit.iqcStatus === 'PENDING' || unit.iqcStatus === 'FAILED') return reject('IQC_PENDING', say`${raw} has not been released by incoming inspection (${word(unit.iqcStatus)})`, { inventoryUnitId: unit.id, expectedItemId: line.itemId, lineId: line.id });
    if (unit.status === 'REJECTED' || unit.status === 'SCRAPPED') return reject('ON_HOLD', say`${raw} is ${word(unit.status.toLowerCase())}`, { inventoryUnitId: unit.id, expectedItemId: line.itemId, lineId: line.id });
    if (unit.expiryDate && unit.expiryDate < new Date()) return reject('EXPIRED_CERT', say`${raw} expired on ${unit.expiryDate.toISOString().slice(0, 10)}`, { inventoryUnitId: unit.id, expectedItemId: line.itemId, lineId: line.id });

    const qty = unit.serialNo ? 1 : Number(line.quantity);
    if (!unit.serialNo && Number(unit.remainingQty) < qty) return reject('NOT_IN_KIT', say`Lot ${raw} has ${String(unit.remainingQty)} left, ${qty} needed`, { inventoryUnitId: unit.id, expectedItemId: line.itemId, lineId: line.id });

    const ev = await this.prisma.scanEvent.create({
      data: { factoryId, stationId: op.stationId, panelId: op.panelId, operationId: op.id, designBomLineId: line.id, scannedCode: code, inventoryUnitId: unit.id, expectedItemId: line.itemId, result: 'ACCEPTED', message: `${unit.item.itemNo} fitted at ${line.position ?? 'line ' + line.lineNo}`, userId: user.id, deviationId },
    });
    const inst = await this.prisma.installedComponent.create({
      data: { factoryId, panelId: op.panelId, operationId: op.id, designBomLineId: line.id, position: line.position, itemId: unit.itemId, inventoryUnitId: unit.id, quantity: String(qty), installedById: user.id },
    });
    const left = Number(unit.remainingQty) - qty;
    await this.prisma.inventoryUnit.update({
      where: { id: unit.id },
      data: unit.serialNo ? { status: 'INSTALLED', remainingQty: '0' } : { remainingQty: String(left), status: left <= 0 ? 'CONSUMED' : unit.status },
    });
    await this.core.ledger({ factoryId, type: 'ISSUE_TO_WIP', itemId: unit.itemId, inventoryUnitId: unit.id, quantity: qty, fromLocationId: unit.locationId, productionOrderId: order.id, panelId: op.panelId, reference: `${op.panel.serialNo} ${line.position ?? ''}`.trim(), userId: user.id });
    await this.core.edge(factoryId, 'INVENTORY_UNIT', unit.id, 'PANEL', op.panelId, 'INSTALLED_IN', ev.id);
    return { result: 'ACCEPTED' as const, message: ev.message, i18n: say`${unit.item.itemNo} fitted at ${line.position ?? `${line.lineNo}`}`.i18n, scanEventId: ev.id, installedId: inst.id, line: { id: line.id, position: line.position, itemNo: line.item.itemNo }, deviationId };
  }

  // ═════════════════════════════════════════════════════════ torque

  /**
   * Torque per joint (FR-CP-08): the tool must be in calibration; a value
   * outside tolerance fails and the joint must be re-torqued. The latest
   * attempt per joint decides whether the operation can complete.
   */
  async torque(user: Actor, opId: string, body: { jointRef: string; targetNm: number; actualNm: number; toleranceP?: number; toolId?: string; source?: string; checklistRef?: string }) {
    requirePermission(user, 'production:execute');
    const { op, factoryId } = await this.loadOp(user, opId);
    if (op.status !== 'IN_PROGRESS') throw new ConflictException(word('Start the operation first'));
    if (!body.jointRef || body.targetNm == null || body.actualNm == null) throw new BadRequestException(word('Joint, target and actual torque are required'));
    // PX-10/PX-12: in the client flow every value comes from a calibrated wrench (Q13: manual entry).
    if (op.clientStep && !body.toolId) throw new BadRequestException(word('Select the torque wrench used'));
    if (body.toolId) await this.assertToolUsable(factoryId, body.toolId, op.id, user.id);
    const tol = body.toleranceP ?? 10;
    const lo = body.targetNm * (1 - tol / 100);
    const hi = body.targetNm * (1 + tol / 100);
    const result = judge(body.actualNm, lo, hi);
    const attempt = (await this.prisma.torqueRecord.count({ where: { panelId: op.panelId, jointRef: body.jointRef } })) + 1;
    const rec = await this.prisma.torqueRecord.create({
      data: { factoryId, panelId: op.panelId, operationId: op.id, jointRef: body.jointRef, targetNm: body.targetNm, toleranceP: tol, actualNm: body.actualNm, result, attempt, toolId: body.toolId, performedById: user.id, source: body.source ?? 'MANUAL', checklistRef: body.checklistRef },
    });
    let ncrNo: string | undefined;
    if (result === 'FAIL') {
      this.core.emit('swg.torque.failed', { factoryId, title: `Torque out of tolerance on ${op.panel.serialNo}`, message: `${body.jointRef}: ${body.actualNm} Nm, target ${body.targetNm} Nm ±${tol}%`, link: `/station/traveler/${op.panelId}` });
      // PX-14: repeated failure on the same joint escalates to quality as an NCR.
      const recent = await this.prisma.torqueRecord.findMany({ where: { panelId: op.panelId, jointRef: body.jointRef }, orderBy: { createdAt: 'desc' }, take: 3 });
      if (recent.length === 3 && recent.every((r) => r.result === 'FAIL')) {
        const ncr = await this.quality.openNcr(user, { source: 'IN_PROCESS', severity: 'MAJOR', title: `${op.panel.serialNo} joint ${body.jointRef}: torque failed 3 times`, description: recent.map((r) => `${r.actualNm} Nm`).join(', ') + ` against ${body.targetNm} Nm ±${tol}%`, panelId: op.panelId, operationId: op.id, hold: false });
        ncrNo = ncr.ncrNo;
      }
    }
    return { ...rec, window: [round1(lo), round1(hi)], ncrNo };
  }

  /**
   * Wiring and interconnection verification (UC-034..UC-040, WC-02, PX-03..PX-08): one
   * record per wire or link, by circuit type; a failure is reported and blocks completion.
   */
  async wiringCheck(user: Actor, opId: string, body: { wireNo: string; result: 'PASS' | 'FAIL'; markerOk?: boolean; note?: string; circuitType?: WiringCircuitType }) {
    requirePermission(user, 'production:execute');
    const { op, factoryId } = await this.loadOp(user, opId);
    const order = await this.prisma.productionOrder.findUniqueOrThrow({ where: { id: op.panel.productionOrderId } });
    const wl = order.designBomId ? await this.prisma.wireListLine.findFirst({ where: { designBomId: order.designBomId, wireNo: body.wireNo } }) : null;
    const markerOk = body.markerOk ?? true;
    const result = body.result === 'PASS' && !markerOk ? 'FAIL' : body.result;
    const rec = await this.prisma.wiringCheckRecord.create({
      data: { factoryId, panelId: op.panelId, operationId: op.id, wireListLineId: wl?.id, wireNo: body.wireNo, result, markerOk, checkedById: user.id, note: body.note, circuitType: body.circuitType ?? 'CONTROL' },
    });
    if (result === 'FAIL') {
      this.core.emit('swg.wiring.failed', { factoryId, title: `${op.panel.serialNo}: ${(body.circuitType ?? 'CONTROL').toLowerCase().replace('_', ' ')} ${body.wireNo} failed`, message: body.note ?? (markerOk ? 'Continuity or termination fault' : 'Wire marker wrong or missing'), link: `/station/traveler/${op.panelId}` });
    }
    return rec;
  }

  // ═════════════════════════════════════════════════════════ andon

  /**
   * Call for help from a station. Anyone who works at a station may call; the
   * unit and step the person is on travel with the call when the tablet sends them.
   */
  async andon(user: Actor, body: { stationId: string; reasonCodeId: string; panelId?: string; operationId?: string; note?: string }) {
    if (!can(user, 'station:operate') && !can(user, 'production:execute')) requirePermission(user, 'station:operate');
    const factoryId = factoryOf(user);
    if (!body.stationId) throw new BadRequestException(word('Choose the station you are calling from'));
    const st = await this.prisma.station.findFirst({ where: { id: body.stationId, factoryId } });
    if (!st) throw new NotFoundException(word('Station not found'));
    const reason = await this.prisma.reasonCode.findFirst({ where: { id: body.reasonCodeId, factoryId } });
    if (!reason) throw new NotFoundException(word('Reason not found'));
    // The same person calling again for the same cause at the same station is the same call.
    const same = await this.prisma.andonCall.findFirst({ where: { factoryId, stationId: st.id, reasonCodeId: reason.id, raisedById: user.id, status: { in: ['OPEN', 'ACKNOWLEDGED'] } } });
    if (same) throw new ConflictException(say`You already called for help for this reason at ${st.code}; the call is ${word(statusWord(same.status))}`);
    const panelId = body.panelId ? (await this.prisma.panelUnit.findFirst({ where: { id: body.panelId, factoryId }, select: { id: true } }))?.id : undefined;
    const operationId = body.operationId ? (await this.prisma.panelOperation.findFirst({ where: { id: body.operationId, factoryId }, select: { id: true } }))?.id : undefined;
    const call = await this.prisma.andonCall.create({ data: { factoryId, stationId: st.id, panelId, operationId, reasonCodeId: reason.id, raisedById: user.id, note: body.note } });
    this.core.emit('swg.andon.raised', { factoryId, title: `Andon at ${st.code}: ${reason.name}`, message: body.note ?? reason.name, link: '/shop-floor' });
    return call;
  }

  /**
   * Answer a call: whoever comes to help acknowledges it (supervisors, leaders,
   * quality, stores, maintenance), and resolves it once the problem is gone. The
   * person who called may resolve their own call too, when it sorted itself out.
   */
  async andonAction(user: Actor, id: string, action: 'acknowledge' | 'resolve') {
    const factoryId = factoryOf(user);
    if (action !== 'acknowledge' && action !== 'resolve') throw new BadRequestException(word('Acknowledge or resolve'));
    const call = await this.prisma.andonCall.findFirst({ where: { id, factoryId }, include: { station: { select: { code: true } } } });
    if (!call) throw new NotFoundException(word('Andon call not found'));
    const own = call.raisedById === user.id;
    const helper = ['production:write', 'production:approve', 'workforce:write', 'quality:write', 'materials:write', 'equipment:write'].some((p) => can(user, p));
    if (!helper && !(own && action === 'resolve')) requirePermission(user, 'production:write');
    if (call.status === 'RESOLVED') throw new ConflictException(word('This call is already resolved'));
    if (action === 'acknowledge' && call.status !== 'OPEN') throw new ConflictException(word('Somebody already answered this call'));
    if (action === 'acknowledge' && own) throw new ConflictException(word('The person who called cannot answer their own call'));
    const data: Prisma.AndonCallUpdateInput = action === 'acknowledge'
      ? { status: 'ACKNOWLEDGED', acknowledgedBy: { connect: { id: user.id } }, acknowledgedAt: new Date() }
      : { status: 'RESOLVED', resolvedAt: new Date(), ...(call.acknowledgedById ? {} : { acknowledgedBy: { connect: { id: user.id } }, acknowledgedAt: new Date() }) };
    const r = await this.prisma.andonCall.update({ where: { id }, data });
    this.core.emit('swg.andon.changed', { factoryId, title: 'Andon', message: action, data: { stationCode: call.station.code } });
    return r;
  }

  /**
   * The calls the signed-in person made: every open one, and those answered
   * today, with who answered and when. The tablet shows them so the caller
   * knows help is coming.
   */
  async myAndon(user: Actor) {
    const factoryId = factoryOf(user);
    const since = new Date(Date.now() - 12 * 3_600_000);
    const calls = await this.prisma.andonCall.findMany({
      where: { factoryId, raisedById: user.id, OR: [{ status: { in: ['OPEN', 'ACKNOWLEDGED'] } }, { resolvedAt: { gte: since } }] },
      include: {
        station: { select: { code: true, name: true, nameAr: true } },
        reasonCode: { select: { code: true, name: true, nameAr: true } },
        acknowledgedBy: { select: { name: true, nameAr: true } },
        panel: { select: { id: true, serialNo: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    return calls.map((c) => ({
      id: c.id, status: c.status, createdAt: c.createdAt, acknowledgedAt: c.acknowledgedAt, resolvedAt: c.resolvedAt, note: c.note,
      station: c.station, reason: c.reasonCode, answeredBy: c.acknowledgedBy, panel: c.panel,
    }));
  }

  /** Orders with progress for the planning board. */
  async orders(user: Actor) {
    const factoryId = factoryOf(user);
    const orders = await this.prisma.productionOrder.findMany({
      where: { factoryId, deletedAt: null, status: { notIn: ['CANCELLED'] } },
      include: {
        salesOrderLine: { include: { salesOrder: { include: { project: { include: { customer: true } } } } } },
        family: true,
        panelUnits: { include: { panelOperations: { select: { status: true, stdMinutes: true } } } },
      },
      orderBy: [{ priority: 'asc' }, { plannedEnd: 'asc' }],
    });
    return orders.map((o) => {
      const ops = o.panelUnits.flatMap((p) => p.panelOperations);
      const std = ops.reduce((a, x) => a + (x.stdMinutes ?? 0), 0);
      const doneStd = ops.filter((x) => x.status === 'COMPLETED').reduce((a, x) => a + (x.stdMinutes ?? 0), 0);
      const progress = std ? Math.round((doneStd / std) * 100) : 0;
      const daysLeft = o.plannedEnd ? (o.plannedEnd.getTime() - Date.now()) / 86400000 : null;
      const risk = o.status === 'COMPLETED' ? 'DONE' : daysLeft == null ? 'UNPLANNED' : daysLeft < 0 ? 'LATE' : daysLeft < 7 && progress < 70 ? 'AT_RISK' : 'ON_TRACK';
      const { panelUnits, ...rest } = o;
      return { ...rest, panels: panelUnits.map((p) => ({ id: p.id, serialNo: p.serialNo, tag: p.tag, status: p.status })), progress, risk };
    });
  }

  canSeeCost(user: Actor) { return can(user, 'workforce:cost'); }

  async newOrderNo(factoryId: string) { return nextNo(this.prisma, 'productionOrder', 'orderNo', factoryId, `WO-${String(new Date().getFullYear()).slice(2)}`); }
}

type LoadedOp = Awaited<ReturnType<ProductionService['loadOp']>>['op'];

/** A status as people say it: IN_PROGRESS -> "in progress". The web has these words in Arabic. */
function statusWord(status: string) { return status.toLowerCase().replace(/_/g, ' '); }
/** A code as a word: HOT_WORK -> "Hot work". */
function humanWord(code: string) { const w = code.toLowerCase().replace(/_/g, ' '); return w.charAt(0).toUpperCase() + w.slice(1); }
