'use client';

/**
 * The tour guide: a small card that walks through the platform step by
 * step, on top of whatever screen is open, and explains each screen as a
 * product tour would. The client may read it, so it explains the system and
 * never reads as a script for the presenter.
 *
 * It is not the AI chat assistant and must not be taken for it: the guide
 * shows a tour that was written beforehand and answers nothing, the assistant
 * answers questions from the plant's figures. So the guide has a name and a
 * mark of its own, a compass, and nowhere calls itself an assistant.
 *
 * It points and explains, and that is all: it never clicks, types, scans, signs
 * or saves anything. "Open the screen" is an ordinary link the reader presses.
 * Its place in the tour is kept in this browser, so it survives signing out
 * and in again as the tour moves from one account to the next. The card can be
 * dragged by its header, and its place is kept too.
 *
 * On the platform's screens the guide's button stands in the top bar, in the
 * place the bar keeps for it (bar-slot.tsx): the compass, the step and Next
 * (on a phone the compass alone, so that the bar still fits its screen).
 * It opens and folds the card, and it is there only while the guide is on.
 * Where a screen has no top bar (the plant map, the sign-in pages, the
 * tablet) the folded guide is a small floating chip instead.
 */
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeftRight, Check, ChevronLeft, ChevronRight, ChevronsRight, ExternalLink, Eye, EyeOff, Flag, GripVertical, Lightbulb, List, Minus, MonitorSmartphone,
  MousePointerClick, RotateCcw, Smartphone, Tablet, Telescope, UserRound, X,
} from 'lucide-react';

import i18n from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { usePlantSettings } from '@/lib/plant';
import { useAuthStore } from '@/store/auth-store';

import { ACCOUNTS, TOURS, accountOf, firstStepOfAccount, indexOfStep, partsOf, tourFor, type FlatStep, type L, type TourId } from './scenario';
import { GUIDE_BAR_ID, GUIDE_EVENT, GUIDE_KEY, readGuide, writeGuide, type GuideState } from './switch';
import { findFirst } from './pointer';

type Lang = 'ar' | 'en';

const UI: Record<Lang, Record<string, string>> = {
  ar: {
    guide: 'مرشد الجولة', scene: 'الجزء', step: 'الخطوة', of: 'من', minutes: 'د',
    do: 'جرّب بنفسك', shows: 'الخلاصة', note: 'معلومة',
    next: 'التالي', back: 'السابق', skip: 'تخطي الجزء', open: 'افتح الشاشة', finish: 'إنهاء الجولة',
    scenes: 'محتوى الجولة', fold: 'تصغير', unfold: 'افتح المرشد', end: 'إغلاق المرشد', side: 'انقل للجهة الأخرى', drag: 'اسحب لتحريك المرشد',
    restart: 'ابدأ من البداية', backToStep: 'رجوع للخطوة', hideText: 'إخفاء الشرح', showText: 'إظهار الشرح',
    account: 'بحساب', youAre: 'أنت الآن بحساب', myScenes: 'اذهب إلى الجزء الخاص بهذا الحساب',
    onTablet: 'على التابلت', onPhone: 'على الجوال', talk: 'نظرة عامة', pointsOnly: 'المرشد يشرح فقط، ولا ينفّذ أي إجراء.',
    tours: 'اختر الجولة', steps: 'خطوة',
  },
  en: {
    guide: 'Tour guide', scene: 'Part', step: 'Step', of: 'of', minutes: 'min',
    do: 'Try it', shows: 'Key point', note: 'Good to know',
    next: 'Next', back: 'Back', skip: 'Skip part', open: 'Open the screen', finish: 'End the tour',
    scenes: 'Tour contents', fold: 'Fold', unfold: 'Open the guide', end: 'Close the guide', side: 'Move to the other side', drag: 'Drag to move the guide',
    restart: 'Start from the beginning', backToStep: 'Back to the step', hideText: 'Hide the explanation', showText: 'Show the explanation',
    account: 'Account', youAre: 'You are signed in as', myScenes: 'Go to this account\'s part',
    onTablet: 'On the tablet', onPhone: 'On a phone', talk: 'Overview', pointsOnly: 'The guide only explains. It carries out no action.',
    tours: 'Choose the tour', steps: 'steps',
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

/** The guide's own motion, kept with it so it needs nothing from the rest of the app. */
const MOTION = `
@keyframes tgm-turn { from { transform: rotate(-200deg); } to { transform: rotate(0); } }
@keyframes tgm-sway { 0%, 52%, 100% { transform: rotate(0); } 60% { transform: rotate(-24deg); } 70% { transform: rotate(15deg); } 80% { transform: rotate(-8deg); } 90% { transform: rotate(3deg); } }
@keyframes tgm-halo { 0% { transform: scale(1); opacity: .45; } 70%, 100% { transform: scale(1.5); opacity: 0; } }
@keyframes swgai-in { from { opacity: 0; transform: translateY(14px) scale(.96); } to { opacity: 1; transform: none; } }
@keyframes swgai-step { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes swgai-float { 0%, 100% { translate: 0 0; } 50% { translate: 0 -4px; } }
@keyframes swgai-sheen { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }
.tgm { flex: none; overflow: visible; }
.tgm-needle { transform-box: view-box; transform-origin: 24px 24px; animation: tgm-turn .9s cubic-bezier(.2, 1.3, .4, 1) both, tgm-sway 6s ease-in-out .9s infinite; }
.tgm-halo { transform-box: fill-box; transform-origin: center; opacity: 0; animation: tgm-halo 3s ease-out infinite; }
.swgai-card { animation: swgai-in .3s cubic-bezier(.2, .8, .2, 1) both; }
.swgai-step { animation: swgai-step .28s ease-out both; }
.swgai-chip { animation: swgai-in .28s ease-out both, swgai-float 3.2s ease-in-out .4s infinite; }
.swgai-bar { animation: swgai-step .28s ease-out both; }
.swgai-head { background: linear-gradient(110deg, #0B5134 0%, #0f6a45 45%, #0B5134 100%); }
.swgai-name { background: linear-gradient(90deg, #fff 0%, #fff 40%, #FFD75E 50%, #fff 60%, #fff 100%); background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; animation: swgai-sheen 5s linear infinite; }
.swgai-drag { cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; }
.swgai-dragging, .swgai-dragging .swgai-drag { cursor: grabbing; }
.swgai-dragging { animation: none !important; transition: none !important; }
@media (prefers-reduced-motion: reduce) {
  .tgm-needle, .tgm-halo, .swgai-card, .swgai-step, .swgai-chip, .swgai-bar, .swgai-name { animation: none !important; }
  .swgai-name { color: #fff; background: none; }
}
`;

/**
 * The guide's own mark: a compass, because the guide points the way through the tour. The needle turns to its place
 * when a step opens and sways a little while it waits. It is drawn for the guide's dark green chip and header, which
 * are the same in both themes.
 */
function GuideMark({ size, step }: { size: number; step?: string }) {
  const gradient = `tgm${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <svg className="tgm" width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden focusable="false">
      <defs>
        <radialGradient id={gradient} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(18 15) scale(34)">
          <stop stopColor="#1A7A52" /><stop offset=".62" stopColor="#0B5134" /><stop offset="1" stopColor="#06301F" />
        </radialGradient>
      </defs>
      <circle className="tgm-halo" cx="24" cy="24" r="21" fill="#F5B800" />
      <circle cx="24" cy="24" r="21" fill={`url(#${gradient})`} />
      <circle cx="24" cy="24" r="19.8" stroke="#F5B800" strokeWidth="2.4" />
      <g stroke="#fff" strokeOpacity=".55" strokeWidth="1.8" strokeLinecap="round">
        <path d="M24 8.2v2.6" /><path d="M24 37.2v2.6" /><path d="M8.2 24h2.6" /><path d="M37.2 24h2.6" />
      </g>
      {/* a new step is a new needle: it turns in again */}
      <g className="tgm-needle" key={step}>
        <path d="M33.2 14.8 27.3 27.3 20.7 20.7z" fill="#FFC81F" />
        <path d="M14.8 33.2 20.7 20.7 27.3 27.3z" fill="#fff" fillOpacity=".92" />
        <circle cx="24" cy="24" r="2.1" fill="#0B5134" />
      </g>
    </svg>
  );
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/**
 * Drag a floating box by its handle. Native listeners, because presses inside the
 * guide are stopped before the page (and React's root) hears them. A press that
 * does not move stays an ordinary click; a drag never turns into one.
 */
function useDrag(box: React.RefObject<HTMLElement | null>, handle: string, anywhere: boolean, drop: (p: { x: number; y: number }) => void, reset: () => void, key: string) {
  const dropRef = useRef(drop); dropRef.current = drop;
  const resetRef = useRef(reset); resetRef.current = reset;
  useEffect(() => {
    const el = box.current;
    const grip = el ? (el.querySelector<HTMLElement>(handle) ?? el) : null;
    if (!el || !grip) return;
    let s: { id: number; px: number; py: number; ox: number; oy: number; w: number; h: number; x: number; y: number; moved: boolean } | null = null;
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!anywhere && (e.target as Element | null)?.closest('button')) return;
      const r = el.getBoundingClientRect();
      s = { id: e.pointerId, px: e.clientX, py: e.clientY, ox: e.clientX - r.left, oy: e.clientY - r.top, w: r.width, h: r.height, x: r.left, y: r.top, moved: false };
    };
    const move = (e: PointerEvent) => {
      if (!s || e.pointerId !== s.id) return;
      if (!s.moved) {
        if (Math.hypot(e.clientX - s.px, e.clientY - s.py) < 5) return;
        s.moved = true;
        try { grip.setPointerCapture(s.id); } catch { /* the pointer is gone */ }
        el.classList.add('swgai-dragging');
      }
      s.x = clamp(e.clientX - s.ox, 8, window.innerWidth - s.w - 8);
      s.y = clamp(e.clientY - s.oy, 8, window.innerHeight - Math.min(s.h, 300) - 8);
      el.style.left = `${s.x}px`; el.style.top = `${s.y}px`; el.style.right = 'auto'; el.style.bottom = 'auto';
      e.preventDefault();
    };
    const up = (e: PointerEvent) => {
      if (!s || e.pointerId !== s.id) return;
      const done = s; s = null;
      if (!done.moved) return;
      el.classList.remove('swgai-dragging');
      // the click that follows a drag is not a press on a button
      const swallow = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
      el.addEventListener('click', swallow, { capture: true, once: true });
      window.setTimeout(() => el.removeEventListener('click', swallow, { capture: true }), 0);
      dropRef.current({ x: Math.round(done.x), y: Math.round(done.y) });
    };
    const dbl = (e: MouseEvent) => { if (!(e.target as Element | null)?.closest('button')) resetRef.current(); };
    grip.addEventListener('pointerdown', down);
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
    grip.addEventListener('dblclick', dbl);
    return () => {
      grip.removeEventListener('pointerdown', down); grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up); grip.removeEventListener('dblclick', dbl);
    };
  }, [box, handle, anywhere, key]);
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

  // The place the top bar keeps for the guide's button, when this screen has a top bar. The bar says
  // when its place arrives and leaves; a move to another screen is looked at as well.
  const [bar, setBar] = useState<HTMLElement | null>(() => (typeof document === 'undefined' ? null : document.getElementById(GUIDE_BAR_ID)));
  useEffect(() => {
    const look = () => { const el = document.getElementById(GUIDE_BAR_ID); setBar(el && el.isConnected ? el : null); };
    look();
    const later = window.setTimeout(look, 0);
    window.addEventListener(GUIDE_EVENT, look);
    return () => { window.clearTimeout(later); window.removeEventListener(GUIDE_EVENT, look); };
  }, [pathname]);

  // The tour this browser follows: the one it chose, else the focused one, unless only the complete
  // tour holds its step or its account. Once known it is kept, so it never changes by itself.
  const tour = useMemo(() => tourFor(st.tour, st.step, login), [st.tour, st.step, login]);
  const STEPS = tour.steps;
  const SCENES = tour.scenes;
  useEffect(() => { if (st.on && st.tour !== tour.id) update({ tour: tour.id }); }, [st.on, st.tour, tour, update]);

  // Where the guide stands. A browser that never ran it starts at the opening, or at the
  // first scene of the account signed in here (each account may have its own window).
  const saved = indexOfStep(tour, st.step);
  const start = useMemo(() => {
    const mine = login && login !== 'plant.manager' ? firstStepOfAccount(tour, login) : -1;
    return mine >= 0 ? mine : 0;
  }, [login, tour]);
  const index = saved >= 0 ? saved : start;
  useEffect(() => { if (saved < 0 && st.on) update({ step: STEPS[start].step.id }); }, [saved, start, st.on, update, STEPS]);

  const cur = STEPS[index];
  const go = useCallback((i: number) => {
    const next = Math.min(Math.max(i, 0), STEPS.length - 1);
    setList(false);
    update({ step: STEPS[next].step.id, min: false });
  }, [update, STEPS]);
  // The other tour opens on the same step when it has it, else at its start (or at this account's first scene).
  const pickTour = useCallback((id: TourId) => {
    const next = TOURS[id];
    const same = indexOfStep(next, STEPS[index].step.id);
    const mine = login && login !== 'plant.manager' ? firstStepOfAccount(next, login) : -1;
    update({ tour: id, step: next.steps[same >= 0 ? same : Math.max(mine, 0)].step.id });
  }, [STEPS, index, login, update]);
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

  // The card and the folded chip can be dragged; the place is kept in this browser.
  // The side button, or a double click on the header, puts it back in its corner.
  const [, setTick] = useState(0);
  useEffect(() => {
    const again = () => setTick((n) => n + 1);
    window.addEventListener('resize', again);
    return () => window.removeEventListener('resize', again);
  }, []);
  const shown = st.on && !(authed && plant.data && plant.data.demo === false);
  useDrag(card, '[data-guide-act="drag"]', !!st.min, (pos) => update({ pos }), () => update({ pos: undefined }), `${shown}-${!!st.min}-${!!bar}`);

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
  const myFirst = login && !mine ? firstStepOfAccount(tour, login) : -1;
  // The explanation can be hidden: the card then keeps the title and the steps to try.
  const brief = st.text === false;
  const Fwd = lang === 'ar' ? ChevronLeft : ChevronRight;
  const Bwd = lang === 'ar' ? ChevronRight : ChevronLeft;
  const sideCls = side === 'end' ? 'end-3 sm:end-4' : 'start-3 sm:start-4';
  // A place chosen by dragging wins over the corner, and is kept inside the window.
  const vw = typeof window === 'undefined' ? 1280 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 800 : window.innerHeight;
  const cardW = Math.min(380, vw - 24);
  const at = st.pos && Number.isFinite(st.pos.x) && Number.isFinite(st.pos.y) ? st.pos : null;
  const cardAt = at ? { x: clamp(at.x, 8, vw - cardW - 8), y: clamp(at.y, 8, vh - 308) } : null;
  const chipAt = at ? { x: clamp(at.x, 8, vw - 240), y: clamp(at.y, 8, vh - 64) } : null;

  // The guide's button in the top bar: it opens and folds the card and moves to the next step.
  const inBar = bar ? createPortal(
    <div data-demo-guide="bar" data-guide-step={cur.label} data-guide-tour={tour.id} dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="swgai-bar flex h-[26px] shrink-0 items-center gap-0.5 rounded-full bg-brand-800 text-white shadow-sm sm:h-8 sm:border sm:border-white/10 sm:p-[3px] print:hidden">
      <button type="button" data-guide-act="bar-toggle" aria-expanded={!st.min} onClick={() => update({ min: !st.min })}
        title={`${st.min ? t.unfold : t.fold} (Alt+M)`} aria-label={`${t.guide} ${cur.label}`}
        className={cn('flex h-[26px] items-center gap-1.5 rounded-full text-xs font-semibold hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-400 sm:pe-1.5', !st.min && 'bg-white/10')}>
        <GuideMark size={26} step={cur.step.id} />
        <span className="swgai-name hidden whitespace-nowrap xl:inline" data-guide="name">{t.guide}</span>
        <span className="hidden rounded-full bg-white/15 px-1.5 py-0.5 tabular-nums sm:inline" dir="ltr">{cur.label}</span>
      </button>
      <button type="button" data-guide-act="bar-next" onClick={() => go(index + 1)} disabled={last} title={`${t.next} (Alt+N)`} aria-label={t.next}
        className="hidden h-[26px] w-[26px] items-center justify-center rounded-full bg-accent-500 text-brand-900 hover:bg-accent-400 disabled:opacity-40 sm:flex">
        <Fwd className="h-3.5 w-3.5" />
      </button>
    </div>,
    bar,
  ) : null;

  // Folded on a screen with a top bar: the button in the bar is all that is left.
  if (st.min && inBar) return <><style>{MOTION}</style>{inBar}</>;

  if (st.min) {
    return (
      <>
        <style>{MOTION}</style>
        <div data-demo-guide="chip" data-guide-step={cur.label} data-guide-tour={tour.id} data-guide-act="drag" ref={card} dir={lang === 'ar' ? 'rtl' : 'ltr'}
          style={{ pointerEvents: 'auto', ...(chipAt ? { left: chipAt.x, top: chipAt.y, right: 'auto', bottom: 'auto' } : {}) }}
          className={cn('swgai-chip swgai-drag fixed z-[95] flex items-center gap-1 rounded-full border border-white/15 bg-brand-800 p-1 text-white shadow-2xl print:hidden', !chipAt && 'bottom-20', !chipAt && sideCls)}>
          <button type="button" data-guide-act="unfold" onClick={() => update({ min: false })} title={t.unfold} aria-label={t.unfold}
            className="flex items-center gap-2 rounded-full pe-2 text-xs font-semibold hover:bg-white/10">
            <GuideMark size={36} step={cur.step.id} />
            <span className="swgai-name" data-guide="name">{t.guide}</span>
            <span className="rounded-full bg-white/15 px-1.5 py-0.5 tabular-nums" dir="ltr">{cur.label}</span>
          </button>
          <button type="button" data-guide-act="next" onClick={() => go(index + 1)} disabled={last} title={`${t.next} (Alt+N)`} aria-label={t.next}
            className="me-0.5 flex h-8 w-8 items-center justify-center rounded-full bg-accent-500 text-brand-900 hover:bg-accent-400 disabled:opacity-40">
            <Fwd className="h-4 w-4" />
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <style>{MOTION}</style>
      {inBar}
      {here && <Ring pointers={cur.step.point} />}
      <div
        data-demo-guide="card" data-guide-step={cur.label} data-guide-tour={tour.id} ref={card} role="complementary" aria-label={t.guide} dir={lang === 'ar' ? 'rtl' : 'ltr'}
        style={{ pointerEvents: 'auto', ...(cardAt ? { left: cardAt.x, top: cardAt.y, right: 'auto', bottom: 'auto', maxHeight: Math.min(640, vh - cardAt.y - 12) } : {}) }}
        className={cn(
          'swgai-card fixed z-[95] flex max-h-[min(78vh,640px)] w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-2xl border border-brand-700/25 bg-card text-card-foreground shadow-2xl sm:w-[380px] print:hidden',
          !cardAt && 'bottom-20', !cardAt && sideCls,
        )}
      >
        {/* header: also the handle the card is dragged by */}
        <div data-guide-act="drag" title={t.drag} className="swgai-head swgai-drag flex items-center gap-2 px-2.5 py-2 text-white">
          <GuideMark size={34} step={cur.step.id} />
          <div className="min-w-0 flex-1 leading-tight">
            <div className="flex items-center gap-1 text-[13px] font-bold"><span className="swgai-name" data-guide="name">{t.guide}</span><GripVertical className="h-3 w-3 text-white/35" aria-hidden /></div>
            <div className="truncate text-[11px] text-white/75">
              {t.scene} {cur.scene.no} {t.of} {SCENES[SCENES.length - 1].no} · {t.step} <span dir="ltr" className="tabular-nums">{cur.label}</span>
            </div>
          </div>
          <IconBtn act="text" title={brief ? t.showText : t.hideText} onClick={() => update({ text: brief })} active={brief}>{brief ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</IconBtn>
          <IconBtn act="scenes" title={t.scenes} onClick={() => setList((v) => !v)} active={list}><List className="h-4 w-4" /></IconBtn>
          <IconBtn act="side" title={t.side} onClick={() => update(at ? { pos: undefined } : { side: flipped ? 'end' : 'start' })}><ArrowLeftRight className="h-4 w-4" /></IconBtn>
          <IconBtn act="fold" title={`${t.fold} (Alt+M)`} onClick={() => update({ min: true })}><Minus className="h-4 w-4" /></IconBtn>
          <IconBtn act="end" title={t.end} onClick={() => update({ on: false })}><X className="h-4 w-4" /></IconBtn>
        </div>
        <div className="h-1 bg-brand-700/15" aria-hidden>
          <div className="h-full bg-accent-500 transition-[width] duration-300" style={{ width: `${((index + 1) / STEPS.length) * 100}%` }} />
        </div>

        {list ? (
          <div className="flex-1 overflow-y-auto overscroll-contain p-2 text-sm">
            <div className="px-1 pb-2">
              <div className="px-1 pb-1 text-[11px] font-medium text-muted-foreground">{t.tours}</div>
              <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label={t.tours}>
                {(Object.keys(TOURS) as TourId[]).map((id) => {
                  const o = TOURS[id];
                  const on = id === tour.id;
                  return (
                    <button key={id} type="button" role="radio" aria-checked={on} data-guide-act={`tour-${id}`} onClick={() => { if (!on) pickTour(id); }}
                      className={cn('rounded-xl border px-2.5 py-2 text-start transition', on ? 'border-brand-600/50 bg-brand-600/10' : 'border-border hover:bg-muted')}>
                      <span className={cn('block text-[12.5px] font-bold leading-snug', on ? 'text-brand-700 dark:text-brand-300' : 'text-foreground')}>{o.title[lang]}</span>
                      <span className="block text-[11px] tabular-nums text-muted-foreground">{o.minutes} {t.minutes} · {o.steps.length} {t.steps}</span>
                      <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">{o.about[lang]}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex items-center justify-between px-2 pb-2 text-[11px] text-muted-foreground">
              <span className="font-medium">{t.scenes}</span>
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
          <div key={cur.step.id} className="swgai-step flex-1 overflow-y-auto overscroll-contain px-3.5 py-3 text-[13px] leading-relaxed">
            <div className="text-[11px] font-medium text-muted-foreground">{cur.scene.title[lang]}</div>
            <h2 className="mt-0.5 text-[15px] font-bold leading-snug text-foreground">{cur.step.title[lang]}</h2>

            {/* whose screen this is, and on which device */}
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
              {where === 'tablet' && <Chip tone="info" icon={<Tablet className="h-3.5 w-3.5" />}>{t.onTablet}{need ? <> · {ACCOUNTS[need]?.role[lang]}</> : null}</Chip>}
              {where === 'phone' && <Chip tone="info" icon={<Smartphone className="h-3.5 w-3.5" />}>{t.onPhone}</Chip>}
              {where === 'talk' && <Chip tone="muted" icon={<Telescope className="h-3.5 w-3.5" />}>{t.talk}</Chip>}
              {need && where !== 'tablet' && where !== 'phone' && (
                mine
                  ? <Chip tone="good" icon={<Check className="h-3.5 w-3.5" />}>{ACCOUNTS[need]?.role[lang]} · <span dir="ltr">{need}</span></Chip>
                  : <Chip tone="warn" icon={<UserRound className="h-3.5 w-3.5" />}>{t.account}: {ACCOUNTS[need]?.role[lang]} · <span dir="ltr">{need}</span></Chip>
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

            {/* what this screen is and does */}
            {brief && (
              <button type="button" data-guide-act="show-text" onClick={() => update({ text: true })}
                className="mt-2.5 flex items-center gap-1.5 rounded-lg border border-dashed border-brand-600/30 px-2.5 py-1.5 text-[12px] font-medium text-brand-700 hover:bg-brand-600/10 dark:text-brand-300">
                <Eye className="h-3.5 w-3.5" />{t.showText}
              </button>
            )}
            {!brief && <p data-guide-part="text" className="mt-2.5 text-foreground/90"><Text value={cur.step.say} lang={lang} /></p>}
            {!brief && cur.step.points && (
              <ul className="mt-1.5 space-y-1">
                {cur.step.points.map((p, i) => (
                  <li key={i} className="flex gap-2 text-[12px] text-foreground/85"><span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-accent-500" /><span><Text value={p} lang={lang} /></span></li>
                ))}
              </ul>
            )}

            {!brief && cur.step.shows && (
              <div className="mt-2.5 flex gap-2 rounded-lg bg-brand-600/10 px-2.5 py-2 text-[12px] text-foreground/85 ring-1 ring-brand-600/15">
                <Flag className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600 rtl:-scale-x-100 dark:text-brand-300" />
                <span><span className="font-semibold">{t.shows}: </span><Text value={cur.step.shows} lang={lang} /></span>
              </div>
            )}

            {/* how to see it for yourself */}
            {cur.step.do.length > 0 && (
              <section className="mt-3">
                <h3 className="mb-1 flex items-center gap-1 text-[11px] font-bold text-brand-700 dark:text-brand-300"><MousePointerClick className="h-3.5 w-3.5" />{t.do}</h3>
                <ol className="space-y-1.5">
                  {cur.step.do.map((d, i) => (
                    <li key={i} className="flex gap-2 text-[12px]">
                      <span className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-brand-700/90 text-[10px] font-bold text-white tabular-nums">{i + 1}</span>
                      <span className="min-w-0 flex-1 text-foreground/85"><Text value={d} lang={lang} /></span>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {!brief && cur.step.note && (
              <div className="mt-2.5 flex gap-2 rounded-lg bg-accent-500/10 px-2.5 py-2 text-[12px] text-foreground/90 ring-1 ring-accent-500/30">
                <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-600 dark:text-accent-400" />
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

function Chip({ tone, icon, children }: { tone: 'good' | 'warn' | 'info' | 'muted'; icon: React.ReactNode; children: React.ReactNode }) {
  const cls = {
    good: 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300',
    warn: 'bg-amber-500/15 text-amber-800 ring-amber-500/40 dark:text-amber-200',
    info: 'bg-sky-500/10 text-sky-800 ring-sky-500/30 dark:text-sky-200',
    muted: 'bg-muted text-muted-foreground ring-border',
  }[tone];
  return <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ring-1', cls)}>{icon}<span>{children}</span></span>;
}
