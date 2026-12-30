import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type ActionStatus, type CapaStatus, type HoldType } from '@prisma/client';

import { MesCore } from './core.service';
import { type Actor, can, factoryOf, nextNo, requirePermission } from './common';
import { refusal, type Said, say, word } from '../../common/say';

const DAY = 86_400_000;
const OPEN_NCR = ['OPEN', 'UNDER_REVIEW', 'DISPOSITIONED', 'IN_REWORK', 'VERIFICATION'] as const;
const OPEN_ACTION: ActionStatus[] = ['OPEN', 'IN_PROGRESS'];
const HOLD_TYPES: HoldType[] = ['QUALITY', 'MATERIAL', 'ENGINEERING', 'SAFETY', 'CUSTOMER'];

/** Who may place a hold of each kind (the same rule as QualityService.placeHold). */
const HOLD_PERMISSION: Record<HoldType, string[]> = {
  QUALITY: ['quality:write'],
  CUSTOMER: ['quality:write', 'production:write'],
  MATERIAL: ['quality:write', 'materials:write'],
  ENGINEERING: ['quality:write', 'engineering:write'],
  SAFETY: ['quality:write', 'safety:write'],
};

const person = { select: { id: true, name: true, nameAr: true } } as const;

/** One thing waiting for somebody, as the centre lists it. */
export interface QueueItem {
  kind: 'disposition' | 'close' | 'rework' | 'hold-point' | 'iqc' | 'capa' | 'action';
  id: string;
  ref: string;
  title: string;
  since: Date;
  link: string;
  /** critical NCR, overdue CAPA or action */
  urgent: boolean;
  /** the caller is the one who can do it */
  mine: boolean;
}

/**
 * The quality control centre: one place for quality to see what is waiting
 * and to act on it. NCRs and their disposition, every hold that stops a unit,
 * an order or a lot, hold points waiting for QC, incoming inspection, rework,
 * CAPA with its actions, and the defects that come back. The workflow rules
 * themselves stay in QualityService and ProductionService; this service reads
 * for the screen and runs the CAPA.
 */
@Injectable()
export class QualityCentreService {
  constructor(private readonly core: MesCore) {}
  private get prisma() { return this.core.prisma; }

  private may(user: Actor) {
    return {
      raise: can(user, 'quality:write'),
      approve: can(user, 'quality:approve'),
      verify: can(user, 'quality:write'),
      rework: can(user, 'production:execute'),
      capa: can(user, 'quality:write'),
      iqc: can(user, 'quality:write'),
      hold: HOLD_TYPES.filter((t) => HOLD_PERMISSION[t].some((p) => can(user, p))),
      trace: can(user, 'quality:write'),
    };
  }

  private async audit(user: Actor, action: string, entityType: string, entityId: string, oldValues: unknown, newValues: unknown) {
    await this.prisma.auditLog.create({
      data: {
        factoryId: user.factoryId, userId: user.id, action, module: 'quality', entityType, entityId,
        oldValues: (oldValues ?? undefined) as Prisma.InputJsonValue | undefined, newValues: (newValues ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    }).catch(() => undefined);
  }

  // ═════════════════════════════════════════════════════════ the centre

  /**
   * Everything quality works on, with what waits for the caller first.
   * scope=open (default) lists what is still open; scope=closed the last
   * closed and cancelled NCRs, released holds, finished rework and closed CAPAs.
   */
  async centre(user: Actor, scope?: string) {
    requirePermission(user, 'quality:read');
    const factoryId = factoryOf(user);
    const closed = scope === 'closed';
    const may = this.may(user);
    const now = Date.now();
    const since = new Date(now - 90 * DAY);

    const [ncrs, holds, holdPoints, rework, capas, iqc, actions, defectRows, sourceRows, closedNcrs] = await Promise.all([
      this.prisma.ncr.findMany({
        where: { factoryId, status: closed ? { in: ['CLOSED', 'CANCELLED'] } : { in: [...OPEN_NCR] } },
        orderBy: closed ? { updatedAt: 'desc' } : { createdAt: 'asc' }, take: closed ? 200 : 500,
        include: {
          panel: { select: { id: true, serialNo: true, tag: true } }, inventoryUnit: { select: { id: true, lotNo: true, serialNo: true } }, item: { select: { itemNo: true } },
          supplier: { select: { name: true, nameAr: true } }, defectCode: { select: { code: true, name: true, nameAr: true } }, raisedBy: person, capa: { select: { id: true, capaNo: true } },
          reworkOrders: { select: { reworkNo: true, status: true } }, _count: { select: { holds: { where: { status: 'ACTIVE' } } } },
        },
      }),
      this.prisma.hold.findMany({
        where: { factoryId, ...(closed ? { status: 'RELEASED', releasedAt: { gte: since } } : { status: 'ACTIVE' }) },
        orderBy: closed ? { releasedAt: 'desc' } : { createdAt: 'asc' }, take: closed ? 200 : 500,
        include: {
          panel: { select: { id: true, serialNo: true, tag: true } }, productionOrder: { select: { id: true, orderNo: true } }, inventoryUnit: { select: { id: true, lotNo: true, serialNo: true, item: { select: { itemNo: true } } } },
          item: { select: { itemNo: true } }, operation: { select: { opNo: true, name: true, nameAr: true, panel: { select: { serialNo: true } } } }, ncr: { select: { id: true, ncrNo: true, status: true } },
          placedBy: person, releasedBy: person,
        },
      }),
      closed ? Promise.resolve([]) : this.prisma.panelOperation.findMany({
        where: { factoryId, isHoldPoint: true, verifiedById: null, status: { in: ['IN_PROGRESS', 'PAUSED'] } },
        orderBy: { startedAt: 'asc' }, take: 200,
        select: {
          id: true, opNo: true, name: true, nameAr: true, status: true, startedAt: true, performedById: true, performedBy: person,
          panel: { select: { id: true, serialNo: true, tag: true, productionOrder: { select: { orderNo: true } } } }, station: { select: { code: true, name: true, nameAr: true } },
        },
      }),
      this.prisma.reworkOrder.findMany({
        where: { factoryId, status: closed ? { in: ['VERIFIED', 'CANCELLED'] } : { in: ['OPEN', 'IN_PROGRESS', 'DONE'] } },
        orderBy: { createdAt: closed ? 'desc' : 'asc' }, take: 200,
        include: { panel: { select: { id: true, serialNo: true, tag: true } }, ncr: { select: { id: true, ncrNo: true } }, productionOrder: { select: { orderNo: true } } },
      }),
      this.prisma.capa.findMany({
        where: { factoryId, status: closed ? 'CLOSED' : { not: 'CLOSED' } }, orderBy: closed ? { closedAt: 'desc' } : { createdAt: 'asc' }, take: 200,
        include: { owner: person, _count: { select: { ncrs: true } }, correctiveActions: { select: { status: true, dueDate: true } } },
      }),
      closed ? Promise.resolve([]) : this.prisma.inventoryUnit.findMany({
        where: { factoryId, iqcStatus: 'PENDING', status: 'QUARANTINE' }, orderBy: { createdAt: 'asc' }, take: 200,
        select: { id: true, serialNo: true, lotNo: true, createdAt: true, item: { select: { itemNo: true, description: true, descriptionAr: true } }, supplier: { select: { name: true, nameAr: true } } },
      }),
      this.prisma.correctiveAction.findMany({
        where: { factoryId, capaId: { not: null }, status: { in: OPEN_ACTION }, ...(closed ? { id: '' } : {}) }, orderBy: { dueDate: 'asc' }, take: 300,
        select: { id: true, title: true, dueDate: true, ownerId: true, createdAt: true, capa: { select: { id: true, capaNo: true } } },
      }),
      this.prisma.ncr.groupBy({ by: ['defectCodeId'], where: { factoryId, createdAt: { gte: since }, status: { not: 'CANCELLED' } }, _count: { _all: true } }),
      this.prisma.ncr.groupBy({ by: ['source'], where: { factoryId, createdAt: { gte: since }, status: { not: 'CANCELLED' } }, _count: { _all: true } }),
      this.prisma.ncr.count({ where: { factoryId, status: 'CLOSED', closedAt: { gte: since } } }),
    ]);

    const codes = await this.prisma.defectCode.findMany({ where: { factoryId, id: { in: defectRows.map((d) => d.defectCodeId).filter((x): x is string => !!x) } }, select: { id: true, code: true, name: true, nameAr: true } });
    const byCode = defectRows
      .map((d) => { const c = codes.find((x) => x.id === d.defectCodeId); return { code: c?.code ?? null, name: c?.name ?? null, nameAr: c?.nameAr ?? null, count: d._count._all }; })
      .sort((a, b) => b.count - a.count);
    const bySource = sourceRows.map((s) => ({ source: s.source, count: s._count._all })).sort((a, b) => b.count - a.count);

    const overdue = (d: Date | null | undefined) => !!d && +d < now;
    const capaRows = capas.map(({ correctiveActions, _count, ...c }) => ({
      ...c, ncrs: _count.ncrs,
      actions: { total: correctiveActions.length, open: correctiveActions.filter((a) => OPEN_ACTION.includes(a.status)).length, overdue: correctiveActions.filter((a) => OPEN_ACTION.includes(a.status) && overdue(a.dueDate)).length },
      overdue: c.status !== 'CLOSED' && overdue(c.dueDate),
    }));

    const ncrRows = ncrs.map(({ _count, ...n }) => ({ ...n, activeHolds: _count.holds, ageDays: Math.floor((now - +n.createdAt) / DAY) }));

    // ── what waits, and for whom
    const queue: QueueItem[] = [];
    if (!closed) {
      for (const n of ncrRows) {
        if (!n.disposition && (n.status === 'OPEN' || n.status === 'UNDER_REVIEW')) {
          queue.push({ kind: 'disposition', id: n.id, ref: n.ncrNo, title: n.title, since: n.createdAt, link: `/quality/ncr/${n.id}`, urgent: n.severity === 'CRITICAL', mine: may.approve });
        } else if (n.disposition && n.status !== 'IN_REWORK' && !n.reworkOrders.some((r) => r.status === 'OPEN' || r.status === 'IN_PROGRESS')) {
          queue.push({ kind: 'close', id: n.id, ref: n.ncrNo, title: n.title, since: n.updatedAt, link: `/quality/ncr/${n.id}`, urgent: false, mine: may.approve });
        }
      }
      for (const r of rework.filter((x) => x.status !== 'DONE')) {
        queue.push({ kind: 'rework', id: r.id, ref: r.reworkNo, title: `${r.panel.serialNo}: ${r.instruction}`, since: r.createdAt, link: r.ncrId ? `/quality/ncr/${r.ncrId}` : '/quality', urgent: false, mine: may.rework });
      }
      for (const o of holdPoints) {
        queue.push({ kind: 'hold-point', id: o.id, ref: o.panel.serialNo, title: `${o.opNo} ${o.name}`, since: o.startedAt ?? new Date(), link: `/station/traveler/${o.panel.id}`, urgent: false, mine: may.verify && o.performedById !== user.id });
      }
      for (const u of iqc) {
        queue.push({ kind: 'iqc', id: u.id, ref: u.lotNo ?? u.serialNo ?? '', title: `${u.item.itemNo} ${u.item.description}`, since: u.createdAt, link: '/materials', urgent: false, mine: may.iqc });
      }
      for (const c of capaRows) {
        if (c.overdue || c.status === 'VERIFICATION') queue.push({ kind: 'capa', id: c.id, ref: c.capaNo, title: c.title, since: c.dueDate ?? c.createdAt, link: `/quality/capa/${c.id}`, urgent: c.overdue, mine: c.status === 'VERIFICATION' ? may.approve : c.ownerId === user.id });
      }
      for (const a of actions) {
        if (a.ownerId === user.id || overdue(a.dueDate)) queue.push({ kind: 'action', id: a.id, ref: a.capa?.capaNo ?? '', title: a.title, since: a.dueDate ?? a.createdAt, link: `/quality/capa/${a.capa?.id}`, urgent: overdue(a.dueDate), mine: a.ownerId === user.id });
      }
      queue.sort((a, b) => Number(b.mine) - Number(a.mine) || Number(b.urgent) - Number(a.urgent) || +a.since - +b.since);
    }

    const active = closed ? [] : holds;
    const holdsByType = Object.fromEntries(HOLD_TYPES.map((t) => [t, active.filter((h) => h.type === t).length]));
    return {
      scope: closed ? 'closed' : 'open',
      can: may,
      counts: closed ? null : {
        openNcrs: ncrRows.length,
        critical: ncrRows.filter((n) => n.severity === 'CRITICAL').length,
        awaitingDisposition: queue.filter((q) => q.kind === 'disposition').length,
        awaitingClose: queue.filter((q) => q.kind === 'close').length,
        activeHolds: active.length,
        holdsByType,
        unitsOnHold: new Set(active.filter((h) => h.panelId).map((h) => h.panelId)).size,
        holdPoints: holdPoints.length,
        iqc: iqc.length,
        rework: rework.filter((r) => r.status !== 'DONE').length,
        reworkToVerify: rework.filter((r) => r.status === 'DONE').length,
        capasOpen: capaRows.length,
        capasOverdue: capaRows.filter((c) => c.overdue).length,
        actionsOverdue: actions.filter((a) => overdue(a.dueDate)).length,
        closed90: closedNcrs,
        mine: queue.filter((q) => q.mine).length,
      },
      queue,
      ncrs: ncrRows,
      holds,
      holdPoints,
      rework,
      capas: capaRows,
      iqc,
      defects: { days: 90, total: bySource.reduce((n, s) => n + s.count, 0), byCode, bySource },
    };
  }

  /** Choices of the forms: defect codes, people who can own a CAPA or an action. */
  async form(user: Actor) {
    requirePermission(user, 'quality:read');
    const factoryId = factoryOf(user);
    const [defectCodes, people, suppliers] = await Promise.all([
      this.prisma.defectCode.findMany({ where: { factoryId }, orderBy: { code: 'asc' }, select: { id: true, code: true, name: true, nameAr: true, category: true, severity: true } }),
      this.prisma.user.findMany({ where: { factoryId, isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, nameAr: true, role: true } }),
      this.prisma.supplier.findMany({ where: { factoryId }, orderBy: { name: 'asc' }, select: { id: true, code: true, name: true, nameAr: true }, take: 500 }),
    ]);
    return { defectCodes, people, suppliers, can: this.may(user) };
  }

  /**
   * Find what an NCR or a hold can name, by what a person types or scans:
   * a unit by serial or tag, an order by number or job, a lot or serial of
   * material, an item by number or description. Only this plant.
   */
  async targets(user: Actor, q?: string) {
    requirePermission(user, 'quality:read');
    const factoryId = factoryOf(user);
    const text = typeof q === 'string' ? q.trim().slice(0, 60) : '';
    if (text.length < 2) return { panels: [], orders: [], units: [], items: [] };
    const like = { contains: text, mode: 'insensitive' as const };
    const [panels, orders, units, items] = await Promise.all([
      this.prisma.panelUnit.findMany({
        where: { factoryId, OR: [{ serialNo: like }, { tag: like }] }, take: 10, orderBy: { serialNo: 'asc' },
        select: { id: true, serialNo: true, tag: true, status: true, productionOrder: { select: { orderNo: true } }, panelOperations: { where: { status: { in: ['IN_PROGRESS', 'PAUSED', 'READY'] } }, select: { id: true, opNo: true, name: true, nameAr: true, status: true }, orderBy: { opNo: 'asc' }, take: 5 } },
      }),
      this.prisma.productionOrder.findMany({
        where: { factoryId, deletedAt: null, OR: [{ orderNo: like }, { jobNo: like }] }, take: 10, orderBy: { orderNo: 'asc' },
        select: { id: true, orderNo: true, status: true, quantity: true },
      }),
      this.prisma.inventoryUnit.findMany({
        where: { factoryId, OR: [{ lotNo: like }, { serialNo: like }, { heatNo: like }] }, take: 10, orderBy: { createdAt: 'desc' },
        select: { id: true, lotNo: true, serialNo: true, status: true, iqcStatus: true, item: { select: { id: true, itemNo: true, description: true } }, supplier: { select: { id: true, name: true } } },
      }),
      this.prisma.item.findMany({
        where: { factoryId, OR: [{ itemNo: like }, { description: like }] }, take: 10, orderBy: { itemNo: 'asc' },
        select: { id: true, itemNo: true, description: true, descriptionAr: true },
      }),
    ]);
    return { panels, orders, units, items };
  }

  // ═════════════════════════════════════════════════════════ CAPA

  /** The status a CAPA has from its facts: root cause, actions, verification. */
  private static statusOf(c: { rootCause: string | null; status: CapaStatus }, actions: Array<{ status: ActionStatus }>): CapaStatus {
    if (c.status === 'CLOSED') return 'CLOSED';
    const live = actions.filter((a) => a.status !== 'CANCELLED');
    if (!c.rootCause?.trim()) return 'OPEN';
    if (!live.length) return 'ROOT_CAUSE';
    if (live.some((a) => OPEN_ACTION.includes(a.status))) return 'ACTION';
    return 'VERIFICATION';
  }

  private async restate(id: string) {
    const c = await this.prisma.capa.findUniqueOrThrow({ where: { id }, include: { correctiveActions: { select: { status: true } } } });
    const status = QualityCentreService.statusOf(c, c.correctiveActions);
    if (status !== c.status) await this.prisma.capa.update({ where: { id }, data: { status } });
    return status;
  }

  private async capaOf(user: Actor, id: string) {
    const c = await this.prisma.capa.findFirst({ where: { id, factoryId: factoryOf(user) } });
    if (!c) throw new NotFoundException(word('CAPA not found'));
    return c;
  }

  private async ownerOf(factoryId: string, v: unknown, problems: Said[]) {
    if (v === null || v === '') return null;
    if (v === undefined) return undefined;
    if (typeof v !== 'string' || !(await this.prisma.user.count({ where: { id: v, factoryId, isActive: true } }))) { problems.push(word('The owner was not found among the people of this plant')); return undefined; }
    return v;
  }

  private dueOf(v: unknown, problems: Said[]) {
    if (v === null || v === '') return null;
    if (v === undefined) return undefined;
    const d = typeof v === 'string' ? new Date(v) : null;
    if (!d || Number.isNaN(+d)) { problems.push(word('The due date is not a date')); return undefined; }
    return d;
  }

  /** Open a CAPA, alone or for NCRs that share a cause. */
  async createCapa(user: Actor, body: Record<string, unknown>) {
    requirePermission(user, 'quality:write');
    const factoryId = factoryOf(user);
    const problems: Said[] = [];
    const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 200) : '';
    if (!title) problems.push(word('Say what the problem is in the title'));
    const ownerId = (await this.ownerOf(factoryId, body?.ownerId, problems)) ?? user.id;
    const dueDate = this.dueOf(body?.dueDate, problems) ?? new Date(Date.now() + 30 * DAY);
    const ncrIds = Array.isArray(body?.ncrIds) ? [...new Set(body.ncrIds.filter((x): x is string => typeof x === 'string'))] : [];
    const ncrs = ncrIds.length ? await this.prisma.ncr.findMany({ where: { id: { in: ncrIds }, factoryId }, select: { id: true, ncrNo: true, capaId: true, description: true, title: true } }) : [];
    if (ncrs.length !== ncrIds.length) problems.push(word('An NCR named was not found in this plant'));
    for (const n of ncrs.filter((x) => x.capaId)) problems.push(say`${n.ncrNo} already has a CAPA`);
    if (problems.length) throw new BadRequestException(refusal(problems.length === 1 ? problems[0] : word('The CAPA cannot be opened yet'), problems.length === 1 ? [] : problems));
    const problem = typeof body?.problem === 'string' && body.problem.trim() ? body.problem.trim().slice(0, 4000) : ncrs.map((n) => `${n.ncrNo}: ${n.description ?? n.title}`).join('\n') || null;
    let capa;
    for (let i = 0; i < 3 && !capa; i++) {
      try {
        const capaNo = await nextNo(this.prisma, 'capa', 'capaNo', factoryId, 'CAPA');
        capa = await this.prisma.capa.create({ data: { factoryId, capaNo, title, problem, ownerId, dueDate } });
      } catch (e) { if (i === 2) throw e; }
    }
    if (!capa) throw new ConflictException(word('Could not number the CAPA'));
    if (ncrs.length) await this.prisma.ncr.updateMany({ where: { id: { in: ncrs.map((n) => n.id) } }, data: { capaId: capa.id } });
    await this.audit(user, 'CAPA_OPEN', 'Capa', capa.id, null, { capaNo: capa.capaNo, title, ownerId, dueDate, ncrs: ncrs.map((n) => n.ncrNo) });
    this.core.emit('swg.capa.opened', { factoryId, title: `${capa.capaNo} opened`, message: title, link: `/quality/capa/${capa.id}`, data: { capaId: capa.id } });
    return capa;
  }

  async capaDetail(user: Actor, id: string) {
    requirePermission(user, 'quality:read');
    await this.capaOf(user, id);
    const c = await this.prisma.capa.findUniqueOrThrow({
      where: { id },
      include: {
        owner: person,
        ncrs: { select: { id: true, ncrNo: true, title: true, status: true, severity: true, source: true, createdAt: true, panel: { select: { serialNo: true } }, defectCode: { select: { code: true, name: true, nameAr: true } } }, orderBy: { createdAt: 'asc' } },
        correctiveActions: { include: { owner: person, verifiedBy: person }, orderBy: { createdAt: 'asc' } },
      },
    });
    const signatures = await this.prisma.eSignature.findMany({ where: { entityType: 'Capa', entityId: id }, include: { user: { select: { name: true, nameAr: true } } }, orderBy: { signedAt: 'asc' } });
    const history = await this.prisma.auditLog.findMany({ where: { entityType: { in: ['Capa', 'CorrectiveAction'] }, OR: [{ entityId: id }, { entityId: { in: c.correctiveActions.map((a) => a.id) } }] }, orderBy: { createdAt: 'desc' }, take: 100, select: { action: true, createdAt: true, newValues: true, user: person } });
    const open = c.status !== 'CLOSED';
    const now = Date.now();
    return {
      ...c,
      overdue: open && !!c.dueDate && +c.dueDate < now,
      correctiveActions: c.correctiveActions.map((a) => ({ ...a, overdue: OPEN_ACTION.includes(a.status) && !!a.dueDate && +a.dueDate < now })),
      signatures: signatures.map((s) => ({ id: s.id, meaning: s.meaning, signedAt: s.signedAt, reason: s.reason, recordHash: s.recordHash, user: s.user })),
      history: history.map((h) => ({ action: h.action, at: h.createdAt, by: h.user, after: h.newValues })),
      can: {
        edit: open && can(user, 'quality:write'),
        act: open && can(user, 'quality:write'),
        close: open && can(user, 'quality:approve') && c.status === 'VERIFICATION',
      },
    };
  }

  /** Title, problem, root cause, owner, due date of an open CAPA; its status follows. */
  async updateCapa(user: Actor, id: string, body: Record<string, unknown>) {
    requirePermission(user, 'quality:write');
    const c = await this.capaOf(user, id);
    if (c.status === 'CLOSED') throw new ConflictException(say`${c.capaNo} is closed`);
    const problems: Said[] = [];
    const data: Prisma.CapaUpdateInput = {};
    const text = (k: 'title' | 'problem' | 'rootCause', max: number) => {
      const v = body?.[k];
      if (v === undefined) return;
      const t = typeof v === 'string' ? v.trim().slice(0, max) : '';
      if (k === 'title') { if (t) data.title = t; else problems.push(word('Say what the problem is in the title')); return; }
      data[k] = t || null;
    };
    text('title', 200); text('problem', 4000); text('rootCause', 4000);
    const owner = await this.ownerOf(c.factoryId, body?.ownerId, problems);
    if (owner !== undefined) data.owner = owner ? { connect: { id: owner } } : { disconnect: true };
    const due = this.dueOf(body?.dueDate, problems);
    if (due !== undefined) data.dueDate = due;
    if (problems.length) throw new BadRequestException(refusal(problems[0], problems.length > 1 ? problems : []));
    if (!Object.keys(data).length) throw new BadRequestException(word('Nothing to change'));
    await this.prisma.capa.update({ where: { id }, data });
    const status = await this.restate(id);
    await this.audit(user, 'CAPA_UPDATE', 'Capa', id, { title: c.title, problem: c.problem, rootCause: c.rootCause, ownerId: c.ownerId, dueDate: c.dueDate, status: c.status }, { ...body, status });
    return this.capaDetail(user, id);
  }

  /** Link an open NCR to this CAPA, or unlink it. */
  async linkNcr(user: Actor, id: string, body: { ncrId?: unknown; unlink?: unknown }) {
    requirePermission(user, 'quality:write');
    const c = await this.capaOf(user, id);
    if (c.status === 'CLOSED') throw new ConflictException(say`${c.capaNo} is closed`);
    const n = typeof body?.ncrId === 'string' ? await this.prisma.ncr.findFirst({ where: { id: body.ncrId, factoryId: c.factoryId }, select: { id: true, ncrNo: true, capaId: true } }) : null;
    if (!n) throw new NotFoundException(word('NCR not found'));
    if (body.unlink === true) {
      if (n.capaId !== id) throw new ConflictException(say`${n.ncrNo} is not linked to ${c.capaNo}`);
      await this.prisma.ncr.update({ where: { id: n.id }, data: { capaId: null } });
    } else {
      if (n.capaId === id) throw new ConflictException(say`${n.ncrNo} is already linked to ${c.capaNo}`);
      if (n.capaId) throw new ConflictException(say`${n.ncrNo} already has a CAPA`);
      await this.prisma.ncr.update({ where: { id: n.id }, data: { capaId: id } });
    }
    await this.audit(user, body.unlink === true ? 'CAPA_UNLINK_NCR' : 'CAPA_LINK_NCR', 'Capa', id, null, { ncr: n.ncrNo });
    return this.capaDetail(user, id);
  }

  /** A corrective or preventive action of the CAPA, with an owner and a due date. */
  async addAction(user: Actor, id: string, body: Record<string, unknown>) {
    requirePermission(user, 'quality:write');
    const c = await this.capaOf(user, id);
    if (c.status === 'CLOSED') throw new ConflictException(say`${c.capaNo} is closed`);
    const problems: Said[] = [];
    const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 300) : '';
    if (!title) problems.push(word('Say what is to be done'));
    if (!c.rootCause?.trim()) problems.push(say`Find the root cause of ${c.capaNo} first: an action removes a cause`);
    const ownerId = (await this.ownerOf(c.factoryId, body?.ownerId, problems)) ?? user.id;
    const dueDate = this.dueOf(body?.dueDate, problems) ?? c.dueDate ?? null;
    if (problems.length) throw new BadRequestException(refusal(problems[0], problems.length > 1 ? problems : []));
    const a = await this.prisma.correctiveAction.create({ data: { factoryId: c.factoryId, capaId: id, title, ownerId, dueDate } });
    const status = await this.restate(id);
    await this.audit(user, 'CAPA_ACTION_ADD', 'CorrectiveAction', a.id, null, { capaNo: c.capaNo, title, ownerId, dueDate, status });
    if (ownerId !== user.id) this.core.emit('swg.capa.action', { factoryId: c.factoryId, title: `${c.capaNo}: an action for you`, message: title, link: `/quality/capa/${id}`, userIds: [ownerId], data: { capaId: id } });
    return this.capaDetail(user, id);
  }

  /** An action is done (by its owner or quality), or cancelled by quality with a reason. */
  async settleAction(user: Actor, actionId: string, body: { cancel?: unknown; note?: unknown }) {
    const factoryId = factoryOf(user);
    const a = await this.prisma.correctiveAction.findFirst({ where: { id: actionId, factoryId, capaId: { not: null } }, include: { capa: true } });
    if (!a || !a.capa) throw new NotFoundException(word('Action not found'));
    const cancel = body?.cancel === true;
    if (cancel ? !can(user, 'quality:write') : !(a.ownerId === user.id || can(user, 'quality:write'))) throw new ForbiddenException(word('Only the owner of the action or quality may report it done'));
    if (a.capa.status === 'CLOSED') throw new ConflictException(say`${a.capa.capaNo} is closed`);
    if (!OPEN_ACTION.includes(a.status)) throw new ConflictException(say`The action is already ${word(a.status.toLowerCase())}`);
    const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 500) : '';
    if (cancel && !note) throw new BadRequestException(word('A reason is required'));
    await this.prisma.correctiveAction.update({ where: { id: a.id }, data: cancel ? { status: 'CANCELLED' } : { status: 'DONE', completedAt: new Date() } });
    const status = await this.restate(a.capa.id);
    await this.audit(user, cancel ? 'CAPA_ACTION_CANCEL' : 'CAPA_ACTION_DONE', 'CorrectiveAction', a.id, { status: a.status }, { capaNo: a.capa.capaNo, title: a.title, status: cancel ? 'CANCELLED' : 'DONE', note: note || null, capaStatus: status });
    return this.capaDetail(user, a.capa.id);
  }

  /**
   * Close a CAPA: quality checks that the actions worked and signs it. Every
   * action is done or cancelled, at least one was done, and the check of
   * effectiveness is written down.
   */
  async closeCapa(user: Actor, id: string, body: { effectiveness?: unknown; pin?: string }) {
    requirePermission(user, 'quality:approve');
    const c = await this.capaOf(user, id);
    if (c.status === 'CLOSED') throw new ConflictException(say`${c.capaNo} is closed`);
    const actions = await this.prisma.correctiveAction.findMany({ where: { capaId: id } });
    const problems: Said[] = [];
    if (!c.rootCause?.trim()) problems.push(word('The root cause is not written down'));
    if (!actions.some((a) => a.status === 'DONE' || a.status === 'VERIFIED')) problems.push(word('No action has been done'));
    const open = actions.filter((a) => OPEN_ACTION.includes(a.status));
    if (open.length) problems.push(say`${open.length} action(s) are still open`);
    const effectiveness = typeof body?.effectiveness === 'string' ? body.effectiveness.trim().slice(0, 2000) : '';
    if (!effectiveness) problems.push(word('Say how the actions were checked to work'));
    if (problems.length) throw new ConflictException(refusal(say`${c.capaNo} cannot be closed yet`, problems));
    await this.core.sign(user, body.pin, 'APPROVED', 'Capa', id, { capa: c.capaNo, rootCause: c.rootCause, effectiveness, actions: actions.map((a) => [a.title, a.status]) }, effectiveness);
    const now = new Date();
    await this.prisma.correctiveAction.updateMany({ where: { capaId: id, status: 'DONE' }, data: { status: 'VERIFIED', verifiedById: user.id } });
    await this.prisma.capa.update({ where: { id }, data: { status: 'CLOSED', closedAt: now, effectivenessCheck: effectiveness } });
    await this.audit(user, 'CAPA_CLOSE', 'Capa', id, { status: c.status }, { status: 'CLOSED', effectiveness });
    this.core.emit('swg.capa.closed', { factoryId: c.factoryId, title: `${c.capaNo} closed`, message: c.title, link: `/quality/capa/${id}`, data: { capaId: id } });
    return this.capaDetail(user, id);
  }
}
