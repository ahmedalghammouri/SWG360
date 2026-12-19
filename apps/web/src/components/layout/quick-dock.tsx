'use client';

/**
 * QuickDock: the Quick Action dock at the foot of every page.
 *
 * A small handle opens a glass dock of the dozen moves people make all day,
 * grouped with thin dividers (lib/quick-actions.ts, DOCK_GROUPS). Icons magnify
 * as the cursor nears them, a label follows the cursor, live counts (waiting
 * for me, blocked orders, open andon, open NCRs) sit on their icons, and arrows
 * appear when the row is wider than the screen. It closes on a click outside,
 * on Escape and after moving to another page. Only actions the user may open,
 * in modules the plant has switched on, are shown; operators locked to the
 * floor do not get the dock.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion, AnimatePresence, useMotionValue, useSpring, useTransform, type MotionValue } from 'framer-motion';
import { Zap, X, ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { DOCK_GROUPS, type QuickAction } from '@/lib/quick-actions';
import { routePermission } from '@/lib/nav-permissions';
import { useModules } from '@/lib/plant';
import { useAuthStore } from '@/store/auth-store';
import { useSidebarStore } from '@/store/ui-store';
import { useIsNarrow } from '@/hooks/use-media-query';
import { useSidebarCounts } from './sidebar';

const BASE = 42; // resting icon box (px)
const MAX = 62; // magnified icon box (px)
const RANGE = 120; // cursor distance over which the magnification falls off (px)

function DockIcon({ action, label, mouseX, active, count, onHover }: {
  action: QuickAction; label: string; mouseX: MotionValue<number>; active: boolean; count: number;
  onHover: (label: string | null) => void;
}) {
  const ref = useRef<HTMLAnchorElement>(null);
  const Icon = action.icon;
  // Distance from the cursor to this icon's centre, in viewport coordinates (safe when the row scrolls).
  const distance = useTransform(mouseX, (val) => {
    const b = ref.current?.getBoundingClientRect();
    if (!b) return RANGE + 1;
    return val - (b.x + b.width / 2);
  });
  const sizeSync = useTransform(distance, [-RANGE, 0, RANGE], [BASE, MAX, BASE], { clamp: true });
  const size = useSpring(sizeSync, { mass: 0.1, stiffness: 170, damping: 14 });
  const iconScale = useTransform(size, [BASE, MAX], [1, 1.35]);
  const lift = useTransform(size, [BASE, MAX], [0, -6]);

  return (
    <Link
      ref={ref}
      href={action.href}
      target={action.newTab ? '_blank' : undefined}
      rel={action.newTab ? 'noopener noreferrer' : undefined}
      aria-label={label}
      onMouseEnter={() => onHover(label)}
      onFocus={() => onHover(label)}
      onBlur={() => onHover(null)}
      className="flex shrink-0 items-center justify-center rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
    >
      <motion.div
        style={{ width: size, height: size, y: lift }}
        className={cn(
          'relative flex items-center justify-center rounded-2xl border shadow-sm transition-colors',
          'bg-gradient-to-b from-card to-card/70',
          active ? 'border-brand-500/60 ring-1 ring-brand-500/30' : 'border-border/60 hover:border-brand-500/40',
        )}
      >
        <motion.span style={{ scale: iconScale }} className="flex items-center justify-center">
          <Icon size={18} className={action.tone} />
        </motion.span>
        {count > 0 && (
          <span className="absolute -top-1.5 -end-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-semibold inline-flex items-center justify-center tabular-nums ring-2 ring-background">
            {count > 99 ? '99+' : count}
          </span>
        )}
        {active && <span className="absolute -bottom-1.5 h-1 w-1 rounded-full bg-brand-500 shadow shadow-brand-500/50" />}
      </motion.div>
    </Link>
  );
}

export function QuickDock() {
  const { t, i18n } = useTranslation('nav');
  const tn = (label: string) => t(label, { keySeparator: false, nsSeparator: false, defaultValue: label });
  const isRtl = i18n.dir() === 'rtl';
  const pathname = usePathname();
  const isCollapsed = useSidebarStore((s) => s.isCollapsed);
  const narrow = useIsNarrow();
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const user = useAuthStore((s) => s.user);
  const { isOn } = useModules();
  const counts = useSidebarCounts();

  const [open, setOpen] = useState(false);
  const mouseX = useMotionValue(Infinity);
  const wrapRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  // Hidden icons before / after the visible part of the row, in reading order.
  const [edges, setEdges] = useState({ start: false, end: false });

  // What this user may open, in the modules the plant runs.
  const groups = useMemo(() => DOCK_GROUPS
    .map((g) => g.filter((a) => {
      const path = a.href.split('?')[0];
      if (!isOn(path)) return false;
      const need = routePermission(path);
      return !need || hasPermission(need);
    }))
    .filter((g) => g.length > 0),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [isOn, hasPermission, user?.permissions]);

  const labelX = useTransform(mouseX, (val) => {
    const b = shellRef.current?.getBoundingClientRect();
    return b ? val - b.left : 0;
  });

  const updateEdges = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const scrolled = Math.abs(el.scrollLeft); // negative in a right-to-left row
    setEdges({ start: scrolled > 4, end: scrolled + el.clientWidth < el.scrollWidth - 4 });
  }, []);

  // Towards the start (-1) or the end (+1) of the row, whatever the reading direction.
  const scrollByDir = (dir: 1 | -1) => {
    scrollRef.current?.scrollBy({ left: dir * (isRtl ? -260 : 260), behavior: 'smooth' });
  };

  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(updateEdges);
    window.addEventListener('resize', updateEdges);
    return () => { cancelAnimationFrame(id); window.removeEventListener('resize', updateEdges); };
  }, [open, updateEdges, groups]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  useEffect(() => { setOpen(false); }, [pathname]);

  // Operators locked to the floor see only their terminal.
  if (!hasPermission('platform:access') || groups.length === 0) return null;

  const StartChevron = isRtl ? ChevronRight : ChevronLeft;
  const EndChevron = isRtl ? ChevronLeft : ChevronRight;
  const isActive = (href: string) => {
    const path = href.split('?')[0];
    return !href.includes('?') && (pathname === path || pathname.startsWith(path + '/'));
  };

  return (
    // Centred over the page, beside the sidebar; only the dock and its handle take clicks.
    <div
      className="pointer-events-none fixed bottom-3 z-[60] flex justify-center print:hidden transition-[inset-inline-start] duration-300 ease-in-out"
      style={{ insetInlineStart: narrow ? 0 : isCollapsed ? 64 : 260, insetInlineEnd: 0 }}
    >
      <div ref={wrapRef} className="pointer-events-auto flex flex-col items-center gap-2 max-w-full px-3">
        <AnimatePresence>
          {open && (
            <motion.div
              ref={shellRef}
              role="toolbar"
              aria-label={tn('Quick actions')}
              initial={{ opacity: 0, y: 24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 320, damping: 28 }}
              className={cn(
                'relative flex h-[74px] max-w-full items-center rounded-[1.6rem] px-2',
                'border border-border/60 bg-gradient-to-b from-background/90 to-background/70',
                'shadow-[0_18px_50px_-12px_rgba(0,0,0,0.45)] ring-1 ring-black/5 backdrop-blur-2xl',
              )}
            >
              {/* glass highlight */}
              <span className="pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent" />
              {edges.start && <span className="pointer-events-none absolute inset-y-2 start-1 z-[5] w-12 rounded-s-[1.4rem] bg-gradient-to-r rtl:bg-gradient-to-l from-background/95 to-transparent" />}
              {edges.end && <span className="pointer-events-none absolute inset-y-2 end-1 z-[5] w-12 rounded-e-[1.4rem] bg-gradient-to-l rtl:bg-gradient-to-r from-background/95 to-transparent" />}

              {/* label that follows the cursor (the outer box places it, the inner one animates) */}
              <motion.div style={{ left: labelX, x: '-50%' }} className="pointer-events-none absolute bottom-full mb-3 z-20">
                <AnimatePresence>
                  {hovered && (
                    <motion.div
                      initial={{ opacity: 0, y: 6, scale: 0.9 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.9 }}
                      transition={{ duration: 0.12 }}
                      className="relative whitespace-nowrap rounded-lg border border-border/60 bg-popover px-2.5 py-1 text-[11px] font-medium text-popover-foreground shadow-xl"
                    >
                      {hovered}
                      <span className="absolute left-1/2 top-full h-2 w-2 -translate-x-1/2 -translate-y-1 rotate-45 border-b border-r border-border/60 bg-popover" />
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>

              <AnimatePresence>
                {edges.start && (
                  <motion.button
                    initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                    onClick={() => scrollByDir(-1)}
                    aria-label={tn('Show earlier actions')}
                    className="absolute start-1 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-border/60 bg-background/90 text-muted-foreground shadow-lg backdrop-blur hover:text-foreground"
                  >
                    <StartChevron size={16} />
                  </motion.button>
                )}
              </AnimatePresence>

              <div
                ref={scrollRef}
                onScroll={updateEdges}
                onMouseMove={(e) => mouseX.set(e.clientX)}
                onMouseLeave={() => { mouseX.set(Infinity); setHovered(null); }}
                className="no-scrollbar flex h-full items-center gap-1.5 overflow-x-auto overflow-y-hidden px-1"
              >
                {groups.map((g, gi) => (
                  <React.Fragment key={gi}>
                    {gi > 0 && <span aria-hidden className="mx-1 h-9 w-px shrink-0 bg-gradient-to-b from-transparent via-border to-transparent" />}
                    {g.map((a) => (
                      <DockIcon
                        key={a.href + a.label}
                        action={a}
                        label={tn(a.label)}
                        mouseX={mouseX}
                        onHover={setHovered}
                        active={isActive(a.href)}
                        count={a.countKey ? counts[a.countKey] ?? 0 : 0}
                      />
                    ))}
                  </React.Fragment>
                ))}
              </div>

              <AnimatePresence>
                {edges.end && (
                  <motion.button
                    initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                    onClick={() => scrollByDir(1)}
                    aria-label={tn('Show more actions')}
                    className="absolute end-1 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-border/60 bg-background/90 text-muted-foreground shadow-lg backdrop-blur hover:text-foreground"
                  >
                    <EndChevron size={16} />
                  </motion.button>
                )}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>

        {/* the handle, always there */}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className={cn(
            'flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium shadow-lg backdrop-blur-md transition-all',
            open
              ? 'border-brand-500/50 bg-brand-500/15 text-brand-700 dark:text-brand-300'
              : 'border-border/60 bg-background/85 text-muted-foreground hover:border-brand-500/40 hover:text-foreground',
          )}
        >
          {open ? <X size={13} /> : <Zap size={13} className="text-accent-500 fill-accent-500/30" />}
          <span>{open ? tn('Close') : tn('Quick actions')}</span>
        </button>
      </div>
    </div>
  );
}
