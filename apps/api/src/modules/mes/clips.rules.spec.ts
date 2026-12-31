import { SAMPLE_FILES, alertOpen, keptUntil, overdue, sampleFile, sniffClip, type ClipFacts, type Retention } from './clips.rules';

const bytes = (...parts: Array<string | number[]>) => Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...Buffer.from(p, 'latin1')] : p)));
const ftyp = (brand: string) => bytes([0, 0, 0, 0x1c], 'ftyp', brand, [0, 0, 2, 0], 'isomiso2mp41');
const EBML = [0x1a, 0x45, 0xdf, 0xa3];

describe('what a clip file is', () => {
  it('knows an MP4 by its ftyp box, whatever its brand', () => {
    for (const brand of ['isom', 'mp42', 'avc1', 'iso5', 'M4V ']) expect(sniffClip(ftyp(brand))).toEqual({ ext: 'mp4', mime: 'video/mp4' });
  });

  it('refuses a picture, a sound file and a QuickTime file that open the same way', () => {
    for (const brand of ['heic', 'avif', 'mif1', 'M4A ', 'qt  ']) expect(sniffClip(ftyp(brand))).toBeNull();
  });

  it('knows a WebM by its header and document type, and refuses another Matroska file', () => {
    expect(sniffClip(bytes(EBML, [0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0x82, 0x84], 'webm'))).toEqual({ ext: 'webm', mime: 'video/webm' });
    expect(sniffClip(bytes(EBML, [0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0x82, 0x88], 'matroska'))).toBeNull();
  });

  it('refuses anything else, however it is named', () => {
    expect(sniffClip(bytes('%PDF-1.7 not a video at all'))).toBeNull();
    expect(sniffClip(bytes([0xff, 0xd8, 0xff, 0xe0], 'JFIF picture'))).toBeNull();
    expect(sniffClip(new Uint8Array(0))).toBeNull();
    expect(sniffClip(bytes('<html><video>'))).toBeNull();
  });
});

describe('how long footage is kept', () => {
  const cctv: Retention = { code: 'RET-CCTV', retentionDays: 30, action: 'DELETE' };
  const event = new Date('2026-12-01T07:00:00Z');

  it('counts the days from the event under a policy that deletes', () => {
    expect(keptUntil(event, cctv)?.toISOString()).toBe('2026-12-31T07:00:00.000Z');
  });

  it('gives no end date without a policy, or under one that archives or anonymises', () => {
    expect(keptUntil(event, null)).toBeNull();
    expect(keptUntil(event, { code: 'RET-QREC', retentionDays: 3650, action: 'ARCHIVE' })).toBeNull();
    expect(keptUntil(event, { code: 'RET-HR', retentionDays: 1825, action: 'ANONYMISE' })).toBeNull();
    expect(keptUntil(event, { code: 'X', retentionDays: 0, action: 'DELETE' })).toBeNull();
  });

  const clip = (id: string, over: Partial<ClipFacts> = {}): ClipFacts => ({ id, sample: false, eventAt: event, open: false, policy: cctv, ...over });

  it('removes a clip only once its period is over', () => {
    expect(overdue([clip('a')], new Date('2026-12-31T06:59:59Z'))).toEqual([]);
    expect(overdue([clip('a')], new Date('2026-12-31T07:00:00Z'))).toEqual(['a']);
  });

  it('never removes a sample, the clip of an open event, or a clip with no period', () => {
    const late = new Date('2027-06-01T00:00:00Z');
    expect(overdue([clip('sample', { sample: true }), clip('open', { open: true }), clip('kept', { policy: null }), clip('due')], late)).toEqual(['due']);
  });

  it('holds an alert open until it is closed or found false', () => {
    expect(['OPEN', 'ACKNOWLEDGED', 'ESCALATED'].map(alertOpen)).toEqual([true, true, true]);
    expect(['CLOSED', 'FALSE_POSITIVE'].map(alertOpen)).toEqual([false, false]);
  });
});

describe('the sample library', () => {
  it('has a clip for the events it can show and none for the others', () => {
    expect(sampleFile('alert', 'ZONE_INTRUSION')).toBe('clip-zone-intrusion.mp4');
    expect(sampleFile('alert', 'PPE_MISSING')).toBe('clip-ppe-missing.mp4');
    expect(sampleFile('alert', 'FIRE_SMOKE')).toBeNull();
    expect(sampleFile('inspection')).toBe('clip-vision-device.mp4');
  });

  it('has no clip for an entry under a permit: its zone clip shows an entry with no permit in force', () => {
    expect(sampleFile('alert', 'ZONE_INTRUSION', 'CRITICAL')).toBe('clip-zone-intrusion.mp4');
    expect(sampleFile('alert', 'ZONE_INTRUSION', 'INFO')).toBeNull();
  });

  it('lists every file it can hand out, so a stored sample is known by its name', () => {
    const handed = [sampleFile('inspection'), sampleFile('alert', 'ZONE_INTRUSION'), sampleFile('alert', 'PPE_MISSING')];
    expect([...SAMPLE_FILES].sort()).toEqual([...handed].sort());
  });
});
