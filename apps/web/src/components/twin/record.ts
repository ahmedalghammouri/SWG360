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
 * the shape of what is on screen. The making of the file is in
 * video/compose.ts, shared with the export of a camera clip; here is what
 * belongs to the twin: its labels, its frame sizes, and the moment a 3D frame
 * can be copied.
 */
import { addAfterEffect } from '@react-three/fiber';

import { composer as compose, roundRect, startRecording as record, type BandInfo, type Drive, type Recording } from '@/components/video/compose';
import { videoFrame, videoSize, type RecordSize } from './record-file';

export { RECORD_LIMIT_S, recordFormat, saveBlob, type BandInfo, type Recorded, type RecordFormat, type Recording } from '@/components/video/compose';
export { recordName, viewfinder, type RecordSize } from './record-file';

/** Bits a second: enough for sharp labels on a picture that mostly stands still. */
const BITRATE: Record<RecordSize, number> = { 720: 4_000_000, 1080: 8_000_000 };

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

/** What the shared composer needs to draw the twin: its frame, its size on the page, and its labels over it. */
function twinOptions(o: ComposeOptions) {
  const first = o.source.getBoundingClientRect();
  const v = o.shape === 'picture' ? videoSize(first.width, first.height, o.size) : videoFrame(o.size);
  return {
    source: o.source,
    sourceSize: () => { const r = o.source.getBoundingClientRect(); return { width: r.width, height: r.height }; },
    frame: { width: v.width, height: v.height, band: v.band, foot: 0 },
    info: o.info,
    background: o.background,
    overlay: o.labels ? (c: CanvasRenderingContext2D) => paintLabels(c, o.source, o.source.getBoundingClientRect()) : undefined,
  };
}

/** The second canvas: the picture, its labels and the band. `draw` must run right after the 3D frame is drawn. */
export function composer(o: ComposeOptions) {
  return compose(twinOptions(o));
}

/** The 3D picture can be copied only right after a frame is drawn: that is when it ticks. */
const afterFrame: Drive = (tick) => addAfterEffect((now) => { tick(now); });

/**
 * Start recording the twin. Frames are taken right after the 3D picture is
 * drawn, at most `fps` a second. The recorder starts on the first of them, so
 * the video never opens on an empty picture.
 */
export function startRecording(o: ComposeOptions & { fps?: number; onLimit?: () => void }): Recording {
  return record({ ...twinOptions(o), drive: afterFrame, bitrate: BITRATE[o.size], fps: o.fps, onLimit: o.onLimit });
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
