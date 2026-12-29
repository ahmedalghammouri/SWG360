/**
 * Sample camera clips of the demonstration plant.
 *
 * The sample plant has no cameras behind it, so its alerts and vision
 * inspections carry clips from this library: short drawn camera views
 * (scripts/sample-clips makes them), each marked as a sample in its own
 * picture. They stand where a real plant has the footage its cameras send.
 *
 * Safe to run any number of times: a record that already has a clip keeps it.
 */
import { createHash, randomUUID } from 'crypto';
import { existsSync, promises as fs } from 'fs';
import * as path from 'path';
import type { Attachment, Prisma, PrismaClient } from '@prisma/client';

import { CLIP_ENTITY, SAMPLE_NOTE, sampleFile, type ClipTarget } from '../../mes/clips.rules';
import { guideMediaDir } from './load-guides';

type Db = Prisma.TransactionClient | PrismaClient;

function uploadRoot(): string {
  return path.resolve(process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads'));
}

/** The library clip of a kind of event as bytes; null when the library has none or the file is not there. */
export async function sampleClipBytes(target: ClipTarget, alertType?: string | null, severity?: string | null): Promise<{ file: string; bytes: Buffer } | null> {
  const file = sampleFile(target, alertType, severity);
  const dir = guideMediaDir();
  if (!file || !dir || !existsSync(path.join(dir, file))) return null;
  return { file, bytes: await fs.readFile(path.join(dir, file)) };
}

/** Store the library clip of this record's kind of event as its clip. Null where there is none for it. */
export async function attachSampleClip(db: Db, factoryId: string, target: ClipTarget, record: { id: string; type?: string | null; severity?: string | null }): Promise<Attachment | null> {
  const sample = await sampleClipBytes(target, record.type, record.severity);
  if (!sample) return null;
  const safeFactory = factoryId.replace(/[^\w-]/g, '') || 'shared';
  await fs.mkdir(path.join(uploadRoot(), safeFactory), { recursive: true });
  const storageKey = `${safeFactory}/${randomUUID()}.mp4`;
  await fs.writeFile(path.join(uploadRoot(), storageKey), sample.bytes);
  return db.attachment.create({
    data: {
      factoryId, entityType: CLIP_ENTITY[target], entityId: record.id, category: 'EVIDENCE', kind: 'VIDEO', description: SAMPLE_NOTE,
      storageKey, originalName: sample.file, mimeType: 'video/mp4', size: sample.bytes.length,
      sha256: createHash('sha256').update(sample.bytes).digest('hex'), uploadedByName: 'Sample library',
    },
  });
}

/**
 * Every alert of the sample plant the library can show, and every vision
 * inspection of the device model that found a defect, gets its sample clip
 * when it has none. Returns how many were added.
 */
export async function attachSampleClips(db: Db, factoryId: string): Promise<number> {
  const have = new Set((await db.attachment.findMany({ where: { factoryId, entityType: { in: Object.values(CLIP_ENTITY) }, kind: 'VIDEO' }, select: { entityId: true } })).map((a) => a.entityId));
  let added = 0;
  const alerts = await db.safetyAlert.findMany({ where: { factoryId, camera: { complianceGateOk: true } }, select: { id: true, type: true, severity: true } });
  for (const a of alerts) {
    if (have.has(a.id)) continue;
    if (await attachSampleClip(db, factoryId, 'alert', a)) added++;
  }
  const inspections = await db.visionInspection.findMany({ where: { factoryId, verdict: { not: 'PASS' }, model: { code: 'VM-DEVICE' } }, select: { id: true } });
  for (const i of inspections) {
    if (have.has(i.id)) continue;
    if (await attachSampleClip(db, factoryId, 'inspection', i)) added++;
  }
  return added;
}
