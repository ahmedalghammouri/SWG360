/** Sections of the manufacturing data book, in the order the customer reads it. */
export const DOSSIER_SECTIONS: Array<{ code: string; title: string; titleAr: string }> = [
  { code: 'IDENTITY', title: 'Panel identity and ratings', titleAr: 'هوية اللوحة وقيمها المقننة' },
  { code: 'DRAWINGS', title: 'Approved drawings (AFC)', titleAr: 'المخططات المعتمدة للتنفيذ' },
  { code: 'ASBUILT', title: 'As-built bill of materials', titleAr: 'قائمة المواد كما نُفذت' },
  { code: 'CERTS', title: 'Material and device certificates', titleAr: 'شهادات المواد والأجهزة' },
  { code: 'INSPECTION', title: 'Inspection records (ITP)', titleAr: 'سجلات الفحص حسب خطة الفحص' },
  { code: 'TORQUE', title: 'Torque records', titleAr: 'سجلات عزم الربط' },
  { code: 'WIRING', title: 'Wiring verification', titleAr: 'التحقق من التوصيلات' },
  { code: 'ROUTINE', title: 'Routine test report (IEC 61439-1 cl. 11)', titleAr: 'تقرير الاختبارات الروتينية (IEC 61439-1 البند 11)' },
  { code: 'NCR', title: 'Nonconformances and concessions', titleAr: 'حالات عدم المطابقة والتنازلات' },
  { code: 'FAT', title: 'Factory acceptance test', titleAr: 'اختبار القبول في المصنع' },
  { code: 'CALIBRATION', title: 'Calibration of instruments used', titleAr: 'معايرة الأدوات المستخدمة' },
  { code: 'IQI', title: 'Integrated quality inspection', titleAr: 'الفحص المتكامل للجودة' },
  { code: 'CT', title: 'Current transformers', titleAr: 'محولات التيار' },
  { code: 'NAMEPLATE', title: 'Name plates against the schedule', titleAr: 'لوحات الأسماء مقابل الجدول' },
  { code: 'COPPER', title: 'Busbar fabrication traceability', titleAr: 'تتبع تصنيع القضبان النحاسية' },
  { code: 'DOC', title: 'Declaration of conformity and signatures', titleAr: 'إقرار المطابقة والتوقيعات' },
];
