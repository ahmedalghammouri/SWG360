/**
 * The questions the AI chat assistant offers before the first one is typed.
 * Each names the reading it leans on, and is offered only to a person whose
 * account opens that reading: nobody is handed a question their permissions
 * turn into "your account does not open this part".
 */

export interface Suggestion {
  /** the reading the answer leans on (apps/api/src/modules/mes/assistant.tools.ts) */
  reading: string;
  icon: 'late' | 'auto' | 'quality' | 'cycle' | 'forecast' | 'inbox' | 'plant' | 'ai' | 'report' | 'materials';
  /** a few words over the question */
  title: { en: string; ar: string };
  question: { en: string; ar: string };
}

export const SUGGESTIONS: Suggestion[] = [
  {
    reading: 'orders_and_plan', icon: 'late',
    title: { en: 'Late orders', ar: 'الأوامر المتأخرة' },
    question: { en: 'Which orders are late in the plan, by how much, and what does each wait on?', ar: 'ما الأوامر المتأخرة في الخطة، وبكم يوم، وعلى ماذا ينتظر كل منها؟' },
  },
  {
    reading: 'auto_schedule', icon: 'auto',
    title: { en: 'Auto-scheduling', ar: 'الجدولة الذاتية' },
    question: { en: 'What would the auto-schedule change right now, and what would it gain?', ar: 'ماذا ستغيّر الجدولة الذاتية الآن، وما الذي ستكسبه الخطة؟' },
  },
  {
    reading: 'quality_analysis', icon: 'quality',
    title: { en: 'Quality', ar: 'الجودة' },
    question: { en: 'How was quality over the last 30 days, and where do most defects come from?', ar: 'كيف كانت الجودة في آخر 30 يوماً، ومن أين تأتي أغلب العيوب؟' },
  },
  {
    reading: 'work_cycle', icon: 'cycle',
    title: { en: 'Work cycle', ar: 'دورة العمل' },
    question: { en: 'Where does work wait in the cycle today, and on whom?', ar: 'أين ينتظر العمل في الدورة اليوم، وعلى من؟' },
  },
  {
    reading: 'forecast', icon: 'forecast',
    title: { en: 'Delivery forecast', ar: 'توقع التسليم' },
    question: { en: 'Which orders does the forecast see late or at risk, and where is the bottleneck?', ar: 'ما الأوامر التي يتوقع النظام تأخرها أو تعرّضها للخطر، وأين عنق الزجاجة؟' },
  },
  {
    reading: 'ai_centre', icon: 'ai',
    title: { en: 'Recommendations', ar: 'التوصيات' },
    question: { en: 'What are the top recommendations of the AI centre today, with the figures behind them?', ar: 'ما أهم توصيات مركز الذكاء الاصطناعي اليوم، وما الأرقام التي تستند إليها؟' },
  },
  {
    reading: 'report', icon: 'report',
    title: { en: 'Reports', ar: 'التقارير' },
    question: { en: 'Summarise the delayed orders report of this week in five lines.', ar: 'لخّص تقرير الأوامر المتأخرة لهذا الأسبوع في خمسة أسطر.' },
  },
  {
    reading: 'materials_readiness', icon: 'materials',
    title: { en: 'Material readiness', ar: 'جاهزية المواد' },
    question: { en: 'Which orders are not ready for production yet, and what is each missing?', ar: 'ما الأوامر غير الجاهزة للإنتاج بعد، وماذا ينقص كل منها؟' },
  },
  {
    reading: 'plant_overview', icon: 'plant',
    title: { en: 'The plant now', ar: 'المصنع الآن' },
    question: { en: 'Give me the state of the plant right now in five lines.', ar: 'أعطني حال المصنع الآن في خمسة أسطر.' },
  },
  {
    reading: 'my_inbox', icon: 'inbox',
    title: { en: 'Waiting for me', ar: 'بانتظاري' },
    question: { en: 'What waits for me now, and what is most urgent?', ar: 'ما الذي ينتظرني الآن، وما الأكثر إلحاحاً؟' },
  },
];

/** The first questions this person can be answered, in the order above. */
export function suggestionsFor(readings: Array<{ name: string; open: boolean }> | undefined, most = 6): Suggestion[] {
  if (!readings) return [];
  const open = new Set(readings.filter((r) => r.open).map((r) => r.name));
  return SUGGESTIONS.filter((s) => open.has(s.reading)).slice(0, most);
}
