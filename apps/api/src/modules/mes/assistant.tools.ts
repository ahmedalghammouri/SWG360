import { NotFoundException } from '@nestjs/common';

import type { PrismaService } from '../../database/prisma.service';
import type { AiService } from './ai.service';
import type { AnalyticsService } from './analytics.service';
import type { InputShape, Lang, Source } from './assistant.rules';
import type { ClipsService } from './clips.service';
import { type Actor, can, factoryOf } from './common';
import type { InboxService } from './inbox.service';
import type { JourneyService } from './journey.service';
import type { KpiService } from './kpi.service';
import type { OeeService } from './oee.service';
import type { OrdersService } from './orders.service';
import type { PrepService } from './prep.service';
import type { QualityAnalyticsService } from './quality-analytics.service';
import type { QualityCentreService } from './quality-centre.service';
import type { ScheduleService } from './schedule.service';
import type { TwinService } from './twin.service';

/**
 * What the AI assistant can read. Every reading is one of the plant's own
 * services, asked in the name of the person who put the question: the service
 * checks that person's permissions and plant as it does for the screen, and
 * nothing here writes. A reading hands back what the screen of the same name
 * shows, cut down to what an answer needs.
 */

export interface Readers {
  prisma: PrismaService;
  kpi: KpiService;
  schedule: ScheduleService;
  orders: OrdersService;
  journey: JourneyService;
  twin: TwinService;
  qualityAnalytics: QualityAnalyticsService;
  qualityCentre: QualityCentreService;
  ai: AiService;
  analytics: AnalyticsService;
  oee: OeeService;
  prep: PrepService;
  clips: ClipsService;
  inbox: InboxService;
}

export interface ToolContext { user: Actor; lang: Lang; timeZone: string; s: Readers }

export interface AssistantTool {
  name: string;
  /** For the model: what the reading holds and when it is the one to take. */
  description: string;
  input: InputShape;
  /** Every one of these permissions; the service behind the reading checks them again. */
  needs: string[];
  /** For the person, while the reading is made. */
  doing: { en: string; ar: string };
  /** The screen that shows the same thing. */
  source: (input: Record<string, unknown>) => Source;
  /** Rows kept of each list, and characters of the whole reading, when not the usual. */
  list?: number;
  budget?: number;
  run: (c: ToolContext, input: Record<string, unknown>) => Promise<unknown>;
}

type R = Record<string, unknown>;
const obj = (v: unknown): R => (v && typeof v === 'object' && !Array.isArray(v) ? (v as R) : {});
const arr = (v: unknown): R[] => (Array.isArray(v) ? (v as R[]) : []);
const pick = (v: unknown, keys: string[]): R => {
  const o = obj(v);
  return Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));
};
const num = (v: unknown) => (typeof v === 'number' ? v : 0);
const text = (v: unknown) => (typeof v === 'string' ? v : '');

/** Does any of these fields of a row hold the words looked for? */
function holds(row: R, fields: string[], q: string): boolean {
  const needle = q.toLowerCase();
  return fields.some((f) => {
    const v = row[f];
    if (typeof v === 'string') return v.toLowerCase().includes(needle);
    if (v && typeof v === 'object') return Object.values(v as R).some((x) => typeof x === 'string' && x.toLowerCase().includes(needle));
    return false;
  });
}

const SEARCH = { type: 'string', description: 'Part of an order number, a job number, a project code or a customer name, to narrow the list', maxLength: 60 } as const;

const screen = (href: string, en: string, ar: string) => (): Source => ({ href, en, ar });

/** The codes the AI centre speaks in; the screen turns them into sentences, the model needs them spelled out once. */
const AI_LEGEND = [
  'Briefing lines (code, tone good/info/warn/bad, figures): DELIVERY = how many orders the forecast sees on time, late and at risk; LATE_ORDER = one order forecast late, by how many days, and where it waits; BOTTLENECK = the stations with the longest queue and what one more crew would gain;',
  'SEQUENCE = what the auto-schedule would gain over the present sequence; QUALITY = first-time pass, rolled yield, sigma and torque capability of the period; QUALITY_RISK = steps ahead with a high chance of failing a check and the main driver; PROOF = how the forecast and the quality model did against what really happened.',
  'Recommendations (code, method, priority 1 = act today, 2 = this week, 3 = keep an eye on it): RESEQUENCE approve the proposed sequence; ORDER_LATE an order forecast late; ADD_CREW a second crew at the bottleneck; WRENCH_NOT_CAPABLE a torque wrench whose Cpk is below 1; CHECK_FAILS_OFTEN a check that fails often;',
  'UNIT_STEP_RISK units about to run a step likely to fail; SHORTAGE material short; MACHINE a machine that breaks down often; NCR_WAITING a non-conformance waiting for a decision; TOP_DEFECT the most frequent defect.',
  'Methods: FORECAST the delivery forecast, OPTIMISER the auto-schedule, QUALITY_MODEL the model that learns which checks fail, SPC process capability, PARETO, RULE a fixed rule.',
].join(' ');

export const ASSISTANT_TOOLS: AssistantTool[] = [
  {
    name: 'plant_overview',
    description: 'The plant at a glance, as the main dashboard shows it: units in work, first-pass yield, on-time delivery, open non-conformances, holds, safety alerts, shortages, calibrations due, orders by state, units by stage and by status, error-proofing counts (scans, torque), non-conformances by severity and by defect, and the weekly first-pass yield. Take it for "how is the plant doing" and as a first look when the question is broad.',
    input: { properties: {} },
    needs: ['cockpit:read'],
    doing: { en: 'Reading the main dashboard', ar: 'قراءة اللوحة الرئيسية' },
    source: screen('/cockpit', 'Main dashboard', 'اللوحة الرئيسية'),
    run: async (c) => pick(await c.s.kpi.cockpit(factoryOf(c.user)), ['kpis', 'orders', 'panelsByStatus', 'wipByStage', 'errorProofing', 'labourToday', 'ncrBySeverity', 'ncrPareto', 'fpyTrend']),
  },
  {
    name: 'orders_and_plan',
    description: 'The open work orders as the production plan loads them with standard times: for each order its job, project, customer, product family, units, status, priority, due date, planned finish, whether the plan has it late and by how many days of slack (negative = late), hours of work left, progress and whether material is short. Also the plan\'s totals (late and on-time orders, hours left, the busiest area, the last finish) and which sequence rule is in force. Take it for questions about orders, due dates and lateness in the plan. The delivery forecast (tool "forecast") counts lateness its own way.',
    input: { properties: { late_only: { type: 'boolean', description: 'Only the orders the plan has late' }, search: SEARCH } },
    needs: ['production:read'],
    doing: { en: 'Reading the production plan', ar: 'قراءة خطة الإنتاج' },
    source: screen('/schedule', 'Production schedule', 'جدول الإنتاج'),
    list: 30,
    run: async (c, i) => {
      const p = obj(await c.s.schedule.plan(c.user));
      let orders = arr(p.orders);
      if (i.late_only) orders = orders.filter((o) => o.late === true);
      if (i.search) orders = orders.filter((o) => holds(o, ['orderNo', 'jobNo', 'project', 'projectName', 'customer', 'customerAr'], text(i.search)));
      orders = [...orders].sort((a, b) => Number(b.late === true) - Number(a.late === true) || num(a.slackDays) - num(b.slackDays));
      const k = obj(p.kpis);
      return {
        totals: { ...pick(k, ['units', 'openOperations', 'remainingHours', 'lateOrders', 'onTimeOrders', 'pinned', 'conflicts', 'blocked', 'lastFinish']), busiestArea: pick(k.busiestArea, ['area', 'name', 'nameAr', 'bookedH', 'capacityH', 'utilization']) },
        sequence: p.sequence,
        shown: orders.length,
        orders: orders.map((o) => ({ ...pick(o, ['orderNo', 'jobNo', 'status', 'priority', 'units', 'project', 'projectName', 'customer', 'customerAr', 'family', 'due', 'late', 'slackDays', 'remainingHours', 'progress', 'shortage']), plannedFinish: o.finish, notYetReleased: o.forecast === true ? true : undefined })),
      };
    },
  },
  {
    name: 'order_detail',
    description: 'One work order in full: status, preparation state, dates (planned start and end, FAT, released, completed), its units with their serial numbers and states, holds and their reasons, copper work orders, the production package, progress, and the last things done to it with who and when. Needs the order number as written, for example WO-12579-002.',
    input: { properties: { order_no: { type: 'string', description: 'The work order number, for example WO-12579-002', maxLength: 40 } }, required: ['order_no'] },
    needs: ['production:read'],
    doing: { en: 'Reading the work order', ar: 'قراءة أمر العمل' },
    source: screen('/orders', 'Orders and planning', 'الأوامر والتخطيط'),
    run: async (c, i) => {
      const want = text(i.order_no).toLowerCase();
      let row: R | undefined;
      for (const scope of ['open', 'done', 'cancelled']) {
        row = arr(obj(await c.s.orders.planning(c.user, scope)).orders).find((o) => text(o.orderNo).toLowerCase() === want);
        if (row) break;
      }
      if (!row) throw new NotFoundException(`No work order has the number ${text(i.order_no)}`);
      const history = arr(await c.s.orders.history(c.user, text(row.id))).slice(0, 8);
      return { order: row, lastChanges: history };
    },
  },
  {
    name: 'work_cycle',
    description: 'The work cycle of the plant from the production package to shipping, in nine phases: how many orders or units stand in each phase, how many are blocked, which role each phase waits on, since when the oldest one waits, and for each waiting item its order, what exactly it waits for, on whom, and whether it is late. Also how many days each part of the cycle took on the units finished lately. Take it for "where does work wait", "who is holding things up" and "how long does the cycle take".',
    input: { properties: { phase: { type: 'string', description: 'Only this phase', enum: ['package', 'material', 'release', 'build', 'inspection', 'test', 'fat', 'databook', 'shipping'] } } },
    needs: ['production:read'],
    doing: { en: 'Reading the work cycle', ar: 'قراءة دورة العمل' },
    source: screen('/cycle', 'Work cycle', 'دورة العمل'),
    list: 8,
    budget: 14_000,
    run: async (c, i) => {
      const d = obj(await c.s.journey.cycle(c.user));
      const phases = arr(d.phases).filter((p) => !i.phase || p.key === i.phase).map((p) => ({
        ...pick(p, ['key', 'label', 'of', 'count', 'orders', 'blocked', 'waitsOn', 'oldestSince', 'stages']),
        items: arr(p.items).map((it) => ({
          ...pick(it, ['kind', 'serialNo', 'progress', 'orderNo', 'jobNo', 'family', 'customer', 'customerAr', 'late', 'plannedEnd']),
          stage: pick(it.stage, ['code', 'name', 'nameAr']),
          waits: pick(it.gate, ['label', 'waitsOn', 'people', 'peopleAr', 'since', 'blocked']),
        })),
      }));
      return { totals: d.totals, phases, durationsInDays: d.durations, exampleJob: d.follow };
    },
  },
  {
    name: 'job_journey',
    description: 'One job from start to end: its project and customer, its work orders and units, the phase each has reached, what each waits on, its planned and forecast finish, holds, material requests and shortages, copper work, FAT rounds. Needs the job number as written, for example 12583.',
    input: { properties: { job_no: { type: 'string', description: 'The job number, for example 12583', maxLength: 30 } }, required: ['job_no'] },
    needs: ['production:read'],
    doing: { en: 'Reading the job journey', ar: 'قراءة مسار الجوب' },
    source: (i) => ({ href: `/jobs/${encodeURIComponent(text(i.job_no))}`, en: `Job journey ${text(i.job_no)}`, ar: `مسار الجوب ${text(i.job_no)}` }),
    list: 6,
    budget: 14_000,
    run: async (c, i) => {
      const d = obj(await c.s.journey.journey(c.user, text(i.job_no)));
      return {
        ...pick(d, ['jobNo', 'title', 'project', 'customer', 'prif', 'summary', 'forecast']),
        orders: arr(d.orders).map((o) => ({
          ...pick(o, ['orderNo', 'tag', 'quantity', 'status', 'prepStatus', 'priority', 'plannedStart', 'plannedEnd', 'fatDate', 'releasedAt', 'completedAt', 'packageApprovedAt', 'progress', 'forecast', 'late', 'holds', 'requests', 'shortages', 'copper', 'fat']),
          waits: pick(o.gate, ['label', 'waitsOn', 'people', 'peopleAr', 'since', 'blocked']),
          phases: arr(o.phases).map((p) => pick(p, ['key', 'label', 'state', 'units'])),
          units: arr(o.units).map((u) => ({
            ...pick(u, ['serialNo', 'tag', 'status', 'phase', 'progress', 'holds', 'ncrs', 'forecast']),
            currentStage: pick(u.currentStage, ['code', 'name', 'nameAr']),
            stages: arr(u.stages).map((st) => pick(st, ['code', 'state', 'finishedAt'])),
            waits: pick(u.gate, ['label', 'waitsOn', 'people', 'peopleAr', 'since', 'blocked']),
          })),
        })),
      };
    },
  },
  {
    name: 'schedule_load',
    description: 'How loaded the plant is over the coming days of the plan: for each area and for the busiest stations the hours booked against the hours available and the utilisation in percent, the busiest area, the dates material and busbars are expected, and the sequence rule in force. Take it for questions about capacity, load, bottlenecks in the plan and whether there is room for more work.',
    input: { properties: {} },
    needs: ['production:read'],
    doing: { en: 'Reading the load of the plan', ar: 'قراءة حِمل الخطة' },
    source: screen('/schedule', 'Production schedule', 'جدول الإنتاج'),
    list: 14,
    run: async (c) => {
      const p = obj(await c.s.schedule.plan(c.user));
      const load = obj(p.load);
      return {
        totals: pick(p.kpis, ['units', 'openOperations', 'remainingHours', 'lateOrders', 'onTimeOrders', 'busiestArea', 'lastFinish']),
        horizonDays: load.horizonDays,
        areas: arr(load.areas).map((a) => pick(a, ['area', 'name', 'nameAr', 'bookedH', 'capacityH', 'stations', 'utilization'])),
        busiestStations: [...arr(load.stations)].sort((a, b) => num(b.utilization) - num(a.utilization)).slice(0, 12).map((s) => pick(s, ['code', 'area', 'bookedH', 'capacityH', 'utilization'])),
        expected: arr(p.supply).map((s) => pick(s, ['date', 'label'])),
        sequence: p.sequence,
      };
    },
  },
  {
    name: 'auto_schedule',
    description: 'What the auto-schedule proposes right now: whether a better loading sequence of the open orders exists, how many sequences it measured, late orders and late days of the sequence as it stands ("current") and of the proposal ("proposed"), and the orders that change place with their finish before and after. The proposal is found by starting from the current sequence or from the best simple rule ("proposalStartedFrom") and moving ahead the orders that hurt, keeping a move only when the plan gets better. "rulesMeasured" lists what each simple rule alone would give, for comparison: CURRENT is the sequence as it stands, EDD earliest due date first, PRIORITY_EDD priority then due date, SLACK least slack first, CRITICAL_RATIO time left over work left, PLAN_SLACK least slack in the present plan. "sequenceInForce" is STANDARD while the base rule of the plant orders the work and APPROVED while an approved proposal is in force. It only measures; nothing is saved or changed by reading it. A planner approves a proposal on the production schedule screen.',
    input: { properties: {} },
    needs: ['production:read'],
    doing: { en: 'Measuring the auto-schedule proposal', ar: 'قياس مقترح الجدولة الذاتية' },
    source: screen('/schedule?auto=1', 'Auto-schedule', 'الجدولة الذاتية'),
    list: 14,
    run: async (c) => {
      const d = obj(await c.s.schedule.optimise(c.user));
      const moved = arr(d.orders).filter((o) => o.placeBefore !== o.placeAfter || obj(o.before).late !== obj(o.after).late);
      return {
        generatedAt: d.generatedAt,
        improved: d.improved,
        sequencesMeasured: d.evaluated,
        searchCutShort: d.cutShort,
        ordersMoved: d.moved,
        sequenceInForce: d.mode,
        current: d.before,
        proposed: d.after,
        proposalStartedFrom: d.from,
        rulesMeasured: arr(d.rules).map((r) => ({ rule: r.code, ...pick(r, ['lateOrders', 'lateDays', 'atRisk', 'minSlackDays', 'lastFinish']) })),
        ordersThatChange: moved.map((o) => pick(o, ['orderNo', 'jobNo', 'customer', 'customerAr', 'due', 'placeBefore', 'placeAfter', 'before', 'after'])),
      };
    },
  },
  {
    name: 'forecast',
    description: 'The delivery forecast: the coming days played many times with step times learned from the plant\'s own history. For each open order the likely finish, the early and the safe finish, the due date, whether it is forecast late or at risk, the chance of being late in percent, the days of slack, and the station where it waits longest. Also the totals, the bottleneck with what one more crew would gain, why work waits, the FAT rounds with their dates, and how much history the forecast learned from. Take it for "when will it really be finished" and "what is at risk". The plan (tool "orders_and_plan") counts lateness with standard times and can differ.',
    input: { properties: { late_or_at_risk_only: { type: 'boolean', description: 'Only the orders forecast late or at risk' }, search: SEARCH } },
    needs: ['production:read'],
    doing: { en: 'Reading the delivery forecast', ar: 'قراءة توقع التسليم' },
    source: screen('/twin', 'Digital twin', 'التوأم الرقمي'),
    list: 30,
    run: async (c, i) => {
      const d = obj(await c.s.twin.forecast(c.user, {}));
      let orders = arr(d.orders);
      if (i.late_or_at_risk_only) orders = orders.filter((o) => o.late === true || o.atRisk === true);
      if (i.search) orders = orders.filter((o) => holds(o, ['orderNo', 'jobNo', 'project', 'customer', 'customerAr'], text(i.search)));
      orders = [...orders].sort((a, b) => num(b.risk) - num(a.risk) || num(a.slackDays) - num(b.slackDays));
      return {
        ...pick(d, ['generatedAt', 'runs', 'kpis', 'bottleneck', 'waits']),
        fatRounds: arr(d.fats).map((f) => pick(f, ['fatNo', 'round', 'at', 'units', 'ready', 'lateDays', 'atRisk', 'serials'])),
        learnedFrom: pick(d.calibration, ['operations', 'days', 'factor', 'handoverMin']),
        shown: orders.length,
        orders: orders.map((o) => ({ ...pick(o, ['orderNo', 'jobNo', 'project', 'customer', 'customerAr', 'family', 'units', 'released', 'priority', 'due', 'early', 'safe', 'late', 'atRisk', 'slackDays']), likelyFinish: o.finish, chanceLatePercent: o.risk, waitsLongestAt: pick(o.waitsAt, ['station', 'area', 'hours', 'people']) })),
      };
    },
  },
  {
    name: 'quality_analysis',
    description: 'Quality over a period (30, 60, 90 or 180 days) against the period before: rolled throughput yield with each inspection stage, first-time pass, defects per million opportunities and the sigma level, non-conformances raised, open, closed, overdue and the days to close them, each kind of check with its yield, the weekly trend, the Pareto of non-conformances by defect, torque capability (Cp, Cpk, verdict) overall, per wrench and the joints that fail most, and the cost of poor quality: the rates in force with who set them and when, rework hours, scrap weight, the total and the causes. The cost rates are the plant\'s own setting.',
    input: { properties: { days: { type: 'integer', description: 'Length of the period in days: 30, 60, 90 or 180. 30 when left out', minimum: 30, maximum: 180 } } },
    needs: ['quality:read'],
    doing: { en: 'Reading the quality analysis', ar: 'قراءة تحليل الجودة' },
    source: screen('/quality/analytics', 'Quality analysis', 'تحليل الجودة'),
    list: 10,
    budget: 14_000,
    run: async (c, i) => {
      const days = [30, 60, 90, 180].includes(num(i.days)) ? num(i.days) : 30;
      const d = obj(await c.s.qualityAnalytics.analytics(c.user, { days: String(days) }));
      const pareto = obj(d.pareto);
      const torque = obj(d.torque);
      return {
        days,
        headline: d.headline,
        checksByKind: d.checks,
        weeklyTrend: d.trend,
        paretoByDefect: pareto.ncrCode,
        torque: { overall: torque.overall, wrenches: arr(torque.tools).map((t) => pick(t, ['assetNo', 'name', 'calibrationDue', 'calibrationStatus', 'readings', 'failed', 'mean', 'sd', 'cp', 'cpk', 'outside', 'verdict'])), jointsThatFailMost: arr(torque.joints).slice(0, 6) },
        costOfPoorQuality: pick(d.copq, ['rates', 'lines', 'total', 'byCause', 'recorded']),
      };
    },
  },
  {
    name: 'quality_cases',
    description: 'The quality cases that are open: what waits for a decision and since when, the non-conformances (number, source, severity, status, title, description, the unit, item or supplier concerned, the defect, disposition, cost, age in days, who raised it, its corrective action), the holds in force, the corrective and preventive actions with their owner, due date and whether overdue, material waiting for receiving inspection, and the defects counted by code. With closed = true the cases closed in the last 90 days.',
    input: { properties: { closed: { type: 'boolean', description: 'The cases closed in the last 90 days, in place of the open ones' } } },
    needs: ['quality:read'],
    doing: { en: 'Reading the quality cases', ar: 'قراءة حالات الجودة' },
    source: screen('/quality', 'Quality control centre', 'مركز مراقبة الجودة'),
    list: 10,
    budget: 14_000,
    run: async (c, i) => {
      const d = obj(await c.s.qualityCentre.centre(c.user, i.closed ? 'closed' : undefined));
      return {
        counts: d.counts,
        waitingForADecision: arr(d.queue).map((q) => pick(q, ['kind', 'ref', 'title', 'since', 'urgent', 'mine'])),
        nonConformances: arr(d.ncrs).map((n) => ({
          ...pick(n, ['ncrNo', 'source', 'severity', 'status', 'title', 'description', 'disposition', 'dispositionNote', 'costSar', 'createdAt', 'closedAt', 'ageDays', 'activeHolds']),
          unit: pick(n.panel, ['serialNo']).serialNo, item: pick(n.item, ['itemNo', 'description', 'descriptionAr']), supplier: pick(n.supplier, ['name', 'nameAr']),
          defect: pick(n.defectCode, ['code', 'name', 'nameAr']), raisedBy: pick(n.raisedBy, ['name', 'nameAr']), correctiveAction: pick(n.capa, ['capaNo', 'status']),
        })),
        holds: d.holds,
        holdPoints: d.holdPoints,
        rework: d.rework,
        correctiveActions: arr(d.capas).map((k) => ({ ...pick(k, ['capaNo', 'title', 'problem', 'rootCause', 'status', 'dueDate', 'closedAt', 'overdue', 'effectivenessCheck', 'actions']), nonConformancesLinked: k.ncrs, owner: pick(k.owner, ['name', 'nameAr']) })),
        waitingForReceivingInspection: arr(d.iqc).map((q) => ({ ...pick(q, ['serialNo', 'lotNo', 'createdAt']), item: pick(q.item, ['itemNo', 'description', 'descriptionAr']), supplier: pick(q.supplier, ['name', 'nameAr']) })),
        defectsByCode: obj(d.defects).byCode,
      };
    },
  },
  {
    name: 'ai_centre',
    description: `What the plant's own engines found, as the AI centre shows it: the briefing of the day, the ranked recommendations with their evidence, how the forecast and the quality model did against what really happened, what the auto-schedule would gain, the quality model with the checks that fail most and the steps ahead most likely to fail, and the camera inspections. These engines run inside the plant and are measured against its history; you are not one of them, you only read what they found. ${AI_LEGEND}`,
    input: { properties: {} },
    needs: ['cockpit:read'],
    doing: { en: 'Reading the AI centre', ar: 'قراءة مركز الذكاء الاصطناعي' },
    source: screen('/insights', 'AI centre', 'مركز الذكاء الاصطناعي'),
    list: 10,
    budget: 16_000,
    run: async (c) => {
      const d = obj(await c.s.ai.centre(c.user));
      const delivery = obj(d.delivery);
      const seq = obj(d.sequence);
      const q = obj(d.quality);
      return {
        generatedAt: d.generatedAt,
        briefing: arr(d.briefing).map((b) => pick(b, ['code', 'tone', 'vars'])),
        recommendations: arr(d.recommendations).map((r) => pick(r, ['code', 'method', 'priority', 'vars'])),
        delivery: pick(delivery, ['kpis', 'bottleneck', 'learned', 'proof']),
        autoSchedule: { ...pick(seq, ['improved', 'evaluated', 'moved', 'mode']), before: pick(seq.before, ['lateOrders', 'lateDays', 'atRisk', 'minSlackDays', 'lastFinish']), after: pick(seq.after, ['lateOrders', 'lateDays', 'atRisk', 'minSlackDays', 'lastFinish']) },
        quality: {
          ...pick(q, ['days', 'headline', 'wrenches', 'unitsInWork']),
          model: pick(q.model, ['checks', 'failures', 'auc', 'topFifth', 'brier', 'brierBase', 'skill', 'byKind', 'from', 'to']),
          checksThatFailMost: arr(q.drivers).slice(0, 8).map((x) => pick(x, ['kind', 'label', 'checks', 'failed', 'rate'])),
          stepsMostLikelyToFail: arr(q.steps).slice(0, 8).map((x) => ({ ...pick(x, ['serial', 'jobNo', 'orderNo', 'family', 'opNo', 'step', 'stepAr', 'clientStep', 'status', 'kind', 'checksLeft']), chanceOfFailingPercent: x.p })),
        },
        cameraInspections: d.vision,
      };
    },
  },
  {
    name: 'kpis',
    description: 'The plant\'s key performance indicators with their value over the last 30 days, the target, whether on target, the unit, how each is calculated, and the last values of its trend. Can be narrowed to one department or to indicators whose name holds some words. Take it for a named indicator (efficiency, productivity, scrap, lead time, on-time delivery and the like) or for a department\'s performance.',
    input: {
      properties: {
        department: { type: 'string', description: 'Only this department', enum: ['PLANNING', 'WAREHOUSE', 'COPPER', 'MECHANICAL', 'ELECTRICAL', 'QUALITY', 'SHIPPING', 'ENGINEERING'] },
        search: { type: 'string', description: 'Words of the indicator\'s name or code, to narrow the list', maxLength: 60 },
      },
    },
    needs: ['cockpit:read'],
    doing: { en: 'Reading the performance indicators', ar: 'قراءة مؤشرات الأداء' },
    source: screen('/kpis', 'KPIs', 'المؤشرات'),
    list: 40,
    budget: 16_000,
    run: async (c, i) => {
      const d = obj(await c.s.analytics.kpis(c.user, i.department ? { department: text(i.department) } : {}));
      let rows = arr(d.kpis);
      if (i.search) rows = rows.filter((k) => holds(k, ['code', 'name', 'nameAr', 'definition'], text(i.search)));
      // a short list can carry how each is calculated; a long one only what it reads
      const full = rows.length <= 12;
      return {
        from: d.from, to: d.to, shown: rows.length,
        kpis: rows.map((k) => ({
          ...pick(k, full ? ['code', 'name', 'nameAr', 'department', 'unit', 'value', 'target', 'targetText', 'status', 'direction', 'note', 'definition', 'formula', 'frequency', 'owner'] : ['code', 'name', 'nameAr', 'department', 'unit', 'value', 'targetText', 'status']),
          lastValues: full ? arr(k.trend).slice(-6).map((t) => t.value) : undefined,
        })),
      };
    },
  },
  {
    name: 'report',
    description: 'A report of the report centre. Without a code: the list of the reports there are, each with its code, title and how often it is made. With a code: that report over a period, with its opening figures, its columns, its rows and its totals. Codes: daily-production, weekly-production, monthly-production, shift, orders-summary, delayed-orders, delivery-performance, quality-summary, rework, downtime, oee, machine-utilization, capacity-utilization, operator-productivity, material-consumption, inventory-consumption, short-material. The person exports a report as PDF or Excel on the reports screen; you cannot export.',
    input: {
      properties: {
        code: { type: 'string', description: 'The code of the report; left out for the list of reports', maxLength: 40 },
        from: { type: 'string', description: 'First day of the period as YYYY-MM-DD; the report\'s usual period when left out', maxLength: 10 },
        to: { type: 'string', description: 'Last day of the period as YYYY-MM-DD; today when left out', maxLength: 10 },
      },
    },
    needs: ['cockpit:read'],
    doing: { en: 'Reading the report', ar: 'قراءة التقرير' },
    source: (i) => (i.code ? { href: `/reports?report=${encodeURIComponent(text(i.code))}`, en: 'Reports', ar: 'التقارير' } : { href: '/reports', en: 'Reports', ar: 'التقارير' }),
    list: 25,
    budget: 14_000,
    run: async (c, i) => {
      if (!i.code) return { reports: c.s.analytics.catalogue() };
      const day = /^\d{4}-\d{2}-\d{2}$/;
      const q: { from?: string; to?: string } = {};
      if (day.test(text(i.from))) q.from = `${text(i.from)}T00:00:00.000Z`;
      if (day.test(text(i.to))) q.to = `${text(i.to)}T23:59:59.000Z`;
      const r = obj(await c.s.analytics.report(c.user, text(i.code), q));
      return { ...pick(r, ['code', 'title', 'titleAr', 'frequency', 'from', 'to', 'summary', 'totals']), openingFigures: arr(r.highlights).map((h) => pick(h, ['label', 'value', 'unit', 'tone'])), columns: arr(r.columns).map((col) => pick(col, ['key', 'label'])), rows: r.rows };
    },
  },
  {
    name: 'oee',
    description: 'Overall equipment effectiveness of today, live: for each department its OEE with availability, performance and quality, the target and whether on target, and the same for each machine and each workstation. Take it for "how are the machines and the crews running today".',
    input: { properties: {} },
    needs: ['cockpit:read'],
    doing: { en: 'Reading today\'s OEE', ar: 'قراءة الفعالية الكلية لليوم' },
    source: screen('/oee', 'OEE', 'الكفاءة OEE'),
    list: 16,
    run: async (c) => {
      const d = obj(await c.s.oee.live(c.user));
      return {
        ...pick(d, ['at', 'day', 'isToday']),
        departments: arr(d.departments).map((x) => pick(x, ['department', 'code', 'basis', 'resources', 'target', 'targetText', 'status', 'result', 'period'])),
        machines: arr(d.machines).map((x) => pick(x, ['code', 'area', 'oee', 'availability', 'performance', 'quality', 'status'])),
        workstations: arr(d.stations).map((x) => pick(x, ['code', 'area', 'department', 'oee', 'availability', 'performance', 'quality', 'status'])),
      };
    },
  },
  {
    name: 'materials_readiness',
    description: 'How ready the work orders are for production: how many stand in each preparation state, and for each order not yet ready its state, the dates material is expected, its material requests and their state, open and critical shortages, and holds. With an order number: that order\'s readiness checks one by one (package, material, manpower, engineering changes, copper, holds), each passed or not with its reason, and its open shortages. Take it for "what is short", "why is this order not released" and "what waits for material".',
    input: { properties: { order_no: { type: 'string', description: 'A work order number, for the readiness checks of that order', maxLength: 40 } } },
    needs: ['prep:read'],
    doing: { en: 'Reading material readiness', ar: 'قراءة جاهزية المواد' },
    source: screen('/preparation', 'Production preparation', 'تحضير الإنتاج'),
    list: 20,
    budget: 14_000,
    run: async (c, i) => {
      const board = obj(await c.s.prep.board(c.user));
      const orders = arr(board.orders);
      const row = (o: R) => ({ ...pick(o, ['orderNo', 'jobNo', 'status', 'prepStatus', 'priority', 'quantity', 'plannedStart', 'plannedEnd', 'edcSteelParts', 'etaPurchased', 'tag', 'openShortages', 'criticalShortages', 'onHold', 'holdReason']), package: o.package, requests: arr(o.requests).map((r) => pick(r, ['mrNo', 'warehouse', 'status'])) });
      if (i.order_no) {
        const o = orders.find((x) => text(x.orderNo).toLowerCase() === text(i.order_no).toLowerCase());
        if (!o) throw new NotFoundException(`No work order in preparation has the number ${text(i.order_no)}`);
        const [readiness, detail] = await Promise.all([c.s.prep.readiness(c.user, text(o.id)), c.s.prep.detail(c.user, text(o.id))]);
        const full = obj(obj(detail).order);
        const lines = arr(full.materialRequests).flatMap((r) => arr(r.materialRequestLines).filter((l) => l.availability !== 'AVAILABLE').map((l) => ({ request: r.mrNo, warehouse: r.warehouse, ...pick(l, ['requiredQty', 'confirmedQty', 'availability']), item: pick(l.item, ['itemNo', 'description', 'descriptionAr']) })));
        return { order: row(o), readiness: pick(readiness, ['checks', 'canApprove', 'prepStatus', 'override']), linesNotFullyAvailable: lines, shortages: arr(full.shortageItems).map((s) => ({ ...pick(s, ['warehouse', 'requiredQty', 'availableQty', 'shortQty', 'status', 'replenishment', 'replenishmentRef', 'eta', 'note', 'createdAt', 'resolvedAt']), item: pick(s.item, ['itemNo', 'description', 'descriptionAr']), owner: pick(s.owner, ['name', 'nameAr']) })) };
      }
      const waiting = orders.filter((o) => o.prepStatus !== 'READY_FOR_PRODUCTION');
      return { counts: board.counts, notYetReady: waiting.map(row), ready: orders.filter((o) => o.prepStatus === 'READY_FOR_PRODUCTION').map((o) => o.orderNo) };
    },
  },
  {
    name: 'safety_and_cameras',
    description: 'Safety as the permits and alerts screen shows it: the latest safety alerts of the cameras (number, kind such as zone intrusion or missing protective equipment, severity, state, camera and area, when raised, acknowledged and closed), the work permits that are requested or in force with their area and validity, and which alerts and camera inspections have a clip stored and until when it is kept. A clip is watched on the screen; you cannot see footage.',
    input: { properties: { open_only: { type: 'boolean', description: 'Only the alerts that are still open' } } },
    needs: ['safety:read'],
    doing: { en: 'Reading safety alerts and permits', ar: 'قراءة تنبيهات السلامة والتصاريح' },
    source: screen('/safety', 'Permits, LOTO & alerts', 'التصاريح والعزل والتنبيهات'),
    list: 15,
    run: async (c, i) => {
      const factoryId = factoryOf(c.user);
      const [alerts, permits, clips] = await Promise.all([
        c.s.prisma.safetyAlert.findMany({
          where: { factoryId, ...(i.open_only ? { status: { notIn: ['CLOSED', 'FALSE_POSITIVE'] } } : {}) }, orderBy: { createdAt: 'desc' }, take: 15,
          select: { alertNo: true, type: true, severity: true, status: true, confidence: true, escalationLevel: true, createdAt: true, acknowledgedAt: true, closedAt: true, note: true, camera: { select: { code: true, name: true } }, area: { select: { name: true, nameAr: true } }, acknowledgedBy: { select: { name: true, nameAr: true } } },
        }),
        c.s.prisma.permit.findMany({
          where: { factoryId, status: { notIn: ['CLOSED', 'CANCELLED', 'EXPIRED'] } }, orderBy: { createdAt: 'desc' }, take: 15,
          select: { permitNo: true, type: true, status: true, description: true, hazards: true, validFrom: true, validTo: true, createdAt: true, area: { select: { name: true, nameAr: true } }, requestedBy: { select: { name: true, nameAr: true } } },
        }),
        // footage has its own permission; without it the alerts are told and the clips are not
        can(c.user, 'vision:read') ? c.s.clips.list(c.user) : Promise.resolve(null),
      ]);
      return {
        alerts, permitsRequestedOrInForce: permits,
        clips: clips === null ? 'closed to this person (needs the permission to see cameras)' : arr(clips).map((x) => ({ ...pick(x, ['target', 'no', 'eventAt', 'storedAt', 'sample', 'keptUntil']), camera: pick(x.camera, ['code', 'name', 'area', 'areaAr']) })),
      };
    },
  },
  {
    name: 'my_inbox',
    description: 'What waits for the person asking, as their "Waiting for me" screen shows it: how many items, how many urgent or overdue, counted by kind and by area, and each item with what it is, its reference, since when it waits, when it is due and on which role it waits. Take it for "what should I do now" and "what is waiting for me".',
    input: { properties: {} },
    needs: [],
    doing: { en: 'Reading what waits for you', ar: 'قراءة ما ينتظرك' },
    source: screen('/inbox', 'Waiting for me', 'بانتظاري'),
    list: 20,
    run: async (c) => {
      const d = obj(await c.s.inbox.inbox(c.user));
      return { counts: d.counts, note: d.note, items: arr(d.items).map((x) => pick(x, ['kind', 'area', 'ref', 'title', 'jobNo', 'since', 'due', 'ageHours', 'overdue', 'urgent', 'mine', 'waitsOn'])) };
    },
  },
];

export const toolByName = new Map(ASSISTANT_TOOLS.map((t) => [t.name, t]));
