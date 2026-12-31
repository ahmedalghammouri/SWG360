'use client';

import React, { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Grip, Gauge, ClipboardList, GitPullRequest, LayoutGrid, Clock, TabletSmartphone, Boxes, FlaskConical, BadgeCheck, ShieldAlert,
  GitBranch, BookOpen, Truck, HardHat, ScanEye, Table2, Network, ArrowLeftRight, Bell,
  ChevronDown, ChevronRight, ChevronLeft, Map, LogOut, ExternalLink,
  PackageSearch, Flame, Cog, ClipboardSignature, ScanSearch, PackageCheck, BarChart3, Target, FileBarChart, Brain,
  Factory, Activity, ChartGantt, Tablet, Workflow, Database, Box, Inbox, Route, LineChart, Waypoints,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { AssistantGlyph } from '@/components/assistant/mark';
import { useSidebarStore } from '@/store/ui-store';
import { useAuthStore } from '@/store/auth-store';
import { useFactoryStore } from '@/store/factory-store';
import { useNotificationStore } from '@/store/notification-store';
import { filterNavByPermission } from '@/lib/nav-permissions';
import { filterNavByModule, useModules } from '@/lib/plant';
import { roleKey } from '@/components/swg/form-bits';
import { ADMIN_GROUPS, ADMIN_MODULES, ADMIN_OVERVIEW, pageNeed } from '@/components/swg/admin';
import { api } from '@/services/api.client';
import { NAV_CATEGORIES } from '@/lib/quick-actions';
import { useInbox } from '@/lib/inbox';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

interface NavItem {
  label: string;
  href?: string;
  icon?: React.ElementType;
  badge?: string | number;
  badgeVariant?: 'default' | 'destructive' | 'secondary' | 'outline';
  badgeDynamic?: boolean;
  dynamicKey?: string;
  children?: NavItem[];
  permission?: string | string[];
  openNewTab?: boolean;
  /** App landing route — renders an "open in new window" icon on the group header. */
  appHref?: string;
  /** When set, this entry renders as a section divider/label (not a link). */
  section?: string;
}

/**
 * The menu is grouped by how a switchgear panel moves through the plant (the
 * categories live in lib/quick-actions.ts, shared with the Apps page and the
 * Quick Action dock): watch the floor, measure it, plan and engineer the work,
 * build it, feed it, prove it, trace it, ship it, keep people safe, run the plant.
 * Each category folds on a click of its title, and the one holding the open page
 * stays open.
 */
const S = NAV_CATEGORIES;
const navItems: NavItem[] = [
  { label: 'Apps', href: '/apps', icon: Grip },
  { label: 'Waiting for me', href: '/inbox', icon: Inbox, dynamicKey: 'inbox', badgeVariant: 'default' },
  { section: S.operations.key, label: S.operations.key, icon: S.operations.icon },
  { label: 'Main dashboard', href: '/cockpit', icon: Gauge, badge: 'Live', badgeVariant: 'default' },
  { label: 'Shop floor', href: '/shop-floor', icon: Factory, badge: 'Live', badgeVariant: 'default' },
  { label: 'Digital twin', href: '/twin', icon: Box, badge: '3D', badgeVariant: 'outline' },
  { label: 'WIP board', href: '/wip', icon: LayoutGrid, dynamicKey: 'wipPanels', badgeVariant: 'secondary' },
  { section: S.performance.key, label: S.performance.key, icon: S.performance.icon },
  { label: 'Department dashboards', href: '/dashboards', icon: BarChart3 },
  { label: 'OEE', href: '/oee', icon: Activity, badge: 'Live', badgeVariant: 'default' },
  { label: 'KPIs', href: '/kpis', icon: Target },
  { label: 'Reports', href: '/reports', icon: FileBarChart },
  { label: 'AI centre', href: '/insights', icon: Brain },
  { label: 'AI chat assistant', href: '/assistant', icon: AssistantGlyph },
  { section: S.planning.key, label: S.planning.key, icon: S.planning.icon },
  { label: 'Orders and planning', href: '/orders', icon: ClipboardList, dynamicKey: 'blockedOrders', badgeVariant: 'destructive' },
  { label: 'Production schedule', href: '/schedule', icon: ChartGantt, badge: 'Gantt', badgeVariant: 'default' },
  { label: 'Production preparation', href: '/preparation', icon: PackageSearch },
  { label: 'Work cycle', href: '/cycle', icon: Waypoints },
  { label: 'Job journey', href: '/jobs', icon: Route },
  { label: 'Engineering changes', href: '/engineering/ecn', icon: GitPullRequest },
  { section: S.execution.key, label: S.execution.key, icon: S.execution.icon },
  { label: 'Operator tablet', href: '/hub', icon: Tablet, badge: 'Tablet', badgeVariant: 'outline' },
  { label: 'Station terminal', href: '/station', icon: TabletSmartphone, dynamicKey: 'openAndon', badgeVariant: 'destructive' },
  { label: 'Copper and busbar shop', href: '/copper', icon: Flame },
  { label: 'Approvals and handover', href: '/approvals', icon: ClipboardSignature },
  { label: 'Labour tracking', href: '/labour', icon: Clock },
  { section: S.materials.key, label: S.materials.key, icon: S.materials.icon },
  { label: 'Materials & IQC', href: '/materials', icon: Boxes },
  { label: 'Equipment and calibration', href: '/equipment', icon: Cog },
  { section: S.quality.key, label: S.quality.key, icon: S.quality.icon },
  { label: 'Integrated quality inspection', href: '/iqi', icon: ScanSearch },
  { label: 'Test bay', href: '/test', icon: FlaskConical },
  { label: 'Factory acceptance', href: '/fat', icon: BadgeCheck },
  { label: 'Quality control centre', href: '/quality', icon: ShieldAlert, dynamicKey: 'openNcrs', badgeVariant: 'destructive' },
  { label: 'Quality analysis', href: '/quality/analytics', icon: LineChart },
  { section: S.trace.key, label: S.trace.key, icon: S.trace.icon },
  { label: 'Genealogy', href: '/genealogy', icon: Workflow },
  { label: 'Trace search', href: '/trace', icon: GitBranch },
  { label: 'Data books', href: '/databook', icon: BookOpen },
  { section: S.shipping.key, label: S.shipping.key, icon: S.shipping.icon },
  { label: 'Shipping preparation', href: '/shipping', icon: PackageCheck },
  { label: 'Dispatch', href: '/dispatch', icon: Truck },
  { section: S.safety.key, label: S.safety.key, icon: S.safety.icon },
  { label: 'Permits, LOTO & alerts', href: '/safety', icon: HardHat, dynamicKey: 'safetyAlerts', badgeVariant: 'destructive' },
  { label: 'AI vision', href: '/vision', icon: ScanEye },
  // Administration is part of the menu, not a page apart: a group for each
  // part of the plant, a page for each list (the map is components/swg/admin).
  { section: S.admin.key, label: S.admin.key, icon: S.admin.icon },
  { label: ADMIN_OVERVIEW.title, href: ADMIN_OVERVIEW.href, icon: ADMIN_OVERVIEW.icon, permission: ADMIN_OVERVIEW.need, dynamicKey: 'setupMissing', badgeVariant: 'destructive' },
  ...ADMIN_GROUPS.map((g): NavItem => ({
    label: g.title, icon: g.icon,
    children: g.pages.map((p) => ({ label: p.title, href: p.href, icon: p.icon, permission: pageNeed(p, g) })),
  })),
  {
    label: 'Data and integration', icon: Database,
    children: [
      { label: 'Records', href: '/data', icon: Table2 },
      { label: 'Data model', href: '/data-model', icon: Network },
      { label: 'ERP integration', href: '/integration', icon: ArrowLeftRight },
    ],
  },
  { label: ADMIN_MODULES.title, href: ADMIN_MODULES.href, icon: ADMIN_MODULES.icon, permission: ADMIN_MODULES.need },
];

/** Operators are locked to the floor: the tablet home and the station terminal. */
const lockedNavItems: NavItem[] = [
  { label: 'Operator tablet', href: '/hub', icon: Tablet },
  { label: 'Station terminal', href: '/station', icon: TabletSmartphone, dynamicKey: 'openAndon', badgeVariant: 'destructive' },
];

const FOLDED_KEY = 'swg360-nav-folded';

const bottomNavItems: NavItem[] = [
  { label: 'Notifications', href: '/notifications', icon: Bell, badgeDynamic: true, badgeVariant: 'destructive' },
];

// ── Live counts — one cockpit query feeds every badge ────────────────────────

export function useSidebarCounts(): Record<string, number> {
  const { data } = useQuery({
    queryKey: ['sidebar-counts'],
    queryFn: () => api.get<{ kpis: Record<string, number>; orders?: { blocked?: number } }>('/cockpit').catch(() => null),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
  // What the plant still needs before a real order: the same check as Plant readiness.
  const canSetUp = useAuthStore((s) => s.hasPermission)('admin:read');
  const readiness = useQuery({
    queryKey: ['plant-readiness'],
    queryFn: () => api.get<{ checks: Array<{ ok: boolean; level: string }> }>('/plant/readiness'),
    enabled: canSetUp, retry: false, staleTime: 60_000,
  });
  // what waits for the user now, the same list as the header and the /inbox page
  const inbox = useInbox();
  const k = data?.kpis ?? {};
  return {
    inbox: inbox.data?.counts.total ?? 0,
    blockedOrders: data?.orders?.blocked ?? 0,
    wipPanels: k.wipPanels ?? 0,
    openAndon: k.openAndon ?? 0,
    openNcrs: k.openNcrs ?? 0,
    safetyAlerts: k.safetyAlerts ?? 0,
    setupMissing: readiness.data?.checks.filter((c) => !c.ok && c.level === 'required').length ?? 0,
  };
}

// ── SidebarItem ─────────────────────────────────────────────────

interface SidebarItemProps {
  item: NavItem;
  isCollapsed: boolean;
  depth?: number;
  dynamicBadge?: number;
  countsMap?: Record<string, number>;
}

/** Every href that appears anywhere in the nav (incl. nested + bottom items). */
function collectHrefs(items: NavItem[]): string[] {
  const out: string[] = [];
  for (const it of items) {
    if (it.href) out.push(it.href);
    if (it.children) out.push(...collectHrefs(it.children));
  }
  return out;
}
const ALL_NAV_HREFS = collectHrefs([...navItems, ...lockedNavItems, ...bottomNavItems]);

/**
 * The single best-matching nav href for a path. The longest prefix that matches
 * on a path boundary wins, so a parent index route (e.g. `/maintenance`) is
 * never left highlighted on a child page (`/maintenance/scheduling`) while a
 * detail page (`/maintenance/work-orders/123`) still lights its list item.
 */
function resolveActiveHref(pathname: string): string | null {
  let best: string | null = null;
  for (const href of ALL_NAV_HREFS) {
    // `/dashboard` (Home) is an index-only route — never matched as a prefix.
    const matches = href === '/dashboard'
      ? pathname === href
      : pathname === href || pathname.startsWith(href + '/');
    if (matches && (best === null || href.length > best.length)) best = href;
  }
  return best;
}

/** True when this item (or, for a group, any descendant) is the active href. */
function subtreeContainsHref(item: NavItem, activeHref: string | null): boolean {
  if (!activeHref) return false;
  if (item.href) return item.href === activeHref;
  return item.children?.some(c => subtreeContainsHref(c, activeHref)) ?? false;
}

/** Sum of every dynamic-count alert under an item — recurses through sub-groups so
 *  an app/sub-group surfaces the badge of any descendant page (Change Requests,
 *  Reschedules, open WOs/NCRs, downtime, etc.) no matter how deeply nested. */
function subtreeAlertCount(item: NavItem, countsMap?: Record<string, number>): number {
  let n = item.dynamicKey && countsMap ? (countsMap[item.dynamicKey] ?? 0) : 0;
  if (item.children) for (const c of item.children) n += subtreeAlertCount(c, countsMap);
  return n;
}

function SidebarItem({ item, isCollapsed, depth = 0, dynamicBadge, countsMap }: SidebarItemProps) {
  const pathname = usePathname();
  const activeHref = resolveActiveHref(pathname);
  const { t, i18n } = useTranslation('nav');
  // nav keys are the literal English labels → disable key/ns separators, fall back to English.
  const label = t(item.label, { keySeparator: false, nsSeparator: false, defaultValue: item.label });
  const isRtl = i18n.dir() === 'rtl';
  const [isOpen, setIsOpen] = useState(() => {
    if (!item.children) return false;
    return subtreeContainsHref(item, resolveActiveHref(pathname));
  });

  const isActive = item.href
    ? item.href === activeHref
    : subtreeContainsHref(item, activeHref);

  // Open the group that holds the page you navigate to (it may start closed).
  useEffect(() => {
    if (item.children && isActive) setIsOpen(true);
  }, [item.children, isActive]);
  const expandSidebar = useSidebarStore((st) => st.expand);

  const Icon = item.icon;

  // Keep the open page in sight: Administration sits low in a long menu.
  const linkRef = React.useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (item.href && isActive && !isCollapsed) linkRef.current?.scrollIntoView({ block: 'nearest' });
  }, [isActive, isCollapsed]);


  // Resolve badge: static > dynamic-notification > dynamic-count
  const resolvedBadge = (() => {
    if (item.badge !== undefined) return item.badge;
    if (item.badgeDynamic && dynamicBadge && dynamicBadge > 0) return dynamicBadge;
    if (item.dynamicKey && countsMap) {
      const n = countsMap[item.dynamicKey] ?? 0;
      return n > 0 ? n : undefined;
    }
    return undefined;
  })();

  // Parent groups bubble up the combined count of every alerting descendant page.
  const childAlertCount = item.children ? subtreeAlertCount(item, countsMap) : 0;
  const childHasAlert = childAlertCount > 0;

  if (item.children) {
    return (
      <div className="relative group/app">
        <button
          onClick={() => { if (isCollapsed) { expandSidebar(); setIsOpen(true); } else setIsOpen(!isOpen); }}
          title={isCollapsed ? label : undefined}
          className={cn(
            'w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150 group',
            isActive
              ? 'bg-sidebar-accent/70 text-sidebar-foreground'
              : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground',
            isCollapsed && 'justify-center px-2',
          )}
        >
          <span className="relative shrink-0">
            {Icon && <Icon className={cn(isActive && 'text-sidebar-primary')} size={18} />}
            {childHasAlert && (
              <span className="absolute -top-0.5 -end-0.5 w-2 h-2 rounded-full bg-destructive ring-2 ring-sidebar" />
            )}
          </span>
          {!isCollapsed && (
            <>
              <span className="flex-1 text-start truncate">
                {label}
              </span>
              {/* Bubbled alert count from descendant pages (hidden while expanded
                  so it doesn't duplicate the per-page badges shown below). */}
              {childHasAlert && !isOpen && (
                <span className="shrink-0 min-w-[18px] h-[18px] px-1 rounded-full bg-destructive/90 text-destructive-foreground text-[10px] font-semibold inline-flex items-center justify-center tabular-nums">
                  {childAlertCount > 99 ? '99+' : childAlertCount}
                </span>
              )}
              <ChevronDown
                size={14}
                className={cn('shrink-0 transition-transform duration-200', isOpen && 'rotate-180')}
              />
            </>
          )}
        </button>

        {/* Open this app in a separate window (multi-app multitasking) */}
        {item.appHref && !isCollapsed && (
          <button
            onClick={(e) => { e.stopPropagation(); window.open(item.appHref!, '_blank', 'noopener'); }}
            title={`${label} — open in new window`}
            className="absolute end-8 top-2.5 p-1 rounded text-sidebar-foreground/40 hover:text-sidebar-primary opacity-0 group-hover/app:opacity-100 transition-opacity"
          >
            <ExternalLink size={13} />
          </button>
        )}

        {isOpen && !isCollapsed && (
          <div className="overflow-hidden ms-[21px] mt-0.5 mb-1 ps-2 border-s border-sidebar-border/70 space-y-0.5">
            {item.children.map((child) => (
              <SidebarItem
                key={child.href || child.label}
                item={child}
                isCollapsed={false}
                depth={depth + 1}
                countsMap={countsMap}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  const content = (
    <Link
      ref={linkRef}
      href={item.href!}
      target={item.openNewTab ? '_blank' : undefined}
      rel={item.openNewTab ? 'noopener noreferrer' : undefined}
      className={cn(
        'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150 group',
        isActive
          ? 'bg-sidebar-primary/15 text-sidebar-primary shadow-sm'
          : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground',
        isCollapsed && 'justify-center px-2',
        depth > 0 && 'py-1.5 px-2.5 text-[13px] gap-2.5',
      )}
      title={label}
    >
      {Icon && (
        <Icon
          size={depth > 0 ? 15 : 18}
          className={cn('shrink-0', isActive && 'text-sidebar-primary')}
        />
      )}
      {!isCollapsed && (
        <>
          <span className="flex-1 truncate">
            {label}
          </span>
          {resolvedBadge !== undefined && (typeof resolvedBadge === 'string' ? (
            // A word badge (Live, Gantt, Tablet, New) tags the kind of page.
            <span className={cn(
              'ms-auto shrink-0 inline-flex items-center gap-1 rounded-full px-1.5 h-4 text-[9px] font-semibold uppercase tracking-wide',
              resolvedBadge === 'Live' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : resolvedBadge === 'New' ? 'bg-accent-500/15 text-accent-700 dark:text-accent-400'
                : 'bg-sidebar-accent text-sidebar-foreground/60',
            )}>
              {resolvedBadge === 'Live' && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />}
              {t(resolvedBadge, { keySeparator: false, nsSeparator: false, defaultValue: resolvedBadge })}
            </span>
          ) : (
            <Badge
              variant={item.badgeVariant || 'secondary'}
              className="ms-auto text-[10px] h-4 min-w-4 px-1"
            >
              {resolvedBadge > 99 ? '99+' : resolvedBadge}
            </Badge>
          ))}
        </>
      )}
    </Link>
  );

  if (isCollapsed) {
    return (
      <TooltipProvider delayDuration={0}>
        <Tooltip>
          <TooltipTrigger asChild>{content}</TooltipTrigger>
          <TooltipContent side={isRtl ? 'left' : 'right'} className="font-medium">
            {label}
            {resolvedBadge !== undefined && (
              <Badge variant={item.badgeVariant || 'secondary'} className="ms-2 text-[10px]">
                {resolvedBadge}
              </Badge>
            )}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }

  return content;
}

// ── BackToMapButton ──────────────────────────────────────────────

function BackToMapButton({ isCollapsed }: { isCollapsed: boolean }) {
  const router = useRouter();
  const { t, i18n } = useTranslation('shell');
  const isRtl = i18n.dir() === 'rtl';
  const { selectedFactory, clearFactory } = useFactoryStore();
  const { logout } = useAuthStore();

  function handleBackToMap() {
    logout();
    clearFactory();
    router.push('/');
  }

  const btn = (
    <button
      onClick={handleBackToMap}
      className={cn(
        'w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-semibold transition-all duration-200 group relative overflow-hidden',
        'border border-cyan-500/30 hover:border-cyan-500/60 dark:border-cyan-500/20 dark:hover:border-cyan-500/50',
        'bg-gradient-to-r from-cyan-500/10 to-blue-500/10 hover:from-cyan-500/20 hover:to-blue-500/15 dark:from-cyan-500/5 dark:to-blue-500/5 dark:hover:from-cyan-500/15 dark:hover:to-blue-500/10',
        'text-cyan-700 hover:text-cyan-800 dark:text-cyan-400/70 dark:hover:text-cyan-300',
        isCollapsed && 'justify-center px-2',
      )}
    >
      <span className="absolute start-0 top-0 h-full w-0.5 bg-cyan-500/60 group-hover:bg-cyan-600 dark:bg-cyan-400/50 dark:group-hover:bg-cyan-400 transition-colors" />
      <Map size={15} className="shrink-0 text-cyan-600 group-hover:text-cyan-700 dark:text-cyan-400 dark:group-hover:text-cyan-300 transition-colors" />
      {!isCollapsed && (
        <>
          <div className="flex-1 min-w-0 overflow-hidden">
            <div className="whitespace-nowrap leading-tight">
              {selectedFactory ? (
                <>
                  <span className="text-[10px] text-cyan-700/60 dark:text-cyan-400/50 block font-mono tracking-wider uppercase">
                    {selectedFactory.code}
                  </span>
                  <span className="text-[11px] truncate block">{t('switchFactory')}</span>
                </>
              ) : (
                <span className="text-[11px]">{t('backToMap')}</span>
              )}
            </div>
          </div>
          <LogOut size={12} className="shrink-0 opacity-40 group-hover:opacity-80 transition-opacity" />
        </>
      )}
    </button>
  );

  if (isCollapsed) {
    return (
      <TooltipProvider delayDuration={0}>
        <Tooltip>
          <TooltipTrigger asChild>{btn}</TooltipTrigger>
          <TooltipContent side={isRtl ? 'left' : 'right'} className="font-medium text-xs">
            {selectedFactory ? `${t('switchFactory')} (${selectedFactory.code})` : t('backToMap')}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }

  return btn;
}

// ── Sidebar ──────────────────────────────────────────────────────

export function Sidebar() {
  const { isCollapsed, toggle } = useSidebarStore();
  const { user, hasPermission } = useAuthStore();
  const { unreadCount } = useNotificationStore();
  const countsMap = useSidebarCounts();
  const { t, i18n } = useTranslation('nav');
  const { t: ts } = useTranslation('shell');
  const { t: tRole } = useTranslation('swg');
  const isRtl = i18n.dir() === 'rtl';
  const tn = (label: string) => t(label, { keySeparator: false, nsSeparator: false, defaultValue: label });

  // Show only what the user's permissions allow. Recomputed when the permission
  // set changes (login / role edit). SUPER_ADMIN sees everything (hasPermission).
  // The permission set lives in browser storage, so the server cannot know it:
  // render the menu after mount, or server and client HTML would disagree.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // Station-locked roles (operators) live on the terminal only: show just that.
  const locked = mounted && !hasPermission('platform:access');
  // Modules the plant has switched off leave the menu (Administration, Modules).
  const { isOn } = useModules();
  const visibleNav = useMemo(
    () => (!mounted ? [] : locked ? lockedNavItems : filterNavByModule(filterNavByPermission(navItems, hasPermission), isOn)),
    [mounted, locked, hasPermission, user?.permissions, isOn],
  );
  const visibleBottomNav = useMemo(
    () => (mounted && !locked ? filterNavByPermission(bottomNavItems, hasPermission) : []),
    [mounted, locked, hasPermission, user?.permissions],
  );

  // The menu in its categories: the items before the first category, then one block per category.
  const blocks = useMemo(() => {
    const out: Array<{ section?: NavItem; items: NavItem[] }> = [{ items: [] }];
    for (const it of visibleNav) {
      if (it.section) out.push({ section: it, items: [] });
      else out[out.length - 1].items.push(it);
    }
    return out.filter((b) => b.items.length > 0);
  }, [visibleNav]);

  // Folded categories are remembered on this browser; the one holding the open page unfolds.
  const pathname = usePathname();
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    try { setFolded(new Set(JSON.parse(localStorage.getItem(FOLDED_KEY) ?? '[]'))); } catch { /* first visit */ }
  }, []);
  const saveFolded = (next: Set<string>) => {
    setFolded(next);
    try { localStorage.setItem(FOLDED_KEY, JSON.stringify([...next])); } catch { /* private mode */ }
  };
  const toggleSection = (key: string) => {
    const next = new Set(folded);
    if (next.has(key)) next.delete(key); else next.add(key);
    saveFolded(next);
  };
  useEffect(() => {
    const active = resolveActiveHref(pathname);
    const holder = blocks.find((b) => b.section && b.items.some((it) => subtreeContainsHref(it, active)));
    if (holder?.section?.section && folded.has(holder.section.section)) {
      const next = new Set(folded);
      next.delete(holder.section.section);
      saveFolded(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, blocks]);

  return (
    <motion.aside
      animate={{ width: isCollapsed ? 64 : 260 }}
      transition={{ duration: 0.3, ease: 'easeInOut' }}
      className="fixed start-0 top-0 h-full z-50 flex flex-col bg-sidebar border-e border-sidebar-border overflow-hidden"
    >
      {/* Logo */}
      <div className="flex items-center h-16 px-3 border-b border-sidebar-border shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          {/* Brand mark */}
          <div
            className="shrink-0 w-9 h-9 rounded-lg flex items-center justify-center font-black text-[10px] tracking-tight text-[#0B5134]"
            style={{ background: 'linear-gradient(135deg, #FFD84D, #F5B800)' }}
            aria-label="Industry360"
          >
            I360
          </div>
          {!isCollapsed && (
            <div className="overflow-hidden">
              <div className="whitespace-nowrap leading-none">
                <span className="font-black text-[15px] tracking-tight text-brand-700 dark:text-brand-200">Industry</span>
                <span className="font-bold text-[15px] tracking-tight text-accent-600 dark:text-accent-400">360°</span>
              </div>
              <div className="text-sidebar-foreground/35 text-[9px] font-semibold tracking-[0.12em] uppercase whitespace-nowrap mt-0.5">
                {ts('tagline')}
              </div>
            </div>
          )}
        </div>

        <button
          onClick={toggle}
          className={cn(
            'ms-auto p-1.5 rounded-md text-sidebar-foreground/40 hover:text-sidebar-foreground hover:bg-sidebar-accent/50 transition-colors',
            isCollapsed && 'mx-auto',
          )}
        >
          {(isCollapsed ? !isRtl : isRtl) ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto overflow-x-hidden py-3 px-2 no-scrollbar">
        {blocks.map((block, bi) => {
          const sec = block.section;
          const items = block.items.map((item) => (
            <SidebarItem
              key={item.href || item.label}
              item={item}
              isCollapsed={isCollapsed}
              dynamicBadge={item.badgeDynamic ? unreadCount : undefined}
              countsMap={countsMap}
            />
          ));
          if (!sec) return <div key="top" className="space-y-0.5">{items}</div>;
          if (isCollapsed) {
            return (
              <div key={`sec:${sec.section}`} className="space-y-0.5">
                <div className="my-2 mx-2 border-t border-sidebar-border/60" />
                {items}
              </div>
            );
          }
          const isFolded = folded.has(sec.section!);
          const alerts = isFolded ? block.items.reduce((n, it) => n + subtreeAlertCount(it, countsMap), 0) : 0;
          const SecIcon = sec.icon;
          return (
            <div key={`sec:${sec.section}`} className={cn(bi > 0 && 'pt-2')}>
              <button
                type="button"
                onClick={() => toggleSection(sec.section!)}
                aria-expanded={!isFolded}
                className="group/sec w-full flex items-center gap-2 px-3 py-1.5 rounded-md text-[10.5px] font-semibold uppercase tracking-wider text-sidebar-foreground/45 hover:text-sidebar-foreground/80 hover:bg-sidebar-accent/30 transition-colors select-none"
              >
                {SecIcon && <SecIcon size={12} className="shrink-0 opacity-70 group-hover/sec:opacity-100" />}
                <span className="flex-1 text-start truncate">{tn(sec.section!)}</span>
                {alerts > 0 && (
                  <span className="shrink-0 min-w-[16px] h-4 px-1 rounded-full bg-destructive/90 text-destructive-foreground text-[9px] font-semibold inline-flex items-center justify-center tabular-nums normal-case tracking-normal">
                    {alerts > 99 ? '99+' : alerts}
                  </span>
                )}
                <ChevronDown size={12} className={cn('shrink-0 opacity-50 transition-transform duration-200', isFolded && (isRtl ? 'rotate-90' : '-rotate-90'))} />
              </button>
              <AnimatePresence initial={false}>
                {!isFolded && (
                  <motion.div
                    key="items"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.18, ease: 'easeOut' }}
                    className="overflow-hidden space-y-0.5 pt-0.5"
                  >
                    {items}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </nav>

      {/* Back to Map */}
      <div className="px-2 py-2 border-t border-sidebar-border">
        <BackToMapButton isCollapsed={isCollapsed} />
      </div>

      {/* Bottom nav */}
      <div className="px-2 py-2 border-t border-sidebar-border space-y-0.5">
        {visibleBottomNav.map((item) => (
          <SidebarItem key={item.href} item={item} isCollapsed={isCollapsed} />
        ))}
      </div>

      {/* User profile */}
      <div className={cn(
        'flex items-center gap-3 p-3 border-t border-sidebar-border bg-sidebar-accent/30',
        isCollapsed && 'justify-center',
      )}>
        <Avatar className="w-8 h-8 shrink-0">
          <AvatarImage src={user?.avatarUrl} />
          <AvatarFallback className="bg-primary/20 text-primary text-xs font-bold">
            {user?.name?.substring(0, 2).toUpperCase() || 'US'}
          </AvatarFallback>
        </Avatar>
        {!isCollapsed && (
          <div className="flex-1 min-w-0">
            <div className="text-sidebar-foreground text-xs font-semibold truncate">
              {(isRtl && user?.nameAr) || user?.name || 'User'}
            </div>
            <div className="text-sidebar-foreground/40 text-[10px] truncate">
              {tRole(roleKey(user?.role) || 'Operator', { keySeparator: false, nsSeparator: false })}
            </div>
          </div>
        )}
      </div>
    </motion.aside>
  );
}
