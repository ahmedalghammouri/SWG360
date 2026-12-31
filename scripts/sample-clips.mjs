#!/usr/bin/env node
/**
 * Makes the sample camera clips of the demonstration plant:
 *
 *   apps/api/src/modules/setup/library/guide-media/clip-zone-intrusion.mp4
 *   apps/api/src/modules/setup/library/guide-media/clip-ppe-missing.mp4
 *   apps/api/src/modules/setup/library/guide-media/clip-vision-device.mp4
 *
 * The sample plant has no cameras behind it, so its safety alerts and vision
 * inspections carry these: short scenes made with an AI video generator (no
 * real place and no real person is in them), each marked as a generated
 * sample in its own picture, so none can be taken for footage of a real
 * plant. A real plant stores what its cameras send
 * (POST /safety/alerts/:id/clip).
 *
 * This script does not generate the scenes. It takes the three generated
 * source clips (kept outside the repository, about 8 MB each), follows what
 * moves in the two safety scenes against the still background, and draws on
 * every frame what a vision edge draws: the camera, the recording mark, the
 * restricted zone, the frame around the person or the device, the finding,
 * and the sample mark.
 *
 * The clips are committed. Run this only to change them:
 *
 *   node scripts/sample-clips.mjs --src DIR                  all three (DIR holds zone.mp4, ppe.mp4, vision.mp4)
 *   node scripts/sample-clips.mjs --src DIR --only zone      one of zone, ppe, vision
 *   node scripts/sample-clips.mjs --src DIR --still 5.2      PNG pictures of second 5.2 instead of videos (to look at a change)
 *   node scripts/sample-clips.mjs --src DIR --still 5.2 --mask   the same, with what the follower sees as moving
 *   node scripts/sample-clips.mjs --src DIR --out /tmp/x     another folder
 *
 * Needs Playwright (already in the repository) and ffmpeg on the PATH. The
 * bytes of the MP4 depend on the ffmpeg version, which is why CI does not
 * compare them.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const flag = (name) => process.argv.includes(name);
const only = arg('--only');
const still = arg('--still');
const mask = flag('--mask');
const srcDir = arg('--src');
const outDir = path.resolve(arg('--out') ?? path.join(root, 'apps/api/src/modules/setup/library/guide-media'));

const W = 960, H = 540, FPS = 24;
const FILES = { zone: 'clip-zone-intrusion.mp4', ppe: 'clip-ppe-missing.mp4', vision: 'clip-vision-device.mp4' };

if (!srcDir) {
  console.error('Give the folder of the generated source clips: --src DIR (it holds zone.mp4, ppe.mp4 and vision.mp4)');
  process.exit(2);
}

/** The page's code. It reads the frames of a source clip, follows what moves, and draws the overlays. No clock and no chance: the same sources give the same pictures. */
function compositor() {
  const W = 960, H = 540, FPS = 24;
  const FACE = '"DejaVu Sans", sans-serif';
  const MONO = '"DejaVu Sans Mono", monospace';
  const RED = '#dc2f3c', GREEN = '#15a34a', AMBER = '#d98a06';
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const ease = (x) => { const k = clamp(x); return k * k * (3 - 2 * k); };
  const lerp = (a, b, k) => a + (b - a) * k;
  const span = (t, a, b) => clamp((t - a) / (b - a));

  function rr(c, x, y, w, h, r) {
    const q = Math.max(0, Math.min(r, w / 2, h / 2));
    c.beginPath(); c.moveTo(x + q, y); c.arcTo(x + w, y, x + w, y + h, q); c.arcTo(x + w, y + h, x, y + h, q); c.arcTo(x, y + h, x, y, q); c.arcTo(x, y, x + w, y, q); c.closePath();
  }

  /** A detection frame: a thin rectangle with strong corners. */
  function corners(c, b, col, lw = 2.5) {
    const n = Math.min(16, b.w * 0.3, b.h * 0.3);
    c.strokeStyle = col; c.lineWidth = lw; c.lineCap = 'square';
    c.globalAlpha = 0.55; c.strokeRect(b.x, b.y, b.w, b.h); c.globalAlpha = 1;
    c.lineWidth = lw + 1.5;
    for (const [x, y, dx, dy] of [[b.x, b.y, 1, 1], [b.x + b.w, b.y, -1, 1], [b.x, b.y + b.h, 1, -1], [b.x + b.w, b.y + b.h, -1, -1]]) {
      c.beginPath(); c.moveTo(x + dx * n, y); c.lineTo(x, y); c.lineTo(x, y + dy * n); c.stroke();
    }
  }

  function tag(c, b, text, col, below = false) {
    c.font = `700 13px ${MONO}`;
    const w = c.measureText(text).width + 14, h = 21;
    const under = below || b.y - h - 4 < 100;
    const x = clamp(b.x - 2, 6, W - w - 6), y = Math.min(under ? b.y + b.h + 4 : b.y - h - 4, H - 76);
    c.fillStyle = col; rr(c, x, y, w, h, 3); c.fill();
    c.fillStyle = '#ffffff'; c.textAlign = 'left'; c.textBaseline = 'middle';
    c.fillText(text, x + 7, y + h / 2 + 0.5);
  }

  function banner(c, text, col, t, since, centre = W / 2) {
    if (since == null) return;
    const k = ease(span(t, since, since + 0.25));
    if (k <= 0) return;
    const pulse = 0.82 + 0.18 * Math.cos((t - since) * Math.PI * 2.2);
    c.font = `700 19px ${FACE}`;
    const w = c.measureText(text).width + 64, h = 40, x = centre - w / 2, y = lerp(30, 56, k);
    c.globalAlpha = k * pulse;
    c.fillStyle = col; rr(c, x, y, w, h, 8); c.fill();
    c.globalAlpha = k;
    c.fillStyle = '#ffffff'; c.textAlign = 'left'; c.textBaseline = 'middle';
    // a warning triangle
    c.beginPath(); c.moveTo(x + 26, y + 10); c.lineTo(x + 38, y + 30); c.lineTo(x + 14, y + 30); c.closePath(); c.fill();
    c.fillStyle = col; c.font = `700 14px ${FACE}`; c.textAlign = 'center'; c.fillText('!', x + 26, y + 23.5);
    c.fillStyle = '#ffffff'; c.font = `700 19px ${FACE}`; c.textAlign = 'left'; c.fillText(text, x + 48, y + h / 2 + 1);
    c.globalAlpha = 1;
  }

  /** What every camera view carries: the camera, the recording mark, and that this is a generated sample. */
  function chrome(c, t, code, name) {
    const v = c.createRadialGradient(W / 2, H / 2, H * 0.5, W / 2, H / 2, H * 1.05);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.28)');
    c.fillStyle = v; c.fillRect(0, 0, W, H);
    c.textBaseline = 'middle';
    c.font = `700 14px ${MONO}`;
    const w1 = c.measureText(code).width;
    c.font = `400 13px ${FACE}`;
    const w2 = c.measureText(name).width;
    c.fillStyle = 'rgba(8,13,20,0.62)'; rr(c, 12, 12, w1 + w2 + 34, 26, 5); c.fill();
    c.fillStyle = '#ffffff'; c.textAlign = 'left';
    c.font = `700 14px ${MONO}`; c.fillText(code, 22, 25.5);
    c.fillStyle = 'rgba(255,255,255,0.82)'; c.font = `400 13px ${FACE}`; c.fillText(name, 22 + w1 + 10, 25.5);
    // recording mark and the second of the clip
    const mm = String(Math.floor(t / 60)).padStart(2, '0'), ss = String(Math.floor(t % 60)).padStart(2, '0'), ff = String(Math.floor((t % 1) * FPS + 1e-6)).padStart(2, '0');
    const clock = `${mm}:${ss}:${ff}`;
    c.font = `700 13px ${MONO}`;
    const wc = c.measureText(clock).width;
    c.fillStyle = 'rgba(8,13,20,0.62)'; rr(c, W - wc - 84, 12, wc + 72, 26, 5); c.fill();
    if (t % 1 < 0.6) { c.fillStyle = '#ef4444'; c.beginPath(); c.arc(W - wc - 70, 25, 5, 0, Math.PI * 2); c.fill(); }
    c.fillStyle = '#ffffff'; c.fillText('REC', W - wc - 60, 25.5);
    c.fillStyle = 'rgba(255,255,255,0.86)'; c.fillText(clock, W - wc - 22, 25.5);
    // the sample mark, in both languages, part of the picture so it travels with every copy
    const en = 'SAMPLE · AI-generated scene, not real footage', ar = 'عيّنة: مشهد مولَّد بالذكاء الاصطناعي وليس تصويراً حقيقياً';
    c.font = `700 12.5px ${FACE}`;
    const we = c.measureText(en).width;
    c.font = `700 13.5px ${FACE}`;
    c.direction = 'rtl';
    const wa = c.measureText(ar).width;
    c.direction = 'ltr';
    const bw = we + wa + 52, bx = 12, by = H - 40;
    c.fillStyle = 'rgba(8,13,20,0.74)'; rr(c, bx, by, bw, 28, 5); c.fill();
    c.strokeStyle = '#f5b800'; c.lineWidth = 1.5; rr(c, bx + 0.75, by + 0.75, bw - 1.5, 26.5, 5); c.stroke();
    c.fillStyle = '#f5b800'; c.font = `700 12.5px ${FACE}`; c.textAlign = 'left'; c.fillText(en, bx + 12, by + 14.5);
    c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(bx + we + 25, by + 7, 1, 14);
    c.fillStyle = '#f5b800'; c.font = `700 13.5px ${FACE}`; c.direction = 'rtl'; c.textAlign = 'right'; c.fillText(ar, bx + bw - 12, by + 14);
    c.direction = 'ltr';
  }

  function inside(poly, x, y) {
    let on = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) on = !on;
    }
    return on;
  }

  // ═══════════════════════════════════════════ following what moves

  /** The follower works on a quarter of the picture: enough for a person, and it averages the camera noise away. */
  const AW = W / 4, AH = H / 4, K = 4;
  const small = new OffscreenCanvas(AW, AH).getContext('2d', { willReadFrequently: true });
  small.imageSmoothingQuality = 'high';

  async function bitmap(name, i) {
    const r = await fetch(`/f/${name}/${i}`);
    if (!r.ok) throw new Error(`frame ${i} of ${name} is missing`);
    return createImageBitmap(await r.blob());
  }
  async function reduced(name, i) {
    const b = await bitmap(name, i);
    small.drawImage(b, 0, 0, AW, AH);
    b.close();
    return small.getImageData(0, 0, AW, AH).data;
  }

  /** The still scene: each point's median over frames spread across the clip, so somebody passing leaves no trace. */
  async function background(name, count) {
    const n = Math.min(count, 31), picks = [];
    for (let k = 0; k < n; k++) picks.push(await reduced(name, Math.round((k * (count - 1)) / (n - 1))));
    const bg = new Uint8ClampedArray(AW * AH * 4), v = new Uint8Array(n);
    for (let p = 0; p < bg.length; p++) {
      if (p % 4 === 3) { bg[p] = 255; continue; }
      for (let k = 0; k < n; k++) v[k] = picks[k][p];
      v.sort();
      bg[p] = v[n >> 1];
    }
    return bg;
  }

  /** What differs from the still scene in one frame: the largest connected thing, its frame and the frame of its top (the head). */
  function moving(px, bg, threshold) {
    const raw = new Uint8Array(AW * AH);
    for (let i = 0, p = 0; i < raw.length; i++, p += 4) {
      const d = Math.abs(px[p] - bg[p]) + Math.abs(px[p + 1] - bg[p + 1]) + Math.abs(px[p + 2] - bg[p + 2]);
      if (d <= threshold) continue;
      // a shadow or a reflection on a polished floor is the floor itself, a little darker and of the same colour: not the person
      const r = (px[p] + 1) / (bg[p] + 1), g = (px[p + 1] + 1) / (bg[p + 1] + 1), b = (px[p + 2] + 1) / (bg[p + 2] + 1);
      const lo = Math.min(r, g, b), hi = Math.max(r, g, b);
      if (lo >= 0.68 && hi <= 1.02 && hi - lo <= 0.09) continue;
      raw[i] = 1;
    }
    // single points are noise: keep a point that has at least three moving neighbours
    const kept = new Uint8Array(raw.length);
    for (let y = 1; y < AH - 1; y++) for (let x = 1; x < AW - 1; x++) {
      const i = y * AW + x;
      if (!raw[i]) continue;
      let nb = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) nb += raw[i + dy * AW + dx];
      if (nb >= 4) kept[i] = 1;
    }
    // a grey overall on a grey floor comes in pieces: join what is two points apart, then take the largest piece
    const wide = new Uint8Array(raw.length), R = 2;
    for (let y = 0; y < AH; y++) for (let x = 0; x < AW; x++) {
      if (!kept[y * AW + x]) continue;
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const yy = y + dy, xx = x + dx;
        if (yy >= 0 && yy < AH && xx >= 0 && xx < AW) wide[yy * AW + xx] = 1;
      }
    }
    const label = new Int32Array(raw.length), stack = new Int32Array(raw.length);
    let best = 0, bestArea = 0, next = 0;
    for (let s = 0; s < wide.length; s++) {
      if (!wide[s] || label[s]) continue;
      next++;
      let top = 0, area = 0;
      stack[top++] = s; label[s] = next;
      while (top) {
        const i = stack[--top], x = i % AW, y = (i / AW) | 0;
        if (kept[i]) area++;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const yy = y + dy, xx = x + dx;
          if (yy < 0 || yy >= AH || xx < 0 || xx >= AW) continue;
          const j = yy * AW + xx;
          if (wide[j] && !label[j]) { label[j] = next; stack[top++] = j; }
        }
      }
      if (area > bestArea) { bestArea = area; best = next; }
    }
    if (bestArea < 28) return { kept, box: null };
    let x0 = AW, y0 = AH, x1 = -1, y1 = -1;
    for (let i = 0; i < kept.length; i++) {
      if (!kept[i] || label[i] !== best) continue;
      const x = i % AW, y = (i / AW) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    // the head: the top sixth of the figure
    const cut = y0 + Math.max(2, Math.round((y1 - y0 + 1) / 6));
    let hx0 = AW, hx1 = -1;
    for (let y = y0; y <= cut; y++) for (let x = x0; x <= x1; x++) {
      const i = y * AW + x;
      if (kept[i] && label[i] === best) { if (x < hx0) hx0 = x; if (x > hx1) hx1 = x; }
    }
    const box = { x: x0 * K, y: y0 * K, w: (x1 - x0 + 1) * K, h: (y1 - y0 + 1) * K };
    const head = hx1 >= hx0 ? { x: hx0 * K, y: y0 * K, w: (hx1 - hx0 + 1) * K, h: (cut - y0 + 1) * K } : null;
    return { kept, box, head, area: bestArea };
  }

  const blend = (a, b, k) => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), w: lerp(a.w, b.w, k), h: lerp(a.h, b.h, k) });

  /** One pass over the clip: where the person is in every frame, steadied so the frame does not tremble. */
  async function follow(name, count, clip) {
    const bg = await background(name, count);
    const track = [], masks = [];
    let box = null, head = null, lost = 0;
    for (let i = 0; i < count; i++) {
      const m = moving(await reduced(name, i), bg, clip.threshold);
      masks.push(m.kept);
      if (m.box) {
        box = box ? blend(box, m.box, 0.5) : m.box;
        if (m.head) head = head ? blend(head, m.head, 0.4) : m.head;
        lost = 0;
      } else if (box && ++lost > 10) { box = null; head = null; }
      track.push(box ? { box: { ...box }, head: head ? { ...head } : null } : null);
    }
    return { track, masks };
  }

  // ═══════════════════════════════════════════ the three scenes

  const CLIPS = {
    // 1. somebody walks across the floor line into the high-voltage test area
    zone: {
      follows: true, threshold: 46, code: 'CAM-HVT-01', name: 'HV cage entrance',
      // the floor of the test area: from the striped line on the left to the foot of the cubicles
      area: [[262, 190], [330, 173], [455, 150], [760, 402], [722, 540], [527, 540], [430, 430], [350, 320], [300, 250]],
      prepare(st) {
        // the alert starts when the feet have been inside for three frames
        let run = 0;
        st.since = null;
        st.in = st.track.map((tr) => {
          const on = !!tr && inside(this.area, tr.box.x + tr.box.w / 2, tr.box.y + tr.box.h - 6);
          run = on ? run + 1 : 0;
          return run >= 3;
        });
        const first = st.in.indexOf(true);
        if (first >= 0) st.since = first / FPS;
      },
      draw(c, t, i, st) {
        const on = st.since != null && t >= st.since;
        c.beginPath();
        this.area.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y)));
        c.closePath();
        c.fillStyle = `rgba(220,47,60,${on ? 0.17 : 0.07})`; c.fill();
        c.setLineDash([9, 6]); c.strokeStyle = RED; c.lineWidth = 2; c.stroke(); c.setLineDash([]);
        c.font = `700 12px ${MONO}`;
        const zl = 'ZONE: HV test cage (restricted)', zw = c.measureText(zl).width + 14;
        c.fillStyle = RED; rr(c, 536, 478, zw, 20, 3); c.fill();
        c.fillStyle = '#ffffff'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(zl, 543, 488.5);
        const tr = st.track[i];
        if (tr) {
          corners(c, tr.box, on ? RED : AMBER);
          tag(c, tr.box, on ? 'person 0.89 · in restricted zone' : 'person 0.89', on ? RED : AMBER);
        }
        banner(c, 'ZONE INTRUSION · no permit in force', RED, t, st.since);
      },
    },
    // 2. somebody on the shop floor with no hard hat
    ppe: {
      follows: true, threshold: 46, code: 'CAM-HVT-02', name: 'HV cage overview',
      prepare(st) {
        // near enough to tell: the figure is at least 70 points tall for half a second
        let run = 0;
        st.since = null;
        for (let i = 0; i < st.track.length && st.since == null; i++) {
          run = st.track[i] && st.track[i].box.h >= 70 ? run + 1 : 0;
          if (run >= FPS / 2) st.since = i / FPS;
        }
      },
      draw(c, t, i, st) {
        const tr = st.track[i], on = st.since != null && t >= st.since;
        if (tr) {
          corners(c, tr.box, on ? RED : AMBER);
          if (on && tr.head) {
            const hd = { x: tr.head.x - 5, y: tr.head.y - 6, w: tr.head.w + 10, h: tr.head.h + 8 };
            c.setLineDash([5, 4]); c.strokeStyle = '#ffffff'; c.lineWidth = 2; c.strokeRect(hd.x, hd.y, hd.w, hd.h); c.setLineDash([]);
          }
          tag(c, tr.box, on ? 'person 0.93 · NO hard hat' : 'person 0.93', on ? RED : AMBER);
        }
        // to the right of the aisle, so it never covers the person walking down it
        banner(c, 'PPE MISSING · hard hat', RED, t, st.since, 596);
      },
    },
    // 3. the camera of the QC bench checks the devices of a low-voltage compartment
    vision: {
      follows: false, code: 'CAM-QC-01', name: 'QC bench',
      // the devices of the middle rail, left to right: [x, y, w, h, designation]
      devices: [[148, 238, 44, 72, '-Q1'], [298, 238, 60, 72, '-Q2'], [427, 238, 80, 72, '-Q3'], [674, 238, 46, 72, '-Q4'], [734, 238, 62, 72, '-Q5']],
      prepare() {},
      draw(c, t) {
        // the check passes over the rail once, left to right, and each device is judged as it is reached
        const sweep = lerp(120, 830, ease(span(t, 0.4, 2.0)));
        if (t > 0.4 && t < 2.1) {
          const g = c.createLinearGradient(sweep - 46, 0, sweep, 0);
          g.addColorStop(0, 'rgba(56,189,248,0)'); g.addColorStop(1, 'rgba(56,189,248,0.30)');
          c.fillStyle = g; c.fillRect(sweep - 46, 222, 46, 104);
          c.fillStyle = 'rgba(56,189,248,0.95)'; c.fillRect(sweep - 1, 218, 2, 112);
        }
        for (const [x, y, w, h, des] of this.devices) {
          if (sweep < x + w) continue;
          const b = { x: x - 4, y: y - 4, w: w + 8, h: h + 8 };
          if (des === '-Q2') { corners(c, b, GREEN); tag(c, b, 'Device present -Q2 97%', GREEN); }
          else if (des === '-Q3') { corners(c, b, RED); tag(c, b, 'Label missing -Q3 81%', RED, true); }
          else {
            // present and labelled: a tick above the device
            c.strokeStyle = GREEN; c.lineWidth = 3; c.lineCap = 'round'; c.lineJoin = 'round';
            c.beginPath(); c.moveTo(x + w / 2 - 8, y - 14); c.lineTo(x + w / 2 - 2, y - 8); c.lineTo(x + w / 2 + 9, y - 21); c.stroke();
          }
        }
      },
    },
  };

  const cv = document.getElementById('c');
  const c = cv.getContext('2d');
  const state = {};

  /** Read a clip once: how many frames, where the person is, when the alert starts. */
  window.prepare = async (name, count) => {
    const clip = CLIPS[name], st = { count, track: [], masks: [] };
    if (clip.follows) Object.assign(st, await follow(name, count, clip));
    clip.prepare(st);
    state[name] = st;
    return { followed: st.track.filter(Boolean).length, since: st.since ?? null };
  };

  /** One finished frame as a PNG. */
  window.frame = async (name, i, showMask) => {
    const clip = CLIPS[name], st = state[name], t = i / FPS;
    const b = await bitmap(name, i);
    c.save();
    c.drawImage(b, 0, 0, W, H);
    b.close();
    if (showMask && st.masks[i]) {
      c.fillStyle = 'rgba(255,0,200,0.55)';
      for (let p = 0; p < st.masks[i].length; p++) if (st.masks[i][p]) c.fillRect((p % AW) * K, ((p / AW) | 0) * K, K, K);
    }
    clip.draw(c, t, i, st);
    chrome(c, t, clip.code, clip.name);
    c.restore();
    return cv.toDataURL('image/png').slice(22);
  };
}

function ffmpeg(args) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['ignore', 'inherit', 'inherit'] });
  if (r.status !== 0) throw new Error(`ffmpeg ended with ${r.status}`);
}

function encode(file) {
  const ff = spawn('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-c:v', 'png', '-framerate', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-preset', 'veryslow', '-crf', '27', '-g', String(FPS * 2),
    '-movflags', '+faststart', '-an', '-metadata', 'title=Sample clip (AI-generated scene, not real footage)', file,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((resolve, reject) => { ff.on('error', reject); ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg ended with ${code}`)))); });
  return { write: (buf) => new Promise((resolve) => (ff.stdin.write(buf) ? resolve() : ff.stdin.once('drain', resolve))), end: () => { ff.stdin.end(); return done; } };
}

const names = Object.keys(FILES).filter((n) => !only || only === n);
const work = mkdtempSync(path.join(os.tmpdir(), 'sample-clips-'));
const counts = {};
try {
  // the frames of each source, at the size and rate of the finished clip
  for (const name of names) {
    const src = path.join(path.resolve(srcDir), `${name}.mp4`);
    if (!existsSync(src)) throw new Error(`${src} is missing`);
    mkdirSync(path.join(work, name));
    ffmpeg(['-i', src, '-vf', `fps=${FPS},scale=${W}:-2:flags=lanczos,crop=${W}:${H}`, '-q:v', '2', path.join(work, name, '%04d.jpg')]);
    counts[name] = readdirSync(path.join(work, name)).length;
  }

  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  // the page and its frames come from one made-up origin, so the canvas can be read back
  await page.route('http://clips.local/**', (route) => {
    const m = /\/f\/([a-z]+)\/(\d+)$/.exec(new URL(route.request().url()).pathname);
    if (!m) return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><body style="margin:0;background:#000"><canvas id="c" width="${W}" height="${H}"></canvas></body></html>` });
    const file = path.join(work, m[1], `${String(Number(m[2]) + 1).padStart(4, '0')}.jpg`);
    return existsSync(file) ? route.fulfill({ contentType: 'image/jpeg', body: readFileSync(file) }) : route.fulfill({ status: 404, body: '' });
  });
  await page.goto('http://clips.local/');
  await page.evaluate(`(${compositor.toString()})()`);
  await page.evaluate(() => document.fonts.ready);
  mkdirSync(outDir, { recursive: true });

  for (const name of names) {
    const info = await page.evaluate(([n, k]) => window.prepare(n, k), [name, counts[name]]);
    const seconds = counts[name] / FPS;
    if (still != null) {
      const i = Math.min(counts[name] - 1, Math.max(0, Math.round(Number(still) * FPS)));
      const file = path.join(outDir, `${name}-${String(still).replace('.', '_')}.png`);
      writeFileSync(file, Buffer.from(await page.evaluate(([n, k, m]) => window.frame(n, k, m), [name, i, mask]), 'base64'));
      console.log(`picture   ${file}  (followed in ${info.followed} of ${counts[name]} frames, alert from ${info.since ?? 'the start'} s)`);
      continue;
    }
    const file = path.join(outDir, FILES[name]);
    const out = encode(file);
    for (let i = 0; i < counts[name]; i++) await out.write(Buffer.from(await page.evaluate(([n, k]) => window.frame(n, k, false), [name, i]), 'base64'));
    await out.end();
    console.log(`written   ${path.relative(root, file)}  ${counts[name]} frames, ${seconds.toFixed(2)} s (followed in ${info.followed} frames, alert from ${info.since ?? 'the start'} s)`);
  }
  await browser.close();
} finally {
  rmSync(work, { recursive: true, force: true });
}
