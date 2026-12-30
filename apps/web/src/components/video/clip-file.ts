/**
 * The export of a camera clip: the size of the video and the name of the file.
 * Plain arithmetic and text, so it is tested without a browser.
 */

/** The size of the exported video: the band above the picture, the picture, the strip under it. */
export interface ClipFrame { width: number; height: number; band: number; foot: number; picture: { width: number; height: number } }

/** The most pixels a frame may hold: what every H.264 player and the browser's recorder take without question. */
const MAX_PIXELS = 1920 * 1080;

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/**
 * The frame of an exported clip. The picture keeps the shape of the clip (no
 * bars, nothing cut); the band and the strip are added above and under it, so
 * no word covers the footage. A small clip is enlarged to 1280 across so the
 * words stay readable; a large one is brought down until the whole frame holds
 * no more pixels than Full HD.
 */
export function clipFrame(vw: number, vh: number): ClipFrame {
  const w0 = vw > 0 ? vw : 1280, h0 = vh > 0 ? vh : 720;
  const shape = h0 / w0;
  const at = (w: number): ClipFrame => {
    const band = even((w * 48) / 1280), foot = even((w * 30) / 1280), ph = even(w * shape);
    return { width: w, height: band + ph + foot, band, foot, picture: { width: w, height: ph } };
  };
  let w = even(Math.min(1920, Math.max(1280, w0)));
  let f = at(w);
  while (f.width * f.height > MAX_PIXELS && w > 480) { w -= 32; f = at(w); }
  return f;
}

/** Bits a second for a frame of that size: footage has more to carry than a drawing, so a little above the twin's. */
export function clipBitrate(f: ClipFrame): number {
  return Math.round(Math.min(10_000_000, Math.max(3_000_000, f.width * f.height * 5)));
}

const plain = (s: string) => s.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** Industry360-clip-<alert or unit>-<camera>-<day>-<hour> of the event: plain letters only, so the name survives any system. */
export function clipName(no: string, camera: string | null | undefined, at: Date, ext: string, zone?: string): string {
  const p = new Intl.DateTimeFormat('en-GB', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: zone }).formatToParts(at);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return ['Industry360', 'clip', plain(no), plain(camera ?? ''), `${g('year')}${g('month')}${g('day')}`, `${g('hour')}${g('minute')}`].filter(Boolean).join('-') + `.${ext}`;
}

/** 0:07, 1:05: the length of a clip or how far into it the picture is. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** 2.4 MB, 310 KB: the size of a file in words. */
export function fileSize(bytes: number): string {
  if (!(bytes > 0)) return '0 KB';
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
