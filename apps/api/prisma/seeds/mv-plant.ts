/**
 * MV switchgear plant data for the client's process (requirement pack of
 * Dec 2026): the MV routing built from the client's task list (PCA, LVC, AFL,
 * EA, WC, DA, PX, ST, IQI, FAT-1/FAT-2, SH), the copper/busbar shop with its
 * machines, operator preparation data (tools with calibration, safety
 * notices), the KPI catalogue, eight weeks of MV history, and the live jobs
 * that the demo flow then moves through the real services.
 *
 * Every name, job, tag and number here is sample data.
 */
import { createHash } from 'crypto';
import { Prisma, type PrismaClient, type AreaType, type StationType, type Department, type CopperOpType, type MachineType, type UserRole, type WiringCircuitType, type NameplatePosition } from '@prisma/client';

import { KPI_CATALOG } from '../../src/modules/mes/kpi.catalog';
import { AnalyticsService, kpiStatus } from '../../src/modules/mes/analytics.service';
import { DOSSIER_SECTIONS } from '../../src/modules/mes/dossier.sections';
import { IQI_CHECKLIST } from '../../src/modules/mes/floor.service';
import { copperRoute } from '../../src/modules/mes/copper.route';
import { EMPLOYEE_NAME_AR } from './names-ar';

export interface MvContext {
  prisma: PrismaClient;
  F: string;
  enterpriseId: string;
  pw: string;
  pin: string;
  users: Record<string, string>;
  areas: Record<string, string>;
  stations: Record<string, string>;
  items: Record<string, string>;
  cls: Record<string, string>;
  uoms: Record<string, string>;
  mfr: Record<string, string>;
  sup: Record<string, string>;
  cust: Record<string, string>;
  proj: Record<string, string>;
  stage: Record<string, string>;
  fam: Record<string, string>;
  cp: Record<string, string>;
  skills: Record<string, string>;
  teams: Record<string, string>;
  emps: Record<string, string>;
  tools: Record<string, string>;
  defects: Record<string, string>;
  loc: Record<string, string>;
  ago: (days: number, hour?: number, min?: number) => Date;
  ahead: (days: number, hour?: number) => Date;
  rand: () => number;
  pick: <T>(xs: T[], i: number) => T;
}

/** MV routing from the client's task list: [opNo, step, name, nameAr, stage, dept, area, station, skill, std min, preds, flags]. */
type MvOp = [number, string, string, string, string, Department, AreaType, StationType | null, string | null, number, number[], { approval?: boolean; hold?: boolean; critical?: boolean; self?: boolean; notify?: string; cps?: string[] }?];
export const MV_OPS: MvOp[] = [
  [10, 'PCA-03', 'Assemble power cell structure and mechanical components (PCA-03, PCA-04)', 'تجميع خلية القدرة والمكونات الميكانيكية', 'PCA', 'MECHANICAL', 'MECHANICAL', 'MECHANICAL', 'MECH_ASSY', 180, []],
  [20, 'PCA-05', 'Scan traceable components and record genealogy (PCA-05, PCA-06)', 'مسح المكونات المتتبعة وتسجيل السلسلة', 'PCA', 'MECHANICAL', 'MECHANICAL', 'MECHANICAL', 'MECH_ASSY', 20, [10]],
  [30, 'PCA-07', 'Power cell CTQ verification and approval (PCA-07, PCA-08)', 'التحقق من خصائص الجودة الحرجة لخلية القدرة واعتمادها', 'PCA', 'MECHANICAL', 'MECHANICAL', 'MECHANICAL', 'MECH_ASSY', 30, [20], { approval: true, critical: true, cps: ['CP-MV-PC'] }],
  [40, 'LVC-03', 'Assemble LV compartment box and structural components (LVC-03, LVC-04)', 'تجميع صندوق حجرة الجهد المنخفض', 'LVC', 'MECHANICAL', 'MECHANICAL', 'MECHANICAL', 'MECH_ASSY', 150, []],
  [50, 'LVC-05', 'Verify LV compartment completion and record genealogy (LVC-05, LVC-06)', 'التحقق من اكتمال حجرة الجهد المنخفض', 'LVC', 'MECHANICAL', 'MECHANICAL', 'MECHANICAL', 'MECH_ASSY', 20, [40], { self: true, cps: ['CP-MV-SELF-LV'] }],
  [60, 'LVC-07', 'LV compartment CTQ verification, approval and release to wiring (LVC-07..LVC-09)', 'التحقق والاعتماد والإفراج للتوصيلات الكهربائية', 'LVC', 'MECHANICAL', 'MECHANICAL', 'MECHANICAL', 'MECH_ASSY', 30, [50], { approval: true, critical: true, notify: 'PRODUCTION_SUPERVISOR', cps: ['CP-MV-LV'] }],
  [70, 'AFL-03', 'Assemble enclosure components and mechanical accessories (AFL-03, AFL-04)', 'تجميع مكونات الهيكل والملحقات الميكانيكية', 'AFL', 'MECHANICAL', 'MECHANICAL', 'MECHANICAL', 'MECH_ASSY', 180, [30, 60]],
  [80, 'AFL-05', 'Install doors, hinges, covers and mounting hardware (AFL-05, AFL-06)', 'تركيب الأبواب والمفصلات والأغطية', 'AFL', 'MECHANICAL', 'MECHANICAL', 'MECHANICAL', 'MECH_ASSY', 120, [70]],
  [90, 'AFL-08', 'Complete front line and hand over to electrical (AFL-07..AFL-09)', 'إكمال خط التجميع الأمامي والتسليم للكهرباء', 'AFL', 'MECHANICAL', 'MECHANICAL', 'MECHANICAL', 'MECH_ASSY', 20, [80], { approval: true, notify: 'PRODUCTION_SUPERVISOR' }],
  [100, 'PX-01', 'Install busbars (PX-01)', 'تركيب القضبان النحاسية', 'PX', 'MECHANICAL', 'FINAL_ASSEMBLY', 'BUSBAR', 'BUSBAR_TORQUE', 180, [90]],
  [110, 'PX-02', 'Install CTs, verify spacing and alignment, record serials (PX-02, PX-03)', 'تركيب محولات التيار والتحقق من المسافات وتسجيل الأرقام', 'PX', 'MECHANICAL', 'FINAL_ASSEMBLY', 'BUSBAR', 'BUSBAR_TORQUE', 60, [100]],
  [120, 'PX-11', 'Torque tightening sequence against the checklist (PX-09..PX-15)', 'تسلسل الربط بالعزم حسب قائمة التحقق', 'PX', 'MECHANICAL', 'FINAL_ASSEMBLY', 'BUSBAR', 'BUSBAR_TORQUE', 90, [110], { critical: true, cps: ['CP-MV-TQ'] }],
  [130, 'EA-03', 'Verify electrical components by barcode scan (EA-03)', 'التحقق من المكونات الكهربائية بالمسح', 'EA', 'ELECTRICAL', 'ELECTRICAL', 'DEVICE_MOUNTING', 'DEVICE_MOUNT', 30, [60]],
  [140, 'EA-04', 'Assemble electrical devices in the compartment (EA-04, EA-05)', 'تركيب الأجهزة الكهربائية داخل الحجرة', 'EA', 'ELECTRICAL', 'ELECTRICAL', 'DEVICE_MOUNTING', 'DEVICE_MOUNT', 240, [130], { critical: true, cps: ['CP-MV-DEV'] }],
  [150, 'WC-01', 'Prepare cables, crimp terminals and cut wires per the wire marker table (WC-01, WC-02)', 'تجهيز الكابلات والأطراف وقص الأسلاك', 'WC', 'ELECTRICAL', 'ELECTRICAL', 'WIRING', 'LV_WIRING', 120, [60]],
  [160, 'WC-03', 'Prepare harnesses including TOC, MOC and CT harnesses (WC-03..WC-05)', 'تجهيز الحزم بما فيها حزم TOC وMOC ومحولات التيار', 'WC', 'ELECTRICAL', 'ELECTRICAL', 'WIRING', 'LV_WIRING', 180, [150]],
  [170, 'DA-01', 'Install door components (DA-01)', 'تركيب مكونات الباب', 'DA', 'ELECTRICAL', 'FINAL_ASSEMBLY', 'WIRING', 'LV_WIRING', 60, [90]],
  [180, 'DA-02', 'Install panel name plates on doors (DA-02)', 'تركيب لوحات الأسماء على الأبواب', 'DA', 'ELECTRICAL', 'FINAL_ASSEMBLY', 'WIRING', 'LV_WIRING', 20, [170]],
  [190, 'DA-03', 'Door and lighting wiring, verify door assembly (DA-03..DA-05)', 'توصيلات الباب والإنارة والتحقق', 'DA', 'ELECTRICAL', 'FINAL_ASSEMBLY', 'WIRING', 'LV_WIRING', 120, [180], { self: true, cps: ['CP-MV-SELF-DOOR'] }],
  [200, 'PX-04', 'Interconnection wiring, patch panels, fiber and communication cables (PX-04..PX-07)', 'التوصيلات البينية ولوحات التوصيل والألياف وكابلات الاتصال', 'PX', 'ELECTRICAL', 'FINAL_ASSEMBLY', 'WIRING', 'LV_WIRING', 180, [120, 140, 160]],
  [210, 'PX-08', 'Verify interconnection completion (PX-08)', 'التحقق من اكتمال التوصيلات البينية', 'PX', 'ELECTRICAL', 'FINAL_ASSEMBLY', 'WIRING', 'LV_WIRING', 30, [200]],
  [220, 'PX-16', 'Identify CTs and apply identification markings (PX-16)', 'تعريف محولات التيار ووضع العلامات', 'PX', 'ELECTRICAL', 'FINAL_ASSEMBLY', 'WIRING', 'LV_WIRING', 20, [120]],
  [230, 'PX-19', 'CT wiring, grounding termination and verification (PX-17..PX-19)', 'توصيل محولات التيار والتأريض والتحقق', 'PX', 'ELECTRICAL', 'FINAL_ASSEMBLY', 'WIRING', 'LV_WIRING', 90, [220, 160]],
  [240, 'PX-20', 'Complete final mechanical assembly and heat shrink (PX-20)', 'إكمال التجميع الميكانيكي النهائي والعزل الحراري', 'PX', 'MECHANICAL', 'FINAL_ASSEMBLY', 'MECHANICAL', 'MECH_ASSY', 60, [120], { cps: ['CP-MV-HEAT'] }],
  [250, 'PX-21', 'Install final panel name plates (PX-21)', 'تركيب لوحات الأسماء النهائية', 'PX', 'ELECTRICAL', 'FINAL_ASSEMBLY', 'WIRING', 'LV_WIRING', 20, [190, 240]],
  [260, 'PX-22', 'Verify name plate accuracy (PX-22)', 'التحقق من دقة لوحات الأسماء', 'PX', 'ELECTRICAL', 'FINAL_ASSEMBLY', 'WIRING', 'LV_WIRING', 15, [250]],
  [270, 'ST-01', 'Scan completed assembly, verify identity, CTQs and traceability (ST-01..ST-03)', 'مسح الوحدة المكتملة والتحقق من الهوية والخصائص الحرجة', 'ST', 'ELECTRICAL', 'FINAL_ASSEMBLY', 'INSPECTION', null, 20, [210, 230, 260], { hold: true, cps: ['CP-MV-CLEAR', 'CP-MV-EARTH'] }],
  [280, 'IQI-01', 'Integrated quality inspection (IQI-01..IQI-09)', 'الفحص المتكامل للجودة', 'IQI', 'QUALITY', 'FINAL_ASSEMBLY', 'INSPECTION', null, 120, [270]],
  [290, 'FAT-01', 'FAT-1: execute and record observations (FAT-01, FAT-02)', 'اختبار القبول الأول وتسجيل الملاحظات', 'FAT', 'QUALITY', 'FAT', 'FAT', null, 240, [280]],
  [300, 'FAT-03', 'Corrective actions and FAT-2 closure of all findings (CA-01, CA-02, FAT-03)', 'الإجراءات التصحيحية واختبار القبول الثاني', 'FAT', 'QUALITY', 'FAT', 'FAT', null, 120, [290]],
  [310, 'SH-03', 'Shipping preparation, packing and record archive (SH-01..SH-04)', 'تجهيز الشحن والتغليف وأرشفة السجل', 'PACK', 'SHIPPING', 'DISPATCH', 'PACKING', null, 120, [300]],
];

const SUBS: Array<[string, 'POWER_CELL' | 'LV_COMPARTMENT' | 'FRONT_LINE' | 'DOOR', string, string]> = [
  ['PCA', 'POWER_CELL', 'PC', 'Power cell'], ['LVC', 'LV_COMPARTMENT', 'LV', 'LV compartment box'], ['AFL', 'FRONT_LINE', 'FL', 'Assembly front line'], ['DA', 'DOOR', 'DR', 'Door assembly'],
];

export async function seedMvPlant(c: MvContext) {
  const { prisma, F, users, areas, items, cls, uoms, mfr, sup, cust, proj, stage, fam, cp, skills, emps, tools, defects, loc, ago, ahead, rand, pick } = c;
  const day = 86400000;
  const waitCode: Record<string, string> = Object.fromEntries((await prisma.reasonCode.findMany({ where: { factoryId: F, code: { startsWith: 'W-' } } })).map((r) => [r.code, r.id]));

  // ═════════════════════════════════════════════════════════ people for the client roles
  const roleUsers: Array<[string, string, string, UserRole, string, string]> = [
    ['master.planner', 'Hassan Al-Jaber', 'حسن الجابر', 'MASTER_PLANNER', 'Planning', 'Master Planner (PRIF)'],
    ['material.planner', 'Mona Al-Rashid', 'منى الراشد', 'MATERIAL_PLANNER', 'Planning', 'Material Planner'],
    ['warehouse.coordinator', 'Badr Al-Otaibi', 'بدر العتيبي', 'WAREHOUSE_COORDINATOR', 'Warehouse', 'Steel and material warehouse coordinator'],
    ['mech.leader', 'Waleed Al-Harthi', 'وليد الحارثي', 'DEPARTMENT_LEADER', 'Mechanical', 'Mechanical department leader'],
    ['elec.leader', 'Sami Al-Khaldi', 'سامي الخالدي', 'DEPARTMENT_LEADER', 'Electrical', 'Electrical department leader'],
    ['copper.supervisor', 'Adel Al-Shammari', 'عادل الشمري', 'PRODUCTION_SUPERVISOR', 'Copper', 'Copper and CNC supervisor'],
    ['quality.supervisor', 'Lama Al-Dosari', 'لمى الدوسري', 'QUALITY_SUPERVISOR', 'Quality', 'Quality Supervisor (IQI approval)'],
    ['quality.engineer', 'Faisal Al-Zahrani', 'فيصل الزهراني', 'QUALITY_ENGINEER', 'Quality', 'Quality Engineer (FAT)'],
    ['management', 'Plant Management', 'إدارة المصنع', 'MANAGEMENT', 'Management', 'Management dashboards'],
    ['operator4', 'Ganesh Pillai', 'جانيش بيلاي', 'OPERATOR', 'Copper', 'CNC operator, copper shop'],
    ['operator5', 'Mahmoud Saber', 'محمود صابر', 'OPERATOR', 'Electrical', 'Electrical technician'],
  ];
  for (const [login, name, nameAr, role, dept, title] of roleUsers) {
    users[login] = (await prisma.user.create({ data: { enterpriseId: c.enterpriseId, factoryId: F, email: `${login}@swg360.demo`, name, nameAr, role, department: dept, jobTitle: title, passwordHash: c.pw, pinHash: c.pin, language: role === 'OPERATOR' ? 'ar' : 'en' } })).id;
  }

  // Departments on the existing crews so the KPI labour counts work by department.
  const teamDept: Record<string, string> = { 'T-MECH': 'MECHANICAL', 'T-BUS': 'COPPER', 'T-WIR-A': 'ELECTRICAL', 'T-WIR-B': 'ELECTRICAL', 'T-QC': 'QUALITY', 'T-TEST': 'QUALITY', 'T-STORE': 'WAREHOUSE' };
  for (const [team, dept] of Object.entries(teamDept)) {
    const members = await prisma.teamMember.findMany({ where: { teamId: c.teams[team] } });
    await prisma.employee.updateMany({ where: { id: { in: members.map((m) => m.employeeId) } }, data: { department: dept } });
  }
  const newEmps: Array<[string, string, string | null, string, string, string[]]> = [
    ['E-1021', 'Ganesh Pillai', 'operator4', 'COPPER', 'CNC operator', ['BUSBAR_TORQUE:3']],
    ['E-1022', 'Mahmoud Saber', 'operator5', 'ELECTRICAL', 'Electrical technician', ['LV_WIRING:3', 'DEVICE_MOUNT:3']],
    ['E-1023', 'Waleed Al-Harthi', 'mech.leader', 'MECHANICAL', 'Mechanical department leader', ['MECH_ASSY:4', 'BUSBAR_TORQUE:3']],
    ['E-1024', 'Sami Al-Khaldi', 'elec.leader', 'ELECTRICAL', 'Electrical department leader', ['LV_WIRING:4', 'DEVICE_MOUNT:4', 'IPQC:2']],
    ['E-1025', 'Adel Al-Shammari', 'copper.supervisor', 'COPPER', 'Copper supervisor', ['BUSBAR_TORQUE:4']],
    ['E-1026', 'Prakash Menon', null, 'COPPER', 'CNC bending operator', ['BUSBAR_TORQUE:2']],
    ['E-1027', 'Khalil Odeh', null, 'COPPER', 'Busbar fabricator', ['BUSBAR_TORQUE:2']],
    ['E-1028', 'Yasser Al-Ghamdi', null, 'MECHANICAL', 'Assembly technician', ['MECH_ASSY:3']],
    ['E-1029', 'Anil Thomas', null, 'MECHANICAL', 'Assembly technician', ['MECH_ASSY:2', 'BUSBAR_TORQUE:2']],
    ['E-1030', 'Omar Fadel', null, 'ELECTRICAL', 'Wireman', ['LV_WIRING:3']],
    ['E-1031', 'Lama Al-Dosari', 'quality.supervisor', 'QUALITY', 'Quality Supervisor', ['IPQC:4']],
    ['E-1032', 'Faisal Al-Zahrani', 'quality.engineer', 'QUALITY', 'Quality Engineer', ['IPQC:4', 'HV_TEST_AUTH:3']],
  ];
  for (const [no, name, login, dept, title, sk] of newEmps) {
    const e = await prisma.employee.create({ data: { factoryId: F, employeeNo: no, name, userId: login ? users[login] : null, badgeNo: `B${no.slice(2)}`, jobTitle: title, department: dept, hourlyCost: new Prisma.Decimal(dept === 'QUALITY' ? 90 : 60), hiredAt: ago(300 + Math.floor(rand() * 700)) } });
    emps[no] = e.id;
    for (const s of sk) {
      const [code, lvl] = s.split(':');
      await prisma.employeeSkill.create({ data: { employeeId: e.id, skillId: skills[code], level: Number(lvl), certifiedAt: ago(150), validUntil: ['BUSBAR_TORQUE', 'IPQC', 'HV_TEST_AUTH'].includes(code) ? ahead(500) : null, assessedById: users['production.manager'] } });
    }
  }
  // Arabic names for the Arabic floor screens.
  for (const [name, nameAr] of Object.entries(EMPLOYEE_NAME_AR)) await prisma.employee.updateMany({ where: { factoryId: F, name, nameAr: null }, data: { nameAr } });
  // Training and certification records (MES-17, MES-18): induction for everyone, then the courses behind each certified skill.
  const course: Record<string, [string, string, number]> = {
    BUSBAR_TORQUE: ['Busbar joint preparation and torque procedure', 'In-house (Quality)', 24],
    IPQC: ['In-process inspection methods and ITP hold points', 'In-house (Quality)', 24],
    HV_TEST_AUTH: ['HV testing: authorised person and permit to work', 'Third-party training provider (sample)', 12],
    CRANE_OP: ['Overhead crane operation and rigging', 'Third-party training provider (sample)', 12],
  };
  const allEmps = await prisma.employee.findMany({ where: { factoryId: F }, include: { employeeSkills: { include: { skill: true } } } });
  for (const [n, e] of allEmps.entries()) {
    await prisma.trainingRecord.create({ data: { factoryId: F, employeeId: e.id, course: 'Plant induction: HSE, PPE and lock-out / tag-out', provider: 'In-house (HSE)', completedAt: ago(200 + (n % 60)), validUntil: ahead(165 - (n % 60)), certificateNo: `IND-${e.employeeNo}` } });
    for (const es of e.employeeSkills) {
      const c = course[es.skill.code];
      if (!c) continue;
      // One crane licence runs out next week, so the expiry warning has something to show.
      const until = es.skill.code === 'CRANE_OP' && n % 2 ? ahead(6) : ahead(c[2] * 30 - 150);
      await prisma.trainingRecord.create({ data: { factoryId: F, employeeId: e.id, course: c[0], provider: c[1], completedAt: ago(150), validUntil: until, certificateNo: `${es.skill.code.slice(0, 3)}-${e.employeeNo}` } });
    }
  }

  const crew: Record<string, string[]> = {
    MECHANICAL: ['E-1004', 'E-1014', 'E-1015', 'E-1020', 'E-1028', 'E-1029'],
    BUSBAR: ['E-1003', 'E-1012', 'E-1013', 'E-1029'],
    ELECTRICAL: ['E-1002', 'E-1008', 'E-1009', 'E-1010', 'E-1011', 'E-1022', 'E-1030'],
    QUALITY: ['E-1005', 'E-1016', 'E-1032'],
    SHIPPING: ['E-1018', 'E-1007'],
    COPPER: ['E-1021', 'E-1026', 'E-1027', 'E-1013'],
  };

  // The client's shifts (Q: Mechanical/Electrical one shift 07:00–17:00; Copper two, overtime to 19:00).
  await prisma.shiftPattern.create({ data: { factoryId: F, code: 'DAY', name: 'Mechanical and Electrical day shift', startTime: '07:00', endTime: '17:00', breakMinutes: 60 } });
  await prisma.shiftPattern.create({ data: { factoryId: F, code: 'CU-1', name: 'Copper shift 1', startTime: '07:00', endTime: '17:00', breakMinutes: 60 } });
  await prisma.shiftPattern.create({ data: { factoryId: F, code: 'CU-OT', name: 'Copper shift 2 (overtime)', startTime: '07:00', endTime: '19:00', breakMinutes: 60 } });

  // ═════════════════════════════════════════════════════════ MV items
  const newClasses: Array<[string, string, 'NONE' | 'LOT' | 'SERIAL', 'CRITICAL' | 'MAJOR' | 'MINOR', boolean, boolean]> = [
    ['VCB', 'Vacuum circuit breakers', 'SERIAL', 'CRITICAL', true, true], ['VT', 'Voltage transformers', 'SERIAL', 'MAJOR', true, true],
    ['MVSW', 'MV earthing switches and arresters', 'SERIAL', 'MAJOR', true, true], ['STEEL', 'Steel parts (Steel Center)', 'NONE', 'MAJOR', false, false],
    ['INSUL', 'MV insulators', 'LOT', 'MAJOR', true, false], ['COMMS', 'Communication and fiber', 'LOT', 'MINOR', false, false],
  ];
  for (const [code, name, tracking, crit, iqc, scan] of newClasses) cls[code] = (await prisma.itemClass.create({ data: { factoryId: F, code, name, tracking, criticality: crit, iqcRequired: iqc, scanToVerify: scan } })).id;
  const mvItems: Array<[string, string, string, string, string, string | null]> = [
    ['VCB-1250', 'Vacuum circuit breaker 12 kV 1250 A 31.5 kA, withdrawable', 'VCB', 'EA', 'ABB', 'VD4-12.12.32'],
    ['VCB-2500', 'Vacuum circuit breaker 12 kV 2500 A 31.5 kA, withdrawable', 'VCB', 'EA', 'ABB', 'VD4-12.25.32'],
    ['CT-MV600', 'MV current transformer 600/5-5 A, 12 kV, cl. 0.5 / 5P20', 'CT', 'EA', 'LOC', 'CTMV-600'],
    ['VT-MV11', 'Voltage transformer 11/√3 kV / 110/√3 V, cl. 0.5/3P', 'VT', 'EA', 'LOC', 'VTMV-11'],
    ['ES-12', 'Earthing switch 12 kV 31.5 kA', 'MVSW', 'EA', 'ABB', 'EK6-12'],
    ['SA-12', 'Surge arrester 12 kV, 10 kA', 'MVSW', 'EA', 'SIE', '3EK7-12'],
    ['INS-12', 'Epoxy support insulator 12 kV', 'INSUL', 'EA', 'LOC', null],
    ['ST-PC-800', 'Power cell frame kit 800 mm (Steel Center)', 'STEEL', 'SET', 'LOC', null],
    ['ST-LV-800', 'LV compartment box kit 800 mm (Steel Center)', 'STEEL', 'SET', 'LOC', null],
    ['ST-FL-800', 'Front line covers and partitions 800 mm (Steel Center)', 'STEEL', 'SET', 'LOC', null],
    ['ST-DR-800', 'Door set with hinges 800 mm (Steel Center)', 'STEEL', 'SET', 'LOC', null],
    ['CBL-FO', 'Fiber optic patch cable, multimode, 5 m', 'COMMS', 'EA', 'LOC', null],
    ['CBL-CAT6', 'CAT6 shielded cable', 'COMMS', 'M', 'LOC', null],
    ['CBL-RG58', 'RG58 coaxial cable (arc flash sensor)', 'COMMS', 'M', 'LOC', null],
    ['PP-24', 'Patch panel 24 port', 'COMMS', 'EA', 'PHX', null],
    ['NP-SET', 'Engraved name plate set (per schedule)', 'HW', 'SET', 'LOC', null],
  ];
  for (const [no, desc, cl, u, m, mpn] of mvItems) {
    const tracking = newClasses.find((x) => x[0] === cl)?.[2] ?? (cl === 'CT' ? 'SERIAL' : 'NONE');
    items[no] = (await prisma.item.create({ data: { factoryId: F, itemNo: no, description: desc, itemClassId: cls[cl], uomId: uoms[u], manufacturerId: mfr[m], mpn, tracking, criticality: cl === 'VCB' ? 'CRITICAL' : 'MAJOR', ratingV: no.startsWith('VCB') ? 12000 : null, ratingA: no === 'VCB-1250' ? 1250 : no === 'VCB-2500' ? 2500 : null, breakingKa: no.startsWith('VCB') ? 31.5 : null, oracleId: `INV-${no}` } })).id;
  }
  // Heat numbers on the copper lots (BB-03).
  for (const [lot, heat] of [['L-2291', 'HT-88412'], ['L-2304', 'HT-88530'], ['L-2295', 'HT-88447'], ['L-2298', 'HT-88466']]) await prisma.inventoryUnit.updateMany({ where: { factoryId: F, lotNo: lot }, data: { heatNo: heat } });

  // Stock for MV units: serialised devices and CTs with a warehouse-printed unique tag (Q9).
  let unitSeq = 0;
  const stock = async (item: string, prefix: string, n: number, location = 'WH-A01') => {
    const out: string[] = [];
    // One supplier certificate of conformity per delivery, linked to every serialised unit (data book CERTS).
    const coc = await prisma.certificate.create({ data: { factoryId: F, type: 'COC', certNo: `COC-MV-${item}-${unitSeq + 1}`, issuer: 'Supplier QA', issuedAt: ago(20), supplierId: sup['S-GED'] } });
    for (let i = 0; i < n; i++) {
      unitSeq++;
      const serial = `${prefix}${String(1000 + unitSeq).padStart(5, '0')}`;
      const unitRow = await prisma.inventoryUnit.create({ data: { factoryId: F, itemId: items[item], serialNo: serial, quantity: '1', remainingQty: '1', status: 'AVAILABLE', iqcStatus: 'PASSED', locationId: loc[location], supplierId: sup['S-GED'], tagPrintedAt: prefix.startsWith('CTW') ? ago(5) : null, tagPrintedById: prefix.startsWith('CTW') ? users['warehouse.coordinator'] : null } });
      await prisma.inventoryUnitCertificate.create({ data: { inventoryUnitId: unitRow.id, certificateId: coc.id } });
      out.push(serial);
    }
    return out;
  };
  await stock('VCB-1250', 'VD4-', 6); await stock('ES-12', 'EK6-', 6); await stock('RLY-615', 'REF615-M', 6, 'WH-A02'); await stock('PM-5560', 'PM55-M', 6, 'WH-A02');
  await stock('CT-MV600', 'CTW-', 60, 'WH-A02');
  for (const [no, q, l] of [['ST-PC-800', 6, 'LS-C'], ['ST-LV-800', 6, 'LS-C'], ['ST-FL-800', 6, 'LS-C'], ['ST-DR-800', 6, 'LS-C'], ['INS-12', 60, 'WH-C01'], ['SA-12', 9, 'WH-A01'], ['CBL-FO', 20, 'WH-C01'], ['CBL-CAT6', 300, 'WH-C01'], ['CBL-RG58', 200, 'WH-C01'], ['PP-24', 6, 'WH-C01'], ['NP-SET', 6, 'WH-C01']] as Array<[string, number, string]>) {
    await prisma.inventoryUnit.create({ data: { factoryId: F, itemId: items[no], lotNo: `LOT-${no}-01`, quantity: String(q), remainingQty: String(q), status: 'AVAILABLE', iqcStatus: 'PASSED', locationId: loc[l] } });
  }

  // ═════════════════════════════════════════════════════════ stages, CTQs, routing, ITP, FAT database
  const mvStages: Array<[string, string, string, string, number]> = [
    ['PCA', 'Power cell assembly', 'تجميع خلية القدرة', '#0ea5e9', 11], ['LVC', 'LV compartment', 'حجرة الجهد المنخفض', '#38bdf8', 12], ['AFL', 'Assembly front line', 'خط التجميع الأمامي', '#0284c7', 13],
    ['EA', 'Electrical assembly', 'التجميع الكهربائي', '#8b5cf6', 41], ['WC', 'Wiring and cables', 'التوصيلات والكابلات', '#6366f1', 51], ['DA', 'Door assembly', 'تجميع الأبواب', '#a855f7', 52],
    ['PX', 'Panel completion', 'استكمال اللوحة', '#f59e0b', 61], ['ST', 'Traceability station', 'محطة التتبع', '#14b8a6', 65], ['IQI', 'Integrated quality inspection', 'الفحص المتكامل للجودة', '#22c55e', 75],
  ];
  for (const [code, name, nameAr, color, sort] of mvStages) stage[code] = (await prisma.stage.create({ data: { factoryId: F, code, name, nameAr, sortOrder: sort, color } })).id;

  for (const k of ['CP-CLEAR', 'CP-EARTH', 'CP-BUS-TQ', 'CP-DEV-SCAN']) await prisma.checkpointDefinition.update({ where: { id: cp[k] }, data: { isCtq: true } });
  const mvCps: Array<[string, string, string, 'CHECKLIST' | 'TORQUE' | 'MEASUREMENT' | 'VISUAL', string | null, number | null, number | null, string | null]> = [
    ['CP-MV-PC', 'Power cell CTQ: shutters, racking, interlocks and earthing', 'خلية القدرة: الحواجز والسحب والأقفال والتأريض', 'CHECKLIST', null, null, null, 'IEC 62271-200'],
    ['CP-MV-LV', 'LV compartment CTQ: dimensions, gland plate, earthing', 'حجرة الجهد المنخفض: الأبعاد ولوحة المداخل والتأريض', 'CHECKLIST', null, null, null, null],
    ['CP-MV-TQ', 'Busbar joint torque per checklist', 'عزم وصلات القضبان حسب القائمة', 'TORQUE', 'Nm', null, null, 'IEC 62271-1 7.4'],
    ['CP-MV-HEAT', 'Heat shrink on busbars and joint boots', 'العزل الحراري على القضبان والوصلات', 'VISUAL', null, null, null, null],
    ['CP-MV-CLEAR', 'Phase-to-phase clearance, 12 kV (min. 125 mm)', 'المسافة بين الأطوار 12 ك.ف (125 مم على الأقل)', 'MEASUREMENT', 'mm', 125, null, 'IEC 62271-1'],
    ['CP-MV-EARTH', 'Main earth bar continuity', 'استمرارية قضيب التأريض الرئيسي', 'MEASUREMENT', 'Ω', null, 0.1, 'IEC 62271-200 5.3'],
    ['CP-MV-DEV', 'Electrical CTQ: device ratings, positions and labels match the drawing', 'خاصية جودة حرجة كهربائية: قيم الأجهزة ومواقعها وعلاماتها مطابقة للمخطط', 'CHECKLIST', null, null, null, 'IEC 62271-200'],
    // Self-inspection checklists (UC-064): answered by the operator who did the work, not CTQs
    ['CP-MV-SELF-LV', 'Self-inspection: LV box complete, fixings tight, gland plate fitted, no debris', 'فحص ذاتي: صندوق الجهد المنخفض مكتمل والتثبيت محكم ولوحة المداخل مركبة ولا مخلفات', 'CHECKLIST', null, null, null, null],
    ['CP-MV-SELF-DOOR', 'Self-inspection: door devices, lighting wiring and labels per the drawing', 'فحص ذاتي: أجهزة الباب وتوصيلات الإنارة والعلامات حسب المخطط', 'CHECKLIST', null, null, null, null],
  ];
  for (const [code, name, nameAr, type, unit, lo, hi, clause] of mvCps) cp[code] = (await prisma.checkpointDefinition.create({ data: { factoryId: F, code, name, nameAr, type, unit, lowerLimit: lo, upperLimit: hi, clause, isCtq: !code.startsWith('CP-MV-SELF'), requiresSecondPerson: false } })).id;

  const wi = await prisma.document.create({ data: { factoryId: F, docNo: 'WI-MV-SWG-01', title: 'MV switchgear assembly work instructions', titleAr: 'تعليمات عمل تجميع لوحات الجهد المتوسط', type: 'WORK_INSTRUCTION', familyId: fam['MV-SWG'], ownerId: users['design.engineer'] } });
  await prisma.documentRevision.create({ data: { documentId: wi.id, revision: 'C', status: 'AFC', changeSummary: 'Torque sequence and CT marking added', issuedAt: ago(60), afcAt: ago(55), sourceTool: 'OTHER' } });
  const routing = await prisma.routingTemplate.create({ data: { factoryId: F, familyId: fam['MV-SWG'], code: 'RT-MV-SWG', version: 1, status: 'AFC', description: 'MV switchgear unit routing from the client task list (PCA, LVC, AFL, EA, WC, DA, PX, ST, IQI, FAT, SH)', approvedById: users['production.manager'], approvedAt: ago(90) } });
  const rop: Record<number, string> = {};
  for (const [opNo, step, name, nameAr, st, dept, at, stt, sk, std, , fl] of MV_OPS) {
    const r = await prisma.routingOperation.create({
      data: {
        routingId: routing.id, opNo, name, nameAr, stageId: stage[st], areaType: at, stationType: stt, skillId: sk ? skills[sk] : null, minSkillLevel: 2, stdMinutes: std, stdDriver: 'per unit',
        isHoldPoint: !!fl?.hold, department: dept, clientStep: step, requiresApproval: !!fl?.approval, isCritical: !!fl?.critical, selfInspection: !!fl?.self, notifyOnComplete: fl?.notify ?? null, instructionsDocId: wi.id,
      },
    });
    rop[opNo] = r.id;
    for (const [i, code] of (fl?.cps ?? []).entries()) await prisma.checkpointMatrix.create({ data: { routingOperationId: r.id, checkpointId: cp[code], isMandatory: code !== 'CP-MV-TQ', sortOrder: i } });
  }
  for (const [opNo, , , , , , , , , , preds] of MV_OPS) for (const p of preds) await prisma.routingOpDependency.create({ data: { operationId: rop[opNo], predecessorId: rop[p] } });

  const itp = await prisma.itp.create({ data: { factoryId: F, code: 'ITP-MV', version: 1, title: 'Inspection and test plan — MV switchgear', familyId: fam['MV-SWG'], status: 'APPROVED', approvedById: users['quality.manager'], approvedAt: ago(80) } });
  const itpLines: Array<[string, 'HOLD' | 'WITNESS' | 'REVIEW' | 'INSPECTION', number | null, string | null, boolean]> = [
    ['Power cell CTQ verification', 'HOLD', 30, 'CP-MV-PC', false], ['LV compartment CTQ verification', 'HOLD', 60, 'CP-MV-LV', false], ['Busbar torque checklist', 'REVIEW', 120, 'CP-MV-TQ', false],
    ['Traceability station: clearance and earthing', 'INSPECTION', 270, 'CP-MV-CLEAR', false], ['Integrated quality inspection', 'HOLD', 280, null, false], ['FAT-1 (customer witness)', 'WITNESS', 290, null, true], ['FAT-2 closure', 'WITNESS', 300, null, true],
  ];
  for (const [i, [activity, type, op, k, w]] of itpLines.entries()) await prisma.itpLine.create({ data: { itpId: itp.id, seq: i + 1, activity, pointType: type, routingOpNo: op, checkpointId: k ? cp[k] : null, customerWitness: w, reference: 'IEC 62271-200', acceptance: 'Per drawing, CTQ list and standard' } });
  const tp = await prisma.testPlan.create({ data: { factoryId: F, code: 'TP-62271-MV', version: 1, title: 'FAT database — MV switchgear (IEC 62271-200 routine tests)', type: 'ROUTINE_62271', familyId: fam['MV-SWG'], standard: 'IEC 62271-200:2021 clause 8', status: 'APPROVED', approvedById: users['quality.manager'], approvedAt: ago(80) } });
  const fatItems: Array<[string, string, string, string | null, number | null, number | null, 'HV_TESTER' | 'MICRO_OHMMETER' | 'IR_TESTER' | 'PRIMARY_INJECTION' | 'MULTIMETER' | null, string | null]> = [
    ['8.2', 'Power-frequency withstand, main circuit 28 kV 1 min', 'Each phase to earth and between phases', null, null, null, 'HV_TESTER', 'No breakdown'],
    ['8.3', 'Dielectric test on auxiliary circuits 2 kV 1 min', 'Auxiliary and control circuits to earth', null, null, null, 'HV_TESTER', 'No breakdown'],
    ['8.4', 'Measurement of main circuit resistance', 'DC 100 A, per phase', 'µΩ', null, 120, 'MICRO_OHMMETER', null],
    ['8.5', 'Tightness test', 'Not applicable to air-insulated units', null, null, null, null, 'N/A'],
    ['8.6', 'Design and visual checks', 'Against GA, SLD and name plate schedule', null, null, null, null, 'Matches drawings'],
    ['8.101', 'Mechanical operation and interlocks', '5 close/open operations, racking, earthing switch interlocks', null, null, null, null, 'Operates correctly'],
    ['CTQ-1', 'CT polarity and ratio', 'Primary injection', null, null, null, 'PRIMARY_INJECTION', 'Ratio and polarity correct'],
    ['CTQ-2', 'Protection relay secondary injection', 'Trip curves and settings', null, null, null, 'MULTIMETER', 'Trips within setting'],
    ['CTQ-3', 'Insulation resistance 5 kV DC', 'Main circuit after withstand', 'MΩ', 1000, null, 'IR_TESTER', null],
  ];
  for (const [i, [clause, name, method, unit, lo, hi, inst, exp]] of fatItems.entries()) await prisma.testPlanItem.create({ data: { testPlanId: tp.id, seq: i + 1, clause, name, method, unit, lowerLimit: lo, upperLimit: hi, instrumentType: inst, expectedText: exp, isMandatory: clause !== '8.5' } });
  // Client rule: quality adds the customer tag before the unit starts (Q-10).
  await prisma.productFamily.update({ where: { id: fam['MV-SWG'] }, data: { defaultRoutingId: routing.id, defaultTestPlanId: tp.id, requiresCustomerTag: true } });

  // ═════════════════════════════════════════════════════════ tools, safety notices, machines
  const mvTools: Array<[string, string, 'TORQUE_WRENCH' | 'CRIMP_TOOL' | 'MULTIMETER' | 'OTHER' | 'IR_TESTER', string, number | null, number | null, string | null, number, 'VALID' | 'DUE_SOON' | 'OVERDUE', Department, number]> = [
    ['TW-0301', 'Torque wrench 60–340 Nm', 'TORQUE_WRENCH', 'Norbar', 60, 340, 'Nm', 140, 'VALID', 'MECHANICAL', 30],
    ['TW-0302', 'Torque wrench 60–340 Nm', 'TORQUE_WRENCH', 'Norbar', 60, 340, 'Nm', 5, 'DUE_SOON', 'MECHANICAL', 14],
    ['TW-0303', 'Torque wrench 20–100 Nm', 'TORQUE_WRENCH', 'Stahlwille', 20, 100, 'Nm', 210, 'VALID', 'MECHANICAL', 30],
    ['TW-0304', 'Torque wrench 20–100 Nm', 'TORQUE_WRENCH', 'Stahlwille', 20, 100, 'Nm', -3, 'OVERDUE', 'MECHANICAL', 30],
    ['TW-0311', 'Torque screwdriver 1–6 Nm', 'TORQUE_WRENCH', 'Wera', 1, 6, 'Nm', 180, 'VALID', 'ELECTRICAL', 30],
    ['CR-0310', 'Ratchet crimp tool 0.5–10 mm²', 'CRIMP_TOOL', 'Weidmüller', 0.5, 10, 'mm²', 95, 'VALID', 'ELECTRICAL', 30],
    ['CR-0311', 'Hydraulic crimp tool 10–240 mm²', 'CRIMP_TOOL', 'Klauke', 10, 240, 'mm²', 22, 'DUE_SOON', 'ELECTRICAL', 30],
    ['MM-0312', 'Digital multimeter CAT IV', 'MULTIMETER', 'Fluke', 0, 1000, 'V', 160, 'VALID', 'ELECTRICAL', 30],
    ['VC-0320', 'Vernier caliper 0–300 mm', 'OTHER', 'Mitutoyo', 0, 300, 'mm', 120, 'VALID', 'COPPER', 30],
    ['PG-0321', 'Protractor / bend angle gauge', 'OTHER', 'Mitutoyo', 0, 180, '°', 75, 'VALID', 'COPPER', 30],
    ['TG-0322', 'Plating thickness gauge', 'OTHER', 'Fischer', 0, 50, 'µm', 12, 'DUE_SOON', 'COPPER', 30],
    ['IR-0330', 'Insulation tester 5 kV (QA)', 'IR_TESTER', 'Megger', 0, 5000, 'V', 190, 'VALID', 'QUALITY', 30],
  ];
  for (const [asset, name, type, make, lo, hi, unit, due, status, dept, alert] of mvTools) {
    const t = await prisma.tool.create({ data: { factoryId: F, assetNo: asset, name, type, make, rangeMin: lo, rangeMax: hi, unit, calibrationDue: ahead(due), calibrationStatus: status, department: dept, alertDaysBefore: alert, serialNo: `${make.slice(0, 3).toUpperCase()}-${asset}`, dataInterface: 'NONE', location: dept === 'COPPER' ? 'Copper shop' : dept === 'QUALITY' ? 'QA lab' : 'Bay D tool crib' } });
    tools[asset] = t.id;
    await prisma.calibrationRecord.create({ data: { toolId: t.id, calibratedAt: ago(365 - due), dueAt: ahead(due), result: 'PASS', lab: 'Accredited lab (sample)', certificateNo: `CAL-${asset}-26`, recordedById: users['quality.manager'] } });
  }
  for (const k of ['TW-0141', 'TW-0142', 'TW-0099']) await prisma.tool.update({ where: { id: tools[k] }, data: { department: 'MECHANICAL' } });
  for (const k of ['CR-0021', 'MM-0010']) await prisma.tool.update({ where: { id: tools[k] }, data: { department: 'ELECTRICAL' } });

  const notices: Array<[string, string, string, string, string, string, Department | null]> = [
    ['SN-PPE-01', 'PPE: safety shoes, gloves and glasses on the shop floor', 'معدات الوقاية: حذاء السلامة والقفازات والنظارات', 'Wear safety shoes, cut-resistant gloves and safety glasses in all bays.', 'ارتدِ حذاء السلامة والقفازات المقاومة للقطع ونظارات السلامة في جميع العنابر.', 'PPE', null],
    ['SN-CRANE-01', 'Crane lifts: keep clear of suspended loads', 'الرافعات: ابتعد عن الأحمال المعلقة', 'Use tag lines; nobody under a suspended section; signaller only.', 'استخدم حبال التوجيه؛ لا أحد تحت الحمل المعلق؛ إشارات من المسؤول فقط.', 'PRECAUTION', 'MECHANICAL'],
    ['SN-TORQUE-01', 'Torque: calibrated wrench only, follow the sequence', 'العزم: مفتاح معاير فقط واتبع التسلسل', 'Use only a calibrated torque wrench and follow the checklist sequence; record every joint.', 'استخدم مفتاح عزم معاير فقط واتبع تسلسل القائمة وسجل كل وصلة.', 'NOTICE', 'MECHANICAL'],
    ['SN-ELEC-01', 'Electrical: no work on energised circuits', 'الكهرباء: لا عمل على دوائر مكهربة', 'Test before touch. Lock-out tag-out on any test supply.', 'اختبر قبل اللمس. العزل والإقفال على أي مصدر اختبار.', 'PRECAUTION', 'ELECTRICAL'],
    ['SN-CU-01', 'Copper shop: machine guards and hearing protection', 'ورشة النحاس: حواجز الماكينات وحماية السمع', 'Keep guards closed on CNC punch and bending machines; hearing protection at the saw.', 'أبقِ الحواجز مغلقة على ماكينات التخريم والثني؛ حماية السمع عند المنشار.', 'PPE', 'COPPER'],
    ['SN-CU-02', 'Plating chemicals: face shield and apron', 'كيماويات الطلاء: واقي الوجه والمريلة', 'Face shield, chemical gloves and apron at the tin plating line.', 'واقي الوجه والقفازات الكيميائية والمريلة عند خط الطلاء.', 'PPE', 'COPPER'],
  ];
  for (const [code, title, titleAr, body, bodyAr, kind, dept] of notices) await prisma.safetyNotice.create({ data: { factoryId: F, code, title, titleAr, body, bodyAr, kind, department: dept, isMandatory: true, validFrom: ago(90) } });

  const machineDefs: Array<[string, string, string, MachineType, Department, string, string, number | null, number, number]> = [
    ['CU-CNC-01', 'CNC punch and cut', 'ماكينة تخريم وقص CNC', 'CNC_PUNCH_CUT', 'COPPER', 'CU', 'Ehrt', 1.6, 10, 30],
    ['CU-BND-01', 'CNC busbar bending', 'ماكينة ثني القضبان CNC', 'CNC_BEND', 'COPPER', 'CU', 'Ehrt', 2.2, 10, 30],
    ['CU-SAW-01', 'Manual band saw', 'منشار يدوي', 'MANUAL_CUT', 'COPPER', 'CU', 'Kaltenbach', 3.0, 10, 60],
    ['CU-PCH-01', 'Manual hydraulic punch', 'مخرمة هيدروليكية يدوية', 'MANUAL_PUNCH', 'COPPER', 'CU', 'Klauke', 2.5, 10, 60],
    ['CU-GRD-01', 'Deburring and grinding station', 'محطة إزالة الحواف والجلخ', 'GRINDER', 'COPPER', 'CU', 'Metabo', 1.2, 10, 90],
    ['CU-MIL-01', 'Chamfer milling machine', 'ماكينة تفريز الحواف', 'MILLING', 'COPPER', 'CU', 'Gerima', 1.8, 10, 60],
    ['PLT-01', 'Tin plating line', 'خط الطلاء بالقصدير', 'PLATING_LINE', 'COPPER', 'PLT', 'Local', 4.0, 10, 30],
    ['EL-HRN-01', 'Harness board and wire processing', 'لوحة تجهيز الحزم', 'HARNESS', 'ELECTRICAL', 'BAY-B', 'Komax', null, 10, 90],
    ['EL-WCT-01', 'Wire cut and strip machine', 'ماكينة قص وتعرية الأسلاك', 'WIRE_CUT', 'ELECTRICAL', 'BAY-B', 'Komax', null, 10, 60],
    ['CR-BAYD-01', 'Bay D overhead crane 10 t', 'الرافعة العلوية 10 طن', 'CRANE', 'MECHANICAL', 'BAY-D', 'Demag', null, 10, 90],
  ];
  // Bay D: the unit stands in its position while the crews come to it (client answer 3).
  // One terminal per crew, so final-assembly steps appear in a station queue and the
  // workstation is recorded on every step (ST-02).
  for (const [code, name, nameAr, type] of [
    ['FAS-BB', 'Final assembly: busbar and torque crew', 'التجميع النهائي: فريق القضبان والعزم', 'BUSBAR'],
    ['FAS-WR', 'Final assembly: wiring crew', 'التجميع النهائي: فريق التوصيلات', 'WIRING'],
    ['FAS-ME', 'Final assembly: mechanical crew', 'التجميع النهائي: الفريق الميكانيكي', 'MECHANICAL'],
  ] as const) await prisma.station.create({ data: { factoryId: F, areaId: areas['BAY-D'], code, name, nameAr, type, capacity: 4 } });

  const machines: Record<string, string> = {};
  for (const [code, name, nameAr, type, dept, area, make, ideal, hrs, pm] of machineDefs) {
    machines[code] = (await prisma.machine.create({ data: { factoryId: F, code, name, nameAr, type, department: dept, areaId: areas[area], make, idealCycleMin: ideal, plannedHoursPerDay: hrs, pmIntervalDays: pm, lastPmAt: ago(pm - 4), nextPmDue: code === 'CU-MIL-01' ? ahead(2) : ahead(4 + Math.floor(rand() * 20)), status: 'IDLE' } })).id;
    await prisma.maintenanceRecord.create({ data: { factoryId: F, machineId: machines[code], kind: 'PREVENTIVE', doneAt: ago(pm - 4), nextDue: ahead(4), performedBy: 'Maintenance team', note: 'Scheduled preventive maintenance' } });
  }
  const reason = async (code: string) => (await prisma.reasonCode.findFirst({ where: { factoryId: F, code } }))?.id ?? null;
  for (const [code, name, nameAr] of [['M-BRK', 'Machine breakdown', 'عطل ماكينة'], ['M-PM', 'Planned maintenance', 'صيانة مخططة'], ['M-TOOL', 'Tooling change / die setup', 'تغيير عدة أو قالب'], ['M-PWR', 'Power or air supply', 'انقطاع الكهرباء أو الهواء']]) {
    await prisma.reasonCode.create({ data: { factoryId: F, kind: 'WAITING', code, name, nameAr } });
  }
  const dtDefs: Array<[string, number, number, number, 'PLANNED' | 'UNPLANNED' | 'BREAKDOWN', string, string]> = [
    ['CU-CNC-01', 52, 10, 95, 'BREAKDOWN', 'M-BRK', 'Hydraulic leak on punch head'], ['CU-BND-01', 45, 13, 40, 'UNPLANNED', 'M-TOOL', 'Die change for 100 × 10 bars'],
    ['PLT-01', 40, 8, 240, 'PLANNED', 'M-PM', 'Bath analysis and anode replacement'], ['CU-CNC-01', 33, 9, 30, 'UNPLANNED', 'M-PWR', 'Compressed air drop'],
    ['CU-BND-01', 26, 14, 150, 'BREAKDOWN', 'M-BRK', 'Angle encoder fault'], ['CU-SAW-01', 19, 11, 25, 'UNPLANNED', 'M-TOOL', 'Blade change'],
    ['CU-CNC-01', 12, 10, 60, 'PLANNED', 'M-PM', 'Monthly PM'], ['PLT-01', 6, 9, 70, 'UNPLANNED', 'M-PWR', 'Rectifier trip'],
    ['CU-MIL-01', 3, 13, 45, 'BREAKDOWN', 'M-BRK', 'Spindle bearing noise'], ['EL-HRN-01', 2, 10, 20, 'UNPLANNED', 'M-TOOL', 'Template change'],
  ];
  for (const [m, d, h, min, kind, rc, note] of dtDefs) {
    const s = ago(d, h);
    await prisma.machineDowntime.create({ data: { factoryId: F, machineId: machines[m], areaId: null, kind, reasonCodeId: await reason(rc), startAt: s, endAt: new Date(+s + min * 60000), minutes: min, reportedById: users['copper.supervisor'], note } });
    if (kind === 'BREAKDOWN') await prisma.maintenanceRecord.create({ data: { factoryId: F, machineId: machines[m], kind: 'CORRECTIVE', doneAt: new Date(+s + min * 60000), performedBy: 'Maintenance team', note } });
  }
  // Live: the CNC bending machine is down now (shows on the equipment board and the watchdog).
  await prisma.machine.update({ where: { id: machines['CU-BND-01'] }, data: { status: 'DOWN' } });
  await prisma.machine.update({ where: { id: machines['CU-CNC-01'] }, data: { status: 'RUNNING' } });
  await prisma.machineDowntime.create({ data: { factoryId: F, machineId: machines['CU-BND-01'], kind: 'BREAKDOWN', reasonCodeId: await reason('M-BRK'), startAt: new Date(Date.now() - 50 * 60000), reportedById: users['copper.supervisor'], note: 'Back gauge not homing; maintenance called' } });

  // ═════════════════════════════════════════════════════════ KPI catalogue
  for (const [i, k] of KPI_CATALOG.entries()) {
    await prisma.kpiDefinition.create({ data: { factoryId: F, code: k.code, name: k.name, nameAr: k.nameAr, department: k.department, definition: k.definition, formula: k.formula, unit: k.unit, dataSource: k.dataSource, frequency: k.frequency, target: k.target, targetText: k.targetText, direction: k.direction, owner: k.owner, processStep: k.processStep, dashboard: k.dashboard, calcKey: k.calcKey, sortOrder: i } });
  }

  // ═════════════════════════════════════════════════════════ projects, documents, BOM, nameplates
  const custId = (await prisma.customer.create({ data: { factoryId: F, code: 'C-NGU', name: 'National Grid Utility Contractor (sample)', nameAr: 'مقاول الشبكة الوطنية (بيانات تجريبية)', country: 'SA', specRef: 'NGU-MV-SPEC-03' } })).id;
  cust['C-NGU'] = custId;
  const mvProjects: Array<[string, string, string, string]> = [
    ['G26-009', '33/11 kV substation — 11 kV switchgear line-up', 'Ras Tanura', 'ACTIVE'], ['G26-007', '11 kV ring main substation package', 'Jubail', 'ACTIVE'],
    ['G26-002', '11 kV switchgear for industrial substation', 'Dammam', 'CLOSED'], ['G26-004', '11 kV feeder panels for water plant', 'Al Khobar', 'CLOSED'],
  ];
  for (const [code, name, site, status] of mvProjects) proj[code] = (await prisma.project.create({ data: { factoryId: F, customerId: custId, code, name, siteLocation: site, fatRequired: true, witnessRequired: true, dossierTemplate: 'STD-MV', status: status as 'ACTIVE' | 'CLOSED', consultant: 'Utility consultant (sample)' } })).id;

  type BomLine = [string | null, string | null, string, number, number | null, boolean];
  const bomMV: BomLine[] = [
    [null, 'Power cell', 'ST-PC-800', 1, 10, false], [null, 'Power cell', 'INS-12', 9, 10, false], [null, null, 'HW-M12', 40, 10, false],
    ['-Q0', 'Breaker compartment', 'VCB-1250', 1, 20, true], ['-Q8', 'Cable compartment', 'ES-12', 1, 20, true], ['-F1', 'Cable compartment', 'SA-12', 3, 20, false],
    [null, 'LV box', 'ST-LV-800', 1, 40, false], [null, 'Front line', 'ST-FL-800', 1, 70, false], [null, 'Doors', 'ST-DR-800', 1, 80, false],
    [null, 'Main bus', 'CU-10010', 6, 100, false], [null, 'Droppers', 'CU-06010', 4, 100, false],
    ['-T1', 'CT L1', 'CT-MV600', 1, 110, false], ['-T2', 'CT L2', 'CT-MV600', 1, 110, false], ['-T3', 'CT L3', 'CT-MV600', 1, 110, false],
    ['-K1', 'LV box door', 'RLY-615', 1, 130, true], ['-P1', 'LV box door', 'PM-5560', 1, 130, true],
    ['-X1', 'LV box', 'TB-UK6', 40, 150, false], [null, null, 'W-15GY', 120, 150, false], [null, null, 'W-25BK', 60, 150, false], [null, null, 'MRK-01', 1, 150, false],
    [null, 'Interconnection', 'CBL-FO', 2, 200, false], [null, 'Interconnection', 'CBL-CAT6', 15, 200, false], [null, 'Arc flash', 'CBL-RG58', 10, 200, false], [null, 'LV box', 'PP-24', 1, 200, false],
    [null, null, 'NP-SET', 1, 250, false],
  ];
  const nameplateDefs: Array<[NameplatePosition, string, string, string]> = [
    ['PANEL', 'Unit rating plate', '11 kV 1250 A 31.5 kA 3 s, IEC 62271-200, IAC AFLR', 'لوحة البيانات المقننة'],
    ['PANEL', 'Feeder designation', '{tag} — INCOMER / FEEDER', 'تسمية المغذي'],
    ['DOOR', 'LV compartment door', 'PROTECTION AND CONTROL {tag}', 'باب حجرة الجهد المنخفض'],
    ['DOOR', 'Breaker compartment door', 'CIRCUIT BREAKER -Q0', 'باب حجرة القاطع'],
    ['CT', 'CT identification plate', 'CT 600/5-5 A cl. 0.5/5P20', 'لوحة تعريف محولات التيار'],
    ['COMPONENT', 'Earthing switch label', 'EARTHING SWITCH -Q8', 'ملصق مفتاح التأريض'],
  ];

  let soLine = 0;
  const lineFor = async (projectCode: string, jobNo: string, tag: string, itemNo: string, required: Date, lineTag = tag) => {
    let so = await prisma.salesOrder.findFirst({ where: { factoryId: F, orderNo: `JOB-${jobNo}` } });
    if (!so) so = await prisma.salesOrder.create({ data: { factoryId: F, projectId: proj[projectCode], orderNo: `JOB-${jobNo}`, customerPo: `PO-${jobNo}-NGU`, orderDate: ago(70), promisedDate: required, status: 'IN_PROGRESS', oracleId: `OM-${jobNo}` } });
    soLine++;
    const line = await prisma.salesOrderLine.create({ data: { salesOrderId: so.id, lineNo: Number(itemNo), tag: lineTag, familyId: fam['MV-SWG'], quantity: 1, ratedCurrentA: 1250, shortCircuitKa: 31.5, ipRating: 'IP4X', formOfSeparation: 'LSC2B-PM', standard: 'IEC 62271-200', requiredDate: required, description: `11 kV switchgear unit ${tag}, job ${jobNo} item ${itemNo}` } });
    const docTypes: Array<['SLD' | 'GA' | 'SCHEMATIC' | 'WIRE_LIST', string]> = [['SLD', 'SLD'], ['GA', 'GA'], ['SCHEMATIC', 'SCH'], ['WIRE_LIST', 'WMT']];
    for (const [t, short] of docTypes) {
      const d = await prisma.document.create({ data: { factoryId: F, docNo: `${jobNo}-${itemNo}-${short}`, title: `${tag} ${t === 'WIRE_LIST' ? 'wire marker table' : t.toLowerCase()}`, type: t, projectId: proj[projectCode], salesOrderLineId: line.id, ownerId: users['design.engineer'] } });
      await prisma.documentRevision.create({ data: { documentId: d.id, revision: '0', status: 'AFC', customerCode: 'CODE_1', changeSummary: 'Approved for construction', issuedAt: ago(40), afcAt: ago(35), sourceTool: 'EPLAN_P8' } });
    }
    // Busbar fabrication drawing with its drawing control number (Q19).
    const bb = await prisma.document.create({ data: { factoryId: F, docNo: `${jobNo}-${itemNo}-BB`, title: `${tag} busbar fabrication drawing`, type: 'OTHER', projectId: proj[projectCode], salesOrderLineId: line.id, ownerId: users['design.engineer'] } });
    const bbRev = await prisma.documentRevision.create({ data: { documentId: bb.id, revision: '1', status: 'AFC', changeSummary: 'Hole pattern per GA rev 0', issuedAt: ago(38), afcAt: ago(34), sourceTool: 'OTHER' } });
    const db = await prisma.designBom.create({ data: { factoryId: F, salesOrderLineId: line.id, revision: '0', status: 'AFC', lineCount: bomMV.length, releasedAt: ago(34), releasedById: users['design.engineer'] } });
    for (const [i, [pos, l, item, q, op, scan]] of bomMV.entries()) await prisma.designBomLine.create({ data: { designBomId: db.id, lineNo: (i + 1) * 10, position: pos, location: l, itemId: items[item], quantity: String(q), operationCode: op, mustScan: scan, torqueNm: item.startsWith('CU') ? 70 : null } });
    for (let w = 1; w <= 30; w++) await prisma.wireListLine.create({ data: { designBomId: db.id, wireNo: `W${String(w).padStart(3, '0')}`, fromTerminal: `-X1:${w}`, toTerminal: w % 3 ? `-K1:X${(w % 9) + 1}` : `-P1:${(w % 8) + 1}`, crossSectionMm2: w % 5 ? 1.5 : 2.5, color: w % 5 ? 'GY' : 'BK', markerText: `-X1:${w}` } });
    return { line, designBomId: db.id, bbRevId: bbRev.id };
  };

  const order = async (o: { jobNo: string; itemNo: string; projectCode: string; tag: string; lineTag?: string; prifId: string; required: Date; start: Date; end: Date; status?: 'PLANNED' | 'COMPLETED' | 'CLOSED'; prep?: 'PENDING_PREPARATION' | 'READY_FOR_PRODUCTION'; priority?: number; completedAt?: Date | null }) => {
    const l = await lineFor(o.projectCode, o.jobNo, o.tag, o.itemNo, o.required, o.lineTag ?? o.tag);
    const po = await prisma.productionOrder.create({
      data: {
        factoryId: F, orderNo: `WO-${o.jobNo}-${o.itemNo}`, salesOrderLineId: l.line.id, familyId: fam['MV-SWG'], routingId: routing.id, designBomId: l.designBomId, itpId: itp.id, testPlanId: tp.id,
        quantity: 1, priority: o.priority ?? 2, status: o.status ?? 'PLANNED', plannedStart: o.start, plannedEnd: o.end, fatDate: new Date(+o.end - 3 * day), oracleJobId: `${o.jobNo}-${o.itemNo}`,
        orderType: 'COMBINED', jobNo: o.jobNo, itemNo: o.itemNo, prifId: o.prifId, prepStatus: o.prep ?? 'PENDING_PREPARATION', completedAt: o.completedAt ?? null,
      },
    });
    for (const [pos, des, text, ar] of nameplateDefs) await prisma.nameplateLine.create({ data: { factoryId: F, productionOrderId: po.id, position: pos, designation: des, textEn: text.replace('{tag}', o.tag), textAr: ar } });
    return { po, ...l };
  };

  // ═════════════════════════════════════════════════════════ copper work orders
  let cwoSeq = 0;
  // The tinned busbar route on the client's copper task list (CS-07..CS-19), shared with the live generator.
  const tinRoute = copperRoute('TIN');
  const copperOps: Array<[CopperOpType, string, string, string | null, number, Record<string, unknown> | null]> = tinRoute.map((r) => [r.type, r.step, r.name, r.machine, r.std, (r.params ?? null) as Record<string, unknown> | null]);
  const copperOpAr: Record<string, string> = Object.fromEntries(tinRoute.map((r) => [r.name, r.nameAr]));
  const cwo = async (w: { jobNo: string; itemNo: string; projectCode: string; poId: string; bbRevId: string; pieces: number; status: 'RECEIVED' | 'IN_PROGRESS' | 'CLOSED' | 'TRANSFERRED' | 'MATERIAL_READY'; doneUpTo?: number; t0?: Date; due: Date; history?: boolean }) => {
    cwoSeq++;
    const lengthMm = w.pieces * 980;
    const done = w.status === 'CLOSED' || w.status === 'TRANSFERRED';
    const t0 = w.t0 ?? new Date();
    const o = await prisma.copperWorkOrder.create({
      data: {
        factoryId: F, cwoNo: `CWO-${w.jobNo}-${w.itemNo}`, productionOrderId: w.poId, projectId: proj[w.projectCode], jobNo: w.jobNo, itemNo: w.itemNo, drawingRevisionId: w.bbRevId, drawingControlNo: `DCN-${w.jobNo}-${w.itemNo}-BB1`,
        description: `Busbar set for ${w.jobNo}M${w.itemNo}: main bus and droppers, tinned`, quantity: w.pieces, materialItemId: items['CU-10010'], requiredLengthMm: lengthMm, finish: 'TIN', status: w.status, priority: 2,
        shift: 'CU-1', plannedStart: t0, dueDate: w.due, stdMinutes: copperOps.reduce((a, x) => a + x[4], 0), drawingCheckedById: w.status !== 'RECEIVED' ? users['copper.supervisor'] : null, drawingCheckedAt: w.status !== 'RECEIVED' ? t0 : null,
        startedAt: w.status === 'RECEIVED' || w.status === 'MATERIAL_READY' ? null : t0,
      },
    });
    if (w.status === 'RECEIVED') {
      for (const [i, [type, step, name, m, std, params]] of copperOps.entries()) await prisma.copperOperation.create({ data: { factoryId: F, cwoId: o.id, seq: (i + 1) * 10, clientStep: step, type, name, nameAr: copperOpAr[name] ?? null, machineId: m ? machines[m] : null, status: i === 0 ? 'READY' : 'WAITING', qtyPlanned: w.pieces, stdMinutes: std, parameters: (params ?? undefined) as Prisma.InputJsonValue | undefined } });
      return o;
    }
    const unit = await prisma.inventoryUnit.findFirst({ where: { factoryId: F, lotNo: 'L-2291' } });
    const issuedAt = t0;
    await prisma.copperMaterialIssue.create({ data: { factoryId: F, cwoId: o.id, inventoryUnitId: unit?.id, itemId: items['CU-10010'], heatNo: 'HT-88412', batchNo: 'L-2291', barCount: Math.ceil(lengthMm / 4000), lengthMm: lengthMm + 200, issuedById: users['storekeeper'], issuedAt, verifiedById: users['operator4'], verifiedAt: issuedAt, returnedLengthMm: done ? 120 : null } });
    let t = +t0 + 30 * 60000;
    let rejectedTotal = 0;
    for (const [i, [type, step, name, m, std, params]] of copperOps.entries()) {
      const isDone = done || (w.doneUpTo != null && i < w.doneUpTo);
      const isRunning = !done && w.doneUpTo === i;
      const actual = Math.round(std * w.pieces / 10 * (0.85 + rand() * 0.5) * 10) / 10 || std;
      const rej = isDone && type === 'BEND' && rand() < 0.35 ? 1 : 0;
      rejectedTotal += rej;
      const measured: Record<string, number> = {};
      for (const [k, spec] of Object.entries((params ?? {}) as Record<string, { nominal: number; tol: number }>)) measured[k] = Math.round((spec.nominal + (rand() - 0.5) * spec.tol) * 10) / 10;
      const st = new Date(t);
      const en = new Date(t + actual * 60000);
      await prisma.copperOperation.create({
        data: {
          factoryId: F, cwoId: o.id, seq: (i + 1) * 10, clientStep: step, type, name, nameAr: copperOpAr[name] ?? null, machineId: m ? machines[m] : null, status: isDone ? 'COMPLETED' : isRunning ? 'IN_PROGRESS' : 'WAITING', qtyPlanned: w.pieces,
          qtyDone: isDone ? w.pieces - rej : 0, qtyRejected: rej, stdMinutes: std * w.pieces / 10, actualMinutes: isDone ? actual : null, startedAt: isDone || isRunning ? st : null, completedAt: isDone ? en : null,
          operatorId: users[i % 2 ? 'operator4' : 'operator2'], parameters: (params ?? undefined) as Prisma.InputJsonValue | undefined, measured: isDone && params ? measured : undefined, result: isDone ? 'PASS' : null,
        },
      });
      if (isDone || isRunning) t = +en + (10 + rand() * 60) * 60000;
      if (rej) {
        const sr = await prisma.scrapRequest.create({ data: { factoryId: F, requestNo: `SCR-${String(cwoSeq * 10 + i).padStart(4, '0')}`, cwoId: o.id, itemId: items['CU-10010'], kind: 'REJECTED_PIECE', quantity: rej, weightKg: Math.round(0.98 * 8.9 * rej * 10) / 10, description: 'Bend angle out of tolerance', status: w.history ? 'APPROVED' : 'REQUESTED', requestedById: users['operator4'], approvedById: w.history ? users['production.manager'] : null, approvedAt: w.history ? en : null, createdAt: en } });
        void sr;
      }
    }
    if (done) {
      const end = new Date(t);
      const insp = await prisma.inspection.create({ data: { factoryId: F, inspectionNo: `CI-${w.jobNo}-${w.itemNo}`, type: 'COPPER', copperWorkOrderId: o.id, inspectorId: users['qc.inspector'], startedAt: end, completedAt: end, result: 'PASS', createdAt: end } });
      for (const [k, label] of [['DIM', 'Dimensions against drawing'], ['HOLES', 'Hole pattern'], ['BEND', 'Bend angles'], ['PLATING', 'Plating thickness and finish'], ['VISUAL', 'Visual: burrs, scratches']]) await prisma.inspectionResult.create({ data: { inspectionId: insp.id, fieldKey: k, label, result: 'PASS' } });
      await prisma.copperWorkOrder.update({ where: { id: o.id }, data: { inspectedById: users['qc.inspector'], inspectedAt: end, inspectionResult: 'PASS', packedAt: end, transferredAt: end, transferToAreaId: areas['BAY-D'], receivedById: users['mech.leader'], completedAt: end, goodQty: w.pieces - rejectedTotal, reworkQty: 0, scrapKg: Math.round(rejectedTotal * 0.98 * 8.9 * 10) / 10, actualMinutes: Math.round((+end - +t0) / 60000) } });
    }
    return o;
  };

  // ═════════════════════════════════════════════════════════ history (8 weeks of MV jobs)
  const histJobs: Array<{ job: string; proj: string; items: number; startAgo: number; fatFindings: number[]; iqiFail: number[]; tagBase: number }> = [
    { job: '12488', proj: 'G26-002', items: 3, startAgo: 58, fatFindings: [1], iqiFail: [], tagBase: 101 },
    { job: '12497', proj: 'G26-002', items: 2, startAgo: 49, fatFindings: [], iqiFail: [0], tagBase: 104 },
    { job: '12509', proj: 'G26-004', items: 3, startAgo: 40, fatFindings: [2], iqiFail: [], tagBase: 201 },
    { job: '12521', proj: 'G26-004', items: 2, startAgo: 31, fatFindings: [], iqiFail: [1], tagBase: 204 },
    { job: '12540', proj: 'G26-007', items: 2, startAgo: 22, fatFindings: [], iqiFail: [], tagBase: 101 },
  ];
  let ncrSeq = 600;
  let fatSeq = 40;
  let shpSeq = 400;
  // Each job has a fixed crew per department (two people), as the client's crews move between units.
  let jobNo = 0;
  const crewOf = (dept: Department, step: string) => {
    const pool = step.startsWith('PX-01') || step.startsWith('PX-02') || step.startsWith('PX-11') ? crew.BUSBAR : crew[dept] ?? crew.MECHANICAL;
    return [pool[(jobNo * 2) % pool.length], pool[(jobNo * 2 + 1) % pool.length]];
  };
  const userOfDept: Record<string, string> = { MECHANICAL: 'operator3', ELECTRICAL: 'operator1', QUALITY: 'qc.inspector', SHIPPING: 'logistics' };

  // A person works on one step at a time: a step waits for its person's previous step.
  const busy = new Map<string, number>();
  for (const h of histJobs) {
    jobNo++;
    const prif = await prisma.prif.create({ data: { factoryId: F, prifNo: `PRIF-${h.job}`, projectId: proj[h.proj], jobNo: h.job, title: `Job ${h.job} — ${h.items} unit(s) 11 kV`, masterPlannerId: users['master.planner'], scheduledAt: ago(h.startAgo + 6), edcSteelParts: ago(h.startAgo + 1), etaPurchased: ago(h.startAgo + 2), requiredDate: ago(h.startAgo - 16), status: 'CLOSED', oracleRef: h.job } });
    const panels: Array<{ id: string; serial: string; poId: string; tag: string; fat1At: Date }> = [];
    for (let i = 0; i < h.items; i++) {
      const itemNo = String(i + 1).padStart(3, '0');
      const tag = `${h.proj}-SG-${h.tagBase + i}`;
      const start = h.startAgo - i * 0.6;
      const o = await order({ jobNo: h.job, itemNo, projectCode: h.proj, tag, prifId: prif.id, required: ago(h.startAgo - 18), start: ago(start), end: ago(start - 14), status: 'CLOSED', prep: 'READY_FOR_PRODUCTION', completedAt: ago(start - 13) });
      await prisma.productionOrder.update({ where: { id: o.po.id }, data: { releasedAt: ago(start + 1), releasedById: users['supervisor'], packageApprovedById: users['supervisor'], packageApprovedAt: ago(start + 3), materialReadyAt: ago(start + 2), readyForShippingAt: ago(start - 13 + (h.fatFindings.includes(i) ? 2 : 0)) } });
      const serial = `${h.job}M${itemNo}`;
      const panel = await prisma.panelUnit.create({ data: { factoryId: F, productionOrderId: o.po.id, serialNo: serial, tag, jobNo: h.job, itemNo, status: 'SHIPPED', ratedCurrentA: 1250, shortCircuitKa: 31.5, ratedVoltageV: 11000, ipRating: 'IP4X', formOfSeparation: 'LSC2B-PM', qrCode: `SWG360:P:${serial}`, startedAt: ago(start), releasedAt: ago(start - 13), shippedAt: ago(start - 15), customerTagById: users['qc.inspector'], customerTagAt: ago(start + 0.5), shipPrepStatus: 'RELEASED', archivedAt: ago(start - 14), closedAt: ago(start - 14), currentAreaId: areas['DSP'] } });
      const subs: Record<string, string> = {};
      for (const [prefix, kind, suffix, label] of SUBS) subs[prefix] = (await prisma.subAssembly.create({ data: { factoryId: F, panelId: panel.id, kind, serialNo: `${serial}-${suffix}`, description: label, approvalStatus: 'APPROVED', approvedById: users['supervisor'], approvedAt: ago(start - 3), completedAt: ago(start - 3) } })).id;
      await prisma.subAssembly.create({ data: { factoryId: F, panelId: panel.id, kind: 'BUSBAR_SET', serialNo: `${serial}-BB`, description: `Busbar set DCN-${h.job}-${itemNo}-BB1`, approvalStatus: 'APPROVED', completedAt: ago(start - 2) } });
      await cwo({ jobNo: h.job, itemNo, projectCode: h.proj, poId: o.po.id, bbRevId: o.bbRevId, pieces: 10, status: 'CLOSED', t0: ago(start + 1, 7), due: ago(start - 3), history: true });

      // Operations: run through the routing day by day, 07:00–17:00.
      let t = ago(start, 7).getTime();
      const opIds: Record<number, string> = {};
      let fat1At = new Date();
      for (const [opNo, step, name, nameAr, st, dept, , , , std, , fl] of MV_OPS) {
        const actual = Math.round(std * (0.82 + rand() * 0.45));
        // The crew member free first takes the step (the usual one on a tie).
        const pair = crewOf(dept, step);
        const usual = pick(pair, opNo / 10);
        const crewWho = dept === 'SHIPPING' ? null : pair.reduce((a, b) => ((busy.get(b) ?? 0) < (busy.get(a) ?? 0) ? b : a), usual);
        let s = new Date(Math.max(t, crewWho ? busy.get(crewWho) ?? 0 : 0));
        if (s.getHours() >= 17) { s = new Date(+s + 14 * 3600000); s.setHours(7, 0, 0, 0); }
        if (s.getHours() < 7) s.setHours(7, 0, 0, 0);
        if (s.getDay() === 5) s = new Date(+s + 2 * day); else if (s.getDay() === 6) s = new Date(+s + day);
        const e = new Date(+s + actual * 60000);
        if (step === 'FAT-01') fat1At = s;
        const hasFinding = h.fatFindings.includes(i);
        const skippedFat2 = step === 'FAT-03' && !hasFinding;
        const op = await prisma.panelOperation.create({
          data: {
            factoryId: F, panelId: panel.id, routingOperationId: rop[opNo], opNo, name, nameAr, stageId: stage[st], areaId: areas[MV_OPS.find((x) => x[0] === opNo)![6] === 'MECHANICAL' ? 'BAY-C' : MV_OPS.find((x) => x[0] === opNo)![6] === 'ELECTRICAL' ? 'BAY-B' : st === 'FAT' ? 'FAT' : st === 'PACK' ? 'DSP' : 'BAY-D'],
            status: skippedFat2 ? 'SKIPPED' : 'COMPLETED', stdMinutes: std, actualMinutes: skippedFat2 ? null : actual, startedAt: skippedFat2 ? null : s, completedAt: skippedFat2 ? null : e,
            performedById: users[userOfDept[dept] ?? 'operator3'], verifiedById: fl?.hold ? users['qc.inspector'] : null, isHoldPoint: !!fl?.hold, department: dept, clientStep: step,
            approvalStatus: fl?.approval ? 'APPROVED' : 'NOT_REQUIRED', approvedById: fl?.approval ? users[dept === 'MECHANICAL' ? 'mech.leader' : 'supervisor'] : null, approvedAt: fl?.approval ? new Date(+e + 40 * 60000) : null,
            subAssemblyId: subs[step.split('-')[0]] ?? null,
          },
        });
        opIds[opNo] = op.id;
        if (!skippedFat2 && dept !== 'SHIPPING') {
          const who = crewWho ?? pick(crewOf(dept, step), opNo / 10);
          await prisma.operationLabour.create({ data: { factoryId: F, operationId: op.id, employeeId: emps[who], type: 'DIRECT', startAt: s, endAt: e, minutes: actual } });
          busy.set(who, +e + 10 * 60000);
          if (rand() < 0.18) {
            const [code, note] = pick([['W-MAT', 'Waiting for material'], ['W-CRANE', 'Waiting for crane'], ['W-QC', 'Waiting for QC'], ['W-TOOL', 'Waiting for a calibrated tool'], ['W-DRW', 'Waiting for a drawing answer']] as const, opNo / 10 + Math.floor(rand() * 5));
            await prisma.operationLabour.create({ data: { factoryId: F, operationId: op.id, employeeId: emps[who], type: 'WAITING', reasonCodeId: waitCode[code] ?? null, startAt: e, endAt: new Date(+e + 25 * 60000), minutes: 15 + Math.round(rand() * 30), note } });
            busy.set(who, +e + 35 * 60000);
          }
        }
        t = +e + (10 + rand() * 50) * 60000;
        if (step === 'PCA-05' || step === 'EA-03') {
          for (const b of await prisma.designBomLine.findMany({ where: { designBomId: o.designBomId, operationCode: opNo, mustScan: true }, include: { item: true } })) {
            const u = await prisma.inventoryUnit.create({ data: { factoryId: F, itemId: b.itemId, serialNo: `H-${b.item.itemNo}-${serial}`, quantity: '1', remainingQty: '0', status: 'INSTALLED', iqcStatus: 'PASSED', supplierId: sup['S-GED'] } });
            await prisma.installedComponent.create({ data: { factoryId: F, panelId: panel.id, operationId: op.id, designBomLineId: b.id, position: b.position, itemId: b.itemId, inventoryUnitId: u.id, quantity: '1', installedById: users['operator3'], installedAt: e } });
            await prisma.genealogyEdge.create({ data: { factoryId: F, parentType: 'INVENTORY_UNIT', parentId: u.id, childType: 'PANEL', childId: panel.id, relation: 'INSTALLED_IN', createdAt: e } });
          }
        }
        if (fl?.cps) for (const k of fl.cps) {
          const def = mvCps.find((x) => x[0] === k)!;
          await prisma.checkpointResult.create({ data: { factoryId: F, operationId: op.id, checkpointId: cp[k], result: 'PASS', valueNum: def[3] === 'MEASUREMENT' ? (def[4] === 'mm' ? 130 + rand() * 25 : 0.02 + rand() * 0.05) : def[3] === 'TORQUE' ? 70 : null, lowerLimit: def[5], upperLimit: def[6], unit: def[4], performedById: k.startsWith('CP-MV-SELF') ? users[userOfDept[dept] ?? 'operator3'] : users['qc.inspector'], createdAt: e } });
        }
        if (step === 'PX-11') {
          for (let j = 1; j <= 12; j++) {
            const failFirst = j === 7 && rand() < 0.5;
            if (failFirst) await prisma.torqueRecord.create({ data: { factoryId: F, panelId: panel.id, operationId: op.id, jointRef: `BB-J${String(j).padStart(2, '0')}`, targetNm: 70, toleranceP: 10, actualNm: 58 + rand() * 4, result: 'FAIL', attempt: 1, toolId: tools['TW-0301'], performedById: users['operator2'], source: 'MANUAL', checklistRef: `TQ-${j}`, createdAt: e } });
            await prisma.torqueRecord.create({ data: { factoryId: F, panelId: panel.id, operationId: op.id, jointRef: `BB-J${String(j).padStart(2, '0')}`, targetNm: 70, toleranceP: 10, actualNm: 67 + rand() * 6, result: 'PASS', attempt: failFirst ? 2 : 1, toolId: tools['TW-0301'], performedById: users['operator2'], source: 'MANUAL', checklistRef: `TQ-${j}`, createdAt: e } });
          }
        }
        if (step === 'PX-19') {
          const cts = await prisma.inventoryUnit.findMany({ where: { factoryId: F, itemId: items['CT-MV600'], status: 'AVAILABLE' }, take: 3, orderBy: { serialNo: 'asc' } });
          for (const [k, u] of cts.entries()) {
            await prisma.inventoryUnit.update({ where: { id: u.id }, data: { status: 'INSTALLED', remainingQty: '0' } });
            await prisma.ctRecord.create({ data: { factoryId: F, panelId: panel.id, inventoryUnitId: u.id, position: `Feeder L${k + 1}`, ratio: '600/5-5 A', accuracyClass: '0.5 / 5P20', idLabel: `${serial}-T${k + 1}`, polarityOk: true, spacingOk: true, wiredById: users['operator1'], wiredAt: e, verifiedById: users['operator5'], verifiedAt: e, result: 'PASS' } });
            await prisma.genealogyEdge.create({ data: { factoryId: F, parentType: 'PANEL', parentId: panel.id, childType: 'INVENTORY_UNIT', childId: u.id, relation: 'CT_INSTALLED', createdAt: e } });
          }
        }
        if (['WC-03', 'PX-08', 'PX-19', 'DA-03'].includes(step)) {
          const types: WiringCircuitType[] = step === 'WC-03' ? ['CONTROL', 'CONTROL', 'CONTROL', 'HARNESS_TOC', 'HARNESS_MOC', 'HARNESS_CT'] : step === 'PX-08' ? ['INTERCONNECTION', 'INTERCONNECTION', 'FIBER', 'CAT6', 'RG58', 'ARC_FLASH', 'PATCH_PANEL'] : step === 'PX-19' ? ['CT', 'CT', 'CT', 'GROUNDING'] : ['DOOR', 'LIGHTING'];
          for (const [k, ct] of types.entries()) {
            const wireNo = `${ct.slice(0, 3)}-${String(k + 1).padStart(2, '0')}`;
            if (rand() < 0.012) await prisma.wiringCheckRecord.create({ data: { factoryId: F, panelId: panel.id, wireNo, result: 'FAIL', markerOk: false, checkedById: users['operator5'], circuitType: ct, operationId: op.id, note: 'Marker missing', createdAt: e } });
            await prisma.wiringCheckRecord.create({ data: { factoryId: F, panelId: panel.id, wireNo, result: 'PASS', markerOk: true, checkedById: users['operator5'], circuitType: ct, operationId: op.id, createdAt: e } });
          }
        }
        if (step === 'IQI-01') {
          const fail = h.iqiFail.includes(i);
          for (let attempt = 1; attempt <= (fail ? 2 : 1); attempt++) {
            const failed = fail && attempt === 1;
            const at = attempt === 1 ? e : new Date(+e + day);
            const insp = await prisma.inspection.create({ data: { factoryId: F, inspectionNo: `IQI-${serial}-${attempt}`, type: 'INTEGRATED', panelId: panel.id, operationId: op.id, inspectorId: users['qc.inspector'], startedAt: s, completedAt: at, result: failed ? 'FAIL' : 'PASS', approvalStatus: failed ? 'REJECTED' : 'APPROVED', approvedById: users['quality.supervisor'], approvedAt: at, createdAt: at } });
            for (const ch of IQI_CHECKLIST) await prisma.inspectionResult.create({ data: { inspectionId: insp.id, fieldKey: ch.key, label: ch.label, result: failed && ch.key === 'WIRING' ? 'FAIL' : 'PASS', valueNum: ch.measure ? 128 + rand() * 20 : null, valueText: failed && ch.key === 'WIRING' ? 'Two wire markers missing on -X1' : null } });
            if (failed) {
              ncrSeq++;
              const ncr = await prisma.ncr.create({ data: { factoryId: F, ncrNo: `NCR-0${ncrSeq}`, source: 'IN_PROCESS', severity: 'MAJOR', status: 'CLOSED', title: `${serial} integrated inspection failed`, description: 'Wiring and wire markers: two markers missing on -X1', panelId: panel.id, operationId: op.id, defectCodeId: defects['D-MARKER'], disposition: 'REWORK', dispositionById: users['quality.manager'], dispositionAt: at, raisedById: users['quality.supervisor'], closedById: users['quality.manager'], closedAt: new Date(+at + 20 * 3600000), createdAt: at } });
              await prisma.inspection.update({ where: { id: insp.id }, data: { ncrId: ncr.id } });
              await prisma.reworkOrder.create({ data: { factoryId: F, reworkNo: `RW-0${ncrSeq}`, panelId: panel.id, ncrId: ncr.id, instruction: 'Fit missing markers, re-verify against the wire marker table', status: 'VERIFIED', completedAt: new Date(+at + 6 * 3600000), verifiedById: users['quality.supervisor'], productionOrderId: o.po.id, labourMinutes: 45, createdAt: at } });
            }
          }
        }
      }
      panels.push({ id: panel.id, serial, poId: o.po.id, tag, fat1At });

      // Shipping preparation, archive and dossier (SH-01..SH-04).
      const shipAt = ago(start - 13);
      const prep = await prisma.shippingPrep.create({ data: { factoryId: F, panelId: panel.id, status: 'RELEASED', tempRemoved: true, tempRemovedById: users['operator1'], tempRemovedAt: shipAt, packingStartedAt: new Date(+shipAt + 2 * 3600000), packingCompletedAt: new Date(+shipAt + 4.5 * 3600000), packedCorrectly: rand() > 0.08, damageFound: false, coordinatorId: users['logistics'], readyAt: new Date(+shipAt + 5 * 3600000), releasedAt: new Date(+shipAt + 26 * 3600000) } });
      for (const [type, desc, req] of [['FASTENING_FORMS', 'Fastening forms', true], ['PACKING_LIST', 'Packing list', true], ['QUALITY_DOCUMENTS', 'Quality documents (IQI, FAT)', true], ['SHIPPING_DOCUMENTS', 'Shipping documents', true], ['CERTIFICATES', 'Certificates', true], ['ACCESSORIES', 'Accessories (handles, racking tool)', false]] as Array<['FASTENING_FORMS' | 'PACKING_LIST' | 'QUALITY_DOCUMENTS' | 'SHIPPING_DOCUMENTS' | 'CERTIFICATES' | 'ACCESSORIES', string, boolean]>) {
        await prisma.shippingKitItem.create({ data: { prepId: prep.id, type, description: desc, isRequired: req, isPresent: true, verifiedById: users['logistics'], verifiedAt: shipAt } });
      }
      const dossier = await prisma.dossier.create({ data: { factoryId: F, panelId: panel.id, templateCode: 'STD-MV', status: 'ARCHIVED', completeness: 100, compiledAt: shipAt, releasedById: users['quality.manager'], releasedAt: shipAt, archivedById: users['quality.manager'], archivedAt: ago(start - 14), recordHash: createHash('sha256').update(serial).digest('hex') } });
      for (const [k, s] of DOSSIER_SECTIONS.entries()) await prisma.dossierSection.create({ data: { dossierId: dossier.id, seq: k + 1, code: s.code, title: s.title, titleAr: s.titleAr, status: s.code === 'ROUTINE' ? 'NOT_APPLICABLE' : 'COMPLETE', itemCount: 1 + Math.floor(rand() * 20) } });
      void opIds;
    }

    // FAT-1 for the job, then FAT-2 where FAT-1 had findings.
    fatSeq++;
    const fat1At = panels[0].fat1At;
    const withFindings = panels.filter((_, k) => h.fatFindings.includes(k));
    const fat1 = await prisma.fatEvent.create({ data: { factoryId: F, fatNo: `FAT-00${fatSeq}`, projectId: proj[h.proj], scheduledAt: fat1At, startedAt: fat1At, completedAt: new Date(+fat1At + 6 * 3600000), status: withFindings.length ? 'PASSED_WITH_PUNCH' : 'PASSED', round: 1, customerWitness: 'Utility inspector (sample)', witnessSignedAt: new Date(+fat1At + 6 * 3600000), leadId: users['quality.engineer'], customerAccepted: !withFindings.length, minutes: withFindings.length ? 'Findings recorded; FAT-2 required for the affected units' : 'All tests witnessed and accepted' } });
    let itemNo = 0;
    for (const p of panels) {
      const finding = withFindings.includes(p);
      await prisma.fatPanel.create({ data: { fatId: fat1.id, panelId: p.id, result: finding ? 'FAIL' : 'PASS' } });
      if (finding) {
        itemNo++;
        await prisma.punchItem.create({ data: { fatId: fat1.id, panelId: p.id, itemNo, description: pick(['Relay setting group 2 not as per settings sheet', 'Earthing switch interlock stiff', 'Door name plate text differs from schedule'], itemNo + fatSeq), category: 'A', status: 'CLOSED', department: pick(['ELECTRICAL', 'MECHANICAL', 'ELECTRICAL'], itemNo + fatSeq) as Department, ownerId: users['elec.leader'], correctiveAction: 'Corrected and re-checked', actionById: users['elec.leader'], actionAt: new Date(+fat1At + day), verifiedById: users['quality.engineer'], verifiedAt: new Date(+fat1At + 1.5 * day), closedAt: new Date(+fat1At + 2 * day), closedById: users['quality.engineer'], createdAt: fat1At } });
      }
    }
    if (withFindings.length) {
      fatSeq++;
      const at2 = new Date(+fat1At + 2 * day);
      const fat2 = await prisma.fatEvent.create({ data: { factoryId: F, fatNo: `FAT-00${fatSeq}`, projectId: proj[h.proj], scheduledAt: at2, startedAt: at2, completedAt: new Date(+at2 + 3 * 3600000), status: 'PASSED', round: 2, previousFatId: fat1.id, customerWitness: 'Utility inspector (sample)', witnessSignedAt: new Date(+at2 + 3 * 3600000), leadId: users['quality.engineer'], customerAccepted: true, minutes: 'All FAT-1 findings closed and verified' } });
      for (const p of withFindings) await prisma.fatPanel.create({ data: { fatId: fat2.id, panelId: p.id, result: 'PASS' } });
    }
    shpSeq++;
    const shipment = await prisma.shipment.create({ data: { factoryId: F, shipmentNo: `SHP-26-0${shpSeq}`, projectId: proj[h.proj], destination: `${mvProjects.find((x) => x[0] === h.proj)![2]} substation`, carrier: 'Eastern Heavy Transport (sample)', vehicleNo: `${5000 + shpSeq} DMM`, status: 'DELIVERED', plannedAt: ago(h.startAgo - 14), dispatchedAt: ago(h.startAgo - 15), dispatchedById: users['logistics'] } });
    for (const [k, p] of panels.entries()) {
      const su = await prisma.shippingUnit.create({ data: { shipmentId: shipment.id, unitNo: `${shipment.shipmentNo}-${String(k + 1).padStart(2, '0')}`, description: p.serial, weightKg: 1350 + rand() * 300, scannedAt: ago(h.startAgo - 15) } });
      await prisma.shippingUnitContent.create({ data: { shippingUnitId: su.id, panelId: p.id } });
      await prisma.genealogyEdge.create({ data: { factoryId: F, parentType: 'PANEL', parentId: p.id, childType: 'SHIPMENT', childId: shipment.id, relation: 'SHIPPED_IN' } });
    }
  }

  // Attendance (07:00–17:00) for every employee on the days they booked labour, so labour
  // utilization is measured against attended time as the client defines it.
  const worked = await prisma.operationLabour.findMany({ where: { factoryId: F, startAt: { gte: ago(70) } }, select: { employeeId: true, startAt: true } });
  const days = new Set(worked.map((w) => `${w.employeeId}|${w.startAt.toISOString().slice(0, 10)}`));
  for (const k of days) {
    const [employeeId, d] = k.split('|');
    const base = new Date(`${d}T00:00:00`);
    if (+base < +ago(3, 0)) {
      const inAt = new Date(+base + 6.9 * 3600000 + Math.floor(rand() * 8) * 60000);
      await prisma.attendance.create({ data: { factoryId: F, employeeId, clockIn: inAt, clockOut: new Date(+base + 17 * 3600000 + Math.floor(rand() * 10) * 60000) } });
    }
  }

  // ═════════════════════════════════════════════════════════ live jobs (the demo flow moves them on)
  const liveJobs: Array<{ job: string; proj: string; items: Array<{ itemNo: string; tag: string }>; startIn: number; priority: number }> = [
    { job: '12566', proj: 'G26-007', items: [{ itemNo: '001', tag: 'G26-007-SG-103' }, { itemNo: '002', tag: 'G26-007-SG-104' }], startIn: -6, priority: 1 },
    { job: '12579', proj: 'G26-009', items: [{ itemNo: '001', tag: 'G26-009-SG-301' }, { itemNo: '002', tag: 'G26-009-SG-302' }, { itemNo: '003', tag: 'G26-009-SG-303' }], startIn: 1, priority: 2 },
  ];
  for (const j of liveJobs) {
    const prif = await prisma.prif.create({ data: { factoryId: F, prifNo: `PRIF-${j.job}`, projectId: proj[j.proj], jobNo: j.job, title: `Job ${j.job} — ${j.items.length} unit(s) 11 kV`, masterPlannerId: users['master.planner'], scheduledAt: ago(Math.max(2, -j.startIn + 3)), edcSteelParts: ahead(j.startIn - 1), etaPurchased: ahead(j.startIn), requiredDate: ahead(j.startIn + 24), status: 'RELEASED', oracleRef: j.job, priority: j.priority } });
    for (const [k, it] of j.items.entries()) {
      // The ERP line carries the job/item reference; Quality adds the customer tag before the unit starts (Q33).
      const o = await order({ jobNo: j.job, itemNo: it.itemNo, projectCode: j.proj, tag: it.tag, lineTag: `${j.job}/${it.itemNo}`, prifId: prif.id, required: ahead(j.startIn + 24), start: ahead(j.startIn + k), end: ahead(j.startIn + k + 14), priority: j.priority });
      await prisma.integrationMessage.create({ data: { factoryId: F, direction: 'INBOUND', system: 'ORACLE_EBS', messageType: 'WORK_ORDER_RELEASE', entityType: 'ProductionOrder', entityId: o.po.id, payload: { jobNo: j.job, itemNo: it.itemNo, tag: it.tag } as Prisma.InputJsonValue, status: 'ACKNOWLEDGED', idempotencyKey: `SEED-ERP-${j.job}-${it.itemNo}`, ackAt: ago(3) } });
      // Copper work orders per item number (Q17): 12566 already delivered; 12579 in the shop.
      if (j.job === '12566') await cwo({ jobNo: j.job, itemNo: it.itemNo, projectCode: j.proj, poId: o.po.id, bbRevId: o.bbRevId, pieces: 10, status: 'TRANSFERRED', t0: ago(8 - k, 7), due: ago(2) });
      else if (k === 0) await cwo({ jobNo: j.job, itemNo: it.itemNo, projectCode: j.proj, poId: o.po.id, bbRevId: o.bbRevId, pieces: 10, status: 'IN_PROGRESS', doneUpTo: 2, t0: ago(0, 7), due: ahead(3) });
      else await cwo({ jobNo: j.job, itemNo: it.itemNo, projectCode: j.proj, poId: o.po.id, bbRevId: o.bbRevId, pieces: 10, status: 'RECEIVED', due: ahead(5 + k) });
    }
  }
  // A scrap request and a chemical waste request waiting for approval, a gate pass and a Steel Center job.
  await prisma.scrapRequest.create({ data: { factoryId: F, requestNo: 'SCR-0901', department: 'COPPER', cwoId: (await prisma.copperWorkOrder.findFirst({ where: { factoryId: F, cwoNo: 'CWO-12579-001' } }))?.id, itemId: items['CU-10010'], kind: 'SCRAP', weightKg: 6.2, description: 'Off-cuts below reusable length', status: 'REQUESTED', requestedById: users['operator4'] } });
  await prisma.wasteDisposalRequest.create({ data: { factoryId: F, requestNo: 'WDR-0031', wasteType: 'PLATING_CHEMICAL', quantity: 180, unit: 'L', sourceOperation: 'Tin plating bath change', status: 'REQUESTED', requestedById: users['copper.supervisor'] } });
  const gp = await prisma.gatePass.create({ data: { factoryId: F, passNo: 'GP-0112', direction: 'RETURNABLE_OUT', purpose: 'Busbar shearing at Steel Center', destination: 'Steel Center (sister company)', itemsText: '24 × copper bar 100 × 10, job 12579 item 002', quantity: 24, status: 'REQUESTED', requestedById: users['copper.supervisor'] } });
  await prisma.outsourcingRequest.create({ data: { factoryId: F, requestNo: 'OSR-0044', cwoId: (await prisma.copperWorkOrder.findFirst({ where: { factoryId: F, cwoNo: 'CWO-12579-002' } }))?.id, isSteelCenter: true, service: 'SHEARING', qtySent: 24, serialNos: 'Job 12579 item 002, DCN-12579-002-BB1', status: 'REQUESTED', requestedById: users['copper.supervisor'], expectedReturnAt: ahead(4), gatePassId: gp.id } });

  // ═════════════════════════════════════════════════════════ KPI trend (weekly snapshots from the history)
  const analytics = new AnalyticsService(prisma as never);
  const defs = await prisma.kpiDefinition.findMany({ where: { factoryId: F } });
  for (let w = 8; w >= 1; w--) {
    const to = new Date(Date.now() - (w - 1) * 7 * day);
    const from = new Date(+to - 7 * day);
    for (const d of defs) {
      try {
        const v = await analytics.compute(F, d, from, to);
        await prisma.kpiSnapshot.create({ data: { factoryId: F, kpiId: d.id, periodStart: from, periodEnd: to, value: v.value, numerator: v.numerator ?? null, denominator: v.denominator ?? null, status: kpiStatus(v.value, d.target, d.direction) } });
      } catch { /* a KPI without data in a week stays empty */ }
    }
  }
  return { routingId: routing.id, machines };
}
