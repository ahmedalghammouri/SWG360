/**
 * Rules the generic data API applies to a few configuration tables before it
 * writes. The API is table-driven, but these records steer the shop floor: a
 * routing step that waits for a step of another routing, or for itself, would
 * leave released work that can never start.
 */
import { BadRequestException } from '@nestjs/common';

import type { PrismaService } from '../../database/prisma.service';

interface Actor { id: string; factoryId: string | null }
type Data = Record<string, unknown>;

const APPROVED = new Set(['APPROVED', 'AFC']);
/** Revision-controlled setup records: approving one records who and when. */
const REVISIONED = new Set(['RoutingTemplate', 'Itp', 'TestPlan']);

export async function applyWriteRules(
  prisma: PrismaService, model: string, user: Actor, data: Data, before: Data | null,
): Promise<void> {
  if (REVISIONED.has(model) && typeof data.status === 'string') {
    const was = before ? String(before.status ?? '') : '';
    if (APPROVED.has(data.status) && !APPROVED.has(was)) {
      // Approved from the screen: the approver is the person who saved it.
      if (data.approvedById == null) data.approvedById = user.id;
      if (data.approvedAt == null) data.approvedAt = new Date();
    }
  }

  if (model === 'RoutingOpDependency') {
    const operationId = String(data.operationId ?? before?.operationId ?? '');
    const predecessorId = String(data.predecessorId ?? before?.predecessorId ?? '');
    if (!operationId || !predecessorId) return;
    if (operationId === predecessorId) throw new BadRequestException('A step cannot wait for itself');
    const ops = await prisma.routingOperation.findMany({ where: { id: { in: [operationId, predecessorId] } }, select: { id: true, routingId: true } });
    const op = ops.find((o) => o.id === operationId);
    const pred = ops.find((o) => o.id === predecessorId);
    if (!op || !pred) return; // the reference check of the data API answers this one
    if (op.routingId !== pred.routingId) throw new BadRequestException('Both steps must belong to the same routing');
    // No circle: the step to wait for must not itself wait, directly or through others, for this step.
    const edges = await prisma.routingOpDependency.findMany({ where: { operation: { routingId: op.routingId } }, select: { operationId: true, predecessorId: true } });
    const waitsFor = new Map<string, string[]>();
    for (const e of edges) waitsFor.set(e.operationId, [...(waitsFor.get(e.operationId) ?? []), e.predecessorId]);
    const seen = new Set<string>();
    const stack = [predecessorId];
    while (stack.length) {
      const cur = stack.pop()!;
      if (cur === operationId) throw new BadRequestException('These steps would wait for each other in a circle');
      if (seen.has(cur)) continue;
      seen.add(cur);
      stack.push(...(waitsFor.get(cur) ?? []));
    }
  }

  if (model === 'ProductFamily') {
    const factoryId = (before?.factoryId as string | undefined) ?? (data.factoryId as string | undefined) ?? user.factoryId ?? undefined;
    if (data.defaultRoutingId != null && data.defaultRoutingId !== '') {
      const r = await prisma.routingTemplate.findFirst({ where: { id: String(data.defaultRoutingId), ...(factoryId ? { factoryId } : {}) }, select: { id: true } });
      if (!r) throw new BadRequestException('The default routing was not found in this plant');
    }
    if (data.defaultTestPlanId != null && data.defaultTestPlanId !== '') {
      const t = await prisma.testPlan.findFirst({ where: { id: String(data.defaultTestPlanId), ...(factoryId ? { factoryId } : {}) }, select: { id: true } });
      if (!t) throw new BadRequestException('The default test plan was not found in this plant');
    }
  }

  if (model === 'ShiftPattern') {
    const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
    for (const k of ['startTime', 'endTime'] as const) {
      if (data[k] != null && !hhmm.test(String(data[k]))) throw new BadRequestException('Shift times must be written as HH:mm');
    }
    if (data.workDays != null) {
      const days = String(data.workDays).split(',').map((d) => d.trim().toUpperCase()).filter(Boolean);
      const known = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
      if (!days.length || days.some((d) => !known.includes(d))) throw new BadRequestException('Working days are written as SUN,MON,TUE,WED,THU,FRI,SAT separated by commas');
      data.workDays = known.filter((d) => days.includes(d)).join(',');
    }
  }
}
