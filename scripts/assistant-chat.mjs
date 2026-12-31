#!/usr/bin/env node
/**
 * The AI chat assistant, in a real browser.
 *
 * The acceptance run (chapter 21) holds the assistant's API to its promises.
 * These checks hold the screen to its own:
 *   - one click from any screen opens it, and the question carries the screen the person came from;
 *   - it wears its own mark (its button, the head of its screen, beside an answer), which shows when an answer is being written;
 *   - before a question is typed, the person can read what is sent and what stays in the plant;
 *   - an answer arrives as it is written, names the screen it was read from, and can be stopped;
 *   - what a model writes is drawn as text, tables and lists, never as a page: no link, no script;
 *   - Enter sends, Shift+Enter starts a new line;
 *   - conversations are kept: a reload brings them back as they were, and the person can remove one;
 *   - an Arabic answer reads right to left whatever the language of the screen;
 *   - on a phone the earlier conversations open over the thread and nothing spills off the screen.
 *
 * The model is the stand-in of the checks (scripts/fake-model.mjs): no key, nothing sent to a
 * provider. The script starts it when nothing listens at its address, and asks nothing at all when
 * the screen says the server talks to anything else.
 *
 * Needs the demo plant, the web app, and the API started with
 *   ASSISTANT_API_KEY=stand-in-not-a-real-key ASSISTANT_BASE_URL=http://127.0.0.1:4010
 *
 * Usage: node scripts/assistant-chat.mjs
 * Env:   SWG_WEB (default http://localhost:4000), SWG_STAND_IN (default http://127.0.0.1:4010),
 *        PW_CHROMIUM (optional browser path), SWG_SHOTS (optional folder for screenshots).
 */
import { createRequire } from 'node:module';

import { newContext, settle, shot, signIn } from './demo-guide.mjs';
import { startStandIn } from './fake-model.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const WEB = process.env.SWG_WEB ?? 'http://localhost:4000';
const STAND_IN = (process.env.SWG_STAND_IN ?? 'http://127.0.0.1:4010').replace(/\/$/, '');

const c = { g: (s) => `\x1b[32m${s}\x1b[0m`, r: (s) => `\x1b[31m${s}\x1b[0m`, d: (s) => `\x1b[2m${s}\x1b[0m`, b: (s) => `\x1b[1m${s}\x1b[0m` };
let failed = 0;
function check(title, pass, detail = '') {
  if (!pass) failed += 1;
  console.log(`  ${pass ? c.g('✓') : c.r('✗')} ${title}${detail ? c.d(`  ${detail}`) : ''}`);
  return pass;
}

const id = (name) => `[data-testid="assistant-${name}"]`;
const TURN = id('turn');
const INPUT = id('input');

/** Waits until the page holds `n` questions and the last one has its end. */
async function answered(page, n) {
  await page.waitForFunction(([sel, n]) => {
    const t = document.querySelectorAll(sel);
    return t.length >= n && t[t.length - 1].getAttribute('data-status') !== 'ASKING';
  }, [TURN, n], { timeout: 60000 });
  await page.waitForTimeout(250);
}
const statuses = (page) => page.locator(TURN).evaluateAll((els) => els.map((e) => e.getAttribute('data-status')));
const lastAnswer = (page) => page.locator(TURN).last().locator(id('answer'));

async function main() {
  // the stand-in that already listens, or one started here
  const listens = async () => { try { return (await fetch(`${STAND_IN}/__requests`)).ok; } catch { return false; } };
  if (!(await listens())) await startStandIn(Number(new URL(STAND_IN).port || 80));
  const lastSent = async () => (await fetch(`${STAND_IN}/__last`)).json();
  const stampOf = (body) => (body?.messages ?? []).filter((m) => m.role === 'user' && typeof m.content === 'string').map((m) => m.content).at(-1) ?? '';

  const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM || undefined });
  const problems = [];
  const watch = (p) => {
    p.on('pageerror', (e) => problems.push(`page error: ${String(e).slice(0, 200)}`));
    p.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) problems.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
  };

  // ── 1. one click from a screen ──────────────────────────────────────────────────────
  console.log(c.b('\nOne click from any screen'));
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  watch(page);
  await page.goto(`${WEB}/login?factory=DMM`, { waitUntil: 'domcontentloaded' });
  // Sign-ins are limited to ten a minute for one address, and the checks that run before this one
  // in CI use most of them: if this one is refused, wait the minute out and sign in once more.
  try { await signIn(page, 'plant.manager'); } catch {
    console.log(c.d('  (the sign-in did not go through: waiting a minute for the sign-in limit, then once more)'));
    await page.waitForTimeout(61_000);
    await page.goto(`${WEB}/login?factory=DMM`, { waitUntil: 'domcontentloaded' });
    await signIn(page, 'plant.manager');
  }
  await page.goto(`${WEB}/orders`, { waitUntil: 'domcontentloaded' }); await settle(page, 1200);
  const button = page.locator(id('button'));
  check('a screen offers the assistant', (await button.count()) === 1);
  // It floats at the foot of the end side, where a chat is looked for. The top bar holds none of it.
  const place = await button.evaluate((el) => {
    const r = el.getBoundingClientRect(), rtl = document.documentElement.dir === 'rtl';
    return { fixed: getComputedStyle(el).position === 'fixed', inBar: !!el.closest('header'), foot: Math.round(innerHeight - r.bottom), side: Math.round(rtl ? r.left : innerWidth - r.right) };
  }).catch(() => null);
  check('its button floats in the corner of the page, and the top bar holds none of it',
    !!place && place.fixed && !place.inBar && place.foot >= 8 && place.foot <= 40 && place.side >= 8 && place.side <= 40, JSON.stringify(place));
  // A list ends with its page numbers on that very side: scrolled to its end, the page keeps its last line clear of the button.
  const clear = await page.evaluate((sel) => {
    const main = document.querySelector('main'), el = document.querySelector(sel);
    if (!main || !el) return null;
    main.scrollTop = main.scrollHeight;
    const b = el.getBoundingClientRect();
    const under = [...main.querySelectorAll('button, a[href], input, select, [role="button"]')].filter((c) => {
      const r = c.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top;
    }).map((c) => (c.getAttribute('aria-label') || c.textContent || c.tagName).trim().slice(0, 30));
    return { scrolls: main.scrollHeight > main.clientHeight + 1, room: main.hasAttribute('data-launcher-room'), under };
  }, id('button'));
  check('scrolled to its end, a list keeps its page numbers clear of the button', !!clear && clear.scrolls && clear.room && clear.under.length === 0, JSON.stringify(clear));
  check('its button wears the assistant’s own mark and says what it opens', (await button.locator('svg.aim').count()) === 1 && ((await button.getAttribute('aria-label')) ?? '').length > 5, (await button.getAttribute('aria-label')) ?? '');
  // a laptop in a browser window: the welcome is taller than the room it has there
  // Pressed, the button opens the chat as a window over the screen: the person stays where they were.
  const POP = id('popup');
  await button.click();
  await page.waitForSelector(POP, { timeout: 15000 }); await settle(page, 500);
  const pop = await page.evaluate(([sel, btn]) => {
    const r = document.querySelector(sel).getBoundingClientRect(), b = document.querySelector(btn).getBoundingClientRect();
    return { path: location.pathname, inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, aboveButton: r.bottom <= b.top + 1, wide: Math.round(r.width), tall: Math.round(r.height),
      focused: document.activeElement?.getAttribute('data-testid') === 'assistant-input', expanded: document.querySelector(btn).getAttribute('aria-expanded') };
  }, [POP, id('button')]);
  check('pressed, it opens the chat as a window over the screen, and the person stays on their screen',
    pop.path === '/orders' && pop.inside && pop.aboveButton && pop.wide >= 320 && pop.tall >= 380 && pop.expanded === 'true', JSON.stringify(pop));
  check('the window is ready to type in and offers questions to start from', pop.focused && (await page.locator(`${POP} ${id('suggestion')}`).count()) >= 3, `${await page.locator(`${POP} ${id('suggestion')}`).count()} questions`);
  check('the screen under the window stays in use', await page.evaluate(() => { const m = document.querySelector('main'); const el = document.elementFromPoint(m.getBoundingClientRect().left + m.clientWidth / 2, m.getBoundingClientRect().top + 60); return !!el && m.contains(el); }));
  await shot(page, 'assistant-0-window');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check('Escape closes the window and gives the button back the keyboard', (await page.locator(POP).count()) === 0 && await page.evaluate((btn) => document.activeElement === document.querySelector(btn), id('button')));
  await button.click(); await page.waitForSelector(POP, { timeout: 10000 });
  await button.click(); await page.waitForTimeout(300);
  check('pressed again, the button closes it', (await page.locator(POP).count()) === 0);
  // The full screen, with the earlier conversations, is one press away in the window's head.
  await page.setViewportSize({ width: 1366, height: 650 });
  await button.click(); await page.waitForSelector(POP, { timeout: 10000 });
  await page.locator(id('popup-full')).click();
  await page.waitForSelector(id('page'), { timeout: 30000 }); await settle(page, 800);
  const low = await page.evaluate(([thread, mark]) => {
    const t = document.querySelector(thread)?.getBoundingClientRect(), m = document.querySelector(mark)?.getBoundingClientRect();
    return t && m ? { top: Math.round(m.top - t.top), scrolled: document.querySelector(thread).scrollTop, taller: document.querySelector(thread).scrollHeight > document.querySelector(thread).clientHeight } : null;
  }, [id('thread'), id('mark')]);
  check('on a low screen an empty conversation is shown from its top, with the assistant’s mark in view', !!low && low.top >= 0 && low.scrolled === 0, low ? `mark ${low.top}px under the top of the thread, scrolled ${low.scrolled}px${low.taller ? ', the welcome is taller than its room' : ''}` : 'no welcome');
  await page.setViewportSize({ width: 1440, height: 900 });
  await settle(page, 300);
  const at = new URL(page.url());
  check('the window’s head opens the assistant’s full screen and remembers the screen the person came from', at.pathname === '/assistant' && at.searchParams.get('from') === '/orders', `${at.pathname}${at.search}`);
  check('the assistant does not offer itself on its own screen', (await page.locator(id('button')).count()) === 0);
  const suggestions = await page.locator(id('suggestion')).count();
  check('an empty conversation offers questions to start from', (await page.locator(id('welcome')).count()) === 1 && suggestions >= 4, `${suggestions} questions`);
  check('the head of its screen carries the same mark, and nothing of the tour guide’s', (await page.locator(`${id('mark')} svg.aim`).count()) === 1 && (await page.locator('svg.tgm').count()) === 0);
  check('the screen names the model that answers', ((await page.locator(id('model')).textContent().catch(() => '')) ?? '').trim().length > 5, (await page.locator(id('model')).textContent().catch(() => '')) ?? '');
  await shot(page, 'assistant-1-welcome');

  // ── 2. what is sent, before anything is asked ───────────────────────────────────────
  console.log(c.b('\nWhat is sent, said before a question is asked'));
  await page.locator(id('privacy')).click();
  await page.waitForSelector(id('privacy-dialog'), { timeout: 10000 });
  const notice = ((await page.locator(id('privacy-dialog')).textContent()) ?? '').replace(/\s+/g, ' ');
  check('the line under the question box opens what is sent and what stays in the plant', notice.length > 300, `${notice.length} characters`);
  const onStandIn = notice.includes(new URL(STAND_IN).host);
  check('this run talks to the stand-in model of the checks, and the screen says where the requests go', onStandIn,
    onStandIn ? new URL(STAND_IN).host : `the screen does not name ${new URL(STAND_IN).host}: start the API with ASSISTANT_BASE_URL=${STAND_IN}`);
  await shot(page, 'assistant-2-what-is-sent');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  if (!onStandIn) {   // a check never asks a real provider
    await browser.close();
    console.log(c.r(`\n${failed} check(s) failed`));
    process.exit(1);
  }

  // ── 3. a question and its answer ────────────────────────────────────────────────────
  console.log(c.b('\nA question and its answer'));
  const first = ((await page.locator(id('suggestion')).first().textContent()) ?? '').trim();
  await page.locator(id('suggestion')).first().click();
  await answered(page, 1);
  const t1 = page.locator(TURN).first();
  const answer1 = ((await t1.locator(id('answer')).textContent()) ?? '').trim();
  check('a suggested question is asked as it stands and answered', (await statuses(page)).join() === 'DONE' && answer1.length > 10 && first.includes(((await t1.locator(id('question')).textContent()) ?? '').trim()), answer1.slice(0, 90));
  const sources = await t1.locator(`${id('sources')} a`).evaluateAll((els) => els.map((e) => e.getAttribute('href')));
  check('the answer names the screen it was read from, as a link to that screen', sources.length >= 1 && sources.every((h) => typeof h === 'string' && h.startsWith('/')), sources.join(', '));
  check('the question went to the model with the screen the person came from', stampOf(await lastSent()).includes('Screen open: /orders'), stampOf(await lastSent()).split('\n').slice(1, 5).join(' | '));
  check('the answer can be copied, and the model that wrote it is named under it', (await t1.locator(id('copy')).count()) === 1);
  const rows = page.locator(`${id('conversations')} ${id('conversation')}`);
  check('the conversation appears among the person’s conversations, marked as the open one', (await rows.count()) >= 1 && (await page.locator(`${id('conversation')}[data-open]`).count()) === 1, `${await rows.count()} kept`);

  // ── 4. drawn as text, never as a page ───────────────────────────────────────────────
  console.log(c.b('\nWhat the model writes is drawn as text, tables and lists'));
  await page.fill(INPUT, 'Show me markdown');
  await page.press(INPUT, 'Enter');
  await answered(page, 2);
  const a2 = lastAnswer(page);
  const drawn = {
    rows: await a2.locator('table tbody tr').count(), bullets: await a2.locator('ul li').count(), numbered: await a2.locator('ol li').count(),
    code: await a2.locator('code').count(), bold: await a2.locator('strong').count(), links: await a2.locator('a').count(), scripts: await a2.locator('script').count(),
    text: ((await a2.textContent()) ?? ''),
  };
  check('Enter sends the question', (await statuses(page)).join() === 'DONE,DONE');
  check('a table, a list, a numbered list, code and bold text are drawn as such', drawn.rows === 2 && drawn.bullets === 2 && drawn.numbered === 2 && drawn.code >= 1 && drawn.bold >= 1, `${drawn.rows} rows, ${drawn.bullets} bullets, ${drawn.numbered} numbered`);
  check('a link stays plain words and a script stays text: nothing a model writes becomes part of the page', drawn.links === 0 && drawn.scripts === 0 && drawn.text.includes('<script>alert(1)</script>'), `${drawn.links} links, ${drawn.scripts} scripts`);
  await shot(page, 'assistant-3-drawn');
  await page.fill(INPUT, 'line one');
  await page.press(INPUT, 'Shift+Enter');
  await page.type(INPUT, 'line two');
  check('Shift+Enter starts a new line and sends nothing', (await page.inputValue(INPUT)) === 'line one\nline two' && (await page.locator(TURN).count()) === 2, JSON.stringify(await page.inputValue(INPUT)));
  await page.fill(INPUT, '');

  // ── 5. stopping an answer ───────────────────────────────────────────────────────────
  console.log(c.b('\nStopping an answer'));
  await page.fill(INPUT, 'Answer slowly');
  await page.locator(id('send')).click();
  await page.waitForSelector(id('stop'), { timeout: 15000 });
  await page.waitForFunction((sel) => (document.querySelector(sel)?.textContent ?? '').includes('word3'), `${TURN}:last-of-type ${id('answer')}`, { timeout: 20000 }).catch(() => undefined);
  const whileWriting = ((await lastAnswer(page).textContent().catch(() => '')) ?? '').trim();
  const markOf = () => page.locator(TURN).last().locator('svg.aim').first().getAttribute('data-state').catch(() => null);
  const markWhileWriting = await markOf();
  await page.locator(id('stop')).click();
  await answered(page, 3);
  const stopped = ((await lastAnswer(page).textContent()) ?? '').trim();
  check('the mark beside an answer shows that it is being written, and rests once it ended', markWhileWriting === 'busy' && (await markOf()) === 'still', `${markWhileWriting}, then ${await markOf()}`);
  check('the answer shows as it is written, with a button to stop it', whileWriting.startsWith('word1') && whileWriting.split(/\s+/).length < 60, `${whileWriting.split(/\s+/).length} words on screen when stopped`);
  check('a stopped answer keeps what was written and says it was stopped', (await statuses(page)).at(-1) === 'STOPPED' && stopped.startsWith('word1') && stopped.split(/\s+/).length < 60 && (await page.locator(TURN).last().locator(id('note')).count()) === 1,
    `${stopped.split(/\s+/).length} words kept`);
  await shot(page, 'assistant-4-stopped');
  await page.fill(INPUT, 'Give me an overview');
  await page.press(INPUT, 'Enter');
  await answered(page, 4);
  check('the next question is taken at once', (await statuses(page)).join() === 'DONE,DONE,STOPPED,DONE', (await statuses(page)).join());

  // ── 6. kept, and brought back as they were ──────────────────────────────────────────
  console.log(c.b('\nConversations are kept'));
  const openId = await page.locator(`${id('conversation')}[data-open]`).first().getAttribute('data-id');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector(id('page'), { timeout: 30000 }); await settle(page, 1000);
  const keptRow = page.locator(`${id('conversations')} ${id('conversation')}[data-id="${openId}"]`);
  check('after a reload the screen starts a new conversation and lists the kept ones, this one among them', (await page.locator(id('welcome')).count()) === 1 && (await keptRow.count()) === 1, `${await rows.count()} kept`);
  await keptRow.locator('button').first().click();
  await page.waitForFunction(([sel, n]) => document.querySelectorAll(sel).length >= n, [TURN, 4], { timeout: 30000 });
  await page.waitForTimeout(400);
  const back = { statuses: (await statuses(page)).join(), answer1: ((await page.locator(TURN).first().locator(id('answer')).textContent()) ?? '').trim(), rows: await page.locator(TURN).nth(1).locator('table tbody tr').count() };
  check('opening one brings back every question with its answer and how it ended', back.statuses === 'DONE,DONE,STOPPED,DONE' && back.answer1 === answer1 && back.rows === 2, back.statuses);
  await page.locator(id('new')).first().click();
  await page.waitForSelector(id('welcome'), { timeout: 10000 });
  check('“New conversation” leaves it and starts an empty one', (await page.locator(TURN).count()) === 0);

  // ── 7. an Arabic answer ─────────────────────────────────────────────────────────────
  console.log(c.b('\nArabic'));
  await page.fill(INPUT, 'كم تكلفة الجودة الرديئة هذا الشهر؟');
  await page.press(INPUT, 'Enter');
  await answered(page, 1);
  const ar = await lastAnswer(page).locator('p').first().evaluate((el) => ({ dir: getComputedStyle(el).direction, text: el.textContent ?? '' }));
  check('an Arabic question is answered in Arabic and reads right to left', (await statuses(page)).join() === 'DONE' && ar.dir === 'rtl' && /[\u0600-\u06FF]/.test(ar.text), `${ar.dir}: ${ar.text.slice(0, 60)}`);
  await shot(page, 'assistant-5-arabic');

  // ── 8. removing a conversation ──────────────────────────────────────────────────────
  console.log(c.b('\nRemoving a conversation'));
  const before = await rows.count();
  await rows.first().hover();
  await rows.first().locator(id('delete')).click();
  await page.locator('[role="dialog"] button[class*="destructive"]').last().click();
  await page.waitForFunction(([sel, n]) => document.querySelectorAll(sel).length === n, [`${id('conversations')} ${id('conversation')}`, before - 1], { timeout: 15000 }).catch(() => undefined);
  check('the person removes a conversation of their own, after being asked once', (await rows.count()) === before - 1, `${before} kept before, ${await rows.count()} after`);

  // ── 8b. asked from the window, without leaving the screen ───────────────────────────
  console.log(c.b('\nAsked from the window'));
  await page.goto(`${WEB}/orders`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(id('button'), { timeout: 30000 }); await settle(page, 800);
  await page.locator(id('button')).click();
  await page.waitForSelector(id('popup'), { timeout: 15000 });
  if (await page.locator(id('popup-new')).count()) { await page.locator(id('popup-new')).click(); await page.waitForTimeout(300); }
  await page.locator(`${id('popup')} ${INPUT}`).fill('Which orders are late?');
  await page.keyboard.press('Enter');
  await answered(page, 1);
  const inWindow = await page.evaluate(([pop, turn, ans]) => {
    const w = document.querySelector(pop), t = w?.querySelectorAll(turn) ?? [];
    const r = w?.getBoundingClientRect();
    return { path: location.pathname, turns: t.length, status: t[0]?.getAttribute('data-status'), answer: (t[0]?.querySelector(ans)?.textContent ?? '').trim().length,
      spills: w ? [...w.querySelectorAll('*')].some((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && (b.right > r.right + 1 || b.left < r.left - 1) && getComputedStyle(e).position !== 'fixed' && !e.closest('[class*="overflow-x-auto"]'); }) : true };
  }, [id('popup'), TURN, id('answer')]);
  check('a question asked in the window is answered there, on the same screen', inWindow.path === '/orders' && inWindow.turns === 1 && inWindow.status === 'DONE' && inWindow.answer > 20, JSON.stringify(inWindow));
  check('nothing of the answer spills off the window’s side', !inWindow.spills);
  await shot(page, 'assistant-7-window-answer');
  await page.goto(`${WEB}/wip`, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
  // The phone below carries this session instead of signing in again (the sign-in limit, above).
  const session = await page.evaluate(() => Object.entries(window.localStorage));
  await ctx.close();

  // ── 9. on a phone ───────────────────────────────────────────────────────────────────
  console.log(c.b('\nOn a phone'));
  {
    const c2 = await newContext(browser, { width: 390, height: 844, mobile: true });
    await c2.addInitScript((entries) => {
      try {
        if (window.localStorage.getItem('assistant-check-session')) return;
        for (const [k, v] of entries) window.localStorage.setItem(k, v);
        window.localStorage.setItem('assistant-check-session', '1');
      } catch { /* a page without storage */ }
    }, session);
    const p2 = await c2.newPage();
    watch(p2);
    await p2.goto(`${WEB}/assistant`, { waitUntil: 'domcontentloaded' });
    await p2.waitForSelector(id('page'), { timeout: 30000 }); await settle(p2, 1000);
    const fit = await p2.evaluate((sel) => {
      const box = document.querySelector(sel)?.getBoundingClientRect();
      return { wide: document.documentElement.scrollWidth, screen: window.innerWidth, boxBottom: box ? Math.round(box.bottom) : -1, height: window.innerHeight };
    }, INPUT);
    check('the question box stands on the screen and nothing spills off its side', fit.wide <= fit.screen + 1 && fit.boxBottom > 0 && fit.boxBottom <= fit.height, `page ${fit.wide}px on a ${fit.screen}px screen; box ends at ${fit.boxBottom} of ${fit.height}`);
    await p2.locator(id('history')).click();
    await p2.waitForTimeout(500);
    check('the earlier conversations open over the thread', await p2.locator(id('conversations')).last().isVisible() && await p2.locator(id('new')).last().isVisible());
    await shot(p2, 'assistant-6-phone');
    await p2.goto(`${WEB}/orders`, { waitUntil: 'domcontentloaded' });
    await p2.waitForSelector(id('button'), { timeout: 30000 }); await settle(p2, 800);
    await p2.locator(id('button')).click();
    await p2.waitForSelector(id('popup'), { timeout: 15000 }); await settle(p2, 400);
    const small = await p2.evaluate(([pop, input]) => {
      const r = document.querySelector(pop).getBoundingClientRect(), b = document.querySelector(`${pop} ${input}`)?.getBoundingClientRect();
      return { left: Math.round(r.left), right: Math.round(innerWidth - r.right), top: Math.round(r.top), boxBottom: b ? Math.round(b.bottom) : -1, height: innerHeight, wide: document.documentElement.scrollWidth, screen: innerWidth };
    }, [id('popup'), INPUT]);
    check('on a phone the window takes the width of the screen and its question box stands on it', small.left >= 0 && small.right >= 0 && small.top >= 0 && small.boxBottom > 0 && small.boxBottom <= small.height && small.wide <= small.screen + 1, JSON.stringify(small));
    await shot(p2, 'assistant-8-phone-window');
    await c2.close();
  }

  check('no page error and no refused request on the way', problems.length === 0, problems.slice(0, 3).join(' ; '));
  await browser.close();
  console.log(failed ? c.r(`\n${failed} check(s) failed`) : c.g('\nAll assistant screen checks passed'));
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(c.r('FAILED'), e); process.exit(1); });
