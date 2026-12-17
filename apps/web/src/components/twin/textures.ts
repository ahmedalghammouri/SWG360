/**
 * Textures drawn on a canvas in the browser: floor concrete, hazard stripes,
 * wall cladding, crate planks and signs with text. Nothing is downloaded, so
 * the twin looks the same on a plant network without internet, and Arabic text
 * on signs is shaped by the browser.
 */
import * as THREE from 'three';

const cache = new Map<string, THREE.CanvasTexture>();

function make(key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, repeat = false): THREE.CanvasTexture {
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const c = canvas.getContext('2d')!;
  draw(c, w, h);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
  cache.set(key, t);
  return t;
}

/** Small repeatable random numbers, so the floor looks the same on every load. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** Sealed concrete with saw-cut joints; one tile is 6 m by 6 m. */
export function concreteTexture(dark: boolean): THREE.CanvasTexture {
  return make(`concrete:${dark}`, 512, 512, (c, w, h) => {
    c.fillStyle = dark ? '#3a4352' : '#b4bbc2';
    c.fillRect(0, 0, w, h);
    const r = rng(7);
    for (let i = 0; i < 2600; i++) {
      const v = Math.floor(r() * 40) - 20;
      const base = dark ? 62 : 182;
      c.fillStyle = `rgba(${base + v},${base + v + 3},${base + v + 8},0.35)`;
      const s = 1 + r() * 5;
      c.fillRect(r() * w, r() * h, s, s);
    }
    for (let i = 0; i < 14; i++) {
      c.strokeStyle = dark ? 'rgba(20,24,32,0.18)' : 'rgba(90,98,108,0.16)';
      c.lineWidth = 6 + r() * 16;
      c.beginPath();
      const y = r() * h;
      c.moveTo(0, y); c.bezierCurveTo(w * 0.3, y + r() * 60 - 30, w * 0.7, y + r() * 60 - 30, w, y);
      c.stroke();
    }
    c.strokeStyle = dark ? 'rgba(12,16,24,0.7)' : 'rgba(96,104,114,0.7)';
    c.lineWidth = 3;
    c.strokeRect(0, 0, w, h);
  }, true);
}

/** Yellow and black diagonal stripes. */
export function hazardTexture(): THREE.CanvasTexture {
  return make('hazard', 64, 64, (c, w, h) => {
    c.fillStyle = '#f5b800'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#111827';
    for (let i = -2; i < 4; i++) { c.beginPath(); c.moveTo(i * 32, 0); c.lineTo(i * 32 + 16, 0); c.lineTo(i * 32 + 16 + 64, 64); c.lineTo(i * 32 + 64, 64); c.closePath(); c.fill(); }
  }, true);
}

/** Diagonal hatching on a clear ground, for keep-clear and restricted floor. */
export function hatchTexture(color: string): THREE.CanvasTexture {
  return make(`hatch:${color}`, 64, 64, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.strokeStyle = color; c.lineWidth = 7;
    for (let i = -1; i < 3; i++) { c.beginPath(); c.moveTo(i * 32 - 8, 72); c.lineTo(i * 32 + 72, -8); c.stroke(); }
  }, true);
}

/** Ribbed wall sheeting; one tile is 1 m wide. */
export function claddingTexture(dark: boolean): THREE.CanvasTexture {
  return make(`cladding:${dark}`, 128, 16, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, w, 0);
    const a = dark ? '#566273' : '#dfe4e8', b = dark ? '#3f4a5a' : '#bcc4cb';
    for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, i % 2 ? b : a);
    c.fillStyle = g; c.fillRect(0, 0, w, h);
  }, true);
}

/** Timber boards of a shipping crate. */
export function plankTexture(): THREE.CanvasTexture {
  return make('planks', 256, 256, (c, w, h) => {
    const r = rng(11);
    const rows = 8;
    for (let i = 0; i < rows; i++) {
      const v = Math.floor(r() * 26);
      c.fillStyle = `rgb(${196 + v},${160 + v},${112 + v})`;
      c.fillRect(0, (i * h) / rows, w, h / rows);
      c.strokeStyle = 'rgba(92,64,34,0.55)'; c.lineWidth = 2;
      c.strokeRect(0, (i * h) / rows, w, h / rows);
      for (let k = 0; k < 5; k++) { c.strokeStyle = 'rgba(120,84,46,0.22)'; c.lineWidth = 1; c.beginPath(); const y = (i * h) / rows + r() * (h / rows); c.moveTo(0, y); c.lineTo(w, y + r() * 6 - 3); c.stroke(); }
    }
  }, true);
}

const FONT = '"Inter", "IBM Plex Sans Arabic", "Noto Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif';

/** A sign board: a title and a smaller line under it. */
export function signTexture(title: string, sub: string, bg: string, fg = '#ffffff'): THREE.CanvasTexture {
  return make(`sign:${title}:${sub}:${bg}:${fg}`, 1024, 256, (c, w, h) => {
    c.fillStyle = bg; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 8; c.strokeRect(10, 10, w - 20, h - 20);
    c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle';
    let size = 118;
    c.font = `700 ${size}px ${FONT}`;
    while (c.measureText(title).width > w - 80 && size > 40) { size -= 6; c.font = `700 ${size}px ${FONT}`; }
    c.fillText(title, w / 2, sub ? h * 0.4 : h / 2);
    if (sub) {
      let s2 = 52;
      c.font = `500 ${s2}px ${FONT}`;
      while (c.measureText(sub).width > w - 80 && s2 > 24) { s2 -= 4; c.font = `500 ${s2}px ${FONT}`; }
      c.globalAlpha = 0.9; c.fillText(sub, w / 2, h * 0.78); c.globalAlpha = 1;
    }
  });
}

/** Letters painted on the floor: clear ground, one colour. */
export function floorTextTexture(text: string, color: string): THREE.CanvasTexture {
  return make(`floor:${text}:${color}`, 1024, 256, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'middle';
    let size = 190;
    c.font = `800 ${size}px ${FONT}`;
    while (c.measureText(text).width > w - 40 && size > 40) { size -= 8; c.font = `800 ${size}px ${FONT}`; }
    c.globalAlpha = 0.9;
    c.fillText(text, w / 2, h / 2 + 8);
  });
}
