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
 *                   records and the rules that keep them consistent.
 *   --phase demo    the seeded demo plant. Checks the permission fixes on
 *                   live data (who may read users, place holds, act on
 *                   alerts) and that nothing secret leaves the server.
 *
 * Without --phase the script asks the API which one applies.
 *
 * Usage: node scripts/readiness.mjs [--phase fresh|demo] [baseUrl]
 *        (default http://localhost:3001/api/v1)
 * The fresh phase creates one plant and can run once per empty database.
 * The demo phase puts back everything it changes.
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
  const audit = await admin.get('/data/audit-logs?pageSize=200&sort=createdAt:desc');
  const auditText = JSON.stringify(audit.data?.rows ?? []);
  check(audit.ok && audit.data.rows.length > 0 && !auditText.includes('2468') && !auditText.includes('Plan!2026x') && !auditText.includes(ADMIN.password) && !auditText.includes('"4321"'), 'The audit trail records these actions without the PIN or the password', `${audit.data?.rows?.length} entries`);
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
  const audit = await admin.get('/data/audit-logs?pageSize=50&sort=createdAt:desc');
  check(audit.data.rows.some((a) => a.action === 'ROLE_PERMISSIONS_SET') && audit.data.rows.some((a) => a.action === 'ROLE_PERMISSIONS_RESET'), 'Both changes are in the audit trail');

  section('The signature PIN never reaches the audit trail');
  const myPin = await admin.patch('/users/me/pin', { currentPassword: DEMO_PASSWORD, pin: '864213' });
  check(myPin.ok, 'A person sets their own PIN with their password', `${myPin.status} ${myPin.error}`);
  check((await admin.patch('/users/me/pin', { currentPassword: 'Wrong!2026x', pin: '864213' })).status >= 400, 'Not without the password');
  const trail = JSON.stringify((await admin.get('/data/audit-logs?pageSize=100&sort=createdAt:desc')).data.rows);
  check(!trail.includes('864213') && !trail.includes(DEMO_PASSWORD), 'Neither the PIN nor the password is written to the audit trail');
  await admin.patch('/users/me/pin', { currentPassword: DEMO_PASSWORD, pin: process.env.SEED_PIN ?? '1234' });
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
