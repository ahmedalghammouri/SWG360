/**
 * The file of a twin recording: its size, its name, and two repairs to what a
 * browser's recorder writes, so the file opens in any player with its length
 * and can be dragged through.
 *
 *  - MP4: the recorder writes the video in fragments (a small header, then
 *    piece after piece), a layout made for streaming that some desktop players
 *    and editors refuse. `flattenMp4` rewrites it as an ordinary MP4: one index
 *    of every picture at the front, the pictures after it. Not one byte of the
 *    pictures changes.
 *  - WebM: the recorder leaves the length out. `withWebmDuration` writes it in.
 *
 * Both leave a file they do not recognise exactly as it was.
 * Nothing here touches the page, so it is tested on its own.
 */

export type RecordSize = 720 | 1080;

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/**
 * The size of a still picture of the twin for `w` by `h` screen points: the
 * picture keeps its shape, its height comes to the size asked for (never more
 * than twice the screen, which would only blur), and the band stands above it.
 */
export function videoSize(w: number, h: number, size: RecordSize): { width: number; height: number; band: number; scale: number } {
  const scale = Math.min(size / Math.max(1, h), 2, 2560 / Math.max(1, w));
  const band = even(60 * Math.min(1.5, Math.max(0.7, (h * scale) / 1080)));
  return { width: even(w * scale), height: even(h * scale) + band, band, scale };
}

/** The frame of a video: Full HD or HD, the band at its top and the picture under it. */
export function videoFrame(size: RecordSize): { width: number; height: number; band: number } {
  return size === 1080 ? { width: 1920, height: 1080, band: 72 } : { width: 1280, height: 720, band: 48 };
}

/**
 * Where the 3D picture stands while it is recorded: the largest box of the
 * video picture's shape that fits a space of `w` by `h`, in its middle. The
 * picture is then drawn in the shape of the video, so the video shows all of it
 * and nothing else. `dpr` is how many pixels the picture needs for each screen
 * point to fill the video sharply.
 */
export function viewfinder(w: number, h: number, size: RecordSize): { left: number; top: number; width: number; height: number; dpr: number } {
  const f = videoFrame(size);
  const shape = f.width / (f.height - f.band);
  const width = Math.max(2, Math.floor(Math.min(w, h * shape)));
  const height = Math.max(2, Math.round(width / shape));
  return { left: Math.round((w - width) / 2), top: Math.round((h - height) / 2), width, height, dpr: Math.min(3, Math.max(1, f.width / width)) };
}

/** Industry360-twin-<plant>-<what>-<day>-<hour>: plain letters only, so the name survives any system. */
export function recordName(plant: string, mode: string, at: Date, ext: string, zone?: string): string {
  const slug = plant.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const p = new Intl.DateTimeFormat('en-GB', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: zone }).formatToParts(at);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return ['Industry360', 'twin', slug, mode, `${g('year')}${g('month')}${g('day')}`, `${g('hour')}${g('minute')}`].filter(Boolean).join('-') + `.${ext}`;
}

// ─────────────────────────────────────────────────────────── MP4

interface Box { type: string; start: number; body: number; end: number }

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
/** A 64-bit number as a plain one: every size and time here is far below 2^53. */
const u64 = (v: DataView, at: number) => v.getUint32(at) * 4294967296 + v.getUint32(at + 4);

/** The boxes that fill `from`..`to` exactly, or null when they do not. */
function boxes(b: Uint8Array, from: number, to: number): Box[] | null {
  const v = view(b);
  const out: Box[] = [];
  let at = from;
  while (at < to) {
    if (at + 8 > to) return null;
    let size = v.getUint32(at);
    let head = 8;
    if (size === 1) { if (at + 16 > to) return null; size = u64(v, at + 8); head = 16; }
    else if (size === 0) size = to - at;
    if (size < head || at + size > to) return null;
    out.push({ type: String.fromCharCode(b[at + 4], b[at + 5], b[at + 6], b[at + 7]), start: at, body: at + head, end: at + size });
    at += size;
  }
  return out;
}
const kids = (b: Uint8Array, box: Box) => boxes(b, box.body, box.end);
const one = (list: Box[] | null, type: string) => { const hit = list?.filter((x) => x.type === type) ?? []; return hit.length === 1 ? hit[0] : null; };

function make(type: string, ...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(8 + parts.reduce((s, p) => s + p.length, 0));
  view(out).setUint32(0, out.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  let at = 8;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
/** A table of 32-bit numbers behind a version and flags word. */
function table(version: number, numbers: number[]): Uint8Array {
  const out = new Uint8Array(4 + numbers.length * 4);
  const v = view(out);
  out[0] = version;
  numbers.forEach((n, i) => v.setUint32(4 + i * 4, n >>> 0));
  return out;
}
/** Equal neighbours as [how many, value] pairs. */
function runs(values: number[]): number[] {
  const out: number[] = [];
  for (const x of values) { if (out.length && out[out.length - 1] === x) out[out.length - 2]++; else out.push(1, x); }
  return out;
}
/** A copy of a header box with its length (duration) field set. `at` is the field's place in the body for version 0 and 1. */
function withDuration(b: Uint8Array, box: Box, at0: number, at1: number, duration: number): Uint8Array {
  const out = b.slice(box.start, box.end);
  const v = view(out);
  const head = box.body - box.start;
  if (out[head] === 1) { v.setUint32(head + at1, Math.floor(duration / 4294967296)); v.setUint32(head + at1 + 4, duration >>> 0); }
  else v.setUint32(head + at0, Math.min(duration, 0xffffffff));
  return out;
}

/**
 * A fragmented MP4 of one video track, as the pieces of an ordinary MP4:
 * the header with the whole index first, the pictures after it.
 * Null when the file is not fragmented or is not laid out as a recorder writes it.
 */
export function flattenMp4(b: Uint8Array): Uint8Array[] | null {
  const top = boxes(b, 0, b.length);
  const moov = one(top, 'moov');
  const moofs = top?.filter((x) => x.type === 'moof') ?? [];
  if (!top || !moov || !moofs.length || top[0].type !== 'ftyp' || moov.start > moofs[0].start) return null;

  // ── the header as it stands
  const inMoov = kids(b, moov);
  const mvhd = one(inMoov, 'mvhd'), trak = one(inMoov, 'trak'), mvex = one(inMoov, 'mvex');
  if (!inMoov || !mvhd || !trak || !mvex) return null;
  const inTrak = kids(b, trak);
  const tkhd = one(inTrak, 'tkhd'), mdia = one(inTrak, 'mdia');
  // an edit list would shift the pictures in a way this does not carry over
  if (!inTrak || !tkhd || !mdia || inTrak.some((x) => x.type === 'edts')) return null;
  const inMdia = kids(b, mdia);
  const mdhd = one(inMdia, 'mdhd'), minf = one(inMdia, 'minf');
  if (!inMdia || !mdhd || !minf) return null;
  const inMinf = kids(b, minf);
  const stbl = one(inMinf, 'stbl');
  if (!inMinf || !stbl) return null;
  const stsd = one(kids(b, stbl), 'stsd');
  const trex = one(kids(b, mvex), 'trex');
  if (!stsd || !trex) return null;
  const v = view(b);
  const movieScale = v.getUint32(mvhd.body + (b[mvhd.body] === 1 ? 20 : 12));
  const mediaScale = v.getUint32(mdhd.body + (b[mdhd.body] === 1 ? 20 : 12));
  const trackId = v.getUint32(tkhd.body + (b[tkhd.body] === 1 ? 20 : 12));
  if (!movieScale || !mediaScale || v.getUint32(trex.body + 4) !== trackId) return null;
  const preset = { duration: v.getUint32(trex.body + 12), size: v.getUint32(trex.body + 16), flags: v.getUint32(trex.body + 20) };

  // ── every picture of every fragment: how long it shows, how big it is, whether it stands alone
  const durations: number[] = [], sizes: number[] = [], offsets: number[] = [], keys: number[] = [];
  let anyOffset = false, signed = false;
  const chunks: Array<{ at: number; bytes: number; samples: number }> = [];
  let total = 0;
  for (const moof of moofs) {
    const trafs = kids(b, moof)?.filter((x) => x.type === 'traf');
    if (!trafs?.length) return null;
    for (const traf of trafs) {
      const inTraf = kids(b, traf);
      const tfhd = one(inTraf, 'tfhd');
      if (!inTraf || !tfhd || v.getUint32(tfhd.body + 4) !== trackId) return null;
      const hf = v.getUint32(tfhd.body) & 0xffffff;
      let p = tfhd.body + 8;
      let base = moof.start;
      const def = { ...preset };
      if (hf & 0x1) { base = u64(v, p); p += 8; }
      if (hf & 0x2) p += 4;
      if (hf & 0x8) { def.duration = v.getUint32(p); p += 4; }
      if (hf & 0x10) { def.size = v.getUint32(p); p += 4; }
      if (hf & 0x20) { def.flags = v.getUint32(p); p += 4; }
      // a fragment that starts later than the pictures before it end: the last of them stayed on screen until then
      const tfdt = one(inTraf, 'tfdt');
      if (tfdt && durations.length) {
        const starts = b[tfdt.body] === 1 ? u64(v, tfdt.body + 4) : v.getUint32(tfdt.body + 4);
        if (starts > total) { durations[durations.length - 1] += starts - total; total = starts; }
      }
      let next = base;
      for (const trun of inTraf.filter((x) => x.type === 'trun')) {
        const rf = v.getUint32(trun.body) & 0xffffff;
        const version = b[trun.body];
        const count = v.getUint32(trun.body + 4);
        let q = trun.body + 8;
        let at = next;
        if (rf & 0x1) { at = base + v.getInt32(q); q += 4; }
        let first: number | null = null;
        if (rf & 0x4) { first = v.getUint32(q); q += 4; }
        const each = (rf & 0x100 ? 4 : 0) + (rf & 0x200 ? 4 : 0) + (rf & 0x400 ? 4 : 0) + (rf & 0x800 ? 4 : 0);
        if (q + count * each > trun.end) return null;
        let bytes = 0;
        for (let i = 0; i < count; i++) {
          const duration = rf & 0x100 ? v.getUint32(q) : def.duration; if (rf & 0x100) q += 4;
          const size = rf & 0x200 ? v.getUint32(q) : def.size; if (rf & 0x200) q += 4;
          let flags = def.flags;
          if (rf & 0x400) { flags = v.getUint32(q); q += 4; } else if (i === 0 && first != null) flags = first;
          let shift = 0;
          if (rf & 0x800) { shift = version === 0 ? v.getUint32(q) : v.getInt32(q); q += 4; }
          if (shift) { anyOffset = true; if (shift < 0) signed = true; }
          durations.push(duration); sizes.push(size); offsets.push(shift);
          // bit 16 of the flags: this picture needs the ones before it
          if (!(flags & 0x10000)) keys.push(durations.length);
          total += duration; bytes += size;
        }
        if (!count) continue;
        if (at < 0 || at + bytes > b.length) return null;
        chunks.push({ at, bytes, samples: count });
        next = at + bytes;
      }
    }
  }
  if (!durations.length || !keys.length || keys[0] !== 1) return null;
  const payload = chunks.reduce((s, c) => s + c.bytes, 0);
  if (payload > 0xf0000000) return null;

  // ── the index
  const stts = make('stts', table(0, [durations.length ? runs(durations).length / 2 : 0, ...runs(durations)]));
  const ctts = anyOffset ? make('ctts', table(signed ? 1 : 0, [runs(offsets).length / 2, ...runs(offsets)])) : null;
  const stss = keys.length < durations.length ? make('stss', table(0, [keys.length, ...keys])) : null;
  const stsz = make('stsz', table(0, [0, sizes.length, ...sizes]));
  const perChunk: number[] = [];
  chunks.forEach((c, i) => { if (!i || chunks[i - 1].samples !== c.samples) perChunk.push(i + 1, c.samples, 1); });
  const stsc = make('stsc', table(0, [perChunk.length / 3, ...perChunk]));
  const movieDuration = Math.round((total * movieScale) / mediaScale);
  const build = (first: number) => {
    let at = first;
    const stco = make('stco', table(0, [chunks.length, ...chunks.map((c) => { const here = at; at += c.bytes; return here; })]));
    const newStbl = make('stbl', b.subarray(stsd.start, stsd.end), stts, ...(ctts ? [ctts] : []), ...(stss ? [stss] : []), stsc, stsz, stco);
    const newMinf = make('minf', ...inMinf.map((x) => (x === stbl ? newStbl : b.subarray(x.start, x.end))));
    const newMdia = make('mdia', ...inMdia.map((x) => (x === mdhd ? withDuration(b, mdhd, 16, 24, total) : x === minf ? newMinf : b.subarray(x.start, x.end))));
    const newTrak = make('trak', ...inTrak.map((x) => (x === tkhd ? withDuration(b, tkhd, 20, 28, movieDuration) : x === mdia ? newMdia : b.subarray(x.start, x.end))));
    return make('moov', ...inMoov.filter((x) => x !== mvex).map((x) => (x === mvhd ? withDuration(b, mvhd, 16, 24, movieDuration) : x === trak ? newTrak : b.subarray(x.start, x.end))));
  };
  const brands = ['isom', 'iso2', 'avc1', 'mp41'];
  const ftyp = make('ftyp', new Uint8Array([...'isom'].map((ch) => ch.charCodeAt(0))), table(0, []).slice(0, 2), new Uint8Array([2, 0]), ...brands.map((x) => new Uint8Array([...x].map((ch) => ch.charCodeAt(0)))));
  // the size of the header does not depend on where the pictures start, so it is built twice: once to measure, once for real
  const first = ftyp.length + build(0).length + 8;
  const head = new Uint8Array(8);
  view(head).setUint32(0, 8 + payload);
  head.set([0x6d, 0x64, 0x61, 0x74], 4);
  return [ftyp, build(first), head, ...chunks.map((c) => b.subarray(c.at, c.at + c.bytes))];
}

/** The recorder's MP4 as an ordinary MP4. A file too big to hold twice in memory, or one not recognised, is returned as it was. */
export async function flattened(blob: Blob): Promise<Blob> {
  if (blob.size > 300 * 1024 * 1024) return blob;
  try {
    const parts = flattenMp4(new Uint8Array(await blob.arrayBuffer()));
    return parts ? new Blob(parts as BlobPart[], { type: 'video/mp4' }) : blob;
  } catch {
    return blob;
  }
}

// ─────────────────────────────────────────────────────────── WebM

/** A WebM size field: a number whose first byte says how long it is. */
function vint(b: Uint8Array, at: number): { length: number; value: number; unknown: boolean } {
  const first = b[at];
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++;
  let value = first & (0xff >> length);
  let ones = value === (0xff >> length);
  for (let i = 1; i < length; i++) { value = value * 256 + b[at + i]; if (b[at + i] !== 0xff) ones = false; }
  return { length, value, unknown: ones };
}
function idAt(b: Uint8Array, at: number): { length: number; id: number } {
  const first = b[at];
  let length = 1;
  while (length <= 4 && !(first & (0x80 >> (length - 1)))) length++;
  let id = 0;
  for (let i = 0; i < length; i++) id = id * 256 + b[at + i];
  return { length, id };
}
function sizeField(n: number): Uint8Array {
  // eight bytes always: valid for any size and simple to write
  const out = new Uint8Array(8);
  out[0] = 0x01;
  let v = n;
  for (let i = 7; i >= 1; i--) { out[i] = v % 256; v = Math.floor(v / 256); }
  return out;
}

const SEGMENT = 0x18538067, INFO = 0x1549a966, DURATION = 0x4489, SCALE = 0x2ad7b1, EBML = 0x1a45dfa3;

/**
 * Where the length goes in the head of a WebM, or null when the file is not
 * laid out as a recorder writes it (or already has its length).
 * `at`..`body` is the Info block's own header, replaced by `header`; `insert` goes in at `end`.
 */
export function webmDurationPatch(head: Uint8Array, ms: number): { at: number; body: number; end: number; header: Uint8Array; insert: Uint8Array } | null {
  let at = 0;
  const ebml = idAt(head, at);
  if (ebml.id !== EBML) return null;
  const es = vint(head, at + ebml.length);
  at += ebml.length + es.length + es.value;
  if (at >= head.length - 12) return null;
  const seg = idAt(head, at);
  if (seg.id !== SEGMENT) return null;
  const ss = vint(head, at + seg.length);
  // a segment of known size would need its own size rewritten: recorders do not write one
  if (!ss.unknown) return null;
  at += seg.length + ss.length;
  // the blocks of the segment, until Info
  for (let guard = 0; guard < 16 && at < head.length - 12; guard++) {
    const id = idAt(head, at);
    const size = vint(head, at + id.length);
    const body = at + id.length + size.length;
    if (id.id !== INFO) { if (size.unknown) return null; at = body + size.value; continue; }
    if (size.unknown || body + size.value > head.length) return null;
    // the length is counted in the file's own unit: a million (a millisecond) unless it says otherwise
    let scale = 1_000_000;
    for (let p = body; p < body + size.value;) {
      const cid = idAt(head, p); const csz = vint(head, p + cid.length);
      if (cid.id === DURATION) return null;
      if (cid.id === SCALE) { scale = 0; for (let i = 0; i < csz.value; i++) scale = scale * 256 + head[p + cid.length + csz.length + i]; }
      p += cid.length + csz.length + csz.value;
    }
    if (!scale) return null;
    const insert = new Uint8Array(11);
    insert[0] = 0x44; insert[1] = 0x89; insert[2] = 0x88;
    new DataView(insert.buffer).setFloat64(3, (ms * 1_000_000) / scale);
    const header = new Uint8Array(id.length + 8);
    header.set(head.subarray(at, at + id.length));
    header.set(sizeField(size.value + insert.length), id.length);
    return { at, body, end: body + size.value, header, insert };
  }
  return null;
}

/**
 * A WebM written while recording carries no length, so a player shows no
 * duration and cannot be dragged through. This writes the length into the file.
 * A file that is not laid out as expected is returned untouched.
 */
export async function withWebmDuration(blob: Blob, ms: number): Promise<Blob> {
  try {
    const head = new Uint8Array(await blob.slice(0, Math.min(blob.size, 4096)).arrayBuffer());
    const p = webmDurationPatch(head, ms);
    if (!p) return blob;
    return new Blob([blob.slice(0, p.at), p.header as BlobPart, blob.slice(p.body, p.end), p.insert as BlobPart, blob.slice(p.end)], { type: blob.type });
  } catch {
    return blob;
  }
}
