/**
 * A plant's colour comes from its settings and can be any colour. Drawn as text
 * or as a thin line it has to stay readable on the dark page and on the light
 * one, so each theme gets its own tint of the same hue: lighter on dark, darker
 * on light, moved only as far as the contrast asks.
 *
 * The plant of the demo is a deep green (#0B5134): fine on white, close to
 * invisible on the dark map page, where the plant code and the Enter button
 * were drawn in it.
 */

export interface PlantInk {
  /** The tint to draw with on a light surface. */
  light: string;
  /** The tint to draw with on a dark surface. */
  dark: string;
}

/** WCAG AA for normal text. */
const TARGET = 4.5;
/** The lightest surface of the dark pages and the darkest of the light ones (tinted cards), as [r, g, b]. */
const DARK_SURFACE: Rgb = [14, 26, 20];
const LIGHT_SURFACE: Rgb = [240, 245, 242];

type Rgb = [number, number, number];

/** #rgb, #rrggbb (an alpha digit is dropped) and rgb()/rgba(); anything else is not read. */
function parse(color: string): Rgb | null {
  const c = color.trim();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(c);
  if (hex) {
    const h = hex[1].length <= 4 ? hex[1].slice(0, 3).split('').map((d) => d + d).join('') : hex[1].slice(0, 6);
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = /^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*(?:[,/]\s*[\d.]+%?\s*)?\)$/i.exec(c);
  if (rgb) {
    const v = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] as Rgb;
    return v.every((n) => n <= 255) ? v : null;
  }
  return null;
}

const toHex = ([r, g, b]: Rgb) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** Relative luminance, WCAG 2.x. */
function luminance([r, g, b]: Rgb): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Contrast ratio of two colours, 1 to 21. */
export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function toHsl([r, g, b]: Rgb): [number, number, number] {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

function fromHsl(h: number, s: number, l: number): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/** The colour itself when it already reads on the surface, else the nearest lighter (or darker) tint of its hue that does. */
function readable(rgb: Rgb, surface: Rgb, lighten: boolean): Rgb {
  if (contrast(rgb, surface) >= TARGET) return rgb;
  const [h, s, l] = toHsl(rgb);
  for (let step = 1; step <= 100; step++) {
    const next = lighten ? l + step / 100 : l - step / 100;
    if (next < 0 || next > 1) break;
    const tint = fromHsl(h, s, next);
    if (contrast(tint, surface) >= TARGET) return tint;
  }
  return lighten ? [255, 255, 255] : [0, 0, 0];
}

/** Drawn when a plant has no colour, or one this cannot read (a colour name): the brand green. */
const FALLBACK: Rgb = [11, 81, 52];

/** The two tints of a plant colour, always as #rrggbb. */
export function plantInk(color: string | null | undefined): PlantInk {
  const rgb = parse(color ?? '') ?? FALLBACK;
  return { light: toHex(readable(rgb, LIGHT_SURFACE, false)), dark: toHex(readable(rgb, DARK_SURFACE, true)) };
}

/**
 * Both tints as CSS variables, for the `style` of the element that shows a plant.
 * With PLANT_FC in its `className`, `var(--fc)` is the tint for the theme on screen
 * there and in everything inside it, with no script watching the theme.
 */
export function plantVars(color: string | null | undefined): Record<string, string> {
  const ink = plantInk(color);
  return { '--fc-light': ink.light, '--fc-dark': ink.dark };
}

export const PLANT_FC = '[--fc:var(--fc-light)] dark:[--fc:var(--fc-dark)]';
