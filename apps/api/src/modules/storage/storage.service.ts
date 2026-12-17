import { Injectable, Logger } from '@nestjs/common';
import { promises as fs, createReadStream, type ReadStream } from 'fs';
import * as path from 'path';
import { createHash, randomUUID } from 'crypto';

/**
 * Local-disk file storage. Files are written under a mounted upload root
 * (UPLOAD_DIR, default <cwd>/uploads, i.e. /app/uploads in the container) and
 * served back through an authenticated API route — never directly from disk.
 *
 * Abstracted on purpose: swapping to MinIO/S3 later only touches this service,
 * not the attachments module or the frontend.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly root = path.resolve(process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads'));

  /** Persist a buffer; returns the relative storage key (forward-slashed). */
  async save(factoryId: string | null | undefined, originalName: string, buffer: Buffer): Promise<string> {
    const ext = path.extname(originalName || '').slice(0, 12).replace(/[^.\w]/g, '');
    const safeFactory = String(factoryId || 'shared').replace(/[^\w-]/g, '') || 'shared';
    const dir = path.join(this.root, safeFactory);
    await fs.mkdir(dir, { recursive: true });
    const rel = path.join(safeFactory, `${randomUUID()}${ext}`);
    await fs.writeFile(path.join(this.root, rel), buffer);
    return rel.split(path.sep).join('/');
  }

  /** Resolve a storage key to an absolute path, guarding against traversal. */
  private absolutePath(storageKey: string): string {
    const safe = path.normalize(storageKey).replace(/^([./\\])+/, '');
    const abs = path.join(this.root, safe);
    if (!abs.startsWith(path.resolve(this.root))) {
      throw new Error('Invalid storage key');
    }
    return abs;
  }

  /** The file, or the bytes `start`..`end` of it (both counted from 0, `end` included) for a ranged download. */
  stream(storageKey: string, range?: { start: number; end: number }): ReadStream {
    return createReadStream(this.absolutePath(storageKey), range);
  }

  /** Size of a stored file in bytes; null when the file is gone. */
  async size(storageKey: string): Promise<number | null> {
    try { return (await fs.stat(this.absolutePath(storageKey))).size; } catch { return null; }
  }

  /** Bytes free on the disk the files are kept on; null where the system cannot say. */
  async freeBytes(): Promise<number | null> {
    try {
      await fs.mkdir(this.root, { recursive: true });
      const st = await fs.statfs(this.root);
      return Number(st.bavail) * Number(st.bsize);
    } catch { return null; }
  }

  // ── large files, sent in parts: each part is added to a file under .incoming, which becomes a stored file when the last part is in

  private incoming(id: string): string {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('Invalid upload id');
    return path.join(this.root, '.incoming', `${id}.part`);
  }

  /** Start a file that will arrive in parts; parts left behind by uploads that never finished are cleared first. */
  async partStart(): Promise<string> {
    const dir = path.join(this.root, '.incoming');
    await fs.mkdir(dir, { recursive: true });
    const old = Date.now() - 12 * 3_600_000;
    for (const f of await fs.readdir(dir)) {
      const full = path.join(dir, f);
      try { if ((await fs.stat(full)).mtimeMs < old) await fs.unlink(full); } catch { /* being written by another upload */ }
    }
    const id = randomUUID();
    await fs.writeFile(this.incoming(id), Buffer.alloc(0));
    return id;
  }

  /** Add a part at the end; `offset` is where the sender thinks it goes, so a part sent twice or out of turn is refused. Returns the bytes held now. */
  async partAppend(id: string, offset: number, buffer: Buffer): Promise<number> {
    const file = this.incoming(id);
    const have = (await fs.stat(file)).size;
    if (have !== offset) throw new Error(`Expected the part that starts at byte ${have}`);
    await fs.appendFile(file, buffer);
    return have + buffer.length;
  }

  /** The first `n` bytes of a file that is still arriving, to check what kind of file it is. */
  async partHead(id: string, n: number): Promise<Buffer> {
    const fh = await fs.open(this.incoming(id), 'r');
    try { const b = Buffer.alloc(n); const { bytesRead } = await fh.read(b, 0, n, 0); return b.subarray(0, bytesRead); } finally { await fh.close(); }
  }

  /** The upload is complete: it becomes a stored file. Returns its key, size and SHA-256. */
  async partCommit(id: string, factoryId: string | null | undefined, originalName: string): Promise<{ storageKey: string; size: number; sha256: string }> {
    const file = this.incoming(id);
    const ext = path.extname(originalName || '').slice(0, 12).replace(/[^.\w]/g, '');
    const safeFactory = String(factoryId || 'shared').replace(/[^\w-]/g, '') || 'shared';
    await fs.mkdir(path.join(this.root, safeFactory), { recursive: true });
    const rel = path.join(safeFactory, `${randomUUID()}${ext}`);
    const hash = createHash('sha256');
    await new Promise<void>((resolve, reject) => { createReadStream(file).on('data', (d) => hash.update(d)).on('end', () => resolve()).on('error', reject); });
    const size = (await fs.stat(file)).size;
    await fs.rename(file, path.join(this.root, rel));
    return { storageKey: rel.split(path.sep).join('/'), size, sha256: hash.digest('hex') };
  }

  async partDiscard(id: string): Promise<void> {
    try { await fs.unlink(this.incoming(id)); } catch { /* already gone */ }
  }

  async delete(storageKey: string): Promise<void> {
    try {
      await fs.unlink(this.absolutePath(storageKey));
    } catch {
      this.logger.warn(`Could not delete file for key ${storageKey} (already gone?)`);
    }
  }
}
