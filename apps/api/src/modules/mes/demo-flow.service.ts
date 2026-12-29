import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { promises as fs } from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import type { Department, Prisma, UserRole, WiringCircuitType } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { resolveRolePermissions } from '../../common/rbac/permission-cache';
import type { Actor } from './common';
import { PrepService } from './prep.service';
import { ProductionService } from './production.service';
import { FloorService, IQI_CHECKLIST } from './floor.service';
import { TestService } from './test.service';
import { ShippingService } from './shipping.service';
import { SafetyService } from './safety.service';
import { ScheduleService } from './schedule.service';
import { ErpService, type ErpWorkOrderFeed } from './erp.service';
import { CopperService } from './copper.service';
import { guideMediaDir } from '../setup/library/load-guides';
import { loadDemoCases } from '../setup/library/demo-cases';
import { type Iv, merge, intersect, subtract, minutesOf } from './oee.calc';
import { GuideService } from './guide.service';
import { samplePhoto } from '../setup/library/load-guides';

const PIN = process.env.SEED_PIN ?? '1234';
const DAY = 86400000;

/**
 * The rest of the plant's work in progress (plant load): five more jobs standing
 * at different points of the route, so every bay has units, crews and steps in
 * work. `until` is the last finished routing operation of a unit, `run` the
 * operations left running with a person booked on them, `then` what follows.
 */
type LoadUnit = {
  until: number; run?: number[]; then?: 'iqi' | 'fat' | 'packed' | 'packing';
  /** Busbar set of a unit that has not reached busbar installation (PX-01) yet: fabrication steps finished in the copper shop, and whether the next one is running. */
  cu?: { done: number; run?: boolean };
};
const PLANT_LOAD: Array<{ job: string; proj: string; title: string; tag: string; startIn: number; priority: number; units: LoadUnit[] }> = [
  // FAT passed, in packing at dispatch
  { job: '12552', proj: 'G26-007', title: 'Job 12552: ring main substation, feeder sections', tag: 'G26-007-SG-11', startIn: -19, priority: 1, units: [{ until: 270, then: 'packed' }, { until: 270, then: 'packing' }] },
  // integrated inspection passed, FAT-1 running with the customer
  { job: '12558', proj: 'G26-002', title: 'Job 12558: industrial substation, bus section', tag: 'G26-002-SG-12', startIn: -15, priority: 1, units: [{ until: 270, then: 'fat' }, { until: 270, then: 'fat' }] },
  // final assembly in Bay D: interconnection wiring, final mechanical work, CTs
  { job: '12571', proj: 'G26-009', title: 'Job 12571: 11 kV line-up, incomers', tag: 'G26-009-SG-32', startIn: -11, priority: 2, units: [{ until: 190, run: [200] }, { until: 230, run: [240] }, { until: 100, run: [110] }] },
  // device mounting and wiring in Bay B
  { job: '12583', proj: 'G26-004', title: 'Job 12583: water plant feeders, phase 2', tag: 'G26-004-SG-22', startIn: -7, priority: 2, units: [{ until: 150, run: [160] }, { until: 140, run: [150] }, { until: 120, run: [130] }] },
  // mechanical assembly in Bay C; the last unit is released and waits for its crew
  { job: '12590', proj: 'G26-002', title: 'Job 12590: industrial substation, outgoing feeders', tag: 'G26-002-SG-13', startIn: -3, priority: 3, units: [{ until: 60, run: [70], cu: { done: 7, run: true } }, { until: 30, run: [40], cu: { done: 4 } }, { until: 10, run: [20], cu: { done: 3 } }, { until: 0, cu: { done: 0 } }] },
];
/** Who works on the plant-load units, by the skill a step needs (qualified people of the demo plant). */
const LOAD_CREW: Record<string, string[]> = {
  MECH_ASSY: ['E-1014', 'E-1028', 'E-1015', 'E-1020', 'E-1029'],
  BUSBAR_TORQUE: ['E-1012', 'E-1013', 'E-1027', 'E-1026'],
  DEVICE_MOUNT: ['E-1009', 'E-1022', 'E-1002'],
  LV_WIRING: ['E-1011', 'E-1030', 'E-1008', 'E-1010', 'E-1009'],
};
/** The copper bar delivery the plant-load busbar sets are cut from (100 x 10 mm bars, with the mill's heat number). */
const LOAD_COPPER = { itemNo: 'CU-10010', lotNo: 'L-2317', heatNo: 'HT-88602', metres: 200, location: 'WH-B01' };
/** PX-01, busbar installation: a unit past this step has its busbar set from the copper shop. */
const BUSBAR_INSTALL_OP = 100;

type CompletedOp = Prisma.PanelOperationGetPayload<{ include: { stage: { select: { code: true } }; operationLabours: { select: { employeeId: true } } } }>;

/**
 * Demo flow for the MV switchgear sample plant.
 *
 * After the demo seed, the live jobs sit at "waiting for preparation". On the
 * first start of the API this service moves them through the real workflows,
 * as the people of the client's process would (material planner, warehouse,
 * supervisors, operators, quality, FAT, shipping), so every board has live
 * work and every rule has been exercised once:
 *
 * - Job 12566: both units built, inspected and through FAT-1; item 001 is in
 *   shipping preparation, item 002 has an open FAT finding for corrective action.
 * - Job 12579 item 001: released with customer tag G26-009-SG-301; power cell
 *   approved, LV compartment waiting for supervisor approval, front line running.
 * - Job 12579 item 002: Short Material Report with a Kanban action and ETA.
 * - Job 12579 item 003: production package waiting for the supervisor's review.
 *
 * It runs once (it only acts on job 12566 while it still waits for preparation),
 * and never when DEMO_FLOW=off. Timestamps of the finished work are then spread
 * over the previous working days so the shift and KPI figures stay realistic.
 */
@Injectable()
export class DemoFlowService implements OnApplicationBootstrap {
  private readonly log = new Logger('DemoFlow');
  private actors = new Map<string, Actor>();
  private failures: string[] = [];
  /** Copper work orders the plant load took through the copper shop, with the unit each set is for. */
  private cuSets: Array<{ cwoId: string; panelId: string }> = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly prep: PrepService,
    private readonly production: ProductionService,
    private readonly floor: FloorService,
    private readonly test: TestService,
    private readonly shipping: ShippingService,
    private readonly safety: SafetyService,
    private readonly schedule: ScheduleService,
    private readonly guides: GuideService,
    private readonly erp: ErpService,
    private readonly copper: CopperService,
  ) {}

  onApplicationBootstrap() {
    if ((process.env.DEMO_FLOW ?? 'on').toLowerCase() === 'off') return;
    // After the flow, one pulse at once: a restart in the middle of the shift brings the floor up without waiting for the next tick.
    setTimeout(() => void this.runIfPending().then(() => this.shiftPulse()).catch((e) => this.log.error(`Demo flow stopped: ${e?.message ?? e}`)), 1500);
  }

  /**
   * True while the first-boot flow is still writing the demo plant. The five-minute pulse
   * waits for it: a tick that falls inside the flow would move a floor that is only half
   * loaded (a machine whose breakdown is not recorded yet, an operator not prepared yet).
   */
  private loading = false;

  async runIfPending() {
    const demo = await this.prisma.productionOrder.findFirst({ where: { orderNo: 'WO-12566-001' }, select: { factoryId: true, prepStatus: true } });
    if (!demo) return { ran: false };
    const factoryId = demo.factoryId;
    const story = demo.prepStatus === 'PENDING_PREPARATION';
    // The plant load is added once, also to a demo plant seeded by an earlier version (DEMO_PLANT_LOAD=off skips it).
    const load = (process.env.DEMO_PLANT_LOAD ?? 'on').toLowerCase() !== 'off'
      && !(await this.prisma.productionOrder.findFirst({ where: { factoryId, jobNo: PLANT_LOAD[0].job }, select: { id: true } }));
    if (!story && !load) return { ran: false };
    this.loading = true;
    try {
      return await this.load(factoryId, story, load);
    } finally {
      this.loading = false;
    }
  }

  private async load(factoryId: string, story: boolean, load: boolean) {
    const t0 = Date.now();
    await this.loadActors();
    const panels: string[] = [];
    if (story) {
      this.log.log('Moving the MV demo jobs through the client workflow...');
      panels.push(...await this.storyJobs(factoryId));
    }
    if (load) {
      this.log.log('Loading the plant: five more jobs across the bays, test and dispatch...');
      panels.push(...await this.plantLoad(factoryId));
    }
    await this.spreadTimes(panels);
    await this.retimeCopper();
    await this.planCopperDays(factoryId, Date.now() - 45 * DAY, Date.now());
    await this.trimIdleAttendance(factoryId, Date.now() - 12 * DAY);
    await this.giveNextTasks(factoryId);
    // what waits for a person when the plant is opened: quality cases, camera results and their sample clips
    await this.step('Waiting cases', async () => {
      const added = await loadDemoCases(this.prisma, factoryId);
      if (added.length) this.log.log(`Waiting for a person: ${added.join(', ')}`);
    });
    this.log.log(`Demo flow done in ${Math.round((Date.now() - t0) / 1000)} s${this.failures.length ? `; ${this.failures.length} step(s) failed: ${this.failures.join(' | ')}` : ''}`);
    return { ran: true, failures: this.failures };
  }

  /** The two story jobs (12566 and 12579); returns the units whose finished work is then spread over the past days. */
  private async storyJobs(factoryId: string): Promise<string[]> {
    const o = async (no: string) => this.prisma.productionOrder.findFirstOrThrow({ where: { factoryId, orderNo: no } });

    // ── Job 12566: full build, IQI, FAT-1
    const a1 = await o('WO-12566-001');
    const a2 = await o('WO-12566-002');
    for (const ord of [a1, a2]) await this.prepare(ord.id, 'all');
    const p1 = await this.panelOf(a1.id);
    const p2 = await this.panelOf(a2.id);
    await this.step('customer tag 12566M001', () => this.floor.customerTag(this.as('qc.inspector'), p1, { tag: 'G26-007-SG-103' }));
    await this.step('customer tag 12566M002', () => this.floor.customerTag(this.as('qc.inspector'), p2, { tag: 'G26-007-SG-104' }));
    for (const p of [p1, p2]) await this.build(p, 270);
    for (const p of [p1, p2]) await this.iqi(p);
    const project = await this.prisma.panelUnit.findUniqueOrThrow({ where: { id: p1 }, include: { productionOrder: { include: { salesOrderLine: { include: { salesOrder: true } } } } } });
    const fat = await this.step('FAT-1 schedule', () => this.test.scheduleFat(this.as('quality.engineer'), { projectId: project.productionOrder.salesOrderLine.salesOrder.projectId, panelIds: [p1, p2], scheduledAt: new Date().toISOString(), customerWitness: 'Eng. Saad Al-Harbi (utility inspector)', leadId: this.as('quality.engineer').id }));
    if (fat) {
      await this.step('FAT-1 start', () => this.test.startFat(this.as('quality.engineer'), fat.id));
      await this.fatTests([p1, p2]);
      await this.step('FAT-1 result 001', () => this.test.fatResult(this.as('quality.engineer'), fat.id, { panelId: p1, result: 'PASS' }));
      await this.step('FAT-1 result 002', () => this.test.fatResult(this.as('quality.engineer'), fat.id, { panelId: p2, result: 'PASS' }));
      await this.step('FAT-1 finding', () => this.test.punch(this.as('quality.engineer'), fat.id, { panelId: p2, description: 'Relay -K1 setting group 2 differs from the approved settings sheet', category: 'B', department: 'ELECTRICAL', ownerId: this.as('elec.leader').id }));
      await this.step('FAT-1 close', () => this.test.closeFat(this.as('quality.engineer'), fat.id, { witness: 'Eng. Saad Al-Harbi (utility inspector)', minutes: 'Unit 001 accepted. Unit 002: one finding for corrective action before FAT-2.', pin: PIN, customerAccepted: false }));
    }
    // SH-01..SH-03 started on the accepted unit.
    const ship = await this.step('shipping open 12566M001', () => this.shipping.open(this.as('logistics'), p1, {}));
    if (ship) {
      const prep = await this.prisma.shippingPrep.findUnique({ where: { panelId: p1 }, include: { shippingKitItems: true } });
      if (prep) {
        await this.step('remove temporary connections', () => this.shipping.removeTemporary(this.as('operator1'), prep.id));
        for (const k of prep.shippingKitItems.filter((x) => ['FASTENING_FORMS', 'PACKING_LIST', 'QUALITY_DOCUMENTS'].includes(x.type))) await this.step(`kit ${k.type}`, () => this.shipping.kitItem(this.as('logistics'), k.id, { present: true }));
        await this.step('start packing', () => this.shipping.startPacking(this.as('logistics'), prep.id));
      }
    }

    // ── Job 12579 item 001: released; PCA and LVC approved (LVC-09 released it to
    // electrical), front line complete and waiting for approval, EA-03 running.
    const b1 = await o('WO-12579-001');
    await this.prepare(b1.id, 'all');
    const q1 = await this.panelOf(b1.id);
    await this.step('customer tag 12579M001', () => this.floor.customerTag(this.as('qc.inspector'), q1, { tag: 'G26-009-SG-301' }));
    await this.build(q1, 90, { leavePending: [90] });
    const ea = await this.prisma.panelOperation.findFirst({ where: { panelId: q1, opNo: 130 } });
    if (ea?.status === 'READY') {
      await this.precheck('operator1', q1, 'ELECTRICAL');
      await this.step('start EA-03', () => this.production.start(this.as('operator1'), ea.id, {}));
    }
    await this.step('snag on 12579M001', () => this.floor.snag(this.as('mech.leader'), { panelId: q1, department: 'MECHANICAL', description: 'Gland plate bolt missing on LV box (found at LVC-05)', category: 'B', ownerId: this.as('operator3').id }));

    // ── Job 12579 item 002: shortage of surge arresters; Kanban with ETA
    const b2 = await o('WO-12579-002');
    await this.prepare(b2.id, 'short');
    const short = await this.prisma.shortageItem.findFirst({ where: { productionOrderId: b2.id, status: 'OPEN' } });
    if (short) await this.step('plan shortage', () => this.prep.planShortage(this.as('material.planner'), short.id, { replenishment: 'KANBAN', ref: 'KB-2231', eta: new Date(Date.now() + 3 * DAY).toISOString(), note: 'Kanban replenishment from the regional distributor' }));

    // ── Job 12579 item 003: package built, waiting for the supervisor's review
    const b3 = await o('WO-12579-003');
    await this.step('intake 12579-003', () => this.prep.intake(this.as('material.planner'), b3.id));

    // ── shift handover from the mechanical day shift
    await this.step('shift handover', () => this.floor.handover(this.as('mech.leader'), {
      department: 'MECHANICAL', fromShift: 'Day 07:00-17:00', toShift: 'Day 07:00-17:00 (next day)', summary: '12579M001 front line in progress; LV compartment waiting for approval',
      safetyNotes: 'Crane CR-BAYD-01 inspection due this week', items: [{ kind: 'OUTSTANDING', description: 'Finish AFL-03 on 12579M001', panelId: q1 }, { kind: 'ISSUE', description: 'Gland plate bolt missing (snag)', panelId: q1 }],
    }));

    return [p1, p2, q1];
  }

  // ═════════════════════════════════════════════════════════ plant load

  /**
   * Five more jobs arrive from ERP through INT-001 and are taken through the
   * same workflows to different points of the route: mechanical assembly in
   * Bay C, device mounting and wiring in Bay B, final assembly in Bay D, a
   * FAT-1 running with the customer, and two units in packing at dispatch.
   * The serialised devices they need are received into stock first.
   */
  private async plantLoad(factoryId: string): Promise<string[]> {
    const planner = this.as('master.planner');
    const total = PLANT_LOAD.reduce((n, j) => n + j.units.length, 0);
    await this.step('plant load stock', () => this.receiveStock(factoryId, total + 4));
    const emp = new Map((await this.prisma.employee.findMany({ where: { factoryId, isActive: true }, select: { id: true, employeeNo: true } })).map((e) => [e.employeeNo, e.id]));
    const busy = new Set((await this.prisma.operationLabour.findMany({ where: { factoryId, endAt: null }, select: { employeeId: true } })).map((l) => l.employeeId));
    let turn = 0;
    /** The crew member for a step of unit `n`; for a step left running, someone not on another step. */
    const crewFor = (n: number) => (skill: string | null, running: boolean) => {
      const ids = (LOAD_CREW[skill ?? ''] ?? []).map((no) => emp.get(no)).filter((x): x is string => !!x);
      if (!ids.length) return undefined;
      if (!running) return ids[n % ids.length];
      const free = ids.find((id) => !busy.has(id));
      if (free) busy.add(free);
      return free;
    };
    // The busbar sets below were made on earlier days: a machine that is down today was running then.
    const stopped = await this.prisma.machine.findMany({ where: { factoryId, department: 'COPPER', status: { in: ['DOWN', 'MAINTENANCE'] } }, select: { id: true, status: true } });
    if (stopped.length) await this.prisma.machine.updateMany({ where: { id: { in: stopped.map((m) => m.id) } }, data: { status: 'IDLE' } });
    const panels: string[] = [];
    for (const j of PLANT_LOAD) {
      const feed = await this.step(`ERP feed ${j.job}`, () => this.loadFeed(j));
      if (!feed) continue;
      const got = await this.step(`ERP release ${j.job}`, () => this.erp.inbound(planner, feed));
      if (!got || got.duplicate) continue;
      const mine: string[] = [];
      for (const [k, u] of j.units.entries()) {
        const order = await this.prisma.productionOrder.findFirst({ where: { factoryId, orderNo: `WO-${j.job}-${feed.items[k].itemNo}` } });
        if (!order) continue;
        await this.prepare(order.id, 'all');
        const panel = await this.prisma.panelUnit.findFirst({ where: { productionOrderId: order.id } });
        if (!panel) continue;
        const crew = crewFor(turn++);
        await this.step(`customer tag ${panel.serialNo}`, () => this.floor.customerTag(this.as('qc.inspector'), panel.id, { tag: feed.items[k].tag }));
        await this.copperSet(factoryId, order.id, panel.id, turn, u.until >= BUSBAR_INSTALL_OP ? 'closed' : u.cu ?? { done: 0 });
        if (u.until > 0) await this.build(panel.id, u.until, { crew: (skill) => crew(skill, false) });
        for (const opNo of u.run ?? []) await this.startOnly(panel.id, opNo, (skill) => crew(skill, true));
        if (u.then) await this.iqi(panel.id);
        mine.push(panel.id);
      }
      panels.push(...mine);
      const then = j.units[0].then;
      if (then === 'fat') await this.fatRunning(j.job, mine);
      if (then === 'packed' || then === 'packing') await this.fatPassedAndPacking(j.job, mine, j.units.map((u) => u.then === 'packed'));
    }
    // Machine states as they are now: stopped machines stay stopped, a machine with a step in work is running.
    const running = new Set((await this.prisma.copperOperation.findMany({ where: { factoryId, status: 'IN_PROGRESS', machineId: { not: null } }, select: { machineId: true } })).map((o) => o.machineId!));
    for (const m of await this.prisma.machine.findMany({ where: { factoryId, department: 'COPPER', status: { in: ['RUNNING', 'IDLE'] } }, select: { id: true, status: true } })) {
      const was = stopped.find((x) => x.id === m.id)?.status;
      const status = was ?? (running.has(m.id) ? 'RUNNING' : 'IDLE');
      if (status !== m.status) await this.prisma.machine.update({ where: { id: m.id }, data: { status } });
    }
    return panels;
  }

  /**
   * The busbar set of one unit in the copper shop (CS-02..CS-19, BB-01..BB-09):
   * drawing checked, bars issued in bar length and the heat number verified,
   * then the fabrication steps with their measured values. A set a unit already
   * has installed goes on through inspection, packing and the hand-over to the
   * bay; a set still in work stops at its point of the route.
   */
  private async copperSet(factoryId: string, orderId: string, panelId: string, n: number, plan: 'closed' | { done: number; run?: boolean }) {
    const w = await this.prisma.copperWorkOrder.findFirst({ where: { factoryId, productionOrderId: orderId, status: 'RECEIVED' }, include: { copperOperations: { orderBy: { seq: 'asc' } } } });
    if (!w) return;
    const sup = this.as('copper.supervisor');
    // The set left running is with the second copper operator; the first is on the punching machine.
    const op = this.as(plan !== 'closed' && plan.run ? 'operator4' : n % 2 ? 'operator4' : 'operator2');
    const length = w.requiredLengthMm ?? w.quantity * 980;
    if (!(await this.step(`${w.cwoNo} drawing`, () => this.copper.checkDrawing(sup, w.id)))) return;
    const req = await this.step(`${w.cwoNo} material`, () => this.copper.requestMaterial(sup, w.id));
    if (!req || req.short) return;
    this.cuSets.push({ cwoId: w.id, panelId });
    const issue = await this.step(`${w.cwoNo} issue`, () => this.copper.issueMaterial(this.as('storekeeper'), w.id, { code: LOAD_COPPER.lotNo, lengthMm: length + 200, barCount: Math.ceil(length / 4000) }));
    if (!issue) return;
    if (!(await this.step(`${w.cwoNo} heat number`, () => this.copper.verifyHeat(op, issue.id, { heatNo: LOAD_COPPER.heatNo })))) return;
    // CO-01, OP-02..OP-04: drawing reviewed, calibrated gauges verified, safety acknowledged.
    await this.step(`${w.cwoNo} drawing review`, () => this.floor.reviewDocs(op, { cwoId: w.id }));
    const gauges = (await this.prisma.tool.findMany({ where: { factoryId, assetNo: { in: ['VC-0320', 'PG-0321', 'TG-0322'] } }, select: { id: true } })).map((t) => t.id);
    await this.step(`${w.cwoNo} gauges`, () => this.floor.verifyTools(op, { cwoId: w.id, toolIds: gauges }));
    const ready = await this.step(`${w.cwoNo} precheck`, () => this.floor.precheck(op, { cwoId: w.id }));
    await this.step(`${w.cwoNo} safety`, () => this.floor.acknowledge(op, { cwoId: w.id, noticeIds: (ready?.notices ?? []).map((x) => x.id) }));
    const fab = w.copperOperations.filter((o) => !['INSPECT', 'PACK', 'TRANSFER'].includes(o.type));
    const closed = plan === 'closed';
    const finish = closed ? fab.length : Math.min(plan.done, fab.length);
    for (const [i, o] of fab.entries()) {
      const run = i === finish && !closed && !!plan.run;
      if (i >= finish && !run) break;
      if (!(await this.step(`${w.cwoNo} start ${o.clientStep}`, () => this.copper.startOp(op, o.id, {})))) return;
      if (run) return;
      // Measured against the drawing: inside the tolerance, not on the nominal value every time.
      const measured: Record<string, number> = {};
      for (const [k, spec] of Object.entries((o.parameters ?? {}) as Record<string, { nominal?: number; tol?: number }>)) {
        if (spec?.nominal != null) measured[k] = Math.round((spec.nominal + (spec.tol ?? 0) * (((n + i) % 5) - 2) * 0.2) * 10) / 10;
      }
      if (!(await this.step(`${w.cwoNo} complete ${o.clientStep}`, () => this.copper.completeOp(op, o.id, { qtyDone: o.qtyPlanned, qtyRejected: 0, measured })))) return;
    }
    if (!closed) return;
    const checks = [['DIM', 'Dimensions against drawing'], ['HOLES', 'Hole pattern'], ['BEND', 'Bend angles'], ['PLATING', 'Plating thickness and finish'], ['VISUAL', 'Visual: burrs, scratches']].map(([key, label]) => ({ key, label, result: 'PASS' as const }));
    if (!(await this.step(`${w.cwoNo} inspection`, () => this.copper.inspect(this.as('qc.inspector'), w.id, { result: 'PASS', checks, pin: PIN })))) return;
    await this.step(`${w.cwoNo} pack`, () => this.copper.pack(op, w.id));
    const bay = await this.prisma.area.findFirst({ where: { factoryId, type: 'FINAL_ASSEMBLY' }, select: { id: true } });
    if (!(await this.step(`${w.cwoNo} transfer`, () => this.copper.transfer(op, w.id, bay ? { toAreaId: bay.id } : {})))) return;
    await this.step(`${w.cwoNo} received in the bay`, () => this.copper.receive(this.as('mech.leader'), w.id));
  }

  /** The ERP message of a plant-load job: the engineering package of the product family, one item per unit. */
  private async loadFeed(j: (typeof PLANT_LOAD)[number]): Promise<ErpWorkOrderFeed> {
    const sample = await this.erp.sample(this.as('master.planner'), j.proj);
    const tpl = sample.items[sample.items.length - 1];
    const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
    return {
      jobNo: j.job, projectCode: j.proj, title: j.title, priority: j.priority,
      edcSteelParts: at(j.startIn - 2), etaPurchased: at(j.startIn - 1), requiredDate: at(j.startIn + 24),
      items: j.units.map((_, k) => {
        const itemNo = String(k + 1).padStart(3, '0');
        const tag = `${j.tag}${k + 1}`;
        return {
          ...tpl, itemNo, tag, orderType: 'COMBINED' as const,
          plannedStart: at(j.startIn + k * 0.5), plannedEnd: at(j.startIn + 21 + k * 0.5),
          busbar: { ...tpl.busbar, drawingControlNo: `DCN-${j.job}-${itemNo}-BB1`, finish: 'TIN' },
          documents: tpl.documents.map((d) => ({ ...d, docNo: d.docNo.replace(`${sample.jobNo}-${tpl.itemNo}-`, `${j.job}-${itemNo}-`), title: d.title.split(tpl.tag).join(tag), titleAr: d.titleAr?.split(tpl.tag).join(tag) })),
          nameplates: tpl.nameplates.map((n) => ({ ...n, textEn: n.textEn.split(tpl.tag).join(tag) })),
        };
      }),
    };
  }

  /**
   * A delivery of the serialised MV devices and CTs for `units` more units, with the
   * supplier's certificate of conformity, plus the steel sets from the Steel Center.
   */
  private async receiveStock(factoryId: string, units: number) {
    if (await this.prisma.certificate.findFirst({ where: { factoryId, certNo: { startsWith: 'COC-PL-' } }, select: { id: true } })) return;
    const loc = new Map((await this.prisma.inventoryLocation.findMany({ where: { factoryId }, select: { id: true, code: true } })).map((l) => [l.code, l.id]));
    const supplierId = (await this.prisma.inventoryUnit.findFirst({ where: { factoryId, item: { itemNo: 'VCB-1250' }, supplierId: { not: null } }, select: { supplierId: true } }))?.supplierId ?? null;
    const tagger = this.as('warehouse.coordinator').id;
    const serialised: Array<[string, string, number, string]> = [['VCB-1250', 'VD4-', 1, 'WH-A01'], ['ES-12', 'EK6-', 1, 'WH-A01'], ['RLY-615', 'REF615-M', 1, 'WH-A02'], ['PM-5560', 'PM55-M', 1, 'WH-A02'], ['CT-MV600', 'CTW-', 3, 'WH-A02']];
    for (const [itemNo, prefix, perUnit, location] of serialised) {
      const item = await this.prisma.item.findFirst({ where: { factoryId, itemNo }, select: { id: true } });
      if (!item) continue;
      const coc = await this.prisma.certificate.create({ data: { factoryId, type: 'COC', certNo: `COC-PL-${itemNo}`, issuer: 'Supplier QA', issuedAt: new Date(Date.now() - 12 * DAY), supplierId } });
      for (let i = 1; i <= units * perUnit; i++) {
        const ct = prefix.startsWith('CTW');
        const unit = await this.prisma.inventoryUnit.create({ data: { factoryId, itemId: item.id, serialNo: `${prefix}${String(2000 + i).padStart(5, '0')}`, quantity: '1', remainingQty: '1', status: 'AVAILABLE', iqcStatus: 'PASSED', locationId: loc.get(location) ?? null, supplierId, tagPrintedAt: ct ? new Date(Date.now() - 4 * DAY) : null, tagPrintedById: ct ? tagger : null } });
        await this.prisma.inventoryUnitCertificate.create({ data: { inventoryUnitId: unit.id, certificateId: coc.id } });
      }
    }
    const bar = await this.prisma.item.findFirst({ where: { factoryId, itemNo: LOAD_COPPER.itemNo }, select: { id: true } });
    if (bar && !(await this.prisma.inventoryUnit.findFirst({ where: { factoryId, lotNo: LOAD_COPPER.lotNo }, select: { id: true } }))) {
      const mill = await this.prisma.certificate.create({ data: { factoryId, type: 'MILL_CERT', certNo: `MTC-${LOAD_COPPER.heatNo}`, issuer: 'Copper mill QA', issuedAt: new Date(Date.now() - 20 * DAY) } });
      const lot = await this.prisma.inventoryUnit.create({ data: { factoryId, itemId: bar.id, lotNo: LOAD_COPPER.lotNo, heatNo: LOAD_COPPER.heatNo, quantity: String(LOAD_COPPER.metres), remainingQty: String(LOAD_COPPER.metres), status: 'AVAILABLE', iqcStatus: 'PASSED', locationId: loc.get(LOAD_COPPER.location) ?? null } });
      await this.prisma.inventoryUnitCertificate.create({ data: { inventoryUnitId: lot.id, certificateId: mill.id } });
    }
    for (const [itemNo, perUnit, location] of [['ST-PC-800', 1, 'LS-C'], ['ST-LV-800', 1, 'LS-C'], ['ST-FL-800', 1, 'LS-C'], ['ST-DR-800', 1, 'LS-C'], ['INS-12', 9, 'WH-C01'], ['PP-24', 1, 'WH-C01'], ['NP-SET', 1, 'WH-C01']] as Array<[string, number, string]>) {
      const item = await this.prisma.item.findFirst({ where: { factoryId, itemNo }, select: { id: true } });
      if (!item) continue;
      const lotNo = `LOT-${itemNo}-02`;
      if (await this.prisma.inventoryUnit.findFirst({ where: { factoryId, itemId: item.id, lotNo }, select: { id: true } })) continue;
      await this.prisma.inventoryUnit.create({ data: { factoryId, itemId: item.id, lotNo, quantity: String(units * perUnit), remainingQty: String(units * perUnit), status: 'AVAILABLE', iqcStatus: 'PASSED', locationId: loc.get(location) ?? null } });
    }
  }

  /** Start one step and leave it running, with the crew member booked on it. */
  private async startOnly(panelId: string, opNo: number, crew: (skill: string | null) => string | undefined) {
    const op = await this.prisma.panelOperation.findFirst({ where: { panelId, opNo, status: 'READY' }, include: { panel: { select: { serialNo: true } }, routingOperation: { select: { skill: { select: { code: true } } } } } });
    if (!op) return;
    const who = this.performer(op.department, op.clientStep ?? '');
    await this.precheck(who, panelId, op.department);
    const employeeId = crew(op.routingOperation.skill?.code ?? null);
    await this.step(`${op.panel.serialNo} start ${op.clientStep}`, () => this.production.start(this.as(who), op.id, employeeId ? { employeeId } : {}));
  }

  /** FAT-1 with the customer in the FAT area: the first unit has had its witnessed tests, the rest wait. */
  private async fatRunning(job: string, panelIds: string[]) {
    if (!panelIds.length) return;
    const qe = this.as('quality.engineer');
    const projectId = await this.projectOf(panelIds[0]);
    const fat = await this.step(`FAT-1 schedule ${job}`, () => this.test.scheduleFat(qe, { projectId, panelIds, scheduledAt: new Date().toISOString(), customerWitness: 'Eng. Turki Al-Shehri (customer engineer)', leadId: qe.id }));
    if (!fat) return;
    await this.step(`FAT-1 start ${job}`, () => this.test.startFat(qe, fat.id));
    await this.fatTests([panelIds[0]], job);
    await this.step(`FAT-1 result ${job}`, () => this.test.fatResult(qe, fat.id, { panelId: panelIds[0], result: 'PASS' }));
  }

  /** FAT-1 passed and accepted; the units are in shipping preparation, `packed[i]` says whose packing is finished. */
  private async fatPassedAndPacking(job: string, panelIds: string[], packed: boolean[]) {
    if (!panelIds.length) return;
    const qe = this.as('quality.engineer');
    const projectId = await this.projectOf(panelIds[0]);
    const fat = await this.step(`FAT-1 schedule ${job}`, () => this.test.scheduleFat(qe, { projectId, panelIds, scheduledAt: new Date().toISOString(), customerWitness: 'Eng. Saad Al-Harbi (utility inspector)', leadId: qe.id }));
    if (!fat) return;
    await this.step(`FAT-1 start ${job}`, () => this.test.startFat(qe, fat.id));
    await this.fatTests(panelIds, job);
    for (const p of panelIds) await this.step(`FAT-1 result ${job}`, () => this.test.fatResult(qe, fat.id, { panelId: p, result: 'PASS' }));
    await this.step(`FAT-1 close ${job}`, () => this.test.closeFat(qe, fat.id, { witness: 'Eng. Saad Al-Harbi (utility inspector)', minutes: 'All units accepted without findings.', pin: PIN, customerAccepted: true }));
    for (const [i, p] of panelIds.entries()) {
      const opened = await this.step(`shipping open ${job}`, () => this.shipping.open(this.as('logistics'), p, {}));
      if (!opened) continue;
      const prep = await this.prisma.shippingPrep.findUnique({ where: { panelId: p }, include: { shippingKitItems: true } });
      if (!prep) continue;
      await this.step(`remove temporary connections ${job}`, () => this.shipping.removeTemporary(this.as('operator1'), prep.id));
      for (const k of prep.shippingKitItems.filter((x) => packed[i] || ['FASTENING_FORMS', 'PACKING_LIST'].includes(x.type))) await this.step(`kit ${k.type}`, () => this.shipping.kitItem(this.as('logistics'), k.id, { present: true }));
      await this.step(`start packing ${job}`, () => this.shipping.startPacking(this.as('logistics'), prep.id));
      if (packed[i]) await this.step(`packing complete ${job}`, () => this.shipping.completePacking(this.as('logistics'), prep.id, { packedCorrectly: true }));
    }
  }

  private async projectOf(panelId: string) {
    const p = await this.prisma.panelUnit.findUniqueOrThrow({ where: { id: panelId }, include: { productionOrder: { include: { salesOrderLine: { include: { salesOrder: true } } } } } });
    return p.productionOrder.salesOrderLine.salesOrder.projectId;
  }

  // ═════════════════════════════════════════════════════════ steps

  /** PP-01..PP-11 for one order. */
  private async prepare(orderId: string, mode: 'all' | 'short') {
    const ord = await this.prisma.productionOrder.findUniqueOrThrow({ where: { id: orderId } });
    await this.step(`intake ${ord.orderNo}`, () => this.prep.intake(this.as('material.planner'), orderId));
    await this.step(`package review ${ord.orderNo}`, () => this.prep.reviewPackage(this.as('supervisor'), orderId, { decision: 'APPROVE', pin: PIN }));
    const reqs = await this.prisma.materialRequest.findMany({ where: { productionOrderId: orderId }, include: { materialRequestLines: { include: { item: true } } } });
    for (const r of reqs) {
      for (const l of r.materialRequestLines) {
        const shortHere = mode === 'short' && l.item.itemNo === 'SA-12';
        await this.step(`availability ${l.item.itemNo}`, () => this.prep.updateLine(this.as('warehouse.coordinator'), l.id, shortHere ? { availability: 'PARTIAL', confirmedQty: 1, storageLocation: 'WH-A01' } : { availability: 'AVAILABLE', storageLocation: r.warehouse === 'STEEL' ? 'LS-C' : 'WH-A01' }));
      }
      await this.step(`confirm ${r.mrNo}`, () => this.prep.confirmRequest(this.as('warehouse.coordinator'), r.id));
    }
    if (mode === 'all') {
      await this.step(`readiness approval ${ord.orderNo}`, () => this.prep.approve(this.as('supervisor'), orderId, { pin: PIN, note: 'Material, manpower and priority reviewed' }, (u, id) => this.production.release(u, id)));
    }
  }

  /** Run the routing of one unit up to (and including) operation `until`. */
  private async build(panelId: string, until: number, opts: { leavePending?: number[]; crew?: (skill: string | null) => string | undefined } = {}) {
    const panel = await this.prisma.panelUnit.findUniqueOrThrow({ where: { id: panelId } });
    const ready = new Set<string>();
    for (let guard = 0; guard < 80; guard++) {
      const op = await this.prisma.panelOperation.findFirst({ where: { panelId, status: 'READY', opNo: { lte: until } }, orderBy: { opNo: 'asc' }, include: { routingOperation: { select: { skill: { select: { code: true } } } } } });
      if (!op) break;
      const who = this.performer(op.department, op.clientStep ?? '');
      if (!ready.has(who)) { await this.precheck(who, panelId, op.department); ready.add(who); }
      // The terminal is the operator's; the time is booked on the crew member who does the step.
      const employeeId = opts.crew?.(op.routingOperation.skill?.code ?? null);
      const started = await this.step(`${panel.serialNo} start ${op.clientStep}`, () => this.production.start(this.as(who), op.id, employeeId ? { employeeId } : {}));
      if (!started) break;
      await this.evidence(who, panelId, op.id, op.clientStep ?? '');
      const done = await this.step(`${panel.serialNo} complete ${op.clientStep}`, () => this.production.complete(this.as(who), op.id));
      if (!done) break;
      const after = await this.prisma.panelOperation.findUniqueOrThrow({ where: { id: op.id } });
      if (after.approvalStatus === 'PENDING' && !opts.leavePending?.includes(op.opNo)) {
        const approver = op.department === 'MECHANICAL' ? 'mech.leader' : 'supervisor';
        await this.step(`${panel.serialNo} approve ${op.clientStep}`, () => this.floor.approve(this.as(approver), op.id, { approve: true, pin: PIN, note: 'CTQs verified, stage released' }));
      }
    }
  }

  /** OP-01..OP-04: documents reviewed, calibrated tools verified, safety acknowledged. */
  private async precheck(login: string, panelId: string, dept: Department | null) {
    const u = this.as(login);
    await this.step(`${login} docs`, () => this.floor.reviewDocs(u, { panelId }));
    const tools = dept === 'ELECTRICAL' ? ['CR-0310', 'MM-0312', 'TW-0311'] : ['TW-0301', 'TW-0303'];
    const ids = (await this.prisma.tool.findMany({ where: { assetNo: { in: tools } } })).map((t) => t.id);
    await this.step(`${login} tools`, () => this.floor.verifyTools(u, { panelId, toolIds: ids }));
    const status = await this.floor.precheck(u, { panelId });
    await this.step(`${login} safety`, () => this.floor.acknowledge(u, { panelId, noticeIds: status.notices.map((n) => n.id) }));
  }

  private performer(dept: Department | null, step: string) {
    if (['PX-01', 'PX-02', 'PX-11'].includes(step)) return 'operator2';
    if (dept === 'ELECTRICAL') return step === 'ST-01' || step === 'PX-22' ? 'operator5' : 'operator1';
    return 'operator3';
  }

  /** What each client step needs recorded before it can be completed. */
  private async evidence(login: string, panelId: string, opId: string, step: string) {
    const u = this.as(login);
    const op = await this.prisma.panelOperation.findUniqueOrThrow({ where: { id: opId }, include: { routingOperation: { include: { checkpointMatrices: { include: { checkpoint: true } } } }, panel: { include: { productionOrder: true } } } });
    for (const m of op.routingOperation.checkpointMatrices) {
      const c = m.checkpoint;
      const value = c.type === 'MEASUREMENT' ? (c.unit === 'mm' ? 138 : 0.04) : c.type === 'TORQUE' ? 70 : undefined;
      await this.step(`${step} ${c.code}`, () => this.production.recordCheckpoint(u, opId, { checkpointId: c.id, valueNum: value, result: value == null ? 'PASS' : undefined }));
    }
    if (step === 'PCA-05' || step === 'EA-03') {
      const lines = await this.prisma.designBomLine.findMany({ where: { designBomId: op.panel.productionOrder.designBomId ?? '', operationCode: op.opNo, mustScan: true } });
      for (const l of lines) {
        const unit = await this.prisma.inventoryUnit.findFirst({ where: { itemId: l.itemId, status: 'AVAILABLE', serialNo: { not: null } }, orderBy: { serialNo: 'asc' } });
        if (unit) await this.step(`${step} scan ${unit.serialNo}`, () => this.production.scan(u, opId, { code: unit.serialNo!, designBomLineId: l.id }));
      }
    }
    if (step === 'PX-02') {
      const cts = await this.prisma.inventoryUnit.findMany({ where: { item: { itemNo: 'CT-MV600' }, status: 'AVAILABLE' }, orderBy: { serialNo: 'asc' }, take: 3 });
      for (const [i, ct] of cts.entries()) await this.step(`CT ${ct.serialNo}`, () => this.floor.ct(u, panelId, { position: `Feeder L${i + 1}`, ratio: '600/5-5 A', accuracyClass: '0.5 / 5P20', code: ct.serialNo!, spacingOk: true, polarityOk: true }));
    }
    if (step === 'PX-11') {
      const tool = await this.prisma.tool.findFirst({ where: { assetNo: 'TW-0301' } });
      for (let j = 1; j <= 12; j++) {
        const joint = `BB-J${String(j).padStart(2, '0')}`;
        // PX-13/PX-14: one joint below tolerance is corrected and re-torqued.
        if (j === 5) await this.step(`torque ${joint} low`, () => this.production.torque(u, opId, { jointRef: joint, targetNm: 70, actualNm: 61.5, toolId: tool?.id, checklistRef: `TQ-${j}` }));
        await this.step(`torque ${joint}`, () => this.production.torque(u, opId, { jointRef: joint, targetNm: 70, actualNm: 68.5 + (j % 4), toolId: tool?.id, checklistRef: `TQ-${j}` }));
      }
    }
    if (step === 'PX-16' || step === 'PX-19') {
      const panel = await this.prisma.panelUnit.findUniqueOrThrow({ where: { id: panelId } });
      for (const [i, ct] of (await this.prisma.ctRecord.findMany({ where: { panelId }, orderBy: { position: 'asc' } })).entries()) {
        if (step === 'PX-16') await this.step(`CT label ${i + 1}`, () => this.floor.ct(u, panelId, { id: ct.id, position: ct.position, ratio: ct.ratio, idLabel: `${panel.serialNo}-T${i + 1}`, spacingOk: true, polarityOk: true }));
        else {
          await this.step(`CT wired ${i + 1}`, () => this.floor.ct(u, panelId, { id: ct.id, position: ct.position, ratio: ct.ratio, idLabel: ct.idLabel ?? undefined, spacingOk: true, polarityOk: true, wired: true }));
          await this.step(`CT verified ${i + 1}`, () => this.floor.verifyCt(this.as('operator5'), ct.id, { result: 'PASS' }));
        }
      }
    }
    const wiring: Record<string, WiringCircuitType[]> = { 'WC-03': ['CONTROL', 'HARNESS_TOC', 'HARNESS_MOC', 'HARNESS_CT'], 'DA-03': ['DOOR', 'LIGHTING'], 'PX-08': ['INTERCONNECTION', 'FIBER', 'CAT6', 'RG58', 'ARC_FLASH', 'PATCH_PANEL'], 'PX-19': ['CT', 'GROUNDING'] };
    for (const [k, ct] of (wiring[step] ?? []).entries()) {
      await this.step(`wiring ${ct}`, () => this.production.wiringCheck(u, opId, { wireNo: `${ct.slice(0, 3)}-${String(k + 1).padStart(2, '0')}`, result: 'PASS', markerOk: true, circuitType: ct }));
    }
    if (step === 'DA-02' || step === 'PX-21' || step === 'PX-22') {
      const lines = await this.prisma.nameplateLine.findMany({ where: { OR: [{ panelId }, { productionOrderId: op.panel.productionOrderId, panelId: null }] } });
      for (const l of lines) {
        if (step === 'DA-02' && l.position === 'DOOR') await this.step(`plate ${l.designation}`, () => this.floor.nameplate(u, l.id, { action: 'INSTALL', panelId }));
        if (step === 'PX-21' && l.position !== 'DOOR') await this.step(`plate ${l.designation}`, () => this.floor.nameplate(u, l.id, { action: 'INSTALL', panelId }));
        if (step === 'PX-22') await this.step(`verify ${l.designation}`, () => this.floor.nameplate(u, l.id, { action: 'VERIFY', result: 'PASS' }));
      }
    }
    // The photos the step guide asks for (ME-16, AS-17, EL-17), taken by the operator on the step.
    const rules = await this.prisma.stepEvidenceRule.findMany({ where: { guide: { routingOperationId: op.routingOperationId }, isMandatory: true } });
    for (const r of rules) {
      const photo = await samplePhoto(step);
      for (let k = 0; photo && k < r.minCount; k++) {
        await this.step(`${step} photo ${r.code}`, () => this.guides.addEvidence(u, opId, { originalname: photo.name, mimetype: 'image/jpeg', size: photo.buffer.length, buffer: photo.buffer }, { ruleId: r.id }));
      }
    }
    if (op.isHoldPoint) await this.step(`${step} QC verify`, () => this.production.verify(this.as('qc.inspector'), opId, { pin: PIN, note: 'CTQs and traceability verified (ST-03)' }));
  }

  /** IQI-01..IQI-09 with the inspection photograph. */
  private async iqi(panelId: string) {
    const insp = await this.step('IQI start', () => this.floor.startIqi(this.as('qc.inspector'), panelId));
    if (!insp) return;
    for (const c of IQI_CHECKLIST) await this.step(`IQI ${c.key}`, () => this.floor.recordIqi(this.as('qc.inspector'), insp.id, { fieldKey: c.key, result: 'PASS', valueNum: c.measure ? 142 : undefined }));
    await this.photo(insp.factoryId, insp.id, panelId);
    await this.step('IQI decide', () => this.floor.decideIqi(this.as('qc.inspector'), insp.id, { pin: PIN }));
    await this.step('IQI approve', () => this.floor.approveIqi(this.as('quality.supervisor'), insp.id, { approve: true, pin: PIN, note: 'Approved for FAT' }));
  }

  /** The family's FAT test database (IEC 62271-200 routine tests and CTQs), under an HV test permit (BR-19). */
  private async fatTests(panelIds: string[], job = '12566') {
    const area = (await this.prisma.area.findFirst({ where: { type: 'HV_TEST' } })) ?? (await this.prisma.area.findFirst({ where: { type: 'FAT' } }));
    if (!area) return;
    const permit = await this.step('HV permit request', () => this.safety.requestPermit(this.as('supervisor'), { type: 'HV_TEST', areaId: area.id, description: `FAT routine tests, job ${job} (power-frequency 28 kV)`, hazards: 'Test voltage 28 kV AC; stored charge after the test', controls: 'Interlocked test cage, barriers and signs, earthing stick, two-person rule' }));
    if (!permit) return;
    await this.step('HV permit test engineer', () => this.safety.decidePermit(this.as('test.engineer'), permit.id, { decision: 'APPROVED', comment: 'Test set-up and cage interlocks checked', pin: PIN }));
    await this.step('HV permit HSE', () => this.safety.decidePermit(this.as('hse.officer'), permit.id, { decision: 'APPROVED', comment: 'Barriers and signs in place', pin: PIN }));
    await this.step('LOTO apply', () => this.safety.isolation(this.as('test.engineer'), permit.id, { action: 'apply', points: [{ pointRef: 'HVT-DB-01/Q3', description: 'Test bay supply', lockNo: 'LK-201', tagNo: 'TG-7001' }] }));
    await this.step('LOTO verify', () => this.safety.isolation(this.as('hse.officer'), permit.id, { action: 'verify' }));
    await this.step('HV permit activate', () => this.safety.activatePermit(this.as('hse.officer'), permit.id, { hours: 8 }));
    for (const panelId of panelIds) {
      const run = await this.step('FAT test run', () => this.test.startRun(this.as('test.engineer'), { panelId, ambientC: 29, humidityPct: 41 }));
      if (!run) continue;
      for (const r of run.testResults) {
        const it = r.testPlanItem;
        const body = it.upperLimit != null ? { valueNum: Math.round(it.upperLimit * 0.55 * 10) / 10 } : it.lowerLimit != null ? { valueNum: it.lowerLimit * 5 } : { pass: true, valueText: it.expectedText ?? 'OK' };
        await this.step(`FAT test ${it.clause}`, () => this.test.record(this.as('test.engineer'), r.id, body));
      }
      await this.step('FAT test sign', () => this.test.complete(this.as('test.engineer'), run.id, { pin: PIN }));
    }
    await this.step('LOTO remove', () => this.safety.isolation(this.as('test.engineer'), permit.id, { action: 'remove' }));
    await this.step('HV permit close', () => this.safety.closePermit(this.as('hse.officer'), permit.id, 'close'));
  }

  private async photo(factoryId: string, inspectionId: string, panelId: string) {
    const panel = await this.prisma.panelUnit.findUniqueOrThrow({ where: { id: panelId } });
    // A photograph of a panel at inspection from the plant picture library; a drawn placeholder only if the library is missing.
    const dir = guideMediaDir();
    const pic = dir ? path.join(dir, 'photo-panel-inspection.jpg') : null;
    const bytes = pic ? await fs.readFile(pic).catch(() => null) : null;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420"><rect width="640" height="420" fill="#1f2937"/><rect x="170" y="40" width="300" height="340" rx="6" fill="#9ca3af" stroke="#e5e7eb" stroke-width="4"/><rect x="200" y="70" width="240" height="90" fill="#6b7280"/><rect x="200" y="180" width="240" height="170" fill="#4b5563"/><text x="320" y="405" font-family="Arial" font-size="18" fill="#f9fafb" text-anchor="middle">${panel.serialNo} ${panel.tag}</text></svg>`;
    const ext = bytes ? 'jpg' : 'svg';
    const body = bytes ?? Buffer.from(svg);
    const root = path.resolve(process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads'));
    const rel = path.join(factoryId, `${randomUUID()}.${ext}`);
    try {
      await fs.mkdir(path.join(root, factoryId), { recursive: true });
      await fs.writeFile(path.join(root, rel), body);
      await this.prisma.attachment.create({ data: { factoryId, entityType: 'Inspection', entityId: inspectionId, category: 'EVIDENCE', storageKey: rel.split(path.sep).join('/'), originalName: `IQI-${panel.serialNo}.${ext}`, mimeType: bytes ? 'image/jpeg' : 'image/svg+xml', size: body.length, description: `Integrated inspection photograph ${panel.serialNo}`, uploadedById: this.as('qc.inspector').id, uploadedByName: this.as('qc.inspector').name } });
    } catch (e) {
      this.failures.push(`IQI photo: ${(e as Error).message}`);
    }
  }

  /**
   * The flow runs in seconds; spread the finished operations over the
   * previous working days (07:00–17:00) at a realistic pace so shift reports,
   * cycle times and productivity stay meaningful.
   */
  private async spreadTimes(panelIds: string[]) {
    // Inspection and FAT take the time a person spends on them, not their standard minutes.
    const span = (o: { stdMinutes: number | null; stage: { code: string } }) => (o.stage.code === 'IQI' ? 110 : o.stage.code === 'FAT' ? 150 : o.stdMinutes ?? 30);
    const plans: Array<{ panelId: string; ops: CompletedOp[] }> = [];
    for (const panelId of panelIds) {
      const ops = await this.completedOps(panelId);
      if (ops.length) plans.push({ panelId, ops });
    }
    // A person works on one step at a time: place every step after the unit's
    // previous step and after the person's previous step, inside 07:00-17:00 on
    // working days, then move the whole plan back until it ends before now.
    const workDay = (d: Date) => { let x = d; while (x.getDay() === 5 || x.getDay() === 6) x = new Date(+x + DAY); return x; };
    const simulate = (t0: Date) => {
      const busy = new Map<string, number>();
      const placed = new Map<string, { start: Date; end: Date; minutes: number }>();
      let last = 0;
      for (const [k, { ops }] of plans.entries()) {
        let t = new Date(+workDay(t0) + k * 40 * 60000);
        for (const op of ops) {
          const minutes = Math.round(span(op) * (0.9 + ((op.opNo * 7) % 25) / 100));
          const people = [...new Set(op.operationLabours.map((l) => l.employeeId))];
          let start = workDay(new Date(Math.max(+t, ...people.map((e) => busy.get(e) ?? 0))));
          if (start.getHours() < 7) start.setHours(7, 0, 0, 0);
          if (start.getHours() * 60 + start.getMinutes() + minutes > 17 * 60) { start = new Date(+start + DAY); start.setHours(7, 0, 0, 0); start = workDay(start); }
          const end = new Date(+start + minutes * 60000);
          placed.set(op.id, { start, end, minutes });
          for (const e of people) busy.set(e, +end + 10 * 60000);
          t = new Date(+end + 20 * 60000);
          last = Math.max(last, +end);
        }
      }
      return { placed, last };
    };
    const totalMin = plans.reduce((a, p) => a + p.ops.reduce((b, o) => b + span(o) * 1.05 + 25, 0), 0);
    let back = Math.ceil((totalMin / 540) * 1.4) + 2;
    let plan = simulate(new Date(new Date(Date.now() - back * DAY).setHours(7, 0, 0, 0)));
    const at = (n: number) => simulate(new Date(new Date(Date.now() - n * DAY).setHours(7, 0, 0, 0)));
    // The plan ends close to the end of the last shift worked (two hours before
    // now inside a shift; 16:30 of the last working day otherwise), so the last
    // working days before the demo are as busy as the rest of the month.
    const lastShiftEnd = (() => {
      const now = new Date();
      const inShift = now.getDay() !== 5 && now.getDay() !== 6 && now.getHours() >= 9 && now.getHours() < 17;
      if (inShift) return Date.now() - 2 * 3600000;
      let d = new Date(now); if (d.getHours() < 17) d = new Date(+d - DAY);
      while (d.getDay() === 5 || d.getDay() === 6) d = new Date(+d - DAY);
      return d.setHours(16, 30, 0, 0);
    })();
    const cutoff = Math.min(Date.now() - 2 * 3600000, lastShiftEnd);
    for (let i = 0; i < 8; i++) {
      const gap = cutoff - plan.last;
      if (gap < 0) back += Math.ceil(-gap / DAY) + 1;
      else if (gap > 0.6 * DAY && back > 2) back -= Math.max(1, Math.floor(gap / DAY));
      else break;
      plan = at(back);
    }
    for (let i = 0; i < 10 && plan.last > cutoff; i++) plan = at(++back);
    for (const [k, { panelId, ops }] of plans.entries()) {
      for (const op of ops) {
        const slot = plan.placed.get(op.id);
        if (!slot || +slot.end > Date.now()) break;
        const { start, end, minutes } = slot;
        await this.prisma.panelOperation.update({ where: { id: op.id }, data: { startedAt: start, completedAt: end, actualMinutes: minutes, ...(op.approvedAt ? { approvedAt: new Date(+end + 35 * 60000) } : {}) } });
        await this.prisma.attachment.updateMany({ where: { entityType: 'PanelOperation', entityId: op.id, category: 'EVIDENCE' }, data: { createdAt: new Date(+end - 4 * 60000) } });
        await this.prisma.operationLabour.updateMany({ where: { operationId: op.id, type: 'DIRECT' }, data: { startAt: start, endAt: end, minutes } });
        if (op.stage.code === 'IQI') {
          await this.prisma.inspection.updateMany({ where: { panelId, type: 'INTEGRATED' }, data: { startedAt: start, completedAt: end, approvedAt: new Date(+end + 40 * 60000) } });
        }
        if (op.stage.code === 'TEST') {
          // The routine test runs sit inside the time of the test step.
          const runs = await this.prisma.testRun.findMany({ where: { panelId, OR: [{ operationId: op.id }, { operationId: null }] }, orderBy: { startedAt: 'asc' } });
          const slice = Math.max(10, Math.floor(minutes / Math.max(1, runs.length)));
          for (const [j, r] of runs.entries()) await this.prisma.testRun.update({ where: { id: r.id }, data: { startedAt: new Date(+start + j * slice * 60000), completedAt: r.completedAt ? new Date(+start + ((j + 1) * slice - 5) * 60000) : null } });
        }
        if (op.stage.code === 'FAT') {
          // The witnessed tests sit inside the FAT window of the unit.
          const runs = await this.prisma.testRun.findMany({ where: { panelId }, orderBy: { startedAt: 'asc' } });
          for (const [j, r] of runs.entries()) await this.prisma.testRun.update({ where: { id: r.id }, data: { startedAt: new Date(+start + (10 + j * 70) * 60000), completedAt: new Date(+start + (70 + j * 70) * 60000) } });
          const fp = await this.prisma.fatPanel.findFirst({ where: { panelId }, orderBy: { fat: { round: 'asc' } } });
          if (fp) {
            const ev = await this.prisma.fatEvent.findUnique({ where: { id: fp.fatId } });
            if (ev) await this.prisma.fatEvent.update({ where: { id: ev.id }, data: { scheduledAt: ev.startedAt && +ev.startedAt < +start ? ev.scheduledAt : start, startedAt: ev.startedAt && +ev.startedAt < +start && k > 0 ? ev.startedAt : start, completedAt: ev.completedAt ? end : null, witnessSignedAt: ev.witnessSignedAt ? end : null } });
          }
        }
      }
      const firstStart = (await this.prisma.panelOperation.findFirst({ where: { panelId, startedAt: { not: null } }, orderBy: { startedAt: 'asc' } }))?.startedAt;
      if (firstStart) await this.prisma.panelUnit.update({ where: { id: panelId }, data: { startedAt: firstStart } });
      await this.retimeMoves(panelId);
    }
    // Attendance for the days the crews booked work (07:00–17:00), as the time-attendance feed would.
    const labour = await this.prisma.operationLabour.findMany({ where: { operation: { panelId: { in: panelIds } }, endAt: { not: null } }, select: { employeeId: true, startAt: true, factoryId: true } });
    const seen = new Set<string>();
    for (const l of labour) {
      const d = new Date(l.startAt); d.setHours(0, 0, 0, 0);
      const key = `${l.employeeId}|${+d}`;
      if (seen.has(key) || +d >= +new Date(new Date().setHours(0, 0, 0, 0))) continue;
      seen.add(key);
      const exists = await this.prisma.attendance.findFirst({ where: { employeeId: l.employeeId, clockIn: { gte: d, lt: new Date(+d + DAY) } } });
      if (!exists) await this.prisma.attendance.create({ data: { factoryId: l.factoryId, employeeId: l.employeeId, clockIn: new Date(+d + 6.95 * 3600000), clockOut: new Date(+d + 17.05 * 3600000) } });
    }
  }

  /**
   * The unit's moves between areas happened when its first step in each area
   * started (or its test run started and ended), not when the flow ran: give
   * the location history those times, so the day replay of the twin is right.
   */
  private async retimeMoves(panelId: string) {
    const [events, ops, runs] = await Promise.all([
      this.prisma.panelLocationEvent.findMany({ where: { panelId }, include: { area: { select: { type: true } } }, orderBy: { createdAt: 'asc' } }),
      this.prisma.panelOperation.findMany({ where: { panelId, startedAt: { not: null }, areaId: { not: null } }, select: { areaId: true, startedAt: true }, orderBy: { startedAt: 'asc' } }),
      this.prisma.testRun.findMany({ where: { panelId }, select: { startedAt: true, completedAt: true }, orderBy: { startedAt: 'asc' } }),
    ]);
    let cursor = 0;
    let prevType: string | null = null;
    for (const e of events) {
      let t: Date | null | undefined;
      if (e.area.type === 'HV_TEST') t = runs.find((r) => r.startedAt && +r.startedAt >= cursor)?.startedAt;
      else if (e.area.type === 'FAT' && prevType === 'HV_TEST') t = runs.find((r) => r.completedAt && +r.completedAt >= cursor)?.completedAt;
      else t = ops.find((o) => o.areaId === e.areaId && +o.startedAt! >= cursor)?.startedAt;
      prevType = e.area.type;
      if (t && +t <= Date.now() && +t !== +e.createdAt) await this.prisma.panelLocationEvent.update({ where: { id: e.id }, data: { createdAt: t } });
      cursor = Math.max(cursor, +(t && +t <= Date.now() ? t : e.createdAt));
    }
  }

  /**
   * The busbar sets of the plant load were made on the days before each unit
   * needed them, not in the seconds the flow took. Their steps are placed
   * backwards from that day (from now for the sets still in work), inside
   * 07:00-17:00 on working days, one step at a time per operator and machine.
   */
  private async retimeCopper() {
    if (!this.cuSets.length) return;
    const now = Date.now();
    const sets: Array<{ w: Prisma.CopperWorkOrderGetPayload<{ include: { copperOperations: true } }>; panelId: string; anchor: number }> = [];
    for (const [k, s] of this.cuSets.entries()) {
      const w = await this.prisma.copperWorkOrder.findUnique({ where: { id: s.cwoId }, include: { copperOperations: { orderBy: { seq: 'desc' } } } });
      if (!w) continue;
      const install = await this.prisma.panelOperation.findFirst({ where: { panelId: s.panelId, opNo: BUSBAR_INSTALL_OP }, select: { startedAt: true } });
      const closed = w.status === 'CLOSED' || w.status === 'TRANSFERRED';
      // A finished set reached the bay the afternoon before its busbars went in; a set in work was last touched minutes ago.
      const before = new Date(Math.min(+(install?.startedAt ?? now), now) - DAY);
      before.setHours(15, 20 + (k % 4) * 10, 0, 0);
      sets.push({ w, panelId: s.panelId, anchor: closed ? +before : now - (9 + (k % 4) * 6) * 60000 });
    }
    sets.sort((a, b) => b.anchor - a.anchor);
    const free = new Map<string, number>();
    for (const { w, panelId, anchor } of sets) {
      let cursor = anchor;
      const at = new Map<string, { start: Date; end: Date }>();
      let total = 0;
      for (const o of w.copperOperations) {
        if (o.status !== 'COMPLETED') continue;
        const minutes = Math.max(4, Math.round((o.stdMinutes ?? 10) * (0.88 + (hashOf(o.id) % 30) / 100)));
        const keys = [o.machineId, o.operatorId].filter((x): x is string => !!x);
        const slot = shiftSlotBefore(Math.min(cursor, ...keys.map((x) => free.get(x) ?? cursor)), minutes);
        for (const x of keys) free.set(x, +slot.start - 2 * 60000);
        cursor = +slot.start - (4 + (hashOf(o.id) % 9)) * 60000;
        total += minutes;
        at.set(o.type, slot);
        await this.prisma.copperOperation.update({ where: { id: o.id }, data: { startedAt: slot.start, completedAt: slot.end, actualMinutes: minutes } });
      }
      const first = [...at.values()].reduce<Date | null>((a, x) => (!a || +x.start < +a ? x.start : a), null);
      if (!first) continue;
      const end = at.get('TRANSFER')?.end ?? null;
      await this.prisma.copperWorkOrder.update({
        where: { id: w.id },
        data: {
          startedAt: first, drawingCheckedAt: new Date(+first - 55 * 60000), actualMinutes: end ? total : w.actualMinutes,
          ...(at.get('INSPECT') ? { inspectedAt: at.get('INSPECT')!.end } : {}), ...(at.get('PACK') ? { packedAt: at.get('PACK')!.end } : {}), ...(end ? { transferredAt: end, completedAt: end } : {}),
        },
      });
      await this.prisma.copperMaterialIssue.updateMany({ where: { cwoId: w.id }, data: { issuedAt: new Date(+first - 40 * 60000), verifiedAt: new Date(+first - 12 * 60000) } });
      await this.prisma.materialRequest.updateMany({ where: { copperWorkOrderId: w.id }, data: { confirmedAt: new Date(+first - 50 * 60000) } });
      const insp = at.get('INSPECT');
      if (insp) await this.prisma.inspection.updateMany({ where: { copperWorkOrderId: w.id, type: 'COPPER' }, data: { startedAt: insp.start, completedAt: insp.end, createdAt: insp.end } });
      if (end) await this.prisma.subAssembly.updateMany({ where: { panelId, kind: 'BUSBAR_SET', serialNo: { startsWith: `${w.cwoNo}/` } }, data: { completedAt: end } });
    }
  }

  // ═════════════════════════════════════════════════════════ daily pulse

  /**
   * While the demo plant is loaded (and DEMO_FLOW is not off), the crews clock in
   * at the start of each working day and out at its end, as the time-attendance
   * feed would, and the next steps of every unit in work are given to a person,
   * as a supervisor does on the shop floor page. A real plant runs with
   * DEMO_FLOW=off and gets both from its own people and systems.
   */
  @Cron('*/5 * * * *')
  async shiftPulse() {
    if ((process.env.DEMO_FLOW ?? 'on').toLowerCase() === 'off') return;
    if (this.loading) return; // the first-boot flow ends with a pulse of its own
    const demo = await this.prisma.productionOrder.findFirst({ where: { orderNo: 'WO-12566-001' }, select: { factoryId: true, prepStatus: true } });
    if (!demo || demo.prepStatus === 'PENDING_PREPARATION') return;
    const factoryId = demo.factoryId;
    const now = Date.now();
    const { cal } = await this.schedule.calendar(factoryId);
    const day = cal.dayIndex(now);
    const windows = cal.windows(day);
    if (!windows.length) return;
    const start = windows[0][0];
    const end = windows[windows.length - 1][1];
    if (now < start - 20 * 60000) return;
    const dayStart = day * DAY - cal.offset(now);
    const today = await this.prisma.attendance.findMany({ where: { factoryId, clockIn: { gte: new Date(dayStart), lt: new Date(dayStart + DAY) } }, select: { id: true, employeeId: true, clockOut: true } });
    if (now < end) {
      const present = new Set(today.map((a) => a.employeeId));
      const crew = await this.prisma.employee.findMany({ where: { factoryId, isActive: true }, select: { id: true, employeeNo: true } });
      const rows = crew.flatMap((e) => {
        if (present.has(e.id)) return [];
        const h = hashOf(`${e.employeeNo}:${day}`);
        if (h % 23 === 0) return []; // off today
        const clockIn = start - (3 + (h % 14)) * 60000 + (h % 13 === 0 ? 14 * 60000 : 0);
        return clockIn <= now ? [{ factoryId, employeeId: e.id, clockIn: new Date(clockIn) }] : [];
      });
      if (rows.length) await this.prisma.attendance.createMany({ data: rows });
      await this.wakeTheFloor(factoryId, start, now);
      await this.advanceTheFloor(factoryId, now, end);
      await this.giveNextTasks(factoryId);
      await this.advanceCopper(factoryId, now, end);
      await this.planCopperToday(factoryId, start, end);
    } else {
      for (const a of today.filter((x) => !x.clockOut)) {
        await this.prisma.attendance.update({ where: { id: a.id }, data: { clockOut: new Date(end + (2 + (hashOf(a.id) % 9)) * 60000) } });
      }
    }
  }

  /**
   * The next three open steps of each department on every unit in work go to a person: the one
   * working on the unit now when the step is in the same department, else the
   * department's crew in turn. Steps someone already has are left alone.
   */
  private async giveNextTasks(factoryId: string) {
    const CREW: Record<string, string[]> = { ELECTRICAL: ['E-1002', 'E-1022', 'E-1030'], MECHANICAL: ['E-1004', 'E-1028', 'E-1029'], COPPER: ['E-1021', 'E-1026', 'E-1027'], QUALITY: ['E-1005', 'E-1032'] };
    const people = await this.prisma.employee.findMany({ where: { factoryId, isActive: true, employeeNo: { in: Object.values(CREW).flat() } }, select: { id: true, employeeNo: true, department: true } });
    const idOf = new Map(people.map((p) => [p.employeeNo, p.id]));
    const supervisor = await this.prisma.user.findFirst({ where: { factoryId, email: { startsWith: 'supervisor@' } }, select: { id: true } });
    const units = await this.prisma.panelUnit.findMany({
      where: { factoryId, archivedAt: null, status: { in: ['RELEASED', 'KITTED', 'IN_ASSEMBLY'] } },
      select: {
        id: true,
        panelOperations: {
          where: { status: { in: ['WAITING', 'READY', 'IN_PROGRESS', 'PAUSED'] } },
          orderBy: { opNo: 'asc' },
          select: { id: true, status: true, department: true, stdMinutes: true, taskAssignments: { where: { isActive: true }, select: { id: true, employeeId: true } }, operationLabours: { where: { endAt: null, type: 'DIRECT' }, select: { employee: { select: { id: true, department: true } } } } },
        },
      },
    });
    let turn = 0;
    for (const u of units) {
      const working = u.panelOperations.flatMap((o) => o.operationLabours.map((l) => l.employee))[0] ?? null;
      const todo = u.panelOperations.filter((o) => o.status === 'WAITING' || o.status === 'READY');
      const seen = new Map<string, number>();
      const next = todo.filter((o) => { const k = o.department ?? '-'; const n = seen.get(k) ?? 0; seen.set(k, n + 1); return n < 3; });
      for (const op of next) {
        if (op.taskAssignments.some((a) => a.employeeId) || !op.department) continue;
        const crew = CREW[op.department];
        if (!crew) continue;
        const employeeId = working && working.department === op.department ? working.id : idOf.get(crew[turn++ % crew.length]);
        if (!employeeId) continue;
        const open = op.taskAssignments[0];
        if (open) await this.prisma.taskAssignment.update({ where: { id: open.id }, data: { employeeId, assignedById: supervisor?.id ?? null } });
        else await this.prisma.taskAssignment.create({ data: { factoryId, operationId: op.id, employeeId, assignedById: supervisor?.id ?? null, plannedMinutes: op.stdMinutes } });
      }
    }
  }

  private completedOps(panelId: string): Promise<CompletedOp[]> {
    return this.prisma.panelOperation.findMany({
      where: { panelId, status: 'COMPLETED', stage: { code: { not: 'PACK' } } },
      include: { stage: { select: { code: true } }, operationLabours: { where: { type: 'DIRECT' }, select: { employeeId: true } } },
      orderBy: { opNo: 'asc' },
    });
  }

  /**
   * Work left running overnight (the demo plant loaded after hours, or the API started
   * outside the shift) resumes with the shift: a step or copper operation in work that
   * started before today's shift, or later than now, is taken up again in the first
   * minutes of the shift, by the same person.
   */
  private async wakeTheFloor(factoryId: string, start: number, now: number) {
    const out = (d: Date | null) => !d || +d < start || +d > now;
    const at = (key: string, spread: number) => new Date(Math.min(now - 60000, start + (4 + (hashOf(key) % spread)) * 60000));
    const labour = await this.prisma.operationLabour.findMany({ where: { factoryId, endAt: null, type: 'DIRECT' }, select: { id: true, operationId: true, startAt: true } });
    for (const l of labour.filter((x) => out(x.startAt))) {
      const when = at(l.operationId, 45);
      await this.prisma.operationLabour.update({ where: { id: l.id }, data: { startAt: when } });
      await this.prisma.panelOperation.updateMany({ where: { id: l.operationId, status: 'IN_PROGRESS' }, data: { startedAt: when } });
    }
    const cu = await this.prisma.copperOperation.findMany({ where: { factoryId, status: 'IN_PROGRESS' }, select: { id: true, startedAt: true } });
    for (const o of cu.filter((x) => out(x.startedAt))) await this.prisma.copperOperation.update({ where: { id: o.id }, data: { startedAt: at(o.id, 50) } });
  }

  /**
   * The crews of the plant-load jobs keep working through the shift: a step in work
   * whose person has spent about its standard time on it is completed with everything
   * it needs recorded, and the same person (or a qualified crew member) starts the
   * unit's next step. The two story jobs are left for the presenter. Inspection, FAT
   * and shipping steps wait for their own people.
   */
  private async advanceTheFloor(factoryId: string, now: number, end: number) {
    if (!this.actors.size) await this.loadActors();
    if (now > end - 20 * 60000) return;
    const jobs = PLANT_LOAD.map((j) => j.job);
    const running = await this.prisma.panelOperation.findMany({
      where: { factoryId, status: 'IN_PROGRESS', department: { in: ['MECHANICAL', 'ELECTRICAL'] }, panel: { jobNo: { in: jobs }, archivedAt: null, holds: { none: { status: 'ACTIVE' } } } },
      select: { id: true, panelId: true, opNo: true, stdMinutes: true, clientStep: true, department: true, operationLabours: { where: { endAt: null, type: 'DIRECT' }, select: { employeeId: true, startAt: true } } },
      take: 40,
    });
    const crewNo = new Map((await this.prisma.employee.findMany({ where: { factoryId }, select: { id: true, employeeNo: true } })).map((e) => [e.employeeNo, e.id]));
    let done = 0;
    for (const op of running) {
      const l = op.operationLabours[0];
      if (!l || done >= 6) continue;
      const due = (op.stdMinutes ?? 30) * (0.92 + (hashOf(op.id) % 26) / 100);
      if ((now - +l.startAt) / 60000 < due) continue;
      const who = this.performer(op.department, op.clientStep ?? '');
      await this.precheck(who, op.panelId, op.department);
      await this.evidence(who, op.panelId, op.id, op.clientStep ?? '');
      const ok = await this.step(`pulse complete ${op.clientStep}`, () => this.production.complete(this.as(who), op.id));
      if (!ok) continue;
      done++;
      const after = await this.prisma.panelOperation.findUnique({ where: { id: op.id }, select: { approvalStatus: true } });
      if (after?.approvalStatus === 'PENDING') {
        await this.step(`pulse approve ${op.clientStep}`, () => this.floor.approve(this.as(op.department === 'MECHANICAL' ? 'mech.leader' : 'supervisor'), op.id, { approve: true, pin: PIN, note: 'CTQs verified, stage released' }));
      }
      const next = await this.prisma.panelOperation.findFirst({ where: { panelId: op.panelId, status: 'READY', department: { in: ['MECHANICAL', 'ELECTRICAL'] } }, orderBy: { opNo: 'asc' }, include: { routingOperation: { select: { skill: { select: { code: true } } } } } });
      if (!next) continue;
      const skill = next.routingOperation.skill?.code ?? null;
      const crew = (LOAD_CREW[skill ?? ''] ?? []).map((no) => crewNo.get(no)).filter((x): x is string => !!x);
      const employeeId = next.department === op.department ? l.employeeId : crew[hashOf(next.id) % Math.max(1, crew.length)];
      const nextWho = this.performer(next.department, next.clientStep ?? '');
      if (nextWho !== who) await this.precheck(nextWho, op.panelId, next.department);
      await this.step(`pulse start ${next.clientStep}`, () => this.production.start(this.as(nextWho), next.id, employeeId ? { employeeId } : {}));
    }
  }

  // ═════════════════════════════════════════════════════════ copper machine plan

  /** The reason the copper supervisor books when a machine has no work planned. */
  private async noLoadReason(factoryId: string) {
    const code = 'M-NOLOAD';
    const r = await this.prisma.reasonCode.findFirst({ where: { factoryId, code }, select: { id: true } });
    return r?.id ?? (await this.prisma.reasonCode.create({ data: { factoryId, kind: 'WAITING', code, name: 'No load planned', nameAr: 'لا يوجد تحميل مخطط' }, select: { id: true } })).id;
  }

  private copperMachines(factoryId: string) {
    return this.prisma.machine.findMany({ where: { factoryId, department: 'COPPER', isActive: true, status: { not: 'RETIRED' }, type: { not: 'CRANE' } }, select: { id: true, code: true } });
  }

  /**
   * The copper shop plans its machines by the busbar work in hand: a machine is not
   * scheduled for the hours it has nothing to make. On each past working day, the time a
   * machine had no load is booked as a planned stop ("No load planned"), keeping a
   * realistic margin of free time on the hours it was planned to run.
   */
  /**
   * The last days before the demo carry less work than the month before them
   * (the history jobs are done, the plant-load jobs are mid-way). The assembly
   * people with no booked work on such a day were lent to other work: they are
   * taken off that day's attendance, so the crews' OEE counts the people who
   * really worked the shift. Today is left as it is.
   */
  private async trimIdleAttendance(factoryId: string, from: number) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const rows = await this.prisma.attendance.findMany({
      where: { factoryId, clockIn: { gte: new Date(from), lt: today }, employee: { OR: [{ department: { contains: 'Mech', mode: 'insensitive' } }, { department: { contains: 'Elec', mode: 'insensitive' } }] } },
      select: { id: true, employeeId: true, clockIn: true, clockOut: true, employee: { select: { department: true } } },
    });
    if (!rows.length) return;
    const labour = await this.prisma.operationLabour.findMany({
      where: { factoryId, startAt: { gte: new Date(from), lt: today }, employeeId: { in: [...new Set(rows.map((r) => r.employeeId))] } },
      select: { employeeId: true, minutes: true, startAt: true, endAt: true },
    });
    const dayOf = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return +x; };
    const worked = new Map<string, { minutes: number; first: number; last: number }>();
    for (const l of labour) {
      const k = `${l.employeeId}|${dayOf(l.startAt)}`;
      const w = worked.get(k) ?? { minutes: 0, first: Infinity, last: 0 };
      w.minutes += l.minutes ?? 0; w.first = Math.min(w.first, +l.startAt); w.last = Math.max(w.last, +(l.endAt ?? l.startAt));
      worked.set(k, w);
    }
    const groups = new Map<string, Array<{ id: string; clockIn: Date; clockOut: Date | null; w?: { minutes: number; first: number; last: number } }>>();
    for (const r of rows) {
      const g = `${/mech/i.test(r.employee.department ?? '') ? 'M' : 'E'}|${dayOf(r.clockIn)}`;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g)!.push({ id: r.id, clockIn: r.clockIn, clockOut: r.clockOut, w: worked.get(`${r.employeeId}|${dayOf(r.clockIn)}`) });
    }
    let dropped = 0, shortened = 0;
    for (const list of groups.values()) {
      list.sort((x, y) => (y.w?.minutes ?? 0) - (x.w?.minutes ?? 0));
      if (!list[0]?.w?.minutes) continue;
      for (const [i, x] of list.entries()) {
        if (!x.w?.minutes) { if (i > 0) { await this.prisma.attendance.delete({ where: { id: x.id } }); dropped++; } continue; }
        if (x.w.minutes >= 300 || !x.clockOut) continue;
        // little work that day: on the shift only around it, lent to other work the rest of the day
        const clockIn = new Date(Math.max(+x.clockIn, x.w.first - 20 * 60000));
        const clockOut = new Date(Math.min(+x.clockOut, x.w.last + 20 * 60000));
        if (clockOut > clockIn) { await this.prisma.attendance.update({ where: { id: x.id }, data: { clockIn, clockOut } }); shortened++; }
      }
    }
    this.log.log(`Attendance: ${dropped} idle and ${shortened} short assembly days in the last days`);
  }

  private async planCopperDays(factoryId: string, from: number, to: number) {
    const reasonCodeId = await this.noLoadReason(factoryId);
    const { cal } = await this.schedule.calendar(factoryId);
    const machines = await this.copperMachines(factoryId);
    const reporter = this.actors.get('copper.supervisor')?.id ?? null;
    const today = cal.dayIndex(to);
    await this.prisma.machineDowntime.deleteMany({ where: { factoryId, reasonCodeId, startAt: { gte: new Date(from), lt: new Date(to) } } });
    const ops = await this.prisma.copperOperation.findMany({ where: { factoryId, machineId: { in: machines.map((m) => m.id) }, startedAt: { not: null, lt: new Date(to) }, OR: [{ completedAt: null }, { completedAt: { gt: new Date(from) } }] }, select: { machineId: true, startedAt: true, completedAt: true } });
    const downs = await this.prisma.machineDowntime.findMany({ where: { factoryId, machineId: { in: machines.map((m) => m.id) }, startAt: { lt: new Date(to) }, OR: [{ endAt: null }, { endAt: { gt: new Date(from) } }] }, select: { machineId: true, startAt: true, endAt: true } });
    const rows: Prisma.MachineDowntimeCreateManyInput[] = [];
    for (let day = cal.dayIndex(from); day < today; day++) {
      const win = cal.windows(day) as Iv[];
      if (!win.length) continue;
      for (const m of machines) {
        const busy = intersect(merge(ops.filter((o) => o.machineId === m.id).map((o) => [+o.startedAt!, +(o.completedAt ?? to)] as Iv)), win);
        const down = intersect(merge(downs.filter((d) => d.machineId === m.id).map((d) => [+d.startAt, +(d.endAt ?? to)] as Iv)), win);
        const run = minutesOf(busy);
        const gaps = run > 0 ? subtract(subtract(win, busy), down).filter(([a, b]) => b - a >= 15 * 60000) : win;
        // On the hours it was planned, a machine runs 70-88 % of the time; the rest of its idle time was not planned.
        const keepIdle = run > 0 ? run * (0.14 + (hashOf(`${m.id}:${day}`) % 26) / 100) : 0;
        let cut = minutesOf(gaps) - keepIdle;
        for (const [a, b] of [...gaps].sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]))) {
          if (cut < 15) break;
          const take = Math.min(b - a, cut * 60000);
          const seg: Iv = a === win[0][0] || b - a === take ? [a, a + take] : [b - take, b];
          rows.push({ factoryId, machineId: m.id, kind: 'PLANNED', reasonCodeId, startAt: new Date(seg[0]), endAt: new Date(seg[1]), minutes: Math.round((seg[1] - seg[0]) / 60000), reportedById: reporter, note: 'No busbar work planned on this machine' });
          cut -= take / 60000;
        }
      }
    }
    if (rows.length) await this.prisma.machineDowntime.createMany({ data: rows });
  }

  /** Today: a copper machine with no busbar work started or in work on it is not scheduled for the shift. */
  /**
   * The copper shop through the day: a running step reports its pieces as the
   * machine makes them, and once its time is up the operator completes it,
   * measured inside the drawing tolerance, and starts the set's next step on
   * its machine (a machine that is down keeps the set waiting).
   */
  private async advanceCopper(factoryId: string, now: number, end: number) {
    if (!this.actors.size) await this.loadActors();
    const running = await this.prisma.copperOperation.findMany({
      where: { factoryId, status: 'IN_PROGRESS', startedAt: { not: null }, machineId: { not: null } },
      include: { machine: { select: { idealCycleMin: true, status: true } }, cwo: { select: { cwoNo: true, copperOperations: { orderBy: { seq: 'asc' } } } } },
    });
    for (const o of running) {
      if (o.machine?.status === 'DOWN') continue;
      const ideal = o.machine?.idealCycleMin ?? (o.stdMinutes ?? 30) / Math.max(1, o.qtyPlanned);
      const elapsed = (now - +o.startedAt!) / 60000;
      const due = Math.max(o.stdMinutes ?? 0, ideal * o.qtyPlanned) * (1.02 + (hashOf(o.id) % 15) / 100);
      const who = [...this.actors.values()].find((a) => a.id === o.operatorId) ?? this.as('operator4');
      if (elapsed < due || now > end - 20 * 60000) {
        const pieces = Math.min(o.qtyPlanned - 1, Math.floor(elapsed / (ideal * 1.12)));
        if (pieces > o.qtyDone) await this.prisma.copperOperation.update({ where: { id: o.id }, data: { qtyDone: pieces } });
        continue;
      }
      const measured: Record<string, number> = {};
      for (const [k, spec] of Object.entries((o.parameters ?? {}) as Record<string, { nominal?: number; tol?: number }>)) {
        if (spec?.nominal != null) measured[k] = Math.round((spec.nominal + (spec.tol ?? 0) * ((hashOf(o.id + k) % 5) - 2) * 0.2) * 10) / 10;
      }
      const ok = await this.step(`pulse ${o.cwo.cwoNo} complete ${o.clientStep ?? o.seq}`, () => this.copper.completeOp(who, o.id, { qtyDone: o.qtyPlanned, qtyRejected: 0, measured }));
      if (!ok) continue;
      const next = o.cwo.copperOperations.find((x) => x.seq > o.seq && !['INSPECT', 'PACK', 'TRANSFER'].includes(x.type) && ['READY', 'WAITING'].includes(x.status));
      if (!next?.machineId) continue;
      const [machine, busy] = await Promise.all([
        this.prisma.machine.findUnique({ where: { id: next.machineId }, select: { status: true } }),
        this.prisma.copperOperation.findFirst({ where: { machineId: next.machineId, status: 'IN_PROGRESS' }, select: { id: true } }),
      ]);
      if (busy || machine?.status === 'DOWN' || machine?.status === 'MAINTENANCE') continue;
      // the machine was planned idle today: its planned stop ends where the work starts
      await this.prisma.machineDowntime.updateMany({ where: { machineId: next.machineId, kind: 'PLANNED', startAt: { lte: new Date(now) }, endAt: { gt: new Date(now) } }, data: { endAt: new Date(now) } });
      await this.step(`pulse ${o.cwo.cwoNo} start ${next.clientStep ?? next.seq}`, () => this.copper.startOp(who, next.id, {}));
    }
  }

  private async planCopperToday(factoryId: string, start: number, end: number) {
    const reasonCodeId = await this.noLoadReason(factoryId);
    for (const m of await this.copperMachines(factoryId)) {
      const [ran, queued, booked] = await Promise.all([
        this.prisma.copperOperation.findFirst({ where: { machineId: m.id, startedAt: { gte: new Date(start - 2 * 3600000) } }, select: { id: true } }),
        this.prisma.copperOperation.findFirst({ where: { machineId: m.id, status: { in: ['IN_PROGRESS', 'PAUSED'] } }, select: { id: true } }),
        this.prisma.machineDowntime.findFirst({ where: { machineId: m.id, startAt: { lt: new Date(end) }, OR: [{ endAt: null }, { endAt: { gt: new Date(start) } }] }, select: { id: true } }),
      ]);
      if (ran || queued || booked) continue;
      await this.prisma.machineDowntime.create({ data: { factoryId, machineId: m.id, kind: 'PLANNED', reasonCodeId, startAt: new Date(start), endAt: new Date(end), minutes: Math.round((end - start) / 60000), note: 'No busbar work planned on this machine today' } });
    }
  }

  // ═════════════════════════════════════════════════════════ helpers

  private async panelOf(orderId: string) {
    return (await this.prisma.panelUnit.findFirstOrThrow({ where: { productionOrderId: orderId } })).id;
  }

  private as(login: string): Actor {
    const a = this.actors.get(login);
    if (!a) throw new Error(`Demo user ${login} is not loaded`);
    return a;
  }

  private async step<T>(label: string, fn: () => Promise<T>): Promise<T | null> {
    if (!this.actors.size) await this.loadActors();
    try {
      return await fn();
    } catch (e) {
      const err = e as { message?: string; response?: { problems?: string[] } };
      this.failures.push(`${label}: ${err.response?.problems?.join('; ') ?? err.message}`);
      return null;
    }
  }

  private async loadActors() {
    const users = await this.prisma.user.findMany({ where: { email: { endsWith: '@swg360.demo' } } });
    for (const u of users) {
      const login = u.email.split('@')[0];
      this.actors.set(login, { id: u.id, name: u.name, role: u.role, factoryId: u.factoryId, permissions: await resolveRolePermissions(this.prisma, u.role as UserRole) });
    }
  }
}

/** The latest slot of `minutes` that ends at or before `t`, inside 07:00-17:00 on a working day (Friday and Saturday are off). */
function shiftSlotBefore(t: number, minutes: number) {
  let end = new Date(t);
  for (let i = 0; i < 14; i++) {
    const open = new Date(end); open.setHours(7, 0, 0, 0);
    const close = new Date(end); close.setHours(17, 0, 0, 0);
    if (+end > +close) end = new Date(+close - 10 * 60000);
    if (end.getDay() !== 5 && end.getDay() !== 6 && +end - minutes * 60000 >= +open) break;
    end = new Date(+open - DAY);
    end.setHours(16, 50, 0, 0);
  }
  return { start: new Date(+end - minutes * 60000), end };
}

/** A small stable number from a string, for repeatable demo variation. */
function hashOf(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.abs(h);
}
