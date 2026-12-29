/**
 * A video made in the browser from a picture that moves: the 3D picture of the
 * digital twin, or a camera clip being played.
 *
 * Every frame of the source is copied onto a second canvas under a band that
 * carries the brand, the plant, what is shown and the day and the hour of the
 * picture; a strip under the picture can carry who took the video out and
 * when. That canvas is what is recorded, so the file holds the picture and
 * these words and nothing else of the page.
 *
 * The file is MP4 (H.264) where the browser can write it, WebM otherwise;
 * twin/record-file.ts makes either open in any player. Nothing is uploaded:
 * the video is made and saved on the reader's computer.
 *
 * This file knows nothing of the 3D engine, so a page that only exports a
 * camera clip does not load it.
 */
import { flattened, withWebmDuration } from '@/components/twin/record-file';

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

/** A recording stops by itself here, so a forgotten one cannot fill the memory of the computer. */
export const RECORD_LIMIT_S = 300;

// ─────────────────────────────────────────────────────────── the band

export interface BandInfo {
  plant: string;
  title: string;
  mode: 'live' | 'replay' | 'forecast' | 'camera';
  modeLabel: string;
  day: string;
  time: string;
  /** how far through the replayed span or the clip the picture is, 0 to 1; null when live */
  progress: number | null;
  rtl: boolean;
}

/** The strip under the picture of an exported clip: where it was taken, and who took it out and when. */
export interface FootInfo { lead: string; tail: string; rtl: boolean }

const GREEN = '#0B5134';
const AMBER = '#F5B800';
const MODE_DOT: Record<BandInfo['mode'], string> = { live: '#34d399', replay: '#fbbf24', forecast: '#a5b4fc', camera: '#f87171' };

export function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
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

/** The strip under the picture: two short lines of words, one at each end, cut with an ellipsis when the frame is narrow. */
export function drawFoot(c: CanvasRenderingContext2D, W: number, top: number, F: number, info: FootInfo, face: string) {
  const s = F / 30;
  const pad = 18 * s;
  const mid = top + F / 2 + 0.5 * s;
  c.save();
  c.globalAlpha = 1;
  c.fillStyle = '#07261a';
  c.fillRect(0, top, W, F);
  c.fillStyle = 'rgba(255,255,255,0.14)';
  c.fillRect(0, top, W, Math.max(1, s));
  c.textBaseline = 'middle';
  c.font = `500 ${12.5 * s}px ${face}`;
  c.direction = info.rtl ? 'rtl' : 'ltr';
  const fit = (t: string, max: number) => {
    if (c.measureText(t).width <= max) return t;
    let cutAt = t.length;
    while (cutAt > 1 && c.measureText(`${t.slice(0, cutAt)}…`).width > max) cutAt--;
    return `${t.slice(0, cutAt)}…`;
  };
  const room = W - pad * 2;
  const tail = fit(info.tail, room * 0.55);
  const lead = fit(info.lead, room - c.measureText(tail).width - 24 * s);
  c.fillStyle = 'rgba(255,255,255,0.92)';
  c.textAlign = info.rtl ? 'right' : 'left';
  c.fillText(lead, info.rtl ? W - pad : pad, mid);
  c.fillStyle = 'rgba(255,255,255,0.72)';
  c.textAlign = info.rtl ? 'left' : 'right';
  c.fillText(tail, info.rtl ? pad : W - pad, mid);
  c.restore();
}

// ─────────────────────────────────────────────────────────── the composite

/** The size of the video and of the parts of it that carry words: the band above the picture, the strip under it (0 for none). */
export interface Frame { width: number; height: number; band: number; foot: number }

export interface ComposeOptions {
  /** what moves: the canvas of the 3D picture, or a video that is playing */
  source: HTMLCanvasElement | HTMLVideoElement;
  /** the size the source is laid out at; what `overlay` draws is in these units */
  sourceSize: () => { width: number; height: number };
  frame: Frame;
  info: () => BandInfo;
  foot?: () => FootInfo;
  /** the colour behind the picture, for the edges when the picture is not of the frame's shape */
  background: string;
  /** drawn over the picture, in the units of `sourceSize`: the labels of the twin */
  overlay?: (c: CanvasRenderingContext2D) => void;
}

/** The second canvas: the picture, what is drawn over it, the band and the strip. `draw` copies the source as it is at that moment. */
export function composer(o: ComposeOptions) {
  const v = o.frame;
  const canvas = document.createElement('canvas');
  canvas.width = v.width; canvas.height = v.height;
  const c = canvas.getContext('2d', { alpha: false })!;
  const face = getComputedStyle(document.body).fontFamily || 'sans-serif';
  const draw = () => {
    const r = o.sourceSize();
    if (!r.width || !r.height) return;
    const ph = v.height - v.band - v.foot;
    const k = Math.min(v.width / r.width, ph / r.height);
    const dw = r.width * k, dh = r.height * k, dx = (v.width - dw) / 2, dy = v.band + (ph - dh) / 2;
    c.globalAlpha = 1;
    c.fillStyle = o.background;
    c.fillRect(0, v.band, v.width, ph);
    c.imageSmoothingQuality = 'high';
    c.drawImage(o.source, dx, dy, dw, dh);
    if (o.overlay) {
      c.save();
      c.beginPath(); c.rect(dx, dy, dw, dh); c.clip();
      c.translate(dx, dy); c.scale(k, k);
      o.overlay(c);
      c.restore();
    }
    drawBand(c, v.width, v.band, o.info(), face);
    if (v.foot && o.foot) drawFoot(c, v.width, v.height - v.foot, v.foot, o.foot(), face);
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
 * What tells the recorder that the source has a new picture: it is given the
 * recorder's `tick` and returns how to stop. The 3D picture ticks right after
 * each frame it draws (the only moment a WebGL canvas can be copied); a video
 * ticks on each of its own frames.
 */
export type Drive = (tick: (now: number) => void) => () => void;

/** A video that is playing drives the recorder with its own frames, or with the screen's where the browser cannot say. */
export function videoDrive(video: HTMLVideoElement): Drive {
  return (tick) => {
    let on = true;
    let id = 0;
    const own = typeof video.requestVideoFrameCallback === 'function';
    const loop = (now: number) => {
      if (!on) return;
      tick(now);
      id = own ? video.requestVideoFrameCallback(loop) : requestAnimationFrame(loop);
    };
    id = own ? video.requestVideoFrameCallback(loop) : requestAnimationFrame(loop);
    return () => {
      on = false;
      if (own) video.cancelVideoFrameCallback(id); else cancelAnimationFrame(id);
    };
  };
}

/**
 * Start recording. Frames are taken when the source says it has one, at most
 * `fps` a second. The recorder starts on the first of them, so the video never
 * opens on an empty picture.
 */
export function startRecording(o: ComposeOptions & { drive: Drive; bitrate: number; fps?: number; onLimit?: () => void }): Recording {
  const format = recordFormat();
  if (!format) throw new Error('This browser cannot record video');
  const fps = o.fps ?? 30;
  const comp = composer(o);
  const stream = comp.canvas.captureStream(fps);
  const rec = new MediaRecorder(stream, { mimeType: format.mime, videoBitsPerSecond: o.bitrate });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  let began = 0;
  let last = 0;
  let ended = false;
  let limit = false;
  const off = o.drive((now) => {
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

// ─────────────────────────────────────────────────────────── the file

/** Hand a file to the browser's downloads. The address stays valid until `release` is called. */
export function saveBlob(blob: Blob, name: string): { url: string; release: () => void } {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  return { url, release: () => URL.revokeObjectURL(url) };
}
