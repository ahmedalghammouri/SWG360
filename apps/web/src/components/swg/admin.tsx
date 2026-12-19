'use client';

/**
 * Administration lives in the platform's own menu: a section of the sidebar,
 * with a group for each part of the plant and a page for each list. This file
 * is the one map of those pages (sidebar, page header, breadcrumb and the
 * readiness overview all read it) and the small pieces the pages share.
 */
import { useParams, usePathname, useRouter } from 'next/navigation';
import React, { useEffect } from 'react';
import {
  Award, Boxes, Bug, Building2, CalendarClock, ClipboardCheck, Factory, FolderKanban, KeyRound, Landmark, LayoutGrid,
  ListChecks, ListOrdered, type LucideIcon, MessageSquareWarning, MonitorSmartphone, Package, Power, Rocket, Route, Ruler,
  Shapes, ShieldAlert, ShieldCheck, Stamp, TestTube2, Truck, UserCog, Users, UsersRound, Warehouse, Wrench,
  BookOpenCheck,
} from 'lucide-react';

import { useAuthStore } from '@/store/auth-store';
import { usePlantSettings } from '@/lib/plant';
import { useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/swg/ui';

export interface AdminPage { key: string; href: string; title: string; hint: string; icon: LucideIcon; need?: string[] }
export interface AdminGroup {
  key: string; title: string; hint: string; icon: LucideIcon;
  /** Who may open the group's pages, unless a page says otherwise. */
  need: string[];
  /** The group's first page; the group's own address opens it. */
  href: string;
  pages: AdminPage[];
}

const page = (group: string, key: string, title: string, hint: string, icon: LucideIcon, first = false, need?: string[]): AdminPage =>
  ({ key, href: first ? `/admin/${group}` : `/admin/${group}/${key}`, title, hint, icon, need });

/**
 * The groups, in the order a new plant is set up: the plant and its floor,
 * the people who work it, who may sign in, how a panel is built, how it is
 * checked, and the customers and items an order needs.
 */
export const ADMIN_GROUPS: AdminGroup[] = [
  {
    key: 'plant', title: 'Plant', hint: 'Profile, working hours, bays, workstations and stock locations', icon: Factory, need: ['plant:read'], href: '/admin/plant',
    pages: [
      page('plant', 'profile', 'Profile and hours', 'The plant\'s name, time zone, working days and the hours of the day shift', Factory, true),
      page('plant', 'bays', 'Bays and zones', 'The areas of the floor and the workstations in each', LayoutGrid),
      page('plant', 'stations', 'Workstations', 'Where operators sign in, book work and call for help', MonitorSmartphone),
      page('plant', 'locations', 'Stock locations', 'Where material is received, stored, quarantined and staged', Warehouse),
    ],
  },
  {
    key: 'people', title: 'People and shifts', hint: 'Employees, teams, skills, shifts and cost centres', icon: UserCog, need: ['workforce:read'], href: '/admin/people',
    pages: [
      page('people', 'employees', 'Employees', 'Everyone whose hours are booked to the work, with their team and skills', UserCog, true),
      page('people', 'teams', 'Teams', 'The crews work is given to, and who leads each', UsersRound),
      page('people', 'skills', 'Skills', 'What a person is qualified to do, and what a routing step needs', Award),
      page('people', 'shifts', 'Shifts', 'The shift patterns the plant works', CalendarClock),
      page('people', 'costs', 'Cost centres', 'Where labour hours are charged', Landmark),
    ],
  },
  {
    key: 'access', title: 'Sign-in and access', hint: 'Who can sign in, and what each role may see and do', icon: ShieldCheck, need: ['users:read'], href: '/admin/users',
    pages: [
      { key: 'users', href: '/admin/users', title: 'Users', hint: 'Who can sign in, with which role, password and signature PIN', icon: Users, need: ['users:read'] },
      { key: 'roles', href: '/admin/roles', title: 'Roles and permissions', hint: 'What each role may see and do', icon: KeyRound, need: ['rbac:manage'] },
    ],
  },
  {
    key: 'process', title: 'Process', hint: 'Product families, routings, step guides, stages, reasons and tools', icon: Route, need: ['config:read'], href: '/admin/process',
    pages: [
      page('process', 'families', 'Product families', 'The kinds of panel the plant builds, each with its default routing', Boxes, true),
      page('process', 'routings', 'Routings', 'The steps a panel goes through, in order, with their station, time and skills', Route),
      page('process', 'guides', 'Step guides', 'What the operator sees at each step: drawings, pictures, parts and the photos asked for', BookOpenCheck),
      page('process', 'stages', 'Stages', 'The stages of production that steps belong to', ListOrdered),
      page('process', 'reasons', 'Reason codes', 'Why work waits, stops or calls for help', MessageSquareWarning),
      page('process', 'tools', 'Tools', 'Torque tools and instruments, and when each is due for calibration', Wrench),
    ],
  },
  {
    key: 'quality', title: 'Quality setup', hint: 'Checkpoints, inspection and test plans, defect codes', icon: ClipboardCheck, need: ['config:read'], href: '/admin/quality',
    pages: [
      page('quality', 'checkpoints', 'Checkpoints', 'The checks inspectors and operators record', ListChecks, true),
      page('quality', 'itps', 'Inspection and test plans', 'Which checks hold each step, and who signs them', ClipboardCheck),
      page('quality', 'tests', 'Test plans', 'The routine tests of the test bay, with their limits', TestTube2),
      page('quality', 'defects', 'Defect codes', 'How nonconformities are classified', Bug),
      page('quality', 'notices', 'Safety notices', 'The warnings shown to operators before risky steps', ShieldAlert),
    ],
  },
  {
    key: 'business', title: 'Customers and items', hint: 'Customers, projects, suppliers, items and units', icon: Building2, need: ['master:read'], href: '/admin/business',
    pages: [
      page('business', 'customers', 'Customers', 'Who the panels are built for', Building2, true),
      page('business', 'projects', 'Projects', 'The customer projects that orders belong to', FolderKanban),
      page('business', 'suppliers', 'Suppliers', 'Who material is bought from', Truck),
      page('business', 'items', 'Items', 'Materials and parts used in bills of material and stock', Package),
      page('business', 'classes', 'Item classes', 'How items are grouped', Shapes),
      page('business', 'units', 'Units', 'Units of measure and how they convert', Ruler),
      page('business', 'makers', 'Manufacturers', 'Who makes the parts, as named on approved vendor lists', Stamp),
    ],
  },
];

/** Pages that stand alone, outside a group. */
export const ADMIN_OVERVIEW: AdminPage = { key: 'overview', href: '/admin', title: 'Plant readiness', hint: 'What the plant still needs before it runs a real order', icon: Rocket, need: ['admin:read'] };
export const ADMIN_MODULES: AdminPage = { key: 'modules', href: '/admin/modules', title: 'Modules', hint: 'Switch modules on or off and load the starter library', icon: Power, need: ['admin:read'] };

/** What opens a page: its own permission, else its group's. */
export const pageNeed = (p: AdminPage, g?: AdminGroup) => p.need ?? g?.need ?? [];

/** The page (and its group) an address belongs to; the longest match wins. */
export function findAdminPage(pathname: string): { page: AdminPage; group?: AdminGroup } | null {
  const all: Array<{ page: AdminPage; group?: AdminGroup }> = [
    { page: ADMIN_OVERVIEW }, { page: ADMIN_MODULES },
    ...ADMIN_GROUPS.flatMap((group) => group.pages.map((p) => ({ page: p, group }))),
  ];
  let best: { page: AdminPage; group?: AdminGroup } | null = null;
  for (const x of all) {
    if ((pathname === x.page.href || pathname.startsWith(`${x.page.href}/`)) && (!best || x.page.href.length > best.page.href.length)) best = x;
  }
  return best;
}

/** The name the breadcrumb shows for an address inside Administration. */
export function adminCrumb(href: string): string | undefined {
  if (href === '/admin') return 'Administration';
  const g = ADMIN_GROUPS.find((x) => `/admin/${x.key}` === href);
  if (g) return g.title;
  for (const x of ADMIN_GROUPS) {
    const p = x.pages.find((y) => y.href === href || `/admin/${x.key}/${y.key}` === href);
    if (p) return p.title;
  }
  if (href === ADMIN_MODULES.href) return ADMIN_MODULES.title;
  return undefined;
}

/** The groups a person may open, each with only the pages they may open. */
export function useAdminGroups() {
  const has = useAuthStore((s) => s.hasPermission);
  return ADMIN_GROUPS
    .map((g) => ({ ...g, pages: g.pages.filter((p) => { const n = pageNeed(p, g); return !n.length || has(n); }) }))
    .filter((g) => g.pages.length > 0);
}

/**
 * The header of every page of Administration: where the page sits (group),
 * what it is, and what it is for. The plant it belongs to stands at the end.
 */
export function AdminHeader() {
  const { tx, pick } = useTx();
  const pathname = usePathname();
  const { data } = usePlantSettings();
  const hit = findAdminPage(pathname);
  if (!hit) return null;
  const { page: p, group } = hit;
  return (
    <PageHeader
      icon={p.icon}
      title={tx(p.title)}
      info={tx(p.hint)}
      eyebrow={<span>{tx('Administration')}{group && <> · {tx(group.title)}</>}</span>}
      actions={data ? (
        <span className="inline-flex items-center gap-2 rounded-lg border bg-card px-3 h-9 text-xs text-muted-foreground">
          <Factory className="w-3.5 h-3.5" /><bdi className="font-mono">{data.plant.code}</bdi><span className="text-foreground font-medium">{pick(data.plant)}</span>
        </span>
      ) : undefined}
    />
  );
}

/**
 * The open list of a group page. It is part of the address (/admin/plant/bays)
 * so the sidebar can point at it and a link can be shared. Old links that
 * carried it as ?tab= are moved to the new address.
 */
export function useAdminTab<T extends string>(base: string, tabs: readonly T[], fallback: T): T {
  const params = useParams<{ tab?: string }>();
  const router = useRouter();
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab') as T | null;
    if (t && tabs.includes(t)) router.replace(t === fallback ? base : `${base}/${t}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const t = params?.tab as T | undefined;
  return t && tabs.includes(t) ? t : fallback;
}

export function TabBar<T extends string>({ tabs, value, onChange }: { tabs: Array<{ key: T; label: string; icon?: LucideIcon }>; value: T; onChange: (t: T) => void }) {
  const { tx } = useTx();
  return (
    <div className="flex flex-wrap gap-1.5" role="tablist">
      {tabs.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} onClick={() => onChange(t.key)}
          className={cn('inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border text-sm font-medium transition',
            value === t.key ? 'border-brand-600 bg-brand-600 text-white shadow-sm' : 'bg-card text-muted-foreground hover:text-foreground hover:bg-muted')}>
          {t.icon && <t.icon className="w-4 h-4" />}{tx(t.label)}
        </button>
      ))}
    </div>
  );
}

/** A page of the centre is closed to roles that lack its permission; say so plainly. */
export function AdminGuard({ need, children }: { need: string[]; children: React.ReactNode }) {
  const { tx } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  if (!need.length || has(need)) return <>{children}</>;
  return (
    <div className="rounded-xl border bg-card p-8 text-center">
      <KeyRound className="mx-auto w-8 h-8 text-muted-foreground/60" />
      <h2 className="mt-3 text-base font-semibold">{tx('Your role cannot open this part of Administration')}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{tx('Ask an administrator for the permission')} <code className="font-mono text-xs">{need.join(' / ')}</code></p>
    </div>
  );
}
