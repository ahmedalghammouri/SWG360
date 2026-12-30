#!/usr/bin/env node
/**
 * Makes the sample camera clips of the demonstration plant:
 *
 *   apps/api/src/modules/setup/library/guide-media/clip-zone-intrusion.mp4
 *   apps/api/src/modules/setup/library/guide-media/clip-ppe-missing.mp4
 *   apps/api/src/modules/setup/library/guide-media/clip-vision-device.mp4
 *
 * The sample plant has no cameras behind it, so its safety alerts and vision
 * inspections carry these: short DRAWN camera views, each marked as a sample
 * in its own picture, so none can be taken for footage of a real place. A real
 * plant stores what its cameras send (POST /safety/alerts/:id/clip).
 *
 * The clips are committed. Run this only to change them:
 *
 *   node scripts/sample-clips.mjs                 all three
 *   node scripts/sample-clips.mjs --only zone     one of zone, ppe, vision
 *   node scripts/sample-clips.mjs --still 5.2     PNG pictures of second 5.2 instead of videos (to look at a change)
 *   node scripts/sample-clips.mjs --out /tmp/x    another folder
 *
 * Needs Playwright (already in the repository) and ffmpeg on the PATH. Every
 * frame is drawn on a canvas and sent to ffmpeg as a PNG, so the same script
 * gives the same pictures on any machine; the bytes of the MP4 depend on the
 * ffmpeg version, which is why CI does not compare them.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const only = arg('--only');
const still = arg('--still');
const outDir = path.resolve(arg('--out') ?? path.join(root, 'apps/api/src/modules/setup/library/guide-media'));

const W = 960, H = 540, FPS = 25;
const FILES = { zone: 'clip-zone-intrusion.mp4', ppe: 'clip-ppe-missing.mp4', vision: 'clip-vision-device.mp4' };

/** The drawing code, run in the page. Everything is a function of the second `t` of the clip: no clock, no chance. */
function scenes() {
  const W = 960, H = 540;
  const FACE = '"DejaVu Sans", sans-serif';
  const MONO = '"DejaVu Sans Mono", monospace';
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const ease = (x) => { const k = clamp(x); return k * k * (3 - 2 * k); };
  const lerp = (a, b, k) => a + (b - a) * k;
  const span = (t, a, b) => clamp((t - a) / (b - a));

  function rr(c, x, y, w, h, r) {
    const q = Math.max(0, Math.min(r, w / 2, h / 2));
    c.beginPath(); c.moveTo(x + q, y); c.arcTo(x + w, y, x + w, y + h, q); c.arcTo(x + w, y + h, x, y + h, q); c.arcTo(x, y + h, x, y, q); c.arcTo(x, y, x + w, y, q); c.closePath();
  }

  // ── a camera looking down at a floor: x to the right, y away from the camera, z up, in metres
  function camera({ height, pitch, focal, x = 0, back = 0 }) {
    const th = (pitch * Math.PI) / 180, cs = Math.cos(th), sn = Math.sin(th);
    const p = (X, Y, Z = 0) => {
      const dx = X - x, dy = Y + back, dz = Z - height;
      const depth = dy * cs - dz * sn;
      const up = dy * sn + dz * cs;
      const k = focal / Math.max(0.2, depth);
      return { x: W / 2 + dx * k, y: H / 2 - up * k, k, depth };
    };
    return { p, x };
  }

  function quad(c, pts, fill, stroke, lw = 1) {
    c.beginPath(); pts.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y))); c.closePath();
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
  }

  /** A box standing on the floor: its top, the face towards the camera and the side the camera sees. */
  function box(c, cam, [x0, y0, x1, y1], h, col, z0 = 0) {
    const P = cam.p;
    const side = cam.x < x0 ? [P(x0, y0, z0), P(x0, y1, z0), P(x0, y1, h), P(x0, y0, h)] : cam.x > x1 ? [P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, h), P(x1, y0, h)] : null;
    if (side) quad(c, side, col.side, col.edge, 1);
    quad(c, [P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, h), P(x0, y0, h)], col.front, col.edge, 1);
    quad(c, [P(x0, y0, h), P(x1, y0, h), P(x1, y1, h), P(x0, y1, h)], col.top, col.edge, 1);
  }

  const STEEL = { top: '#e9ecef', front: '#cfd5db', side: '#b3bbc4', edge: 'rgba(60,70,82,0.55)' };
  const DARK = { top: '#5d6975', front: '#46515c', side: '#394450', edge: 'rgba(20,26,33,0.6)' };

  /** A cubicle of the line under test: a steel box with a door, a small window and a handle on the face towards the camera. */
  function cubicle(c, cam, x0, y0, w, d, h) {
    box(c, cam, [x0, y0, x0 + w, y0 + d], h, STEEL);
    const P = cam.p;
    const a = P(x0 + w * 0.12, y0, h * 0.93), b = P(x0 + w * 0.88, y0, h * 0.93), e = P(x0 + w * 0.88, y0, h * 0.07), f = P(x0 + w * 0.12, y0, h * 0.07);
    quad(c, [a, b, e, f], null, 'rgba(60,70,82,0.45)', 1);
    quad(c, [P(x0 + w * 0.3, y0, h * 0.8), P(x0 + w * 0.7, y0, h * 0.8), P(x0 + w * 0.7, y0, h * 0.66), P(x0 + w * 0.3, y0, h * 0.66)], '#2c3742', 'rgba(20,26,33,0.6)', 1);
    const h1 = P(x0 + w * 0.8, y0, h * 0.5), h2 = P(x0 + w * 0.8, y0, h * 0.4);
    c.strokeStyle = '#39434e'; c.lineWidth = Math.max(1.5, a.k * 0.03); c.lineCap = 'round';
    c.beginPath(); c.moveTo(h1.x, h1.y); c.lineTo(h2.x, h2.y); c.stroke();
  }

  /** A run of mesh fence between two points on the floor: posts, rails and a mesh the eye sees through. */
  function fence(c, cam, x0, y0, x1, y1, h = 2.2) {
    const P = cam.p;
    const len = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(1, Math.round(len / 2));
    const at = (k, z) => P(lerp(x0, x1, k), lerp(y0, y1, k), z);
    quad(c, [at(0, 0.1), at(1, 0.1), at(1, h), at(0, h)], 'rgba(86,98,110,0.16)');
    c.save();
    c.beginPath(); [at(0, 0.1), at(1, 0.1), at(1, h), at(0, h)].forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y))); c.closePath(); c.clip();
    c.strokeStyle = 'rgba(52,62,74,0.34)'; c.lineWidth = 1;
    const m = Math.round(len / 0.22);
    for (let i = -Math.round(h / 0.22); i <= m; i++) {
      const a = at(i / m, 0.1), b = at((i + h / 0.22) / m, h);
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
      const d = at((i + h / 0.22) / m, 0.1), e = at(i / m, h);
      c.beginPath(); c.moveTo(d.x, d.y); c.lineTo(e.x, e.y); c.stroke();
    }
    c.restore();
    c.strokeStyle = '#3a4653'; c.lineCap = 'butt';
    for (const z of [0.1, h]) { const a = at(0, z), b = at(1, z); c.lineWidth = Math.max(1.5, a.k * 0.04); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); }
    for (let i = 0; i <= n; i++) { const a = at(i / n, 0), b = at(i / n, h + 0.08); c.lineWidth = Math.max(2, a.k * 0.07); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); }
  }

  /** Yellow and black hazard tape along a line on the floor. */
  function tape(c, cam, x0, y0, x1, y1, width = 0.16) {
    const P = cam.p;
    const len = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / len, uy = (y1 - y0) / len, nx = -uy * width, ny = ux * width;
    const n = Math.round(len / 0.4);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * len, b = ((i + 1) / n) * len;
      quad(c, [P(x0 + ux * a, y0 + uy * a), P(x0 + ux * b, y0 + uy * b), P(x0 + ux * b + nx, y0 + uy * b + ny), P(x0 + ux * a + nx, y0 + uy * a + ny)], i % 2 ? '#1f252b' : '#f2c21a');
    }
  }

  /** A sign on a fence, facing the camera. */
  function sign(c, cam, x, y, z, w, h, lines) {
    const P = cam.p;
    const a = P(x - w / 2, y, z + h), b = P(x + w / 2, y, z + h), d = P(x + w / 2, y, z), e = P(x - w / 2, y, z);
    quad(c, [a, b, d, e], '#c81e2b', '#ffffff', Math.max(1, a.k * 0.02));
    c.fillStyle = '#ffffff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    let size = Math.max(6, (e.y - a.y) / (lines.length + 0.9));
    c.font = `700 ${size}px ${FACE}`;
    const widest = Math.max(...lines.map((t) => c.measureText(t).width));
    if (widest > (b.x - a.x) * 0.88) { size *= ((b.x - a.x) * 0.88) / widest; c.font = `700 ${size}px ${FACE}`; }
    lines.forEach((t, i) => c.fillText(t, (a.x + b.x) / 2, a.y + (e.y - a.y) * ((i + 0.62) / (lines.length + 0.25))));
  }

  /**
   * A person seen from a camera above: shadow, legs that step, a body in a
   * high-visibility vest, arms that swing, a head, and a hard hat or none.
   * `heading` is the way they face on the floor (radians, 0 = away from the camera).
   */
  function person(c, cam, x, y, { phase = 0, moving = true, helmet = true, vest = '#c7e03a', heading = 0, reach = 0 }) {
    const P = cam.p;
    const foot = P(x, y, 0);
    const k = foot.k;
    const sw = moving ? Math.sin(phase * Math.PI * 2) : 0;
    const bob = moving ? Math.abs(Math.cos(phase * Math.PI * 2)) * 0.03 : 0;
    // the floor directions of facing and of the shoulders
    const fx = Math.sin(heading), fy = Math.cos(heading), sx = Math.cos(heading), sy = -Math.sin(heading);
    c.save();
    c.lineCap = 'round'; c.lineJoin = 'round';
    c.fillStyle = 'rgba(15,23,32,0.26)';
    c.beginPath(); c.ellipse(foot.x + k * 0.1, foot.y + k * 0.02, k * 0.42, k * 0.17, 0, 0, Math.PI * 2); c.fill();
    const hipZ = 0.92 + bob, shZ = 1.46 + bob, headZ = 1.66 + bob;
    const limb = (ax, ay, az, bx, by, bz, w, col) => {
      const a = P(ax, ay, az), b = P(bx, by, bz);
      c.strokeStyle = col; c.lineWidth = w * k; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
    };
    // legs: the feet go forwards and backwards along the way of walking
    for (const s of [-1, 1]) {
      const step = sw * s * 0.26;
      limb(x + sx * 0.1 * s, y + sy * 0.1 * s, hipZ, x + sx * 0.11 * s + fx * step, y + sy * 0.11 * s + fy * step, 0.05, 0.17, '#27323d');
      const shoe = P(x + sx * 0.11 * s + fx * (step + 0.05), y + sy * 0.11 * s + fy * (step + 0.05), 0.03);
      c.fillStyle = '#12181e'; c.beginPath(); c.ellipse(shoe.x, shoe.y, k * 0.09, k * 0.05, 0, 0, Math.PI * 2); c.fill();
    }
    // the far arm, the body, the near arm
    const arm = (s) => {
      const swing = -sw * s * 0.2;
      const up = s === 1 ? reach : 0;
      limb(x + sx * 0.23 * s, y + sy * 0.23 * s, shZ - 0.02, x + sx * 0.27 * s + fx * (swing + up * 0.3), y + sy * 0.27 * s + fy * (swing + up * 0.3), lerp(0.9, 1.5, up), 0.12, vest);
      const hand = P(x + sx * 0.27 * s + fx * (swing + up * 0.3), y + sy * 0.27 * s + fy * (swing + up * 0.3), lerp(0.88, 1.52, up));
      c.fillStyle = '#c99a78'; c.beginPath(); c.arc(hand.x, hand.y, k * 0.055, 0, Math.PI * 2); c.fill();
    };
    arm(sy > 0 ? 1 : -1);
    const hl = P(x - sx * 0.2, y - sy * 0.2, hipZ), hr = P(x + sx * 0.2, y + sy * 0.2, hipZ), sl = P(x - sx * 0.23, y - sy * 0.23, shZ), sr = P(x + sx * 0.23, y + sy * 0.23, shZ);
    c.fillStyle = vest; c.strokeStyle = vest; c.lineWidth = k * 0.16;
    c.beginPath(); c.moveTo(hl.x, hl.y); c.lineTo(hr.x, hr.y); c.lineTo(sr.x, sr.y); c.lineTo(sl.x, sl.y); c.closePath(); c.fill(); c.stroke();
    // the two reflective bands of the vest
    c.strokeStyle = 'rgba(245,247,250,0.9)'; c.lineWidth = k * 0.05;
    for (const z of [1.08, 1.28]) {
      const a = P(x - sx * 0.25, y - sy * 0.25, z + bob), b = P(x + sx * 0.25, y + sy * 0.25, z + bob);
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
    }
    arm(sy > 0 ? -1 : 1);
    // head, and the hard hat or the hair
    const head = P(x, y, headZ);
    const r = k * 0.125;
    c.fillStyle = '#c99a78'; c.beginPath(); c.arc(head.x, head.y, r, 0, Math.PI * 2); c.fill();
    if (helmet) {
      c.fillStyle = '#f4c20d';
      c.beginPath(); c.ellipse(head.x, head.y - r * 0.42, r * 1.22, r * 0.98, 0, Math.PI, 0); c.fill();
      c.beginPath(); c.ellipse(head.x, head.y - r * 0.4, r * 1.42, r * 0.34, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = 'rgba(120,90,0,0.5)'; c.lineWidth = Math.max(1, r * 0.1);
      c.beginPath(); c.moveTo(head.x, head.y - r * 1.38); c.lineTo(head.x, head.y - r * 0.5); c.stroke();
    } else {
      c.fillStyle = '#231a14';
      c.beginPath(); c.ellipse(head.x, head.y - r * 0.28, r * 1.02, r * 0.86, 0, Math.PI, 0); c.fill();
      c.beginPath(); c.ellipse(head.x, head.y - r * 0.3, r * 1.02, r * 0.3, 0, 0, Math.PI * 2); c.fill();
    }
    c.restore();
    // what a detector would box: from the feet to above the head
    const top = P(x, y, 1.92 + bob);
    const half = k * 0.46;
    return { x: foot.x - half, y: top.y, w: half * 2, h: foot.y - top.y + k * 0.08 };
  }

  /** A ladder leaning on a fence. */
  function ladder(c, cam, x, y) {
    const P = cam.p;
    c.strokeStyle = '#d8dde2'; c.lineCap = 'round';
    const rail = (dx) => { const a = P(x + dx, y - 0.55, 0), b = P(x + dx, y, 2.5); c.lineWidth = Math.max(2, a.k * 0.05); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); };
    rail(-0.22); rail(0.22);
    for (let i = 1; i < 9; i++) {
      const k = i / 9, a = P(x - 0.22, y - 0.55 * (1 - k), 2.5 * k), b = P(x + 0.22, y - 0.55 * (1 - k), 2.5 * k);
      c.lineWidth = Math.max(1.5, a.k * 0.035); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
    }
  }

  function floor(c, cam, t) {
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#aeb5bc'); g.addColorStop(1, '#c9ced3');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    // the joints of the floor slabs, every four metres
    c.strokeStyle = 'rgba(70,80,92,0.16)'; c.lineWidth = 1;
    for (let y = -4; y <= 40; y += 4) { const a = cam.p(-30, y), b = cam.p(30, y); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); }
    for (let x = -28; x <= 28; x += 4) { const a = cam.p(x, -4), b = cam.p(x, 40); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); }
  }

  // ── what the analytics of the camera draw over the picture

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
    const x = clamp(b.x - 2, 6, W - w - 6), y = under ? b.y + b.h + 4 : b.y - h - 4;
    c.fillStyle = col; rr(c, x, y, w, h, 3); c.fill();
    c.fillStyle = '#ffffff'; c.textAlign = 'left'; c.textBaseline = 'middle';
    c.fillText(text, x + 7, y + h / 2 + 0.5);
  }

  function banner(c, text, col, t, since) {
    const k = ease(span(t, since, since + 0.25));
    if (k <= 0) return;
    const pulse = 0.82 + 0.18 * Math.cos((t - since) * Math.PI * 2.2);
    c.font = `700 19px ${FACE}`;
    const w = c.measureText(text).width + 64, h = 40, x = (W - w) / 2, y = lerp(30, 56, k);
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

  /** What every camera view carries: the camera, the recording mark, and that this is a sample. */
  function chrome(c, t, code, name) {
    const v = c.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 1.02);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.34)');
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
    const mm = String(Math.floor(t / 60)).padStart(2, '0'), ss = String(Math.floor(t % 60)).padStart(2, '0'), ff = String(Math.floor((t % 1) * 25)).padStart(2, '0');
    const clock = `${mm}:${ss}:${ff}`;
    c.font = `700 13px ${MONO}`;
    const wc = c.measureText(clock).width;
    c.fillStyle = 'rgba(8,13,20,0.62)'; rr(c, W - wc - 84, 12, wc + 72, 26, 5); c.fill();
    if (t % 1 < 0.6) { c.fillStyle = '#ef4444'; c.beginPath(); c.arc(W - wc - 70, 25, 5, 0, Math.PI * 2); c.fill(); }
    c.fillStyle = '#ffffff'; c.fillText('REC', W - wc - 60, 25.5);
    c.fillStyle = 'rgba(255,255,255,0.86)'; c.fillText(clock, W - wc - 22, 25.5);
    // the sample mark, in both languages, part of the picture so it travels with every copy
    const en = 'SAMPLE · drawn camera view, not real footage', ar = 'عينة: منظر كاميرا مرسوم وليس تصويرًا حقيقيًا';
    c.font = `700 12.5px ${FACE}`;
    const we = c.measureText(en).width;
    c.font = `700 13.5px ${FACE}`;
    c.direction = 'rtl';
    const wa = c.measureText(ar).width;
    c.direction = 'ltr';
    const bw = we + wa + 52, bx = 12, by = H - 40;
    c.fillStyle = 'rgba(8,13,20,0.7)'; rr(c, bx, by, bw, 28, 5); c.fill();
    c.strokeStyle = '#f5b800'; c.lineWidth = 1.5; rr(c, bx + 0.75, by + 0.75, bw - 1.5, 26.5, 5); c.stroke();
    c.fillStyle = '#f5b800'; c.font = `700 12.5px ${FACE}`; c.textAlign = 'left'; c.fillText(en, bx + 12, by + 14.5);
    c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(bx + we + 25, by + 7, 1, 14);
    c.fillStyle = '#f5b800'; c.font = `700 13.5px ${FACE}`; c.direction = 'rtl'; c.textAlign = 'right'; c.fillText(ar, bx + bw - 12, by + 14);
    c.direction = 'ltr';
  }

  /** A path on the floor walked at an even pace: where the walker is and which way they face at the share `k` of it. */
  function along(points, k) {
    const seg = points.slice(1).map((q, i) => Math.hypot(q[0] - points[i][0], q[1] - points[i][1]));
    const total = seg.reduce((a, b) => a + b, 0);
    let d = clamp(k) * total;
    for (let i = 0; i < seg.length; i++) {
      if (d <= seg[i] || i === seg.length - 1) {
        const u = seg[i] ? clamp(d / seg[i]) : 0, a = points[i], b = points[i + 1];
        return { x: lerp(a[0], b[0], u), y: lerp(a[1], b[1], u), heading: Math.atan2(b[0] - a[0], b[1] - a[1]), walked: clamp(k) * total };
      }
      d -= seg[i];
    }
    return { x: points[0][0], y: points[0][1], heading: 0, walked: 0 };
  }

  // ═══════════════════════════════════════════ 1. somebody walks into the HV test cage

  function zone(c, t) {
    const cam = camera({ height: 8.6, pitch: 30, focal: 860, x: 0.9, back: 5.8 });
    const P = cam.p;
    floor(c, cam, t);
    const FY = 8.2, G0 = 0.2, G1 = 2.4;   // the fence line and the gate opening in it
    // the floor of the cage, a shade apart, with its hazard border
    quad(c, [P(-12, FY), P(12, FY), P(12, 30), P(-12, 30)], 'rgba(214,222,214,0.55)');
    tape(c, cam, -12, FY + 0.28, G0, FY + 0.28); tape(c, cam, G1, FY + 0.28, 12, FY + 0.28);
    // the walkway outside
    const lane = (y) => { const a = P(-12, y), b = P(12, y); c.strokeStyle = '#e9c21c'; c.lineWidth = Math.max(2, a.k * 0.09); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); };
    lane(6.2); lane(3.4);
    // the walker: along the walkway, through the open gate, to the ladder inside
    const path = [[6.6, 4.9], [1.6, 5.4], [1.3, 9.4], [-0.4, 11.5]];
    const walk = (at) => along(path, ease(span(at, 0.3, 6.8)));
    const w = walk(t);
    const inside = w.y > FY;
    // the second the walker's feet cross the line of the fence
    let crossed = 0;
    for (let q = 0; q < 9; q += 0.02) if (walk(q).y > FY) { crossed = q; break; }
    const reach = ease(span(t, 6.9, 7.7));
    const body = { phase: w.walked / 1.35, moving: t > 0.3 && t < 6.8, helmet: true, heading: w.heading, reach };
    // inside the cage, far to near: the line under test, the test set, the beacon
    for (let i = 0; i < 4; i++) cubicle(c, cam, -3.8 + i * 0.86, 13.2, 0.8, 1.3, 2.25);
    box(c, cam, [-6.2, 11.6, -5.1, 12.5], 1.25, DARK);
    quad(c, [P(-6.0, 11.6, 1.1), P(-5.3, 11.6, 1.1), P(-5.3, 11.6, 0.7), P(-6.0, 11.6, 0.7)], '#0f172a', 'rgba(255,255,255,0.25)', 1);
    // the high-voltage lead from the set to the line, lying on the floor
    c.strokeStyle = '#b91c1c'; c.lineWidth = 2.5; c.beginPath();
    const l0 = P(-5.1, 12.0, 0.9), l1 = P(-4.4, 12.4, 0.05), l2 = P(-3.9, 13.0, 0.05), l3 = P(-3.6, 13.2, 0.5);
    c.moveTo(l0.x, l0.y); c.bezierCurveTo(l1.x, l1.y, l2.x, l2.y, l3.x, l3.y); c.stroke();
    ladder(c, cam, 0.2, 13.4);
    let seen = null;
    if (inside) seen = person(c, cam, w.x, w.y, body);
    // the fence with its gate standing open into the cage
    fence(c, cam, -12, FY, G0, FY);
    fence(c, cam, G1, FY, 12, FY);
    fence(c, cam, G1, FY, G1 + 0.5, FY + 2.1);
    sign(c, cam, -1.6, FY - 0.02, 0.95, 1.9, 0.95, ['DANGER', 'HIGH VOLTAGE']);
    sign(c, cam, 4.6, FY - 0.02, 0.95, 1.9, 0.95, ['AUTHORISED', 'PERSONS ONLY']);
    if (!inside) seen = person(c, cam, w.x, w.y, body);
    // what the analytics draw: the restricted zone, the person, the alert
    const alarm = inside ? ease(span(t, crossed + 0.1, crossed + 0.35)) : 0;
    const zonePts = [P(-12, FY), P(12, FY), P(12, 30), P(-12, 30)];
    c.save();
    c.beginPath(); zonePts.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y))); c.closePath();
    const blink = 0.5 + 0.5 * Math.cos(t * Math.PI * 2.2);
    c.fillStyle = alarm ? `rgba(239,68,68,${0.1 + 0.1 * blink * alarm})` : 'rgba(245,184,0,0.07)'; c.fill();
    c.setLineDash([10, 7]); c.lineWidth = 2; c.strokeStyle = alarm ? '#ef4444' : '#f5b800'; c.stroke();
    c.restore();
    c.font = `700 12.5px ${MONO}`; c.textAlign = 'left'; c.textBaseline = 'middle';
    const zl = P(-5.6, FY + 0.9);
    const zt = 'ZONE: HV test cage (restricted)';
    c.fillStyle = alarm ? '#ef4444' : '#b98600'; rr(c, 20, zl.y - 12, c.measureText(zt).width + 14, 21, 3); c.fill();
    c.fillStyle = '#ffffff'; c.fillText(zt, 27, zl.y - 1);
    if (seen) {
      corners(c, seen, alarm ? '#ef4444' : '#22c55e');
      tag(c, seen, alarm ? 'person 0.89 · in restricted zone' : 'person 0.91', alarm ? '#dc2626' : '#16a34a');
    }
    if (inside) banner(c, 'ZONE INTRUSION · no permit in force', '#dc2626', t, crossed + 0.15);
    chrome(c, t, 'CAM-HVT-01', 'HV cage entrance');
  }

  // ═══════════════════════════════════════════ 2. somebody without a hard hat inside the cage

  function ppe(c, t) {
    const cam = camera({ height: 7.5, pitch: 30, focal: 820, x: 0.2, back: 3.9 });
    const P = cam.p;
    floor(c, cam, t);
    quad(c, [P(-14, -6), P(14, -6), P(14, 16.8), P(-14, 16.8)], 'rgba(214,222,214,0.55)');
    const FY = 17;                         // the far fence, with the gate at its right
    tape(c, cam, -14, FY - 0.45, 4.6, FY - 0.45); tape(c, cam, 6.8, FY - 0.45, 14, FY - 0.45);
    fence(c, cam, -14, FY, 4.6, FY);
    fence(c, cam, 6.8, FY, 14, FY);
    fence(c, cam, 4.6, FY, 4.1, FY - 2.1);
    // the walker without a hard hat: in through the gate, to the front of the line under test
    const path = [[5.7, 17.6], [5.2, 13.6], [0.6, 9.2], [0.2, 7.2]];
    const k = ease(span(t, 0.2, 6.4));
    const w = along(path, k);
    const walker = { phase: w.walked / 1.35, moving: t > 0.2 && t < 6.4, helmet: false, vest: '#f08a24', heading: t >= 6.4 ? Math.PI * 0.2 : w.heading };
    // the technician with a hard hat at the test set, shifting on their feet
    const tech = { phase: 0, moving: false, helmet: true, heading: -Math.PI * 0.3, reach: 0.35 + 0.12 * Math.sin(t * 1.7) };
    const things = [
      { y: 12.0, draw: () => { for (let i = 0; i < 5; i++) cubicle(c, cam, -4.6 + i * 0.86, 10.7, 0.8, 1.3, 2.25); } },
      { y: 7.9, draw: () => {
        box(c, cam, [2.6, 7.3, 3.8, 8.3], 1.25, DARK);
        quad(c, [P(2.8, 7.3, 1.1), P(3.6, 7.3, 1.1), P(3.6, 7.3, 0.7), P(2.8, 7.3, 0.7)], '#0f172a', 'rgba(255,255,255,0.25)', 1);
        const g = P(3.05, 7.3, 0.9); c.fillStyle = '#22c55e'; c.beginPath(); c.arc(g.x, g.y, 2.5, 0, Math.PI * 2); c.fill();
      } },
    ];
    let b1 = null, b2 = null;
    const people = [
      { y: w.y, draw: () => { b2 = person(c, cam, w.x, w.y, walker); } },
      { y: 6.5, draw: () => { b1 = person(c, cam, 3.5, 6.5, tech); } },
    ];
    // the high-voltage lead on the floor, under everything that stands
    c.strokeStyle = '#b91c1c'; c.lineWidth = 2.5; c.beginPath();
    const l0 = P(2.6, 7.8, 0.9), l1 = P(1.6, 8.6, 0.05), l2 = P(0.2, 9.8, 0.05), l3 = P(-0.6, 10.7, 0.5);
    c.moveTo(l0.x, l0.y); c.bezierCurveTo(l1.x, l1.y, l2.x, l2.y, l3.x, l3.y); c.stroke();
    [...things, ...people].sort((a, b) => b.y - a.y).forEach((o) => o.draw());
    // the analytics: a hard hat on one head, none on the other
    const found = ease(span(t, 2.4, 2.65));
    if (b1) { corners(c, b1, '#22c55e'); tag(c, b1, 'person 0.96 · hard hat', '#16a34a'); }
    if (b2 && w.y < 16.4) {
      corners(c, b2, found ? '#ef4444' : '#22c55e');
      tag(c, b2, found ? 'person 0.93 · NO hard hat' : 'person 0.88', found ? '#dc2626' : '#16a34a');
    }
    banner(c, 'PPE MISSING · hard hat', '#dc2626', t, 2.5);
    chrome(c, t, 'CAM-HVT-02', 'HV cage overview');
  }

  // ═══════════════════════════════════════════ 3. a camera over the bench checks the devices of a unit

  function vision(c, t) {
    // the bench, and the mounting plate of the unit sliding under the camera
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#3b4652'); g.addColorStop(1, '#2d3742');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(255,255,255,0.045)'; c.lineWidth = 1;
    for (let x = 0; x < W; x += 48) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
    const slide = (1 - ease(span(t, 0.1, 1.1))) * 150;
    c.save();
    c.translate(slide, 0);
    c.fillStyle = 'rgba(0,0,0,0.3)'; rr(c, 106, 96, 760, 380, 10); c.fill();
    const plate = c.createLinearGradient(0, 80, 0, 460);
    plate.addColorStop(0, '#dfe4e9'); plate.addColorStop(1, '#c8cfd6');
    c.fillStyle = plate; rr(c, 100, 86, 760, 380, 8); c.fill();
    c.strokeStyle = 'rgba(40,50,62,0.4)'; c.lineWidth = 1.5; rr(c, 100, 86, 760, 380, 8); c.stroke();
    // the holes of the plate
    c.fillStyle = 'rgba(40,50,62,0.28)';
    for (let x = 124; x < 850; x += 44) for (const y of [104, 448]) { c.beginPath(); c.arc(x, y, 2.6, 0, Math.PI * 2); c.fill(); }
    // wiring ducts above and below the rail
    for (const y of [128, 372]) {
      c.fillStyle = '#9aa5b1'; rr(c, 126, y, 708, 40, 3); c.fill();
      c.strokeStyle = 'rgba(40,50,62,0.35)'; c.lineWidth = 1;
      for (let x = 136; x < 830; x += 11) { c.beginPath(); c.moveTo(x, y + 3); c.lineTo(x, y + 37); c.stroke(); }
    }
    // the rail
    c.fillStyle = '#aab3bd'; c.fillRect(126, 258, 708, 26);
    c.fillStyle = 'rgba(255,255,255,0.5)'; c.fillRect(126, 258, 708, 3);
    c.fillStyle = 'rgba(40,50,62,0.35)';
    for (let x = 140; x < 830; x += 26) { rr(c, x, 266, 13, 10, 5); c.fill(); }
    // four breakers, each with its marker plate; the third has none
    const dev = [];
    const names = ['-Q1', '-Q2', '-Q3', '-Q4'];
    names.forEach((n, i) => {
      const x = 196 + i * 112, y = 196, w = 84, h = 150;
      dev.push({ n, x, y, w, h });
      c.fillStyle = 'rgba(0,0,0,0.22)'; rr(c, x + 3, y + 4, w, h, 5); c.fill();
      const body = c.createLinearGradient(x, y, x + w, y);
      body.addColorStop(0, '#f1f3f5'); body.addColorStop(1, '#dfe3e8');
      c.fillStyle = body; rr(c, x, y, w, h, 5); c.fill();
      c.strokeStyle = 'rgba(40,50,62,0.5)'; c.lineWidth = 1.2; rr(c, x, y, w, h, 5); c.stroke();
      // terminals, the toggle and its window
      c.fillStyle = '#58636f';
      for (let j = 0; j < 3; j++) { c.beginPath(); c.arc(x + 18 + j * 24, y + 14, 5, 0, Math.PI * 2); c.fill(); c.beginPath(); c.arc(x + 18 + j * 24, y + h - 14, 5, 0, Math.PI * 2); c.fill(); }
      c.fillStyle = '#1f2933'; rr(c, x + 22, y + 52, 40, 46, 4); c.fill();
      c.fillStyle = '#e03131'; rr(c, x + 30, y + 58, 24, 18, 3); c.fill();
      c.fillStyle = '#ffffff'; c.font = `700 9px ${FACE}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('I', x + 42, y + 67.5);
      c.fillStyle = '#495560'; c.font = `600 9.5px ${FACE}`; c.fillText('C16', x + 42, y + 110);
      // the marker plate under the breaker
      const py = y + h + 10;
      if (i === 2) {
        c.strokeStyle = 'rgba(40,50,62,0.55)'; c.setLineDash([4, 3]); c.lineWidth = 1.2; rr(c, x + 14, py, 56, 20, 3); c.stroke(); c.setLineDash([]);
      } else {
        c.fillStyle = '#fde047'; rr(c, x + 14, py, 56, 20, 3); c.fill();
        c.strokeStyle = 'rgba(40,50,62,0.55)'; c.lineWidth = 1; rr(c, x + 14, py, 56, 20, 3); c.stroke();
        c.fillStyle = '#111827'; c.font = `700 12px ${MONO}`; c.fillText(n, x + 42, py + 10.5);
      }
    });
    // terminal blocks at the end of the rail
    for (let i = 0; i < 9; i++) {
      const x = 660 + i * 17;
      c.fillStyle = i % 4 === 3 ? '#3b82f6' : '#8b96a2'; rr(c, x, 226, 14, 90, 2); c.fill();
      c.fillStyle = 'rgba(20,26,33,0.55)'; c.beginPath(); c.arc(x + 7, 240, 3, 0, Math.PI * 2); c.fill(); c.beginPath(); c.arc(x + 7, 302, 3, 0, Math.PI * 2); c.fill();
    }
    // the serial plate of the unit
    c.fillStyle = '#f8fafc'; rr(c, 132, 422, 150, 30, 3); c.fill();
    c.strokeStyle = 'rgba(40,50,62,0.5)'; c.lineWidth = 1; rr(c, 132, 422, 150, 30, 3); c.stroke();
    c.fillStyle = '#111827'; c.font = `700 12px ${MONO}`; c.textAlign = 'left'; c.fillText('LV COMPARTMENT', 142, 437.5);
    c.restore();

    // the look of the model: a line of light sweeps the plate, then what it found
    const sweep = span(t, 1.5, 3.9);
    if (sweep > 0 && sweep < 1) {
      const x = lerp(100, 860, sweep);
      const band = c.createLinearGradient(x - 70, 0, x + 6, 0);
      band.addColorStop(0, 'rgba(56,189,248,0)'); band.addColorStop(1, 'rgba(56,189,248,0.3)');
      c.fillStyle = band; c.fillRect(x - 70, 86, 76, 380);
      c.fillStyle = '#38bdf8'; c.fillRect(x, 86, 2.5, 380);
    }
    const sx = lerp(100, 860, sweep);
    const q2 = dev[1], q3 = dev[2];
    const hit2 = ease(span(t, 2.55, 2.8)), hit3 = ease(span(t, 2.95, 3.2));
    for (const d of dev) {
      if (sx < d.x + d.w || d === q2 || d === q3) continue;
      // a breaker the model passed without anything to report: a quiet tick
      c.strokeStyle = 'rgba(34,197,94,0.9)'; c.lineWidth = 3; c.lineCap = 'round'; c.lineJoin = 'round';
      c.beginPath(); c.moveTo(d.x + d.w - 22, d.y - 12); c.lineTo(d.x + d.w - 16, d.y - 6); c.lineTo(d.x + d.w - 5, d.y - 19); c.stroke();
    }
    if (hit2 > 0) {
      c.globalAlpha = hit2;
      const b = { x: q2.x - 7, y: q2.y - 7, w: q2.w + 14, h: q2.h + 14 };
      corners(c, b, '#22c55e'); tag(c, b, 'Device present -Q2 97%', '#16a34a');
      c.globalAlpha = 1;
    }
    if (hit3 > 0) {
      c.globalAlpha = hit3;
      const b = { x: q3.x + 6, y: q3.y + q3.h + 3, w: 72, h: 34 };
      const pulse = 0.5 + 0.5 * Math.cos(t * Math.PI * 2.2);
      c.fillStyle = `rgba(239,68,68,${0.1 + 0.14 * pulse})`; c.fillRect(b.x, b.y, b.w, b.h);
      corners(c, b, '#ef4444'); tag(c, b, 'Label missing -Q3 81%', '#dc2626', true);
      c.globalAlpha = 1;
    }
    banner(c, 'REVIEW · 1 finding to confirm', '#d97706', t, 4.1);
    chrome(c, t, 'CAM-QC-01', 'QC bench');
  }

  window.SCENES = { zone: { seconds: 9, draw: zone }, ppe: { seconds: 8, draw: ppe }, vision: { seconds: 7, draw: vision } };
  window.frame = (name, t) => {
    const cv = document.getElementById('c');
    const c = cv.getContext('2d');
    c.save(); c.clearRect(0, 0, W, H);
    window.SCENES[name].draw(c, t);
    c.restore();
    return cv.toDataURL('image/png').slice(22);
  };
}

function encode(file) {
  const ff = spawn('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-c:v', 'png', '-framerate', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-preset', 'veryslow', '-crf', '25', '-g', String(FPS * 2),
    '-movflags', '+faststart', '-an', '-metadata', 'title=Sample clip (drawn camera view, not real footage)', file,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((resolve, reject) => { ff.on('error', reject); ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg ended with ${code}`)))); });
  return { write: (buf) => new Promise((resolve) => (ff.stdin.write(buf) ? resolve() : ff.stdin.once('drain', resolve))), end: () => { ff.stdin.end(); return done; } };
}

const { chromium } = require('playwright');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await page.setContent(`<!doctype html><html><body style="margin:0;background:#000"><canvas id="c" width="${W}" height="${H}"></canvas></body></html>`);
await page.evaluate(`(${scenes.toString()})()`);
await page.evaluate(() => document.fonts.ready);
mkdirSync(outDir, { recursive: true });
const lengths = await page.evaluate(() => Object.fromEntries(Object.entries(window.SCENES).map(([k, v]) => [k, v.seconds])));
for (const name of Object.keys(FILES)) {
  if (only && only !== name) continue;
  if (still != null) {
    const file = path.join(outDir, `${name}-${String(still).replace('.', '_')}.png`);
    writeFileSync(file, Buffer.from(await page.evaluate(([n, t]) => window.frame(n, t), [name, Number(still)]), 'base64'));
    console.log(`picture   ${file}`);
    continue;
  }
  const file = path.join(outDir, FILES[name]);
  const out = encode(file);
  const frames = Math.round(lengths[name] * FPS);
  for (let i = 0; i < frames; i++) await out.write(Buffer.from(await page.evaluate(([n, t]) => window.frame(n, t), [name, i / FPS]), 'base64'));
  await out.end();
  console.log(`written   ${path.relative(root, file)}  ${frames} frames, ${lengths[name]} s`);
}
await browser.close();
