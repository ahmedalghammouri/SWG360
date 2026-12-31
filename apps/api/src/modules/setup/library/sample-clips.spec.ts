import { createHash } from 'crypto';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import * as os from 'os';
import * as path from 'path';

import { SAMPLE_FILES, SAMPLE_NOTE, sniffClip } from '../../mes/clips.rules';
import { guideMediaDir } from './load-guides';
import { refreshSampleClips } from './sample-clips';

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

type Row = { id: string; factoryId: string; entityType: string; kind: string; description: string | null; originalName: string; storageKey: string; size: number; sha256: string | null };

/** The two calls the renewal makes, over rows held in memory. */
function fakeDb(rows: Row[]) {
  return {
    attachment: {
      findMany: async ({ where }: { where: { factoryId: string; description: string; originalName: { in: string[] } } }) =>
        rows.filter((r) => r.factoryId === where.factoryId && r.kind === 'VIDEO' && r.description === where.description && where.originalName.in.includes(r.originalName)),
      update: async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => Object.assign(rows.find((r) => r.id === where.id)!, data),
    },
  } as never;
}

describe('the clips of the sample library', () => {
  const dir = guideMediaDir()!;

  it('are videos a browser plays, small enough to ship with the system', () => {
    for (const file of SAMPLE_FILES) {
      const bytes = readFileSync(path.join(dir, file));
      expect(sniffClip(bytes)).toEqual({ ext: 'mp4', mime: 'video/mp4' });
      expect(bytes.length).toBeGreaterThan(50_000);
      expect(bytes.length).toBeLessThan(2_000_000);
    }
  });
});

describe('renewing the stored samples when a release changes the library', () => {
  const before = process.env.UPLOAD_DIR;
  let store: string;
  beforeEach(() => { store = mkdtempSync(path.join(os.tmpdir(), 'clips-')); process.env.UPLOAD_DIR = store; mkdirSync(path.join(store, 'f1')); });
  afterEach(() => { rmSync(store, { recursive: true, force: true }); if (before === undefined) delete process.env.UPLOAD_DIR; else process.env.UPLOAD_DIR = before; });

  const library = (file: string) => readFileSync(path.join(guideMediaDir()!, file));
  const row = (over: Partial<Row>): Row => ({ id: 'a1', factoryId: 'f1', entityType: 'SafetyAlert', kind: 'VIDEO', description: SAMPLE_NOTE, originalName: 'clip-ppe-missing.mp4', storageKey: 'f1/old.mp4', size: 3, sha256: sha(Buffer.from('old')), ...over });

  it('writes the library file over an earlier copy and corrects its size and checksum', async () => {
    writeFileSync(path.join(store, 'f1/old.mp4'), 'old');
    const rows = [row({})];
    expect(await refreshSampleClips(fakeDb(rows), 'f1')).toBe(1);
    const now = library('clip-ppe-missing.mp4');
    expect(readFileSync(path.join(store, 'f1/old.mp4')).equals(now)).toBe(true);
    expect(rows[0]).toMatchObject({ size: now.length, sha256: sha(now), storageKey: 'f1/old.mp4' });
  });

  it('leaves a copy that already is the library file, so a second run changes nothing', async () => {
    const now = library('clip-zone-intrusion.mp4');
    writeFileSync(path.join(store, 'f1/same.mp4'), now);
    const rows = [row({ originalName: 'clip-zone-intrusion.mp4', storageKey: 'f1/same.mp4', size: now.length, sha256: sha(now) })];
    expect(await refreshSampleClips(fakeDb(rows), 'f1')).toBe(0);
  });

  it('never touches a clip a camera or a person stored, another plant, or a file outside the store', async () => {
    writeFileSync(path.join(store, 'f1/real.mp4'), 'real footage');
    writeFileSync(path.join(store, 'f1/named.mp4'), 'a person stored this');
    const outside = path.join(os.tmpdir(), `outside-${process.pid}.mp4`);
    writeFileSync(outside, 'outside');
    try {
      const rows = [
        row({ id: 'real', description: null, storageKey: 'f1/real.mp4' }),
        row({ id: 'named', originalName: 'cam-hvt-02.mp4', storageKey: 'f1/named.mp4' }),
        row({ id: 'other', factoryId: 'f2', storageKey: 'f2/x.mp4' }),
        row({ id: 'escape', storageKey: `../${path.basename(outside)}` }),
      ];
      expect(await refreshSampleClips(fakeDb(rows), 'f1')).toBe(0);
      expect(readFileSync(path.join(store, 'f1/real.mp4'), 'utf8')).toBe('real footage');
      expect(readFileSync(path.join(store, 'f1/named.mp4'), 'utf8')).toBe('a person stored this');
      expect(readFileSync(outside, 'utf8')).toBe('outside');
      expect(existsSync(path.join(store, 'f2'))).toBe(false);
    } finally { rmSync(outside, { force: true }); }
  });
});
