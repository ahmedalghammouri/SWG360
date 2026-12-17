import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { type Actor, factoryOf, requirePermission } from './common';

/**
 * Product genealogy as a tree, for the genealogy screen.
 *
 * Backward (a unit): unit → cells / sub-assemblies (power cell, LV box, front line,
 * door) → devices installed in each, with serial or lot → supplier, goods receipt
 * and certificates; the copper work order and the heat and batch numbers of the
 * bars it was cut from; the steps, people and tools; tests, FAT, NCRs and rework;
 * the shipment. Forward (a lot, serial or copper heat): everything built from it
 * and where it went. The client's hierarchy is parent serial > item numbers > cell
 * numbers (client answer 25); traceability is UC-075..UC-079.
 */

export type GType =
  | 'UNIT' | 'ORDER' | 'SUB' | 'PART' | 'LOT' | 'SUPPLIER' | 'RECEIPT' | 'CERT' | 'COPPER' | 'HEAT'
  | 'GROUP' | 'STEP' | 'TEST' | 'FAT' | 'NCR' | 'REWORK' | 'SHIPMENT' | 'PERSON' | 'TOOL' | 'DOC';
export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted';
export interface GNode {
  id: string;
  type: GType;
  /** The identifier shown on the node: serial, lot, number. */
  label: string;
  /** What it is, in words (English; Arabic beside it when the record has one). */
  title?: string | null;
  titleAr?: string | null;
  status?: string | null;
  tone?: Tone;
  /** Label/value pairs for the details panel. Labels are English text keys. */
  facts?: Array<[string, string | number | null]>;
  href?: string;
  collapsed?: boolean;
  children?: GNode[];
}

const SUB_TITLE: Record<string, string> = {
  POWER_CELL: 'Power cell', LV_COMPARTMENT: 'LV compartment', FRONT_LINE: 'Front line', BUSBAR_SET: 'Busbar set', DOOR: 'Door', CT_ASSEMBLY: 'CT assembly',
};
const d = (t: Date | null | undefined) => (t ? t.toISOString() : null);
const okTone = (s: string | null | undefined): Tone => {
  const v = String(s ?? '').toUpperCase();
  if (/(PASS|ACCEPT|APPROVED|CLOSED|COMPLETED|SHIPPED|DISPATCHED|DELIVERED|RELEASED|VALID|TRANSFERRED|FAT_PASSED|TESTED|OK)/.test(v)) return 'ok';
  if (/(FAIL|REJECT|OPEN|HOLD|BLOCK|OVERDUE|EXPIRED|SCRAP)/.test(v)) return 'bad';
  if (/(PROGRESS|RUNNING|PENDING|WAIT|PAUSED|PLANNED|DUE|ASSEMBLY|WIRING)/.test(v)) return 'warn';
  return 'info';
};

@Injectable()
export class GenealogyService {
  constructor(private readonly prisma: PrismaService) {}

  /** Resolve what was scanned or typed and build its tree. No code: the latest unit in work. */
  async view(user: Actor, code?: string) {
    requirePermission(user, 'trace:read');
    const factoryId = factoryOf(user);
    const recent = await this.prisma.panelUnit.findMany({
      where: { factoryId, serialNo: { not: { contains: '-' } } },
      orderBy: [{ updatedAt: 'desc' }], take: 12,
      select: { id: true, serialNo: true, tag: true, status: true },
    });
    const c = (code ?? '').trim().replace(/^SWG360:(P|IU|L):/i, '');
    let root: GNode;
    let kind: string;
    if (!c) {
      const first = recent.find((r) => !['SHIPPED', 'CLOSED'].includes(r.status)) ?? recent[0];
      if (!first) throw new NotFoundException('No units yet');
      root = await this.unitTree(factoryId, first.id, 0);
      kind = 'unit';
    } else {
      const found = await this.find(factoryId, c, code!.trim());
      kind = found.kind;
      if (found.kind === 'unit') root = await this.unitTree(factoryId, found.id, 0);
      else if (found.kind === 'lot') root = await this.lotTree(factoryId, found.id);
      else if (found.kind === 'heat') root = await this.heatTree(factoryId, found.id);
      else if (found.kind === 'order') root = await this.orderTree(factoryId, found.id);
      else root = await this.shipmentTree(factoryId, found.id);
    }
    return { kind, root, summary: summarise(root), recent };
  }

  private async find(factoryId: string, c: string, raw: string): Promise<{ kind: 'unit' | 'lot' | 'heat' | 'order' | 'shipment'; id: string }> {
    const panel = await this.prisma.panelUnit.findFirst({ where: { factoryId, OR: [{ serialNo: c }, { qrCode: raw }, { tag: c }] }, select: { id: true } });
    if (panel) return { kind: 'unit', id: panel.id };
    const sub = await this.prisma.subAssembly.findFirst({ where: { factoryId, serialNo: c }, select: { panelId: true } });
    if (sub) return { kind: 'unit', id: sub.panelId };
    const inv = await this.prisma.inventoryUnit.findFirst({ where: { factoryId, OR: [{ serialNo: c }, { lotNo: c }] }, select: { id: true } });
    if (inv) return { kind: 'lot', id: inv.id };
    const heat = await this.prisma.inventoryUnit.findFirst({ where: { factoryId, heatNo: c }, select: { id: true } })
      ?? await this.prisma.copperMaterialIssue.findFirst({ where: { factoryId, OR: [{ heatNo: c }, { batchNo: c }] }, select: { id: true } });
    if (heat) return { kind: 'heat', id: c };
    const order = await this.prisma.productionOrder.findFirst({ where: { factoryId, orderNo: c }, select: { id: true } });
    if (order) return { kind: 'order', id: order.id };
    const ncr = await this.prisma.ncr.findFirst({ where: { factoryId, ncrNo: c }, select: { panelId: true } });
    if (ncr?.panelId) return { kind: 'unit', id: ncr.panelId };
    const ship = await this.prisma.shipment.findFirst({ where: { factoryId, shipmentNo: c }, select: { id: true } });
    if (ship) return { kind: 'shipment', id: ship.id };
    throw new NotFoundException(`Nothing found for ${raw}`);
  }

  // ── backward: one unit ─────────────────────────────────────────────────
  private async unitTree(factoryId: string, panelId: string, depth: number): Promise<GNode> {
    const p = await this.prisma.panelUnit.findFirst({
      where: { id: panelId, factoryId },
      include: {
        productionOrder: { include: { family: true, salesOrderLine: { include: { salesOrder: { include: { project: { include: { customer: true } } } } } } } },
        subAssemblies: { include: { approvedBy: { select: { name: true } } }, orderBy: { serialNo: 'asc' } },
        panelUnitsAsParentPanel: { select: { id: true } },
      },
    });
    if (!p) throw new NotFoundException('Unit not found');
    const order = p.productionOrder;
    const proj = order.salesOrderLine.salesOrder.project;

    const [components, ops, runs, fats, ncrs, ships, copper] = await Promise.all([
      this.prisma.installedComponent.findMany({
        where: { panelId, removedAt: null },
        include: {
          item: { include: { manufacturer: true } }, installedBy: { select: { name: true } }, operation: { select: { opNo: true, subAssemblyId: true } },
          inventoryUnit: {
            include: {
              supplier: true, parentLot: { select: { id: true, lotNo: true, serialNo: true } },
              receiptLine: { include: { receipt: { include: { purchaseOrder: { select: { poNo: true } } } } } },
              inventoryUnitCertificates: { include: { certificate: true } },
            },
          },
        },
        orderBy: { installedAt: 'asc' },
      }),
      this.prisma.panelOperation.findMany({
        where: { panelId },
        include: {
          station: { select: { code: true } }, performedBy: { select: { name: true } },
          operationLabours: { include: { employee: { select: { id: true, name: true, employeeNo: true } } } },
          operationToolUses: { include: { tool: true } },
          documentRevision: { include: { document: { select: { docNo: true, title: true, titleAr: true } } } },
        },
        orderBy: { opNo: 'asc' },
      }),
      this.prisma.testRun.findMany({ where: { panelId }, include: { testPlan: { select: { code: true, title: true } }, tester: { select: { name: true } } }, orderBy: { createdAt: 'asc' } }),
      this.prisma.fatPanel.findMany({ where: { panelId }, include: { fat: true } }),
      this.prisma.ncr.findMany({ where: { panelId }, include: { reworkOrders: true, defectCode: { select: { code: true, name: true } } }, orderBy: { createdAt: 'asc' } }),
      this.prisma.shippingUnitContent.findMany({ where: { panelId }, include: { shippingUnit: { include: { shipment: true } } } }),
      this.prisma.copperWorkOrder.findMany({
        where: { factoryId, productionOrderId: p.productionOrderId },
        include: {
          copperMaterialIssues: { include: { inventoryUnit: { include: { supplier: true, inventoryUnitCertificates: { include: { certificate: true } } } }, item: { select: { itemNo: true, description: true } } } },
          drawingRevision: { select: { revision: true } },
        },
      }),
    ]);

    const part = (c: (typeof components)[number]): GNode => {
      const u = c.inventoryUnit;
      const kids: GNode[] = [];
      if (u?.supplier) kids.push({ id: `sup:${u.supplier.id}:${c.id}`, type: 'SUPPLIER', label: u.supplier.name, title: 'Supplier', facts: [['Code', u.supplier.code], ['Country', u.supplier.country]] });
      const rc = u?.receiptLine?.receipt;
      if (rc) kids.push({ id: `grn:${rc.id}:${c.id}`, type: 'RECEIPT', label: rc.grnNo, title: 'Goods receipt', facts: [['Purchase order', rc.purchaseOrder.poNo], ['Received', d(rc.receivedAt)], ['Delivery note', rc.deliveryNote]] });
      for (const ic of u?.inventoryUnitCertificates ?? []) kids.push({ id: `cert:${ic.certificate.id}:${c.id}`, type: 'CERT', label: ic.certificate.certNo ?? ic.certificate.type, title: 'Certificate', status: ic.certificate.type, tone: 'ok', facts: [['Type', ic.certificate.type], ['Issuer', ic.certificate.issuer], ['Issued', d(ic.certificate.issuedAt)]] });
      if (u?.parentLot) kids.push({ id: `lot:${u.parentLot.id}:${c.id}`, type: 'LOT', label: u.parentLot.lotNo ?? u.parentLot.serialNo ?? '—', title: 'Cut from lot', href: `/genealogy?code=${encodeURIComponent(u.parentLot.lotNo ?? u.parentLot.serialNo ?? '')}` });
      const code = u?.serialNo ?? u?.lotNo ?? null;
      return {
        id: `part:${c.id}`, type: 'PART', label: `${c.position ? c.position + ' · ' : ''}${c.item.itemNo}`, title: c.item.description,
        status: code ? (u?.serialNo ? 'Serial' : 'Lot') : 'Not traced', tone: code ? 'ok' : 'warn',
        facts: [['Serial', u?.serialNo ?? null], ['Lot', u?.lotNo ?? null], ['Heat number', u?.heatNo ?? null], ['Manufacturer', c.item.manufacturer?.name ?? null], ['Quantity', Number(c.quantity)], ['Step', c.operation?.opNo ?? null], ['Installed by', c.installedBy?.name ?? null], ['Installed', d(c.installedAt)]],
        href: code ? `/genealogy?code=${encodeURIComponent(code)}` : undefined,
        children: kids.length ? kids : undefined,
      };
    };
    const step = (o: (typeof ops)[number]): GNode => ({
      id: `op:${o.id}`, type: 'STEP', label: `${o.opNo}${o.clientStep ? ' · ' + o.clientStep : ''}`, title: o.name, titleAr: o.nameAr, status: o.status, tone: okTone(o.status),
      facts: [['Station', o.station?.code ?? null], ['Done by', o.performedBy?.name ?? null], ['Started', d(o.startedAt)], ['Completed', d(o.completedAt)], ['Std min', o.stdMinutes], ['Actual min', o.actualMinutes],
        ['People', [...new Set(o.operationLabours.map((l) => l.employee.name))].join(', ') || null], ['Drawing used', o.documentRevision ? `${o.documentRevision.document.docNo} rev ${o.documentRevision.revision}` : null]],
    });
    const stepsGroup = (id: string, list: typeof ops, title: string): GNode | null => {
      if (!list.length) return null;
      const done = list.filter((o) => o.status === 'COMPLETED' || o.status === 'SKIPPED').length;
      return { id, type: 'GROUP', label: `${done}/${list.length}`, title, status: done === list.length ? 'Complete' : 'In progress', tone: done === list.length ? 'ok' : 'warn', collapsed: true, children: list.map(step) };
    };

    const children: GNode[] = [];
    // Cells and sub-assemblies, each with what was fitted in it and its steps.
    for (const s of p.subAssemblies) {
      const sOps = ops.filter((o) => o.subAssemblyId === s.id);
      const opIds = new Set(sOps.map((o) => o.id));
      const kids = components.filter((c) => c.operationId && opIds.has(c.operationId)).map(part);
      const g = stepsGroup(`steps:${s.id}`, sOps, 'Steps');
      if (g) kids.push(g);
      children.push({
        id: `sub:${s.id}`, type: 'SUB', label: s.serialNo, title: SUB_TITLE[s.kind] ?? s.kind, status: s.approvalStatus, tone: okTone(s.approvalStatus),
        facts: [['Kind', SUB_TITLE[s.kind] ?? s.kind], ['Completed', d(s.completedAt)], ['Approval', s.approvalStatus], ['Approved by', s.approvedBy?.name ?? null], ['Approved', d(s.approvedAt)]],
        children: kids,
      });
    }
    const inSub = new Set(ops.filter((o) => o.subAssemblyId).map((o) => o.id));
    const loose = components.filter((c) => !c.operationId || !inSub.has(c.operationId));
    if (loose.length) children.push({ id: `parts:${p.id}`, type: 'GROUP', label: String(loose.length), title: 'Devices fitted on the unit', children: loose.map(part) });

    for (const w of copper) {
      const heats: GNode[] = w.copperMaterialIssues.map((m) => ({
        id: `heat:${m.id}`, type: 'HEAT', label: [m.heatNo, m.batchNo].filter(Boolean).join(' / ') || m.item.itemNo, title: m.item.description,
        status: m.verifiedAt ? 'Verified' : 'Not verified', tone: m.verifiedAt ? 'ok' : 'warn',
        facts: [['Heat number', m.heatNo], ['Batch', m.batchNo], ['Bars', m.barCount], ['Length mm', m.lengthMm], ['Returned mm', m.returnedLengthMm], ['Issued', d(m.issuedAt)], ['Verified', d(m.verifiedAt)], ['Supplier', m.inventoryUnit?.supplier?.name ?? null]],
        href: m.heatNo ? `/genealogy?code=${encodeURIComponent(m.heatNo)}` : undefined,
        children: (m.inventoryUnit?.inventoryUnitCertificates ?? []).map((ic) => ({ id: `cert:${ic.certificate.id}:${m.id}`, type: 'CERT' as const, label: ic.certificate.certNo ?? ic.certificate.type, title: 'Mill certificate', status: ic.certificate.type, tone: 'ok' as const })),
      }));
      children.push({
        id: `cwo:${w.id}:${p.id}`, type: 'COPPER', label: w.cwoNo, title: 'Busbars (copper work order)', status: w.status, tone: okTone(w.status),
        facts: [['Drawing control no', w.drawingControlNo], ['Drawing revision', w.drawingRevision?.revision ?? null], ['Pieces', w.quantity], ['Finish', w.finish], ['Good', w.goodQty], ['Rework', w.reworkQty], ['Scrap kg', w.scrapKg], ['Inspection', w.inspectionResult], ['Transferred', d(w.transferredAt)]],
        href: '/copper',
        children: heats,
      });
    }

    const other = ops.filter((o) => !o.subAssemblyId);
    const g = stepsGroup(`steps:${p.id}`, other, 'Unit steps');
    if (g) children.push(g);

    const proof: GNode[] = [
      ...runs.map((r): GNode => ({ id: `run:${r.id}`, type: 'TEST', label: r.runNo, title: r.testPlan.title, status: r.status, tone: okTone(r.status), href: '/test',
        facts: [['Test plan', r.testPlan.code], ['Attempt', r.attempt], ['Tester', r.tester?.name ?? null], ['Completed', d(r.completedAt)], ['Certificate', r.certificateNo]] })),
      ...fats.map((f): GNode => ({ id: `fat:${f.id}`, type: 'FAT', label: f.fat.fatNo, title: `Factory acceptance, round ${f.fat.round}`, status: f.result, tone: okTone(f.result), href: '/fat',
        facts: [['Round', f.fat.round], ['Witness', f.fat.customerWitness], ['Status', f.fat.status], ['Customer accepted', f.fat.customerAccepted == null ? null : f.fat.customerAccepted ? 'Yes' : 'No'], ['Completed', d(f.fat.completedAt)]] })),
    ];
    if (proof.length) children.push({ id: `tests:${p.id}`, type: 'GROUP', label: String(proof.length), title: 'Tests and acceptance', tone: proof.every((x) => x.tone === 'ok') ? 'ok' : 'warn', children: proof });

    if (ncrs.length) {
      children.push({
        id: `ncrs:${p.id}`, type: 'GROUP', label: String(ncrs.length), title: 'Nonconformances', tone: ncrs.some((n) => n.status !== 'CLOSED') ? 'bad' : 'ok',
        children: ncrs.map((n): GNode => ({
          id: `ncr:${n.id}`, type: 'NCR', label: n.ncrNo, title: n.title, status: n.status, tone: n.status === 'CLOSED' ? 'ok' : 'bad', href: '/quality',
          facts: [['Severity', n.severity], ['Source', n.source], ['Defect', n.defectCode ? `${n.defectCode.code} ${n.defectCode.name}` : null], ['Disposition', n.disposition], ['Closed', d(n.closedAt)]],
          children: n.reworkOrders.map((r): GNode => ({ id: `rw:${r.id}`, type: 'REWORK', label: r.reworkNo, title: r.instruction, status: r.status, tone: okTone(r.status), facts: [['Completed', d(r.completedAt)], ['Labour min', r.labourMinutes]] })),
        })),
      });
    }

    // People and tools that touched the unit.
    const people = new Map<string, { name: string; no: string; minutes: number; ops: Set<number> }>();
    for (const o of ops) for (const l of o.operationLabours) {
      const x = people.get(l.employee.id) ?? { name: l.employee.name, no: l.employee.employeeNo, minutes: 0, ops: new Set<number>() };
      x.minutes += l.minutes ?? 0; x.ops.add(o.opNo); people.set(l.employee.id, x);
    }
    if (people.size) children.push({
      id: `people:${p.id}`, type: 'GROUP', label: String(people.size), title: 'People', collapsed: true,
      children: [...people.entries()].sort((a, b) => b[1].minutes - a[1].minutes).map(([id, x]): GNode => ({ id: `per:${id}:${p.id}`, type: 'PERSON', label: x.name, title: x.no, facts: [['Minutes', Math.round(x.minutes)], ['Steps', [...x.ops].sort((a, b) => a - b).join(', ')]] })),
    });
    const tools = new Map<string, GNode>();
    for (const o of ops) for (const t of o.operationToolUses) tools.set(t.tool.id, {
      id: `tool:${t.tool.id}:${p.id}`, type: 'TOOL', label: t.tool.assetNo, title: t.tool.name, status: t.calibrationStatus, tone: okTone(t.calibrationStatus === 'VALID' ? 'VALID' : t.calibrationStatus),
      facts: [['Calibration at use', t.calibrationStatus], ['Calibration due', d(t.tool.calibrationDue)], ['Make', t.tool.make]],
    });
    if (tools.size) children.push({ id: `tools:${p.id}`, type: 'GROUP', label: String(tools.size), title: 'Tools and instruments', collapsed: true, children: [...tools.values()] });
    const docs = new Map<string, GNode>();
    for (const o of ops) if (o.documentRevision) docs.set(o.documentRevision.id, { id: `doc:${o.documentRevision.id}:${p.id}`, type: 'DOC', label: `${o.documentRevision.document.docNo} rev ${o.documentRevision.revision}`, title: o.documentRevision.document.title, titleAr: o.documentRevision.document.titleAr, status: o.documentRevision.status, tone: okTone(o.documentRevision.status === 'AFC' ? 'APPROVED' : o.documentRevision.status) });
    if (docs.size) children.push({ id: `docs:${p.id}`, type: 'GROUP', label: String(docs.size), title: 'Drawings used', collapsed: true, children: [...docs.values()] });

    for (const s of ships) {
      const sh = s.shippingUnit.shipment;
      children.push({ id: `ship:${sh.id}:${p.id}`, type: 'SHIPMENT', label: sh.shipmentNo, title: sh.destination ?? 'Shipment', status: sh.status, tone: okTone(sh.status), href: '/dispatch',
        facts: [['Destination', sh.destination], ['Carrier', sh.carrier], ['Vehicle', sh.vehicleNo], ['Dispatched', d(sh.dispatchedAt)], ['Shipping unit', s.shippingUnit.unitNo]] });
    }
    if (depth < 1) for (const k of p.panelUnitsAsParentPanel) children.push({ ...(await this.unitTree(factoryId, k.id, depth + 1)), collapsed: true });

    return {
      id: `unit:${p.id}`, type: 'UNIT', label: p.serialNo, title: p.tag, status: p.status, tone: okTone(p.status), href: `/station/traveler/${p.id}`,
      facts: [['Customer tag', p.tag], ['Order', order.orderNo], ['Job / item', p.jobNo ? `${p.jobNo} / ${p.itemNo ?? ''}` : null], ['Project', `${proj.code} ${proj.name}`], ['Customer', proj.customer.name],
        ['Product family', order.family?.name ?? null], ['Rated current A', p.ratedCurrentA], ['Short circuit kA', p.shortCircuitKa], ['Rated voltage V', p.ratedVoltageV],
        ['Started', d(p.startedAt)], ['Tested', d(p.testedAt)], ['Released', d(p.releasedAt)], ['Shipped', d(p.shippedAt)]],
      children,
    };
  }

  // ── forward: a lot or serial ───────────────────────────────────────────
  private async lotTree(factoryId: string, unitId: string): Promise<GNode> {
    const u = await this.prisma.inventoryUnit.findFirst({
      where: { id: unitId, factoryId },
      include: {
        item: true, supplier: true, holds: { where: { releasedAt: null } },
        receiptLine: { include: { receipt: { include: { purchaseOrder: { select: { poNo: true } } } } } },
        inventoryUnitCertificates: { include: { certificate: true } },
        inventoryUnitsAsParentLot: { select: { id: true } },
      },
    });
    if (!u) throw new NotFoundException('Serial or lot not found');
    const children: GNode[] = [];
    if (u.supplier) children.push({ id: `sup:${u.supplier.id}`, type: 'SUPPLIER', label: u.supplier.name, title: 'Supplier', facts: [['Code', u.supplier.code], ['Country', u.supplier.country]] });
    const rc = u.receiptLine?.receipt;
    if (rc) children.push({ id: `grn:${rc.id}`, type: 'RECEIPT', label: rc.grnNo, title: 'Goods receipt', facts: [['Purchase order', rc.purchaseOrder.poNo], ['Received', d(rc.receivedAt)]] });
    for (const ic of u.inventoryUnitCertificates) children.push({ id: `cert:${ic.certificate.id}`, type: 'CERT', label: ic.certificate.certNo ?? ic.certificate.type, title: 'Certificate', status: ic.certificate.type, tone: 'ok' });

    const ids = [u.id, ...u.inventoryUnitsAsParentLot.map((k) => k.id)];
    const installs = await this.prisma.installedComponent.findMany({ where: { inventoryUnitId: { in: ids } }, select: { panelId: true, position: true, inventoryUnitId: true } });
    const used = await this.usedIn(factoryId, [...new Set(installs.map((i) => i.panelId))], new Map(installs.map((i) => [i.panelId, i.position])));
    if (u.inventoryUnitsAsParentLot.length) {
      const kids = await this.prisma.inventoryUnit.findMany({ where: { id: { in: u.inventoryUnitsAsParentLot.map((k) => k.id) } }, select: { id: true, serialNo: true, lotNo: true, status: true } });
      children.push({ id: `split:${u.id}`, type: 'GROUP', label: String(kids.length), title: 'Split into', collapsed: kids.length > 6,
        children: kids.map((k): GNode => ({ id: `lot:${k.id}`, type: 'LOT', label: k.serialNo ?? k.lotNo ?? k.id.slice(0, 8), status: k.status, tone: okTone(k.status), href: `/genealogy?code=${encodeURIComponent(k.serialNo ?? k.lotNo ?? '')}` })) });
    }
    const issues = await this.prisma.copperMaterialIssue.findMany({ where: { factoryId, inventoryUnitId: u.id }, include: { cwo: { select: { id: true, cwoNo: true, status: true, productionOrderId: true } } } });
    for (const m of issues) children.push(await this.cwoNode(factoryId, m.cwo));
    children.push(...used);
    return {
      id: `lot:${u.id}`, type: 'LOT', label: u.serialNo ?? u.lotNo ?? u.id.slice(0, 8), title: u.item.description, status: u.holds.length ? 'ON_HOLD' : u.status, tone: u.holds.length ? 'bad' : okTone(u.status),
      facts: [['Item', u.item.itemNo], ['Serial', u.serialNo], ['Lot', u.lotNo], ['Heat number', u.heatNo], ['Quantity', Number(u.quantity)], ['Remaining', Number(u.remainingQty)], ['Incoming inspection', u.iqcStatus], ['Open holds', u.holds.length]],
      children,
    };
  }

  // ── forward: a copper heat or batch number ─────────────────────────────
  private async heatTree(factoryId: string, heat: string): Promise<GNode> {
    const [lots, issues] = await Promise.all([
      this.prisma.inventoryUnit.findMany({ where: { factoryId, heatNo: heat }, include: { item: { select: { itemNo: true, description: true } }, supplier: { select: { name: true } } } }),
      this.prisma.copperMaterialIssue.findMany({ where: { factoryId, OR: [{ heatNo: heat }, { batchNo: heat }] }, include: { cwo: { select: { id: true, cwoNo: true, status: true, productionOrderId: true } } } }),
    ]);
    const children: GNode[] = lots.map((l): GNode => ({ id: `lot:${l.id}`, type: 'LOT', label: l.lotNo ?? l.serialNo ?? l.id.slice(0, 8), title: l.item.description, status: l.status, tone: okTone(l.status),
      facts: [['Item', l.item.itemNo], ['Supplier', l.supplier?.name ?? null], ['Length mm', l.lengthMm], ['Remaining', Number(l.remainingQty)]] }));
    const seen = new Set<string>();
    for (const m of issues) if (!seen.has(m.cwo.id)) { seen.add(m.cwo.id); children.push(await this.cwoNode(factoryId, m.cwo)); }
    return { id: `heat:${heat}`, type: 'HEAT', label: heat, title: 'Copper heat / batch', facts: [['Lots', lots.length], ['Copper work orders', seen.size]], children };
  }

  private async cwoNode(factoryId: string, w: { id: string; cwoNo: string; status: string; productionOrderId: string | null }): Promise<GNode> {
    const panels = w.productionOrderId ? await this.prisma.panelUnit.findMany({ where: { factoryId, productionOrderId: w.productionOrderId }, select: { id: true } }) : [];
    return { id: `cwo:${w.id}`, type: 'COPPER', label: w.cwoNo, title: 'Busbars (copper work order)', status: w.status, tone: okTone(w.status), href: '/copper',
      children: await this.usedIn(factoryId, panels.map((x) => x.id), new Map()) };
  }

  /** Units (with their order, customer and shipment) for a forward trace. */
  private async usedIn(factoryId: string, panelIds: string[], position: Map<string, string | null>): Promise<GNode[]> {
    if (!panelIds.length) return [];
    const panels = await this.prisma.panelUnit.findMany({
      where: { id: { in: panelIds }, factoryId },
      include: {
        productionOrder: { select: { orderNo: true, salesOrderLine: { select: { salesOrder: { select: { project: { select: { code: true, name: true, customer: { select: { name: true } } } } } } } } } },
        shippingUnitContents: { include: { shippingUnit: { include: { shipment: true } } } },
      },
      orderBy: { serialNo: 'asc' },
    });
    return panels.map((p): GNode => {
      const proj = p.productionOrder.salesOrderLine.salesOrder.project;
      const sh = p.shippingUnitContents[0]?.shippingUnit.shipment;
      return {
        id: `unit:${p.id}:fwd`, type: 'UNIT', label: p.serialNo, title: p.tag, status: p.status, tone: okTone(p.status), href: `/genealogy?code=${encodeURIComponent(p.serialNo)}`,
        facts: [['Position', position.get(p.id) ?? null], ['Order', p.productionOrder.orderNo], ['Project', `${proj.code} ${proj.name}`], ['Customer', proj.customer.name]],
        children: sh ? [{ id: `ship:${sh.id}:${p.id}`, type: 'SHIPMENT', label: sh.shipmentNo, title: sh.destination ?? 'Shipment', status: sh.status, tone: okTone(sh.status), facts: [['Destination', sh.destination], ['Dispatched', d(sh.dispatchedAt)]] }] : undefined,
      };
    });
  }

  // ── an order: its units ────────────────────────────────────────────────
  private async orderTree(factoryId: string, orderId: string): Promise<GNode> {
    const o = await this.prisma.productionOrder.findFirst({
      where: { id: orderId, factoryId },
      include: { panelUnits: { select: { id: true }, orderBy: { serialNo: 'asc' } }, salesOrderLine: { include: { salesOrder: { include: { project: { include: { customer: true } } } } } } },
    });
    if (!o) throw new NotFoundException('Order not found');
    const units: GNode[] = [];
    for (const u of o.panelUnits.slice(0, 12)) units.push({ ...(await this.unitTree(factoryId, u.id, 1)), collapsed: true });
    const proj = o.salesOrderLine.salesOrder.project;
    return { id: `order:${o.id}`, type: 'ORDER', label: o.orderNo, title: `${proj.code} ${proj.name}`, status: o.status, tone: okTone(o.status), href: '/orders',
      facts: [['Customer', proj.customer.name], ['Quantity', o.quantity], ['Units built', o.panelUnits.length], ['Planned end', d(o.plannedEnd)], ['FAT date', d(o.fatDate)]], children: units };
  }

  // ── a shipment: what is in it ──────────────────────────────────────────
  private async shipmentTree(factoryId: string, shipmentId: string): Promise<GNode> {
    const sh = await this.prisma.shipment.findFirst({ where: { id: shipmentId, factoryId }, include: { shippingUnits: { include: { shippingUnitContents: { select: { panelId: true } } } } } });
    if (!sh) throw new NotFoundException('Shipment not found');
    const ids = [...new Set(sh.shippingUnits.flatMap((u) => u.shippingUnitContents.map((c) => c.panelId).filter((x): x is string => !!x)))];
    const units: GNode[] = [];
    for (const id of ids.slice(0, 12)) units.push({ ...(await this.unitTree(factoryId, id, 1)), collapsed: true });
    return { id: `ship:${sh.id}`, type: 'SHIPMENT', label: sh.shipmentNo, title: sh.destination ?? 'Shipment', status: sh.status, tone: okTone(sh.status), href: '/dispatch',
      facts: [['Destination', sh.destination], ['Carrier', sh.carrier], ['Dispatched', d(sh.dispatchedAt)], ['Units', ids.length]], children: units };
  }
}

/** Counts for the header strip: how complete the record is. */
function summarise(root: GNode) {
  const all: GNode[] = [];
  const walk = (n: GNode) => { all.push(n); n.children?.forEach(walk); };
  walk(root);
  const of = (t: GType) => all.filter((n) => n.type === t);
  const parts = of('PART');
  const traced = parts.filter((n) => n.tone === 'ok').length;
  const steps = of('STEP');
  const doneSteps = steps.filter((n) => n.status === 'COMPLETED' || n.status === 'SKIPPED').length;
  return {
    nodes: all.length,
    subAssemblies: of('SUB').length,
    parts: parts.length,
    partsTraced: traced,
    tracePct: parts.length ? Math.round((traced / parts.length) * 100) : null,
    certificates: of('CERT').length,
    heats: of('HEAT').length,
    suppliers: new Set(of('SUPPLIER').map((n) => n.label)).size,
    steps: steps.length,
    stepsDone: doneSteps,
    people: of('PERSON').length,
    tools: of('TOOL').length,
    tests: of('TEST').length + of('FAT').length,
    testsPassed: [...of('TEST'), ...of('FAT')].filter((n) => n.tone === 'ok').length,
    ncrs: of('NCR').length,
    ncrsOpen: of('NCR').filter((n) => n.tone === 'bad').length,
    units: of('UNIT').length,
    copperOrders: new Set(of('COPPER').map((n) => n.label)).size,
    lots: of('LOT').length,
    shipments: new Set(of('SHIPMENT').map((n) => n.label)).size,
  };
}
