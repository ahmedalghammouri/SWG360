import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma, SectionStatus } from '@prisma/client';
import { randomBytes } from 'crypto';

import { MesCore } from './core.service';
import { TraceService } from './trace.service';
import { ProductionService } from './production.service';
import { type Actor, factoryOf, nextNo, requirePermission } from './common';
import { DOSSIER_SECTIONS } from './dossier.sections';

export { DOSSIER_SECTIONS };


@Injectable()
export class DossierService {
  constructor(private readonly core: MesCore, private readonly trace: TraceService, private readonly production: ProductionService) {}
  private get prisma() { return this.core.prisma; }

  /**
   * Compile the data book from the records themselves; nothing is typed in.
   * Each section is complete, partial, missing or not applicable, and the
   * completeness is what the release decision reads.
   */
  async compile(user: Actor, panelId: string) {
    const factoryId = factoryOf(user);
    const t = await this.trace.backward(user, panelId);
    const project = t.panel.productionOrder.salesOrderLine.salesOrder.project;
    const fat = await this.prisma.fatPanel.findMany({ where: { panelId }, include: { fat: { include: { punchItems: true } } } });

    const st = (ok: boolean, partial: boolean): SectionStatus => (ok ? 'COMPLETE' : partial ? 'PARTIAL' : 'MISSING');
    const mustScan = t.components.length;
    const afc = t.documents.filter((d) => d.status === 'AFC');
    const certCount = t.components.reduce((a, c) => a + (c.inventoryUnit?.inventoryUnitCertificates.length ?? 0), 0);
    const critical = t.components.filter((c) => c.inventoryUnit?.serialNo);
    const critWithCert = critical.filter((c) => (c.inventoryUnit?.inventoryUnitCertificates.length ?? 0) > 0).length;
    const checks = t.operations.flatMap((o) => o.checkpointResults);
    // Assembly ends at final assembly; test, FAT and packing have sections or steps of their own.
    const assemblyOps = t.operations.filter((o) => !['TEST', 'FAT', 'PACK'].includes(o.stage.code));
    const assemblyDone = assemblyOps.length > 0 && assemblyOps.every((o) => o.status === 'COMPLETED' || o.status === 'SKIPPED');
    const lastTorque = new Map<string, string>();
    for (const r of t.torque) lastTorque.set(r.jointRef, r.result);
    const torqueOk = [...lastTorque.values()].every((r) => r === 'PASS');
    // A wire that failed and was corrected counts by its latest check, as at the station gate;
    // the failed record stays in the history of the data book.
    const lastWire = new Map<string, string>();
    for (const w of t.wiring) lastWire.set(`${w.circuitType}:${w.wireNo}`, w.result);
    const wiringOk = [...lastWire.values()].every((r) => r === 'PASS');
    const lastRun = t.testRuns[t.testRuns.length - 1];
    const openNcr = t.ncrs.filter((n) => n.status !== 'CLOSED' && n.status !== 'CANCELLED');
    const fatOps = t.operations.filter((o) => o.stage.code === 'FAT');
    const fatPass = fat.some((f) => f.result === 'PASS') && (fatOps.length <= 1 || fatOps.every((o) => o.status === 'COMPLETED' || o.status === 'SKIPPED'));
    const hasTestStage = t.operations.some((o) => o.stage.code === 'TEST');
    const iqiOp = t.operations.find((o) => o.stage.code === 'IQI');
    const iqi = iqiOp ? await this.prisma.inspection.findMany({ where: { panelId, type: 'INTEGRATED' } }) : [];
    const cts = await this.prisma.ctRecord.findMany({ where: { panelId } });
    const plates = await this.prisma.nameplateLine.findMany({ where: { OR: [{ panelId }, { productionOrderId: t.panel.productionOrderId, panelId: null }] } });
    const busbars = await this.prisma.subAssembly.count({ where: { panelId, kind: 'BUSBAR_SET' } });
    const calOk = t.tools.length > 0;

    const status: Record<string, { s: SectionStatus; n: number }> = {
      IDENTITY: { s: 'COMPLETE', n: 1 },
      DRAWINGS: { s: st(afc.length > 0, false), n: afc.length },
      ASBUILT: { s: st(mustScan > 0 && assemblyDone, mustScan > 0), n: mustScan },
      CERTS: { s: st(critical.length > 0 && critWithCert === critical.length, certCount > 0), n: certCount },
      INSPECTION: { s: st(checks.length > 0 && assemblyDone, checks.length > 0), n: checks.length },
      TORQUE: { s: st(t.torque.length > 0 && torqueOk, t.torque.length > 0), n: t.torque.length },
      WIRING: { s: t.wiring.length ? st(wiringOk, true) : 'NOT_APPLICABLE', n: t.wiring.length },
      ROUTINE: hasTestStage || t.testRuns.length ? { s: st(lastRun?.status === 'PASSED', t.testRuns.length > 0), n: t.testRuns.length } : { s: 'NOT_APPLICABLE', n: 0 },
      NCR: { s: openNcr.length ? 'PARTIAL' : 'COMPLETE', n: t.ncrs.length },
      FAT: { s: project.fatRequired ? st(fatPass, fat.length > 0) : 'NOT_APPLICABLE', n: fat.length },
      CALIBRATION: { s: st(calOk, false), n: t.tools.length },
      IQI: iqiOp ? { s: st(iqiOp.status === 'COMPLETED' && iqi.some((i) => i.approvalStatus === 'APPROVED'), iqi.length > 0), n: iqi.length } : { s: 'NOT_APPLICABLE', n: 0 },
      CT: cts.length ? { s: st(cts.every((c) => c.result === 'PASS'), true), n: cts.length } : { s: 'NOT_APPLICABLE', n: 0 },
      NAMEPLATE: plates.length ? { s: st(plates.every((l) => l.result === 'PASS'), plates.some((l) => l.installedAt)), n: plates.length } : { s: 'NOT_APPLICABLE', n: 0 },
      COPPER: busbars ? { s: 'COMPLETE', n: busbars } : { s: 'NOT_APPLICABLE', n: 0 },
      DOC: { s: 'PARTIAL', n: 0 },
    };

    let dossier = await this.prisma.dossier.findUnique({ where: { panelId } });
    if (!dossier) dossier = await this.prisma.dossier.create({ data: { factoryId, panelId, templateCode: project.dossierTemplate ?? 'STD-LV' } });
    if (dossier.status === 'RELEASED') status.DOC = { s: 'COMPLETE', n: 1 };

    // The routine test section names the standard of the product family (MV: IEC 62271-200, LV: IEC 61439-1 cl. 11).
    const fam = await this.prisma.productFamily.findUnique({ where: { id: t.panel.productionOrder.familyId }, select: { standard: true } });
    const mv = /62271/.test(fam?.standard ?? '');
    for (const [i, base] of DOSSIER_SECTIONS.entries()) {
      const sec = base.code === 'ROUTINE' && mv ? { ...base, title: 'Routine test report (IEC 62271-200)', titleAr: 'تقرير الاختبارات الروتينية (IEC 62271-200)' } : base;
      const v = status[sec.code];
      await this.prisma.dossierSection.upsert({
        where: { dossierId_seq: { dossierId: dossier.id, seq: i + 1 } },
        update: { code: sec.code, status: v.s, itemCount: v.n, title: sec.title, titleAr: sec.titleAr },
        create: { dossierId: dossier.id, seq: i + 1, code: sec.code, title: sec.title, titleAr: sec.titleAr, status: v.s, itemCount: v.n },
      });
    }
    const applicable = DOSSIER_SECTIONS.filter((s) => status[s.code].s !== 'NOT_APPLICABLE' && s.code !== 'DOC');
    const complete = applicable.filter((s) => status[s.code].s === 'COMPLETE').length;
    const completeness = Math.round((complete / applicable.length) * 100);
    await this.prisma.dossier.update({ where: { id: dossier.id }, data: { completeness, compiledAt: new Date(), status: dossier.status === 'RELEASED' ? 'RELEASED' : completeness === 100 ? 'COMPLETE' : 'OPEN' } });
    return this.view(user, panelId);
  }

  async view(user: Actor, panelId: string) {
    const t = await this.trace.backward(user, panelId);
    const dossier = await this.prisma.dossier.findUnique({ where: { panelId }, include: { dossierSections: { orderBy: { seq: 'asc' } }, releasedBy: { select: { name: true } } } });
    const fat = await this.prisma.fatPanel.findMany({ where: { panelId }, include: { fat: { include: { punchItems: true, lead: { select: { name: true } } } } } });
    const checkIds = t.operations.flatMap((o) => o.checkpointResults.map((r) => r.id));
    const signatures = await this.prisma.eSignature.findMany({
      where: {
        OR: [
          { entityType: 'Dossier', entityId: dossier?.id ?? '-' },
          { entityType: 'TestRun', entityId: { in: t.testRuns.map((r) => r.id) } },
          { entityType: 'PanelOperation', entityId: { in: t.operations.map((o) => o.id) } },
          { entityType: 'CheckpointResult', entityId: { in: checkIds } },
          { entityType: 'Ncr', entityId: { in: t.ncrs.map((n) => n.id) } },
          { entityType: 'Hold', entityId: { in: t.holds.map((h) => h.id) } },
          { entityType: 'FatEvent', entityId: { in: fat.map((f) => f.fatId) } },
        ],
      },
      include: { user: { select: { name: true, jobTitle: true } } }, orderBy: { signedAt: 'asc' },
    });
    const passport = await this.prisma.passport.findUnique({ where: { panelId } });
    return { ...t, dossier, fat, signatures, passport };
  }

  /**
   * Release for dispatch (BR-14): data book complete, routine test passed,
   * FAT passed where the project requires it, no open NCR. Signed by QM; the
   * digital passport behind the nameplate QR is published at the same time.
   */
  async release(user: Actor, panelId: string, body: { pin?: string }) {
    requirePermission(user, 'quality:approve');
    const factoryId = factoryOf(user);
    const v = await this.compile(user, panelId);
    const d = v.dossier!;
    const problems = d.dossierSections.filter((s) => s.code !== 'DOC' && (s.status === 'MISSING' || s.status === 'PARTIAL')).map((s) => `${s.title}: ${s.status.toLowerCase()}`);
    if (problems.length) throw new ConflictException({ message: 'Data book is not complete', problems });
    await this.core.sign(user, body.pin, 'RELEASED', 'Dossier', d.id, { panel: v.panel.serialNo, sections: d.dossierSections.map((s) => [s.code, s.status, s.itemCount]) });
    await this.prisma.dossier.update({ where: { id: d.id }, data: { status: 'RELEASED', releasedById: user.id, releasedAt: new Date() } });
    await this.prisma.dossierSection.updateMany({ where: { dossierId: d.id, code: 'DOC' }, data: { status: 'COMPLETE', itemCount: 1 } });

    const proj = v.panel.productionOrder.salesOrderLine.salesOrder.project;
    const lastRun = v.testRuns[v.testRuns.length - 1];
    const data = {
      serialNo: v.panel.serialNo, tag: v.panel.tag, family: v.panel.productionOrder.family.name,
      standard: v.panel.productionOrder.family.standard, ratedCurrentA: v.panel.ratedCurrentA, shortCircuitKa: v.panel.shortCircuitKa,
      ratedVoltageV: v.panel.ratedVoltageV, ipRating: v.panel.ipRating, formOfSeparation: v.panel.formOfSeparation,
      project: proj.name, customer: proj.customer.name, manufacturer: 'Industry360 Switchgear Assembly, Dammam',
      testedAt: lastRun?.completedAt, testCertificate: lastRun?.certificateNo,
      devices: v.components.filter((c) => c.inventoryUnit?.serialNo).map((c) => ({ position: c.position, item: c.item.itemNo, description: c.item.description, manufacturer: c.item.manufacturer?.name, serial: c.inventoryUnit?.serialNo })),
      releasedAt: new Date().toISOString(),
    };
    const existing = await this.prisma.passport.findUnique({ where: { panelId } });
    if (existing) await this.prisma.passport.update({ where: { panelId }, data: { data: data as Prisma.InputJsonValue, publishedAt: new Date(), isPublic: true, revokedAt: null } });
    else await this.prisma.passport.create({ data: { factoryId, panelId, publicToken: randomBytes(12).toString('hex'), isPublic: true, data: data as Prisma.InputJsonValue, publishedAt: new Date() } });

    const status = await this.core.recomputePanel(panelId);
    await this.production.rollupOrder(v.panel.productionOrderId);
    this.core.emit('swg.dossier.released', { factoryId, title: `${v.panel.serialNo} released for dispatch`, message: `Data book complete; passport published`, link: `/databook/${panelId}` });
    return { ok: true, panelStatus: status };
  }

  /** Public passport (no login): only what the nameplate should tell a site engineer. */
  async passport(token: string) {
    const p = await this.prisma.passport.findUnique({ where: { publicToken: token } });
    if (!p || !p.isPublic || p.revokedAt) throw new NotFoundException('Passport not found');
    return { token: p.publicToken, publishedAt: p.publishedAt, data: p.data };
  }

  // ═════════════════════════════════════════════════════════ dispatch

  async shipmentView(user: Actor, id: string) {
    const factoryId = factoryOf(user);
    const s = await this.prisma.shipment.findFirst({
      where: { id, factoryId },
      include: {
        project: { include: { customer: true } },
        shippingUnits: { include: { shippingUnitContents: { include: { panel: true, item: true } } }, orderBy: { unitNo: 'asc' } },
        dispatchScans: { orderBy: { createdAt: 'desc' }, take: 30, include: { user: { select: { name: true } } } },
      },
    });
    if (!s) throw new NotFoundException('Shipment not found');
    const candidates = await this.prisma.panelUnit.findMany({
      where: { factoryId, productionOrder: { salesOrderLine: { salesOrder: { projectId: s.projectId } } }, status: { in: ['RELEASED_FOR_DISPATCH', 'FAT_PASSED', 'TESTED', 'IN_TEST', 'IN_ASSEMBLY', 'ON_HOLD'] } },
      select: { id: true, serialNo: true, tag: true, status: true },
    });
    return { ...s, candidates };
  }

  /** Loading scan (BR-15): only panels released for dispatch can be loaded. */
  async dispatchScan(user: Actor, shipmentId: string, body: { code: string }) {
    requirePermission(user, 'dispatch:execute');
    const factoryId = factoryOf(user);
    const s = await this.prisma.shipment.findFirst({ where: { id: shipmentId, factoryId } });
    if (!s) throw new NotFoundException('Shipment not found');
    if (['DISPATCHED', 'DELIVERED'].includes(s.status)) throw new ConflictException(`${s.shipmentNo} has left`);
    const code = body.code.trim();
    const serial = code.replace(/^SWG360:P:/i, '');
    const panel = await this.prisma.panelUnit.findFirst({
      where: { factoryId, OR: [{ serialNo: serial }, { qrCode: code }] },
      include: { productionOrder: { include: { salesOrderLine: { include: { salesOrder: true } } } } },
    });
    const reject = async (message: string) => {
      await this.prisma.dispatchScan.create({ data: { shipmentId, code, result: 'REJECTED', message, userId: user.id } });
      return { result: 'REJECTED' as const, message };
    };
    if (!panel) return reject(`${code} is not a panel`);
    if (panel.productionOrder.salesOrderLine.salesOrder.projectId !== s.projectId) return reject(`${panel.serialNo} belongs to another project`);
    if (panel.status !== 'RELEASED_FOR_DISPATCH') return reject(`${panel.serialNo} is ${panel.status.replace(/_/g, ' ').toLowerCase()}, not released for dispatch`);
    const already = await this.prisma.shippingUnitContent.findFirst({ where: { panelId: panel.id } });
    if (already) return reject(`${panel.serialNo} is already loaded`);
    const unitNo = `${s.shipmentNo}-${String((await this.prisma.shippingUnit.count({ where: { shipmentId } })) + 1).padStart(2, '0')}`;
    const unit = await this.prisma.shippingUnit.create({ data: { shipmentId, unitNo, description: `${panel.tag} (${panel.serialNo})`, scannedAt: new Date(), shippingUnitContents: { create: { panelId: panel.id } } } });
    await this.prisma.dispatchScan.create({ data: { shipmentId, shippingUnitId: unit.id, code, result: 'ACCEPTED', message: `${panel.serialNo} loaded as ${unitNo}`, userId: user.id } });
    if (s.status === 'PLANNED') await this.prisma.shipment.update({ where: { id: s.id }, data: { status: 'PACKING' } });
    return { result: 'ACCEPTED' as const, message: `${panel.serialNo} loaded as ${unitNo}` };
  }

  async dispatch(user: Actor, shipmentId: string, body: { vehicleNo?: string; carrier?: string }) {
    requirePermission(user, 'dispatch:execute');
    const factoryId = factoryOf(user);
    const s = await this.prisma.shipment.findFirst({ where: { id: shipmentId, factoryId }, include: { shippingUnits: { include: { shippingUnitContents: { include: { panel: { include: { productionOrder: true } } } } } } } });
    if (!s) throw new NotFoundException('Shipment not found');
    const panels = s.shippingUnits.flatMap((u) => u.shippingUnitContents.map((c) => c.panel).filter((p): p is NonNullable<typeof p> => !!p));
    if (!panels.length) throw new ConflictException('Nothing loaded');
    await this.prisma.shipment.update({ where: { id: s.id }, data: { status: 'DISPATCHED', dispatchedAt: new Date(), dispatchedById: user.id, vehicleNo: body.vehicleNo ?? s.vehicleNo, carrier: body.carrier ?? s.carrier } });
    for (const p of panels) {
      await this.core.edge(factoryId, 'PANEL', p.id, 'SHIPMENT', s.id, 'SHIPPED_IN');
      await this.core.recomputePanel(p.id);
      await this.production.rollupOrder(p.productionOrderId);
    }
    await this.core.outbox(factoryId, 'SHIP_CONFIRM', 'Shipment', s.id, { deliveryNumber: s.shipmentNo, oracleDeliveryId: s.oracleDeliveryId, serials: panels.map((p) => p.serialNo), shipDate: new Date().toISOString() });
    this.core.emit('swg.shipment.dispatched', { factoryId, title: `${s.shipmentNo} dispatched`, message: `${panels.length} panel(s) to ${s.destination ?? 'site'}`, link: `/dispatch?id=${s.id}` });
    return { ok: true, panels: panels.length };
  }

  async newShipment(user: Actor, body: { projectId: string; destination?: string; plannedAt?: string }) {
    requirePermission(user, 'dispatch:execute');
    const factoryId = factoryOf(user);
    const shipmentNo = await nextNo(this.prisma, 'shipment', 'shipmentNo', factoryId, `SHP-${String(new Date().getFullYear()).slice(2)}`);
    return this.prisma.shipment.create({ data: { factoryId, shipmentNo, projectId: body.projectId, destination: body.destination, plannedAt: body.plannedAt ? new Date(body.plannedAt) : undefined } });
  }
}
