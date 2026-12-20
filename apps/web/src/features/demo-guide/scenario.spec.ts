/**
 * The demo guide's steps, checked without a browser:
 *  - every step is complete in both languages;
 *  - every interface label it quotes ([[…]]) exists in the Arabic translation files,
 *    in the namespace the guide reads it from, so the guide never quotes a name the
 *    Arabic screen does not show;
 *  - every screen a step opens is a page of the app;
 *  - no password and no signature PIN is written in it.
 */
import * as fs from 'fs';
import * as path from 'path';

import { ACCOUNTS, SCENES, STEPS, TOTAL_MINUTES, accountOf, firstStepOfAccount, indexOfStep, labelsIn, partsOf, type L } from './scenario';

const LOCALES = path.resolve(__dirname, '../../locales/ar');
const APP = path.resolve(__dirname, '../../app');

/** The Arabic resources, merged the way lib/i18n.ts merges them: namespace → key → text. */
function arabic(): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = { nav: {}, swg: {}, apps: {} };
  for (const f of fs.readdirSync(LOCALES).filter((x) => x.endsWith('.json'))) {
    const d = JSON.parse(fs.readFileSync(path.join(LOCALES, f), 'utf8')) as Record<string, unknown>;
    const name = f.replace(/\.json$/, '');
    if (name in out) Object.assign(out[name], d);
    for (const ns of Object.keys(out)) {
      const sub = d[ns];
      if (sub && typeof sub === 'object') Object.assign(out[ns], sub);
    }
  }
  return out;
}

function texts(): Array<{ where: string; t: L }> {
  const all: Array<{ where: string; t: L }> = [];
  for (const sc of SCENES) {
    all.push({ where: `scene ${sc.no} title`, t: sc.title }, { where: `scene ${sc.no} who`, t: sc.who }, { where: `scene ${sc.no} message`, t: sc.message });
    for (const s of sc.steps) {
      all.push({ where: `${s.id} title`, t: s.title }, { where: `${s.id} say`, t: s.say });
      s.do.forEach((d, i) => all.push({ where: `${s.id} do ${i + 1}`, t: d }));
      (s.points ?? []).forEach((p, i) => all.push({ where: `${s.id} point ${i + 1}`, t: p }));
      if (s.shows) all.push({ where: `${s.id} shows`, t: s.shows });
      if (s.note) all.push({ where: `${s.id} note`, t: s.note });
    }
  }
  return all;
}

/** Does a path of the app exist as a page (dynamic segments match anything)? */
function isPage(route: string): boolean {
  const segs = route.split('?')[0].split('/').filter(Boolean);
  const walk = (dir: string, i: number): boolean => {
    if (i === segs.length) return fs.existsSync(path.join(dir, 'page.tsx'));
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      if (/^\(.+\)$/.test(e.name)) { if (walk(path.join(dir, e.name), i)) return true; continue; }
      if (e.name === segs[i] || /^\[.+\]$/.test(e.name)) { if (walk(path.join(dir, e.name), i + 1)) return true; }
    }
    return false;
  };
  return walk(APP, 0);
}

describe('demo guide scenario', () => {
  const ar = arabic();

  it('follows the approved scenario: scenes 0 to 11, 62 steps, 77 minutes', () => {
    expect(SCENES.map((s) => s.no)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(STEPS.length).toBe(62);
    expect(TOTAL_MINUTES).toBe(77);
  });

  it('has every text in Arabic and in English', () => {
    for (const { where, t } of texts()) {
      expect([where, t.ar.trim().length > 0]).toEqual([where, true]);
      expect([where, t.en.trim().length > 0]).toEqual([where, true]);
      expect([where, /[\u0600-\u06FF]/.test(t.ar)]).toEqual([where, true]);
    }
  });

  it('explains the system to whoever reads it, and never reads as a script for a presenter', () => {
    const script = { ar: /(اشرح|نشرح|أشرح|المرشد|لا نضغط|سنعود|نتركها|بدون ضغط|قبل الشرح|بعد الشرح)/, en: /\b(presenter|the guide|no click|start talking|keep talking|explain the|we do not press|after the explanation)\b/i };
    for (const s of STEPS) {
      const texts = [s.step.say, ...s.step.do, ...(s.step.points ?? []), ...(s.step.shows ? [s.step.shows] : []), ...(s.step.note ? [s.step.note] : [])];
      for (const t of texts) {
        expect([s.step.id, t.ar, script.ar.test(t.ar)]).toEqual([s.step.id, t.ar, false]);
        expect([s.step.id, t.en, script.en.test(t.en)]).toEqual([s.step.id, t.en, false]);
      }
    }
  });

  it('gives every step a unique id and, unless it is an overview, something to try on the screen', () => {
    const ids = STEPS.map((s) => s.step.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of STEPS) expect([s.step.id, s.step.where === 'talk' || s.step.do.length > 0]).toEqual([s.step.id, true]);
    expect(indexOfStep('cockpit')).toBeGreaterThan(0);
    expect(indexOfStep('no-such-step')).toBe(-1);
  });

  it('quotes only interface labels that the Arabic screen has, the same in both languages', () => {
    const missing: string[] = [];
    for (const { where, t } of texts()) {
      const a = labelsIn(t.ar).map(([ns, k]) => `${ns}:${k}`).sort();
      const e = labelsIn(t.en).map(([ns, k]) => `${ns}:${k}`).sort();
      expect([where, a]).toEqual([where, e]);
      for (const [ns, key] of labelsIn(t.ar)) if (!ar[ns]?.[key]) missing.push(`${where}: [[${ns}:${key}]]`);
    }
    expect(missing).toEqual([]);
  });

  it('points only at labels the Arabic screen has', () => {
    const missing: string[] = [];
    for (const s of STEPS) for (const p of s.step.point ?? []) {
      const [kind, ...rest] = p.split(':');
      const value = rest.join(':');
      expect(['nav', 'text', 'lit', 'title', 'aria', 'css']).toContain(kind);
      if ((kind === 'text' || kind === 'title' || kind === 'aria') && !ar.swg[value]) missing.push(`${s.step.id}: ${p}`);
      if (kind === 'nav' && !isPage(value)) missing.push(`${s.step.id}: ${p} is not a page`);
    }
    expect(missing).toEqual([]);
  });

  it('opens only screens that exist', () => {
    for (const s of STEPS) if (s.step.route) expect([s.step.id, isPage(s.step.route)]).toEqual([s.step.id, true]);
  });

  it('names only accounts of the demo plant, and finds the first scene of each', () => {
    for (const s of STEPS) {
      const a = accountOf(s);
      if (a) expect(Object.keys(ACCOUNTS)).toContain(a);
    }
    expect(STEPS[firstStepOfAccount('planner')].scene.no).toBe(4);
    expect(STEPS[firstStepOfAccount('operator1')].step.id).toBe('tablet-home');
    expect(firstStepOfAccount('nobody')).toBe(-1);
    expect(firstStepOfAccount(null)).toBe(-1);
  });

  it('holds no password and no signature PIN', () => {
    for (const { where, t } of texts()) for (const v of [t.ar, t.en]) {
      expect([where, /swg360!|password\s*[:=]|\b1234\b/i.test(v)]).toEqual([where, false]);
    }
  });

  it('splits a text into plain parts and labels', () => {
    expect(partsOf('Open [[nav:OEE]] then [[30 days]].')).toEqual([
      { text: 'Open ' }, { ns: 'nav', key: 'OEE' }, { text: ' then ' }, { ns: 'swg', key: '30 days' }, { text: '.' },
    ]);
  });
});
