/**
 * SWG360 seed — Dammam switchgear assembly plant.
 *
 * Writes the plant model, people, master data, engineering, configuration,
 * stock and eight weeks of history (built, tested and shipped panels), so the
 * cockpit, trends and genealogy have something true to show. Live work on the
 * floor is then created through the real API by scripts/story.mjs, which runs
 * every workflow end to end.
 *
 * All names of people, customers and projects are fictional sample data.
 * Run: pnpm --filter @swg360/api prisma:seed   (idempotent: wipes and refills)
 */
import { PrismaClient, Prisma, type AreaType, type StationType, type TrackingPolicy, type Criticality, type DocType, type CheckpointType, type ItpPointType, type ToolType, type CalibrationStatus, type UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { seedRbac } from './seeds/rbac';
import { seedMvPlant } from './seeds/mv-plant';

const prisma = new PrismaClient();
const DEMO_PASSWORD = process.env.SEED_PASSWORD ?? 'Swg360!demo';
const DEMO_PIN = process.env.SEED_PIN ?? '1234';

const day = 86400000;
const ago = (days: number, hour = 9, min = 0) => { const d = new Date(Date.now() - days * day); d.setHours(hour, min, 0, 0); return d; };
const ahead = (days: number, hour = 9) => ago(-days, hour);
const pick = <T>(xs: T[], i: number) => xs[i % xs.length];
let rnd = 42;
const rand = () => { rnd = (rnd * 16807) % 2147483647; return (rnd - 1) / 2147483646; };

async function wipe() {
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
}

async function main() {
  console.log('• wiping'); await wipe();
  const rbac = await seedRbac(prisma, { force: true });
  console.log(`• rbac: ${rbac.permissions} permissions, ${rbac.grants} grants`);

  // ════════════════════════════════════════════════════════════ plant
  const ent = await prisma.enterprise.create({ data: { code: 'SWG', name: 'Smart Switchgear Assembly Co.', nameAr: 'شركة تجميع لوحات التوزيع الذكية', industry: 'Electrical switchgear and controlgear assembly', crNumber: '2050000000', vatNumber: '300000000000003' } });
  const f = await prisma.factory.create({
    data: {
      enterpriseId: ent.id, code: 'DMM', name: 'Dammam Switchgear Assembly Plant', nameAr: 'مصنع تجميع لوحات التوزيع - الدمام',
      city: 'Dammam', cityAr: 'الدمام', district: '2nd Industrial City', address: '2nd Industrial City, Dammam, Eastern Province', lat: 26.322, lng: 50.035,
      color: '#0B5134', glowColor: 'rgba(245,184,0,0.45)', areaM2: 11500, oracleOrgCode: 'DMM1', erpProfile: 'ORACLE_FUSION', twinLevel: 'T3',
    },
  });
  const F = f.id;

  const areaDefs: Array<[string, string, string, AreaType, number | null, number | null, boolean]> = [
    ['WH', 'Warehouse and kitting', 'المستودع والتجهيز', 'STORES', 1300, null, false],
    ['BAY-C', 'Bay C — Mechanical assembly', 'العنبر C - التجميع الميكانيكي', 'MECHANICAL', 2132, 10, false],
    ['CU', 'Copper and busbar shop', 'ورشة النحاس والقضبان', 'BUSBAR', 820, 5, false],
    ['PLT', 'Tin plating', 'الطلاء بالقصدير', 'PLATING', 914, null, true],
    ['BAY-B', 'Bay B — Electrical assembly and wiring', 'العنبر B - التجميع الكهربائي والتوصيل', 'ELECTRICAL', 2022, 5, false],
    ['BAY-D', 'Bay D — Final assembly and QC', 'العنبر D - التجميع النهائي والجودة', 'FINAL_ASSEMBLY', 2132, 10, false],
    ['HVT', 'HV test cage', 'قفص الاختبار عالي الجهد', 'HV_TEST', 240, 5, true],
    ['FAT', 'SAS / FAT area', 'منطقة اختبار القبول', 'FAT', 600, null, false],
    ['DSP', 'Packing and dispatch', 'التغليف والشحن', 'DISPATCH', 700, 10, false],
    ['OFF', 'Offices and engineering', 'المكاتب والهندسة', 'OFFICE', 900, null, false],
  ];
  const areas: Record<string, string> = {};
  for (const [i, [code, name, nameAr, type, m2, crane, restricted]] of areaDefs.entries()) {
    areas[code] = (await prisma.area.create({ data: { factoryId: F, code, name, nameAr, type, areaM2: m2, craneCapacityT: crane, isRestricted: restricted, sortOrder: i } })).id;
  }
  const stationDefs: Array<[string, string, string, StationType, boolean, boolean]> = [
    ['RCV-01', 'Goods receiving', 'WH', 'RECEIVING', true, true], ['KIT-01', 'Kitting 1', 'WH', 'KITTING', true, true], ['KIT-02', 'Kitting 2', 'WH', 'KITTING', true, true],
    ['MEC-01', 'Enclosure assembly 1', 'BAY-C', 'MECHANICAL', true, false], ['MEC-02', 'Enclosure assembly 2', 'BAY-C', 'MECHANICAL', true, false], ['MEC-03', 'Enclosure assembly 3', 'BAY-C', 'MECHANICAL', true, false],
    ['BUS-01', 'Busbar bench 1', 'CU', 'BUSBAR', true, false], ['BUS-02', 'Busbar bench 2', 'CU', 'BUSBAR', true, false],
    ['DEV-01', 'Device mounting 1', 'BAY-B', 'DEVICE_MOUNTING', true, false], ['DEV-02', 'Device mounting 2', 'BAY-B', 'DEVICE_MOUNTING', true, false],
    ['WIR-01', 'Wiring 1', 'BAY-B', 'WIRING', true, true], ['WIR-02', 'Wiring 2', 'BAY-B', 'WIRING', true, true], ['WIR-03', 'Wiring 3', 'BAY-B', 'WIRING', true, false], ['WIR-04', 'Wiring 4', 'BAY-B', 'WIRING', true, false],
    ['QC-01', 'In-process QC', 'BAY-D', 'INSPECTION', true, true], ['FIN-01', 'Final assembly', 'BAY-D', 'INSPECTION', true, false],
    ['TST-01', 'Routine test bay 1', 'HVT', 'TEST', true, true], ['TST-02', 'Routine test bay 2', 'HVT', 'TEST', true, true],
    ['FAT-01', 'FAT bay', 'FAT', 'FAT', true, true], ['PCK-01', 'Packing', 'DSP', 'PACKING', true, true], ['DSP-01', 'Loading', 'DSP', 'DISPATCH', true, false],
  ];
  const stationAr: Record<string, string> = { 'RCV-01': 'استلام البضائع', 'KIT-01': 'التجهيز 1', 'KIT-02': 'التجهيز 2', 'MEC-01': 'تجميع الهيكل 1', 'MEC-02': 'تجميع الهيكل 2', 'MEC-03': 'تجميع الهيكل 3', 'BUS-01': 'طاولة القضبان 1', 'BUS-02': 'طاولة القضبان 2', 'DEV-01': 'تركيب الأجهزة 1', 'DEV-02': 'تركيب الأجهزة 2', 'WIR-01': 'التوصيل 1', 'WIR-02': 'التوصيل 2', 'WIR-03': 'التوصيل 3', 'WIR-04': 'التوصيل 4', 'QC-01': 'فحص الجودة أثناء التصنيع', 'FIN-01': 'التجميع النهائي', 'TST-01': 'منطقة الاختبار الروتيني 1', 'TST-02': 'منطقة الاختبار الروتيني 2', 'FAT-01': 'منطقة اختبار القبول', 'PCK-01': 'التغليف', 'DSP-01': 'التحميل' };
  const stations: Record<string, string> = {};
  for (const [code, name, area, type, scanner, camera] of stationDefs) {
    stations[code] = (await prisma.station.create({ data: { factoryId: F, areaId: areas[area], code, name, nameAr: stationAr[code], type, hasScanner: scanner, hasCamera: camera, hasPrinter: type === 'KITTING' || type === 'PACKING' || type === 'RECEIVING', deviceId: `TAB-${code}` } })).id;
  }

  // ════════════════════════════════════════════════════════════ people
  const pw = await bcrypt.hash(DEMO_PASSWORD, 10);
  const pin = await bcrypt.hash(DEMO_PIN, 10);
  const userDefs: Array<[string, string, string, UserRole, string, string | null]> = [
    ['admin', 'System Administrator', 'مدير النظام', 'SUPER_ADMIN', 'IT', null],
    ['factory.admin', 'Huda Al-Shammari', 'هدى الشمري', 'FACTORY_ADMIN', 'IT', 'Plant systems administrator'],
    ['plant.manager', 'Khalid Al-Mutairi', 'خالد المطيري', 'PLANT_MANAGER', 'Management', 'Plant Manager'],
    ['production.manager', 'Omar Al-Qahtani', 'عمر القحطاني', 'PRODUCTION_MANAGER', 'Production', 'Production Manager'],
    ['supervisor', 'Yousef Al-Dossary', 'يوسف الدوسري', 'PRODUCTION_SUPERVISOR', 'Production', 'Shift Supervisor, Bay B'],
    ['planner', 'Reem Al-Ghamdi', 'ريم الغامدي', 'PLANNER', 'Planning', 'Production Planner'],
    ['design.engineer', 'Tariq Al-Zahrani', 'طارق الزهراني', 'DESIGN_ENGINEER', 'Engineering', 'Design Engineer (EPLAN)'],
    ['quality.manager', 'Nora Al-Otaibi', 'نورة العتيبي', 'QUALITY_MANAGER', 'Quality', 'Quality Manager'],
    ['qc.inspector', 'Majed Al-Harbi', 'ماجد الحربي', 'QC_INSPECTOR', 'Quality', 'QC Inspector'],
    ['test.engineer', 'Saeed Al-Malki', 'سعيد المالكي', 'TEST_ENGINEER', 'Test', 'Test Engineer (HV authorised)'],
    ['storekeeper', 'Ali Al-Shehri', 'علي الشهري', 'STOREKEEPER', 'Stores', 'Storekeeper'],
    ['hse.officer', 'Fahad Al-Subaie', 'فهد السبيعي', 'HSE_OFFICER', 'HSE', 'HSE Officer'],
    ['logistics', 'Salem Al-Anazi', 'سالم العنزي', 'LOGISTICS', 'Logistics', 'Dispatch Coordinator'],
    ['operator1', 'Ahmed Hassan', 'أحمد حسن', 'OPERATOR', 'Production', 'Wireman'],
    ['operator2', 'Imran Qureshi', 'عمران قريشي', 'OPERATOR', 'Production', 'Busbar fitter'],
    ['operator3', 'Rajesh Nair', 'راجيش ناير', 'OPERATOR', 'Production', 'Assembly technician'],
    ['viewer', 'Client Representative', 'ممثل العميل', 'VIEWER', 'Customer', 'Read-only'],
  ];
  const users: Record<string, string> = {};
  for (const [login, name, nameAr, role, dept, title] of userDefs) {
    users[login] = (await prisma.user.create({
      data: { enterpriseId: ent.id, factoryId: role === 'SUPER_ADMIN' ? null : F, email: `${login}@swg360.demo`, name, nameAr, role, department: dept, jobTitle: title, passwordHash: pw, pinHash: pin, language: role === 'OPERATOR' ? 'ar' : 'en' },
    })).id;
  }

  const cc = await prisma.costCenter.create({ data: { factoryId: F, code: 'CC-410', name: 'Switchgear assembly direct labour', oracleId: '410' } });
  const cci = await prisma.costCenter.create({ data: { factoryId: F, code: 'CC-420', name: 'Quality and test', oracleId: '420' } });
  const skillDefs: Array<[string, string, string, boolean]> = [
    ['MECH_ASSY', 'Enclosure and mechanical assembly', 'التجميع الميكانيكي', false],
    ['BUSBAR_TORQUE', 'Busbar fitting and torque', 'تركيب القضبان والعزم', true],
    ['DEVICE_MOUNT', 'Device mounting', 'تركيب الأجهزة', false],
    ['LV_WIRING', 'LV control wiring', 'توصيلات التحكم', false],
    ['IPQC', 'In-process inspection', 'الفحص أثناء التصنيع', true],
    ['HV_TEST_AUTH', 'HV test — authorised person', 'اختبار الجهد العالي - شخص مخول', true],
    ['CRANE_OP', 'Overhead crane operation', 'تشغيل الرافعة العلوية', true],
  ];
  const skills: Record<string, string> = {};
  for (const [code, name, nameAr, cert] of skillDefs) skills[code] = (await prisma.skill.create({ data: { factoryId: F, code, name, nameAr, requiresCertificate: cert, validityMonths: cert ? 24 : null } })).id;

  const teamDefs: Array<[string, string, string]> = [['T-MECH', 'Mechanical team', 'BAY-C'], ['T-BUS', 'Busbar team', 'CU'], ['T-WIR-A', 'Wiring team A', 'BAY-B'], ['T-WIR-B', 'Wiring team B', 'BAY-B'], ['T-QC', 'QC and final', 'BAY-D'], ['T-TEST', 'Test team', 'HVT'], ['T-STORE', 'Stores', 'WH']];
  const teams: Record<string, string> = {};
  for (const [code, name, area] of teamDefs) teams[code] = (await prisma.team.create({ data: { factoryId: F, areaId: areas[area], code, name } })).id;

  const empDefs: Array<[string, string, string | null, string, string[], string]> = [
    ['E-1001', 'Yousef Al-Dossary', 'supervisor', 'T-WIR-A', ['LV_WIRING:4', 'DEVICE_MOUNT:4', 'IPQC:2'], 'Supervisor'],
    ['E-1002', 'Ahmed Hassan', 'operator1', 'T-WIR-A', ['LV_WIRING:3', 'DEVICE_MOUNT:3'], 'Wireman'],
    ['E-1003', 'Imran Qureshi', 'operator2', 'T-BUS', ['BUSBAR_TORQUE:3', 'MECH_ASSY:2', 'CRANE_OP:2'], 'Busbar fitter'],
    ['E-1004', 'Rajesh Nair', 'operator3', 'T-MECH', ['MECH_ASSY:3', 'DEVICE_MOUNT:2', 'CRANE_OP:2'], 'Assembly technician'],
    ['E-1005', 'Majed Al-Harbi', 'qc.inspector', 'T-QC', ['IPQC:4'], 'QC Inspector'],
    ['E-1006', 'Saeed Al-Malki', 'test.engineer', 'T-TEST', ['HV_TEST_AUTH:4', 'IPQC:3'], 'Test Engineer'],
    ['E-1007', 'Ali Al-Shehri', 'storekeeper', 'T-STORE', [], 'Storekeeper'],
    ['E-1008', 'Bilal Ahmed', null, 'T-WIR-A', ['LV_WIRING:2'], 'Wireman'],
    ['E-1009', 'Sunil Kumar', null, 'T-WIR-B', ['LV_WIRING:3', 'DEVICE_MOUNT:2'], 'Wireman'],
    ['E-1010', 'Hamza Yusuf', null, 'T-WIR-B', ['LV_WIRING:2'], 'Wireman'],
    ['E-1011', 'Abdullah Al-Ruwaili', null, 'T-WIR-B', ['LV_WIRING:3'], 'Wireman'],
    ['E-1012', 'Joseph Mathew', null, 'T-BUS', ['BUSBAR_TORQUE:4', 'CRANE_OP:3'], 'Senior busbar fitter'],
    ['E-1013', 'Nasser Al-Yami', null, 'T-BUS', ['BUSBAR_TORQUE:2'], 'Busbar fitter'],
    ['E-1014', 'Arif Hussain', null, 'T-MECH', ['MECH_ASSY:3', 'CRANE_OP:3'], 'Assembly technician'],
    ['E-1015', 'Mohammed Saleh', null, 'T-MECH', ['MECH_ASSY:2'], 'Assembly technician'],
    ['E-1016', 'Kareem Fathy', null, 'T-QC', ['IPQC:3', 'MECH_ASSY:2'], 'Final assembly'],
    ['E-1017', 'Turki Al-Shahrani', null, 'T-TEST', ['HV_TEST_AUTH:3'], 'Test technician'],
    ['E-1018', 'Vijay Raman', null, 'T-STORE', [], 'Kitting'],
    ['E-1019', 'Fawaz Al-Juhani', null, 'T-WIR-A', ['LV_WIRING:1'], 'Trainee wireman'],
    ['E-1020', 'Ramy Adel', null, 'T-MECH', ['MECH_ASSY:3', 'BUSBAR_TORQUE:2'], 'Assembly technician'],
  ];
  const emps: Record<string, string> = {};
  for (const [no, name, login, team, sk, title] of empDefs) {
    const e = await prisma.employee.create({ data: { factoryId: F, employeeNo: no, name, userId: login ? users[login] : null, badgeNo: `B${no.slice(2)}`, jobTitle: title, department: 'Production', costCenterId: team === 'T-QC' || team === 'T-TEST' ? cci.id : cc.id, hourlyCost: new Prisma.Decimal(team === 'T-TEST' ? 95 : 62), hiredAt: ago(400 + Math.floor(rand() * 900)) } });
    emps[no] = e.id;
    await prisma.teamMember.create({ data: { teamId: teams[team], employeeId: e.id, fromDate: ago(300) } });
    for (const s of sk) {
      const [code, lvl] = s.split(':');
      await prisma.employeeSkill.create({ data: { employeeId: e.id, skillId: skills[code], level: Number(lvl), certifiedAt: ago(200), validUntil: skillDefs.find((d) => d[0] === code)![3] ? ahead(500) : null, assessedById: users['production.manager'] } });
    }
  }
  for (const [t, leader] of [['T-WIR-A', 'E-1001'], ['T-BUS', 'E-1012'], ['T-MECH', 'E-1014'], ['T-QC', 'E-1005'], ['T-TEST', 'E-1006'], ['T-STORE', 'E-1007'], ['T-WIR-B', 'E-1009']]) {
    await prisma.team.update({ where: { id: teams[t] }, data: { leaderId: emps[leader] } });
  }
  const spA = await prisma.shiftPattern.create({ data: { factoryId: F, code: 'A', name: 'Day shift A', startTime: '06:00', endTime: '14:30' } });
  const spB = await prisma.shiftPattern.create({ data: { factoryId: F, code: 'B', name: 'Evening shift B', startTime: '14:30', endTime: '23:00' } });
  for (let d = 14; d >= 0; d--) {
    const dt = ago(d, 0); if ([5, 6].includes(dt.getDay())) continue;
    const sA = await prisma.shift.create({ data: { factoryId: F, patternId: spA.id, date: dt, startsAt: ago(d, 6), endsAt: ago(d, 14, 30), supervisorId: emps['E-1001'] } });
    await prisma.shift.create({ data: { factoryId: F, patternId: spB.id, date: dt, startsAt: ago(d, 14, 30), endsAt: ago(d, 23), supervisorId: emps['E-1009'] } });
    // Clock-in around the day shift (07:00-17:00); today's only once it has happened.
    if (d <= 2) for (const no of Object.keys(emps).slice(0, 14)) {
      const clockIn = ago(d, 6, 45 + Math.floor(rand() * 12));
      if (+clockIn <= Date.now()) await prisma.attendance.create({ data: { factoryId: F, employeeId: emps[no], shiftId: sA.id, clockIn, clockOut: d ? ago(d, 17, 5) : null } });
    }
  }

  // ════════════════════════════════════════════════════════════ master data
  const uoms: Record<string, string> = {};
  for (const [code, name] of [['EA', 'Each'], ['M', 'Metre'], ['KG', 'Kilogram'], ['SET', 'Set']]) uoms[code] = (await prisma.uom.create({ data: { code, name } })).id;
  const mfr: Record<string, string> = {};
  for (const [code, name] of [['ABB', 'ABB'], ['SE', 'Schneider Electric'], ['SIE', 'Siemens'], ['EAT', 'Eaton'], ['PHX', 'Phoenix Contact'], ['WEI', 'Weidmüller'], ['RIT', 'Rittal'], ['LOC', 'Local fabricator']]) mfr[code] = (await prisma.manufacturer.create({ data: { code, name } })).id;
  const classDefs: Array<[string, string, TrackingPolicy, Criticality, boolean, boolean]> = [
    ['ACB', 'Air circuit breakers', 'SERIAL', 'CRITICAL', true, true], ['MCCB', 'Moulded-case circuit breakers', 'SERIAL', 'CRITICAL', true, true],
    ['CT', 'Current transformers', 'SERIAL', 'MAJOR', true, true], ['METER', 'Meters and analysers', 'SERIAL', 'MAJOR', false, true],
    ['RELAY', 'Protection relays', 'SERIAL', 'CRITICAL', true, true], ['SPD', 'Surge protection', 'SERIAL', 'MAJOR', false, true],
    ['BUSBAR', 'Copper busbar', 'LOT', 'MAJOR', true, true], ['TERMINAL', 'Terminals', 'LOT', 'MINOR', false, false],
    ['WIRE', 'Wire and cable', 'LOT', 'MINOR', false, false], ['ENCL', 'Enclosures', 'NONE', 'MAJOR', false, false], ['HW', 'Hardware', 'NONE', 'MINOR', false, false],
  ];
  const cls: Record<string, string> = {};
  for (const [code, name, tracking, crit, iqc, scan] of classDefs) cls[code] = (await prisma.itemClass.create({ data: { factoryId: F, code, name, tracking, criticality: crit, iqcRequired: iqc, scanToVerify: scan } })).id;
  const itemDefs: Array<[string, string, string, string, string, string | null, number | null, number | null]> = [
    // itemNo, description, class, uom, mfr, mpn, ratingA, breakingKa
    ['ACB-4000', 'ACB 4000 A 4P 85 kA draw-out, electronic trip', 'ACB', 'EA', 'ABB', 'E4.2H-4000', 4000, 85],
    ['ACB-2500', 'ACB 2500 A 4P 66 kA draw-out', 'ACB', 'EA', 'ABB', 'E2.2N-2500', 2500, 66],
    ['MC-88213', 'MCCB 250 A 3P 50 kA, thermal-magnetic', 'MCCB', 'EA', 'SE', 'NSX250N-TM250', 250, 50],
    ['MC-90122', 'MCCB 400 A 3P 50 kA, electronic', 'MCCB', 'EA', 'SE', 'NSX400N-MIC2.3', 400, 50],
    ['MC-77110', 'MCCB 160 A 3P 36 kA', 'MCCB', 'EA', 'SE', 'NSX160F-TM160', 160, 36],
    ['MC-77111', 'MCCB 160 A 3P 36 kA (alternate brand)', 'MCCB', 'EA', 'EAT', 'NZMN2-A160', 160, 36],
    ['MC-63100', 'MCCB 100 A 3P 25 kA', 'MCCB', 'EA', 'SIE', '3VA1110-4EF32', 100, 25],
    ['CT-4000', 'Current transformer 4000/5 A cl. 0.5 15 VA', 'CT', 'EA', 'LOC', 'CT-4000/5-0.5', null, null],
    ['CT-0400', 'Current transformer 400/5 A cl. 1', 'CT', 'EA', 'LOC', 'CT-400/5-1', null, null],
    ['PM-5560', 'Power quality meter, Modbus TCP', 'METER', 'EA', 'SE', 'METSEPM5560', null, null],
    ['PM-2230', 'Multifunction meter, Modbus RTU', 'METER', 'EA', 'SE', 'METSEPM2230', null, null],
    ['RLY-615', 'Feeder protection relay', 'RELAY', 'EA', 'ABB', 'REF615', null, null],
    ['SPD-T12', 'Surge protective device type 1+2, 4P', 'SPD', 'EA', 'PHX', 'FLT-SEC-T1-3S', null, null],
    ['CU-10010', 'Copper busbar 100 × 10 mm, tinned', 'BUSBAR', 'M', 'LOC', null, null, null],
    ['CU-06010', 'Copper busbar 60 × 10 mm, tinned', 'BUSBAR', 'M', 'LOC', null, null, null],
    ['CU-03005', 'Copper busbar 30 × 5 mm, tinned', 'BUSBAR', 'M', 'LOC', null, null, null],
    ['TB-UK6', 'Terminal block 6 mm², grey', 'TERMINAL', 'EA', 'PHX', 'UK 6 N', null, null],
    ['TB-UK16', 'Terminal block 16 mm², grey', 'TERMINAL', 'EA', 'PHX', 'UK 16 N', null, null],
    ['W-25BK', 'Wire H07V-K 2.5 mm² black', 'WIRE', 'M', 'LOC', null, null, null],
    ['W-15GY', 'Wire H07V-K 1.5 mm² grey', 'WIRE', 'M', 'LOC', null, null, null],
    ['W-06GN', 'Wire H07V-K 6 mm² green-yellow', 'WIRE', 'M', 'LOC', null, null, null],
    ['ENC-2280', 'Enclosure section 2200 × 800 × 800, IP54', 'ENCL', 'EA', 'RIT', 'VX8808.000', null, null],
    ['ENC-2260', 'Enclosure section 2200 × 600 × 600, IP54', 'ENCL', 'EA', 'RIT', 'VX8606.000', null, null],
    ['HW-M12', 'Bolt set M12 grade 8.8 with spring washers', 'HW', 'SET', 'LOC', null, null, null],
    ['MRK-01', 'Wire marker sleeves, printed', 'HW', 'SET', 'WEI', null, null, null],
  ];
  const items: Record<string, string> = {};
  for (const [no, desc, c, u, m, mpn, a, ka] of itemDefs) {
    const tracking = classDefs.find((x) => x[0] === c)![2];
    const crit = classDefs.find((x) => x[0] === c)![3];
    items[no] = (await prisma.item.create({ data: { factoryId: F, itemNo: no, description: desc, itemClassId: cls[c], uomId: uoms[u], manufacturerId: mfr[m], mpn, tracking, criticality: crit, ratingA: a, breakingKa: ka, ratingV: a ? 690 : null, poles: a ? (c === 'ACB' ? 4 : 3) : null, oracleId: `INV-${no}` } })).id;
  }
  await prisma.itemAlternate.create({ data: { itemId: items['MC-77110'], alternateId: items['MC-77111'], approvedById: users['design.engineer'], note: 'Equivalent rating and footprint; approved for SMDB families' } });

  const supDefs: Array<[string, string, string]> = [['S-GED', 'Gulf Electrical Distribution Co.', 'SA'], ['S-ECP', 'Eastern Copper Products Factory', 'SA'], ['S-NEN', 'National Enclosures Industries', 'SA'], ['S-ITR', 'Industrial Terminals Trading LLC', 'AE'], ['S-CBL', 'Arabian Cables Supply Co.', 'SA']];
  const sup: Record<string, string> = {};
  for (const [code, name, c] of supDefs) sup[code] = (await prisma.supplier.create({ data: { factoryId: F, code, name, country: c, rating: 3.5 + rand() * 1.4, oracleId: `SUP-${code}` } })).id;
  for (const [s, c] of [['S-GED', 'ACB'], ['S-GED', 'MCCB'], ['S-GED', 'CT'], ['S-GED', 'METER'], ['S-GED', 'RELAY'], ['S-GED', 'SPD'], ['S-ECP', 'BUSBAR'], ['S-NEN', 'ENCL'], ['S-ITR', 'TERMINAL'], ['S-CBL', 'WIRE']]) {
    await prisma.approvedVendor.create({ data: { factoryId: F, supplierId: sup[s], itemClassId: cls[c] } });
  }

  const custDefs: Array<[string, string, string]> = [['C-EUD', 'Eastern Utilities Development Co.', 'شركة تطوير المرافق الشرقية'], ['C-KMD', 'Khobar Towers Real Estate Development', 'شركة أبراج الخبر للتطوير العقاري'], ['C-JPC', 'Jubail Industrial Process Contracting', 'شركة الجبيل لمقاولات العمليات الصناعية'], ['C-RHC', 'Riyadh Health Cluster EPC Contractor', 'مقاول تنفيذ التجمع الصحي بالرياض']];
  const cust: Record<string, string> = {};
  for (const [code, name, nameAr] of custDefs) cust[code] = (await prisma.customer.create({ data: { factoryId: F, code, name, nameAr, country: 'SA', specRef: `${code}-SPEC-01` } })).id;

  const projAr: Record<string, string> = {'P-2618': 'محطة المدينة الصناعية الثانية بالدمام — لوحات الجهد المنخفض', 'P-2622': 'برج الخبر متعدد الاستخدامات — اللوحات الرئيسية والفرعية', 'P-2630': 'مصنع عمليات الجبيل — مراكز التحكم في المحركات', 'P-2601': 'التجمع الصحي بالرياض — لوحات المبنى A', 'P-2607': 'مجمع الدمام اللوجستي — لوحات التوزيع'};
  const projDefs: Array<[string, string, string, string, boolean, boolean]> = [
    ['P-2618', 'Substation Dammam 2nd Industrial City — LV switchboards', 'C-EUD', 'Dammam', true, true],
    ['P-2622', 'Khobar Mixed-Use Tower — MDB and SMDBs', 'C-KMD', 'Al Khobar', true, false],
    ['P-2630', 'Jubail Process Plant — MCCs', 'C-JPC', 'Jubail', true, true],
    ['P-2601', 'Riyadh Health Cluster — Block A LV panels', 'C-RHC', 'Riyadh', false, false],
    ['P-2607', 'Dammam Logistics Park — distribution boards', 'C-EUD', 'Dammam', false, false],
  ];
  const proj: Record<string, string> = {};
  for (const [code, name, c, site, fat, witness] of projDefs) proj[code] = (await prisma.project.create({ data: { factoryId: F, customerId: cust[c], code, name, nameAr: projAr[code], siteLocation: site, fatRequired: fat, witnessRequired: witness, penaltyClause: code === 'P-2618', dossierTemplate: 'STD-LV', status: ['P-2601', 'P-2607'].includes(code) ? 'CLOSED' : 'ACTIVE' } })).id;

  // ════════════════════════════════════════════════════════════ configuration
  const stageDefs: Array<[string, string, string, string]> = [['KIT', 'Kitting', 'التجهيز', '#64748b'], ['MECH', 'Mechanical', 'الميكانيكا', '#0ea5e9'], ['BUSBAR', 'Busbar', 'القضبان', '#f59e0b'], ['DEVICE', 'Devices', 'الأجهزة', '#8b5cf6'], ['WIRING', 'Wiring', 'التوصيل', '#6366f1'], ['IPQC', 'In-process QC', 'فحص أثناء التصنيع', '#14b8a6'], ['FINAL', 'Final assembly', 'التجميع النهائي', '#22c55e'], ['TEST', 'Routine test', 'الاختبار', '#ef4444'], ['FAT', 'FAT', 'القبول', '#ec4899'], ['PACK', 'Packing', 'التغليف', '#0B5134']];
  const stage: Record<string, string> = {};
  for (const [i, [code, name, nameAr, color]] of stageDefs.entries()) stage[code] = (await prisma.stage.create({ data: { factoryId: F, code, name, nameAr, sortOrder: (i + 1) * 10, color } })).id;

  const famDefs: Array<[string, string, string, string]> = [['LV-MDB', 'LV main distribution board', 'لوحة توزيع رئيسية', 'IEC 61439-2'], ['LV-SMDB', 'LV sub-main distribution board', 'لوحة توزيع فرعية', 'IEC 61439-2'], ['LV-MCC', 'Motor control centre', 'مركز التحكم في المحركات', 'IEC 61439-2'], ['MV-SWG', 'MV metal-enclosed switchgear', 'لوحات الجهد المتوسط', 'IEC 62271-200']];
  const fam: Record<string, string> = {};
  for (const [code, name, nameAr, std] of famDefs) fam[code] = (await prisma.productFamily.create({ data: { factoryId: F, code, name, nameAr, standard: std } })).id;

  const cpDefs: Array<[string, string, string, CheckpointType, string | null, number | null, number | null, boolean, boolean, string | null]> = [
    ['CP-MECH-VIS', 'Enclosure, doors, gland plates and earthing straps', 'الهيكل والأبواب وأشرطة التأريض', 'VISUAL', null, null, null, false, false, null],
    ['CP-BUS-TQ', 'Busbar joint torque per drawing', 'عزم وصلات القضبان حسب المخطط', 'TORQUE', 'Nm', null, null, false, false, 'IEC 61439-1 11.6'],
    ['CP-BUS-PHOTO', 'Photo of busbar joints before covers', 'صورة الوصلات قبل الأغطية', 'PHOTO', null, null, null, false, true, null],
    ['CP-DEV-SCAN', 'All devices scanned against the BOM', 'مسح كل الأجهزة مقابل قائمة المواد', 'SCAN_VERIFY', null, null, null, false, false, 'IEC 61439-1 11.5'],
    ['CP-WIRE-PTP', 'Point-to-point wiring check against wire list', 'فحص التوصيلات نقطة بنقطة', 'CHECKLIST', null, null, null, false, false, 'IEC 61439-1 11.10'],
    ['CP-VISION', 'AI vision: wire markers and device presence', 'الرؤية الذكية: علامات الأسلاك ووجود الأجهزة', 'VISION', null, null, null, false, true, null],
    ['CP-CLEAR', 'Clearance phase to phase (min.)', 'المسافة الهوائية بين الأطوار', 'MEASUREMENT', 'mm', 8, null, true, false, 'IEC 61439-1 11.3'],
    ['CP-EARTH', 'Protective circuit continuity', 'استمرارية دائرة الحماية', 'MEASUREMENT', 'Ω', null, 0.1, true, false, 'IEC 61439-1 11.4'],
    ['CP-LABEL', 'Labels, nameplate and warning signs', 'الملصقات ولوحة البيانات والتحذيرات', 'VISUAL', null, null, null, false, true, null],
    ['CP-COVERS', 'Covers, shrouds and IP gaskets fitted', 'تركيب الأغطية والحشوات', 'VISUAL', null, null, null, false, false, 'IEC 61439-1 11.2'],
  ];
  const cp: Record<string, string> = {};
  for (const [code, name, nameAr, type, unit, lo, hi, second, photo, clause] of cpDefs) cp[code] = (await prisma.checkpointDefinition.create({ data: { factoryId: F, code, name, nameAr, type, unit, lowerLimit: lo, upperLimit: hi, requiresSecondPerson: second, requiresPhoto: photo, clause } })).id;

  // Routing: [opNo, name, nameAr, stage, areaType, stationType, skill, minLevel, std min, holdPoint, permit, preds, checkpoints]
  type OpDef = [number, string, string, string, AreaType, StationType | null, string | null, number, number, boolean, 'HV_TEST' | null, number[], string[]];
  const baseOps: OpDef[] = [
    [10, 'Kit issue to line', 'صرف الطقم للخط', 'KIT', 'STORES', 'KITTING', null, 1, 30, false, null, [], []],
    [20, 'Enclosure assembly and earthing', 'تجميع الهيكل والتأريض', 'MECH', 'MECHANICAL', 'MECHANICAL', 'MECH_ASSY', 2, 240, false, null, [10], ['CP-MECH-VIS']],
    [30, 'Busbar fit and torque', 'تركيب القضبان وربطها بالعزم', 'BUSBAR', 'BUSBAR', 'BUSBAR', 'BUSBAR_TORQUE', 2, 360, false, null, [20], ['CP-BUS-TQ', 'CP-BUS-PHOTO']],
    [40, 'Device mounting (scan-to-verify)', 'تركيب الأجهزة مع التحقق بالمسح', 'DEVICE', 'ELECTRICAL', 'DEVICE_MOUNTING', 'DEVICE_MOUNT', 2, 300, false, null, [20], ['CP-DEV-SCAN']],
    [50, 'Control wiring', 'توصيلات التحكم', 'WIRING', 'ELECTRICAL', 'WIRING', 'LV_WIRING', 2, 480, false, null, [40], ['CP-WIRE-PTP']],
    [60, 'In-process QC (hold point)', 'فحص الجودة أثناء التصنيع (نقطة توقف)', 'IPQC', 'FINAL_ASSEMBLY', 'INSPECTION', 'IPQC', 2, 60, true, null, [30, 50], ['CP-CLEAR', 'CP-EARTH', 'CP-LABEL']],
    [70, 'Final assembly and covers', 'التجميع النهائي والأغطية', 'FINAL', 'FINAL_ASSEMBLY', 'INSPECTION', 'MECH_ASSY', 2, 120, false, null, [60], ['CP-COVERS']],
    [80, 'Routine tests IEC 61439-1 cl. 11', 'الاختبارات الروتينية', 'TEST', 'HV_TEST', 'TEST', 'HV_TEST_AUTH', 3, 180, false, 'HV_TEST', [70], []],
    [90, 'Factory acceptance test', 'اختبار القبول في المصنع', 'FAT', 'FAT', 'FAT', null, 1, 120, false, null, [80], []],
    [100, 'Packing and shipping marks', 'التغليف وعلامات الشحن', 'PACK', 'DISPATCH', 'PACKING', null, 1, 90, false, null, [90], []],
  ];
  const routings: Record<string, string> = {};
  for (const [famCode, scale] of [['LV-MDB', 1], ['LV-SMDB', 0.55], ['LV-MCC', 1.3]] as Array<[string, number]>) {
    const r = await prisma.routingTemplate.create({ data: { factoryId: F, familyId: fam[famCode], code: `RT-${famCode}`, version: 1, status: 'AFC', description: `Standard routing for ${famCode}`, approvedById: users['production.manager'], approvedAt: ago(120) } });
    routings[famCode] = r.id;
    const byNo: Record<number, string> = {};
    for (const [opNo, name, nameAr, st, at, stt, sk, lvl, std, hp, permit, , cps] of baseOps) {
      const op = await prisma.routingOperation.create({ data: { routingId: r.id, opNo, name, nameAr, stageId: stage[st], areaType: at, stationType: stt, skillId: sk ? skills[sk] : null, minSkillLevel: lvl, stdMinutes: Math.round(std * scale), stdDriver: 'per section', isHoldPoint: hp, requiresPermit: permit, parallelGroup: opNo === 30 || opNo === 40 ? 'AFTER-MECH' : null } });
      byNo[opNo] = op.id;
      for (const [i, c] of cps.entries()) await prisma.checkpointMatrix.create({ data: { routingOperationId: op.id, checkpointId: cp[c], isMandatory: c !== 'CP-VISION' && c !== 'CP-BUS-PHOTO', sortOrder: i } });
    }
    for (const [opNo, , , , , , , , , , , preds] of baseOps) for (const p of preds) await prisma.routingOpDependency.create({ data: { operationId: byNo[opNo], predecessorId: byNo[p] } });
    await prisma.productFamily.update({ where: { id: fam[famCode] }, data: { defaultRoutingId: r.id } });
  }

  const itp = await prisma.itp.create({ data: { factoryId: F, code: 'ITP-LV', version: 3, title: 'Inspection and test plan — LV assemblies', familyId: fam['LV-MDB'], status: 'APPROVED', approvedById: users['quality.manager'], approvedAt: ago(90) } });
  const itpLines: Array<[string, ItpPointType, number | null, string | null, boolean]> = [
    ['Incoming inspection of critical devices (IQC)', 'INSPECTION', 10, null, false], ['Enclosure and earthing check', 'INSPECTION', 20, 'CP-MECH-VIS', false],
    ['Busbar torque record', 'REVIEW', 30, 'CP-BUS-TQ', false], ['Device scan-to-verify record', 'REVIEW', 40, 'CP-DEV-SCAN', false],
    ['Point-to-point wiring check', 'INSPECTION', 50, 'CP-WIRE-PTP', false], ['In-process QC — clearances and protective circuit', 'HOLD', 60, 'CP-CLEAR', false],
    ['Routine tests IEC 61439-1 clause 11', 'WITNESS', 80, null, true], ['Factory acceptance test', 'WITNESS', 90, null, true], ['Data book review before release', 'HOLD', 100, null, false],
  ];
  for (const [i, [activity, type, op, c, w]] of itpLines.entries()) await prisma.itpLine.create({ data: { itpId: itp.id, seq: i + 1, activity, pointType: type, routingOpNo: op, checkpointId: c ? cp[c] : null, customerWitness: w, reference: 'IEC 61439-1/-2', acceptance: 'Per drawing and standard' } });

  const tp = await prisma.testPlan.create({ data: { factoryId: F, code: 'TP-61439-LV', version: 2, title: 'Routine verification IEC 61439-1 clause 11 — LV assemblies', type: 'ROUTINE_61439', familyId: fam['LV-MDB'], standard: 'IEC 61439-1:2020 clause 11', status: 'APPROVED', approvedById: users['quality.manager'], approvedAt: ago(90) } });
  const tpItems: Array<[string, string, string, string | null, number | null, number | null, ToolType | null, string | null]> = [
    ['11.2', 'Degree of protection of enclosures', 'Visual inspection against declared IP', null, null, null, null, 'IP54 features present'],
    ['11.3', 'Clearances (phase to phase, min.)', 'Measurement at the smallest gap', 'mm', 8, null, 'OTHER', null],
    ['11.4', 'Protective circuit continuity', 'Resistance, exposed conductive parts to PE, 10 A', 'Ω', null, 0.1, 'MICRO_OHMMETER', null],
    ['11.5', 'Incorporation of built-in components', 'Check against the as-built BOM', null, null, null, null, 'Matches BOM'],
    ['11.6', 'Internal circuits and connections', 'Torque marking and sample check', null, null, null, 'TORQUE_WRENCH', 'Sample in tolerance'],
    ['11.7', 'Terminals for external conductors', 'Visual', null, null, null, null, 'Size and type per drawing'],
    ['11.8', 'Mechanical operation', 'Operate devices, interlocks and draw-out mechanisms', null, null, null, null, 'Operates correctly'],
    ['11.9', 'Power-frequency withstand 2.2 kV r.m.s., 1 s (Ui 1000 V)', 'Main circuits to earth and between phases', null, null, null, 'HV_TESTER', 'No breakdown'],
    ['11.9', 'Insulation resistance at 1000 V d.c.', 'After withstand test', 'MΩ', 1, null, 'IR_TESTER', null],
    ['11.10', 'Wiring, operational performance and function', 'Functional test of control and metering circuits', null, null, null, 'MULTIMETER', 'All functions correct'],
  ];
  const tpItemIds: string[] = [];
  for (const [i, [clause, name, method, unit, lo, hi, inst, exp]] of tpItems.entries()) tpItemIds.push((await prisma.testPlanItem.create({ data: { testPlanId: tp.id, seq: i + 1, clause, name, method, unit, lowerLimit: lo, upperLimit: hi, instrumentType: inst, expectedText: exp } })).id);
  for (const k of Object.keys(fam)) await prisma.productFamily.update({ where: { id: fam[k] }, data: { defaultTestPlanId: tp.id } });

  const formDefs: Array<[string, string, string, object]> = [
    ['F-PPE', 'PPE check', 'safety', { fields: [{ key: 'helmet', type: 'bool', label: 'Helmet' }, { key: 'gloves', type: 'bool', label: 'Insulating gloves (HV)' }, { key: 'shoes', type: 'bool', label: 'Safety shoes' }, { key: 'glasses', type: 'bool', label: 'Safety glasses' }] }],
    ['F-IPQC', 'In-process QC checklist', 'quality', { fields: [{ key: 'clearance', type: 'number', unit: 'mm', label: 'Min. clearance' }, { key: 'pe', type: 'number', unit: 'Ω', label: 'PE continuity' }, { key: 'labels', type: 'bool', label: 'Labels correct' }] }],
    ['F-TBT', 'Toolbox talk record', 'safety', { fields: [{ key: 'topic', type: 'text' }, { key: 'hazards', type: 'text' }] }],
  ];
  for (const [code, name, module, schema] of formDefs) {
    const fm = await prisma.formTemplate.create({ data: { factoryId: F, code, name, module } });
    await prisma.formTemplateVersion.create({ data: { formId: fm.id, version: 1, schema: schema as Prisma.InputJsonValue, status: 'APPROVED', approvedById: users['quality.manager'], approvedAt: ago(100) } });
  }

  const reasonDefs: Array<['WAITING' | 'PAUSE' | 'SCRAP' | 'REWORK' | 'ANDON' | 'DEVIATION' | 'OVERRIDE', string, string, string]> = [
    ['WAITING', 'W-MAT', 'Waiting for material', 'انتظار المواد'], ['WAITING', 'W-DRW', 'Waiting for drawing or TQ answer', 'انتظار مخطط أو رد استفسار'], ['WAITING', 'W-QC', 'Waiting for QC', 'انتظار الجودة'],
    ['WAITING', 'W-CRANE', 'Waiting for crane', 'انتظار الرافعة'], ['WAITING', 'W-TOOL', 'Waiting for tool or instrument', 'انتظار أداة'],
    ['PAUSE', 'P-BREAK', 'Break', 'استراحة'], ['PAUSE', 'P-SHIFT', 'End of shift', 'نهاية الوردية'],
    ['ANDON', 'A-MAT', 'Material missing', 'نقص مواد'], ['ANDON', 'A-DRW', 'Drawing question', 'سؤال على المخطط'], ['ANDON', 'A-QC', 'Need QC', 'مطلوب الجودة'], ['ANDON', 'A-CRANE', 'Need crane', 'مطلوب رافعة'], ['ANDON', 'A-SAFE', 'Safety concern', 'ملاحظة سلامة'],
    ['REWORK', 'R-NCR', 'Rework from NCR', 'إعادة عمل من عدم مطابقة'], ['SCRAP', 'S-DMG', 'Damaged in handling', 'تلف أثناء المناولة'], ['DEVIATION', 'D-ALT', 'Alternate part', 'قطعة بديلة'], ['OVERRIDE', 'O-QM', 'Quality manager override', 'تجاوز بقرار مدير الجودة'],
  ];
  for (const [kind, code, name, nameAr] of reasonDefs) await prisma.reasonCode.create({ data: { factoryId: F, kind, code, name, nameAr } });
  const defectDefs: Array<[string, string, string, string, 'MINOR' | 'MAJOR' | 'CRITICAL']> = [
    ['D-TORQUE', 'Joint torque out of tolerance', 'عزم الوصلة خارج الحدود', 'Busbar', 'MAJOR'], ['D-MARKER', 'Wire marker missing or wrong', 'علامة سلك مفقودة أو خاطئة', 'Wiring', 'MINOR'],
    ['D-WRONGDEV', 'Wrong device fitted', 'تركيب جهاز خاطئ', 'Devices', 'CRITICAL'], ['D-CLEAR', 'Clearance below minimum', 'مسافة هوائية أقل من الحد', 'Busbar', 'CRITICAL'],
    ['D-EARTH', 'Protective circuit continuity high', 'مقاومة دائرة الحماية مرتفعة', 'Earthing', 'MAJOR'], ['D-PAINT', 'Paint or surface damage', 'تلف الطلاء', 'Mechanical', 'MINOR'],
    ['D-DOC', 'Documentation error', 'خطأ في المستندات', 'Documents', 'MINOR'], ['D-SUPP', 'Supplier defect', 'عيب من المورد', 'Supplier', 'MAJOR'],
    ['D-WIRING', 'Wiring error against wire list', 'خطأ توصيل مقابل قائمة الأسلاك', 'Wiring', 'MAJOR'],
  ];
  const defects: Record<string, string> = {};
  for (const [code, name, nameAr, cat, sev] of defectDefs) defects[code] = (await prisma.defectCode.create({ data: { factoryId: F, code, name, nameAr, category: cat, severity: sev } })).id;

  const toolDefs: Array<[string, string, ToolType, string, number, number, string, number, CalibrationStatus, string | null]> = [
    ['TW-0141', 'Torque wrench 40–200 Nm', 'TORQUE_WRENCH', 'Norbar', 40, 200, 'Nm', 120, 'VALID', 'BUS-01'],
    ['TW-0142', 'Torque wrench 40–200 Nm', 'TORQUE_WRENCH', 'Norbar', 40, 200, 'Nm', 9, 'DUE_SOON', 'BUS-02'],
    ['TW-0099', 'Torque wrench 20–100 Nm', 'TORQUE_WRENCH', 'Stahlwille', 20, 100, 'Nm', -6, 'OVERDUE', 'DEV-02'],
    ['TT-0201', 'Smart torque tool (data logging)', 'SMART_TORQUE_TOOL', 'Atlas Copco', 10, 120, 'Nm', 200, 'VALID', 'DEV-01'],
    ['HV-0001', 'AC withstand tester 5 kV', 'HV_TESTER', 'Megger', 0, 5000, 'V', 160, 'VALID', 'TST-01'],
    ['IR-0002', 'Insulation tester 5 kV', 'IR_TESTER', 'Megger', 0, 5000, 'V', 140, 'VALID', 'TST-01'],
    ['MO-0003', 'Micro-ohmmeter 10 A', 'MICRO_OHMMETER', 'Megger', 0, 2, 'Ω', 75, 'VALID', 'TST-01'],
    ['MM-0010', 'Digital multimeter', 'MULTIMETER', 'Fluke', 0, 1000, 'V', 210, 'VALID', 'TST-02'],
    ['PI-0004', 'Primary injection set 3 kA', 'PRIMARY_INJECTION', 'Omicron', 0, 3000, 'A', 300, 'VALID', 'TST-02'],
    ['CR-0021', 'Crimp tool 0.5–6 mm²', 'CRIMP_TOOL', 'Weidmüller', 0.5, 6, 'mm²', 60, 'VALID', 'WIR-01'],
  ];
  const tools: Record<string, string> = {};
  for (const [asset, name, type, make, lo, hi, unit, dueDays, status, st] of toolDefs) {
    const t = await prisma.tool.create({ data: { factoryId: F, assetNo: asset, name, type, make, rangeMin: lo, rangeMax: hi, unit, calibrationDue: ahead(dueDays), calibrationStatus: status, stationId: st ? stations[st] : null, serialNo: `${make.slice(0, 3).toUpperCase()}-${asset}`, dataInterface: type === 'SMART_TORQUE_TOOL' || type === 'HV_TESTER' ? 'LAN' : 'NONE' } });
    tools[asset] = t.id;
    await prisma.calibrationRecord.create({ data: { toolId: t.id, calibratedAt: ago(365 - dueDays), dueAt: ahead(dueDays), result: 'PASS', lab: 'Gulf Metrology Laboratory (ISO/IEC 17025)', certificateNo: `CAL-${asset}-25`, recordedById: users['quality.manager'] } });
  }

  // ════════════════════════════════════════════════════════════ orders, documents and BOMs
  type BomLine = [string | null, string | null, string, number, number | null, boolean, number | null]; // position, location, item, qty, op, mustScan, torque
  const bomMDB: BomLine[] = [
    [null, 'Section 1-4', 'ENC-2280', 4, 20, false, null], [null, null, 'HW-M12', 80, 30, false, null],
    [null, 'Main bus', 'CU-10010', 24, 30, true, 70], [null, 'Droppers', 'CU-06010', 12, 30, true, 70],
    ['-Q1', 'S1 incomer', 'ACB-4000', 1, 40, true, null], ['-Q2', 'S2 R1', 'MC-88213', 1, 40, true, null], ['-Q3', 'S2 R2', 'MC-88213', 1, 40, true, null],
    ['-Q4', 'S3 R1', 'MC-77110', 1, 40, true, null], ['-Q5', 'S3 R2', 'MC-77110', 1, 40, true, null], ['-Q6', 'S3 R3', 'MC-90122', 1, 40, true, null],
    ['-T1', 'S1 L1', 'CT-4000', 1, 40, true, null], ['-T2', 'S1 L2', 'CT-4000', 1, 40, true, null], ['-T3', 'S1 L3', 'CT-4000', 1, 40, true, null],
    ['-P1', 'S1 door', 'PM-5560', 1, 40, true, null], ['-F1', 'S1', 'SPD-T12', 1, 40, true, null],
    ['-X1', 'S4', 'TB-UK6', 60, 50, false, null], ['-X2', 'S4', 'TB-UK16', 12, 50, false, null], [null, null, 'W-25BK', 150, 50, false, null], [null, null, 'W-15GY', 120, 50, false, null], [null, null, 'W-06GN', 30, 50, false, null], [null, null, 'MRK-01', 2, 50, false, null],
  ];
  const bomSMDB: BomLine[] = [
    [null, 'Section 1-2', 'ENC-2260', 2, 20, false, null], [null, null, 'HW-M12', 30, 30, false, null], [null, 'Main bus', 'CU-06010', 8, 30, true, 50],
    ['-Q1', 'Incomer', 'MC-90122', 1, 40, true, null], ['-Q2', 'R1', 'MC-77110', 1, 40, true, null], ['-Q3', 'R2', 'MC-77110', 1, 40, true, null], ['-Q4', 'R3', 'MC-63100', 1, 40, true, null], ['-Q5', 'R4', 'MC-63100', 1, 40, true, null],
    ['-T1', 'L1', 'CT-0400', 1, 40, true, null], ['-T2', 'L2', 'CT-0400', 1, 40, true, null], ['-T3', 'L3', 'CT-0400', 1, 40, true, null], ['-P1', 'Door', 'PM-2230', 1, 40, true, null],
    ['-X1', 'S2', 'TB-UK6', 30, 50, false, null], [null, null, 'W-25BK', 60, 50, false, null], [null, null, 'W-15GY', 50, 50, false, null], [null, null, 'MRK-01', 1, 50, false, null],
  ];
  const bomMCC: BomLine[] = [
    [null, 'Section 1-3', 'ENC-2280', 3, 20, false, null], [null, null, 'HW-M12', 60, 30, false, null], [null, 'Main bus', 'CU-10010', 12, 30, true, 70], [null, 'Vertical bus', 'CU-03005', 18, 30, true, 25],
    ['-Q1', 'Incomer', 'ACB-2500', 1, 40, true, null], ['-Q2', 'F1', 'MC-88213', 1, 40, true, null], ['-Q3', 'F2', 'MC-88213', 1, 40, true, null], ['-Q4', 'F3', 'MC-77110', 1, 40, true, null], ['-K1', 'F1', 'RLY-615', 1, 40, true, null],
    ['-X1', 'S3', 'TB-UK6', 80, 50, false, null], [null, null, 'W-25BK', 200, 50, false, null], [null, null, 'W-15GY', 180, 50, false, null], [null, null, 'MRK-01', 2, 50, false, null],
  ];

  const soCount: Record<string, number> = {};
  async function orderLine(projectCode: string, soNo: string, lineNo: number, tag: string, famCode: string, qty: number, ratingA: number, ka: number, required: Date, bom: BomLine[], docState: 'afc' | 'gaPending' = 'afc', bomStatus: 'AFC' | 'DRAFT' = 'AFC') {
    let so = await prisma.salesOrder.findFirst({ where: { factoryId: F, orderNo: soNo } });
    if (!so) so = await prisma.salesOrder.create({ data: { factoryId: F, projectId: proj[projectCode], orderNo: soNo, customerPo: `PO-${soNo.slice(-4)}-C`, orderDate: ago(60), promisedDate: required, status: 'IN_PROGRESS', oracleId: `OM-${soNo}` } });
    soCount[soNo] = (soCount[soNo] ?? 0) + 1;
    const line = await prisma.salesOrderLine.create({ data: { salesOrderId: so.id, lineNo, tag, familyId: fam[famCode], quantity: qty, ratedCurrentA: ratingA, shortCircuitKa: ka, ipRating: 'IP54', formOfSeparation: famCode === 'LV-MCC' ? 'Form 4b' : 'Form 3b', standard: 'IEC 61439-2', requiredDate: required, description: `${famDefs.find((x) => x[0] === famCode)![1]} ${tag}` } });
    // Drawings: rev A superseded, rev B approved for construction with customer code 1 or 2.
    const docTypes: DocType[] = ['SLD', 'GA', 'SCHEMATIC', 'WIRE_LIST'];
    for (const [i, t] of docTypes.entries()) {
      const d = await prisma.document.create({ data: { factoryId: F, docNo: `${projectCode}-${tag}-${t === 'WIRE_LIST' ? 'WL' : t}-${String(i + 1).padStart(2, '0')}`, title: `${tag} ${t.replace('_', ' ').toLowerCase()}`, type: t, projectId: proj[projectCode], salesOrderLineId: line.id, ownerId: users['design.engineer'] } });
      await prisma.documentRevision.create({ data: { documentId: d.id, revision: 'A', status: 'SUPERSEDED', customerCode: 'CODE_3', changeSummary: 'First issue for approval', issuedAt: ago(50), supersededAt: ago(35), sourceTool: 'EPLAN_P8' } });
      const pending = docState === 'gaPending' && t === 'GA';
      const rb = await prisma.documentRevision.create({ data: { documentId: d.id, revision: 'B', status: pending ? 'IN_REVIEW' : 'AFC', customerCode: pending ? 'CODE_3' : i % 2 ? 'CODE_2' : 'CODE_1', changeSummary: pending ? 'Customer comments on section widths — resubmitted' : 'Customer comments incorporated', issuedAt: ago(35), afcAt: pending ? null : ago(30), sourceTool: 'EPLAN_P8' } });
      await prisma.documentApproval.create({ data: { revisionId: rb.id, step: 1, approverId: users['design.engineer'], decision: 'APPROVED', decidedAt: ago(34) } });
      await prisma.documentApproval.create({ data: { revisionId: rb.id, step: 2, approverName: 'Consultant engineer (customer)', isCustomer: true, decision: pending ? 'COMMENTED' : 'APPROVED', comment: pending ? 'Revise section 2 width; code 3' : null, decidedAt: ago(31) } });
    }
    const imp = await prisma.cadImport.create({ data: { factoryId: F, salesOrderLineId: line.id, tool: 'EPLAN_P8', profile: 'EPLAN P8 parts list + wire list (XML)', status: 'APPLIED', lineCount: bom.length, errorCount: 0, importedById: users['design.engineer'], appliedAt: ago(30) } });
    const db = await prisma.designBom.create({ data: { factoryId: F, salesOrderLineId: line.id, revision: 'B', status: bomStatus, cadImportId: imp.id, lineCount: bom.length, releasedAt: bomStatus === 'AFC' ? ago(30) : null, releasedById: users['design.engineer'] } });
    for (const [i, [pos, loc, item, q, op, scan, tq]] of bom.entries()) await prisma.designBomLine.create({ data: { designBomId: db.id, lineNo: (i + 1) * 10, position: pos, location: loc, itemId: items[item], quantity: String(q), operationCode: op, mustScan: scan, torqueNm: tq } });
    for (let w = 1; w <= 24; w++) await prisma.wireListLine.create({ data: { designBomId: db.id, wireNo: `W${String(w).padStart(3, '0')}`, fromTerminal: `-X1:${w}`, toTerminal: w % 3 ? `-Q${(w % 5) + 2}:${(w % 2) + 1}` : `-P1:${(w % 8) + 1}`, crossSectionMm2: w % 4 ? 1.5 : 2.5, color: w % 4 ? 'GY' : 'BK', markerText: `-X1:${w}` } });
    return { line, designBomId: db.id };
  }

  const L = {
    mdb03: await orderLine('P-2618', 'SO-26-0411', 1, 'MDB-03', 'LV-MDB', 2, 4000, 85, ahead(24), bomMDB),
    smdb07: await orderLine('P-2618', 'SO-26-0411', 2, 'SMDB-07', 'LV-SMDB', 3, 400, 50, ahead(30), bomSMDB),
    mdb01: await orderLine('P-2622', 'SO-26-0415', 1, 'MDB-01', 'LV-MDB', 1, 4000, 85, ahead(40), bomMDB, 'gaPending'),
    smdb02: await orderLine('P-2622', 'SO-26-0415', 2, 'SMDB-02', 'LV-SMDB', 2, 400, 50, ahead(35), bomSMDB),
    mcc01: await orderLine('P-2630', 'SO-26-0398', 1, 'MCC-01', 'LV-MCC', 2, 2500, 66, ago(21), bomMCC),
  };

  // ════════════════════════════════════════════════════════════ stock
  const locDefs: Array<[string, string, 'WAREHOUSE' | 'QUARANTINE' | 'KIT_AREA' | 'LINE_SIDE' | 'WIP' | 'FINISHED_GOODS' | 'SHIPPING' | 'SCRAP', string]> = [
    ['WH-A01', 'Rack A01 — breakers', 'WAREHOUSE', 'WH'], ['WH-A02', 'Rack A02 — CTs and meters', 'WAREHOUSE', 'WH'], ['WH-B01', 'Copper store', 'WAREHOUSE', 'WH'], ['WH-C01', 'Small parts', 'WAREHOUSE', 'WH'],
    ['QUAR', 'Quarantine (IQC)', 'QUARANTINE', 'WH'], ['KIT', 'Kit marshalling', 'KIT_AREA', 'WH'], ['LS-B', 'Line side Bay B', 'LINE_SIDE', 'BAY-B'], ['LS-C', 'Line side Bay C', 'LINE_SIDE', 'BAY-C'],
    ['WIP', 'Work in progress', 'WIP', 'BAY-D'], ['FG', 'Finished goods', 'FINISHED_GOODS', 'DSP'], ['SHIP', 'Shipping lane', 'SHIPPING', 'DSP'], ['SCRAP', 'Scrap', 'SCRAP', 'WH'],
  ];
  const loc: Record<string, string> = {};
  for (const [code, name, type, area] of locDefs) loc[code] = (await prisma.inventoryLocation.create({ data: { factoryId: F, code, name, type, areaId: areas[area], oracleSubinventory: type === 'WAREHOUSE' ? 'RAW' : type, oracleLocator: code } })).id;

  let poSeq = 7700;
  async function receive(supplierCode: string, lines: Array<{ item: string; serials?: string[]; lot?: string; qty?: number; location?: string; iqc?: 'PASSED' | 'PENDING' | 'NOT_REQUIRED'; status?: 'AVAILABLE' | 'QUARANTINE'; cert?: string }>, daysAgo: number, promisedOpen?: { item: string; qty: number; days: number }) {
    poSeq++;
    const po = await prisma.purchaseOrder.create({ data: { factoryId: F, supplierId: sup[supplierCode], poNo: `PO-26-${poSeq}`, orderDate: ago(daysAgo + 20), status: 'RECEIVED', oracleId: `PO${poSeq}` } });
    const grn = await prisma.goodsReceipt.create({ data: { factoryId: F, grnNo: `GRN-26-${poSeq}`, purchaseOrderId: po.id, receivedAt: ago(daysAgo), receivedById: users['storekeeper'], deliveryNote: `DN-${poSeq}`, oracleReceiptId: `RCV${poSeq}` } });
    for (const [i, l] of lines.entries()) {
      const qty = l.serials ? l.serials.length : l.qty ?? 1;
      const pol = await prisma.purchaseOrderLine.create({ data: { purchaseOrderId: po.id, lineNo: i + 1, itemId: items[l.item], quantity: String(qty), receivedQty: String(qty), promisedDate: ago(daysAgo + 1) } });
      const grl = await prisma.goodsReceiptLine.create({ data: { receiptId: grn.id, poLineId: pol.id, itemId: items[l.item], quantity: String(qty), iqcStatus: l.iqc ?? 'PASSED', locationId: loc[l.location ?? 'WH-A01'] } });
      const certificate = await prisma.certificate.create({ data: { factoryId: F, type: l.lot && l.item.startsWith('CU') ? 'MILL_CERT' : 'COC', certNo: l.cert ?? `COC-${poSeq}-${i + 1}`, issuer: supDefs.find((s) => s[0] === supplierCode)![1], issuedAt: ago(daysAgo + 3), supplierId: sup[supplierCode] } });
      const units = l.serials ? l.serials.map((s) => ({ serialNo: s, lotNo: null as string | null, q: 1 })) : [{ serialNo: null as string | null, lotNo: l.lot ?? `LOT-${poSeq}-${i + 1}`, q: qty }];
      for (const u of units) {
        const unit = await prisma.inventoryUnit.create({ data: { factoryId: F, itemId: items[l.item], serialNo: u.serialNo, lotNo: u.lotNo, quantity: String(u.q), remainingQty: String(u.q), status: l.status ?? 'AVAILABLE', iqcStatus: l.iqc ?? 'PASSED', locationId: loc[l.status === 'QUARANTINE' ? 'QUAR' : l.location ?? 'WH-A01'], receiptLineId: grl.id, supplierId: sup[supplierCode], mfgDate: ago(daysAgo + 40) } });
        await prisma.inventoryUnitCertificate.create({ data: { inventoryUnitId: unit.id, certificateId: certificate.id } });
        await prisma.materialTransaction.create({ data: { factoryId: F, type: 'RECEIPT', itemId: items[l.item], inventoryUnitId: unit.id, quantity: String(u.q), toLocationId: unit.locationId, reference: grn.grnNo, postingStatus: 'CONFIRMED', performedById: users['storekeeper'], idempotencyKey: `SEED-RCV-${unit.id}`, createdAt: ago(daysAgo) } });
      }
    }
    if (promisedOpen) {
      poSeq++;
      const open = await prisma.purchaseOrder.create({ data: { factoryId: F, supplierId: sup[supplierCode], poNo: `PO-26-${poSeq}`, orderDate: ago(10), status: 'OPEN', oracleId: `PO${poSeq}`, projectId: proj['P-2618'] } });
      await prisma.purchaseOrderLine.create({ data: { purchaseOrderId: open.id, lineNo: 1, itemId: items[promisedOpen.item], quantity: String(promisedOpen.qty), promisedDate: ahead(promisedOpen.days) } });
    }
  }
  const sn = (prefix: string, from: number, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${String(from + i).padStart(6, '0')}`);
  await receive('S-GED', [
    { item: 'ACB-4000', serials: sn('1SDA-E4-', 230411, 4), location: 'WH-A01' },
    { item: 'ACB-2500', serials: sn('1SDA-E2-', 118200, 2), location: 'WH-A01' },
    { item: 'MC-88213', serials: sn('NSX250-', 880101, 10), location: 'WH-A01' },
    { item: 'MC-90122', serials: sn('NSX400-', 901201, 8), location: 'WH-A01' },
    { item: 'MC-77110', serials: sn('NSX160-', 771001, 10), location: 'WH-A01' },
    { item: 'MC-63100', serials: sn('3VA11-', 631001, 8), location: 'WH-A01' },
    { item: 'CT-4000', serials: sn('CT4K-', 400101, 9), location: 'WH-A02' },
    { item: 'CT-0400', serials: sn('CT400-', 40101, 12), location: 'WH-A02' },
    { item: 'PM-5560', serials: sn('PM55-', 556001, 3), location: 'WH-A02' },
    { item: 'PM-2230', serials: sn('PM22-', 223001, 2), location: 'WH-A02' },
    { item: 'RLY-615', serials: sn('REF615-', 615001, 3), location: 'WH-A02' },
    { item: 'SPD-T12', serials: sn('SPD-', 120001, 4), location: 'WH-A02' },
  ], 18, { item: 'PM-2230', qty: 6, days: 6 });
  // A second batch of 250 A breakers still in incoming inspection.
  await receive('S-GED', [{ item: 'MC-88213', serials: sn('NSX250-', 880201, 4), iqc: 'PENDING', status: 'QUARANTINE' }], 1);
  await receive('S-ECP', [
    { item: 'CU-10010', lot: 'L-2291', qty: 120, location: 'WH-B01', cert: 'MILL-ECP-2291' },
    { item: 'CU-10010', lot: 'L-2304', qty: 90, location: 'WH-B01', cert: 'MILL-ECP-2304' },
    { item: 'CU-06010', lot: 'L-2295', qty: 240, location: 'WH-B01', cert: 'MILL-ECP-2295' },
    { item: 'CU-03005', lot: 'L-2298', qty: 80, location: 'WH-B01', cert: 'MILL-ECP-2298' },
  ], 25);
  await receive('S-NEN', [{ item: 'ENC-2280', qty: 16, lot: 'ENC-LOT-0907', location: 'LS-C' }, { item: 'ENC-2260', qty: 12, lot: 'ENC-LOT-0911', location: 'LS-C' }], 20);
  await receive('S-ITR', [{ item: 'TB-UK6', qty: 1500, lot: 'TB6-2611', location: 'WH-C01', iqc: 'NOT_REQUIRED' }, { item: 'TB-UK16', qty: 300, lot: 'TB16-2611', location: 'WH-C01', iqc: 'NOT_REQUIRED' }, { item: 'HW-M12', qty: 800, lot: 'HW-2610', location: 'WH-C01', iqc: 'NOT_REQUIRED' }, { item: 'MRK-01', qty: 40, lot: 'MRK-2609', location: 'WH-C01', iqc: 'NOT_REQUIRED' }], 22);
  await receive('S-CBL', [{ item: 'W-25BK', qty: 2000, lot: 'W25-2608', location: 'WH-C01', iqc: 'NOT_REQUIRED' }, { item: 'W-15GY', qty: 2000, lot: 'W15-2608', location: 'WH-C01', iqc: 'NOT_REQUIRED' }, { item: 'W-06GN', qty: 500, lot: 'W06-2608', location: 'WH-C01', iqc: 'NOT_REQUIRED' }], 22);

  // ════════════════════════════════════════════════════════════ production orders
  async function po(no: string, line: { line: { id: string }; designBomId: string }, famCode: string, qty: number, prio: number, start: Date, end: Date, fatDate?: Date) {
    return prisma.productionOrder.create({ data: { factoryId: F, orderNo: no, salesOrderLineId: line.line.id, familyId: fam[famCode], routingId: routings[famCode], designBomId: line.designBomId, itpId: itp.id, testPlanId: tp.id, quantity: qty, priority: prio, plannedStart: start, plannedEnd: end, fatDate, oracleJobId: `WIP-${no}` } });
  }
  const wo193 = await po('WO-26-0193', L.mdb03, 'LV-MDB', 2, 1, ago(6), ahead(9), ahead(12));
  await po('WO-26-0194', L.smdb07, 'LV-SMDB', 3, 2, ahead(2), ahead(18));
  await po('WO-26-0201', L.mdb01, 'LV-MDB', 1, 2, ahead(5), ahead(30));
  await po('WO-26-0205', L.smdb02, 'LV-SMDB', 2, 3, ahead(1), ahead(20));
  const kit = await prisma.kit.create({ data: { factoryId: F, kitNo: 'KIT-26-0193-A', productionOrderId: wo193.id, forOpNo: 40, status: 'COMPLETE', locationId: loc['KIT'], preparedById: users['storekeeper'], completedAt: ago(1) } });
  for (const l of bomMDB.filter((b) => b[4] === 40)) await prisma.kitLine.create({ data: { kitId: kit.id, itemId: items[l[2]], requiredQty: String(l[3] * 2), pickedQty: String(l[3] * 2) } });

  const ecn = await prisma.ecn.create({ data: { factoryId: F, ecnNo: 'ECN-0031', title: 'SMDB-07: change outgoing R4 from 100 A to 160 A', reason: 'Load schedule revision from consultant', projectId: proj['P-2618'], salesOrderLineId: L.smdb07.line.id, status: 'APPROVED', requestedById: users['design.engineer'], approvedById: users['production.manager'], approvedAt: ago(2), effectiveFrom: ago(1) } });
  void ecn;
  await prisma.technicalQuery.create({ data: { factoryId: F, tqNo: 'TQ-0057', projectId: proj['P-2618'], question: 'MDB-03: confirm cable entry from bottom for section 4 (drawing shows top).', status: 'OPEN', raisedById: users['supervisor'], blocksWork: false } });
  await prisma.technicalQuery.create({ data: { factoryId: F, tqNo: 'TQ-0052', projectId: proj['P-2618'], question: 'CT ratio for SMDB-07 incomer: 400/5 or 500/5?', answer: '400/5 A, class 1, per revised SLD rev B.', status: 'CLOSED', raisedById: users['planner'], answeredById: users['design.engineer'], answeredAt: ago(12) } });

  // ════════════════════════════════════════════════════════════ history (8 weeks)
  const histLines = [
    await orderLine('P-2601', 'SO-26-0350', 1, 'LVP-A1', 'LV-SMDB', 4, 400, 50, ago(45), bomSMDB),
    await orderLine('P-2601', 'SO-26-0350', 2, 'LVP-A2', 'LV-SMDB', 4, 400, 50, ago(38), bomSMDB),
    await orderLine('P-2607', 'SO-26-0362', 1, 'DB-LP1', 'LV-SMDB', 3, 400, 50, ago(30), bomSMDB),
    await orderLine('P-2607', 'SO-26-0362', 2, 'MDB-LP', 'LV-MDB', 1, 4000, 85, ago(26), bomMDB),
    await orderLine('P-2607', 'SO-26-0362', 3, 'DB-LP2', 'LV-SMDB', 3, 400, 50, ago(10), bomSMDB),
  ];

  const builders = ['E-1002', 'E-1003', 'E-1004', 'E-1008', 'E-1009', 'E-1012', 'E-1014', 'E-1016'];
  let serialSeq = 4700;
  let rvSeq = 4300;
  let ncrSeq = 380;
  let shipSeq = 280;
  const usedCopper = { 'CU-10010': 'L-2291', 'CU-06010': 'L-2295', 'CU-03005': 'L-2298' } as Record<string, string>;

  async function historicOrder(no: string, line: { line: { id: string }; designBomId: string }, famCode: string, qty: number, plannedEndDaysAgo: number, completedDaysAgo: number, shipDaysAgo: number, projectCode: string, fpyFailIdx: number[] = []) {
    const order = await prisma.productionOrder.create({ data: { factoryId: F, orderNo: no, salesOrderLineId: line.line.id, familyId: fam[famCode], routingId: routings[famCode], designBomId: line.designBomId, itpId: itp.id, testPlanId: tp.id, quantity: qty, priority: 3, status: 'COMPLETED', plannedStart: ago(plannedEndDaysAgo + 18), plannedEnd: ago(plannedEndDaysAgo, 17), releasedAt: ago(completedDaysAgo + 16), releasedById: users['planner'], completedAt: ago(completedDaysAgo, 15), oracleJobId: `WIP-${no}` } });
    const rOps = await prisma.routingOperation.findMany({ where: { routingId: routings[famCode] }, orderBy: { opNo: 'asc' } });
    const bom = await prisma.designBomLine.findMany({ where: { designBomId: line.designBomId }, include: { item: true } });
    shipSeq++;
    const shipment = await prisma.shipment.create({ data: { factoryId: F, shipmentNo: `SHP-26-0${shipSeq}`, projectId: proj[projectCode], destination: projDefs.find((p) => p[0] === projectCode)![3] + ' site', carrier: 'Eastern Heavy Transport Co.', vehicleNo: `${4000 + shipSeq} DMM`, status: 'DELIVERED', plannedAt: ago(shipDaysAgo), dispatchedAt: ago(shipDaysAgo, 7), dispatchedById: users['logistics'] } });
    for (let i = 0; i < qty; i++) {
      serialSeq++;
      const serialNo = `26-0${serialSeq}`;
      const start = completedDaysAgo + 5 - i * 0.5;
      const panel = await prisma.panelUnit.create({ data: { factoryId: F, productionOrderId: order.id, serialNo, tag: qty > 1 ? `${(await prisma.salesOrderLine.findUnique({ where: { id: line.line.id } }))!.tag}/${i + 1}` : (await prisma.salesOrderLine.findUnique({ where: { id: line.line.id } }))!.tag, status: 'SHIPPED', ratedCurrentA: famCode === 'LV-MDB' ? 4000 : 400, shortCircuitKa: famCode === 'LV-MDB' ? 85 : 50, ratedVoltageV: 400, ipRating: 'IP54', formOfSeparation: 'Form 3b', qrCode: `SWG360:P:${serialNo}`, startedAt: ago(start), testedAt: ago(completedDaysAgo + 2), releasedAt: ago(completedDaysAgo), shippedAt: ago(shipDaysAgo, 7), currentAreaId: areas['DSP'] } });
      let t = new Date(Date.now() - start * day); t.setHours(7, 0, 0, 0);
      for (const r of rOps) {
        const std = r.stdMinutes ?? 60;
        const actual = Math.round(std * (0.85 + rand() * 0.45));
        const startedAt = new Date(t);
        const completedAt = new Date(t.getTime() + actual * 60000);
        const who = emps[pick(builders, r.opNo / 10 + i)];
        const op = await prisma.panelOperation.create({ data: { factoryId: F, panelId: panel.id, routingOperationId: r.id, opNo: r.opNo, name: r.name, nameAr: r.nameAr, stageId: r.stageId, areaId: areas[areaDefs.find((a) => a[3] === r.areaType)![0]], status: 'COMPLETED', stdMinutes: std, actualMinutes: actual, startedAt, completedAt, performedById: users['operator1'], verifiedById: r.isHoldPoint ? users['qc.inspector'] : null, isHoldPoint: r.isHoldPoint } });
        await prisma.operationLabour.create({ data: { factoryId: F, operationId: op.id, employeeId: who, type: 'DIRECT', startAt: startedAt, endAt: completedAt, minutes: actual } });
        if (r.opNo === 30) {
          for (const j of ['J-01', 'J-02', 'J-03', 'J-04', 'J-05', 'J-06']) await prisma.torqueRecord.create({ data: { factoryId: F, panelId: panel.id, operationId: op.id, jointRef: j, targetNm: 70, actualNm: 68 + rand() * 5, result: 'PASS', toolId: tools['TW-0141'], performedById: users['operator2'], createdAt: completedAt } });
        }
        if (r.opNo === 40 || r.opNo === 30) {
          for (const b of bom.filter((x) => x.operationCode === r.opNo && x.mustScan)) {
            const isLot = b.item.tracking === 'LOT';
            const unit = isLot
              ? await prisma.inventoryUnit.findFirst({ where: { factoryId: F, lotNo: usedCopper[b.item.itemNo] } })
              : await prisma.inventoryUnit.create({ data: { factoryId: F, itemId: b.itemId, serialNo: `H-${b.item.itemNo}-${serialSeq}-${b.lineNo}`, quantity: '1', remainingQty: '0', status: 'INSTALLED', iqcStatus: 'PASSED', supplierId: sup['S-GED'] } });
            if (!unit) continue;
            await prisma.installedComponent.create({ data: { factoryId: F, panelId: panel.id, operationId: op.id, designBomLineId: b.id, position: b.position, itemId: b.itemId, inventoryUnitId: unit.id, quantity: isLot ? b.quantity : '1', installedById: users['operator1'], installedAt: completedAt } });
            await prisma.genealogyEdge.create({ data: { factoryId: F, parentType: 'INVENTORY_UNIT', parentId: unit.id, childType: 'PANEL', childId: panel.id, relation: 'INSTALLED_IN', createdAt: completedAt } });
            await prisma.scanEvent.create({ data: { factoryId: F, panelId: panel.id, operationId: op.id, designBomLineId: b.id, scannedCode: unit.serialNo ?? unit.lotNo ?? '', inventoryUnitId: unit.id, expectedItemId: b.itemId, result: 'ACCEPTED', userId: users['operator1'], createdAt: completedAt } });
            if (isLot) await prisma.inventoryUnit.update({ where: { id: unit.id }, data: { remainingQty: { decrement: Number(b.quantity) } } });
          }
        }
        if (r.opNo === 60) {
          await prisma.checkpointResult.create({ data: { factoryId: F, operationId: op.id, checkpointId: cp['CP-CLEAR'], result: 'PASS', valueNum: 12 + rand() * 4, lowerLimit: 8, unit: 'mm', performedById: users['qc.inspector'], verifiedById: users['quality.manager'], verifiedAt: completedAt, createdAt: completedAt } });
          await prisma.checkpointResult.create({ data: { factoryId: F, operationId: op.id, checkpointId: cp['CP-EARTH'], result: 'PASS', valueNum: 0.02 + rand() * 0.05, upperLimit: 0.1, unit: 'Ω', toolId: tools['MO-0003'], performedById: users['qc.inspector'], verifiedById: users['quality.manager'], verifiedAt: completedAt, createdAt: completedAt } });
        }
        if (r.opNo === 80) {
          const fails = fpyFailIdx.includes(i);
          for (let attempt = 1; attempt <= (fails ? 2 : 1); attempt++) {
            rvSeq++;
            const failedNow = fails && attempt === 1;
            const run = await prisma.testRun.create({ data: { factoryId: F, runNo: `RV-${rvSeq}`, panelId: panel.id, testPlanId: tp.id, operationId: op.id, status: failedNow ? 'FAILED' : 'PASSED', attempt, startedAt: new Date(startedAt.getTime() + (attempt - 1) * 86400000), completedAt: new Date(completedAt.getTime() + (attempt - 1) * 86400000), testerId: users['test.engineer'], ambientC: 27 + rand() * 4, humidityPct: 40 + rand() * 15, certificateNo: failedNow ? null : `TC-${serialNo}-${attempt}` } });
            for (const [k, itemId] of tpItemIds.entries()) {
              const ti = tpItems[k];
              let v: number | null = null; let res: 'PASS' | 'FAIL' = 'PASS';
              if (ti[3] === 'Ω') { v = failedNow ? 0.16 + rand() * 0.05 : 0.02 + rand() * 0.05; res = v > 0.1 ? 'FAIL' : 'PASS'; }
              else if (ti[3] === 'mm') v = 11 + rand() * 6;
              else if (ti[3] === 'MΩ') v = 500 + rand() * 1500;
              const tr = await prisma.testResult.create({ data: { testRunId: run.id, testPlanItemId: itemId, valueNum: v, result: res, toolId: ti[6] === 'MICRO_OHMMETER' ? tools['MO-0003'] : ti[6] === 'HV_TESTER' ? tools['HV-0001'] : ti[6] === 'IR_TESTER' ? tools['IR-0002'] : null, recordedById: users['test.engineer'] } });
              if (res === 'FAIL') {
                ncrSeq++;
                const ncr = await prisma.ncr.create({ data: { factoryId: F, ncrNo: `NCR-0${ncrSeq}`, source: 'TEST', severity: 'MAJOR', status: 'CLOSED', title: `Test 11.4 protective circuit continuity failed on ${serialNo}`, description: `Measured ${v?.toFixed(3)} Ω, limit ≤ 0.1 Ω`, panelId: panel.id, testResultId: tr.id, defectCodeId: defects['D-EARTH'], disposition: 'REWORK', dispositionById: users['quality.manager'], dispositionAt: completedAt, raisedById: users['test.engineer'], closedById: users['quality.manager'], closedAt: new Date(completedAt.getTime() + 86400000), createdAt: completedAt } });
                await prisma.reworkOrder.create({ data: { factoryId: F, reworkNo: `RW-0${ncrSeq}`, panelId: panel.id, ncrId: ncr.id, instruction: 'Clean paint from earth bonding point, refit serrated washer, re-torque', status: 'VERIFIED', completedAt: new Date(completedAt.getTime() + 20 * 3600000), verifiedById: users['quality.manager'] } });
              }
            }
          }
        }
        t = new Date(completedAt.getTime() + (20 + rand() * 160) * 60000);
      }
      const dossier = await prisma.dossier.create({ data: { factoryId: F, panelId: panel.id, templateCode: 'STD-LV', status: 'RELEASED', completeness: 100, compiledAt: ago(completedDaysAgo), releasedById: users['quality.manager'], releasedAt: ago(completedDaysAgo) } });
      const { DOSSIER_SECTIONS } = await import('../src/modules/mes/dossier.sections');
      for (const [k, s] of DOSSIER_SECTIONS.entries()) await prisma.dossierSection.create({ data: { dossierId: dossier.id, seq: k + 1, code: s.code, title: s.title, titleAr: s.titleAr, status: s.code === 'FAT' && !projDefs.find((p) => p[0] === projectCode)![4] ? 'NOT_APPLICABLE' : 'COMPLETE', itemCount: 1 + Math.floor(rand() * 20) } });
      const su = await prisma.shippingUnit.create({ data: { shipmentId: shipment.id, unitNo: `${shipment.shipmentNo}-${String(i + 1).padStart(2, '0')}`, description: serialNo, weightKg: 900 + rand() * 1200, scannedAt: ago(shipDaysAgo, 6) } });
      await prisma.shippingUnitContent.create({ data: { shippingUnitId: su.id, panelId: panel.id } });
      await prisma.genealogyEdge.create({ data: { factoryId: F, parentType: 'PANEL', parentId: panel.id, childType: 'SHIPMENT', childId: shipment.id, relation: 'SHIPPED_IN' } });
      await prisma.passport.create({ data: { factoryId: F, panelId: panel.id, publicToken: `hist${serialSeq}${Math.floor(rand() * 1e8).toString(16)}`, isPublic: true, publishedAt: ago(completedDaysAgo), data: { serialNo, tag: panel.tag, project: projectCode, manufacturer: 'Dammam Switchgear Assembly Plant', standard: 'IEC 61439-2', ratedCurrentA: panel.ratedCurrentA, shortCircuitKa: panel.shortCircuitKa, testCertificate: `TC-${serialNo}-1` } } });
    }
    return order;
  }
  await historicOrder('WO-26-0171', histLines[0], 'LV-SMDB', 4, 52, 53, 50, 'P-2601', [2]);
  await historicOrder('WO-26-0174', histLines[1], 'LV-SMDB', 4, 44, 42, 40, 'P-2601', []);
  await historicOrder('WO-26-0180', histLines[2], 'LV-SMDB', 3, 33, 35, 32, 'P-2607', [0]);
  await historicOrder('WO-26-0183', histLines[3], 'LV-MDB', 1, 27, 26, 24, 'P-2607', []);
  await historicOrder('WO-26-0186', histLines[4], 'LV-SMDB', 3, 11, 12, 9, 'P-2607', []);
  const wo188 = await historicOrder('WO-26-0188', L.mcc01, 'LV-MCC', 2, 21, 22, 19, 'P-2630', [1]);
  const fat17 = await prisma.fatEvent.create({ data: { factoryId: F, fatNo: 'FAT-0017', projectId: proj['P-2630'], productionOrderId: wo188.id, scheduledAt: ago(21, 10), status: 'PASSED_WITH_PUNCH', customerWitness: 'Eng. Bandar Al-Mutlaq (client QA/QC)', witnessSignedAt: ago(21, 15), leadId: users['test.engineer'], minutes: 'Functional checks witnessed. One B-category punch (label font) closed before dispatch.' } });
  for (const p of await prisma.panelUnit.findMany({ where: { productionOrderId: wo188.id } })) await prisma.fatPanel.create({ data: { fatId: fat17.id, panelId: p.id, result: 'PASS' } });
  await prisma.punchItem.create({ data: { fatId: fat17.id, itemNo: 1, description: 'Feeder label font smaller than specification', category: 'B', status: 'CLOSED', closedAt: ago(20), closedById: users['qc.inspector'] } });
  await prisma.fatEvent.create({ data: { factoryId: F, fatNo: 'FAT-0021', projectId: proj['P-2618'], productionOrderId: wo193.id, scheduledAt: ahead(12, 10), status: 'SCHEDULED', customerWitness: 'Eng. Nasser Al-Qahtani (consultant QA/QC)', leadId: users['test.engineer'] } });
  await prisma.shipment.create({ data: { factoryId: F, shipmentNo: 'SHP-26-0311', projectId: proj['P-2618'], destination: 'Dammam 2nd Industrial City substation', carrier: 'Eastern Heavy Transport Co.', plannedAt: ahead(15), status: 'PLANNED' } });

  // NCR history for the Pareto (closed) and a supplier NCR still open.
  const paretoDefs: Array<[string, number]> = [['D-MARKER', 6], ['D-TORQUE', 4], ['D-WIRING', 3], ['D-PAINT', 2], ['D-DOC', 2], ['D-SUPP', 1]];
  for (const [code, n] of paretoDefs) for (let i = 0; i < n; i++) {
    ncrSeq++;
    await prisma.ncr.create({ data: { factoryId: F, ncrNo: `NCR-0${ncrSeq}`, source: code === 'D-SUPP' ? 'IQC' : 'IN_PROCESS', severity: code === 'D-TORQUE' ? 'MAJOR' : 'MINOR', status: 'CLOSED', title: defectDefs.find((d) => d[0] === code)![1], defectCodeId: defects[code], disposition: 'REWORK', raisedById: users['qc.inspector'], dispositionById: users['quality.manager'], closedById: users['quality.manager'], closedAt: ago(5 + i * 6), createdAt: ago(6 + i * 7 + n) } });
  }

  // ════════════════════════════════════════════════════════════ safety, AI, governance
  await prisma.restrictedZone.create({ data: { factoryId: F, areaId: areas['HVT'], code: 'RZ-HVT', name: 'HV test cage', requiresPermit: true, allowedSkillId: skills['HV_TEST_AUTH'], polygon: [[0, 0], [16, 0], [16, 15], [0, 15]] } });
  await prisma.restrictedZone.create({ data: { factoryId: F, areaId: areas['BAY-C'], code: 'RZ-CRANE-C', name: 'Bay C crane path during lifts', requiresPermit: true, allowedSkillId: skills['CRANE_OP'] } });
  const retCctv = await prisma.retentionPolicy.create({ data: { factoryId: F, code: 'RET-CCTV', recordClass: 'Safety camera footage', retentionDays: 30, legalReference: 'To confirm with client against the camera law (M/34) and MOI requirements', action: 'DELETE' } });
  await prisma.retentionPolicy.create({ data: { factoryId: F, code: 'RET-QREC', recordClass: 'Quality and test records, data books', retentionDays: 3650, legalReference: 'Contract and product liability', action: 'ARCHIVE' } });
  await prisma.retentionPolicy.create({ data: { factoryId: F, code: 'RET-AUDIT', recordClass: 'Audit trail and e-signatures', retentionDays: 3650, action: 'ARCHIVE' } });
  await prisma.retentionPolicy.create({ data: { factoryId: F, code: 'RET-HR', recordClass: 'Attendance and labour time', retentionDays: 1825, legalReference: 'Labour law; PDPL minimisation', action: 'ANONYMISE' } });
  await prisma.processingActivity.create({ data: { factoryId: F, name: 'AI safety video analytics', purpose: 'Detect entry into the HV test cage without a permit and missing PPE', legalBasis: 'LEGITIMATE_INTEREST', dataCategories: 'Video of persons (blurred snapshots), zone events', dataSubjects: 'Employees, contractors, visitors', recipients: 'HSE officer, shift supervisor', retentionPolicyId: retCctv.id, ownerId: users['hse.officer'], dpiaDone: false } });
  await prisma.processingActivity.create({ data: { factoryId: F, name: 'Labour time and skills', purpose: 'Labour costing, qualification checks at operation start', legalBasis: 'CONTRACT', dataCategories: 'Name, badge, skills, time on operations', dataSubjects: 'Employees', retentionPolicyId: (await prisma.retentionPolicy.findFirst({ where: { code: 'RET-HR' } }))!.id, ownerId: users['production.manager'], dpiaDone: true, reviewedAt: ago(30) } });
  const cams: Array<[string, string, string, string | null, 'SAFETY' | 'QUALITY_VISION', boolean]> = [
    ['CAM-HVT-01', 'HV cage entrance', 'HVT', 'TST-01', 'SAFETY', true], ['CAM-HVT-02', 'HV cage overview', 'HVT', null, 'SAFETY', true],
    ['CAM-WIR-01', 'Wiring 1 overhead', 'BAY-B', 'WIR-01', 'QUALITY_VISION', true], ['CAM-WIR-02', 'Wiring 2 overhead', 'BAY-B', 'WIR-02', 'QUALITY_VISION', true],
    ['CAM-QC-01', 'QC bench', 'BAY-D', 'QC-01', 'QUALITY_VISION', true], ['CAM-BAYC-01', 'Bay C crane path', 'BAY-C', null, 'SAFETY', false],
  ];
  const camIds: Record<string, string> = {};
  for (const [code, name, area, st, purpose, ok] of cams) camIds[code] = (await prisma.camera.create({ data: { factoryId: F, code, name, areaId: areas[area], stationId: st ? stations[st] : null, purpose, retentionPolicyId: purpose === 'SAFETY' ? retCctv.id : null, complianceGateOk: ok, streamUrl: `rtsp://edge.local/${code.toLowerCase()}` } })).id;
  await prisma.cameraZone.create({ data: { cameraId: camIds['CAM-HVT-01'], name: 'Cage gate', polygon: [[0.2, 0.3], [0.8, 0.3], [0.8, 1], [0.2, 1]], restrictedZoneId: (await prisma.restrictedZone.findFirst({ where: { code: 'RZ-HVT' } }))!.id } });
  for (const [code, version, task, p, r] of [['VM-WIREMARK', '1.3', 'WIRE_MARKER', 0.962, 0.931], ['VM-DEVICE', '1.1', 'DEVICE_PRESENCE', 0.981, 0.955], ['VM-PPE', '2.0', 'PPE', 0.944, 0.918], ['VM-ZONE', '1.1', 'ZONE', 0.991, 0.987]] as Array<[string, string, string, number, number]>) {
    await prisma.visionModel.create({ data: { factoryId: F, code, version, task, precision: p, recall: r, trainedOn: 'Plant images, Bay B and HV cage, 2026', isActive: true, approvedById: users['quality.manager'] } });
  }
  const oldPermit = await prisma.permit.create({ data: { factoryId: F, permitNo: 'PTW-0001', type: 'HV_TEST', areaId: areas['HVT'], stationId: stations['TST-01'], description: 'Routine HV tests WO-26-0188', hazards: 'Electric shock 2.2 kV', controls: 'Interlocked gate, barriers, earthing stick, authorised persons only', status: 'CLOSED', requestedById: users['test.engineer'], issuedById: users['hse.officer'], validFrom: ago(24, 7), validTo: ago(24, 17), closedById: users['test.engineer'], closedAt: ago(24, 16) } });
  await prisma.permitApproval.create({ data: { permitId: oldPermit.id, step: 1, role: 'TEST_ENGINEER', approverId: users['test.engineer'], decision: 'APPROVED', decidedAt: ago(24, 7) } });
  await prisma.permitApproval.create({ data: { permitId: oldPermit.id, step: 2, role: 'HSE_OFFICER', approverId: users['hse.officer'], decision: 'APPROVED', decidedAt: ago(24, 7) } });
  for (let d = 0; d < 10; d++) {
    const tb = await prisma.toolboxTalk.create({ data: { factoryId: F, areaId: pick([areas['BAY-B'], areas['BAY-C'], areas['HVT']], d), topic: pick(['Working near energised test circuits', 'Crane signals and exclusion zone', 'Hand injuries — busbar edges', 'Housekeeping and trip hazards', 'PPE for HV testing'], d), heldAt: ago(d * 2, 6, 10), leaderId: users['hse.officer'] } });
    for (const no of Object.keys(emps).slice(d % 3, (d % 3) + 6)) await prisma.toolboxAttendance.create({ data: { talkId: tb.id, employeeId: emps[no] } });
  }
  const obs: Array<[string, 'UNSAFE_ACT' | 'UNSAFE_CONDITION' | 'NEAR_MISS' | 'GOOD_PRACTICE', string, string, 'OPEN' | 'DONE']> = [
    ['OBS-0101', 'UNSAFE_CONDITION', 'BAY-C', 'Busbar offcuts on the walkway next to BUS-02', 'DONE'], ['OBS-0102', 'NEAR_MISS', 'BAY-C', 'Load swung near a person during section lift; tag line not used', 'DONE'],
    ['OBS-0103', 'GOOD_PRACTICE', 'HVT', 'Test team verified dead with earthing stick before entering cage', 'DONE'], ['OBS-0104', 'UNSAFE_ACT', 'BAY-B', 'Gloves not worn while deburring copper', 'OPEN'],
  ];
  for (const [no, type, area, desc, st] of obs) await prisma.safetyObservation.create({ data: { factoryId: F, obsNo: no, type, areaId: areas[area], description: desc, reportedById: users['supervisor'], status: st } });
  await prisma.incident.create({ data: { factoryId: F, incidentNo: 'INC-0007', occurredAt: ago(16, 11), areaId: areas['CU'], severity: 'FIRST_AID', title: 'Minor cut on hand from busbar edge', description: 'Deburring step skipped on one bar.', injuredEmployeeId: emps['E-1013'], rootCause: 'Deburring not in the busbar work instruction for short bars', status: 'CLOSED', reportedById: users['supervisor'], investigatorId: users['hse.officer'], closedAt: ago(10) } });
  let saSeq = 0;
  for (const [d, type, cam, st] of [[9, 'PPE_MISSING', 'CAM-HVT-02', 'CLOSED'], [6, 'ZONE_INTRUSION', 'CAM-HVT-01', 'CLOSED'], [3, 'PPE_MISSING', 'CAM-HVT-02', 'FALSE_POSITIVE']] as Array<[number, 'PPE_MISSING' | 'ZONE_INTRUSION', string, 'CLOSED' | 'FALSE_POSITIVE']>) {
    saSeq++;
    await prisma.safetyAlert.create({ data: { factoryId: F, alertNo: `SA-${String(saSeq).padStart(4, '0')}`, type, cameraId: camIds[cam], areaId: areas['HVT'], confidence: 0.82 + rand() * 0.15, severity: type === 'ZONE_INTRUSION' ? 'CRITICAL' : 'HIGH', status: st, acknowledgedById: users['hse.officer'], acknowledgedAt: ago(d, 10, 5), closedAt: ago(d, 10, 30), createdAt: ago(d, 10), note: type === 'ZONE_INTRUSION' ? 'Contractor entered to fetch a ladder; test not energised; briefed' : null } });
  }

  await prisma.integrationEndpoint.create({ data: { factoryId: F, system: 'ORACLE_FUSION', name: 'Oracle Fusion SCM', baseUrl: 'https://client-tenant.fa.ocs.oraclecloud.example', config: { mode: 'simulate', note: 'Switch to live once the client Oracle team grants an integration user (decision G-02)' } } });
  await prisma.integrationEndpoint.create({ data: { factoryId: F, system: 'CAD', name: 'EPLAN P8 export folder', config: { mode: 'folder', path: '\\\\eng-fs\\eplan\\exports', profile: 'EPLAN P8 parts list + wire list (XML)' } } });

  await prisma.notificationRule.create({ data: { factoryId: F, name: 'Critical safety alert — escalate to plant manager after 5 min', module: 'swg', event: 'safety.alert', channels: ['in_app', 'email'], recipients: { roles: ['HSE_OFFICER', 'PRODUCTION_SUPERVISOR'] }, escalateAfterMin: 5, escalateTo: { roles: ['PLANT_MANAGER'] }, isActive: false } });

  console.log('• MV switchgear plant (client process)');
  await seedMvPlant({ prisma, F, enterpriseId: ent.id, pw, pin, users, areas, stations, items, cls, uoms, mfr, sup, cust, proj, stage, fam, cp, skills, teams, emps, tools, defects, loc, ago, ahead, rand, pick });

  console.log('• done');
  const counts = await prisma.$queryRaw<Array<{ n: bigint }>>`SELECT SUM(n_live_tup)::bigint AS n FROM pg_stat_user_tables`;
  console.log(`  rows ≈ ${counts[0]?.n ?? '?'}; demo password "${DEMO_PASSWORD}", signature PIN ${DEMO_PIN}`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
