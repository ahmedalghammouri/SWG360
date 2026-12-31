#!/usr/bin/env node
/**
 * The demo guide, in a real browser.
 *
 * The guide walks a presenter through the demo scenario on top of the screens.
 * These checks hold it to its promises:
 *   - off by default: a browser that never asked for it gets nothing drawn and nothing stored;
 *   - `?guide=on` after any address switches it on in that browser only, `?guide=off` and
 *     the guide's own End switch it off again;
 *   - it keeps its place across a reload and across signing in;
 *   - it holds two tours: the focused one, which a browser follows unless told otherwise, and the
 *     complete one; the contents list switches between them and keeps the step both hold, and
 *     `?guide=focus` or `?guide=full` starts one from its beginning;
 *   - a browser signed in as another account starts at that account's scene, on the complete
 *     tour when only that tour speaks to the account (the operator tablet);
 *   - it points and explains only: walking through every step sends no write to the API;
 *   - a press on the guide does not close a dialog that is open on the page;
 *   - sign-in lands on the digital twin on a wide screen, and on the cockpit on a phone.
 *
 * Needs the demo plant (seed + first-boot demo flow), the API and the web app.
 *
 * Usage: node scripts/demo-guide.mjs
 * Env:   SWG_WEB (default http://localhost:4000), PW_CHROMIUM (optional browser path),
 *        SWG_SHOTS (optional folder for screenshots).
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const WEB = process.env.SWG_WEB ?? 'http://localhost:4000';
const PASSWORD = process.env.SEED_PASSWORD ?? 'Swg360!demo';
const SHOTS = process.env.SWG_SHOTS ?? '';
const KEY = 'swg360-demo-guide';

const c = { g: (s) => `\x1b[32m${s}\x1b[0m`, r: (s) => `\x1b[31m${s}\x1b[0m`, d: (s) => `\x1b[2m${s}\x1b[0m`, b: (s) => `\x1b[1m${s}\x1b[0m` };
let failed = 0;
function check(title, pass, detail = '') {
  if (!pass) failed += 1;
  console.log(`  ${pass ? c.g('✓') : c.r('✗')} ${title}${detail ? c.d(`  ${detail}`) : ''}`);
  return pass;
}

const GUIDE = '[data-demo-guide]';
const CARD = '[data-demo-guide="card"]';
const RING = '[data-demo-guide="ring"]';
// the guide's own button in the top bar of a platform screen, and the floating chip a screen without a top bar keeps
const BAR = '[data-demo-guide="bar"]';
const CHIP = '[data-demo-guide="chip"]';
// the place the top bar keeps for that button: there on every platform screen, empty while the guide is off
const BAR_PLACE = '#swg360-guide-bar';

export async function settle(page, ms = 600) {
  try { await page.waitForLoadState('networkidle', { timeout: 15000 }); } catch { /* live pages keep polling */ }
  await page.waitForTimeout(ms);
}
export async function shot(page, name) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`) }).catch(() => undefined);
}
export async function newContext(browser, { width = 1440, height = 900, lang = 'ar', mobile = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: 'en-GB', timezoneId: 'Asia/Riyadh', isMobile: mobile, hasTouch: mobile });
  await ctx.addCookies([{ name: 'locale', value: lang, url: WEB }]);
  // Map tiles and web fonts are not part of this check: answer at once instead of waiting on the network.
  await ctx.route((url) => !url.href.startsWith(WEB) && !/^(data|blob):/.test(url.href), (r) => r.abort());
  return ctx;
}
export async function signIn(page, who) {
  if (!new URL(page.url()).pathname.startsWith('/login')) await page.goto(`${WEB}/login?factory=DMM`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('button[type="submit"]:not([disabled])', { timeout: 30000 });
  await page.fill('input[type="email"]', `${who}@swg360.demo`);
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login') && u.pathname !== '/', { timeout: 45000 });
}
const stepLabel = async (page) => (await page.locator(`${CARD}, ${CHIP}, ${BAR}`).first().getAttribute('data-guide-step')) ?? '';
const tourName = async (page) => (await page.locator(`${CARD}, ${CHIP}, ${BAR}`).first().getAttribute('data-guide-tour')) ?? '';
/** Press Next until the tour ends; returns the number of steps seen. */
async function walk(page) {
  let steps = 1;
  for (let i = 0; i < 150; i++) {
    const next = page.locator(`${CARD} [data-guide-act="next"]`).first();
    if (!(await next.count())) break;
    await next.click();
    steps += 1;
  }
  await page.waitForTimeout(800);
  return steps;
}
const act = (page, name) => page.locator(`${GUIDE} [data-guide-act="${name}"]`).first();
const stored = (page) => page.evaluate((k) => { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return 'unreadable'; } }, KEY);
const press = (page, name) => act(page, name).click();
/**
 * Whether the ring stands on what the step points at. The ring follows its step a moment after the card
 * does: it is placed once the page has drawn the step, and it looks again every 0.7 s, so on a page that is
 * still receiving its figures one reading taken at once after a press can still find the ring of the step
 * before. What the guide promises is that the ring arrives on the target, so that is waited for, for a few
 * of its looks at most.
 */
async function ringOn(page, target, ms = 5000) {
  for (const until = Date.now() + ms; ;) {
    const ring = await page.locator(RING).first().boundingBox({ timeout: 800 }).catch(() => null);
    const box = await target.boundingBox({ timeout: 800 }).catch(() => null);
    const on = !!ring && !!box && Math.abs(ring.x - box.x) < 12 && Math.abs(ring.y - box.y) < 12;
    if (on || Date.now() > until) return { on, ring, box };
    await page.waitForTimeout(100);
  }
}
const where = (b) => (b ? `${Math.round(b.x)},${Math.round(b.y)}` : 'not found');

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM || undefined });
  // The guide is drawn inside an error boundary that reports "[demo guide] not shown" when it fails.
  const errors = [];
  const watch = (p) => p.on('console', (m) => { if (m.text().includes('[demo guide]')) errors.push(m.text()); });

  // ── 1. off by default ────────────────────────────────────────────────────────────────
  console.log(c.b('\nOff by default'));
  {
    const ctx = await newContext(browser);
    const page = await ctx.newPage();
    watch(page);
    const chunks = [];
    page.on('request', (r) => { if (/demo-guide|scenario/.test(r.url())) chunks.push(r.url()); });
    await page.goto(`${WEB}/`, { waitUntil: 'domcontentloaded' }); await settle(page, 1200);
    check('the plant map draws no guide', (await page.locator(GUIDE).count()) === 0);
    await signIn(page, 'plant.manager');
    await settle(page, 1500);
    check('sign-in on a wide screen lands on the digital twin', new URL(page.url()).pathname === '/twin', new URL(page.url()).pathname);
    await page.goto(`${WEB}/cockpit`, { waitUntil: 'domcontentloaded' }); await settle(page, 1200);
    check('a platform page draws no guide', (await page.locator(GUIDE).count()) === 0);
    const place = await page.locator(BAR_PLACE).evaluate((el) => ({ inBar: !!el.closest('header'), empty: el.childElementCount === 0, width: Math.round(el.getBoundingClientRect().width) })).catch(() => null);
    check('its place in the top bar is empty and takes no room', !!place && place.inBar && place.empty && place.width === 0, JSON.stringify(place));
    check('nothing is stored in the browser for it', (await stored(page)) === null);
    await ctx.close();
  }

  // ── 2. switched on from the address, in this browser only ────────────────────────────
  console.log(c.b('\nSwitched on with ?guide=on'));
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  watch(page);
  const writes = [];
  page.on('request', (r) => {
    const u = r.url();
    if (r.method() !== 'GET' && r.method() !== 'OPTIONS' && u.includes('/api/') && !/\/auth\/(login|refresh)/.test(u)) writes.push(`${r.method()} ${u.replace(WEB, '')}`);
  });
  await page.goto(`${WEB}/?guide=on`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(CARD, { timeout: 20000 }).catch(() => undefined);
  check('the guide card shows on the plant map', (await page.locator(CARD).count()) === 1);
  check('the address is tidied', !page.url().includes('guide='), page.url().replace(WEB, ''));
  check('it starts at the opening, step 0-1', (await stepLabel(page)) === '0-1', await stepLabel(page));
  check('a browser that never chose a tour follows the focused one', (await tourName(page)) === 'focus', await tourName(page));
  check('the card is drawn right to left in Arabic', (await page.locator(CARD).getAttribute('dir')) === 'rtl');
  // The guide and the AI chat assistant are two things: the guide has its own name and its own mark (a compass),
  // and wears nothing of the assistant's (its face in a speech bubble).
  const named = ((await page.locator(`${CARD} [data-guide="name"]`).textContent().catch(() => '')) ?? '').trim();
  check('the guide names itself a tour guide and wears its own mark, not the chat assistant’s',
    named === 'مرشد الجولة' && (await page.locator(`${CARD} svg.tgm`).count()) === 1 && (await page.locator(`${GUIDE} svg.aim`).count()) === 0, named);
  await shot(page, '01-map-guide-on');
  // The plant map has no top bar, so the folded guide stays on the page as a small floating chip.
  await press(page, 'fold');
  check('on the plant map, which has no top bar, the folded guide is a floating chip', (await page.locator(CARD).count()) === 0 && (await page.locator(CHIP).count()) === 1 && (await page.locator(BAR).count()) === 0);
  // The chip floats without a rest, so the press is made where it is at that moment, without waiting for it to hold still.
  await act(page, 'unfold').click({ force: true });
  check('and the chip opens the card again', (await page.locator(CARD).count()) === 1 && (await page.locator(CHIP).count()) === 0);
  await press(page, 'next');
  check('Next moves to step 0-2', (await stepLabel(page)) === '0-2', await stepLabel(page));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector(CARD, { timeout: 20000 }).catch(() => undefined);
  check('the place is kept across a reload', (await stepLabel(page)) === '0-2', await stepLabel(page));
  await press(page, 'scenes');
  await page.locator(`${CARD} [data-guide-scene="1"]`).click();
  check('the scene list jumps to scene 1', (await stepLabel(page)) === '1-1', await stepLabel(page));
  check('the step quotes the menu entry as the Arabic screen names it', (await page.locator(CARD).innerText()).includes('«دورة العمل»'));
  await press(page, 'scenes');
  await page.locator(`${CARD} [data-guide-scene="0"]`).click();
  await press(page, 'next');
  await signIn(page, 'plant.manager');
  await page.waitForSelector(CARD, { timeout: 20000 }).catch(() => undefined);
  check('the place is kept across signing in', (await stepLabel(page)) === '0-2', await stepLabel(page));

  // ── 3. pointing: the menu entry of the step ──────────────────────────────────────────
  console.log(c.b('\nPointing and explaining'));
  await page.goto(`${WEB}/cycle`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(CARD, { timeout: 20000 });
  // On a platform screen the guide's own button stands in the top bar, with its name, its mark and its step.
  await page.waitForSelector(`header ${BAR}`, { timeout: 8000 }).catch(() => undefined);
  const inBar = page.locator(`header ${BAR_PLACE} ${BAR}`);
  const barName = ((await inBar.locator('[data-guide="name"]').textContent().catch(() => '')) ?? '').trim();
  // signed in, the screen follows the account's own language, so the name is read in whichever it is
  const guideName = (await page.evaluate(() => document.documentElement.lang)) === 'ar' ? 'مرشد الجولة' : 'Tour guide';
  check('on a platform screen the guide’s button stands in the top bar, with its own name and mark',
    (await inBar.count()) === 1 && barName === guideName && (await inBar.locator('svg.tgm').count()) === 1 && (await inBar.locator('svg.aim').count()) === 0, barName);
  check('the button shows the step the card is on', (await inBar.getAttribute('data-guide-step')) === (await page.locator(CARD).getAttribute('data-guide-step')), (await inBar.getAttribute('data-guide-step')) ?? '');
  await press(page, 'scenes');
  await page.locator(`${CARD} [data-guide-scene="1"]`).click();
  await page.waitForSelector(RING, { timeout: 8000 }).catch(() => undefined);
  const { on: onEntry, ring, box: entry } = await ringOn(page, page.locator('aside a[href="/cycle"]').first());
  check('a ring is drawn around the menu entry of the step', onEntry, ring && entry ? `ring ${Math.round(ring.x)},${Math.round(ring.y)} entry ${Math.round(entry.x)},${Math.round(entry.y)}` : 'not found');
  check('the ring takes no clicks', (await page.locator(RING).first().evaluate((el) => getComputedStyle(el).pointerEvents).catch(() => '')) === 'none');
  const text = await page.locator(CARD).innerText();
  check('the account of the scene is recognised', text.includes('plant.manager'));
  await shot(page, '02-cycle-step');

  // ── 4. it carries out nothing: every step, no write ──────────────────────────────────
  console.log(c.b('\nThe guide carries out nothing'));
  await press(page, 'scenes');
  await press(page, 'restart');
  const before = page.url();
  const focused = await walk(page);
  check('Next walks all 40 steps of the focused tour to its closing', focused === 40 && (await stepLabel(page)) === '8-1', `${focused} steps, at ${await stepLabel(page)}`);
  check('walking the steps does not move the page', page.url() === before, page.url().replace(WEB, ''));
  check('walking the steps sends no write to the API', writes.length === 0, writes.slice(0, 3).join(' ; '));

  // ── the two tours: the focused one and the complete one ───────────────────────────────
  console.log(c.b('\nThe two tours'));
  {
    const chosen = (name) => act(page, name).getAttribute('aria-checked');
    await press(page, 'scenes');
    check('the contents list offers both tours, the focused one chosen', (await chosen('tour-focus')) === 'true' && (await chosen('tour-full')) === 'false');
    await shot(page, '02a-tours');
    await press(page, 'tour-full');
    check('from a step only the focused tour holds, the complete tour opens at its start', (await stepLabel(page)) === '0-1' && (await tourName(page)) === 'full', `${await tourName(page)} ${await stepLabel(page)}`);
    check('the choice is kept in this browser', (await stored(page))?.tour === 'full' && (await chosen('tour-full')) === 'true');
    await page.locator(`${CARD} [data-guide-scene="13"]`).click();
    check('the complete tour holds the AI centre as scene 13', (await stepLabel(page)) === '13-1', await stepLabel(page));
    await press(page, 'scenes');
    await press(page, 'tour-focus');
    check('a step both tours hold is kept when the tour changes: 13-1 becomes 7-1', (await stepLabel(page)) === '7-1' && (await tourName(page)) === 'focus', `${await tourName(page)} ${await stepLabel(page)}`);
    await press(page, 'tour-full');
    check('and back again', (await stepLabel(page)) === '13-1' && (await tourName(page)) === 'full', `${await tourName(page)} ${await stepLabel(page)}`);
    await press(page, 'restart');
    const complete = await walk(page);
    check('Next walks all 95 steps of the complete tour to its closing', complete === 95 && (await stepLabel(page)) === '15-1', `${complete} steps, at ${await stepLabel(page)}`);
    check('the complete tour moves no page and sends no write either', page.url() === before && writes.length === 0, `${page.url().replace(WEB, '')} ${writes.slice(0, 3).join(' ; ')}`);
  }

  // ── the card can be dragged, and stays where it was put ───────────────────────────────
  console.log(c.b('\nDragging the assistant'));
  {
    const grip = page.locator(`${CARD} [data-guide-act="drag"]`).first();
    const b0 = await page.locator(CARD).boundingBox();
    const g0 = await grip.boundingBox();
    const from = { x: g0.x + g0.width / 2, y: g0.y + g0.height / 2 };
    // towards the middle of the window, whichever corner it starts in
    const dx = b0.x > 500 ? -260 : 260;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx / 2, from.y - 60, { steps: 6 });
    await page.mouse.move(from.x + dx, from.y - 120, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const b1 = await page.locator(CARD).boundingBox();
    check('dragging the header moves the card', Math.abs(b1.x - (b0.x + dx)) < 12 && Math.abs(b1.y - (b0.y - 120)) < 12, `${Math.round(b0.x)},${Math.round(b0.y)} -> ${Math.round(b1.x)},${Math.round(b1.y)}`);
    check('the drag did not press anything: same step, card still open', (await stepLabel(page)) === '15-1' && (await page.locator(CARD).count()) === 1);
    check('the card stays inside the window', b1.x >= 0 && b1.y >= 0 && b1.x + b1.width <= 1440 && b1.y + b1.height <= 900, JSON.stringify(b1));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector(CARD, { timeout: 20000 });
    await page.waitForTimeout(500);
    const b2 = await page.locator(CARD).boundingBox();
    check('its place is kept after a reload', Math.abs(b2.x - b1.x) < 3 && Math.abs(b2.y - b1.y) < 3, `${Math.round(b2.x)},${Math.round(b2.y)}`);
    await shot(page, '02b-dragged');
    await press(page, 'side');
    await page.waitForTimeout(300);
    const b3 = await page.locator(CARD).boundingBox();
    check('the side button puts it back in its corner', Math.abs(b3.x - b0.x) < 3 && Math.abs(b3.y - b0.y) < 3, `${Math.round(b3.x)},${Math.round(b3.y)}`);
    check('the buttons of the header still work after a drag', (await stored(page))?.pos === undefined);
  }

  // ── the explanation can be hidden ─────────────────────────────────────────────────────
  console.log(c.b('\nHiding the explanation'));
  {
    const text = page.locator(`${CARD} [data-guide-part="text"]`);
    check('the explanation shows by default', (await text.count()) === 1);
    await press(page, 'text');
    await page.waitForTimeout(200);
    check('the eye button hides the explanation, the card and its step stay', (await text.count()) === 0 && (await page.locator(CARD).count()) === 1 && (await stepLabel(page)) === '15-1');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector(CARD, { timeout: 20000 });
    check('it stays hidden after a reload', (await text.count()) === 0 && (await stored(page))?.text === false);
    await press(page, 'show-text');
    await page.waitForTimeout(200);
    check('"Show the explanation" brings it back', (await text.count()) === 1);
  }

  // ── 6. fold, end, off ────────────────────────────────────────────────────────────────
  console.log(c.b('\nFold, end, and off again'));
  await press(page, 'fold');
  check('folded, only its button in the top bar is left: no card and no chip over the page',
    (await page.locator(CARD).count()) === 0 && (await page.locator(CHIP).count()) === 0 && (await page.locator(`header ${BAR}`).count()) === 1 && (await stored(page))?.min === true);
  check('the button says the card is folded', (await act(page, 'bar-toggle').getAttribute('aria-expanded')) === 'false');
  await press(page, 'bar-toggle');
  check('the button in the top bar opens the card again', (await page.locator(CARD).count()) === 1 && (await act(page, 'bar-toggle').getAttribute('aria-expanded')) === 'true');
  await press(page, 'bar-toggle');
  check('and folds it', (await page.locator(CARD).count()) === 0 && (await page.locator(CHIP).count()) === 0);
  await press(page, 'bar-toggle');
  await press(page, 'end');
  await page.waitForTimeout(300);
  check('End removes the guide from the screen', (await page.locator(GUIDE).count()) === 0);
  check('End keeps the place for later', (await stored(page))?.on === false);
  await page.goto(`${WEB}/cockpit?guide=on`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(CARD, { timeout: 20000 }).catch(() => undefined);
  check('?guide=on brings it back where it was, on the tour it followed', (await page.locator(CARD).count()) === 1 && (await stepLabel(page)) === '15-1' && (await tourName(page)) === 'full', await stepLabel(page).catch(() => '?'));
  await page.goto(`${WEB}/cockpit?guide=off`, { waitUntil: 'domcontentloaded' }); await settle(page, 800);
  check('?guide=off removes it and forgets it', (await page.locator(GUIDE).count()) === 0 && (await stored(page)) === null);
  await page.goto(`${WEB}/cockpit?guide=full`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(CARD, { timeout: 20000 }).catch(() => undefined);
  check('?guide=full starts the complete tour', (await tourName(page)) === 'full' && (await stepLabel(page)) === '0-1' && !page.url().includes('guide='), `${await tourName(page).catch(() => '?')} ${await stepLabel(page).catch(() => '?')}`);
  await press(page, 'next');
  await page.goto(`${WEB}/cockpit?guide=focus`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(CARD, { timeout: 20000 }).catch(() => undefined);
  await page.waitForTimeout(400);
  check('?guide=focus goes to the focused tour, from its beginning', (await tourName(page)) === 'focus' && (await stepLabel(page)) === '0-1', `${await tourName(page).catch(() => '?')} ${await stepLabel(page).catch(() => '?')}`);
  await ctx.close();

  // ── 7. another account, another window ───────────────────────────────────────────────
  console.log(c.b('\nAnother account in its own window'));
  {
    const c2 = await newContext(browser, { lang: 'en' });
    const p2 = await c2.newPage();
    watch(p2);
    await p2.goto(`${WEB}/login?factory=DMM`, { waitUntil: 'domcontentloaded' });
    await signIn(p2, 'planner');
    await p2.goto(`${WEB}/orders?guide=on`, { waitUntil: 'domcontentloaded' });
    await p2.waitForSelector(CARD, { timeout: 20000 }).catch(() => undefined);
    check('signed in as the planner, the focused tour starts at the planner\'s scene', (await stepLabel(p2)) === '2-1' && (await tourName(p2)) === 'focus', `${await tourName(p2).catch(() => '?')} ${await stepLabel(p2).catch(() => '?')}`);
    check('in English the card is drawn left to right', (await p2.locator(CARD).getAttribute('dir')) === 'ltr');
    check('and quotes the menu entry in English', (await p2.locator(CARD).innerText()).includes('“Production schedule”'));
    await shot(p2, '04-planner-english');
    // Next in the top bar moves the tour on from a folded guide, and opens the card on the new step.
    await press(p2, 'fold');
    await press(p2, 'bar-next');
    check('Next in the top bar moves to the next step and opens the card on it', (await p2.locator(CARD).count()) === 1 && (await stepLabel(p2)) === '2-2', await stepLabel(p2).catch(() => '?'));
    check('in English the button in the top bar is named Tour guide', ((await p2.locator(`${BAR} [data-guide="name"]`).textContent().catch(() => '')) ?? '').trim() === 'Tour guide');
    await p2.goto(`${WEB}/orders?guide=full`, { waitUntil: 'domcontentloaded' });
    await p2.waitForSelector(CARD, { timeout: 20000 }).catch(() => undefined);
    await p2.waitForTimeout(400);
    check('the complete tour starts at the planner\'s scene too', (await stepLabel(p2)) === '4-1' && (await tourName(p2)) === 'full', `${await tourName(p2).catch(() => '?')} ${await stepLabel(p2).catch(() => '?')}`);
    check('and quotes its menu entry in English', (await p2.locator(CARD).innerText()).includes('“Orders and planning”'));
    await c2.close();
  }

  // ── the safety officer: the camera clip of an alert ──────────────────────────────────
  console.log(c.b('\nThe camera clip of an alert'));
  {
    const c6 = await newContext(browser);
    const p6 = await c6.newPage();
    watch(p6);
    await p6.goto(`${WEB}/login?factory=DMM`, { waitUntil: 'domcontentloaded' });
    await signIn(p6, 'hse.officer');
    await p6.goto(`${WEB}/safety?guide=on`, { waitUntil: 'domcontentloaded' });
    await p6.waitForSelector(CARD, { timeout: 20000 }).catch(() => undefined);
    check('signed in as the safety officer, the focused tour starts at the clip of an alert', (await stepLabel(p6)) === '6-3' && (await tourName(p6)) === 'focus', `${await tourName(p6).catch(() => '?')} ${await stepLabel(p6).catch(() => '?')}`);
    const tab = p6.getByRole('tab', { name: /التنبيهات|Alerts/ }).first();
    await tab.waitFor({ timeout: 20000 }).catch(() => undefined);
    await p6.waitForSelector(RING, { timeout: 8000 }).catch(() => undefined);
    const onTab = await ringOn(p6, tab);
    check('it points at the tab that lists the alerts', onTab.on, onTab.on ? '' : `ring ${where(onTab.ring)} tab ${where(onTab.box)}`);
    await tab.click();
    const clip = p6.locator('[data-guide="clip-open"]').first();
    await clip.waitFor({ timeout: 20000 }).catch(() => undefined);
    // The card stands over the end of the table, where the clips are: it points at nothing it covers.
    await press(p6, 'side');
    const onClip = await ringOn(p6, clip);
    check('then at the clip of an alert, once the alerts are listed and the card is out of the way', onClip.on, onClip.on ? '' : `ring ${where(onClip.ring)} clip ${where(onClip.box)}`);
    await shot(p6, '04b-safety-clip');
    await c6.close();
  }

  // ── 5. a dialog of the page stays open under a press on the guide ────────────────────
  console.log(c.b('\nA dialog of the page'));
  {
    const c5 = await newContext(browser);
    const p5 = await c5.newPage();
    watch(p5);
    const w5 = [];
    p5.on('request', (r) => { if (r.method() !== 'GET' && r.method() !== 'OPTIONS' && r.url().includes('/api/') && !/\/auth\/(login|refresh)/.test(r.url())) w5.push(`${r.method()} ${r.url().replace(WEB, '')}`); });
    await p5.goto(`${WEB}/login?factory=DMM`, { waitUntil: 'domcontentloaded' });
    await signIn(p5, 'quality.manager');
    await p5.goto(`${WEB}/quality?guide=on`, { waitUntil: 'domcontentloaded' });
    await p5.waitForSelector(CARD, { timeout: 20000 }).catch(() => undefined);
    check('signed in as the quality manager, the focused tour starts at the quality scene', (await stepLabel(p5)) === '4-1' && (await tourName(p5)) === 'focus', `${await tourName(p5).catch(() => '?')} ${await stepLabel(p5).catch(() => '?')}`);
    await p5.goto(`${WEB}/quality?guide=full`, { waitUntil: 'domcontentloaded' });
    await p5.waitForSelector(CARD, { timeout: 20000 }).catch(() => undefined);
    await p5.waitForTimeout(400);
    check('and the complete tour at its quality scene', (await stepLabel(p5)) === '7-1', await stepLabel(p5).catch(() => '?'));
    await press(p5, 'next'); await press(p5, 'next'); await press(p5, 'next');
    const raise = p5.locator('main button', { hasText: /Raise an NCR|فتح تقرير عدم مطابقة/ }).first();
    await raise.waitFor({ timeout: 20000 }).catch(() => undefined);
    const onRaise = await ringOn(p5, raise);
    check('step 7-4 points at the button that raises an NCR', (await stepLabel(p5)) === '7-4' && onRaise.on, onRaise.on ? '' : `ring ${where(onRaise.ring)} button ${where(onRaise.box)}`);
    await raise.click();
    const dialog = p5.locator('[role="dialog"]').first();
    const opened = await dialog.waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
    check('the page opens its dialog as usual with the guide on', opened);
    if (opened) {
      await press(p5, 'scenes');
      await p5.waitForTimeout(500);
      check('a press on the guide leaves the dialog open', await dialog.isVisible());
      await press(p5, 'scenes');
      await press(p5, 'next');
      await p5.waitForTimeout(300);
      check('Next on the guide works over the dialog and leaves it open', (await stepLabel(p5)) === '7-5' && (await dialog.isVisible()), await stepLabel(p5));
      await shot(p5, '03-dialog-open');
      await p5.keyboard.press('Escape');
    }
    check('nothing was written: the NCR was not raised by the guide', w5.length === 0, w5.slice(0, 3).join(' ; '));
    await c5.close();
  }

  // ── 8. the tablet and the phone ──────────────────────────────────────────────────────
  console.log(c.b('\nTablet and phone'));
  {
    const c3 = await newContext(browser, { width: 1180, height: 820, mobile: true });
    const p3 = await c3.newPage();
    watch(p3);
    await p3.goto(`${WEB}/login?factory=DMM`, { waitUntil: 'domcontentloaded' });
    await signIn(p3, 'operator1');
    await p3.goto(`${WEB}/hub?guide=on`, { waitUntil: 'domcontentloaded' });
    await p3.waitForSelector(CARD, { timeout: 20000 }).catch(() => undefined);
    check('on the operator tablet the guide follows the complete tour, at the tablet steps', (await stepLabel(p3)) === '5-4' && (await tourName(p3)) === 'full', `${await tourName(p3).catch(() => '?')} ${await stepLabel(p3).catch(() => '?')}`);
    await shot(p3, '05-tablet');
    await press(p3, 'fold');
    check('the tablet has no top bar: folded, the guide is a floating chip there', (await p3.locator(CHIP).count()) === 1 && (await p3.locator(BAR).count()) === 0);
    await c3.close();

    const c4 = await newContext(browser, { width: 390, height: 800, mobile: true });
    const p4 = await c4.newPage();
    await p4.goto(`${WEB}/login?factory=DMM`, { waitUntil: 'domcontentloaded' });
    await signIn(p4, 'plant.manager');
    await settle(p4, 1000);
    check('sign-in on a phone lands on the cockpit', new URL(p4.url()).pathname === '/cockpit', new URL(p4.url()).pathname);
    check('and draws no guide', (await p4.locator(GUIDE).count()) === 0);
    await c4.close();
  }

  check('the guide never failed to draw', errors.length === 0, errors.slice(0, 2).join(' ; ').slice(0, 300));
  await browser.close();
  console.log(failed ? c.r(`\n${failed} check(s) failed`) : c.g('\nAll demo guide checks passed'));
  process.exit(failed ? 1 : 0);
}

// run as a script; another browser check takes the helpers above (opening a browser as the checks do, signing in) by import
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(c.r('FAILED'), e); process.exit(1); });
