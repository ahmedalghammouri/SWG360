import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { CustomerCode, DocType, NameplatePosition, Prisma, RevisionStatus } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { MesCore } from './core.service';
import { CopperService } from './copper.service';
import { PrepService } from './prep.service';
import { type Actor, factoryOf, nextNo, requirePermission } from './common';
import { refusal, say } from '../../common/say';

export interface ErpWorkOrderFeed {
  /** ERP job number, e.g. 12579 */
  jobNo: string;
  projectCode: string;
  prifNo?: string;
  title?: string;
  priority?: number;
  edcSteelParts?: string;
  etaPurchased?: string;
  requiredDate?: string;
  items: Array<{
    itemNo: string;
    tag: string;
    familyCode: string;
    quantity?: number;
    description?: string;
    ratedCurrentA?: number;
    shortCircuitKa?: number;
    plannedStart?: string;
    plannedEnd?: string;
    orderType?: 'MECHANICAL' | 'ELECTRICAL' | 'COPPER' | 'COMBINED';
    /** Routing from engineering; default is the routing of the product family. */
    routingCode?: string;
    /** Busbar fabrication for the copper shop (CS-01): one copper work order per item. */
    busbar?: ErpBusbar;
    /** PP-02: the engineering package travels with the job. Each part is optional; what is missing shows on the package review. */
    bom?: ErpBom;
    /** Quality requirements / ITP by code; default is the approved ITP of the product family. */
    itpCode?: string;
    documents?: ErpDocument[];
    nameplates?: ErpNameplate[];
  }>;
}

export interface ErpBom {
  revision: string;
  lines: Array<{ position?: string; itemNo: string; quantity: number; section?: string; operationCode?: number; mustScan?: boolean; torqueNm?: number; notes?: string }>;
  /** Wire marker table (PP-02 / UC-037). */
  wires?: Array<{ wireNo: string; fromTerminal: string; toTerminal: string; crossSectionMm2?: number; color?: string; markerText?: string; ferrule?: string; lengthMm?: number }>;
}
export interface ErpDocument {
  docNo: string;
  title: string;
  titleAr?: string;
  type: DocType;
  revision: string;
  status?: RevisionStatus;
  customerCode?: CustomerCode;
  changeSummary?: string;
}
export interface ErpBusbar { drawingControlNo?: string; pieces?: number; finish?: string; lengthMm?: number; description?: string; /** copper bar item, e.g. CU-10010 */ materialItemNo?: string }
export interface ErpNameplate { position: NameplatePosition; designation: string; textEn: string; textAr?: string; quantity?: number }

/**
 * INT-001 ERP / Engineering → MES. The released job and its PRIF arrive from
 * Oracle with, per item, the engineering package (PP-02): BOM and wire marker
 * table, ITP, drawings and work instructions with their revisions, and the name
 * plate schedule. The MES creates one work order per item with the planner's
 * dates, files the package against it and starts production preparation
 * (PP-01). Every inbound message is logged with an idempotency key, so a resend
 * never duplicates orders.
 */
@Injectable()
export class ErpService {
  constructor(private readonly prisma: PrismaService, private readonly core: MesCore, private readonly prep: PrepService, private readonly copper: CopperService) {}

  async inbound(user: Actor, body: ErpWorkOrderFeed) {
    requirePermission(user, 'master:write');
    const factoryId = factoryOf(user);
    if (!body?.jobNo || !body.projectCode || !body.items?.length) throw new BadRequestException('jobNo, projectCode and items are required');
    const key = `ERP-WO:${factoryId}:${body.jobNo}:${body.items.map((i) => i.itemNo).sort().join(',')}`;
    const seen = await this.prisma.integrationMessage.findUnique({ where: { idempotencyKey: key } });
    if (seen) return { duplicate: true, messageId: seen.id, response: seen.response };

    const { prif, prifNo, created } = await this.createJob(user, body, { source: 'ERP' });
    const response = { prifNo, orders: created };
    // Logged against the plant's ERP profile, the same system its outbox posts to.
    const system = (await this.prisma.factory.findUnique({ where: { id: factoryId }, select: { erpProfile: true } }))?.erpProfile ?? 'ORACLE_FUSION';
    const msg = await this.prisma.integrationMessage.create({
      data: { factoryId, direction: 'INBOUND', system, messageType: 'WORK_ORDER_RELEASE', entityType: 'Prif', entityId: prif.id, payload: body as unknown as Prisma.InputJsonValue, response: response as Prisma.InputJsonValue, status: 'ACKNOWLEDGED', idempotencyKey: key, ackAt: new Date() },
    });
    this.core.emit('swg.erp.received', { factoryId, title: `Job ${body.jobNo} received from ERP`, message: `${prifNo}: ${created.length} work order(s) waiting for preparation`, link: '/preparation' });
    return { duplicate: false, messageId: msg.id, ...response };
  }

  /**
   * The job itself: PRIF, sales order lines, the engineering package of each
   * item, one work order per item, and the start of production preparation.
   * Two callers, each of which has checked who is asking: the ERP message
   * above, and a job a planner enters by hand on the planning board. Everything
   * that can be refused is checked before the first record is written.
   *
   * From ERP the package arrives released by Engineering (approved for
   * construction). By hand it is what the caller may vouch for: `packageStatus`
   * is AFC only for someone who may approve engineering revisions, otherwise
   * the BOM and the drawings wait in review for Engineering.
   */
  async createJob(user: Actor, body: ErpWorkOrderFeed, opts: { source: 'ERP' | 'MANUAL'; packageStatus?: RevisionStatus; note?: string }) {
    // All or nothing: a job that fails on its fifth item leaves no PRIF and no work order behind.
    // Notifications go out once the job is saved.
    const later: Array<() => void> = [];
    const res = await this.prisma.$transaction((tx) => this.writeJob(tx, later, user, body, opts), { timeout: 120_000, maxWait: 10_000 });
    for (const f of later) f();
    return res;
  }

  private async writeJob(db: Prisma.TransactionClient, later: Array<() => void>, user: Actor, body: ErpWorkOrderFeed, opts: { source: 'ERP' | 'MANUAL'; packageStatus?: RevisionStatus; note?: string }) {
    const factoryId = factoryOf(user);
    const manual = opts.source === 'MANUAL';
    const pkgStatus: RevisionStatus = manual ? opts.packageStatus ?? 'IN_REVIEW' : 'AFC';
    const project = await db.project.findFirst({ where: { factoryId, code: body.projectCode } });
    if (!project) throw new NotFoundException(`Project ${body.projectCode} is not known to the MES`);
    // One job belongs to one project: its sales order is JOB-<job number>.
    const so = await db.salesOrder.findFirst({ where: { factoryId, orderNo: `JOB-${body.jobNo}` }, include: { project: { select: { code: true } } } });
    if (so && so.projectId !== project.id) throw new ConflictException(say`Job ${body.jobNo} belongs to project ${so.project.code}`);
    const families = await db.productFamily.findMany({ where: { factoryId, code: { in: [...new Set(body.items.map((i) => i.familyCode))] } } });
    const routingCodes = [...new Set(body.items.map((i) => i.routingCode).filter((c): c is string => !!c))];
    const routings = routingCodes.length ? await db.routingTemplate.findMany({ where: { factoryId, code: { in: routingCodes } }, select: { id: true, code: true } }) : [];
    for (const i of body.items) {
      const f = families.find((x) => x.code === i.familyCode);
      if (!f) throw new BadRequestException(`Unknown product family ${i.familyCode}`);
      if (i.routingCode && !routings.some((r) => r.code === i.routingCode)) throw new BadRequestException(`Unknown routing ${i.routingCode}`);
      if (!i.routingCode && !f.defaultRoutingId) throw new BadRequestException(say`Product family ${i.familyCode} has no default routing`);
      if (!i.itemNo || !/^[0-9A-Za-z]{1,6}$/.test(i.itemNo)) throw new BadRequestException(`Item number "${i.itemNo ?? ''}" is not valid`);
    }
    if (new Set(body.items.map((i) => i.itemNo)).size !== body.items.length) throw new BadRequestException('An item number appears twice in the message');

    // Every BOM line must name an item the MES already knows (item master comes from ERP first).
    const itemNos = [...new Set(body.items.flatMap((i) => i.bom?.lines.map((l) => l.itemNo) ?? []))];
    const known = itemNos.length ? await db.item.findMany({ where: { factoryId, itemNo: { in: itemNos } }, select: { id: true, itemNo: true } }) : [];
    const itemId = new Map(known.map((k) => [k.itemNo, k.id]));
    const unknown = itemNos.filter((n) => !itemId.has(n));
    if (unknown.length) throw new BadRequestException(`Unknown item number(s) in the BOM: ${unknown.slice(0, 20).join(', ')}`);
    const docNos = body.items.flatMap((i) => i.documents?.map((d) => d.docNo) ?? []);
    if (new Set(docNos).size !== docNos.length) throw new BadRequestException('A document number appears twice in the message');
    // A job entered by hand never takes over a document of another order: the ERP is the master of its own numbers, a planner is not.
    if (manual && docNos.length) {
      const taken = await db.document.findMany({ where: { factoryId, docNo: { in: docNos } }, select: { docNo: true } });
      if (taken.length) throw new ConflictException(refusal('A document number is already used by another order', taken.map((d) => say`${d.docNo} already exists: give the copied document another number, or enter the job under another job or item number`)));
    }
    // The ITP of each item: the one named, else the approved ITP of the product family.
    const itps = new Map<string, { id: string } | null>();
    for (const i of body.items) {
      const f = families.find((x) => x.code === i.familyCode)!;
      const itp = await db.itp.findFirst({
        where: i.itpCode ? { factoryId, code: i.itpCode } : { factoryId, familyId: f.id, status: { in: ['APPROVED', 'AFC'] } },
        orderBy: { version: 'desc' }, select: { id: true },
      });
      if (i.itpCode && !itp) throw new BadRequestException(`Unknown ITP ${i.itpCode}`);
      itps.set(i.itemNo, itp);
    }

    const prifNo = body.prifNo ?? (await nextNo(db, 'prif', 'prifNo', factoryId, 'PRIF'));
    const prif = await db.prif.create({
      data: {
        factoryId, prifNo, projectId: project.id, jobNo: body.jobNo, title: body.title ?? `Job ${body.jobNo}`, priority: body.priority ?? 3, status: 'RELEASED',
        scheduledAt: new Date(), edcSteelParts: body.edcSteelParts ? new Date(body.edcSteelParts) : null, etaPurchased: body.etaPurchased ? new Date(body.etaPurchased) : null,
        requiredDate: body.requiredDate ? new Date(body.requiredDate) : null, oracleRef: manual ? null : body.jobNo, masterPlannerId: user.id, notes: manual ? opts.note ?? 'Entered by hand on the planning board' : undefined,
      },
    });
    const order = so ?? (await db.salesOrder.create({ data: { factoryId, projectId: project.id, orderNo: `JOB-${body.jobNo}`, orderDate: new Date() } }));
    let lineNo = (await db.salesOrderLine.aggregate({ where: { salesOrderId: order.id }, _max: { lineNo: true } }))._max.lineNo ?? 0;
    const created: Array<{ orderNo: string; itemNo: string; id: string; packageComplete: boolean; packageProblems: string[]; copperWorkOrder?: string }> = [];
    for (const i of body.items) {
      const f = families.find((x) => x.code === i.familyCode)!;
      const line = await db.salesOrderLine.create({
        data: { salesOrderId: order.id, lineNo: ++lineNo, tag: i.tag, description: i.description, familyId: f.id, quantity: i.quantity ?? 1, ratedCurrentA: i.ratedCurrentA, shortCircuitKa: i.shortCircuitKa, standard: f.standard, requiredDate: body.requiredDate ? new Date(body.requiredDate) : null },
      });
      const now = new Date();
      const released = pkgStatus === 'AFC';
      const bom = i.bom
        ? await db.designBom.create({
            data: {
              factoryId, salesOrderLineId: line.id, revision: i.bom.revision, status: pkgStatus, lineCount: i.bom.lines.length, releasedAt: released ? now : null, releasedById: released ? user.id : null,
              designBomLines: { create: i.bom.lines.map((l, n) => ({ lineNo: n + 1, position: l.position, itemId: itemId.get(l.itemNo)!, quantity: String(l.quantity), section: l.section, operationCode: l.operationCode, mustScan: !!l.mustScan, torqueNm: l.torqueNm, notes: l.notes })) },
              wireListLines: { create: (i.bom.wires ?? []).map((w) => ({ wireNo: w.wireNo, fromTerminal: w.fromTerminal, toTerminal: w.toTerminal, crossSectionMm2: w.crossSectionMm2, color: w.color, markerText: w.markerText ?? w.wireNo, ferrule: w.ferrule, lengthMm: w.lengthMm })) },
            },
          })
        : null;
      const itp = itps.get(i.itemNo) ?? null;
      for (const d of i.documents ?? []) {
        const doc = await db.document.upsert({
          where: { factoryId_docNo: { factoryId, docNo: d.docNo } },
          update: { title: d.title, titleAr: d.titleAr, type: d.type, salesOrderLineId: line.id, projectId: project.id },
          create: { factoryId, docNo: d.docNo, title: d.title, titleAr: d.titleAr, type: d.type, projectId: project.id, salesOrderLineId: line.id, familyId: f.id, isControlled: true },
        });
        const status = manual ? pkgStatus : d.status ?? 'AFC';
        await db.documentRevision.updateMany({ where: { documentId: doc.id, status: 'AFC' }, data: status === 'AFC' ? { status: 'SUPERSEDED', supersededAt: now } : {} });
        await db.documentRevision.create({
          data: { documentId: doc.id, revision: d.revision, status, customerCode: d.customerCode, changeSummary: d.changeSummary ?? (manual ? 'Entered on the planning board' : 'Received from ERP / Engineering'), issuedAt: now, afcAt: status === 'AFC' ? now : null },
        });
      }
      // Work orders are numbered by ERP job and item (WO-12579-001), like the serials (12579M001).
      const wanted = `WO-${body.jobNo}-${i.itemNo}`;
      const orderNo = (await db.productionOrder.findFirst({ where: { factoryId, orderNo: wanted }, select: { id: true } }))
        ? await nextNo(db, 'productionOrder', 'orderNo', factoryId, `WO-${String(new Date().getFullYear()).slice(2)}`)
        : wanted;
      const o = await db.productionOrder.create({
        data: {
          factoryId, orderNo, salesOrderLineId: line.id, familyId: f.id, routingId: routings.find((r) => r.code === i.routingCode)?.id ?? f.defaultRoutingId!, testPlanId: f.defaultTestPlanId, quantity: i.quantity ?? 1,
          priority: body.priority ?? 3, plannedStart: i.plannedStart ? new Date(i.plannedStart) : null, plannedEnd: i.plannedEnd ? new Date(i.plannedEnd) : null,
          oracleJobId: manual ? null : `${body.jobNo}-${i.itemNo}`, orderType: i.orderType ?? 'COMBINED', jobNo: body.jobNo, itemNo: i.itemNo, prifId: prif.id,
          edcSteelParts: prif.edcSteelParts, etaPurchased: prif.etaPurchased, designBomId: bom?.id, itpId: itp?.id,
        },
      });
      if (i.nameplates?.length) {
        await db.nameplateLine.createMany({ data: i.nameplates.map((n) => ({ factoryId, productionOrderId: o.id, position: n.position, designation: n.designation, textEn: n.textEn, textAr: n.textAr, quantity: n.quantity ?? 1 })) });
      }
      const pkg = await this.prep.intake(user, o.id, { trusted: manual, db, later });
      const cwo = i.busbar ? await this.copper.generateForOrder(factoryId, o.id, i.busbar, { db, later }) : null;
      created.push({ orderNo, itemNo: i.itemNo, id: o.id, packageComplete: pkg.problems.length === 0, packageProblems: pkg.problems, copperWorkOrder: cwo?.cwoNo });
    }
    return { prif, prifNo, created };
  }

  /**
   * The engineering package of an earlier work order in the shape of the ERP
   * message, renumbered for another job and item: the BOM with its wire marker
   * table, the documents that are approved for construction, the name plate
   * schedule and the busbar set. A repeat product starts from it.
   */
  async packageFrom(factoryId: string, sourceOrderId: string, to: { jobNo: string; itemNo: string; tag: string }) {
    const src = await this.prisma.productionOrder.findFirst({
      where: { id: sourceOrderId, factoryId, deletedAt: null },
      include: {
        salesOrderLine: { select: { tag: true } }, itp: { select: { code: true } }, nameplateLines: { where: { panelId: null }, orderBy: { createdAt: 'asc' } }, routing: { select: { code: true } },
        copperWorkOrders: { take: 1, orderBy: { createdAt: 'asc' }, include: { materialItem: { select: { itemNo: true } } } },
        designBom: { include: { designBomLines: { include: { item: { select: { itemNo: true } } }, orderBy: { lineNo: 'asc' } }, wireListLines: true } },
      },
    });
    if (!src) throw new NotFoundException('The work order to copy the engineering package from was not found');
    const docs = await this.prisma.document.findMany({
      where: { factoryId, salesOrderLineId: src.salesOrderLineId }, orderBy: { docNo: 'asc' },
      include: { documentRevisions: { where: { status: 'AFC' }, orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    const oldTag = src.salesOrderLine?.tag || '\u0000';
    const swap = (text: string | null | undefined) => (text ? text.split(oldTag).join(to.tag) : undefined);
    const prefix = src.jobNo && src.itemNo ? `${src.jobNo}-${src.itemNo}-` : null;
    const used = new Set<string>();
    const numberOf = (d: { docNo: string; type: DocType }) => {
      const suffix = (prefix && d.docNo.startsWith(prefix) ? d.docNo.slice(prefix.length) : /-\d{3}-(.+)$/.exec(d.docNo)?.[1]) || d.type;
      let no = `${to.jobNo}-${to.itemNo}-${suffix}`;
      for (let n = 2; used.has(no); n++) no = `${to.jobNo}-${to.itemNo}-${suffix}-${n}`;
      used.add(no);
      return no;
    };
    const cw = src.copperWorkOrders[0];
    return {
      source: { id: src.id, orderNo: src.orderNo, familyId: src.familyId },
      routingCode: src.routing?.code, itpCode: src.itp?.code,
      bom: src.designBom
        ? {
            revision: '0',
            lines: src.designBom.designBomLines.map((l) => ({ position: l.position ?? undefined, itemNo: l.item.itemNo, quantity: Number(l.quantity), section: l.section ?? undefined, operationCode: l.operationCode ?? undefined, mustScan: l.mustScan, torqueNm: l.torqueNm ?? undefined, notes: l.notes ?? undefined })),
            wires: src.designBom.wireListLines.map((w) => ({ wireNo: w.wireNo, fromTerminal: w.fromTerminal, toTerminal: w.toTerminal, crossSectionMm2: w.crossSectionMm2 ?? undefined, color: w.color ?? undefined, markerText: w.markerText ?? undefined, ferrule: w.ferrule ?? undefined, lengthMm: w.lengthMm ?? undefined })),
          } satisfies ErpBom
        : undefined,
      documents: docs.filter((d) => d.documentRevisions.length).map((d) => ({
        // A copy is a new drawing of the new order: it starts at revision 0, and the customer has not reviewed it.
        docNo: numberOf(d), title: swap(d.title) ?? d.title, titleAr: swap(d.titleAr), type: d.type, revision: '0',
        changeSummary: `Copied from ${d.docNo} rev ${d.documentRevisions[0].revision} (${src.orderNo})`,
      })) satisfies ErpDocument[],
      nameplates: src.nameplateLines.map((p) => ({ position: p.position, designation: swap(p.designation) ?? p.designation, textEn: swap(p.textEn) ?? p.textEn, textAr: swap(p.textAr), quantity: p.quantity })) satisfies ErpNameplate[],
      busbar: cw
        ? ({ pieces: cw.quantity, finish: cw.finish ?? undefined, lengthMm: cw.requiredLengthMm && cw.quantity ? Math.round(cw.requiredLengthMm / cw.quantity) : undefined, materialItemNo: cw.materialItem?.itemNo } satisfies ErpBusbar)
        : undefined,
    };
  }

  /** Inbound and outbound ERP traffic for the integration page. */
  async log(user: Actor) {
    requirePermission(user, 'master:read');
    const factoryId = factoryOf(user);
    return this.prisma.integrationMessage.findMany({ where: { factoryId }, orderBy: { createdAt: 'desc' }, take: 100 });
  }

  /**
   * A sample feed for the "receive a job from ERP" demo button. The engineering
   * package is copied from the latest work order of the same product family, so
   * the new job arrives complete, as the client's ERP / Engineering would send it.
   */
  async sample(user: Actor, projectCode?: string, familyCode?: string) {
    requirePermission(user, 'master:write');
    const factoryId = factoryOf(user);
    const tpl = await this.prisma.productionOrder.findFirst({
      where: { factoryId, designBomId: { not: null }, ...(familyCode ? { family: { code: familyCode } } : { jobNo: { not: null } }) },
      orderBy: { createdAt: 'desc' },
      include: {
        family: true, salesOrderLine: { include: { salesOrder: { include: { project: true } } } }, itp: true, nameplateLines: true, routing: { select: { code: true } }, copperWorkOrders: { take: 1, include: { materialItem: { select: { itemNo: true } } } },
        designBom: { include: { designBomLines: { include: { item: true }, orderBy: { lineNo: 'asc' } }, wireListLines: true } },
      },
    });
    if (!tpl?.designBom) throw new NotFoundException('No work order with a BOM to copy the sample from');
    const job = String(12600 + Math.floor(Math.random() * 300));
    const project = projectCode ?? tpl.salesOrderLine?.salesOrder.project?.code;
    const docs = await this.prisma.document.findMany({ where: { factoryId, salesOrderLineId: tpl.salesOrderLineId }, include: { documentRevisions: { where: { status: 'AFC' }, take: 1 } } });
    const day = 86400000;
    return {
      jobNo: job, projectCode: project, title: `Job ${job} MV switchgear line-up`, priority: 2,
      edcSteelParts: new Date(Date.now() + 5 * day).toISOString(), etaPurchased: new Date(Date.now() + 9 * day).toISOString(),
      requiredDate: new Date(Date.now() + 45 * day).toISOString(),
      items: [1, 2].map((n) => {
        const itemNo = String(n).padStart(3, '0');
        const tag = `G26-0${job.slice(-2)}-SG-${300 + n}`;
        const oldTag = tpl.salesOrderLine?.tag ?? '#';
        const cw = tpl.copperWorkOrders[0];
        return {
          itemNo, tag, familyCode: tpl.family.code, quantity: 1, orderType: tpl.orderType,
          ratedCurrentA: tpl.salesOrderLine?.ratedCurrentA ?? undefined, shortCircuitKa: tpl.salesOrderLine?.shortCircuitKa ?? undefined,
          plannedStart: new Date(Date.now() + 10 * day).toISOString(), plannedEnd: new Date(Date.now() + 35 * day).toISOString(),
          routingCode: tpl.routing?.code, itpCode: tpl.itp?.code,
          // The main bus of the first section is epoxy insulated (shot blasted at the Steel Center first); the rest is tinned.
          busbar: { drawingControlNo: `DCN-${job}-${itemNo}-BB1`, pieces: cw?.quantity ?? 24, finish: n === 1 ? 'TIN+EPOXY' : (cw?.finish ?? 'TIN'), lengthMm: cw?.requiredLengthMm && cw.quantity ? Math.round(cw.requiredLengthMm / cw.quantity) : 980, materialItemNo: cw?.materialItem?.itemNo },
          bom: {
            revision: '0',
            lines: tpl.designBom!.designBomLines.map((l) => ({ position: l.position ?? undefined, itemNo: l.item.itemNo, quantity: Number(l.quantity), section: l.section ?? undefined, operationCode: l.operationCode ?? undefined, mustScan: l.mustScan, torqueNm: l.torqueNm ?? undefined })),
            wires: tpl.designBom!.wireListLines.map((w) => ({ wireNo: w.wireNo, fromTerminal: w.fromTerminal, toTerminal: w.toTerminal, crossSectionMm2: w.crossSectionMm2 ?? undefined, color: w.color ?? undefined, markerText: w.markerText ?? undefined })),
          },
          documents: [
            ...docs.filter((d) => d.type !== 'WORK_INSTRUCTION').map((d) => ({ docNo: `${job}-${itemNo}-${/-\d{3}-(.+)$/.exec(d.docNo)?.[1] ?? d.type}`, title: d.title.replace(oldTag, tag), titleAr: d.titleAr?.replace(oldTag, tag) ?? undefined, type: d.type, revision: d.documentRevisions[0]?.revision ?? 'A', status: 'AFC' as const, customerCode: d.documentRevisions[0]?.customerCode ?? undefined })),
            { docNo: `${job}-${itemNo}-WI`, title: `${tag} work instruction: assembly sequence and torque values`, titleAr: `${tag} تعليمات العمل: تسلسل التجميع وقيم العزم`, type: 'WORK_INSTRUCTION' as DocType, revision: '0', status: 'AFC' as const },
          ],
          nameplates: tpl.nameplateLines.map((p) => ({ position: p.position, designation: p.designation, textEn: p.textEn.replace(oldTag, tag), textAr: p.textAr ?? undefined, quantity: p.quantity })),
        };
      }),
    };
  }
}
