import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Department, Prisma } from '@prisma/client';

import { MesCore } from './core.service';
import { QualityService } from './quality.service';
import { type Actor, factoryOf, judge, nextNo, requirePermission } from './common';

/**
 * Routine verification and FAT. A test plan lists IEC 61439-1 clause 11 (or
 * IEC 62271-200) items with limits; a run records each value, judges it,
 * and an out-of-limit value opens an NCR and holds the panel. HV items need
 * an active HV permit in the test area (BR-19).
 */
@Injectable()
export class TestService {
  constructor(private readonly core: MesCore, private readonly quality: QualityService) {}
  private get prisma() { return this.core.prisma; }

  async startRun(user: Actor, body: { panelId: string; testPlanId?: string; operationId?: string; permitId?: string; ambientC?: number; humidityPct?: number }) {
    requirePermission(user, 'test:execute');
    const factoryId = factoryOf(user);
    const panel = await this.prisma.panelUnit.findFirst({ where: { id: body.panelId, factoryId }, include: { productionOrder: true, holds: { where: { status: 'ACTIVE' } } } });
    if (!panel) throw new NotFoundException('Panel not found');
    if (panel.holds.length) throw new ConflictException(`Panel is on hold: ${panel.holds.map((h) => h.holdNo).join(', ')}`);
    const planId = body.testPlanId ?? panel.productionOrder.testPlanId;
    if (!planId) throw new BadRequestException('No test plan for this panel');
    const plan = await this.prisma.testPlan.findFirst({ where: { id: planId, factoryId }, include: { testPlanItems: { orderBy: { seq: 'asc' } } } });
    if (!plan) throw new NotFoundException('Test plan not found');
    if (!['APPROVED', 'AFC'].includes(plan.status)) throw new ConflictException(`Test plan ${plan.code} is ${plan.status}`);
    const open = await this.prisma.testRun.findFirst({ where: { panelId: panel.id, status: 'IN_PROGRESS' } });
    if (open) return this.run(user, open.id);

    // Assembly must be finished before routine test.
    const openOps = await this.prisma.panelOperation.count({ where: { panelId: panel.id, status: { notIn: ['COMPLETED', 'SKIPPED'] }, stage: { code: { notIn: ['TEST', 'FAT', 'PACK'] } } } });
    if (openOps) throw new ConflictException(`${openOps} assembly operation(s) still open`);

    let permitId = body.permitId;
    if (plan.testPlanItems.some((i) => i.instrumentType === 'HV_TESTER')) {
      const now = new Date();
      const permit = await this.prisma.permit.findFirst({
        where: { factoryId, type: 'HV_TEST', status: 'ACTIVE', ...(permitId ? { id: permitId } : {}), OR: [{ validTo: null }, { validTo: { gt: now } }] },
        orderBy: { validFrom: 'desc' },
      });
      if (!permit) throw new ConflictException('High-voltage tests need an active HV test permit (permit to work)');
      permitId = permit.id;
    }

    // The run belongs to the panel's routine-test operation, which starts with it.
    const testOp = body.operationId
      ? await this.prisma.panelOperation.findFirst({ where: { id: body.operationId, panelId: panel.id } })
      : await this.prisma.panelOperation.findFirst({ where: { panelId: panel.id, stage: { code: 'TEST' }, status: { in: ['READY', 'IN_PROGRESS', 'PAUSED'] } } });
    if (testOp && ['READY', 'PAUSED'].includes(testOp.status)) {
      await this.prisma.panelOperation.update({ where: { id: testOp.id }, data: { status: 'IN_PROGRESS', startedAt: testOp.startedAt ?? new Date(), performedById: user.id } });
      const employee = await this.core.employeeOf(user);
      if (employee) await this.prisma.operationLabour.create({ data: { factoryId, operationId: testOp.id, employeeId: employee.id, type: 'DIRECT', startAt: new Date() } });
    }

    const attempt = (await this.prisma.testRun.count({ where: { panelId: panel.id, testPlanId: plan.id } })) + 1;
    const runNo = await nextNo(this.prisma, 'testRun', 'runNo', factoryId, 'RV');
    const run = await this.prisma.testRun.create({
      data: {
        factoryId, runNo, panelId: panel.id, testPlanId: plan.id, operationId: testOp?.id ?? body.operationId, permitId, status: 'IN_PROGRESS', attempt,
        startedAt: new Date(), testerId: user.id, ambientC: body.ambientC, humidityPct: body.humidityPct,
        testResults: { create: plan.testPlanItems.map((i) => ({ testPlanItemId: i.id })) },
      },
    });
    // The unit under test stands in the test bay (the HV cage when the plan has high-voltage tests).
    await this.core.moveUnit({ factoryId, panelId: panel.id, areaType: 'HV_TEST', stationType: 'TEST', userId: user.id, method: 'TROLLEY' });
    await this.core.recomputePanel(panel.id);
    return this.run(user, run.id);
  }

  async run(user: Actor, id: string) {
    const factoryId = factoryOf(user);
    const run = await this.prisma.testRun.findFirst({
      where: { id, factoryId },
      include: {
        panel: { include: { productionOrder: { include: { salesOrderLine: true } } } }, testPlan: true, permit: true,
        tester: { select: { name: true } }, qc: { select: { name: true } },
        testResults: { include: { testPlanItem: true, tool: true, ncrs: { select: { id: true, ncrNo: true, status: true } } }, orderBy: { testPlanItem: { seq: 'asc' } } },
      },
    });
    if (!run) throw new NotFoundException('Test run not found');
    return run;
  }

  async record(user: Actor, resultId: string, body: { valueNum?: number; valueText?: string; pass?: boolean; toolId?: string; rawData?: Record<string, unknown> }) {
    requirePermission(user, 'test:execute');
    const factoryId = factoryOf(user);
    const r = await this.prisma.testResult.findFirst({ where: { id: resultId, testRun: { factoryId } }, include: { testPlanItem: true, testRun: { include: { panel: true } } } });
    if (!r) throw new NotFoundException('Result not found');
    if (r.testRun.status !== 'IN_PROGRESS') throw new ConflictException(`Run ${r.testRun.runNo} is ${r.testRun.status}`);
    if (body.toolId) {
      const tool = await this.prisma.tool.findFirst({ where: { id: body.toolId, factoryId } });
      if (!tool) throw new NotFoundException('Instrument not found');
      if ((tool.calibrationDue && tool.calibrationDue < new Date()) || ['OVERDUE', 'OUT_OF_SERVICE'].includes(tool.calibrationStatus)) {
        throw new ConflictException(`${tool.assetNo} is out of calibration`);
      }
    }
    const item = r.testPlanItem;
    let result: 'PASS' | 'FAIL';
    if (item.lowerLimit != null || item.upperLimit != null) {
      if (body.valueNum == null) throw new BadRequestException('Enter the measured value');
      result = judge(body.valueNum, item.lowerLimit, item.upperLimit);
    } else {
      if (body.pass == null) throw new BadRequestException('Mark pass or fail');
      result = body.pass ? 'PASS' : 'FAIL';
    }
    const updated = await this.prisma.testResult.update({
      where: { id: r.id },
      data: { valueNum: body.valueNum, valueText: body.valueText, result, toolId: body.toolId, recordedById: user.id, source: body.rawData ? 'INSTRUMENT' : 'MANUAL', rawData: body.rawData as Prisma.InputJsonValue | undefined },
    });
    let ncr = null;
    if (result === 'FAIL') {
      const limit = item.upperLimit != null && item.lowerLimit != null ? `${item.lowerLimit}–${item.upperLimit}` : item.upperLimit != null ? `≤ ${item.upperLimit}` : item.lowerLimit != null ? `≥ ${item.lowerLimit}` : 'pass';
      ncr = await this.quality.openNcr(user, {
        source: 'TEST', severity: 'MAJOR',
        title: `Test ${item.clause} ${item.name} failed on ${r.testRun.panel.serialNo}`,
        description: `Measured ${body.valueNum ?? body.valueText ?? 'fail'} ${item.unit ?? ''}, limit ${limit} ${item.unit ?? ''}. Run ${r.testRun.runNo}.`,
        panelId: r.testRun.panelId, testResultId: r.id,
      });
      this.core.emit('swg.test.failed', { factoryId, title: `${r.testRun.panel.serialNo} failed ${item.clause}`, message: `${item.name}: ${body.valueNum ?? ''} ${item.unit ?? ''} (limit ${limit})`, link: `/test/runs/${r.testRunId}` });
    }
    return { result: updated, ncr };
  }

  /** Close the run: all pass → certificate number; any fail → failed (retest after rework). */
  async complete(user: Actor, id: string, body: { pin?: string }) {
    requirePermission(user, 'test:execute');
    const factoryId = factoryOf(user);
    const run = await this.run(user, id);
    if (run.status !== 'IN_PROGRESS') throw new ConflictException(`Run is ${run.status}`);
    const pending = run.testResults.filter((r) => r.result === 'PENDING' && r.testPlanItem.isMandatory);
    if (pending.length) throw new ConflictException({ message: 'Results missing', problems: pending.map((p) => `${p.testPlanItem.clause} ${p.testPlanItem.name}`) });
    const failed = run.testResults.some((r) => r.result === 'FAIL');
    await this.core.sign(user, body.pin, 'PERFORMED', 'TestRun', run.id, { run: run.runNo, results: run.testResults.map((r) => [r.testPlanItem.clause, r.valueNum, r.result]) });
    const certificateNo = failed ? null : `TC-${run.panel.serialNo}-${run.attempt}`;
    await this.prisma.testRun.update({ where: { id }, data: { status: failed ? 'FAILED' : 'PASSED', completedAt: new Date(), certificateNo } });
    await this.core.edge(factoryId, 'PANEL', run.panelId, 'TEST_RUN', run.id, 'TESTED_BY');
    if (!failed) {
      // The routine-test operation is done when its run passes.
      const op = run.operationId
        ? await this.prisma.panelOperation.findUnique({ where: { id: run.operationId } })
        : await this.prisma.panelOperation.findFirst({ where: { panelId: run.panelId, stage: { code: 'TEST' }, status: { in: ['READY', 'IN_PROGRESS', 'PAUSED'] } } });
      if (op) await this.core.finishOperation(op.id, user.id);
    }
    // Witnessed tests done: a unit on a FAT goes back to the FAT area for the functional checks and the findings.
    const onFat = await this.prisma.fatPanel.findFirst({ where: { panelId: run.panelId, fat: { status: 'IN_PROGRESS' } }, select: { id: true } });
    if (onFat) await this.core.moveUnit({ factoryId, panelId: run.panelId, areaType: 'FAT', stationType: 'FAT', userId: user.id, method: 'TROLLEY' });
    const status = await this.core.recomputePanel(run.panelId);
    if (!failed) this.core.emit('swg.test.passed', { factoryId, title: `${run.panel.serialNo} passed routine test`, message: `${run.runNo}, certificate ${certificateNo}`, link: `/test/runs/${run.id}` });
    return { status: failed ? 'FAILED' : 'PASSED', certificateNo, panelStatus: status };
  }

  /** Test bay overview: panels ready for test, runs in progress, recent results. */
  async bay(user: Actor) {
    const factoryId = factoryOf(user);
    const [ready, running, recent, permits] = await Promise.all([
      this.prisma.panelUnit.findMany({
        where: { factoryId, status: { in: ['IN_ASSEMBLY', 'IN_TEST'] }, panelOperations: { some: { stage: { code: 'TEST' }, status: { in: ['READY', 'IN_PROGRESS'] } } } },
        include: { productionOrder: { select: { orderNo: true, testPlanId: true } } }, take: 50,
      }),
      this.prisma.testRun.findMany({ where: { factoryId, status: 'IN_PROGRESS' }, include: { panel: true, testPlan: true, tester: { select: { name: true } } } }),
      this.prisma.testRun.findMany({ where: { factoryId, status: { in: ['PASSED', 'FAILED'] } }, include: { panel: true, testPlan: true }, orderBy: { completedAt: 'desc' }, take: 20 }),
      this.prisma.permit.findMany({ where: { factoryId, type: 'HV_TEST', status: { in: ['ACTIVE', 'APPROVED', 'REQUESTED'] } }, include: { area: true } }),
    ]);
    return { ready, running, recent, permits };
  }

  // ═════════════════════════════════════════════════════════ FAT (UC-071..UC-073, FAT-01..FAT-03, CA-01/02)

  /** The FAT-stage operations of a unit, FAT-1 first. */
  private async fatOps(panelId: string) {
    return this.prisma.panelOperation.findMany({ where: { panelId, stage: { code: 'FAT' } }, orderBy: { opNo: 'asc' } });
  }

  /**
   * Schedule FAT-1 (FAT-01): only units whose integrated inspection is approved
   * by the Quality Supervisor can be presented to the customer.
   */
  async scheduleFat(user: Actor, body: { projectId: string; productionOrderId?: string; panelIds: string[]; scheduledAt: string; customerWitness?: string; leadId?: string }) {
    requirePermission(user, 'test:execute');
    const factoryId = factoryOf(user);
    if (!body.panelIds?.length) throw new BadRequestException('Pick the units to present');
    const panels = await this.prisma.panelUnit.findMany({ where: { id: { in: body.panelIds }, factoryId }, include: { panelOperations: { include: { stage: true } }, holds: { where: { status: 'ACTIVE' } } } });
    const problems: string[] = [];
    for (const p of panels) {
      const iqi = p.panelOperations.find((o) => o.stage.code === 'IQI');
      const preFat = p.panelOperations.filter((o) => !['FAT', 'PACK'].includes(o.stage.code));
      if (iqi && iqi.status !== 'COMPLETED') problems.push(`${p.serialNo}: integrated inspection not approved for FAT`);
      else if (!iqi && preFat.some((o) => o.status !== 'COMPLETED' && o.status !== 'SKIPPED')) problems.push(`${p.serialNo}: build and routine test not complete`);
      if (p.holds.length) problems.push(`${p.serialNo}: on hold (${p.holds.map((h) => h.holdNo).join(', ')})`);
    }
    if (problems.length) throw new ConflictException({ message: 'Units are not ready for FAT', problems });
    const fatNo = await nextNo(this.prisma, 'fatEvent', 'fatNo', factoryId, 'FAT');
    const fat = await this.prisma.fatEvent.create({
      data: { factoryId, fatNo, projectId: body.projectId, productionOrderId: body.productionOrderId, scheduledAt: new Date(body.scheduledAt), customerWitness: body.customerWitness, leadId: body.leadId ?? user.id, round: 1, fatPanels: { create: panels.map((p) => ({ panelId: p.id })) } },
    });
    this.core.emit('swg.fat.scheduled', { factoryId, title: `${fatNo} (FAT-1) scheduled`, message: `${panels.length} unit(s) on ${body.scheduledAt.slice(0, 10)}`, link: `/fat?id=${fat.id}` });
    return fat;
  }

  /** FAT-02: testing starts; the unit's FAT operation of this round runs. */
  async startFat(user: Actor, fatId: string) {
    requirePermission(user, 'test:execute');
    const factoryId = factoryOf(user);
    const fat = await this.prisma.fatEvent.findFirst({ where: { id: fatId, factoryId }, include: { fatPanels: true } });
    if (!fat) throw new NotFoundException('FAT not found');
    if (fat.status !== 'SCHEDULED') throw new ConflictException(`FAT is ${fat.status}`);
    const now = new Date();
    await this.prisma.fatEvent.update({ where: { id: fatId }, data: { status: 'IN_PROGRESS', startedAt: now } });
    for (const fp of fat.fatPanels) {
      const ops = await this.fatOps(fp.panelId);
      const op = ops[Math.min(fat.round, ops.length) - 1];
      if (op && (op.status === 'READY' || op.status === 'WAITING')) {
        await this.prisma.panelOperation.update({ where: { id: op.id }, data: { status: 'IN_PROGRESS', startedAt: op.startedAt ?? now, performedById: user.id } });
        // FAT time is booked on the FAT step (closed when the FAT closes), so reports show real FAT hours.
        const emp = await this.core.employeeOf(user);
        if (emp) await this.prisma.operationLabour.create({ data: { factoryId, operationId: op.id, employeeId: emp.id, type: 'DIRECT', startAt: now } });
      }
      // The line-up is presented to the customer in the FAT area. A unit already in the test bay
      // for its witnessed tests stays there.
      const at = await this.prisma.panelUnit.findUnique({ where: { id: fp.panelId }, select: { currentArea: { select: { type: true } } } });
      if (at?.currentArea?.type !== 'HV_TEST') await this.core.moveUnit({ factoryId, panelId: fp.panelId, areaType: 'FAT', stationType: 'FAT', userId: user.id, method: 'TROLLEY' });
      await this.core.recomputePanel(fp.panelId);
    }
    return { ok: true };
  }

  async fatResult(user: Actor, fatId: string, body: { panelId: string; result: 'PASS' | 'FAIL' }) {
    requirePermission(user, 'test:execute');
    const factoryId = factoryOf(user);
    const fat = await this.prisma.fatEvent.findFirst({ where: { id: fatId, factoryId } });
    if (!fat) throw new NotFoundException('FAT not found');
    if (['PASSED', 'PASSED_WITH_PUNCH', 'FAILED'].includes(fat.status)) throw new ConflictException('This FAT is closed');
    if (body.result === 'PASS') {
      // A witnessed PASS stands on recorded measurements: the unit needs a passed run of its
      // family's FAT test database (IEC 62271-200 routine tests and CTQs for MV switchgear).
      const panel = await this.prisma.panelUnit.findFirst({ where: { id: body.panelId, factoryId }, include: { productionOrder: { include: { testPlan: true } } } });
      if (!panel) throw new NotFoundException('Unit not found');
      const planId = panel.productionOrder.testPlanId;
      if (planId) {
        const passed = await this.prisma.testRun.findFirst({ where: { panelId: panel.id, testPlanId: planId, status: 'PASSED' } });
        if (!passed) {
          throw new ConflictException({ message: 'Record the FAT test results first', problems: [`${panel.serialNo}: no passed run of ${panel.productionOrder.testPlan?.code ?? 'the test plan'} (${panel.productionOrder.testPlan?.title ?? ''})`] });
        }
      }
    }
    const fp = await this.prisma.fatPanel.upsert({
      where: { fatId_panelId: { fatId, panelId: body.panelId } },
      update: { result: body.result },
      create: { fatId, panelId: body.panelId, result: body.result },
    });
    await this.core.recomputePanel(body.panelId);
    return fp;
  }

  /** UC-072: a FAT finding, with the department that corrects it; an NCR when quality asks for one. */
  async punch(user: Actor, fatId: string, body: { panelId?: string; description: string; category?: string; department?: Department; ownerId?: string; ncr?: boolean }) {
    requirePermission(user, 'test:execute');
    const factoryId = factoryOf(user);
    const fat = await this.prisma.fatEvent.findFirst({ where: { id: fatId, factoryId } });
    if (!fat) throw new NotFoundException('FAT not found');
    if (!body.description) throw new BadRequestException('Describe the finding');
    const itemNo = (await this.prisma.punchItem.count({ where: { fatId } })) + 1;
    let ncrId: string | undefined;
    if (body.ncr) {
      const ncr = await this.quality.openNcr(user, { source: 'FAT', severity: 'MAJOR', title: `${fat.fatNo} finding ${itemNo}`, description: body.description, panelId: body.panelId, hold: false });
      ncrId = ncr.id;
    }
    const p = await this.prisma.punchItem.create({ data: { fatId, panelId: body.panelId, itemNo, description: body.description, category: body.category ?? 'A', department: body.department, ownerId: body.ownerId, ncrId } });
    this.core.emit('swg.fat.finding', { factoryId, title: `${fat.fatNo} finding ${itemNo}${body.department ? ` (${body.department.toLowerCase()})` : ''}`, message: body.description, link: `/fat?id=${fatId}` });
    return p;
  }

  /** CA-01: production records the corrective action. */
  async findingAction(user: Actor, id: string, body: { correctiveAction: string }) {
    requirePermission(user, 'production:execute');
    const p = await this.prisma.punchItem.findFirst({ where: { id, fat: { factoryId: factoryOf(user) } } });
    if (!p) throw new NotFoundException('Finding not found');
    if (!['OPEN', 'REOPENED'].includes(p.status)) throw new ConflictException(`Finding is ${p.status}`);
    if (!body.correctiveAction) throw new BadRequestException('Describe the corrective action');
    return this.prisma.punchItem.update({ where: { id }, data: { status: 'ACTION_DONE', correctiveAction: body.correctiveAction, actionById: user.id, actionAt: new Date() } });
  }

  /** CA-02: the Quality Engineer verifies the correction, or reopens it. */
  async verifyFinding(user: Actor, id: string, body: { ok: boolean; note?: string }) {
    requirePermission(user, 'quality:write');
    const factoryId = factoryOf(user);
    const p = await this.prisma.punchItem.findFirst({ where: { id, fat: { factoryId } }, include: { fat: true } });
    if (!p) throw new NotFoundException('Finding not found');
    if (p.status !== 'ACTION_DONE') throw new ConflictException('Record the corrective action first');
    if (p.actionById === user.id) throw new ConflictException('The person who corrected it cannot verify it');
    const r = await this.prisma.punchItem.update({ where: { id }, data: body.ok ? { status: 'VERIFIED', verifiedById: user.id, verifiedAt: new Date() } : { status: 'REOPENED', correctiveAction: `${p.correctiveAction ?? ''}\n[reopened] ${body.note ?? ''}`.trim() } });
    if (!body.ok) this.core.emit('swg.fat.finding', { factoryId, title: `${p.fat.fatNo} finding ${p.itemNo} reopened`, message: body.note ?? p.description, link: `/fat?id=${p.fatId}` });
    return r;
  }

  async closePunch(user: Actor, id: string) {
    requirePermission(user, 'test:execute');
    const p = await this.prisma.punchItem.findFirst({ where: { id, fat: { factoryId: factoryOf(user) } } });
    if (!p) throw new NotFoundException('Finding not found');
    if (p.status === 'ACTION_DONE') throw new ConflictException('Quality must verify the corrective action first');
    return this.prisma.punchItem.update({ where: { id }, data: { status: 'CLOSED', closedAt: new Date(), closedById: user.id } });
  }

  /**
   * FAT-03: FAT-2 is scheduled only when every FAT-1 finding is corrected and
   * verified and their NCRs are closed. It re-presents the units with findings.
   */
  async scheduleFat2(user: Actor, fatId: string, body: { scheduledAt: string; customerWitness?: string }) {
    requirePermission(user, 'test:execute');
    const factoryId = factoryOf(user);
    const fat1 = await this.prisma.fatEvent.findFirst({ where: { id: fatId, factoryId }, include: { fatPanels: true, punchItems: { include: { ncr: true } }, fatEventsAsPreviousFat: true } });
    if (!fat1) throw new NotFoundException('FAT not found');
    if (fat1.round !== 1) throw new ConflictException('FAT-2 follows a FAT-1');
    if (!['FAILED', 'PASSED_WITH_PUNCH'].includes(fat1.status)) throw new ConflictException(fat1.status === 'PASSED' ? 'FAT-1 passed without findings; no FAT-2 is needed' : 'Close FAT-1 first');
    if (fat1.fatEventsAsPreviousFat.length) return fat1.fatEventsAsPreviousFat[0];
    const problems = [
      ...fat1.punchItems.filter((p) => !['VERIFIED', 'CLOSED'].includes(p.status)).map((p) => `Finding ${p.itemNo}: ${p.status.toLowerCase().replace('_', ' ')}`),
      ...fat1.punchItems.filter((p) => p.ncr && !['CLOSED', 'CANCELLED'].includes(p.ncr.status)).map((p) => `${p.ncr!.ncrNo} not closed`),
    ];
    if (problems.length) throw new ConflictException({ message: 'Corrective actions are not complete and verified', problems });
    const panelIds = [...new Set([...fat1.fatPanels.filter((f) => f.result !== 'PASS').map((f) => f.panelId), ...fat1.punchItems.map((p) => p.panelId).filter(Boolean) as string[]])];
    const fatNo = await nextNo(this.prisma, 'fatEvent', 'fatNo', factoryId, 'FAT');
    const fat2 = await this.prisma.fatEvent.create({
      data: { factoryId, fatNo, projectId: fat1.projectId, productionOrderId: fat1.productionOrderId, scheduledAt: new Date(body.scheduledAt), customerWitness: body.customerWitness ?? fat1.customerWitness, leadId: fat1.leadId, round: 2, previousFatId: fat1.id, fatPanels: { create: (panelIds.length ? panelIds : fat1.fatPanels.map((f) => f.panelId)).map((panelId) => ({ panelId })) } },
    });
    this.core.emit('swg.fat.scheduled', { factoryId, title: `${fatNo} (FAT-2) scheduled`, message: `Re-test after ${fat1.punchItems.length} corrective action(s) from ${fat1.fatNo}`, link: `/fat?id=${fat2.id}` });
    return fat2;
  }

  async closeFat(user: Actor, fatId: string, body: { witness?: string; minutes?: string; pin?: string; customerAccepted?: boolean }) {
    requirePermission(user, 'test:execute');
    const factoryId = factoryOf(user);
    const fat = await this.prisma.fatEvent.findFirst({ where: { id: fatId, factoryId }, include: { fatPanels: true, punchItems: true } });
    if (!fat) throw new NotFoundException('FAT not found');
    if (['PASSED', 'PASSED_WITH_PUNCH', 'FAILED'].includes(fat.status)) throw new ConflictException('This FAT is already closed');
    const pending = fat.fatPanels.filter((p) => p.result === 'PENDING');
    if (pending.length) throw new ConflictException(`Record the result of ${pending.length} unit(s) first`);
    const failed = fat.fatPanels.some((p) => p.result === 'FAIL');
    const openA = fat.punchItems.filter((p) => !['CLOSED', 'VERIFIED'].includes(p.status) && p.category === 'A').length;
    const openAny = fat.punchItems.some((p) => !['CLOSED', 'VERIFIED'].includes(p.status));
    await this.core.sign(user, body.pin, 'WITNESSED', 'FatEvent', fat.id, { fat: fat.fatNo, round: fat.round, panels: fat.fatPanels.map((p) => [p.panelId, p.result]) });
    const status = failed || openA ? 'FAILED' : openAny ? 'PASSED_WITH_PUNCH' : 'PASSED';
    const updated = await this.prisma.fatEvent.update({
      where: { id: fatId },
      data: { status, customerWitness: body.witness ?? fat.customerWitness, witnessSignedAt: new Date(), minutes: body.minutes, completedAt: new Date(), customerAccepted: body.customerAccepted ?? status === 'PASSED' },
    });
    for (const fp of fat.fatPanels) {
      const ops = await this.fatOps(fp.panelId);
      const hasFindings = fp.result !== 'PASS' || fat.punchItems.some((p) => p.panelId === fp.panelId || !p.panelId);
      if (ops.length >= 2 && fat.round === 1) {
        // Client flow: FAT-1 is done once performed; findings go to corrective action and FAT-2.
        await this.core.finishOperation(ops[0].id, user.id);
        if (!hasFindings) {
          await this.prisma.panelOperation.update({ where: { id: ops[1].id }, data: { status: 'SKIPPED', completedAt: new Date(), blockedReason: 'FAT-1 passed without findings' } });
          await this.core.readySuccessors(ops[1].id);
        }
      } else if (status !== 'FAILED' && fp.result === 'PASS') {
        // A witnessed pass closes the FAT operation of this round.
        const op = ops[Math.min(fat.round, ops.length) - 1] ?? ops.find((o) => ['READY', 'IN_PROGRESS', 'PAUSED', 'WAITING'].includes(o.status));
        if (op) await this.core.finishOperation(op.id, user.id);
      }
      await this.core.recomputePanel(fp.panelId);
    }
    if (fat.round === 2 && status !== 'FAILED') {
      await this.prisma.punchItem.updateMany({ where: { fat: { id: fat.previousFatId ?? '' }, status: 'VERIFIED' }, data: { status: 'CLOSED', closedAt: new Date(), closedById: user.id } });
    }
    const label = fat.round === 2 ? 'FAT-2' : 'FAT-1';
    this.core.emit(status === 'FAILED' ? 'swg.test.failed' : 'swg.test.passed', { factoryId, title: `${fat.fatNo} ${label} ${status.replace(/_/g, ' ').toLowerCase()}`, message: `${fat.fatPanels.length} unit(s) witnessed`, link: `/fat?id=${fat.id}` });
    return updated;
  }

  /** FAT board: events with rounds, units and findings. */
  async fatBoard(user: Actor) {
    requirePermission(user, 'test:read');
    const factoryId = factoryOf(user);
    const [events, ready] = await Promise.all([
      this.prisma.fatEvent.findMany({
        where: { factoryId }, orderBy: { scheduledAt: 'desc' }, take: 40,
        include: {
          project: { select: { code: true, name: true } }, lead: { select: { name: true } },
          fatPanels: { include: { panel: { select: { id: true, serialNo: true, tag: true, status: true } } } },
          punchItems: { include: { panel: { select: { serialNo: true } }, actionBy: { select: { name: true } }, verifiedBy: { select: { name: true } }, ncr: { select: { ncrNo: true, status: true } } }, orderBy: { itemNo: 'asc' } },
          previousFat: { select: { fatNo: true } },
        },
      }),
      this.prisma.panelUnit.findMany({ where: { factoryId, status: { in: ['INSPECTED', 'TESTED'] } }, include: { productionOrder: { select: { orderNo: true, salesOrderLine: { select: { salesOrder: { select: { projectId: true } } } } } } }, take: 60 }),
    ]);
    return { events, ready };
  }
}
