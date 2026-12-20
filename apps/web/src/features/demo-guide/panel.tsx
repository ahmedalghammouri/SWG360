'use client';

/**
 * The demo guide: a small card that walks the presenter through the demo
 * scenario, step by step, on top of whatever screen is open.
 *
 * It points and explains, and that is all: it never clicks, types, scans, signs
 * or saves anything. "Open the screen" is an ordinary link the presenter presses.
 * Its place in the scenario is kept in this browser, so it survives signing out
 * and in again as the scenario moves from one account to the next.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeftRight, Check, ChevronLeft, ChevronRight, ChevronsRight, Compass, ExternalLink, List, MessageSquareText, Minus, MonitorSmartphone,
  RotateCcw, Smartphone, Tablet, TriangleAlert, UserRound, X,
} from 'lucide-react';

import i18n from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { usePlantSettings } from '@/lib/plant';
import { useAuthStore } from '@/store/auth-store';

import { ACCOUNTS, SCENES, STEPS, TOTAL_MINUTES, accountOf, firstStepOfAccount, indexOfStep, partsOf, type FlatStep, type L } from './scenario';
import { GUIDE_EVENT, GUIDE_KEY, readGuide, writeGuide, type GuideState } from './switch';
import { findFirst } from './pointer';

type Lang = 'ar' | 'en';

const UI: Record<Lang, Record<string, string>> = {
  ar: {
    guide: 'مرشد العرض', scene: 'المشهد', step: 'الخطوة', of: 'من', minutes: 'د',
    do: 'افعل', say: 'اشرح', shows: 'ما يثبته', note: 'تنبيه',
    next: 'التالي', back: 'السابق', skip: 'تخطي المشهد', open: 'افتح الشاشة', finish: 'إنهاء العرض',
    scenes: 'قائمة المشاهد', fold: 'تصغير', unfold: 'فتح المرشد', end: 'إيقاف المرشد', side: 'انقل للجهة الأخرى',
    showSay: 'إظهار الشرح', hideSay: 'إخفاء الشرح', restart: 'ابدأ من أول العرض', backToStep: 'رجوع للخطوة',
    account: 'الحساب', signInAs: 'سجّل الدخول بحساب', youAre: 'أنت الآن بحساب', myScenes: 'اذهب إلى مشاهد هذا الحساب',
    onTablet: 'على التابلت', onPhone: 'على الجوال', talk: 'كلام بدون ضغط', pointsOnly: 'المرشد يشرح ويشير فقط، ولا ينفذ أي خطوة.',
    total: 'العرض كاملاً',
  },
  en: {
    guide: 'Demo guide', scene: 'Scene', step: 'Step', of: 'of', minutes: 'min',
    do: 'Do', say: 'Say', shows: 'What it shows', note: 'Note',
    next: 'Next', back: 'Back', skip: 'Skip scene', open: 'Open the screen', finish: 'End the demo',
    scenes: 'Scenes', fold: 'Fold', unfold: 'Open the guide', end: 'Switch the guide off', side: 'Move to the other side',
    showSay: 'Show the talk', hideSay: 'Hide the talk', restart: 'Start from the beginning', backToStep: 'Back to the step',
    account: 'Account', signInAs: 'Sign in as', youAre: 'You are signed in as', myScenes: 'Go to this account\'s scenes',
    onTablet: 'On the tablet', onPhone: 'On a phone', talk: 'Talk, no click', pointsOnly: 'The guide explains and points only. It carries out no step.',
    total: 'Whole demo',
  },
};

/** Draw a text of the scenario, with the interface labels it quotes in the language of the screen. */
function Text({ value, lang }: { value: L; lang: Lang }) {
  const parts = useMemo(() => partsOf(value[lang]), [value, lang]);
  return (
    <>
      {parts.map((p, i) => 'text' in p
        ? <React.Fragment key={i}>{p.text}</React.Fragment>
        : <strong key={i} className="font-semibold text-foreground whitespace-normal">{lang === 'ar' ? '«' : '“'}{label(p.ns, p.key)}{lang === 'ar' ? '»' : '”'}</strong>)}
    </>
  );
}

function label(ns: string, key: string): string {
  const v = i18n.t(key, { ns, keySeparator: false, nsSeparator: false, defaultValue: '' }) as string;
  if (v) return v;
  // English is the key; a few keys carry a suffix that tells two uses apart
  return key.replace(/_action$/, '');
}

const loginOf = (email?: string | null) => (email ? email.split('@')[0] : null);

function onScreen(step: FlatStep['step'], pathname: string): boolean {
  const at = step.at ?? step.route?.split('?')[0];
  if (!at) return true;
  if (at === '/') return pathname === '/' || pathname.startsWith('/login');
  return pathname.startsWith(at);
}

/** A ring around what the step points at. It takes no clicks and changes nothing. */
function Ring({ pointers }: { pointers: string[] | undefined }) {
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const el = useRef<Element | null>(null);
  useEffect(() => {
    let alive = true;
    const tr = (ns: string, key: string) => label(ns, key);
    const place = () => {
      if (!alive) return;
      const e = el.current;
      if (!e || !e.isConnected) { setBox(null); return; }
      const r = e.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) { setBox(null); return; }
      setBox((b) => (b && b.x === r.left && b.y === r.top && b.w === r.width && b.h === r.height ? b : { x: r.left, y: r.top, w: r.width, h: r.height }));
    };
    const look = () => { try { el.current = findFirst(pointers, tr); } catch { el.current = null; } place(); };
    look();
    const t = window.setInterval(look, 700);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => { alive = false; window.clearInterval(t); window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place); };
  }, [pointers]);
  if (!box) return null;
  const pad = 4;
  return (
    <div
      data-demo-guide="ring" aria-hidden
      className="pointer-events-none fixed z-[94] rounded-lg ring-2 ring-accent-500 shadow-[0_0_0_4px_rgba(245,184,0,0.28)] animate-pulse print:hidden"
      style={{ left: box.x - pad, top: box.y - pad, width: box.w + pad * 2, height: box.h + pad * 2 }}
    />
  );
}

export function GuidePanel() {
  const pathname = usePathname() ?? '/';
  const router = useRouter();
  const { i18n: inst } = useTranslation();
  const lang: Lang = inst.language === 'ar' ? 'ar' : 'en';
  const t = UI[lang];
  const user = useAuthStore((s) => s.user);
  const authed = useAuthStore((s) => s.isAuthenticated);
  const login = loginOf(user?.email);
  const plant = usePlantSettings();

  const [st, setSt] = useState<GuideState>(() => readGuide());
  const [list, setList] = useState(false);
  useEffect(() => {
    const sync = () => setSt(readGuide());
    const onStorage = (e: StorageEvent) => { if (e.key === null || e.key === GUIDE_KEY) sync(); };
    window.addEventListener(GUIDE_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => { window.removeEventListener(GUIDE_EVENT, sync); window.removeEventListener('storage', onStorage); };
  }, []);
  const update = useCallback((patch: Partial<GuideState>) => setSt(writeGuide(patch)), []);

  // Where the guide stands. A browser that never ran it starts at the opening, or at the
  // first scene of the account signed in here (each account may have its own window).
  const saved = indexOfStep(st.step);
  const start = useMemo(() => {
    const mine = login && login !== 'plant.manager' ? firstStepOfAccount(login) : -1;
    return mine >= 0 ? mine : 0;
  }, [login]);
  const index = saved >= 0 ? saved : start;
  useEffect(() => { if (saved < 0 && st.on) update({ step: STEPS[start].step.id }); }, [saved, start, st.on, update]);

  const cur = STEPS[index];
  const go = useCallback((i: number) => {
    const next = Math.min(Math.max(i, 0), STEPS.length - 1);
    setList(false);
    update({ step: STEPS[next].step.id, min: false });
  }, [update]);
  const nextScene = STEPS.findIndex((s) => s.sceneIndex === cur.sceneIndex + 1);
  const last = index === STEPS.length - 1;

  // Keys, only while the guide is on: Alt+N next, Alt+B back, Alt+M fold.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.code === 'KeyN') { e.preventDefault(); go(index + 1); }
      else if (e.code === 'KeyB') { e.preventDefault(); go(index - 1); }
      else if (e.code === 'KeyM') { e.preventDefault(); update({ min: !readGuide().min }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, index, update]);

  // A press on the card must not count as a press "outside" an open dialog of the page
  // (which would close it), so it stops here before the page hears it.
  const card = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = card.current;
    if (!el) return;
    const stop = (e: Event) => e.stopPropagation();
    el.addEventListener('pointerdown', stop);
    el.addEventListener('mousedown', stop);
    el.addEventListener('touchstart', stop, { passive: true });
    return () => { el.removeEventListener('pointerdown', stop); el.removeEventListener('mousedown', stop); el.removeEventListener('touchstart', stop); };
  });

  // The demo guide belongs to the demo plant: on a real plant it never shows.
  if (authed && plant.data && plant.data.demo === false) return null;
  if (!st.on) return null;

  // The card sits on the end side, away from the menu. The sign-in form stands on that
  // side, so on the sign-in pages the card moves across; the button flips either choice.
  const flipped = st.side === 'start';
  const authPage = pathname.startsWith('/login') || pathname.startsWith('/forgot-password') || pathname.startsWith('/reset-password');
  const side: 'start' | 'end' = authPage !== flipped ? 'start' : 'end';
  const need = accountOf(cur);
  const where = cur.step.where ?? 'screen';
  const here = onScreen(cur.step, pathname);
  const mine = !!need && login === need;
  const canOpen = !!cur.step.route && !here && (cur.step.route === '/' || authed) && (where === 'screen' || where === 'talk' || mine);
  const myFirst = login && !mine ? firstStepOfAccount(login) : -1;
  const sayOpen = st.say !== false;
  const Fwd = lang === 'ar' ? ChevronLeft : ChevronRight;
  const Bwd = lang === 'ar' ? ChevronRight : ChevronLeft;
  const sideCls = side === 'end' ? 'end-3 sm:end-4' : 'start-3 sm:start-4';

  if (st.min) {
    return (
      <div data-demo-guide="chip" data-guide-step={cur.label} ref={card} dir={lang === 'ar' ? 'rtl' : 'ltr'} style={{ pointerEvents: 'auto' }}
        className={cn('fixed bottom-20 z-[95] flex items-center gap-1 rounded-full border border-brand-700/30 bg-brand-700 text-white shadow-xl print:hidden', sideCls)}>
        <button type="button" data-guide-act="unfold" onClick={() => update({ min: false })} title={t.unfold} aria-label={t.unfold}
          className="flex items-center gap-2 rounded-full ps-3 pe-2 py-2 text-xs font-semibold hover:bg-white/10">
          <Compass className="h-4 w-4 text-accent-400" />
          <span>{t.guide}</span>
          <span className="rounded-full bg-white/15 px-1.5 py-0.5 tabular-nums" dir="ltr">{cur.label}</span>
        </button>
        <button type="button" data-guide-act="next" onClick={() => go(index + 1)} disabled={last} title={`${t.next} (Alt+N)`} aria-label={t.next}
          className="me-1 flex h-7 w-7 items-center justify-center rounded-full bg-accent-500 text-brand-900 hover:bg-accent-400 disabled:opacity-40">
          <Fwd className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <>
      {here && <Ring pointers={cur.step.point} />}
      <div
        data-demo-guide="card" data-guide-step={cur.label} ref={card} role="complementary" aria-label={t.guide} dir={lang === 'ar' ? 'rtl' : 'ltr'} style={{ pointerEvents: 'auto' }}
        className={cn(
          'fixed z-[95] flex max-h-[min(78vh,640px)] w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-2xl border border-brand-700/25 bg-card text-card-foreground shadow-2xl sm:w-[380px] print:hidden',
          'bottom-20', sideCls,
        )}
      >
        {/* header */}
        <div className="flex items-center gap-2 bg-brand-700 px-3 py-2 text-white">
          <Compass className="h-4 w-4 shrink-0 text-accent-400" />
          <div className="min-w-0 flex-1 leading-tight">
            <div className="text-[13px] font-bold">{t.guide}</div>
            <div className="truncate text-[11px] text-white/75">
              {t.scene} {cur.scene.no} {t.of} {SCENES[SCENES.length - 1].no} · {t.step} <span dir="ltr" className="tabular-nums">{cur.label}</span>
            </div>
          </div>
          <IconBtn act="scenes" title={t.scenes} onClick={() => setList((v) => !v)} active={list}><List className="h-4 w-4" /></IconBtn>
          <IconBtn act="side" title={t.side} onClick={() => update({ side: flipped ? 'end' : 'start' })}><ArrowLeftRight className="h-4 w-4" /></IconBtn>
          <IconBtn act="fold" title={`${t.fold} (Alt+M)`} onClick={() => update({ min: true })}><Minus className="h-4 w-4" /></IconBtn>
          <IconBtn act="end" title={t.end} onClick={() => update({ on: false })}><X className="h-4 w-4" /></IconBtn>
        </div>
        <div className="h-1 bg-brand-700/15" aria-hidden>
          <div className="h-full bg-accent-500 transition-[width] duration-300" style={{ width: `${((index + 1) / STEPS.length) * 100}%` }} />
        </div>

        {list ? (
          <div className="flex-1 overflow-y-auto overscroll-contain p-2 text-sm">
            <div className="flex items-center justify-between px-2 pb-2 text-[11px] text-muted-foreground">
              <span>{t.total}: {TOTAL_MINUTES} {t.minutes} · {STEPS.length} {t.step}</span>
              <button type="button" data-guide-act="restart" onClick={() => go(0)} className="flex items-center gap-1 rounded-md px-2 py-1 font-medium text-brand-700 hover:bg-brand-600/10 dark:text-brand-300">
                <RotateCcw className="h-3.5 w-3.5" />{t.restart}
              </button>
            </div>
            {SCENES.map((sc, si) => {
              const first = STEPS.findIndex((s) => s.sceneIndex === si);
              const open = si === cur.sceneIndex;
              return (
                <div key={sc.no} className={cn('mb-1 rounded-xl border', open ? 'border-brand-600/40 bg-brand-600/5' : 'border-transparent')}>
                  <button type="button" data-guide-scene={sc.no} onClick={() => go(first)} className="flex w-full items-start gap-2 rounded-xl px-2 py-2 text-start hover:bg-muted">
                    <span className={cn('mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums', open ? 'bg-brand-700 text-white' : 'bg-muted text-muted-foreground')}>{sc.no}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold leading-snug">{sc.title[lang]}</span>
                      <span className="block text-[11px] text-muted-foreground">{sc.minutes} {t.minutes}{sc.account ? <> · <span dir="ltr">{sc.account}</span></> : null}</span>
                    </span>
                  </button>
                  {open && (
                    <ol className="px-2 pb-2">
                      {sc.steps.map((s, i) => (
                        <li key={s.id}>
                          <button type="button" onClick={() => go(first + i)}
                            className={cn('flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-[12px] hover:bg-muted', first + i === index && 'bg-accent-500/15 font-semibold')}>
                            <span dir="ltr" className="w-9 shrink-0 tabular-nums text-muted-foreground">{sc.no}-{i + 1}</span>
                            <span className="min-w-0 flex-1 truncate">{s.title[lang]}</span>
                          </button>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto overscroll-contain px-3.5 py-3 text-[13px] leading-relaxed">
            <div className="text-[11px] font-medium text-muted-foreground">{cur.scene.title[lang]}</div>
            <h2 className="mt-0.5 text-[15px] font-bold leading-snug text-foreground">{cur.step.title[lang]}</h2>

            {/* account and device */}
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
              {where === 'tablet' && <Chip tone="info" icon={<Tablet className="h-3.5 w-3.5" />}>{t.onTablet}{need ? <> · <span dir="ltr">{need}</span></> : null}</Chip>}
              {where === 'phone' && <Chip tone="info" icon={<Smartphone className="h-3.5 w-3.5" />}>{t.onPhone}</Chip>}
              {where === 'talk' && <Chip tone="muted" icon={<MessageSquareText className="h-3.5 w-3.5" />}>{t.talk}</Chip>}
              {need && where !== 'tablet' && where !== 'phone' && (
                mine
                  ? <Chip tone="good" icon={<Check className="h-3.5 w-3.5" />}>{ACCOUNTS[need]?.role[lang]} · <span dir="ltr">{need}</span></Chip>
                  : <Chip tone="warn" icon={<UserRound className="h-3.5 w-3.5" />}>{authed ? t.account : t.signInAs}: {ACCOUNTS[need]?.role[lang]} · <span dir="ltr">{need}</span></Chip>
              )}
            </div>
            {need && !mine && authed && login && where !== 'tablet' && where !== 'phone' && (
              <div className="mt-1.5 text-[11px] text-muted-foreground">
                {t.youAre} <span dir="ltr" className="font-medium text-foreground">{login}</span>.
                {myFirst >= 0 && (
                  <button type="button" data-guide-act="mine" onClick={() => go(myFirst)} className="ms-1 font-semibold text-brand-700 underline-offset-2 hover:underline dark:text-brand-300">{t.myScenes}</button>
                )}
              </div>
            )}

            {/* do */}
            <Section title={t.do}>
              <ol className="space-y-1.5">
                {cur.step.do.map((d, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-700 text-[10px] font-bold text-white tabular-nums">{i + 1}</span>
                    <span className="min-w-0 flex-1 text-foreground/90"><Text value={d} lang={lang} /></span>
                  </li>
                ))}
              </ol>
            </Section>

            {/* say */}
            <Section title={t.say} action={
              <button type="button" onClick={() => update({ say: !sayOpen })} className="text-[11px] font-medium text-brand-700 hover:underline dark:text-brand-300">{sayOpen ? t.hideSay : t.showSay}</button>
            }>
              {sayOpen && (
                <>
                  <p className="text-foreground/90"><Text value={cur.step.say} lang={lang} /></p>
                  {cur.step.points && (
                    <ul className="mt-1.5 space-y-1">
                      {cur.step.points.map((p, i) => (
                        <li key={i} className="flex gap-2 text-[12px] text-foreground/85"><span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-accent-500" /><span><Text value={p} lang={lang} /></span></li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </Section>

            {cur.step.shows && (
              <div className="mt-2.5 flex gap-2 rounded-lg bg-brand-600/10 px-2.5 py-2 text-[12px] text-foreground/85 ring-1 ring-brand-600/15">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600 dark:text-brand-300" />
                <span><span className="font-semibold">{t.shows}: </span><Text value={cur.step.shows} lang={lang} /></span>
              </div>
            )}
            {cur.step.note && (
              <div className="mt-2 flex gap-2 rounded-lg bg-accent-500/10 px-2.5 py-2 text-[12px] text-foreground/90 ring-1 ring-accent-500/30">
                <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-600 dark:text-accent-400" />
                <span><span className="font-semibold">{t.note}: </span><Text value={cur.step.note} lang={lang} /></span>
              </div>
            )}
            {(where === 'tablet' || /^(ncr-|tablet-)/.test(cur.step.id)) && (
              <div className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground"><MonitorSmartphone className="h-3.5 w-3.5" />{t.pointsOnly}</div>
            )}
          </div>
        )}

        {/* footer */}
        <div className="flex items-center gap-1.5 border-t bg-muted/40 px-2.5 py-2">
          <button type="button" data-guide-act="back" onClick={() => (list ? setList(false) : go(index - 1))} disabled={!list && index === 0} title={list ? t.backToStep : `${t.back} (Alt+B)`}
            className="flex h-9 items-center gap-1 rounded-lg border bg-background px-2.5 text-[12px] font-medium hover:bg-muted disabled:opacity-40">
            <Bwd className="h-4 w-4" />{list ? t.backToStep : t.back}
          </button>
          {!list && canOpen && (
            <button type="button" data-guide-act="open" onClick={() => router.push(cur.step.route!)} title={t.open}
              className="flex h-9 items-center gap-1 rounded-lg border border-brand-600/40 bg-background px-2.5 text-[12px] font-medium text-brand-700 hover:bg-brand-600/10 dark:text-brand-300">
              <ExternalLink className="h-3.5 w-3.5 rtl:-scale-x-100" />{t.open}
            </button>
          )}
          <span className="flex-1" />
          {!list && nextScene >= 0 && (
            <button type="button" data-guide-act="skip" onClick={() => go(nextScene)} title={t.skip} aria-label={t.skip}
              className="flex h-9 items-center gap-1 rounded-lg px-2 text-[12px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
              <ChevronsRight className="h-4 w-4 rtl:-scale-x-100" /><span className="hidden min-[360px]:inline">{t.skip}</span>
            </button>
          )}
          {!list && (last ? (
            <button type="button" data-guide-act="finish" onClick={() => update({ on: false })}
              className="flex h-9 items-center gap-1 rounded-lg bg-brand-700 px-3 text-[13px] font-semibold text-white hover:bg-brand-600">
              <Check className="h-4 w-4" />{t.finish}
            </button>
          ) : (
            <button type="button" data-guide-act="next" onClick={() => go(index + 1)} title={`${t.next} (Alt+N)`}
              className="flex h-9 items-center gap-1 rounded-lg bg-accent-500 px-3 text-[13px] font-bold text-brand-900 shadow-sm hover:bg-accent-400">
              {t.next}<Fwd className="h-4 w-4" />
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

function IconBtn({ act, title, onClick, active, children }: { act: string; title: string; onClick: () => void; active?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" data-guide-act={act} title={title} aria-label={title} onClick={onClick}
      className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-white/85 hover:bg-white/15 hover:text-white', active && 'bg-white/20 text-white')}>
      {children}
    </button>
  );
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mt-3">
      <div className="mb-1 flex items-center justify-between">
        <h3 className="text-[11px] font-bold uppercase tracking-wide text-brand-700 dark:text-brand-300">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Chip({ tone, icon, children }: { tone: 'good' | 'warn' | 'info' | 'muted'; icon: React.ReactNode; children: React.ReactNode }) {
  const cls = {
    good: 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300',
    warn: 'bg-amber-500/15 text-amber-800 ring-amber-500/40 dark:text-amber-200',
    info: 'bg-sky-500/10 text-sky-800 ring-sky-500/30 dark:text-sky-200',
    muted: 'bg-muted text-muted-foreground ring-border',
  }[tone];
  return <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ring-1', cls)}>{icon}<span>{children}</span></span>;
}
