import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AlertType, AlarmSeverity, Prisma, UserRole, VisionVerdict } from '@prisma/client';

import { MesCore } from './core.service';
import { QualityService } from './quality.service';
import { type Actor, can, factoryOf, nextNo, requirePermission } from './common';
import { isAdmin } from '../../common/rbac/admin';

/** Approval steps per permit type: the area owner, then HSE. */
const PERMIT_STEPS: Record<string, UserRole[]> = {
  HV_TEST: ['TEST_ENGINEER', 'HSE_OFFICER'],
  ELECTRICAL_ISOLATION: ['PRODUCTION_SUPERVISOR', 'HSE_OFFICER'],
  HOT_WORK: ['PRODUCTION_SUPERVISOR', 'HSE_OFFICER'],
  WORK_AT_HEIGHT: ['PRODUCTION_SUPERVISOR', 'HSE_OFFICER'],
  LIFTING: ['PRODUCTION_SUPERVISOR', 'HSE_OFFICER'],
  CONFINED_SPACE: ['PRODUCTION_SUPERVISOR', 'HSE_OFFICER'],
  GENERAL: ['HSE_OFFICER'],
};

@Injectable()
export class SafetyService {
  constructor(private readonly core: MesCore, private readonly quality: QualityService) {}
  private get prisma() { return this.core.prisma; }

  // ═════════════════════════════════════════════════════════ permit to work

  async requestPermit(user: Actor, body: { type: keyof typeof PERMIT_STEPS; areaId: string; stationId?: string; panelId?: string; description: string; hazards?: string; controls?: string; validFrom?: string; validTo?: string }) {
    const factoryId = factoryOf(user);
    if (!body.description) throw new BadRequestException('Describe the work');
    const permitNo = await nextNo(this.prisma, 'permit', 'permitNo', factoryId, 'PTW');
    const steps = PERMIT_STEPS[body.type] ?? PERMIT_STEPS.GENERAL;
    const permit = await this.prisma.permit.create({
      data: {
        factoryId, permitNo, type: body.type as never, areaId: body.areaId, stationId: body.stationId, panelId: body.panelId,
        description: body.description, hazards: body.hazards, controls: body.controls, status: 'REQUESTED', requestedById: user.id,
        validFrom: body.validFrom ? new Date(body.validFrom) : undefined, validTo: body.validTo ? new Date(body.validTo) : undefined,
        permitApprovals: { create: steps.map((role, i) => ({ step: i + 1, role })) },
      },
    });
    this.core.emit('swg.permit.requested', { factoryId, title: `${permitNo} ${body.type.replace(/_/g, ' ').toLowerCase()} permit requested`, message: body.description, link: `/safety?permit=${permit.id}` });
    return permit;
  }

  async decidePermit(user: Actor, id: string, body: { decision: 'APPROVED' | 'REJECTED'; comment?: string; pin?: string }) {
    const factoryId = factoryOf(user);
    const p = await this.prisma.permit.findFirst({ where: { id, factoryId }, include: { permitApprovals: { orderBy: { step: 'asc' } } } });
    if (!p) throw new NotFoundException('Permit not found');
    if (p.status !== 'REQUESTED') throw new ConflictException(`Permit is ${p.status}`);
    const step = p.permitApprovals.find((a) => a.decision === 'PENDING');
    if (!step) throw new ConflictException('No step waiting');
    if (!isAdmin(user.role) && user.role !== step.role) throw new ConflictException(`Step ${step.step} needs a ${step.role.replace(/_/g, ' ').toLowerCase()}`);
    if (p.requestedById === user.id) throw new ConflictException('The requester cannot approve their own permit');
    await this.core.sign(user, body.pin, body.decision === 'APPROVED' ? 'APPROVED' : 'REJECTED', 'Permit', p.id, { permit: p.permitNo, step: step.step }, body.comment);
    await this.prisma.permitApproval.update({ where: { id: step.id }, data: { decision: body.decision, approverId: user.id, comment: body.comment, decidedAt: new Date() } });
    if (body.decision === 'REJECTED') return this.prisma.permit.update({ where: { id }, data: { status: 'CANCELLED' } });
    const remaining = p.permitApprovals.filter((a) => a.decision === 'PENDING' && a.id !== step.id).length;
    if (remaining) return this.prisma.permit.findUnique({ where: { id } });
    return this.prisma.permit.update({ where: { id }, data: { status: 'APPROVED', issuedById: user.id } });
  }

  /** Activate: approved, isolations verified (if any), validity window set. */
  async activatePermit(user: Actor, id: string, body: { hours?: number }) {
    requirePermission(user, 'safety:write');
    const factoryId = factoryOf(user);
    const p = await this.prisma.permit.findFirst({ where: { id, factoryId }, include: { isolationRecords: true } });
    if (!p) throw new NotFoundException('Permit not found');
    if (p.status !== 'APPROVED' && p.status !== 'SUSPENDED') throw new ConflictException(`Permit is ${p.status}`);
    const unverified = p.isolationRecords.filter((i) => i.status !== 'VERIFIED' && i.status !== 'REMOVED');
    if (unverified.length) throw new ConflictException('Isolations are not verified (LOTO)');
    const now = new Date();
    const r = await this.prisma.permit.update({ where: { id }, data: { status: 'ACTIVE', validFrom: p.validFrom ?? now, validTo: p.validTo ?? new Date(now.getTime() + (body.hours ?? 8) * 3600_000) } });
    this.core.emit('swg.permit.active', { factoryId, title: `${p.permitNo} active`, message: p.description, link: `/safety?permit=${p.id}` });
    return r;
  }

  async closePermit(user: Actor, id: string, action: 'close' | 'suspend') {
    requirePermission(user, 'safety:write');
    const factoryId = factoryOf(user);
    const p = await this.prisma.permit.findFirst({ where: { id, factoryId }, include: { isolationRecords: true } });
    if (!p) throw new NotFoundException('Permit not found');
    if (action === 'close' && p.isolationRecords.some((i) => i.status === 'APPLIED' || i.status === 'VERIFIED')) throw new ConflictException('Remove the isolations (locks) before closing');
    return this.prisma.permit.update({ where: { id }, data: action === 'close' ? { status: 'CLOSED', closedById: user.id, closedAt: new Date() } : { status: 'SUSPENDED' } });
  }

  /** LOTO: apply locks, verify dead (second person), remove. */
  async isolation(user: Actor, permitId: string, body: { action: 'apply' | 'verify' | 'remove'; points?: Array<{ pointRef: string; description?: string; lockNo?: string; tagNo?: string }> }) {
    requirePermission(user, 'safety:write');
    const factoryId = factoryOf(user);
    const p = await this.prisma.permit.findFirst({ where: { id: permitId, factoryId }, include: { isolationRecords: { include: { isolationPoints: true } } } });
    if (!p) throw new NotFoundException('Permit not found');
    let iso = p.isolationRecords[0];
    if (body.action === 'apply') {
      if (!body.points?.length) throw new BadRequestException('List the isolation points');
      iso = await this.prisma.isolationRecord.create({
        data: { factoryId, permitId, status: 'APPLIED', appliedById: user.id, isolationPoints: { create: body.points.map((x) => ({ ...x, isApplied: true })) } },
        include: { isolationPoints: true },
      });
      return iso;
    }
    if (!iso) throw new ConflictException('No isolation applied');
    if (body.action === 'verify') {
      if (iso.appliedById === user.id) throw new ConflictException('Verification must be done by a second person');
      await this.prisma.isolationPoint.updateMany({ where: { isolationId: iso.id }, data: { isTestedDead: true } });
      return this.prisma.isolationRecord.update({ where: { id: iso.id }, data: { status: 'VERIFIED', verifiedById: user.id, verifiedAt: new Date() } });
    }
    await this.prisma.isolationPoint.updateMany({ where: { isolationId: iso.id }, data: { isApplied: false } });
    return this.prisma.isolationRecord.update({ where: { id: iso.id }, data: { status: 'REMOVED', removedById: user.id, removedAt: new Date() } });
  }

  // ═════════════════════════════════════════════════════════ AI safety alerts

  /**
   * Intake from the vision edge (camera analytics). An intrusion into a
   * restricted zone without an active permit is critical; with a permit it
   * is logged as information. Snapshots are stored blurred by the edge.
   */
  async ingestAlert(user: Actor, body: { cameraCode: string; type: AlertType; confidence?: number; note?: string; snapshotAttachmentId?: string }) {
    // An event from the vision edge or from HSE; not something every signed-in user may raise.
    if (!can(user, 'safety:write') && !can(user, 'vision:write')) throw new ForbiddenException('Missing permission safety:write');
    const factoryId = factoryOf(user);
    const cam = await this.prisma.camera.findFirst({ where: { factoryId, code: body.cameraCode }, include: { area: true } });
    if (!cam) throw new NotFoundException('Camera not found');
    if (!cam.complianceGateOk) throw new ConflictException(`${cam.code} has not passed the privacy gate; events are discarded`);
    let severity: AlarmSeverity = 'HIGH';
    let permitId: string | undefined;
    if (body.type === 'ZONE_INTRUSION' && cam.areaId) {
      const permit = await this.prisma.permit.findFirst({ where: { factoryId, areaId: cam.areaId, status: 'ACTIVE' } });
      permitId = permit?.id;
      severity = permit ? 'INFO' : 'CRITICAL';
    }
    if (body.type === 'PERSON_DOWN' || body.type === 'FIRE_SMOKE') severity = 'CRITICAL';
    const alertNo = await nextNo(this.prisma, 'safetyAlert', 'alertNo', factoryId, 'SA');
    const alert = await this.prisma.safetyAlert.create({
      data: { factoryId, alertNo, type: body.type, cameraId: cam.id, areaId: cam.areaId, confidence: body.confidence, severity, permitId, note: body.note, snapshotAttachmentId: body.snapshotAttachmentId, status: severity === 'INFO' ? 'CLOSED' : 'OPEN', closedAt: severity === 'INFO' ? new Date() : undefined },
    });
    if (severity !== 'INFO') {
      this.core.emit('swg.safety.alert', { factoryId, title: `${alertNo} ${body.type.replace(/_/g, ' ').toLowerCase()} — ${cam.area?.name ?? cam.name}`, message: body.note ?? `Camera ${cam.code}, confidence ${Math.round((body.confidence ?? 0) * 100)}%`, link: '/safety' });
    }
    return alert;
  }

  async alertAction(user: Actor, id: string, body: { action: 'acknowledge' | 'escalate' | 'close' | 'false_positive'; note?: string }) {
    requirePermission(user, 'safety:write');
    if (!['acknowledge', 'escalate', 'close', 'false_positive'].includes(body?.action)) throw new BadRequestException('Unknown alert action');
    const factoryId = factoryOf(user);
    const a = await this.prisma.safetyAlert.findFirst({ where: { id, factoryId } });
    if (!a) throw new NotFoundException('Alert not found');
    const data: Prisma.SafetyAlertUpdateInput = {};
    if (body.action === 'acknowledge') Object.assign(data, { status: 'ACKNOWLEDGED', acknowledgedBy: { connect: { id: user.id } }, acknowledgedAt: new Date() });
    if (body.action === 'escalate') Object.assign(data, { status: 'ESCALATED', escalationLevel: a.escalationLevel + 1 });
    if (body.action === 'close') Object.assign(data, { status: 'CLOSED', closedAt: new Date() });
    if (body.action === 'false_positive') Object.assign(data, { status: 'FALSE_POSITIVE', closedAt: new Date() });
    if (body.note) data.note = body.note;
    const r = await this.prisma.safetyAlert.update({ where: { id }, data });
    if (body.action === 'escalate') this.core.emit('swg.safety.alert', { factoryId, title: `${a.alertNo} escalated (level ${a.escalationLevel + 1})`, message: body.note ?? a.type, link: '/safety' });
    return r;
  }

  // ═════════════════════════════════════════════════════════ AI vision QC

  /** Vision result from a station camera: a confirmed defect opens an NCR. */
  async ingestVision(user: Actor, body: { panelId: string; operationId?: string; cameraCode?: string; modelCode: string; verdict: VisionVerdict; findings: Array<{ label: string; confidence: number; bbox: number[]; isDefect?: boolean }>; imageAttachmentId?: string }) {
    if (!can(user, 'vision:write') && !can(user, 'quality:write')) throw new ForbiddenException('Missing permission vision:write');
    const factoryId = factoryOf(user);
    const model = await this.prisma.visionModel.findFirst({ where: { factoryId, code: body.modelCode, isActive: true } });
    if (!model) throw new NotFoundException('Vision model not found or not active');
    const cam = body.cameraCode ? await this.prisma.camera.findFirst({ where: { factoryId, code: body.cameraCode } }) : null;
    const insp = await this.prisma.visionInspection.create({
      data: {
        factoryId, panelId: body.panelId, operationId: body.operationId, cameraId: cam?.id, modelId: model.id, verdict: body.verdict, imageAttachmentId: body.imageAttachmentId,
        visionFindings: { create: body.findings.map((f) => ({ label: f.label, confidence: f.confidence, bbox: f.bbox as unknown as Prisma.InputJsonValue, isDefect: !!f.isDefect })) },
      },
      include: { visionFindings: true, panel: true },
    });
    if (body.verdict !== 'PASS') this.core.emit('swg.vision.finding', { factoryId, title: `Vision: ${insp.visionFindings.filter((f) => f.isDefect).map((f) => f.label).join(', ') || 'review'} on ${insp.panel.serialNo}`, message: `Model ${model.code} ${model.version}`, link: `/vision` });
    return insp;
  }

  /** People confirm or reject what the model saw; a confirmed defect raises an NCR. */
  async reviewFinding(user: Actor, findingId: string, body: { confirmed: boolean; note?: string }) {
    requirePermission(user, 'quality:write');
    const factoryId = factoryOf(user);
    const f = await this.prisma.visionFinding.findFirst({ where: { id: findingId, inspection: { factoryId } }, include: { inspection: { include: { panel: true } } } });
    if (!f) throw new NotFoundException('Finding not found');
    let ncrId: string | undefined;
    if (body.confirmed && f.isDefect) {
      const ncr = await this.quality.openNcr(user, { source: 'VISION', severity: 'MINOR', title: `${f.label} on ${f.inspection.panel.serialNo}`, description: body.note ?? `Confirmed vision finding (confidence ${Math.round(f.confidence * 100)}%)`, panelId: f.inspection.panelId, operationId: f.inspection.operationId ?? undefined });
      ncrId = ncr.id;
    }
    await this.prisma.visionFinding.update({ where: { id: f.id }, data: { confirmed: body.confirmed, ncrId } });
    await this.prisma.visionInspection.update({ where: { id: f.inspectionId }, data: { reviewedById: user.id, reviewedAt: new Date(), overrideReason: body.confirmed ? null : body.note } });
    return { ok: true, ncrId };
  }
}
