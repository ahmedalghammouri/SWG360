#!/usr/bin/env node
/**
 * SWG360 readiness checks: can a real plant start from nothing, and is the
 * system safe to hand to its people?
 *
 * Two phases, each against a running API:
 *
 *   --phase fresh   an EMPTY database (schema only, no seed). Walks the first
 *                   day of a real plant: setup, the first administrator,
 *                   module switches, people and sign-ins, roles, guided
 *                   records and the rules that keep them consistent. Then
 *                   the first order: the planner enters the job, plans,
 *                   holds, cancels and reopens it, Engineering enters and
 *                   approves the package, and the order is released. Then an
 *                   operator's first shift on the tablet: clock in, the step,
 *                   a call for help, clock out.
 *   --phase demo    the seeded demo plant. Checks the permission fixes on
 *                   live data (who may read users, place holds, act on
 *                   alerts), that nothing secret leaves the server, and
 *                   who may plan, hold and resume an order.
 *
 * Without --phase the script asks the API which one applies.
 *
 * Usage: node scripts/readiness.mjs [--phase fresh|demo] [baseUrl]
 *        (default http://localhost:3001/api/v1)
 * The fresh phase creates one plant and can run once per empty database.
 * The demo phase puts back everything it changes (a hold it placed stays in
 * the records as a released hold).
 */

const args = process.argv.slice(2);
const phaseArg = args.includes('--phase') ? args[args.indexOf('--phase') + 1] : null;
const BASE = args.find((a) => /^https?:/.test(a)) ?? process.env.SWG_API ?? 'http://localhost:3001/api/v1';
const DEMO_PASSWORD = process.env.SEED_PASSWORD ?? 'Swg360!demo';
const SETUP_TOKEN = process.env.SETUP_TOKEN ?? '';

// ───────────────────────────────────────────────────────────── plumbing
let passed = 0;
let failed = 0;
const failures = [];
const c = { g: (s) => `\x1b[32m${s}\x1b[0m`, r: (s) => `\x1b[31m${s}\x1b[0m`, d: (s) => `\x1b[2m${s}\x1b[0m`, b: (s) => `\x1b[1m${s}\x1b[0m` };

function check(cond, what, detail = '') {
  if (cond) { passed++; console.log(`  ${c.g('✓')} ${what}${detail ? c.d('  ' + detail) : ''}`); }
  else { failed++; failures.push(what); console.log(`  ${c.r('✗')} ${what}${detail ? '  ' + c.r(detail) : ''}`); }
  return !!cond;
}
const section = (t) => console.log(`\n${c.b('▌ ' + t)}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(token, method, path, body) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const res = await fetch(BASE + path, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 429) { process.stdout.write(c.d('  (rate limit, waiting)\n')); await sleep(12_000); continue; }
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = { raw: text }; }
    const data = json?.data ?? json;
    const err = res.ok ? null : (json?.error?.message ?? json?.message ?? json?.error ?? text);
    const problems = json?.problems ?? json?.error?.problems ?? data?.problems ?? [];
    return { status: res.status, ok: res.ok, data, error: typeof err === 'object' ? JSON.stringify(err) : String(err ?? ''), problems, text };
  }
  throw new Error(`Rate limited on ${path}`);
}
/**
 * The audit trail, read once the rows of the named actions are in it. A route marked for the audit trail
 * writes its row after it has answered, so that the write can never hold an answer back; the row of the last
 * change can therefore be a moment behind the answer. A check that asks at once waits for it, a few seconds
 * at most, and then judges what it read.
 */
async function trailWith(who, actions, pageSize = 50, ms = 5000) {
  for (const until = Date.now() + ms; ;) {
    const res = await who.get(`/data/audit-logs?pageSize=${pageSize}&sort=createdAt:desc`);
    const rows = res.data?.rows ?? [];
    if (actions.every((a) => rows.some((r) => r.action === a)) || Date.now() > until) return res;
    await sleep(200);
  }
}
const session = (token) => ({
  token,
  get: (p) => call(token, 'GET', p),
  post: (p, b = {}) => call(token, 'POST', p, b),
  patch: (p, b = {}) => call(token, 'PATCH', p, b),
  put: (p, b = {}) => call(token, 'PUT', p, b),
  del: (p) => call(token, 'DELETE', p),
});
const anon = session(null);
async function signIn(email, password, factoryCode) {
  const r = await anon.post('/auth/login', { email, password, ...(factoryCode ? { factoryCode } : {}) });
  return { r, s: r.ok ? session(r.data.accessToken) : null };
}
const says = (r, re) => re.test(`${r.error} ${(r.problems ?? []).join(' ')}`);
/** The whole answer of a refusal: beside the English sentence it may carry `i18n` (the sentence and its values apart). */
const told = (r) => { try { return JSON.parse(r.text) ?? {}; } catch { return {}; } };
/** A calendar day n days from now, as the forms send it. */
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const dayOf = (iso) => String(iso ?? '').slice(0, 10);
/** No field that could be turned back into a password or a signature. */
const SECRET_KEYS = /passwordHash|pinHash|mfaSecret|passwordResetToken|refreshTokenHash/;
const leaks = (value) => SECRET_KEYS.test(JSON.stringify(value ?? null));

// ───────────────────────────────────────────────────────────── fresh plant
async function fresh() {
  const ADMIN = { name: 'Omar Al-Harbi', nameAr: 'عمر الحربي', email: 'admin@plant.test', password: 'Start!2026x', pin: '4321' };
  const setupBody = (over = {}) => ({
    ...(SETUP_TOKEN ? { token: SETUP_TOKEN } : {}),
    company: { name: 'Acme Electric', nameAr: 'أكمي للكهرباء' },
    plant: { code: 'RYD', name: 'Riyadh Switchgear Plant', nameAr: 'مصنع الرياض للوحات الكهربائية', city: 'Riyadh', timezone: 'Asia/Riyadh', shiftStart: '07:00', shiftEnd: '17:00', breakMinutes: 60, workDays: ['SUN', 'MON', 'TUE', 'WED', 'THU'] },
    admin: { ...ADMIN, language: 'en' },
    packs: { layout: true, process: true },
    ...over,
  });

  section('A new installation has nobody to sign in as');
  const s0 = await anon.get('/setup/status');
  check(s0.ok && s0.data.needsSetup === true && s0.data.factories === 0 && s0.data.demo === false, 'The system says it needs its first-time setup', JSON.stringify(s0.data));
  check(typeof s0.data.emailReset === 'boolean', 'It says whether password emails can be sent, so the sign-in page does not promise one that never comes');
  const early = await anon.post('/auth/login', { email: ADMIN.email, password: ADMIN.password });
  check(early.status === 401, 'Nobody can sign in before the setup', `${early.status}`);
  check((await anon.get('/users')).status === 401 && (await anon.get('/plant/settings')).status === 401, 'Every other route still asks for a sign-in');

  section('First-time setup');
  const weak = await anon.post('/setup', setupBody({ admin: { ...ADMIN, password: 'weak', language: 'en' } }));
  check(weak.status === 400, 'A weak administrator password is refused', `${weak.status} ${weak.error}`);
  const empty = await anon.post('/setup', {});
  check(empty.status === 400 && (empty.problems ?? []).length >= 3 && says(empty, /Plant code/i), 'An empty form answers with every missing item at once, in words', (empty.problems ?? []).join('; '));
  check((await anon.get('/setup/status')).data.needsSetup === true, 'A refused setup creates nothing');

  const done = await anon.post('/setup', setupBody());
  check(done.status === 201 || done.status === 200, 'The setup creates the company, the plant and its administrator', `${done.status} ${done.error}`);
  if (!done.ok) throw new Error(`Setup failed, the rest cannot run: ${done.error} ${(done.problems ?? []).join('; ')}`);
  const created = done.data.created ?? {};
  check(done.data.factory?.code === 'RYD' && done.data.factory?.nameAr, 'It answers with the plant, in both languages', JSON.stringify(done.data.factory));
  check(!leaks(done.data), 'The answer carries no password or PIN hash');
  check(Object.values(created).reduce((a, b) => a + b, 0) > 100, 'The starter library is loaded: bays, workstations, routings, checkpoints and more', Object.entries(created).map(([k, v]) => `${k} ${v}`).join(', '));

  const again = await anon.post('/setup', setupBody({ admin: { ...ADMIN, email: 'second@plant.test', language: 'en' } }));
  check(again.status === 409, 'A second setup is refused for ever (409)', `${again.status} ${again.error}`);
  const againEmpty = await anon.post('/setup', {});
  check(againEmpty.status === 409, 'It is refused whatever is sent, so it cannot be probed', `${againEmpty.status}`);
  const s1 = await anon.get('/setup/status');
  check(s1.data.needsSetup === false && s1.data.factories === 1, 'The system no longer asks for setup');

  section('The first administrator');
  const { r: login, s: admin } = await signIn(ADMIN.email, ADMIN.password);
  check(login.ok, 'Signs in with the email and password only: one plant needs no plant code', `${login.status} ${login.error}`);
  if (!admin) throw new Error('The administrator cannot sign in, the rest cannot run');
  check(login.data.user.role === 'SUPER_ADMIN' && (login.data.user.permissions ?? []).includes('admin:read'), 'Holds the administrator role with every permission', `${(login.data.user.permissions ?? []).length} permissions`);
  check(!leaks(login.data), 'The sign-in answer carries no password or PIN hash');
  const wrong = await anon.post('/auth/login', { email: ADMIN.email, password: 'Wrong!2026x' });
  check(wrong.status === 401, 'A wrong password is refused');
  const me = await admin.get('/users/me');
  const session = await admin.get('/auth/me');
  check(me.ok && me.data.hasPin === true && !leaks(me.data) && session.ok && session.data.hasPin === true && !leaks(session.data), 'The signature PIN chosen in the setup is set, and never sent back');
  const users0 = await admin.get('/users');
  check(users0.ok && users0.data.data.some((u) => u.email === ADMIN.email), 'The administrator is listed among the users of the plant');

  section('Plant settings and readiness');
  const settings = await admin.get('/plant/settings');
  check(settings.ok && settings.data.hours.start === '07:00' && settings.data.hours.end === '17:00' && settings.data.canEdit === true, 'Working hours from the setup are the plant calendar', JSON.stringify(settings.data.hours));
  check(settings.data.demo === false, 'The plant is not marked as a demonstration');
  const modules = settings.data.modules;
  check(modules.length >= 20 && modules.every((m) => m.enabled && m.nameAr), 'Every optional module starts switched on, named in both languages', `${modules.length} modules`);
  const ready0 = await admin.get('/plant/readiness');
  const missing0 = ready0.ok ? ready0.data.checks.filter((x) => !x.ok && x.level === 'required').map((x) => x.key) : [];
  check(ready0.ok && ready0.data.ready === false && ['employees', 'planner', 'customers'].every((k) => missing0.includes(k)), 'Readiness lists what is still needed before the first order', missing0.join(', '));
  check(ready0.data.checks.every((x) => x.href && x.title && x.detailKey), 'Every readiness line names the screen that fixes it');
  const hours = await admin.patch('/plant/settings', { hours: { start: '06:30', end: '15:30', breakMinutes: 45, workDays: ['SUN', 'MON', 'TUE', 'WED', 'THU'] } });
  check(hours.ok && hours.data.hours.start === '06:30' && hours.data.hours.breakMinutes === 45, 'Working hours can be changed afterwards', `${hours.status} ${hours.error}`);
  const badHours = await admin.patch('/plant/settings', { hours: { start: '18:00', end: '07:00' } });
  check(badHours.status === 400, 'A shift that ends before it starts is refused', `${badHours.status}`);

  section('Module switches');
  const off = await admin.patch('/plant/settings', { modules: { twin: false } });
  check(off.ok && off.data.modules.find((m) => m.key === 'twin')?.enabled === false, 'A module can be switched off');
  check((await admin.patch('/plant/settings', { modules: { nonsense: false } })).status === 400, 'An unknown module key is refused');
  const on = await admin.patch('/plant/settings', { modules: { twin: true } });
  check(on.ok && on.data.modules.every((m) => m.enabled), 'And switched on again');

  section('Starter library');
  const lib = await admin.post('/plant/library', { packs: ['layout', 'process'] });
  check(lib.ok && lib.data.total === 0, 'Loading a pack again adds nothing: existing records are left as they are', `${lib.status} total ${lib.data?.total}`);

  section('People and sign-ins');
  const emp = await admin.post('/data/employees', { employeeNo: 'E-1001', name: 'Sara Al-Qahtani', nameAr: 'سارة القحطاني', jobTitle: 'Production planner', department: 'PLANNING' });
  check(emp.ok, 'An employee is added through the guided list', `${emp.status} ${emp.error}`);
  const weakUser = await admin.post('/users', { name: 'Sara Al-Qahtani', email: 'sara.planner@plant.test', role: 'PLANNER', password: 'password' });
  check(weakUser.status === 400, 'A sign-in with a weak password is refused', `${weakUser.status}`);
  const mk = await admin.post('/users', { name: 'Sara Al-Qahtani', nameAr: 'سارة القحطاني', email: 'sara.planner@plant.test', role: 'PLANNER', password: 'Plan!2026x', employeeId: emp.data?.id, language: 'en' });
  check(mk.ok && !leaks(mk.data), 'The employee gets a sign-in with the planner role', `${mk.status} ${mk.error}`);
  const plannerId = mk.data?.id;
  const dup = await admin.post('/users', { name: 'Someone Else', email: 'sara.planner@plant.test', role: 'VIEWER', password: 'View!2026x' });
  check(dup.status === 409 || dup.status === 400, 'The same email cannot be used twice', `${dup.status} ${dup.error}`);
  const linked = await admin.get(`/data/employees/${emp.data?.id}`);
  check(linked.ok && linked.data.userId === plannerId, 'The employee record is linked to the sign-in');
  let { r: pl, s: planner } = await signIn('sara.planner@plant.test', 'Plan!2026x');
  check(pl.ok && pl.data.user.role === 'PLANNER', 'The planner signs in');
  check(planner && (await planner.get('/users')).status === 403, 'A planner cannot list the users');
  check(planner && (await planner.patch(`/users/${plannerId}`, { role: 'FACTORY_ADMIN' })).status === 403, 'A planner cannot give themself another role');
  check(planner && (await planner.post('/users', { name: 'X Y', email: 'x@plant.test', role: 'VIEWER', password: 'View!2026x' })).status === 403, 'A planner cannot create a sign-in');
  const pset = planner ? await planner.get('/plant/settings') : { ok: false };
  check(pset.ok && pset.data.canEdit === false, 'Everyone reads the plant settings (menus follow them) but only an administrator may edit');
  check(planner && (await planner.patch('/plant/settings', { modules: { twin: false } })).status === 403, 'A planner cannot switch a module off');
  check(planner && (await planner.get('/rbac/permissions')).status === 403, 'A planner cannot open the role matrix');

  const pin = await admin.post(`/users/${plannerId}/pin`, { pin: '2468' });
  check(pin.ok && pin.data.hasPin === true, 'An administrator sets a signature PIN for a user');
  check((await admin.post(`/users/${plannerId}/pin`, { pin: '12' })).status === 400, 'A PIN shorter than four digits is refused');
  const nopin = await admin.get('/users?status=nopin');
  check(nopin.ok && !nopin.data.data.some((u) => u.id === plannerId), 'The "no signature PIN" list no longer shows that user');
  // the rows that could carry them: the sign-in that was created with a password, and the PIN that was set
  const audit = await trailWith(admin, ['USER_CREATE', 'USER_PIN_SET'], 200);
  const auditText = JSON.stringify(audit.data?.rows ?? []);
  check(audit.ok && audit.data.rows.length > 0 && !auditText.includes('"2468"') && !auditText.includes('Plan!2026x') && !auditText.includes(ADMIN.password) && !auditText.includes('"4321"'), 'The audit trail records these actions without the PIN or the password', `${audit.data?.rows?.length} entries`);
  check(audit.data.rows.some((a) => a.action === 'SETUP_COMPLETE' || /SETUP/.test(a.action)), 'The setup itself is in the audit trail', [...new Set(audit.data.rows.map((a) => a.action))].slice(0, 8).join(', '));

  const reset = await admin.post(`/users/${plannerId}/password`, { password: 'Plan!2027y' });
  check(reset.ok, 'An administrator sets a new password for a user');
  check(planner && (await planner.get('/users/me')).status === 401, 'The user is signed out everywhere at once');
  check((await anon.post('/auth/login', { email: 'sara.planner@plant.test', password: 'Plan!2026x' })).status === 401, 'The old password no longer works');
  ({ r: pl, s: planner } = await signIn('sara.planner@plant.test', 'Plan!2027y'));
  check(pl.ok, 'The new password does');

  const plannerRefresh = pl.data?.refreshToken;
  const offUser = await admin.patch(`/users/${plannerId}`, { isActive: false });
  check(offUser.ok && offUser.data.isActive === false, 'An account can be deactivated', `${offUser.status} ${offUser.error}`);
  check(planner && (await planner.get('/users/me')).status === 401 && (await anon.post('/auth/login', { email: 'sara.planner@plant.test', password: 'Plan!2027y' })).status === 401, 'A deactivated user is signed out and cannot sign in');
  check((await anon.post('/auth/refresh', { refreshToken: plannerRefresh })).status === 401, 'Nor renew a session that was open');
  check((await admin.patch(`/users/${plannerId}`, { isActive: true })).ok, 'And activated again');
  ({ r: pl, s: planner } = await signIn('sara.planner@plant.test', 'Plan!2027y'));
  const adminId = login.data.user.id;
  check((await admin.patch(`/users/${adminId}`, { role: 'VIEWER' })).status >= 400, 'An administrator cannot take away their own role by mistake');
  check((await admin.patch(`/users/${adminId}`, { isActive: false })).status >= 400 && (await admin.del(`/users/${adminId}`)).status >= 400, 'Nor deactivate or remove their own account');

  section('Roles');
  const cat = await admin.get('/rbac/permissions');
  const perms = cat.ok ? cat.data.categories.flatMap((g) => g.permissions) : [];
  check(cat.ok && perms.length >= 54 && cat.data.roles.length >= 22 && cat.data.fixedRoles.includes('SUPER_ADMIN'), 'The role matrix covers every role and permission', `${perms.length} permissions, ${cat.data?.roles?.length} roles`);
  const std = cat.data.defaults.PLANNER;
  check(Array.isArray(std) && std.length > 5 && !std.includes('users:read'), 'Each role has a standard set to compare with and go back to');
  const usersRead = perms.find((p) => p.key === 'users:read');
  const held = (await admin.get('/rbac/matrix')).data.PLANNER;
  check(Array.isArray(held) && held.length === new Set(std).size, 'A new plant starts with the standard set for every role', `planner holds ${held?.length}`);
  const grant = await admin.put('/rbac/roles/PLANNER', { permissionIds: [...new Set([...held, usersRead.id])] });
  check(grant.ok, 'An administrator adds a permission to a role', `${grant.status} ${grant.error}`);
  ({ r: pl, s: planner } = await signIn('sara.planner@plant.test', 'Plan!2027y'));
  check(planner && (await planner.get('/users')).status === 200, 'It applies at the next sign-in of the people who hold the role');
  const back = await admin.post('/rbac/roles/PLANNER/reset');
  check(back.ok, 'The role goes back to its standard set', `${back.status} ${back.error}`);
  ({ r: pl, s: planner } = await signIn('sara.planner@plant.test', 'Plan!2027y'));
  check(planner && (await planner.get('/users')).status === 403, 'And the extra permission is gone');
  check((await admin.put('/rbac/roles/SUPER_ADMIN', { permissionIds: [] })).status >= 400, 'The administrator roles are fixed: nobody can lock the plant out');

  section('Guided records and the rules that keep them consistent');
  const cust = await admin.post('/data/customers', { code: 'NGC', name: 'National Grid Company' });
  const proj = await admin.post('/data/projects', { code: 'P-2601', name: 'Substation 12 switchgear', customerId: cust.data?.id });
  check(cust.ok && proj.ok, 'A customer and a project are added', `${cust.status} ${cust.error} / ${proj.status} ${proj.error}`);
  const dupCust = await admin.post('/data/customers', { code: 'NGC', name: 'Another' });
  check(dupCust.status === 409 || says(dupCust, /Duplicate/i), 'A code that is already used is refused', `${dupCust.status} ${dupCust.error}`);
  const delUsed = await admin.del(`/data/customers/${cust.data?.id}`);
  check(delUsed.status >= 400 && says(delUsed, /referenced/i), 'A record that others use cannot be deleted', `${delUsed.status} ${delUsed.error}`);
  const tmp = await admin.post('/data/customers', { code: 'TMP', name: 'Temporary customer' });
  check(tmp.ok && (await admin.del(`/data/customers/${tmp.data.id}`)).ok && (await admin.get(`/data/customers/${tmp.data.id}`)).status === 404, 'A record nobody uses is deleted');
  check(planner && (await planner.post('/data/customers', { code: 'PLN', name: 'By the planner' })).status !== 401, 'Each guided list follows the permission of its table');

  const routings = await admin.get('/data/routing-templates?pageSize=10&sort=code:asc');
  const [ra, rb] = routings.data.rows;
  const opsA = (await admin.get(`/data/routing-operations?routingId=${ra.id}&sort=opNo:asc&pageSize=50`)).data.rows;
  const opsB = (await admin.get(`/data/routing-operations?routingId=${rb.id}&sort=opNo:asc&pageSize=50`)).data.rows;
  const self = await admin.post('/data/routing-op-dependencies', { operationId: opsA[1].id, predecessorId: opsA[1].id });
  check(self.status === 400 && says(self, /wait for itself/i), 'A routing step cannot wait for itself', `${self.status} ${self.error}`);
  const cross = await admin.post('/data/routing-op-dependencies', { operationId: opsA[1].id, predecessorId: opsB[0].id });
  check(cross.status === 400 && says(cross, /same routing/i), 'Nor for a step of another routing', `${cross.status} ${cross.error}`);
  const deps = (await admin.get('/data/routing-op-dependencies?pageSize=200')).data.rows.filter((d) => opsA.some((o) => o.id === d.operationId));
  const one = deps[0];
  const circle = one ? await admin.post('/data/routing-op-dependencies', { operationId: one.predecessorId, predecessorId: one.operationId }) : { status: 0, error: 'the library routing has no dependency to test with' };
  check(circle.status === 400 && says(circle, /circle/i), 'Nor in a circle, which would leave work that can never start', `${circle.status} ${circle.error}`);

  const fam = (await admin.get('/data/product-families?pageSize=1')).data.rows[0];
  const draft = await admin.post('/data/routing-templates', { code: 'RT-CHECK', familyId: fam.id, status: 'DRAFT' });
  check(draft.ok && !draft.data.approvedById, 'A new routing starts as a draft with no approver', `${draft.status} ${draft.error}`);
  const approved = await admin.patch(`/data/routing-templates/${draft.data?.id}`, { status: 'APPROVED' });
  check(approved.ok && approved.data.approvedById === adminId && approved.data.approvedAt, 'Approving it records who approved and when');
  check((await admin.del(`/data/routing-templates/${draft.data?.id}`)).ok, 'A routing with no steps and no orders can be deleted');
  const otherRouting = await admin.patch(`/data/product-families/${fam.id}`, { defaultRoutingId: '00000000-0000-0000-0000-000000000000' });
  check(otherRouting.status === 400, 'A product family cannot point at a routing that is not in this plant', `${otherRouting.status} ${otherRouting.error}`);

  const plants = await admin.get('/data/factories?pageSize=10');
  check(plants.ok && plants.data.total === 1 && plants.data.rows[0].code === 'RYD', 'The records view shows only the own plant');

  section('Readiness follows the plant');
  const ready1 = await admin.get('/plant/readiness');
  const missing1 = ready1.data.checks.filter((x) => !x.ok && x.level === 'required').map((x) => x.key);
  check(ready1.data.required.done > ready0.data.required.done && !['employees', 'planner', 'customers', 'projects'].some((k) => missing1.includes(k)), 'Adding people, a planner, a customer and a project moves the readiness', `${ready0.data.required.done} → ${ready1.data.required.done} of ${ready1.data.required.total}; still needed: ${missing1.join(', ') || 'nothing'}`);
  check((await planner.get('/plant/readiness')).status === 403, 'Readiness is an administrator view');

  const first = await firstOrder({ admin, planner });
  await qualityFirst({ admin, planner, ...first });
  await firstShift({ admin, ...first });
}

// ───────────────────────────────────────────────────────────── demo plant
async function demo() {
  const who = async (login) => (await signIn(`${login}@swg360.demo`, DEMO_PASSWORD, 'DMM'));

  section('The demo plant is set up: setup stays closed');
  const st = await anon.get('/setup/status');
  check(st.ok && st.data.needsSetup === false && st.data.demo === true, 'The system knows it runs the demonstration plant', JSON.stringify(st.data));
  check((await anon.post('/setup', {})).status === 409, 'Setup is refused on a system that has users');

  section('Nothing secret leaves the server');
  const { r: adminLogin, s: admin } = await who('factory.admin');
  const { r: opLogin, s: op } = await who('operator1');
  if (!admin || !op) throw new Error(`Demo sign-in failed (${adminLogin.status} ${adminLogin.error}); is this the seeded demo database?`);
  check(!leaks(adminLogin.data) && !leaks(opLogin.data), 'The sign-in answer has no password or PIN hash');
  const refreshed = await anon.post('/auth/refresh', { refreshToken: opLogin.data.refreshToken });
  check(refreshed.ok && !leaks(refreshed.data), 'Nor has the token refresh', `${refreshed.status}`);
  const opSession = await op.get('/auth/me');
  check(opSession.ok && opSession.data.hasPin === true && !leaks(opSession.data) && !leaks((await op.get('/users/me')).data), 'Nor the profile, which still says that a signature PIN is set');
  const list = await admin.get('/users?limit=100');
  check(list.ok && list.data.data.length > 10 && !leaks(list.data), 'Nor the user list an administrator reads', `${list.data?.data?.length} users`);

  section('Who may read and change users');
  const other = list.data.data.find((u) => u.email === 'planner@swg360.demo');
  const self = opLogin.data.user;
  check((await op.get('/users')).status === 403, 'An operator cannot list the users');
  check((await op.get(`/users/${other.id}`)).status === 403, 'Nor read another user');
  const promote = await op.patch(`/users/${self.id}`, { role: 'FACTORY_ADMIN' });
  check(promote.status === 403, 'Nor make themself an administrator', `${promote.status}`);
  check((await op.patch(`/users/${other.id}`, { isActive: false })).status === 403, 'Nor deactivate somebody');
  check((await op.post(`/users/${other.id}/password`, { password: 'Hack!2026x' })).status === 403 && (await op.post(`/users/${other.id}/pin`, { pin: '0000' })).status === 403, 'Nor set a password or a signature PIN for somebody');
  const stillOp = (await admin.get(`/users/${self.id}`)).data;
  check(stillOp.role === 'OPERATOR' && stillOp.isActive === true, 'The operator is still an operator');
  const meLang = await op.patch('/users/me', { language: self.language === 'ar' ? 'ar' : 'en', role: 'FACTORY_ADMIN' });
  check(meLang.ok && (await op.get('/users/me')).data.role === 'OPERATOR', 'A person edits their own language and phone, never their own role');
  const noPin = await admin.get('/users?status=nopin&limit=100');
  check(noPin.ok && noPin.data.data.every((u) => u.hasPin === false && u.isActive), 'Administrators can list who still has no signature PIN', `${noPin.data?.data?.length}`);

  section('Holds, alerts and vision results follow the role');
  const panels = await admin.get('/data/panel-units?pageSize=1');
  const panelId = panels.data.rows[0]?.id;
  const opHold = await op.post('/quality/holds', { type: 'QUALITY', target: 'PANEL', panelId, reason: 'Readiness check: an operator must not be able to do this' });
  check(opHold.status === 403, 'An operator cannot place a quality hold', `${opHold.status} ${opHold.error}`);
  const { s: store } = await who('storekeeper');
  const storeQ = await store.post('/quality/holds', { type: 'QUALITY', target: 'PANEL', panelId, reason: 'Readiness check' });
  check(storeQ.status === 403, 'A storekeeper cannot place a quality hold either', `${storeQ.status}`);
  const { s: qc } = await who('qc.inspector');
  const noReason = await qc.post('/quality/holds', { type: 'QUALITY', target: 'PANEL', panelId, reason: ' ' });
  check(noReason.status === 400, 'Quality may, and must say why', `${noReason.status} ${noReason.error}`);
  const foreign = await qc.post('/quality/holds', { type: 'QUALITY', target: 'PANEL', panelId: '00000000-0000-0000-0000-000000000000', reason: 'Readiness check' });
  check(foreign.status === 404 || foreign.status === 400, 'A hold needs a unit of the own plant', `${foreign.status}`);
  const trace = await op.post('/quality/holds/trace', { lotNo: 'NO-SUCH-LOT', reason: 'Readiness check' });
  check(trace.status === 403, 'An operator cannot hold a lot with its trace', `${trace.status}`);
  const ingest = await op.post('/safety/alerts/ingest', { cameraCode: 'NO-CAM', type: 'PPE_MISSING' });
  check(ingest.status === 403, 'An operator cannot raise a camera safety event', `${ingest.status}`);
  const alerts = await admin.get('/data/alert-events?pageSize=1');
  const alertId = alerts.data?.rows?.[0]?.id ?? '00000000-0000-0000-0000-000000000000';
  const act = await op.post(`/safety/alerts/${alertId}/action`, { action: 'ACK' });
  check(act.status === 403, 'Nor acknowledge or close a safety alert', `${act.status} ${act.error}`);

  section('Plant settings and modules on a running plant');
  const s = await op.get('/plant/settings');
  check(s.ok && s.data.canEdit === false && s.data.demo === true && s.data.modules.length >= 20, 'Every role reads the settings; the demo flag lets the screens show simulation buttons only here');
  check((await op.patch('/plant/settings', { modules: { twin: false } })).status === 403, 'An operator cannot switch modules');
  const before = (await admin.get('/plant/settings')).data.modules.find((m) => m.key === 'vision').enabled;
  const flip = await admin.patch('/plant/settings', { modules: { vision: !before } });
  check(flip.ok && flip.data.modules.find((m) => m.key === 'vision').enabled === !before, 'An administrator switches a module');
  await admin.patch('/plant/settings', { modules: { vision: before } });
  check((await admin.get('/plant/settings')).data.modules.find((m) => m.key === 'vision').enabled === before, 'And puts it back');
  const ready = await admin.get('/plant/readiness');
  check(ready.ok && ready.data.ready === true, 'The demo plant has everything an order needs', `${ready.data?.required?.done} of ${ready.data?.required?.total}`);

  section('Roles');
  const cat = await admin.get('/rbac/permissions');
  const perms = cat.data.categories.flatMap((g) => g.permissions);
  check(cat.ok && perms.length >= 54 && Object.keys(cat.data.defaults).length >= 22 && cat.data.userCounts, 'The matrix shows the standard set and how many people hold each role');
  check((await op.get('/rbac/permissions')).status === 403, 'Only administrators open it');
  const viewerStd = cat.data.defaults.VIEWER;
  const usersRead = perms.find((p) => p.key === 'users:read');
  const std = perms.filter((p) => viewerStd.includes(p.key)).map((p) => p.id);
  const viewerBefore = (await admin.get('/rbac/matrix')).data.VIEWER;
  const put = await admin.put('/rbac/roles/VIEWER', { permissionIds: [...std, usersRead.id] });
  check(put.ok && (await admin.get('/rbac/matrix')).data.VIEWER.includes(usersRead.id), 'A role can be changed', `${put.status} ${put.error}`);
  const reset = await admin.post('/rbac/roles/VIEWER/reset');
  const viewerStdNow = (await admin.get('/rbac/matrix')).data.VIEWER;
  check(reset.ok && !viewerStdNow.includes(usersRead.id) && viewerStdNow.length === std.length, 'And put back to its standard set', `${reset.status} ${reset.error}`);
  // Leave the role exactly as it was found, in case this plant had its own choice for it.
  if (JSON.stringify([...viewerBefore].sort()) !== JSON.stringify([...viewerStdNow].sort())) await admin.put('/rbac/roles/VIEWER', { permissionIds: viewerBefore });
  const audit = await trailWith(admin, ['ROLE_PERMISSIONS_SET', 'ROLE_PERMISSIONS_RESET']);
  const auditRows = audit.data?.rows ?? [];
  check(auditRows.some((a) => a.action === 'ROLE_PERMISSIONS_SET') && auditRows.some((a) => a.action === 'ROLE_PERMISSIONS_RESET'), 'Both changes are in the audit trail', [...new Set(auditRows.map((a) => a.action))].slice(0, 6).join(', '));

  section('The AI chat assistant waits for a key and for the plant');
  const { s: boss } = await who('plant.manager');
  const assistant = await boss.get('/assistant/status');
  if (assistant.ok && assistant.data.connected) {
    // a run against a server that holds a key (the stand-in of the checks, or a real one): nothing is asked of it here
    check(true, 'This server holds a key for the assistant, so the checks of a server without one are left out', `requests go to ${assistant.data.via ?? 'the provider itself'}`);
  } else {
    check(assistant.ok && assistant.data.connected === false && assistant.data.enabled === false && assistant.data.switchedOff === false, 'Without a key on the server the assistant says it is not connected', `${assistant.status} ${JSON.stringify({ connected: assistant.data?.connected, enabled: assistant.data?.enabled })}`);
    const before = await boss.get('/assistant/conversations');
    const asked = await boss.post('/assistant/chat', { question: 'How is the plant today?' });
    check(asked.status === 503, 'A question is refused before anything is read or sent', `${asked.status} ${asked.error}`);
    const kept = await boss.get('/assistant/conversations');
    check(before.ok && kept.ok && Array.isArray(kept.data) && kept.data.length === before.data.length, 'And nothing is kept of it', `${before.data?.length} conversation(s) before, ${kept.data?.length} after`);
  }
  check((await op.get('/assistant/status')).status === 403 && (await op.post('/assistant/chat', { question: 'How is the plant today?' })).status === 403, 'An operator account does not hold the permission to ask');
  const mayAsk = Object.entries(cat.data.defaults).filter(([, keys]) => keys.includes('assistant:use')).map(([role]) => role);
  check(perms.some((p) => p.key === 'assistant:use') && mayAsk.includes('VIEWER') && mayAsk.includes('PLANT_MANAGER') && !mayAsk.includes('OPERATOR'), 'Asking is a permission of its own in the role matrix, which the standard operator role does not hold', `${mayAsk.length} standard roles may ask`);
  const moduleRow = (await admin.get('/plant/settings')).data.modules.find((m) => m.key === 'assistant');
  check(!!moduleRow && moduleRow.routes.includes('/assistant') && /provider/.test(moduleRow.description), 'The plant has its own switch for the assistant among the modules, and the switch says that questions go to the model’s provider', moduleRow ? `${moduleRow.name}: ${moduleRow.enabled ? 'on' : 'off'}` : 'no such module');

  section('The signature PIN never reaches the audit trail');
  const myPin = await admin.patch('/users/me/pin', { currentPassword: DEMO_PASSWORD, pin: '864213' });
  check(myPin.ok, 'A person sets their own PIN with their password', `${myPin.status} ${myPin.error}`);
  check((await admin.patch('/users/me/pin', { currentPassword: 'Wrong!2026x', pin: '864213' })).status >= 400, 'Not without the password');
  const trail = JSON.stringify((await trailWith(admin, ['USER_PIN_SELF'], 100)).data.rows);
  check(!trail.includes('864213') && !trail.includes(DEMO_PASSWORD), 'Neither the PIN nor the password is written to the audit trail');
  await admin.patch('/users/me/pin', { currentPassword: DEMO_PASSWORD, pin: process.env.SEED_PIN ?? '1234' });

  await ordersOnDemo({ admin, op, qc, who });
  await qualityOnDemo({ op, qc, who });
}

// ───────────────────────────────────────────────────────────── the first order of a new plant
/**
 * The road of the first order on a plant that started from nothing: the
 * planner enters the job, sets what the schedule works to, stops and resumes
 * it, cancels and reopens one; Engineering enters the package and approves it
 * for construction; the supervisor and the warehouse do their part; the order
 * is released; and every step is in the history of the order.
 */
async function firstOrder({ admin, planner }) {
  const ENG_PIN = '1357';
  const SUP_PIN = '9753';
  const person = async (name, email, role, password, pin) => {
    const u = await admin.post('/users', { name, email, role, password, language: 'en' });
    if (u.ok && pin) await admin.post(`/users/${u.data.id}/pin`, { pin });
    const { r, s } = u.ok ? await signIn(email, password) : { r: u, s: null };
    return { ok: u.ok && r.ok, s, id: u.data?.id, error: `${u.status} ${u.error} ${r.status} ${r.error}` };
  };

  section('People for the first order');
  const eng = await person('Huda Al-Otaibi', 'huda.design@plant.test', 'DESIGN_ENGINEER', 'Design!2026x', ENG_PIN);
  const sup = await person('Fahad Al-Shehri', 'fahad.supervisor@plant.test', 'PRODUCTION_SUPERVISOR', 'Super!2026x', SUP_PIN);
  const store = await person('Majed Al-Anazi', 'majed.store@plant.test', 'STOREKEEPER', 'Store!2026x');
  check(eng.ok && sup.ok && store.ok, 'A design engineer, a production supervisor and a storekeeper get their sign-ins', [eng, sup, store].filter((x) => !x.ok).map((x) => x.error).join(' / '));
  if (!eng.ok || !sup.ok || !store.ok) throw new Error('The people of the first order cannot sign in, the rest cannot run');

  section('The planner enters the first job by hand');
  const form = await planner.get('/production/order-form');
  const fams = form.ok ? form.data.families : [];
  check(form.ok && form.data.may.create === true && form.data.projects.some((p) => p.code === 'P-2601') && fams.length >= 4 && fams.every((f) => f.routing?.steps > 0),
    'The job form offers the projects and the product families of the plant, each with its routing', fams.map((f) => `${f.code} ${f.routing?.code}`).join(', '));
  const fam = fams.find((f) => f.code === 'LV-MDB' && f.itp && f.testPlan) ?? fams.find((f) => f.routing && f.itp && f.testPlan);
  const otherFam = fams.find((f) => f.code !== fam?.code && f.routing);
  if (!fam || !otherFam) throw new Error('The starter library has no product family with a routing, an ITP and a test plan: the first order cannot be walked');
  const jobNo = form.data.suggestedJobNo;
  check(/^\d{5}$/.test(jobNo) && form.data.jobs.length === 0, 'It proposes the number of the first job', jobNo);

  const START = day(40), DUE = day(100);
  const item = (over = {}) => ({ itemNo: '1', tag: 'MDB-01', familyCode: fam.code, quantity: 2, description: 'Main distribution board 4000 A', ratedCurrentA: 4000, shortCircuitKa: 65, plannedStart: START, ...over });
  const job = (items, over = {}) => ({ jobNo, projectCode: 'P-2601', title: 'Substation 12 LV boards', priority: 2, requiredDate: DUE, items, ...over });
  const noItems = await planner.post('/production/jobs', job([]));
  const noTag = await planner.post('/production/jobs', job([item({ tag: ' ' })]));
  check(noItems.status === 400 && noTag.status === 400 && says(noTag, /tag is required/i), 'A job without items, or an item without its tag, is refused in words', `${noItems.error} / ${noTag.error}`);
  const tooMany = await planner.post('/production/jobs', job([item({ quantity: 99 })]));
  const said = told(tooMany).i18n;
  check(tooMany.status === 400 && said?.key === '{{1}} must be a whole number from {{2}} to {{3}}' && typeof said.vars?.['1']?.key === 'string' && said.vars['3'] === form.data.maxQuantity,
    'A refusal carries its sentence and its values apart, so the screen can say it in the reader\'s language', `${tooMany.error} · ${JSON.stringify(said)}`);
  const backwards = await planner.post('/production/jobs', job([item({ plannedStart: day(60), plannedEnd: day(50) })]));
  check(backwards.status === 400 && says(backwards, /after the planned start/i), 'A due date before the planned start is refused', `${backwards.status} ${backwards.error}`);
  const noProject = await planner.post('/production/jobs', job([item()], { projectCode: 'NO-SUCH' }));
  check(noProject.status === 404, 'So is a job for a project the plant does not have', `${noProject.status} ${noProject.error}`);
  check((await planner.get('/production/planning')).data?.totals?.open === 0, 'A refused job creates nothing');

  const made = await planner.post('/production/jobs', job([item(), item({ itemNo: '3', tag: 'MDB-03', quantity: 1, description: 'Main distribution board 2500 A', ratedCurrentA: 2500 })]));
  if (!made.ok) { check(false, 'The job is entered', `${made.status} ${made.error} ${made.problems.join('; ')}`); throw new Error('The first job could not be entered, the rest cannot run'); }
  const [o1, o2] = made.data.orders;
  check(made.data.prifNo && made.data.orders.length === 2 && o1.orderNo === `WO-${jobNo}-001` && o2.orderNo === `WO-${jobNo}-003`, 'The job is entered: a PRIF and one work order per item, numbered by job and item', `${made.data.prifNo}: ${made.data.orders.map((o) => o.orderNo).join(', ')}`);
  check(o1.packageComplete === false && o1.packageProblems.some((p) => /Bill of materials/i.test(p)), 'It says at once what Engineering still owes for each order', o1.packageProblems.join('; '));
  const taken = await planner.post('/production/jobs', job([item({ itemNo: '2', tag: 'MDB-02X', quantity: 1 })]));
  check(taken.status === 409 && says(taken, /serial numbers/i), 'An item number that the second unit of another item will carry is refused', `${taken.status} ${taken.error}`);
  const twice = await planner.post('/production/jobs', job([item()]));
  check(twice.status === 409 && says(twice, /already has item/i), 'The same job and item cannot be entered twice', `${twice.status} ${twice.error}`);
  const engJob = await eng.s.post('/production/jobs', job([item({ itemNo: '9', tag: 'MDB-09' })]));
  const storeJob = await store.s.post('/production/jobs', job([item({ itemNo: '9', tag: 'MDB-09' })]));
  check(engJob.status === 403 && storeJob.status === 403, 'Only planning enters a job: an engineer or a storekeeper cannot', `${engJob.status} ${storeJob.status}`);

  section('The planning board');
  const board = await planner.get('/production/planning');
  const rows = board.ok ? board.data.orders : [];
  const r1 = rows.find((o) => o.id === o1.id);
  check(board.ok && board.data.totals.open === 2 && rows.length === 2 && rows.every((o) => o.status === 'PLANNED' && o.customer?.name === 'National Grid Company' && o.project?.code === 'P-2601' && o.family?.code === fam.code),
    'Both orders are on the board with their project, customer and product family', rows.map((o) => `${o.orderNo} ${o.status}`).join(', '));
  check(r1 && r1.priority === 2 && r1.quantity === 2 && r1.tag === 'MDB-01' && dayOf(r1.plannedStart) === START && dayOf(r1.plannedEnd) === DUE, 'With the priority, the planned start and the due date the schedule works to', r1 ? `priority ${r1.priority}, ${dayOf(r1.plannedStart)} to ${dayOf(r1.plannedEnd)}` : '');
  check(r1?.package && r1.package.ready === false && !r1.package.bom && ['SLD', 'GA', 'SCHEMATIC', 'WIRE_LIST'].every((t) => r1.package.missing.includes(t)), 'And with what the release gate will ask of the engineering package', JSON.stringify(r1?.package));
  const c1 = r1?.can ?? {};
  check(c1.plan && c1.start && c1.tag && c1.quantity && c1.hold && c1.cancel && c1.release && !c1.pkg && !c1.approvePkg && !c1.resume && !c1.reopen, 'The planner is offered what a planner may do: plan, hold, cancel, release; not the engineering package', JSON.stringify(c1));
  const engRow = await eng.s.get(`/production/orders/${o1.id}`);
  check(engRow.ok && engRow.data.can.pkg && engRow.data.can.approvePkg && !engRow.data.can.plan && !engRow.data.can.hold && !engRow.data.can.cancel && !engRow.data.can.release, 'The engineer is offered the package and nothing of the plan', JSON.stringify(engRow.data?.can));

  section('Priority, dates, quantity and tag');
  const up = await planner.patch(`/production/orders/${o2.id}`, { priority: 1, plannedStart: day(30), plannedEnd: day(90) });
  check(up.ok && ['priority', 'plannedStart', 'plannedEnd'].every((k) => up.data.changed.includes(k)) && up.data.order.priority === 1 && dayOf(up.data.order.plannedEnd) !== DUE, 'The planner sets the priority, the planned start and the due date of an order', `${up.status} ${up.error} ${up.data?.changed}`);
  const seq = ((await planner.get('/production/planning')).data?.orders ?? []).map((o) => o.orderNo);
  check(seq[0] === o2.orderNo && seq[1] === o1.orderNo, 'The board follows: the order with the higher priority comes first', seq.join(', '));
  const same = await planner.patch(`/production/orders/${o2.id}`, { priority: 1 });
  check(same.ok && same.data.changed.length === 0, 'Saving what is already there changes nothing');
  const p9 = await planner.patch(`/production/orders/${o2.id}`, { priority: 9 });
  check(p9.status === 400 && told(p9).i18n?.vars?.['1']?.key === 'The priority', 'A priority outside 1 to 5 is refused', `${p9.status} ${p9.error}`);
  const dueFirst = await planner.patch(`/production/orders/${o2.id}`, { plannedEnd: day(10) });
  check(dueFirst.status === 400 && says(dueFirst, /after the planned start/i), 'So is a due date before the planned start', `${dueFirst.status} ${dueFirst.error}`);
  const q3 = await planner.patch(`/production/orders/${o1.id}`, { quantity: 3 });
  check(q3.status === 409 && says(q3, /serial numbers/i), 'A quantity that would take the serial numbers of the next item is refused', `${q3.status} ${q3.error}`);
  const tag = await planner.patch(`/production/orders/${o2.id}`, { quantity: 2, tag: 'MDB-03A' });
  check(tag.ok && tag.data.order.quantity === 2 && tag.data.order.tag === 'MDB-03A', 'Quantity and tag can be changed while nothing depends on them', `${tag.status} ${tag.error}`);
  const engPlan = await eng.s.patch(`/production/orders/${o1.id}`, { priority: 1 });
  const storePlan = await store.s.patch(`/production/orders/${o1.id}`, { priority: 1 });
  check(engPlan.status === 403 && storePlan.status === 403, 'An engineer or a storekeeper cannot change the plan of an order', `${engPlan.status} ${storePlan.status}`);

  section('Hold and resume');
  const noWhy = await planner.post(`/production/orders/${o1.id}/hold`, { type: 'CUSTOMER', reason: ' ' });
  const notPlanning = await planner.post(`/production/orders/${o1.id}/hold`, { type: 'QUALITY', reason: 'Readiness check' });
  check(noWhy.status === 400 && notPlanning.status === 400, 'A hold needs a reason, and planning places customer, material and engineering holds only', `${noWhy.error} / ${notPlanning.error}`);
  const storeHold = await store.s.post(`/production/orders/${o1.id}/hold`, { type: 'MATERIAL', reason: 'Readiness check' });
  check(storeHold.status === 403, 'A storekeeper cannot stop an order from the planning board', `${storeHold.status}`);
  const held = await planner.post(`/production/orders/${o1.id}/hold`, { type: 'CUSTOMER', reason: 'The customer asked to wait for a design change' });
  const h1 = held.ok ? held.data.order.holds[0] : null;
  check(held.ok && /^HLD-/.test(held.data.holdNo) && held.data.order.onHold === true && h1?.type === 'CUSTOMER' && h1.by?.name === 'Sara Al-Qahtani' && held.data.order.can.resume === true,
    'The planner puts the order on hold: the board shows the hold, its reason and who placed it', `${held.status} ${held.error} ${JSON.stringify(h1)}`);
  const again = await planner.post(`/production/orders/${o1.id}/hold`, { type: 'CUSTOMER', reason: 'Again' });
  check(again.status === 409 && String(told(again).i18n?.key).includes('already on hold'), 'A second hold of the same kind is refused', `${again.status} ${again.error}`);
  const gateHeld = await planner.get(`/production/orders/${o1.id}/gate`);
  check(gateHeld.ok && gateHeld.data.checks.find((x) => x.key === 'holds')?.ok === false && gateHeld.data.canRelease === false, 'The release gate sees the hold');
  const resumed = await planner.post(`/production/orders/${o1.id}/resume`, { note: 'The customer confirmed the design' });
  check(resumed.ok && resumed.data.released.includes(held.data?.holdNo) && resumed.data.remaining.length === 0 && resumed.data.order.onHold === false, 'Resuming lifts it', `${resumed.status} ${resumed.error}`);
  const notHeld = await planner.post(`/production/orders/${o1.id}/resume`, {});
  check(notHeld.status === 409 && told(notHeld).i18n?.key === '{{1}} is not on hold', 'An order that is not on hold cannot be resumed', `${notHeld.status} ${notHeld.error}`);

  section('Cancel and reopen');
  const noReason = await planner.post(`/production/orders/${o2.id}/cancel`, { reason: '' });
  check(noReason.status === 400, 'Cancelling needs a reason', `${noReason.status} ${noReason.error}`);
  const engCancel = await eng.s.post(`/production/orders/${o2.id}/cancel`, { reason: 'Readiness check' });
  check(engCancel.status === 403, 'An engineer cannot cancel an order', `${engCancel.status}`);
  const WHY = 'The customer removed this board from the job';
  const cancelled = await planner.post(`/production/orders/${o2.id}/cancel`, { reason: WHY });
  check(cancelled.ok && cancelled.data.order.status === 'CANCELLED' && cancelled.data.order.can.reopen === true && !cancelled.data.order.can.plan && !cancelled.data.order.can.hold, 'The planner cancels an order that has not reached the floor', `${cancelled.status} ${cancelled.error}`);
  const working = await planner.get('/production/planning');
  const dropped = await planner.get('/production/planning?scope=cancelled');
  const c2 = dropped.ok ? dropped.data.orders.find((o) => o.id === o2.id) : null;
  check(working.ok && !working.data.orders.some((o) => o.id === o2.id) && working.data.totals.cancelled === 1 && c2?.cancelled?.reason === WHY && c2.cancelled.by?.name === 'Sara Al-Qahtani',
    'It leaves the working list and stays under the cancelled orders with the reason and who did it', JSON.stringify(c2?.cancelled));
  const dead = await planner.patch(`/production/orders/${o2.id}`, { priority: 3 });
  const deadHold = await planner.post(`/production/orders/${o2.id}/hold`, { type: 'CUSTOMER', reason: 'Readiness check' });
  check(dead.status === 409 && deadHold.status === 409 && !!told(dead).i18n && !!told(deadHold).i18n, 'A cancelled order can no longer be planned or put on hold', `${dead.error} / ${deadHold.error}`);
  const reopened = await planner.post(`/production/orders/${o2.id}/reopen`, { note: 'The customer wants it after all' });
  check(reopened.ok && reopened.data.order.status === 'PLANNED' && reopened.data.order.prepStatus === 'PACKAGE_REVIEW' && reopened.data.order.orderNo === o2.orderNo && reopened.data.packageProblems.length > 0,
    'It can be reopened: it keeps its number and starts preparation again', `${reopened.status} ${reopened.error}`);
  const notCancelled = await planner.post(`/production/orders/${o2.id}/reopen`, {});
  check(notCancelled.status === 409, 'An order that is not cancelled cannot be reopened', `${notCancelled.status} ${notCancelled.error}`);

  section('Engineering enters the package');
  const uoms = await admin.get('/data/uoms?pageSize=20');
  const uom = uoms.ok ? uoms.data.rows.find((x) => x.code === 'EA') ?? uoms.data.rows[0] : null;
  const steel = await admin.post('/data/item-classes', { code: 'ENCL', name: 'Enclosures and steel parts' });
  const gear = await admin.post('/data/item-classes', { code: 'BREAKER', name: 'Circuit breakers' });
  const i1 = await admin.post('/data/items', { itemNo: 'ENC-2000', description: 'Enclosure 2000 x 800 x 600', uomId: uom?.id, itemClassId: steel.data?.id });
  const i2 = await admin.post('/data/items', { itemNo: 'ACB-4000', description: 'Air circuit breaker 4000 A', uomId: uom?.id, itemClassId: gear.data?.id });
  check(steel.ok && gear.ok && i1.ok && i2.ok, 'The item master gets its first items, each in its class (Administration, Business)', [steel, gear, i1, i2].filter((x) => !x.ok).map((x) => `${x.status} ${x.error}`).join(' / '));
  const LINES = [{ itemNo: 'ENC-2000', quantity: 1, position: 'A1' }, { itemNo: 'ACB-4000', quantity: 1, position: 'Q1', mustScan: true }];
  const WIRES = [{ wireNo: 'W001', fromTerminal: 'X1:1', toTerminal: 'Q1:A1', crossSectionMm2: 2.5, color: 'BK' }, { wireNo: 'W002', fromTerminal: 'X1:2', toTerminal: 'Q1:A2', crossSectionMm2: 2.5, color: 'BK' }];
  const KINDS = [['SLD', 'Single line diagram'], ['GA', 'General arrangement'], ['SCHEMATIC', 'Schematic diagram'], ['WIRE_LIST', 'Wire list'], ['WORK_INSTRUCTION', 'Assembly work instructions']];
  const pkg = (over = {}) => ({
    bom: { revision: '0', lines: LINES, wires: WIRES },
    documents: KINDS.map(([type, title]) => ({ docNo: `${jobNo}-001-${type}`, title, type, revision: 'A' })),
    nameplates: [{ position: 'PANEL', designation: 'MDB-01', textEn: 'MAIN DISTRIBUTION BOARD MDB-01', textAr: 'لوحة التوزيع الرئيسية', quantity: 1 }],
    ...over,
  });
  const empty = await eng.s.get(`/production/orders/${o1.id}/package`);
  check(empty.ok && empty.data.canEdit === true && empty.data.canApprove === true && empty.data.bom === null && empty.data.missingTypes.length === 4 && empty.data.checklist.length > 5,
    'The engineer opens the package of the order: nothing entered yet, and the list of what a production package asks for', `${empty.status} ${empty.error}`);
  const plannerPkg = await planner.put(`/production/orders/${o1.id}/package`, pkg());
  check(plannerPkg.status === 403, 'A planner cannot write the engineering package', `${plannerPkg.status}`);
  const unknown = await eng.s.put(`/production/orders/${o1.id}/package`, pkg({ bom: { revision: '0', lines: [LINES[0], { itemNo: 'NO-SUCH-ITEM', quantity: 2 }] } }));
  check(unknown.status === 400 && unknown.problems.some((p) => /NO-SUCH-ITEM/.test(p)) && told(unknown).i18nProblems?.[0]?.key === 'Unknown item {{1}}', 'A BOM line whose item is not in the item master is refused, and the answer names the item', `${unknown.status} ${unknown.error}: ${unknown.problems.join('; ')}`);
  const untouched = await eng.s.get(`/production/orders/${o1.id}/package`);
  check(untouched.ok && untouched.data.bom === null && untouched.data.documents.length === 0, 'A refused package saves none of its parts');
  const saved = await eng.s.put(`/production/orders/${o1.id}/package`, pkg());
  const p1 = saved.ok ? saved.data.package : null;
  check(saved.ok && saved.data.saved.bom.lines === 2 && saved.data.saved.documents === 5 && p1.bom.status === 'IN_REVIEW' && p1.bom.wires.length === 2 && p1.documents.every((d) => d.status === 'IN_REVIEW') && p1.nameplates.length === 1 && p1.missingTypes.length === 0,
    'The engineer saves the BOM with its wire marker table, the drawings and the name plates', `${saved.status} ${saved.error} ${saved.problems.join('; ')}`);
  check(saved.ok && saved.data.packageProblems.length > 0 && saved.data.packageProblems.every((p) => /not approved for construction yet/i.test(p)), 'What is entered waits for approval: nothing can be built from it yet', saved.data?.packageProblems?.join('; '));
  const stolen = await eng.s.put(`/production/orders/${o2.id}/package`, { documents: [{ docNo: `${jobNo}-001-SLD`, title: 'Single line diagram', type: 'SLD', revision: 'A' }] });
  check(stolen.status === 409 && stolen.problems.length === 1, 'A document number that belongs to another order is refused', `${stolen.status} ${stolen.error}: ${stolen.problems.join('; ')}`);

  section('Engineering approves for construction');
  const plannerSign = await planner.post(`/production/orders/${o1.id}/package/approve`, { pin: '2468' });
  check(plannerSign.status === 403, 'A planner cannot approve the package', `${plannerSign.status}`);
  const wrongPin = await eng.s.post(`/production/orders/${o1.id}/package/approve`, { pin: '0000' });
  check(wrongPin.status === 401 && (await eng.s.get(`/production/orders/${o1.id}/package`)).data?.bom?.status === 'IN_REVIEW', 'The approval is a signature: with a wrong PIN nothing is approved', `${wrongPin.status} ${wrongPin.error}`);
  const afc = await eng.s.post(`/production/orders/${o1.id}/package/approve`, { pin: ENG_PIN });
  check(afc.ok && afc.data.approved.bom === true && afc.data.approved.documents === 5 && afc.data.package.bom.status === 'AFC' && afc.data.package.documents.every((d) => d.status === 'AFC' && d.approvedRevision === 'A'),
    'With the PIN, the BOM and every drawing are approved for construction', `${afc.status} ${afc.error}`);
  check(afc.ok && afc.data.packageProblems.length === 0, 'The production package is complete: nothing is missing for the supervisor', afc.data?.packageProblems?.join('; '));
  const afcTwice = await eng.s.post(`/production/orders/${o1.id}/package/approve`, { pin: ENG_PIN });
  check(afcTwice.status === 409, 'What is approved is not approved twice', `${afcTwice.status} ${afcTwice.error}`);
  const MORE = [...LINES, { itemNo: 'ENC-2000', quantity: 1, position: 'A2' }];
  const sameRev = await eng.s.put(`/production/orders/${o1.id}/package`, { bom: { revision: '0', lines: MORE, wires: WIRES } });
  check(sameRev.status === 409 && says(sameRev, /new revision/i), 'An approved BOM is never overwritten: a change needs a new revision', `${sameRev.status} ${sameRev.error}`);
  const revA = await eng.s.put(`/production/orders/${o1.id}/package`, { bom: { revision: 'A', lines: MORE, wires: WIRES } });
  check(revA.ok && revA.data.package.bom.revision === 'A' && revA.data.package.bom.status === 'IN_REVIEW' && revA.data.package.bom.lines.length === 3 && revA.data.package.documents.every((d) => d.status === 'AFC'),
    'Revision A is saved beside it and waits for its own approval; the drawings stay approved', `${revA.status} ${revA.error}`);
  const afcA = await eng.s.post(`/production/orders/${o1.id}/package/approve`, { pin: ENG_PIN });
  check(afcA.ok && afcA.data.approved.bom === true && afcA.data.approved.documents === 0 && afcA.data.package.bom.status === 'AFC', 'And approved in its turn', `${afcA.status} ${afcA.error}`);
  const ready = await planner.get(`/production/orders/${o1.id}`);
  check(ready.ok && ready.data.package.ready === true && ready.data.package.bom.revision === 'A' && ready.data.package.approved === 5, 'The board shows the package as ready for the supervisor', JSON.stringify(ready.data?.package));

  section('A repeat product starts from the package of an earlier order');
  const form2 = await planner.get('/production/order-form');
  const job2 = form2.data?.suggestedJobNo;
  const sources = form2.ok ? form2.data.families.find((f) => f.code === fam.code).sources : [];
  check(form2.ok && job2 === String(Number(jobNo) + 1) && sources.some((s) => s.id === o1.id && s.approved === true && s.lines === 3), 'The job form proposes the next job number and offers the first order as a source', `${job2}: ${sources.map((s) => `${s.orderNo} ${s.lines} lines`).join(', ')}`);
  const wrongFam = await planner.post('/production/jobs', job([item({ tag: 'MCC-01', quantity: 1, familyCode: otherFam.code, copyPackageFrom: o1.id })], { jobNo: job2 }));
  check(wrongFam.status === 400 && says(wrongFam, /same product family/i), 'A package is copied only within one product family', `${wrongFam.status} ${wrongFam.error}`);
  const repeat = await planner.post('/production/jobs', job([item({ tag: 'MDB-11', quantity: 1, copyPackageFrom: o1.id })], { jobNo: job2, title: 'Substation 14 LV boards' }));
  const o3 = repeat.ok ? repeat.data.orders[0] : null;
  check(repeat.ok && o3.packageCopiedFrom === o1.orderNo && o3.packageProblems.length > 0 && o3.packageProblems.every((p) => /not approved for construction yet/i.test(p)), 'The new order arrives with the copied package, waiting for Engineering to approve it', `${repeat.status} ${repeat.error} ${o3?.packageProblems?.join('; ')}`);
  const p3 = o3 ? (await eng.s.get(`/production/orders/${o3.id}/package`)).data : null;
  check(p3?.bom?.lines.length === 3 && p3.bom.revision === '0' && p3.bom.status === 'IN_REVIEW' && p3.bom.wires.length === 2 && p3.documents.length === 5
    && p3.documents.every((d) => d.docNo.startsWith(`${job2}-001-`) && d.revision === '0' && d.status === 'IN_REVIEW' && d.customerCode === null) && p3.nameplates[0]?.designation === 'MDB-11' && p3.nameplates[0].textEn.endsWith('MDB-11'),
    'The copy is a package of its own: numbered for the new order, revision 0, not reviewed by the customer, the tag replaced', p3 ? `${p3.documents.map((d) => `${d.docNo} rev ${d.revision}`).join(', ')}; plate ${p3.nameplates[0]?.designation}` : '');
  // A copied package never takes over a document of another order: the job is refused and nothing of it is saved.
  const job3 = String(Number(job2) + 1);
  const clashNo = p3 ? `${job3}-001-${p3.documents[0].docNo.slice(`${job2}-001-`.length)}` : 'none';
  const keepDocs = p3 ? p3.documents.map((d) => ({ docNo: d.docNo, title: d.title, type: d.type, revision: d.revision })) : [];
  const squat = o3 ? await eng.s.put(`/production/orders/${o3.id}/package`, { documents: [...keepDocs, { docNo: clashNo, title: 'Number taken on purpose', type: 'OTHER', revision: '0' }] }) : { ok: false };
  const clash = await planner.post('/production/jobs', job([item({ tag: 'MDB-21', quantity: 1, copyPackageFrom: o1.id })], { jobNo: job3 }));
  const after3 = await planner.get('/production/planning');
  check(squat.ok && clash.status === 409 && (clash.problems ?? []).some((x) => x.includes(clashNo)) && !(after3.data?.orders ?? []).some((x) => x.jobNo === job3),
    'A copied document number that another order already uses refuses the job, and nothing of the job is saved', `${squat.status} ${clash.status} ${clash.error}`);
  if (o3) await eng.s.put(`/production/orders/${o3.id}/package`, { documents: keepDocs });

  section('Supervisor, warehouse and release');
  const plannerReview = await planner.post(`/prep/orders/${o1.id}/review`, { decision: 'APPROVE', pin: '2468' });
  check(plannerReview.status === 403, 'A planner cannot approve the production package: that is the supervisor', `${plannerReview.status}`);
  const review = await sup.s.post(`/prep/orders/${o1.id}/review`, { decision: 'APPROVE', pin: SUP_PIN });
  check(review.ok && review.data.prepStatus === 'MATERIAL_REQUESTED' && review.data.requests.length === 2, 'The Production Supervisor approves the production package with the PIN: material is requested from the steel and the material warehouse', `${review.status} ${review.error} ${review.problems.join('; ')}`);
  const closed = await eng.s.put(`/production/orders/${o1.id}/package`, { nameplates: [] });
  const closedPkg = await eng.s.get(`/production/orders/${o1.id}/package`);
  check(closed.status === 409 && String(told(closed).i18n?.key).startsWith('The Production Supervisor has approved') && closedPkg.data?.locked === 'approved' && closedPkg.data.canEdit === false && closedPkg.data.nameplates.length === 1,
    'From then on the engineering package is closed here: a change is an engineering change', `${closed.status} ${closed.error}`);
  const lateQty = await planner.patch(`/production/orders/${o1.id}`, { quantity: 1 });
  check(lateQty.status === 409 && says(lateQty, /already requested/i), 'And the quantity is fixed: material is requested for it', `${lateQty.status} ${lateQty.error}`);
  const prep = await store.s.get(`/prep/orders/${o1.id}`);
  const requests = prep.ok ? prep.data.order.materialRequests : [];
  const lines = requests.flatMap((r) => r.materialRequestLines);
  check(prep.ok && requests.length === 2 && lines.length === 2 && lines.every((l) => l.availability === 'PENDING') && lines.map((l) => Number(l.requiredQty)).sort().join() === '2,4',
    'The storekeeper sees the requests: every item of the BOM, times the units of the order', requests.map((r) => `${r.mrNo} ${r.warehouse}`).join(', '));
  for (const l of lines) await store.s.post(`/prep/lines/${l.id}`, { availability: 'AVAILABLE' });
  const confirms = [];
  for (const r of requests) confirms.push(await store.s.post(`/prep/requests/${r.id}/confirm`));
  const stocked = await planner.get(`/production/orders/${o1.id}`);
  check(confirms.length === 2 && confirms.every((x) => x.ok && x.data.status === 'CONFIRMED') && stocked.data?.prepStatus === 'MATERIAL_READY', 'The warehouses confirm the material: the order is ready for production', `${confirms.map((x) => `${x.status} ${x.error}`).join(' / ')} ${stocked.data?.prepStatus}`);
  const gate = await planner.get(`/production/orders/${o1.id}/gate`);
  check(gate.ok && gate.data.canRelease === true && gate.data.checks.filter((x) => x.blocking).every((x) => x.ok), 'Every check of the release gate is green', gate.ok ? gate.data.checks.filter((x) => !x.ok).map((x) => x.label).join('; ') : `${gate.status} ${gate.error}`);
  const stop = await planner.post(`/production/orders/${o1.id}/hold`, { type: 'MATERIAL', reason: 'The breakers arrived damaged' });
  const blocked = await planner.post(`/production/orders/${o1.id}/release`);
  const blockedRow = await planner.get(`/production/orders/${o1.id}`);
  check(stop.ok && blocked.ok && blocked.data.released === false && blockedRow.data?.status === 'RELEASE_BLOCKED' && blockedRow.data.units.length === 0, 'An order on hold is not released, whatever the rest of the gate says', `${blocked.status} ${blocked.error} ${blockedRow.data?.status}`);
  await planner.post(`/production/orders/${o1.id}/resume`, { note: 'Replaced by the supplier' });
  const engRelease = await eng.s.post(`/production/orders/${o1.id}/release`);
  check(engRelease.status === 403, 'An engineer cannot release an order', `${engRelease.status}`);
  const released = await planner.post(`/production/orders/${o1.id}/release`);
  const live = await planner.get(`/production/orders/${o1.id}`);
  const units = live.data?.units ?? [];
  check(released.ok && released.data.released === true && live.data.status === 'RELEASED' && units.length === 2 && units[0].serialNo === `${jobNo}M001` && units[1].serialNo === `${jobNo}M002`,
    'Resumed, it is released: two units with their serial numbers and their travelers', `${released.status} ${released.error} ${units.map((x) => x.serialNo).join(', ')}`);

  section('An order on the floor');
  const cf = live.data?.can ?? {};
  check(cf.plan && cf.start && cf.hold && !cf.cancel && !cf.tag && !cf.quantity && !cf.pkg && !cf.release, 'On the floor the board offers the priority, the dates and the hold; no longer cancel, tag, quantity or package', JSON.stringify(cf));
  const noCancel = await planner.post(`/production/orders/${o1.id}/cancel`, { reason: 'Readiness check' });
  check(noCancel.status === 409 && told(noCancel).i18n?.vars?.['2'] === 2 && says(noCancel, /Put it on hold/i), 'It cannot be cancelled any more: the answer says to put it on hold and decide with quality', `${noCancel.status} ${noCancel.error}`);
  const NEW_START = day(45);
  const move = await planner.patch(`/production/orders/${o1.id}`, { plannedStart: NEW_START, priority: 1 });
  check(move.ok && move.data.changed.includes('plannedStart') && move.data.changed.includes('priority') && dayOf(move.data.order.plannedStart) === NEW_START, 'Until work starts, its planned start can still be moved', `${move.status} ${move.error}`);
  const fixedTag = await planner.patch(`/production/orders/${o1.id}`, { tag: 'MDB-01B' });
  check(fixedTag.status === 409 && says(fixedTag, /already carry the tag/i), 'The tag is fixed: the units carry it', `${fixedTag.status} ${fixedTag.error}`);

  section('The schedule and the forecast read the same records');
  const fc = await planner.get('/twin/forecast?fresh=1');
  const f1 = fc.ok ? fc.data.orders.find((o) => o.id === o1.id) : null;
  check(fc.ok && f1 && f1.released === true && f1.units === 2 && f1.priority === 1 && f1.finish && new Date(f1.finish) > new Date(NEW_START), 'The forecast plans the released order from its planned start and gives its finish date', f1 ? `finish ${dayOf(f1.finish)}, due ${dayOf(f1.due)}` : `${fc.status} ${fc.error}`);
  const trial = await planner.post('/twin/forecast', { changes: [{ kind: 'delay', order: o1.id, days: 60 }] });
  const t1 = trial.ok ? trial.data.orders.find((o) => o.id === o1.id) : null;
  const kept = await planner.get(`/production/orders/${o1.id}`);
  check(trial.ok && t1 && f1 && new Date(t1.finish) > new Date(f1.finish) && dayOf(kept.data?.plannedStart) === NEW_START, 'The effect of a change can be tried before it is saved: the trial moves the forecast and saves nothing', t1 ? `finish ${dayOf(f1?.finish)} becomes ${dayOf(t1.finish)}` : `${trial.status} ${trial.error}`);

  section('A hold reaches the floor');
  const traveler = await sup.s.get(`/production/traveler/${jobNo}M001`);
  const first = traveler.ok ? traveler.data.operations.find((x) => x.status === 'READY') : null;
  const floorHold = await planner.post(`/production/orders/${o1.id}/hold`, { type: 'CUSTOMER', reason: 'The customer stopped the job' });
  const tryStart = first ? await sup.s.post(`/production/operations/${first.id}/start`, {}) : { status: 0, error: 'no step of the unit is ready', problems: [] };
  check(floorHold.ok && tryStart.status === 409 && says(tryStart, new RegExp(`On hold: ${floorHold.data?.holdNo}`)), 'While the order is on hold, no step of its units can start', `${tryStart.status} ${tryStart.error}`);
  const floorResume = await planner.post(`/production/orders/${o1.id}/resume`, {});
  const tryAgain = first ? await sup.s.post(`/production/operations/${first.id}/start`, {}) : { status: 0, error: '', problems: [] };
  check(floorResume.ok && first && !says(tryAgain, /On hold/i), 'After the resume the hold no longer stands in the way', `${tryAgain.status} ${tryAgain.error}`);

  section('Who changed what');
  const hist = await planner.get(`/production/orders/${o1.id}/history`);
  const acts = hist.ok ? hist.data.map((h) => h.action) : [];
  const steps = ['JOB_CREATE', 'ORDER_PLAN_UPDATE', 'ORDER_HOLD', 'ORDER_RESUME', 'ORDER_PACKAGE_SAVE', 'ORDER_PACKAGE_APPROVE', 'PACKAGE_REVIEW', 'ORDER_RELEASE'];
  check(hist.ok && steps.every((a) => hist.data.some((h) => h.action === a && h.by?.name && h.at)), 'The history of the order names every step and who took it: entry, plan, holds, package, approvals, release', [...new Set(acts)].join(', '));
  const planned = hist.ok ? hist.data.find((h) => h.action === 'ORDER_PLAN_UPDATE') : null;
  check(planned && planned.before?.priority === 2 && planned.after?.priority === 1 && planned.by?.name === 'Sara Al-Qahtani', 'A change of plan is kept with the value before and after', JSON.stringify({ before: planned?.before, after: planned?.after }));
  const histText = JSON.stringify(hist.data ?? []);
  check(hist.ok && !histText.includes(`"${ENG_PIN}"`) && !histText.includes(`"${SUP_PIN}"`), 'No signature PIN is written into it');
  const h2 = await planner.get(`/production/orders/${o2.id}/history`);
  const acts2 = h2.ok ? h2.data.map((h) => h.action) : [];
  check(acts2.includes('ORDER_CANCEL') && acts2.includes('ORDER_REOPEN') && h2.data.find((h) => h.action === 'ORDER_CANCEL')?.after?.reason === WHY, 'The cancelled and reopened order keeps both in its history, with the reason', [...new Set(acts2)].join(', '));

  return { jobNo, o1, sup };
}

// ───────────────────────────────────────────────────────────── the first shift on the tablet
/**
 * An operator's first shift on the tablet of a new plant: the sign-in linked
 * to the employee record, clock in, the step screen's list of what is left,
 * a refusal in the reader's language, start, pause, a call for help that the
 * supervisor answers, complete, and clock out.
 */
async function firstShift({ admin, sup, jobNo }) {
  section('The operator signs in on the tablet');
  const emp = await admin.post('/data/employees', { employeeNo: 'E-2001', name: 'Saleh Al-Ghamdi', nameAr: 'صالح الغامدي', jobTitle: 'Assembly technician', department: 'PRODUCTION' });
  const u = await admin.post('/users', { name: 'Saleh Al-Ghamdi', nameAr: 'صالح الغامدي', email: 'saleh.op@plant.test', role: 'OPERATOR', password: 'Floor!2026x', employeeId: emp.data?.id, language: 'ar' });
  const { r: opLogin, s: op } = u.ok ? await signIn('saleh.op@plant.test', 'Floor!2026x') : { r: u, s: null };
  check(emp.ok && u.ok && opLogin.ok, 'An operator gets a sign-in linked to their employee record', `${emp.status} ${u.status} ${u.error} ${opLogin.status}`);
  if (!op) throw new Error('The operator cannot sign in, the rest cannot run');
  const me0 = await op.get('/shop-floor/me');
  check(me0.ok && me0.data.employee?.employeeNo === 'E-2001' && me0.data.attendance === null && (me0.data.shift.dayOff ? me0.data.shift.start === null : !!me0.data.shift.start),
    'The tablet home knows the person and the shift of the day (or that the plant does not work today)', me0.ok ? JSON.stringify(me0.data.shift) : `${me0.status} ${me0.error}`);
  const noEmp = await sup.s.post('/shop-floor/me/clock-in');
  check(noEmp.status === 409 && told(noEmp).i18n?.key?.startsWith('Your sign-in is not linked'), 'A sign-in without an employee record cannot clock in; the answer says to ask the supervisor', `${noEmp.status} ${noEmp.error}`);

  section('Clock in and out');
  const outFirst = await op.post('/shop-floor/me/clock-out');
  check(outFirst.status === 409 && told(outFirst).i18n?.key === 'You are not clocked in', 'Clocking out before clocking in is refused', `${outFirst.status} ${outFirst.error}`);
  const cin = await op.post('/shop-floor/me/clock-in');
  const twice = await op.post('/shop-floor/me/clock-in');
  check(cin.ok && cin.data.clockIn && !cin.data.clockOut && twice.status === 409, 'The operator clocks in once; a second clock-in is refused', `${cin.status} ${cin.error} / ${twice.status}`);
  const me1 = await op.get('/shop-floor/me');
  check(me1.ok && me1.data.attendance?.clockIn && !me1.data.attendance.clockOut, 'The tablet home shows since when the person is clocked in');
  const crew = await sup.s.get('/shop-floor');
  check(crew.ok && JSON.stringify(crew.data.crew ?? []).includes('Saleh'), 'And the supervisor sees them on shift on the shop floor', crew.ok ? `${crew.data.kpis?.onShift} on shift` : `${crew.status} ${crew.error}`);

  section('The step screen');
  const tr = await op.get(`/production/traveler/${jobNo}M002`);
  const step = tr.ok ? tr.data.operations.find((x) => x.status === 'READY') : null;
  check(tr.ok && step, 'The operator opens the second unit and its first ready step', tr.ok ? `${jobNo}M002 step ${step?.opNo}` : `${tr.status} ${tr.error}`);
  if (!step) return;
  const ct = await op.get(`/data/ct-records?panelId=${tr.data.panel.id}`);
  check(ct.ok, 'The operator reads the current transformers of the unit, which they record at the step', `${ct.status}`);
  const before = await op.get(`/production/operations/${step.id}/left`);
  check(before.ok && before.data.canComplete === false && told(before).data?.i18n?.key === 'Operation is {{1}}', 'Before the start, the step screen says the step is not running yet', `${before.status} ${JSON.stringify(before.data?.i18n ?? before.error)}`);
  const refused = await op.post(`/production/operations/${step.id}/start`, {});
  const why = told(refused);
  check(refused.status === 409 && why.i18n?.key && why.message, 'A start the plant does not allow yet is refused with its reason, and the reason comes with its sentence and values apart for the Arabic screen', `${refused.status} ${why.message} · ${why.i18n?.key}`);
  // The operator does what the tablet asks before the first start of the shift: drawings, tools, safety notices.
  const q = `panelId=${tr.data.panel.id}&operationId=${step.id}`;
  const pc = await op.get(`/floor/precheck?${q}`);
  const target = { panelId: tr.data.panel.id, operationId: step.id };
  const docs = await op.post('/floor/precheck/docs', target);
  const tools = await op.post('/floor/precheck/tools', { ...target, toolIds: (pc.data?.tools ?? []).filter((t) => t.ok).map((t) => t.id) });
  check(pc.ok && docs.ok && tools.ok && (pc.data.tools.length || tools.data.toolIds.length === 0),
    'The operator reviews the drawings and confirms the tools; a new plant with no tool registered for the work does not lock its people out', `${pc.data?.tools?.length} tools · ${docs.status} ${tools.status} ${tools.error}`);
  await op.post('/floor/precheck/safety', { ...target, noticeIds: (pc.data?.notices ?? []).map((n) => n.id) });
  // A step that needs a skill: the employee gets it, as the supervisor would record it.
  const skillId = step.routingOperation?.skillId;
  if (skillId) await admin.post('/data/employee-skills', { employeeId: emp.data.id, skillId, level: Math.max(3, step.routingOperation.minSkillLevel ?? 1) });
  const started = await op.post(`/production/operations/${step.id}/start`, {});
  check(started.ok, 'Prepared and qualified, the operator starts the step', `${started.status} ${started.error} ${started.problems.join('; ')}`);
  const me2 = await op.get('/shop-floor/me');
  check(me2.ok && me2.data.current.some((c) => c.operationId === step.id), 'The tablet home shows the step as "my work now"');
  const left = await op.get(`/production/operations/${step.id}/left`);
  const lt = told(left).data ?? {};
  check(left.ok && typeof left.data.canComplete === 'boolean' && Array.isArray(left.data.problems) && (lt.i18nProblems ?? []).length === left.data.problems.length,
    'The step screen lists what is left before Complete, each line translatable', left.ok ? (left.data.problems.join('; ') || 'nothing left') : `${left.status} ${left.error}`);
  const out = await op.post('/shop-floor/me/clock-out');
  check(out.status === 409 && told(out).i18nProblems?.[0]?.key === '{{1}} step {{2}} is running', 'Clocking out while the step runs is refused, naming the step', `${out.status} ${out.error} ${out.problems.join('; ')}`);

  section('Pause and a call for help');
  const reasons = await op.get('/data/reason-codes?pageSize=100');
  const all = reasons.data?.rows ?? [];
  const pauseReason = all.find((r) => r.kind === 'WAITING' || r.kind === 'PAUSE');
  const andonReason = all.find((r) => r.kind === 'ANDON') ?? pauseReason;
  const paused = pauseReason ? await op.post(`/production/operations/${step.id}/pause`, { reasonCodeId: pauseReason.id, note: pauseReason.name }) : { ok: false, status: 0, error: 'no pause reason in the starter library' };
  check(paused.ok, 'The operator pauses with a reason', `${paused.status} ${paused.error}`);
  const leftPaused = await op.get(`/production/operations/${step.id}/left`);
  check(leftPaused.ok && leftPaused.data.status === 'PAUSED' && leftPaused.data.canComplete === false, 'A paused step cannot be completed; the list of what is left stays in view', `${leftPaused.status}`);
  const stationId = started.ok ? (await op.get(`/production/traveler/${jobNo}M002`)).data.operations.find((x) => x.id === step.id)?.stationId : null;
  const call = andonReason && stationId ? await op.post('/production/andon', { stationId, reasonCodeId: andonReason.id, panelId: tr.data.panel.id, operationId: step.id }) : { ok: false, status: 0, error: 'no station or reason' };
  check(call.ok && call.data.panelId === tr.data.panel.id && call.data.operationId === step.id, 'The operator calls for help from the step: the call names the station, the unit and the step', `${call.status} ${call.error}`);
  const again = call.ok ? await op.post('/production/andon', { stationId, reasonCodeId: andonReason.id }) : { status: 0 };
  check(again.status === 409, 'Calling twice for the same reason at the same station is the same call', `${again.status}`);
  const selfAnswer = call.ok ? await op.post(`/production/andon/${call.data.id}/acknowledge`) : { status: 0 };
  check(selfAnswer.status === 403 || selfAnswer.status === 409, 'The operator cannot answer their own call', `${selfAnswer.status}`);
  const board = await sup.s.get('/shop-floor');
  const onBoard = board.ok ? board.data.areas.flatMap((a) => a.stations).find((s) => s.andon?.id === call.data?.id) : null;
  check(board.ok && board.data.canAnswerAndon === true && onBoard?.andon.raisedBy?.name === 'Saleh Al-Ghamdi', 'The supervisor sees the call on the shop floor, with who called, and may answer it');
  const ack = call.ok ? await sup.s.post(`/production/andon/${call.data.id}/acknowledge`) : { ok: false };
  const mine = await op.get('/production/andon/mine');
  const mc = mine.ok ? mine.data.find((x) => x.id === call.data?.id) : null;
  check(ack.ok && mc?.status === 'ACKNOWLEDGED' && mc.answeredBy?.name === 'Fahad Al-Shehri', 'The operator sees on the tablet who answered and is coming', mc ? `${mc.status} by ${mc.answeredBy?.name}` : `${mine.status} ${mine.error}`);
  const solved = call.ok ? await op.post(`/production/andon/${call.data.id}/resolve`) : { ok: false };
  const mine2 = await op.get('/production/andon/mine');
  check(solved.ok && mine2.data.find((x) => x.id === call.data?.id)?.status === 'RESOLVED', 'The operator closes their own call once the problem is solved');

  section('Back to work, and the end of the shift');
  const resumed = await op.post(`/production/operations/${step.id}/start`, {});
  check(resumed.ok, 'The operator resumes the step', `${resumed.status} ${resumed.error}`);
  const leftNow = await op.get(`/production/operations/${step.id}/left`);
  const done = await op.post(`/production/operations/${step.id}/complete`);
  check(leftNow.ok && (leftNow.data.canComplete ? done.ok : done.status === 409 && JSON.stringify(done.problems) === JSON.stringify(leftNow.data.problems)),
    'Complete does what the list said: it completes when nothing is left, and otherwise refuses with the same reasons', `${leftNow.data?.canComplete} ${done.status} ${done.error}`);
  if (!done.ok) await op.post(`/production/operations/${step.id}/pause`, { reasonCodeId: pauseReason.id });
  const bye = await op.post('/shop-floor/me/clock-out');
  const me3 = await op.get('/shop-floor/me');
  check(bye.ok && bye.data.clockOut && me3.data.attendance?.clockOut, 'With no step running, the operator clocks out; waiting time stops with the clock-out', `${bye.status} ${bye.error} waiting closed: ${bye.data?.waitingClosed}`);
}

// ───────────────────────────────────────────────────────────── orders on the demo plant
/**
 * Order control on a running plant: what each role is offered and refused,
 * a change of plan and its trial, and who may lift which hold. Everything is
 * put back: the priority as it was, every hold released.
 */
async function ordersOnDemo({ admin, op, qc, who }) {
  section('The planning board follows the role');
  const { s: planner } = await who('planner');
  const { s: master } = await who('master.planner');
  const { s: viewer } = await who('viewer');
  const { s: eng } = await who('design.engineer');
  if (!planner || !master || !viewer || !eng) throw new Error('Demo sign-in failed for the planning roles');
  const inSequence = (list) => list.every((o, i) => i === 0 || list[i - 1].priority <= o.priority);
  const board = await planner.get('/production/planning');
  const rows = board.ok ? board.data.orders : [];
  check(board.ok && rows.length > 5 && board.data.totals.open === rows.length && inSequence(rows) && rows.every((o) => o.project?.code && o.family?.code && typeof o.progress === 'number'),
    'The planner sees every open order in working sequence, with its project, family and progress', `${rows.length} open, ${board.data?.totals?.done} done`);
  const m = board.data?.may ?? {};
  check(m.create && m.plan && m.hold && m.resume && m.cancel && m.release && !m.pkg && !m.approvePkg, 'A planner may enter, plan, hold, resume, cancel and release; the engineering package is not theirs', JSON.stringify(m));
  const offered = (b) => b.ok && b.data.orders.length === rows.length && Object.values(b.data.may).every((v) => v === false) && b.data.orders.every((o) => Object.values(o.can).every((v) => v === false));
  check(offered(await viewer.get('/production/planning')) && offered(await op.get('/production/planning')), 'A viewer and an operator read the same board and are offered no change at all');
  const floor = rows.find((o) => o.units.length > 0 && o.can.hold && !o.onHold);
  // An order still to be released, and by preference one with no copper work, whose priority would follow.
  const quiet = (o) => o.units.length === 0 && o.can.plan && o.can.hold && o.can.cancel && !o.onHold && o.fromErp;
  const waiting = rows.find((o) => quiet(o) && !o.copper.length) ?? rows.find(quiet);
  if (!floor || !waiting) throw new Error('The demo plant has no order on the floor, or none waiting for release, to test with');
  const writes = async (s) => [
    (await s.post('/production/jobs', { jobNo: '99990', projectCode: waiting.project.code, items: [{ itemNo: '1', tag: 'X-1', familyCode: waiting.family.code }] })).status,
    (await s.patch(`/production/orders/${waiting.id}`, { priority: 1 })).status,
    (await s.post(`/production/orders/${waiting.id}/hold`, { type: 'CUSTOMER', reason: 'Readiness check' })).status,
    (await s.post(`/production/orders/${waiting.id}/cancel`, { reason: 'Readiness check' })).status,
    (await s.put(`/production/orders/${waiting.id}/package`, { nameplates: [] })).status,
  ];
  const vw = await writes(viewer);
  const ow = await writes(op);
  check([...vw, ...ow].every((x) => x === 403), 'And the API refuses each of them: enter a job, change the plan, hold, cancel, write the package', `viewer ${vw.join(' ')}, operator ${ow.join(' ')}`);

  section('A change of plan on a running plant');
  const p0 = waiting.priority;
  const p1 = p0 === 1 ? 2 : 1;
  const trial = await planner.post('/twin/forecast', { changes: [{ kind: 'priority', order: waiting.id, priority: p1 }] });
  const untouched = await planner.get(`/production/orders/${waiting.id}`);
  check(trial.ok && trial.data.orders.some((o) => o.id === waiting.id && o.finish) && untouched.data?.priority === p0, 'The effect of a new priority can be tried first: the trial answers with the forecast and saves nothing', `${trial.status} ${trial.error}`);
  const up = await planner.patch(`/production/orders/${waiting.id}`, { priority: p1 });
  const after = (await planner.get('/production/planning')).data?.orders ?? [];
  check(up.ok && up.data.changed.join() === 'priority' && after.find((o) => o.id === waiting.id)?.priority === p1 && inSequence(after), 'A new priority is saved and the board is in the new sequence', `${waiting.orderNo}: ${p0} to ${p1} (${up.status} ${up.error})`);
  const back = await planner.patch(`/production/orders/${waiting.id}`, { priority: p0 });
  const hist = await planner.get(`/production/orders/${waiting.id}/history`);
  const entries = hist.ok ? hist.data.filter((h) => h.action === 'ORDER_PLAN_UPDATE') : [];
  check(back.ok && back.data.order.priority === p0 && entries.length >= 2 && entries[0].before?.priority === p1 && entries[0].after?.priority === p0 && entries[0].by?.name,
    'It is put back, and both changes are in the history of the order with the values before and after', `${entries.length} entries`);
  const noCancel = await planner.post(`/production/orders/${floor.id}/cancel`, { reason: 'Readiness check' });
  const refusal = told(noCancel);
  check(noCancel.status === 409 && String(refusal.i18n?.key).includes('on the floor') && refusal.i18n.vars?.['1'] === floor.orderNo, 'An order with units on the floor cannot be cancelled; the refusal can be shown in the reader\'s language', `${noCancel.status} ${noCancel.error}`);

  section('Who may lift a hold');
  const h1 = await planner.post(`/production/orders/${waiting.id}/hold`, { type: 'CUSTOMER', reason: 'Readiness check: the customer asked to wait' });
  check(h1.ok && h1.data.order.onHold === true, 'The planner puts an order on hold', `${waiting.orderNo}: ${h1.status} ${h1.error}`);
  const notMine = await master.post(`/production/orders/${waiting.id}/resume`, {});
  check(notMine.status === 403 && String(told(notMine).i18n?.key).includes('put on hold by someone else'), 'A master planner, who may not release work, cannot lift a hold somebody else placed', `${notMine.status} ${notMine.error}`);
  const h2 = await master.post(`/production/orders/${waiting.id}/hold`, { type: 'ENGINEERING', reason: 'Readiness check: waiting for a drawing' });
  const mine = await master.post(`/production/orders/${waiting.id}/resume`, { note: 'Readiness check' });
  check(h2.ok && mine.ok && mine.data.released.join() === h2.data.holdNo && mine.data.remaining.length === 1 && mine.data.remaining[0].holdNo === h1.data?.holdNo && mine.data.order.onHold === true,
    'But lifts the hold they placed themselves; the other hold stays', `${mine.status} ${mine.error}`);
  const masterCancel = await master.post(`/production/orders/${waiting.id}/cancel`, { reason: 'Readiness check' });
  check(masterCancel.status === 403, 'Nor can a master planner cancel an order', `${masterCancel.status}`);
  const q = await qc.post('/quality/holds', { type: 'QUALITY', target: 'PRODUCTION_ORDER', productionOrderId: waiting.id, reason: 'Readiness check: quality stops the order' });
  const lift = await planner.post(`/production/orders/${waiting.id}/resume`, { note: 'Readiness check' });
  check(q.ok && lift.ok && lift.data.released.join() === h1.data?.holdNo && lift.data.remaining.length === 1 && lift.data.remaining[0].type === 'QUALITY' && lift.data.order.onHold === true && lift.data.order.can.resume === false,
    'The planner lifts the hold of planning; a quality hold on the same order stays with quality', `${q.status} ${q.error} / ${lift.status} ${lift.error}`);
  const stuck = await planner.post(`/production/orders/${waiting.id}/resume`, {});
  check(stuck.status === 409 && stuck.problems.length === 1 && told(stuck).i18nProblems?.length === 1, 'Asked again, the answer names the quality hold that is left', `${stuck.error}: ${stuck.problems.join('; ')}`);
  const freed = q.ok ? await admin.post(`/quality/holds/${q.data.id}/release`, { note: 'Readiness check done' }) : { ok: false, status: 0, error: 'no hold to release' };
  const clean = await planner.get(`/production/orders/${waiting.id}`);
  check(freed.ok && clean.data?.onHold === false && clean.data.holds.length === 0 && clean.data.priority === p0 && clean.data.status === waiting.status, 'Quality releases it, and the order is as it was found', `${freed.status} ${freed.error}`);

  section('The engineering package on a running plant');
  const fp = await eng.get(`/production/orders/${floor.id}/package`);
  check(fp.ok && fp.data.locked === 'released' && fp.data.canEdit === false && fp.data.canApprove === false && fp.data.bom?.lines.length > 0 && fp.data.documents.length > 0, 'The package of a released order is shown, and closed', `${floor.orderNo}: ${fp.data?.bom?.lines?.length} BOM lines, ${fp.data?.documents?.length} documents`);
  const late = await eng.put(`/production/orders/${floor.id}/package`, { nameplates: [] });
  check(late.status === 409 && !!told(late).i18n, 'Saving it is refused', `${late.status} ${late.error}`);
  let open = null;
  for (const o of rows.filter((x) => x.package && !x.package.supervisorApproved).slice(0, 8)) {
    const p = await eng.get(`/production/orders/${o.id}/package`);
    if (p.ok && p.data.canEdit && p.data.sources.length) { open = { id: o.id, orderNo: o.orderNo, jobNo: o.jobNo, pkg: p.data }; break; }
  }
  const source = open?.pkg.sources[0];
  const copy = open ? await eng.get(`/production/orders/${open.id}/package/copy?from=${source.id}`) : { ok: false, status: 0, error: 'no order in preparation has an earlier order of its family with a BOM' };
  const still = open ? await eng.get(`/production/orders/${open.id}/package`) : { ok: false };
  check(copy.ok && copy.data.from === source.orderNo && copy.data.bom?.lines.length > 0 && copy.data.documents.every((d) => d.revision === '0' && !d.customerCode)
    && JSON.stringify(still.data?.documents) === JSON.stringify(open.pkg.documents) && JSON.stringify(still.data?.bom) === JSON.stringify(open.pkg.bom),
    'For an order in preparation, the package of an earlier order of the family is offered, renumbered; looking at it saves nothing', open ? `${open.orderNo} from ${source.orderNo}: ${copy.data?.bom?.lines?.length} lines, ${copy.data?.documents?.length} documents` : `${copy.error}`);
}

// ───────────────────────────────────────────────────────────── quality on the first order
/**
 * The quality control centre on a plant that started from nothing: quality
 * raises an NCR on a unit of the first order and the unit stops; an NCR raised
 * in error is cancelled and its hold lifted; the real one gets its disposition,
 * its rework and its closure; a CAPA removes the cause; holds are placed and
 * released from the centre; every refusal can be said in Arabic.
 */
async function qualityFirst({ admin, planner, jobNo, o1, sup }) {
  const QM_PIN = '8642';
  const QC_PIN = '7531';
  const person = async (name, email, role, password, pin) => {
    const u = await admin.post('/users', { name, email, role, password, language: 'en' });
    if (u.ok && pin) await admin.post(`/users/${u.data.id}/pin`, { pin });
    const { r, s } = u.ok ? await signIn(email, password) : { r: u, s: null };
    return { ok: u.ok && r.ok, s, id: u.data?.id, error: `${u.status} ${u.error} ${r.status} ${r.error}` };
  };

  section('People of quality');
  const qm = await person('Noura Al-Dossary', 'noura.quality@plant.test', 'QUALITY_MANAGER', 'Quality!2026x', QM_PIN);
  const qc = await person('Khalid Al-Mutairi', 'khalid.qc@plant.test', 'QC_INSPECTOR', 'Inspect!2026x', QC_PIN);
  check(qm.ok && qc.ok, 'A quality manager and a QC inspector get their sign-ins and their signature PINs', [qm, qc].filter((x) => !x.ok).map((x) => x.error).join(' / '));
  if (!qm.ok || !qc.ok) throw new Error('Quality cannot sign in, the rest cannot run');
  const U1 = `${jobNo}M001`, U2 = `${jobNo}M002`;

  section('The quality control centre of a new plant');
  const c0 = await qm.s.get('/quality/centre');
  check(c0.ok && c0.data.counts.openNcrs === 0 && c0.data.counts.activeHolds === 0 && c0.data.can.approve === true && c0.data.can.hold.length === 5, 'The quality manager opens the centre: nothing open yet, and every kind of hold may be placed', c0.ok ? JSON.stringify(c0.data.can) : `${c0.status} ${c0.error}`);
  const pc = await planner.get('/quality/centre');
  check(pc.ok && pc.data.can.raise === false && pc.data.can.approve === false && pc.data.can.hold.join() === 'CUSTOMER', 'A planner reads it, raises no NCR and places only a customer hold', pc.ok ? JSON.stringify(pc.data.can) : `${pc.status} ${pc.error}`);
  const found = await qc.s.get(`/quality/targets?q=${jobNo}M00`);
  const p1 = found.ok ? found.data.panels.find((p) => p.serialNo === U1) : null;
  const p2 = found.ok ? found.data.panels.find((p) => p.serialNo === U2) : null;
  const byJob = await qc.s.get(`/quality/targets?q=${jobNo}`);
  check(p1 && p2 && byJob.ok && byJob.data.orders.some((o) => o.id === o1.id), 'Typing part of a serial number finds the units of the first order; the job number finds the order', found.ok ? `${found.data.panels.map((p) => p.serialNo).join(', ')}; ${byJob.data?.orders?.map((o) => o.orderNo).join(', ')}` : `${found.status} ${found.error}`);
  if (!p1 || !p2) throw new Error('The units of the first order were not found, the rest cannot run');

  section('Raise an NCR');
  const empty = await qc.s.post('/quality/ncr', {});
  check(empty.status === 400 && empty.problems.length >= 2 && told(empty).i18nProblems?.length === empty.problems.length, 'An empty NCR is refused with every missing item, each of them translatable', empty.problems.join('; '));
  const foreign = await qc.s.post('/quality/ncr', { title: 'Readiness check', panelId: '00000000-0000-0000-0000-000000000000' });
  check(foreign.status === 400 && told(foreign).i18n?.key === 'The unit was not found in this plant', 'An NCR cannot name a unit of another plant', `${foreign.status} ${foreign.error}`);
  const plannerNcr = await planner.post('/quality/ncr', { title: 'Readiness check', panelId: p1.id });
  check(plannerNcr.status === 403, 'A planner cannot raise an NCR', `${plannerNcr.status}`);
  const n1 = await qc.s.post('/quality/ncr', { title: 'Busbar joint J-17 under torque', description: 'Measured 62 Nm against 80 Nm', source: 'IN_PROCESS', severity: 'MAJOR', panelId: p1.id, ncrId: 'ignored', status: 'CLOSED' });
  check(n1.ok && n1.data.status === 'OPEN' && n1.data.panelId === p1.id && n1.data.raisedById === qc.id, 'The QC inspector raises an NCR on the first unit; what is not a field of an NCR is ignored', `${n1.status} ${n1.error} ${n1.data?.ncrNo}`);
  const t1 = await sup.s.get(`/production/traveler/${U1}`);
  const step1 = t1.ok ? t1.data.operations.find((x) => x.status === 'IN_PROGRESS') ?? t1.data.operations.find((x) => x.status === 'READY') : null;
  const blocked = step1 ? await sup.s.post(`/production/operations/${step1.id}/${step1.status === 'READY' ? 'start' : 'complete'}`, {}) : { status: 0, error: 'no step of the unit is open', problems: [] };
  check(t1.ok && t1.data.panel?.status === 'ON_HOLD' && blocked.status === 409 && says(blocked, /On hold/i), 'The unit is on hold at once: its step cannot go on', `${t1.data?.panel?.status} ${blocked.status} ${blocked.error}`);
  const c1 = await qm.s.get('/quality/centre');
  const q1 = c1.ok ? c1.data.queue.find((x) => x.id === n1.data?.id) : null;
  check(c1.ok && c1.data.counts.openNcrs === 1 && c1.data.counts.unitsOnHold === 1 && q1?.kind === 'disposition' && q1.mine === true && c1.data.queue[0].mine === true, 'The centre counts it, and lists it first for the quality manager: a disposition to decide', c1.ok ? JSON.stringify(c1.data.counts) : `${c1.status} ${c1.error}`);
  const qcView = await qc.s.get('/quality/centre');
  check(qcView.ok && qcView.data.queue.find((x) => x.id === n1.data?.id)?.mine === false, 'For the inspector the same item waits for somebody else');
  const crit = await qc.s.patch(`/quality/ncr/${n1.data?.id}`, { severity: 'CRITICAL' });
  check(crit.ok && crit.data.severity === 'CRITICAL' && crit.data.status === 'UNDER_REVIEW', 'The inspector classifies it again: critical, under review', `${crit.status} ${crit.error}`);

  section('An NCR raised in error');
  const n2 = await qc.s.post('/quality/ncr', { title: 'Door seal missing', severity: 'MINOR', panelId: p2.id });
  const qcCancel = await qc.s.post(`/quality/ncr/${n2.data?.id}/cancel`, { reason: 'Readiness check' });
  check(n2.ok && qcCancel.status === 403, 'An NCR on the second unit; the inspector cannot cancel it', `${n2.status} ${n2.error} / ${qcCancel.status}`);
  const noWhy = await qm.s.post(`/quality/ncr/${n2.data?.id}/cancel`, {});
  check(noWhy.status === 400 && told(noWhy).i18n?.key === 'A reason is required', 'The quality manager cancels it only with a reason', `${noWhy.status} ${noWhy.error}`);
  const gone = await qm.s.post(`/quality/ncr/${n2.data?.id}/cancel`, { reason: 'The seal was in the kit, fitted at the next step' });
  const t2 = await sup.s.get(`/production/traveler/${U2}`);
  check(gone.ok && gone.data.holdsReleased.length === 1 && t2.data?.panel?.status !== 'ON_HOLD', 'Cancelled, its hold is lifted and the unit goes on', `${gone.status} ${gone.error} ${t2.data?.panel?.status}`);
  const again = await qm.s.post(`/quality/ncr/${n2.data?.id}/cancel`, { reason: 'Again' });
  check(again.status === 409 && told(again).i18n?.key === '{{1}} is {{2}}' && told(again).i18n?.vars?.['2']?.key === 'cancelled', 'Cancelling it again is refused, in words the screen translates', `${again.status} ${again.error}`);

  section('Disposition, rework and closure');
  const h1 = c1.ok ? c1.data.holds.find((h) => h.ncr?.id === n1.data?.id) : null;
  const early = h1 ? await qm.s.post(`/quality/holds/${h1.id}/release`, { pin: QM_PIN }) : { status: 0, error: 'no hold of the NCR in the centre' };
  check(early.status === 409 && String(told(early).i18n?.key).includes('waits for'), 'Its hold is not released before the NCR has its disposition', `${early.status} ${early.error}`);
  const qcDisp = await qc.s.post(`/quality/ncr/${n1.data?.id}/disposition`, { disposition: 'REWORK', note: 'Re-torque', pin: QC_PIN });
  check(qcDisp.status === 403, 'The inspector does not decide the disposition', `${qcDisp.status}`);
  const noNote = await qm.s.post(`/quality/ncr/${n1.data?.id}/disposition`, { disposition: 'REWORK', pin: QM_PIN });
  check(noNote.status === 400 && told(noNote).i18n?.key.startsWith('Say why'), 'A disposition needs its reason', `${noNote.status} ${noNote.error}`);
  const disp = await qm.s.post(`/quality/ncr/${n1.data?.id}/disposition`, { disposition: 'REWORK', note: 'Joint can be re-made', instruction: 'Clean the joint, re-torque to 80 Nm, mark it', pin: QM_PIN });
  check(disp.ok && disp.data.ncr.status === 'IN_REWORK' && disp.data.rework?.reworkNo, 'The quality manager decides rework, signed: a rework order is raised', `${disp.status} ${disp.error}`);
  const twice = await qm.s.post(`/quality/ncr/${n1.data?.id}/disposition`, { disposition: 'SCRAP', note: 'Changed my mind', pin: QM_PIN });
  check(twice.status === 409 && told(twice).i18n?.key === '{{1}} already has its disposition', 'A disposition is given once: a second one is refused', `${twice.status} ${twice.error}`);
  const soon = await qm.s.post(`/quality/ncr/${n1.data?.id}/close`, { pin: QM_PIN });
  check(soon.status === 409 && String(told(soon).i18n?.key).startsWith('The rework of'), 'It cannot be closed before the rework is done', `${soon.status} ${soon.error}`);
  const reworked = disp.ok ? await sup.s.post(`/quality/rework/${disp.data.rework.id}/complete`, { note: 'Re-made and re-torqued to 80 Nm' }) : { ok: false };
  const c2 = await qm.s.get('/quality/centre');
  check(reworked.ok && c2.data?.queue.some((x) => x.kind === 'close' && x.id === n1.data?.id), 'The supervisor reports the rework done; the NCR waits in the centre to be verified and closed', `${reworked.status} ${reworked.error}`);
  const closed = await qm.s.post(`/quality/ncr/${n1.data?.id}/close`, { pin: QM_PIN, note: 'Torque checked 80 Nm' });
  const t3 = await sup.s.get(`/production/traveler/${U1}`);
  check(closed.ok && closed.data.holdsReleased === 1 && t3.data?.panel?.status !== 'ON_HOLD', 'Closed with the signature: its hold is released and the unit goes on', `${closed.status} ${closed.error} ${t3.data?.panel?.status}`);

  section('A CAPA removes the cause');
  const capa = await qc.s.post('/quality/capa', { title: 'Busbar joints found under torque', ncrIds: [n1.data?.id] });
  check(capa.ok && capa.data.capaNo && capa.data.ownerId === qc.id && String(capa.data.problem).includes(n1.data?.ncrNo), 'The inspector opens a CAPA for the NCR; the problem is taken from it', `${capa.status} ${capa.error}`);
  const dup = await qc.s.post('/quality/capa', { title: 'Again', ncrIds: [n1.data?.id] });
  check(dup.status === 400 && told(dup).i18n?.key === '{{1}} already has a CAPA', 'An NCR has one CAPA', `${dup.status} ${dup.error}`);
  const cid = capa.data?.id;
  const tooSoon = await qc.s.post(`/quality/capa/${cid}/actions`, { title: 'Torque wrench check at the start of each shift' });
  check(tooSoon.status === 400 && String(told(tooSoon).i18n?.key).startsWith('Find the root cause'), 'An action waits for the root cause', `${tooSoon.status} ${tooSoon.error}`);
  const rc = await qc.s.patch(`/quality/capa/${cid}`, { rootCause: 'The torque wrench at the busbar station was out of calibration and nobody checked it at the start of the shift' });
  check(rc.ok && rc.data.status === 'ROOT_CAUSE', 'With the root cause written, the CAPA moves on', `${rc.status} ${rc.error} ${rc.data?.status}`);
  const act = await qc.s.post(`/quality/capa/${cid}/actions`, { title: 'Torque wrench check at the start of each shift', ownerId: sup.id ?? undefined, dueDate: day(14) });
  const supAction = act.ok ? act.data.correctiveActions.find((a) => a.title.startsWith('Torque wrench')) : null;
  check(act.ok && act.data.status === 'ACTION' && supAction, 'An action with an owner and a due date: the actions are in work', `${act.status} ${act.error}`);
  const qcClose = await qc.s.post(`/quality/capa/${cid}/close`, { effectiveness: 'x', pin: QC_PIN });
  check(qcClose.status === 403, 'The inspector cannot close a CAPA', `${qcClose.status}`);
  const notYet = await qm.s.post(`/quality/capa/${cid}/close`, { pin: QM_PIN });
  check(notYet.status === 409 && notYet.problems.length >= 3 && told(notYet).i18nProblems?.length === notYet.problems.length, 'Closing too early answers with every reason: nothing done, an action open, no check of effectiveness', notYet.problems.join('; '));
  const plannerDone = supAction ? await planner.post(`/quality/actions/${supAction.id}/done`, {}) : { status: 0 };
  check(plannerDone.status === 403, 'Somebody who neither owns the action nor works in quality cannot report it done', `${plannerDone.status}`);
  const supDone = supAction ? await sup.s.post(`/quality/actions/${supAction.id}/done`, {}) : { ok: false };
  check(supDone.ok && supDone.data.status === 'VERIFICATION', 'Its owner reports it done: the CAPA waits for the check that it worked', `${supDone.status} ${supDone.error} ${supDone.data?.status}`);
  const done = await qm.s.post(`/quality/capa/${cid}/close`, { pin: QM_PIN, effectiveness: 'Two units built since with every joint in tolerance' });
  check(done.ok && done.data.status === 'CLOSED' && done.data.correctiveActions.every((a) => a.status === 'VERIFIED') && done.data.signatures.length === 1, 'The quality manager closes it with the signature: the actions are verified', `${done.status} ${done.error}`);
  const steps = ['CAPA_OPEN', 'CAPA_UPDATE', 'CAPA_ACTION_ADD', 'CAPA_ACTION_DONE', 'CAPA_CLOSE'];
  check(done.ok && steps.every((a) => done.data.history.some((h) => h.action === a && h.by?.name)) && !JSON.stringify(done.data.history).includes(`"${QM_PIN}"`), 'Its history names every step and who took it, and no PIN', done.ok ? [...new Set(done.data.history.map((h) => h.action))].join(', ') : '');

  section('Holds from the centre');
  const pq = await planner.post('/quality/holds', { type: 'QUALITY', target: 'PANEL', panelId: p1.id, reason: 'Readiness check' });
  check(pq.status === 403 && told(pq).i18n?.key === 'You may not place a {{1}} hold' && told(pq).i18n?.vars?.['1']?.key === 'quality', 'A planner may not place a quality hold, and is told so in words the screen translates', `${pq.status} ${pq.error}`);
  const hc = await planner.post('/quality/holds', { type: 'CUSTOMER', target: 'PANEL', panelId: p1.id, reason: 'The customer asked to wait for the site survey' });
  const hcAgain = await planner.post('/quality/holds', { type: 'CUSTOMER', target: 'PANEL', panelId: p1.id, reason: 'Twice' });
  check(hc.ok && hcAgain.status === 409, 'A planner stops the unit for the customer, once', `${hc.status} ${hc.error} / ${hcAgain.status} ${hcAgain.error}`);
  const freed = hc.ok ? await qm.s.post(`/quality/holds/${hc.data.id}/release`, { pin: QM_PIN, note: 'Site survey done' }) : { ok: false };
  const c3 = await qm.s.get('/quality/centre');
  const old = await qm.s.get('/quality/centre?scope=closed');
  check(freed.ok && c3.data?.counts.activeHolds === 0 && c3.data.counts.openNcrs === 0 && old.ok && old.data.ncrs.length === 2 && old.data.capas.some((x) => x.id === cid) && old.data.holds.length >= 3,
    'Released: nothing is open, and the closed lists keep both NCRs, the CAPA and the released holds', `${freed.status} ${freed.error} ${JSON.stringify(c3.data?.counts)}`);
}

// ───────────────────────────────────────────────────────────── quality on the demo plant
/**
 * The quality control centre on a running plant: who may open it and act in
 * it, the search stays in the plant, and an NCR raised and cancelled puts the
 * unit back as it was (the NCR stays in the records as cancelled).
 */
async function qualityOnDemo({ op, qc, who }) {
  section('The quality control centre follows the role');
  const { s: qm } = await who('quality.manager');
  const { s: viewer } = await who('viewer');
  const oc = await op.get('/quality/centre');
  check(oc.ok && oc.data.can.raise === false && oc.data.can.approve === false && oc.data.can.verify === false && oc.data.can.hold.length === 0, 'An operator may read it but raises no NCR, places no hold and verifies nothing', oc.ok ? JSON.stringify(oc.data.can) : `${oc.status} ${oc.error}`);
  const vc = await viewer.get('/quality/centre');
  check(vc.ok && vc.data.can.raise === false && vc.data.can.approve === false && vc.data.can.hold.length === 0 && vc.data.queue.every((x) => !x.mine), 'A viewer reads it, may do nothing in it, and nothing waits for them', vc.ok ? JSON.stringify(vc.data.can) : `${vc.status} ${vc.error}`);
  const c = await qm.get('/quality/centre');
  const firstOthers = c.ok ? c.data.queue.findIndex((x) => !x.mine) : -1;
  check(c.ok && c.data.counts && (firstOthers === -1 || c.data.queue.slice(firstOthers).every((x) => !x.mine)) && c.data.defects.total >= 0, 'For the quality manager what waits for them comes first', c.ok ? `${c.data.queue.length} waiting, ${c.data.counts.mine} for the quality manager; ${c.data.defects.total} NCRs in ${c.data.defects.days} days` : `${c.status} ${c.error}`);
  const capaQc = await qc.get('/quality/capa/00000000-0000-0000-0000-000000000000');
  check(capaQc.status === 404 && told(capaQc).i18n?.key === 'CAPA not found', 'A CAPA that is not in the plant is not found');

  section('An NCR on a running plant, raised and cancelled');
  const pick = await qc.get('/data/panel-units?pageSize=50&status__in=IN_ASSEMBLY,KITTED,RELEASED');
  const free = [];
  for (const p of pick.data?.rows ?? []) {
    if (free.length) break;
    const h = await qc.get(`/data/holds?pageSize=1&status=ACTIVE&panelId=${p.id}`);
    if (h.ok && h.data.total === 0) free.push(p);
  }
  const unit = free[0];
  if (!unit) { check(false, 'A unit in work without a hold was found on the demo plant'); return; }
  const search = await qc.get(`/quality/targets?q=${encodeURIComponent(unit.serialNo)}`);
  check(search.ok && search.data.panels.some((p) => p.id === unit.id), 'The search finds a unit by its serial number', unit.serialNo);
  const n = await qc.post('/quality/ncr', { title: 'Readiness check: raised to be cancelled', severity: 'MINOR', panelId: unit.id });
  const held = await qc.get(`/production/traveler/${unit.serialNo}`);
  const gone = n.ok ? await qm.post(`/quality/ncr/${n.data.id}/cancel`, { reason: 'Readiness check done' }) : { ok: false, status: n.status, error: n.error };
  const back = await qc.get(`/production/traveler/${unit.serialNo}`);
  check(n.ok && held.data?.panel?.status === 'ON_HOLD' && gone.ok && back.data?.panel?.status === unit.status, 'The unit stops while the NCR stands, and is as it was found once it is cancelled', `${unit.serialNo}: ${unit.status} → ${held.data?.panel?.status} → ${back.data?.panel?.status}`);
}

// ───────────────────────────────────────────────────────────── run
(async () => {
  const status = await anon.get('/setup/status');
  if (!status.ok) { console.error(`The API at ${BASE} did not answer /setup/status (${status.status}). Is it running?`); process.exit(2); }
  const phase = phaseArg ?? (status.data.needsSetup ? 'fresh' : status.data.demo ? 'demo' : null);
  if (phase !== 'fresh' && phase !== 'demo') { console.error('This database is neither empty nor the demo plant. Use --phase fresh on an empty database or --phase demo on the seeded one.'); process.exit(2); }
  console.log(c.b(`SWG360 readiness checks · ${phase === 'fresh' ? 'a new plant on an empty database' : 'the demo plant'} · ${BASE}`));
  try { await (phase === 'fresh' ? fresh() : demo()); }
  catch (e) { failed++; failures.push(String(e?.message ?? e)); console.log(`\n${c.r('Stopped: ' + (e?.stack ?? e))}`); }
  console.log(`\n${c.b('Result')}: ${c.g(passed + ' passed')}${failed ? ', ' + c.r(failed + ' failed') : ''}`);
  if (failed) { for (const f of failures) console.log(`  ${c.r('✗')} ${f}`); process.exit(1); }
})();
