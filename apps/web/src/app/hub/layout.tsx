'use client';

/**
 * Operator tablet: touch-first chrome for the shop floor, without the desktop
 * side menu (as MES360's Operation Hub). Big targets, the clock, the person,
 * language, theme and sign-out. Sign-in and the operator lock are handled by
 * the global AuthProvider. The floor does not stop when the network does: shop-floor
 * actions are kept on the tablet and sent in order when it returns (offline.tsx).
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ChevronLeft, Languages, LayoutGrid, LogOut, Moon, Sun, UserRound } from 'lucide-react';
import { useTheme } from 'next-themes';

import { useAuthStore } from '@/store/auth-store';
import { useFactoryStore } from '@/store/factory-store';
import { useLocale } from '@/lib/use-locale';
import { useTx } from '@/lib/swg';
import { roleKey } from '@/components/swg/form-bits';
import { OfflineBar, OfflineProvider } from '@/components/swg/offline';

export default function HubLayout({ children }: { children: React.ReactNode }) {
  const { tx, pick } = useTx();
  const { user, logout, hasPermission } = useAuthStore();
  const clearFactory = useFactoryStore((s) => s.clearFactory);
  const factory = useFactoryStore((s) => s.selectedFactory);
  const { locale, setLocale } = useLocale();
  const { resolvedTheme, setTheme } = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const [now, setNow] = useState<Date | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); setNow(new Date()); const t = setInterval(() => setNow(new Date()), 15_000); return () => clearInterval(t); }, []);
  const isRoot = pathname === '/hub';
  const tz = 'Asia/Riyadh';

  return (
    <div className="flex flex-col h-screen bg-background overflow-hidden select-none">
      <header className="flex items-center gap-3 h-[68px] px-4 sm:px-6 border-b shrink-0 bg-sidebar">
        {!isRoot ? (
          <Link href="/hub" className="flex items-center gap-1.5 h-12 px-4 rounded-xl text-base font-semibold hover:bg-accent active:scale-95 transition">
            <ChevronLeft className="w-5 h-5 rtl:rotate-180" />{tx('Tablet home')}
          </Link>
        ) : (
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center font-black text-[11px] text-[#0B5134]" style={{ background: 'linear-gradient(135deg, #FFD84D, #F5B800)' }}>I360</div>
            <div className="leading-none">
              <div className="font-black text-base tracking-tight"><span className="text-brand-700 dark:text-brand-200">Industry</span><span className="text-accent-600 dark:text-accent-400">360°</span></div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-foreground/45 mt-1">{tx('Operator tablet')}</div>
            </div>
          </div>
        )}

        {mounted && now && (
          <div className="hidden sm:block ms-4 leading-tight">
            <div className="text-xl font-bold tabular-nums">{now.toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' })}</div>
            <div className="text-[11px] text-muted-foreground">{now.toLocaleDateString(locale === 'ar' ? 'ar-u-nu-latn-ca-gregory' : 'en-GB', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'short' })}</div>
          </div>
        )}

        <div className="ms-auto flex items-center gap-2">
          {mounted && hasPermission('platform:access') && (
            <Link href="/cockpit" className="hidden md:flex items-center gap-2 h-12 px-4 rounded-xl border text-sm font-medium hover:bg-accent active:scale-95 transition">
              <LayoutGrid className="w-5 h-5" />{tx('Desktop')}
            </Link>
          )}
          <button onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')} className="flex items-center gap-1.5 h-12 px-3 rounded-xl border text-sm font-semibold hover:bg-accent active:scale-95 transition" aria-label={tx('Language')}>
            <Languages className="w-5 h-5" />{locale === 'ar' ? 'EN' : 'ع'}
          </button>
          <button onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')} className="flex items-center justify-center w-12 h-12 rounded-xl border hover:bg-accent active:scale-95 transition" aria-label={tx('Theme')}>
            {mounted && resolvedTheme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>
          <Link href="/hub/account" aria-label={tx('My account')} className="flex items-center gap-2.5 h-12 ps-1.5 pe-3 rounded-xl hover:bg-accent active:scale-95 transition">
            <span className="w-9 h-9 rounded-full bg-brand-600/15 text-brand-700 dark:text-brand-300 flex items-center justify-center shrink-0"><UserRound className="w-5 h-5" /></span>
            <span className="hidden sm:block text-start leading-tight">
              <span className="block text-sm font-semibold">{mounted ? pick(user) : ''}</span>
              <span className="block text-[11px] text-muted-foreground">{mounted ? `${factory?.code ?? ''} · ${tx(roleKey(user?.role))}` : ''}</span>
            </span>
          </Link>
          <button onClick={() => { logout(); clearFactory(); router.replace('/'); }} className="flex items-center justify-center w-12 h-12 rounded-xl text-foreground/60 hover:bg-destructive/10 hover:text-destructive active:scale-95 transition" aria-label={tx('Sign out')}>
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </header>
      {mounted && <OfflineBar />}
      <main className="flex-1 overflow-auto">{mounted ? <OfflineProvider>{children}</OfflineProvider> : null}</main>
    </div>
  );
}
