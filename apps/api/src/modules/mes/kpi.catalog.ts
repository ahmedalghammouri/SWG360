import type { Department, KpiDirection, KpiFrequency } from '@prisma/client';

export interface KpiDef {
  code: string;
  name: string;
  nameAr: string;
  department: Department;
  definition: string;
  formula: string;
  unit: string;
  dataSource: string;
  frequency: KpiFrequency;
  target: number | null;
  targetText: string;
  direction: KpiDirection;
  owner: string;
  processStep: string;
  dashboard: string;
  calcKey: string;
}

const k = (
  code: string, department: Department, name: string, nameAr: string, definition: string, formula: string, unit: string,
  frequency: KpiFrequency, targetText: string, target: number | null, direction: KpiDirection, owner: string, processStep: string, dashboard: string, calcKey: string, dataSource = 'MES',
): KpiDef => ({ code, department, name, nameAr, definition, formula, unit, frequency, targetText, target, direction, owner, processStep, dashboard, calcKey, dataSource });

/**
 * The client's KPI catalogue ("KPIs and data sources", one sheet per
 * department), with the target, owner, process step and dashboard as given.
 * calcKey names the calculator in AnalyticsService.
 */
export const KPI_CATALOG: KpiDef[] = [
  // Mechanical assembly
  k('MECH-PROD', 'MECHANICAL', 'Assembly Productivity', 'إنتاجية التجميع', 'Output vs standard', 'Earned standard hours ÷ direct labour hours × 100', '%', 'DAILY', '>100%', 100, 'HIGHER_BETTER', 'Production', 'Mechanical Manufacturing / Power Cell / LV Compartment', 'Shop Floor / Supervisor', 'productivity'),
  k('MECH-CT', 'MECHANICAL', 'Cycle Time', 'زمن الدورة', 'Time per panel', 'Σ (last completion − first start) ÷ panels', 'h', 'DAILY', '↓', null, 'LOWER_BETTER', 'Production', 'Mechanical Manufacturing', 'Shop Floor / Supervisor', 'cycle_time'),
  k('MECH-WOC', 'MECHANICAL', 'Work Order Completion', 'إنجاز أوامر العمل', 'Completed vs planned', 'Orders completed ÷ orders planned to finish × 100', '%', 'DAILY', '>95%', 95, 'HIGHER_BETTER', 'Production', 'Production Execution', 'Executive / Shop Floor', 'wo_completion', 'ERP / MES'),
  k('MECH-FPY', 'MECHANICAL', 'First Pass Yield', 'نسبة النجاح من أول مرة', 'Pass without rework', 'Units passing the first integrated inspection ÷ units inspected × 100', '%', 'DAILY', '>95%', 95, 'HIGHER_BETTER', 'QA', 'Integrated Quality Inspection', 'Quality', 'fpy_iqi', 'MES / QC'),
  k('MECH-RWK', 'MECHANICAL', 'Rework Rate', 'نسبة إعادة العمل', 'Rework panels', 'Units with rework ÷ units inspected × 100', '%', 'DAILY', '<3%', 3, 'LOWER_BETTER', 'QA', 'Integrated Quality Inspection / Corrective Actions', 'Quality / Supervisor', 'rework_rate', 'QC / MES'),
  k('MECH-SCR', 'MECHANICAL', 'Scrap Rate', 'نسبة الهالك', 'Material waste', 'Approved scrap quantity ÷ quantity issued × 100', '%', 'WEEKLY', '<2%', 2, 'LOWER_BETTER', 'QA', 'Mechanical Manufacturing', 'Quality / Production', 'scrap_rate', 'MES / QC'),
  k('MECH-LU', 'MECHANICAL', 'Labor Utilization', 'استغلال العمالة', 'Productive time', 'Direct labour minutes ÷ available shift minutes × 100', '%', 'DAILY', '>85%', 85, 'HIGHER_BETTER', 'Production', 'Shop-Floor Execution', 'Supervisor', 'labour_util'),
  k('MECH-OEE', 'MECHANICAL', 'OEE', 'الفعالية الكلية للمعدات', 'Overall effectiveness of the mechanical work centres', 'Availability × Performance × Quality × 100', '%', 'WEEKLY', '>70%', 70, 'HIGHER_BETTER', 'Mechanical Department', 'Mechanical / Power Cell / LV Compartment / Front Line', 'Mechanical / Production Performance', 'oee'),
  // Electrical assembly
  k('ELEC-PROD', 'ELECTRICAL', 'Wiring Productivity', 'إنتاجية التوصيلات', 'Output vs standard', 'Earned standard hours ÷ direct labour hours × 100', '%', 'DAILY', '>100%', 100, 'HIGHER_BETTER', 'Production', 'Electrical Assembly & Wiring', 'Shop Floor / Supervisor', 'productivity'),
  k('ELEC-WER', 'ELECTRICAL', 'Wiring Error Rate', 'نسبة أخطاء التوصيل', 'Errors found', 'Wiring errors ÷ units checked × 100', '%', 'DAILY', '<2%', 2, 'LOWER_BETTER', 'QA', 'Electrical Assembly & Wiring / Integrated Quality Inspection', 'Quality', 'wiring_error', 'QC'),
  k('ELEC-FPY', 'ELECTRICAL', 'First Pass Yield', 'نسبة النجاح من أول مرة', 'Pass without rework', 'Units passing the first integrated inspection ÷ units inspected × 100', '%', 'DAILY', '>95%', 95, 'HIGHER_BETTER', 'QA', 'Integrated Quality Inspection', 'Quality', 'fpy_iqi', 'MES / QC'),
  k('ELEC-RWK', 'ELECTRICAL', 'Rework Rate', 'نسبة إعادة العمل', 'Rework panels', 'Units with electrical rework ÷ units inspected × 100', '%', 'DAILY', '<3%', 3, 'LOWER_BETTER', 'QA', 'Integrated Quality Inspection / Corrective Actions', 'Quality / Supervisor', 'rework_rate', 'QC / MES'),
  k('ELEC-ECI', 'ELECTRICAL', 'Engineering Change Impact', 'أثر التغييرات الهندسية', 'Affected orders', 'Orders affected by an engineering change ÷ released orders × 100', '%', 'WEEKLY', '↓', null, 'LOWER_BETTER', 'Engineering', 'Production Preparation / Engineering Data Control', 'Management / Engineering', 'eng_change', 'ERP'),
  k('ELEC-WIP', 'ELECTRICAL', 'WIP', 'الأعمال تحت التنفيذ', 'Work in progress', 'Units released and not yet complete', '#', 'DAILY', 'Optimized', null, 'TARGET', 'Production', 'Shop-Floor Execution', 'Shop Floor / Executive', 'wip'),
  k('ELEC-STA', 'ELECTRICAL', 'Standard Time Adherence', 'الالتزام بالزمن القياسي', 'Std vs actual', 'Σ standard minutes ÷ Σ actual minutes × 100', '%', 'DAILY', '>95%', 95, 'HIGHER_BETTER', 'Production', 'Electrical Assembly & Wiring', 'Supervisor', 'std_adherence'),
  k('ELEC-OEE', 'ELECTRICAL', 'OEE', 'الفعالية الكلية للمعدات', 'Overall effectiveness of the electrical work centres', 'Availability × Performance × Quality × 100', '%', 'DAILY', '>70%', 70, 'HIGHER_BETTER', 'Electrical Department', 'Electrical Assembly / Door Assembly / Electrical Integration', 'Electrical / Production Performance', 'oee'),
  // Copper / CNC
  k('CU-PT', 'COPPER', 'Production time', 'زمن الإنتاج', 'Total time spent producing', 'Σ (end − start) of copper operations', 'h', 'DAILY', '>90%', null, 'HIGHER_BETTER', 'Production Supervisor', 'Copper / Busbar Manufacturing', 'Copper Shop', 'cu_prod_time', 'Machine log / ERP'),
  k('CU-PTU', 'COPPER', 'Production time utilization', 'استغلال زمن الإنتاج', 'Share of available time spent producing', 'Production time ÷ available time × 100', '%', 'DAILY', '>85%', 85, 'HIGHER_BETTER', 'Production Supervisor', 'Copper / Busbar Manufacturing', 'Copper Shop', 'cu_prod_util', 'Machine log / ERP'),
  k('CU-UDT', 'COPPER', 'Unplanned down time', 'التوقف غير المخطط', 'Time lost to unexpected stoppages', 'Unplanned downtime ÷ available time × 100', '%', 'DAILY', '<5%', 5, 'LOWER_BETTER', 'Maintenance Team', 'Copper / Busbar Manufacturing', 'Copper Shop', 'cu_unplanned', 'Maintenance log'),
  k('CU-BRK', 'COPPER', 'Breakdown frequency', 'تكرار الأعطال', 'Unexpected machine failures in the period', 'Number of breakdowns in the period', '#/month', 'MONTHLY', '<3', 3, 'LOWER_BETTER', 'Maintenance Team', 'Copper / Busbar Manufacturing', 'Copper Shop', 'cu_breakdowns', 'Maintenance log'),
  k('CU-ICT', 'COPPER', 'Ideal cycle time', 'زمن الدورة المثالي', 'Standard time per unit vs actual', 'Σ actual minutes ÷ pieces, against Σ standard minutes ÷ pieces', 'min/pc', 'PER_BATCH', 'Match or below STD', null, 'LOWER_BETTER', 'Production planning / Engineering', 'Copper / Busbar Manufacturing', 'Copper Shop / Planning', 'cu_cycle', 'Engineering / Time study'),
  k('CU-FPY', 'COPPER', 'FPY First Pass Yield', 'نسبة النجاح من أول مرة', 'Busbars meeting quality without rework', 'Work orders passing the first copper inspection ÷ inspected × 100', '%', 'DAILY', '>90%', 90, 'HIGHER_BETTER', 'Quality Assurance', 'Copper Inspection', 'Quality / Copper', 'cu_fpy', 'QA inspector'),
  k('CU-SCR', 'COPPER', 'Scrap rate', 'نسبة الهالك', 'Material rejected or wasted', 'Approved scrap kg ÷ copper issued kg × 100', '%', 'DAILY', '<3%', 3, 'LOWER_BETTER', 'Quality Assurance', 'Copper / Busbar Manufacturing', 'Quality / Copper', 'cu_scrap', 'QC inspection / Production log'),
  k('CU-RWK', 'COPPER', 'Rework rate', 'نسبة إعادة العمل', 'Busbars needing rework', 'Reworked pieces ÷ pieces produced × 100', '%', 'DAILY', '<3%', 3, 'LOWER_BETTER', 'Quality Assurance', 'Copper Inspection', 'Quality / Copper', 'cu_rework', 'QC inspection / Production log'),
  k('CU-MU', 'COPPER', 'Machine utilization', 'استغلال الماكينات', 'Machine time used for production', 'Machine run time ÷ available time × 100', '%', 'DAILY', '>85%', 85, 'HIGHER_BETTER', 'Production Supervisor', 'Copper / Busbar Manufacturing', 'Copper Shop', 'cu_machine_util', 'Machine log / ERP'),
  k('CU-OEE', 'COPPER', 'OEE', 'الفعالية الكلية للمعدات', 'Overall effectiveness of the CNC machines', 'Availability × Performance × Quality × 100', '%', 'DAILY', 'To be confirmed', null, 'HIGHER_BETTER', 'Copper Department / Production', 'CNC operations', 'Copper Shop', 'cu_oee'),
  // Quality and testing
  k('QA-FPYF', 'QUALITY', 'FPY (FAT)', 'نسبة النجاح في اختبار القبول من أول مرة', 'Pass FAT first time', 'Units passing FAT-1 without corrective action ÷ units tested × 100', '%', 'DAILY', '>96%', 96, 'HIGHER_BETTER', 'QA', 'FAT-1', 'Quality / FAT', 'fat_fpy', 'QC / MES'),
  k('QA-DD', 'QUALITY', 'Defect Density', 'كثافة العيوب', 'Defects per panel', 'Failed inspection items + FAT findings ÷ units inspected', '#/unit', 'DAILY', '↓', null, 'LOWER_BETTER', 'QA', 'Integrated Quality Inspection / FAT', 'Quality', 'defect_density', 'QC'),
  k('QA-RWK', 'QUALITY', 'Rework Rate (FAT)', 'نسبة إعادة العمل بعد الاختبار', 'Fail FAT', 'Units needing corrective action after FAT-1 ÷ units tested × 100', '%', 'DAILY', '<4%', 4, 'LOWER_BETTER', 'QA', 'FAT / Corrective Actions', 'Quality / FAT', 'fat_rework', 'QC'),
  k('QA-TCT', 'QUALITY', 'Test Cycle Time', 'زمن دورة الاختبار', 'Time per test', 'Σ (FAT completion − FAT start) ÷ units', 'h', 'DAILY', '↓', null, 'LOWER_BETTER', 'QA', 'Factory Acceptance Testing', 'FAT', 'test_cycle'),
  k('QA-CA', 'QUALITY', 'Customer Acceptance', 'قبول العميل', 'Approved panels', 'Units accepted by the customer ÷ units presented × 100', '%', 'PER_PROJECT', '>98%', 98, 'HIGHER_BETTER', 'QA', 'Factory Acceptance Testing', 'Quality / Management', 'customer_acceptance', 'QA'),
  k('QA-NCR', 'QUALITY', 'NCR Rate', 'نسبة عدم المطابقة', 'Non-conformance', 'NCRs ÷ units inspected or tested × 100', '%', 'WEEKLY', '↓', null, 'LOWER_BETTER', 'QA', 'Integrated Quality Inspection / Corrective Actions', 'Quality', 'ncr_rate', 'QA'),
  // Packing and dispatch
  k('SH-OTR', 'SHIPPING', 'Production Readiness / On-Time Release', 'الجاهزية في الموعد', 'Orders ready for shipping by the planned completion date', 'Orders ready on or before planned completion ÷ orders ready × 100', '%', 'DAILY', '>95%', 95, 'HIGHER_BETTER', 'Production Supervisor', 'Shipping Preparation / Release', 'Executive / Production', 'on_time_release'),
  k('SH-PA', 'SHIPPING', 'Packing Accuracy', 'دقة التغليف', 'Packing correct and complete', 'Units packed correctly ÷ units packed × 100', '%', 'DAILY', '>99%', 99, 'HIGHER_BETTER', 'Warehouse Coordinator', 'Shipping Preparation', 'Production / Quality', 'packing_accuracy'),
  k('SH-PLT', 'SHIPPING', 'Packing Lead Time', 'زمن التغليف', 'Time to complete packing', 'Packing completion − packing start (average)', 'h', 'DAILY', '↓', null, 'LOWER_BETTER', 'Warehouse Coordinator', 'Shipping Preparation', 'Production', 'packing_lead'),
  k('SH-PDR', 'SHIPPING', 'Packing Damage Rate', 'نسبة التلف أثناء التغليف', 'Units damaged during packing', 'Units with verified damage ÷ units packed × 100', '%', 'MONTHLY', '<1%', 1, 'LOWER_BETTER', 'Quality Supervisor', 'Shipping Preparation', 'Quality', 'packing_damage'),
  k('SH-DOC', 'SHIPPING', 'Manufacturing Documentation Completeness', 'اكتمال سجل التصنيع', 'Manufacturing Record complete before release', 'Complete Manufacturing Records ÷ records due × 100', '%', 'DAILY', '100%', 100, 'HIGHER_BETTER', 'Quality Supervisor', 'Manufacturing Record Archive / Shipping Release', 'Quality / Management', 'doc_completeness'),
];
