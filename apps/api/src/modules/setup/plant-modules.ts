/**
 * The parts of SWG360 a plant can switch on or off.
 *
 * A plant without a copper shop, cameras or an Oracle link should not carry
 * their menus. A switched-off module disappears from the menus and its pages
 * say so; its data stays, and switching it on again brings everything back.
 * The switch is a visibility setting. Who may do what is still decided by
 * roles and permissions.
 *
 * The core (orders, execution at the stations, quality, records, users and
 * administration) cannot be switched off: the rest depends on it.
 */
export interface PlantModule {
  key: string;
  group: 'monitor' | 'plan' | 'build' | 'quality' | 'ship' | 'analyze' | 'safety' | 'data';
  name: string;
  nameAr: string;
  description: string;
  descriptionAr: string;
  /** Web routes that belong to the module (prefix match). */
  routes: string[];
}

export const PLANT_MODULES: PlantModule[] = [
  { key: 'shopfloor', group: 'monitor', name: 'Shop floor live board', nameAr: 'لوحة أرض المصنع الحية', description: 'Stations, crews and next steps as they happen.', descriptionAr: 'المحطات والفرق والخطوات التالية لحظة بلحظة.', routes: ['/shop-floor'] },
  { key: 'twin', group: 'monitor', name: 'Digital twin (3D)', nameAr: 'التوأم الرقمي ثلاثي الأبعاد', description: 'The plant in 3D with live units, crews and alerts.', descriptionAr: 'المصنع ثلاثي الأبعاد بالوحدات والفرق والتنبيهات الحية.', routes: ['/twin'] },
  { key: 'wip', group: 'monitor', name: 'WIP board', nameAr: 'لوحة الإنتاج تحت التشغيل', description: 'Every unit by stage of build.', descriptionAr: 'كل وحدة حسب مرحلة التصنيع.', routes: ['/wip'] },
  { key: 'schedule', group: 'plan', name: 'Production schedule', nameAr: 'جدول الإنتاج', description: 'Finite-capacity Gantt of orders and steps.', descriptionAr: 'مخطط جانت بالطاقة المتاحة للأوامر والخطوات.', routes: ['/schedule'] },
  { key: 'preparation', group: 'plan', name: 'Production preparation', nameAr: 'تحضير الإنتاج', description: 'PRIF, production package, material requests and shortages.', descriptionAr: 'نموذج PRIF وحزمة الإنتاج وطلبات المواد والنواقص.', routes: ['/preparation'] },
  { key: 'labour', group: 'plan', name: 'Labour tracking', nameAr: 'متابعة العمالة', description: 'Attendance, booked hours and waiting time per person.', descriptionAr: 'الحضور والساعات المسجلة ووقت الانتظار لكل فرد.', routes: ['/labour'] },
  { key: 'copper', group: 'build', name: 'Copper and busbar shop', nameAr: 'ورشة النحاس والقضبان', description: 'Copper work orders, machines, outsourcing and scrap.', descriptionAr: 'أوامر النحاس والماكينات والتعهيد والخردة.', routes: ['/copper'] },
  { key: 'approvals', group: 'build', name: 'Approvals and handover', nameAr: 'الاعتمادات والتسليم', description: 'Stage approvals between departments.', descriptionAr: 'اعتماد المراحل بين الأقسام.', routes: ['/approvals'] },
  { key: 'materials', group: 'build', name: 'Materials and incoming inspection', nameAr: 'المواد وفحص الوارد', description: 'Stock, receipts, kits and incoming quality control.', descriptionAr: 'المخزون والاستلام والأطقم وفحص الوارد.', routes: ['/materials'] },
  { key: 'equipment', group: 'build', name: 'Equipment and calibration', nameAr: 'المعدات والمعايرة', description: 'Machines, downtime, maintenance and calibrated tools.', descriptionAr: 'الماكينات والتوقفات والصيانة والأدوات المعايرة.', routes: ['/equipment'] },
  { key: 'iqi', group: 'quality', name: 'Integrated quality inspection', nameAr: 'الفحص المتكامل للجودة', description: 'The inspection before FAT, with its checklist.', descriptionAr: 'الفحص قبل اختبار القبول بقائمته.', routes: ['/iqi'] },
  { key: 'test', group: 'quality', name: 'Test bay', nameAr: 'منطقة الاختبار', description: 'Routine tests against the test plan.', descriptionAr: 'الاختبارات الروتينية حسب خطة الاختبار.', routes: ['/test'] },
  { key: 'fat', group: 'quality', name: 'Factory acceptance', nameAr: 'اختبار القبول في المصنع', description: 'FAT events, witnesses and punch lists.', descriptionAr: 'جلسات القبول والحضور وقوائم الملاحظات.', routes: ['/fat'] },
  { key: 'trace', group: 'quality', name: 'Traceability', nameAr: 'التتبع', description: 'Genealogy and backward or forward trace.', descriptionAr: 'شجرة المكونات والتتبع للخلف وللأمام.', routes: ['/genealogy', '/trace'] },
  { key: 'databook', group: 'quality', name: 'Data books', nameAr: 'ملفات البيانات', description: 'The manufacturing data book and digital passport.', descriptionAr: 'ملف بيانات التصنيع وجواز المنتج الرقمي.', routes: ['/databook'] },
  { key: 'shipping', group: 'ship', name: 'Shipping and dispatch', nameAr: 'الشحن والإرسال', description: 'Shipping preparation, packing and loading scans.', descriptionAr: 'تجهيز الشحن والتغليف ومسح التحميل.', routes: ['/shipping', '/dispatch'] },
  { key: 'analytics', group: 'analyze', name: 'Dashboards, KPIs and reports', nameAr: 'اللوحات والمؤشرات والتقارير', description: 'Department dashboards, the KPI catalogue, reports and insights.', descriptionAr: 'لوحات الأقسام وكتالوج المؤشرات والتقارير والتحليلات.', routes: ['/dashboards', '/kpis', '/reports', '/insights'] },
  { key: 'assistant', group: 'analyze', name: 'AI chat assistant', nameAr: 'مساعد المحادثة الذكي', description: 'Questions about the plant in plain words, answered by an AI model from the figures of this system. The question and the figures read for it go to the provider of the model. Switched off, nothing is sent.', descriptionAr: 'أسئلة عن المصنع بالكلمات العادية يجيب عنها نموذج ذكاء اصطناعي من أرقام هذا النظام. السؤال والأرقام التي تُقرأ له تُرسل إلى مزوّد النموذج. وعند إيقافه لا يُرسل شيء.', routes: ['/assistant'] },
  { key: 'safety', group: 'safety', name: 'Permits, LOTO and safety alerts', nameAr: 'تصاريح العمل والعزل وتنبيهات السلامة', description: 'Permits to work, isolation and safety alerts.', descriptionAr: 'تصاريح العمل والعزل وتنبيهات السلامة.', routes: ['/safety'] },
  { key: 'vision', group: 'safety', name: 'AI vision', nameAr: 'الرؤية بالذكاء الاصطناعي', description: 'Camera inspection and safety analytics.', descriptionAr: 'الفحص بالكاميرات وتحليلات السلامة.', routes: ['/vision'] },
  { key: 'integration', group: 'data', name: 'Oracle integration', nameAr: 'التكامل مع أوراكل', description: 'The message outbox to and from the ERP.', descriptionAr: 'صندوق الرسائل من وإلى نظام تخطيط الموارد.', routes: ['/integration'] },
  { key: 'datamodel', group: 'data', name: 'Data model browser', nameAr: 'مستعرض نموذج البيانات', description: 'The tables and relations behind the system.', descriptionAr: 'الجداول والعلاقات خلف النظام.', routes: ['/data-model'] },
];

export const MODULE_KEYS = new Set(PLANT_MODULES.map((m) => m.key));

/** A module is on unless the plant switched it off. */
export function moduleStates(settings: unknown): Record<string, boolean> {
  const saved = ((settings ?? {}) as { modules?: Record<string, unknown> }).modules ?? {};
  const out: Record<string, boolean> = {};
  for (const m of PLANT_MODULES) out[m.key] = saved[m.key] !== false;
  return out;
}
