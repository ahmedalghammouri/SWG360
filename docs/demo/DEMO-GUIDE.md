# Demo guide

A small card that walks a presenter through the demo scenario, step by step, on top of the
screens of the platform: scene and step number, what to open, what to say, what the step
shows, with Back, Next, Skip scene, a list of scenes, fold and End. It draws a ring around
the menu entry or the button the step is about.

It only points and explains. It never clicks, types, scans, signs or saves anything: the
tablet and NCR scenes, which change data and run once per data load, stay in the presenter's
hands.

## Switching it on and off

The guide is **off by default** and is switched on per browser:

| To | Do |
| --- | --- |
| switch it on in this browser | add `?guide=on` after any address of the platform, for example `https://<your-domain>/?guide=on` |
| fold it to a small chip | the minus button on the card (Alt+M) |
| switch it off, keeping the place | the × button on the card; `?guide=on` brings it back at the same step |
| switch it off and forget it | add `?guide=off` after any address |

Nothing is stored on the server. Another browser, another profile, a private window or
another device does not see the guide unless it is switched on there too. With the guide off
the platform loads only the few lines that read this switch.

Keys while it is on: Alt+N next, Alt+B back, Alt+M fold.

## Accounts

The scenario moves between accounts. The guide keeps its place in the browser, so it carries
on after signing out and in again, and each step names the account it is shown with. When
each account has its own browser window or profile, switch the guide on in each: it starts at
the first scene of the account signed in there. Tablet steps are marked "On the tablet".

## Where the steps come from

`apps/web/src/features/demo-guide/scenario.ts` holds the 62 steps of the approved demo
scenario (version 1.3) in Arabic and English. Interface names are written as `[[English key]]`
and drawn from the translation files, so the guide always quotes what the screen shows.
`scenario.spec.ts` fails when a quoted name has no Arabic translation, when a screen does not
exist, or when a password or PIN is written in a step. `scripts/demo-guide.mjs` checks it in a
browser: off by default, on and off from the address, no write sent to the API while walking
every step.

The guide shows only on the demo plant: on a real plant (no sample data) it never draws.

## Before a demo: is the data ready?

`bash scripts/demo-check.sh` on the server reads the clock, the live floor and the records
the scenario stands on, and answers READY or NOT READY. It changes nothing.

---

# مرشد العرض

كارت صغير يمشي مع مقدّم العرض خطوة بخطوة فوق شاشات المنصة: رقم المشهد والخطوة، ماذا تفتح،
ماذا تقول، وماذا تثبت الخطوة، مع أزرار السابق والتالي وتخطي المشهد وقائمة المشاهد والتصغير
والإيقاف. المرشد يشرح ويشير فقط ولا ينفذ أي خطوة.

- التشغيل في متصفحك فقط: أضف `?guide=on` بعد أي عنوان في المنصة.
- التصغير: زر الناقص في الكارت. الإيقاف مع حفظ المكان: زر ×. الإيقاف التام: `?guide=off`.
- مقفول افتراضياً: أي متصفح آخر لا يرى شيئاً، ولا يُحفظ شيء على السيرفر.
- لو لكل حساب نافذة مستقلة، شغّله في كل نافذة: يبدأ من أول مشهد لذلك الحساب.
- قبل العرض: `bash scripts/demo-check.sh` على السيرفر يقرأ فقط ويجيب READY أو NOT READY.
