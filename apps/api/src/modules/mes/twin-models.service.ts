import { BadRequestException, ConflictException, HttpException, Injectable, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { ReadStream } from 'fs';

import { PrismaService } from '../../database/prisma.service';
import { StorageService } from '../storage/storage.service';
import { type Actor, can, factoryOf, requirePermission } from './common';
import { MesCore } from './core.service';

/**
 * Real 3D models in the digital twin.
 *
 * The twin draws the plant from its records. Where a real model exists it is
 * shown in place of what the system draws: the building, a machine from its
 * supplier, any other object, each as a GLB file; and a scan of the site as
 * Gaussian splats, laid over the plan. A model is one TwinObject of the
 * scene with its file as an Attachment and its placement in metres on the
 * plant layout, so it follows the same drawing as everything else.
 *
 * Files are large (a scan is hundreds of megabytes), so they arrive in parts
 * and are read back with ranged requests.
 */

export type ModelKind = 'building' | 'equipment' | 'object' | 'scan';
export type ModelFormat = 'glb' | 'ply' | 'spz' | 'splat' | 'ksplat' | 'sog';
const KINDS: ModelKind[] = ['building', 'equipment', 'object', 'scan'];
const SPLATS: ModelFormat[] = ['ply', 'spz', 'splat', 'ksplat', 'sog'];

export interface TwinModel {
  id: string; name: string; kind: ModelKind; format: ModelFormat;
  /** code of the machine the model stands for (equipment), and of the area it is in */
  machine: string | null; area: string | null;
  file: string; size: number;
  /** changes when the file changes: the key the browser keeps the download under */
  rev: string;
  /**
   * Placement in metres and degrees: x to the east and z to the south from the
   * north-west corner of the plan, y up. For equipment that stands for a
   * machine these are measured from the machine's own place on the layout.
   */
  x: number; y: number; z: number; rx: number; ry: number; rz: number;
  /** size factor: 1 for a file in metres, 0.001 for millimetres */
  scale: number;
  visible: boolean;
  /** shown in place of what the system draws there: the shell for a building, the drawn machine for equipment */
  replace: boolean;
  /** how solid a scan is drawn, 0.1 to 1 */
  opacity: number;
  /**
   * Seen from above, a building or an indoor scan is cut open at this height in
   * metres above the floor, so its roof does not hide the plant; null shows it whole.
   */
  cut: number | null;
  note: string | null;
  uploadedAt: string; uploadedBy: string | null;
}

interface Stored { type: 'model'; kind: ModelKind; format: ModelFormat; attachmentId: string; x: number; y: number; z: number; rx: number; ry: number; rz: number; scale: number; visible: boolean; replace: boolean; opacity: number; cut?: number | null; note: string | null }
interface Upload { id: string; factoryId: string; userId: string; name: string; size: number; received: number; format: ModelFormat; touchedAt: number }

/** Free room the server keeps on its disk when it takes a model: the database lives on the same disk. */
const RESERVE = 512 * 1024 * 1024;
/** Uploads one user may have open at a time, and how long an upload may stand still before it is dropped. */
const OPEN_UPLOADS = 3;
const STALE = 12 * 3_600_000;
/** Where a building or an indoor scan is cut open when seen from above, until someone sets another height. */
const DEFAULT_CUT = 3.5;

/** The largest part of an upload the server takes, and the size the screen is told to send. */
export const MAX_PART = 16 * 1024 * 1024;
const PART = 8 * 1024 * 1024;
const maxBytes = () => Math.max(1, Number(process.env.TWIN_MODEL_MAX_MB) || 400) * 1024 * 1024;
const num = (v: unknown, fallback: number, min = -1e6, max = 1e6) => { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback; };
const round = (n: number, digits = 4) => { const k = 10 ** digits; return Math.round(n * k) / k; };

function formatOf(name: string): ModelFormat {
  const ext = (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? '').toLowerCase();
  if (ext === 'glb' || ext === 'ply' || ext === 'spz' || ext === 'splat' || ext === 'ksplat' || ext === 'sog') return ext;
  if (ext === 'gltf') throw new BadRequestException('Save the model as one binary file (.glb): a .gltf keeps its geometry and textures in separate files');
  if (['fbx', 'obj', 'stl', 'step', 'stp', 'iges', 'igs', 'dae', '3ds', 'skp', 'rvt', 'ifc', 'dwg'].includes(ext)) {
    throw new BadRequestException(`A .${ext} file cannot be shown as it is. Convert it to glTF binary (.glb), which every CAD and 3D program can export or be converted to.`);
  }
  throw new BadRequestException('Models are GLB files; site scans are Gaussian splat files (.ply, .spz, .splat, .ksplat or .sog)');
}

/** The file must be what its name says: a model that cannot be read would only fail later on every screen. */
function check(format: ModelFormat, head: Buffer, size: number): void {
  const starts = (...bytes: number[]) => bytes.every((b, i) => head[i] === b);
  if (format === 'glb') {
    if (head.length < 12 || head.toString('latin1', 0, 4) !== 'glTF') throw new BadRequestException('This is not a GLB file (it does not start with "glTF")');
    if (head.readUInt32LE(4) !== 2) throw new BadRequestException(`glTF version ${head.readUInt32LE(4)} is not supported; export the model as glTF 2.0`);
    if (head.readUInt32LE(8) !== size) throw new BadRequestException('The GLB file is incomplete: its header gives another length than the file has');
    return;
  }
  if (format === 'ply') {
    const text = head.toString('latin1');
    if (!/^ply\r?\n/.test(text)) throw new BadRequestException('This is not a PLY file');
    const header = text.slice(0, text.indexOf('end_header') + 10);
    const splat = /property\s+\w+\s+scale_0/.test(header) && /property\s+\w+\s+rot_0/.test(header) && /property\s+\w+\s+opacity/.test(header);
    const packed = /element\s+chunk\s+\d+/.test(header) && /packed_position/.test(header);
    if (!splat && !packed) throw new BadRequestException('This PLY is a point cloud or a mesh, not a Gaussian splat (its points have no scale, rotation and opacity). Export the scan as Gaussian splats from the capture program.');
    return;
  }
  if (format === 'spz') { if (!starts(0x1f, 0x8b) && head.toString('latin1', 0, 4) !== 'NGSP') throw new BadRequestException('This is not an SPZ file'); return; }
  if (format === 'sog') { if (!starts(0x50, 0x4b, 0x03, 0x04)) throw new BadRequestException('This is not a SOG file (a zip archive is expected)'); return; }
  if (format === 'splat') { if (size % 32 !== 0) throw new BadRequestException('This is not a .splat file: its length is not a whole number of splats'); return; }
  if (size < 4096) throw new BadRequestException('This is not a .ksplat file: it is shorter than its own header');
}

@Injectable()
export class TwinModelsService {
  /** Uploads under way, by id. They live in memory: an upload cut by a restart of the API is started again by the screen. */
  private uploads = new Map<string, Upload>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly core: MesCore,
  ) {}

  private async sceneId(factoryId: string): Promise<string> {
    const found = await this.prisma.twinScene.findFirst({ where: { factoryId, isActive: true }, orderBy: { createdAt: 'asc' }, select: { id: true } });
    if (found) return found.id;
    return (await this.prisma.twinScene.create({ data: { factoryId, name: 'Plant twin', level: 'T1', isActive: true }, select: { id: true } })).id;
  }

  /** Every model of the factory's scene, in the order they were added. */
  async forFactory(factoryId: string): Promise<TwinModel[]> {
    const objects = await this.prisma.twinObject.findMany({
      where: { scene: { factoryId, isActive: true }, panelId: null, transform: { path: ['type'], equals: 'model' } },
      include: { machine: { select: { code: true } }, area: { select: { code: true } } },
      orderBy: { createdAt: 'asc' },
    });
    if (!objects.length) return [];
    const files = await this.prisma.attachment.findMany({ where: { factoryId, entityType: 'TwinObject', entityId: { in: objects.map((o) => o.id) } } });
    const fileOf = new Map(files.map((f) => [f.entityId, f]));
    const out: TwinModel[] = [];
    for (const o of objects) {
      const t = o.transform as unknown as Stored;
      const f = fileOf.get(o.id);
      if (!f) continue;
      out.push({
        id: o.id, name: o.name, kind: t.kind, format: t.format, machine: o.machine?.code ?? null, area: o.area?.code ?? null,
        file: f.originalName, size: f.size, rev: (f.sha256 ?? f.id).slice(0, 16),
        x: t.x, y: t.y, z: t.z, rx: t.rx, ry: t.ry, rz: t.rz, scale: t.scale, visible: t.visible, replace: t.replace, opacity: t.opacity, cut: t.cut ?? null, note: t.note ?? null,
        uploadedAt: f.createdAt.toISOString(), uploadedBy: f.uploadedByName,
      });
    }
    return out;
  }

  async list(user: Actor) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const models = await this.forFactory(factoryId);
    return { models, maxBytes: maxBytes(), partBytes: PART, usedBytes: models.reduce((n, m) => n + m.size, 0), freeBytes: await this.storage.freeBytes(), canEdit: can(user, 'plant:write') };
  }

  // ── upload, in parts

  async begin(user: Actor, body: { name?: string; size?: number }) {
    requirePermission(user, 'plant:write');
    const factoryId = factoryOf(user);
    const name = String(body?.name ?? '').trim().slice(0, 200);
    const size = Number(body?.size);
    if (!name) throw new BadRequestException('name is required');
    const format = formatOf(name);
    if (!Number.isInteger(size) || size <= 0) throw new BadRequestException('size must be the length of the file in bytes');
    if (size > maxBytes()) throw new PayloadTooLargeException(`The file is ${Math.ceil(size / 1048576)} MB; the largest model this plant accepts is ${Math.round(maxBytes() / 1048576)} MB. Reduce the model (fewer triangles, compressed textures, or a compressed splat format such as .spz) or raise TWIN_MODEL_MAX_MB.`);
    // uploads that stood still are dropped, and a user keeps only a few open: what they hold is room on the disk
    const mine: Upload[] = [];
    for (const u of [...this.uploads.values()]) {
      if (Date.now() - u.touchedAt > STALE) await this.discard(u.id);
      else if (u.userId === user.id) mine.push(u);
    }
    mine.sort((a, b) => a.touchedAt - b.touchedAt);
    while (mine.length >= OPEN_UPLOADS) await this.discard(mine.shift()!.id);
    const free = await this.storage.freeBytes();
    if (free != null && free < size + RESERVE) {
      throw new HttpException(`The server has ${Math.max(0, Math.floor(free / 1048576))} MB free; this file needs ${Math.ceil((size + RESERVE) / 1048576)} MB with the room the server keeps for the database. Remove models that are no longer needed, or give the server more disk.`, 507);
    }
    const id = await this.storage.partStart();
    this.uploads.set(id, { id, factoryId, userId: user.id, name, size, received: 0, format, touchedAt: Date.now() });
    return { id, partBytes: PART, format };
  }

  private async discard(id: string) {
    this.uploads.delete(id);
    await this.storage.partDiscard(id);
  }

  private upload(user: Actor, id: string): Upload {
    const u = this.uploads.get(id);
    if (!u || u.factoryId !== factoryOf(user) || u.userId !== user.id) throw new NotFoundException('This upload is no longer open. Start the upload again.');
    return u;
  }

  async part(user: Actor, id: string, offset: number, buffer: Buffer | undefined) {
    requirePermission(user, 'plant:write');
    const u = this.upload(user, id);
    if (!buffer?.length) throw new BadRequestException('The part is empty');
    if (!Number.isInteger(offset) || offset < 0) throw new BadRequestException('offset must be the byte the part starts at');
    // a part the screen sent again after a lost answer is already there: tell it where to go on
    if (offset + buffer.length <= u.received) return { received: u.received, size: u.size };
    if (offset !== u.received) throw new ConflictException(`Expected the part that starts at byte ${u.received}`);
    if (u.received + buffer.length > u.size) throw new BadRequestException('More bytes were sent than the file was said to have');
    // the first part carries the header: a file that is not what its name says stops here, not after the whole upload
    if (offset === 0) {
      try { check(u.format, buffer.subarray(0, 65536), u.size); } catch (e) { await this.discard(id); throw e; }
    }
    try { u.received = await this.storage.partAppend(id, offset, buffer); } catch (e) { throw new ConflictException((e as Error).message); }
    u.touchedAt = Date.now();
    return { received: u.received, size: u.size };
  }

  async abort(user: Actor, id: string) {
    requirePermission(user, 'plant:write');
    const u = this.uploads.get(id);
    if (u && u.factoryId === factoryOf(user)) await this.discard(id);
    return { ok: true };
  }

  /**
   * The last part is in: the file is checked, kept, and added to the scene as a
   * new model. With `replaces` (or for equipment whose machine already has a
   * model) the file takes the place of that model's file and the placement stays.
   */
  async complete(user: Actor, id: string, body: { name?: string; kind?: string; machine?: string; area?: string; replace?: boolean; scale?: number; note?: string; replaces?: string }) {
    requirePermission(user, 'plant:write');
    const u = this.upload(user, id);
    if (u.received !== u.size) throw new ConflictException(`The file is not complete: ${u.received} of ${u.size} bytes arrived`);
    const factoryId = u.factoryId;
    const splat = SPLATS.includes(u.format);
    const sceneId = await this.sceneId(factoryId);
    let old = body?.replaces ? await this.one(factoryId, String(body.replaces)) : null;
    const was = old ? (old.transform as unknown as Stored) : null;
    const kind = (body?.kind ?? was?.kind ?? (splat ? 'scan' : 'object')) as ModelKind;
    // what was asked is checked before anything is kept, so a refusal here leaves the upload open for another try
    if (!KINDS.includes(kind)) throw new BadRequestException(`kind must be one of ${KINDS.join(', ')}`);
    if (kind === 'scan' && !splat) throw new BadRequestException('A site scan is a Gaussian splat file; add a GLB as the building, as equipment or as an object');
    if (kind !== 'scan' && splat) throw new BadRequestException('The building, equipment and objects are GLB files; a splat file is added as a site scan');
    if (was && (was.kind === 'scan') !== splat) throw new BadRequestException('A site scan is replaced by a splat file, and a model by a GLB file');
    const [machine, area] = await Promise.all([
      body?.machine ? this.prisma.machine.findFirst({ where: { factoryId, code: String(body.machine), isActive: true }, select: { id: true, code: true, areaId: true } }) : null,
      body?.area ? this.prisma.area.findFirst({ where: { factoryId, code: String(body.area), isActive: true }, select: { id: true } }) : null,
    ]);
    if (body?.machine && !machine) throw new BadRequestException(`No machine ${body.machine}`);
    if (body?.machine && kind !== 'equipment') throw new BadRequestException('Only equipment stands for a machine');
    // a machine has one model: a new file for it takes the place of the one it has
    if (!old && kind === 'equipment' && machine) {
      old = await this.prisma.twinObject.findFirst({ where: { sceneId, machineId: machine.id, panelId: null, transform: { path: ['type'], equals: 'model' } }, orderBy: { createdAt: 'asc' } });
    }
    try { check(u.format, await this.storage.partHead(id, 65536), u.size); } catch (e) { await this.discard(id); throw e; }
    const kept = await this.storage.partCommit(id, factoryId, u.name);
    this.uploads.delete(id);
    const given = String(body?.name ?? '').trim().slice(0, 120);
    const prev = old ? (old.transform as unknown as Stored) : null;
    const stored: Stored = prev
      ? { ...prev, kind, format: u.format, attachmentId: '', ...(body?.scale !== undefined ? { scale: num(body.scale, prev.scale, 1e-6, 1e6) } : {}), ...(body?.replace !== undefined ? { replace: !!body.replace } : {}) }
      : {
        type: 'model', kind, format: u.format, attachmentId: '',
        // a captured scan is usually stored with its Y axis pointing down; a GLB has Y up by its standard
        x: 0, y: 0, z: 0, rx: kind === 'scan' ? 180 : 0, ry: 0, rz: 0, scale: num(body?.scale, 1, 1e-6, 1e6), visible: true,
        replace: body?.replace ?? (kind === 'equipment' || kind === 'building'), opacity: 1, cut: kind === 'building' || kind === 'scan' ? DEFAULT_CUT : null,
        note: body?.note ? String(body.note).slice(0, 500) : null,
      };
    const name = given || (old ? old.name : u.name.replace(/\.[a-z0-9]+$/i, ''));
    const before = old ? await this.prisma.attachment.findMany({ where: { factoryId, entityType: 'TwinObject', entityId: old.id } }) : [];
    const objectId = await this.prisma.$transaction(async (tx) => {
      const o = old
        ? await tx.twinObject.update({ where: { id: old.id }, data: { name, ...(kind === 'equipment' && machine ? { machineId: machine.id, areaId: machine.areaId } : {}) } })
        : await tx.twinObject.create({ data: { sceneId, name, machineId: kind === 'equipment' ? machine?.id ?? null : null, areaId: area?.id ?? (kind === 'equipment' ? machine?.areaId ?? null : null), transform: stored as unknown as Prisma.InputJsonValue } });
      if (before.length) await tx.attachment.deleteMany({ where: { id: { in: before.map((f) => f.id) } } });
      const f = await tx.attachment.create({
        data: {
          factoryId, entityType: 'TwinObject', entityId: o.id, category: 'MODEL', storageKey: kept.storageKey, originalName: u.name,
          mimeType: u.format === 'glb' ? 'model/gltf-binary' : 'application/octet-stream', size: kept.size, sha256: kept.sha256, uploadedById: user.id, uploadedByName: user.name ?? null,
        },
      });
      await tx.twinObject.update({ where: { id: o.id }, data: { transform: { ...stored, attachmentId: f.id } as unknown as Prisma.InputJsonValue } });
      return o.id;
    });
    for (const f of before) await this.storage.delete(f.storageKey);
    const mb = Math.max(1, Math.round(kept.size / 1048576));
    this.core.emit('swg.twin.model', {
      factoryId, title: old ? 'The file of a 3D model of the twin was replaced' : 'A 3D model was added to the twin',
      message: `${name} (${u.name}, ${mb} MB) by ${user.name ?? 'a user'}`, link: '/twin',
    });
    return (await this.forFactory(factoryId)).find((m) => m.id === objectId)!;
  }

  // ── placement and removal

  private async one(factoryId: string, id: string) {
    const o = await this.prisma.twinObject.findFirst({ where: { id, scene: { factoryId }, panelId: null, transform: { path: ['type'], equals: 'model' } } });
    if (!o) throw new NotFoundException('No such model');
    return o;
  }

  async update(user: Actor, id: string, body: Partial<Pick<TwinModel, 'name' | 'x' | 'y' | 'z' | 'rx' | 'ry' | 'rz' | 'scale' | 'visible' | 'replace' | 'opacity' | 'cut' | 'note'>> & { machine?: string | null; kind?: string }) {
    requirePermission(user, 'plant:write');
    const factoryId = factoryOf(user);
    const o = await this.one(factoryId, id);
    const t = { ...(o.transform as unknown as Stored) };
    const b = body ?? {};
    const angle = (v: unknown, old: number) => { const n = num(v, old, -36000, 36000) % 360; return round(n > 180 ? n - 360 : n <= -180 ? n + 360 : n, 3); };
    if (b.x !== undefined) t.x = round(num(b.x, t.x, -10000, 10000));
    if (b.y !== undefined) t.y = round(num(b.y, t.y, -1000, 1000));
    if (b.z !== undefined) t.z = round(num(b.z, t.z, -10000, 10000));
    if (b.rx !== undefined) t.rx = angle(b.rx, t.rx);
    if (b.ry !== undefined) t.ry = angle(b.ry, t.ry);
    if (b.rz !== undefined) t.rz = angle(b.rz, t.rz);
    if (b.scale !== undefined) { const s = Number(b.scale); if (!Number.isFinite(s) || s <= 0) throw new BadRequestException('scale must be a number above 0'); t.scale = round(Math.max(1e-6, Math.min(1e6, s)), 6); }
    if (b.visible !== undefined) t.visible = !!b.visible;
    if (b.replace !== undefined) t.replace = !!b.replace;
    if (b.opacity !== undefined) t.opacity = round(num(b.opacity, t.opacity, 0.1, 1), 2);
    if (b.cut !== undefined) {
      if (b.cut === null || (b.cut as unknown) === '') t.cut = null;
      else { const c = Number(b.cut); if (!Number.isFinite(c) || c <= 0) throw new BadRequestException('The height to cut at must be a number of metres above 0, or empty to show the model whole'); t.cut = round(Math.min(200, c), 2); }
    }
    if (b.note !== undefined) t.note = b.note ? String(b.note).slice(0, 500) : null;
    const data: Prisma.TwinObjectUncheckedUpdateInput = { transform: t as unknown as Prisma.InputJsonValue };
    if (b.name !== undefined) { const name = String(b.name).trim().slice(0, 120); if (!name) throw new BadRequestException('name cannot be empty'); data.name = name; }
    if (b.kind !== undefined && b.kind !== t.kind) {
      if (!KINDS.includes(b.kind as ModelKind)) throw new BadRequestException(`kind must be one of ${KINDS.join(', ')}`);
      if ((b.kind === 'scan') !== (t.format !== 'glb')) throw new BadRequestException('A GLB cannot become a site scan, and a splat file can only be one');
      t.kind = b.kind as ModelKind;
      data.transform = t as unknown as Prisma.InputJsonValue;
      if (t.kind !== 'equipment') data.machineId = null;
    }
    if (b.machine !== undefined) {
      if (b.machine === null || b.machine === '') data.machineId = null;
      else {
        if (t.kind !== 'equipment') throw new BadRequestException('Only equipment stands for a machine');
        const m = await this.prisma.machine.findFirst({ where: { factoryId, code: b.machine, isActive: true }, select: { id: true, areaId: true } });
        if (!m) throw new BadRequestException(`No machine ${b.machine}`);
        const taken = await this.prisma.twinObject.findFirst({ where: { sceneId: o.sceneId, machineId: m.id, id: { not: id }, panelId: null, transform: { path: ['type'], equals: 'model' } }, select: { name: true } });
        if (taken) throw new ConflictException(`Machine ${b.machine} already has the model "${taken.name}"`);
        data.machineId = m.id; data.areaId = m.areaId;
      }
    }
    await this.prisma.twinObject.update({ where: { id }, data });
    this.core.emit('swg.twin.model', { factoryId, title: 'A 3D model of the twin was changed', message: `${(data.name as string | undefined) ?? o.name} by ${user.name ?? 'a user'}`, link: '/twin' });
    return (await this.forFactory(factoryId)).find((m) => m.id === id)!;
  }

  private async drop(factoryId: string, id: string) {
    const files = await this.prisma.attachment.findMany({ where: { factoryId, entityType: 'TwinObject', entityId: id } });
    await this.prisma.$transaction([
      this.prisma.attachment.deleteMany({ where: { id: { in: files.map((f) => f.id) } } }),
      this.prisma.twinObject.delete({ where: { id } }),
    ]);
    for (const f of files) await this.storage.delete(f.storageKey);
  }

  async remove(user: Actor, id: string) {
    requirePermission(user, 'plant:write');
    const factoryId = factoryOf(user);
    const o = await this.one(factoryId, id);
    await this.drop(factoryId, id);
    this.core.emit('swg.twin.model', { factoryId, title: 'A 3D model was removed from the twin', message: `${o.name} by ${user.name ?? 'a user'}`, link: '/twin' });
    return { ok: true };
  }

  /** The file of a model, whole or the part a `Range` header asks for. */
  async file(user: Actor, id: string, range?: string): Promise<{ stream: ReadStream; total: number; start: number; end: number; partial: boolean; name: string; mime: string; etag: string }> {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    await this.one(factoryId, id);
    const f = await this.prisma.attachment.findFirst({ where: { factoryId, entityType: 'TwinObject', entityId: id }, orderBy: { createdAt: 'desc' } });
    const total = f ? await this.storage.size(f.storageKey) : null;
    if (!f || total == null) throw new NotFoundException('The file of this model is missing from the server. Upload the model again.');
    let start = 0, end = total - 1, partial = false;
    const m = /^bytes=(\d*)-(\d*)$/.exec(range ?? '');
    if (m && (m[1] || m[2])) {
      if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); } else start = Math.max(0, total - Number(m[2]));
      if (start > end || start >= total) throw new BadRequestException('The range asked for lies outside the file');
      partial = true;
    }
    return { stream: this.storage.stream(f.storageKey, { start, end }), total, start, end, partial, name: f.originalName, mime: f.mimeType, etag: `"${(f.sha256 ?? f.id).slice(0, 32)}"` };
  }
}
