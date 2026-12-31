/**
 * The steps added after the first demonstration: the work cycle, how work orders
 * are scheduled, auto-schedule, the quality decisions and analysis, the report
 * centre and its export, video export and the AI centre.
 *
 * They are written once here and used by both tours of scenario.ts. The rules of
 * that file hold here too: the text is read by the client, it explains the system
 * as a product tour does, it never performs a step and it holds no password and
 * no signature PIN. Figures that change with the data (how many orders are late,
 * the number of a report) are left to the screen: the text names the case, not
 * its number.
 */
import type { GuideStep, L as Text } from './scenario';

const L = (ar: string, en: string): Text => ({ ar, en });

// ─────────────────────────────────────────────────────────────── the work cycle
export const CYCLE: GuideStep[] = [
  {
    id: 'cycle-page', route: '/cycle',
    title: L('دورة العمل من البداية للنهاية', 'The work cycle, from start to end'),
    say: L('هذه الشاشة ترسم طريق الأمر داخل المصنع كله: تسع مراحل من حزمة الإنتاج حتى الشحن، ثم الأرشيف. على كل مرحلة عدد ما يقف عندها الآن ومن ينتظره العمل، وفي الأعلى خمسة أرقام تلخص الدورة.', 'This screen draws the way of an order through the whole plant: nine phases from the production package to shipping, then the archive. Each phase shows how much stands at it now and who the work waits on, and five figures at the top sum up the cycle.'),
    do: [
      L('من القائمة افتح [[nav:Work cycle]].', 'From the menu open [[nav:Work cycle]].'),
      L('اقرأ الأرقام الخمسة: [[Open orders]]، [[Orders before release]]، [[Units in the plant]]، [[Stopped at a gate]]، [[Shipped in 30 days]].', 'Read the five figures: [[Open orders]], [[Orders before release]], [[Units in the plant]], [[Stopped at a gate]], [[Shipped in 30 days]].'),
      L('اقرأ بطاقات المراحل في [[The cycle, phase by phase]] بالترتيب.', 'Read the phase cards in [[The cycle, phase by phase]] in order.'),
    ],
    shows: L('الدورة كلها في صورة واحدة حيّة: أين يقف العمل الآن، وعلى من ينتظر.', 'The whole cycle in one live picture: where the work stands now, and who it waits on.'),
    point: ['nav:/cycle', 'css:[data-guide="cycle-map"]'],
  },
  {
    id: 'cycle-phase', route: '/cycle',
    title: L('داخل المرحلة: من يعمل وماذا يفرض النظام', 'Inside a phase: who does it and what the system enforces'),
    say: L('كل مرحلة تجيب عن أربعة أسئلة: [[What happens at this phase]]، [[Who does it]]، [[What the system enforces]]، [[What is recorded]]. وما يفرضه النظام رفض فعلي منه، وليس تعليمات مكتوبة: لا يصدر أمر مثلا قبل اعتماد حزمته وتأكيد مواده ووجود شخص مؤهل لكل مهارة.', 'Every phase answers four questions: [[What happens at this phase]], [[Who does it]], [[What the system enforces]], [[What is recorded]]. What the system enforces is a real refusal, not written guidance: an order, for example, is not released before its package is approved, its material is confirmed and a qualified person exists for every skill.'),
    do: [
      L('اضغط بطاقة المرحلة [[Release to production]] واقرأ [[What the system enforces]].', 'Click the phase card [[Release to production]] and read [[What the system enforces]].'),
      L('اضغط [[Manufacturing]] ثم [[Integrated inspection]] وقارن ما يفرضه النظام في كل منهما.', 'Click [[Manufacturing]], then [[Integrated inspection]], and compare what the system enforces at each.'),
      L('الأزرار تحت الوصف تفتح الشاشات التي يُنفَّذ منها عمل المرحلة.', 'The buttons under the description open the screens where the work of the phase is done.'),
    ],
    shows: L('قواعد العمل مطبقة داخل النظام في كل مرحلة، وليست متروكة للالتزام الشخصي.', 'The rules of the work are applied by the system at every phase, not left to personal discipline.'),
    point: ['css:[data-guide="cycle-phase-release"]', 'css:[data-guide="cycle-phase"]'],
  },
  {
    id: 'cycle-standing', route: '/cycle',
    title: L('ما يقف في المرحلة الآن وعلى من ينتظر', 'What stands at the phase now, and who it waits on'),
    say: L('بجانب وصف المرحلة قائمة [[Standing here now]]: كل وحدة أو أمر يقف فيها، وخطوته الحالية، ومن ينتظره العمل ومنذ متى. المتوقف يظهر أولا مع سببه: إيقاف، أو عدم مطابقة ينتظر القرار، أو نقص مواد بلا موعد.', 'Beside the description is the list [[Standing here now]]: every unit or order at the phase, its current step, who the work waits on and since when. What is stopped comes first, with its reason: a hold, a nonconformance waiting for a decision, or a shortage with no date.'),
    do: [
      L('اضغط مرحلة [[Manufacturing]]: تظهر وحداتها في [[Standing here now]].', 'Click the phase [[Manufacturing]]: its units appear in [[Standing here now]].'),
      L('اقرأ أول سطر: وحدة عليها تقرير عدم مطابقة ينتظر قرار مدير الجودة.', 'Read the first line: a unit with a nonconformance report that waits for the quality manager\'s decision.'),
      L('اضغط [[Open screen]] في أي سطر للانتقال إلى الشاشة التي يُنفَّذ منها العمل.', 'Press [[Open screen]] on any line to go to the screen where the work is done.'),
    ],
    shows: L('لكل عمل متوقف اسم من ينتظره، فلا يبقى شيء معلقا بلا صاحب.', 'Every piece of waiting work names who it waits on, so nothing stays pending without an owner.'),
    point: ['css:[data-guide="cycle-phase-build"]'],
  },
  {
    id: 'cycle-durations', route: '/cycle',
    title: L('كم تستغرق الدورة', 'How long the cycle takes'),
    say: L('بطاقة [[How long the cycle takes]] تعرض وسيط الأيام لكل جزء من الدورة، محسوبا من أزمنة الخطوات الفعلية للوحدات التي شُحنت في آخر 90 يوما. الوسيط هو الوحدة التي في المنتصف: نصف الوحدات أسرع منها ونصفها أبطأ.', 'The card [[How long the cycle takes]] shows the median days of each part of the cycle, counted from the real step times of the units shipped in the last 90 days. The median is the unit in the middle: half took less, half took more.'),
    do: [
      L('انزل إلى بطاقة [[How long the cycle takes]].', 'Scroll down to the card [[How long the cycle takes]].'),
      L('اقرأ الشريط الملوّن: أطول جزء فيه التصنيع، ثم ملف البيانات والتعبئة والشحن.', 'Read the coloured bar: its longest part is manufacturing, then the data book, packing and shipping.'),
    ],
    shows: L('زمن الدورة رقم مقاس من سجلات المصنع نفسه، وليس تقديرا.', 'The cycle time is measured from the plant\'s own records, not estimated.'),
    point: ['css:[data-guide="cycle-durations"]'],
  },
  {
    id: 'cycle-follow', route: '/cycle',
    title: L('تتبّع جوب واحد على الدورة', 'Following one job through the cycle'),
    say: L('زر التتبّع في أعلى الشاشة يفتح مسار جوب قيد العمل: مراحله بالترتيب، وأين تقف كل وحدة منه، وما الذي ينتظره وعلى من. هكذا تنتقل من صورة المصنع كله إلى قصة جوب واحد.', 'The follow button at the top opens the journey of a job in work: its stages in order, where each of its units stands, what it waits for and on whom. This is how you move from the picture of the whole plant to the story of one job.'),
    do: [
      L('اضغط زر تتبّع الجوب في أعلى الشاشة.', 'Press the follow-job button at the top of the screen.'),
      L('في صفحة المسار اقرأ المراحل من البداية إلى الشحن وموضع كل وحدة.', 'On the journey page read the stages from the start to shipping and where each unit stands.'),
      L('ارجع إلى [[nav:Work cycle]] لصورة المصنع كله.', 'Go back to [[nav:Work cycle]] for the picture of the whole plant.'),
    ],
    shows: L('من الصورة العامة إلى تفاصيل جوب واحد بضغطة، والبيانات هي نفسها.', 'From the overall picture to the detail of one job in one click, on the same data.'),
    point: ['css:[data-guide="cycle-follow"]'],
  },
];

// ─────────────────────────────────────────────────── how work orders are scheduled
export const PLAN: GuideStep[] = [
  {
    id: 'sched-method', route: '/schedule',
    title: L('طريقة الجدولة: سبع قواعد معلنة', 'How the plan is built: seven stated rules'),
    say: L('الجدولة هنا بالطاقة المحدودة: كل خطوة توضع على محطة فعلية، في ساعات عمل فعلية، ومع أشخاص فعليين. زر [[How the plan is built]] يعرض القواعد السبع التي يبني بها النظام الخطة:', 'Scheduling here is finite-capacity: every step is placed on a real station, in real working hours, with real people. The button [[How the plan is built]] shows the seven rules the system builds the plan with:'),
    points: [
      L('ما الذي يُحمَّل: كل وحدة عليها عمل مفتوح وكل وحدة لأمر لم يصدر بعد، خطوة بخطوة وبزمنها القياسي.', 'What is loaded: every unit with open work and every unit of an order still to be released, step by step at its standard time.'),
      L('بأي تسلسل: العمل الجاري، ثم الأوامر الصادرة، ثم أولوية الأمر، ثم تاريخ استحقاقه.', 'In which sequence: work in hand, then released orders, then the priority of the order, then its due date.'),
      L('على أي محطة: أول محطة تفرغ من النوع الذي تطلبه الخطوة.', 'On which station: the first station to be free of the kind the step asks for.'),
      L('في أي ساعات: ورديات القسم واستراحته وعطلته والوقت الإضافي المخطط.', 'In which hours: the shifts of the department, its break, its days off and the planned overtime.'),
      L('مع أي أشخاص: شخص مؤهل في الوردية لكل خطوة تطلب مهارة، وإلا تنتظر الخطوة.', 'With which people: one qualified person on shift for every step that asks for a skill, else the step waits.'),
      L('ما يقرره المخطِّط: الأولوية والتواريخ والإصدار والتثبيت على جانت والوقت الإضافي وتسلسل التحميل.', 'What the planner decides: priority, dates, release, a pin on the Gantt, overtime and the loading sequence.'),
      L('متى يُعاد الحساب: عند كل قراءة، من حالة الأرضية في تلك اللحظة.', 'When it is recalculated: on every read, from the floor as it is at that moment.'),
    ],
    do: [
      L('اضغط [[How the plan is built]] واقرأ القواعد السبع.', 'Press [[How the plan is built]] and read the seven rules.'),
      L('أغلق النافذة للعودة إلى الجدول.', 'Close the window to return to the schedule.'),
    ],
    shows: L('الخطة ليست صندوقا مغلقا: قواعدها مكتوبة أمام من يستخدمها.', 'The plan is not a black box: its rules are written in front of the people who use it.'),
    point: ['text:How the plan is built'],
  },
  {
    id: 'sched-why', route: '/schedule',
    title: L('لماذا هذه الخطوة في هذا الوقت', 'Why this step is at this time'),
    say: L('كل شريط على جانت خطوة لوحدة على محطة. الضغط عليه يفتح بطاقته: [[When]]، [[Why at this time]]، [[Where]]، [[The order]]. النظام يذكر السبب بنفسه: انتهاء الخطوة السابقة، أو تفرغ المحطة، أو تفرغ شخص مؤهل، أو وصول المواد.', 'Every bar on the Gantt is a step of a unit on a station. Clicking it opens its card: [[When]], [[Why at this time]], [[Where]], [[The order]]. The system gives the reason itself: the step before it ends, the station is free, a qualified person is free, or the material arrives.'),
    do: [
      L('اضغط أي شريط في [[Stations and crews]].', 'Click any bar in [[Stations and crews]].'),
      L('اقرأ [[Why at this time]]، ثم [[Open traveler]] يفتح بطاقة مسار الوحدة.', 'Read [[Why at this time]]; [[Open traveler]] then opens the traveler of the unit.'),
    ],
    shows: L('لكل موعد في الخطة سبب يمكن قراءته.', 'Every date in the plan has a reason you can read.'),
    note: L('المخطِّط يثبّت الخطوة في وقت آخر بسحب شريطها، والخطوات بعدها تتحرك معها.', 'The planner pins a step to another time by dragging its bar, and the steps after it move with it.'),
  },
  {
    id: 'sched-orders', route: '/schedule',
    title: L('الأوامر: الانتهاء المتوقع مقابل تاريخ الاستحقاق', 'Orders: projected finish against due date'),
    say: L('تحت الجدول قائمة [[Orders: projected finish against due date]]: لكل أمر تاريخ انتهائه حسب الخطة وهامشه بالأيام، والمتأخر بالأحمر. تاريخ الاستحقاق هو موعد اختبار القبول إن وجد، وإلا الانتهاء المخطط. وبجانبها حمل كل منطقة في أيام العمل القادمة.', 'Under the schedule is the list [[Orders: projected finish against due date]]: for every order its finish by the plan and its margin in days, with late ones in red. The due date is the FAT date where there is one, else the planned end. Beside it is the load of every area over the coming working days.'),
    do: [
      L('اقرأ بطاقة [[Late orders]] في أعلى الشاشة.', 'Read the tile [[Late orders]] at the top of the screen.'),
      L('انزل إلى [[Orders: projected finish against due date]] واقرأ الأوامر المتأخرة وهامش كل أمر.', 'Scroll to [[Orders: projected finish against due date]] and read the late orders and the margin of each order.'),
    ],
    shows: L('التأخير يظهر قبل أن يحدث، ومعه الأمر والمنطقة التي تسببه.', 'A delay shows before it happens, with the order and the area behind it.'),
  },
];

// ─────────────────────────────────────────────────────────────── auto-schedule
export const AUTO: GuideStep[] = [
  {
    id: 'auto-open', route: '/schedule',
    title: L('الجدولة الذاتية: النظام يقترح تسلسلا أفضل', 'Auto-schedule: the system proposes a better sequence'),
    say: L('زر [[Auto-schedule]] يجعل المجدول يجرب تسلسلات تحميل أخرى للأوامر المفتوحة، ويقيس كل تسلسل على الخطة الفعلية نفسها: المحطات والتقاويم والأشخاص والتوقفات. ثم يعرض النتيجة قبل وبعد في أربع بطاقات.', 'The button [[Auto-schedule]] makes the scheduler try other loading sequences of the open orders and measure each one on the real plan itself: stations, calendars, people and stops. It then shows the result before and after on four cards.'),
    do: [
      L('اضغط [[Auto-schedule]] وانتظر لحظة حتى يكتمل القياس.', 'Press [[Auto-schedule]] and wait a moment for the measuring to end.'),
      L('اقرأ العنوان، ثم البطاقات: [[Late orders]]، [[Days late, all orders]]، [[Smallest margin]]، [[Last unit finishes]].', 'Read the headline, then the cards: [[Late orders]], [[Days late, all orders]], [[Smallest margin]], [[Last unit finishes]].'),
    ],
    shows: L('النظام لا يكتفي بعرض التأخير: يبحث بنفسه عن ترتيب يزيله ويقيس أثره.', 'The system does not only show the delay: it looks for a sequence that removes it and measures the effect.'),
    point: ['css:[data-guide="auto-schedule"]'],
  },
  {
    id: 'auto-rules', route: '/schedule',
    title: L('القواعد المقاسة والتسلسل المقترح', 'The rules measured and the proposed sequence'),
    say: L('في النافذة جدولان. [[Rules measured]] يعرض كل قاعدة ترتيب جرّبها المجدول ونتيجتها، وفي آخره سطر [[The proposed sequence]] بنتيجته وعليه علامة [[Chosen]]. و[[Proposed loading sequence]] يعرض كل أمر بموضعه الحالي والمقترح وتاريخ انتهائه قبل وبعد. لا يتغير في الخطة إلا مواضع الأوامر.', 'The window holds two tables. [[Rules measured]] lists every dispatching rule the scheduler tried with its result, and ends with the row [[The proposed sequence]], with its own result and the mark [[Chosen]]. [[Proposed loading sequence]] lists every order with its place now, its proposed place and its finish before and after. Nothing changes in the plan but the places of the orders.'),
    do: [
      L('في [[Rules measured]] قارن القواعد، ثم اقرأ السطر الأخير [[The proposed sequence]] وعليه علامة [[Chosen]].', 'In [[Rules measured]] compare the rules, then read the last row, [[The proposed sequence]], marked [[Chosen]].'),
      L('في [[Proposed loading sequence]] اقرأ الأوامر التي تغيّر موضعها وتاريخ انتهاء كل منها قبل وبعد.', 'In [[Proposed loading sequence]] read the orders that change place and the finish of each before and after.'),
    ],
    shows: L('الاقتراح مكشوف بأرقامه: ماذا تعطي كل قاعدة، وأي أمر يتحرك، وماذا يكسب.', 'The proposal is open with its numbers: what each rule gives, which order moves and what it gains.'),
    point: ['text:Rules measured', 'css:[data-guide="auto-schedule"]'],
  },
  {
    id: 'auto-approve', route: '/schedule',
    title: L('المخطِّط يعتمد، والخطة تتبع', 'The planner approves, and the plan follows'),
    say: L('النظام يقترح والمخطِّط يقرر. [[Approve the sequence]] يحمّل الأوامر بالتسلسل المقترح من تلك اللحظة، ويُسجَّل الاعتماد باسم المخطِّط في سجل التدقيق. و[[Leave the plan as it is]] يغلق النافذة دون أي تغيير.', 'The system proposes and the planner decides. [[Approve the sequence]] loads the orders in the proposed sequence from that moment, and the approval is written to the audit trail in the planner\'s name. [[Leave the plan as it is]] closes the window with no change.'),
    do: [
      L('اضغط [[Approve the sequence]].', 'Press [[Approve the sequence]].'),
      L('اقرأ بطاقة [[Late orders]] في أعلى الجدول بعد إعادة الحساب.', 'Read the tile [[Late orders]] at the top of the schedule after it recalculates.'),
      L('شريط [[Loading sequence]] يعرض الآن [[Approved from auto-schedule]] مع اسم من اعتمد ومتى.', 'The strip [[Loading sequence]] now reads [[Approved from auto-schedule]], with who approved and when.'),
    ],
    shows: L('القرار يبقى للإنسان، ومسجل باسمه.', 'The decision stays with a person, and is recorded in their name.'),
    note: L('الاعتماد يغيّر تسلسل التحميل فقط، ويمكن الرجوع عنه في أي وقت.', 'Approval changes the loading sequence only, and can be undone at any time.'),
    point: ['text:Approve the sequence', 'css:[data-guide="auto-schedule"]'],
  },
  {
    id: 'auto-back', route: '/schedule',
    title: L('الرجوع إلى القاعدة القياسية', 'Back to the standard rule'),
    say: L('التسلسل المعتمد يبقى ساريا حتى يقرر المخطِّط غير ذلك، وأي أمر جديد يدخل بعده يأخذ مكانه بالقاعدة القياسية بين الأوامر المرتبة. و[[Back to the standard rule]] يعيد التحميل إلى القاعدة: العمل الجاري، ثم الأولوية، ثم تاريخ الاستحقاق.', 'The approved sequence stays in force until the planner decides otherwise, and a new order that comes in after it takes its place by the standard rule among the ranked orders. [[Back to the standard rule]] returns the loading to the rule: work in hand, then priority, then due date.'),
    do: [
      L('اضغط [[Auto-schedule]] مرة أخرى: النافذة تذكر أن التسلسل الحالي معتمد ومن اعتمده.', 'Press [[Auto-schedule]] again: the window says the sequence in use is an approved one, and who approved it.'),
      L('اضغط [[Back to the standard rule]] للعودة إلى القاعدة القياسية.', 'Press [[Back to the standard rule]] to return to the standard rule.'),
    ],
    shows: L('الجدولة الذاتية أداة في يد المخطِّط: يعتمدها ويتراجع عنها متى شاء.', 'Auto-schedule is a tool in the planner\'s hands: approved and undone at will.'),
    point: ['text:Back to the standard rule', 'css:[data-guide="auto-schedule"]'],
  },
];

// ─────────────────────────────────────── quality: what waits, and the root cause
export const QUALITY_NOW: GuideStep[] = [
  {
    id: 'quality-waiting', route: '/quality',
    title: L('ما ينتظر قرار الجودة الآن', 'What waits for a quality decision now'),
    say: L('قائمة [[Waiting]] ترتب ما ينتظر الجودة بالأقدم أولا. فيها تقريرا عدم مطابقة ينتظران القرار: خدش في دهان باب وحدة ظهر أثناء التصنيع، وكسر في مانعات صواعق من مورّد ظهر في فحص الوارد. كل تقرير يحمل العيب ومصدره، والقرار فيه يُوقَّع إلكترونيا.', 'The list [[Waiting]] puts what waits on quality in order, oldest first. Two nonconformance reports wait for a decision: a paint scratch on a unit door found during manufacturing, and cracked surge arresters from a supplier found at incoming inspection. Each report carries the defect and its source, and its decision is signed electronically.'),
    do: [
      L('في [[Waiting]] اقرأ التقريرين: أحدهما على وحدة والآخر على صنف وارد.', 'In [[Waiting]] read the two reports: one on a unit, the other on an incoming item.'),
      L('افتح تقرير خدش الدهان واقرأ العيب وخيارات القرار.', 'Open the paint scratch report and read the defect and the disposition choices.'),
      L('ارجع إلى [[nav:Quality control centre]] وافتح تبويب [[Incoming inspection]] لرؤية الدفعات التي تنتظر الفحص.', 'Go back to [[nav:Quality control centre]] and open the tab [[Incoming inspection]] to see the lots that wait for inspection.'),
    ],
    shows: L('العيب يُمسك حيث يظهر، في الوارد أو أثناء التصنيع، ويبقى ظاهرا حتى يُتخذ فيه قرار.', 'A defect is caught where it appears, at receiving or during manufacturing, and stays visible until a decision is taken on it.'),
    point: ['text:Waiting', 'text:NCRs'],
  },
  {
    id: 'capa', route: '/quality',
    title: L('الإجراء التصحيحي والوقائي: من العيب إلى سببه', 'Corrective and preventive action: from the defect to its cause'),
    say: L('حين يتكرر عيب يُفتح له إجراء تصحيحي ووقائي يربط التقارير المتشابهة بسبب جذري واحد. المثال هنا فشل متكرر في ربط العزم يعود إلى مفتاح عزم واحد. الصفحة تسير في ثلاث خطوات: [[Problem and root cause]]، ثم [[Actions]] ولكل إجراء مسؤول وموعد، ثم [[Check that it worked, and close]].', 'When a defect comes back, a corrective and preventive action is opened that ties the like reports to one root cause. The example here is repeated torque failures traced to one torque wrench. The page goes in three steps: [[Problem and root cause]], then [[Actions]], each with an owner and a date, then [[Check that it worked, and close]].'),
    do: [
      L('افتح تبويب [[CAPA]] ثم افتح الإجراء الذي في العمل.', 'Open the tab [[CAPA]], then open the action plan in work.'),
      L('اقرأ [[Problem and root cause]] ثم [[Actions]]: إجراء منجز وإجراء ما زال مفتوحا.', 'Read [[Problem and root cause]], then [[Actions]]: one action done and one still open.'),
      L('في آخر الصفحة [[History]] يسجل كل تغيير باسم صاحبه ووقته.', 'At the end of the page, [[History]] records every change with its author and time.'),
    ],
    shows: L('الجودة لا تقف عند إغلاق التقرير: تتابع السبب حتى يثبت أن العلاج نجح.', 'Quality does not stop at closing the report: it follows the cause until the cure is proven to work.'),
    point: ['text:CAPA'],
  },
];

// ─────────────────────────────────────────────── quality analysis and AI vision
export const QUALITY_ANALYSIS: GuideStep[] = [
  {
    id: 'qa-figures', route: '/quality/analytics',
    title: L('تحليل الجودة: خمسة أرقام تلخص الأداء', 'Quality analysis: five figures that sum up performance'),
    say: L('شاشة [[nav:Quality analysis]] تحوّل سجلات الفحص إلى مؤشرات: [[Rolled first-pass yield]]، [[Defects per million opportunities]] ومستوى سيجما، [[NCRs raised]]، [[Cost of poor quality]]، [[Torque capability, Cpk]]. وزر [[How it is counted]] يعرض معادلة كل رقم ومن أين تُقرأ بياناته.', 'The screen [[nav:Quality analysis]] turns the inspection records into indicators: [[Rolled first-pass yield]], [[Defects per million opportunities]] with the sigma level, [[NCRs raised]], [[Cost of poor quality]], [[Torque capability, Cpk]]. The button [[How it is counted]] shows the formula of every figure and where its data is read from.'),
    do: [
      L('من القائمة افتح [[nav:Quality analysis]].', 'From the menu open [[nav:Quality analysis]].'),
      L('اقرأ الأرقام الخمسة، ثم اضغط [[How it is counted]].', 'Read the five figures, then press [[How it is counted]].'),
      L('انظر [[Week by week]] و[[Right first time, by kind of check]].', 'Look at [[Week by week]] and [[Right first time, by kind of check]].'),
    ],
    shows: L('مؤشرات الجودة محسوبة من فحوص التنفيذ نفسها، ومعادلة كل رقم معلنة.', 'The quality indicators are counted from the checks of the work itself, and the formula of every figure is stated.'),
    point: ['nav:/quality/analytics', 'css:[data-guide="quality-figures"]'],
  },
  {
    id: 'qa-pareto', route: '/quality/analytics',
    title: L('باريتو: القلة التي تصنع أغلب المشكلات', 'Pareto: the few causes behind most problems'),
    say: L('[[What goes wrong most (Pareto)]] يرتب أسباب عدم المطابقة من الأكثر إلى الأقل مع النسبة المتراكمة. الأسباب القليلة الأولى تصنع معظم الحالات، ومنها يبدأ التحسين.', '[[What goes wrong most (Pareto)]] ranks the causes of nonconformance from the most frequent down, with the running share. The first few causes make most of the cases, and improvement starts with them.'),
    do: [
      L('انزل إلى [[What goes wrong most (Pareto)]] واقرأ أول عمودين والخط المتراكم.', 'Scroll to [[What goes wrong most (Pareto)]] and read the first two bars and the cumulative line.'),
    ],
    shows: L('النظام يوجّه جهد التحسين إلى حيث يعطي أكبر أثر.', 'The system points the improvement effort to where it pays most.'),
    point: ['css:[data-guide="quality-pareto"]'],
  },
  {
    id: 'qa-cpk', route: '/quality/analytics',
    title: L('قدرة العملية: هل ربط العزم تحت السيطرة؟', 'Process capability: is torque tightening under control?'),
    say: L('[[Is torque a capable process?]] يحسب Cp و Cpk لقراءات العزم لكل مفتاح مقابل حدود السماحية، ويحكم إن كانت العملية قادرة. و[[Control chart of the last readings]] يرسم القراءات مع حدود التحكم، فيظهر المفتاح الذي ينحرف قبل أن يتحول انحرافه إلى عيوب.', '[[Is torque a capable process?]] computes Cp and Cpk of the torque readings of every wrench against the tolerance limits, and says whether the process is capable. [[Control chart of the last readings]] draws the readings with their control limits, so a wrench that drifts shows before the drift turns into defects.'),
    do: [
      L('انزل إلى [[Is torque a capable process?]] واقرأ الحكم وقيمة Cpk لكل مفتاح.', 'Scroll to [[Is torque a capable process?]] and read the verdict and the Cpk of every wrench.'),
      L('انظر [[Control chart of the last readings]] وحدود التحكم فيها.', 'Look at [[Control chart of the last readings]] and its control limits.'),
    ],
    shows: L('التحليل الإحصائي للعملية يعمل على قراءات تُسجَّل أثناء التنفيذ، دون إدخال إضافي.', 'Statistical process analysis runs on readings taken during the work, with no extra data entry.'),
    point: ['css:[data-guide="quality-cpk"]'],
  },
  {
    id: 'qa-cost', route: '/quality/analytics',
    title: L('تكلفة عدم الجودة بأسعار المصنع نفسه', 'The cost of poor quality, at the plant\'s own rates'),
    say: L('[[Cost of poor quality]] تجمع ساعات إعادة العمل والمواد المستبعدة وتحوّلها إلى مبلغ بأسعار يحددها المصنع: سعر ساعة إعادة العمل وسعر كيلو النحاس. زر [[Change the rates]] يفتح هذين السعرين لمن يملك الصلاحية.', '[[Cost of poor quality]] adds up the rework hours and the scrapped material and turns them into money at rates the plant sets: the price of a rework hour and of a kilogram of copper. The button [[Change the rates]] opens the two rates to those with the right.'),
    do: [
      L('انزل إلى [[Cost of poor quality]] واقرأ المبلغ ومكوناته.', 'Scroll to [[Cost of poor quality]] and read the amount and its parts.'),
      L('اضغط [[Change the rates]] لرؤية السعرين، ثم أغلق النافذة.', 'Press [[Change the rates]] to see the two rates, then close the window.'),
    ],
    shows: L('الجودة تُقاس بالمال أيضا، وبأسعار يملكها المصنع.', 'Quality is measured in money too, at rates the plant owns.'),
    point: ['css:[data-guide="quality-rates"]'],
  },
  {
    id: 'vision', route: '/vision',
    title: L('الرؤية بالذكاء الاصطناعي: الكاميرا تفحص والإنسان يقرر', 'AI vision: the camera inspects, a person decides'),
    say: L('كاميرات الفحص تقارن ما تراه بما يجب أن يكون: الأجهزة في أماكنها وعلامات الأسلاك. كل فحص يظهر في [[Inspections]] بنتيجته ونسبة الثقة لكل ملاحظة ومقطع الكاميرا. والملاحظة لا تصبح عدم مطابقة إلا إذا أكدها شخص: [[Confirm defect]] أو [[Not a defect]].', 'Inspection cameras compare what they see with what should be there: devices in place, wire markers. Every inspection appears in [[Inspections]] with its result, the confidence of each finding and the camera clip. A finding becomes a nonconformance only when a person confirms it: [[Confirm defect]] or [[Not a defect]].'),
    do: [
      L('من القائمة افتح [[nav:AI vision]].', 'From the menu open [[nav:AI vision]].'),
      L('في [[Inspections]] اختر الفحص الذي ينتظر المراجعة واقرأ [[Findings]] ونسبة الثقة لكل منها.', 'In [[Inspections]] pick the inspection that waits for review and read [[Findings]] and the confidence of each.'),
      L('اضغط [[Clip]] لمشاهدة مقطع الكاميرا المرتبط بالفحص.', 'Press [[Clip]] to watch the camera clip tied to the inspection.'),
    ],
    shows: L('الذكاء الاصطناعي يلفت النظر، والقرار وتوقيعه لمسؤول الجودة.', 'AI raises the flag; the decision and its signature belong to quality.'),
    note: L('تأكيد العيب يفتح تقرير عدم مطابقة ويوقف الوحدة فورا.', 'Confirming a defect opens a nonconformance report and holds the unit at once.'),
    point: ['css:[data-guide="clip-open"]', 'nav:/vision'],
  },
];

// ─────────────────────────────────────────────── the report centre and its export
export const REPORTS: GuideStep[] = [
  {
    id: 'reports', route: '/reports',
    title: L('مركز التقارير: كل تقرير وثيقة جاهزة', 'The report centre: every report a ready document'),
    say: L('[[Report centre]] يجمع تقارير المصنع في فهرس واحد مرتب حسب دوريتها: [[Daily]]، [[Weekly]]، [[Monthly]]، [[On demand]]. فيه الإنتاج والتوقفات والفعالية الكلية والمواد والجودة والتسليم. وكل تقرير يُفتح وثيقة A4 بترويسة المصنع والفترة ومن أصدره ومتى، ثم الأرقام والرسم والجدول والإجمالي.', 'The [[Report centre]] gathers the plant\'s reports in one catalogue ordered by how often they run: [[Daily]], [[Weekly]], [[Monthly]], [[On demand]]. It covers production, downtime, OEE, material, quality and delivery. Every report opens as an A4 document with the plant header, the period, who produced it and when, then the figures, the chart, the table and the total.'),
    do: [
      L('من القائمة افتح [[nav:Reports]].', 'From the menu open [[nav:Reports]].'),
      L('تصفّح الفهرس، أو اكتب في [[Find a report]].', 'Browse the catalogue, or type in [[Find a report]].'),
      L('افتح «ملخص الإنتاج الأسبوعي» من [[Weekly]].', 'Open "Weekly Production Summary" under [[Weekly]].'),
    ],
    shows: L('التقرير يخرج من بيانات التنفيذ مباشرة، دون تجميع يدوي.', 'A report comes straight from the execution data, with no manual gathering.'),
    point: ['nav:/reports'],
  },
  {
    id: 'report-period', route: '/reports',
    title: L('الفترة تتغير والوثيقة تُعاد في لحظتها', 'Change the period and the document is rebuilt at once'),
    say: L('لكل تقرير فترته المعتادة، وتتغير بضغطة: [[Usual period]]، [[This week]]، [[This month]]، [[Last 30 days]]، أو [[Other dates]] لأي تاريخين. الوثيقة تُعاد من السجلات في لحظتها، فالتقرير نفسه يخدم اجتماع الصباح ومراجعة الشهر.', 'Every report has its usual period, and it changes in one click: [[Usual period]], [[This week]], [[This month]], [[Last 30 days]], or [[Other dates]] for any two dates. The document is rebuilt from the records at once, so the same report serves the morning meeting and the monthly review.'),
    do: [
      L('اضغط [[Last 30 days]] ولاحظ تغير الفترة في ترويسة الوثيقة وأرقامها.', 'Press [[Last 30 days]] and watch the period in the document header and its figures change.'),
      L('افتح «ملخص أداء الجودة» من [[Monthly]]: الترويسة نفسها والمحتوى مختلف.', 'Open "Quality Performance Summary" under [[Monthly]]: the same header, another content.'),
    ],
    shows: L('شكل واحد احترافي لكل التقارير، والفترة يختارها القارئ.', 'One professional layout for every report, and the reader picks the period.'),
    point: ['text:Last 30 days'],
  },
  {
    id: 'report-export', route: '/reports',
    title: L('التصدير: PDF و Excel و CSV والطباعة', 'Export: PDF, Excel, CSV and print'),
    say: L('التقرير يخرج بأربع طرق من الأزرار أعلى الوثيقة. PDF بشكل الوثيقة نفسه للإرسال والأرشفة. و[[Excel]] ملف منسق بترويسته وأعمدته، أرقامه أرقام وتواريخه تواريخ، وفيه صف الإجمالي. و CSV للأنظمة الأخرى. و[[Print]] للطباعة على A4.', 'A report leaves in four ways from the buttons above the document. PDF keeps the look of the document, for sending and archiving. [[Excel]] is a formatted workbook with its header and columns, real numbers and real dates, and the total row. CSV is for other systems. [[Print]] prints to A4.'),
    do: [
      L('اضغط زر PDF: يُحفظ ملف بشكل الوثيقة التي على الشاشة.', 'Press the PDF button: a file with the look of the document on screen is saved.'),
      L('اضغط [[Excel]] وافتح الملف: الأرقام أرقام والتواريخ تواريخ.', 'Press [[Excel]] and open the file: numbers are numbers and dates are dates.'),
      L('اضغط [[Print]] لمعاينة الطباعة.', 'Press [[Print]] for the print preview.'),
    ],
    shows: L('تقرير احترافي جاهز للإدارة والعميل في ثوان.', 'A professional report, ready for management and the customer in seconds.'),
    point: ['css:[data-guide="report-pdf"]'],
  },
];

// ─────────────────────────────────────────────────────────────── video export
export const VIDEO: GuideStep[] = [
  {
    id: 'twin-record', route: '/twin',
    title: L('تسجيل فيديو من التوأم الرقمي', 'Recording a video of the digital twin'),
    say: L('زر [[Record video]] يسجل ما يعرضه النموذج ثلاثي الأبعاد في ملف فيديو MP4 يُحفظ على جهازك مباشرة، وعليه شريط باسم المصنع واليوم والساعة. تختار [[Picture size]] وهل يكون [[With the labels]]، ثم تبدأ. و[[Save a picture]] يحفظ لقطة ثابتة بالطريقة نفسها.', 'The button [[Record video]] records what the 3D model shows into an MP4 video file saved straight to your computer, under a band with the plant, the day and the hour. You choose the [[Picture size]] and whether it is [[With the labels]], then start. [[Save a picture]] keeps a still the same way.'),
    do: [
      L('من القائمة افتح [[nav:Digital twin]] ثم اضغط [[Record video]].', 'From the menu open [[nav:Digital twin]], then press [[Record video]].'),
      L('اختر [[What is on screen, until I stop]] واضغط [[Start recording]].', 'Choose [[What is on screen, until I stop]] and press [[Start recording]].'),
      L('حرّك النموذج أو ادخل منطقة، ثم أوقف التسجيل من شريطه: يُحفظ الملف.', 'Move the model or enter an area, then stop from the recording bar: the file is saved.'),
    ],
    shows: L('أي مشهد من المصنع يتحول إلى فيديو يُرسل أو يُعرض في اجتماع، دون برامج إضافية.', 'Any view of the plant becomes a video to send or show in a meeting, with no extra software.'),
    note: L('التسجيل يتم داخل المتصفح، ولا يخرج الفيديو من جهازك إلا إذا أرسلته أنت.', 'Recording happens in the browser; the video leaves your computer only if you send it.'),
    point: ['css:[data-guide="twin-record"]', 'nav:/twin'],
  },
  {
    id: 'twin-record-day', route: '/twin',
    title: L('فيديو ليوم كامل أو للأيام القادمة', 'A video of a whole day, or of the days ahead'),
    say: L('مع [[Replay]] يعيد التوأم عرض يوم مضى كما حدث، ومع [[Forecast]] يعرض الأيام القادمة كما يتوقعها النظام. في الحالتين يضيف [[Record video]] خيارا آخر: تسجيل المدة كلها من بدايتها إلى نهايتها بضغطة واحدة، فيخرج فيديو قصير يلخص يوم إنتاج كاملا أو خطة الأيام القادمة.', 'With [[Replay]] the twin plays a past day back as it happened, and with [[Forecast]] it plays the days ahead as the system expects them. In both, [[Record video]] offers one more choice: record the whole span from its start to its end in one click, which gives a short video that sums up a whole production day or the plan of the days ahead.'),
    do: [
      L('اضغط [[Replay]] واختر يوما.', 'Press [[Replay]] and pick a day.'),
      L('اضغط [[Record video]] واختر [[The replayed day, from its start to its end]]، ثم [[Start recording]].', 'Press [[Record video]], choose [[The replayed day, from its start to its end]], then [[Start recording]].'),
      L('انتظر حتى ينتهي العرض: يتوقف التسجيل ويُحفظ الفيديو تلقائيا.', 'Wait for the playback to end: the recording stops and the video is saved by itself.'),
    ],
    shows: L('يوم إنتاج كامل في فيديو قصير للإدارة أو للعميل.', 'A whole production day in a short video, for management or for the customer.'),
    point: ['text:Replay', 'css:[data-guide="twin-record"]'],
  },
  {
    id: 'clip-watch', route: '/safety', account: 'hse.officer',
    title: L('مقطع الكاميرا المرتبط بتنبيه سلامة', 'The camera clip tied to a safety alert'),
    say: L('كاميرات السلامة تراقب المناطق المحظورة ومعدات الوقاية. كل تنبيه في تبويب [[Alerts]] يحمل مقطع الكاميرا الذي سجّل الحدث. زر [[Clip]] يفتحه مع بياناته: [[Camera]]، [[Time of the event]]، [[Length]]، ومدة حفظه حسب سياسة الكاميرا. والمشاهدة نفسها تُسجَّل في سجل التدقيق.', 'Safety cameras watch the restricted zones and protective equipment. Every alert on the tab [[Alerts]] carries the camera clip that recorded the event. The button [[Clip]] opens it with its facts: [[Camera]], [[Time of the event]], [[Length]], and how long it is kept by the policy of the camera. Watching it is itself written to the audit trail.'),
    do: [
      L('من القائمة افتح [[nav:Permits, LOTO & alerts]] ثم تبويب [[Alerts]].', 'From the menu open [[nav:Permits, LOTO & alerts]], then the tab [[Alerts]].'),
      L('في عمود [[Camera clip]] اضغط [[Clip]] على أحد التنبيهات.', 'In the column [[Camera clip]] press [[Clip]] on one of the alerts.'),
      L('شغّل المقطع واقرأ بياناته بجانبه.', 'Play the clip and read its facts beside it.'),
    ],
    shows: L('الدليل المصوَّر محفوظ مع الحدث نفسه، ولا يُبحث عنه في نظام آخر.', 'The video evidence is kept with the event itself, not searched for in another system.'),
    note: L('مقاطع بيانات العرض مشاهد مولَّدة بالذكاء الاصطناعي للتوضيح وعليها علامة عيّنة، وليست تصويرا لمصنع حقيقي.', 'The clips of the demo data are scenes made with an AI video generator and marked as samples, not footage of a real plant.'),
    point: ['css:[data-guide="clip-open"]', 'text:Alerts', 'nav:/safety'],
  },
  {
    id: 'clip-export', route: '/safety', account: 'hse.officer',
    title: L('تصدير المقطع فيديو موثقا', 'Exporting the clip as a documented video'),
    say: L('[[Export video]] يخرج المقطع ملف MP4 عليه بيانات الحدث: المصنع والحدث ويومه وساعته في الأعلى، والكاميرا والمنطقة ومن صدّره ومتى في الأسفل. و[[Save a picture]] يحفظ لقطة بالبيانات نفسها. والإخراج لمن يُسأل عن الحدث فقط: مسؤول السلامة لتنبيهات السلامة، والجودة لفحوص الكاميرا، وكل تصدير يُسجَّل باسم صاحبه.', '[[Export video]] takes the clip out as an MP4 file that carries the facts of the event: plant, event, day and hour at the top; camera, area, who exported it and when at the bottom. [[Save a picture]] keeps a still with the same facts. Taking a clip out is only for the people answerable for the event: the safety officer for safety alerts, quality for camera inspections, and every export is recorded with its author.'),
    do: [
      L('في نافذة المقطع اضغط [[Export video]] وانتظر حتى يكتمل عرض المقطع.', 'In the clip window press [[Export video]] and wait until the clip has played through.'),
      L('افتح الملف المحفوظ: بيانات الحدث ظاهرة على الفيديو نفسه.', 'Open the saved file: the facts of the event are on the video itself.'),
      L('اضغط [[Simulate a camera alert (demo)]] ثم [[Send alert]] لتجربة تنبيه جديد بمقطعه.', 'Press [[Simulate a camera alert (demo)]], then [[Send alert]], to try a new alert with its clip.'),
    ],
    shows: L('فيديو جاهز للتحقيق أو للعميل، يحمل هويته ومن أخرجه.', 'A video ready for an investigation or for the customer, carrying its identity and who took it out.'),
    note: L('التصدير يستغرق مدة المقطع نفسها، ولا يحمل صوتا.', 'The export takes as long as the clip itself and carries no sound.'),
    point: ['css:[data-guide="clip-export"]', 'css:[data-guide="clip-open"]', 'text:Alerts'],
  },
];

// ─────────────────────────────────────────────────────────────── the AI centre
export const AI_CENTRE: GuideStep[] = [
  {
    id: 'ai-briefing', route: '/insights',
    title: L('مركز الذكاء الاصطناعي: موجز المصنع', 'The AI centre: the briefing of the plant'),
    say: L('[[nav:AI centre]] يقرأ سجلات المصنع نفسها ويكتب [[Briefing of the plant]] في سطور: كم أمرا يتوقع انتهاءه في موعده، وأي أمر هو الأكثر إلحاحا ولماذا، وأين نقطة الاختناق، وهل يوجد تسلسل تحميل أفضل، وحال الجودة، ومدى دقة هذه التوقعات على تاريخ المصنع.', 'The [[nav:AI centre]] reads the plant\'s own records and writes the [[Briefing of the plant]] in a few lines: how many orders it expects on time, which order is most pressing and why, where the bottleneck is, whether a better loading sequence exists, how quality stands, and how right these forecasts have been on the plant\'s own history.'),
    do: [
      L('من القائمة افتح [[nav:AI centre]].', 'From the menu open [[nav:AI centre]].'),
      L('اقرأ سطور [[Briefing of the plant]] واحدا واحدا: لون النقطة يدل على الأهمية.', 'Read the lines of [[Briefing of the plant]] one by one: the colour of the dot tells the weight.'),
    ],
    shows: L('حالة المصنع في دقيقة، مكتوبة من السجلات كما هي الآن.', 'The state of the plant in a minute, written from the records as they stand now.'),
    point: ['nav:/insights', 'css:[data-guide="ai-briefing"]'],
  },
  {
    id: 'ai-recs', route: '/insights',
    title: L('ما الذي ينبغي فعله، الأهم أولا', 'What to do, most pressing first'),
    say: L('تحت الموجز قائمة [[What to do, most pressing first]]: توصيات مرتبة حسب الإلحاح. كل بطاقة تذكر المحرك الذي أنتجها والأرقام التي بُنيت عليها، وفيها زر يفتح الشاشة التي يُنفَّذ منها الإجراء: الجدولة الذاتية، أو التوقع في التوأم، أو تحليل الجودة، أو الجوب نفسه.', 'Under the briefing is [[What to do, most pressing first]]: recommendations in order of urgency. Each card names the engine that produced it and the figures it rests on, with a button that opens the screen where the action is taken: the auto-schedule, the forecast in the twin, the quality analysis or the job itself.'),
    do: [
      L('اقرأ أول ثلاث بطاقات: الشارة الأولى تدل على موعد الإجراء، والثانية على المحرك.', 'Read the first three cards: the first tag tells when to act, the second names the engine.'),
      L('اضغط الزر في أسفل أي بطاقة: يفتح الشاشة التي يُنفَّذ منها الإجراء.', 'Press the button at the bottom of any card: it opens the screen where the action is taken.'),
    ],
    shows: L('التوصية ليست رأيا: معها دليلها والمكان الذي تُنفَّذ منه.', 'A recommendation is not an opinion: it comes with its evidence and the place to act on it.'),
    point: ['css:[data-guide="ai-recommendations"]'],
  },
  {
    id: 'ai-delivery', route: '/insights',
    title: L('توقع التسليم: احتمال تأخر كل أمر', 'Delivery forecast: the chance each order is late'),
    say: L('التوقع يحاكي الخطة مئات المرات، وفي كل مرة يسحب زمن كل خطوة مما استغرقته فعلا في هذا المصنع. النتيجة في [[Chance of a late delivery, by order]]: لكل أمر تاريخ انتهاء متوقع، وتاريخ آمن يوعد به العميل، ونسبة احتمال تأخره. و[[The limit of the plant]] تسمّي المحطة التي تحدّ المصنع وما يكسبه طاقم إضافي عندها.', 'The forecast simulates the plan hundreds of times, each time drawing the time of every step from what that step really took in this plant. The result is in [[Chance of a late delivery, by order]]: for every order an expected finish, a safe date to promise the customer, and its chance of being late. [[The limit of the plant]] names the station that limits the plant and what one more crew there would win.'),
    do: [
      L('اضغط [[Delivery forecast]] تحت التوصيات.', 'Press [[Delivery forecast]] under the recommendations.'),
      L('اقرأ أول أمر في [[Chance of a late delivery, by order]]: تاريخه المتوقع والآمن ونسبة تأخره.', 'Read the first order in [[Chance of a late delivery, by order]]: its expected and safe dates and its chance of being late.'),
      L('اضغط [[Play it in the twin]] لمشاهدة الأيام القادمة تتحرك على النموذج.', 'Press [[Play it in the twin]] to watch the days ahead move on the model.'),
    ],
    shows: L('موعد التسليم يُعطى باحتمال، لا بتاريخ واحد متفائل.', 'A delivery date comes with a probability, not as one optimistic date.'),
    point: ['css:[data-guide="ai-view-delivery"]'],
  },
  {
    id: 'ai-proof', route: '/insights',
    title: L('الدليل: كم أصاب التوقع من قبل', 'The proof: how right the forecast has been'),
    say: L('[[How right the forecast has been]] يعود إلى لحظات ماضية، ويعيد بناء التوقع مما كان معروفا وقتها، ثم يقارنه بما حدث فعلا للوحدات التي انتهت. يظهر رقمان جنبا إلى جنب: نسبة التوقعات التي أصابت خلال يوم واحد، ونسبة الخطة بالأزمنة القياسية وحدها.', '[[How right the forecast has been]] goes back to past moments, rebuilds the forecast from what was known then, and sets it against what really happened to the units that have since finished. Two figures stand side by side: the share of forecasts that were right within one day, and the share for the plan at standard times alone.'),
    do: [
      L('انزل إلى [[How right the forecast has been]] وقارن الشريطين.', 'Scroll to [[How right the forecast has been]] and compare the two bars.'),
    ],
    shows: L('دقة التوقع رقم مقاس على تاريخ المصنع نفسه، ومعروض مع التوقع.', 'The accuracy of the forecast is a figure measured on the plant\'s own history, shown with the forecast.'),
    point: ['css:[data-guide="ai-forecast-proof"]'],
  },
  {
    id: 'ai-quality', route: '/insights',
    title: L('مخاطر الجودة: الخطوات الأقرب إلى الفشل', 'Quality risk: the steps most likely to fail'),
    say: L('نموذج مخاطر الجودة يتعلم من كل فحص سابق كم مرة فشل من أول مرة، لكل وصلة ونوع دائرة وبند اختبار. ثم يعطي كل خطوة قادمة على الوحدات قيد العمل احتمال فشلها في [[Units and steps most likely to fail the first time]]، فتُراجَع قبل تنفيذها. و[[Torque wrenches: can they hold the tolerance?]] يسمّي المفتاح الذي لا يحافظ على السماحية.', 'The quality risk model learns from every past check how often it failed the first time, for every joint, kind of circuit and test item. It then gives every coming step of the units in work its chance to fail, in [[Units and steps most likely to fail the first time]], so it is reviewed before it is done. [[Torque wrenches: can they hold the tolerance?]] names the wrench that does not hold the tolerance.'),
    do: [
      L('اضغط [[Quality risk]].', 'Press [[Quality risk]].'),
      L('اقرأ أول سطر في [[Units and steps most likely to fail the first time]]: الوحدة والخطوة والاحتمال والسبب الرئيسي.', 'Read the first line in [[Units and steps most likely to fail the first time]]: the unit, the step, the chance and the main reason.'),
      L('اقرأ [[How right the model has been]]: حصة حالات الفشل التي وقعت في الخُمس الأعلى خطرا.', 'Read [[How right the model has been]]: the share of failures that fell in the riskiest fifth.'),
    ],
    shows: L('الجودة تنتقل من اكتشاف العيب إلى توقعه قبل وقوعه.', 'Quality moves from finding a defect to expecting it before it happens.'),
    point: ['css:[data-guide="ai-view-quality"]'],
  },
  {
    id: 'ai-method', route: '/insights',
    title: L('كيف يعمل الذكاء الاصطناعي هنا', 'How the AI works here'),
    say: L('زر [[How the AI works here]] يعرض كل محرك: مما يتعلم، وكيف قيست دقته على هذا المصنع، ولماذا قد يختلف عدّ الخطة عن عدّ التوقع. المحركات كلها تعمل على خادم المصنع ومن سجلاته، ولا يخرج منه أي سجل. وهي تقترح فقط: لا يتغير شيء في الخطة أو على وحدة إلا بإجراء من شخص مسمّى يُحفظ في سجل التدقيق.', 'The button [[How the AI works here]] presents every engine: what it learns from, how its accuracy was measured on this plant, and why the plan and the forecast can count differently. All the engines run on the plant\'s server from its own records, and no record leaves it. They only propose: nothing changes in the plan or on a unit without the action of a named person, kept in the audit trail.'),
    do: [
      L('اضغط [[How the AI works here]] واقرأ المحركات واحدا واحدا.', 'Press [[How the AI works here]] and read the engines one by one.'),
      L('اقرأ البند الأخير: ما الذي لا يفعله الذكاء الاصطناعي.', 'Read the last block: what the AI does not do.'),
    ],
    shows: L('ذكاء اصطناعي مفهوم ومقاس، يعمل داخل المصنع، والقرار فيه للإنسان.', 'AI that is understood and measured, runs inside the plant, and leaves the decision to people.'),
    point: ['css:[data-guide="ai-method"]'],
  },
];

// ─────────────────────────────────────────────────────────── the AI chat assistant
export const ASSISTANT: GuideStep[] = [
  {
    id: 'assistant-ask', route: '/assistant',
    title: L('مساعد المحادثة الذكي: اسأل بكلماتك', 'The AI chat assistant: ask in your own words'),
    say: L('[[nav:AI chat assistant]] يجيب عن سؤال مكتوب بالكلمات العادية، بالعربية أو الإنجليزية. يقرأ من خدمات النظام نفسها التي تقرأ منها الشاشات، وباسم صاحب السؤال: ما لا يفتحه حسابه لا يُقرأ له. أثناء الإجابة يظهر ما يقرؤه، وتحت كل إجابة [[Read from]] تسمّي الشاشات التي قُرئت منها.', 'The [[nav:AI chat assistant]] answers a question typed in plain words, in Arabic or English. It reads from the same services the screens read from, in the name of the person asking: what their account does not open is not read for them. While it answers it shows what it is reading, and under each answer [[Read from]] names the screens it was read from.'),
    do: [
      L('من القائمة افتح [[nav:AI chat assistant]].', 'From the menu open [[nav:AI chat assistant]].'),
      L('اضغط أحد الأسئلة المقترحة، أو اكتب سؤالك واضغط Enter.', 'Press one of the suggested questions, or type your own and press Enter.'),
      L('اضغط اسم الشاشة تحت [[Read from]]: تفتح وعليها الرقم نفسه.', 'Press the screen named under [[Read from]]: it opens with the same figure on it.'),
      L('اكتب سؤالا تاليا في المحادثة نفسها: يُفهم مما سبقه.', 'Type a follow-up question in the same conversation: it is understood from what came before.'),
    ],
    shows: L('سؤال بالكلمات العادية يُجاب من أرقام النظام الحية، ومعه الشاشة التي يُراجَع عليها.', 'A question in plain words, answered from the live figures of the system, with the screen to check it on.'),
    note: L('الإجابة يكتبها نموذج لغوي وقد يخطئ: يُراجَع الرقم على الشاشة المذكورة قبل أي قرار.', 'The answer is written by a language model and can be wrong: check the figure on the named screen before a decision.'),
    point: ['nav:/assistant', 'css:[data-guide="assistant-box"]'],
  },
  {
    id: 'assistant-sent', route: '/assistant',
    title: L('ما الذي يُرسل وما الذي يبقى في المصنع', 'What is sent and what stays in the plant'),
    say: L('هذا الجزء يختلف عن مركز الذكاء الاصطناعي: الإجابة يكتبها نموذج لغوي عند مزوّده، فيذهب إليه السؤال والأرقام التي تُقرأ له. زر [[What is sent]] يذكر ذلك بالتحديد: يُرسل السؤال ودور صاحبه ووقت المصنع والقراءات المطلوبة، وهي ما تعرضه الشاشات نفسها وقد تحمل أسماء أشخاص وعملاء وأوامر. ولا يُرفق اسم السائل بالسؤال، ولا تُرسل كلمات المرور ولا الملفات ولا لقطات الكاميرات ولا ما لا يفتحه حسابه. المساعد يقرأ فقط ولا يغيّر أي سجل. ويعمل بمفتاح المصنع نفسه، وللمصنع أن يوقفه من الإدارة.', 'This part differs from the AI centre: the answer is written by a language model at its provider, so the question and the figures read for it go there. The button [[What is sent]] states it exactly: the question, the role of the asker, the time at the plant and the readings asked for are sent, and the readings are what the screens themselves show, so they can carry names of people, customers and orders. The asker\'s name is not attached to the question, and passwords, files, camera footage and anything their account does not open are not sent. The assistant only reads and changes no record. It works with the plant\'s own key, and the plant can switch it off in Administration.'),
    do: [
      L('اضغط [[What is sent]] واقرأ البنود الأربعة.', 'Press [[What is sent]] and read the four blocks.'),
      L('[[Your conversations]] تحفظ المحادثات لصاحبها وحده، وله أن يحذفها.', '[[Your conversations]] keeps the conversations for their asker alone, who can delete them.'),
    ],
    shows: L('المصنع يعرف بالتحديد ما يخرج منه، والمفتاح بيده.', 'The plant knows exactly what leaves it, and holds the switch.'),
    point: ['css:[data-guide="assistant-sent"]'],
  },
];

// ─────────────────────────────────────────── the focused tour's opening and closing
export const FOCUS_OPENING: GuideStep = {
  id: 'focus-opening', where: 'talk', route: '/',
  title: L('ما تجيب عنه هذه الجولة', 'What this tour answers'),
  say: L('هذه الجولة تجيب عن ثمانية أسئلة على بيانات مصنع واحد، وكل جواب على شاشة حيّة:', 'This tour answers eight questions on the data of one plant, each on a live screen:'),
  points: [
    L('دورة العمل من البداية للنهاية: أين يقف العمل الآن وعلى من ينتظر.', 'The work cycle from start to end: where the work stands now and who it waits on.'),
    L('جدولة أوامر العمل: كيف تُبنى الخطة ولماذا كل خطوة في وقتها.', 'Scheduling the work orders: how the plan is built and why every step is at its time.'),
    L('الجدولة الذاتية: النظام يقترح تسلسلا أفضل والمخطِّط يعتمده.', 'Auto-scheduling: the system proposes a better sequence and the planner approves it.'),
    L('الجودة: ما ينتظر القرار، والسبب الجذري، وتحليل الأداء وتكلفته.', 'Quality: what waits for a decision, the root cause, and the analysis of performance and its cost.'),
    L('التقارير: فهرس واحد لكل تقارير المصنع.', 'Reports: one catalogue for all the plant\'s reports.'),
    L('تصدير التقارير: وثيقة احترافية إلى PDF و Excel و CSV والطباعة.', 'Report export: a professional document to PDF, Excel, CSV and print.'),
    L('تصدير الفيديو: تسجيل التوأم الرقمي، ومقطع الكاميرا المرتبط بتنبيه.', 'Video export: a recording of the digital twin, and the camera clip tied to an alert.'),
    L('الذكاء الاصطناعي: توقع التسليم ومخاطر الجودة والتوصيات مع دليل دقتها، ومساعد محادثة يجيب من أرقام النظام.', 'AI: delivery forecast, quality risk and recommendations with the proof of their accuracy, and a chat assistant that answers from the figures of the system.'),
  ],
  do: [],
  shows: L('ثمانية أسئلة، ونظام واحد، وبيانات واحدة من أول الجولة لآخرها.', 'Eight questions, one system, and the same data from the start of the tour to its end.'),
};

export const FOCUS_CLOSING: GuideStep = {
  id: 'focus-closing', where: 'talk',
  title: L('الخلاصة في ثمانية أسطر', 'The summary in eight lines'),
  say: L('ما عرضته الجولة:', 'What the tour has shown:'),
  points: [
    L('دورة العمل مرسومة حيّة من حزمة الإنتاج حتى الشحن، ولكل عمل متوقف صاحب.', 'The work cycle is drawn live from the production package to shipping, and every piece of waiting work has an owner.'),
    L('الخطة بالطاقة المحدودة وقواعدها معلنة، ولكل موعد فيها سبب.', 'The plan is finite-capacity with stated rules, and every date in it has a reason.'),
    L('الجدولة الذاتية تقترح وتقيس، والمخطِّط يعتمد ويتراجع متى شاء.', 'Auto-schedule proposes and measures; the planner approves and undoes at will.'),
    L('الجودة تمسك العيب حيث يظهر، وتتابع سببه، وتقيس أداءها وتكلفتها.', 'Quality catches the defect where it appears, follows its cause, and measures its performance and cost.'),
    L('كل تقرير وثيقة احترافية من بيانات التنفيذ مباشرة.', 'Every report is a professional document straight from the execution data.'),
    L('التصدير إلى PDF و Excel و CSV والطباعة بضغطة.', 'Export to PDF, Excel, CSV and print in one click.'),
    L('الفيديو يخرج من التوأم الرقمي ومن كاميرات الحدث، موثقا بمن أخرجه.', 'Video comes out of the digital twin and of the event cameras, documented with who took it out.'),
    L('الذكاء الاصطناعي يتوقع ويوصي بأرقام مقاسة داخل المصنع، ومساعد المحادثة يجيب من الأرقام نفسها ويسمّي مصدرها، والقرار للإنسان.', 'AI forecasts and recommends with measured figures inside the plant, the chat assistant answers from the same figures and names where it read them, and the decision stays with people.'),
  ],
  do: [],
};
