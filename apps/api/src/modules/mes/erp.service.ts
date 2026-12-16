import { randomUUID } from 'node:crypto';

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { MesCore } from './core.service';
import { PrepService } from './prep.service';
import { type Actor, factoryOf, nextNo, requirePermission } from './common';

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
  }>;
}

/**
 * INT-001 ERP / Engineering → MES. The released job and its PRIF arrive from
 * Oracle; the MES creates one work order per item with the planner's dates and
 * starts production preparation (PP-01). Every inbound message is logged with
 * an idempotency key, so a resend never duplicates orders.
 */
@Injectable()
export class ErpService {
  constructor(private readonly prisma: PrismaService, private readonly core: MesCore, private readonly prep: PrepService) {}

  async inbound(user: Actor, body: ErpWorkOrderFeed) {
    requirePermission(user, 'master:write');
    const factoryId = factoryOf(user);
    if (!body?.jobNo || !body.projectCode || !body.items?.length) throw new BadRequestException('jobNo, projectCode and items are required');
    const key = `ERP-WO:${factoryId}:${body.jobNo}:${body.items.map((i) => i.itemNo).sort().join(',')}`;
    const seen = await this.prisma.integrationMessage.findUnique({ where: { idempotencyKey: key } });
    if (seen) return { duplicate: true, messageId: seen.id, response: seen.response };

    const project = await this.prisma.project.findFirst({ where: { factoryId, code: body.projectCode } });
    if (!project) throw new NotFoundException(`Project ${body.projectCode} is not known to the MES`);
    const families = await this.prisma.productFamily.findMany({ where: { factoryId, code: { in: [...new Set(body.items.map((i) => i.familyCode))] } } });
    for (const i of body.items) {
      const f = families.find((x) => x.code === i.familyCode);
      if (!f) throw new BadRequestException(`Unknown product family ${i.familyCode}`);
      if (!f.defaultRoutingId) throw new BadRequestException(`Product family ${i.familyCode} has no default routing`);
    }

    const prifNo = body.prifNo ?? (await nextNo(this.prisma, 'prif', 'prifNo', factoryId, 'PRIF'));
    const prif = await this.prisma.prif.create({
      data: {
        factoryId, prifNo, projectId: project.id, jobNo: body.jobNo, title: body.title ?? `Job ${body.jobNo}`, priority: body.priority ?? 3, status: 'RELEASED',
        scheduledAt: new Date(), edcSteelParts: body.edcSteelParts ? new Date(body.edcSteelParts) : null, etaPurchased: body.etaPurchased ? new Date(body.etaPurchased) : null,
        requiredDate: body.requiredDate ? new Date(body.requiredDate) : null, oracleRef: body.jobNo, masterPlannerId: user.id,
      },
    });
    const so = (await this.prisma.salesOrder.findFirst({ where: { factoryId, projectId: project.id, orderNo: `JOB-${body.jobNo}` } }))
      ?? (await this.prisma.salesOrder.create({ data: { factoryId, projectId: project.id, orderNo: `JOB-${body.jobNo}`, orderDate: new Date() } }));
    let lineNo = await this.prisma.salesOrderLine.count({ where: { salesOrderId: so.id } });
    const created: Array<{ orderNo: string; itemNo: string; id: string }> = [];
    for (const i of body.items) {
      const f = families.find((x) => x.code === i.familyCode)!;
      const line = await this.prisma.salesOrderLine.create({
        data: { salesOrderId: so.id, lineNo: ++lineNo, tag: i.tag, description: i.description, familyId: f.id, quantity: i.quantity ?? 1, ratedCurrentA: i.ratedCurrentA, shortCircuitKa: i.shortCircuitKa, standard: f.standard, requiredDate: body.requiredDate ? new Date(body.requiredDate) : null },
      });
      const orderNo = await nextNo(this.prisma, 'productionOrder', 'orderNo', factoryId, `WO-${String(new Date().getFullYear()).slice(2)}`);
      const o = await this.prisma.productionOrder.create({
        data: {
          factoryId, orderNo, salesOrderLineId: line.id, familyId: f.id, routingId: f.defaultRoutingId!, testPlanId: f.defaultTestPlanId, quantity: i.quantity ?? 1,
          priority: body.priority ?? 3, plannedStart: i.plannedStart ? new Date(i.plannedStart) : null, plannedEnd: i.plannedEnd ? new Date(i.plannedEnd) : null,
          oracleJobId: `${body.jobNo}-${i.itemNo}`, orderType: i.orderType ?? 'COMBINED', jobNo: body.jobNo, itemNo: i.itemNo, prifId: prif.id,
          edcSteelParts: prif.edcSteelParts, etaPurchased: prif.etaPurchased,
        },
      });
      await this.prep.intake(user, o.id);
      created.push({ orderNo, itemNo: i.itemNo, id: o.id });
    }
    const response = { prifNo, orders: created };
    const msg = await this.prisma.integrationMessage.create({
      data: { factoryId, direction: 'INBOUND', system: 'ORACLE_EBS', messageType: 'WORK_ORDER_RELEASE', entityType: 'Prif', entityId: prif.id, payload: body as unknown as Prisma.InputJsonValue, response: response as Prisma.InputJsonValue, status: 'ACKNOWLEDGED', idempotencyKey: key, ackAt: new Date() },
    });
    this.core.emit('swg.erp.received', { factoryId, title: `Job ${body.jobNo} received from ERP`, message: `${prifNo}: ${created.length} work order(s) waiting for preparation`, link: '/preparation' });
    return { duplicate: false, messageId: msg.id, ...response };
  }

  /** Inbound and outbound ERP traffic for the integration page. */
  async log(user: Actor) {
    requirePermission(user, 'master:read');
    const factoryId = factoryOf(user);
    return this.prisma.integrationMessage.findMany({ where: { factoryId }, orderBy: { createdAt: 'desc' }, take: 100 });
  }

  /** A sample feed for the demo button ("simulate Oracle"). */
  sample(projectCode: string, familyCode: string) {
    const job = String(12600 + Math.floor(Math.random() * 300));
    return {
      jobNo: job, projectCode, title: `Job ${job} MV switchgear line-up`, priority: 2,
      edcSteelParts: new Date(Date.now() + 5 * 86400000).toISOString(), etaPurchased: new Date(Date.now() + 9 * 86400000).toISOString(),
      requiredDate: new Date(Date.now() + 45 * 86400000).toISOString(),
      items: [1, 2].map((n) => ({ itemNo: String(n).padStart(3, '0'), tag: `G26-0${job.slice(-2)}-SG-${300 + n}`, familyCode, quantity: 1, plannedStart: new Date(Date.now() + 10 * 86400000).toISOString(), plannedEnd: new Date(Date.now() + 35 * 86400000).toISOString() })),
      _ref: randomUUID().slice(0, 8),
    };
  }
}
