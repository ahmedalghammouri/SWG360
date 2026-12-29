import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { Attachment, Prisma } from '@prisma/client';
import { createHash } from 'crypto';

import { say } from '../../common/say';
import { StorageService } from '../storage/storage.service';
import { attachSampleClip } from '../setup/library/sample-clips';
import { MesCore } from './core.service';
import { type Actor, can, factoryOf } from './common';
import {
  CLIP_ENTITY, CLIP_MAX_BYTES, CLIP_TARGET, FOOTAGE_ENTITY_TYPES, SAMPLE_NOTE, alertOpen, keptUntil, overdue, sampleFile, sniffClip,
  type ClipFacts, type ClipTarget, type FootageEntity, type Retention,
} from './clips.rules';

interface UploadedFile { originalname: string; mimetype: string; size: number; buffer: Buffer }

/** What a clip belongs to, with what its band and its retention need. */
interface ClipRecord {
  id: string;
  /** SA-0002 for an alert, the serial of the unit for an inspection */
  no: string;
  type: string | null;
  severity: string | null;
  at: Date;
  open: boolean;
  camera: { code: string; name: string; complianceGateOk: boolean; area: string | null; areaAr: string | null; policy: Retention | null } | null;
}

/** Logins of the sample plant end with this; a real plant has none. */
const DEMO_DOMAIN = '@swg360.demo';

const CAMERA = { select: { code: true, name: true, complianceGateOk: true, area: { select: { name: true, nameAr: true } }, retentionPolicy: { select: { code: true, retentionDays: true, action: true } } } } as const;
type CameraRow = { code: string; name: string; complianceGateOk: boolean; area: { name: string; nameAr: string | null } | null; retentionPolicy: Retention | null } | null;
const cameraOf = (c: CameraRow): ClipRecord['camera'] => (c ? { code: c.code, name: c.name, complianceGateOk: c.complianceGateOk, area: c.area?.name ?? null, areaAr: c.area?.nameAr ?? null, policy: c.retentionPolicy } : null);

/**
 * The clip a camera kept of an event: stored with the safety alert or the
 * vision inspection, shown to those who may see cameras, taken out only by
 * those who run the cameras and answer for that kind of event, and removed
 * when the retention period of its camera is over. Every opening, export, change and
 * removal is written to the audit trail.
 */
@Injectable()
export class ClipsService {
  private readonly logger = new Logger(ClipsService.name);
  constructor(private readonly core: MesCore, private readonly storage: StorageService) {}
  private get prisma() { return this.core.prisma; }

  /** Seeing footage: the permission that shows cameras and what they found. */
  private mayView(user: Actor) {
    if (!can(user, 'vision:read')) throw new ForbiddenException('Missing permission vision:read');
  }

  /** Storing a clip with its event: whoever may send that kind of event in, the camera side or the people answerable for it. */
  private mayStore(user: Actor, target: ClipTarget) {
    const own = target === 'alert' ? 'safety:write' : 'quality:write';
    if (!can(user, 'vision:write') && !can(user, own)) throw new ForbiddenException(`Missing permission ${own}`);
  }

  /**
   * Taking footage out of the system, or removing it: only someone who both
   * runs the cameras and answers for that kind of event (HSE for a safety
   * alert, quality for an inspection). A supervisor who may close an alert
   * watches its clip; the file does not leave through them.
   */
  private mayTakeOut(user: Actor, target: ClipTarget) {
    const own = target === 'alert' ? 'safety:write' : 'quality:write';
    for (const p of ['vision:write', own]) if (!can(user, p)) throw new ForbiddenException(`Missing permission ${p}`);
  }

  private async records(factoryId: string, target: ClipTarget, ids: string[]): Promise<Map<string, ClipRecord>> {
    const out = new Map<string, ClipRecord>();
    if (!ids.length) return out;
    if (target === 'alert') {
      const rows = await this.prisma.safetyAlert.findMany({ where: { factoryId, id: { in: ids } }, select: { id: true, alertNo: true, type: true, severity: true, status: true, createdAt: true, camera: CAMERA } });
      for (const r of rows) out.set(r.id, { id: r.id, no: r.alertNo, type: r.type, severity: r.severity, at: r.createdAt, open: alertOpen(r.status), camera: cameraOf(r.camera) });
    } else {
      const rows = await this.prisma.visionInspection.findMany({ where: { factoryId, id: { in: ids } }, select: { id: true, createdAt: true, panel: { select: { serialNo: true } }, camera: CAMERA } });
      for (const r of rows) out.set(r.id, { id: r.id, no: r.panel.serialNo, type: null, severity: null, at: r.createdAt, open: false, camera: cameraOf(r.camera) });
    }
    return out;
  }

  private async record(factoryId: string, target: ClipTarget, id: string): Promise<ClipRecord> {
    const r = (await this.records(factoryId, target, [id])).get(id);
    if (!r) throw new NotFoundException(target === 'alert' ? 'Alert not found' : 'Inspection not found');
    return r;
  }

  private row(att: Attachment, rec: ClipRecord | undefined) {
    const sample = att.description === SAMPLE_NOTE;
    const policy = rec?.camera?.policy ?? null;
    const until = rec && !sample ? keptUntil(rec.at, policy) : null;
    return {
      id: att.id,
      target: CLIP_TARGET[att.entityType as FootageEntity],
      entityId: att.entityId,
      no: rec?.no ?? null,
      mimeType: att.mimeType,
      size: att.size,
      sha256: att.sha256,
      sample,
      storedAt: att.createdAt,
      storedBy: att.uploadedByName,
      /** the event the clip shows */
      eventAt: rec?.at ?? null,
      camera: rec?.camera ? { code: rec.camera.code, name: rec.camera.name, area: rec.camera.area, areaAr: rec.camera.areaAr } : null,
      retention: policy && policy.action === 'DELETE' ? { code: policy.code, days: policy.retentionDays } : null,
      /** the day the clip leaves the store; null for a sample and where no period applies. It stays past that day while its alert is open. */
      keptUntil: until,
    };
  }

  private async clip(factoryId: string, clipId: string): Promise<{ att: Attachment; target: ClipTarget; rec: ClipRecord }> {
    const att = await this.prisma.attachment.findFirst({ where: { id: clipId, factoryId, entityType: { in: [...FOOTAGE_ENTITY_TYPES] }, kind: 'VIDEO' } });
    if (!att) throw new NotFoundException('Clip not found');
    const target = CLIP_TARGET[att.entityType as FootageEntity];
    return { att, target, rec: await this.record(factoryId, target, att.entityId) };
  }

  private async audit(userId: string | null, factoryId: string, action: string, entity: FootageEntity, entityId: string, values: Record<string, unknown>) {
    await this.prisma.auditLog.create({ data: { factoryId, userId, action, module: 'safety', entityType: entity, entityId, newValues: values as Prisma.InputJsonValue } }).catch(() => undefined);
  }

  /** Remove the row, and the stored file once no other row points at it. */
  private async drop(att: Attachment) {
    await this.prisma.attachment.delete({ where: { id: att.id } });
    if (!(await this.prisma.attachment.count({ where: { storageKey: att.storageKey } }))) await this.storage.delete(att.storageKey);
  }

  // ─────────────────────────────────────────────────────────── reading

  /** The clips of the plant, for the screens to mark which alert or inspection has one. Empty for someone who may not see cameras. */
  async list(user: Actor) {
    const factoryId = factoryOf(user);
    if (!can(user, 'vision:read')) return [];
    const atts = await this.prisma.attachment.findMany({ where: { factoryId, entityType: { in: [...FOOTAGE_ENTITY_TYPES] }, kind: 'VIDEO' }, orderBy: { createdAt: 'desc' } });
    const ids = (e: FootageEntity) => atts.filter((a) => a.entityType === e).map((a) => a.entityId);
    const [alerts, inspections] = await Promise.all([this.records(factoryId, 'alert', ids('SafetyAlert')), this.records(factoryId, 'inspection', ids('VisionInspection'))]);
    return atts.map((a) => this.row(a, (a.entityType === 'SafetyAlert' ? alerts : inspections).get(a.entityId)));
  }

  /** Open a clip to watch it. The opening is written to the audit trail. */
  async open(user: Actor, clipId: string) {
    this.mayView(user);
    const factoryId = factoryOf(user);
    const { att, rec } = await this.clip(factoryId, clipId);
    const size = await this.storage.size(att.storageKey);
    if (size == null) throw new NotFoundException('The file of this clip is no longer in the store');
    await this.audit(user.id, factoryId, 'CLIP_VIEW', att.entityType as FootageEntity, att.entityId, { clipId: att.id, of: rec.no });
    return { att, size, stream: this.storage.stream(att.storageKey) };
  }

  /**
   * A clip is about to leave the system as a file. Only the people answerable
   * for the event may do it; who and when is written to the audit trail and
   * comes back to be printed on the exported video.
   */
  async exported(user: Actor, clipId: string) {
    const factoryId = factoryOf(user);
    const { att, target, rec } = await this.clip(factoryId, clipId);
    this.mayView(user);
    this.mayTakeOut(user, target);
    const at = new Date();
    await this.audit(user.id, factoryId, 'CLIP_EXPORT', att.entityType as FootageEntity, att.entityId, { clipId: att.id, of: rec.no, sha256: att.sha256 });
    return { by: user.name ?? null, at };
  }

  // ─────────────────────────────────────────────────────────── storing

  /** Store the clip of an alert or an inspection: sent by the vision edge with the event, or attached by hand from the recorder. A new clip takes the place of the old one. */
  async attach(user: Actor, target: ClipTarget, id: string, file: UploadedFile | undefined) {
    this.mayStore(user, target);
    const factoryId = factoryOf(user);
    const rec = await this.record(factoryId, target, id);
    await this.mayReplace(user, factoryId, target, id);
    if (!file?.buffer?.length) throw new BadRequestException('No video received');
    if (file.size > CLIP_MAX_BYTES) throw new BadRequestException('The clip is larger than 60 MB');
    const type = sniffClip(file.buffer);
    if (!type) throw new BadRequestException('Only an MP4 or WebM video can be attached as a clip');
    if (rec.camera && !rec.camera.complianceGateOk) throw new ConflictException(say`${rec.camera.code} has not passed the privacy gate; its footage is not stored`);
    const storageKey = await this.storage.save(factoryId, `clip.${type.ext}`, file.buffer);
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const att = await this.replace(factoryId, target, id, {
      storageKey, originalName: (file.originalname || `clip.${type.ext}`).slice(0, 200), mimeType: type.mime, size: file.size, sha256, uploadedById: user.id, uploadedByName: user.name ?? null,
    });
    await this.audit(user.id, factoryId, 'CLIP_ATTACH', CLIP_ENTITY[target], id, { clipId: att.id, of: rec.no, sha256, size: file.size });
    return this.row(att, rec);
  }

  /** A new clip takes the place of the one already there, which is a removal: it needs the right to remove. */
  private async mayReplace(user: Actor, factoryId: string, target: ClipTarget, id: string) {
    if (await this.prisma.attachment.count({ where: { factoryId, entityType: CLIP_ENTITY[target], entityId: id, kind: 'VIDEO' } })) this.mayTakeOut(user, target);
  }

  /** One clip a record: the new row is written, then the old ones leave. */
  private async replace(factoryId: string, target: ClipTarget, id: string, data: Pick<Attachment, 'storageKey' | 'originalName' | 'mimeType' | 'size' | 'sha256' | 'uploadedById' | 'uploadedByName'>) {
    const old = await this.prisma.attachment.findMany({ where: { factoryId, entityType: CLIP_ENTITY[target], entityId: id, kind: 'VIDEO' } });
    const att = await this.prisma.attachment.create({ data: { factoryId, entityType: CLIP_ENTITY[target], entityId: id, category: 'EVIDENCE', kind: 'VIDEO', ...data } });
    for (const o of old) await this.drop(o);
    return att;
  }

  /** The sample plant has no cameras: give this alert or inspection the library clip that shows its kind of event. */
  async attachSample(user: Actor, target: ClipTarget, id: string) {
    this.mayStore(user, target);
    const factoryId = factoryOf(user);
    const login = await this.prisma.user.findUnique({ where: { id: user.id }, select: { email: true } });
    if (!login?.email?.endsWith(DEMO_DOMAIN)) throw new ForbiddenException('Sample clips belong to the demonstration plant');
    const rec = await this.record(factoryId, target, id);
    if (!sampleFile(target, rec.type, rec.severity)) throw new NotFoundException('The sample library has no clip for this kind of event');
    await this.mayReplace(user, factoryId, target, id);
    const old = await this.prisma.attachment.findMany({ where: { factoryId, entityType: CLIP_ENTITY[target], entityId: id, kind: 'VIDEO' } });
    const att = await attachSampleClip(this.prisma, factoryId, target, { id, type: rec.type, severity: rec.severity });
    if (!att) throw new NotFoundException('The sample library is not installed on this server');
    for (const o of old) await this.drop(o);
    await this.audit(user.id, factoryId, 'CLIP_ATTACH', CLIP_ENTITY[target], id, { clipId: att.id, of: rec.no, sample: true, sha256: att.sha256, size: att.size });
    return this.row(att, rec);
  }

  /** Remove a clip before its time, for example one attached to the wrong alert. */
  async remove(user: Actor, clipId: string) {
    const factoryId = factoryOf(user);
    const { att, target, rec } = await this.clip(factoryId, clipId);
    this.mayTakeOut(user, target);
    await this.drop(att);
    await this.audit(user.id, factoryId, 'CLIP_DELETE', att.entityType as FootageEntity, att.entityId, { clipId: att.id, of: rec.no, sha256: att.sha256 });
    return { removed: true };
  }

  // ─────────────────────────────────────────────────────────── retention

  /**
   * Footage is kept for the retention period of its camera and no longer.
   * Every night the clips whose period is over leave the store, with a line
   * in the audit trail. A sample, and the clip of an alert that is still
   * open, stay.
   */
  @Cron('0 40 3 * * *')
  async purge(now = new Date()): Promise<number> {
    const atts = await this.prisma.attachment.findMany({ where: { entityType: { in: [...FOOTAGE_ENTITY_TYPES] }, kind: 'VIDEO' } });
    if (!atts.length) return 0;
    const facts: ClipFacts[] = [];
    const recs = new Map<string, ClipRecord>();
    for (const factoryId of new Set(atts.map((a) => a.factoryId))) {
      for (const target of ['alert', 'inspection'] as ClipTarget[]) {
        const ids = atts.filter((a) => a.factoryId === factoryId && a.entityType === CLIP_ENTITY[target]).map((a) => a.entityId);
        for (const [id, r] of await this.records(factoryId, target, ids)) recs.set(id, r);
      }
    }
    for (const a of atts) {
      const r = recs.get(a.entityId);
      // a clip whose record is gone has nothing left to tell how long it is kept: leave it for a person
      if (!r) continue;
      facts.push({ id: a.id, sample: a.description === SAMPLE_NOTE, eventAt: r.at, open: r.open, policy: r.camera?.policy ?? null });
    }
    const due = new Set(overdue(facts, now));
    let removed = 0;
    for (const a of atts) {
      if (!due.has(a.id)) continue;
      try {
        await this.drop(a);
        const r = recs.get(a.entityId)!;
        await this.audit(null, a.factoryId, 'CLIP_RETENTION_DELETE', a.entityType as FootageEntity, a.entityId, { clipId: a.id, of: r.no, policy: r.camera?.policy?.code ?? null, sha256: a.sha256 });
        removed++;
      } catch (e) {
        this.logger.warn(`Clip ${a.id} could not be removed at the end of its retention: ${(e as Error).message}`);
      }
    }
    if (removed) this.logger.log(`${removed} clip(s) removed at the end of their retention period`);
    return removed;
  }
}
