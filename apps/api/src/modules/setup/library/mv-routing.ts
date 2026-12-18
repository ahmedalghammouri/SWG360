/**
 * The MV switchgear unit routing, built from the client's task list (PCA, LVC,
 * AFL, EA, WC, DA, PX, ST, IQI, FAT-1/FAT-2, SH). One definition serves the
 * demo plant (prisma/seeds/mv-plant.ts) and the process library a new plant
 * can load in the first-run setup (starter.ts).
 */
import type { AreaType, Department, StationType } from '@prisma/client';

/** MV routing from the client's task list: [opNo, step, name, nameAr, stage, dept, area, station, skill, std min, preds, flags]. */
export type MvOp = [number, string, string, string, string, Department, AreaType, StationType | null, string | null, number, number[], { approval?: boolean; hold?: boolean; critical?: boolean; self?: boolean; notify?: string; cps?: string[] }?];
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
