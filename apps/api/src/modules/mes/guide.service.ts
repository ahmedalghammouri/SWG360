import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import type { Attachment, DocType, Prisma, StepEvidenceRule } from '@prisma/client';

import { StorageService } from '../storage/storage.service';
import { say, word, type Said } from '../../common/say';
import { MesCore } from './core.service';
import { can, factoryOf, requirePermission, type Actor } from './common';

/** What the instruction and evidence lists of a guide hold. */
export interface GuideLine { kind?: 'DO' | 'CHECK' | 'CAUTION'; text: string; textAr?: string | null; mediaId?: string | null }
export interface GuideItem { name: string; nameAr?: string | null; from?: string | null; fromAr?: string | null; to?: string | null; toAr?: string | null; itemNo?: string | null; mediaId?: string | null }
export interface GuideKey { kind?: 'SAFETY' | 'QUALITY' | 'TIP'; text: string; textAr?: string | null }

interface UploadedFile { originalname: string; mimetype: string; size: number; buffer: Buffer }

const MEDIA_KINDS = ['DRAWING', 'CAD', 'RESULT', 'COMPONENT', 'PHOTO', 'VIDEO', 'DOCUMENT'] as const;
const DOC_TYPES: DocType[] = ['SLD', 'GA', 'SCHEMATIC', 'TERMINAL_DIAGRAM', 'WIRE_LIST', 'BOM', 'ITP', 'WORK_INSTRUCTION', 'DATASHEET', 'TEST_PROCEDURE', 'MANUAL', 'CERTIFICATE', 'OTHER'];
const MAX_PHOTO = 15 * 1024 * 1024;
const MAX_MEDIA = 60 * 1024 * 1024;

/** The first bytes of a picture, so a file named .jpg that is something else is refused. */
function looksLikeImage(b: Buffer): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (b.length > 12 && b.subarray(4, 8).toString('ascii') === 'ftyp' && /hei[cx]|mif1|heim|heis/.test(b.subarray(8, 12).toString('ascii'))) return 'image/heic';
  return null;
}

const text = (v: unknown, max = 2000) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/**
 * Step guides (OP-02, PCA-02, ME-10, EL-14): what the operator does at a step,
 * with what, what comes out and how it must look, with the drawings and the
 * unit documents to open; and the evidence the operator leaves on the step
 * (ME-16, AS-17, EL-17: self-inspection with photo capture), which the step
 * waits for before it can be completed.
 */
@Injectable()
export class GuideService {
  constructor(private readonly core: MesCore, private readonly storage: StorageService) {}

  private get prisma() { return this.core.prisma; }

  // ═════════════════════════════════════════════════════════ the step, for the operator and the reviewer

  private async op(user: Actor, opId: string) {
    const factoryId = factoryOf(user);
    const op = await this.prisma.panelOperation.findFirst({
      where: { id: opId, factoryId },
      include: {
        panel: { include: { productionOrder: { select: { salesOrderLineId: true, orderNo: true } } } },
        routingOperation: { include: { instructionsDoc: true, stepGuide: { include: { stepEvidenceRules: { orderBy: { sortOrder: 'asc' } }, approvedBy: { select: { name: true } } } } } },
      },
    });
    if (!op) throw new NotFoundException('Operation not found');
    return { op, factoryId };
  }

  /** The documents the step opens: the unit's AFC revision of each type the guide names, and the work instruction of the routing step. */
  private async documents(op: Awaited<ReturnType<GuideService['op']>>['op']) {
    const types = ((op.routingOperation.stepGuide?.docTypes as string[] | null) ?? []).filter((t): t is DocType => DOC_TYPES.includes(t as DocType));
    const revs = await this.prisma.documentRevision.findMany({
      where: {
        status: 'AFC',
        OR: [
          ...(types.length ? [{ document: { salesOrderLineId: op.panel.productionOrder.salesOrderLineId, type: { in: types } } }] : []),
          ...(op.routingOperation.instructionsDocId ? [{ documentId: op.routingOperation.instructionsDocId }] : []),
        ],
      },
      include: { document: { select: { id: true, docNo: true, title: true, titleAr: true, type: true } }, attachment: { select: { id: true, mimeType: true, originalName: true, size: true } } },
    });
    if (!revs.length) return [];
    const seen = await this.prisma.documentViewLog.findMany({ where: { operationId: op.id, revisionId: { in: revs.map((r) => r.id) } }, select: { revisionId: true, createdAt: true, user: { select: { name: true } } }, orderBy: { createdAt: 'desc' } });
    const order = (t: string) => (types.indexOf(t as DocType) + 100) % 100;
    return revs
      .sort((a, b) => order(a.document.type) - order(b.document.type) || a.document.docNo.localeCompare(b.document.docNo))
      .map((r) => ({
        revisionId: r.id, revision: r.revision, afcAt: r.afcAt, docNo: r.document.docNo, title: r.document.title, titleAr: r.document.titleAr, type: r.document.type,
        file: r.attachment, lastOpened: seen.find((s) => s.revisionId === r.id) ?? null,
      }));
  }

  private evidenceOf(rules: StepEvidenceRule[], photos: Attachment[], refs: Map<string, Attachment>) {
    return {
      rules: rules.map((r) => {
        const mine = photos.filter((p) => p.evidenceRuleId === r.id);
        return { ...r, reference: r.referenceId ? refs.get(r.referenceId) ?? null : null, photos: mine, have: mine.length, ok: !r.isMandatory || mine.length >= r.minCount };
      }),
      extra: photos.filter((p) => !p.evidenceRuleId || !rules.some((r) => r.id === p.evidenceRuleId)),
    };
  }

  /** The guide of a step on one unit, its documents, and the evidence the operator has left so far. */
  async forOperation(user: Actor, opId: string) {
    requirePermission(user, 'production:read');
    const { op } = await this.op(user, opId);
    const guide = op.routingOperation.stepGuide;
    const media = guide ? await this.prisma.attachment.findMany({ where: { entityType: 'StepGuide', entityId: guide.id, category: 'INSTRUCTION' }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }) : [];
    const photos = await this.prisma.attachment.findMany({ where: { entityType: 'PanelOperation', entityId: op.id, category: 'EVIDENCE' }, orderBy: { createdAt: 'asc' } });
    const refs = new Map(media.map((m) => [m.id, m]));
    const open = op.status === 'IN_PROGRESS' || op.status === 'PAUSED';
    return {
      operation: { id: op.id, opNo: op.opNo, name: op.name, nameAr: op.nameAr, clientStep: op.clientStep, status: op.status, panelId: op.panelId, serialNo: op.panel.serialNo },
      guide: guide ? {
        id: guide.id, revision: guide.revision, summary: guide.summary, summaryAr: guide.summaryAr, source: guide.source,
        instructions: guide.instructions as unknown as GuideLine[], inputs: guide.inputs as unknown as GuideItem[], outputs: guide.outputs as unknown as GuideItem[], keyPoints: guide.keyPoints as unknown as GuideKey[],
        approvedAt: guide.approvedAt, approvedBy: guide.approvedBy?.name ?? null, updatedAt: guide.updatedAt,
      } : null,
      media,
      documents: await this.documents(op),
      evidence: this.evidenceOf(guide?.stepEvidenceRules ?? [], photos, refs),
      canAddEvidence: open && can(user, 'production:execute'),
    };
  }

  /** Mandatory evidence still missing on a step, in the words the completion refuses with. */
  async missing(op: { id: string; routingOperationId: string }): Promise<Said[]> {
    const rules = await this.prisma.stepEvidenceRule.findMany({ where: { guide: { routingOperationId: op.routingOperationId }, isMandatory: true }, orderBy: { sortOrder: 'asc' } });
    if (!rules.length) return [];
    const have = await this.prisma.attachment.groupBy({ by: ['evidenceRuleId'], where: { entityType: 'PanelOperation', entityId: op.id, category: 'EVIDENCE', evidenceRuleId: { in: rules.map((r) => r.id) } }, _count: { _all: true } });
    const out: Said[] = [];
    for (const r of rules) {
      const n = have.find((h) => h.evidenceRuleId === r.id)?._count._all ?? 0;
      if (n < r.minCount) out.push(r.minCount - n === 1 ? say`Photo needed: ${word(r.label)}` : say`${r.minCount - n} photos needed: ${word(r.label)}`);
    }
    return out;
  }

  /** A photo (or file) the operator takes on the step, for one evidence rule or as an extra. */
  async addEvidence(user: Actor, opId: string, file: UploadedFile | undefined, body: { ruleId?: string; note?: string }) {
    requirePermission(user, 'production:execute');
    const { op, factoryId } = await this.op(user, opId);
    if (!file?.buffer?.length) throw new BadRequestException('No photo received');
    if (op.status !== 'IN_PROGRESS' && op.status !== 'PAUSED') throw new ConflictException('Photos are taken while the step is being worked');
    const rule = body.ruleId ? op.routingOperation.stepGuide?.stepEvidenceRules.find((r) => r.id === body.ruleId) : undefined;
    if (body.ruleId && !rule) throw new BadRequestException('This photo is not asked for on this step');
    const sniff = looksLikeImage(file.buffer);
    if ((rule?.kind ?? 'PHOTO') === 'PHOTO' && !sniff) throw new BadRequestException('Only a photo (JPEG, PNG, WebP or HEIC) can be attached here');
    if (file.size > MAX_PHOTO) throw new BadRequestException('The photo is larger than 15 MB');
    const storageKey = await this.storage.save(factoryId, file.originalname || 'photo.jpg', file.buffer);
    const att = await this.prisma.attachment.create({
      data: {
        factoryId, entityType: 'PanelOperation', entityId: op.id, category: 'EVIDENCE', kind: rule?.code ?? 'EXTRA', title: rule?.label ?? null, titleAr: rule?.labelAr ?? null,
        evidenceRuleId: rule?.id ?? null, storageKey, originalName: file.originalname || 'photo.jpg', mimeType: sniff ?? file.mimetype ?? 'application/octet-stream', size: file.size,
        sha256: createHash('sha256').update(file.buffer).digest('hex'), description: text(body.note, 500), uploadedById: user.id, uploadedByName: user.name ?? null,
      },
    });
    await this.audit(user, factoryId, 'STEP_EVIDENCE_ADD', 'PanelOperation', op.id, { attachmentId: att.id, rule: rule?.code ?? null, panel: op.panel.serialNo, opNo: op.opNo });
    return att;
  }

  /** Take back a photo: the person who took it, or a supervisor or quality, while the step is still open. */
  async removeEvidence(user: Actor, opId: string, attachmentId: string) {
    requirePermission(user, 'production:execute');
    const { op, factoryId } = await this.op(user, opId);
    const att = await this.prisma.attachment.findFirst({ where: { id: attachmentId, factoryId, entityType: 'PanelOperation', entityId: op.id, category: 'EVIDENCE' } });
    if (!att) throw new NotFoundException('Photo not found');
    if (op.status === 'COMPLETED') throw new ConflictException('The step is complete: its photos are part of the unit record');
    if (att.uploadedById !== user.id && !can(user, 'quality:write') && !can(user, 'production:approve')) throw new ForbiddenException('Only the person who took the photo can remove it');
    await this.prisma.attachment.delete({ where: { id: att.id } });
    await this.storage.delete(att.storageKey);
    await this.audit(user, factoryId, 'STEP_EVIDENCE_REMOVE', 'PanelOperation', op.id, { attachmentId: att.id, sha256: att.sha256 });
    return { removed: true };
  }

  /** Open a unit document from the step: only an AFC revision the step names, and the opening is logged against the step (BR-10). */
  async openDocument(user: Actor, opId: string, revisionId: string) {
    requirePermission(user, 'production:read');
    const { op, factoryId } = await this.op(user, opId);
    const doc = (await this.documents(op)).find((d) => d.revisionId === revisionId);
    if (!doc) throw new NotFoundException('This document is not one this step uses, or it is not approved for construction');
    if (!doc.file) throw new NotFoundException('No file is attached to this revision yet');
    await this.prisma.documentViewLog.create({ data: { factoryId, revisionId, operationId: op.id, userId: user.id } });
    const att = await this.prisma.attachment.findUniqueOrThrow({ where: { id: doc.file.id } });
    return { att, stream: this.storage.stream(att.storageKey) };
  }

  /**
   * Attach the drawing file (PDF, picture or CAD) to a revision of a unit document, so the steps open it.
   * A revision approved for construction keeps its file: a changed drawing is a new revision.
   */
  async attachRevisionFile(user: Actor, revisionId: string, file: UploadedFile | undefined) {
    requirePermission(user, 'engineering:write');
    const factoryId = factoryOf(user);
    const rev = await this.prisma.documentRevision.findFirst({ where: { id: revisionId, document: { factoryId } }, include: { document: { select: { docNo: true } } } });
    if (!rev) throw new NotFoundException('Document revision not found');
    if (rev.attachmentId && rev.status === 'AFC') throw new ConflictException(say`${rev.document.docNo} rev ${rev.revision} is approved for construction with its file; a changed drawing is a new revision`);
    if (!file?.buffer?.length) throw new BadRequestException('No file received');
    if (file.size > MAX_MEDIA) throw new BadRequestException('The file is larger than 60 MB');
    const sniff = looksLikeImage(file.buffer);
    const isPdf = file.buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    const isCad = /\.(dwg|dxf|step|stp|igs|iges|glb|gltf)$/i.test(file.originalname || '');
    if (!sniff && !isPdf && !isCad) throw new BadRequestException('Attach the drawing as a PDF, a picture or a CAD file (DWG, DXF, STEP, glTF)');
    const storageKey = await this.storage.save(factoryId, file.originalname || 'drawing', file.buffer);
    const att = await this.prisma.attachment.create({
      data: {
        factoryId, entityType: 'DocumentRevision', entityId: rev.id, category: 'INSTRUCTION', kind: isCad ? 'CAD' : 'DRAWING', title: `${rev.document.docNo} rev ${rev.revision}`,
        storageKey, originalName: file.originalname || 'drawing', mimeType: sniff ?? (isPdf ? 'application/pdf' : 'application/octet-stream'), size: file.size,
        sha256: createHash('sha256').update(file.buffer).digest('hex'), uploadedById: user.id, uploadedByName: user.name ?? null,
      },
    });
    await this.prisma.documentRevision.update({ where: { id: rev.id }, data: { attachmentId: att.id } });
    await this.audit(user, factoryId, 'DOCUMENT_FILE_ATTACH', 'DocumentRevision', rev.id, { docNo: rev.document.docNo, revision: rev.revision, file: att.originalName, replaced: rev.attachmentId });
    return { revisionId: rev.id, file: { id: att.id, originalName: att.originalName, mimeType: att.mimeType, size: att.size } };
  }

  /** Every step of a unit with what it should look like and the photos taken, for the supervisor, quality and the data book. */
  async forUnit(user: Actor, panelId: string) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const panel = await this.prisma.panelUnit.findFirst({ where: { factoryId, OR: [{ id: panelId.length === 36 ? panelId : undefined }, { serialNo: panelId }] }, select: { id: true, serialNo: true } });
    if (!panel) throw new NotFoundException('Unit not found');
    const ops = await this.prisma.panelOperation.findMany({
      where: { panelId: panel.id },
      orderBy: { opNo: 'asc' },
      select: {
        id: true, opNo: true, name: true, nameAr: true, clientStep: true, status: true, completedAt: true, performedBy: { select: { name: true } }, station: { select: { code: true } },
        routingOperation: { select: { stepGuide: { select: { id: true, revision: true, stepEvidenceRules: { orderBy: { sortOrder: 'asc' } } } } } },
      },
    });
    const photos = await this.prisma.attachment.findMany({ where: { entityType: 'PanelOperation', entityId: { in: ops.map((o) => o.id) }, category: 'EVIDENCE' }, orderBy: { createdAt: 'asc' } });
    const refIds = ops.flatMap((o) => o.routingOperation.stepGuide?.stepEvidenceRules.map((r) => r.referenceId) ?? []).filter((x): x is string => !!x);
    const refs = new Map((await this.prisma.attachment.findMany({ where: { id: { in: refIds } } })).map((a) => [a.id, a]));
    const steps = ops.map((o) => {
      const ev = this.evidenceOf(o.routingOperation.stepGuide?.stepEvidenceRules ?? [], photos.filter((p) => p.entityId === o.id), refs);
      return { id: o.id, opNo: o.opNo, name: o.name, nameAr: o.nameAr, clientStep: o.clientStep, status: o.status, completedAt: o.completedAt, performedBy: o.performedBy?.name ?? null, station: o.station?.code ?? null, hasGuide: !!o.routingOperation.stepGuide, guideRevision: o.routingOperation.stepGuide?.revision ?? null, ...ev };
    });
    const asked = steps.flatMap((s) => s.rules.filter((r) => r.isMandatory));
    return { panel, steps, totals: { photos: photos.length, asked: asked.length, done: asked.filter((r) => r.ok).length } };
  }

  // ═════════════════════════════════════════════════════════ authoring (process engineering)

  /** The steps of a routing with how complete their guides are. */
  async routingOverview(user: Actor, routingId?: string) {
    requirePermission(user, 'config:read');
    const factoryId = factoryOf(user);
    const routings = await this.prisma.routingTemplate.findMany({ where: { factoryId }, orderBy: [{ code: 'asc' }, { version: 'desc' }], select: { id: true, code: true, version: true, status: true, family: { select: { code: true, name: true } } } });
    const pickId = routingId && routings.some((r) => r.id === routingId) ? routingId : (routings.find((r) => r.code === 'RT-MV-SWG') ?? routings[0])?.id;
    if (!pickId) return { routings, routingId: null, steps: [] };
    const ops = await this.prisma.routingOperation.findMany({
      where: { routingId: pickId }, orderBy: { opNo: 'asc' },
      select: { id: true, opNo: true, name: true, nameAr: true, clientStep: true, stage: { select: { code: true, name: true, nameAr: true, color: true } }, stepGuide: { select: { id: true, revision: true, instructions: true, approvedAt: true, updatedAt: true, stepEvidenceRules: { select: { id: true } } } } },
    });
    const counts = await this.prisma.attachment.groupBy({ by: ['entityId'], where: { entityType: 'StepGuide', entityId: { in: ops.map((o) => o.stepGuide?.id).filter((x): x is string => !!x) } }, _count: { _all: true } });
    return {
      routings, routingId: pickId,
      steps: ops.map((o) => ({
        id: o.id, opNo: o.opNo, name: o.name, nameAr: o.nameAr, clientStep: o.clientStep, stage: o.stage,
        guide: o.stepGuide ? { id: o.stepGuide.id, revision: o.stepGuide.revision, lines: (o.stepGuide.instructions as unknown[] | null)?.length ?? 0, media: counts.find((c) => c.entityId === o.stepGuide!.id)?._count._all ?? 0, rules: o.stepGuide.stepEvidenceRules.length, approvedAt: o.stepGuide.approvedAt, updatedAt: o.stepGuide.updatedAt } : null,
      })),
    };
  }

  private async routingOp(user: Actor, routingOperationId: string) {
    const factoryId = factoryOf(user);
    const op = await this.prisma.routingOperation.findFirst({ where: { id: routingOperationId, routing: { factoryId } }, include: { stage: true, routing: { select: { code: true, version: true } }, stepGuide: { include: { stepEvidenceRules: { orderBy: { sortOrder: 'asc' } }, approvedBy: { select: { name: true } }, updatedBy: { select: { name: true } } } } } });
    if (!op) throw new NotFoundException('Routing step not found');
    return { op, factoryId };
  }

  async getForEdit(user: Actor, routingOperationId: string) {
    requirePermission(user, 'config:read');
    const { op } = await this.routingOp(user, routingOperationId);
    const media = op.stepGuide ? await this.prisma.attachment.findMany({ where: { entityType: 'StepGuide', entityId: op.stepGuide.id }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }) : [];
    return { step: { id: op.id, opNo: op.opNo, name: op.name, nameAr: op.nameAr, clientStep: op.clientStep, stage: op.stage, routing: op.routing }, guide: op.stepGuide, media, docTypes: DOC_TYPES, mediaKinds: MEDIA_KINDS };
  }

  /** Create or change a guide. A change to an approved guide opens the next revision, which waits for approval again. */
  async save(user: Actor, routingOperationId: string, body: Record<string, unknown>) {
    requirePermission(user, 'config:write');
    const { op, factoryId } = await this.routingOp(user, routingOperationId);
    const lines = (Array.isArray(body.instructions) ? body.instructions : []).map((l: Record<string, unknown>) => ({
      kind: ['DO', 'CHECK', 'CAUTION'].includes(String(l.kind)) ? String(l.kind) : 'DO', text: text(l.text, 600), textAr: text(l.textAr, 600), mediaId: text(l.mediaId, 40),
    })).filter((l) => l.text);
    const items = (v: unknown, dir: 'from' | 'to') => (Array.isArray(v) ? v : []).map((i: Record<string, unknown>) => ({
      name: text(i.name, 200), nameAr: text(i.nameAr, 200), [dir]: text(i[dir], 200), [`${dir}Ar`]: text(i[`${dir}Ar`], 200), itemNo: text(i.itemNo, 60), mediaId: text(i.mediaId, 40),
    })).filter((i) => i.name);
    const keys = (Array.isArray(body.keyPoints) ? body.keyPoints : []).map((k: Record<string, unknown>) => ({
      kind: ['SAFETY', 'QUALITY', 'TIP'].includes(String(k.kind)) ? String(k.kind) : 'TIP', text: text(k.text, 400), textAr: text(k.textAr, 400),
    })).filter((k) => k.text);
    const docTypes = (Array.isArray(body.docTypes) ? body.docTypes : []).map(String).filter((t): t is DocType => DOC_TYPES.includes(t as DocType));
    const data = {
      summary: text(body.summary, 600), summaryAr: text(body.summaryAr, 600), instructions: lines as Prisma.InputJsonValue, inputs: items(body.inputs, 'from') as Prisma.InputJsonValue,
      outputs: items(body.outputs, 'to') as Prisma.InputJsonValue, keyPoints: keys as Prisma.InputJsonValue, docTypes: docTypes as Prisma.InputJsonValue, source: text(body.source, 300), updatedById: user.id,
    };
    const g = op.stepGuide;
    if (!g) {
      const created = await this.prisma.stepGuide.create({ data: { factoryId, routingOperationId: op.id, revision: 'A', ...data } });
      await this.audit(user, factoryId, 'STEP_GUIDE_CREATE', 'StepGuide', created.id, { step: op.clientStep ?? op.opNo });
      return this.getForEdit(user, routingOperationId);
    }
    const next = g.approvedAt ? String.fromCharCode(Math.min(90, g.revision.charCodeAt(0) + 1)) : g.revision;
    await this.prisma.stepGuide.update({ where: { id: g.id }, data: { ...data, revision: next, ...(g.approvedAt ? { approvedAt: null, approvedById: null } : {}) } });
    await this.audit(user, factoryId, 'STEP_GUIDE_UPDATE', 'StepGuide', g.id, { step: op.clientStep ?? op.opNo, from: g.revision, to: next });
    return this.getForEdit(user, routingOperationId);
  }

  /** Approve the current revision of a guide for the floor. */
  async approve(user: Actor, routingOperationId: string) {
    requirePermission(user, 'config:write');
    const { op, factoryId } = await this.routingOp(user, routingOperationId);
    if (!op.stepGuide) throw new NotFoundException('This step has no guide yet');
    await this.prisma.stepGuide.update({ where: { id: op.stepGuide.id }, data: { approvedAt: new Date(), approvedById: user.id } });
    await this.audit(user, factoryId, 'STEP_GUIDE_APPROVE', 'StepGuide', op.stepGuide.id, { step: op.clientStep ?? op.opNo, revision: op.stepGuide.revision });
    return this.getForEdit(user, routingOperationId);
  }

  /** Replace the evidence a step asks for. */
  async saveRules(user: Actor, routingOperationId: string, body: { rules?: Array<Record<string, unknown>> }) {
    requirePermission(user, 'config:write');
    const { op, factoryId } = await this.routingOp(user, routingOperationId);
    const g = op.stepGuide;
    if (!g) throw new ConflictException('Save the guide of the step first');
    const media = await this.prisma.attachment.findMany({ where: { entityType: 'StepGuide', entityId: g.id }, select: { id: true } });
    const rules = (body.rules ?? []).map((r, i) => ({
      id: text(r.id, 40), code: (text(r.code, 30) ?? `PHOTO-${i + 1}`).toUpperCase().replace(/[^A-Z0-9-]/g, '-'), label: text(r.label, 200), labelAr: text(r.labelAr, 200), hint: text(r.hint, 300), hintAr: text(r.hintAr, 300),
      kind: r.kind === 'FILE' ? 'FILE' as const : 'PHOTO' as const, minCount: Math.max(1, Math.min(10, Number(r.minCount) || 1)), isMandatory: r.isMandatory !== false,
      referenceId: media.some((m) => m.id === r.referenceId) ? String(r.referenceId) : null, sortOrder: i,
    })).filter((r): r is typeof r & { label: string } => !!r.label);
    if (new Set(rules.map((r) => r.code)).size !== rules.length) throw new BadRequestException('Two photos asked for carry the same code');
    const keep = rules.map((r) => r.id).filter((x): x is string => !!x);
    await this.prisma.$transaction(async (db) => {
      await db.stepEvidenceRule.deleteMany({ where: { guideId: g.id, id: { notIn: keep } } });
      for (const { id, ...r } of rules) {
        if (id && g.stepEvidenceRules.some((x) => x.id === id)) await db.stepEvidenceRule.update({ where: { id }, data: r });
        else await db.stepEvidenceRule.create({ data: { guideId: g.id, ...r } });
      }
      if (g.approvedAt) await db.stepGuide.update({ where: { id: g.id }, data: { revision: String.fromCharCode(Math.min(90, g.revision.charCodeAt(0) + 1)), approvedAt: null, approvedById: null, updatedById: user.id } });
    });
    await this.audit(user, factoryId, 'STEP_GUIDE_RULES', 'StepGuide', g.id, { step: op.clientStep ?? op.opNo, rules: rules.map((r) => r.code) });
    return this.getForEdit(user, routingOperationId);
  }

  /** Add a drawing, picture, video or document to a guide. */
  async addMedia(user: Actor, routingOperationId: string, file: UploadedFile | undefined, body: Record<string, unknown>) {
    requirePermission(user, 'config:write');
    const { op, factoryId } = await this.routingOp(user, routingOperationId);
    if (!file?.buffer?.length) throw new BadRequestException('No file received');
    if (file.size > MAX_MEDIA) throw new BadRequestException('The file is larger than 60 MB');
    const name = (file.originalname || 'file').toLowerCase();
    const sniff = looksLikeImage(file.buffer);
    const isPdf = file.buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    const isVideo = file.buffer.length > 12 && file.buffer.subarray(4, 8).toString('ascii') === 'ftyp' && !sniff;
    const isCad = /\.(dwg|dxf|step|stp|igs|iges|glb|gltf)$/.test(name);
    if (!sniff && !isPdf && !isVideo && !isCad) throw new BadRequestException('Attach a picture, a PDF, an MP4 video or a CAD file (DWG, DXF, STEP, glTF)');
    const g = op.stepGuide ?? await this.prisma.stepGuide.create({ data: { factoryId, routingOperationId: op.id, revision: 'A', updatedById: user.id } });
    const kind = MEDIA_KINDS.includes(String(body.kind) as never) ? String(body.kind) : isCad ? 'CAD' : isPdf ? 'DOCUMENT' : isVideo ? 'VIDEO' : 'PHOTO';
    const mimeType = sniff ?? (isPdf ? 'application/pdf' : isVideo ? 'video/mp4' : 'application/octet-stream');
    const storageKey = await this.storage.save(factoryId, file.originalname || 'file', file.buffer);
    const sortOrder = await this.prisma.attachment.count({ where: { entityType: 'StepGuide', entityId: g.id } });
    const att = await this.prisma.attachment.create({
      data: {
        factoryId, entityType: 'StepGuide', entityId: g.id, category: 'INSTRUCTION', kind, title: text(body.title, 200), titleAr: text(body.titleAr, 200), sortOrder,
        storageKey, originalName: file.originalname || 'file', mimeType, size: file.size, sha256: createHash('sha256').update(file.buffer).digest('hex'), uploadedById: user.id, uploadedByName: user.name ?? null,
      },
    });
    await this.audit(user, factoryId, 'STEP_GUIDE_MEDIA_ADD', 'StepGuide', g.id, { attachmentId: att.id, kind, file: att.originalName });
    return att;
  }

  async updateMedia(user: Actor, attachmentId: string, body: Record<string, unknown>) {
    requirePermission(user, 'config:write');
    const factoryId = factoryOf(user);
    const att = await this.prisma.attachment.findFirst({ where: { id: attachmentId, factoryId, entityType: 'StepGuide' } });
    if (!att) throw new NotFoundException('File not found');
    return this.prisma.attachment.update({
      where: { id: att.id },
      data: {
        ...(body.title !== undefined ? { title: text(body.title, 200) } : {}), ...(body.titleAr !== undefined ? { titleAr: text(body.titleAr, 200) } : {}),
        ...(MEDIA_KINDS.includes(String(body.kind) as never) ? { kind: String(body.kind) } : {}), ...(Number.isFinite(Number(body.sortOrder)) && body.sortOrder !== undefined ? { sortOrder: Number(body.sortOrder) } : {}),
      },
    });
  }

  async removeMedia(user: Actor, attachmentId: string) {
    requirePermission(user, 'config:write');
    const factoryId = factoryOf(user);
    const att = await this.prisma.attachment.findFirst({ where: { id: attachmentId, factoryId, entityType: 'StepGuide' } });
    if (!att) throw new NotFoundException('File not found');
    await this.prisma.attachment.delete({ where: { id: att.id } });
    // The stored file stays while another record still points at it (library pictures are shared by the steps of a plant).
    const others = await this.prisma.attachment.count({ where: { storageKey: att.storageKey } });
    if (!others) await this.storage.delete(att.storageKey);
    await this.audit(user, factoryId, 'STEP_GUIDE_MEDIA_REMOVE', 'StepGuide', att.entityId, { attachmentId: att.id, file: att.originalName });
    return { removed: true };
  }

  private async audit(user: Actor, factoryId: string, action: string, entityType: string, entityId: string, newValues: Record<string, unknown>) {
    await this.prisma.auditLog.create({ data: { factoryId, userId: user.id, action, module: 'production', entityType, entityId, newValues: newValues as Prisma.InputJsonValue } }).catch(() => undefined);
  }
}
