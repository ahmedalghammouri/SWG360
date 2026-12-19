/**
 * Step guides of the MV switchgear routing: for each step of mv-routing.ts, what
 * the operator does in order, what comes in and goes out, the points that must
 * not be missed, the unit documents to open, the pictures and drawings to work
 * from, and the photos the operator leaves before the step can be completed.
 *
 * Written from the client's integrated task list (PP/OP/PCA/LVC/AFL/EA/WC/DA/
 * ST/PX/IQI/FAT/SH), the mechanical and electrical process flows (inputs per
 * step, "self inspection with photo capture" ME-16, AS-17, EL-17, "digital work
 * instructions" ME-10, EL-14) and the SOR. Pictures come from the client's
 * process flow sheets and plant images; the drawings are work instruction
 * sketches of a typical 800 mm unit (guide-media/, made by tools/guide-media).
 *
 * The demo plant (prisma/seeds), the demo upgrade and the starter library all
 * load these through load-guides.ts.
 */
import type { DocType } from '@prisma/client';

export type MediaKind = 'DRAWING' | 'RESULT' | 'COMPONENT' | 'PHOTO' | 'VIDEO';
/** [file in guide-media, kind, title, titleAr] */
export type GuideMediaDef = [string, MediaKind, string, string];
/** [kind, text, textAr, media file shown beside the line] */
export type GuideLineDef = ['DO' | 'CHECK' | 'CAUTION', string, string, string?];
/** [name, nameAr, from or to, fromAr or toAr, media file, item number] */
export type GuideItemDef = [string, string, string, string, string?, string?];
/** [kind, text, textAr] */
export type GuideKeyDef = ['SAFETY' | 'QUALITY' | 'TIP', string, string];
/** [code, label, labelAr, hint, hintAr, reference media file (how it must look), photos needed] */
export type GuideEvidenceDef = [string, string, string, string, string, string | null, number];

export interface MvGuide {
  step: string;
  covers: string[];
  summary: string;
  summaryAr: string;
  docTypes: DocType[];
  media: GuideMediaDef[];
  lines: GuideLineDef[];
  inputs: GuideItemDef[];
  outputs: GuideItemDef[];
  keys: GuideKeyDef[];
  evidence: GuideEvidenceDef[];
}

const WH = ['Warehouse', 'المستودع'] as const;
const STEEL = ['Steel warehouse', 'مستودع الحديد'] as const;
const NEXT = (en: string, ar: string) => [en, ar] as const;

export const MV_GUIDES: MvGuide[] = [
  // ─────────────────────────────────────────────── Mechanical: power cell
  {
    step: 'PCA-03', covers: ['PCA-01', 'PCA-02', 'PCA-03', 'PCA-04'],
    summary: 'Build the power cell frame and fit its mechanical components in the order of the drawing.',
    summaryAr: 'تجميع هيكل خلية القدرة وتركيب مكوناتها الميكانيكية بترتيب الرسم.',
    docTypes: ['GA', 'WORK_INSTRUCTION'],
    media: [
      ['dwg-power-cell.png', 'DRAWING', 'Power cell: frame and mechanical components', 'خلية القدرة: الهيكل والمكونات الميكانيكية'],
      ['part-power-cell.jpg', 'RESULT', 'The power cell when it is finished', 'شكل خلية القدرة بعد الانتهاء'],
      ['part-steel-sheet.jpg', 'COMPONENT', 'Steel parts from the Steel Center', 'أجزاء الحديد من مركز الحديد'],
      ['photo-bay-b-frames.jpg', 'PHOTO', 'Frame assembly area', 'منطقة تجميع الهياكل'],
    ],
    lines: [
      ['CHECK', 'Check the work order, the unit serial and the GA revision on this screen match the traveler on the unit.', 'تأكد أن أمر العمل ورقم الوحدة ومراجعة الرسم العام على الشاشة مطابقة لبطاقة الوحدة.'],
      ['DO', 'Lay out the frame kit ST-PC-800 and count the parts against the BOM before you start.', 'افرد طقم الهيكل ST-PC-800 وعدّ القطع مقابل قائمة المواد قبل البدء.', 'part-steel-sheet.jpg'],
      ['DO', 'Bolt the frame together on the flat table; check both diagonals are equal within 3 mm.', 'اربط الهيكل على الطاولة المستوية وتأكد أن القطرين متساويان بفرق لا يزيد عن 3 مم.', 'dwg-power-cell.png'],
      ['DO', 'Fit the spouts and metal shutters (balloon 3); the shutters must close by themselves.', 'ركّب المداخل والحواجز المعدنية (رقم 3)؛ يجب أن تُغلق الحواجز تلقائياً.'],
      ['DO', 'Fit the earthing switch (balloon 4) and the support insulators (balloon 5).', 'ركّب مفتاح التأريض (رقم 4) والعوازل الحاملة (رقم 5).'],
      ['CHECK', 'Rack the breaker truck in and out once: it must run free and lock in both positions.', 'أدخل عربة القاطع وأخرجها مرة: يجب أن تتحرك بحرية وتُقفل في الوضعين.'],
      ['DO', 'Take the photo of the finished cell from the front, doors open.', 'التقط صورة الخلية بعد الانتهاء من الأمام والأبواب مفتوحة.', 'part-power-cell.jpg'],
    ],
    inputs: [
      ['Power cell frame kit 800 mm', 'طقم هيكل خلية القدرة 800 مم', ...STEEL, 'part-steel-sheet.jpg', 'ST-PC-800'],
      ['Earthing switch, insulators, hardware', 'مفتاح التأريض والعوازل والمسامير', ...WH, 'part-components.jpg', 'ES-12'],
    ],
    outputs: [['Power cell, ready for scanning', 'خلية قدرة جاهزة للمسح', ...NEXT('Scan and genealogy (PCA-05)', 'المسح والتتبع (PCA-05)'), 'part-power-cell.jpg']],
    keys: [
      ['QUALITY', 'Only the AFC drawing revision may be used. If the revision on paper differs, stop and call the supervisor.', 'يُستخدم فقط الرسم المعتمد للتنفيذ. إن اختلفت المراجعة الورقية توقف واطلب المشرف.'],
      ['SAFETY', 'Two people to lift frame sides over 25 kg; gloves for sheet edges.', 'شخصان لرفع جوانب الهيكل فوق 25 كجم، وقفازات لحواف الصاج.'],
      ['QUALITY', 'No part may be left out or replaced without an approved deviation.', 'لا يجوز ترك أي قطعة أو استبدالها دون انحراف معتمد.'],
    ],
    evidence: [['AS-BUILT', 'Power cell as built', 'خلية القدرة كما نُفذت', 'Front view, doors open, shutters visible', 'من الأمام والأبواب مفتوحة والحواجز ظاهرة', 'part-power-cell.jpg', 1]],
  },
  {
    step: 'PCA-05', covers: ['PCA-05', 'PCA-06'],
    summary: 'Scan every traceable component of the power cell so the unit genealogy is complete.',
    summaryAr: 'مسح كل مكوّن متتبَّع في خلية القدرة ليكتمل سجل تتبع الوحدة.',
    docTypes: ['GA'],
    media: [
      ['part-scanner.jpg', 'COMPONENT', 'Scan the barcode or QR before fitting', 'امسح الباركود أو QR قبل التركيب'],
      ['part-components.jpg', 'COMPONENT', 'Serialised devices: breaker, earthing switch', 'أجهزة برقم تسلسلي: القاطع ومفتاح التأريض'],
    ],
    lines: [
      ['DO', 'Scan the serial label of the breaker and the earthing switch, one by one.', 'امسح ملصق الرقم التسلسلي للقاطع ثم لمفتاح التأريض كلٌ على حدة.', 'part-scanner.jpg'],
      ['CHECK', 'A red result means the part is not on this unit BOM or already used: put it aside and call the store.', 'النتيجة الحمراء تعني أن القطعة ليست في قائمة مواد الوحدة أو مستخدمة: ضعها جانباً واطلب المستودع.'],
      ['CHECK', 'Every line of the scan list must show green before you complete.', 'يجب أن تظهر كل سطور قائمة المسح باللون الأخضر قبل الإكمال.'],
    ],
    inputs: [['Power cell from PCA-03', 'خلية القدرة من PCA-03', 'Power cell assembly', 'تجميع خلية القدرة', 'part-power-cell.jpg']],
    outputs: [['Genealogy of the power cell', 'سجل تتبع خلية القدرة', ...NEXT('CTQ verification (PCA-07)', 'التحقق من الخصائص الحرجة (PCA-07)')]],
    keys: [['QUALITY', 'Duplicate or unknown serial numbers are refused by the system; never type a serial by hand to get past it.', 'النظام يرفض الأرقام المكررة أو غير المعروفة؛ لا تكتب رقماً يدوياً لتجاوز ذلك.']],
    evidence: [],
  },
  {
    step: 'PCA-07', covers: ['PCA-07', 'PCA-08'],
    summary: 'The supervisor checks the power cell CTQs and approves it for the front line.',
    summaryAr: 'يتحقق المشرف من الخصائص الحرجة لخلية القدرة ويعتمدها لخط التجميع الأمامي.',
    docTypes: ['GA', 'ITP'],
    media: [
      ['dwg-power-cell.png', 'DRAWING', 'Power cell: what to check', 'خلية القدرة: ما يجب فحصه'],
      ['part-quality-check.jpg', 'COMPONENT', 'CTQ verification', 'التحقق من الخصائص الحرجة'],
    ],
    lines: [
      ['CHECK', 'Shutters close fully when the truck is withdrawn.', 'الحواجز تُغلق تماماً عند سحب العربة.'],
      ['CHECK', 'Racking runs free; the interlock stops racking with the earthing switch closed.', 'السحب يعمل بحرية؛ والقفل يمنع السحب ومفتاح التأريض مغلق.'],
      ['CHECK', 'Earthing switch earth bar bolted and marked.', 'قضيب تأريض المفتاح مربوط ومُعلّم.'],
      ['DO', 'Record each CTQ result, then approve with your PIN.', 'سجّل نتيجة كل خاصية حرجة ثم اعتمد برقمك السري.'],
    ],
    inputs: [['Scanned power cell', 'خلية قدرة ممسوحة', 'PCA-05', 'PCA-05', 'part-power-cell.jpg']],
    outputs: [['Approved power cell', 'خلية قدرة معتمدة', ...NEXT('Assembly front line (AFL)', 'خط التجميع الأمامي'), 'part-front-line.jpg']],
    keys: [['QUALITY', 'A failed CTQ blocks the step and alerts the supervisors; fix it and record the CTQ again.', 'فشل خاصية حرجة يوقف الخطوة وينبه المشرفين؛ أصلح وسجّل الخاصية من جديد.']],
    evidence: [],
  },
  // ─────────────────────────────────────────────── Mechanical: LV compartment
  {
    step: 'LVC-03', covers: ['LVC-01', 'LVC-02', 'LVC-03', 'LVC-04'],
    summary: 'Assemble the LV compartment box and its structural parts on top of the power cell.',
    summaryAr: 'تجميع صندوق الجهد المنخفض وأجزائه الإنشائية فوق خلية القدرة.',
    docTypes: ['GA'],
    media: [
      ['dwg-lv-compartment.png', 'DRAWING', 'LV compartment box: structure and gland plate', 'صندوق الجهد المنخفض: الهيكل ولوحة المداخل'],
      ['part-compartment.jpg', 'RESULT', 'The compartment when it is finished', 'شكل الحجرة بعد الانتهاء'],
      ['photo-bay-c-mechanical.jpg', 'PHOTO', 'Mechanical assembly, Bay C', 'التجميع الميكانيكي، العنبر C'],
    ],
    lines: [
      ['CHECK', 'The power cell must show Approved before you start (PCA-08).', 'يجب أن تظهر خلية القدرة معتمدة قبل البدء (PCA-08).'],
      ['DO', 'Assemble the box from kit ST-LV-800 with M6 bolts and washers.', 'جمّع الصندوق من الطقم ST-LV-800 بمسامير M6 مع الوردات.', 'dwg-lv-compartment.png'],
      ['DO', 'Fit mounting plates, partitions, brackets and the gland plate.', 'ركّب ألواح التثبيت والفواصل والكتائف ولوحة مداخل الكابلات.'],
      ['CHECK', 'Compare the relay and meter cut-outs with the GA before devices arrive.', 'قارن فتحات الجهاز الحمائي والعداد بالرسم العام قبل وصول الأجهزة.'],
      ['CAUTION', 'Deburr every cable entry: no sharp edges.', 'أزل الرايش من كل مدخل كابل: لا حواف حادة.'],
      ['DO', 'Bond the box to earth with the green/yellow strap.', 'اربط الصندوق بالأرضي بالشريط الأخضر/الأصفر.'],
    ],
    inputs: [
      ['LV compartment box kit 800 mm', 'طقم صندوق الجهد المنخفض 800 مم', ...STEEL, 'part-steel-sheet.jpg', 'ST-LV-800'],
      ['Approved power cell', 'خلية قدرة معتمدة', 'Power cell (PCA-08)', 'خلية القدرة (PCA-08)', 'part-power-cell.jpg'],
    ],
    outputs: [['LV compartment box', 'صندوق الجهد المنخفض', ...NEXT('Completion check (LVC-05)', 'التحقق من الاكتمال (LVC-05)'), 'part-compartment.jpg']],
    keys: [
      ['SAFETY', 'Work on the box top only from the platform, never from the frame.', 'العمل أعلى الصندوق من المنصة فقط وليس من الهيكل.'],
      ['QUALITY', 'All structural parts in the BOM are fitted before the step closes.', 'كل الأجزاء الإنشائية في قائمة المواد تُركّب قبل إغلاق الخطوة.'],
    ],
    evidence: [['AS-BUILT', 'LV box with gland plate fitted', 'صندوق الجهد المنخفض ولوحة المداخل مركبة', 'From the front, cut-outs visible', 'من الأمام وتظهر الفتحات', 'part-compartment.jpg', 1]],
  },
  {
    step: 'LVC-05', covers: ['LVC-05', 'LVC-06'],
    summary: 'Check the LV box is complete and record your self-inspection.',
    summaryAr: 'التحقق من اكتمال صندوق الجهد المنخفض وتسجيل الفحص الذاتي.',
    docTypes: ['GA'],
    media: [['part-compartment.jpg', 'RESULT', 'Complete LV box', 'صندوق جهد منخفض مكتمل']],
    lines: [
      ['CHECK', 'Every fixing tight; alignment of the box with the cell front.', 'كل التثبيتات محكمة والصندوق محاذٍ لواجهة الخلية.'],
      ['CHECK', 'Gland plate fitted; no debris, swarf or tools left inside.', 'لوحة المداخل مركبة ولا مخلفات أو برادة أو أدوات داخل الصندوق.'],
      ['DO', 'Answer the self-inspection checklist yourself; it is your signature on the work.', 'أجب قائمة الفحص الذاتي بنفسك؛ إنها توقيعك على العمل.'],
    ],
    inputs: [['LV compartment box', 'صندوق الجهد المنخفض', 'LVC-03', 'LVC-03', 'part-compartment.jpg']],
    outputs: [['Self-inspected LV box', 'صندوق مفحوص ذاتياً', ...NEXT('Supervisor CTQ (LVC-07)', 'تحقق المشرف (LVC-07)')]],
    keys: [['QUALITY', 'The operator who did the work records the self-inspection, nobody else.', 'من نفّذ العمل هو من يسجل الفحص الذاتي لا غيره.']],
    evidence: [],
  },
  {
    step: 'LVC-07', covers: ['LVC-07', 'LVC-08', 'LVC-09'],
    summary: 'The supervisor checks the LV box CTQs, approves it and releases the unit to electrical wiring.',
    summaryAr: 'يتحقق المشرف من الخصائص الحرجة لصندوق الجهد المنخفض ويعتمده ويُفرج عن الوحدة للتوصيلات الكهربائية.',
    docTypes: ['GA', 'ITP'],
    media: [['dwg-lv-compartment.png', 'DRAWING', 'LV box: dimensions to check', 'صندوق الجهد المنخفض: الأبعاد المطلوب فحصها']],
    lines: [
      ['CHECK', 'Overall dimensions and cut-out positions against the GA.', 'الأبعاد العامة ومواقع الفتحات مقابل الرسم العام.'],
      ['CHECK', 'Gland plate and earthing strap in place.', 'لوحة المداخل وشريط التأريض في مكانهما.'],
      ['DO', 'Approve with your PIN; the electrical supervisor is told the unit is ready.', 'اعتمد برقمك السري؛ يُبلغ مشرف الكهرباء أن الوحدة جاهزة.'],
    ],
    inputs: [['Self-inspected LV box', 'صندوق مفحوص ذاتياً', 'LVC-05', 'LVC-05']],
    outputs: [['Released compartment', 'حجرة مُفرج عنها', ...NEXT('Electrical assembly and wiring', 'التجميع والتوصيلات الكهربائية'), 'part-compartment-from-mech.jpg']],
    keys: [['QUALITY', 'Only an authorised supervisor approves; the step waits until then.', 'يعتمد المشرف المخول فقط؛ وتنتظر الخطوة حتى ذلك.']],
    evidence: [],
  },
  // ─────────────────────────────────────────────── Mechanical: front line
  {
    step: 'AFL-03', covers: ['AFL-01', 'AFL-02', 'AFL-03', 'AFL-04'],
    summary: 'Join the approved power cell and LV box into the enclosure and fit the mechanical accessories.',
    summaryAr: 'ضم خلية القدرة وصندوق الجهد المنخفض المعتمدين في الهيكل الخارجي وتركيب الملحقات الميكانيكية.',
    docTypes: ['GA'],
    media: [
      ['dwg-front-line.png', 'DRAWING', 'Front line: covers and partitions', 'خط التجميع الأمامي: الأغطية والفواصل'],
      ['part-front-line.jpg', 'RESULT', 'Units on the front line', 'الوحدات على خط التجميع الأمامي'],
      ['photo-panel-line.jpg', 'PHOTO', 'Assembly front line', 'خط التجميع الأمامي'],
      ['video-panel-line.mp4', 'VIDEO', 'The front line at work', 'خط التجميع الأمامي أثناء العمل'],
    ],
    lines: [
      ['CHECK', 'Power cell and LV box both show Approved.', 'خلية القدرة وصندوق الجهد المنخفض كلاهما معتمد.'],
      ['DO', 'Position the enclosure parts as on the GA and fix them hand-tight first.', 'ضع أجزاء الهيكل كما في الرسم العام وثبّتها يدوياً أولاً.', 'dwg-front-line.png'],
      ['DO', 'Fit brackets, support rails, fixing plates and cable supports from the BOM.', 'ركّب الكتائف وقضبان الدعم وألواح التثبيت ودعامات الكابلات من قائمة المواد.'],
      ['CHECK', 'Square and level the unit, then tighten all fixings.', 'اضبط استقامة الوحدة واستواءها ثم اربط كل التثبيتات.'],
    ],
    inputs: [
      ['Approved power cell', 'خلية قدرة معتمدة', 'PCA-08', 'PCA-08', 'part-power-cell.jpg'],
      ['Approved LV box', 'صندوق جهد منخفض معتمد', 'LVC-08', 'LVC-08', 'part-compartment.jpg'],
      ['Front line covers and partitions', 'أغطية وفواصل الخط الأمامي', ...STEEL, 'part-steel-sheet.jpg', 'ST-FL-800'],
    ],
    outputs: [['Enclosure with accessories', 'الهيكل مع الملحقات', ...NEXT('Doors and covers (AFL-05)', 'الأبواب والأغطية (AFL-05)'), 'part-front-line.jpg']],
    keys: [['SAFETY', 'Use the crane with a slinger for the joined unit; nobody under the load.', 'استخدم الرافعة مع مسؤول ربط للوحدة المجمعة؛ لا أحد تحت الحمل.']],
    evidence: [],
  },
  {
    step: 'AFL-05', covers: ['AFL-05', 'AFL-06'],
    summary: 'Hang the doors, fit hinges, covers, locks and the remaining mounting hardware.',
    summaryAr: 'تعليق الأبواب وتركيب المفصلات والأغطية والأقفال وباقي مسامير التثبيت.',
    docTypes: ['GA'],
    media: [
      ['dwg-front-line.png', 'DRAWING', 'Doors, covers and hardware', 'الأبواب والأغطية والمسامير'],
      ['part-front-line.jpg', 'RESULT', 'Doors closed and aligned', 'الأبواب مغلقة ومتحاذية'],
      ['part-door-assembly.jpg', 'COMPONENT', 'Door set with hinges', 'طقم الباب مع المفصلات'],
    ],
    lines: [
      ['DO', 'Hang each door on its hinges; keep 3 ± 1 mm gap all round.', 'علّق كل باب على مفصلاته مع فراغ 3 ± 1 مم من كل الجهات.', 'dwg-front-line.png'],
      ['CHECK', 'Doors open to 120° without touching the next unit and close with the lock.', 'الأبواب تفتح 120° دون لمس الوحدة المجاورة وتغلق بالقفل.'],
      ['DO', 'Fit every cover with all its screws; fit the base frame hardware.', 'ركّب كل غطاء بجميع مساميره وركّب مسامير القاعدة.'],
      ['DO', 'Photograph the unit front with all doors closed.', 'صوّر واجهة الوحدة وكل الأبواب مغلقة.', 'part-front-line.jpg'],
    ],
    inputs: [['Door set with hinges 800 mm', 'طقم أبواب مع مفصلات 800 مم', ...STEEL, 'part-door-assembly.jpg', 'ST-DR-800']],
    outputs: [['Closed enclosure', 'هيكل مغلق', ...NEXT('Front line hand-over (AFL-08)', 'تسليم الخط الأمامي (AFL-08)'), 'part-front-line.jpg']],
    keys: [['QUALITY', 'A missing screw on a cover is a finding at inspection: count them.', 'نقص مسمار في غطاء ملاحظة في الفحص: عدّها.']],
    evidence: [['AS-BUILT', 'Unit front, doors closed', 'واجهة الوحدة والأبواب مغلقة', 'Whole front in the picture, straight on', 'الواجهة كاملة في الصورة ومن الأمام مباشرة', 'part-front-line.jpg', 1]],
  },
  {
    step: 'AFL-08', covers: ['AFL-07', 'AFL-08', 'AFL-09'],
    summary: 'Close the front line and hand the unit over to the electrical department after approval.',
    summaryAr: 'إنهاء الخط الأمامي وتسليم الوحدة لقسم الكهرباء بعد الاعتماد.',
    docTypes: ['GA'],
    media: [['photo-final-assembly.jpg', 'PHOTO', 'Hand-over between mechanical and electrical bays', 'التسليم بين عنبري الميكانيكا والكهرباء']],
    lines: [
      ['CHECK', 'All front line steps complete; nothing loose inside the unit.', 'كل خطوات الخط الأمامي مكتملة ولا شيء سائب داخل الوحدة.'],
      ['DO', 'Complete; the supervisor approves and the electrical team is told.', 'أكمل الخطوة؛ يعتمد المشرف ويُبلغ فريق الكهرباء.'],
    ],
    inputs: [['Closed enclosure', 'هيكل مغلق', 'AFL-05', 'AFL-05', 'part-front-line.jpg']],
    outputs: [['Unit for electrical assembly', 'وحدة للتجميع الكهربائي', ...NEXT('Electrical department', 'قسم الكهرباء'), 'part-compartment-from-mech.jpg']],
    keys: [],
    evidence: [],
  },
  // ─────────────────────────────────────────────── Busbar, CT and torque
  {
    step: 'PX-01', covers: ['PX-01'],
    summary: 'Install the main busbars in the busbar compartment as on the busbar layout drawing.',
    summaryAr: 'تركيب القضبان الرئيسية في حجرة القضبان حسب رسم توزيع القضبان.',
    docTypes: ['GA', 'OTHER'],
    media: [
      ['dwg-busbar.png', 'DRAWING', 'Main busbars: installation', 'القضبان الرئيسية: التركيب'],
      ['part-busbar-ct-boats.jpg', 'COMPONENT', 'Busbars, CT and boats from the copper shop', 'القضبان ومحول التيار والقوارب من ورشة النحاس'],
      ['part-copper-rising.jpg', 'RESULT', 'Risers fitted in phase order', 'الصواعد مركبة بترتيب الأطوار'],
      ['photo-copper-zone.jpg', 'PHOTO', 'Copper zone and tin plating', 'منطقة النحاس والطلاء بالقصدير'],
    ],
    lines: [
      ['CHECK', 'Busbar set from the copper shop carries this job number and the busbar drawing revision.', 'طقم القضبان من ورشة النحاس يحمل رقم هذا الأمر ومراجعة رسم القضبان.'],
      ['DO', 'Clean the contact faces; no grease on tinned faces.', 'نظّف أسطح التلامس؛ لا شحوم على الأسطح المطلية بالقصدير.'],
      ['DO', 'Place L1, L2, L3 on the support insulators in phase order; never force a bar into place.', 'ضع L1 وL2 وL3 على العوازل الحاملة بترتيب الأطوار؛ لا تُجبر القضيب على مكانه.', 'dwg-busbar.png'],
      ['DO', 'Insert the joint bolts and hand-tighten only; torque comes in the torque step.', 'أدخل مسامير الوصلات واربطها يدوياً فقط؛ العزم في خطوة العزم.'],
      ['CHECK', 'Phase-to-phase clearance at least 125 mm.', 'المسافة بين الأطوار 125 مم على الأقل.'],
      ['DO', 'Photograph the joints before any cover goes on.', 'صوّر الوصلات قبل تركيب أي غطاء.'],
    ],
    inputs: [
      ['Busbar set (cut, bent, punched, plated)', 'طقم القضبان (مقصوص ومثني ومثقوب ومطلي)', 'Copper shop', 'ورشة النحاس', 'part-copper-busbar.jpg'],
      ['Support insulators and joint bolts', 'عوازل حاملة ومسامير الوصلات', ...WH, 'part-components.jpg', 'INS-12'],
    ],
    outputs: [['Busbars in place, hand-tight', 'القضبان في مكانها مربوطة يدوياً', ...NEXT('CTs (PX-02), then torque (PX-11)', 'محولات التيار (PX-02) ثم العزم (PX-11)'), 'part-copper-rising.jpg']],
    keys: [
      ['SAFETY', 'Gloves when handling busbars; edges can cut.', 'قفازات عند حمل القضبان؛ الحواف قد تجرح.'],
      ['QUALITY', 'Clearance below 125 mm is a stop: call the supervisor, do not bend bars in place.', 'المسافة أقل من 125 مم توقف العمل: اطلب المشرف ولا تثنِ القضبان في مكانها.'],
    ],
    evidence: [['JOINTS', 'Busbar joints before covers', 'وصلات القضبان قبل الأغطية', 'All three phases in the picture', 'الأطوار الثلاثة في الصورة', 'dwg-busbar.png', 1]],
  },
  {
    step: 'PX-02', covers: ['PX-02', 'PX-03'],
    summary: 'Fit the current transformers, check spacing, orientation and polarity, and record their serials.',
    summaryAr: 'تركيب محولات التيار والتحقق من المسافات والاتجاه والقطبية وتسجيل أرقامها.',
    docTypes: ['GA', 'SCHEMATIC'],
    media: [
      ['dwg-ct.png', 'DRAWING', 'Current transformers: fitting', 'محولات التيار: التركيب'],
      ['part-ct-assembly.jpg', 'RESULT', 'CT assembly with busbars and boats', 'تجميع محول التيار مع القضبان والقوارب'],
    ],
    lines: [
      ['DO', 'Scan each CT serial before you fit it.', 'امسح رقم كل محول تيار قبل تركيبه.'],
      ['CHECK', 'P1 faces the busbar side on all three; check the polarity mark.', 'الطرف P1 باتجاه القضبان في الثلاثة؛ تحقق من علامة القطبية.', 'dwg-ct.png'],
      ['CHECK', 'Spacing between CTs as on the GA; record spacing and polarity OK.', 'المسافة بين المحولات كما في الرسم العام؛ سجّل سلامة المسافة والقطبية.'],
      ['CAUTION', 'Keep secondary terminals shorted until the CT wiring step.', 'أبقِ أطراف الثانوي مقصورة حتى خطوة توصيل المحولات.'],
    ],
    inputs: [['MV current transformers 600/5-5 A', 'محولات تيار 600/5-5 أمبير', ...WH, 'part-ct-assembly.jpg', 'CT-MV600']],
    outputs: [['CTs fitted and recorded', 'محولات مركبة ومسجلة', ...NEXT('Torque (PX-11) and CT marking (PX-16)', 'العزم (PX-11) وتعريف المحولات (PX-16)')]],
    keys: [['QUALITY', 'A wrong polarity is only found at FAT: check it now.', 'القطبية الخاطئة لا تُكتشف إلا في اختبار القبول: افحصها الآن.']],
    evidence: [['AS-BUILT', 'CTs fitted, labels readable', 'المحولات مركبة والملصقات مقروءة', 'Rating plates and P1 marks visible', 'تظهر لوحات البيانات وعلامات P1', 'part-ct-assembly.jpg', 1]],
  },
  {
    step: 'PX-11', covers: ['PX-09', 'PX-10', 'PX-11', 'PX-12', 'PX-13', 'PX-14', 'PX-15'],
    summary: 'Tighten every busbar joint in sequence to its torque with a calibrated wrench and record each reading.',
    summaryAr: 'ربط كل وصلات القضبان بالتسلسل وبالعزم المحدد بمفتاح معاير وتسجيل كل قراءة.',
    docTypes: ['GA', 'OTHER'],
    media: [
      ['dwg-torque.png', 'DRAWING', 'Busbar joint: sequence and torque', 'وصلة القضبان: التسلسل والعزم'],
      ['part-torque-checklist.jpg', 'COMPONENT', 'The torque checklist of the unit', 'قائمة العزم للوحدة'],
    ],
    lines: [
      ['CHECK', 'Open the torque checklist: every joint, its bolt size and torque.', 'افتح قائمة العزم: كل وصلة ومقاس مسمارها وعزمها.', 'part-torque-checklist.jpg'],
      ['CHECK', 'Your wrench calibration label is in date; the system refuses an overdue tool.', 'ملصق معايرة المفتاح ساري؛ النظام يرفض أداة منتهية المعايرة.'],
      ['DO', 'Tighten crosswise 1 → 2 → 3 → 4, then a second pass at full torque (M12 = 70 Nm).', 'اربط بالتبادل 1 ← 2 ← 3 ← 4 ثم مرة ثانية بالعزم الكامل (M12 = 70 نيوتن.م).', 'dwg-torque.png'],
      ['DO', 'Enter the reading of each joint as you go.', 'أدخل قراءة كل وصلة أولاً بأول.'],
      ['CAUTION', 'A red reading means re-torque that joint and enter it again.', 'القراءة الحمراء تعني إعادة ربط تلك الوصلة وإدخالها من جديد.'],
      ['DO', 'Mark each torqued bolt with a paint line and photograph the joints.', 'علّم كل مسمار مربوط بخط دهان وصوّر الوصلات.'],
    ],
    inputs: [['Calibrated torque wrench', 'مفتاح عزم معاير', 'Tool crib', 'مخزن العدد', 'part-torque-checklist.jpg']],
    outputs: [['Torque checklist complete', 'قائمة العزم مكتملة', ...NEXT('Heat shrink and final mechanical (PX-20)', 'العزل الحراري والتجميع الميكانيكي النهائي (PX-20)')]],
    keys: [
      ['QUALITY', 'Every joint needs a passing reading; the step cannot close with one red.', 'كل وصلة تحتاج قراءة ناجحة؛ لا تُغلق الخطوة بقراءة حمراء واحدة.'],
      ['SAFETY', 'Pull the wrench towards you, never push, and keep a stable stance.', 'اسحب المفتاح نحوك ولا تدفعه، وحافظ على وقفة ثابتة.'],
    ],
    evidence: [['MARKED', 'Torqued joints with paint marks', 'الوصلات المربوطة مع علامات الدهان', 'Paint line on every bolt visible', 'يظهر خط الدهان على كل مسمار', 'dwg-torque.png', 1]],
  },
  // ─────────────────────────────────────────────── Electrical assembly
  {
    step: 'EA-03', covers: ['EA-01', 'EA-02', 'EA-03'],
    summary: 'Open the electrical work order and scan every electrical component before mounting it.',
    summaryAr: 'فتح أمر العمل الكهربائي ومسح كل مكوّن كهربائي قبل تركيبه.',
    docTypes: ['SCHEMATIC', 'WIRE_LIST'],
    media: [
      ['part-components.jpg', 'COMPONENT', 'Back panel components from the warehouse', 'مكونات اللوحة الخلفية من المستودع'],
      ['part-scanner.jpg', 'COMPONENT', 'Scan before mounting', 'امسح قبل التركيب'],
      ['part-compartment-from-mech.jpg', 'COMPONENT', 'Compartment from mechanical', 'الحجرة من قسم الميكانيكا'],
    ],
    lines: [
      ['CHECK', 'The unit shows released by mechanical (LVC-09).', 'الوحدة مُفرج عنها من الميكانيكا (LVC-09).'],
      ['DO', 'Review the schematic, the wire marker table and the CTQs of the unit.', 'راجع المخطط الكهربائي وجدول علامات الأسلاك والخصائص الحرجة للوحدة.'],
      ['DO', 'Scan each relay, meter and device; part number and revision must match the BOM.', 'امسح كل جهاز حماية وعداد وجهاز؛ يجب أن يطابق الرقم والمراجعة قائمة المواد.', 'part-scanner.jpg'],
    ],
    inputs: [
      ['Released compartment', 'حجرة مُفرج عنها', 'Mechanical (LVC-09)', 'الميكانيكا (LVC-09)', 'part-compartment-from-mech.jpg'],
      ['Relays, meters, MCBs, terminals', 'أجهزة حماية وعدادات وقواطع صغيرة وأطراف', ...WH, 'part-components.jpg', 'RLY-615'],
    ],
    outputs: [['Verified components', 'مكونات تم التحقق منها', ...NEXT('Device mounting (EA-04)', 'تركيب الأجهزة (EA-04)')]],
    keys: [['QUALITY', 'A component not in the BOM is refused at the scan; never mount an unscanned device.', 'المكوّن غير الموجود في قائمة المواد يُرفض عند المسح؛ لا تركّب جهازاً غير ممسوح.']],
    evidence: [],
  },
  {
    step: 'EA-04', covers: ['EA-04', 'EA-05'],
    summary: 'Mount the electrical devices in the LV compartment at their drawing positions and label them.',
    summaryAr: 'تركيب الأجهزة الكهربائية في حجرة الجهد المنخفض في مواقعها حسب الرسم ووضع ملصقاتها.',
    docTypes: ['SCHEMATIC', 'GA'],
    media: [
      ['dwg-lv-devices.png', 'DRAWING', 'LV compartment: electrical devices', 'حجرة الجهد المنخفض: الأجهزة الكهربائية'],
      ['part-compartment.jpg', 'RESULT', 'Compartment electrical assembly one', 'التجميع الكهربائي الأول للحجرة'],
      ['photo-panel-inspection.jpg', 'PHOTO', 'Electrical assembly, Bay B', 'التجميع الكهربائي، العنبر B'],
    ],
    lines: [
      ['DO', 'Mount the DIN rails and terminal blocks first, then the devices.', 'ركّب قضبان DIN وكتل الأطراف أولاً ثم الأجهزة.', 'dwg-lv-devices.png'],
      ['CHECK', 'Each device at its position and rating as on the schematic.', 'كل جهاز في موقعه وبقيمته كما في المخطط.'],
      ['DO', 'Fit the device labels from the marker table.', 'ثبّت ملصقات الأجهزة من جدول العلامات.'],
      ['CAUTION', 'No device over a cable entry; keep 50 mm free for wiring ducts.', 'لا جهاز فوق مدخل كابل؛ اترك 50 مم لمجاري الأسلاك.'],
      ['DO', 'Photograph the compartment with every label readable.', 'صوّر الحجرة وكل الملصقات مقروءة.'],
    ],
    inputs: [['Verified components', 'مكونات تم التحقق منها', 'EA-03', 'EA-03', 'part-components.jpg']],
    outputs: [['Devices mounted and labelled', 'أجهزة مركبة وعليها الملصقات', ...NEXT('Wiring (WC) and interconnection (PX-04)', 'التوصيلات (WC) والتوصيل البيني (PX-04)'), 'part-compartment.jpg']],
    keys: [['QUALITY', 'Electrical CTQ: ratings, positions and labels match the drawing.', 'خاصية حرجة كهربائية: القيم والمواقع والملصقات مطابقة للرسم.']],
    evidence: [['AS-BUILT', 'LV compartment with devices', 'حجرة الجهد المنخفض بالأجهزة', 'Every device label readable', 'كل ملصقات الأجهزة مقروءة', 'part-compartment.jpg', 1]],
  },
  // ─────────────────────────────────────────────── Wiring compartment
  {
    step: 'WC-01', covers: ['WC-01', 'WC-02'],
    summary: 'Cut the wires from the wire marker table, strip, crimp and mark both ends.',
    summaryAr: 'قص الأسلاك من جدول علامات الأسلاك وتعريتها وكبس أطرافها ووضع العلامات على الطرفين.',
    docTypes: ['WIRE_LIST'],
    media: [
      ['dwg-wire.png', 'DRAWING', 'Wire preparation: crimp and markers', 'تجهيز الأسلاك: الكبس والعلامات'],
      ['part-wiring-machine.jpg', 'COMPONENT', 'Wiring machine', 'ماكينة الأسلاك'],
      ['part-interconnection.jpg', 'RESULT', 'Prepared wires with terminals', 'أسلاك مجهزة بالأطراف'],
    ],
    lines: [
      ['CHECK', 'Cable type, section and colour from the table; the crimp die matches the terminal.', 'نوع الكابل ومقطعه ولونه من الجدول؛ وقالب الكبس يطابق الطرف.'],
      ['DO', 'Cut to the length in the table; strip 8 mm with no cut strands.', 'قص بالطول المحدد في الجدول وعرِّ 8 مم دون قطع شعيرات.', 'dwg-wire.png'],
      ['DO', 'Crimp and pull-test each terminal.', 'اكبس كل طرف واختبره بالشد.'],
      ['CHECK', 'Marker text equals the table on both ends.', 'نص العلامة يطابق الجدول على الطرفين.'],
    ],
    inputs: [['Cable reels and terminals', 'بكرات الكابلات والأطراف', ...WH, 'part-wiring-machine.jpg']],
    outputs: [['Cut and marked wires', 'أسلاك مقصوصة ومعلّمة', ...NEXT('Harnesses (WC-03)', 'الحزم (WC-03)'), 'part-interconnection.jpg']],
    keys: [['SAFETY', 'Keep fingers out of the cutter of the wiring machine; guard closed.', 'أبعد أصابعك عن قاطع ماكينة الأسلاك والواقي مغلق.']],
    evidence: [],
  },
  {
    step: 'WC-03', covers: ['WC-03', 'WC-04', 'WC-05'],
    summary: 'Build the wire harnesses, including the TOC, MOC and CT harnesses, and record them.',
    summaryAr: 'تجهيز حزم الأسلاك ومنها حزم TOC وMOC ومحولات التيار وتسجيلها.',
    docTypes: ['WIRE_LIST', 'SCHEMATIC'],
    media: [
      ['part-wiring-compartment.jpg', 'RESULT', 'Wiring compartment with harnesses', 'حجرة التوصيلات مع الحزم'],
      ['part-wiring-machine.jpg', 'COMPONENT', 'Harness machine', 'ماكينة الحزم'],
    ],
    lines: [
      ['DO', 'Group the wires by harness: TOC, MOC, CT, control.', 'جمّع الأسلاك حسب الحزمة: TOC وMOC والمحولات والتحكم.'],
      ['DO', 'Lay each harness in its sequence and tie every 150 mm.', 'رتّب كل حزمة بتسلسلها واربطها كل 150 مم.'],
      ['CHECK', 'CT harness uses 2.5 mm² black wire.', 'حزمة المحولات بسلك أسود 2.5 مم².'],
      ['DO', 'Tag each harness with the unit serial and harness name.', 'ضع على كل حزمة بطاقة برقم الوحدة واسم الحزمة.'],
    ],
    inputs: [['Cut and marked wires', 'أسلاك مقصوصة ومعلّمة', 'WC-01', 'WC-01', 'part-interconnection.jpg']],
    outputs: [['Tagged harnesses', 'حزم عليها بطاقات', ...NEXT('Interconnection and CT wiring', 'التوصيل البيني وتوصيل المحولات'), 'part-wiring-compartment.jpg']],
    keys: [],
    evidence: [['HARNESS', 'Harnesses ready and tagged', 'الحزم جاهزة وعليها البطاقات', 'Tags readable', 'البطاقات مقروءة', 'part-wiring-compartment.jpg', 1]],
  },
  // ─────────────────────────────────────────────── Door assembly
  {
    step: 'DA-01', covers: ['DA-01'],
    summary: 'Fit the door devices: push buttons, selector switches, lamps, meters, relays, handle and lock.',
    summaryAr: 'تركيب أجهزة الباب: الأزرار ومفاتيح الاختيار والمصابيح والعدادات وأجهزة الحماية والمقبض والقفل.',
    docTypes: ['GA', 'SCHEMATIC'],
    media: [
      ['dwg-door.png', 'DRAWING', 'Door assembly: devices and wiring', 'تجميع الباب: الأجهزة والتوصيلات'],
      ['part-door-components.jpg', 'COMPONENT', 'Door components (critical operation)', 'مكونات الباب (عملية حرجة)'],
      ['part-door-assembly.jpg', 'RESULT', 'Door with devices fitted', 'الباب مع الأجهزة مركبة'],
    ],
    lines: [
      ['DO', 'Fit each device from the inside at the cut-out on the drawing.', 'ركّب كل جهاز من الداخل في الفتحة المحددة في الرسم.', 'dwg-door.png'],
      ['CHECK', 'Device rating and colour of lamps and buttons as on the schematic.', 'قيمة الجهاز ولون المصابيح والأزرار كما في المخطط.'],
      ['DO', 'Tighten fixing rings by hand plus a quarter turn with the key.', 'اربط حلقات التثبيت يدوياً ثم ربع لفة بالمفتاح.'],
    ],
    inputs: [['Door devices', 'أجهزة الباب', ...WH, 'part-door-components.jpg']],
    outputs: [['Door with devices', 'باب بالأجهزة', ...NEXT('Name plates (DA-02)', 'لوحات الأسماء (DA-02)'), 'part-door-assembly.jpg']],
    keys: [['QUALITY', 'Door components are a critical operation in the client process flow.', 'مكونات الباب عملية حرجة في مخطط عمليات العميل.']],
    evidence: [],
  },
  {
    step: 'DA-02', covers: ['DA-02'],
    summary: 'Fit the door name plates and labels from the name plate schedule.',
    summaryAr: 'تركيب لوحات الأسماء والملصقات على الباب من جدول لوحات الأسماء.',
    docTypes: ['GA'],
    media: [
      ['dwg-nameplates.png', 'DRAWING', 'Name plates: positions', 'لوحات الأسماء: المواقع'],
      ['part-name-plate.jpg', 'COMPONENT', 'Name plate from the name plate area', 'لوحة الاسم من منطقة لوحات الأسماء'],
    ],
    lines: [
      ['CHECK', 'Text of each plate equals the schedule line, English and Arabic.', 'نص كل لوحة يطابق سطر الجدول بالإنجليزية والعربية.'],
      ['DO', 'Fix level and centred, 20 mm below the door top, with two rivets.', 'ثبّتها مستوية وفي المنتصف على بعد 20 مم من أعلى الباب بمسمارين برشام.', 'dwg-nameplates.png'],
      ['DO', 'Tick each plate as installed on the schedule.', 'علّم كل لوحة كمركبة في الجدول.'],
    ],
    inputs: [['Engraved name plate set', 'طقم لوحات أسماء محفورة', 'Name plate area', 'منطقة لوحات الأسماء', 'part-name-plate.jpg', 'NP-SET']],
    outputs: [['Door with name plates', 'باب بلوحات الأسماء', ...NEXT('Door wiring (DA-03)', 'توصيلات الباب (DA-03)')]],
    keys: [],
    evidence: [],
  },
  {
    step: 'DA-03', covers: ['DA-03', 'DA-04', 'DA-05'],
    summary: 'Wire the door devices and lighting, then check and self-inspect the door assembly.',
    summaryAr: 'توصيل أجهزة الباب والإنارة ثم فحص تجميع الباب فحصاً ذاتياً.',
    docTypes: ['SCHEMATIC', 'WIRE_LIST'],
    media: [
      ['dwg-door.png', 'DRAWING', 'Door harness along the hinge side', 'حزمة الباب على جانب المفصلات'],
      ['part-door-wiring.jpg', 'RESULT', 'Door wiring done', 'توصيلات الباب منتهية'],
    ],
    lines: [
      ['DO', 'Connect every door device from the wire marker table.', 'وصّل كل أجهزة الباب من جدول علامات الأسلاك.'],
      ['DO', 'Run the harness along the hinge side with a loop; tie every 150 mm.', 'مرّر الحزمة على جانب المفصلات مع حلقة واربطها كل 150 مم.', 'dwg-door.png'],
      ['CHECK', 'Open the door fully: the harness must not pull.', 'افتح الباب كاملاً: يجب ألا تنشد الحزمة.'],
      ['DO', 'Wire the lighting fixture where the drawing shows one; earth the door with a braided strap.', 'وصّل وحدة الإنارة حيث يظهر في الرسم واربط الباب بالأرضي بشريط مضفر.'],
      ['DO', 'Record your self-inspection and photograph the inside of the door.', 'سجّل الفحص الذاتي وصوّر الباب من الداخل.'],
    ],
    inputs: [['Door harness', 'حزمة الباب', 'Wiring compartment', 'حجرة التوصيلات', 'part-wiring-compartment.jpg']],
    outputs: [['Wired door', 'باب موصّل', ...NEXT('Scan by team leader (ST-01)', 'مسح قائد الفريق (ST-01)'), 'part-door-wiring.jpg']],
    keys: [['SAFETY', 'No power on the unit while wiring.', 'لا كهرباء على الوحدة أثناء التوصيل.']],
    evidence: [['AS-BUILT', 'Inside of the wired door', 'الباب من الداخل بعد التوصيل', 'Harness loop and earth strap visible', 'تظهر حلقة الحزمة وشريط الأرضي', 'part-door-wiring.jpg', 1]],
  },
  // ─────────────────────────────────────────────── Interconnection, CT wiring, final
  {
    step: 'PX-04', covers: ['PX-04', 'PX-05', 'PX-06', 'PX-07'],
    summary: 'Interconnection wiring between compartments, patch panels, fiber optic and communication cables.',
    summaryAr: 'التوصيلات البينية بين الحجرات ولوحات التوصيل والألياف الضوئية وكابلات الاتصال.',
    docTypes: ['WIRE_LIST', 'SCHEMATIC'],
    media: [
      ['part-interconnection.jpg', 'COMPONENT', 'Interconnection cables', 'كابلات التوصيل البيني'],
      ['part-wiring-compartment.jpg', 'RESULT', 'Interconnections terminated', 'التوصيلات البينية مُنهاة'],
    ],
    lines: [
      ['DO', 'Run the interconnection wires in the ducts; terminate from the terminal schedule.', 'مرّر أسلاك التوصيل البيني في المجاري وأنهِها من جدول الأطراف.'],
      ['DO', 'Fit the patch panel; route fiber with a bend radius of at least 30 mm.', 'ركّب لوحة التوصيل ومرّر الألياف بنصف قطر انحناء 30 مم على الأقل.'],
      ['DO', 'Install RG58, CAT6 and arc flash cables; label both ends.', 'ركّب كابلات RG58 وCAT6 وحساس القوس الكهربائي وعلّم الطرفين.'],
      ['CAUTION', 'Never step on or pinch fiber cables.', 'لا تطأ كابلات الألياف ولا تضغطها.'],
    ],
    inputs: [
      ['Fiber, CAT6, RG58 cables and patch panel', 'كابلات ألياف وCAT6 وRG58 ولوحة توصيل', ...WH, 'part-interconnection.jpg', 'PP-24'],
      ['Harnesses', 'الحزم', 'WC-03', 'WC-03', 'part-wiring-compartment.jpg'],
    ],
    outputs: [['Interconnected unit', 'وحدة موصّلة بينياً', ...NEXT('Interconnection check (PX-08)', 'فحص التوصيل البيني (PX-08)')]],
    keys: [],
    evidence: [['AS-BUILT', 'Interconnections and patch panel', 'التوصيلات البينية ولوحة التوصيل', 'Labels at both ends readable', 'العلامات على الطرفين مقروءة', 'part-wiring-compartment.jpg', 1]],
  },
  {
    step: 'PX-08', covers: ['PX-08'],
    summary: 'Verify every interconnection and communication circuit for continuity and correct termination.',
    summaryAr: 'التحقق من استمرارية كل دائرة توصيل بيني واتصال وصحة إنهائها.',
    docTypes: ['WIRE_LIST'],
    media: [['part-torque-checklist.jpg', 'COMPONENT', 'Wiring check', 'فحص التوصيلات']],
    lines: [
      ['DO', 'Ring out each interconnection wire and record pass or fail.', 'افحص استمرارية كل سلك توصيل بيني وسجّل النجاح أو الفشل.'],
      ['CHECK', 'Fiber and CAT6 links tested; arc flash sensors connected.', 'وصلات الألياف وCAT6 مختبرة وحساسات القوس موصّلة.'],
    ],
    inputs: [['Interconnected unit', 'وحدة موصّلة بينياً', 'PX-04', 'PX-04']],
    outputs: [['Verified interconnections', 'توصيلات بينية تم التحقق منها', ...NEXT('Final steps and traceability', 'الخطوات النهائية والتتبع')]],
    keys: [['QUALITY', 'A failed circuit blocks the step until it is re-tested as pass.', 'الدائرة الفاشلة توقف الخطوة حتى يعاد اختبارها بنجاح.']],
    evidence: [],
  },
  {
    step: 'PX-16', covers: ['PX-16'],
    summary: 'Identify each current transformer and apply its identification label.',
    summaryAr: 'تعريف كل محول تيار ووضع ملصق التعريف عليه.',
    docTypes: ['SCHEMATIC'],
    media: [['dwg-ct.png', 'DRAWING', 'CT positions', 'مواقع محولات التيار']],
    lines: [
      ['DO', 'Apply the label of each CT from the CT identification schedule.', 'ضع ملصق كل محول من جدول تعريف المحولات.'],
      ['CHECK', 'Each CT label is unique and readable from the door side.', 'كل ملصق فريد ومقروء من جهة الباب.'],
    ],
    inputs: [['CTs fitted', 'محولات مركبة', 'PX-02', 'PX-02', 'part-ct-assembly.jpg']],
    outputs: [['Labelled CTs', 'محولات بملصقات', ...NEXT('CT wiring (PX-19)', 'توصيل المحولات (PX-19)')]],
    keys: [],
    evidence: [],
  },
  {
    step: 'PX-19', covers: ['PX-17', 'PX-18', 'PX-19'],
    summary: 'Wire the CT secondaries, terminate the earthing and verify polarity and terminals.',
    summaryAr: 'توصيل ثانوي محولات التيار وإنهاء التأريض والتحقق من القطبية والأطراف.',
    docTypes: ['SCHEMATIC', 'WIRE_LIST'],
    media: [
      ['dwg-ct.png', 'DRAWING', 'CT wiring and earthing', 'توصيل المحولات والتأريض'],
      ['part-ct-assembly.jpg', 'RESULT', 'CT wiring done', 'توصيل المحولات منتهٍ'],
    ],
    lines: [
      ['DO', 'Connect S1/S2 of each CT to the shorting terminal block from the schedule.', 'وصّل S1/S2 لكل محول إلى كتلة أطراف القِصر من الجدول.'],
      ['DO', 'Earth the CT star point once, at the terminal block only.', 'اربط نقطة نجمة المحولات بالأرضي مرة واحدة عند كتلة الأطراف فقط.'],
      ['CHECK', 'Remove the shorting links only after the wiring is verified.', 'أزل وصلات القِصر فقط بعد التحقق من التوصيل.'],
      ['DO', 'Record each CT as verified and photograph the terminal block.', 'سجّل كل محول كتم التحقق منه وصوّر كتلة الأطراف.'],
    ],
    inputs: [
      ['Labelled CTs', 'محولات بملصقات', 'PX-16', 'PX-16', 'part-ct-assembly.jpg'],
      ['CT harness', 'حزمة المحولات', 'WC-03', 'WC-03', 'part-wiring-compartment.jpg'],
    ],
    outputs: [['CT circuits verified', 'دوائر المحولات تم التحقق منها', ...NEXT('Traceability station (ST-01)', 'محطة التتبع (ST-01)')]],
    keys: [['SAFETY', 'An open CT secondary under load is dangerous: keep it shorted until verified.', 'الثانوي المفتوح لمحول التيار تحت الحمل خطر: أبقه مقصوراً حتى التحقق.']],
    evidence: [['AS-BUILT', 'CT terminal block wired', 'كتلة أطراف المحولات موصّلة', 'Wire markers readable', 'علامات الأسلاك مقروءة', 'part-ct-assembly.jpg', 1]],
  },
  {
    step: 'PX-20', covers: ['PX-20'],
    summary: 'Complete the final mechanical assembly: heat shrink, covers, barriers and remaining hardware.',
    summaryAr: 'إكمال التجميع الميكانيكي النهائي: العزل الحراري والأغطية والحواجز وباقي المسامير.',
    docTypes: ['GA'],
    media: [
      ['dwg-busbar.png', 'DRAWING', 'Busbar compartment before covers', 'حجرة القضبان قبل الأغطية'],
      ['part-front-line.jpg', 'RESULT', 'Unit ready for inspection', 'الوحدة جاهزة للفحص'],
    ],
    lines: [
      ['DO', 'Shrink the sleeves on busbars and fit the joint boots.', 'اعمل الانكماش الحراري على القضبان وركّب أغطية الوصلات.'],
      ['DO', 'Fit protective barriers and covers with all their screws.', 'ركّب الحواجز الواقية والأغطية بكل مساميرها.'],
      ['CHECK', 'No tools, cable ends or debris left inside.', 'لا عدد أو بقايا كابلات أو مخلفات داخل الوحدة.'],
    ],
    inputs: [['Torqued unit', 'وحدة مربوطة بالعزم', 'PX-11', 'PX-11']],
    outputs: [['Mechanically complete unit', 'وحدة مكتملة ميكانيكياً', ...NEXT('Name plates and inspection', 'لوحات الأسماء والفحص'), 'part-front-line.jpg']],
    keys: [['SAFETY', 'Heat gun: keep 50 mm from insulation and switch off when you put it down.', 'مسدس الحرارة: ابقَ على بعد 50 مم من العازل وأطفئه عند وضعه.']],
    evidence: [],
  },
  {
    step: 'PX-21', covers: ['PX-21'],
    summary: 'Fit the final panel name plates and warning labels from the schedule.',
    summaryAr: 'تركيب لوحات الأسماء النهائية وملصقات التحذير من الجدول.',
    docTypes: ['GA'],
    media: [
      ['dwg-nameplates.png', 'DRAWING', 'Name plate positions on the unit', 'مواقع لوحات الأسماء على الوحدة'],
      ['part-name-plate.jpg', 'RESULT', 'Name plate fitted', 'لوحة الاسم مركبة'],
    ],
    lines: [
      ['DO', 'Fit every plate of the schedule not on the doors: feeder, CB, warnings.', 'ركّب كل لوحات الجدول غير الموجودة على الأبواب: المغذي والقاطع والتحذيرات.', 'dwg-nameplates.png'],
      ['CHECK', 'Plates level, centred and riveted.', 'اللوحات مستوية وفي المنتصف ومثبتة بالبرشام.'],
      ['DO', 'Photograph each plate straight on.', 'صوّر كل لوحة من الأمام مباشرة.'],
    ],
    inputs: [['Name plate set', 'طقم لوحات الأسماء', 'Name plate area', 'منطقة لوحات الأسماء', 'part-name-plate.jpg', 'NP-SET']],
    outputs: [['Unit with name plates', 'وحدة بلوحات الأسماء', ...NEXT('Name plate check (PX-22)', 'فحص لوحات الأسماء (PX-22)')]],
    keys: [],
    evidence: [['PLATES', 'Name plates fitted', 'لوحات الأسماء مركبة', 'Each plate readable', 'كل لوحة مقروءة', 'part-name-plate.jpg', 1]],
  },
  {
    step: 'PX-22', covers: ['PX-22'],
    summary: 'Verify every name plate against the schedule before the unit goes to quality.',
    summaryAr: 'التحقق من كل لوحة اسم مقابل الجدول قبل ذهاب الوحدة للجودة.',
    docTypes: ['GA'],
    media: [['part-name-plate.jpg', 'RESULT', 'Name plate to check', 'لوحة الاسم المطلوب فحصها']],
    lines: [
      ['CHECK', 'Read each plate against its schedule line, letter by letter.', 'اقرأ كل لوحة مقابل سطرها في الجدول حرفاً حرفاً.'],
      ['DO', 'Record pass or fail per plate; a fail goes back to PX-21.', 'سجّل النجاح أو الفشل لكل لوحة؛ الفشل يعود إلى PX-21.'],
    ],
    inputs: [['Unit with name plates', 'وحدة بلوحات الأسماء', 'PX-21', 'PX-21']],
    outputs: [['Unit released to quality', 'وحدة مُفرج عنها للجودة', ...NEXT('Traceability station and IQI', 'محطة التتبع والفحص المتكامل'), 'part-quality-check.jpg']],
    keys: [],
    evidence: [],
  },
  // ─────────────────────────────────────────────── Traceability, quality, FAT, shipping
  {
    step: 'ST-01', covers: ['ST-01', 'ST-02', 'ST-03'],
    summary: 'The team leader scans the finished unit; quality verifies CTQs and traceability at the hold point.',
    summaryAr: 'يمسح قائد الفريق الوحدة المكتملة؛ وتتحقق الجودة من الخصائص الحرجة والتتبع عند نقطة التوقف.',
    docTypes: ['GA', 'ITP'],
    media: [
      ['part-scanner.jpg', 'COMPONENT', 'Scan by team leader', 'مسح قائد الفريق'],
      ['part-traceability.jpg', 'COMPONENT', 'Validate by quality for traceability', 'تحقق الجودة من التتبع'],
    ],
    lines: [
      ['DO', 'Scan the unit QR: identity, job and work order must match.', 'امسح رمز QR للوحدة: يجب تطابق الهوية والأمر وأمر العمل.'],
      ['CHECK', 'Measure phase-to-phase clearance (≥ 125 mm) and main earth continuity (≤ 0.1 Ω).', 'قِس المسافة بين الأطوار (≥ 125 مم) واستمرارية الأرضي الرئيسي (≤ 0.1 أوم).'],
      ['CHECK', 'Quality signs the hold point with PIN after reviewing the genealogy.', 'توقّع الجودة نقطة التوقف بالرقم السري بعد مراجعة سجل التتبع.'],
    ],
    inputs: [['Unit released to quality', 'وحدة مُفرج عنها للجودة', 'PX-22', 'PX-22']],
    outputs: [['Verified unit', 'وحدة تم التحقق منها', ...NEXT('Integrated quality inspection', 'الفحص المتكامل للجودة'), 'part-traceability.jpg']],
    keys: [['QUALITY', 'An operator cannot sign the QC hold point.', 'لا يستطيع المشغل توقيع نقطة توقف الجودة.']],
    evidence: [],
  },
  {
    step: 'IQI-01', covers: ['IQI-01', 'IQI-02', 'IQI-03', 'IQI-04', 'IQI-05', 'IQI-06', 'IQI-07', 'IQI-08', 'IQI-09'],
    summary: 'Inspect the whole unit, mechanical and electrical, against drawings, BOM, CTQs and the quality plan.',
    summaryAr: 'فحص الوحدة كاملة ميكانيكياً وكهربائياً مقابل الرسومات وقائمة المواد والخصائص الحرجة وخطة الجودة.',
    docTypes: ['GA', 'SCHEMATIC', 'ITP'],
    media: [
      ['photo-panel-inspection.jpg', 'PHOTO', 'Integrated inspection', 'الفحص المتكامل'],
      ['part-quality-check.jpg', 'COMPONENT', 'Visual and functional checklist', 'قائمة الفحص البصري والوظيفي'],
    ],
    lines: [
      ['CHECK', 'Review the work order, drawings, CTQs, quality plan and torque checklist.', 'راجع أمر العمل والرسومات والخصائص الحرجة وخطة الجودة وقائمة العزم.'],
      ['CHECK', 'Visual inspection of busbars, CTs, wiring, earthing, heat shrink and name plates.', 'فحص بصري للقضبان والمحولات والتوصيلات والأرضي والعزل الحراري ولوحات الأسماء.'],
      ['CHECK', 'Compare the step photos with the expected pictures in this guide.', 'قارن صور الخطوات بالصور المتوقعة في هذا الدليل.'],
      ['DO', 'Record measurements and photographs, then pass or raise an NCR.', 'سجّل القياسات والصور ثم الاعتماد أو فتح تقرير عدم مطابقة.'],
    ],
    inputs: [['Verified unit', 'وحدة تم التحقق منها', 'ST-01', 'ST-01']],
    outputs: [['Inspected unit', 'وحدة مفحوصة', ...NEXT('FAT-1', 'اختبار القبول الأول')]],
    keys: [],
    evidence: [],
  },
  {
    step: 'FAT-01', covers: ['FAT-01', 'FAT-02'],
    summary: 'Run FAT-1 with the customer witness and record every observation.',
    summaryAr: 'تنفيذ اختبار القبول الأول بحضور العميل وتسجيل كل الملاحظات.',
    docTypes: ['ITP', 'TEST_PROCEDURE'],
    media: [['part-torque-checklist.jpg', 'COMPONENT', 'FAT checklist', 'قائمة اختبار القبول']],
    lines: [
      ['CAUTION', 'HV test area: permit, barriers and the second person in place before energising.', 'منطقة الجهد العالي: التصريح والحواجز والشخص الثاني في مكانهم قبل التشغيل.'],
      ['DO', 'Run each test of the FAT database and record the readings.', 'نفّذ كل اختبار في قاعدة اختبارات القبول وسجّل القراءات.'],
    ],
    inputs: [['Inspected unit', 'وحدة مفحوصة', 'IQI', 'الفحص المتكامل']],
    outputs: [['FAT-1 report and findings', 'تقرير اختبار القبول الأول والملاحظات', ...NEXT('Corrective actions and FAT-2', 'الإجراءات التصحيحية واختبار القبول الثاني')]],
    keys: [],
    evidence: [],
  },
  {
    step: 'FAT-03', covers: ['CA-01', 'CA-02', 'FAT-03'],
    summary: 'Fix the FAT findings, verify the fixes and close all findings in FAT-2.',
    summaryAr: 'معالجة ملاحظات اختبار القبول والتحقق منها وإغلاقها في اختبار القبول الثاني.',
    docTypes: ['ITP', 'TEST_PROCEDURE'],
    media: [['part-quality-check.jpg', 'COMPONENT', 'Findings closed', 'إغلاق الملاحظات']],
    lines: [
      ['DO', 'Work each finding of the punch list and record the fix.', 'عالج كل ملاحظة في قائمة الملاحظات وسجّل الإصلاح.'],
      ['CHECK', 'Quality verifies each fix before FAT-2.', 'تتحقق الجودة من كل إصلاح قبل الاختبار الثاني.'],
    ],
    inputs: [['FAT-1 findings', 'ملاحظات الاختبار الأول', 'FAT-1', 'الاختبار الأول']],
    outputs: [['Accepted unit', 'وحدة مقبولة', ...NEXT('Shipping preparation', 'تجهيز الشحن')]],
    keys: [],
    evidence: [],
  },
  {
    step: 'SH-03', covers: ['SH-01', 'SH-02', 'SH-03', 'SH-04'],
    summary: 'Remove temporary links, tag split-shipment parts, pack the unit and prepare the shipping kit.',
    summaryAr: 'إزالة الوصلات المؤقتة ووسم أجزاء الشحن المجزأ وتغليف الوحدة وتجهيز حقيبة الشحن.',
    docTypes: ['GA'],
    media: [
      ['part-shipping.jpg', 'COMPONENT', 'Shipping kit: fastening forms, packing list, quality and shipping documents', 'حقيبة الشحن: نماذج التثبيت وقائمة التعبئة ووثائق الجودة والشحن'],
      ['photo-plant-overview.jpg', 'PHOTO', 'Dispatch area', 'منطقة الشحن'],
    ],
    lines: [
      ['DO', 'Remove temporary interconnections where the drawing says so.', 'أزل التوصيلات المؤقتة حيث يذكر الرسم ذلك.'],
      ['DO', 'Tag each loose part for split shipment with the unit serial.', 'ضع على كل جزء منفصل بطاقة برقم الوحدة للشحن المجزأ.'],
      ['DO', 'Pack, fix the packing list to the crate and hand over the documents.', 'غلّف وثبّت قائمة التعبئة على الصندوق وسلّم الوثائق.'],
    ],
    inputs: [['Accepted unit', 'وحدة مقبولة', 'FAT-2', 'الاختبار الثاني']],
    outputs: [['Packed unit and shipping kit', 'وحدة مغلفة وحقيبة شحن', ...NEXT('Shipping', 'الشحن'), 'part-shipping.jpg']],
    keys: [],
    evidence: [],
  },
];

/** Every media file the guides use, in the order they are first used. */
export const MV_GUIDE_FILES: string[] = [...new Set(MV_GUIDES.flatMap((g) => [
  ...g.media.map((m) => m[0]), ...g.lines.map((l) => l[3]).filter((x): x is string => !!x),
  ...g.inputs.map((i) => i[4]).filter((x): x is string => !!x), ...g.outputs.map((i) => i[4]).filter((x): x is string => !!x),
  ...g.evidence.map((e) => e[5]).filter((x): x is string => !!x),
]))];
