#!/usr/bin/env node
/**
 * SWG360 end-to-end story: drives the real API the way people on the shop
 * floor would, and checks every rule the product promises to enforce.
 *
 * It leaves the factory in a realistic live state for a demonstration:
 *   WO-26-0193  two MDB panels built, tested (one after an NCR and rework),
 *               FAT witnessed, data books released, shipped on SHP-26-0311
 *   WO-26-0205  released; one panel mid-build, one with an open andon call
 *   WO-26-0194  blocked at the release gate by a material shortage
 *   WO-26-0201  blocked at the release gate by a drawing not yet approved
 *   lot L-2291  put on hold with trace: shipped panels listed, WIP held
 *
 * Usage: node scripts/story.mjs [baseUrl]   (default http://localhost:3001/api/v1)
 * Needs a freshly seeded database (pnpm db:seed).
 */

const BASE = process.argv[2] ?? process.env.SWG_API ?? 'http://localhost:3001/api/v1';
const PASSWORD = process.env.SEED_PASSWORD ?? 'Swg360!demo';
const PIN = process.env.SEED_PIN ?? '1234';
const FACTORY = 'DMM';

// ───────────────────────────────────────────────────────────── plumbing
let passed = 0;
let failed = 0;
const failures = [];
const c = { g: (s) => `\x1b[32m${s}\x1b[0m`, r: (s) => `\x1b[31m${s}\x1b[0m`, d: (s) => `\x1b[2m${s}\x1b[0m`, b: (s) => `\x1b[1m${s}\x1b[0m` };

function check(cond, what, detail = '') {
  if (cond) { passed++; console.log(`  ${c.g('✓')} ${what}${detail ? c.d('  ' + detail) : ''}`); }
  else { failed++; failures.push(what); console.log(`  ${c.r('✗')} ${what}${detail ? '  ' + c.r(detail) : ''}`); }
  return cond;
}
const section = (t) => console.log(`\n${c.b('▌ ' + t)}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(token, method, path, body) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await fetch(BASE + path, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 429) { process.stdout.write(c.d('  (login rate limit, waiting)\n')); await sleep(12_000); continue; }
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = { raw: text }; }
    const data = json?.data ?? json;
    const err = res.ok ? null : (json?.error?.message ?? json?.message ?? json?.error ?? text);
    const problems = json?.error?.problems ?? json?.problems ?? json?.error?.details?.problems ?? data?.problems;
    return { status: res.status, ok: res.ok, data, error: typeof err === 'object' ? JSON.stringify(err) : err, problems, raw: json };
  }
  throw new Error(`Rate limited on ${path}`);
}

const tokens = {};
async function login(who) {
  if (tokens[who]) return tokens[who];
  const r = await call(null, 'POST', '/auth/login', { email: `${who}@swg360.demo`, password: PASSWORD, factoryCode: FACTORY });
  if (!r.ok) throw new Error(`Login ${who} failed: ${r.status} ${r.error}`);
  tokens[who] = r.data.accessToken;
  return tokens[who];
}
const as = (who) => ({
  get: async (p) => call(await login(who), 'GET', p),
  post: async (p, b = {}) => call(await login(who), 'POST', p, b),
  patch: async (p, b = {}) => call(await login(who), 'PATCH', p, b),
  del: async (p) => call(await login(who), 'DELETE', p),
});
const must = (r, what) => { if (!r.ok) throw new Error(`${what}: ${r.status} ${r.error}${r.problems ? ' — ' + JSON.stringify(r.problems) : ''}`); return r.data; };
const qs = (o) => '?' + new URLSearchParams(o).toString();

// People
const planner = as('planner');
const pm = as('production.manager');
const supervisor = as('supervisor');
const op1 = as('operator1'); // Ahmed Hassan: devices, wiring
const op2 = as('operator2'); // Imran Qureshi: mechanical, busbar torque
const op3 = as('operator3'); // Rajesh Nair: mechanical, final assembly
const store = as('storekeeper');
const qc = as('qc.inspector');
const qm = as('quality.manager');
const tester = as('test.engineer');
const hse = as('hse.officer');
const logistics = as('logistics');
const viewer = as('viewer');
const admin = as('factory.admin');

// ───────────────────────────────────────────────────────────── lookups
const cache = {};
async function lookup(resource, where, label) {
  const key = resource + JSON.stringify(where);
  if (cache[key]) return cache[key];
  const r = must(await admin.get(`/data/${resource}${qs({ ...where, pageSize: 200 })}`), `lookup ${resource}`);
  if (!r.rows.length) throw new Error(`No ${label ?? resource} for ${JSON.stringify(where)}`);
  cache[key] = r.rows.length === 1 ? r.rows[0] : r.rows;
  return cache[key];
}
const one = async (resource, where) => { const r = await lookup(resource, where); return Array.isArray(r) ? r[0] : r; };
const many = async (resource, where) => { const r = await lookup(resource, where); return Array.isArray(r) ? r : [r]; };

let items, stations, tools;
async function loadMasters() {
  items = Object.fromEntries((await many('items', {})).map((i) => [i.itemNo, i]));
  stations = Object.fromEntries((await many('stations', {})).map((s) => [s.code, s]));
  tools = Object.fromEntries((await many('tools', {})).map((t) => [t.assetNo, t]));
}
async function freeUnits(itemNo, status = 'AVAILABLE') {
  const r = must(await admin.get(`/data/inventory-units${qs({ itemId: items[itemNo].id, status, pageSize: 100, sort: 'serialNo:asc' })}`), 'units');
  return r.rows;
}
async function traveler(panelId) { return must(await op1.get(`/production/traveler/${panelId}`), 'traveler'); }
const opOf = (t, opNo) => t.operations.find((o) => o.opNo === opNo);
const lineAt = (op, position) => op.bomLines.find((l) => l.position === position);

// ───────────────────────────────────────────────────────────── shop-floor helpers
async function checkpoint(who, opId, code, body) {
  const cp = await one('checkpoint-definitions', { code });
  return must(await who.post(`/production/operations/${opId}/checkpoint`, { checkpointId: cp.id, ...body }), `checkpoint ${code}`);
}
async function startOp(who, opId, stationCode) {
  return must(await who.post(`/production/operations/${opId}/start`, stationCode ? { stationId: stations[stationCode].id } : {}), `start op`);
}
async function completeOp(who, opId) { return must(await who.post(`/production/operations/${opId}/complete`), 'complete op'); }

/** Fit every must-scan line of an operation from free stock, lots by lot number. */
async function fitAll(who, op, skip = []) {
  for (const l of op.bomLines.filter((x) => x.mustScan && !x.done && !skip.includes(x.position))) {
    const units = await freeUnits(l.item.itemNo);
    const unit = l.item.isSerialized === false || !units[0]?.serialNo
      ? units.find((u) => Number(u.remainingQty) >= Number(l.quantity))
      : units[0];
    if (!unit) throw new Error(`No stock for ${l.item.itemNo}`);
    const code = unit.serialNo ? `SWG360:IU:${unit.serialNo}` : `SWG360:L:${unit.lotNo}`;
    const r = must(await who.post(`/production/operations/${op.id}/scan`, { code, designBomLineId: l.id }), `scan ${code}`);
    if (r.result !== 'ACCEPTED') throw new Error(`Scan ${code} at ${l.position ?? l.lineNo} rejected: ${r.message}`);
    delete cache[`inventory-units`];
  }
}

const passValue = (item) => {
  const lo = item.lowerLimit, hi = item.upperLimit;
  if (lo != null && hi != null) return +(lo + (hi - lo) * 0.4).toFixed(3);
  if (hi != null) return +(hi * 0.35).toFixed(3);
  if (lo != null) return +(lo * (lo < 5 ? 200 : 1.6)).toFixed(1);
  return undefined;
};
const instrumentTool = { HV_TESTER: 'HV-0001', IR_TESTER: 'IR-0002', MICRO_OHMMETER: 'MO-0003', MULTIMETER: 'MM-0010', PRIMARY_INJECTION: 'PI-0004' };

async function runTests(panel, overrides = {}) {
  const run = must(await tester.post('/test/runs', { panelId: panel.id, ambientC: 27.5, humidityPct: 48 }), 'start run');
  for (const r of run.testResults) {
    const it = r.testPlanItem;
    const forced = overrides[it.clause];
    const value = forced ?? passValue(it);
    const toolNo = instrumentTool[it.instrumentType];
    const body = value !== undefined ? { valueNum: value } : { pass: true };
    if (toolNo && tools[toolNo]) body.toolId = tools[toolNo].id;
    must(await tester.post(`/test/results/${r.id}`, body), `result ${it.clause}`);
  }
  return run;
}

// ───────────────────────────────────────────────────────────── the story
async function main() {
  console.log(c.b(`SWG360 end-to-end story against ${BASE}`));
  await loadMasters();

  // ── 1. Access control
  section('1. Sign-in, factory scope and permissions');
  const overview = await call(null, 'GET', '/auth/factories/overview');
  check(overview.ok && overview.data.factories?.some((f) => f.code === FACTORY), 'Factory map lists the Dammam plant', overview.ok ? `${overview.data.factories.length} factory, FPY ${overview.data.summary.avgFpy}%` : overview.error);
  const bad = await call(null, 'POST', '/auth/login', { email: 'planner@swg360.demo', password: 'wrong-password', factoryCode: FACTORY });
  check(bad.status === 401, 'Wrong password is refused', `HTTP ${bad.status}`);
  const me = must(await planner.get('/auth/me'), 'me');
  check(!!me && (me.role === 'PLANNER' || me.user?.role === 'PLANNER'), 'Planner signed in with factory scope');
  const vw = await viewer.post('/data/technical-queries', { tqNo: 'TQ-X', subject: 'x' });
  check(vw.status === 403, 'Viewer cannot write through the data API', `HTTP ${vw.status}`);
  const emp = must(await supervisor.get(`/data/employees${qs({ pageSize: 5 })}`), 'employees');
  check(emp.rows.every((e) => e.hourlyCost === undefined), 'Hourly cost is hidden from a supervisor (HR-restricted field)');
  const empPm = must(await as('plant.manager').get(`/data/employees${qs({ pageSize: 5 })}`), 'employees pm');
  check(empPm.rows.some((e) => e.hourlyCost !== undefined), 'Plant manager sees hourly cost (workforce:cost)');
  const users = must(await admin.get(`/data/users${qs({ pageSize: 3 })}`), 'users');
  check(users.rows.every((u) => u.passwordHash === undefined && u.pinHash === undefined), 'Password and PIN hashes never leave the API');

  // ── 2. Release gate
  section('2. Release gate');
  const orders = must(await planner.get('/production/orders'), 'orders');
  const byNo = Object.fromEntries((orders.rows ?? orders).map((o) => [o.orderNo, o]));
  const g194 = must(await planner.get(`/production/orders/${byNo['WO-26-0194'].id}/gate`), 'gate 194');
  const short = g194.checks.find((x) => !x.ok && x.blocking);
  check(!g194.canRelease && !!short, 'WO-26-0194 is blocked by the gate', short ? `${short.label}: ${short.detail}` : '');
  const r194 = must(await planner.post(`/production/orders/${byNo['WO-26-0194'].id}/release`), 'release 194');
  check(r194.released === false, 'Release of WO-26-0194 is refused and recorded as RELEASE_BLOCKED');
  const g201 = must(await planner.get(`/production/orders/${byNo['WO-26-0201'].id}/gate`), 'gate 201');
  const drw = g201.checks.find((x) => !x.ok && x.blocking);
  check(!g201.canRelease && !!drw, 'WO-26-0201 is blocked by drawings not approved for construction', drw ? `${drw.label}: ${drw.detail}` : '');
  const g193 = must(await planner.get(`/production/orders/${byNo['WO-26-0193'].id}/gate`), 'gate 193');
  check(g193.canRelease, 'WO-26-0193 passes every gate check', g193.checks.map((x) => `${x.key}:${x.ok ? 'ok' : 'no'}`).join(' '));
  const opRel = await op1.post(`/production/orders/${byNo['WO-26-0193'].id}/release`);
  check(opRel.status === 403, 'An operator cannot release an order', `HTTP ${opRel.status}`);
  const rel = must(await planner.post(`/production/orders/${byNo['WO-26-0193'].id}/release`), 'release 193');
  check(rel.released && rel.panelsCreated === 2, 'WO-26-0193 released: 2 panels with serials, QR codes and operations', `${rel.panelsCreated} panels`);
  const panels193 = await many('panel-units', { productionOrderId: byNo['WO-26-0193'].id });
  panels193.sort((a, b) => a.serialNo.localeCompare(b.serialNo));
  const [P1, P2] = panels193;
  check(/^\d{2}-\d{5}$/.test(P1.serialNo) && P1.qrCode === `SWG360:P:${P1.serialNo}`, 'Serial and QR follow the YY-NNNNN format', `${P1.serialNo}, ${P2.serialNo}`);
  const rel205 = must(await pm.post(`/production/orders/${byNo['WO-26-0205'].id}/release`), 'release 205');
  check(rel205.released, 'WO-26-0205 released by the production manager', `${rel205.panelsCreated} panels`);

  // ── 3. Build panel 1
  section(`3. Build ${P1.serialNo} (${P1.tag})`);
  let t = await traveler(P1.id);
  check(opOf(t, 10).status === 'READY' && opOf(t, 20).status === 'WAITING', 'Traveler opens with kit issue ready and the rest waiting');
  const early = await op2.post(`/production/operations/${opOf(t, 20).id}/start`, { stationId: stations['MEC-01'].id });
  check(early.status === 409, 'Mechanical assembly cannot start before the kit is issued', early.error);
  await startOp(store, opOf(t, 10).id, 'KIT-01');
  await completeOp(store, opOf(t, 10).id);
  check(true, 'Storekeeper issued the kit (op 10)');

  const unq = await op1.post(`/production/operations/${opOf(t, 20).id}/start`, { stationId: stations['MEC-01'].id });
  check(unq.status === 409 && /qualified/i.test(unq.error), 'Ahmed is refused at enclosure assembly: no MECH_ASSY skill (BR-05)', unq.error);
  await startOp(op2, opOf(t, 20).id, 'MEC-01');
  const noCp = await op2.post(`/production/operations/${opOf(t, 20).id}/complete`);
  check(noCp.status === 409, 'Op 20 cannot complete without its mandatory checkpoint', (noCp.problems ?? []).join('; ') || noCp.error);
  await checkpoint(op2, opOf(t, 20).id, 'CP-MECH-VIS', { result: 'PASS' });
  await completeOp(op2, opOf(t, 20).id);
  check(true, 'Imran assembled the enclosure (op 20)');

  // Busbar: scan copper lots, torque with a calibrated tool, re-torque a joint
  t = await traveler(P1.id);
  const o30 = opOf(t, 30);
  await startOp(op2, o30.id, 'BUS-01');
  must(await op2.post(`/production/operations/${o30.id}/scan`, { code: 'SWG360:L:L-2291', designBomLineId: o30.bomLines.find((l) => l.item.itemNo === 'CU-10010').id }), 'scan L-2291');
  must(await op2.post(`/production/operations/${o30.id}/scan`, { code: 'SWG360:L:L-2295', designBomLineId: o30.bomLines.find((l) => l.item.itemNo === 'CU-06010').id }), 'scan L-2295');
  check(true, 'Copper lots L-2291 and L-2295 scanned into the panel');
  const overdue = await op2.post(`/production/operations/${o30.id}/torque`, { jointRef: 'L1-J1', targetNm: 70, actualNm: 70, toolId: tools['TW-0099'].id });
  check(overdue.status === 409 && /calibration/i.test(overdue.error), 'Torque wrench TW-0099 is refused: calibration overdue (BR-08)', overdue.error);
  for (const j of ['L1-J1', 'L2-J1', 'N-J1', 'PE-J1']) must(await op2.post(`/production/operations/${o30.id}/torque`, { jointRef: j, targetNm: 70, actualNm: 69 + Math.random() * 3, toolId: tools['TW-0141'].id, source: 'MANUAL' }), 'torque');
  const low = must(await op2.post(`/production/operations/${o30.id}/torque`, { jointRef: 'L3-J1', targetNm: 70, actualNm: 58, toolId: tools['TT-0201'].id, source: 'SMART_TOOL' }), 'torque L3');
  check(low.result === 'FAIL', 'Joint L3-J1 at 58 Nm fails (window 63–77 Nm)', `window ${low.window?.join('–')}`);
  await checkpoint(op2, o30.id, 'CP-BUS-TQ', { valueNum: 70, toolId: tools['TT-0201'].id });
  const blocked30 = await op2.post(`/production/operations/${o30.id}/complete`);
  check(blocked30.status === 409 && (blocked30.problems ?? []).some((p) => p.includes('L3-J1')), 'Op 30 cannot complete while L3-J1 is out of tolerance', (blocked30.problems ?? []).join('; '));
  const re = must(await op2.post(`/production/operations/${o30.id}/torque`, { jointRef: 'L3-J1', targetNm: 70, actualNm: 71.2, toolId: tools['TT-0201'].id, source: 'SMART_TOOL' }), 're-torque');
  check(re.result === 'PASS' && re.attempt === 2, 'Re-torque of L3-J1 passes on attempt 2', `${re.actualNm} Nm`);
  await completeOp(op2, o30.id);

  // Devices: scan-to-verify
  t = await traveler(P1.id);
  const o40 = opOf(t, 40);
  await startOp(op1, o40.id, 'DEV-01');
  const q2 = lineAt(o40, '-Q2');
  const wrong = must(await op1.post(`/production/operations/${o40.id}/scan`, { code: 'SWG360:IU:NSX400-901201', designBomLineId: q2.id }), 'wrong scan');
  check(wrong.result === 'REJECTED' && wrong.reason === 'WRONG_RATING', 'MCCB 400 A scanned at -Q2 (250 A) is blocked: WRONG_RATING', wrong.message);
  const quar = must(await op1.post(`/production/operations/${o40.id}/scan`, { code: 'SWG360:IU:NSX250-880201', designBomLineId: q2.id }), 'quarantine scan');
  check(quar.result === 'REJECTED' && quar.reason === 'IQC_PENDING', 'Breaker from quarantine is blocked: incoming inspection pending', quar.message);
  const unknown = must(await op1.post(`/production/operations/${o40.id}/scan`, { code: 'SWG360:IU:FAKE-000', designBomLineId: q2.id }), 'unknown scan');
  check(unknown.result === 'REJECTED' && unknown.reason === 'UNKNOWN_SERIAL', 'An unknown serial is blocked');
  const ok = must(await op1.post(`/production/operations/${o40.id}/scan`, { code: 'SWG360:IU:NSX250-880101', designBomLineId: q2.id }), 'right scan');
  check(ok.result === 'ACCEPTED', 'MC-88213 250 A accepted at -Q2', ok.message);
  const notAll = await op1.post(`/production/operations/${o40.id}/complete`);
  check(notAll.status === 409 && (notAll.problems ?? []).some((p) => p.includes('not scanned in')), 'Op 40 cannot complete with devices not scanned in', `${(notAll.problems ?? []).length} problems`);
  await fitAll(op1, await opOf(await traveler(P1.id), 40));
  await checkpoint(op1, o40.id, 'CP-DEV-SCAN', { result: 'PASS' });
  await completeOp(op1, o40.id);
  check(true, 'Ahmed fitted all 11 devices with serials (op 40)');

  // Wiring + vision finding → NCR → rework
  t = await traveler(P1.id);
  const o50 = opOf(t, 50);
  await startOp(op1, o50.id, 'WIR-01');
  const wl = await many('wire-list-lines', { designBomId: t.panel.productionOrder.designBomId });
  for (const w of wl.slice(0, 12)) must(await op1.post(`/production/operations/${o50.id}/wiring`, { wireNo: w.wireNo, result: 'PASS', markerOk: true }), 'wiring');
  const vision = must(await qc.post('/safety/vision/ingest', {
    panelId: P1.id, operationId: o50.id, cameraCode: 'CAM-WIR-01', modelCode: 'VM-WIREMARK', verdict: 'FAIL',
    findings: [{ label: 'Missing wire marker -X1:7', confidence: 0.93, bbox: [412, 228, 36, 18], isDefect: true }, { label: 'Ferrule OK', confidence: 0.98, bbox: [380, 230, 30, 16] }],
  }), 'vision');
  check(vision.verdict === 'FAIL' && vision.visionFindings.length === 2, 'AI vision flags a missing wire marker at -X1:7', `model VM-WIREMARK, 93%`);
  const finding = vision.visionFindings.find((f) => f.isDefect);
  const rev = must(await qc.post(`/safety/vision/findings/${finding.id}/review`, { confirmed: true, note: 'Marker missing on -X1:7, confirmed at the panel' }), 'review');
  check(!!rev.ncrId, 'QC confirms the finding and an NCR is raised automatically');
  const ncrV = must(await qm.get(`/quality/ncr/${rev.ncrId}`), 'ncr');
  must(await qm.post(`/quality/ncr/${rev.ncrId}/disposition`, { disposition: 'REWORK', instruction: 'Fit marker -X1:7 per wire list', pin: PIN }), 'disposition');
  const ncrV2 = must(await qm.get(`/quality/ncr/${rev.ncrId}`), 'ncr2');
  const rw = ncrV2.reworkOrders?.[0];
  check(!!rw, `${ncrV.ncrNo ?? 'NCR'} dispositioned REWORK with a signed decision`, rw?.reworkNo);
  must(await supervisor.post(`/quality/rework/${rw.id}/complete`, { note: 'Marker fitted' }), 'rework');
  const qcClose = await qc.post(`/quality/ncr/${rev.ncrId}/close`, { pin: PIN });
  check(qcClose.status === 403, 'A QC inspector cannot close an NCR (quality manager only)', `HTTP ${qcClose.status}`);
  const badPin = await qm.post(`/quality/ncr/${rev.ncrId}/close`, { pin: '0000' });
  check(badPin.status === 401 || badPin.status === 403 || badPin.status === 400, 'Closing an NCR with a wrong signature PIN is refused', `HTTP ${badPin.status}`);
  must(await qm.post(`/quality/ncr/${rev.ncrId}/close`, { pin: PIN, note: 'Verified at panel' }), 'close ncr');
  check(true, 'Rework done and NCR closed with an e-signature');
  must(await op1.post(`/production/operations/${o50.id}/wiring`, { wireNo: wl[0]?.wireNo ?? 'W-001', result: 'PASS', markerOk: true, note: 're-check after marker rework' }), 'wiring');
  await checkpoint(op1, o50.id, 'CP-WIRE-PTP', { result: 'PASS' });
  await completeOp(op1, o50.id);

  // In-process QC hold point
  t = await traveler(P1.id);
  const o60 = opOf(t, 60);
  await startOp(supervisor, o60.id, 'QC-01');
  const clear = await checkpoint(supervisor, o60.id, 'CP-CLEAR', { valueNum: 14.5, toolId: tools['MM-0010'].id });
  const earth = await checkpoint(supervisor, o60.id, 'CP-EARTH', { valueNum: 0.032, toolId: tools['MO-0003'].id });
  await checkpoint(supervisor, o60.id, 'CP-LABEL', { result: 'PASS' });
  check(clear.result === 'PASS' && earth.result === 'PASS', 'Clearance 14.5 mm and earth continuity 0.032 Ω judged against limits');
  const hp = await supervisor.post(`/production/operations/${o60.id}/complete`);
  check(hp.status === 409 && (hp.problems ?? []).some((p) => /hold point/i.test(p)), 'Hold point stops the panel until QC verifies', (hp.problems ?? []).join('; '));
  const self = await supervisor.post(`/production/operations/${o60.id}/verify`, { pin: PIN });
  check(self.status === 409, 'The person who did the work cannot verify it (four-eyes)', self.error);
  must(await qc.post(`/production/checkpoint-results/${clear.id}/verify`, { pin: PIN }), 'verify clear');
  must(await qc.post(`/production/checkpoint-results/${earth.id}/verify`, { pin: PIN }), 'verify earth');
  must(await qc.post(`/production/operations/${o60.id}/verify`, { pin: PIN, note: 'IPQC released' }), 'verify op');
  await completeOp(supervisor, o60.id);
  check(true, 'QC inspector Majed released the hold point with e-signatures');

  t = await traveler(P1.id);
  await startOp(op3, opOf(t, 70).id, 'FIN-01');
  await checkpoint(op3, opOf(t, 70).id, 'CP-COVERS', { result: 'PASS' });
  await completeOp(op3, opOf(t, 70).id);
  check(true, 'Rajesh fitted covers and doors (op 70)');

  // ── 4. Build panel 2 quickly (same rules, no detours)
  section(`4. Build ${P2.serialNo} (${P2.tag})`);
  t = await traveler(P2.id);
  await startOp(store, opOf(t, 10).id, 'KIT-01'); await completeOp(store, opOf(t, 10).id);
  await startOp(op3, opOf(t, 20).id, 'MEC-02'); await checkpoint(op3, opOf(t, 20).id, 'CP-MECH-VIS', { result: 'PASS' }); await completeOp(op3, opOf(t, 20).id);
  t = await traveler(P2.id);
  const p2o30 = opOf(t, 30);
  await startOp(op2, p2o30.id, 'BUS-02');
  must(await op2.post(`/production/operations/${p2o30.id}/scan`, { code: 'SWG360:L:L-2291', designBomLineId: p2o30.bomLines.find((l) => l.item.itemNo === 'CU-10010').id }), 'scan');
  must(await op2.post(`/production/operations/${p2o30.id}/scan`, { code: 'SWG360:L:L-2295', designBomLineId: p2o30.bomLines.find((l) => l.item.itemNo === 'CU-06010').id }), 'scan');
  for (const j of ['L1-J1', 'L2-J1', 'L3-J1', 'N-J1', 'PE-J1']) must(await op2.post(`/production/operations/${p2o30.id}/torque`, { jointRef: j, targetNm: 70, actualNm: 68.5 + Math.random() * 3, toolId: tools['TT-0201'].id, source: 'SMART_TOOL' }), 'torque');
  await checkpoint(op2, p2o30.id, 'CP-BUS-TQ', { valueNum: 70, toolId: tools['TT-0201'].id });
  await completeOp(op2, p2o30.id);
  t = await traveler(P2.id);
  const p2o40 = opOf(t, 40);
  await startOp(op1, p2o40.id, 'DEV-02');
  const dup = must(await op1.post(`/production/operations/${p2o40.id}/scan`, { code: 'SWG360:IU:NSX250-880101', designBomLineId: lineAt(p2o40, '-Q2').id }), 'dup');
  check(dup.result === 'REJECTED' && dup.reason === 'ALREADY_INSTALLED', `Breaker already fitted in ${P1.serialNo} is blocked`, dup.message);
  await fitAll(op1, p2o40);
  await checkpoint(op1, p2o40.id, 'CP-DEV-SCAN', { result: 'PASS' }); await completeOp(op1, p2o40.id);
  t = await traveler(P2.id);
  await startOp(op1, opOf(t, 50).id, 'WIR-02');
  for (const w of wl.slice(0, 12)) must(await op1.post(`/production/operations/${opOf(t, 50).id}/wiring`, { wireNo: w.wireNo, result: 'PASS', markerOk: true }), 'wiring');
  await checkpoint(op1, opOf(t, 50).id, 'CP-WIRE-PTP', { result: 'PASS' }); await completeOp(op1, opOf(t, 50).id);
  t = await traveler(P2.id);
  const p2o60 = opOf(t, 60);
  await startOp(supervisor, p2o60.id, 'QC-01');
  const c2 = await checkpoint(supervisor, p2o60.id, 'CP-CLEAR', { valueNum: 13.8, toolId: tools['MM-0010'].id });
  const e2 = await checkpoint(supervisor, p2o60.id, 'CP-EARTH', { valueNum: 0.041, toolId: tools['MO-0003'].id });
  await checkpoint(supervisor, p2o60.id, 'CP-LABEL', { result: 'PASS' });
  must(await qc.post(`/production/checkpoint-results/${c2.id}/verify`, { pin: PIN }), 'v');
  must(await qc.post(`/production/checkpoint-results/${e2.id}/verify`, { pin: PIN }), 'v');
  must(await qc.post(`/production/operations/${p2o60.id}/verify`, { pin: PIN }), 'v');
  await completeOp(supervisor, p2o60.id);
  t = await traveler(P2.id);
  await startOp(op3, opOf(t, 70).id, 'FIN-01'); await checkpoint(op3, opOf(t, 70).id, 'CP-COVERS', { result: 'PASS' }); await completeOp(op3, opOf(t, 70).id);
  const p2now = (await traveler(P2.id)).panel;
  check(p2now.status === 'IN_ASSEMBLY' && p2now.currentOperationNo === 80, `${P2.serialNo} assembled and waiting for routine test`, `status ${p2now.status}, next op ${p2now.currentOperationNo}`);

  // ── 5. HV permit, LOTO and test-bay safety
  section('5. Permit to work, LOTO and test-bay safety');
  const noPermit = await tester.post('/test/runs', { panelId: P1.id });
  check(noPermit.status === 409 && /permit/i.test(noPermit.error), 'Routine test refused: no active HV test permit', noPermit.error);
  const hvt = await one('areas', { code: 'HVT' });
  const permit = must(await supervisor.post('/safety/permits', { type: 'HV_TEST', areaId: hvt.id, description: `Routine HV tests WO-26-0193 (${P1.serialNo}, ${P2.serialNo})`, hazards: 'Test voltage 2.5 kV AC', controls: 'Interlocked cage, barriers, signage, two-person rule' }), 'permit');
  check(permit.status === 'REQUESTED', `${permit.permitNo} requested by the production supervisor`);
  const intr = must(await hse.post('/safety/alerts/ingest', { cameraCode: 'CAM-HVT-01', type: 'ZONE_INTRUSION', confidence: 0.91, note: 'Person inside HV cage, no active permit' }), 'alert');
  check(intr.severity === 'CRITICAL' && intr.status === 'OPEN', `Camera: person in HV cage without an active permit → CRITICAL ${intr.alertNo}`);
  must(await hse.post(`/safety/alerts/${intr.id}/action`, { action: 'acknowledge', note: 'Area cleared by HSE' }), 'ack');
  must(await hse.post(`/safety/alerts/${intr.id}/action`, { action: 'close', note: 'Cleaner left the cage; briefing given' }), 'close');
  const bayc = await hse.post('/safety/alerts/ingest', { cameraCode: 'CAM-BAYC-01', type: 'PPE_MISSING', confidence: 0.8 });
  check(bayc.status === 409, 'Camera CAM-BAYC-01 events are discarded: privacy gate not passed (PDPL)', bayc.error);
  const outOfTurn = await hse.post(`/safety/permits/${permit.id}/decide`, { decision: 'APPROVED', pin: PIN });
  check(outOfTurn.status === 403 || outOfTurn.status === 409, 'HSE cannot approve before the test engineer step', outOfTurn.error);
  must(await tester.post(`/safety/permits/${permit.id}/decide`, { decision: 'APPROVED', comment: 'Test set-up checked', pin: PIN }), 'approve 1');
  must(await hse.post(`/safety/permits/${permit.id}/decide`, { decision: 'APPROVED', comment: 'Barriers and signage in place', pin: PIN }), 'approve 2');
  must(await tester.post(`/safety/permits/${permit.id}/isolation`, { action: 'apply', points: [{ pointRef: 'HVT-DB-01/Q3', description: 'Test bay supply', lockNo: 'LK-114', tagNo: 'TG-5531' }, { pointRef: 'HVT-CAGE-GATE', description: 'Cage interlock', lockNo: 'LK-115' }] }), 'loto');
  const early2 = await hse.post(`/safety/permits/${permit.id}/activate`, { hours: 8 });
  check(early2.status === 409 && /LOTO|isolation/i.test(early2.error), 'Permit cannot go active before LOTO is verified', early2.error);
  const selfVerify = await tester.post(`/safety/permits/${permit.id}/isolation`, { action: 'verify' });
  check(selfVerify.status === 409, 'The person who applied the locks cannot verify them', selfVerify.error);
  must(await hse.post(`/safety/permits/${permit.id}/isolation`, { action: 'verify' }), 'verify loto');
  const act = must(await hse.post(`/safety/permits/${permit.id}/activate`, { hours: 8 }), 'activate');
  check(act.status === 'ACTIVE', `${permit.permitNo} active for 8 hours`);
  const auth = must(await hse.post('/safety/alerts/ingest', { cameraCode: 'CAM-HVT-01', type: 'ZONE_INTRUSION', confidence: 0.88, note: 'Tester entered cage' }), 'alert 2');
  check(auth.severity === 'INFO' && auth.status === 'CLOSED', 'Same camera event under an active permit is logged as INFO only');
  const ppe = must(await hse.post('/safety/alerts/ingest', { cameraCode: 'CAM-HVT-02', type: 'PPE_MISSING', confidence: 0.86, note: 'No insulating gloves detected' }), 'ppe');
  check(ppe.severity === 'HIGH', `PPE alert ${ppe.alertNo} raised (left open for the HSE board)`);

  // ── 6. Routine tests
  section('6. Routine tests IEC 61439-1 clause 11');
  const run1 = await runTests(P1);
  const done1 = must(await tester.post(`/test/runs/${run1.id}/complete`, { pin: PIN }), 'complete run1');
  check(done1.status === 'PASSED' && !!done1.certificateNo, `${P1.serialNo} passed first time`, `${run1.runNo}, certificate ${done1.certificateNo}`);
  const run2 = await runTests(P2, { '11.4': 0.18 });
  const r2 = must(await tester.get(`/test/runs/${run2.id}`), 'run2');
  const f114 = r2.testResults.find((x) => x.testPlanItem.clause === '11.4');
  check(f114?.result === 'FAIL', `${P2.serialNo} protective circuit 11.4 = 0.18 Ω fails (≤ 0.1 Ω)`);
  const p2held = (await traveler(P2.id)).panel;
  check(p2held.status === 'ON_HOLD' && p2held.ncrs.length > 0, 'Failure opened an NCR and put the panel on hold automatically', p2held.ncrs.map((n) => n.ncrNo).join(', '));
  const done2 = must(await tester.post(`/test/runs/${run2.id}/complete`, { pin: PIN }), 'complete run2');
  check(done2.status === 'FAILED' && !done2.certificateNo, `${run2.runNo} closed as FAILED, no certificate`);
  const retryHeld = await tester.post('/test/runs', { panelId: P2.id });
  check(retryHeld.status === 409, 'Retest refused while the panel is on hold', retryHeld.error);
  const ncrT = p2held.ncrs[0];
  must(await qm.post(`/quality/ncr/${ncrT.id}/disposition`, { disposition: 'REWORK', instruction: 'Clean and re-torque PE bar joint, re-measure 11.4', pin: PIN, capa: true }), 'disposition');
  const ncrT2 = must(await qm.get(`/quality/ncr/${ncrT.id}`), 'ncr');
  must(await supervisor.post(`/quality/rework/${ncrT2.reworkOrders[0].id}/complete`, { note: 'PE joint cleaned and re-torqued to 70 Nm' }), 'rework');
  must(await qm.post(`/quality/ncr/${ncrT.id}/close`, { pin: PIN, note: 'Re-measured 0.04 Ω' }), 'close');
  check((await traveler(P2.id)).panel.status !== 'ON_HOLD', `${ncrT.ncrNo}: rework, CAPA and signed close release the hold`);
  const run3 = await runTests(P2, { '11.4': 0.04 });
  const done3 = must(await tester.post(`/test/runs/${run3.id}/complete`, { pin: PIN }), 'complete run3');
  check(done3.status === 'PASSED' && run3.attempt === 2, `${P2.serialNo} passed on retest (attempt 2)`, done3.certificateNo);

  // ── 7. FAT
  section('7. Factory acceptance test');
  const fat = await one('fat-events', { fatNo: 'FAT-0021' });
  must(await tester.post(`/test/fat/${fat.id}/result`, { panelId: P1.id, result: 'PASS' }), 'fat1');
  must(await tester.post(`/test/fat/${fat.id}/result`, { panelId: P2.id, result: 'PASS' }), 'fat2');
  const punch = must(await tester.post(`/test/fat/${fat.id}/punch`, { panelId: P2.id, description: 'Door label -Q4 text size smaller than drawing', category: 'B' }), 'punch');
  must(await tester.post(`/test/punch/${punch.id}/close`), 'close punch');
  const fatDone = must(await tester.post(`/test/fat/${fat.id}/close`, { witness: 'Client representative (sample)', minutes: 'Both panels witnessed; one category B punch closed on the day', pin: PIN }), 'close fat');
  check(fatDone.status === 'PASSED', 'FAT-0021 witnessed and passed; FAT operations closed', fatDone.status);
  for (const P of [P1, P2]) check((await traveler(P.id)).panel.status === 'FAT_PASSED', `${P.serialNo} is FAT_PASSED`);

  // ── 8. Data book, release and passport
  section('8. Data book, release for dispatch and digital passport');
  const db1 = must(await qm.post(`/databook/${P1.id}/compile`), 'compile');
  const secs = db1.dossier.dossierSections.map((s) => `${s.code}:${s.status}`);
  check(db1.dossier.completeness === 100, `Data book for ${P1.serialNo} compiles 100% complete`, secs.join(' '));
  const qcRel = await qc.post(`/databook/${P1.id}/release`, { pin: PIN });
  check(qcRel.status === 403, 'Only the quality manager can release for dispatch', `HTTP ${qcRel.status}`);
  const relP1 = must(await qm.post(`/databook/${P1.id}/release`, { pin: PIN }), 'release');
  check(relP1.panelStatus === 'RELEASED_FOR_DISPATCH', `${P1.serialNo} released for dispatch`);
  const relP2 = await qm.post(`/databook/${P2.id}/release`, { pin: PIN });
  check(relP2.ok, `${P2.serialNo} released for dispatch`, relP2.error ?? '');
  const view = must(await qm.get(`/databook/${P1.id}`), 'view');
  const pub = await call(null, 'GET', `/passport/${view.passport.publicToken}`);
  check(pub.ok && pub.data.data?.serialNo === P1.serialNo && !JSON.stringify(pub.data).includes('Hash'), 'Public passport opens without login from the nameplate QR', `${pub.data?.data?.devices?.length ?? 0} devices with serials, certificate ${pub.data?.data?.testCertificate}`);
  check(view.signatures.length >= 5, 'Data book carries the e-signature trail', `${view.signatures.length} signatures: ${[...new Set(view.signatures.map((x) => x.meaning))].join(', ')}`);

  // ── 9. Pack and dispatch
  section('9. Packing and dispatch');
  for (const P of [P1, P2]) {
    const tr = await traveler(P.id);
    await startOp(logistics, opOf(tr, 100).id, 'PCK-01');
    await completeOp(logistics, opOf(tr, 100).id);
  }
  const shp = await one('shipments', { shipmentNo: 'SHP-26-0311' });
  const other = await many('panel-units', { status: 'SHIPPED' });
  const foreign = must(await logistics.post(`/dispatch/shipments/${shp.id}/scan`, { code: `SWG360:P:${other[0].serialNo}` }), 'foreign');
  check(foreign.result === 'REJECTED', 'Loading scan refuses a panel from another project or already shipped', foreign.message);
  for (const P of [P1, P2]) {
    const s = must(await logistics.post(`/dispatch/shipments/${shp.id}/scan`, { code: `SWG360:P:${P.serialNo}` }), 'load');
    check(s.result === 'ACCEPTED', `${P.serialNo} loaded`, s.message);
  }
  const again = must(await logistics.post(`/dispatch/shipments/${shp.id}/scan`, { code: `SWG360:P:${P1.serialNo}` }), 'again');
  check(again.result === 'REJECTED', 'The same panel cannot be loaded twice', again.message);
  const disp = must(await logistics.post(`/dispatch/shipments/${shp.id}/dispatch`, { vehicleNo: 'DMM 4821', carrier: 'Own fleet' }), 'dispatch');
  check(disp.panels === 2, 'SHP-26-0311 dispatched to site');
  for (const P of [P1, P2]) check((await traveler(P.id)).panel.status === 'SHIPPED', `${P.serialNo} is SHIPPED`);

  // ── 10. Live work on WO-26-0205 and the lot hold
  section('10. Work in progress on WO-26-0205, andon and lot hold-trace');
  const panels205 = (await many('panel-units', { productionOrderId: byNo['WO-26-0205'].id })).sort((a, b) => a.serialNo.localeCompare(b.serialNo));
  const [S1, S2] = panels205;
  check(S1.serialNo > P2.serialNo, 'Serials continue across orders', `${S1.serialNo}, ${S2.serialNo}`);
  let ts = await traveler(S1.id);
  await startOp(store, opOf(ts, 10).id, 'KIT-02'); await completeOp(store, opOf(ts, 10).id);
  await startOp(op3, opOf(ts, 20).id, 'MEC-03'); await checkpoint(op3, opOf(ts, 20).id, 'CP-MECH-VIS', { result: 'PASS' }); await completeOp(op3, opOf(ts, 20).id);
  ts = await traveler(S1.id);
  const s30 = opOf(ts, 30);
  await startOp(op2, s30.id, 'BUS-01');
  const cuLines = s30.bomLines.filter((l) => l.mustScan);
  for (const l of cuLines) {
    const lot = l.item.itemNo === 'CU-10010' ? 'L-2291' : (await freeUnits(l.item.itemNo))[0]?.lotNo;
    must(await op2.post(`/production/operations/${s30.id}/scan`, { code: `SWG360:L:${lot}`, designBomLineId: l.id }), `scan ${lot}`);
  }
  for (const j of ['L1-J1', 'L2-J1', 'L3-J1', 'N-J1']) must(await op2.post(`/production/operations/${s30.id}/torque`, { jointRef: j, targetNm: 50, actualNm: 49 + Math.random() * 2, toolId: tools['TW-0141'].id }), 'torque');
  check(true, `${S1.serialNo}: busbars in progress at BUS-01`, cuLines.map((l) => l.item.itemNo).join(', '));
  ts = await traveler(S2.id);
  await startOp(store, opOf(ts, 10).id, 'KIT-02'); await completeOp(store, opOf(ts, 10).id);
  await startOp(op3, opOf(ts, 20).id, 'MEC-02');
  const rc = await one('reason-codes', { code: 'A-CRANE' });
  const andon = must(await op3.post('/production/andon', { stationId: stations['MEC-02'].id, reasonCodeId: rc.id, panelId: S2.id, operationId: opOf(ts, 20).id, note: 'Need 10 t crane to set enclosure on plinth' }), 'andon');
  must(await supervisor.post(`/production/andon/${andon.id}/acknowledge`), 'ack');
  check(true, `Andon for crane raised at MEC-02 and acknowledged (left open)`);
  const wcr = await one('reason-codes', { code: 'W-CRANE' });
  must(await op3.post(`/production/operations/${opOf(ts, 20).id}/pause`, { reasonCodeId: wcr.id, note: 'Waiting for crane' }), 'pause');

  // A supplier warns about a copper lot that is already in shipped and in-work panels.
  const s1Back = must(await qm.get(`/trace/panel/${S1.id}`), 'trace S1');
  const suspect = s1Back.components.find((x) => x.inventoryUnit?.lotNo)?.inventoryUnit;
  const fwd = must(await qm.get(`/trace/unit/${suspect.id}`), 'forward');
  const hold = must(await qm.post('/quality/holds/trace', { inventoryUnitId: suspect.id, reason: `Supplier advised mill certificate for lot ${suspect.lotNo}: conductivity under review` }), 'hold trace');
  check(hold.panelsHeld.length >= 1 && hold.panelsShipped.length >= 1, `Lot ${suspect.lotNo} on hold: ${hold.panelsHeld.length} WIP panel(s) held, ${hold.panelsShipped.length} shipped panel(s) listed for the customer`, `forward trace: ${(fwd.panels ?? []).map((p) => p.serialNo).join(', ')}`);
  await checkpoint(op2, s30.id, 'CP-BUS-TQ', { valueNum: 50, toolId: tools['TW-0141'].id });
  const blockedS1 = await op2.post(`/production/operations/${s30.id}/complete`);
  check(blockedS1.status === 409 && (blockedS1.problems ?? []).some((p) => /on hold/i.test(p)), `${S1.serialNo} cannot progress while the lot is on hold`, (blockedS1.problems ?? [blockedS1.error]).join('; '));
  const lotRow = must(await admin.get(`/data/inventory-units/${suspect.id}`), 'lot');
  check(lotRow.status === 'ON_HOLD', `Lot ${suspect.lotNo} is ON_HOLD in stores and cannot be issued`, `${lotRow.remainingQty} left`);

  // ── 11. Traceability
  section('11. Traceability');
  const back = must(await qm.get(`/trace/panel/${P1.id}`), 'backward');
  check(back.components.length >= 13 && back.torque.length >= 6 && back.testRuns.length === 1, `Backward trace of ${P1.serialNo}`, `${back.components.length} components, ${back.torque.length} torque records, ${back.people?.length ?? 0} people, ${back.tools?.length ?? 0} tools, graph ${back.graph?.nodes?.length ?? 0} nodes`);
  const res = must(await qm.get(`/trace/resolve${qs({ code: `SWG360:P:${P2.serialNo}` })}`), 'resolve');
  check(res.type === 'PANEL' || res.kind === 'PANEL' || !!res.panel || !!res.id, 'QR resolves to the panel');

  // ── 12. Engineering through the generic data API
  section('12. Data API: engineering change with audit');
  const tqs = must(await as('design.engineer').get(`/data/technical-queries${qs({ status: 'OPEN', pageSize: 5 })}`), 'tqs');
  check(tqs.total >= 1, 'Open technical queries listed through the registry-driven API', `${tqs.total} open`);
  const tq = tqs.rows[0];
  const upd = await as('design.engineer').patch(`/data/technical-queries/${tq.id}`, { response: 'Use 2× 100×10 per phase as per revised SLD rev C', status: 'ANSWERED' });
  check(upd.ok, `${tq.tqNo} answered by the design engineer`, upd.error ?? '');
  const audit = must(await admin.get(`/data/audit-logs${qs({ entityId: tq.id, pageSize: 5 })}`), 'audit');
  check(audit.total >= 1, 'The change is in the audit log');
  const meta = must(await admin.get('/data/meta'), 'meta');
  check(meta.models.length >= 137, 'Data model registry exposes every entity', `${meta.models.length} models in ${meta.domains.length} domains`);

  // ── 13. Oracle outbox and KPIs
  section('13. Oracle integration and the cockpit');
  const proc = must(await admin.post('/integration/process'), 'process');
  const mon = must(await admin.get('/integration/monitor'), 'monitor');
  check((mon.byStatus?.SENT ?? mon.byStatus?.ACKNOWLEDGED ?? mon.sent ?? 0) > 0 || proc.processed > 0, 'Outbox messages sent to Oracle (simulated)', JSON.stringify(mon.byStatus ?? proc));
  const cockpit = must(await pm.get('/cockpit'), 'cockpit');
  check(!!cockpit.kpis, 'Cockpit KPIs', JSON.stringify(cockpit.kpis));
  const notes = must(await qm.get('/notifications?limit=50'), 'notifications');
  const nlist = notes.items ?? notes.data ?? notes.notifications ?? notes.rows ?? notes;
  check(Array.isArray(nlist) && nlist.length > 0, 'Quality manager received workflow notifications', `${nlist.length ?? 0}`);

  console.log(`\n${c.b('Result')}: ${c.g(passed + ' passed')}, ${failed ? c.r(failed + ' failed') : '0 failed'}`);
  if (failed) { console.log(failures.map((f) => '  - ' + f).join('\n')); process.exit(1); }
}

main().catch((e) => { console.error(c.r('\nStory stopped: ' + e.message)); console.log(`${passed} passed, ${failed} failed before the stop`); process.exit(2); });
