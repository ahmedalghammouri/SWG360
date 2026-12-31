/**
 * Sample camera clips of the demonstration plant.
 *
 * The sample plant has no cameras behind it, so its alerts and vision
 * inspections carry clips from this library: short scenes made with an AI
 * video generator, with the frames a vision edge draws (scripts/sample-clips
 * makes them), each marked as a generated sample in its own picture. They
 * stand where a real plant has the footage its cameras send.
 *
 * Safe to run any number of times: a record that already has a clip keeps it,
 * and a stored sample follows the library when a release changes its clip.
 */
import { createHash, randomUUID } from 'crypto';
import { existsSync, promises as fs } from 'fs';
import * as path from 'path';
import type { Attachment, Prisma, PrismaClient } from '@prisma/client';

import { CLIP_ENTITY, SAMPLE_FILES, SAMPLE_NOTE, sampleFile, type ClipTarget } from '../../mes/clips.rules';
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
 * A release can change a clip of the library. The samples a plant already
 * stores are copies of the earlier file, so each one whose bytes differ from
 * the library's file of the same name is written again: the file in the store,
 * its size and its checksum. Only rows this library stored are touched (marked
 * as samples, named after a library file); a clip a camera or a person stored
 * is never one of them. Returns how many were renewed.
 */
export async function refreshSampleClips(db: Db, factoryId: string): Promise<number> {
  const dir = guideMediaDir();
  if (!dir) return 0;
  const stored = await db.attachment.findMany({
    where: { factoryId, entityType: { in: Object.values(CLIP_ENTITY) }, kind: 'VIDEO', description: SAMPLE_NOTE, originalName: { in: [...SAMPLE_FILES] } },
    select: { id: true, storageKey: true, originalName: true, sha256: true },
  });
  const library = new Map<string, { bytes: Buffer; sha256: string } | null>();
  let renewed = 0;
  for (const att of stored) {
    if (!library.has(att.originalName)) {
      const file = path.join(dir, att.originalName);
      const bytes = existsSync(file) ? await fs.readFile(file) : null;
      library.set(att.originalName, bytes ? { bytes, sha256: createHash('sha256').update(bytes).digest('hex') } : null);
    }
    const now = library.get(att.originalName);
    if (!now || now.sha256 === att.sha256) continue;
    // the store keeps a file under the key the row names; a key that points outside the store is not followed
    const target = path.resolve(uploadRoot(), att.storageKey);
    if (!target.startsWith(uploadRoot() + path.sep)) continue;
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, now.bytes);
    await db.attachment.update({ where: { id: att.id }, data: { size: now.bytes.length, sha256: now.sha256 } });
    renewed++;
  }
  return renewed;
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
