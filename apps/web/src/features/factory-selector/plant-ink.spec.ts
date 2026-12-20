/**
 * The plant colour on the landing map and the sign-in page.
 *
 * It is drawn as text (the plant code, the Enter button) on a dark page and on
 * a light one, and it comes from the plant's settings, so it can be any colour.
 * These pin down the one promise the screens rely on: whatever the colour, the
 * tint handed back for a theme reads on that theme's surfaces.
 */
import { contrast, plantInk, plantVars, PLANT_FC } from './plant-ink';

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

/** The surfaces the plant colour is drawn on: page and card, in each theme. */
const DARK: Rgb[] = [[4, 18, 11], [2, 10, 6], [12, 24, 18]];
const LIGHT: Rgb[] = [[255, 255, 255], [248, 250, 250], [246, 250, 248]];

const COLOURS = ['#0B5134', '#00d4ff', '#ef4444', '#F5B800', '#000000', '#ffffff', '#808080', '#1d4ed8', '#7c3aed', '#3fa679', '#ff00ff', '#123'];

describe('plantInk', () => {
  it.each(COLOURS)('%s reads on the dark page and on the light one (WCAG AA, 4.5:1)', (colour) => {
    const ink = plantInk(colour);
    expect(ink.dark).toMatch(/^#[0-9a-f]{6}$/);
    expect(ink.light).toMatch(/^#[0-9a-f]{6}$/);
    for (const surface of DARK) expect(contrast(rgb(ink.dark), surface)).toBeGreaterThanOrEqual(4.5);
    for (const surface of LIGHT) expect(contrast(rgb(ink.light), surface)).toBeGreaterThanOrEqual(4.5);
  });

  it('leaves a colour alone on the theme where it already reads', () => {
    // The demo plant's deep green is fine on white; a bright cyan is fine on dark.
    expect(plantInk('#0B5134').light).toBe('#0b5134');
    expect(plantInk('#00d4ff').dark).toBe('#00d4ff');
  });

  it('lightens the deep green of the demo plant for the dark page, keeping it green', () => {
    const [r, g, b] = rgb(plantInk('#0B5134').dark);
    expect(g).toBeGreaterThan(r);
    expect(g).toBeGreaterThan(b);
    expect(contrast([r, g, b], [4, 18, 11])).toBeGreaterThan(contrast(rgb('#0b5134'), [4, 18, 11]));
  });

  it('reads the notations the database uses: short hex, hex with alpha, rgb() and rgba()', () => {
    expect(plantInk('#fff').dark).toBe('#ffffff');
    expect(plantInk('#00d4ff80').dark).toBe('#00d4ff');
    expect(plantInk('rgb(0, 212, 255)').dark).toBe('#00d4ff');
    expect(plantInk('rgba(0,212,255,0.4)').dark).toBe('#00d4ff');
  });

  it.each(['', 'teal', 'rgb(300,0,0)', '"><img src=x onerror=alert(1)>', null, undefined])(
    'falls back to the brand green for %p, so nothing unread reaches a style or the pin markup',
    (colour) => {
      expect(plantInk(colour as string | null | undefined)).toEqual(plantInk('#0B5134'));
    },
  );
});

describe('plantVars', () => {
  it('gives both tints as the variables PLANT_FC chooses between', () => {
    const ink = plantInk('#0B5134');
    expect(plantVars('#0B5134')).toEqual({ '--fc-light': ink.light, '--fc-dark': ink.dark });
    expect(PLANT_FC).toContain('[--fc:var(--fc-light)]');
    expect(PLANT_FC).toContain('dark:[--fc:var(--fc-dark)]');
  });
});
