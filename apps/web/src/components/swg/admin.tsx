'use client';

/**
 * Administration: the sections of the centre, who may open each, and the
 * small pieces its pages share (section bar, tabs kept in the address).
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2, ClipboardCheck, Factory, KeyRound, LayoutDashboard, type LucideIcon, Power, Route, UserCog, Users,
} from 'lucide-react';

import { useAuthStore } from '@/store/auth-store';
import { useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';

export interface AdminSection { key: string; href: string; title: string; hint: string; icon: LucideIcon; need: string[] }

export const ADMIN_SECTIONS: AdminSection[] = [
  { key: 'overview', href: '/admin', title: 'Overview', hint: 'What the plant still needs before it runs', icon: LayoutDashboard, need: [] },
  { key: 'plant', href: '/admin/plant', title: 'Plant', hint: 'Profile, working hours, bays, workstations and stock locations', icon: Factory, need: ['plant:read'] },
  { key: 'people', href: '/admin/people', title: 'People', hint: 'Employees, teams, skills and shifts', icon: UserCog, need: ['workforce:read'] },
  { key: 'users', href: '/admin/users', title: 'Users', hint: 'Who can sign in, with which role, password and signature PIN', icon: Users, need: ['users:read'] },
  { key: 'roles', href: '/admin/roles', title: 'Roles', hint: 'What each role may see and do', icon: KeyRound, need: ['rbac:manage'] },
  { key: 'process', href: '/admin/process', title: 'Process', hint: 'Product families, routings step by step, stages, reasons and tools', icon: Route, need: ['config:read'] },
  { key: 'quality', href: '/admin/quality', title: 'Quality setup', hint: 'Checkpoints, inspection and test plans, defect codes', icon: ClipboardCheck, need: ['config:read'] },
  { key: 'business', href: '/admin/business', title: 'Customers and items', hint: 'Customers, projects, suppliers, items and units', icon: Building2, need: ['master:read'] },
  { key: 'modules', href: '/admin/modules', title: 'Modules', hint: 'Switch modules on or off and load the starter library', icon: Power, need: ['admin:read'] },
];

export function useAdminSections() {
  const has = useAuthStore((s) => s.hasPermission);
  return ADMIN_SECTIONS.filter((s) => !s.need.length || has(s.need));
}

/** The section bar under the Administration title. */
export function AdminNav() {
  const { tx } = useTx();
  const pathname = usePathname();
  const sections = useAdminSections();
  return (
    <nav className="flex gap-1 overflow-x-auto no-scrollbar border-b -mx-5 lg:-mx-6 px-5 lg:px-6" aria-label={tx('Administration')}>
      {sections.map((s) => {
        const on = s.href === '/admin' ? pathname === '/admin' : pathname.startsWith(s.href);
        return (
          <Link key={s.key} href={s.href} className={cn('flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 -mb-px transition',
            on ? 'border-brand-600 text-brand-700 dark:text-brand-300' : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border')}>
            <s.icon className="w-4 h-4" />{tx(s.title)}
          </Link>
        );
      })}
    </nav>
  );
}

/** The open tab of a page, kept in the address (?tab=) so a link can point at it. */
export function useUrlTab<T extends string>(tabs: readonly T[], fallback: T) {
  const [tab, setTabState] = useState<T>(fallback);
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab') as T | null;
    if (t && tabs.includes(t)) setTabState(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setTab = useCallback((t: T) => {
    setTabState(t);
    const u = new URL(window.location.href);
    u.searchParams.set('tab', t);
    window.history.replaceState(window.history.state, '', u);
  }, []);
  return [tab, setTab] as const;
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
