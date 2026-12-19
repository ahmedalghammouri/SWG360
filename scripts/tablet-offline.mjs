#!/usr/bin/env node
/**
 * The operator tablet without network (gap 11), in a real browser.
 *
 * An operator is in the middle of a step on the tablet when the network drops.
 * They keep working: resume, record a check, pause, reload the tablet, resume,
 * complete. When the network returns the tablet sends it all in order, and:
 *   - the step on the server is where the operator left it, with each labour
 *     segment once and booked at the time it was tapped, not at the time it arrived;
 *   - an action whose answer was lost (the server did it, the tablet never heard)
 *     is sent again and NOT done twice;
 *   - an action the server refuses on arrival is shown to the operator with the
 *     server's reason, and can be removed.
 *
 * Needs the demo plant (seed + first-boot demo flow), the API and a production
 * web build (`next build && next start`: the service worker is not used by `next dev`).
 *
 * Usage: node scripts/tablet-offline.mjs
 * Env:   SWG_WEB (default http://localhost:4000), SWG_API (default http://localhost:3001/api/v1),
 *        SWG_PG (postgres url, required: the records are counted in the database),
 *        PW_CHROMIUM (optional browser path), SWG_SHOTS (optional folder for screenshots).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const WEB = process.env.SWG_WEB ?? 'http://localhost:4000';
const API = process.env.SWG_API ?? 'http://localhost:3001/api/v1';
const PG = process.env.SWG_PG;
const PASSWORD = process.env.SEED_PASSWORD ?? 'Swg360!demo';
const SHOTS = process.env.SWG_SHOTS ?? '';
// How long the tablet stays offline after the last tap: the bookings must show the tap times, not this delay.
const OFFLINE_MS = Number(process.env.SWG_OFFLINE_MS ?? 45_000);

if (!PG) { console.error('SWG_PG is required'); process.exit(2); }

const c = { g: (s) => `\x1b[32m${s}\x1b[0m`, r: (s) => `\x1b[31m${s}\x1b[0m`, d: (s) => `\x1b[2m${s}\x1b[0m`, b: (s) => `\x1b[1m${s}\x1b[0m` };
let failed = 0;
function check(title, pass, detail = '') {
  if (!pass) failed += 1;
  console.log(`  ${pass ? c.g('✓') : c.r('✗')} ${title}${detail ? c.d(`  ${detail}`) : ''}`);
  return pass;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sql = (q) => execFileSync('psql', [PG, '-At', '-F', '|', '-c', q], { encoding: 'utf8' }).trim();
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;

async function api(token, method, path, body) {
  const res = await fetch(API + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json?.data ?? json };
}
const login = async (who) => (await api(null, 'POST', '/auth/login', { email: `${who}@swg360.demo`, password: PASSWORD })).body;

/**
 * A step an operator can do now: their pre-check done, started and paused
 * through the API, so the tablet opens it in the middle of the work.
 */
async function pickStep() {
  let fallback = null;
  for (const who of ['operator2', 'operator1', 'operator3']) {
    const s = await login(who);
    const token = s.accessToken;
    const stations = await api(token, 'GET', '/data/stations?pageSize=200');
    const seen = new Set();
    for (const st of stations.body.rows ?? stations.body.data ?? []) {
      const q = await api(token, 'GET', `/production/stations/${st.id}/queue`);
      for (const o of (q.body?.queue ?? []).filter((x) => x.status === 'READY')) {
        if (seen.has(o.id)) continue;
        seen.add(o.id);
        const panelId = o.panelId ?? o.panel?.id ?? sql(`select "panelId" from panel_operations where id = ${lit(o.id)}`);
        const target = { panelId, operationId: o.id };
        const pc = await api(token, 'GET', `/floor/precheck?panelId=${panelId}&operationId=${o.id}`);
        if (pc.status === 200 && !pc.body.ready) {
          await api(token, 'POST', '/floor/precheck/docs', target);
          await api(token, 'POST', '/floor/precheck/tools', { ...target, toolIds: (pc.body.tools ?? []).filter((x) => x.ok).map((x) => x.id) });
          await api(token, 'POST', '/floor/precheck/safety', { ...target, noticeIds: (pc.body.notices ?? []).map((x) => x.id) });
        }
        const started = await api(token, 'POST', `/production/operations/${o.id}/start`, { stationId: st.id });
        if (started.status >= 300) continue;
        // Whether the step could be completed as it is (asked while it runs), and whether it has a pass/fail check.
        const canComplete = (await api(token, 'GET', `/production/operations/${o.id}/left`)).body?.canComplete === true;
        const trav = await api(token, 'GET', `/production/traveler/${panelId}`);
        const tapCheck = (trav.body?.operations ?? []).find((x) => x.id === o.id)?.requiredCheckpoints?.some((cp) => cp.type !== 'MEASUREMENT' && cp.type !== 'TORQUE');
        const reason = sql(`select id from reason_codes where "factoryId" = ${lit(s.user.factoryId)} and kind in ('WAITING','PAUSE') order by code limit 1`);
        const paused = await api(token, 'POST', `/production/operations/${o.id}/pause`, { reasonCodeId: reason, note: 'before the test' });
        if (paused.status >= 300) continue;
        const found = { who, token, user: s.user, opId: o.id, panelId, stationId: st.id, canComplete };
        // A step with a check is preferred: failing it offline makes the server refuse the completion.
        if (tapCheck) return found;
        fallback ??= found;
        if (seen.size > 40) return fallback;
      }
    }
  }
  if (fallback) return fallback;
  throw new Error('No step an operator can start was found in the demo plant');
}

const labour = (opId) => sql(`select type, to_char("startAt" at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), coalesce(to_char("endAt" at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), '') from operation_labour where "operationId" = ${lit(opId)} order by "startAt", "createdAt"`)
  .split('\n').filter(Boolean).map((l) => { const [type, startAt, endAt] = l.split('|'); return { type, startAt, endAt: endAt || null }; });

async function main() {
  console.log(c.b('▌ The operator tablet without network'));
  const step = await pickStep();
  console.log(c.d(`  ${step.who} on step ${step.opId} of unit ${step.panelId}`));
  const before = labour(step.opId);

  const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-GB', timezoneId: 'Asia/Riyadh' });
  const page = await context.newPage();
  const shot = async (name) => { if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: join(SHOTS, `${name}.png`) }); } };
  page.on('pageerror', (e) => console.log(c.d(`  page error: ${e.message}`)));

  // Sign in on the tablet and open the step, online. The language is English for the test.
  await context.addCookies([{ name: 'locale', value: 'en', url: WEB }]);
  await page.goto(`${WEB}/login`);
  await page.fill('input[type=email]', `${step.who}@swg360.demo`);
  await page.fill('input[type=password]', PASSWORD);
  await Promise.all([page.waitForURL(/\/hub/, { timeout: 30_000 }), page.click('form button[type=submit]')]);
  // The demo operators read Arabic; the test reads the tablet in English (the user's language wins over the cookie).
  await page.evaluate(() => {
    const auth = JSON.parse(localStorage.getItem('swg360-auth'));
    auth.state.user.language = 'en';
    localStorage.setItem('swg360-auth', JSON.stringify(auth));
  });
  const unitUrl = `${WEB}/hub/unit/${step.panelId}?op=${step.opId}`;
  await page.goto(unitUrl);
  await page.getByRole('button', { name: 'Resume', exact: true }).waitFor({ timeout: 30_000 });
  // The service worker takes over and keeps this page, its scripts and its data.
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 30_000 }).catch(() => undefined);
  await page.reload();
  await page.getByRole('button', { name: 'Resume', exact: true }).waitFor({ timeout: 30_000 });
  check('the service worker keeps the tablet', await page.evaluate(() => navigator.serviceWorker?.controller != null));

  // ─── the network drops in the middle of the step
  await context.setOffline(true);
  const tCut = Date.now();
  await page.getByText('No network', { exact: true }).waitFor({ timeout: 10_000 });
  check('the tablet says it has no network', true);

  const tResume = new Date();
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await page.getByRole('button', { name: 'Pause', exact: true }).waitFor({ timeout: 10_000 });
  check('Resume works without network: the step shows in progress', true);
  await page.getByTestId('offline-waiting').getByText('1 waiting to send').waitFor({ timeout: 5_000 });
  check('the action is kept on the tablet', true, '1 waiting to send');

  // A check of the step, if it has one that is recorded with a tap. It is recorded as failed, so
  // the server will refuse the completion tapped later: the operator must see that refusal.
  const failBtn = page.getByRole('button', { name: 'Fail', exact: true }).first();
  let checkpointKept = false;
  if (await failBtn.count()) {
    await failBtn.click();
    checkpointKept = await page.getByTestId('waiting-mark').first().isVisible().catch(() => false);
    check('a checkpoint recorded without network shows waiting to send', checkpointKept);
  }
  await shot('1-offline-step');

  // The tablet is reloaded without network: the page, the step and the kept actions are still there.
  await page.reload();
  await page.getByRole('button', { name: 'Pause', exact: true }).waitFor({ timeout: 20_000 });
  check('a reload without network opens the step from the tablet', true);
  const waitingAfterReload = await page.getByTestId('offline-waiting').innerText();
  check('the kept actions survive the reload', /([2-9]|1) waiting to send/.test(waitingAfterReload), waitingAfterReload.trim());

  // Pause with a reason, wait, resume, and complete, all without network.
  await sleep(3_000);
  const tPause = new Date();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.locator('[role=dialog] button.min-h-16').first().click();
  await page.getByRole('button', { name: 'Resume', exact: true }).waitFor({ timeout: 10_000 });
  await sleep(3_000);
  const tResume2 = new Date();
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await page.getByRole('button', { name: 'Complete', exact: true }).waitFor({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Complete', exact: true }).click();
  await sleep(500);
  await shot('2-offline-complete');
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('swg360-tablet-outbox') ?? '{"state":{"items":[]}}').state.items);
  check('every tap is kept, in order', kept.map((a) => a.kind).join(',') === ['start', ...(checkpointKept ? ['checkpoint'] : []), 'pause', 'start', 'complete'].join(','), kept.map((a) => a.kind).join(','));
  check('nothing reached the server while offline', JSON.stringify(labour(step.opId)) === JSON.stringify(before));
  await sleep(OFFLINE_MS);
  console.log(c.d(`  the network returns ${Math.round((Date.now() - tCut) / 1000)} s after it dropped`));

  // ─── the network returns
  await context.setOffline(false);
  await page.getByTestId('offline-waiting').waitFor({ state: 'detached', timeout: 60_000 }).catch(() => undefined);
  await page.getByTestId('offline-sending').waitFor({ state: 'detached', timeout: 60_000 });
  check('the tablet sends what it kept when the network returns', true);

  const after = labour(step.opId);
  const added = after.slice(before.length);
  const types = added.map((l) => l.type).join(',');
  check('one labour segment per tap, none twice', types === 'DIRECT,WAITING,DIRECT', types);
  const near = (iso, at, ms = 5_000) => iso && Math.abs(+new Date(iso) - +at) < ms;
  check('the resumed work is booked from the tap, not from when it arrived', near(added[0]?.startAt, tResume), `${added[0]?.startAt} vs tap ${tResume.toISOString()}`);
  check('the pause ends the work at the time it was tapped', near(added[0]?.endAt, tPause) && near(added[1]?.startAt, tPause), `${added[0]?.endAt}`);
  check('the second resume is booked from its tap', near(added[2]?.startAt, tResume2), `${added[2]?.startAt} vs tap ${tResume2.toISOString()}`);

  // With a failed check the server must refuse the completion; without a check, it decides as it said before.
  const canComplete = !checkpointKept && step.canComplete;
  const status = sql(`select status from panel_operations where id = ${lit(step.opId)}`);
  if (canComplete) {
    check('the step completed offline is complete on the server', status === 'COMPLETED', status);
  } else {
    check('the server refused the completion (a check failed or is open) and the step stays in progress', status === 'IN_PROGRESS', status);
    await page.getByTestId('offline-refused').waitFor({ timeout: 10_000 });
    check('the operator sees that a kept action was not accepted', true, await page.getByTestId('offline-refused').innerText());
    await page.getByTestId('offline-refused').click();
    const reason = await page.getByTestId('refused-action').first().innerText();
    check('with the server\'s reason', /Operation cannot be completed|cannot be completed/i.test(reason), reason.replace(/\s+/g, ' ').slice(0, 160));
    await shot('3-refused');
    await page.getByRole('button', { name: 'Remove', exact: true }).first().click();
    await page.getByTestId('offline-refused').waitFor({ state: 'detached', timeout: 5_000 });
    check('a refused action can be removed', true);
    await page.keyboard.press('Escape');
  }
  const keys = Number(sql(`select count(*) from client_actions where "userId" = ${lit(step.user.id)} and path like ${lit(`%/operations/${step.opId}/%`)}`));
  // resume, pause, resume, the check if any, and the completion if it was accepted; a refused action keeps nothing
  const accepted = 3 + (checkpointKept ? 1 : 0) + (status === 'COMPLETED' ? 1 : 0);
  check('the server kept one answer per accepted action id', keys === accepted, `${keys} of ${accepted}`);

  // ─── the answer is lost: the server did it, the tablet never heard
  if (status === 'IN_PROGRESS') {
    const segments = labour(step.opId).length;
    let cut = true;
    await page.route('**/api/v1/production/operations/*/pause', async (route) => {
      if (!cut) return route.continue();
      cut = false;
      await route.fetch();              // the server does the pause...
      await route.abort('failed');      // ...and the answer never reaches the tablet
    });
    await page.goto(unitUrl);
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await page.locator('[role=dialog] button.min-h-16').first().click();
    await page.getByRole('button', { name: 'Resume', exact: true }).waitFor({ timeout: 10_000 });
    await page.getByTestId('offline-sending').waitFor({ state: 'detached', timeout: 60_000 });
    const waits = labour(step.opId).slice(segments).map((l) => l.type).join(',');
    check('a pause whose answer was lost is sent again and done once', waits === 'WAITING' && !cut, waits);
    check('the step is paused on the server', sql(`select status from panel_operations where id = ${lit(step.opId)}`) === 'PAUSED');
    await page.unroute('**/api/v1/production/operations/*/pause');
  }

  await browser.close();
  console.log(failed ? c.r(`\n${failed} check(s) failed`) : c.g('\nAll checks passed'));
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
