'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { Eye, EyeOff, Languages, Loader2, AlertCircle, ArrowLeft, ArrowRight, MapPin, Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';

import { useAuthStore } from '@/store/auth-store';
import { useFactoryStore, type FactoryBrief } from '@/store/factory-store';
import { authService, type FactoriesOverview } from '@/services/auth.service';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PLANT_FC, plantVars } from '@/features/factory-selector/plant-ink';
import { useTx } from '@/lib/swg';
import { setLocale } from '@/lib/use-locale';
import { cn } from '@/lib/utils';

const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type LoginFormData = z.infer<typeof loginSchema>;

// useSearchParams() requires a Suspense boundary for static prerender
export default function LoginPage() {
  return (
    <Suspense>
      <LoginPageInner />
    </Suspense>
  );
}

function LoginPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const factoryCode = searchParams.get('factory');
  const { tx, lang, pick } = useTx();
  const BackArrow = lang === 'ar' ? ArrowRight : ArrowLeft;
  const { resolvedTheme, setTheme } = useTheme();

  const { setAuth } = useAuthStore();
  const { setFactory, allFactories } = useFactoryStore();

  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  // Until React hydrates, a click would submit the native form and put the
  // password in the address bar. Keep the button off until then.
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState<FactoriesOverview | null>(null);

  // Live platform stats for the marketing panel (real, not hardcoded)
  useEffect(() => {
    authService.getFactoriesOverview().then(setOverview).catch(() => {});
  }, []);

  /**
   * A percentage that was never measured renders as an em-dash, not as 0.0%.
   *
   * The tiles read "Overall OEE 0.0%" for a running plant because the endpoint
   * coerced a missing measurement to zero. The API returns null now, and this
   * is the last place that could undo it -- `(null).toFixed` would have thrown,
   * so the type change alone forces the decision to be made here rather than
   * silently defaulted somewhere.
   */
  const pct = (n: number | null | undefined) => (n == null ? '—' : `${n.toFixed(1)}%`);

  // Stats reflect the selected factory's live KPIs, or the network summary
  const liveStats = (() => {
    if (!overview) return null;
    const f = factoryCode ? overview.factories.find((x) => x.code === factoryCode) : null;
    if (f) {
      return [
        { label: 'First-pass yield · 30d', value: pct(f.kpis.fpy) },
        { label: 'On-time delivery · 90d', value: pct(f.kpis.otd) },
        { label: 'Panels in work', value: `${f.kpis.wipPanels}` },
      ];
    }
    return [
      { label: 'First-pass yield · 30d', value: pct(overview.summary.avgFpy) },
      { label: 'Factories', value: `${overview.summary.totalFactories}` },
      { label: 'Panels in work', value: `${overview.summary.wipPanels}` },
    ];
  })();

  // Resolve factory info: store first (set by the selector), else the live overview fetch
  const factory: FactoryBrief | null = factoryCode
    ? (allFactories.find((f) => f.code === factoryCode) ??
        (() => {
          const f = overview?.factories.find((x) => x.code === factoryCode);
          if (!f) return null;
          return {
            id: f.id, code: f.code, name: f.name, nameAr: f.nameAr,
            city: f.city ?? undefined, lat: f.lat ?? undefined, lng: f.lng ?? undefined,
            color: f.color, glowColor: f.glowColor, isActive: f.isActive,
          };
        })())
    : null;
  // The city in the page's language: the plant store keeps the English name only, the overview has both.
  const cityAr = factoryCode ? overview?.factories.find((x) => x.code === factoryCode)?.cityAr : null;
  const city = lang === 'ar' && cityAr ? cityAr : factory?.city;

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (data: LoginFormData) => {
    setIsLoading(true);
    setError(null);
    try {
      // Pass factoryCode so backend JWT includes factoryId
      const result = await authService.login(data.email, data.password, factoryCode ?? undefined);
      setAuth(result.user, result.accessToken, result.refreshToken);

      // Set factory context from the logged-in user's factory data
      const userFactory = result.user.factory;
      if (userFactory) {
        setFactory({
          id: userFactory.id,
          code: userFactory.code,
          name: userFactory.name,
          nameAr: userFactory.nameAr,
          city: undefined,
          lat: userFactory.lat,
          lng: userFactory.lng,
          color: userFactory.color,
          glowColor: userFactory.glowColor,
          isActive: true,
        });
      } else if (factory) {
        // SUPER_ADMIN logging in with a factory context
        setFactory(factory);
      }

      // Root resolves the landing: factory default live view if set, else /apps.
      router.push('/');
    } catch (err: unknown) {
      const message =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Invalid credentials. Please try again.';
      setError(Array.isArray(message) ? message.join(' · ') : message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-stretch">
      {/* Left — the brand panel: a dark control room in the dark theme, a light drawing board in the light one */}
      <div className="hidden lg:flex lg:flex-1 relative overflow-hidden border-e border-border bg-gradient-to-br from-[#f7fbf9] via-[#eef6f2] to-[#e2efe8] dark:border-e-0 dark:from-[#041a10] dark:via-[#05150d] dark:to-[#020c07]">
        <div className="absolute inset-0 industrial-grid opacity-70 dark:opacity-20" />
        <div className="absolute inset-0 bg-gradient-radial from-white/70 via-transparent to-transparent dark:from-primary/10 dark:via-transparent dark:to-transparent" />

        <div className="absolute top-1/4 left-1/4 w-96 h-96 rounded-full bg-brand-300/25 dark:bg-primary/5 blur-3xl animate-pulse" />
        {/* The amber glow is for the light panel. On the dark one this blob never showed: `bg-accent/5` is not a colour of this theme (accent has shades only). */}
        <div className="absolute bottom-1/4 right-1/4 w-80 h-80 rounded-full bg-accent-300/25 dark:bg-transparent blur-3xl animate-pulse" style={{ animationDelay: '1s' }} />

        <div className="relative z-10 flex flex-col justify-between p-16">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-accent-300 to-accent-500 flex items-center justify-center font-black text-[11px] tracking-tight text-brand-800">
              I360
            </div>
            <div>
              <div className="font-bold text-xl tracking-tight"><span className="text-brand-700 dark:text-white">Industry</span><span className="text-accent-600 dark:text-accent-400">360°</span></div>
              <div className="text-brand-700/70 dark:text-brand-300/80 text-xs font-medium tracking-widest uppercase">Industry360 · Switchgear Execution</div>
            </div>
          </div>

          <div className="space-y-8">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6 }}
            >
              <h1 className="text-5xl font-bold text-foreground dark:text-white leading-tight">
                {tx('Every panel,')}
                <br />
                <span className="bg-[linear-gradient(to_right,#0b5134,#126c48_50%,#a87200)] bg-clip-text text-transparent dark:gradient-text">{tx('built right and proven')}</span>
              </h1>
              <p className="mt-6 text-lg text-muted-foreground dark:text-white/50 max-w-lg leading-relaxed">
                {tx('Release gate, e-traveler with scan-to-verify and torque, routine tests to IEC 62271-200 and IEC 61439, FAT, data books, dispatch and safety: one record per panel, from drawing to site.')}
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.2 }}
              className="grid grid-cols-3 gap-6"
            >
              {(liveStats ?? [
                { label: 'First-pass yield', value: '—' },
                { label: 'Factories', value: '—' },
                { label: 'Panels in work', value: '—' },
              ]).map((stat) => (
                <div key={stat.label} className="glass-card rounded-xl p-4">
                  <div className="text-2xl font-bold text-brand-700 dark:gradient-text">{stat.value}</div>
                  <div className="text-xs text-muted-foreground dark:text-white/40 mt-1">{tx(stat.label)}</div>
                </div>
              ))}
            </motion.div>
          </div>

          <div className="text-muted-foreground/70 dark:text-white/20 text-sm">
            © 2026 Industry360 · {tx('Industry360 switchgear assembly execution')}
          </div>
        </div>
      </div>

      {/* Right — Login Form */}
      <div className="flex-1 lg:max-w-lg flex items-center justify-center p-8 bg-background">
        <motion.div
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.5 }}
          className="w-full max-w-sm space-y-8"
        >
          <div className="flex items-center justify-between gap-3">
            {/* Mobile logo */}
            <div className="flex items-center gap-3 lg:invisible">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent-300 to-accent-500 flex items-center justify-center font-black text-[12px] tracking-tight text-brand-800">
                I360
              </div>
              <div className="font-bold text-lg" dir="ltr"><span>Industry</span><span className="text-accent-600">360°</span></div>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')} aria-label={tx('Theme')} title={tx('Theme')} className="flex items-center justify-center h-9 w-9 rounded-lg border hover:bg-muted transition">
                {resolvedTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
              <button type="button" onClick={() => setLocale(lang === 'ar' ? 'en' : 'ar')} className="flex items-center gap-1.5 h-9 px-3 rounded-lg border text-sm font-medium hover:bg-muted transition">
                <Languages className="w-4 h-4" />{lang === 'ar' ? 'English' : 'العربية'}
              </button>
            </div>
          </div>

          {/* Factory context badge */}
          {factory ? (
            <div
              className={cn('flex items-center justify-between rounded-xl px-4 py-3 border', PLANT_FC)}
              style={{ ...plantVars(factory.color), borderColor: 'color-mix(in srgb, var(--fc) 25%, transparent)', background: 'color-mix(in srgb, var(--fc) 3%, transparent)' }}
            >
              <div className="flex items-center gap-3">
                <span
                  className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                  style={{ background: 'var(--fc)', boxShadow: '0 0 8px var(--fc)' }}
                />
                <div>
                  <div className="text-xs font-bold font-mono" style={{ color: 'var(--fc)' }}>
                    {factory.code}
                  </div>
                  <div className="text-[11px] text-muted-foreground leading-tight">{pick(factory)}</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {city && (
                  <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                    <MapPin size={10} />
                    <span>{city}</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => router.push('/')}
                  className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors ms-2"
                >
                  <BackArrow size={12} />
                  {tx('Change')}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => router.push('/')}
              className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              <BackArrow size={14} />
              {tx('Back to plant selection')}
            </button>
          )}

          <div>
            <h2 className="text-2xl font-bold text-foreground">
              {factory ? tx('Sign in to {{code}}', { code: factory.code }) : tx('Welcome back')}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {factory
                ? tx('Sign in to Industry360 for {{plant}}', { plant: pick(factory) })
                : tx('Sign in to your Industry360 account to continue')}
            </p>
          </div>

          <form method="post" onSubmit={handleSubmit(onSubmit)} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="email">{tx('Email address')}</Label>
              <Input
                id="email"
                type="email"
                placeholder="name@company.com"
                autoComplete="email"
                className="h-11"
                dir="ltr"
                {...register('email')}
              />
              {errors.email && <p className="text-xs text-destructive">{tx(errors.email.message ?? '')}</p>}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">{tx('Password')}</Label>
                <Link href="/forgot-password" className="text-xs text-primary hover:text-primary/80 transition-colors">
                  {tx('Forgot password?')}
                </Link>
              </div>
              <div className="relative" dir="ltr">
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  className="h-11 pr-11"
                  dir="ltr"
                  {...register('password')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={tx(showPassword ? 'Hide' : 'Show')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {errors.password && <p className="text-xs text-destructive">{tx(errors.password.message ?? '')}</p>}
            </div>

            <AnimatePresence>
              {error && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="flex items-start gap-2 p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-sm text-destructive"
                >
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{tx(error)}</span>
                </motion.div>
              )}
            </AnimatePresence>

            <Button type="submit" className="w-full h-11 font-semibold" disabled={isLoading || !hydrated}>
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 me-2 animate-spin" />
                  {tx('Signing in…')}
                </>
              ) : (
                tx('Sign in')
              )}
            </Button>
          </form>

          <p className="text-center text-xs text-muted-foreground">
            {tx('Every sign-in and every change is recorded in the audit trail.')}
          </p>
        </motion.div>
      </div>
    </div>
  );
}
