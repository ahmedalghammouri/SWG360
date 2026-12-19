import { Injectable } from '@nestjs/common';
import type { Department, Prisma } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { isAdmin } from '../../common/rbac/admin';
import { type Said, type SaidKey, say } from '../../common/say';
import { type Actor, can } from './common';

const HOUR = 3_600_000;
const TAKE = 100;

/** Everything the inbox can hold. Each kind is a record that already waits in its own flow; none is a new state. */
export type InboxKind =
  | 'prif-schedule' | 'package-correction' | 'package-review' | 'material-confirm' | 'shortage-plan' | 'readiness-approval' | 'release-blocked'
  | 'task' | 'stage-approval' | 'hold-point' | 'rework'
  | 'customer-tag' | 'ncr-disposition' | 'ncr-close' | 'iqi-start' | 'iqi-approval' | 'capa-action'
  | 'test-ready' | 'fat-schedule' | 'fat-run' | 'fat-finding' | 'fat-verify'
  | 'databook-release' | 'shipping-prep' | 'dispatch' | 'archive'
  | 'permit-approval';

/** The part of the plant a kind belongs to: the inbox groups by it. */
export type InboxArea = 'preparation' | 'production' | 'quality' | 'test' | 'shipping' | 'safety';

export const INBOX_KINDS: Record<InboxKind, { area: InboxArea; label: string; waitsOn: string }> = {
  'prif-schedule': { area: 'preparation', label: 'PRIF to schedule', waitsOn: 'Master planner' },
  'package-correction': { area: 'preparation', label: 'Package to correct', waitsOn: 'Engineering' },
  'package-review': { area: 'preparation', label: 'Package review', waitsOn: 'Production supervisor' },
  'material-confirm': { area: 'preparation', label: 'Material confirmation', waitsOn: 'Warehouse' },
  'shortage-plan': { area: 'preparation', label: 'Shortage planning', waitsOn: 'Material planner' },
  'readiness-approval': { area: 'preparation', label: 'Readiness approval', waitsOn: 'Production supervisor' },
  'release-blocked': { area: 'preparation', label: 'Release blocked', waitsOn: 'Planner' },
  task: { area: 'production', label: 'Task assigned', waitsOn: 'Operator' },
  'stage-approval': { area: 'production', label: 'Stage approval', waitsOn: 'Department leader' },
  'customer-tag': { area: 'quality', label: 'Customer tag', waitsOn: 'QC inspector' },
  'hold-point': { area: 'quality', label: 'Hold point', waitsOn: 'QC inspector' },
  rework: { area: 'production', label: 'Rework', waitsOn: 'Production supervisor' },
  'ncr-disposition': { area: 'quality', label: 'NCR disposition', waitsOn: 'Quality manager' },
  'ncr-close': { area: 'quality', label: 'NCR to close', waitsOn: 'Quality manager' },
  'iqi-start': { area: 'quality', label: 'Integrated inspection', waitsOn: 'QC inspector' },
  'iqi-approval': { area: 'quality', label: 'IQI approval', waitsOn: 'Quality supervisor' },
  'capa-action': { area: 'quality', label: 'CAPA action', waitsOn: 'Action owner' },
  'test-ready': { area: 'test', label: 'Routine test', waitsOn: 'Test engineer' },
  'fat-schedule': { area: 'test', label: 'FAT to book', waitsOn: 'Test engineer' },
  'fat-run': { area: 'test', label: 'FAT due', waitsOn: 'Test engineer' },
  'fat-finding': { area: 'test', label: 'FAT finding', waitsOn: 'Department leader' },
  'fat-verify': { area: 'test', label: 'FAT finding to verify', waitsOn: 'Quality' },
  'databook-release': { area: 'shipping', label: 'Data book release', waitsOn: 'Quality manager' },
  'shipping-prep': { area: 'shipping', label: 'Shipping preparation', waitsOn: 'Logistics' },
  dispatch: { area: 'shipping', label: 'Shipment', waitsOn: 'Logistics' },
  archive: { area: 'shipping', label: 'Archive the record', waitsOn: 'Quality manager' },
  'permit-approval': { area: 'safety', label: 'Permit approval', waitsOn: 'Permit approver' },
};

export interface InboxItem {
  kind: InboxKind;
  area: InboxArea;
  /** the record that waits */
  id: string;
  /** its number: an order, an MR, a serial, an NCR */
  ref: string;
  /** what to do, in English; `i18n` is the same sentence for the screen's language */
  title: string;
  i18n: SaidKey;
  jobNo: string | null;
  link: string;
  /** since when it waits */
  since: string;
  /** by when it is needed, where the record says so */
  due: string | null;
  ageHours: number;
  overdue: boolean;
  /** critical NCR, critical shortage, a due date already passed */
  urgent: boolean;
  /** it is the caller's own: assigned to them, owned by them */
  mine: boolean;
  /** who it waits on, as a role or a person */
  waitsOn: string;
}

/** Who approves a stage or corrects a FAT finding of each department. */
export const DEPT_LEADER: Record<string, string> = {
  MECHANICAL: 'Mechanical leader', ELECTRICAL: 'Electrical leader', COPPER: 'Copper supervisor', QUALITY: 'Quality supervisor', WAREHOUSE: 'Warehouse', SHIPPING: 'Logistics', PLANNING: 'Planner', ENGINEERING: 'Engineering',
};

/** Department leaders see the stage approvals and FAT findings of their own department. */
const DEPARTMENTS: Department[] = ['PLANNING', 'WAREHOUSE', 'COPPER', 'MECHANICAL', 'ELECTRICAL', 'QUALITY', 'SHIPPING', 'ENGINEERING'];
export function departmentOf(role: string, department: string | null | undefined): Department | null {
  if (role !== 'DEPARTMENT_LEADER' || !department) return null;
  const d = department.trim().toUpperCase();
  return DEPARTMENTS.find((x) => x === d) ?? null;
}

/** Same order everywhere: the caller's own first, then what is urgent or late, then the oldest. */
export function sortInbox(items: InboxItem[]) {
  return items.sort((a, b) => Number(b.mine) - Number(a.mine) || Number(b.urgent || b.overdue) - Number(a.urgent || a.overdue) || a.since.localeCompare(b.since) || a.ref.localeCompare(b.ref));
}

/**
 * What waits for the caller now. Every item is read from the records each
 * flow already keeps (a package in review, a material request not confirmed,
 * a stage waiting for its leader, an NCR without a disposition...) and shown
 * to the people who may act on it: the same permission the action itself
 * asks for. Items assigned to the caller or owned by them come first.
 */
@Injectable()
export class InboxService {
  constructor(private readonly prisma: PrismaService) {}

  async inbox(user: Actor) {
    const now = Date.now();
    if (!user.factoryId) return this.answer([], now, 'Select a factory to see what waits for you');
    const factoryId = user.factoryId;
    const me = await this.prisma.user.findUnique({ where: { id: user.id }, select: { department: true } });
    const dept = departmentOf(user.role, me?.department);
    const out: InboxItem[] = [];

    const push = (kind: InboxKind, x: { id: string; ref: string; said: Said; jobNo?: string | null; link: string; since: Date; due?: Date | null; urgent?: boolean; mine?: boolean; waitsOn?: string | null }) => {
      const meta = INBOX_KINDS[kind];
      const overdue = !!x.due && +x.due < now;
      out.push({
        kind, area: meta.area, id: x.id, ref: x.ref, title: x.said.message, i18n: x.said.i18n, jobNo: x.jobNo ?? null, link: x.link,
        since: x.since.toISOString(), due: x.due ? x.due.toISOString() : null, ageHours: Math.max(0, Math.round(((now - +x.since) / HOUR) * 10) / 10),
        overdue, urgent: !!x.urgent || overdue, mine: !!x.mine, waitsOn: x.waitsOn || meta.waitsOn,
      });
    };

    const tasks: Array<Promise<void>> = [];
    const add = (when: boolean, run: () => Promise<void>) => { if (when) tasks.push(run()); };
    const openOrder: Prisma.ProductionOrderWhereInput = { factoryId, deletedAt: null, status: { notIn: ['CLOSED', 'CANCELLED', 'COMPLETED'] } };

    // ── preparation
    add(can(user, 'prep:write') && can(user, 'master:write'), async () => {
      const prifs = await this.prisma.prif.findMany({ where: { factoryId, status: 'DRAFT' }, orderBy: { createdAt: 'asc' }, take: TAKE, select: { id: true, prifNo: true, jobNo: true, title: true, requiredDate: true, createdAt: true, masterPlannerId: true } });
      for (const p of prifs) push('prif-schedule', { id: p.id, ref: p.prifNo, said: say`Schedule ${p.prifNo} for job ${p.jobNo}`, jobNo: p.jobNo, link: `/jobs/${encodeURIComponent(p.jobNo)}`, since: p.createdAt, due: p.requiredDate, mine: p.masterPlannerId === user.id });
    });

    add(can(user, 'prep:approve') || can(user, 'engineering:write'), async () => {
      const orders = await this.prisma.productionOrder.findMany({
        where: { ...openOrder, prepStatus: 'PACKAGE_REVIEW' }, orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }], take: TAKE,
        select: { id: true, orderNo: true, jobNo: true, plannedStart: true, createdAt: true, productionPackageItems: { where: { isMandatory: true, status: { in: ['MISSING', 'OBSOLETE', 'CORRECTION_REQUESTED'] } }, select: { updatedAt: true } } },
      });
      for (const o of orders) {
        const problems = o.productionPackageItems.length;
        if (problems && can(user, 'engineering:write')) {
          const since = new Date(Math.min(...o.productionPackageItems.map((i) => +i.updatedAt)));
          push('package-correction', { id: o.id, ref: o.orderNo, said: say`Complete the production package of ${o.orderNo}: ${problems} document(s) missing or to correct`, jobNo: o.jobNo, link: `/orders?id=${o.id}`, since, due: o.plannedStart });
        }
        if (!problems && can(user, 'prep:approve')) {
          push('package-review', { id: o.id, ref: o.orderNo, said: say`Review the production package of ${o.orderNo}`, jobNo: o.jobNo, link: `/preparation?id=${o.id}`, since: o.createdAt, due: o.plannedStart });
        }
      }
    });

    add(can(user, 'prep:write') && can(user, 'materials:write'), async () => {
      const [requests, shortages] = await Promise.all([
        this.prisma.materialRequest.findMany({
          where: { factoryId, status: { in: ['ISSUED', 'IN_REVIEW'] }, OR: [{ productionOrderId: null }, { productionOrder: { deletedAt: null, status: { notIn: ['CANCELLED', 'CLOSED'] } } }] },
          orderBy: [{ neededBy: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }], take: TAKE,
          select: { id: true, mrNo: true, warehouse: true, neededBy: true, createdAt: true, productionOrder: { select: { id: true, orderNo: true, jobNo: true } }, copperWorkOrder: { select: { id: true, cwoNo: true, jobNo: true } } },
        }),
        this.prisma.shortageItem.findMany({
          where: { factoryId, OR: [{ status: { in: ['OPEN', 'CRITICAL'] } }, { status: 'ACTION_ASSIGNED', eta: { lt: new Date(now) } }] },
          orderBy: { createdAt: 'asc' }, take: TAKE,
          select: {
            id: true, status: true, eta: true, ownerId: true, createdAt: true, item: { select: { itemNo: true } },
            productionOrder: { select: { id: true, orderNo: true, jobNo: true, plannedStart: true } }, copperWorkOrder: { select: { id: true, cwoNo: true, jobNo: true, plannedStart: true } },
          },
        }),
      ]);
      for (const r of requests) {
        const of = r.productionOrder?.orderNo ?? r.copperWorkOrder?.cwoNo ?? '';
        const link = r.productionOrder ? `/preparation?id=${r.productionOrder.id}` : r.copperWorkOrder ? `/copper?id=${r.copperWorkOrder.id}` : '/preparation';
        push('material-confirm', { id: r.id, ref: r.mrNo, said: say`Confirm ${r.mrNo} for ${of}`, jobNo: r.productionOrder?.jobNo ?? r.copperWorkOrder?.jobNo, link, since: r.createdAt, due: r.neededBy });
      }
      for (const s of shortages) {
        const of = s.productionOrder?.orderNo ?? s.copperWorkOrder?.cwoNo ?? '';
        const link = s.productionOrder ? `/preparation?id=${s.productionOrder.id}` : s.copperWorkOrder ? `/copper?id=${s.copperWorkOrder.id}` : '/preparation';
        const late = s.status === 'ACTION_ASSIGNED';
        const said = late ? say`${s.item.itemNo} for ${of} is past its ETA` : s.status === 'CRITICAL' ? say`Find a way to replenish ${s.item.itemNo} for ${of}` : say`Plan the replenishment of ${s.item.itemNo} for ${of}`;
        push('shortage-plan', {
          id: s.id, ref: s.item.itemNo, said, jobNo: s.productionOrder?.jobNo ?? s.copperWorkOrder?.jobNo, link, since: s.createdAt,
          due: late ? s.eta : s.productionOrder?.plannedStart ?? s.copperWorkOrder?.plannedStart ?? null, urgent: s.status === 'CRITICAL', mine: !!s.ownerId && s.ownerId === user.id,
        });
      }
    });

    add(can(user, 'prep:approve') && can(user, 'production:release'), async () => {
      const orders = await this.prisma.productionOrder.findMany({
        where: { ...openOrder, status: { in: ['PLANNED', 'RELEASE_BLOCKED'] }, prepStatus: 'MATERIAL_READY', holds: { none: { status: 'ACTIVE', panelId: null } } },
        orderBy: [{ priority: 'asc' }, { plannedStart: { sort: 'asc', nulls: 'last' } }], take: TAKE,
        select: { id: true, orderNo: true, jobNo: true, plannedStart: true, materialReadyAt: true, updatedAt: true },
      });
      for (const o of orders) push('readiness-approval', { id: o.id, ref: o.orderNo, said: say`Approve the readiness of ${o.orderNo} and release it`, jobNo: o.jobNo, link: `/preparation?id=${o.id}`, since: o.materialReadyAt ?? o.updatedAt, due: o.plannedStart });
    });

    add(can(user, 'production:release') && can(user, 'production:write'), async () => {
      const orders = await this.prisma.productionOrder.findMany({
        where: { ...openOrder, status: 'RELEASE_BLOCKED' }, orderBy: { updatedAt: 'asc' }, take: TAKE,
        select: { id: true, orderNo: true, jobNo: true, plannedStart: true, updatedAt: true },
      });
      for (const o of orders) push('release-blocked', { id: o.id, ref: o.orderNo, said: say`Clear what blocks the release of ${o.orderNo}`, jobNo: o.jobNo, link: `/orders?id=${o.id}`, since: o.updatedAt, due: o.plannedStart });
    });

    // ── production
    add(can(user, 'production:execute'), async () => {
      const employee = await this.prisma.employee.findFirst({ where: { factoryId, userId: user.id, isActive: true }, select: { id: true, teamMembers: { where: { toDate: null }, select: { teamId: true } } } });
      if (!employee) return;
      const teams = employee.teamMembers.map((t) => t.teamId);
      const rows = await this.prisma.taskAssignment.findMany({
        where: {
          factoryId, isActive: true, operation: { status: { in: ['READY', 'IN_PROGRESS', 'PAUSED'] } },
          OR: [{ employeeId: employee.id }, ...(teams.length ? [{ employeeId: null, teamId: { in: teams } }] : [])],
        },
        orderBy: [{ plannedStart: { sort: 'asc', nulls: 'last' } }, { sequence: 'asc' }], take: TAKE,
        select: {
          id: true, employeeId: true, plannedStart: true, createdAt: true, team: { select: { name: true } },
          operation: { select: { id: true, opNo: true, name: true, status: true, panel: { select: { id: true, serialNo: true, jobNo: true } } } },
        },
      });
      const seen = new Set<string>();
      const onTablet = can(user, 'station:operate');
      for (const a of rows) {
        if (seen.has(a.operation.id)) continue;
        seen.add(a.operation.id);
        const p = a.operation.panel;
        const said = a.operation.status === 'READY' ? say`Start ${a.operation.opNo} ${a.operation.name} on ${p.serialNo}` : say`Finish ${a.operation.opNo} ${a.operation.name} on ${p.serialNo}`;
        push('task', {
          id: a.operation.id, ref: p.serialNo, said, jobNo: p.jobNo, link: onTablet ? `/hub/unit/${p.id}` : `/station/traveler/${p.id}`,
          since: a.createdAt, due: a.plannedStart, mine: a.employeeId === employee.id, waitsOn: a.employeeId ? null : a.team?.name ?? null,
        });
      }
    });

    add(can(user, 'production:approve'), async () => {
      const ops = await this.prisma.panelOperation.findMany({
        where: { factoryId, approvalStatus: 'PENDING', ...(dept ? { department: dept } : {}), OR: [{ performedById: null }, { performedById: { not: user.id } }] },
        orderBy: { completedAt: 'asc' }, take: TAKE,
        select: { id: true, opNo: true, name: true, clientStep: true, department: true, completedAt: true, updatedAt: true, panel: { select: { id: true, serialNo: true, jobNo: true } } },
      });
      for (const o of ops) push('stage-approval', { id: o.id, ref: o.panel.serialNo, said: say`Approve ${o.clientStep ?? String(o.opNo)} ${o.name} on ${o.panel.serialNo}`, jobNo: o.panel.jobNo, link: '/approvals', since: o.completedAt ?? o.updatedAt, waitsOn: DEPT_LEADER[o.department ?? ''] });
    });

    add(can(user, 'production:write') && can(user, 'production:approve'), async () => {
      const rework = await this.prisma.reworkOrder.findMany({
        where: { factoryId, status: { in: ['OPEN', 'IN_PROGRESS'] } }, orderBy: { createdAt: 'asc' }, take: TAKE,
        select: { id: true, reworkNo: true, ncrId: true, createdAt: true, panel: { select: { id: true, serialNo: true, jobNo: true } } },
      });
      for (const r of rework) push('rework', { id: r.id, ref: r.reworkNo, said: say`Carry out ${r.reworkNo} on ${r.panel.serialNo}`, jobNo: r.panel.jobNo, link: r.ncrId ? `/quality/ncr/${r.ncrId}` : `/station/traveler/${r.panel.id}`, since: r.createdAt });
    });

    // ── quality
    add(can(user, 'quality:write'), async () => {
      const [points, iqiReady, verify, untagged] = await Promise.all([
        this.prisma.panelOperation.findMany({
          where: { factoryId, isHoldPoint: true, verifiedById: null, status: { in: ['IN_PROGRESS', 'PAUSED'] }, OR: [{ performedById: null }, { performedById: { not: user.id } }] },
          orderBy: { startedAt: 'asc' }, take: TAKE,
          select: { id: true, opNo: true, name: true, startedAt: true, updatedAt: true, panel: { select: { id: true, serialNo: true, jobNo: true } } },
        }),
        this.prisma.panelOperation.findMany({
          where: { factoryId, stage: { code: 'IQI' }, status: 'READY', panel: { inspections: { none: { type: 'INTEGRATED', result: 'PENDING' } } } },
          orderBy: { updatedAt: 'asc' }, take: TAKE,
          select: { id: true, updatedAt: true, panel: { select: { id: true, serialNo: true, jobNo: true } } },
        }),
        this.prisma.punchItem.findMany({
          where: { status: 'ACTION_DONE', fat: { factoryId } }, orderBy: { actionAt: 'asc' }, take: TAKE,
          select: { id: true, itemNo: true, description: true, actionAt: true, updatedAt: true, fat: { select: { id: true, fatNo: true } }, panel: { select: { jobNo: true } } },
        }),
        // a unit of a family that needs the customer tag cannot start before quality adds it (Q33)
        this.prisma.panelUnit.findMany({
          where: {
            factoryId, customerTagAt: null, status: { in: ['RELEASED', 'KITTED', 'IN_ASSEMBLY'] }, panelOperations: { none: { startedAt: { not: null } } },
            productionOrder: { status: { in: ['RELEASED', 'IN_PROGRESS'] }, family: { requiresCustomerTag: true } },
          },
          orderBy: { createdAt: 'asc' }, take: TAKE,
          select: { id: true, serialNo: true, jobNo: true, createdAt: true, productionOrder: { select: { releasedAt: true, plannedStart: true } } },
        }),
      ]);
      for (const u of untagged) push('customer-tag', { id: u.id, ref: u.serialNo, said: say`Add the customer tag of ${u.serialNo} before it starts`, jobNo: u.jobNo, link: '/iqi', since: u.productionOrder.releasedAt ?? u.createdAt, due: u.productionOrder.plannedStart });
      for (const o of points) push('hold-point', { id: o.id, ref: o.panel.serialNo, said: say`Verify the hold point ${o.opNo} ${o.name} on ${o.panel.serialNo}`, jobNo: o.panel.jobNo, link: `/station/traveler/${o.panel.id}`, since: o.startedAt ?? o.updatedAt });
      for (const o of iqiReady) push('iqi-start', { id: o.id, ref: o.panel.serialNo, said: say`Inspect ${o.panel.serialNo} (integrated quality inspection)`, jobNo: o.panel.jobNo, link: '/iqi', since: o.updatedAt });
      for (const p of verify) push('fat-verify', { id: p.id, ref: `${p.fat.fatNo}/${p.itemNo}`, said: say`Verify the corrective action of finding ${p.itemNo} of ${p.fat.fatNo}`, jobNo: p.panel?.jobNo, link: `/fat?id=${p.fat.id}`, since: p.actionAt ?? p.updatedAt });
    });

    add(can(user, 'quality:approve'), async () => {
      const [ncrs, iqis] = await Promise.all([
        this.prisma.ncr.findMany({
          where: { factoryId, status: { in: ['OPEN', 'UNDER_REVIEW', 'DISPOSITIONED', 'VERIFICATION'] } }, orderBy: { createdAt: 'asc' }, take: TAKE,
          select: { id: true, ncrNo: true, title: true, severity: true, status: true, disposition: true, createdAt: true, updatedAt: true, panel: { select: { jobNo: true } }, reworkOrders: { where: { status: { in: ['OPEN', 'IN_PROGRESS'] } }, select: { id: true } } },
        }),
        this.prisma.inspection.findMany({
          where: { factoryId, type: 'INTEGRATED', approvalStatus: 'PENDING', OR: [{ inspectorId: null }, { inspectorId: { not: user.id } }] }, orderBy: { completedAt: 'asc' }, take: TAKE,
          select: { id: true, inspectionNo: true, result: true, completedAt: true, updatedAt: true, panel: { select: { serialNo: true, jobNo: true } } },
        }),
      ]);
      for (const n of ncrs) {
        if (!n.disposition && (n.status === 'OPEN' || n.status === 'UNDER_REVIEW')) {
          push('ncr-disposition', { id: n.id, ref: n.ncrNo, said: say`Decide the disposition of ${n.ncrNo}`, jobNo: n.panel?.jobNo, link: `/quality/ncr/${n.id}`, since: n.createdAt, urgent: n.severity === 'CRITICAL' });
        } else if (n.disposition && n.status !== 'IN_REWORK' && !n.reworkOrders.length) {
          push('ncr-close', { id: n.id, ref: n.ncrNo, said: say`Close ${n.ncrNo}`, jobNo: n.panel?.jobNo, link: `/quality/ncr/${n.id}`, since: n.updatedAt });
        }
      }
      for (const i of iqis) {
        const serial = i.panel?.serialNo ?? '';
        push('iqi-approval', { id: i.id, ref: i.inspectionNo, said: i.result === 'FAIL' ? say`Review the failed inspection ${i.inspectionNo} of ${serial}` : say`Approve ${i.inspectionNo} of ${serial} for FAT`, jobNo: i.panel?.jobNo, link: `/iqi?id=${i.id}`, since: i.completedAt ?? i.updatedAt, urgent: i.result === 'FAIL' });
      }
    });

    // CAPA actions are personal: the owner sees their own, whatever the role.
    tasks.push((async () => {
      const actions = await this.prisma.correctiveAction.findMany({
        where: { factoryId, ownerId: user.id, status: { in: ['OPEN', 'IN_PROGRESS'] } }, orderBy: { dueDate: { sort: 'asc', nulls: 'last' } }, take: TAKE,
        select: { id: true, title: true, dueDate: true, createdAt: true, capa: { select: { id: true, capaNo: true } } },
      });
      for (const a of actions) push('capa-action', { id: a.id, ref: a.capa?.capaNo ?? '', said: say`Do the action ${a.title}`, link: a.capa ? `/quality/capa/${a.capa.id}` : '/quality', since: a.createdAt, due: a.dueDate, mine: true });
    })());

    // ── test and FAT
    add(can(user, 'test:execute'), async () => {
      const endOfDay = new Date(now + 24 * HOUR);
      const [ready, fats, forFat] = await Promise.all([
        this.prisma.panelOperation.findMany({
          where: { factoryId, stage: { code: 'TEST' }, status: 'READY' }, orderBy: { updatedAt: 'asc' }, take: TAKE,
          select: { id: true, opNo: true, name: true, updatedAt: true, panel: { select: { id: true, serialNo: true, jobNo: true } } },
        }),
        this.prisma.fatEvent.findMany({
          where: { factoryId, status: { in: ['SCHEDULED', 'IN_PROGRESS'] }, scheduledAt: { lte: endOfDay } }, orderBy: { scheduledAt: 'asc' }, take: TAKE,
          select: { id: true, fatNo: true, status: true, scheduledAt: true, leadId: true, productionOrder: { select: { jobNo: true } } },
        }),
        // units through inspection and test that no FAT is booked for yet (the rule of TestService.scheduleFat)
        this.prisma.panelUnit.findMany({
          where: {
            factoryId, archivedAt: null, status: { in: ['IN_ASSEMBLY', 'INSPECTED', 'IN_TEST', 'TESTED'] }, holds: { none: { status: 'ACTIVE' } },
            fatPanels: { none: { fat: { status: { in: ['SCHEDULED', 'IN_PROGRESS', 'PASSED'] } } } },
            panelOperations: { some: { stage: { code: 'FAT' } } },
          },
          orderBy: { updatedAt: 'asc' }, take: TAKE,
          select: {
            id: true, serialNo: true, jobNo: true, updatedAt: true, productionOrder: { select: { fatDate: true } },
            panelOperations: { select: { status: true, completedAt: true, stage: { select: { code: true } } } },
            fatPanels: { select: { fat: { select: { fatNo: true, status: true, scheduledAt: true, punchItems: { where: { status: { in: ['OPEN', 'REOPENED', 'ACTION_DONE'] } }, select: { panelId: true } } } } } },
          },
        }),
      ]);
      for (const u of forFat) {
        const iqi = u.panelOperations.find((o) => o.stage.code === 'IQI');
        const before = u.panelOperations.filter((o) => !['FAT', 'PACK'].includes(o.stage.code));
        const ok = iqi ? iqi.status === 'COMPLETED' : before.every((o) => o.status === 'COMPLETED' || o.status === 'SKIPPED');
        if (!ok) continue;
        // after a FAT with findings, FAT-2 is booked once every finding of the unit is corrected and verified
        const last = u.fatPanels.map((f) => f.fat).sort((a, b) => +a.scheduledAt - +b.scheduledAt).pop();
        if (last && last.punchItems.some((p) => !p.panelId || p.panelId === u.id)) continue;
        if (last && u.panelOperations.filter((o) => o.stage.code === 'FAT').every((o) => o.status === 'COMPLETED' || o.status === 'SKIPPED')) continue;
        const since = last?.scheduledAt ?? before.map((o) => o.completedAt).filter((d): d is Date => !!d).sort((a, b) => +b - +a)[0] ?? u.updatedAt;
        push('fat-schedule', { id: u.id, ref: u.serialNo, said: last ? say`Book FAT-2 of ${u.serialNo} after ${last.fatNo}` : say`Book the FAT of ${u.serialNo} with the customer`, jobNo: u.jobNo, link: '/fat', since, due: u.productionOrder.fatDate });
      }
      for (const o of ready) push('test-ready', { id: o.id, ref: o.panel.serialNo, said: say`Run the routine test of ${o.panel.serialNo}`, jobNo: o.panel.jobNo, link: `/station/traveler/${o.panel.id}`, since: o.updatedAt });
      for (const f of fats) {
        push('fat-run', {
          id: f.id, ref: f.fatNo, said: f.status === 'IN_PROGRESS' ? say`Finish ${f.fatNo} with the customer` : say`Run ${f.fatNo} with the customer`, jobNo: f.productionOrder?.jobNo, link: `/fat?id=${f.id}`,
          since: f.scheduledAt, due: f.status === 'SCHEDULED' ? f.scheduledAt : null, mine: f.leadId === user.id,
        });
      }
    });

    add(can(user, 'production:execute') && can(user, 'production:approve'), async () => {
      const findings = await this.prisma.punchItem.findMany({
        where: { status: { in: ['OPEN', 'REOPENED'] }, fat: { factoryId }, ...(dept ? { OR: [{ department: dept }, { ownerId: user.id }] } : {}) }, orderBy: { createdAt: 'asc' }, take: TAKE,
        select: { id: true, itemNo: true, description: true, category: true, department: true, ownerId: true, createdAt: true, fat: { select: { id: true, fatNo: true } }, panel: { select: { jobNo: true } } },
      });
      for (const p of findings) {
        push('fat-finding', {
          id: p.id, ref: `${p.fat.fatNo}/${p.itemNo}`, said: say`Correct finding ${p.itemNo} of ${p.fat.fatNo}: ${p.description}`, jobNo: p.panel?.jobNo, link: `/fat?id=${p.fat.id}`,
          since: p.createdAt, urgent: p.category === 'A', mine: p.ownerId === user.id, waitsOn: DEPT_LEADER[p.department ?? ''],
        });
      }
    });

    // ── data book, shipping and archive
    add(can(user, 'quality:approve'), async () => {
      const [books, toArchive] = await Promise.all([
        this.prisma.panelUnit.findMany({
          where: { factoryId, status: { in: ['FAT_PASSED', 'RELEASED_FOR_DISPATCH'] }, archivedAt: null, OR: [{ dossier: null }, { dossier: { status: { in: ['OPEN', 'COMPLETE'] } } }] },
          orderBy: { updatedAt: 'asc' }, take: TAKE,
          select: { id: true, serialNo: true, jobNo: true, updatedAt: true, dossier: { select: { status: true, completeness: true } }, productionOrder: { select: { plannedEnd: true } } },
        }),
        this.prisma.panelUnit.findMany({
          where: { factoryId, archivedAt: null, dossier: { status: 'RELEASED' }, shippingPrep: { status: { in: ['READY_FOR_SHIPMENT', 'RELEASED'] } } },
          orderBy: { updatedAt: 'asc' }, take: TAKE, select: { id: true, serialNo: true, jobNo: true, updatedAt: true },
        }),
      ]);
      for (const p of books) {
        const said = p.dossier?.status === 'COMPLETE' ? say`Release the data book of ${p.serialNo}` : say`Complete and release the data book of ${p.serialNo}`;
        push('databook-release', { id: p.id, ref: p.serialNo, said, jobNo: p.jobNo, link: `/databook/${p.id}`, since: p.updatedAt, due: p.productionOrder.plannedEnd });
      }
      for (const p of toArchive) push('archive', { id: p.id, ref: p.serialNo, said: say`Archive the Manufacturing Record of ${p.serialNo}`, jobNo: p.jobNo, link: `/shipping?id=${p.id}`, since: p.updatedAt });
    });

    add(can(user, 'dispatch:execute'), async () => {
      const [units, shipments] = await Promise.all([
        this.prisma.panelUnit.findMany({
          where: { factoryId, archivedAt: null, status: { in: ['FAT_PASSED', 'RELEASED_FOR_DISPATCH'] }, OR: [{ shippingPrep: null }, { shippingPrep: { status: 'IN_PROGRESS' } }] },
          orderBy: { updatedAt: 'asc' }, take: TAKE,
          select: { id: true, serialNo: true, jobNo: true, updatedAt: true, shippingPrep: { select: { createdAt: true, coordinatorId: true } }, productionOrder: { select: { plannedEnd: true } } },
        }),
        this.prisma.shipment.findMany({
          where: { factoryId, status: { in: ['PLANNED', 'PACKING', 'READY'] } }, orderBy: { plannedAt: { sort: 'asc', nulls: 'last' } }, take: TAKE,
          select: { id: true, shipmentNo: true, status: true, plannedAt: true, createdAt: true, destination: true },
        }),
      ]);
      for (const p of units) {
        push('shipping-prep', {
          id: p.id, ref: p.serialNo, said: p.shippingPrep ? say`Finish the shipping preparation of ${p.serialNo}` : say`Open the shipping preparation of ${p.serialNo}`, jobNo: p.jobNo,
          link: `/shipping?id=${p.id}`, since: p.shippingPrep?.createdAt ?? p.updatedAt, due: p.productionOrder.plannedEnd, mine: !!p.shippingPrep?.coordinatorId && p.shippingPrep.coordinatorId === user.id,
        });
      }
      for (const s of shipments) push('dispatch', { id: s.id, ref: s.shipmentNo, said: s.status === 'READY' ? say`Dispatch ${s.shipmentNo}` : say`Load ${s.shipmentNo}`, link: `/dispatch?id=${s.id}`, since: s.createdAt, due: s.plannedAt });
    });

    // ── safety: a permit step waits for one role; the requester never approves their own.
    tasks.push((async () => {
      const steps = await this.prisma.permitApproval.findMany({
        where: { decision: 'PENDING', permit: { factoryId, status: 'REQUESTED' }, ...(isAdmin(user.role) ? {} : { role: user.role as never }) },
        orderBy: [{ permitId: 'asc' }, { step: 'asc' }], take: TAKE * 2,
        select: { permitId: true, step: true, role: true, createdAt: true, permit: { select: { id: true, permitNo: true, type: true, requestedById: true, validFrom: true, createdAt: true, permitApprovals: { where: { decision: 'PENDING' }, orderBy: { step: 'asc' }, take: 1, select: { step: true } } } } },
      });
      for (const s of steps) {
        if (s.permit.permitApprovals[0]?.step !== s.step || s.permit.requestedById === user.id) continue; // not this step's turn yet
        push('permit-approval', { id: s.permit.id, ref: s.permit.permitNo, said: say`Decide step ${s.step} of permit ${s.permit.permitNo}`, link: `/safety?permit=${s.permit.id}`, since: s.permit.createdAt, due: s.permit.validFrom, waitsOn: s.role.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()) });
      }
    })());

    await Promise.all(tasks);
    return this.answer(out, now);
  }

  private answer(items: InboxItem[], now: number, note?: string) {
    sortInbox(items);
    const byKind: Partial<Record<InboxKind, number>> = {};
    const byArea: Partial<Record<InboxArea, number>> = {};
    for (const i of items) {
      byKind[i.kind] = (byKind[i.kind] ?? 0) + 1;
      byArea[i.area] = (byArea[i.area] ?? 0) + 1;
    }
    return {
      generatedAt: new Date(now).toISOString(),
      note: note ?? null,
      counts: { total: items.length, mine: items.filter((i) => i.mine).length, urgent: items.filter((i) => i.urgent).length, overdue: items.filter((i) => i.overdue).length, byKind, byArea },
      kinds: INBOX_KINDS,
      items,
    };
  }
}
