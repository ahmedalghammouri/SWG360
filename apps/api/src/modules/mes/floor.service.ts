import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Department, NameplatePosition } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { refusal, say, word, type Said } from '../../common/say';
import { MesCore } from './core.service';
import { QualityService } from './quality.service';
import { type Actor, factoryOf, nextNo, requirePermission } from './common';

const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

/** Integrated quality inspection checklist (IQI-03..IQI-07). */
export const IQI_CHECKLIST: Array<{ key: string; label: string; labelAr: string; step: string; measure?: string; photo?: boolean }> = [
  { key: 'VIS_MECH', label: 'Mechanical visual inspection', labelAr: 'الفحص البصري الميكانيكي', step: 'IQI-03' },
  { key: 'VIS_ELEC', label: 'Electrical visual inspection', labelAr: 'الفحص البصري الكهربائي', step: 'IQI-03' },
  { key: 'BOM', label: 'Installed components match the BOM', labelAr: 'المكونات المركبة مطابقة لقائمة المواد', step: 'IQI-04' },
  { key: 'BUSBAR', label: 'Busbars and joints', labelAr: 'القضبان والوصلات', step: 'IQI-05' },
  { key: 'CT', label: 'Current transformers: position, polarity, wiring', labelAr: 'محولات التيار: الموضع والقطبية والتوصيل', step: 'IQI-05' },
  { key: 'INTERCON', label: 'Interconnections and communication wiring', labelAr: 'التوصيلات البينية وأسلاك الاتصالات', step: 'IQI-05' },
  { key: 'WIRING', label: 'Wiring and wire markers', labelAr: 'التوصيلات وعلامات الأسلاك', step: 'IQI-05' },
  { key: 'GROUND', label: 'Grounding terminations', labelAr: 'نهايات التأريض', step: 'IQI-05' },
  { key: 'HEATSHRINK', label: 'Heat shrinking', labelAr: 'العزل الحراري', step: 'IQI-05' },
  { key: 'NAMEPLATE', label: 'Name plates against the schedule', labelAr: 'لوحات الأسماء مقابل الجدول', step: 'IQI-05' },
  { key: 'TRACE', label: 'Traceability and genealogy records complete', labelAr: 'سجلات التتبع مكتملة', step: 'IQI-06' },
  { key: 'CLEARANCE', label: 'Minimum phase clearance', labelAr: 'أقل مسافة بين الأطوار', step: 'IQI-07', measure: 'mm' },
  { key: 'PHOTOS', label: 'Inspection photographs attached', labelAr: 'صور الفحص مرفقة', step: 'IQI-07', photo: true },
];

/**
 * Shop-floor controls from the client's task list that sit around the
 * traveler: operator preparation (OP-01..OP-05), supervisor approval and
 * release between stages, CTs, nameplates, snags, shift handover, the
 * customer tag and the integrated quality inspection (IQI-01..IQI-09).
 */
@Injectable()
export class FloorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: MesCore,
    private readonly quality: QualityService,
  ) {}

  // ═════════════════════════════════════════════════════════ OP-01..OP-05: operator preparation

  private async target(user: Actor, body: { panelId?: string; operationId?: string; cwoId?: string }) {
    const factoryId = factoryOf(user);
    if (body.operationId) {
      const op = await this.prisma.panelOperation.findFirst({ where: { id: body.operationId, factoryId }, include: { routingOperation: { include: { instructionsDoc: { include: { documentRevisions: true } } } } } });
      if (!op) throw new NotFoundException('Operation not found');
      return { factoryId, panelId: op.panelId, cwoId: null as string | null, department: op.department, op };
    }
    if (body.panelId) {
      const p = await this.prisma.panelUnit.findFirst({ where: { id: body.panelId, factoryId } });
      if (!p) throw new NotFoundException('Unit not found');
      return { factoryId, panelId: p.id, cwoId: null, department: null as Department | null, op: null };
    }
    if (body.cwoId) return { factoryId, panelId: null, cwoId: body.cwoId, department: 'COPPER' as Department, op: null };
    throw new BadRequestException('Pick a unit or a copper work order');
  }

  private async findPrecheck(userId: string, panelId: string | null, cwoId: string | null) {
    return this.prisma.operatorPrecheck.findFirst({ where: { userId, shiftDate: today(), ...(panelId ? { panelId } : { cwoId }) }, orderBy: { createdAt: 'desc' } });
  }

  private async upsertPrecheck(user: Actor, factoryId: string, panelId: string | null, cwoId: string | null, data: Record<string, unknown>) {
    const pc = await this.findPrecheck(user.id, panelId, cwoId);
    const next = pc
      ? await this.prisma.operatorPrecheck.update({ where: { id: pc.id }, data })
      : await this.prisma.operatorPrecheck.create({ data: { factoryId, userId: user.id, panelId, cwoId, shiftDate: today(), ...data } });
    const ready = !!(next.docsReviewedAt && next.toolsVerifiedAt && next.safetyAckAt);
    if (ready !== next.isReady) await this.prisma.operatorPrecheck.update({ where: { id: next.id }, data: { isReady: ready } });
    return { ...next, isReady: ready };
  }

  /** What the operator must review, verify and acknowledge before starting. */
  async precheck(user: Actor, q: { panelId?: string; operationId?: string; cwoId?: string }) {
    const t = await this.target(user, q);
    const dept = t.department ?? (t.panelId ? await this.deptOfPanel(t.panelId) : 'COPPER');
    const docs: Array<{ title: string; revision: string | null; type: string }> = [];
    if (t.panelId) {
      const panel = await this.prisma.panelUnit.findUniqueOrThrow({ where: { id: t.panelId }, include: { productionOrder: { include: { productionPackageItems: true } } } });
      for (const i of panel.productionOrder.productionPackageItems.filter((x) => ['DRAWING', 'WORK_INSTRUCTION', 'CTQ_LIST', 'WIRE_MARKER_TABLE', 'NAMEPLATE_SCHEDULE', 'TORQUE_CHECKLIST'].includes(x.type))) {
        docs.push({ title: i.title, revision: i.revision, type: i.type });
      }
    } else if (t.cwoId) {
      const w = await this.prisma.copperWorkOrder.findFirst({ where: { id: t.cwoId }, include: { drawingRevision: { include: { document: true } } } });
      if (w?.drawingRevision) docs.push({ title: `${w.drawingRevision.document.docNo} ${w.drawingRevision.document.title}`, revision: w.drawingRevision.revision, type: 'DRAWING' });
    }
    const tools = await this.prisma.tool.findMany({ where: { factoryId: t.factoryId, isActive: true, OR: [{ department: dept }, { department: null, type: { in: ['TORQUE_WRENCH', 'CRIMP_TOOL', 'MULTIMETER'] } }] }, orderBy: { assetNo: 'asc' } });
    const now = Date.now();
    const notices = await this.prisma.safetyNotice.findMany({ where: { factoryId: t.factoryId, isActive: true, OR: [{ department: dept }, { department: null }] }, orderBy: { code: 'asc' } });
    const acks = await this.prisma.safetyAcknowledgement.findMany({ where: { userId: user.id, shiftDate: today(), noticeId: { in: notices.map((n) => n.id) } } });
    const pc = await this.findPrecheck(user.id, t.panelId, t.cwoId);
    return {
      department: dept,
      docs,
      tools: tools.map((x) => ({ id: x.id, assetNo: x.assetNo, name: x.name, type: x.type, calibrationDue: x.calibrationDue, status: x.calibrationStatus, ok: (x.calibrationStatus === 'VALID' || x.calibrationStatus === 'DUE_SOON') && (!x.calibrationDue || +x.calibrationDue > now) })),
      notices: notices.map((n) => ({ id: n.id, code: n.code, title: n.title, titleAr: n.titleAr, body: n.body, bodyAr: n.bodyAr, kind: n.kind, mandatory: n.isMandatory, acknowledged: acks.some((a) => a.noticeId === n.id) })),
      precheck: pc,
      ready: !!pc?.isReady,
    };
  }

  private async deptOfPanel(panelId: string): Promise<Department | null> {
    const op = await this.prisma.panelOperation.findFirst({ where: { panelId, status: { in: ['READY', 'IN_PROGRESS', 'PAUSED'] }, department: { not: null } }, orderBy: { opNo: 'asc' } });
    return op?.department ?? null;
  }

  async reviewDocs(user: Actor, body: { panelId?: string; operationId?: string; cwoId?: string }) {
    requirePermission(user, 'station:operate');
    const t = await this.target(user, body);
    if (t.op?.routingOperation.instructionsDoc) {
      const rev = t.op.routingOperation.instructionsDoc.documentRevisions.find((r) => r.status === 'AFC');
      if (!rev) {
        this.core.emit('swg.package.incomplete', { factoryId: t.factoryId, title: 'Work instruction not approved', message: t.op.routingOperation.instructionsDoc.docNo, link: '/preparation' });
        throw new ConflictException('The work instruction for this operation has no approved revision; Engineering has been told');
      }
      await this.prisma.documentViewLog.create({ data: { factoryId: t.factoryId, revisionId: rev.id, operationId: t.op.id, userId: user.id } });
    }
    return this.upsertPrecheck(user, t.factoryId, t.panelId, t.cwoId, { docsReviewedAt: new Date() });
  }

  /** OP-03 / PX-10: every tool used must be calibrated; an expired one is refused and the supervisor told. */
  async verifyTools(user: Actor, body: { panelId?: string; operationId?: string; cwoId?: string; toolIds: string[] }) {
    requirePermission(user, 'station:operate');
    const t = await this.target(user, body);
    if (!body.toolIds?.length) {
      // A plant that has not registered a tool for this work yet (a new plant, a step done by
      // hand) must not lock its people out: with no tool to choose, there is none to verify.
      const status = await this.precheck(user, body);
      if (status.tools.length) throw new BadRequestException(word('Select the tools you will use'));
      return this.upsertPrecheck(user, t.factoryId, t.panelId, t.cwoId, { toolsVerifiedAt: new Date(), toolIds: [] });
    }
    const tools = await this.prisma.tool.findMany({ where: { id: { in: body.toolIds }, factoryId: t.factoryId } });
    const now = Date.now();
    const bad = tools.filter((x) => x.calibrationStatus === 'OVERDUE' || x.calibrationStatus === 'OUT_OF_SERVICE' || (x.calibrationDue && +x.calibrationDue < now));
    if (bad.length) {
      this.core.emit('swg.tool.invalid', { factoryId: t.factoryId, title: `Tool out of calibration: ${bad.map((b) => b.assetNo).join(', ')}`, message: `${user.name ?? 'Operator'} tried to use it`, link: '/equipment' });
      throw new ConflictException({ message: 'Only calibrated tools may be used', problems: bad.map((b) => `${b.assetNo} ${b.name}: calibration ${b.calibrationStatus.toLowerCase().replace('_', ' ')}`) });
    }
    if (t.op) for (const x of tools) await this.prisma.operationToolUse.create({ data: { operationId: t.op.id, toolId: x.id, calibrationStatus: x.calibrationStatus, usedById: user.id } });
    return this.upsertPrecheck(user, t.factoryId, t.panelId, t.cwoId, { toolsVerifiedAt: new Date(), toolIds: body.toolIds });
  }

  /** OP-04: mandatory safety notices and PPE acknowledged electronically. */
  async acknowledge(user: Actor, body: { panelId?: string; operationId?: string; cwoId?: string; noticeIds: string[] }) {
    requirePermission(user, 'station:operate');
    const t = await this.target(user, body);
    const status = await this.precheck(user, body);
    const missing = status.notices.filter((n) => n.mandatory && !n.acknowledged && !body.noticeIds.includes(n.id));
    if (missing.length) throw new ConflictException({ message: 'Acknowledge every mandatory notice', problems: missing.map((m) => m.title) });
    for (const id of body.noticeIds) {
      await this.prisma.safetyAcknowledgement.upsert({ where: { noticeId_userId_shiftDate: { noticeId: id, userId: user.id, shiftDate: today() } }, update: {}, create: { factoryId: t.factoryId, noticeId: id, userId: user.id, shiftDate: today() } });
    }
    return this.upsertPrecheck(user, t.factoryId, t.panelId, t.cwoId, { safetyAckAt: new Date() });
  }

  /** OP-05: production does not start until preparation is complete. */
  async assertReady(user: Actor, q: { panelId?: string; operationId?: string; cwoId?: string; copperOperationId?: string }) {
    const t = await this.target(user, q.cwoId ? { cwoId: q.cwoId } : q);
    const pc = await this.findPrecheck(user.id, t.panelId, t.cwoId);
    if (pc?.isReady) {
      if (q.operationId && !pc.operationId) await this.prisma.operatorPrecheck.update({ where: { id: pc.id }, data: { operationId: q.operationId } });
      if (q.copperOperationId && !pc.copperOperationId) await this.prisma.operatorPrecheck.update({ where: { id: pc.id }, data: { copperOperationId: q.copperOperationId } });
      return;
    }
    const missing = [!pc?.docsReviewedAt && 'Review the drawings, work instructions and CTQs', !pc?.toolsVerifiedAt && 'Verify tools and calibration', !pc?.safetyAckAt && 'Acknowledge safety notices and PPE'].filter(Boolean) as string[];
    this.core.emit('swg.precheck.missing', { factoryId: t.factoryId, title: `${user.name ?? 'Operator'}: preparation not complete`, message: missing.join('; ') });
    throw new ConflictException(refusal('Operator preparation is not complete (OP-01..OP-04)', missing));
  }

  // ═════════════════════════════════════════════════════════ UC-016 / UC-017: approval and release

  async approve(user: Actor, opId: string, body: { approve: boolean; note?: string; pin?: string }) {
    requirePermission(user, 'production:approve');
    const factoryId = factoryOf(user);
    const op = await this.prisma.panelOperation.findFirst({ where: { id: opId, factoryId }, include: { panel: true, routingOperation: true, subAssembly: true } });
    if (!op) throw new NotFoundException('Operation not found');
    if (op.approvalStatus !== 'PENDING') throw new ConflictException(`Nothing to approve (${op.approvalStatus.toLowerCase().replace('_', ' ')})`);
    if (op.performedById === user.id) throw new ConflictException('The person who did the work cannot approve it');
    await this.core.sign(user, body.pin, body.approve ? 'APPROVED' : 'REJECTED', 'PanelOperation', op.id, { panel: op.panel.serialNo, step: op.clientStep, opNo: op.opNo }, body.note);
    const now = new Date();
    if (!body.approve) {
      if (!body.note) throw new BadRequestException('Say why it is rejected');
      await this.prisma.panelOperation.update({ where: { id: op.id }, data: { approvalStatus: 'REJECTED', approvedById: user.id, approvedAt: now, approvalNote: body.note, status: 'READY', completedAt: null } });
      if (op.subAssemblyId) await this.prisma.subAssembly.update({ where: { id: op.subAssemblyId }, data: { approvalStatus: 'REJECTED' } });
      await this.core.recomputePanel(op.panelId);
      this.core.emit('swg.stage.rejected', { factoryId, title: `${op.panel.serialNo} ${op.clientStep ?? op.opNo}: rejected`, message: body.note, link: `/station/traveler/${op.panelId}` });
      return { ok: true, approved: false };
    }
    await this.prisma.panelOperation.update({ where: { id: op.id }, data: { approvalStatus: 'APPROVED', approvedById: user.id, approvedAt: now, approvalNote: body.note } });
    if (op.subAssemblyId) await this.prisma.subAssembly.update({ where: { id: op.subAssemblyId }, data: { approvalStatus: 'APPROVED', approvedById: user.id, approvedAt: now, completedAt: op.subAssembly?.completedAt ?? now } });
    await this.core.readySuccessors(op.id);
    const next = await this.prisma.panelOperationDependency.findMany({ where: { predecessorId: op.id }, include: { operation: true } });
    const depts = [...new Set(next.map((n) => n.operation.department).filter(Boolean))];
    await this.core.recomputePanel(op.panelId);
    this.core.emit('swg.stage.released', {
      factoryId, title: `${op.panel.serialNo}: ${op.name} approved`,
      message: next.length ? `Released to ${next.map((n) => `${n.operation.clientStep ?? n.operation.opNo} ${n.operation.name}`).join(', ')}${depts.length ? ` (${depts.join(', ').toLowerCase()})` : ''}` : 'Stage approved',
      link: `/station/traveler/${op.panelId}`, data: { departments: depts },
    });
    return { ok: true, approved: true };
  }

  /** Operations of the factory waiting for supervisor approval. */
  async approvals(user: Actor) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    return this.prisma.panelOperation.findMany({
      where: { factoryId, approvalStatus: 'PENDING' },
      include: { panel: { select: { id: true, serialNo: true, tag: true } }, performedBy: { select: { name: true } }, stage: { select: { code: true, name: true, nameAr: true } } },
      orderBy: { completedAt: 'asc' },
    });
  }

  /** Extra completion rules by client step: CTs, nameplates, interconnections (PX-08, PX-19, PX-22, DA-02). */
  async completionProblems(op: { id: string; panelId: string; clientStep: string | null }) {
    const problems: Said[] = [];
    const step = op.clientStep ?? '';
    const panel = await this.prisma.panelUnit.findUniqueOrThrow({ where: { id: op.panelId } });
    if (step === 'PX-19') {
      const cts = await this.prisma.ctRecord.findMany({ where: { panelId: op.panelId } });
      if (!cts.length) problems.push(word('No current transformers recorded'));
      for (const c of cts) if (c.result !== 'PASS') problems.push(say`CT ${c.position} (${c.ratio}): wiring not verified`);
    }
    if (step === 'PX-16') {
      const cts = await this.prisma.ctRecord.findMany({ where: { panelId: op.panelId } });
      if (!cts.length) problems.push(word('Record and label the CTs'));
      for (const c of cts) if (!c.idLabel) problems.push(say`CT ${c.position}: identification label missing`);
    }
    if (step === 'PX-22' || step === 'DA-02' || step === 'PX-21') {
      const lines = await this.prisma.nameplateLine.findMany({ where: { OR: [{ panelId: op.panelId }, { productionOrderId: panel.productionOrderId, panelId: null }] } });
      const scope = step === 'DA-02' ? lines.filter((l) => l.position === 'DOOR') : step === 'PX-21' ? lines.filter((l) => l.position !== 'DOOR') : lines;
      if (!scope.length) problems.push(word('Name plate schedule is empty'));
      for (const l of scope) {
        if (step === 'PX-22' && l.result !== 'PASS') problems.push(say`Name plate ${l.designation}: accuracy not verified`);
        else if (step !== 'PX-22' && !l.installedAt) problems.push(say`Name plate ${l.designation} not installed`);
      }
    }
    if (step === 'PX-08') {
      const n = await this.prisma.wiringCheckRecord.count({ where: { panelId: op.panelId, circuitType: { in: ['INTERCONNECTION', 'FIBER', 'CAT6', 'RG58', 'ARC_FLASH', 'PATCH_PANEL'] }, result: 'PASS' } });
      if (!n) problems.push(word('No interconnection or communication wiring verified'));
      const failed = await this.prisma.wiringCheckRecord.findMany({ where: { panelId: op.panelId, circuitType: { in: ['INTERCONNECTION', 'FIBER', 'CAT6', 'RG58', 'ARC_FLASH', 'PATCH_PANEL'] } }, orderBy: { createdAt: 'asc' } });
      const latest = new Map<string, string>();
      for (const f of failed) latest.set(`${f.circuitType}:${f.wireNo}`, f.result);
      for (const [k, r] of latest) if (r === 'FAIL') problems.push(say`${k.replace(':', ' ')} failed verification`);
    }
    return problems;
  }

  // ═════════════════════════════════════════════════════════ CTs (UC-039, PX-02, PX-16..PX-19, Q12)

  async ct(user: Actor, panelId: string, body: { id?: string; position: string; ratio: string; accuracyClass?: string; code?: string; idLabel?: string; polarityOk?: boolean; spacingOk?: boolean; wired?: boolean }) {
    requirePermission(user, 'production:execute');
    const factoryId = factoryOf(user);
    const panel = await this.prisma.panelUnit.findFirst({ where: { id: panelId, factoryId } });
    if (!panel) throw new NotFoundException('Unit not found');
    let inventoryUnitId: string | undefined;
    if (body.code) {
      const unit = await this.prisma.inventoryUnit.findFirst({ where: { factoryId, serialNo: body.code } });
      if (!unit) throw new NotFoundException(`No CT tagged ${body.code}; the warehouse prints a unique tag for each CT (Q9)`);
      const used = await this.prisma.ctRecord.findFirst({ where: { inventoryUnitId: unit.id, panelId: { not: panelId } } });
      if (used) throw new ConflictException(`CT ${body.code} is already recorded in another unit`);
      // Nothing on hold is fitted: the tag itself, or its item (BR-12).
      const held = await this.core.materialHold(factoryId, unit);
      if (held) throw new ConflictException(say`CT ${body.code} is on hold (${held.holdNo}): it cannot be fitted until quality releases it`);
      if (['QUARANTINE', 'REJECTED', 'SCRAPPED'].includes(unit.status) || ['PENDING', 'FAILED'].includes(unit.iqcStatus)) throw new ConflictException(say`CT ${body.code} has not been released by incoming inspection`);
      inventoryUnitId = unit.id;
      // The tagged CT is consumed by this unit: it can no longer be picked for another one.
      await this.prisma.inventoryUnit.update({ where: { id: unit.id }, data: { status: 'INSTALLED', remainingQty: '0' } });
      await this.core.edge(factoryId, 'PANEL', panelId, 'INVENTORY_UNIT', unit.id, 'CT_INSTALLED');
    }
    if (body.spacingOk === false || body.polarityOk === false) this.core.emit('swg.ct.failed', { factoryId, title: `${panel.serialNo} CT ${body.position}: ${body.spacingOk === false ? 'spacing/alignment' : 'polarity'} not correct`, message: 'Corrective action required', link: `/station/traveler/${panelId}` });
    const data = {
      position: body.position, ratio: body.ratio, accuracyClass: body.accuracyClass, idLabel: body.idLabel, polarityOk: body.polarityOk, spacingOk: body.spacingOk, inventoryUnitId,
      ...(body.wired ? { wiredById: user.id, wiredAt: new Date() } : {}),
    };
    if (body.id) return this.prisma.ctRecord.update({ where: { id: body.id }, data });
    return this.prisma.ctRecord.create({ data: { factoryId, panelId, ...data } });
  }

  async verifyCt(user: Actor, id: string, body: { result: 'PASS' | 'FAIL' }) {
    requirePermission(user, 'production:execute');
    const factoryId = factoryOf(user);
    const c = await this.prisma.ctRecord.findFirst({ where: { id, factoryId } });
    if (!c) throw new NotFoundException('CT not found');
    if (!c.wiredAt) throw new ConflictException('CT wiring is not recorded yet');
    if (body.result === 'PASS' && (c.polarityOk === false || c.spacingOk === false || !c.idLabel)) throw new ConflictException('Polarity, spacing and the identification label must be correct');
    return this.prisma.ctRecord.update({ where: { id }, data: { result: body.result, verifiedById: user.id, verifiedAt: new Date() } });
  }

  // ═════════════════════════════════════════════════════════ name plates (UC-041, DA-02, PX-21/22, Q11)

  async nameplate(user: Actor, lineId: string, body: { action: 'INSTALL' | 'VERIFY'; panelId?: string; result?: 'PASS' | 'FAIL'; note?: string }) {
    requirePermission(user, 'production:execute');
    const factoryId = factoryOf(user);
    const l = await this.prisma.nameplateLine.findFirst({ where: { id: lineId, factoryId } });
    if (!l) throw new NotFoundException('Name plate not found');
    const now = new Date();
    if (body.action === 'INSTALL') return this.prisma.nameplateLine.update({ where: { id: lineId }, data: { installedById: user.id, installedAt: now, panelId: l.panelId ?? body.panelId } });
    if (!l.installedAt) throw new ConflictException('Install the name plate first');
    const r = await this.prisma.nameplateLine.update({ where: { id: lineId }, data: { verifiedById: user.id, verifiedAt: now, result: body.result ?? 'PASS', note: body.note } });
    if (body.result === 'FAIL') this.core.emit('swg.nameplate.failed', { factoryId, title: `Name plate ${l.designation} does not match the schedule`, message: body.note ?? 'Quality raises an internal comment to Engineering', link: '/quality' });
    return r;
  }

  // ═════════════════════════════════════════════════════════ snags (UC-030)

  async snag(user: Actor, body: { panelId: string; department: Department; description: string; category?: string; operationId?: string; ownerId?: string }) {
    requirePermission(user, 'production:execute');
    const factoryId = factoryOf(user);
    const snagNo = await nextNo(this.prisma, 'snagItem', 'snagNo', factoryId, 'SNG');
    const s = await this.prisma.snagItem.create({ data: { factoryId, snagNo, panelId: body.panelId, department: body.department, description: body.description, category: body.category ?? 'A', operationId: body.operationId, ownerId: body.ownerId, raisedById: user.id } });
    this.core.emit('swg.snag.raised', { factoryId, title: `${snagNo} ${body.department.toLowerCase()}`, message: body.description, link: `/station/traveler/${body.panelId}` });
    return s;
  }

  async closeSnag(user: Actor, id: string) {
    requirePermission(user, 'production:execute');
    const factoryId = factoryOf(user);
    const s = await this.prisma.snagItem.findFirst({ where: { id, factoryId } });
    if (!s) throw new NotFoundException('Snag not found');
    return this.prisma.snagItem.update({ where: { id }, data: { status: 'DONE', closedById: user.id, closedAt: new Date() } });
  }

  // ═════════════════════════════════════════════════════════ shift handover (UC-018)

  async handovers(user: Actor) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    return this.prisma.shiftHandover.findMany({
      where: { factoryId }, orderBy: { createdAt: 'desc' }, take: 40,
      include: { handedBy: { select: { name: true } }, receivedBy: { select: { name: true } }, area: { select: { name: true, nameAr: true } }, shiftHandoverItems: { include: { panel: { select: { serialNo: true } }, owner: { select: { name: true } } } } },
    });
  }

  async handover(user: Actor, body: { department: Department; areaId?: string; fromShift: string; toShift: string; summary?: string; safetyNotes?: string; items: Array<{ kind: string; description: string; panelId?: string; productionOrderId?: string; copperWorkOrderId?: string; ownerId?: string }> }) {
    requirePermission(user, 'production:execute');
    const factoryId = factoryOf(user);
    if (!body.items?.length && !body.summary) throw new BadRequestException('Record the outstanding work, issues or a summary');
    const handoverNo = await nextNo(this.prisma, 'shiftHandover', 'handoverNo', factoryId, 'SHO');
    const h = await this.prisma.shiftHandover.create({
      data: { factoryId, handoverNo, department: body.department, areaId: body.areaId, shiftDate: today(), fromShift: body.fromShift, toShift: body.toShift, handedById: user.id, summary: body.summary, safetyNotes: body.safetyNotes, shiftHandoverItems: { create: (body.items ?? []).map((i) => ({ ...i })) } },
    });
    this.core.emit('swg.handover.created', { factoryId, title: `${handoverNo}: ${body.department.toLowerCase()} ${body.fromShift} → ${body.toShift}`, message: `${body.items?.length ?? 0} open point(s)`, link: '/handover' });
    return h;
  }

  async ackHandover(user: Actor, id: string) {
    requirePermission(user, 'production:execute');
    const factoryId = factoryOf(user);
    const h = await this.prisma.shiftHandover.findFirst({ where: { id, factoryId } });
    if (!h) throw new NotFoundException('Handover not found');
    if (h.handedById === user.id) throw new ConflictException('The incoming shift acknowledges the handover');
    return this.prisma.shiftHandover.update({ where: { id }, data: { status: 'ACKNOWLEDGED', receivedById: user.id, receivedAt: new Date() } });
  }

  // ═════════════════════════════════════════════════════════ customer tag (Q32, Q33)

  async customerTag(user: Actor, panelId: string, body: { tag: string }) {
    requirePermission(user, 'quality:write');
    const factoryId = factoryOf(user);
    const p = await this.prisma.panelUnit.findFirst({ where: { id: panelId, factoryId }, include: { panelOperations: true } });
    if (!p) throw new NotFoundException('Unit not found');
    if (p.panelOperations.some((o) => o.status === 'COMPLETED' || o.status === 'IN_PROGRESS')) throw new ConflictException('The customer tag is added before the unit starts');
    const dup = await this.prisma.panelUnit.findFirst({ where: { factoryId, tag: body.tag, id: { not: panelId } } });
    if (dup) throw new ConflictException(`Tag ${body.tag} is already on unit ${dup.serialNo}`);
    return this.prisma.panelUnit.update({ where: { id: panelId }, data: { tag: body.tag, customerTagById: user.id, customerTagAt: new Date() } });
  }

  // ═════════════════════════════════════════════════════════ IQI-01..IQI-09

  async startIqi(user: Actor, panelId: string) {
    requirePermission(user, 'quality:write');
    const factoryId = factoryOf(user);
    const p = await this.prisma.panelUnit.findFirst({ where: { id: panelId, factoryId }, include: { panelOperations: { include: { stage: true }, orderBy: { opNo: 'asc' } }, snagItems: true } });
    if (!p) throw new NotFoundException('Unit not found');
    const iqiOp = p.panelOperations.find((o) => o.stage.code === 'IQI');
    if (!iqiOp) throw new ConflictException('This routing has no integrated quality inspection stage');
    const before = p.panelOperations.filter((o) => o.opNo < iqiOp.opNo);
    const open = before.filter((o) => o.status !== 'COMPLETED' && o.status !== 'SKIPPED');
    const pending = before.filter((o) => o.approvalStatus === 'PENDING');
    const snags = p.snagItems.filter((s) => s.status !== 'DONE' && s.status !== 'VERIFIED' && s.category === 'A');
    const problems = [...open.map((o) => `${o.clientStep ?? o.opNo} ${o.name}: ${o.status.toLowerCase()}`), ...pending.map((o) => `${o.clientStep ?? o.opNo} ${o.name}: waiting for supervisor approval`), ...snags.map((s) => `${s.snagNo} open: ${s.description}`)];
    if (problems.length) {
      this.core.emit('swg.iqi.blocked', { factoryId, title: `${p.serialNo}: not ready for inspection`, message: problems.slice(0, 3).join('; '), link: `/station/traveler/${panelId}` });
      throw new ConflictException({ message: 'Manufacturing is not complete (IQI-01)', problems });
    }
    const existing = await this.prisma.inspection.findFirst({ where: { panelId, type: 'INTEGRATED', result: 'PENDING' } });
    if (existing) return existing;
    const inspectionNo = await nextNo(this.prisma, 'inspection', 'inspectionNo', factoryId, 'IQI');
    const now = new Date();
    const insp = await this.prisma.inspection.create({
      data: {
        factoryId, inspectionNo, type: 'INTEGRATED', panelId, operationId: iqiOp.id, inspectorId: user.id, startedAt: now, approvalStatus: 'NOT_REQUIRED',
        inspectionResults: { create: IQI_CHECKLIST.map((c) => ({ fieldKey: c.key, label: c.label })) },
      },
    });
    if (iqiOp.status === 'READY') {
      await this.prisma.panelOperation.update({ where: { id: iqiOp.id }, data: { status: 'IN_PROGRESS', startedAt: now, performedById: user.id } });
      // The inspector's time is booked on the inspection step, so reports show real inspection hours.
      const emp = await this.core.employeeOf(user);
      if (emp) await this.prisma.operationLabour.create({ data: { factoryId, operationId: iqiOp.id, employeeId: emp.id, type: 'DIRECT', startAt: now } });
    }
    await this.core.recomputePanel(panelId);
    return insp;
  }

  async iqi(user: Actor, inspectionId: string) {
    requirePermission(user, 'quality:read');
    const factoryId = factoryOf(user);
    const i = await this.prisma.inspection.findFirst({ where: { id: inspectionId, factoryId }, include: { inspectionResults: true, panel: { select: { id: true, serialNo: true, tag: true } }, inspector: { select: { name: true } }, approvedBy: { select: { name: true } }, ncr: true } });
    if (!i) throw new NotFoundException('Inspection not found');
    const photos = await this.prisma.attachment.count({ where: { entityType: 'Inspection', entityId: inspectionId } });
    return { ...i, photos, checklist: IQI_CHECKLIST };
  }

  async recordIqi(user: Actor, inspectionId: string, body: { fieldKey: string; result: 'PASS' | 'FAIL' | 'NA'; valueNum?: number; valueText?: string }) {
    requirePermission(user, 'quality:write');
    const factoryId = factoryOf(user);
    const i = await this.prisma.inspection.findFirst({ where: { id: inspectionId, factoryId }, include: { inspectionResults: true } });
    if (!i) throw new NotFoundException('Inspection not found');
    if (i.result !== 'PENDING') throw new ConflictException('The inspection decision is already recorded');
    const r = i.inspectionResults.find((x) => x.fieldKey === body.fieldKey);
    if (!r) throw new BadRequestException(`Unknown checklist item ${body.fieldKey}`);
    const def = IQI_CHECKLIST.find((c) => c.key === body.fieldKey);
    if (def?.measure && body.result !== 'NA' && body.valueNum == null) throw new BadRequestException(`${def.label}: enter the measured value`);
    return this.prisma.inspectionResult.update({ where: { id: r.id }, data: { result: body.result, valueNum: body.valueNum, valueText: body.valueText } });
  }

  /** IQI-08: the inspector records Pass/Fail once every item is answered and the photos are there. */
  async decideIqi(user: Actor, inspectionId: string, body: { pin?: string; note?: string }) {
    requirePermission(user, 'quality:write');
    const factoryId = factoryOf(user);
    const i = await this.prisma.inspection.findFirst({ where: { id: inspectionId, factoryId }, include: { inspectionResults: true, panel: true } });
    if (!i || !i.panel) throw new NotFoundException('Inspection not found');
    const pending = i.inspectionResults.filter((r) => r.result === 'PENDING');
    if (pending.length) throw new ConflictException({ message: 'Mandatory inspection items are not complete', problems: pending.map((p) => p.label ?? p.fieldKey) });
    const photos = await this.prisma.attachment.count({ where: { entityType: 'Inspection', entityId: inspectionId } });
    const photoItem = i.inspectionResults.find((r) => r.fieldKey === 'PHOTOS');
    if (photoItem?.result === 'PASS' && photos === 0) throw new ConflictException('Attach the inspection photographs (IQI-07)');
    const failed = i.inspectionResults.some((r) => r.result === 'FAIL');
    await this.core.sign(user, body.pin, failed ? 'REJECTED' : 'PERFORMED', 'Inspection', i.id, { inspection: i.inspectionNo, results: i.inspectionResults.map((r) => [r.fieldKey, r.result, r.valueNum]) }, body.note);
    const done = new Date();
    await this.prisma.inspection.update({ where: { id: i.id }, data: { result: failed ? 'FAIL' : 'PASS', completedAt: done, approvalStatus: 'PENDING', note: body.note } });
    if (i.operationId) {
      for (const l of await this.prisma.operationLabour.findMany({ where: { operationId: i.operationId, endAt: null } })) {
        await this.prisma.operationLabour.update({ where: { id: l.id }, data: { endAt: done, minutes: Math.round(((+done - +l.startAt) / 60000) * 10) / 10 } });
      }
    }
    if (failed) {
      const items = i.inspectionResults.filter((r) => r.result === 'FAIL').map((r) => r.label ?? r.fieldKey);
      this.core.emit('swg.inspection.failed', { factoryId, title: `Inspection failed: ${i.inspectionNo} ${i.panel.serialNo}`, message: items.join('; '), link: `/iqi?id=${i.id}` });
    }
    this.core.emit('swg.iqi.decided', { factoryId, title: `${i.inspectionNo} ${i.panel.serialNo}: ${failed ? 'FAILED' : 'PASSED'}`, message: 'Waiting for Quality Supervisor review', link: `/quality?iqi=${i.id}` });
    return { ok: true, result: failed ? 'FAIL' : 'PASS' };
  }

  /** IQI-09: the Quality Supervisor approves for FAT, or the NCR is generated and the unit held. */
  async approveIqi(user: Actor, inspectionId: string, body: { approve: boolean; pin?: string; note?: string }) {
    requirePermission(user, 'quality:approve');
    const factoryId = factoryOf(user);
    const i = await this.prisma.inspection.findFirst({ where: { id: inspectionId, factoryId }, include: { inspectionResults: true, panel: true } });
    if (!i || !i.panel) throw new NotFoundException('Inspection not found');
    if (i.approvalStatus !== 'PENDING') throw new ConflictException('The inspection is not waiting for approval');
    if (i.inspectorId === user.id) throw new ConflictException('The inspector cannot approve their own inspection');
    const issueNcr = i.result === 'FAIL' || !body.approve;
    await this.core.sign(user, body.pin, issueNcr ? 'REJECTED' : 'APPROVED', 'Inspection', i.id, { inspection: i.inspectionNo, result: i.result }, body.note);
    await this.prisma.inspection.update({ where: { id: i.id }, data: { approvalStatus: issueNcr ? 'REJECTED' : 'APPROVED', approvedById: user.id, approvedAt: new Date() } });
    if (issueNcr) {
      const failed = i.inspectionResults.filter((r) => r.result === 'FAIL').map((r) => r.label ?? r.fieldKey);
      const ncr = await this.quality.openNcr(user, { source: 'IN_PROCESS', severity: 'MAJOR', title: `${i.panel.serialNo} integrated inspection failed`, description: [...failed, body.note].filter(Boolean).join('; '), panelId: i.panelId!, operationId: i.operationId ?? undefined });
      await this.prisma.inspection.update({ where: { id: i.id }, data: { ncrId: ncr.id } });
      return { ok: true, status: 'NCR_ISSUED', ncrNo: ncr.ncrNo };
    }
    if (i.operationId) await this.core.finishOperation(i.operationId, user.id);
    await this.core.recomputePanel(i.panelId!);
    this.core.emit('swg.iqi.approved', { factoryId, title: `${i.panel.serialNo}: approved for FAT`, message: `${i.inspectionNo} approved`, link: `/fat` });
    return { ok: true, status: 'APPROVED_FOR_FAT' };
  }

  async iqiQueue(user: Actor) {
    requirePermission(user, 'quality:read');
    const factoryId = factoryOf(user);
    const [ready, open] = await Promise.all([
      this.prisma.panelUnit.findMany({ where: { factoryId, panelOperations: { some: { stage: { code: 'IQI' }, status: { in: ['READY', 'IN_PROGRESS'] } } } }, select: { id: true, serialNo: true, tag: true, status: true } }),
      this.prisma.inspection.findMany({ where: { factoryId, type: 'INTEGRATED' }, orderBy: { createdAt: 'desc' }, take: 30, include: { panel: { select: { id: true, serialNo: true, tag: true } }, inspector: { select: { name: true } }, approvedBy: { select: { name: true } }, ncr: { select: { id: true, ncrNo: true, status: true } } } }),
    ]);
    return { ready, inspections: open };
  }

  async nameplatesOf(user: Actor, panelId: string) {
    const factoryId = factoryOf(user);
    const p = await this.prisma.panelUnit.findFirstOrThrow({ where: { id: panelId, factoryId } });
    return this.prisma.nameplateLine.findMany({ where: { OR: [{ panelId }, { productionOrderId: p.productionOrderId, panelId: null }] }, orderBy: [{ position: 'asc' }, { designation: 'asc' }] });
  }

  async addNameplate(user: Actor, body: { productionOrderId?: string; panelId?: string; position: NameplatePosition; designation: string; textEn: string; textAr?: string; quantity?: number }) {
    requirePermission(user, 'engineering:write');
    const factoryId = factoryOf(user);
    return this.prisma.nameplateLine.create({ data: { factoryId, ...body } });
  }
}
