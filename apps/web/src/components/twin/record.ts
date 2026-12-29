/**
 * A video of the digital twin, made in the browser.
 *
 * Every frame the 3D picture has just drawn is copied onto a second canvas,
 * the labels of the page are painted over it, and a band on top carries the
 * brand, the plant, what is shown (live, a replayed day, the days ahead) and
 * the day and the hour of the picture. That canvas is what is recorded, so the
 * file holds the twin and its labels and none of the page's buttons.
 *
 * A video is Full HD (1920 by 1080) or HD (1280 by 720); a still picture keeps
 * the shape of what is on screen. The file is MP4 (H.264) where the browser can
 * write it, WebM otherwise; record-file.ts makes either open in any player.
 * Nothing is uploaded: the video is made and saved on the reader's computer.
 */
import { addAfterEffect } from '@react-three/fiber';

import { flattened, videoFrame, videoSize, withWebmDuration, type RecordSize } from './record-file';

export { recordName, viewfinder, type RecordSize } from './record-file';

// ─────────────────────────────────────────────────────────── format

export interface RecordFormat { mime: string; ext: 'mp4' | 'webm' }

const FORMATS: RecordFormat[] = [
  { mime: 'video/mp4;codecs=avc1.640028', ext: 'mp4' },
  { mime: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
  { mime: 'video/mp4', ext: 'mp4' },
  { mime: 'video/webm;codecs=vp9', ext: 'webm' },
  { mime: 'video/webm;codecs=vp8', ext: 'webm' },
  { mime: 'video/webm', ext: 'webm' },
];

/** The best format this browser can record, or null when it cannot record a canvas at all. */
export function recordFormat(): RecordFormat | null {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') return null;
  if (typeof HTMLCanvasElement.prototype.captureStream !== 'function') return null;
  return FORMATS.find((f) => MediaRecorder.isTypeSupported(f.mime)) ?? null;
}

/** Bits a second: enough for sharp labels on a picture that mostly stands still. */
const BITRATE: Record<RecordSize, number> = { 720: 4_000_000, 1080: 8_000_000 };
/** A recording stops by itself here, so a forgotten one cannot fill the memory of the computer. */
export const RECORD_LIMIT_S = 300;

// ─────────────────────────────────────────────────────────── the band

export interface BandInfo {
  plant: string;
  title: string;
  mode: 'live' | 'replay' | 'forecast';
  modeLabel: string;
  day: string;
  time: string;
  /** how far through the replayed span the picture is, 0 to 1; null when live */
  progress: number | null;
  rtl: boolean;
}

const GREEN = '#0B5134';
const AMBER = '#F5B800';
const MODE_DOT: Record<BandInfo['mode'], string> = { live: '#34d399', replay: '#fbbf24', forecast: '#a5b4fc' };

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  c.beginPath();
  c.moveTo(x + rr, y);
  c.arcTo(x + w, y, x + w, y + h, rr);
  c.arcTo(x + w, y + h, x, y + h, rr);
  c.arcTo(x, y + h, x, y, rr);
  c.arcTo(x, y, x + w, y, rr);
  c.closePath();
}

/** The brand band: mark and plant on the reading side, what is shown and its hour on the other. */
export function drawBand(c: CanvasRenderingContext2D, W: number, B: number, info: BandInfo, face: string) {
  const s = B / 60;
  const pad = 18 * s;
  const mid = B / 2 - 1.5 * s;
  c.save();
  c.globalAlpha = 1;
  c.fillStyle = GREEN;
  c.fillRect(0, 0, W, B);
  c.textBaseline = 'middle';

  // a run of pieces laid from one edge towards the other; `sign` is the way it grows
  const lay = (from: number, sign: 1 | -1) => {
    let x = from;
    const text = (t: string, font: string, color: string, gap: number, dir: 'ltr' | 'rtl' = info.rtl ? 'rtl' : 'ltr') => {
      if (!t) return;
      c.font = font; c.fillStyle = color; c.direction = dir;
      const w = c.measureText(t).width;
      // a piece is always drawn from its own left edge, whichever way the run grows
      c.textAlign = 'left';
      const left = sign === 1 ? x : x - w;
      // an Arabic piece measured right to left is anchored at its right edge
      if (dir === 'rtl') { c.textAlign = 'right'; c.fillText(t, left + w, mid); } else c.fillText(t, left, mid);
      x += sign * (w + gap);
    };
    const skip = (w: number) => { x += sign * w; };
    return { text, skip, at: () => x };
  };

  // the mark and the plant, on the side reading starts from
  const lead = lay(info.rtl ? W - pad : pad, info.rtl ? -1 : 1);
  const box = 36 * s;
  const bx = info.rtl ? lead.at() - box : lead.at();
  c.fillStyle = AMBER;
  roundRect(c, bx, mid - box / 2, box, box, 9 * s); c.fill();
  c.font = `800 ${12.5 * s}px ${face}`; c.fillStyle = GREEN; c.textAlign = 'center'; c.direction = 'ltr';
  c.fillText('I360', bx + box / 2, mid + 0.5 * s);
  lead.skip(box + 11 * s);
  // the word mark is Latin and always reads left to right
  const wm = `700 ${20 * s}px ${face}`;
  c.font = wm; c.direction = 'ltr';
  const w1 = c.measureText('Industry').width, w2 = c.measureText('360°').width;
  const wx = info.rtl ? lead.at() - (w1 + w2) : lead.at();
  c.textAlign = 'left';
  c.fillStyle = '#ffffff'; c.fillText('Industry', wx, mid);
  c.fillStyle = AMBER; c.fillText('360°', wx + w1, mid);
  lead.skip(w1 + w2 + 14 * s);
  c.fillStyle = 'rgba(255,255,255,0.28)';
  c.fillRect(lead.at() - (info.rtl ? 1 : 0), mid - 11 * s, Math.max(1, s), 22 * s);
  lead.skip(14 * s);
  lead.text(info.plant, `600 ${15 * s}px ${face}`, '#ffffff', 9 * s);
  if (info.plant && info.title) lead.text('·', `600 ${15 * s}px ${face}`, 'rgba(255,255,255,0.55)', 9 * s, 'ltr');
  lead.text(info.title, `500 ${15 * s}px ${face}`, 'rgba(255,255,255,0.82)', 0);

  // what is shown and its hour, on the other side
  const tail = lay(info.rtl ? pad : W - pad, info.rtl ? 1 : -1);
  tail.text(info.time, `700 ${24 * s}px ${face}`, '#ffffff', 12 * s, 'ltr');
  tail.text(info.day, `500 ${14 * s}px ${face}`, 'rgba(255,255,255,0.85)', 14 * s);
  // the mode chip
  c.font = `600 ${12.5 * s}px ${face}`; c.direction = info.rtl ? 'rtl' : 'ltr';
  const lw = c.measureText(info.modeLabel).width;
  const chipW = lw + 30 * s, chipH = 24 * s;
  const cx = info.rtl ? tail.at() : tail.at() - chipW;
  c.fillStyle = 'rgba(255,255,255,0.13)';
  roundRect(c, cx, mid - chipH / 2, chipW, chipH, chipH / 2); c.fill();
  c.fillStyle = MODE_DOT[info.mode];
  c.beginPath(); c.arc(info.rtl ? cx + chipW - 12 * s : cx + 12 * s, mid, 4 * s, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#ffffff';
  if (info.rtl) { c.textAlign = 'right'; c.fillText(info.modeLabel, cx + chipW - 21 * s, mid + 0.5 * s); }
  else { c.textAlign = 'left'; c.fillText(info.modeLabel, cx + 21 * s, mid + 0.5 * s); }

  // the line under the band: how far through the replayed span the picture is; whole when live
  const lh = Math.max(2, 3 * s);
  c.fillStyle = 'rgba(255,255,255,0.20)';
  c.fillRect(0, B - lh, W, lh);
  const p = info.progress == null ? 1 : Math.max(0, Math.min(1, info.progress));
  c.fillStyle = AMBER;
  if (info.rtl) c.fillRect(W - W * p, B - lh, W * p, lh); else c.fillRect(0, B - lh, W * p, lh);
  c.restore();
}

// ─────────────────────────────────────────────────────────── the labels

const CLEAR = new Set(['rgba(0, 0, 0, 0)', 'transparent', '']);

/**
 * Paint what an HTML label shows onto the canvas: its boxes (fill, border,
 * outline, rounded corners) and its text, where the page laid them. Enough for
 * the chips of the twin; pictures and shadows are left out.
 */
function paintElement(c: CanvasRenderingContext2D, el: Element, ox: number, oy: number, alpha: number, range: Range) {
  if (!(el instanceof HTMLElement)) return;
  const cs = getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden') return;
  const op = parseFloat(cs.opacity);
  const a = alpha * (Number.isFinite(op) ? op : 1);
  if (a < 0.03) return;
  const r = el.getBoundingClientRect();
  const x = r.left - ox, y = r.top - oy, w = r.width, h = r.height;
  if (w > 0 && h > 0) {
    const radius = parseFloat(cs.borderTopLeftRadius) || 0;
    c.globalAlpha = a;
    if (!CLEAR.has(cs.backgroundColor)) { c.fillStyle = cs.backgroundColor; roundRect(c, x, y, w, h, radius); c.fill(); }
    const bw = parseFloat(cs.borderTopWidth) || 0;
    if (bw > 0 && cs.borderTopStyle !== 'none' && !CLEAR.has(cs.borderTopColor)) {
      c.strokeStyle = cs.borderTopColor; c.lineWidth = bw;
      roundRect(c, x + bw / 2, y + bw / 2, w - bw, h - bw, Math.max(0, radius - bw / 2)); c.stroke();
    }
    const ow = parseFloat(cs.outlineWidth) || 0;
    if (ow > 0 && cs.outlineStyle !== 'none' && !CLEAR.has(cs.outlineColor)) {
      const off = parseFloat(cs.outlineOffset) || 0;
      c.strokeStyle = cs.outlineColor; c.lineWidth = ow;
      c.setLineDash(cs.outlineStyle === 'dashed' ? [ow * 3, ow * 2] : []);
      roundRect(c, x - off - ow / 2, y - off - ow / 2, w + 2 * off + ow, h + 2 * off + ow, radius + off); c.stroke();
      c.setLineDash([]);
    }
  }
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.ELEMENT_NODE) { paintElement(c, node as Element, ox, oy, a, range); continue; }
    if (node.nodeType !== Node.TEXT_NODE) continue;
    const raw = node.nodeValue ?? '';
    const text = (cs.textTransform === 'uppercase' ? raw.toUpperCase() : raw).replace(/\s+/g, ' ').trim();
    if (!text) continue;
    range.selectNodeContents(node);
    const rects = range.getClientRects();
    if (!rects.length) continue;
    c.globalAlpha = a;
    c.fillStyle = cs.color;
    c.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    c.textBaseline = 'middle';
    c.textAlign = 'center';
    c.direction = cs.direction === 'rtl' ? 'rtl' : 'ltr';
    if (rects.length === 1) {
      const t = rects[0];
      c.fillText(text, t.left - ox + t.width / 2, t.top - oy + t.height / 2);
      continue;
    }
    // text that wrapped: fill each line of the page with the words that fit it
    const words = text.split(' ');
    for (let i = 0; i < rects.length && words.length; i++) {
      const t = rects[i];
      let line = words.shift()!;
      while (words.length && (i === rects.length - 1 || c.measureText(`${line} ${words[0]}`).width <= t.width + 1)) line += ` ${words.shift()}`;
      c.fillText(line, t.left - ox + t.width / 2, t.top - oy + t.height / 2);
    }
  }
}

/** The labels of the twin are HTML laid over the picture by its side: paint the ones on show, the far ones first. */
export function paintLabels(c: CanvasRenderingContext2D, canvas: HTMLCanvasElement, origin: DOMRect) {
  const parent = canvas.parentElement;
  if (!parent) return;
  const hosts: Array<{ el: HTMLElement; z: number }> = [];
  for (const el of Array.from(parent.children)) {
    if (el === canvas || !(el instanceof HTMLElement) || el.style.display === 'none' || el.style.pointerEvents !== 'none') continue;
    hosts.push({ el, z: Number(el.style.zIndex) || 0 });
  }
  hosts.sort((a, b) => a.z - b.z);
  const range = document.createRange();
  for (const { el } of hosts) paintElement(c, el, origin.left, origin.top, 1, range);
  c.globalAlpha = 1;
}

// ─────────────────────────────────────────────────────────── the composite

export interface ComposeOptions {
  /** the WebGL canvas of the twin */
  source: HTMLCanvasElement;
  size: RecordSize;
  info: () => BandInfo;
  /** the colour behind the picture, for the edges when the picture is not of the frame's shape */
  background: string;
  labels: boolean;
  /** a video has a fixed frame (Full HD or HD); a still picture keeps the shape of what is on screen */
  shape?: 'video' | 'picture';
}

/** The second canvas: the picture, its labels and the band. `draw` must run right after the 3D frame is drawn. */
export function composer(o: ComposeOptions) {
  const first = o.source.getBoundingClientRect();
  const v = o.shape === 'picture' ? videoSize(first.width, first.height, o.size) : videoFrame(o.size);
  const canvas = document.createElement('canvas');
  canvas.width = v.width; canvas.height = v.height;
  const c = canvas.getContext('2d', { alpha: false })!;
  const face = getComputedStyle(document.body).fontFamily || 'sans-serif';
  const draw = () => {
    const r = o.source.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const ph = v.height - v.band;
    const k = Math.min(v.width / r.width, ph / r.height);
    const dw = r.width * k, dh = r.height * k, dx = (v.width - dw) / 2, dy = v.band + (ph - dh) / 2;
    c.globalAlpha = 1;
    c.fillStyle = o.background;
    c.fillRect(0, v.band, v.width, ph);
    c.imageSmoothingQuality = 'high';
    c.drawImage(o.source, dx, dy, dw, dh);
    if (o.labels) {
      c.save();
      c.beginPath(); c.rect(dx, dy, dw, dh); c.clip();
      c.translate(dx, dy); c.scale(k, k);
      paintLabels(c, o.source, r);
      c.restore();
    }
    drawBand(c, v.width, v.band, o.info(), face);
  };
  return { canvas, draw, width: v.width, height: v.height, band: v.band };
}

// ─────────────────────────────────────────────────────────── recording

export interface Recorded { blob: Blob; ext: 'mp4' | 'webm'; seconds: number; width: number; height: number }

export interface Recording {
  /** seconds recorded so far */
  elapsed: () => number;
  stop: () => Promise<Recorded>;
  cancel: () => void;
  width: number; height: number; format: RecordFormat;
}

/**
 * Start recording the twin. Frames are taken right after the 3D picture is
 * drawn (the only moment a WebGL canvas can be copied), at most `fps` a second.
 * The recorder starts on the first of them, so the video never opens on an
 * empty picture.
 */
export function startRecording(o: ComposeOptions & { fps?: number; onLimit?: () => void }): Recording {
  const format = recordFormat();
  if (!format) throw new Error('This browser cannot record video');
  const fps = o.fps ?? 30;
  const comp = composer(o);
  const stream = comp.canvas.captureStream(fps);
  const rec = new MediaRecorder(stream, { mimeType: format.mime, videoBitsPerSecond: BITRATE[o.size] });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  let began = 0;
  let last = 0;
  let ended = false;
  let limit = false;
  const off = addAfterEffect((now) => {
    if (ended) return;
    if (now - last < 1000 / fps - 4) return;
    last = now;
    comp.draw();
    if (!began) {
      began = performance.now();
      // MP4 in one piece, so the recorder can write the length into it; WebM as it comes
      if (format.ext === 'mp4') rec.start(); else rec.start(1000);
    } else if (!limit && (performance.now() - began) / 1000 >= RECORD_LIMIT_S) { limit = true; o.onLimit?.(); }
  });
  const release = () => { ended = true; off(); stream.getTracks().forEach((t) => t.stop()); };
  const elapsed = () => (began ? (performance.now() - began) / 1000 : 0);
  return {
    width: comp.width, height: comp.height, format, elapsed,
    cancel: () => { if (ended) return; release(); try { if (rec.state !== 'inactive') rec.stop(); } catch { /* already stopped */ } },
    stop: () => new Promise<Recorded>((resolve, reject) => {
      if (ended) { reject(new Error('The recording has ended')); return; }
      if (!began || rec.state === 'inactive') { release(); reject(new Error('Nothing was recorded')); return; }
      const seconds = elapsed();
      rec.onerror = () => { release(); reject(new Error('The recording failed')); };
      rec.onstop = async () => {
        release();
        const raw = new Blob(chunks, { type: format.mime.split(';')[0] });
        if (!raw.size) { reject(new Error('Nothing was recorded')); return; }
        const blob = format.ext === 'mp4' ? await flattened(raw) : await withWebmDuration(raw, seconds * 1000);
        resolve({ blob, ext: format.ext, seconds, width: comp.width, height: comp.height });
      };
      rec.stop();
    }),
  };
}

/** One picture of the twin with its labels and the band, as a PNG. */
export function snapshot(o: ComposeOptions): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const comp = composer({ ...o, shape: 'picture' });
    // the picture can only be copied right after it is drawn: take the next frame
    const off = addAfterEffect(() => {
      off();
      comp.draw();
      comp.canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture could not be made'))), 'image/png');
    });
  });
}

// ─────────────────────────────────────────────────────────── the file

/** Hand a file to the browser's downloads. The address stays valid until `release` is called. */
export function saveBlob(blob: Blob, name: string): { url: string; release: () => void } {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  return { url, release: () => URL.revokeObjectURL(url) };
}
