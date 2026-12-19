/**
 * Starter content for a real plant.
 *
 * The demo seed fills a sample plant with sample people, orders and history.
 * A real plant starts from none of that, but it should not start from a blank
 * configuration either: nobody wants to type forty routing steps before the
 * first order. These three packs give it a working base that the plant then
 * edits in Administration:
 *
 *   base     what the screens need to run at all: units, the day shift, reason
 *            codes for waiting and andon calls, the KPI catalogue
 *   layout   a typical switchgear plant: bays, workstations, stock locations
 *   process  the switchgear process library: stages, skills, product families,
 *            LV and MV routings with their checks, inspection and test plans
 *
 * Every row is created by its code and skipped when the code already exists,
 * so a pack can be loaded again later without overwriting the plant's edits.
 */
import type {
  AreaType, CheckpointType, Department, ItpPointType, LocationType, NcrSeverity, PermitType, Prisma, ReasonKind, StationType, TestType, ToolType,
} from '@prisma/client';

import { KPI_CATALOG } from '../mes/kpi.catalog';
import { MV_OPS } from './library/mv-routing';
import { loadMvGuides } from './library/load-guides';

export interface StarterCtx {
  db: Prisma.TransactionClient;
  factoryId: string;
  /** Recorded as the approver of the library's routings and plans. */
  adminId: string;
  hours?: { start: string; end: string; breakMinutes: number; workDays: string };
}

export type PackCounts = Record<string, number>;

const bump = (c: PackCounts, k: string, n = 1) => { c[k] = (c[k] ?? 0) + n; };

// ═════════════════════════════════════════════════════════════ base

const UOMS: Array<[string, string, string]> = [
  ['EA', 'Each', 'قطعة'], ['M', 'Metre', 'متر'], ['KG', 'Kilogram', 'كيلوجرام'], ['SET', 'Set', 'طقم'],
];

const REASONS: Array<[ReasonKind, string, string, string]> = [
  ['WAITING', 'W-MAT', 'Waiting for material', 'انتظار المواد'], ['WAITING', 'W-DRW', 'Waiting for drawing or TQ answer', 'انتظار مخطط أو رد استفسار'],
  ['WAITING', 'W-QC', 'Waiting for QC', 'انتظار الجودة'], ['WAITING', 'W-CRANE', 'Waiting for crane', 'انتظار الرافعة'], ['WAITING', 'W-TOOL', 'Waiting for tool or instrument', 'انتظار أداة'],
  ['WAITING', 'M-BRK', 'Machine breakdown', 'عطل ماكينة'], ['WAITING', 'M-PM', 'Planned maintenance', 'صيانة مخططة'],
  ['WAITING', 'M-TOOL', 'Tooling change / die setup', 'تغيير عدة أو قالب'], ['WAITING', 'M-PWR', 'Power or air supply', 'انقطاع الكهرباء أو الهواء'],
  ['PAUSE', 'P-BREAK', 'Break', 'استراحة'], ['PAUSE', 'P-SHIFT', 'End of shift', 'نهاية الوردية'],
  ['ANDON', 'A-MAT', 'Material missing', 'نقص مواد'], ['ANDON', 'A-DRW', 'Drawing question', 'سؤال على المخطط'], ['ANDON', 'A-QC', 'Need QC', 'مطلوب الجودة'],
  ['ANDON', 'A-CRANE', 'Need crane', 'مطلوب رافعة'], ['ANDON', 'A-SAFE', 'Safety concern', 'ملاحظة سلامة'],
  ['REWORK', 'R-NCR', 'Rework from NCR', 'إعادة عمل من عدم مطابقة'], ['SCRAP', 'S-DMG', 'Damaged in handling', 'تلف أثناء المناولة'],
  ['DEVIATION', 'D-ALT', 'Alternate part', 'قطعة بديلة'], ['OVERRIDE', 'O-QM', 'Quality manager override', 'تجاوز بقرار مدير الجودة'],
];

export async function applyBase(c: StarterCtx): Promise<PackCounts> {
  const { db, factoryId: F } = c;
  const n: PackCounts = {};

  for (const [code, name, nameAr] of UOMS) {
    if (!(await db.uom.findUnique({ where: { code } }))) { await db.uom.create({ data: { code, name, nameAr } }); bump(n, 'units'); }
  }

  // The schedule plans against the DAY pattern; the copper shop has its own.
  const h = c.hours ?? { start: '07:00', end: '17:00', breakMinutes: 60, workDays: 'SUN,MON,TUE,WED,THU' };
  for (const [code, name] of [['DAY', 'Day shift'], ['CU-1', 'Copper shop shift']]) {
    if (await db.shiftPattern.findFirst({ where: { factoryId: F, code } })) continue;
    await db.shiftPattern.create({ data: { factoryId: F, code, name, startTime: h.start, endTime: h.end, breakMinutes: h.breakMinutes, workDays: h.workDays } });
    bump(n, 'shiftPatterns');
  }

  for (const [kind, code, name, nameAr] of REASONS) {
    if (await db.reasonCode.findFirst({ where: { factoryId: F, kind, code } })) continue;
    await db.reasonCode.create({ data: { factoryId: F, kind, code, name, nameAr } });
    bump(n, 'reasonCodes');
  }

  for (const [i, k] of KPI_CATALOG.entries()) {
    if (await db.kpiDefinition.findFirst({ where: { factoryId: F, code: k.code } })) continue;
    await db.kpiDefinition.create({
      data: {
        factoryId: F, code: k.code, name: k.name, nameAr: k.nameAr, department: k.department, definition: k.definition, formula: k.formula, unit: k.unit,
        dataSource: k.dataSource, frequency: k.frequency, target: k.target, targetText: k.targetText, direction: k.direction, owner: k.owner,
        processStep: k.processStep, dashboard: k.dashboard, calcKey: k.calcKey, sortOrder: i,
      },
    });
    bump(n, 'kpis');
  }
  return n;
}

// ═════════════════════════════════════════════════════════════ layout

const AREAS: Array<[string, string, string, AreaType, boolean]> = [
  ['WH', 'Warehouse and kitting', 'المستودع والتجهيز', 'STORES', false],
  ['MECH', 'Mechanical assembly bay', 'عنبر التجميع الميكانيكي', 'MECHANICAL', false],
  ['CU', 'Copper and busbar shop', 'ورشة النحاس والقضبان', 'BUSBAR', false],
  ['ELEC', 'Electrical assembly and wiring bay', 'عنبر التجميع الكهربائي والتوصيل', 'ELECTRICAL', false],
  ['FINAL', 'Final assembly and QC bay', 'عنبر التجميع النهائي والجودة', 'FINAL_ASSEMBLY', false],
  ['HVT', 'HV test area', 'منطقة اختبار الجهد العالي', 'HV_TEST', true],
  ['FAT', 'FAT area', 'منطقة اختبار القبول', 'FAT', false],
  ['DSP', 'Packing and dispatch', 'التغليف والشحن', 'DISPATCH', false],
  ['OFF', 'Offices and engineering', 'المكاتب والهندسة', 'OFFICE', false],
];

/** [code, name, nameAr, area, type, capacity] */
const STATIONS: Array<[string, string, string, string, StationType, number]> = [
  ['RCV-01', 'Goods receiving', 'استلام البضائع', 'WH', 'RECEIVING', 1],
  ['KIT-01', 'Kitting', 'التجهيز', 'WH', 'KITTING', 2],
  ['MEC-01', 'Mechanical assembly 1', 'التجميع الميكانيكي 1', 'MECH', 'MECHANICAL', 1],
  ['MEC-02', 'Mechanical assembly 2', 'التجميع الميكانيكي 2', 'MECH', 'MECHANICAL', 1],
  ['BUS-01', 'Busbar bench', 'طاولة القضبان', 'CU', 'BUSBAR', 1],
  ['DEV-01', 'Device mounting', 'تركيب الأجهزة', 'ELEC', 'DEVICE_MOUNTING', 1],
  ['WIR-01', 'Wiring 1', 'التوصيل 1', 'ELEC', 'WIRING', 1],
  ['WIR-02', 'Wiring 2', 'التوصيل 2', 'ELEC', 'WIRING', 1],
  ['FAS-ME', 'Final assembly: mechanical crew', 'التجميع النهائي: الفريق الميكانيكي', 'FINAL', 'MECHANICAL', 4],
  ['FAS-BB', 'Final assembly: busbar and torque crew', 'التجميع النهائي: فريق القضبان والعزم', 'FINAL', 'BUSBAR', 4],
  ['FAS-WR', 'Final assembly: wiring crew', 'التجميع النهائي: فريق التوصيلات', 'FINAL', 'WIRING', 4],
  ['QC-01', 'Inspection', 'الفحص', 'FINAL', 'INSPECTION', 2],
  ['TST-01', 'Routine test bay', 'منطقة الاختبار الروتيني', 'HVT', 'TEST', 1],
  ['FAT-01', 'FAT bay', 'منطقة اختبار القبول', 'FAT', 'FAT', 1],
  ['PCK-01', 'Packing', 'التغليف', 'DSP', 'PACKING', 1],
  ['DSP-01', 'Loading', 'التحميل', 'DSP', 'DISPATCH', 1],
];

const LOCATIONS: Array<[string, string, LocationType, string]> = [
  ['WH-MAIN', 'Main warehouse', 'WAREHOUSE', 'WH'], ['QUAR', 'Quarantine (incoming inspection)', 'QUARANTINE', 'WH'], ['KIT', 'Kit marshalling', 'KIT_AREA', 'WH'],
  ['LS-MECH', 'Line side: mechanical bay', 'LINE_SIDE', 'MECH'], ['LS-ELEC', 'Line side: electrical bay', 'LINE_SIDE', 'ELEC'], ['WIP', 'Work in progress', 'WIP', 'FINAL'],
  ['FG', 'Finished goods', 'FINISHED_GOODS', 'DSP'], ['SHIP', 'Shipping lane', 'SHIPPING', 'DSP'], ['SCRAP', 'Scrap', 'SCRAP', 'WH'],
];

export async function applyLayout(c: StarterCtx): Promise<PackCounts> {
  const { db, factoryId: F } = c;
  const n: PackCounts = {};
  const areaId: Record<string, string> = {};
  for (const [i, [code, name, nameAr, type, restricted]] of AREAS.entries()) {
    const cur = await db.area.findFirst({ where: { factoryId: F, code } });
    if (cur) { areaId[code] = cur.id; continue; }
    areaId[code] = (await db.area.create({ data: { factoryId: F, code, name, nameAr, type, isRestricted: restricted, sortOrder: i } })).id;
    bump(n, 'areas');
  }
  for (const [code, name, nameAr, area, type, capacity] of STATIONS) {
    if (await db.station.findFirst({ where: { factoryId: F, code } })) continue;
    await db.station.create({ data: { factoryId: F, areaId: areaId[area], code, name, nameAr, type, capacity, hasPrinter: type === 'KITTING' || type === 'PACKING' || type === 'RECEIVING' } });
    bump(n, 'stations');
  }
  for (const [code, name, type, area] of LOCATIONS) {
    if (await db.inventoryLocation.findFirst({ where: { factoryId: F, code } })) continue;
    await db.inventoryLocation.create({ data: { factoryId: F, code, name, type, areaId: areaId[area] } });
    bump(n, 'stockLocations');
  }
  return n;
}

// ═════════════════════════════════════════════════════════════ process library

const STAGES: Array<[string, string, string, string, number]> = [
  ['KIT', 'Kitting', 'التجهيز', '#64748b', 10], ['PCA', 'Power cell assembly', 'تجميع خلية القدرة', '#0ea5e9', 11], ['LVC', 'LV compartment', 'حجرة الجهد المنخفض', '#38bdf8', 12],
  ['AFL', 'Assembly front line', 'خط التجميع الأمامي', '#0284c7', 13], ['MECH', 'Mechanical', 'الميكانيكا', '#0ea5e9', 20], ['BUSBAR', 'Busbar', 'القضبان', '#f59e0b', 30],
  ['DEVICE', 'Devices', 'الأجهزة', '#8b5cf6', 40], ['EA', 'Electrical assembly', 'التجميع الكهربائي', '#8b5cf6', 41], ['WIRING', 'Wiring', 'التوصيل', '#6366f1', 50],
  ['WC', 'Wiring and cables', 'التوصيلات والكابلات', '#6366f1', 51], ['DA', 'Door assembly', 'تجميع الأبواب', '#a855f7', 52], ['IPQC', 'In-process QC', 'فحص أثناء التصنيع', '#14b8a6', 60],
  ['PX', 'Panel completion', 'استكمال اللوحة', '#f59e0b', 61], ['ST', 'Traceability station', 'محطة التتبع', '#14b8a6', 65], ['FINAL', 'Final assembly', 'التجميع النهائي', '#22c55e', 70],
  ['IQI', 'Integrated quality inspection', 'الفحص المتكامل للجودة', '#22c55e', 75], ['TEST', 'Routine test', 'الاختبار', '#ef4444', 80], ['FAT', 'FAT', 'القبول', '#ec4899', 90],
  ['PACK', 'Packing', 'التغليف', '#0B5134', 100],
];

const SKILLS: Array<[string, string, string, boolean]> = [
  ['MECH_ASSY', 'Enclosure and mechanical assembly', 'التجميع الميكانيكي', false],
  ['BUSBAR_TORQUE', 'Busbar fitting and torque', 'تركيب القضبان والعزم', true],
  ['DEVICE_MOUNT', 'Device mounting', 'تركيب الأجهزة', false],
  ['LV_WIRING', 'LV control wiring', 'توصيلات التحكم', false],
  ['IPQC', 'In-process inspection', 'الفحص أثناء التصنيع', true],
  ['HV_TEST_AUTH', 'HV test: authorised person', 'اختبار الجهد العالي: شخص مخول', true],
  ['CRANE_OP', 'Overhead crane operation', 'تشغيل الرافعة العلوية', true],
];

const FAMILIES: Array<[string, string, string, string]> = [
  ['LV-MDB', 'LV main distribution board', 'لوحة توزيع رئيسية', 'IEC 61439-2'],
  ['LV-SMDB', 'LV sub-main distribution board', 'لوحة توزيع فرعية', 'IEC 61439-2'],
  ['LV-MCC', 'Motor control centre', 'مركز التحكم في المحركات', 'IEC 61439-2'],
  ['MV-SWG', 'MV metal-enclosed switchgear', 'لوحات الجهد المتوسط', 'IEC 62271-200'],
];

/** [code, name, nameAr, type, unit, lower, upper, secondPerson, photo, clause, ctq] */
const CHECKPOINTS: Array<[string, string, string, CheckpointType, string | null, number | null, number | null, boolean, boolean, string | null, boolean]> = [
  ['CP-MECH-VIS', 'Enclosure, doors, gland plates and earthing straps', 'الهيكل والأبواب وأشرطة التأريض', 'VISUAL', null, null, null, false, false, null, false],
  ['CP-BUS-TQ', 'Busbar joint torque per drawing', 'عزم وصلات القضبان حسب المخطط', 'TORQUE', 'Nm', null, null, false, false, 'IEC 61439-1 11.6', true],
  ['CP-BUS-PHOTO', 'Photo of busbar joints before covers', 'صورة الوصلات قبل الأغطية', 'PHOTO', null, null, null, false, true, null, false],
  ['CP-DEV-SCAN', 'All devices scanned against the BOM', 'مسح كل الأجهزة مقابل قائمة المواد', 'SCAN_VERIFY', null, null, null, false, false, 'IEC 61439-1 11.5', true],
  ['CP-WIRE-PTP', 'Point-to-point wiring check against wire list', 'فحص التوصيلات نقطة بنقطة', 'CHECKLIST', null, null, null, false, false, 'IEC 61439-1 11.10', false],
  ['CP-CLEAR', 'Clearance phase to phase (min.)', 'المسافة الهوائية بين الأطوار', 'MEASUREMENT', 'mm', 8, null, true, false, 'IEC 61439-1 11.3', true],
  ['CP-EARTH', 'Protective circuit continuity', 'استمرارية دائرة الحماية', 'MEASUREMENT', 'Ω', null, 0.1, true, false, 'IEC 61439-1 11.4', true],
  ['CP-LABEL', 'Labels, nameplate and warning signs', 'الملصقات ولوحة البيانات والتحذيرات', 'VISUAL', null, null, null, false, true, null, false],
  ['CP-COVERS', 'Covers, shrouds and IP gaskets fitted', 'تركيب الأغطية والحشوات', 'VISUAL', null, null, null, false, false, 'IEC 61439-1 11.2', false],
  ['CP-MV-PC', 'Power cell CTQ: shutters, racking, interlocks and earthing', 'خلية القدرة: الحواجز والسحب والأقفال والتأريض', 'CHECKLIST', null, null, null, false, false, 'IEC 62271-200', true],
  ['CP-MV-LV', 'LV compartment CTQ: dimensions, gland plate, earthing', 'حجرة الجهد المنخفض: الأبعاد ولوحة المداخل والتأريض', 'CHECKLIST', null, null, null, false, false, null, true],
  ['CP-MV-TQ', 'Busbar joint torque per checklist', 'عزم وصلات القضبان حسب القائمة', 'TORQUE', 'Nm', null, null, false, false, 'IEC 62271-1 7.4', true],
  ['CP-MV-HEAT', 'Heat shrink on busbars and joint boots', 'العزل الحراري على القضبان والوصلات', 'VISUAL', null, null, null, false, false, null, true],
  ['CP-MV-CLEAR', 'Phase-to-phase clearance, 12 kV (min. 125 mm)', 'المسافة بين الأطوار 12 ك.ف (125 مم على الأقل)', 'MEASUREMENT', 'mm', 125, null, false, false, 'IEC 62271-1', true],
  ['CP-MV-EARTH', 'Main earth bar continuity', 'استمرارية قضيب التأريض الرئيسي', 'MEASUREMENT', 'Ω', null, 0.1, false, false, 'IEC 62271-200 5.3', true],
  ['CP-MV-DEV', 'Electrical CTQ: device ratings, positions and labels match the drawing', 'خاصية جودة حرجة كهربائية: قيم الأجهزة ومواقعها وعلاماتها مطابقة للمخطط', 'CHECKLIST', null, null, null, false, false, 'IEC 62271-200', true],
  ['CP-MV-SELF-LV', 'Self-inspection: LV box complete, fixings tight, gland plate fitted, no debris', 'فحص ذاتي: صندوق الجهد المنخفض مكتمل والتثبيت محكم ولوحة المداخل مركبة ولا مخلفات', 'CHECKLIST', null, null, null, false, false, null, false],
  ['CP-MV-SELF-DOOR', 'Self-inspection: door devices, lighting wiring and labels per the drawing', 'فحص ذاتي: أجهزة الباب وتوصيلات الإنارة والعلامات حسب المخطط', 'CHECKLIST', null, null, null, false, false, null, false],
];

/** LV routing: [opNo, name, nameAr, stage, areaType, stationType, dept, skill, minLevel, std min, holdPoint, permit, preds, checkpoints] */
type LvOp = [number, string, string, string, AreaType, StationType | null, Department, string | null, number, number, boolean, PermitType | null, number[], string[]];
const LV_OPS: LvOp[] = [
  [10, 'Kit issue to line', 'صرف الطقم للخط', 'KIT', 'STORES', 'KITTING', 'WAREHOUSE', null, 1, 30, false, null, [], []],
  [20, 'Enclosure assembly and earthing', 'تجميع الهيكل والتأريض', 'MECH', 'MECHANICAL', 'MECHANICAL', 'MECHANICAL', 'MECH_ASSY', 2, 240, false, null, [10], ['CP-MECH-VIS']],
  [30, 'Busbar fit and torque', 'تركيب القضبان وربطها بالعزم', 'BUSBAR', 'BUSBAR', 'BUSBAR', 'MECHANICAL', 'BUSBAR_TORQUE', 2, 360, false, null, [20], ['CP-BUS-TQ', 'CP-BUS-PHOTO']],
  [40, 'Device mounting (scan-to-verify)', 'تركيب الأجهزة مع التحقق بالمسح', 'DEVICE', 'ELECTRICAL', 'DEVICE_MOUNTING', 'ELECTRICAL', 'DEVICE_MOUNT', 2, 300, false, null, [20], ['CP-DEV-SCAN']],
  [50, 'Control wiring', 'توصيلات التحكم', 'WIRING', 'ELECTRICAL', 'WIRING', 'ELECTRICAL', 'LV_WIRING', 2, 480, false, null, [40], ['CP-WIRE-PTP']],
  [60, 'In-process QC (hold point)', 'فحص الجودة أثناء التصنيع (نقطة توقف)', 'IPQC', 'FINAL_ASSEMBLY', 'INSPECTION', 'QUALITY', 'IPQC', 2, 60, true, null, [30, 50], ['CP-CLEAR', 'CP-EARTH', 'CP-LABEL']],
  [70, 'Final assembly and covers', 'التجميع النهائي والأغطية', 'FINAL', 'FINAL_ASSEMBLY', 'MECHANICAL', 'MECHANICAL', 'MECH_ASSY', 2, 120, false, null, [60], ['CP-COVERS']],
  [80, 'Routine tests IEC 61439-1 cl. 11', 'الاختبارات الروتينية', 'TEST', 'HV_TEST', 'TEST', 'QUALITY', 'HV_TEST_AUTH', 3, 180, false, 'HV_TEST', [70], []],
  [90, 'Factory acceptance test', 'اختبار القبول في المصنع', 'FAT', 'FAT', 'FAT', 'QUALITY', null, 1, 120, false, null, [80], []],
  [100, 'Packing and shipping marks', 'التغليف وعلامات الشحن', 'PACK', 'DISPATCH', 'PACKING', 'SHIPPING', null, 1, 90, false, null, [90], []],
];
const LV_ROUTINGS: Array<[string, number]> = [['LV-MDB', 1], ['LV-SMDB', 0.55], ['LV-MCC', 1.3]];

const ITP_LV: Array<[string, ItpPointType, number | null, string | null, boolean]> = [
  ['Incoming inspection of critical devices (IQC)', 'INSPECTION', 10, null, false], ['Enclosure and earthing check', 'INSPECTION', 20, 'CP-MECH-VIS', false],
  ['Busbar torque record', 'REVIEW', 30, 'CP-BUS-TQ', false], ['Device scan-to-verify record', 'REVIEW', 40, 'CP-DEV-SCAN', false],
  ['Point-to-point wiring check', 'INSPECTION', 50, 'CP-WIRE-PTP', false], ['In-process QC: clearances and protective circuit', 'HOLD', 60, 'CP-CLEAR', false],
  ['Routine tests IEC 61439-1 clause 11', 'WITNESS', 80, null, true], ['Factory acceptance test', 'WITNESS', 90, null, true], ['Data book review before release', 'HOLD', 100, null, false],
];
const ITP_MV: Array<[string, ItpPointType, number | null, string | null, boolean]> = [
  ['Power cell CTQ verification', 'HOLD', 30, 'CP-MV-PC', false], ['LV compartment CTQ verification', 'HOLD', 60, 'CP-MV-LV', false], ['Busbar torque checklist', 'REVIEW', 120, 'CP-MV-TQ', false],
  ['Traceability station: clearance and earthing', 'INSPECTION', 270, 'CP-MV-CLEAR', false], ['Integrated quality inspection', 'HOLD', 280, null, false],
  ['FAT-1 (customer witness)', 'WITNESS', 290, null, true], ['FAT-2 closure', 'WITNESS', 300, null, true],
];

/** [clause, name, method, unit, lower, upper, instrument, expected, mandatory] */
type TpItem = [string, string, string, string | null, number | null, number | null, ToolType | null, string | null, boolean];
const TP_LV: TpItem[] = [
  ['11.2', 'Degree of protection of enclosures', 'Visual inspection against declared IP', null, null, null, null, 'IP features present', true],
  ['11.3', 'Clearances (phase to phase, min.)', 'Measurement at the smallest gap', 'mm', 8, null, 'OTHER', null, true],
  ['11.4', 'Protective circuit continuity', 'Resistance, exposed conductive parts to PE, 10 A', 'Ω', null, 0.1, 'MICRO_OHMMETER', null, true],
  ['11.5', 'Incorporation of built-in components', 'Check against the as-built BOM', null, null, null, null, 'Matches BOM', true],
  ['11.6', 'Internal circuits and connections', 'Torque marking and sample check', null, null, null, 'TORQUE_WRENCH', 'Sample in tolerance', true],
  ['11.7', 'Terminals for external conductors', 'Visual', null, null, null, null, 'Size and type per drawing', true],
  ['11.8', 'Mechanical operation', 'Operate devices, interlocks and draw-out mechanisms', null, null, null, null, 'Operates correctly', true],
  ['11.9', 'Power-frequency withstand 2.2 kV r.m.s., 1 s (Ui 1000 V)', 'Main circuits to earth and between phases', null, null, null, 'HV_TESTER', 'No breakdown', true],
  ['11.9', 'Insulation resistance at 1000 V d.c.', 'After withstand test', 'MΩ', 1, null, 'IR_TESTER', null, true],
  ['11.10', 'Wiring, operational performance and function', 'Functional test of control and metering circuits', null, null, null, 'MULTIMETER', 'All functions correct', true],
];
const TP_MV: TpItem[] = [
  ['8.2', 'Power-frequency withstand, main circuit 28 kV 1 min', 'Each phase to earth and between phases', null, null, null, 'HV_TESTER', 'No breakdown', true],
  ['8.3', 'Dielectric test on auxiliary circuits 2 kV 1 min', 'Auxiliary and control circuits to earth', null, null, null, 'HV_TESTER', 'No breakdown', true],
  ['8.4', 'Measurement of main circuit resistance', 'DC 100 A, per phase', 'µΩ', null, 120, 'MICRO_OHMMETER', null, true],
  ['8.5', 'Tightness test', 'Not applicable to air-insulated units', null, null, null, null, 'N/A', false],
  ['8.6', 'Design and visual checks', 'Against GA, SLD and name plate schedule', null, null, null, null, 'Matches drawings', true],
  ['8.101', 'Mechanical operation and interlocks', '5 close/open operations, racking, earthing switch interlocks', null, null, null, null, 'Operates correctly', true],
  ['CTQ-1', 'CT polarity and ratio', 'Primary injection', null, null, null, 'PRIMARY_INJECTION', 'Ratio and polarity correct', true],
  ['CTQ-2', 'Protection relay secondary injection', 'Trip curves and settings', null, null, null, 'MULTIMETER', 'Trips within setting', true],
  ['CTQ-3', 'Insulation resistance 5 kV DC', 'Main circuit after withstand', 'MΩ', 1000, null, 'IR_TESTER', null, true],
];

const DEFECTS: Array<[string, string, string, string, NcrSeverity]> = [
  ['D-TORQUE', 'Joint torque out of tolerance', 'عزم الوصلة خارج الحدود', 'Busbar', 'MAJOR'], ['D-MARKER', 'Wire marker missing or wrong', 'علامة سلك مفقودة أو خاطئة', 'Wiring', 'MINOR'],
  ['D-WRONGDEV', 'Wrong device fitted', 'تركيب جهاز خاطئ', 'Devices', 'CRITICAL'], ['D-CLEAR', 'Clearance below minimum', 'مسافة هوائية أقل من الحد', 'Busbar', 'CRITICAL'],
  ['D-EARTH', 'Protective circuit continuity high', 'مقاومة دائرة الحماية مرتفعة', 'Earthing', 'MAJOR'], ['D-PAINT', 'Paint or surface damage', 'تلف الطلاء', 'Mechanical', 'MINOR'],
  ['D-DOC', 'Documentation error', 'خطأ في المستندات', 'Documents', 'MINOR'], ['D-SUPP', 'Supplier defect', 'عيب من المورد', 'Supplier', 'MAJOR'],
  ['D-WIRING', 'Wiring error against wire list', 'خطأ توصيل مقابل قائمة الأسلاك', 'Wiring', 'MAJOR'],
];

const NOTICES: Array<[string, string, string, string, string, string, Department | null]> = [
  ['SN-PPE-01', 'PPE: safety shoes, gloves and glasses on the shop floor', 'معدات الوقاية: حذاء السلامة والقفازات والنظارات', 'Wear safety shoes, cut-resistant gloves and safety glasses in all bays.', 'ارتدِ حذاء السلامة والقفازات المقاومة للقطع ونظارات السلامة في جميع العنابر.', 'PPE', null],
  ['SN-CRANE-01', 'Crane lifts: keep clear of suspended loads', 'الرافعات: ابتعد عن الأحمال المعلقة', 'Use tag lines; nobody under a suspended section; signaller only.', 'استخدم حبال التوجيه؛ لا أحد تحت الحمل المعلق؛ إشارات من المسؤول فقط.', 'PRECAUTION', 'MECHANICAL'],
  ['SN-TORQUE-01', 'Torque: calibrated wrench only, follow the sequence', 'العزم: مفتاح معاير فقط واتبع التسلسل', 'Use only a calibrated torque wrench and follow the checklist sequence; record every joint.', 'استخدم مفتاح عزم معاير فقط واتبع تسلسل القائمة وسجل كل وصلة.', 'NOTICE', 'MECHANICAL'],
  ['SN-ELEC-01', 'Electrical: no work on energised circuits', 'الكهرباء: لا عمل على دوائر مكهربة', 'Test before touch. Lock-out tag-out on any test supply.', 'اختبر قبل اللمس. العزل والإقفال على أي مصدر اختبار.', 'PRECAUTION', 'ELECTRICAL'],
  ['SN-CU-01', 'Copper shop: machine guards and hearing protection', 'ورشة النحاس: حواجز الماكينات وحماية السمع', 'Keep guards closed on punching and bending machines; hearing protection at the saw.', 'أبقِ الحواجز مغلقة على ماكينات التخريم والثني؛ حماية السمع عند المنشار.', 'PPE', 'COPPER'],
];

export async function applyProcess(c: StarterCtx): Promise<PackCounts> {
  const { db, factoryId: F, adminId } = c;
  const n: PackCounts = {};
  const now = new Date();

  const stage: Record<string, string> = {};
  for (const [code, name, nameAr, color, sortOrder] of STAGES) {
    const cur = await db.stage.findFirst({ where: { factoryId: F, code } });
    stage[code] = cur?.id ?? (await db.stage.create({ data: { factoryId: F, code, name, nameAr, color, sortOrder } })).id;
    if (!cur) bump(n, 'stages');
  }
  const skill: Record<string, string> = {};
  for (const [code, name, nameAr, cert] of SKILLS) {
    const cur = await db.skill.findFirst({ where: { factoryId: F, code } });
    skill[code] = cur?.id ?? (await db.skill.create({ data: { factoryId: F, code, name, nameAr, requiresCertificate: cert, validityMonths: cert ? 24 : null } })).id;
    if (!cur) bump(n, 'skills');
  }
  const fam: Record<string, string> = {};
  for (const [code, name, nameAr, standard] of FAMILIES) {
    const cur = await db.productFamily.findFirst({ where: { factoryId: F, code } });
    fam[code] = cur?.id ?? (await db.productFamily.create({ data: { factoryId: F, code, name, nameAr, standard, requiresCustomerTag: code === 'MV-SWG' } })).id;
    if (!cur) bump(n, 'productFamilies');
  }
  const cp: Record<string, string> = {};
  for (const [code, name, nameAr, type, unit, lo, hi, second, photo, clause, ctq] of CHECKPOINTS) {
    const cur = await db.checkpointDefinition.findFirst({ where: { factoryId: F, code } });
    cp[code] = cur?.id ?? (await db.checkpointDefinition.create({ data: { factoryId: F, code, name, nameAr, type, unit, lowerLimit: lo, upperLimit: hi, requiresSecondPerson: second, requiresPhoto: photo, clause, isCtq: ctq } })).id;
    if (!cur) bump(n, 'checkpoints');
  }
  for (const [code, name, nameAr, category, severity] of DEFECTS) {
    if (await db.defectCode.findFirst({ where: { factoryId: F, code } })) continue;
    await db.defectCode.create({ data: { factoryId: F, code, name, nameAr, category, severity } });
    bump(n, 'defectCodes');
  }
  for (const [code, title, titleAr, body, bodyAr, kind, department] of NOTICES) {
    if (await db.safetyNotice.findFirst({ where: { factoryId: F, code } })) continue;
    await db.safetyNotice.create({ data: { factoryId: F, code, title, titleAr, body, bodyAr, kind, department, isMandatory: true, validFrom: now } });
    bump(n, 'safetyNotices');
  }

  // Test plans first: a family points at its default plan.
  const plan = async (code: string, title: string, type: TestType, family: string, standard: string, items: TpItem[]) => {
    const cur = await db.testPlan.findFirst({ where: { factoryId: F, code } });
    if (cur) return cur.id;
    const tp = await db.testPlan.create({ data: { factoryId: F, code, version: 1, title, type, familyId: fam[family], standard, status: 'APPROVED', approvedById: adminId, approvedAt: now } });
    await db.testPlanItem.createMany({
      data: items.map(([clause, name, method, unit, lowerLimit, upperLimit, instrumentType, expectedText, isMandatory], i) => ({ testPlanId: tp.id, seq: i + 1, clause, name, method, unit, lowerLimit, upperLimit, instrumentType, expectedText, isMandatory })),
    });
    bump(n, 'testPlans');
    return tp.id;
  };
  const tpLv = await plan('TP-61439-LV', 'Routine verification IEC 61439-1 clause 11: LV assemblies', 'ROUTINE_61439', 'LV-MDB', 'IEC 61439-1 clause 11', TP_LV);
  const tpMv = await plan('TP-62271-MV', 'Routine tests IEC 62271-200: MV switchgear', 'ROUTINE_62271', 'MV-SWG', 'IEC 62271-200 clause 8', TP_MV);

  // LV routings: one per family, the same ten steps with times scaled to the size of the board.
  for (const [famCode, scale] of LV_ROUTINGS) {
    const code = `RT-${famCode}`;
    if (await db.routingTemplate.findFirst({ where: { factoryId: F, code } })) continue;
    const r = await db.routingTemplate.create({ data: { factoryId: F, familyId: fam[famCode], code, version: 1, status: 'AFC', description: `Standard routing for ${famCode} (starter library: review the steps and times)`, approvedById: adminId, approvedAt: now } });
    const byNo: Record<number, string> = {};
    for (const [opNo, name, nameAr, st, areaType, stationType, department, sk, lvl, std, hold, permit, , cps] of LV_OPS) {
      const op = await db.routingOperation.create({
        data: {
          routingId: r.id, opNo, name, nameAr, stageId: stage[st], areaType, stationType, department, skillId: sk ? skill[sk] : null, minSkillLevel: lvl,
          stdMinutes: Math.round(std * scale), stdDriver: 'per section', isHoldPoint: hold, requiresPermit: permit, parallelGroup: opNo === 30 || opNo === 40 ? 'AFTER-MECH' : null,
        },
      });
      byNo[opNo] = op.id;
      for (const [i, k] of cps.entries()) await db.checkpointMatrix.create({ data: { routingOperationId: op.id, checkpointId: cp[k], isMandatory: k !== 'CP-BUS-PHOTO', sortOrder: i } });
    }
    for (const op of LV_OPS) for (const p of op[12]) await db.routingOpDependency.create({ data: { operationId: byNo[op[0]], predecessorId: byNo[p] } });
    const f = await db.productFamily.findUnique({ where: { id: fam[famCode] } });
    await db.productFamily.update({ where: { id: fam[famCode] }, data: { defaultRoutingId: f?.defaultRoutingId ?? r.id, defaultTestPlanId: f?.defaultTestPlanId ?? tpLv } });
    bump(n, 'routings');
  }

  // MV routing from the client task list.
  if (!(await db.routingTemplate.findFirst({ where: { factoryId: F, code: 'RT-MV-SWG' } }))) {
    const r = await db.routingTemplate.create({ data: { factoryId: F, familyId: fam['MV-SWG'], code: 'RT-MV-SWG', version: 1, status: 'AFC', description: 'MV switchgear unit routing (PCA, LVC, AFL, EA, WC, DA, PX, ST, IQI, FAT, SH). Starter library: review the steps and times', approvedById: adminId, approvedAt: now } });
    const byNo: Record<number, string> = {};
    for (const [opNo, step, name, nameAr, st, department, areaType, stationType, sk, std, , fl] of MV_OPS) {
      const op = await db.routingOperation.create({
        data: {
          routingId: r.id, opNo, name, nameAr, stageId: stage[st], areaType, stationType, skillId: sk ? skill[sk] : null, minSkillLevel: 2, stdMinutes: std, stdDriver: 'per unit',
          isHoldPoint: !!fl?.hold, department, clientStep: step, requiresApproval: !!fl?.approval, isCritical: !!fl?.critical, selfInspection: !!fl?.self, notifyOnComplete: fl?.notify ?? null,
        },
      });
      byNo[opNo] = op.id;
      for (const [i, k] of (fl?.cps ?? []).entries()) await db.checkpointMatrix.create({ data: { routingOperationId: op.id, checkpointId: cp[k], isMandatory: k !== 'CP-MV-TQ', sortOrder: i } });
    }
    for (const op of MV_OPS) for (const p of op[10]) await db.routingOpDependency.create({ data: { operationId: byNo[op[0]], predecessorId: byNo[p] } });
    // The step guides of the client process: instructions, drawings, pictures and the photos each step asks for.
    bump(n, 'stepGuides', (await loadMvGuides(db, F, r.id, { id: adminId })).guides);
    const f = await db.productFamily.findUnique({ where: { id: fam['MV-SWG'] } });
    await db.productFamily.update({ where: { id: fam['MV-SWG'] }, data: { defaultRoutingId: f?.defaultRoutingId ?? r.id, defaultTestPlanId: f?.defaultTestPlanId ?? tpMv } });
    bump(n, 'routings');
  }

  const itp = async (code: string, title: string, family: string, reference: string, acceptance: string, lines: typeof ITP_LV) => {
    if (await db.itp.findFirst({ where: { factoryId: F, code } })) return;
    const row = await db.itp.create({ data: { factoryId: F, code, version: 1, title, familyId: fam[family], status: 'APPROVED', approvedById: adminId, approvedAt: now } });
    await db.itpLine.createMany({
      data: lines.map(([activity, pointType, routingOpNo, k, customerWitness], i) => ({ itpId: row.id, seq: i + 1, activity, pointType, routingOpNo, checkpointId: k ? cp[k] : null, customerWitness, reference, acceptance })),
    });
    bump(n, 'inspectionPlans');
  };
  await itp('ITP-LV', 'Inspection and test plan: LV assemblies', 'LV-MDB', 'IEC 61439-1/-2', 'Per drawing and standard', ITP_LV);
  await itp('ITP-MV', 'Inspection and test plan: MV switchgear', 'MV-SWG', 'IEC 62271-200', 'Per drawing, CTQ list and standard', ITP_MV);

  return n;
}
