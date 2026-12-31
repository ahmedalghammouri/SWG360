'use client';

import React, { useState, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search,
  Sun,
  Moon,
  Monitor,
  ChevronDown,
  LogOut,
  User,
  Settings,
  Wifi,
  WifiOff,
  Activity,
  Globe,
  AlertTriangle,
  Map,
  Menu,
} from 'lucide-react';
import { useTheme } from 'next-themes';

import { useAuthStore } from '@/store/auth-store';
import { useFactoryStore } from '@/store/factory-store';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { api } from '@/services/api.client';
import { useLocale } from '@/lib/use-locale';
import { routePermission } from '@/lib/nav-permissions';
import { adminCrumb } from '@/components/swg/admin';
import { roleKey } from '@/components/swg/form-bits';
import { useWebSocketStatus } from '@/hooks/use-websocket';
import { useBreadcrumbStore } from '@/store/breadcrumb-store';
import { useSidebarStore } from '@/store/ui-store';
import { useIsNarrow } from '@/hooks/use-media-query';
import { NotificationBell } from './notification-bell';
import { InboxButton } from './inbox-button';
import { GuideBarSlot } from '@/features/demo-guide/bar-slot';

const breadcrumbLabels: Record<string, string> = {
  inbox: 'Waiting for me', jobs: 'Job journey', cycle: 'Work cycle',
  apps: 'Apps', cockpit: 'Main dashboard', 'shop-floor': 'Shop floor', twin: 'Digital twin', schedule: 'Production schedule', genealogy: 'Genealogy', hub: 'Operator tablet', orders: 'Orders and planning', wip: 'WIP board', labour: 'Labour tracking',
  station: 'Station terminal', traveler: 'E-traveler', materials: 'Materials & IQC', test: 'Test bay', runs: 'Test runs',
  fat: 'Factory acceptance', quality: 'Quality control centre', ncr: 'NCR', capa: 'CAPA', trace: 'Traceability', databook: 'Data books',
  dispatch: 'Dispatch', safety: 'Permits, LOTO & alerts', vision: 'AI vision', data: 'Records', 'data-model': 'Data model',
  integration: 'ERP integration', notifications: 'Notifications', rules: 'Notification rules', preferences: 'Preferences',
  users: 'Users', panel: 'Panel', account: 'My account',
  preparation: 'Production preparation', copper: 'Copper and busbar shop', approvals: 'Approvals and shift handover',
  equipment: 'Equipment and calibration', iqi: 'Integrated quality inspection', shipping: 'Shipping preparation',
  dashboards: 'Department dashboards', kpis: 'KPIs', oee: 'OEE', resource: 'Machine or workstation', reports: 'Reports', insights: 'AI centre', assistant: 'AI chat assistant',
  analytics: 'Quality analysis',
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function titleCase(seg: string) {
  return seg.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function Breadcrumb() {
  const { t } = useTranslation('shell');
  const { t: tswg } = useTranslation('swg');
  const pathname = usePathname();
  const router = useRouter();
  const dynamicLabels = useBreadcrumbStore((s) => s.labels);
  const segments = pathname.split('/').filter(Boolean);

  return (
    <nav className="flex items-center gap-1.5 text-sm min-w-0">
      {segments.map((seg, i) => {
        // Resolve label: dynamic store (e.g. JO title) → static map → titlecase → "Details" for bare UUIDs
        // Inside Administration the same words name other screens (Quality is the quality setup there).
        const fixed = (segments[0] === 'admin' && adminCrumb('/' + segments.slice(0, i + 1).join('/'))) || breadcrumbLabels[seg];
        const label =
          dynamicLabels[seg] ||
          (fixed ? tswg(fixed, { keySeparator: false, nsSeparator: false, defaultValue: fixed }) : undefined) ||
          (UUID_RE.test(seg) ? t('details') : titleCase(seg));
        const isLast = i === segments.length - 1;
        const href = '/' + segments.slice(0, i + 1).join('/');
        return (
          <React.Fragment key={`${seg}-${i}`}>
            {i > 0 && <span className="text-muted-foreground/40">/</span>}
            <span
              onClick={() => !isLast && router.push(href)}
              className={cn(
                'truncate max-w-[220px]',
                isLast
                  ? 'text-foreground font-semibold'
                  : 'text-muted-foreground hover:text-foreground cursor-pointer transition-colors',
              )}
              title={label}
            >
              {label}
            </span>
          </React.Fragment>
        );
      })}
    </nav>
  );
}

function ThemeSwitcher() {
  const { t } = useTranslation('common');
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const options = [
    { value: 'light', icon: Sun, label: t('topbar.light') },
    { value: 'dark', icon: Moon, label: t('topbar.dark') },
    { value: 'system', icon: Monitor, label: t('topbar.system') },
  ];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-foreground">
          {!mounted ? <Monitor size={15} /> : theme === 'dark' ? <Moon size={15} /> : theme === 'light' ? <Sun size={15} /> : <Monitor size={15} />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-36">
        {options.map(({ value, icon: Icon, label }) => (
          <DropdownMenuItem
            key={value}
            onClick={() => setTheme(value)}
            className={cn('gap-2', theme === value && 'text-primary')}
          >
            <Icon size={14} />
            {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function LanguageSwitcher() {
  const { t, locale, setLocale } = useLocale();
  const { user, setUser } = useAuthStore();

  const choose = (lng: 'en' | 'ar') => {
    setLocale(lng);
    // Persist to the user profile (best-effort) so it follows the account.
    if (user && user.language !== lng) {
      setUser({ ...user, language: lng });
      api.patch('/users/me', { language: lng }).catch(() => {});
    }
  };

  const options: { value: 'en' | 'ar'; label: string }[] = [
    { value: 'en', label: t('english', { ns: 'shell' }) },
    { value: 'ar', label: t('arabic', { ns: 'shell' }) },
  ];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-foreground" title={t('language', { ns: 'shell' })}>
          <Globe size={15} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-36">
        {options.map(({ value, label }) => (
          <DropdownMenuItem
            key={value}
            onClick={() => choose(value)}
            className={cn('gap-2 justify-between', locale === value && 'text-primary')}
          >
            {label}
            <span className="text-[10px] font-mono uppercase opacity-60">{value}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ConnectionStatus() {
  const isConnected = useWebSocketStatus();
  const { t } = useTranslation(['shell', 'common']);

  return (
    <div className={cn(
      'flex items-center gap-1.5 px-2 py-1 rounded-full text-xs font-medium',
      isConnected
        ? 'bg-success-500/10 text-success-400'
        : 'bg-danger-500/10 text-danger-400',
    )}>
      {isConnected ? (
        <>
          <span className="w-1.5 h-1.5 rounded-full bg-success-400 animate-pulse" />
          <span className="hidden sm:inline">{t('common:status.live')}</span>
        </>
      ) : (
        <>
          <WifiOff size={12} />
          <span className="hidden sm:inline">{t('offline')}</span>
        </>
      )}
    </div>
  );
}

function FactoryChip() {
  const { selectedFactory } = useFactoryStore();
  if (!selectedFactory) return null;
  return (
    <div
      className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border"
      style={{
        borderColor: `${selectedFactory.color}40`,
        background: `${selectedFactory.color}10`,
        color: selectedFactory.color,
      }}
    >
      <span
        className="w-1.5 h-1.5 rounded-full shrink-0 animate-pulse"
        style={{ background: selectedFactory.color }}
      />
      <span className="font-mono tracking-wider">{selectedFactory.code}</span>
    </div>
  );
}

export function Topbar() {
  const { t } = useTranslation('shell');
  const { t: tRole, i18n: i18nRole } = useTranslation('swg');
  const { user, logout, hasPermission } = useAuthStore();
  // A person reads their own name in the language of the interface.
  const myName = ((i18nRole.language || '').startsWith('ar') && user?.nameAr) || user?.name;
  const router = useRouter();
  const [searchOpen, setSearchOpen] = useState(false);
  const adminNeed = routePermission('/admin');
  const canAdmin = !adminNeed || hasPermission(adminNeed);
  const narrow = useIsNarrow();
  const expandSidebar = useSidebarStore((s) => s.expand);

  return (
    <header className="h-14 border-b border-border/50 bg-background/80 backdrop-blur-xl flex items-center px-2 sm:px-4 gap-2 sm:gap-3 shrink-0 sticky top-0 z-40">
      {/* On a phone the menu opens as a drawer */}
      {narrow && (
        <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={expandSidebar} aria-label={t('menu', { defaultValue: 'Menu' })}>
          <Menu size={18} />
        </Button>
      )}
      {/* Breadcrumb */}
      <div className="flex-1 min-w-0">
        <Breadcrumb />
      </div>

      {/* Right section */}
      <div className="flex items-center gap-1.5 shrink-0">
        {/* Factory indicator */}
        <FactoryChip />

        {/* Connection status */}
        <ConnectionStatus />

        {/* Search */}
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-muted-foreground hover:text-foreground"
          onClick={() => setSearchOpen(true)}
        >
          <Search size={15} />
        </Button>

        {/* Language */}
        <LanguageSwitcher />

        {/* Theme */}
        <ThemeSwitcher />

        {/* The tour guide's button, only while the guide is switched on in this browser */}
        <GuideBarSlot />

        {/* What waits for me */}
        <InboxButton />

        {/* Notifications */}
        <NotificationBell />

        {/* Divider */}
        <div className="w-px h-5 bg-border mx-1" />

        {/* User menu */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="flex items-center gap-2 h-8 rounded-lg px-2 hover:bg-muted/50 transition-colors">
              <Avatar className="w-6 h-6">
                <AvatarImage src={user?.avatarUrl} />
                <AvatarFallback className="bg-primary/20 text-primary text-[10px] font-bold">
                  {user?.name?.substring(0, 2).toUpperCase() || 'US'}
                </AvatarFallback>
              </Avatar>
              <span className="text-sm font-medium hidden sm:block max-w-[120px] truncate">
                {myName || t('topbar.user', { ns: 'common' })}
              </span>
              <ChevronDown size={12} className="text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuLabel>
              <div>
                <div className="font-semibold">{myName}</div>
                <div className="text-xs text-muted-foreground font-normal">{user?.email}</div>
                <Badge variant="secondary" className="mt-1 text-[10px]">{tRole(roleKey(user?.role), { keySeparator: false, nsSeparator: false })}</Badge>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="gap-2" onClick={() => router.push('/account')}>
              <User size={14} />
              {t('profile')}
            </DropdownMenuItem>
            {canAdmin && (
              <DropdownMenuItem className="gap-2" onClick={() => router.push('/admin')}>
                <Settings size={14} />
                {t('settings')}
              </DropdownMenuItem>
            )}
            {hasPermission('admin:read') && (
              <DropdownMenuItem className="gap-2" onClick={() => router.push('/data/audit-logs')}>
                <Activity size={14} />
                {t('activityLog')}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="gap-2 text-destructive focus:text-destructive"
              onClick={() => { logout(); router.push('/'); }}
            >
              <LogOut size={14} />
              {t('logout')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
