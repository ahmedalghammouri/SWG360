/**
 * The demo guide's steps, checked without a browser:
 *  - the two tours (the focused one and the complete one) hold the scenes and steps agreed;
 *  - every step is complete in both languages;
 *  - every interface label it quotes ([[…]]) exists in the Arabic translation files,
 *    in the namespace the guide reads it from, so the guide never quotes a name the
 *    Arabic screen does not show;
 *  - every screen a step opens is a page of the app;
 *  - no password and no signature PIN is written in it.
 */
import * as fs from 'fs';
import * as path from 'path';

import { ACCOUNTS, DEFAULT_TOUR, EVERY_STEP, TOURS, accountOf, firstStepOfAccount, indexOfStep, labelsIn, partsOf, tourFor, tourOf, type L } from './scenario';

const FULL = TOURS.full;
const FOCUS = TOURS.focus;
const BOTH = [FOCUS, FULL];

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
  for (const tour of BOTH) {
    all.push({ where: `${tour.id} tour title`, t: tour.title }, { where: `${tour.id} tour about`, t: tour.about });
    for (const sc of tour.scenes) all.push({ where: `${tour.id} scene ${sc.no} title`, t: sc.title }, { where: `${tour.id} scene ${sc.no} who`, t: sc.who }, { where: `${tour.id} scene ${sc.no} message`, t: sc.message });
  }
  for (const s of EVERY_STEP) {
    all.push({ where: `${s.id} title`, t: s.title }, { where: `${s.id} say`, t: s.say });
    s.do.forEach((d, i) => all.push({ where: `${s.id} do ${i + 1}`, t: d }));
    (s.points ?? []).forEach((p, i) => all.push({ where: `${s.id} point ${i + 1}`, t: p }));
    if (s.shows) all.push({ where: `${s.id} shows`, t: s.shows });
    if (s.note) all.push({ where: `${s.id} note`, t: s.note });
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

  it('holds the complete tour: scenes 0 to 15, 93 steps, 120 minutes', () => {
    expect(FULL.scenes.map((s) => s.no)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(FULL.steps.length).toBe(93);
    expect(FULL.minutes).toBe(120);
    expect(FULL.steps[0].label).toBe('0-1');
    expect(FULL.steps[FULL.steps.length - 1].label).toBe('15-1');
  });

  it('holds the focused tour: the eight questions in scenes 0 to 8, 38 steps, 56 minutes', () => {
    expect(FOCUS.scenes.map((s) => s.no)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(FOCUS.steps.length).toBe(38);
    expect(FOCUS.minutes).toBe(56);
    // the client's questions in the order of the work, not the order they were asked: work cycle, scheduling, auto-schedule, quality, reports and export, video, AI
    expect(FOCUS.scenes.slice(1, 8).map((s) => s.steps[0].id)).toEqual(['cycle-page', 'schedule', 'auto-open', 'quality', 'reports', 'twin-record', 'ai-briefing']);
    expect(FOCUS.steps[FOCUS.steps.length - 1].label).toBe('8-1');
  });

  it('starts a browser on the focused tour, and keeps every step of it in the complete tour too', () => {
    expect(DEFAULT_TOUR).toBe('focus');
    expect(tourOf(undefined)).toBe(FOCUS);
    expect(tourOf('something else')).toBe(FOCUS);
    expect(tourOf('full')).toBe(FULL);
    const full = new Set(FULL.steps.map((s) => s.step.id));
    // its own opening and closing, and "follow a job", which the complete tour shows as the journey of a job
    expect(FOCUS.steps.map((s) => s.step.id).filter((id) => !full.has(id))).toEqual(['focus-opening', 'cycle-follow', 'focus-closing']);
  });

  it('keeps the tour a browser chose, and else picks the one that holds its step or its account', () => {
    expect(tourFor('full', undefined, 'planner')).toBe(FULL);
    expect(tourFor('focus', 'cockpit', 'operator1')).toBe(FOCUS);
    // never chosen: the focused tour for the accounts it speaks to, and before anyone signs in
    expect(tourFor(undefined, undefined, null)).toBe(FOCUS);
    expect(tourFor(undefined, undefined, 'plant.manager')).toBe(FOCUS);
    expect(tourFor(undefined, undefined, 'planner')).toBe(FOCUS);
    expect(tourFor(undefined, undefined, 'hse.officer')).toBe(FOCUS);
    // the complete tour for an account only it has: the tablet, the department leader, the administrator
    expect(tourFor(undefined, undefined, 'operator1')).toBe(FULL);
    expect(tourFor(undefined, undefined, 'elec.leader')).toBe(FULL);
    expect(tourFor(undefined, undefined, 'admin')).toBe(FULL);
    // a browser that stopped at a step of the earlier guide goes on where it was
    expect(tourFor(undefined, 'cockpit', 'plant.manager')).toBe(FULL);
    expect(tourFor(undefined, 'schedule', 'operator1')).toBe(FOCUS);
    expect(tourFor(undefined, 'no-such-step', 'operator1')).toBe(FOCUS);
  });

  it('holds no scene without steps and no step that does not exist', () => {
    for (const tour of BOTH) {
      for (const sc of tour.scenes) expect([tour.id, sc.no, sc.steps.length > 0, sc.minutes > 0]).toEqual([tour.id, sc.no, true, true]);
      for (const s of tour.steps) expect([tour.id, s.label, typeof s.step?.id]).toEqual([tour.id, s.label, 'string']);
    }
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
    for (const s of EVERY_STEP) {
      const texts = [s.say, ...s.do, ...(s.points ?? []), ...(s.shows ? [s.shows] : []), ...(s.note ? [s.note] : [])];
      for (const t of texts) {
        expect([s.id, t.ar, script.ar.test(t.ar)]).toEqual([s.id, t.ar, false]);
        expect([s.id, t.en, script.en.test(t.en)]).toEqual([s.id, t.en, false]);
      }
    }
  });

  it('gives every step a unique id and, unless it is an overview, something to try on the screen', () => {
    for (const tour of BOTH) {
      const ids = tour.steps.map((s) => s.step.id);
      expect([tour.id, new Set(ids).size]).toEqual([tour.id, ids.length]);
    }
    for (const s of EVERY_STEP) expect([s.id, s.where === 'talk' || s.do.length > 0]).toEqual([s.id, true]);
    expect(indexOfStep(FULL, 'cockpit')).toBeGreaterThan(0);
    expect(indexOfStep(FOCUS, 'cockpit')).toBe(-1);
    expect(indexOfStep(FOCUS, 'ai-briefing')).toBeGreaterThan(0);
    expect(indexOfStep(FULL, 'no-such-step')).toBe(-1);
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
    for (const s of EVERY_STEP) for (const p of s.point ?? []) {
      const [kind, ...rest] = p.split(':');
      const value = rest.join(':');
      expect(['nav', 'text', 'lit', 'title', 'aria', 'css']).toContain(kind);
      if ((kind === 'text' || kind === 'title' || kind === 'aria') && !ar.swg[value]) missing.push(`${s.id}: ${p}`);
      if (kind === 'nav' && !isPage(value)) missing.push(`${s.id}: ${p} is not a page`);
    }
    expect(missing).toEqual([]);
  });

  it('opens only screens that exist', () => {
    for (const s of EVERY_STEP) if (s.route) expect([s.id, isPage(s.route)]).toEqual([s.id, true]);
  });

  it('names only accounts of the demo plant, and finds the first scene of each', () => {
    for (const tour of BOTH) for (const s of tour.steps) {
      const a = accountOf(s);
      if (a) expect(Object.keys(ACCOUNTS)).toContain(a);
    }
    expect(FULL.steps[firstStepOfAccount(FULL, 'planner')].scene.no).toBe(4);
    expect(FULL.steps[firstStepOfAccount(FULL, 'operator1')].step.id).toBe('tablet-home');
    expect(FULL.steps[firstStepOfAccount(FULL, 'quality.manager')].label).toBe('7-1');
    expect(FULL.steps[firstStepOfAccount(FULL, 'hse.officer')].step.id).toBe('clip-watch');
    expect(FOCUS.steps[firstStepOfAccount(FOCUS, 'planner')].label).toBe('2-1');
    expect(FOCUS.steps[firstStepOfAccount(FOCUS, 'quality.manager')].label).toBe('4-1');
    expect(FOCUS.steps[firstStepOfAccount(FOCUS, 'hse.officer')].label).toBe('6-3');
    expect(firstStepOfAccount(FOCUS, 'operator1')).toBe(-1);
    expect(firstStepOfAccount(FULL, 'nobody')).toBe(-1);
    expect(firstStepOfAccount(FULL, null)).toBe(-1);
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
