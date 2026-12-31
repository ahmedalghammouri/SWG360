/**
 * What the demonstration plant has waiting when someone opens it: quality
 * cases at different stages, results of its cameras with their sample clips,
 * a corrective action plan in work, and the two cost rates of its quality
 * manager.
 *
 * None of it stops running work: no unit, order or lot is put on hold, and no
 * work order is created. A case that needs a decision waits for the person at
 * the screen to take it.
 *
 * Prisma only, so the first load (DemoFlowService) and the upgrade of a plant
 * that is already loaded (prisma/upgrade.ts) run the same code. Safe to run
 * any number of times: a case is recognised by its title and added once.
 */
import type { Prisma, PrismaClient } from '@prisma/client';

import { attachSampleClips, refreshSampleClips } from './sample-clips';

type Db = PrismaClient;

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** The plant's clock, three hours ahead of UTC all year. */
const PLANT_OFFSET = 3 * HOUR;
/** Friday and Saturday, as the plant's clock counts the days of the week. */
const WEEKEND = new Set([5, 6]);

/**
 * A moment of a working shift: `days` working days before `now`, at the given
 * hour of the plant. With `days` 0 it is today when today is a working day
 * and that hour has passed, else the last working day before.
 */
export function shiftMoment(now: number, days: number, hour: number, minute: number): Date {
  const local = new Date(now + PLANT_OFFSET);
  let day = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const at = (d: number) => d + hour * HOUR + minute * MIN - PLANT_OFFSET;
  const working = (d: number) => !WEEKEND.has(new Date(d).getUTCDay());
  // today counts only once the hour has passed on a working day
  if (!working(day) || at(day) > now) day -= DAY;
  while (!working(day)) day -= DAY;
  for (let left = days; left > 0; left--) {
    day -= DAY;
    while (!working(day)) day -= DAY;
  }
  return new Date(at(day));
}

/** The next free number of a prefix in a plant: one above the highest in use. */
function numberAfter(rows: Array<string | null>, prefix: string, width = 4): string {
  const top = rows.reduce((m, r) => { const n = /^(\d+)/.exec((r ?? '').slice(prefix.length + 1)); return n ? Math.max(m, Number(n[1])) : m; }, 0);
  return `${prefix}-${String(top + 1).padStart(width, '0')}`;
}
const nextNcr = async (db: Db, factoryId: string) => numberAfter((await db.ncr.findMany({ where: { factoryId, ncrNo: { startsWith: 'NCR-' } }, select: { ncrNo: true } })).map((r) => r.ncrNo), 'NCR');
const nextCapa = async (db: Db, factoryId: string) => numberAfter((await db.capa.findMany({ where: { factoryId, capaNo: { startsWith: 'CAPA-' } }, select: { capaNo: true } })).map((r) => r.capaNo), 'CAPA');

/** A unit of a plant-load job that is in assembly; any unit in assembly of another job when that job is not there. */
async function unitOf(db: Db, factoryId: string, job: string, skip: string[], nth = 0) {
  const select = { id: true, serialNo: true } as const;
  const own = await db.panelUnit.findMany({ where: { factoryId, status: 'IN_ASSEMBLY', productionOrder: { jobNo: job, orderType: { not: 'REWORK' } } }, orderBy: { serialNo: 'asc' }, select });
  if (own[nth] ?? own[0]) return own[nth] ?? own[0];
  // the two story jobs carry the scenario's own steps: their units are left alone
  return db.panelUnit.findFirst({ where: { factoryId, status: 'IN_ASSEMBLY', id: { notIn: skip }, productionOrder: { jobNo: { notIn: ['12566', '12579'] }, orderType: { not: 'REWORK' } } }, orderBy: { serialNo: 'asc' }, select });
}

type Finding = { label: string; confidence: number; bbox: number[]; isDefect?: boolean; confirmed?: boolean; ncrId?: string };

/**
 * Adds what is missing and says what it added, one line a kind. Acts on the
 * plant it is given: the caller makes sure that is the demonstration plant.
 */
export async function loadDemoCases(db: Db, factoryId: string, now = Date.now()): Promise<string[]> {
  const added: string[] = [];
  const userOf = async (login: string) => db.user.findFirst({ where: { factoryId, email: { startsWith: `${login}@` } }, select: { id: true, name: true, nameAr: true } });
  const [qm, qc, qe, supervisor] = await Promise.all([userOf('quality.manager'), userOf('qc.inspector'), userOf('quality.engineer'), userOf('supervisor')]);
  const defect = async (code: string) => (await db.defectCode.findFirst({ where: { factoryId, code }, select: { id: true } }))?.id;
  const titled = async (title: string) => !!(await db.ncr.count({ where: { factoryId, title } }));

  // ── the two rates the cost of poor quality is counted with: the quality manager's, where the plant has none
  const factory = await db.factory.findUnique({ where: { id: factoryId }, select: { settings: true } });
  const settings = (factory?.settings && typeof factory.settings === 'object' && !Array.isArray(factory.settings) ? factory.settings : {}) as Record<string, unknown>;
  const quality = (settings.quality && typeof settings.quality === 'object' ? settings.quality : {}) as Record<string, unknown>;
  if (!quality.cost && qm) {
    const cost = { labourSarPerHour: 85, scrapSarPerKg: 45, at: shiftMoment(now, 4, 9, 30).toISOString(), byName: qm.name, ...(qm.nameAr ? { byNameAr: qm.nameAr } : {}) };
    await db.factory.update({ where: { id: factoryId }, data: { settings: { ...settings, quality: { ...quality, cost } } as unknown as Prisma.InputJsonValue } });
    added.push('cost rates of poor quality');
  }

  // ── camera results: one that passed, one a person confirmed (its NCR is closed), one waiting for a person
  const used: string[] = [];
  if (!(await db.visionInspection.count({ where: { factoryId } }))) {
    const model = async (code: string) => (await db.visionModel.findFirst({ where: { factoryId, code, isActive: true }, select: { id: true } }))?.id;
    const camera = async (code: string) => (await db.camera.findFirst({ where: { factoryId, code }, select: { id: true } }))?.id;
    const [wireModel, deviceModel, wir1, wir2, qcCam] = await Promise.all([model('VM-WIREMARK'), model('VM-DEVICE'), camera('CAM-WIR-01'), camera('CAM-WIR-02'), camera('CAM-QC-01')]);
    const inspect = async (panelId: string, modelId: string, cameraId: string | undefined, verdict: 'PASS' | 'REVIEW' | 'FAIL', at: Date, findings: Finding[], review?: { byId: string; at: Date }) =>
      db.visionInspection.create({
        data: {
          factoryId, panelId, modelId, cameraId, verdict, createdAt: at, reviewedById: review?.byId, reviewedAt: review?.at,
          visionFindings: { create: findings.map((f) => ({ label: f.label, confidence: f.confidence, bbox: f.bbox as unknown as Prisma.InputJsonValue, isDefect: !!f.isDefect, confirmed: f.confirmed, ncrId: f.ncrId, createdAt: at })) },
        },
      });
    let n = 0;
    const passed = await unitOf(db, factoryId, '12571', used, 0);
    if (passed && wireModel) {
      used.push(passed.id);
      await inspect(passed.id, wireModel, wir1, 'PASS', shiftMoment(now, 2, 10, 20), [
        { label: 'Marker -X1:5', confidence: 0.98, bbox: [110, 120, 60, 90] },
        { label: 'Marker -X1:6', confidence: 0.97, bbox: [220, 120, 60, 90] },
        { label: 'Marker -X1:7', confidence: 0.98, bbox: [330, 120, 60, 90] },
      ]);
      n++;
    }
    const confirmed = await unitOf(db, factoryId, '12571', used, 1);
    if (confirmed && wireModel && qc && qm && !used.includes(confirmed.id)) {
      used.push(confirmed.id);
      const seen = shiftMoment(now, 5, 11, 5);
      const reviewed = new Date(+seen + 25 * MIN);
      const title = `Marker missing -X2:4 on ${confirmed.serialNo}`;
      const ncr = await db.ncr.create({
        data: {
          factoryId, ncrNo: await nextNcr(db, factoryId), source: 'VISION', severity: 'MINOR', status: 'CLOSED', title, description: 'Confirmed vision finding (confidence 93%)',
          panelId: confirmed.id, defectCodeId: await defect('D-MARKER'), raisedById: qc.id, createdAt: reviewed,
          disposition: 'REWORK', dispositionNote: 'Fit marker -X2:4 per the wire list', dispositionById: qm.id, dispositionAt: new Date(+reviewed + 40 * MIN),
          closedById: qm.id, closedAt: new Date(+reviewed + 3 * HOUR),
        },
      });
      await inspect(confirmed.id, wireModel, wir2, 'FAIL', seen, [
        { label: 'Marker -X2:3', confidence: 0.97, bbox: [150, 120, 60, 90] },
        { label: 'Marker missing -X2:4', confidence: 0.93, bbox: [290, 120, 60, 90], isDefect: true, confirmed: true, ncrId: ncr.id },
      ], { byId: qc.id, at: reviewed });
      n++;
    }
    const waiting = await unitOf(db, factoryId, '12583', used, 1);
    if (waiting && deviceModel && !used.includes(waiting.id)) {
      used.push(waiting.id);
      // the findings the sample clip of the QC bench shows
      await inspect(waiting.id, deviceModel, qcCam, 'REVIEW', shiftMoment(now, 0, 9, 40), [
        { label: 'Device present -Q2', confidence: 0.97, bbox: [150, 120, 70, 90] },
        { label: 'Label missing -Q3', confidence: 0.81, bbox: [300, 120, 70, 90], isDefect: true },
      ]);
      n++;
    }
    if (n) added.push(`${n} camera inspections`);
  }

  // ── a nonconformance of a unit that waits for its disposition: cosmetic, so the unit is not held
  const scratched = await unitOf(db, factoryId, '12590', used, 0);
  if (scratched && qc && !(await db.ncr.count({ where: { factoryId, title: { endsWith: 'door: paint scratched at the hinge side' } } }))) {
    await db.ncr.create({
      data: {
        factoryId, ncrNo: await nextNcr(db, factoryId), source: 'IN_PROCESS', severity: 'MINOR', title: `${scratched.serialNo} door: paint scratched at the hinge side`,
        description: 'Scratch of about 40 mm on the low-voltage compartment door, hinge side, down to the primer. Found at the in-process check after the door was hung.',
        panelId: scratched.id, defectCodeId: await defect('D-PAINT'), raisedById: qc.id, createdAt: shiftMoment(now, 0, 8, 50),
      },
    });
    added.push('an NCR waiting for its disposition');
  }

  // ── a nonconformance of received material, against the item and its supplier
  const arresters = 'Surge arresters SA-12: housing cracked at the top terminal on 2 of 6';
  const item = await db.item.findFirst({ where: { factoryId, itemNo: 'SA-12' }, select: { id: true } });
  const supplier = await db.supplier.findFirst({ where: { factoryId, code: 'S-GED' }, select: { id: true } });
  if (item && supplier && qc && !(await titled(arresters))) {
    await db.ncr.create({
      data: {
        factoryId, ncrNo: await nextNcr(db, factoryId), source: 'IQC', severity: 'MAJOR', title: arresters,
        description: 'Receiving inspection: two of the six arresters of the delivery have a cracked polymer housing at the top terminal. The four sound pieces are kept apart until the decision.',
        itemId: item.id, supplierId: supplier.id, defectCodeId: await defect('D-SUPP'), raisedById: qc.id, createdAt: shiftMoment(now, 1, 13, 15),
      },
    });
    added.push('an NCR on received material');
  }

  // ── corrective action in work: the torque failures the analysis traces to one wrench
  const capaTitle = 'Repeated torque failures traced to wrench TW-0301';
  const torque = await defect('D-TORQUE');
  if (qe && torque && !(await db.capa.count({ where: { factoryId, title: capaTitle } }))) {
    const failures = await db.ncr.findMany({ where: { factoryId, defectCodeId: torque, capaId: null, status: 'CLOSED' }, select: { id: true, ncrNo: true }, orderBy: { ncrNo: 'asc' } });
    if (failures.length) {
      const opened = shiftMoment(now, 6, 10, 0);
      const found = shiftMoment(now, 5, 8, 40);
      const planned = shiftMoment(now, 5, 9, 0);
      const done = shiftMoment(now, 3, 14, 30);
      const dueDate = new Date(now + 10 * DAY);
      const rootCause = 'The wrench drifted between two calibrations: a 12-month interval is too long for a wrench used on every shift.';
      const capa = await db.capa.create({
        data: {
          factoryId, capaNo: await nextCapa(db, factoryId), title: capaTitle, status: 'ACTION', ownerId: qe.id, createdAt: opened, dueDate, rootCause,
          problem: `${failures.length} nonconformances for joint torque out of tolerance in the last weeks. Every failed reading was taken with click wrench TW-0301, on busbar joints BB-J05 and BB-J07.`,
        },
      });
      await db.ncr.updateMany({ where: { id: { in: failures.map((f) => f.id) } }, data: { capaId: capa.id } });
      const recalibrate = await db.correctiveAction.create({
        data: {
          factoryId, capaId: capa.id, title: 'Recalibrate TW-0301 and re-check the joints it tightened since its last calibration', ownerId: supervisor?.id ?? qe.id,
          status: 'DONE', dueDate: shiftMoment(now, 3, 16, 0), completedAt: done, createdAt: planned,
        },
      });
      const interval = await db.correctiveAction.create({
        data: {
          factoryId, capaId: capa.id, title: 'Shorten the calibration interval of click wrenches from 12 to 6 months', ownerId: qe.id,
          status: 'OPEN', dueDate: new Date(now + 6 * DAY), createdAt: new Date(+planned + 5 * MIN),
        },
      });
      // its history, as the quality centre writes it when the same is done at the screen
      const wrote = (userId: string, action: string, entityType: 'Capa' | 'CorrectiveAction', entityId: string, at: Date, newValues: Prisma.InputJsonValue, oldValues?: Prisma.InputJsonValue) =>
        db.auditLog.create({ data: { factoryId, userId, action, module: 'quality', entityType, entityId, oldValues, newValues, createdAt: at } });
      await wrote(qe.id, 'CAPA_OPEN', 'Capa', capa.id, opened, { capaNo: capa.capaNo, title: capaTitle, ownerId: qe.id, dueDate: dueDate.toISOString(), ncrs: failures.map((f) => f.ncrNo) });
      await wrote(qe.id, 'CAPA_UPDATE', 'Capa', capa.id, found, { rootCause, status: 'ROOT_CAUSE' }, { rootCause: null, status: 'OPEN' });
      await wrote(qe.id, 'CAPA_ACTION_ADD', 'CorrectiveAction', recalibrate.id, planned, { capaNo: capa.capaNo, title: recalibrate.title, ownerId: recalibrate.ownerId, status: 'ACTION' });
      await wrote(qe.id, 'CAPA_ACTION_ADD', 'CorrectiveAction', interval.id, new Date(+planned + 5 * MIN), { capaNo: capa.capaNo, title: interval.title, ownerId: interval.ownerId, status: 'ACTION' });
      await wrote(supervisor?.id ?? qe.id, 'CAPA_ACTION_DONE', 'CorrectiveAction', recalibrate.id, done, { capaNo: capa.capaNo, title: recalibrate.title, status: 'DONE', note: null, capaStatus: 'ACTION' }, { status: 'OPEN' });
      added.push(`${capa.capaNo} with two actions`);
    }
  }

  // ── the clips the plant's cameras would have kept: samples from the library, and the stored ones follow it
  const renewed = await refreshSampleClips(db, factoryId);
  if (renewed) added.push(`${renewed} sample camera clips renewed from the library`);
  const clips = await attachSampleClips(db, factoryId);
  if (clips) added.push(`${clips} sample camera clips`);
  return added;
}
