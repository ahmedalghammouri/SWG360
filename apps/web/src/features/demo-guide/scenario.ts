/**
 * The demo guide's steps, one entry per step, in Arabic and English.
 *
 * Two tours are made of them:
 *  - the focused tour: the eight questions the client asked after the first
 *    demonstration (work cycle, scheduling, auto-schedule, quality, reports and
 *    their export, video export, AI). It is the one a browser starts with.
 *  - the complete tour: the approved demo scenario of the first demonstration
 *    (version 1.3, 20 Dec 2026) with the same additions in their place.
 * The scenes of version 1.3 are kept below as they were; the steps added since
 * are in scenario.additions.ts and are used by both tours.
 *
 * Rules of this file:
 *  - The guide only points and explains. No step here is ever carried out by the guide:
 *    the presenter opens, clicks, scans and signs.
 *  - Everything written here is read by the client on the screen: it explains the system
 *    as a product tour does, short and to the point, and never tells a presenter what to
 *    say or not to do. It holds no password and no signature PIN.
 *  - A name between [[ ]] is a label of the interface, written as its English key. It is
 *    drawn in the language of the screen from the same translation files as the screen
 *    itself, so the guide always quotes what the screen shows. `[[nav:…]]` is a menu entry.
 *    scenario.spec.ts fails when a label has no Arabic translation.
 */
import { AI_CENTRE, ASSISTANT, AUTO, CYCLE, FOCUS_CLOSING, FOCUS_OPENING, PLAN, QUALITY_ANALYSIS, QUALITY_NOW, REPORTS, VIDEO } from './scenario.additions';

export interface L { ar: string; en: string }

/**
 * What a step points at, first match wins:
 *   nav:/path        the menu entry that opens this path
 *   text:Key         a button, tab or link whose text is this label (English key)
 *   lit:Text         a button, row or link whose text is exactly this (codes and numbers)
 *   title:Key        a button whose tooltip is this label
 *   aria:Key         a control whose accessible name is this label
 *   css:selector     anything else
 */
export type Pointer = string;

export type Where = 'screen' | 'tablet' | 'phone' | 'talk';

export interface GuideStep {
  id: string;
  title: L;
  /** What this screen is and does, in the assistant's voice: short, and about the system. */
  say: L;
  /** A short list drawn under the explanation (levels, stages). */
  points?: L[];
  /** How to see it for yourself, in order. Empty on an overview step. */
  do: L[];
  /** The one thing to take from the step. */
  shows?: L;
  /** A fact worth knowing, safe to be read by the client. */
  note?: L;
  /** The screen of this step: "Open the screen" goes here. */
  route?: string;
  /** The step is "on its screen" when the path starts with this (default: route without its query). */
  at?: string;
  /** Laptop screen (default), the operator tablet, a phone, or talk with no screen. */
  where?: Where;
  /** Sign-in name for this step when it differs from the scene's. */
  account?: string;
  point?: Pointer[];
}

export interface GuideScene {
  no: number;
  title: L;
  minutes: number;
  /** Sign-in name (before the @) of the account this scene is shown with; null before sign-in. */
  account: string | null;
  who: L;
  /** The one sentence the scene leaves with the client. */
  message: L;
  steps: GuideStep[];
}

const L = (ar: string, en: string): L => ({ ar, en });

/** The accounts of the demo plant used by the scenario: sign-in name, person, role. */
export const ACCOUNTS: Record<string, { name: L; role: L }> = {
  'plant.manager': { name: L('خالد المطيري', 'Khalid Al-Mutairi'), role: L('مدير المصنع', 'Plant manager') },
  planner: { name: L('ريم الغامدي', 'Reem Al-Ghamdi'), role: L('المخطِّط', 'Planner') },
  'elec.leader': { name: L('سامي الخالدي', 'Sami Al-Khalidi'), role: L('قائد القسم الكهربائي', 'Electrical department leader') },
  operator1: { name: L('أحمد حسن', 'Ahmed Hassan'), role: L('المشغّل على التابلت', 'Operator, on the tablet') },
  'copper.supervisor': { name: L('عادل الشمري', 'Adel Al-Shammari'), role: L('مشرف ورشة النحاس', 'Copper shop supervisor') },
  'quality.manager': { name: L('نورة العتيبي', 'Nora Al-Otaibi'), role: L('مدير الجودة', 'Quality manager') },
  'design.engineer': { name: L('طارق الزهراني', 'Tariq Al-Zahrani'), role: L('مهندس التصميم', 'Design engineer') },
  logistics: { name: L('سالم العنزي', 'Salem Al-Anazi'), role: L('اللوجستيات', 'Logistics') },
  'hse.officer': { name: L('فهد السبيعي', 'Fahad Al-Subaie'), role: L('مسؤول السلامة', 'Safety officer') },
  admin: { name: L('مدير النظام', 'System administrator'), role: L('مدير المنصة', 'Platform administrator') },
};

/** The scenes of the first demonstration (scenario version 1.3), as approved then. */
const V13: GuideScene[] = [
  // ─────────────────────────────────────────────────────────────── 0
  {
    no: 0, minutes: 5, account: null,
    title: L('الافتتاح: الفكرة وحالة الاستخدام', 'Opening: the idea and the use case'),
    who: L('بدون حساب', 'No account'),
    message: L('Industry360 يدير اللوحة من نظام واحد من وصول الجوب حتى الشحن، على منصة تخدم أكثر من مصنع، وحالة الاستخدام اليوم مصنع الدمام.', 'Industry360 runs the panel in one system from the arrival of the job to shipping, on a platform built for more than one plant. Today\'s use case is the Dammam plant.'),
    steps: [
      {
        id: 'idea', where: 'talk', route: '/',
        title: L('الفكرة: لماذا Industry360', 'The idea: why Industry360'),
        say: L('لوحة التوزيع تُصنع حسب الطلب، ويعمل عليها أكثر من قسم على مدى أسابيع. Industry360 يدير رحلتها كاملة من نظام واحد، من وصول الجوب حتى الشحن، على أربعة أسس:', 'A switchgear panel is built to order, by several departments over weeks. Industry360 runs its whole journey in one system, from the arrival of the job to shipping, on four foundations:'),
        points: [
          L('القطعة الصحيحة: المسح يرفض أي صنف غير مطابق لقائمة المواد.', 'The right part: the scan refuses any item that does not match the bill of materials.'),
          L('الشخص المؤهل: الإسناد للمؤهلين فقط حسب المهارة والمستوى.', 'The qualified person: work is given only to people with the skill and the level.'),
          L('التسلسل الصحيح: لا تبدأ خطوة قبل اكتمال ما قبلها، وإيقاف الجودة يمنع البدء.', 'The right sequence: no step starts before the one before it is complete, and a quality hold stops the start.'),
          L('الإثبات: ملف بيانات وجواز رقمي لكل لوحة.', 'The proof: a data book and a digital passport for every panel.'),
        ],
        do: [],
        shows: L('النظام مصمم لطبيعة تجميع اللوحات: منتج حسب الطلب يُبنى على مراحل وبأكثر من فريق.', 'The system is designed for panel assembly: a product built to order, in stages, by more than one crew.'),
      },
      {
        id: 'use-case', where: 'talk', route: '/',
        title: L('حالة الاستخدام: مصنع الدمام', 'The use case: the Dammam plant'),
        say: L('حالة الاستخدام مصنع في الدمام يجمّع لوحات الجهد المتوسط 11 ك.ف: يصنع قضبان النحاس داخلياً، ويجمّع اللوحة ويفحصها ويختبرها، ثم يعبئها ويشحنها. البيانات شهر عمل كامل: سبعة جوبات مفتوحة، ولوحات في كل المراحل، وأرضية تتحرك كل خمس دقائق.', 'The use case is a plant in Dammam that assembles 11 kV medium-voltage panels: it makes its copper busbars in house, assembles, inspects and tests each panel, then packs and ships it. The data is a full working month: seven open jobs, panels at every stage, and a floor that moves every five minutes.'),
        do: [],
        shows: L('العرض على حالة استخدام واحدة كاملة من أولها لآخرها، وليس على شاشات منفصلة.', 'The demo follows one complete use case from start to finish, not a set of separate screens.'),
      },
      {
        id: 'map-sign-in', route: '/',
        title: L('خريطة المصانع ثم صفحة الدخول', 'The plant map, then the sign-in page'),
        say: L('Industry360 مصمم لأكثر من مصنع: كل مصنع يظهر على الخريطة ببياناته ومستخدميه وصلاحياته. ومن أول شاشة تظهر أرقام حيّة: النجاح من أول مرة، والتسليم في الموعد، واللوحات قيد العمل.', 'Industry360 is built for more than one plant: each plant appears on the map with its own data, users and permissions. From the first screen you see live figures: first-pass yield, on-time delivery and panels in work.'),
        do: [
          L('افتح عنوان المنصة: تظهر خريطة «المملكة العربية السعودية — تجميع اللوحات الكهربائية» وقائمة «المنشآت».', 'Open the platform address: the map "Kingdom of Saudi Arabia — Switchgear Assembly" and the "Facilities" list appear.'),
          L('قِف بالمؤشر على مصنع الدمام DMM في القائمة أو على دبوسه في الخريطة: تظهر بطاقة مؤشراته وزر «دخول DMM».', 'Hover over the Dammam plant DMM in the list or over its pin on the map: its figures card and the "ENTER DMM" button appear.'),
          L('اضغط على المصنع: تنتقل الصفحة بعد لحظة إلى «تسجيل الدخول إلى DMM».', 'Click the plant: after a moment the page moves to "Sign in to DMM".'),
        ],
        shows: L('المنصة مبنية لأكثر من مصنع من أول شاشة، وكل دخول وكل تغيير يُسجَّل في سجل التدقيق.', 'The platform is built for more than one plant from the first screen, and every sign-in and every change is written to the audit trail.'),
        note: L('على الخريطة الآن مصنع واحد هو مصنع الدمام.', 'The map now holds one plant, Dammam.'),
      },
    ],
  },
  // ─────────────────────────────────────────────────────────────── 1
  {
    no: 1, minutes: 10, account: 'plant.manager',
    title: L('تكوين المصنع: مناطق ومحطات عمل وفرق', 'How the plant is made up: areas, workstations and teams'),
    who: L('خالد المطيري، مدير المصنع', 'Khalid Al-Mutairi, plant manager'),
    message: L('المصنع معرَّف داخل النظام كما هو على الأرض: مناطق، وفي كل منطقة محطات عمل وماكينات وفرق، وكل ما يُنفَّذ يُسجَّل على مكانه.', 'The plant is defined in the system as it stands on the ground: areas, and in each area workstations, machines and teams. Everything done is recorded against its place.'),
    steps: [
      {
        id: 'why-structure', where: 'talk',
        title: L('لماذا بُني هيكل المصنع بهذا الشكل', 'Why the plant structure is built this way'),
        say: L('المصنع معرَّف في النظام كما هو على الأرض، على خمسة مستويات. اللوحة ثقيلة فتبقى في مكانها والفرق تأتي إليها: المحطة مكان له مواضع للوحدات وليست نقطة على سير. كل عمل يُسجَّل على مكانه وصاحبه، والأرقام تتجمع من المحطة إلى المنطقة إلى المصنع.', 'The plant is defined in the system as it stands on the ground, in five levels. A panel is heavy, so it stays in its place and the crews come to it: a station is a place with unit positions, not a point on a conveyor. Every piece of work is recorded against its place and its owner, and the figures roll up from station to area to plant.'),
        points: [
          L('المنصة: شركة واحدة وأكثر من مصنع على نفس النظام.', 'The platform: one company and more than one plant on the same system.'),
          L('المصنع: موقع له بياناته ومستخدموه وأيام عمله وورديته.', 'The plant: a site with its own data, users, working days and shift.'),
          L('المنطقة: عنبر أو ورشة، بقسم مسؤول وقائد ورافعة ومؤشرات.', 'The area: a bay or a shop, with a responsible department, a leader, a crane and figures.'),
          L('محطة العمل والماكينة: مكان التنفيذ، بنوع وطاقة وطرفية وشاشة HMI.', 'The workstation and the machine: where the work is done, with a type, a capacity, a terminal and an HMI screen.'),
          L('الفريق والفرد: فريق بقائده في منطقته، وأفراد بمهارات ومستويات.', 'The team and the person: a team with its leader in its area, and people with skills and levels.'),
        ],
        do: [],
        shows: L('هيكل النظام يطابق المصنع الحقيقي وطريقة إدارته، فيفهمه أهل المصنع من أول نظرة.', 'The structure of the system matches the real plant and the way it is managed, so plant people understand it at first sight.'),
      },
      {
        id: 'twin-plant', route: '/twin',
        title: L('مصنع الدمام في التوأم الرقمي', 'The Dammam plant in the digital twin'),
        say: L('مصنع الدمام كنموذج ثلاثي الأبعاد حيّ: 11,500 متر مربع في عشر مناطق، فيها 24 محطة عمل و10 ماكينات و7 فرق. يعمل من الأحد إلى الخميس، وردية واحدة من 07:00 إلى 17:00.', 'The Dammam plant as a live 3D model: 11,500 square metres in ten areas, with 24 workstations, 10 machines and 7 teams. It works Sunday to Thursday, one shift from 07:00 to 17:00.'),
        do: [
          L('من القائمة افتح [[nav:Digital twin]] وانتظر ثواني حتى يكتمل المجسم.', 'From the menu open [[nav:Digital twin]] and wait a few seconds for the model to finish loading.'),
          L('زر [[Whole plant]] أعلى المجسم يعيدك للمنظر العام في أي وقت.', 'The [[Whole plant]] button above the model brings back the overall view at any time.'),
        ],
        shows: L('المصنع كله معرَّف في النظام بمناطقه، والمجسم يُرسم من السجلات الحية وليس صورة ثابتة.', 'The whole plant is defined in the system with its areas, and the model is drawn from live records, not a fixed picture.'),
        point: ['nav:/twin', 'text:Whole plant'],
      },
      {
        id: 'twin-bay-b', route: '/twin',
        title: L('داخل منطقة: العنبر B', 'Inside an area: Bay B'),
        say: L('لكل منطقة بطاقتها: المساحة وحمولة الونش، والخطوات الجارية الآن، وOEE القسم لحظياً، وحالة وحداتها وماكيناتها ومحطاتها. منطقة Bay B مساحتها 2,022 متراً مربعاً بونش 5 طن، وفيها ست محطات عمل وماكينتان.', 'Each area has its card: floor area and crane capacity, the steps running now, the live OEE of its department, and the state of its units, machines and workstations. Bay B is 2,022 square metres with a 5-tonne crane, six workstations and two machines.'),
        do: [
          L('من قائمة [[Go to an area]] أعلى المجسم اختر «العنبر B - التجميع الكهربائي والتوصيل».', 'From the [[Go to an area]] list above the model choose "Bay B — Electrical assembly and wiring".'),
        ],
        shows: L('المنطقة هي وحدة المتابعة: مكان، ومحطات، وماكينات، وأداء.', 'The area is the unit of follow-up: a place, stations, machines and performance.'),
        point: ['aria:Go to an area'],
      },
      {
        id: 'twin-walk', route: '/twin',
        title: L('المشي داخل المصنع', 'Walking through the plant'),
        say: L('جولة داخل العنبر على مستوى النظر: لكل منطقة لافتتها، والوحدات في مواضعها والفرق عندها. الوحدة تبقى في موضعها والفرق هي التي تتحرك إليها.', 'A walk inside the bay at eye level: each area has its sign, the units stand in their positions and the crews are at them. The unit stays in its position and the crews move to it.'),
        do: [
          L('اضغط زر [[Walk through the plant]] في شريط الأدوات أعلى المجسم (أيقونة القدمين، واسمه يظهر عند الوقوف عليه).', 'Press the [[Walk through the plant]] button in the toolbar above the model (the footprints icon; its name shows on hover).'),
          L('امشِ بمفاتيح W A S D أو الأسهم أو بأزرار الأسهم على الشاشة، واسحب بالفأرة للنظر حولك. Shift للإسراع و Esc للخروج.', 'Walk with the W A S D keys, the arrow keys or the arrow buttons on the screen, and drag with the mouse to look around. Shift to go faster, Esc to leave.'),
        ],
        shows: L('أي زائر يفهم المصنع وحالته من جولة واحدة بدون النزول إلى الأرضية.', 'Any visitor understands the plant and its state from one tour, without going down to the floor.'),
        point: ['title:Walk through the plant'],
      },
      {
        id: 'stations', route: '/station',
        title: L('محطات العمل في كل منطقة', 'The workstations of each area'),
        say: L('أربع وعشرون محطة عمل في ثماني مناطق إنتاج. المحطة مكان ثابت له كود ونوع، مثل التجهيز والتجميع الميكانيكي والتوصيلات والاختبار. سعتها عدد مواضع للوحدات، وأجهزتها معرّفة عليها: قارئ باركود وطابعة وكاميرا.', 'Twenty-four workstations in eight production areas. A workstation is a fixed place with a code and a type, such as kitting, mechanical assembly, wiring or test. Its capacity is a number of unit positions, and its devices are defined on it: barcode reader, printer and camera.'),
        do: [
          L('من القائمة افتح [[nav:Station terminal]]: تظهر كل منطقة ومحطاتها.', 'From the menu open [[nav:Station terminal]]: every area appears with its stations.'),
        ],
        shows: L('كل خطوة في مسار التصنيع لها نوع محطة محدد، فيعرف النظام أين يُنفَّذ كل عمل.', 'Every step of the routing names a station type, so the system knows where each piece of work is done.'),
        point: ['nav:/station'],
      },
      {
        id: 'station-terminal', route: '/station',
        title: L('طرفية المحطة: قائمة العمل والأندون', 'The station terminal: work queue and Andon'),
        say: L('طرفية المحطة هي الجهاز الواقف عند المحطة. تعرض [[Work queue]] بالترتيب، وتفتح اللوحة بمسح كودها، وفيها أزرار [[Andon]] لطلب المساعدة: سلامة، ونش، جودة، سؤال عن رسم، أو نقص مواد.', 'The station terminal is the device standing at the station. It shows the [[Work queue]] in order, opens a panel by scanning its code, and has the [[Andon]] buttons to call for help: safety, crane, quality, a drawing question or a material shortage.'),
        do: [
          L('اضغط على المحطة MEC-01.', 'Click station MEC-01.'),
          L('زر [[Change station]] يعود إلى قائمة المحطات.', 'The [[Change station]] button returns to the list of stations.'),
        ],
        shows: L('المحطة تعرف عملها التالي، وطلب المساعدة يصل للمشرف فوراً.', 'The station knows its next work, and a call for help reaches the supervisor at once.'),
        note: L('أزرار [[Andon]] ترسل نداءً حقيقياً إلى المشرف.', 'The [[Andon]] buttons send a real call to the supervisor.'),
        point: ['lit:MEC-01', 'text:Change station'],
      },
      {
        id: 'station-hmi', route: '/hmi/station/MEC-01',
        title: L('شاشة HMI للمحطة', 'The station HMI screen'),
        say: L('لكل محطة شاشة HMI بجانبها تتحدث تلقائياً كل 15 ثانية: الوحدة الحالية، والخطوة الجارية مقابل وقتها القياسي، ومن يعمل عليها، وأرقام اليوم، ثم [[Up next at this station]]. الشاشة للعرض فقط: بدء الخطوات وإكمالها يتم من التابلت.', 'Each station has an HMI screen beside it that refreshes by itself every 15 seconds: the current unit, the running step against its standard time, who is working on it, today\'s figures, then [[Up next at this station]]. It only displays: steps are started and completed on the tablet.'),
        do: [
          L('أضف /hmi/station/MEC-01 بعد عنوان المنصة: تفتح شاشة العرض الخاصة بالمحطة.', 'Add /hmi/station/MEC-01 after the platform address: the display screen of the station opens.'),
        ],
        shows: L('كل محطة لها شاشتها الحية بدون أي إدخال يدوي.', 'Every station has its live screen with no manual entry.'),
      },
      {
        id: 'teams-skills', route: '/admin/people/teams', at: '/admin/people',
        title: L('الفرق والمهارات', 'Teams and skills'),
        say: L('العمالة منظمة في سبع فرق، كل فريق في منطقته وله قائد. لكل موظف مهارات بمستوى من 1 إلى 4، وبعض المهارات تحتاج شهادة سارية مثل العزم واختبار الجهد العالي. وكل خطوة في مسار التصنيع تحدد المهارة والمستوى المطلوبين.', 'Labour is organised in seven teams, each in its area with a leader. Each employee has skills at a level from 1 to 4, and some skills need a valid certificate, such as torque and HV testing. Every step of the routing names the skill and the level it needs.'),
        do: [
          L('من القائمة افتح [[nav:People and shifts]] ثم [[nav:Teams]].', 'From the menu open [[nav:People and shifts]], then [[nav:Teams]].'),
          L('من نفس القائمة افتح [[nav:Skills]].', 'From the same group open [[nav:Skills]].'),
        ],
        shows: L('العمل يُسند لفريق ولشخص مؤهل، وليس لاسم على ورقة.', 'Work is given to a team and to a qualified person, not to a name on paper.'),
        point: ['nav:/admin/people/teams', 'nav:/admin/people/skills'],
      },
      {
        id: 'labour-today', route: '/labour',
        title: L('العمالة اليوم', 'Labour today'),
        say: L('[[Day timeline]] يعرض كل شخص وما يعمل عليه الآن، على أي وحدة وأي خطوة، مع ساعاته المباشرة ونسبة تشغيله. وفي الأعلى لآخر 30 يوماً: الساعات المباشرة، والساعات القياسية المكتسبة، والكفاءة، والانتظار، وإعادة العمل.', 'The [[Day timeline]] shows each person and what they are working on now, on which unit and step, with their direct hours and utilisation. At the top, for the last 30 days: direct hours, standard hours earned, efficiency, waiting and rework.'),
        do: [
          L('من القائمة افتح [[nav:Labour tracking]].', 'From the menu open [[nav:Labour tracking]].'),
        ],
        shows: L('وقت العمالة يُحسب من التنفيذ نفسه: من بدأ الخطوة ومتى أنهاها.', 'Labour time comes from the execution itself: who started the step and when they completed it.'),
        point: ['nav:/labour'],
      },
    ],
  },
  // ─────────────────────────────────────────────────────────────── 2
  {
    no: 2, minutes: 6, account: 'plant.manager',
    title: L('دورة العمل: من الجوب إلى الشحن', 'The job cycle: from the job to shipping'),
    who: L('خالد المطيري، مدير المصنع', 'Khalid Al-Mutairi, plant manager'),
    message: L('اللوحة تمر بدورة واحدة واضحة من وصول الجوب حتى الشحن، وكل مرحلة لها بوابتها وسجلها ومسؤولها.', 'A panel goes through one clear cycle from the arrival of the job to shipping, and every stage has its gate, its record and its owner.'),
    steps: [
      {
        id: 'cycle', where: 'talk',
        title: L('الدورة في صورة واحدة', 'The cycle in one picture'),
        say: L('لوحة الجهد المتوسط تمر بـ12 مرحلة، منها 31 خطوة تصنيع، من وصول الجوب حتى الشحن. ولكل مرحلة بوابتها وسجلها وصاحبها:', 'A medium-voltage panel goes through 12 stages, with 31 manufacturing steps, from the arrival of the job to shipping. Every stage has its gate, its record and its owner:'),
        points: [
          L('1. الجوب: يصل من نظام ERP برقمه ومشروعه وتاريخ استحقاقه.', '1. The job: arrives from the ERP system with its number, project and due date.'),
          L('2. أوامر العمل والوحدات: لكل لوحة رقم تسلسلي مثل 12579M001.', '2. Work orders and units: every panel has a serial number such as 12579M001.'),
          L('3. الحزمة الهندسية: قائمة المواد والمخططات، بمراجعة واعتماد موقَّع.', '3. The engineering package: bill of materials and drawings, with revision and signed approval.'),
          L('4. تحضير المواد: طلبها وتجهيزها لكل وحدة، مع فحص الوارد.', '4. Material preparation: requested and kitted per unit, with incoming inspection.'),
          L('5. الجاهزية والتحرير: لا يُحرَّر الأمر إلا بعد اكتمال الشروط الإلزامية.', '5. Readiness and release: the order is released only when the blocking checks are closed.'),
          L('6. النحاس والقضبان: قص وتخريم وثني وطلاء، مع رقم الصهر.', '6. Copper and busbars: cutting, punching, bending and plating, with the heat number.'),
          L('7. التجميع الميكانيكي: الخطوات 10 إلى 90.', '7. Mechanical assembly: steps 10 to 90.'),
          L('8. القضبان والعزم: الخطوات 100 إلى 120.', '8. Busbars and torque: steps 100 to 120.'),
          L('9. الكهرباء والتوصيل: الخطوات 130 إلى 260.', '9. Electrical and wiring: steps 130 to 260.'),
          L('10. محطة التتبع والفحص المتكامل: الخطوتان 270 و280.', '10. Trace station and integrated inspection: steps 270 and 280.'),
          L('11. الاختبارات واختبار القبول FAT: الخطوتان 290 و300.', '11. Tests and factory acceptance (FAT): steps 290 and 300.'),
          L('12. التغليف والشحن وملف البيانات: الخطوة 310.', '12. Packing, shipping and the data book: step 310.'),
        ],
        do: [],
        shows: L('النظام يغطي الدورة كاملة في منصة واحدة، من الجوب حتى الشحن.', 'The system covers the whole cycle on one platform, from the job to shipping.'),
      },
      {
        id: 'jobs', route: '/jobs',
        title: L('مسار الجوب', 'Job journey'),
        say: L('كل جوب في سطر: المشروع، عدد الأوامر والوحدات، تاريخ الاستحقاق، والحالة.', 'One line per job: the project, the number of orders and units, the due date and the status.'),
        do: [
          L('من القائمة افتح [[nav:Job journey]]: سبعة جوبات مفتوحة باستحقاقها وحالتها.', 'From the menu open [[nav:Job journey]]: seven open jobs with their due dates and status.'),
        ],
        shows: L('متابعة الجوب من مكان واحد.', 'A job is followed from one place.'),
        point: ['nav:/jobs'],
      },
      {
        id: 'job-12571', route: '/jobs/12571', at: '/jobs/',
        title: L('رحلة الجوب 12571 ومن ينتظره', 'The journey of job 12571 and who it waits on'),
        say: L('نفس الدورة حيّة على جوب حقيقي. لكل أمر عمل شريط مراحل، من حزمة الإنتاج حتى الشحن. وبطاقة [[Who the job waits on now]] تسمّي الدور المطلوب منه التحرك والخطوة الواقف عندها.', 'The same cycle, live on a real job. Each work order has a stage bar, from the production package to shipping. The card [[Who the job waits on now]] names the role that has to move and the step it stands at.'),
        do: [
          L('اضغط على الجوب 12571.', 'Click job 12571.'),
        ],
        shows: L('لا يضيع جوب بين الأقسام: المسؤول عن الخطوة التالية معروف بالاسم.', 'No job gets lost between departments: the owner of the next step is known by name.'),
        point: ['lit:12571'],
      },
      {
        id: 'wip', route: '/wip',
        title: L('لوحة العمل الجاري: كل وحدة في مرحلتها', 'The WIP board: every unit at its stage'),
        say: L('الدورة كما تُرى من الأرضية: كل لوحة قيد العمل في عمود مرحلتها، من تجميع خلية القدرة حتى الفحص. وكل بطاقة تعرض الخطوة الجارية والتقدم من 31 عملية.', 'The cycle seen from the floor: every panel in work sits in the column of its stage, from power cell assembly to inspection. Each card shows the running step and the progress out of 31 operations.'),
        do: [
          L('من القائمة افتح [[nav:WIP board]].', 'From the menu open [[nav:WIP board]].'),
        ],
        shows: L('مكان كل لوحة في الدورة معروف لحظياً.', 'The place of every panel in the cycle is known at any moment.'),
        point: ['nav:/wip'],
      },
    ],
  },
  // ─────────────────────────────────────────────────────────────── 3
  {
    no: 3, minutes: 9, account: 'plant.manager',
    title: L('الإدارة: الصورة الكاملة في دقيقة', 'Management: the whole picture in a minute'),
    who: L('خالد المطيري، مدير المصنع', 'Khalid Al-Mutairi, plant manager'),
    message: L('الإدارة ترى أداء المصنع لحظياً ومن نفس بيانات الأرضية، بدون تقارير يدوية.', 'Management sees the plant\'s performance live, from the same data as the floor, with no manual reports.'),
    steps: [
      {
        id: 'cockpit', route: '/cockpit',
        title: L('اللوحة الرئيسية لآخر 30 يوماً', 'The main dashboard, last 30 days'),
        say: L('هذا شهر عمل كامل: الوحدات قيد التنفيذ، الخطوات المكتملة، الساعات القياسية المحققة، كفاءة العمالة، النجاح من أول مرة، والتسليم في الموعد. كل رقم محسوب من تسجيلات الأرضية نفسها.', 'This is a full working month: units in work, steps completed, standard hours earned, labour efficiency, first-pass yield and on-time delivery. Every figure is computed from the floor\'s own records.'),
        do: [
          L('من القائمة افتح [[nav:Main dashboard]].', 'From the menu open [[nav:Main dashboard]].'),
          L('اختر «30 أيام» أعلى الشاشة.', 'Choose "30 days" at the top of the screen.'),
        ],
        shows: L('مؤشرات الإدارة تخرج من التنفيذ الفعلي وليست مدخلة يدوياً.', 'Management figures come out of real execution; they are not typed in.'),
        point: ['nav:/cockpit'],
      },
      {
        id: 'cockpit-oee', route: '/cockpit',
        title: L('OEE لكل قسم الآن، وأداء المصنع', 'OEE of each department now, and plant performance'),
        say: L('هذه الفعالية الكلية لكل قسم اليوم حتى هذه اللحظة. النحاس منخفض اليوم لأن ماكينة الثني متوقفة منذ 08:35، والنظام يظهر ذلك فوراً ويسمي السبب: عطل ماكينة.', 'This is the overall effectiveness of each department today, up to this moment. Copper is low today because the bending machine has been down since 08:35; the system shows it at once and names the reason: machine breakdown.'),
        do: [
          L('انزل في نفس الشاشة إلى [[OEE by department, live]] ثم [[Plant performance]] و[[Output trend]].', 'Scroll down the same screen to [[OEE by department, live]], then [[Plant performance]] and [[Output trend]].'),
        ],
        shows: L('النظام يعرض المشكلة وقت حدوثها مع أكبر فاقد لكل قسم.', 'The system shows a problem as it happens, with the biggest loss of each department.'),
        note: L('مستهدف OEE لقسم النحاس مكتوب [[Target to be confirmed]]: يُحدَّد مع العميل.', 'The OEE target of the copper department reads [[Target to be confirmed]]: it is set together with the client.'),
        point: ['text:OEE by department, live'],
      },
      {
        id: 'oee', route: '/oee',
        title: L('الفعالية الكلية (OEE) لآخر 30 يوماً', 'OEE, last 30 days'),
        say: L('لكل قسم نرى التوفر والأداء والجودة، ومعها بطاقة [[Where the planned time went]]: كم ساعة إنتاج فعلي وكم فاقد وما أكبر سبب.', 'For each department we see availability, performance and quality, with the card [[Where the planned time went]]: how many hours of real production, how much was lost, and the biggest cause.'),
        do: [
          L('من القائمة افتح [[nav:OEE]].', 'From the menu open [[nav:OEE]].'),
          L('اختر [[30 days]].', 'Choose [[30 days]].'),
        ],
        shows: L('حساب OEE القياسي: التوفر × الأداء × الجودة، لكل قسم ولأي فترة.', 'Standard OEE: availability × performance × quality, for each department and any period.'),
        point: ['nav:/oee', 'text:30 days'],
      },
      {
        id: 'oee-electrical', route: '/oee?department=ELECTRICAL&range=30', at: '/oee',
        title: L('تفصيل قسم: نموذج الوقت والفاقد', 'A department in detail: time model and losses'),
        say: L('داخل القسم نرى [[Time model]] من الوقت المخطط حتى الوقت المنتج بالكامل، و[[Availability losses]] مرتباً حسب السبب. من هنا نعرف أين نركّز التحسين.', 'Inside the department we see the [[Time model]], from planned time down to fully productive time, and the [[Availability losses]] ranked by cause. This is where we learn where to focus improvement.'),
        do: [
          L('اضغط [[Electrical]] من أزرار الأقسام.', 'Press [[Electrical]] among the department buttons.'),
        ],
        shows: L('الأرقام قابلة للتفسير: كل نسبة لها تفصيل يشرح مصدرها.', 'The figures can be explained: every percentage has a breakdown that shows where it comes from.'),
        point: ['text:Electrical'],
      },
      {
        id: 'oee-copper', route: '/oee',
        title: L('من القسم إلى الماكينة', 'From the department to the machine'),
        say: L('في قسم النحاس الحساب على مستوى الماكينة. بجانب الجدول [[Stops recorded]]: عطل ماكينة الثني CU-BND-01 اليوم [[Still down]].', 'In the copper department the calculation is per machine. Beside the table, [[Stops recorded]]: today\'s breakdown of bending machine CU-BND-01 is [[Still down]].'),
        do: [
          L('اضغط [[Copper / busbar]] ثم انزل إلى جدول [[Each machine]].', 'Press [[Copper / busbar]], then scroll down to the [[Each machine]] table.'),
          L('اضغط على الماكينة CU-CNC-01.', 'Click machine CU-CNC-01.'),
        ],
        shows: L('التوقف المسجل على الأرضية يظهر مباشرة في حساب OEE.', 'A stop recorded on the floor appears directly in the OEE calculation.'),
        point: ['text:Copper / busbar', 'lit:CU-CNC-01'],
      },
      {
        id: 'oee-machine', at: '/oee/resource',
        title: L('صفحة الماكينة CU-CNC-01', 'The page of machine CU-CNC-01'),
        say: L('هذه ماكينة التخريم والقص CNC: التوفر والأداء والجودة، وقت التشغيل، والقطع المنتجة والسليمة.', 'This is the CNC punching and cutting machine: availability, performance and quality, run time, and parts produced and good.'),
        do: [
          L('تفتح صفحة الماكينة بنفس الفترة (30 يوماً).', 'The machine page opens on the same period (30 days).'),
        ],
        shows: L('النزول من المصنع إلى القسم إلى الماكينة بثلاث ضغطات.', 'From plant to department to machine in three clicks.'),
      },
      {
        id: 'twin-heat', route: '/twin',
        title: L('الخريطة الحرارية لـ OEE على المجسم', 'The OEE heat map on the 3D model'),
        say: L('الآن الأرضية ملوّنة حسب OEE اللحظي. منطقة النحاس حمراء بسبب العطل، وباقي المناطق بلون أدائها اليوم: الأصفر قريب من المستهدف 70%، والبرتقالي أقل منه.', 'Now the floor is coloured by live OEE. The copper area is red because of the breakdown, and the other areas take the colour of today\'s performance: yellow is close to the 70% target, orange is below it.'),
        do: [
          L('من القائمة افتح [[nav:Digital twin]] واضغط [[Whole plant]].', 'From the menu open [[nav:Digital twin]] and press [[Whole plant]].'),
          L('في شريط الأدوات أعلى المجسم اضغط زر الخريطة الحرارية ثلاث مرات (اسمه يظهر عند الوقوف عليه): حِمل كل منطقة، ثم التأخير في كل منطقة، ثم OEE كل قسم اليوم.', 'In the toolbar above the model press the heat map button three times (its name shows on hover): load of each area, then delays in each area, then OEE of each department today.'),
        ],
        shows: L('المؤشر والمكان في صورة واحدة.', 'The figure and the place in one picture.'),
        point: ['title:Heat map: load of each area', 'title:Heat map: delays in each area', 'title:Heat map: OEE of each department today', 'nav:/twin'],
      },
      {
        id: 'kpis-dashboards', route: '/kpis',
        title: L('مؤشرات الأداء ولوحات الأقسام', 'KPIs and department dashboards'),
        say: L('هذه مكتبة المؤشرات المطلوبة: كل مؤشر له تعريف وهدف ولون حالة، ولكل مستوى إداري لوحته.', 'This is the library of required KPIs: each has a definition, a target and a status colour, and each management level has its dashboard.'),
        do: [
          L('افتح [[nav:KPIs]]: كل مؤشر بهدفه وحالته ومصدر بياناته.', 'Open [[nav:KPIs]]: each KPI with its target, its status and the source of its data.'),
          L('افتح [[nav:Department dashboards]] وتنقّل بين تبويبات الإدارة العليا وأرضية المصنع والمشرف والجودة.', 'Open [[nav:Department dashboards]] and move between the tabs: top management, shop floor, supervisor and quality.'),
        ],
        shows: L('مؤشرات العميل معرّفة داخل النظام بأهدافها.', 'The client\'s KPIs are defined inside the system with their targets.'),
        point: ['nav:/kpis', 'nav:/dashboards'],
      },
    ],
  },
  // ─────────────────────────────────────────────────────────────── 4
  {
    no: 4, minutes: 6, account: 'planner',
    title: L('التخطيط: من الجوب إلى الجدول', 'Planning: from the job to the schedule'),
    who: L('ريم الغامدي، المخطِّط', 'Reem Al-Ghamdi, planner'),
    message: L('المخطِّط يعرف في أي لحظة أين كل جوب، ومن ينتظره، وهل هو جاهز للتحرير، ومتى ينتهي.', 'The planner knows at any moment where each job is, who it waits on, whether it is ready for release, and when it will finish.'),
    steps: [
      {
        id: 'orders', route: '/orders',
        title: L('الأوامر والتخطيط', 'Orders and planning'),
        say: L('قائمة الأوامر بتسلسل التنفيذ: الأولوية، تاريخ الاستحقاق، الانتهاء المتوقع، والتقدم. الأمر المتوقع تأخره يظهر بالأحمر قبل أن يتأخر فعلاً.', 'The list of orders in execution sequence: priority, due date, expected finish and progress. An order expected to be late shows in red before it is actually late.'),
        do: [
          L('من القائمة افتح [[nav:Orders and planning]].', 'From the menu open [[nav:Orders and planning]].'),
        ],
        shows: L('الانتهاء المتوقع محسوب من الجدول ومن تقدم الأرضية.', 'The expected finish is computed from the schedule and from progress on the floor.'),
        point: ['nav:/orders'],
      },
      {
        id: 'preparation', route: '/preparation',
        title: L('تحضير الإنتاج وبوابة الجاهزية', 'Production preparation and the readiness gate'),
        say: L('قبل التحرير للإنتاج يراجع النظام شروط [[Readiness for production]]. هذا الأمر عليه شرط إلزامي مفتوح: يوجد نقص مواد مفتوح، ولذلك لا يتحرر للأرضية حتى يُغلق النقص.', 'Before release to production the system reviews the [[Readiness for production]] checks. This order has one blocking check open: a material shortage is open, so it is not released to the floor until the shortage is closed.'),
        do: [
          L('من القائمة افتح [[nav:Production preparation]].', 'From the menu open [[nav:Production preparation]].'),
          L('اختر الأمر WO-12579-002 من القائمة: عليه علامة [[Material short]].', 'Choose order WO-12579-002 in the list: it carries the mark [[Material short]].'),
        ],
        shows: L('بوابة التحرير: لا يبدأ إنتاج أمر ناقص المواد أو الحزمة أو المهارات.', 'The release gate: production does not start on an order that lacks material, package or skills.'),
        point: ['nav:/preparation', 'lit:WO-12579-002'],
      },
      {
        id: 'schedule', route: '/schedule',
        title: L('جدول الإنتاج (جانت)', 'The production schedule (Gantt)'),
        say: L('هذا الجدول بالطاقة المحدودة لكل وحدة على المحطات والفرق، ويُعاد حسابه من الأرضية كل دقيقة. الخط الأحمر هو الآن.', 'This schedule is finite-capacity, for every unit on the stations and the teams, and it is recomputed from the floor every minute. The red line is now.'),
        do: [
          L('من القائمة افتح [[nav:Production schedule]].', 'From the menu open [[nav:Production schedule]].'),
        ],
        shows: L('الجدول حيّ ومربوط بالتنفيذ الفعلي.', 'The schedule is live and tied to real execution.'),
        point: ['nav:/schedule'],
      },
      {
        id: 'capacity', route: '/schedule',
        title: L('الطاقة: الورديات والوقت الإضافي والأفراد', 'Capacity: shifts, overtime and people'),
        say: L('الخطة مبنية على ساعات العمل الفعلية لكل قسم، والورديات، والوقت الإضافي المخطط، وعدد الأفراد المؤهلين لكل مهارة.', 'The plan is built on the real working hours of each department, the shifts, the planned overtime, and the number of people qualified for each skill.'),
        do: [
          L('انزل أسفل الجدول إلى بطاقة [[Capacity: shifts, overtime and people]].', 'Scroll below the schedule to the card [[Capacity: shifts, overtime and people]].'),
        ],
        shows: L('تاريخ التسليم الموعود محسوب من طاقة حقيقية.', 'The promised delivery date is computed from real capacity.'),
        point: ['text:Capacity: shifts, overtime and people'],
      },
    ],
  },
  // ─────────────────────────────────────────────────────────────── 5
  {
    no: 5, minutes: 12, account: 'elec.leader',
    title: L('أرضية المصنع وتابلت المشغّل', 'The shop floor and the operator tablet'),
    who: L('سامي الخالدي، قائد القسم، ثم أحمد حسن على التابلت', 'Sami Al-Khalidi, department leader, then Ahmed Hassan on the tablet'),
    message: L('الأرضية بلا ورق: القائد يوزّع على المؤهلين فقط، والمشغّل لا يستطيع تركيب قطعة خاطئة، والعمل لا يتوقف لو انقطعت الشبكة.', 'A paperless floor: the leader gives work only to qualified people, the operator cannot fit a wrong part, and work does not stop when the network drops.'),
    steps: [
      {
        id: 'shop-floor', route: '/shop-floor',
        title: L('أرضية المصنع مباشر', 'The shop floor, live'),
        say: L('كل منطقة ومحطاتها الآن: ما الجاري، وما التالي، ومن يعمل. في الأعلى وحدات قيد التنفيذ، وما أُنجز اليوم، والطاقم في الوردية.', 'Every area and its stations now: what is running, what is next and who is working. At the top: units in work, what was done today, and the crew on shift.'),
        do: [
          L('من القائمة افتح [[nav:Shop floor]].', 'From the menu open [[nav:Shop floor]].'),
        ],
        shows: L('المشرف يرى الأرضية كلها بدون أن يدور عليها.', 'The supervisor sees the whole floor without walking it.'),
        point: ['nav:/shop-floor'],
      },
      {
        id: 'day-plan', route: '/shop-floor',
        title: L('خطة اليوم والإسناد', 'The day plan and assignment'),
        say: L('هذه خطة اليوم من الجدول. القائد يعتمدها بزر [[Approve the plan]]، ويستطيع إسناد خطوات كثيرة مرة واحدة إلى أفضل شخص مؤهل لكل خطوة.', 'This is the day plan, taken from the schedule. The leader approves it with [[Approve the plan]], and can give many steps at once to the best qualified person for each.'),
        do: [
          L('اضغط تبويب [[Today\'s tasks]].', 'Press the [[Today\'s tasks]] tab.'),
        ],
        shows: L('الخطة تنزل من الجدول إلى الأشخاص بضغطات قليلة.', 'The plan goes from the schedule to the people in a few clicks.'),
        note: L('[[Approve the plan]] و[[Give]] يغيّران خطة اليوم الفعلية على الأرضية.', '[[Approve the plan]] and [[Give]] change today\'s real plan on the floor.'),
        point: ['text:Today\'s tasks'],
      },
      {
        id: 'assign', route: '/shop-floor',
        title: L('نافذة الإسناد: الأنسب من الموجودين في الوردية', 'The assignment window: the best fit among those on shift'),
        say: L('النافذة تبدأ بما تحتاجه الخطوة من مهارة ومستوى، ثم تعرض الموجودين في الوردية فقط، ومع كل شخص فريقه والدقائق المسندة إليه، وتقترح الأنسب. الخطوة التي تحتاج مهارة لا يظهر لها إلا المؤهلون.', 'The window starts with the skill and level the step needs, then lists only the people on shift, each with their team and the minutes already given to them, and suggests the best fit. A step that needs a skill lists only those qualified for it.'),
        do: [
          L('اضغط [[Give to…]] بجانب أول خطوة في القائمة.', 'Press [[Give to…]] beside the first step in the list.'),
          L('علامة × تغلق النافذة بدون إسناد.', 'The × closes the window without assigning.'),
        ],
        shows: L('لا تُسند خطوة لشخص غير مؤهل لها.', 'A step is never given to someone who is not qualified for it.'),
        point: ['text:Give to…'],
      },
      {
        id: 'tablet-home', where: 'tablet', account: 'operator1', route: '/hub', at: '/hub',
        title: L('رئيسية تابلت المشغّل وتسجيل الحضور', 'The operator tablet home and clocking in'),
        say: L('المشغّل يرى عمله الحالي، ومهامه بترتيب الخطة، وساعاته اليوم. تسجيل الحضور بضغطة، ومنه يُحسب وقت العمالة.', 'The operator sees their current work, their tasks in plan order, and their hours today. Clocking in takes one press, and labour time is counted from it.'),
        do: [
          L('على التابلت، بحساب المشغّل أحمد حسن.', 'On the tablet, signed in as the operator Ahmed Hassan.'),
          L('زر [[Clock in]] يسجّل الحضور بضغطة: تظهر رسالة [[Clocked in. Have a safe shift.]]', 'The [[Clock in]] button clocks in with one press: the message [[Clocked in. Have a safe shift.]] appears.'),
        ],
        shows: L('تتبع العمالة يبدأ من التابلت بدون نظام منفصل.', 'Labour tracking starts on the tablet, with no separate system.'),
        note: L('في بطاقة [[My work now]] شريط أحمر على الخطوة 130: الخطوة مفتوحة منذ الصباح وتجاوزت وقتها القياسي.', 'In the [[My work now]] card, step 130 has a red bar: it has been open since the morning and is past its standard time.'),
      },
      {
        id: 'tablet-open-unit', where: 'tablet', account: 'operator1', at: '/hub',
        title: L('فتح الوحدة 12579M001', 'Opening unit 12579M001'),
        say: L('الخطوة 130 «التحقق من المكونات الكهربائية بالمسح» قيد التنفيذ. زر [[Complete]] مقفول، والنظام يقول ما [[Left to do before Complete]]: الموضعان K1 و P1 لم يُمسحا. وتحتها طريقة تنفيذ الخطوة والرسومات.', 'Step 130, "Verify electrical components by barcode scan", is in progress. The [[Complete]] button is locked, and the system says what is [[Left to do before Complete]]: positions K1 and P1 are not scanned yet. Below it are the step\'s instructions and drawings.'),
        do: [
          L('امسح ملصق الوحدة أو اكتب 12579M001 في خانة المسح ثم اضغط [[Open_action]].', 'Scan the unit label or type 12579M001 in the scan box, then press [[Open_action]].'),
        ],
        shows: L('بطاقة التشغيل الإلكترونية: المشغّل يعرف ماذا يفعل وماذا ينقصه.', 'The electronic traveler: the operator knows what to do and what is still missing.'),
        note: L('خطوات التابلت من هنا عمل حقيقي يُسجَّل على الوحدة.', 'From here the tablet steps are real work, recorded on the unit.'),
      },
      {
        id: 'tablet-wrong-part', where: 'tablet', account: 'operator1', at: '/hub',
        title: L('مسح قطعة خاطئة: مرفوض', 'Scanning a wrong part: refused'),
        say: L('عند مسح قاطع في موضع مرحّل الحماية يرفض النظام فوراً: محظور، صنف خاطئ، ويسمّي ما يطلبه الموضع وما تم مسحه.', 'A breaker scanned in place of the protection relay is refused at once: blocked, wrong item, and the system names what the position wants and what was scanned.'),
        do: [
          L('انزل إلى [[Scan-to-verify]].', 'Scroll down to [[Scan-to-verify]].'),
          L('امسح الملصق VD4-02018 (قاطع، والمطلوب مرحّل حماية) أو اكتبه ثم اضغط [[Scan]].', 'Scan the label VD4-02018 (a breaker, where a protection relay is wanted) or type it, then press [[Scan]].'),
        ],
        shows: L('منع الخطأ عند المصدر: القطعة غير المطابقة لقائمة المواد لا تُقبل.', 'Error-proofing at the source: a part that does not match the bill of materials is not accepted.'),
      },
      {
        id: 'tablet-right-part', where: 'tablet', account: 'operator1', at: '/hub',
        title: L('مسح القطعة الصحيحة: مقبول', 'Scanning the right part: accepted'),
        say: L('القطعة الصحيحة تُقبل، ويُسجَّل رقمها التسلسلي على الموضع K1 في هذه الوحدة. هذا هو أصل شجرة المكونات.', 'The right part is accepted, and its serial number is recorded on position K1 of this unit. This is where the genealogy begins.'),
        do: [
          L('امسح الملصق REF615-M02018 أو اكتبه ثم اضغط [[Scan]].', 'Scan the label REF615-M02018 or type it, then press [[Scan]].'),
        ],
        shows: L('كل رقم تسلسلي مربوط بالوحدة والموضع والمشغّل والوقت.', 'Every serial number is tied to the unit, the position, the operator and the time.'),
      },
      {
        id: 'tablet-offline', where: 'tablet', account: 'operator1', at: '/hub',
        title: L('العمل بدون شبكة', 'Working without network'),
        say: L('انقطعت الشبكة والمشغّل يكمل عمله. المسح [[Kept on the tablet]] والشريط يقول إن بنداً واحداً بانتظار الإرسال. لا شيء يضيع.', 'The network dropped and the operator carries on. The scan is [[Kept on the tablet]] and the bar says one action is waiting to send. Nothing is lost.'),
        do: [
          L('شغّل وضع الطيران على التابلت: يظهر شريط [[No network]].', 'Switch the tablet to flight mode: the [[No network]] bar appears.'),
          L('امسح الملصق PM55-M02018 أو اكتبه ثم اضغط [[Scan]].', 'Scan the label PM55-M02018 or type it, then press [[Scan]].'),
        ],
        shows: L('الأرضية لا تتوقف مع انقطاع الواي فاي.', 'The floor does not stop when the Wi-Fi drops.'),
        note: L('مع وجود الشبكة يُقبل نفس المسح مباشرة.', 'With the network on, the same scan is accepted directly.'),
      },
      {
        id: 'tablet-online', where: 'tablet', account: 'operator1', at: '/hub',
        title: L('عودة الشبكة والإرسال التلقائي', 'The network returns and the scan is sent'),
        say: L('عادت الشبكة فأُرسل المسح المحفوظ وتحقق منه الخادم بوقت الضغط الفعلي. الموضعان مركّبان والخطوة جاهزة للإنهاء.', 'The network is back, so the kept scan was sent and the server checked it with the real time of the press. Both positions are fitted and the step is ready to complete.'),
        do: [
          L('أوقف وضع الطيران وانتظر ثواني: يختفي الشريط ويصبح العداد 2/2 [[positions fitted]].', 'Switch flight mode off and wait a few seconds: the bar goes away and the counter reads 2/2 [[positions fitted]].'),
          L('اصعد لأعلى الصفحة: تظهر [[Nothing left: the step can be completed]].', 'Scroll to the top of the page: [[Nothing left: the step can be completed]] appears.'),
        ],
        shows: L('ما تم بدون شبكة يُرسل بالترتيب وبوقته الحقيقي.', 'What was done without network is sent in order, with its real time.'),
      },
      {
        id: 'tablet-complete', where: 'tablet', account: 'operator1', at: '/hub',
        title: L('إنهاء الخطوة', 'Completing the step'),
        say: L('انتهت الخطوة 130 وتقدمت الوحدة إلى 10 من 31 خطوة. الخطوة التالية 140 أصبحت [[Ready]] وظهر زر [[Start]].', 'Step 130 is complete and the unit has moved to 10 of 31 steps. The next step, 140, is now [[Ready]] and the [[Start]] button shows.'),
        do: [
          L('اضغط [[Complete]].', 'Press [[Complete]].'),
        ],
        shows: L('الخطوة لا تُنهى إلا بعد اكتمال شروطها، والتالية تُفتح تلقائياً.', 'A step completes only when its conditions are met, and the next one opens by itself.'),
        note: L('الخطوة 140 تبدأ لاحقاً، في جزء الجودة.', 'Step 140 starts later, in the quality part.'),
      },
    ],
  },
  // ─────────────────────────────────────────────────────────────── 6
  {
    no: 6, minutes: 4, account: 'copper.supervisor',
    title: L('ورشة النحاس والمعدات', 'The copper shop and the equipment'),
    who: L('عادل الشمري، مشرف ورشة النحاس', 'Adel Al-Shammari, copper shop supervisor'),
    message: L('النحاس مربوط بالوحدة ورقم الصهر، وعطل الماكينة يظهر أثره على الخطة فوراً.', 'Copper is tied to the unit and the heat number, and a machine breakdown shows its effect on the plan at once.'),
    steps: [
      {
        id: 'copper', route: '/copper',
        title: L('ورشة النحاس والقضبان', 'The copper and busbar shop'),
        say: L('حالة الماكينات السبع في الأعلى، وماكينة الثني CU-BND-01 [[Down]]. تحتها [[Copper work orders]] لكل وحدة، وأمر الوحدة 12579 مفتوح بتفاصيله.', 'The state of the seven machines is at the top, and bending machine CU-BND-01 is [[Down]]. Below, the [[Copper work orders]] of each unit, with the order of unit 12579 open with its details.'),
        do: [
          L('من القائمة افتح [[nav:Copper and busbar shop]].', 'From the menu open [[nav:Copper and busbar shop]].'),
        ],
        shows: L('ورشة النحاس داخل نفس النظام ومربوطة بأوامر اللوحات.', 'The copper shop is inside the same system and tied to the panel orders.'),
        point: ['nav:/copper'],
      },
      {
        id: 'copper-issued', route: '/copper',
        title: L('النحاس المصروف ورقم الصهر', 'Copper issued and the heat number'),
        say: L('القضيب المصروف مسجل برقم الدفعة ورقم الصهر والطول، وكل عملية قص وتخريم وثني مسجلة بمن نفذها وعدد القطع.', 'The bar issued is recorded with its lot number, heat number and length, and every cutting, punching and bending operation is recorded with who did it and how many pieces.'),
        do: [
          L('انزل في أمر النحاس إلى [[Copper issued]] ثم [[Operations]].', 'Scroll down the copper order to [[Copper issued]], then [[Operations]].'),
        ],
        shows: L('تتبع النحاس من شهادة المصهر حتى اللوحة.', 'Copper is traced from the mill certificate to the panel.'),
        point: ['text:Copper issued'],
      },
      {
        id: 'equipment-downtime', route: '/equipment',
        title: L('المعدات: عطل ماكينة الثني', 'Equipment: the bending machine breakdown'),
        say: L('عطل ماكينة ثني القضبان مسجل اليوم 08:35 بسببه وملاحظة الصيانة، وحالته [[Still down]]. هذا التوقف هو سبب انخفاض OEE النحاس الذي رأيناه عند الإدارة.', 'The breakdown of the busbar bending machine is recorded today at 08:35 with its cause and the maintenance note, and its state is [[Still down]]. This stop is why copper OEE was low on the management screen.'),
        do: [
          L('من القائمة افتح [[nav:Equipment and calibration]] وانزل إلى [[Downtime log]].', 'From the menu open [[nav:Equipment and calibration]] and scroll down to [[Downtime log]].'),
        ],
        shows: L('التوقف يُسجَّل مرة واحدة ويظهر في الصيانة والجدول و OEE.', 'A stop is recorded once and shows in maintenance, in the schedule and in OEE.'),
        point: ['nav:/equipment', 'text:Downtime log'],
      },
      {
        id: 'calibration', route: '/equipment',
        title: L('سجل المعايرة', 'The calibration register'),
        say: L('كل أداة قياس وعزم لها موعد معايرة وتنبيه قبل الانتهاء. المتأخرة بالأحمر والمستحقة قريباً بالأصفر.', 'Every measuring and torque tool has a calibration date and a warning before it expires. Overdue ones are red and those due soon are yellow.'),
        do: [
          L('اضغط تبويب [[Calibration register]].', 'Press the [[Calibration register]] tab.'),
        ],
        shows: L('أدوات القياس والعزم تحت السيطرة بتنبيه مسبق.', 'Measuring and torque tools are under control, with advance warning.'),
        point: ['text:Calibration register'],
      },
    ],
  },
  // ─────────────────────────────────────────────────────────────── 7
  {
    no: 7, minutes: 10, account: 'quality.manager',
    title: L('الجودة: عدم مطابقة يوقف الوحدة فوراً', 'Quality: a nonconformance stops the unit at once'),
    who: L('نورة العتيبي، مدير الجودة، ومعها التابلت', 'Nora Al-Otaibi, quality manager, with the tablet at hand'),
    message: L('الجودة تتحكم فعلياً: تقرير عدم مطابقة يوقف الوحدة على الأرضية، ولا تتحرك إلا بقرار موقَّع.', 'Quality is really in control: an NCR stops the unit on the floor, and it moves again only on a signed decision.'),
    steps: [
      {
        id: 'quality', route: '/quality',
        title: L('مركز مراقبة الجودة', 'The quality control centre'),
        say: L('كل ما ينتظر الجودة في مكان واحد: التقارير المفتوحة، الإيقافات النشطة، فحص الوارد، والعيوب المتكررة في آخر 90 يوماً.', 'Everything waiting on quality in one place: open NCRs, active holds, incoming inspection, and repeated defects over the last 90 days.'),
        do: [
          L('من القائمة افتح [[nav:Quality control centre]].', 'From the menu open [[nav:Quality control centre]].'),
        ],
        shows: L('الجودة تدير عملها من شاشة واحدة.', 'Quality runs its work from one screen.'),
        point: ['nav:/quality'],
      },
      {
        id: 'ncr-raise', route: '/quality',
        title: L('فتح تقرير عدم مطابقة على الوحدة', 'Raising an NCR on the unit'),
        say: L('المفتش وجد خدشاً في الباب. يفتح تقريراً على الوحدة نفسها، ومع فتحه تُوقف الوحدة.', 'The inspector found a scratch on the door. They raise an NCR on the unit itself, and raising it puts the unit on hold.'),
        do: [
          L('اضغط [[Raise an NCR]].', 'Press [[Raise an NCR]].'),
          L('في خانة [[What is nonconforming]] اكتب 12579M001 واختر الوحدة من النتائج.', 'In [[What is nonconforming]] type 12579M001 and choose the unit from the results.'),
          L('اختر الشدة [[Minor]]، واكتب العنوان: خدش في طلاء باب حجرة الجهد المنخفض.', 'Choose the severity [[Minor]] and type the title: scratch in the paint of the low-voltage compartment door.'),
          L('اترك خيار [[Put it on hold]] مفعّلاً ثم اضغط [[Raise the NCR]].', 'Leave [[Put it on hold]] switched on, then press [[Raise the NCR]].'),
        ],
        shows: L('تسجيل العيب على الوحدة الصحيحة في ثوانٍ.', 'The defect is recorded on the right unit in seconds.'),
        note: L('فتح التقرير تسجيل حقيقي: يضع الوحدة نفسها على الإيقاف.', 'Raising the NCR is a real record: it puts the unit itself on hold.'),
        point: ['text:Raise an NCR'],
      },
      {
        id: 'tablet-held', where: 'tablet', account: 'operator1', at: '/hub',
        title: L('الوحدة موقوفة على التابلت', 'The unit is on hold on the tablet'),
        say: L('على التابلت الوحدة [[On hold]] ورقم الإيقاف والتقرير ظاهران، وزر [[Start]] مقفول: الوحدة موقوفة، ولا تبدأ أي خطوة حتى يُرفع الإيقاف.', 'On the tablet the unit is [[On hold]], the hold and NCR numbers show, and the [[Start]] button is locked: the unit is on hold, and no step can start until the hold is lifted.'),
        do: [
          L('ارجع إلى التابلت على الوحدة 12579M001 (حدّث الصفحة لو لزم).', 'Go back to the tablet, on unit 12579M001 (refresh the page if needed).'),
        ],
        shows: L('قرار الجودة يُنفَّذ على الأرضية فعلاً وليس على الورق.', 'A quality decision is enforced on the floor, not on paper.'),
      },
      {
        id: 'ncr-disposition', at: '/quality/ncr',
        title: L('قرار المعالجة', 'The disposition'),
        say: L('مدير الجودة يراجع ويقرر: إعادة العمل، إصلاح، استخدام كما هو، قبول بتنازل، إرجاع للمورد، أو إتلاف. والإيقاف على الوحدة ما زال نشطاً حتى الآن.', 'The quality manager reviews and decides: rework, repair, use as is, accept on concession, return to supplier, or scrap. The hold on the unit is still active at this point.'),
        do: [
          L('ارجع إلى صفحة التقرير NCR على اللابتوب.', 'Go back to the NCR page on the laptop.'),
          L('في [[Disposition]] اختر [[Use as is]] واكتب سبب القرار.', 'In [[Disposition]] choose [[Use as is]] and type the reason for the decision.'),
          L('اضغط [[Sign disposition]].', 'Press [[Sign disposition]].'),
        ],
        shows: L('كل تقرير له قرار معالجة بسبب مكتوب.', 'Every NCR has a disposition with a written reason.'),
        point: ['text:Use as is', 'text:Sign disposition'],
      },
      {
        id: 'ncr-sign', at: '/quality/ncr',
        title: L('التوقيع الإلكتروني برمز التوقيع', 'The electronic signature with the signature PIN'),
        say: L('القرار لا يُعتمد إلا بتوقيع إلكتروني برمز شخصي. التوقيع يُسجَّل باسم صاحبه ووقته ومعناه.', 'The decision counts only with an electronic signature by a personal PIN. The signature is recorded with the signer\'s name, its time and its meaning.'),
        do: [
          L('أدخل [[Signature PIN]] الخاص بالحساب ثم اضغط [[Sign]].', 'Enter the account\'s own [[Signature PIN]], then press [[Sign]].'),
        ],
        shows: L('توقيع إلكتروني شخصي على قرارات الجودة.', 'A personal electronic signature on quality decisions.'),
      },
      {
        id: 'ncr-close', at: '/quality/ncr',
        title: L('التحقق والإغلاق وفك الإيقاف', 'Verifying, closing and lifting the hold'),
        say: L('الإغلاق توقيع ثانٍ بالتحقق، ومعه يُفك كل إيقاف وضعه هذا التقرير. الحالة الآن [[Closed]]، والإيقاف [[Released]]، والتوقيعان محفوظان.', 'Closing is a second signature, for verification, and it lifts every hold this NCR placed. The status is now [[Closed]], the hold is [[Released]], and both signatures are kept.'),
        do: [
          L('في بطاقة [[Verify and close]] اضغط [[Close NCR]].', 'In the [[Verify and close]] card press [[Close NCR]].'),
          L('أدخل [[Signature PIN]] واضغط [[Sign]].', 'Enter the [[Signature PIN]] and press [[Sign]].'),
        ],
        shows: L('الإيقاف لا يُرفع إلا بإغلاق موقَّع، وكل شيء موثَّق.', 'A hold is lifted only by a signed closure, and everything is on record.'),
        point: ['text:Close NCR'],
      },
      {
        id: 'tablet-resume', where: 'tablet', account: 'operator1', at: '/hub',
        title: L('الوحدة تعود للعمل', 'The unit goes back to work'),
        say: L('بعد إغلاق التقرير عاد زر [[Start]] للعمل وبدأت الخطوة 140. الدورة كاملة: عيب، إيقاف، قرار موقَّع، عودة للعمل.', 'With the NCR closed, the [[Start]] button works again and step 140 has started. The full loop: a defect, a hold, a signed decision, back to work.'),
        do: [
          L('ارجع إلى التابلت (حدّث الصفحة لو لزم) واضغط [[Start]].', 'Go back to the tablet (refresh the page if needed) and press [[Start]].'),
        ],
        shows: L('الجودة والإنتاج على نفس البيانات لحظياً.', 'Quality and production share the same data, live.'),
      },
      {
        id: 'iqi', route: '/iqi',
        title: L('الفحص المتكامل للجودة', 'The integrated quality inspection'),
        say: L('قبل الاختبار تمر الوحدة على قائمة فحص متكاملة: بصري ميكانيكي وكهربائي، المكونات مقابل قائمة المواد، القضبان والوصلات، وصور الفحص مرفقة.', 'Before testing, the unit goes through an integrated checklist: mechanical and electrical visual checks, components against the bill of materials, busbars and joints, with the inspection photos attached.'),
        do: [
          L('من القائمة افتح [[nav:Integrated quality inspection]] واختر أي عملية فحص من القائمة.', 'From the menu open [[nav:Integrated quality inspection]] and choose any inspection in the list.'),
        ],
        shows: L('فحص موثق بقائمة تحقق وصور لكل وحدة.', 'A recorded inspection, with a checklist and photos, for every unit.'),
        point: ['nav:/iqi'],
      },
      {
        id: 'test-bay', route: '/test',
        title: L('منطقة الاختبار: لا اختبار جهد عالٍ بدون تصريح', 'The test bay: no HV test without a permit'),
        say: L('الشريط الأحمر يقول إنه لا يوجد تصريح نشط لاختبار الجهد العالي، فلا يمكن بدء اختبارات العزل. السلامة شرط داخل النظام وليست ورقة منفصلة.', 'The red bar says there is no active permit for HV testing, so dielectric tests cannot start. Safety is a condition inside the system, not a separate sheet of paper.'),
        do: [
          L('من القائمة افتح [[nav:Test bay]].', 'From the menu open [[nav:Test bay]].'),
        ],
        shows: L('ربط السلامة بالتنفيذ: الاختبار الخطر لا يبدأ بدون تصريح.', 'Safety tied to execution: a dangerous test does not start without a permit.'),
        point: ['nav:/test'],
      },
      {
        id: 'fat', route: '/fat',
        title: L('اختبار القبول في المصنع FAT', 'Factory acceptance (FAT)'),
        say: L('اختبار قبول جارٍ بحضور شاهد العميل: الوحدات المشهودة، نتيجة كل وحدة، الملاحظات، ثم [[Close with witness signature]].', 'A factory acceptance in progress with the client\'s witness present: the units witnessed, the result of each unit, the punch items, then [[Close with witness signature]].'),
        do: [
          L('من القائمة افتح [[nav:Factory acceptance]] واختر FAT-0066 من [[FAT events]].', 'From the menu open [[nav:Factory acceptance]] and choose FAT-0066 in [[FAT events]].'),
        ],
        shows: L('اختبار القبول وملاحظاته وتوقيع العميل داخل النظام.', 'The acceptance test, its punch items and the client\'s signature are inside the system.'),
        point: ['nav:/fat', 'lit:FAT-0066'],
      },
    ],
  },
  // ─────────────────────────────────────────────────────────────── 8
  {
    no: 8, minutes: 3, account: 'design.engineer',
    title: L('الهندسة: التغيير الهندسي', 'Engineering: the engineering change'),
    who: L('طارق الزهراني، مهندس التصميم', 'Tariq Al-Zahrani, design engineer'),
    message: L('أي تغيير هندسي يمر بمراجعة أثر واعتماد قبل أن يصل للأرضية.', 'Every engineering change goes through an impact review and an approval before it reaches the floor.'),
    steps: [
      {
        id: 'ecn', route: '/engineering/ecn',
        title: L('التغييرات الهندسية و ECN-0031', 'Engineering changes and ECN-0031'),
        say: L('تغيير هندسي معتمد على لوحة SMDB-07. النظام يعرض [[Impact]]: أي أمر عمل يتأثر، وهل توجد وحدات مصنَّعة أو قيد العمل تحتاج إيقافاً أو إعادة عمل، ثم المراجعة الجديدة للحزمة.', 'An approved engineering change on panel SMDB-07. The system shows the [[Impact]]: which work order is affected, whether units already built or in work need a hold or rework, then the new revision of the package.'),
        do: [
          L('من القائمة افتح [[nav:Engineering changes]].', 'From the menu open [[nav:Engineering changes]].'),
          L('اضغط على ECN-0031.', 'Click ECN-0031.'),
        ],
        shows: L('التغيير الهندسي مضبوط: أثر، اعتماد، ثم تنفيذ.', 'An engineering change is controlled: impact, approval, then implementation.'),
        point: ['nav:/engineering/ecn', 'lit:ECN-0031'],
      },
    ],
  },
  // ─────────────────────────────────────────────────────────────── 9
  {
    no: 9, minutes: 6, account: 'quality.manager',
    title: L('التتبع وملف البيانات والشحن', 'Traceability, the data book and shipping'),
    who: L('نورة العتيبي، ثم سالم العنزي، اللوجستيات', 'Nora Al-Otaibi, then Salem Al-Anazi, logistics'),
    message: L('لكل لوحة سجل كامل يُسلَّم للعميل، ويصل إليه بمسح رمز من الجوال.', 'Every panel has a complete record handed to the client, reached by scanning a code with a phone.'),
    steps: [
      {
        id: 'genealogy', route: '/genealogy',
        title: L('شجرة المكونات', 'Genealogy'),
        say: L('من رقم اللوحة نرى كل ما فيها: الأجهزة بأرقامها التسلسلية، خطوات التصنيع، الاختبارات، تقارير عدم المطابقة، والشحنة. والبحث يعمل بالعكس أيضاً: من رقم قطعة أو دفعة إلى كل اللوحات التي دخلت فيها.', 'From the panel number we see everything in it: the devices with their serial numbers, the manufacturing steps, the tests, the NCRs and the shipment. The search also works the other way: from a part or lot number to every panel it went into.'),
        do: [
          L('من القائمة افتح [[nav:Genealogy]].', 'From the menu open [[nav:Genealogy]].'),
          L('اكتب 26-04717 في خانة البحث ثم اضغط [[Scan]].', 'Type 26-04717 in the search box, then press [[Scan]].'),
        ],
        shows: L('تتبع كامل في الاتجاهين خلال ثوانٍ.', 'Full traceability in both directions, in seconds.'),
        point: ['nav:/genealogy'],
      },
      {
        id: 'databook', route: '/databook', at: '/databook',
        title: L('ملف البيانات وجواز المنتج', 'The data book and the product passport'),
        say: L('هذا ملف بيانات التصنيع للوحة: هويتها وقيمها المقننة، المخططات المعتمدة، قائمة المواد كما نُفذت، الشهادات، سجلات الفحص والعزم والاختبار. يُطبع PDF، وفي أعلاه رمز [[Digital passport]].', 'This is the manufacturing data book of the panel: its identity and ratings, the approved drawings, the as-built bill of materials, the certificates, and the inspection, torque and test records. It prints as PDF, and at its top is the [[Digital passport]] code.'),
        do: [
          L('من نفس الشاشة اضغط [[Data book]].', 'On the same screen press [[Data book]].'),
        ],
        shows: L('ملف التسليم يتكوّن تلقائياً من سجلات التنفيذ.', 'The handover file builds itself from the execution records.'),
        point: ['text:Data book'],
      },
      {
        id: 'passport', where: 'phone', at: '/passport',
        title: L('جواز المنتج على الجوال', 'The product passport on a phone'),
        say: L('العميل في الموقع يمسح الرمز على اللوحة فيرى جوازها: التصنيفات، شهادة الاختبار، والأجهزة الرئيسية، بدون حساب دخول.', 'The client on site scans the code on the panel and sees its passport: the ratings, the test certificate and the main devices, with no sign-in.'),
        do: [
          L('امسح رمز [[Digital passport]] بكاميرا الجوال.', 'Scan the [[Digital passport]] code with the phone camera.'),
        ],
        shows: L('معلومات اللوحة متاحة للعميل في الموقع من الرمز.', 'The panel\'s information is available to the client on site, from the code.'),
      },
      {
        id: 'shipping', account: 'logistics', route: '/shipping', at: '/shipping',
        title: L('تجهيز الشحن والشحن', 'Shipping preparation and dispatch'),
        say: L('الوحدة لا تُشحن قبل اكتمال خطوات التجهيز وطقم الشحن، وكل لوحة تُمسح عند التحميل على شحنتها.', 'A unit does not ship before its preparation steps and its shipping kit are complete, and every panel is scanned onto its shipment at loading.'),
        do: [
          L('بحساب اللوجستيات افتح [[nav:Shipping preparation]]: خطوات التجهيز وطقم الشحن لكل وحدة.', 'Signed in as logistics, open [[nav:Shipping preparation]]: the preparation steps and the shipping kit of each unit.'),
          L('ثم افتح [[nav:Dispatch]]: الشحنات ومسح التحميل برمز اللوحة.', 'Then open [[nav:Dispatch]]: the shipments and the loading scan by panel code.'),
        ],
        shows: L('الشحن آخر بوابة: لا تخرج لوحة ناقصة.', 'Shipping is the last gate: no incomplete panel leaves.'),
        point: ['nav:/shipping', 'nav:/dispatch'],
      },
    ],
  },
  // ─────────────────────────────────────────────────────────────── 10
  {
    no: 10, minutes: 4, account: 'admin',
    title: L('المنصة: الصلاحيات والتكامل واللغتان', 'The platform: permissions, integration and two languages'),
    who: L('مدير النظام', 'System administrator'),
    message: L('منصة جاهزة للتشغيل: أدوار وصلاحيات، تكامل مع ERP، عربي وإنجليزي، وتعمل على الجوال.', 'A platform ready to run: roles and permissions, ERP integration, Arabic and English, and it works on a phone.'),
    steps: [
      {
        id: 'inbox', route: '/inbox',
        title: L('بانتظاري', 'Waiting for me'),
        say: L('كل مستخدم يرى ما ينتظره هو فقط، مرتباً حسب المنطقة: تحضير، إنتاج، جودة، اختبار، شحن. ومن كل بند يفتح شاشته مباشرة.', 'Each user sees only what waits on them, grouped by area: preparation, production, quality, test, shipping. Each item opens its screen directly.'),
        do: [
          L('من القائمة افتح [[nav:Waiting for me]].', 'From the menu open [[nav:Waiting for me]].'),
        ],
        shows: L('كل دور يعرف ما المطلوب منه الآن.', 'Every role knows what is asked of it now.'),
        point: ['nav:/inbox'],
      },
      {
        id: 'roles', route: '/admin/roles',
        title: L('الأدوار والصلاحيات', 'Roles and permissions'),
        say: L('22 دوراً جاهزاً، ولكل دور صلاحياته بمفاتيح تشغيل وإيقاف. مدير المنصة يعدّلها بدون مبرمج.', '22 roles are ready, each with its permissions on on/off switches. The platform administrator changes them without a programmer.'),
        do: [
          L('من القائمة افتح [[nav:Sign-in and access]] ثم [[nav:Roles and permissions]].', 'From the menu open [[nav:Sign-in and access]], then [[nav:Roles and permissions]].'),
        ],
        shows: L('التحكم في الصلاحيات بيد العميل.', 'Control of permissions is in the client\'s hands.'),
        point: ['nav:/admin/roles'],
      },
      {
        id: 'integration', route: '/integration',
        title: L('التكامل مع نظام ERP', 'ERP integration'),
        say: L('التكامل مصمم محايداً لنوع النظام. الصفحة تعرض [[Integration readiness]] بنداً بنداً، وهو الآن في وضع الاختبار: الرسائل تُبنى وتُراجع قبل تشغيل الربط الفعلي.', 'The integration is designed to be neutral to the ERP product. The page shows [[Integration readiness]] item by item, and it runs in test mode for now: messages are built and reviewed before the live link is switched on.'),
        do: [
          L('من القائمة افتح [[nav:ERP integration]].', 'From the menu open [[nav:ERP integration]].'),
        ],
        shows: L('واجهات التكامل جاهزة ومحددة، والربط الفعلي خطوة تالية.', 'The integration interfaces are ready and specified; the live connection is a next step.'),
        note: L('الربط الفعلي يتحدد بعد اختيار نظام ERP مع العميل.', 'The live connection is set once the ERP system is chosen with the client.'),
        point: ['nav:/integration'],
      },
      {
        id: 'apps-languages', route: '/apps',
        title: L('التطبيقات واللغتان والجوال', 'Apps, two languages and the phone'),
        say: L('الواجهة كلها عربية وإنجليزية بضغطة، ومن اليمين لليسار بالكامل. ونفس الشاشات تعمل على الجوال.', 'The whole interface is in Arabic and English at one press, fully right to left in Arabic. And the same screens work on a phone.'),
        do: [
          L('افتح [[nav:Apps]]: كل الشاشات في مجموعات.', 'Open [[nav:Apps]]: all the screens, in groups.'),
          L('اضغط أيقونة الكرة الأرضية واختر English ثم ارجع إلى «العربية».', 'Press the globe icon and choose العربية, then come back to English.'),
          L('افتح [[nav:Main dashboard]] على الجوال.', 'Open the [[nav:Main dashboard]] on a phone.'),
        ],
        shows: L('واجهة عربية كاملة وليست ترجمة جزئية.', 'A complete Arabic interface, not a partial translation.'),
        point: ['nav:/apps', 'css:header button:has(svg.lucide-globe)'],
      },
    ],
  },
  // ─────────────────────────────────────────────────────────────── 11
  {
    no: 11, minutes: 2, account: null,
    title: L('الختام', 'Closing'),
    who: L('أي حساب', 'Any account'),
    message: L('خمس جمل تلخص ما رآه العميل.', 'Five sentences that sum up what the client has seen.'),
    steps: [
      {
        id: 'closing', where: 'talk',
        title: L('لخّص في خمس جمل', 'Sum up in five sentences'),
        say: L('Industry360 في خمس جمل:', 'Industry360 in five sentences:'),
        points: [
          L('منصة واحدة لأكثر من مصنع، والمصنع معرَّف فيها بمناطقه ومحطاته وفرقه.', 'One platform for more than one plant, with the plant defined in it by its areas, stations and teams.'),
          L('الإدارة ترى المصنع لحظياً بمؤشرات محسوبة من التنفيذ نفسه.', 'Management sees the plant live, with figures computed from the execution itself.'),
          L('الأرضية بلا ورق: بطاقة تشغيل إلكترونية تمنع الخطأ وتعمل بدون شبكة.', 'A paperless floor: an electronic traveler that prevents errors and works without network.'),
          L('الجودة تتحكم فعلياً: إيقاف فوري وقرار موقَّع.', 'Quality is really in control: an immediate hold and a signed decision.'),
          L('لكل لوحة ملف بيانات كامل وجواز رقمي يُسلَّمان للعميل.', 'Every panel has a complete data book and a digital passport, handed to the client.'),
        ],
        do: [],
      },
    ],
  },
];

// ═══════════════════════════════════════════════════════════════ the two tours

export type TourId = 'focus' | 'full';

export interface FlatStep { scene: GuideScene; step: GuideStep; sceneIndex: number; stepIndex: number; index: number; label: string }

export interface Tour {
  id: TourId;
  title: L;
  /** One line under the title where the tour is chosen. */
  about: L;
  scenes: GuideScene[];
  /** Every step in order, with its place: label is "scene-step" as in the scenario document (5-4). */
  steps: FlatStep[];
  minutes: number;
}

const v13 = (no: number): GuideScene => V13[no];
/** A step of version 1.3, by its id. scenario.spec.ts fails when a tour holds a step that does not exist. */
const old = (id: string): GuideStep => V13.flatMap((x) => x.steps).find((x) => x.id === id)!;
const after = (steps: GuideStep[], id: string, more: GuideStep[]): GuideStep[] => {
  const i = steps.findIndex((x) => x.id === id);
  return [...steps.slice(0, i + 1), ...more, ...steps.slice(i + 1)];
};
const numbered = (scenes: Array<Omit<GuideScene, 'no'>>): GuideScene[] => scenes.map((x, no) => ({ ...x, no }));

/** The complete tour: version 1.3 with the additions where they belong. Its scenes are numbered again, 0 to 15. */
const FULL: GuideScene[] = numbered([
  v13(0),
  v13(1),
  // the work cycle screen comes before the journey of one job (which is what "follow a job" opens)
  { ...v13(2), minutes: 10, steps: after(v13(2).steps, 'cycle', CYCLE.filter((x) => x.id !== 'cycle-follow')) },
  v13(3),
  {
    ...v13(4), minutes: 14,
    title: L('التخطيط: من الجوب إلى الجدول والجدولة الذاتية', 'Planning: from the job to the schedule and auto-schedule'),
    steps: after(after(v13(4).steps, 'schedule', PLAN), 'capacity', AUTO),
  },
  v13(5),
  v13(6),
  { ...v13(7), minutes: 13, steps: after(v13(7).steps, 'quality', QUALITY_NOW) },
  {
    minutes: 7, account: 'quality.manager', who: L('نورة العتيبي، مدير الجودة', 'Nora Al-Otaibi, quality manager'),
    title: L('تحليل الجودة والرؤية بالذكاء الاصطناعي', 'Quality analysis and AI vision'),
    message: L('الجودة تقيس أداءها بمؤشرات معلنة المعادلة، والكاميرا تفحص والإنسان يقرر.', 'Quality measures its performance with indicators whose formulas are stated, and the camera inspects while a person decides.'),
    steps: QUALITY_ANALYSIS,
  },
  v13(8),
  v13(9),
  {
    minutes: 6, account: 'plant.manager', who: v13(1).who,
    title: L('التقارير وتصديرها', 'Reports and their export'),
    message: L('كل تقرير وثيقة احترافية تخرج إلى PDF و Excel و CSV والطباعة.', 'Every report is a professional document that leaves as PDF, Excel, CSV or print.'),
    steps: REPORTS,
  },
  {
    minutes: 7, account: 'plant.manager',
    who: L('خالد المطيري، مدير المصنع، ثم فهد السبيعي، مسؤول السلامة', 'Khalid Al-Mutairi, plant manager, then Fahad Al-Subaie, safety officer'),
    title: L('تصدير الفيديو', 'Video export'),
    message: L('الفيديو يخرج من التوأم الرقمي ومن كاميرات الحدث، موثقا ومحفوظا في سجل التدقيق.', 'Video comes out of the digital twin and of the event cameras, documented and kept in the audit trail.'),
    steps: VIDEO,
  },
  {
    minutes: 11, account: 'plant.manager', who: v13(1).who,
    title: L('مركز الذكاء الاصطناعي ومساعد المحادثة', 'The AI centre and the chat assistant'),
    message: L('الذكاء الاصطناعي يقرأ سجلات المصنع، يتوقع ويوصي، ويعرض دليل دقته، ويجيب عن السؤال المكتوب بالكلمات العادية، والقرار للإنسان.', 'AI reads the plant\'s records, forecasts and recommends, shows the proof of its accuracy, answers a question typed in plain words, and leaves the decision to people.'),
    steps: [...AI_CENTRE, ...ASSISTANT],
  },
  v13(10),
  v13(11),
]);

/** The focused tour: the eight questions asked after the first demonstration, in the order of the work (a job from its start to its end, then how it is planned, checked, reported, recorded and foreseen), not the order they were asked. */
const FOCUS: GuideScene[] = numbered([
  {
    minutes: 3, account: null, who: v13(0).who,
    title: L('الافتتاح: ثمانية أسئلة', 'Opening: eight questions'),
    message: L('الجولة تجيب عن ثمانية أسئلة على نظام واحد وبيانات مصنع واحد.', 'The tour answers eight questions on one system and the data of one plant.'),
    steps: [FOCUS_OPENING, old('map-sign-in')],
  },
  {
    minutes: 6, account: 'plant.manager', who: v13(1).who,
    title: L('دورة العمل من البداية للنهاية', 'The work cycle, from start to end'),
    message: L('طريق الأمر داخل المصنع مرسوم مرحلة بمرحلة: ما يقف الآن، ومن ينتظره العمل، وما يفرضه النظام.', 'The way of an order through the plant is drawn phase by phase: what stands now, who the work waits on, and what the system enforces.'),
    steps: CYCLE,
  },
  {
    minutes: 7, account: 'planner', who: v13(4).who,
    title: L('جدولة أوامر العمل', 'How work orders are scheduled'),
    message: L('الخطة بالطاقة المحدودة، قواعدها معلنة، وتُعاد من حالة الأرضية في كل قراءة.', 'The plan is finite-capacity, its rules are stated, and it is rebuilt from the floor on every read.'),
    steps: [old('schedule'), ...PLAN, old('capacity')],
  },
  {
    minutes: 6, account: 'planner', who: v13(4).who,
    title: L('الجدولة الذاتية', 'Auto-scheduling'),
    message: L('النظام يبحث عن تسلسل أفضل ويقيس أثره، والمخطِّط يعتمد.', 'The system looks for a better sequence and measures its effect; the planner approves.'),
    steps: AUTO,
  },
  {
    minutes: 11, account: 'quality.manager', who: L('نورة العتيبي، مدير الجودة', 'Nora Al-Otaibi, quality manager'),
    title: L('الجودة: القرار والسبب والتحليل', 'Quality: the decision, the cause and the analysis'),
    message: L('الجودة تدير ما ينتظر القرار، وتتابع السبب الجذري، وتقيس أداءها بمؤشرات معلنة المعادلة.', 'Quality runs what waits for a decision, follows the root cause, and measures its performance with indicators whose formulas are stated.'),
    steps: [old('quality'), ...QUALITY_NOW, ...QUALITY_ANALYSIS],
  },
  {
    minutes: 6, account: 'plant.manager', who: v13(1).who,
    title: L('التقارير وتصديرها', 'Reports and their export'),
    message: L('كل تقرير وثيقة احترافية تخرج إلى PDF و Excel و CSV والطباعة.', 'Every report is a professional document that leaves as PDF, Excel, CSV or print.'),
    steps: REPORTS,
  },
  {
    minutes: 7, account: 'plant.manager',
    who: L('خالد المطيري، مدير المصنع، ثم فهد السبيعي، مسؤول السلامة', 'Khalid Al-Mutairi, plant manager, then Fahad Al-Subaie, safety officer'),
    title: L('تصدير الفيديو', 'Video export'),
    message: L('الفيديو يخرج من التوأم الرقمي ومن كاميرات الحدث، موثقا ومحفوظا في سجل التدقيق.', 'Video comes out of the digital twin and of the event cameras, documented and kept in the audit trail.'),
    steps: VIDEO,
  },
  {
    minutes: 11, account: 'plant.manager', who: v13(1).who,
    title: L('مركز الذكاء الاصطناعي ومساعد المحادثة', 'The AI centre and the chat assistant'),
    message: L('الذكاء الاصطناعي يقرأ سجلات المصنع، يتوقع ويوصي، ويعرض دليل دقته، ويجيب عن السؤال المكتوب بالكلمات العادية، والقرار للإنسان.', 'AI reads the plant\'s records, forecasts and recommends, shows the proof of its accuracy, answers a question typed in plain words, and leaves the decision to people.'),
    steps: [...AI_CENTRE, ...ASSISTANT],
  },
  {
    minutes: 2, account: null, who: v13(11).who,
    title: L('الختام', 'Closing'),
    message: L('ثمانية أسئلة أجاب عنها نظام واحد على بيانات واحدة.', 'Eight questions, answered by one system on the same data.'),
    steps: [FOCUS_CLOSING],
  },
]);

const flat = (scenes: GuideScene[]): FlatStep[] => scenes.flatMap((scene, sceneIndex) =>
  scene.steps.map((step, stepIndex) => ({ scene, step, sceneIndex, stepIndex, index: 0, label: `${scene.no}-${stepIndex + 1}` })),
).map((x, index) => ({ ...x, index }));

const tour = (id: TourId, title: L, about: L, scenes: GuideScene[]): Tour => ({ id, title, about, scenes, steps: flat(scenes), minutes: scenes.reduce((n, x) => n + x.minutes, 0) });

export const TOURS: Record<TourId, Tour> = {
  focus: tour('focus', L('الجولة المركّزة', 'Focused tour'), L('دورة العمل، الجدولة، الجودة، التقارير، الفيديو، الذكاء الاصطناعي', 'Work cycle, scheduling, quality, reports, video, AI'), FOCUS),
  full: tour('full', L('الجولة الكاملة', 'Complete tour'), L('النظام كله، من خريطة المصانع حتى الشحن', 'The whole system, from the plant map to shipping'), FULL),
};

/** The tour a browser starts with when it was never told which. */
export const DEFAULT_TOUR: TourId = 'focus';

export const tourOf = (id: string | null | undefined): Tour => (id === 'focus' || id === 'full' ? TOURS[id] : TOURS[DEFAULT_TOUR]);

/** Every step of the guide once, whichever tour holds it. */
export const EVERY_STEP: GuideStep[] = [...new Map([...TOURS.full.steps, ...TOURS.focus.steps].map((x) => [x.step.id, x.step])).values()];

/** The sign-in name a step is shown with: its own, else its scene's. */
export const accountOf = (s: FlatStep): string | null => s.step.account ?? s.scene.account;

export function indexOfStep(t: Tour, id: string | undefined): number {
  if (!id) return -1;
  return t.steps.findIndex((s) => s.step.id === id);
}

/** The first step shown with this account, for a browser signed in as someone other than the opening's presenter. */
export function firstStepOfAccount(t: Tour, login: string | null | undefined): number {
  if (!login) return -1;
  return t.steps.findIndex((s) => accountOf(s) === login);
}

/**
 * The tour a browser follows: the one it chose. A browser that never chose starts on the
 * focused tour, unless only the complete tour holds the step it stopped at, or (with no
 * step kept) the account signed in there: the operator tablet, a department leader.
 */
export function tourFor(chosen: string | null | undefined, step: string | undefined, login: string | null | undefined): Tour {
  if (chosen === 'focus' || chosen === 'full') return TOURS[chosen];
  const first = TOURS[DEFAULT_TOUR];
  const other = TOURS[DEFAULT_TOUR === 'focus' ? 'full' : 'focus'];
  if (step) return indexOfStep(first, step) < 0 && indexOfStep(other, step) >= 0 ? other : first;
  return firstStepOfAccount(first, login) < 0 && firstStepOfAccount(other, login) >= 0 ? other : first;
}

const TOKEN = /\[\[((?:nav|swg|apps):)?([^\]]+)\]\]/g;

/** The interface labels a text quotes, as [namespace, key]. */
export function labelsIn(text: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const m of text.matchAll(TOKEN)) out.push([(m[1] ?? 'swg:').slice(0, -1), m[2]]);
  return out;
}

/** Split a text into plain parts and quoted labels, for drawing. */
export function partsOf(text: string): Array<{ text: string } | { ns: string; key: string }> {
  const out: Array<{ text: string } | { ns: string; key: string }> = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index! > last) out.push({ text: text.slice(last, m.index) });
    out.push({ ns: (m[1] ?? 'swg:').slice(0, -1), key: m[2] });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}
