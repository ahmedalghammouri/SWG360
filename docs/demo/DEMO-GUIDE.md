# Demo guide ("Tour guide")

A small card, named "Tour guide" («مرشد الجولة») on the screen, that walks through the platform
step by step on top of its screens, as a product tour does: what the screen is and does, how
to try it, and the one thing to take from it, with Back, Next, Skip part, tour contents, fold
and close. It draws a ring around the menu entry or the button the step is about.

It is not the AI chat assistant, and the screen keeps the two apart. The guide shows a tour
that was written beforehand and answers nothing; its mark is a compass on dark green, and
nothing in its card calls it an assistant. The AI chat assistant answers questions from the
plant's figures; its mark is a bot's face in a green speech bubble, on a button that floats
in the corner of every screen, in the menu and on its own screen
(`apps/web/src/components/assistant/mark.tsx`). Until the end of December 2026 the guide was
named "Your smart assistant" and wore a spark, which read as the same thing as the chat
assistant once that was added.

Each has its own place on the screen. Pressed, the assistant's button opens the chat as a
window over the screen, as the guide's card opens, and the person stays on their screen; the
window's head opens the assistant's full screen. The assistant's button floats at the foot of the end
side of every screen, where a chat is looked for, for every person who may ask. The guide's
button stands in the top bar, and only while the guide is switched on in that browser: the
compass, the step it is on and Next. It opens the card and folds it away. With the guide off,
the top bar holds nothing of it. A screen that has no top bar (the plant map, the sign-in
pages, the operator tablet) keeps the folded guide on the page as a small floating chip.

The client may read it, so every text explains the system, short and to the point; none of it
is a script for a presenter. The card is dragged by its header (the place is kept; the side
button or a double click on the header puts it back in its corner).

It only points and explains. It never clicks, types, scans, signs or saves anything: the
tablet and NCR steps, which change data and run once per data load, stay in the hands of
whoever runs the demo.

## Switching it on and off

The guide is **off by default** and is switched on per browser:

| To | Do |
| --- | --- |
| switch it on in this browser | add `?guide=on` after any address of the platform, for example `https://<your-domain>/?guide=on` |
| start the focused tour from its beginning | add `?guide=focus` after any address |
| start the complete tour from its beginning | add `?guide=full` after any address |
| fold it away | the minus button on the card, or the guide's button in the top bar (Alt+M); only that button is left, and on a screen without a top bar a small chip |
| open it again | the guide's button in the top bar, or the chip (Alt+M) |
| switch it off, keeping the place | the × button on the card; `?guide=on` brings it back at the same step |
| switch it off and forget it | add `?guide=off` after any address |

Nothing is stored on the server. Another browser, another profile, a private window or
another device does not see the guide unless it is switched on there too. With the guide off
the platform loads only the few lines that read this switch.

Keys while it is on: Alt+N next, Alt+B back, Alt+M fold and open. While a window of the page
is open, the top bar lies under it, so the keys are the way to open a folded guide then; the
open card itself stays above the window and takes presses as before.

## Two tours

| Tour | What it holds | Size |
| --- | --- | --- |
| Focused tour | the eight questions asked after the first demonstration, in the order of the work: the work cycle from start to end, how work orders are scheduled, auto-scheduling, quality, reports and their export, video export, the AI centre and the AI chat assistant | 9 parts, 40 steps, 59 minutes |
| Complete tour | the whole system, from the plant map to shipping: the scenario of the first demonstration (version 1.3) with the same additions in their place | 16 parts, 95 steps, 123 minutes |

Both tours end their AI part with two steps on the AI chat assistant: asking a question in
plain words, and what is sent to the model's provider and what stays in the plant. On a server
without a key for the assistant those two steps open its page, which says it is not connected:
skip them there, or connect it first (docs/deploy/HOSTINGER.md, "The AI chat assistant").

A browser follows the focused tour unless it was told otherwise. The tour contents (the list
button on the card) switch between the two: a step both tours hold is kept, so changing the
tour in the middle of a screen stays on that screen. The choice is kept in the browser.
Switched on in a browser already signed in as an account that only the complete tour speaks
to (the operator tablet, a department leader, the administrator), it starts on the complete
tour, at that account's part.

## Accounts

The scenario moves between accounts. The guide keeps its place in the browser, so it carries
on after signing out and in again, and each step names the account it is shown with. When
each account has its own browser window or profile, switch the guide on in each: it starts at
the first scene of the account signed in there. Tablet steps are marked "On the tablet".

## Where the steps come from

`apps/web/src/features/demo-guide/scenario.ts` holds the steps of the first demonstration's
scenario (version 1.3) and builds the two tours; `scenario.additions.ts` holds the steps added
for the second demonstration, used by both tours. Every step is in Arabic and English, and is
written once. Interface names are written as `[[English key]]`
and drawn from the translation files, so the guide always quotes what the screen shows.
`scenario.spec.ts` fails when a quoted name has no Arabic translation, when a screen does not
exist, or when a password or PIN is written in a step. `scripts/demo-guide.mjs` checks it in a
browser: off by default, on and off from the address, the two tours and the switch between
them, no write sent to the API while walking every step of either tour.

The guide shows only on the demo plant: on a real plant (no sample data) it never draws.

## Before a demo: is the data ready?

`bash scripts/demo-check.sh` on the server reads the clock, the live floor and the records
the scenario stands on (those of the first demonstration, and those the scenes added for the
second one name), and answers READY or NOT READY. It changes nothing.

Steps that change data, to play once per data load and never before the audience: the tablet
and NCR scenes of the complete tour, a decision on one of the two waiting nonconformances,
and confirming the camera finding that waits for review. Approving an auto-schedule sequence
is undone on the spot with "Back to the standard rule"; the check above says when one was
left approved.

---

# مرشد العرض

كارت صغير يمشي مع مقدّم العرض خطوة بخطوة فوق شاشات المنصة: رقم المشهد والخطوة، ماذا تفتح،
ماذا تقول، وماذا تثبت الخطوة، مع أزرار السابق والتالي وتخطي المشهد وقائمة المشاهد والتصغير
والإيقاف. المرشد يشرح ويشير فقط ولا ينفذ أي خطوة.

- التشغيل في متصفحك فقط: أضف `?guide=on` بعد أي عنوان في المنصة.
- جولتان: الجولة المركّزة (أسئلة العميل الثمانية: 9 أجزاء، 40 خطوة، 59 دقيقة) وهي التي يبدأ بها المتصفح،
  والجولة الكاملة (النظام كله: 16 جزءا، 95 خطوة، 123 دقيقة). التبديل من قائمة محتوى الجولة في الكارت،
  أو بالعنوان: `?guide=focus` للمركّزة و `?guide=full` للكاملة، وكل منهما يبدأ جولته من أولها.
- التصغير: زر الناقص في الكارت. الإيقاف مع حفظ المكان: زر ×. الإيقاف التام: `?guide=off`.
- مقفول افتراضياً: أي متصفح آخر لا يرى شيئاً، ولا يُحفظ شيء على السيرفر.
- لو لكل حساب نافذة مستقلة، شغّله في كل نافذة: يبدأ من أول مشهد لذلك الحساب.
- جزء الذكاء الاصطناعي في الجولتين ينتهي بخطوتين عن مساعد المحادثة الذكي: السؤال بالكلمات العادية، وما الذي يُرسل
  إلى مزوّد النموذج وما الذي يبقى في المصنع. على سيرفر بلا مفتاح للمساعد تفتح الخطوتان صفحته وهي تقول إنه غير موصول:
  تخطَّهما هناك أو وصّله أولا (docs/deploy/HOSTINGER.md، فقرة مساعد المحادثة الذكي).
- قبل العرض: `bash scripts/demo-check.sh` على السيرفر يقرأ فقط ويجيب READY أو NOT READY. آخر سطوره تقول هل على السيرفر مفتاح للمساعد وهل أجاب من قبل.
