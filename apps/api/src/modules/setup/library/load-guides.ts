/**
 * Loads the step guides of mv-guides.ts onto the MV routing of one plant: the
 * guide of each step, its pictures and drawings (copied into the upload store,
 * one stored file per plant and picture), and the evidence the step asks for.
 *
 * Safe to run any number of times: a step that already has a guide is left as
 * it is, so what a plant has edited is never overwritten.
 */
import { createHash, randomUUID } from 'crypto';
import { existsSync, promises as fs } from 'fs';
import * as path from 'path';
import type { Prisma } from '@prisma/client';

import { MV_GUIDES, type MvGuide } from './mv-guides';

type Db = Prisma.TransactionClient;

const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.mp4': 'video/mp4', '.pdf': 'application/pdf' };

/** Where the guide pictures are kept: next to this file when run from the sources, under src/ when run compiled. */
export function guideMediaDir(): string | null {
  const candidates = [path.join(__dirname, 'guide-media'), path.join(process.cwd(), 'src/modules/setup/library/guide-media'), path.join(process.cwd(), 'apps/api/src/modules/setup/library/guide-media')];
  return candidates.find((d) => existsSync(d)) ?? null;
}

function uploadRoot(): string {
  return path.resolve(process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads'));
}

type Stored = { storageKey: string; size: number; sha256: string; mimeType: string };

/** Copies library pictures into the upload store of a plant, once per picture, and says which were not found. */
function storeFor(factoryId: string, missing: string[]) {
  const dir = guideMediaDir();
  const stored = new Map<string, Stored>();
  return async (file: string): Promise<Stored | null> => {
    if (stored.has(file)) return stored.get(file)!;
    if (!dir || !existsSync(path.join(dir, file))) { missing.push(file); return null; }
    const buf = await fs.readFile(path.join(dir, file));
    const safeFactory = factoryId.replace(/[^\w-]/g, '') || 'shared';
    await fs.mkdir(path.join(uploadRoot(), safeFactory), { recursive: true });
    const ext = path.extname(file).toLowerCase();
    const storageKey = `${safeFactory}/${randomUUID()}${ext}`;
    await fs.writeFile(path.join(uploadRoot(), storageKey), buf);
    const row = { storageKey, size: buf.length, sha256: createHash('sha256').update(buf).digest('hex'), mimeType: MIME[ext] ?? 'application/octet-stream' };
    stored.set(file, row);
    return row;
  };
}

/** Drawing sheets given to the unit documents of the MV units that have no file yet, so the step can open them. */
const UNIT_DRAWINGS: Array<{ match: (d: { type: string; docNo: string }) => boolean; file: string }> = [
  { match: (d) => d.type === 'GA', file: 'dwg-ga.png' },
  { match: (d) => d.type === 'WIRE_LIST', file: 'dwg-wire.png' },
  { match: (d) => d.type === 'OTHER' && d.docNo.endsWith('-BB'), file: 'dwg-busbar.png' },
];

export async function attachUnitDrawings(db: Db, factoryId: string, who: { id: string | null; name?: string | null } = { id: null }): Promise<number> {
  const revs = await db.documentRevision.findMany({
    where: { status: 'AFC', attachmentId: null, document: { factoryId, salesOrderLine: { family: { code: 'MV-SWG' } } } },
    include: { document: { select: { type: true, docNo: true } } },
  });
  const missing: string[] = [];
  const store = storeFor(factoryId, missing);
  let n = 0;
  for (const r of revs) {
    const file = UNIT_DRAWINGS.find((u) => u.match(r.document))?.file;
    if (!file) continue;
    const s = await store(file);
    if (!s) continue;
    const a = await db.attachment.create({
      data: { factoryId, entityType: 'DocumentRevision', entityId: r.id, category: 'INSTRUCTION', kind: 'DRAWING', storageKey: s.storageKey, originalName: `${r.document.docNo}-rev${r.revision}${path.extname(file)}`, mimeType: s.mimeType, size: s.size, sha256: s.sha256, uploadedById: who.id, uploadedByName: who.name ?? 'Process library' },
    });
    await db.documentRevision.update({ where: { id: r.id }, data: { attachmentId: a.id } });
    n++;
  }
  return n;
}

/**
 * Demo plant only: the steps the seed recorded as done before the guides existed get the photo their guide asks
 * for, dated just before the step was completed and taken by the person who did it, so the review screens show
 * the expected picture beside the photo on every finished unit.
 */
export async function backfillDemoEvidence(db: Db, factoryId: string): Promise<number> {
  const rules = await db.stepEvidenceRule.findMany({ where: { isMandatory: true, guide: { factoryId } }, include: { guide: { select: { routingOperationId: true, routingOperation: { select: { clientStep: true } } } } } });
  let n = 0;
  for (const r of rules) {
    const ops = await db.panelOperation.findMany({ where: { factoryId, routingOperationId: r.guide.routingOperationId, status: 'COMPLETED' }, select: { id: true, completedAt: true, performedById: true, performedBy: { select: { name: true } } } });
    if (!ops.length) continue;
    const have = new Set((await db.attachment.findMany({ where: { entityType: 'PanelOperation', entityId: { in: ops.map((o) => o.id) }, evidenceRuleId: r.id }, select: { entityId: true } })).map((a) => a.entityId));
    const step = r.guide.routingOperation.clientStep;
    const photo = await samplePhoto(step);
    if (!photo) continue;
    const missing: string[] = [];
    const s = await storeFor(factoryId, missing)(`evidence/${sampleFileOf(step)}`);
    if (!s) continue;
    for (const o of ops.filter((x) => !have.has(x.id))) {
      await db.attachment.create({
        data: {
          factoryId, entityType: 'PanelOperation', entityId: o.id, category: 'EVIDENCE', kind: r.code, title: r.label, titleAr: r.labelAr, evidenceRuleId: r.id,
          storageKey: s.storageKey, originalName: photo.name, mimeType: s.mimeType, size: s.size, sha256: s.sha256, uploadedById: o.performedById, uploadedByName: o.performedBy?.name ?? null,
          createdAt: o.completedAt ? new Date(+o.completedAt - 4 * 60000) : new Date(),
        },
      });
      n++;
    }
  }
  return n;
}

/** A sample photo of the work as built, for the demo plant and the tests: the plant images of the client, framed on the step. */
const SAMPLE: Record<string, string> = {
  'PCA-03': 'ev-power-cell.jpg', 'LVC-03': 'ev-lv-box.jpg', 'AFL-05': 'ev-front.jpg', 'PX-01': 'ev-busbar.jpg', 'PX-02': 'ev-ct.jpg', 'PX-11': 'ev-torque.jpg',
  'EA-04': 'ev-devices.jpg', 'WC-03': 'ev-interconnect.jpg', 'DA-03': 'ev-door.jpg', 'PX-04': 'ev-harness.jpg', 'PX-19': 'ev-ct-wiring.jpg', 'PX-21': 'ev-nameplate.jpg',
};
const sampleFileOf = (step: string | null) => SAMPLE[step ?? ''] ?? 'ev-front.jpg';
export async function samplePhoto(step: string | null): Promise<{ name: string; buffer: Buffer } | null> {
  const dir = guideMediaDir();
  const name = sampleFileOf(step);
  const file = dir ? path.join(dir, 'evidence', name) : '';
  if (!file || !existsSync(file)) return null;
  return { name: `${step ?? 'step'}-${name}`, buffer: await fs.readFile(file) };
}

export interface GuideLoadResult { guides: number; media: number; rules: number; missingFiles: string[] }

/**
 * Give each step of the routing that has a guide in the library and none yet in the plant its guide.
 * `who` is recorded as the approver: the library content is the plant's starting point, reviewed like any routing.
 */
export async function loadMvGuides(db: Db, factoryId: string, routingId: string, who: { id: string | null; name?: string | null } = { id: null }): Promise<GuideLoadResult> {
  const out: GuideLoadResult = { guides: 0, media: 0, rules: 0, missingFiles: [] };
  const ops = await db.routingOperation.findMany({ where: { routingId }, include: { stepGuide: { select: { id: true } } } });
  const store = storeFor(factoryId, out.missingFiles);

  for (const op of ops) {
    if (op.stepGuide || !op.clientStep) continue;
    const g = MV_GUIDES.find((x) => x.step === op.clientStep);
    if (!g) continue;
    await createGuide(db, factoryId, op.id, g, who, store, out);
  }
  return out;
}

async function createGuide(
  db: Db, factoryId: string, routingOperationId: string, g: MvGuide, who: { id: string | null; name?: string | null },
  store: (file: string) => Promise<{ storageKey: string; size: number; sha256: string; mimeType: string } | null>, out: GuideLoadResult,
) {
  const guide = await db.stepGuide.create({
    data: {
      factoryId, routingOperationId, revision: 'A', summary: g.summary, summaryAr: g.summaryAr, docTypes: g.docTypes,
      source: `Client task list ${g.covers.join(', ')}; process flow and plant images of the client`,
      approvedById: who.id, approvedAt: who.id ? new Date() : null, updatedById: who.id,
    },
  });
  // The pictures of the guide, then any picture a line, an input, an output or a rule names that is not among them.
  const files: Array<[string, string, string, string]> = g.media.map(([f, kind, title, titleAr]) => [f, kind, title, titleAr]);
  const named = [
    ...g.lines.map((l) => l[3]), ...g.inputs.map((i) => i[4]), ...g.outputs.map((i) => i[4]), ...g.evidence.map((e) => e[5]),
  ].filter((x): x is string => !!x);
  const nameOf = (f: string): [string, string] => {
    const item = [...g.inputs, ...g.outputs].find((i) => i[4] === f);
    return item ? [item[0], item[1]] : ['', ''];
  };
  for (const f of named) if (!files.some((x) => x[0] === f)) files.push([f, f.startsWith('dwg-') ? 'DRAWING' : 'COMPONENT', ...nameOf(f)]);
  const idOf = new Map<string, string>();
  for (const [i, [file, kind, title, titleAr]] of files.entries()) {
    const s = await store(file);
    if (!s) continue;
    const a = await db.attachment.create({
      data: {
        factoryId, entityType: 'StepGuide', entityId: guide.id, category: 'INSTRUCTION', kind, title: title || null, titleAr: titleAr || null, sortOrder: i,
        storageKey: s.storageKey, originalName: file, mimeType: s.mimeType, size: s.size, sha256: s.sha256, uploadedById: who.id, uploadedByName: who.name ?? 'Process library',
      },
    });
    idOf.set(file, a.id);
    out.media++;
  }
  const media = (f?: string) => (f && idOf.get(f)) || undefined;
  await db.stepGuide.update({
    where: { id: guide.id },
    data: {
      instructions: g.lines.map(([kind, text, textAr, f]) => ({ kind, text, textAr, mediaId: media(f) })),
      inputs: g.inputs.map(([name, nameAr, from, fromAr, f, itemNo]) => ({ name, nameAr, from, fromAr, itemNo, mediaId: media(f) })),
      outputs: g.outputs.map(([name, nameAr, to, toAr, f]) => ({ name, nameAr, to, toAr, mediaId: media(f) })),
      keyPoints: g.keys.map(([kind, text, textAr]) => ({ kind, text, textAr })),
    },
  });
  for (const [i, [code, label, labelAr, hint, hintAr, ref, minCount]] of g.evidence.entries()) {
    await db.stepEvidenceRule.create({ data: { guideId: guide.id, code, label, labelAr, hint, hintAr, kind: 'PHOTO', minCount, isMandatory: true, referenceId: media(ref ?? undefined) ?? null, sortOrder: i } });
    out.rules++;
  }
  out.guides++;
}
