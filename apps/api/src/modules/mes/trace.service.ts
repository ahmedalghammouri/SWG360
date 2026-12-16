import { Injectable, NotFoundException } from '@nestjs/common';

import { MesCore } from './core.service';
import { type Actor, factoryOf } from './common';

export interface TraceNode { id: string; type: string; label: string; sub?: string; status?: string }
export interface TraceEdge { from: string; to: string; label: string }

/**
 * Genealogy (FR-TR): backward trace from a panel to every part, lot,
 * supplier certificate, drawing revision, person, tool, test and NCR; forward
 * trace from a lot or serial to every panel, project, customer and shipment.
 */
@Injectable()
export class TraceService {
  constructor(private readonly core: MesCore) {}
  private get prisma() { return this.core.prisma; }

  /** Identify what a scanned or typed code is. */
  async resolve(user: Actor, code: string) {
    const factoryId = factoryOf(user);
    const c = code.trim().replace(/^SWG360:(P|IU|L):/i, '');
    const panel = await this.prisma.panelUnit.findFirst({ where: { factoryId, OR: [{ serialNo: c }, { qrCode: code.trim() }, { tag: c }] } });
    if (panel) return { kind: 'panel', id: panel.id, label: panel.serialNo };
    const unit = await this.prisma.inventoryUnit.findFirst({ where: { factoryId, OR: [{ serialNo: c }, { lotNo: c }] } });
    if (unit) return { kind: 'unit', id: unit.id, label: unit.serialNo ?? unit.lotNo };
    const order = await this.prisma.productionOrder.findFirst({ where: { factoryId, orderNo: c } });
    if (order) return { kind: 'order', id: order.id, label: order.orderNo };
    const ncr = await this.prisma.ncr.findFirst({ where: { factoryId, ncrNo: c } });
    if (ncr) return { kind: 'ncr', id: ncr.id, label: ncr.ncrNo };
    const ship = await this.prisma.shipment.findFirst({ where: { factoryId, shipmentNo: c } });
    if (ship) return { kind: 'shipment', id: ship.id, label: ship.shipmentNo };
    throw new NotFoundException(`Nothing found for ${code}`);
  }

  async backward(user: Actor, panelId: string) {
    const factoryId = factoryOf(user);
    const panel = await this.prisma.panelUnit.findFirst({
      where: { id: panelId, factoryId },
      include: {
        productionOrder: {
          include: {
            salesOrderLine: { include: { salesOrder: { include: { project: { include: { customer: true } } } } } },
            routing: true, designBom: true, itp: true, testPlan: true, family: true,
          },
        },
      },
    });
    if (!panel) throw new NotFoundException('Panel not found');

    const [components, ops, torque, wiring, runs, ncrs, holds, docsUsed, ships, dossier, ecn, locations, vision] = await Promise.all([
      this.prisma.installedComponent.findMany({
        where: { panelId },
        include: {
          item: { include: { manufacturer: true } }, installedBy: { select: { name: true } },
          inventoryUnit: {
            include: {
              supplier: true, parentLot: true,
              receiptLine: { include: { receipt: { include: { purchaseOrder: true } } } },
              inventoryUnitCertificates: { include: { certificate: true } },
            },
          },
        },
        orderBy: { installedAt: 'asc' },
      }),
      this.prisma.panelOperation.findMany({
        where: { panelId },
        include: {
          stage: true, station: true, performedBy: { select: { name: true } }, verifiedBy: { select: { name: true } },
          operationLabours: { include: { employee: { select: { name: true, employeeNo: true } } } },
          operationToolUses: { include: { tool: true } }, documentRevision: { include: { document: true } },
          checkpointResults: { include: { checkpoint: true, performedBy: { select: { name: true } }, verifiedBy: { select: { name: true } } } },
        },
        orderBy: { opNo: 'asc' },
      }),
      this.prisma.torqueRecord.findMany({ where: { panelId }, include: { tool: true, performedBy: { select: { name: true } } }, orderBy: { createdAt: 'asc' } }),
      this.prisma.wiringCheckRecord.findMany({ where: { panelId }, include: { checkedBy: { select: { name: true } } } }),
      this.prisma.testRun.findMany({ where: { panelId }, include: { testPlan: true, tester: { select: { name: true } }, testResults: { include: { testPlanItem: true, tool: true } } }, orderBy: { createdAt: 'asc' } }),
      this.prisma.ncr.findMany({ where: { panelId }, include: { reworkOrders: true, defectCode: true } }),
      this.prisma.hold.findMany({ where: { panelId } }),
      this.prisma.documentRevision.findMany({ where: { document: { salesOrderLineId: panel.productionOrder.salesOrderLineId }, status: { in: ['AFC', 'SUPERSEDED'] } }, include: { document: true } }),
      this.prisma.shippingUnitContent.findMany({ where: { panelId }, include: { shippingUnit: { include: { shipment: true } } } }),
      this.prisma.dossier.findUnique({ where: { panelId }, include: { dossierSections: { orderBy: { seq: 'asc' } } } }),
      this.prisma.ecnImpact.findMany({ where: { panelId }, include: { ecn: true } }),
      this.prisma.panelLocationEvent.findMany({ where: { panelId }, include: { area: true, station: true }, orderBy: { createdAt: 'asc' } }),
      this.prisma.visionInspection.findMany({ where: { panelId }, include: { visionFindings: true, model: true } }),
    ]);

    // Graph for the genealogy view.
    const nodes: TraceNode[] = [];
    const edges: TraceEdge[] = [];
    const add = (n: TraceNode) => { if (!nodes.some((x) => x.id === n.id)) nodes.push(n); };
    const proj = panel.productionOrder.salesOrderLine.salesOrder.project;
    add({ id: panel.id, type: 'PANEL', label: panel.serialNo, sub: panel.tag, status: panel.status });
    add({ id: panel.productionOrderId, type: 'ORDER', label: panel.productionOrder.orderNo, sub: proj.code });
    edges.push({ from: panel.productionOrderId, to: panel.id, label: 'builds' });
    add({ id: proj.id, type: 'PROJECT', label: proj.code, sub: proj.customer.name });
    edges.push({ from: proj.id, to: panel.productionOrderId, label: 'orders' });
    for (const c of components) {
      const u = c.inventoryUnit;
      const id = u?.id ?? c.id;
      add({ id, type: u?.serialNo ? 'SERIAL' : 'LOT', label: u?.serialNo ?? u?.lotNo ?? c.item.itemNo, sub: `${c.item.itemNo} ${c.position ?? ''}`.trim() });
      edges.push({ from: id, to: panel.id, label: c.position ?? 'installed' });
      if (u?.parentLot) {
        add({ id: u.parentLot.id, type: 'LOT', label: u.parentLot.lotNo ?? u.parentLot.id.slice(0, 8), sub: 'parent lot' });
        edges.push({ from: u.parentLot.id, to: id, label: 'cut from' });
      }
      if (u?.supplier) {
        add({ id: `sup-${u.supplier.id}`, type: 'SUPPLIER', label: u.supplier.name });
        edges.push({ from: `sup-${u.supplier.id}`, to: id, label: 'supplied' });
      }
    }
    for (const r of runs) {
      add({ id: r.id, type: 'TEST', label: r.runNo, sub: r.testPlan.code, status: r.status });
      edges.push({ from: panel.id, to: r.id, label: 'tested by' });
    }
    for (const n of ncrs) {
      add({ id: n.id, type: 'NCR', label: n.ncrNo, sub: n.title, status: n.status });
      edges.push({ from: panel.id, to: n.id, label: 'nonconformance' });
    }
    for (const s of ships) {
      const sh = s.shippingUnit.shipment;
      add({ id: sh.id, type: 'SHIPMENT', label: sh.shipmentNo, sub: sh.destination ?? '', status: sh.status });
      edges.push({ from: panel.id, to: sh.id, label: 'shipped in' });
    }

    const people = new Map<string, { name: string; minutes: number; ops: number[] }>();
    for (const o of ops) for (const l of o.operationLabours) {
      const p = people.get(l.employee.employeeNo) ?? { name: l.employee.name, minutes: 0, ops: [] };
      p.minutes += l.minutes ?? 0;
      if (!p.ops.includes(o.opNo)) p.ops.push(o.opNo);
      people.set(l.employee.employeeNo, p);
    }
    const tools = new Map<string, unknown>();
    for (const o of ops) for (const t of o.operationToolUses) tools.set(t.tool.assetNo, { assetNo: t.tool.assetNo, name: t.tool.name, calibrationDue: t.tool.calibrationDue, statusAtUse: t.calibrationStatus });
    for (const t of torque) if (t.tool) tools.set(t.tool.assetNo, { assetNo: t.tool.assetNo, name: t.tool.name, calibrationDue: t.tool.calibrationDue });

    return {
      panel, components, operations: ops, torque, wiring, testRuns: runs, ncrs, holds, documents: docsUsed, shipments: ships,
      dossier, ecnImpacts: ecn, locations, vision, people: [...people.entries()].map(([no, p]) => ({ employeeNo: no, ...p })), tools: [...tools.values()],
      graph: { nodes, edges },
    };
  }

  async forward(user: Actor, unitId: string) {
    const factoryId = factoryOf(user);
    const unit = await this.prisma.inventoryUnit.findFirst({
      where: { id: unitId, factoryId },
      include: { item: true, supplier: true, receiptLine: { include: { receipt: { include: { purchaseOrder: true } } } }, inventoryUnitCertificates: { include: { certificate: true } }, holds: true },
    });
    if (!unit) throw new NotFoundException('Serial or lot not found');
    const children = await this.prisma.inventoryUnit.findMany({ where: { parentLotId: unit.id } });
    const ids = [unit.id, ...children.map((c) => c.id)];
    const installs = await this.prisma.installedComponent.findMany({
      where: { inventoryUnitId: { in: ids } },
      include: {
        panel: {
          include: {
            productionOrder: { include: { salesOrderLine: { include: { salesOrder: { include: { project: { include: { customer: true } } } } } } } },
            shippingUnitContents: { include: { shippingUnit: { include: { shipment: true } } } },
          },
        },
      },
    });
    const panels = new Map<string, unknown>();
    for (const i of installs) {
      const p = i.panel;
      const proj = p.productionOrder.salesOrderLine.salesOrder.project;
      const ship = p.shippingUnitContents[0]?.shippingUnit.shipment;
      panels.set(p.id, {
        id: p.id, serialNo: p.serialNo, tag: p.tag, status: p.status, position: i.position, quantity: Number(i.quantity),
        orderNo: p.productionOrder.orderNo, project: proj.code, projectName: proj.name, customer: proj.customer.name,
        shipmentNo: ship?.shipmentNo ?? null, shipmentStatus: ship?.status ?? null, destination: ship?.destination ?? null,
      });
    }
    const txns = await this.prisma.materialTransaction.findMany({ where: { inventoryUnitId: { in: ids } }, orderBy: { createdAt: 'asc' }, include: { fromLocation: true, toLocation: true } });
    return { unit, children, panels: [...panels.values()], transactions: txns };
  }
}
