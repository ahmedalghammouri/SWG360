/**
 * SWG360 demo-plant upgrade for databases seeded before 17 Dec 2026.
 *
 * The seed wipes and refills, so it never runs on a database that already holds
 * data. This script adds what later versions of the MV demo plant configure,
 * without touching anything else: it creates the rows that are missing, sets the
 * flags that go with them, and never deletes.
 *
 *  - Electrical CTQ checkpoint on EA-04 (UC-042) and the step marked critical
 *  - Self-inspection checklists on LVC-05 and DA-03 (UC-064)
 *  - Bay D crew stations, so final-assembly steps record their workstation (ST-02)
 *  - Twin level T3 on a plant still marked T1: the twin now forecasts and runs scenarios
 *  - Step guides on the MV routing (instructions, drawings, pictures, the photos each step asks for)
 *    and drawing sheets on the unit GA, wire marker table and busbar drawings that have no file yet
 *  - What waits for a person when the plant is opened: two NCRs to decide, a corrective action plan in work,
 *    three camera inspections, the sample clips of its camera alerts, and the cost rates of poor quality
 *  - Sample clips stored from an earlier release are written again from the library when their file changed
 *
 * It acts on the demo plant only (the plant of the ...@swg360.demo sign-ins) and leaves a real plant alone.
 *
 * Run: npx ts-node --transpile-only prisma/upgrade.ts   (safe to run any number of times)
 */
import { PrismaClient, type CheckpointType, type StationType } from '@prisma/client';
import { EMPLOYEE_NAME_AR } from './seeds/names-ar';
import { attachUnitDrawings, backfillDemoEvidence, loadMvGuides } from '../src/modules/setup/library/load-guides';
import { loadDemoCases } from '../src/modules/setup/library/demo-cases';

const prisma = new PrismaClient();

/** The demo sign-ins end with this; a database without them holds a real plant. */
const DEMO_DOMAIN = '@swg360.demo';

const CHECKPOINTS: Array<{ step: string; code: string; name: string; nameAr: string; type: CheckpointType; isCtq: boolean; clause: string | null }> = [
  { step: 'EA-04', code: 'CP-MV-DEV', name: 'Electrical CTQ: device ratings, positions and labels match the drawing', nameAr: 'خاصية جودة حرجة كهربائية: قيم الأجهزة ومواقعها وعلاماتها مطابقة للمخطط', type: 'CHECKLIST', isCtq: true, clause: 'IEC 62271-200' },
  { step: 'LVC-05', code: 'CP-MV-SELF-LV', name: 'Self-inspection: LV box complete, fixings tight, gland plate fitted, no debris', nameAr: 'فحص ذاتي: صندوق الجهد المنخفض مكتمل والتثبيت محكم ولوحة المداخل مركبة ولا مخلفات', type: 'CHECKLIST', isCtq: false, clause: null },
  { step: 'DA-03', code: 'CP-MV-SELF-DOOR', name: 'Self-inspection: door devices, lighting wiring and labels per the drawing', nameAr: 'فحص ذاتي: أجهزة الباب وتوصيلات الإنارة والعلامات حسب المخطط', type: 'CHECKLIST', isCtq: false, clause: null },
];

const BAY_D_STATIONS: Array<{ code: string; name: string; nameAr: string; type: StationType }> = [
  { code: 'FAS-BB', name: 'Final assembly: busbar and torque crew', nameAr: 'التجميع النهائي: فريق القضبان والعزم', type: 'BUSBAR' },
  { code: 'FAS-WR', name: 'Final assembly: wiring crew', nameAr: 'التجميع النهائي: فريق التوصيلات', type: 'WIRING' },
  { code: 'FAS-ME', name: 'Final assembly: mechanical crew', nameAr: 'التجميع النهائي: الفريق الميكانيكي', type: 'MECHANICAL' },
];

async function main() {
  const changes: string[] = [];
  // Only the demo plant is touched: the plant the demo sign-ins belong to. A real plant that loaded the starter
  // library has a routing with the same code, and SEED_DEMO=true left on by mistake must never change it.
  const demoUsers = await prisma.user.findMany({ where: { email: { endsWith: DEMO_DOMAIN }, factoryId: { not: null } }, select: { factoryId: true }, distinct: ['factoryId'] });
  const demoPlants = demoUsers.map((u) => u.factoryId as string);
  if (!demoPlants.length) {
    console.log('No demo plant in this database: nothing to upgrade.');
    return;
  }
  const routings = await prisma.routingTemplate.findMany({ where: { code: 'RT-MV-SWG', factoryId: { in: demoPlants } }, include: { routingOperations: true } });
  for (const routing of routings) {
    const factoryId = routing.factoryId;
    for (const c of CHECKPOINTS) {
      const op = routing.routingOperations.find((o) => o.clientStep === c.step);
      if (!op) continue;
      let cp = await prisma.checkpointDefinition.findFirst({ where: { factoryId, code: c.code } });
      if (!cp) {
        cp = await prisma.checkpointDefinition.create({ data: { factoryId, code: c.code, name: c.name, nameAr: c.nameAr, type: c.type, isCtq: c.isCtq, clause: c.clause, requiresSecondPerson: false } });
        changes.push(`checkpoint ${c.code}`);
      }
      const linked = await prisma.checkpointMatrix.findFirst({ where: { routingOperationId: op.id, checkpointId: cp.id } });
      if (!linked) {
        const sortOrder = await prisma.checkpointMatrix.count({ where: { routingOperationId: op.id } });
        await prisma.checkpointMatrix.create({ data: { routingOperationId: op.id, checkpointId: cp.id, isMandatory: true, sortOrder } });
        changes.push(`${c.code} on ${routing.code} ${c.step}`);
      }
      const flags = c.isCtq ? { isCritical: true } : { selfInspection: true };
      if (c.isCtq ? !op.isCritical : !op.selfInspection) {
        await prisma.routingOperation.update({ where: { id: op.id }, data: flags });
        changes.push(`${c.step} marked ${c.isCtq ? 'critical' : 'self-inspection'}`);
      }
    }
    const bayD = await prisma.area.findFirst({ where: { factoryId, code: 'BAY-D' } });
    if (bayD) {
      for (const s of BAY_D_STATIONS) {
        const exists = await prisma.station.findFirst({ where: { factoryId, code: s.code } });
        if (!exists) {
          await prisma.station.create({ data: { factoryId, areaId: bayD.id, code: s.code, name: s.name, nameAr: s.nameAr, type: s.type, capacity: 4 } });
          changes.push(`station ${s.code}`);
        }
      }
    }
  }
  // The twin now forecasts (T3) and runs scenarios (T2). A plant the earlier seed marked as live status only is raised; any other level is someone's own choice and stays.
  for (const factoryId of new Set(routings.map((r) => r.factoryId))) {
    const raised = (await prisma.factory.updateMany({ where: { id: factoryId, twinLevel: 'T1' }, data: { twinLevel: 'T3' } })).count
      + (await prisma.twinScene.updateMany({ where: { factoryId, isActive: true, level: 'T1' }, data: { level: 'T3' } })).count;
    if (raised) changes.push('twin level T3');
  }
  // Step guides: only steps without a guide get one, so what the plant has written stays.
  for (const routing of routings) {
    const engineer = await prisma.user.findFirst({ where: { factoryId: routing.factoryId, email: { startsWith: 'design.engineer@' } }, select: { id: true, name: true } });
    const g = await loadMvGuides(prisma, routing.factoryId, routing.id, engineer ?? { id: null });
    if (g.guides) changes.push(`${g.guides} step guides with ${g.media} pictures and ${g.rules} photo checks on ${routing.code}`);
    if (g.missingFiles.length) console.log(`Step guide pictures not found: ${[...new Set(g.missingFiles)].join(', ')}`);
  }
  for (const factoryId of demoPlants) {
    const n = await attachUnitDrawings(prisma, factoryId);
    if (n) changes.push(`${n} drawing sheets on unit documents`);
    const photos = await backfillDemoEvidence(prisma, factoryId);
    if (photos) changes.push(`${photos} step photos on units built before the guides`);
    // What waits for a person when the plant is opened; nothing of it holds a unit, an order or a lot.
    changes.push(...await loadDemoCases(prisma, factoryId));
  }
  let named = 0;
  for (const [name, nameAr] of Object.entries(EMPLOYEE_NAME_AR)) named += (await prisma.employee.updateMany({ where: { name, nameAr: null, factoryId: { in: demoPlants } }, data: { nameAr } })).count;
  if (named) changes.push(`${named} Arabic crew names`);
  console.log(changes.length ? `Demo plant upgraded: ${changes.join(', ')}` : 'Demo plant already up to date.');
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
