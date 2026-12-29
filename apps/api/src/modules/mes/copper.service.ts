import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Department, DowntimeKind, GatePassDirection, MaintenanceKind, OutsourceService, Prisma, ScrapKind, WasteType } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { say } from '../../common/say';
import { MesCore } from './core.service';
import { FloorService } from './floor.service';
import { type Actor, factoryOf, minutesBetween, nextNo, requirePermission, round1, can } from './common';
import { copperRoute } from './copper.route';

type Tol = { nominal?: number; tol?: number; unit?: string; label?: string };

/**
 * Copper / busbar shop (CS-01..CS-24, BB-01..BB-09, UC-045..UC-060) and the
 * machines it runs on: work orders per item number, heat traceability,
 * fabrication steps with measured values, inspection, scrap by weight,
 * chemical waste, Steel Center outsourcing and gate passes.
 */
@Injectable()
export class CopperService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: MesCore,
    private readonly floor: FloorService,
  ) {}

  private async load(user: Actor, id: string) {
    const factoryId = factoryOf(user);
    const w = await this.prisma.copperWorkOrder.findFirst({
      where: { id, factoryId },
      include: {
        copperOperations: { orderBy: { seq: 'asc' }, include: { machine: true, operator: { select: { name: true } } } },
        copperMaterialIssues: { include: { inventoryUnit: true, item: true, issuedBy: { select: { name: true } }, verifiedBy: { select: { name: true } } } },
        drawingRevision: { include: { document: true } }, materialItem: true, productionOrder: { select: { id: true, orderNo: true } }, project: { select: { code: true, name: true } },
        outsourcingRequests: { include: { supplier: true, gatePass: true }, orderBy: { createdAt: 'desc' } },
        scrapRequests: { orderBy: { createdAt: 'desc' }, include: { requestedBy: { select: { name: true } }, approvedBy: { select: { name: true } } } },
        wasteDisposalRequests: { orderBy: { createdAt: 'desc' } },
        materialRequests: { include: { materialRequestLines: { include: { item: true } } } },
        shortageItems: { include: { item: true } },
        inspections: { orderBy: { createdAt: 'desc' }, include: { inspectionResults: true, inspector: { select: { name: true } } } },
        transferToArea: true, receivedBy: { select: { name: true } },
      },
    });
    if (!w) throw new NotFoundException('Copper work order not found');
    return { w, factoryId };
  }

  // ═════════════════════════════════════════════════════════ board

  async board(user: Actor) {
    requirePermission(user, 'copper:read');
    const factoryId = factoryOf(user);
    const [orders, machines, outsourcing, scrap, waste, passes, downtime] = await Promise.all([
      this.prisma.copperWorkOrder.findMany({
        where: { factoryId, status: { not: 'CLOSED' } },
        include: { copperOperations: { select: { status: true, type: true, seq: true, name: true, nameAr: true } }, productionOrder: { select: { orderNo: true } } },
        orderBy: [{ priority: 'asc' }, { dueDate: 'asc' }],
      }),
      this.prisma.machine.findMany({ where: { factoryId, department: 'COPPER', isActive: true }, orderBy: { code: 'asc' } }),
      this.prisma.outsourcingRequest.findMany({ where: { factoryId, status: { notIn: ['CLOSED', 'CANCELLED'] } }, include: { cwo: { select: { cwoNo: true } }, supplier: { select: { name: true } } } }),
      this.prisma.scrapRequest.findMany({ where: { factoryId, status: 'REQUESTED' }, include: { cwo: { select: { cwoNo: true } }, item: { select: { itemNo: true } } } }),
      this.prisma.wasteDisposalRequest.findMany({ where: { factoryId, status: { in: ['REQUESTED', 'APPROVED'] } } }),
      this.prisma.gatePass.findMany({ where: { factoryId, status: { in: ['REQUESTED', 'APPROVED'] } }, orderBy: { createdAt: 'desc' } }),
      this.prisma.machineDowntime.findMany({ where: { factoryId, endAt: null }, include: { machine: true } }),
    ]);
    // CS-01: items still without a copper work order, for the planner.
    const candidates = await this.prisma.productionOrder.findMany({
      where: { factoryId, deletedAt: null, jobNo: { not: null }, itemNo: { not: null }, orderType: { not: 'REWORK' }, status: { notIn: ['COMPLETED', 'CLOSED', 'CANCELLED'] }, copperWorkOrders: { none: {} } },
      select: { id: true, orderNo: true, jobNo: true, itemNo: true, plannedStart: true }, orderBy: { plannedStart: 'asc' }, take: 100,
    });
    return {
      candidates,
      orders: orders.map((o) => ({ ...o, progress: o.copperOperations.length ? Math.round((o.copperOperations.filter((x) => x.status === 'COMPLETED' || x.status === 'SKIPPED').length / o.copperOperations.length) * 100) : 0, current: o.copperOperations.find((x) => x.status === 'IN_PROGRESS' || x.status === 'READY') ?? null })),
      machines, outsourcing, scrap, waste, passes, downtime,
    };
  }

  async detail(user: Actor, id: string) {
    requirePermission(user, 'copper:read');
    const { w } = await this.load(user, id);
    return w;
  }

  // ═════════════════════════════════════════════════════════ CS-01: copper WO per item

  /** CS-01: the planner raises the copper work order of an item (when ERP did not send a busbar block). */
  async generate(user: Actor, body: { productionOrderId: string; pieces?: number; finish?: string; drawingControlNo?: string; lengthMm?: number; materialItemNo?: string }) {
    requirePermission(user, 'copper:write');
    if (!body?.productionOrderId) throw new BadRequestException('Pick the work order');
    return this.generateForOrder(factoryOf(user), body.productionOrderId, body);
  }

  /**
   * One copper work order per item number (client answer Q13), identified by the
   * job and the drawing control number (Q19). The route follows the client's
   * copper task list for the finish on the drawing; the material is the copper
   * bar of the item master, in bar length.
   */
  async generateForOrder(factoryId: string, productionOrderId: string, opts: { pieces?: number; finish?: string; drawingControlNo?: string; lengthMm?: number; description?: string; materialItemNo?: string } = {}, ctx: { db?: Prisma.TransactionClient; later?: Array<() => void> } = {}) {
    const db = ctx.db ?? this.prisma;
    const emit: MesCore['emit'] = (...a) => { if (ctx.later) ctx.later.push(() => this.core.emit(...a)); else this.core.emit(...a); };
    const o = await db.productionOrder.findFirst({ where: { id: productionOrderId, factoryId }, include: { salesOrderLine: { include: { salesOrder: true } } } });
    if (!o) throw new NotFoundException('Work order not found');
    if (!o.jobNo || !o.itemNo) throw new BadRequestException('The work order has no ERP job and item number');
    const cwoNo = `CWO-${o.jobNo}-${o.itemNo}`;
    const exists = await db.copperWorkOrder.findFirst({ where: { factoryId, cwoNo } });
    if (exists) throw new ConflictException(`${cwoNo} already exists`);
    const drawing = o.salesOrderLineId
      ? await db.documentRevision.findFirst({
          where: { status: 'AFC', document: { factoryId, salesOrderLineId: o.salesOrderLineId, OR: [{ title: { contains: 'busbar', mode: 'insensitive' } }, { docNo: { endsWith: '-BB' } }] } },
          orderBy: { createdAt: 'desc' },
        })
      : null;
    // The copper bar of the drawing: named by ERP, else the bar the shop used last, else the first copper bar of the item master.
    const named = opts.materialItemNo ? await db.item.findFirst({ where: { factoryId, itemNo: opts.materialItemNo } }) : null;
    if (opts.materialItemNo && !named) throw new BadRequestException(`Unknown copper item ${opts.materialItemNo}`);
    const last = named ? null : await db.copperWorkOrder.findFirst({ where: { factoryId, materialItemId: { not: null } }, orderBy: { createdAt: 'desc' }, select: { materialItemId: true } });
    const bar = named ?? (last?.materialItemId ? await db.item.findUnique({ where: { id: last.materialItemId } }) : null) ?? (await db.item.findFirst({ where: { factoryId, itemNo: { startsWith: 'CU-' } }, orderBy: { itemNo: 'asc' } }));
    const finish = (opts.finish ?? 'TIN').toUpperCase();
    const pieces = Math.max(1, Math.round(opts.pieces ?? 24));
    const pieceMm = opts.lengthMm ?? 980;
    const route = copperRoute(finish);
    const machines = await db.machine.findMany({ where: { factoryId, code: { in: route.map((r) => r.machine).filter((m): m is string => !!m) } }, select: { id: true, code: true } });
    const machineId = new Map(machines.map((m) => [m.code, m.id]));
    const start = o.plannedStart ?? new Date();
    const w = await db.copperWorkOrder.create({
      data: {
        factoryId, cwoNo, productionOrderId: o.id, projectId: o.salesOrderLine?.salesOrder.projectId ?? null, jobNo: o.jobNo, itemNo: o.itemNo,
        drawingRevisionId: drawing?.id ?? null, drawingControlNo: opts.drawingControlNo ?? `DCN-${o.jobNo}-${o.itemNo}-BB1`,
        description: opts.description ?? `Busbar set for ${o.jobNo}M${o.itemNo}${o.salesOrderLine?.tag ? ` (${o.salesOrderLine.tag})` : ''}: main bus and droppers, ${finish.toLowerCase().replace('+', ' and ')}`,
        quantity: pieces, materialItemId: bar?.id ?? null, requiredLengthMm: pieces * pieceMm, finish, status: 'RECEIVED', priority: o.priority,
        shift: 'CU-1', plannedStart: new Date(+start - 7 * 86400000), dueDate: new Date(+start - 86400000),
        stdMinutes: route.reduce((a, r) => a + (r.std * pieces) / 10, 0),
        copperOperations: {
          create: route.map((r, i) => ({
            factoryId, seq: (i + 1) * 10, clientStep: r.step, type: r.type, name: r.name, nameAr: r.nameAr, machineId: r.machine ? machineId.get(r.machine) ?? null : null,
            status: i === 0 ? 'READY' : 'WAITING', isOutsourced: !!r.outsourced, qtyPlanned: pieces, stdMinutes: (r.std * pieces) / 10,
            parameters: r.params ? (r.params as unknown as Prisma.InputJsonValue) : undefined,
          })),
        },
      },
    });
    emit('swg.copper.received', { factoryId, title: `${cwoNo}: copper work order received`, message: `${pieces} pcs, ${finish.toLowerCase()}, drawing ${w.drawingControlNo}${drawing ? '' : ' (drawing not yet released)'}`, link: `/copper?id=${w.id}` });
    return w;
  }

  // ═════════════════════════════════════════════════════════ CS-02: drawing control

  async checkDrawing(user: Actor, id: string) {
    requirePermission(user, 'copper:write');
    const { w, factoryId } = await this.load(user, id);
    const rev = w.drawingRevision;
    const problems: string[] = [];
    if (!rev) problems.push('No fabrication drawing linked');
    else {
      if (rev.status !== 'AFC') problems.push(`Drawing ${rev.document.docNo} rev ${rev.revision} is ${rev.status}, not approved for construction`);
      const newer = await this.prisma.documentRevision.findFirst({ where: { documentId: rev.documentId, status: 'AFC', createdAt: { gt: rev.createdAt } } });
      if (newer) problems.push(`A newer approved revision ${newer.revision} exists`);
    }
    if (problems.length) {
      this.core.emit('swg.package.incomplete', { factoryId, title: `${w.cwoNo}: drawing not released`, message: problems.join('; '), link: `/copper?id=${id}` });
      throw new ConflictException({ message: 'Drawing check failed', problems });
    }
    await this.prisma.copperWorkOrder.update({ where: { id }, data: { status: 'DRAWING_CHECKED', drawingCheckedById: user.id, drawingCheckedAt: new Date() } });
    return { ok: true };
  }

  // ═════════════════════════════════════════════════════════ CS-03 / CS-04: material

  /** Request copper bars from stock (bar length, Q14); shortages go to the Short Material List. */
  async requestMaterial(user: Actor, id: string) {
    requirePermission(user, 'copper:write');
    const { w, factoryId } = await this.load(user, id);
    if (!w.materialItemId || !w.requiredLengthMm) throw new BadRequestException('Material item and required bar length are needed');
    if (w.status === 'RECEIVED') throw new ConflictException('Check the drawing revision first (CS-02)');
    const stock = await this.prisma.inventoryUnit.aggregate({
      where: { factoryId, itemId: w.materialItemId, status: { in: ['AVAILABLE', 'RESERVED'] }, iqcStatus: { in: ['PASSED', 'NOT_REQUIRED', 'CONCESSION'] } },
      _sum: { remainingQty: true },
    });
    // Copper stock is kept in metres of bar; the work order needs millimetres.
    const availableMm = Number(stock._sum.remainingQty ?? 0) * 1000;
    const mrNo = await nextNo(this.prisma, 'materialRequest', 'mrNo', factoryId, 'MR-C');
    const enough = availableMm >= w.requiredLengthMm;
    const req = await this.prisma.materialRequest.create({
      data: {
        factoryId, mrNo, copperWorkOrderId: id, warehouse: 'COPPER', status: enough ? 'CONFIRMED' : 'PARTIAL', confirmedById: user.id, confirmedAt: new Date(),
        materialRequestLines: { create: [{ itemId: w.materialItemId, requiredQty: String(w.requiredLengthMm / 1000), availability: enough ? 'AVAILABLE' : availableMm > 0 ? 'PARTIAL' : 'NO_STOCK', confirmedQty: String(Math.min(availableMm, w.requiredLengthMm) / 1000), reservedQty: String(Math.min(availableMm, w.requiredLengthMm) / 1000) }] },
      },
      include: { materialRequestLines: true },
    });
    if (!enough) {
      const short = (w.requiredLengthMm - availableMm) / 1000;
      await this.prisma.shortageItem.create({ data: { factoryId, copperWorkOrderId: id, requestLineId: req.materialRequestLines[0].id, itemId: w.materialItemId, warehouse: 'COPPER', requiredQty: String(w.requiredLengthMm / 1000), availableQty: String(availableMm / 1000), shortQty: String(round1(short)) } });
      await this.prisma.copperWorkOrder.update({ where: { id }, data: { status: 'MATERIAL_SHORT' } });
      this.core.emit('swg.material.shortage', { factoryId, title: `${w.cwoNo}: copper short ${round1(short)} m`, message: `${w.materialItem?.itemNo} needed for ${w.description}`, link: `/copper?id=${id}` });
      return { ok: true, mrNo, short: round1(short) };
    }
    await this.prisma.copperWorkOrder.update({ where: { id }, data: { status: 'MATERIAL_READY' } });
    return { ok: true, mrNo, short: 0 };
  }

  /** BB-02: the storekeeper issues bars from a lot; the ledger records the issue to WIP. */
  async issueMaterial(user: Actor, id: string, body: { code: string; lengthMm: number; barCount?: number }) {
    requirePermission(user, 'materials:write');
    const { w, factoryId } = await this.load(user, id);
    if (!['MATERIAL_READY', 'IN_PROGRESS'].includes(w.status)) throw new ConflictException(`Copper WO is ${w.status}; material is not ready`);
    const unit = await this.prisma.inventoryUnit.findFirst({ where: { factoryId, OR: [{ lotNo: body.code }, { serialNo: body.code }] } });
    if (!unit) throw new NotFoundException(`No copper lot ${body.code}`);
    if (unit.itemId !== w.materialItemId) throw new ConflictException(`Lot ${body.code} is a different copper section than the drawing requires`);
    if (!['AVAILABLE', 'RESERVED', 'ISSUED'].includes(unit.status) || !['PASSED', 'NOT_REQUIRED', 'CONCESSION'].includes(unit.iqcStatus)) throw new ConflictException(`Lot ${body.code} is ${unit.status} / IQC ${unit.iqcStatus}`);
    // A hold on the lot or on the copper section itself stops the issue (BR-12).
    const held = await this.core.materialHold(factoryId, unit);
    if (held) throw new ConflictException(say`Lot ${body.code} is on hold (${held.holdNo}): it cannot be issued until quality releases it`);
    const metres = body.lengthMm / 1000;
    if (Number(unit.remainingQty) < metres) throw new ConflictException(`Lot ${body.code} has only ${unit.remainingQty} m left`);
    const issue = await this.prisma.copperMaterialIssue.create({ data: { factoryId, cwoId: id, inventoryUnitId: unit.id, itemId: unit.itemId, heatNo: unit.heatNo, batchNo: unit.lotNo, barCount: body.barCount ?? 1, lengthMm: body.lengthMm, issuedById: user.id } });
    await this.prisma.inventoryUnit.update({ where: { id: unit.id }, data: { remainingQty: String(Number(unit.remainingQty) - metres) } });
    await this.core.ledger({ factoryId, type: 'ISSUE_TO_WIP', itemId: unit.itemId, quantity: metres, inventoryUnitId: unit.id, productionOrderId: w.productionOrderId, reference: w.cwoNo, userId: user.id });
    return issue;
  }

  /** BB-03: the operator confirms the heat number on the bar before cutting. */
  async verifyHeat(user: Actor, issueId: string, body: { heatNo: string }) {
    requirePermission(user, 'copper:execute');
    const factoryId = factoryOf(user);
    const issue = await this.prisma.copperMaterialIssue.findFirst({ where: { id: issueId, factoryId }, include: { cwo: true } });
    if (!issue) throw new NotFoundException('Issue not found');
    if (!issue.heatNo) throw new ConflictException('The issued lot has no heat number on record; quality must confirm traceability');
    if ((body.heatNo ?? '').trim().toUpperCase() !== issue.heatNo.toUpperCase()) {
      this.core.emit('swg.scan.rejected', { factoryId, title: `${issue.cwo.cwoNo}: heat number mismatch`, message: `Bar shows ${body.heatNo}, issued lot is heat ${issue.heatNo}`, link: `/copper?id=${issue.cwoId}` });
      throw new ConflictException(`Heat number ${body.heatNo} does not match the issued lot (${issue.heatNo})`);
    }
    await this.prisma.copperMaterialIssue.update({ where: { id: issueId }, data: { verifiedById: user.id, verifiedAt: new Date() } });
    if (issue.inventoryUnitId) await this.core.edge(factoryId, 'INVENTORY_UNIT', issue.inventoryUnitId, 'PRODUCTION_ORDER', issue.cwo.productionOrderId ?? issue.cwoId, 'CONSUMED_BY');
    return { ok: true };
  }

  // ═════════════════════════════════════════════════════════ CS-07..CS-19: operations

  async startOp(user: Actor, opId: string, body: { machineId?: string }) {
    requirePermission(user, 'copper:execute');
    const factoryId = factoryOf(user);
    const op = await this.prisma.copperOperation.findFirst({ where: { id: opId, factoryId }, include: { cwo: { include: { copperOperations: true, copperMaterialIssues: true } } } });
    if (!op) throw new NotFoundException('Operation not found');
    const w = op.cwo;
    if (!['MATERIAL_READY', 'IN_PROGRESS'].includes(w.status)) throw new ConflictException(`Copper WO is ${w.status}`);
    if (!['READY', 'PAUSED', 'WAITING'].includes(op.status)) throw new ConflictException(`Step is ${op.status}`);
    const before = w.copperOperations.filter((o) => o.seq < op.seq && o.status !== 'COMPLETED' && o.status !== 'SKIPPED');
    if (before.length) throw new ConflictException(`Previous step ${before[0].seq} ${before[0].name} is not complete`);
    if (['CUT', 'PUNCH', 'DRILL', 'BEND'].includes(op.type) && !w.copperMaterialIssues.some((i) => i.verifiedAt)) throw new ConflictException('Copper material traceability (heat number) is not verified (BB-03)');
    await this.floor.assertReady(user, { copperOperationId: op.id, cwoId: w.id });
    const machineId = body.machineId ?? op.machineId;
    if (machineId) {
      const m = await this.prisma.machine.findFirst({ where: { id: machineId, factoryId } });
      if (m?.status === 'DOWN' || m?.status === 'MAINTENANCE') throw new ConflictException(`${m.name} is ${m.status.toLowerCase()}`);
      if (m) await this.prisma.machine.update({ where: { id: m.id }, data: { status: 'RUNNING' } });
    }
    await this.prisma.copperOperation.update({ where: { id: opId }, data: { status: 'IN_PROGRESS', startedAt: op.startedAt ?? new Date(), operatorId: user.id, machineId } });
    if (w.status !== 'IN_PROGRESS') await this.prisma.copperWorkOrder.update({ where: { id: w.id }, data: { status: 'IN_PROGRESS', startedAt: w.startedAt ?? new Date() } });
    return { ok: true };
  }

  /**
   * Complete a step with quantities and measured values. A value outside the
   * drawing tolerance records a non-conformance and holds the step (BB-04..06);
   * rejected pieces raise a scrap request for approval (CS-21).
   */
  async completeOp(user: Actor, opId: string, body: { qtyDone: number; qtyRejected?: number; measured?: Record<string, number>; note?: string }) {
    requirePermission(user, 'copper:execute');
    const factoryId = factoryOf(user);
    const op = await this.prisma.copperOperation.findFirst({ where: { id: opId, factoryId }, include: { cwo: true, machine: true } });
    if (!op) throw new NotFoundException('Operation not found');
    if (op.status !== 'IN_PROGRESS') throw new ConflictException(`Step is ${op.status}`);
    if (body.qtyDone == null || body.qtyDone < 0) throw new BadRequestException('Enter the completed quantity');
    const params = (op.parameters ?? {}) as Record<string, Tol>;
    const problems: string[] = [];
    for (const [k, spec] of Object.entries(params)) {
      if (spec?.nominal == null || spec.tol == null) continue;
      const v = body.measured?.[k];
      if (v == null) { problems.push(`${spec.label ?? k} not measured`); continue; }
      if (Math.abs(v - spec.nominal) > spec.tol) problems.push(`${spec.label ?? k} ${v} ${spec.unit ?? ''} outside ${spec.nominal} ± ${spec.tol}`);
    }
    const missing = problems.filter((p) => p.endsWith('not measured'));
    if (missing.length) throw new ConflictException({ message: 'Measured values are required', problems: missing });
    const outOfTol = problems.length > 0;
    const now = new Date();
    await this.prisma.copperOperation.update({
      where: { id: opId },
      data: {
        status: outOfTol ? 'BLOCKED' : 'COMPLETED', qtyDone: body.qtyDone, qtyRejected: body.qtyRejected ?? 0, measured: (body.measured ?? null) as Prisma.InputJsonValue,
        result: outOfTol ? 'FAIL' : 'PASS', completedAt: outOfTol ? null : now, actualMinutes: round1(minutesBetween(op.startedAt ?? now, now)), note: body.note,
      },
    });
    if (op.machineId) await this.prisma.machine.update({ where: { id: op.machineId }, data: { status: 'IDLE' } });
    if ((body.qtyRejected ?? 0) > 0) {
      const requestNo = await nextNo(this.prisma, 'scrapRequest', 'requestNo', factoryId, 'SCR');
      const kgPerPiece = Number((params.weightKg as Tol | undefined)?.nominal ?? 1.2);
      await this.prisma.scrapRequest.create({ data: { factoryId, requestNo, cwoId: op.cwoId, itemId: op.cwo.materialItemId, kind: 'REJECTED_PIECE', quantity: body.qtyRejected, weightKg: round1((body.qtyRejected ?? 0) * kgPerPiece), description: `Rejected at ${op.name}`, requestedById: user.id } });
      this.core.emit('swg.scrap.requested', { factoryId, title: `${op.cwo.cwoNo}: scrap request ${requestNo}`, message: `${body.qtyRejected} piece(s) rejected at ${op.name}`, link: `/copper?id=${op.cwoId}` });
    }
    if (outOfTol) {
      const ncrNo = await nextNo(this.prisma, 'ncr', 'ncrNo', factoryId, 'NCR');
      await this.prisma.ncr.create({ data: { factoryId, ncrNo, source: 'IN_PROCESS', severity: 'MAJOR', title: `${op.cwo.cwoNo} ${op.name}: out of tolerance`, description: problems.join('; '), itemId: op.cwo.materialItemId, raisedById: user.id } });
      this.core.emit('swg.ncr.opened', { factoryId, title: `${ncrNo}: ${op.cwo.cwoNo} ${op.name}`, message: problems.join('; '), link: `/copper?id=${op.cwoId}` });
      throw new ConflictException({ message: 'Out of tolerance: non-conformance recorded, supervisor notified', problems });
    }
    const next = await this.prisma.copperOperation.findFirst({ where: { cwoId: op.cwoId, seq: { gt: op.seq }, status: 'WAITING' }, orderBy: { seq: 'asc' } });
    if (next) await this.prisma.copperOperation.update({ where: { id: next.id }, data: { status: 'READY' } });
    this.core.emit('swg.copper.step', { factoryId, title: `${op.cwo.cwoNo}: ${op.name} done`, message: `${body.qtyDone} pcs${body.qtyRejected ? `, ${body.qtyRejected} rejected` : ''}`, link: `/copper?id=${op.cwoId}` });
    if (next?.type === 'INSPECT') await this.prisma.copperWorkOrder.update({ where: { id: op.cwoId }, data: { status: 'INSPECTION' } });
    return { ok: true, next: next?.name ?? null };
  }

  // ═════════════════════════════════════════════════════════ BB-08: inspection

  async inspect(user: Actor, id: string, body: { result: 'PASS' | 'FAIL'; checks?: Array<{ key: string; label?: string; value?: number; result: 'PASS' | 'FAIL' }>; note?: string; pin?: string }) {
    requirePermission(user, 'quality:write');
    const { w, factoryId } = await this.load(user, id);
    const inspOp = w.copperOperations.find((o) => o.type === 'INSPECT');
    const before = w.copperOperations.filter((o) => o.seq < (inspOp?.seq ?? 999) && o.status !== 'COMPLETED' && o.status !== 'SKIPPED');
    if (before.length) throw new ConflictException(`Fabrication not complete: ${before.map((b) => b.name).join(', ')}`);
    const failed = body.result === 'FAIL' || (body.checks ?? []).some((c) => c.result === 'FAIL');
    await this.core.sign(user, body.pin, failed ? 'REJECTED' : 'VERIFIED', 'CopperWorkOrder', id, { cwo: w.cwoNo, checks: body.checks });
    const inspectionNo = await nextNo(this.prisma, 'inspection', 'inspectionNo', factoryId, 'INS');
    const now = new Date();
    const insp = await this.prisma.inspection.create({
      data: {
        factoryId, inspectionNo, type: 'COPPER', copperWorkOrderId: id, result: failed ? 'FAIL' : 'PASS', inspectorId: user.id, startedAt: now, completedAt: now, note: body.note,
        inspectionResults: { create: (body.checks ?? []).map((c) => ({ fieldKey: c.key, label: c.label, valueNum: c.value, result: c.result })) },
      },
    });
    if (inspOp) await this.prisma.copperOperation.update({ where: { id: inspOp.id }, data: { status: 'COMPLETED', startedAt: inspOp.startedAt ?? now, completedAt: now, result: failed ? 'FAIL' : 'PASS', operatorId: user.id, qtyDone: w.quantity } });
    await this.prisma.copperWorkOrder.update({ where: { id }, data: { status: failed ? 'REJECTED' : 'ACCEPTED', inspectedById: user.id, inspectedAt: now, inspectionResult: failed ? 'FAIL' : 'PASS', goodQty: failed ? 0 : w.quantity, reworkQty: failed ? w.quantity : w.reworkQty } });
    if (failed) {
      const ncrNo = await nextNo(this.prisma, 'ncr', 'ncrNo', factoryId, 'NCR');
      const ncr = await this.prisma.ncr.create({ data: { factoryId, ncrNo, source: 'IN_PROCESS', severity: 'MAJOR', title: `${w.cwoNo} busbars rejected at inspection`, description: body.note ?? (body.checks ?? []).filter((c) => c.result === 'FAIL').map((c) => c.label ?? c.key).join(', '), itemId: w.materialItemId, raisedById: user.id } });
      await this.prisma.inspection.update({ where: { id: insp.id }, data: { ncrId: ncr.id } });
      this.core.emit('swg.ncr.opened', { factoryId, title: `${ncrNo}: ${w.cwoNo} rejected`, message: 'Busbar inspection failed; production and quality supervisors notified', link: `/quality/ncr/${ncr.id}` });
    } else {
      const next = w.copperOperations.find((o) => o.seq > (inspOp?.seq ?? 0) && o.status === 'WAITING');
      if (next) await this.prisma.copperOperation.update({ where: { id: next.id }, data: { status: 'READY' } });
    }
    return { ok: true, result: failed ? 'FAIL' : 'PASS', inspectionNo };
  }

  /** Rework after a rejected inspection: back to the last fabrication step. */
  async rework(user: Actor, id: string, body: { fromSeq: number }) {
    requirePermission(user, 'copper:write');
    const { w } = await this.load(user, id);
    if (w.status !== 'REJECTED') throw new ConflictException('Only a rejected copper WO goes back for rework');
    for (const o of w.copperOperations.filter((x) => x.seq >= body.fromSeq)) {
      await this.prisma.copperOperation.update({ where: { id: o.id }, data: { status: o.seq === body.fromSeq ? 'READY' : 'WAITING', completedAt: null, result: null } });
    }
    await this.prisma.copperWorkOrder.update({ where: { id }, data: { status: 'IN_PROGRESS', inspectionResult: 'PENDING' } });
    return { ok: true };
  }

  /** CS-19 pack, BB-09 transfer: only accepted busbars move on; the receiving supervisor is told. */
  async pack(user: Actor, id: string) {
    requirePermission(user, 'copper:execute');
    const { w } = await this.load(user, id);
    if (w.status !== 'ACCEPTED') throw new ConflictException('Busbars must pass inspection before packing');
    const now = new Date();
    for (const o of w.copperOperations.filter((x) => x.type === 'CLEAN_BUFF' || x.type === 'PACK')) {
      if (o.status !== 'COMPLETED') await this.prisma.copperOperation.update({ where: { id: o.id }, data: { status: 'COMPLETED', startedAt: o.startedAt ?? now, completedAt: now, operatorId: user.id, qtyDone: w.quantity } });
    }
    await this.prisma.copperWorkOrder.update({ where: { id }, data: { status: 'PACKED', packedAt: now } });
    return { ok: true };
  }

  async transfer(user: Actor, id: string, body: { toAreaId?: string; quantity?: number }) {
    requirePermission(user, 'copper:execute');
    const { w, factoryId } = await this.load(user, id);
    if (!['ACCEPTED', 'PACKED'].includes(w.status) || w.inspectionResult !== 'PASS') throw new ConflictException('Only busbars that passed inspection can be transferred');
    if (body.quantity != null && body.quantity !== (w.goodQty ?? w.quantity)) throw new ConflictException(`Transfer quantity ${body.quantity} does not match the ${w.goodQty ?? w.quantity} good pieces`);
    const area = body.toAreaId ? await this.prisma.area.findFirst({ where: { id: body.toAreaId, factoryId } }) : await this.prisma.area.findFirst({ where: { factoryId, type: 'MECHANICAL' } });
    const now = new Date();
    const transferOp = w.copperOperations.find((o) => o.type === 'TRANSFER');
    if (transferOp && transferOp.status !== 'COMPLETED') await this.prisma.copperOperation.update({ where: { id: transferOp.id }, data: { status: 'COMPLETED', startedAt: transferOp.startedAt ?? now, completedAt: now, operatorId: user.id, qtyDone: w.goodQty ?? w.quantity } });
    const minutes = await this.prisma.copperOperation.aggregate({ where: { cwoId: id }, _sum: { actualMinutes: true } });
    await this.prisma.copperWorkOrder.update({ where: { id }, data: { status: 'TRANSFERRED', transferredAt: now, completedAt: now, transferToAreaId: area?.id, actualMinutes: minutes._sum.actualMinutes ?? null } });
    // Busbar sets join the genealogy of the units of the work order (job + drawing control no, Q19).
    if (w.productionOrderId) {
      const panels = await this.prisma.panelUnit.findMany({ where: { productionOrderId: w.productionOrderId } });
      for (const p of panels) {
        const serialNo = `${w.cwoNo}/${p.serialNo}`;
        const exists = await this.prisma.subAssembly.findFirst({ where: { factoryId, serialNo } });
        if (!exists) await this.prisma.subAssembly.create({ data: { factoryId, panelId: p.id, kind: 'BUSBAR_SET', serialNo, description: `${w.description} (${w.drawingControlNo ?? w.itemNo})`, completedAt: now, approvalStatus: 'APPROVED', approvedById: w.inspectedById } });
        for (const i of w.copperMaterialIssues.filter((x) => x.inventoryUnitId)) await this.core.edge(factoryId, 'INVENTORY_UNIT', i.inventoryUnitId!, 'PANEL', p.id, 'BUSBAR_OF');
      }
    }
    this.core.emit('swg.copper.transferred', { factoryId, title: `${w.cwoNo}: busbars transferred`, message: `${w.goodQty ?? w.quantity} pcs to ${area?.name ?? 'mechanical'}`, link: `/copper?id=${id}` });
    return { ok: true };
  }

  async receive(user: Actor, id: string) {
    requirePermission(user, 'production:execute');
    const { w } = await this.load(user, id);
    if (w.status !== 'TRANSFERRED') throw new ConflictException('Nothing to receive');
    await this.prisma.copperWorkOrder.update({ where: { id }, data: { receivedById: user.id, status: 'CLOSED' } });
    return { ok: true };
  }

  // ═════════════════════════════════════════════════════════ CS-17 / CS-23: outsourcing, CS-24 gate pass

  async outsource(user: Actor, id: string, body: { service: OutsourceService; qtySent: number; supplierId?: string; expectedReturnAt?: string; serialNos?: string }) {
    requirePermission(user, 'copper:write');
    const { w, factoryId } = await this.load(user, id);
    const requestNo = await nextNo(this.prisma, 'outsourcingRequest', 'requestNo', factoryId, 'OSR');
    return this.prisma.outsourcingRequest.create({
      data: { factoryId, requestNo, cwoId: w.id, supplierId: body.supplierId, isSteelCenter: !body.supplierId, service: body.service, qtySent: body.qtySent, serialNos: body.serialNos ?? `${w.jobNo} / ${w.drawingControlNo ?? w.itemNo}`, expectedReturnAt: body.expectedReturnAt ? new Date(body.expectedReturnAt) : null, requestedById: user.id },
    });
  }

  async approveOutsource(user: Actor, id: string) {
    requirePermission(user, 'copper:approve');
    const factoryId = factoryOf(user);
    const r = await this.prisma.outsourcingRequest.findFirst({ where: { id, factoryId }, include: { cwo: true, supplier: true } });
    if (!r) throw new NotFoundException('Request not found');
    if (r.status !== 'REQUESTED') throw new ConflictException(`Request is ${r.status}`);
    const passNo = await nextNo(this.prisma, 'gatePass', 'passNo', factoryId, 'GP');
    const pass = await this.prisma.gatePass.create({ data: { factoryId, passNo, direction: 'RETURNABLE_OUT', purpose: `${r.service.replace('_', ' ').toLowerCase()} for ${r.cwo?.cwoNo ?? ''}`, destination: r.isSteelCenter ? 'Steel Center' : r.supplier?.name, itemsText: `${r.qtySent} busbars, ${r.serialNos ?? ''}`, quantity: r.qtySent, requestedById: r.requestedById, status: 'APPROVED', approvedById: user.id, approvedAt: new Date() } });
    await this.prisma.outsourcingRequest.update({ where: { id }, data: { status: 'APPROVED', approvedById: user.id, gatePassId: pass.id } });
    return { ok: true, passNo };
  }

  async dispatchOutsource(user: Actor, id: string) {
    requirePermission(user, 'copper:write');
    const factoryId = factoryOf(user);
    const r = await this.prisma.outsourcingRequest.findFirst({ where: { id, factoryId } });
    if (!r) throw new NotFoundException('Request not found');
    if (r.status !== 'APPROVED') throw new ConflictException('Approve the request and its gate pass first');
    const now = new Date();
    await this.prisma.outsourcingRequest.update({ where: { id }, data: { status: 'DISPATCHED', dispatchedAt: now } });
    if (r.gatePassId) await this.prisma.gatePass.update({ where: { id: r.gatePassId }, data: { exitedAt: now } });
    if (r.cwoId) await this.prisma.copperWorkOrder.update({ where: { id: r.cwoId }, data: { status: 'AT_VENDOR' } });
    return { ok: true };
  }

  /** Return from the Steel Center: visual inspection and quantity; a shortage is reported at once (Q18). */
  async returnOutsource(user: Actor, id: string, body: { qtyReturned: number; result: 'PASS' | 'FAIL'; note?: string }) {
    requirePermission(user, 'copper:write');
    const factoryId = factoryOf(user);
    const r = await this.prisma.outsourcingRequest.findFirst({ where: { id, factoryId }, include: { cwo: true } });
    if (!r) throw new NotFoundException('Request not found');
    if (r.status !== 'DISPATCHED') throw new ConflictException(`Request is ${r.status}`);
    const short = Math.max(0, r.qtySent - body.qtyReturned);
    const now = new Date();
    await this.prisma.outsourcingRequest.update({ where: { id }, data: { status: short ? 'SHORTAGE' : 'VERIFIED', returnedAt: now, qtyReturned: body.qtyReturned, inspectionResult: body.result, inspectionNote: body.note, shortageQty: short || null } });
    if (r.gatePassId) await this.prisma.gatePass.update({ where: { id: r.gatePassId }, data: { returnedAt: now, status: 'COMPLETED' } });
    if (r.cwoId) await this.prisma.copperWorkOrder.update({ where: { id: r.cwoId }, data: { status: 'IN_PROGRESS' } });
    const outOp = r.cwoId ? await this.prisma.copperOperation.findFirst({ where: { cwoId: r.cwoId, isOutsourced: true, status: { not: 'COMPLETED' } }, orderBy: { seq: 'asc' } }) : null;
    if (outOp && body.result === 'PASS') {
      await this.prisma.copperOperation.update({ where: { id: outOp.id }, data: { status: 'COMPLETED', startedAt: outOp.startedAt ?? r.dispatchedAt ?? now, completedAt: now, qtyDone: body.qtyReturned, result: 'PASS' } });
      const next = await this.prisma.copperOperation.findFirst({ where: { cwoId: r.cwoId!, seq: { gt: outOp.seq }, status: 'WAITING' }, orderBy: { seq: 'asc' } });
      if (next) await this.prisma.copperOperation.update({ where: { id: next.id }, data: { status: 'READY' } });
    }
    if (short || body.result === 'FAIL') {
      this.core.emit('swg.outsourcing.shortage', { factoryId, title: `${r.requestNo}: ${short ? `${short} pcs short` : 'failed return inspection'}`, message: `${r.cwo?.cwoNo ?? ''} back from ${r.isSteelCenter ? 'Steel Center' : 'vendor'}`, link: `/copper?id=${r.cwoId}` });
    }
    return { ok: true, short };
  }

  async gatePass(user: Actor, body: { direction: GatePassDirection; purpose: string; destination?: string; itemsText: string; quantity?: number; vehicleNo?: string; driverName?: string }) {
    requirePermission(user, 'copper:write');
    const factoryId = factoryOf(user);
    const passNo = await nextNo(this.prisma, 'gatePass', 'passNo', factoryId, 'GP');
    return this.prisma.gatePass.create({ data: { factoryId, passNo, ...body, requestedById: user.id } });
  }

  async decideGatePass(user: Actor, id: string, body: { action: 'APPROVE' | 'REJECT' | 'EXIT' | 'RETURN' }) {
    // Approval by the production manager; the gate (warehouse or copper shop) records exit and return.
    if (body.action === 'APPROVE' || body.action === 'REJECT') requirePermission(user, 'copper:approve');
    else if (!can(user, 'materials:write')) requirePermission(user, 'copper:write');
    const factoryId = factoryOf(user);
    const g = await this.prisma.gatePass.findFirst({ where: { id, factoryId } });
    if (!g) throw new NotFoundException('Gate pass not found');
    const now = new Date();
    const data: Prisma.GatePassUpdateInput =
      body.action === 'APPROVE' ? { status: 'APPROVED', approvedBy: { connect: { id: user.id } }, approvedAt: now }
      : body.action === 'REJECT' ? { status: 'REJECTED', approvedBy: { connect: { id: user.id } }, approvedAt: now }
      : body.action === 'EXIT' ? { exitedAt: now, ...(g.direction === 'OUT' ? { status: 'COMPLETED' } : {}) }
      : { returnedAt: now, status: 'COMPLETED' };
    if (body.action === 'EXIT' && g.status !== 'APPROVED') throw new ConflictException('The gate pass is not approved');
    return this.prisma.gatePass.update({ where: { id }, data });
  }

  // ═════════════════════════════════════════════════════════ CS-21 scrap, CS-22 waste

  async requestScrap(user: Actor, body: { cwoId?: string; productionOrderId?: string; panelId?: string; itemId?: string; inventoryUnitId?: string; kind: ScrapKind; weightKg?: number; quantity?: number; reasonCodeId?: string; description?: string; department?: Department }) {
    // Copper operators raise scrap and returns; mechanical and electrical crews return excess kit material (Q20).
    if (!can(user, 'copper:execute') && !can(user, 'production:execute')) requirePermission(user, 'copper:execute');
    const factoryId = factoryOf(user);
    const back = body.kind === 'USABLE_OFFCUT' || body.kind === 'EXCESS_RETURN';
    if (!back && !body.weightKg) throw new BadRequestException('Scrap is recorded by weight (kg)');
    if (back && !body.weightKg && !body.quantity) throw new BadRequestException('Enter the quantity or weight returned');
    const cwo = body.cwoId ? await this.prisma.copperWorkOrder.findFirst({ where: { id: body.cwoId, factoryId } }) : null;
    if (body.cwoId && !cwo) throw new NotFoundException('Copper work order not found');
    const itemId = body.itemId ?? cwo?.materialItemId ?? undefined;
    if (back && !itemId) throw new BadRequestException('Say which item is returned');
    const requestNo = await nextNo(this.prisma, 'scrapRequest', 'requestNo', factoryId, back ? 'RTN' : 'SCR');
    const { department, ...rest } = body;
    const r = await this.prisma.scrapRequest.create({ data: { factoryId, requestNo, ...rest, itemId, productionOrderId: body.productionOrderId ?? cwo?.productionOrderId ?? undefined, department: cwo ? 'COPPER' : department ?? 'MECHANICAL', requestedById: user.id } });
    if (back) {
      this.core.emit('swg.return.requested', { factoryId, title: `Return to stock ${requestNo}: quality check needed`, message: `${body.kind.replace('_', ' ').toLowerCase()} ${body.quantity ?? body.weightKg ?? ''}${body.quantity ? '' : ' kg'}`, link: '/copper' });
    } else {
      this.core.emit('swg.scrap.requested', { factoryId, title: `Scrap request ${requestNo}`, message: `${body.kind.replace('_', ' ').toLowerCase()} ${body.weightKg ?? body.quantity ?? ''}${body.weightKg ? ' kg' : ''}`, link: '/copper' });
    }
    return r;
  }

  /**
   * Client answer 20: excess material and usable offcuts go back to stock only after a
   * quality check. A pass posts the return; a fail turns it into scrap for the Production Manager.
   */
  async checkReturn(user: Actor, id: string, body: { result: 'PASS' | 'FAIL'; note?: string }) {
    requirePermission(user, 'quality:write');
    const factoryId = factoryOf(user);
    const r = await this.prisma.scrapRequest.findFirst({ where: { id, factoryId }, include: { cwo: true } });
    if (!r) throw new NotFoundException('Request not found');
    if (r.kind !== 'USABLE_OFFCUT' && r.kind !== 'EXCESS_RETURN') throw new ConflictException('Only excess material and usable offcuts are checked for return to stock');
    if (r.status !== 'REQUESTED' || r.qualityResult) throw new ConflictException(`${r.requestNo} is already decided`);
    if (body.result !== 'PASS' && body.result !== 'FAIL') throw new BadRequestException('Mark pass or fail');
    const now = new Date();
    if (body.result === 'PASS') {
      const qty = r.quantity ?? round1((r.weightKg ?? 0) / 8.9);
      await this.core.ledger({ factoryId, type: 'RETURN_FROM_WIP', itemId: r.itemId!, quantity: qty, inventoryUnitId: r.inventoryUnitId, productionOrderId: r.productionOrderId ?? r.cwo?.productionOrderId, reference: r.requestNo, userId: user.id });
      await this.prisma.scrapRequest.update({ where: { id }, data: { qualityResult: 'PASS', qualityById: user.id, qualityAt: now, qualityNote: body.note, status: 'COMPLETED', postedAt: now } });
      return { ok: true, status: 'COMPLETED', returnedQty: qty };
    }
    await this.prisma.scrapRequest.update({ where: { id }, data: { qualityResult: 'FAIL', qualityById: user.id, qualityAt: now, qualityNote: body.note, kind: 'REJECTED_PIECE' } });
    this.core.emit('swg.scrap.requested', { factoryId, title: `Scrap request ${r.requestNo}`, message: `Failed the return quality check${body.note ? ': ' + body.note : ''}`, link: '/copper' });
    return { ok: true, status: 'REQUESTED', kind: 'REJECTED_PIECE' };
  }

  /** The Production Manager approves scrap (Q16); inventory is adjusted. Returns to stock go through the quality check instead (Q20). */
  async decideScrap(user: Actor, id: string, body: { approve: boolean; note?: string }) {
    requirePermission(user, 'copper:approve');
    const factoryId = factoryOf(user);
    const r = await this.prisma.scrapRequest.findFirst({ where: { id, factoryId }, include: { cwo: true } });
    if (!r) throw new NotFoundException('Scrap request not found');
    if (r.status !== 'REQUESTED') throw new ConflictException(`Request is ${r.status}`);
    if (r.kind === 'USABLE_OFFCUT' || r.kind === 'EXCESS_RETURN') throw new ConflictException('Returned material goes back to stock after the quality check, not by scrap approval');
    const now = new Date();
    await this.prisma.scrapRequest.update({ where: { id }, data: { status: body.approve ? 'APPROVED' : 'REJECTED', approvedById: user.id, approvedAt: now, decisionNote: body.note } });
    if (body.approve && r.itemId) {
      // Copper is stocked in metres: ~ 1 m of 100x10 bar weighs 8.9 kg.
      const qty = r.quantity ?? round1((r.weightKg ?? 0) / 8.9);
      await this.core.ledger({ factoryId, type: 'SCRAP', itemId: r.itemId, quantity: qty, inventoryUnitId: r.inventoryUnitId, productionOrderId: r.productionOrderId ?? r.cwo?.productionOrderId, reference: r.requestNo, userId: user.id });
      await this.prisma.scrapRequest.update({ where: { id }, data: { status: 'COMPLETED', postedAt: now } });
      if (r.cwoId) await this.prisma.copperWorkOrder.update({ where: { id: r.cwoId }, data: { scrapKg: { increment: r.weightKg ?? 0 } } });
    }
    return { ok: true };
  }

  async requestWaste(user: Actor, body: { cwoId?: string; wasteType: WasteType; quantity: number; unit?: string; sourceOperation?: string; note?: string }) {
    requirePermission(user, 'copper:execute');
    const factoryId = factoryOf(user);
    const requestNo = await nextNo(this.prisma, 'wasteDisposalRequest', 'requestNo', factoryId, 'WDR');
    const r = await this.prisma.wasteDisposalRequest.create({ data: { factoryId, requestNo, copperWorkOrderId: body.cwoId, wasteType: body.wasteType, quantity: body.quantity, unit: body.unit ?? 'L', sourceOperation: body.sourceOperation, note: body.note, requestedById: user.id } });
    this.core.emit('swg.waste.requested', { factoryId, title: `Chemical waste ${requestNo}`, message: `${body.quantity} ${body.unit ?? 'L'} ${body.wasteType.replace('_', ' ').toLowerCase()}`, link: '/copper' });
    return r;
  }

  async decideWaste(user: Actor, id: string, body: { action: 'APPROVE' | 'REJECT' | 'DISPOSED'; contractor?: string; manifestNo?: string }) {
    requirePermission(user, 'safety:write');
    const factoryId = factoryOf(user);
    const r = await this.prisma.wasteDisposalRequest.findFirst({ where: { id, factoryId } });
    if (!r) throw new NotFoundException('Request not found');
    const now = new Date();
    if (body.action === 'DISPOSED') {
      if (r.status !== 'APPROVED') throw new ConflictException('Approve the disposal first');
      if (!body.manifestNo) throw new BadRequestException('Enter the waste manifest number');
      return this.prisma.wasteDisposalRequest.update({ where: { id }, data: { status: 'COMPLETED', disposedAt: now, contractor: body.contractor ?? r.contractor, manifestNo: body.manifestNo } });
    }
    return this.prisma.wasteDisposalRequest.update({ where: { id }, data: { status: body.action === 'APPROVE' ? 'APPROVED' : 'REJECTED', approvedById: user.id, approvedAt: now, contractor: body.contractor } });
  }

  // ═════════════════════════════════════════════════════════ machines, downtime, maintenance

  async equipment(user: Actor) {
    requirePermission(user, 'equipment:read');
    const factoryId = factoryOf(user);
    const since = new Date(Date.now() - 30 * 86400000);
    const [machines, downtime, maintenance, tools] = await Promise.all([
      this.prisma.machine.findMany({ where: { factoryId, isActive: true }, include: { area: { select: { name: true, nameAr: true } } }, orderBy: [{ department: 'asc' }, { code: 'asc' }] }),
      this.prisma.machineDowntime.findMany({ where: { factoryId, startAt: { gte: since } }, include: { machine: { select: { code: true, name: true } }, reasonCode: true, reportedBy: { select: { name: true } } }, orderBy: { startAt: 'desc' }, take: 60 }),
      this.prisma.maintenanceRecord.findMany({ where: { factoryId }, include: { machine: { select: { code: true, name: true } } }, orderBy: { doneAt: 'desc' }, take: 30 }),
      this.prisma.tool.findMany({ where: { factoryId, isActive: true }, orderBy: { calibrationDue: 'asc' } }),
    ]);
    const now = Date.now();
    return {
      machines: machines.map((m) => ({ ...m, pmDueInDays: m.nextPmDue ? Math.round((+m.nextPmDue - now) / 86400000) : null })),
      downtime, maintenance,
      tools: tools.map((t) => ({ ...t, dueInDays: t.calibrationDue ? Math.round((+t.calibrationDue - now) / 86400000) : null })),
    };
  }

  async startDowntime(user: Actor, body: { machineId?: string; stationId?: string; kind: DowntimeKind; reasonCodeId?: string; note?: string; startAt?: string; expectedEndAt?: string }) {
    // Operators report a stop at the machine; supervisors and maintenance can too.
    if (!can(user, 'equipment:write')) requirePermission(user, 'production:execute');
    const factoryId = factoryOf(user);
    if (!body.machineId && !body.stationId) throw new BadRequestException('Pick a machine or a station');
    const m = body.machineId ? await this.prisma.machine.findFirst({ where: { id: body.machineId, factoryId } }) : null;
    const open = body.machineId ? await this.prisma.machineDowntime.findFirst({ where: { machineId: body.machineId, endAt: null } }) : null;
    if (open) throw new ConflictException('This machine already has an open downtime');
    // The stop may be reported after it began (up to 24 h back), e.g. when the operator was busy making the machine safe.
    const now = new Date();
    let startAt = now;
    if (body.startAt) {
      startAt = new Date(body.startAt);
      if (Number.isNaN(+startAt) || +startAt > +now + 60000 || +now - +startAt > 24 * 3600000) throw new BadRequestException('The start time must be within the last 24 hours');
    }
    // when it is expected back, if the person reporting it can say: the schedule keeps it closed until then
    let expectedEndAt: Date | null = null;
    if (body.expectedEndAt) {
      expectedEndAt = new Date(body.expectedEndAt);
      if (Number.isNaN(+expectedEndAt) || +expectedEndAt <= +now || +expectedEndAt > +now + 60 * 24 * 3600000) throw new BadRequestException('The time it is expected back must be ahead, within 60 days');
    }
    const d = await this.prisma.machineDowntime.create({ data: { factoryId, machineId: body.machineId, stationId: body.stationId, areaId: m?.areaId, kind: body.kind, reasonCodeId: body.reasonCodeId, startAt, reportedById: user.id, note: body.note, expectedEndAt } });
    if (m) await this.prisma.machine.update({ where: { id: m.id }, data: { status: body.kind === 'PLANNED' ? 'MAINTENANCE' : 'DOWN' } });
    this.core.emit(body.kind === 'BREAKDOWN' ? 'swg.machine.breakdown' : 'swg.downtime.started', { factoryId, title: `${m?.name ?? 'Station'}: ${body.kind.toLowerCase()} downtime`, message: body.note ?? '', link: '/equipment' });
    return d;
  }

  async endDowntime(user: Actor, id: string) {
    if (!can(user, 'equipment:write')) requirePermission(user, 'production:execute');
    const factoryId = factoryOf(user);
    const d = await this.prisma.machineDowntime.findFirst({ where: { id, factoryId } });
    if (!d) throw new NotFoundException('Downtime not found');
    if (d.endAt) throw new ConflictException('Downtime already closed');
    const now = new Date();
    await this.prisma.machineDowntime.update({ where: { id }, data: { endAt: now, minutes: round1(minutesBetween(d.startAt, now)) } });
    if (d.machineId) await this.prisma.machine.update({ where: { id: d.machineId }, data: { status: 'IDLE' } });
    return { ok: true };
  }

  async maintenance(user: Actor, machineId: string, body: { kind: MaintenanceKind; note?: string; performedBy?: string }) {
    requirePermission(user, 'equipment:write');
    const factoryId = factoryOf(user);
    const m = await this.prisma.machine.findFirst({ where: { id: machineId, factoryId } });
    if (!m) throw new NotFoundException('Machine not found');
    const now = new Date();
    const nextDue = m.pmIntervalDays ? new Date(+now + m.pmIntervalDays * 86400000) : null;
    await this.prisma.maintenanceRecord.create({ data: { factoryId, machineId, kind: body.kind, doneAt: now, nextDue, performedBy: body.performedBy ?? user.name ?? undefined, note: body.note } });
    await this.prisma.machine.update({ where: { id: machineId }, data: { ...(body.kind === 'PREVENTIVE' ? { lastPmAt: now, nextPmDue: nextDue } : {}), status: m.status === 'MAINTENANCE' ? 'IDLE' : m.status } });
    return { ok: true };
  }
}
