'use client';

import { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  Activity, Users, AlertTriangle, Truck, ClipboardList,
  Clock, Building2, MapPin, ChevronRight, Shield, Wifi, ShieldAlert, HardHat, LayoutGrid, Moon, Sun, Languages,
} from 'lucide-react';
import { Factory } from './factories';
import { SaudiMap } from './saudi-map';
import { PLANT_FC, plantVars } from './plant-ink';
import { DEFAULT_PLANT_POSITION } from '@/lib/plant';
import { useTx } from '@/lib/swg';
import { setLocale } from '@/lib/use-locale';
import { cn } from '@/lib/utils';
import { authService, type FactoriesOverview } from '@/services/auth.service';
import { useFactoryStore } from '@/store/factory-store';

/**
 * The page has two faces: the dark control room it always had, and a light one
 * that follows the rest of the product. Colours are written "light dark:dark",
 * and the dark half is what the page used before.
 *
 * Status colours, each in the shade that reads on its surface.
 */
const TONE = {
  brand: 'text-brand-600 dark:text-brand-400',
  good: 'text-success-700 dark:text-success-500',
  amber: 'text-accent-800 dark:text-accent-500',
  gold: 'text-accent-800 dark:text-accent-300',
  warn: 'text-amber-700 dark:text-amber-500',
  bad: 'text-red-600 dark:text-red-500',
  /** The plant's own colour, in the tint for the theme on screen (plant-ink.ts). */
  plant: 'text-[color:var(--fc)]',
} as const;

function AnimatedNumber({ value, decimals = 1 }: { value: number; decimals?: number }) {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    let start = 0;
    const end = value;
    const duration = 1200;
    const step = (end - start) / (duration / 16);
    const timer = setInterval(() => {
      start += step;
      if (start >= end) { setDisplay(end); clearInterval(timer); }
      else setDisplay(start);
    }, 16);
    return () => clearInterval(timer);
  }, [value]);
  return <>{display.toFixed(decimals)}</>;
}

/**
 * The gauge takes a nullable reading. With no reading the arc is empty and the
 * centre says so -- a full-looking ring above an em-dash would be worse than
 * either honest answer.
 */
function YieldGauge({ value, label }: { value: number | null; label: string }) {
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const arc = ((value ?? 0) / 100) * circumference;
  return (
    <svg viewBox="0 0 100 100" className="w-24 h-24 [direction:ltr]">
      <circle cx="50" cy="50" r={radius} fill="none" strokeWidth="8" className="stroke-border dark:stroke-white/[0.06]" />
      <circle
        cx="50" cy="50" r={radius} fill="none"
        strokeWidth="8"
        strokeLinecap="round"
        strokeDasharray={`${arc} ${circumference}`}
        transform="rotate(-90 50 50)"
        className="stroke-[color:var(--fc)] dark:[filter:drop-shadow(0_0_6px_var(--fc))]"
      />
      <text x="50" y="46" textAnchor="middle" fontSize="16" fontWeight="bold" fontFamily="monospace"
            className={value == null ? 'fill-muted-foreground dark:fill-white/[0.35]' : 'fill-[color:var(--fc)]'}>
        {value == null ? '—' : value.toFixed(1)}
      </text>
      <text x="50" y="60" textAnchor="middle" fontSize="9" fontFamily="monospace" className="fill-muted-foreground dark:fill-white/40">
        {label}
      </text>
    </svg>
  );
}

function KPIBadge({ label, value, unit, icon: Icon, tone }: {
  label: string; value: number | string; unit?: string; icon: React.ElementType; tone: string;
}) {
  return (
    <div className="flex items-center gap-2 py-2 px-3 rounded-lg border border-border bg-card hover:bg-muted transition-colors dark:border-white/5 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]">
      <Icon size={14} className={tone} />
      <div className="flex flex-col min-w-0">
        <span className="text-[10px] text-muted-foreground dark:text-white/40 uppercase tracking-wider truncate">{label}</span>
        <span className={cn('text-xs font-bold font-mono', tone)}>
          {typeof value === 'number' ? value.toLocaleString() : value}
          {unit && <span className="text-muted-foreground dark:text-white/40 font-normal ms-1 text-[10px]">{unit}</span>}
        </span>
      </div>
    </div>
  );
}

/**
 * A KPI that was never measured shows an em-dash, never a number.
 *
 * These tiles read 0% for every site because the overview endpoint coerced a
 * missing measurement to zero. The API returns null now; this is where that
 * null has to survive contact with the UI. A zero here is a claim that the
 * factory produced nothing, which is the opposite of "we have no reading".
 */
const pct = (n: number | null | undefined) => (n == null ? '—' : `${n.toFixed(1)}%`);
/** Bar width for a null reading is 0 -- an empty track, not a full one. */
const barPct = (n: number | null | undefined) => (n == null ? 0 : n);

function GlobalStats({ summary }: { summary: FactoriesOverview['summary'] | null }) {
  const { t } = useTranslation('modules');
  const stats = [
    { label: t('factorySel.avgFpy', { defaultValue: 'First-pass yield · 30d' }), value: summary?.avgFpy != null ? summary.avgFpy.toFixed(1) : '—', unit: '%', tone: TONE.brand, icon: Activity },
    { label: t('factorySel.factories'), value: summary?.totalFactories ?? 0, unit: t('factorySel.sites'), tone: TONE.good, icon: Building2 },
    { label: t('factorySel.wip', { defaultValue: 'Panels in work' }), value: summary?.wipPanels ?? 0, unit: '', tone: TONE.amber, icon: LayoutGrid },
    { label: t('factorySel.employees'), value: summary?.totalEmployees ?? 0, unit: t('factorySel.total'), tone: TONE.gold, icon: Users },
    { label: t('factorySel.safetyAlerts', { defaultValue: 'Open safety alerts' }), value: summary?.safetyAlerts ?? 0, unit: '', tone: (summary?.safetyAlerts ?? 0) > 0 ? TONE.bad : TONE.good, icon: HardHat },
  ];
  return (
    <div className="grid grid-cols-5 gap-3 mb-4">
      {stats.map((s) => (
        <div key={s.label} className="flex items-center gap-3 px-4 py-3 rounded-xl border border-border bg-card shadow-sm dark:border-white/5 dark:bg-white/[0.03] dark:shadow-none">
          <s.icon size={20} className={s.tone} />
          <div>
            <div className="text-[11px] text-muted-foreground dark:text-white/40 uppercase tracking-wider">{s.label}</div>
            <div className={cn('text-lg font-bold font-mono', s.tone)}>
              {s.value}{s.unit && <span className="text-xs text-muted-foreground dark:text-white/40 ms-1">{s.unit}</span>}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function FactorySelector() {
  const { t } = useTranslation('modules');
  const { tx, lang, pick } = useTx();
  const { resolvedTheme, setTheme } = useTheme();
  const router = useRouter();
  const { setFactories } = useFactoryStore();
  const [selected, setSelected] = useState<Factory | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [mounted, setMounted] = useState(false);
  const [time, setTime] = useState<Date | null>(null);

  useEffect(() => {
    setMounted(true);
    setTime(new Date());
    const t1 = setInterval(() => setTick((n) => n + 1), 3000);
    const t2 = setInterval(() => setTime(new Date()), 1000);
    return () => { clearInterval(t1); clearInterval(t2); };
  }, []);

  const [overview, setOverview] = useState<FactoriesOverview | null>(null);
  const summary = overview?.summary ?? null;

  // Everything (branding, coordinates, KPIs) comes live from the API
  useEffect(() => {
    authService.getFactoriesOverview().then((data) => {
      setOverview(data);
      setFactories(
        data.factories.map((f) => ({
          id: f.id,
          code: f.code,
          name: f.name,
          nameAr: f.nameAr,
          city: f.city ?? undefined,
          lat: f.lat ?? undefined,
          lng: f.lng ?? undefined,
          color: f.color,
          glowColor: f.glowColor,
          isActive: f.isActive,
        })),
      );
    }).catch(() => {
      // API unavailable — selector shows the loading state
    });
  }, [setFactories]);

  const factories = useMemo<Factory[]>(() =>
    (overview?.factories ?? [])
      // A plant without coordinates still has to be reachable: it sits at the map's centre until it gets its own.
      .map((f) => ({
        id: f.id,
        code: f.code,
        name: f.name,
        nameAr: f.nameAr ?? f.name,
        city: f.city ?? '—',
        cityAr: f.cityAr ?? undefined,
        areaM2: f.areaM2,
        twinLevel: f.twinLevel,
        lat: f.lat ?? DEFAULT_PLANT_POSITION.lat,
        lng: f.lng ?? DEFAULT_PLANT_POSITION.lng,
        color: f.color,
        glowColor: f.glowColor,
        isActive: f.isActive,
        kpis: { ...f.kpis },
      })),
  [overview]);

  const active = selected ?? (hovered ? factories.find((f) => f.id === hovered) ?? null : null);
  // The page title is the plant itself (its name comes from the plant record, so nothing about a client is written in the code).
  // With several plants it is the chosen one, and the general title until one is chosen.
  const titlePlant = selected ?? (factories.length === 1 ? factories[0] : null);

  function handleSelect(factory: Factory) {
    setSelected(factory);
    setTimeout(() => {
      router.push(`/login?factory=${factory.code}`);
    }, 600);
  }

  return (
    <div
      className={cn(
        'min-h-screen w-full flex flex-col overflow-hidden',
        'bg-[radial-gradient(ellipse_at_60%_40%,#ffffff_0%,#f6faf8_50%,#eaf2ee_100%)]',
        'dark:bg-[radial-gradient(ellipse_at_60%_40%,#06180f_0%,#04120b_50%,#020a06_100%)]',
        'ltr:[font-family:var(--font-geist-sans),sans-serif]',
        // Arabic letters join: the monospace face and the wide letter spacing of the Latin labels break its words.
        'rtl:[&_.font-mono]:[font-family:inherit] rtl:[&_*]:!tracking-normal',
      )}
    >
      {/* Scanline overlay (dark only) */}
      <div
        className="pointer-events-none fixed inset-0 z-0 opacity-[0.03] hidden dark:block"
        style={{ backgroundImage: 'repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(31,138,92,0.5) 2px, rgba(31,138,92,0.5) 3px)', backgroundSize: '100% 4px' }}
      />

      {/* Header */}
      <header className="relative z-10 flex items-center justify-between gap-3 px-4 md:px-8 py-4 border-b border-border dark:border-white/[0.06]">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-accent-300 to-accent-500 flex items-center justify-center font-black text-[11px] tracking-tight text-brand-800">
              I360
            </div>
            <div>
              <div className="font-bold text-lg tracking-tight leading-none" dir="ltr"><span className="text-brand-700 dark:text-white">Industry</span><span className="text-accent-600 dark:text-accent-400">360°</span></div>
              <div className="text-brand-700/70 dark:text-brand-300/70 text-xs font-mono tracking-widest">{t('factorySel.mfgExecution')}</div>
            </div>
          </div>
          <div className="hidden md:block h-6 w-px bg-border dark:bg-white/10 mx-2" />
          <div className="hidden md:flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-green-600 dark:bg-green-400 animate-pulse" />
            <span className="text-green-700 dark:text-green-400/80 text-xs font-mono">{t('factorySel.allOperational')}</span>
          </div>
        </div>

        {/* Closer together below 1280 px, so the buttons fit on one line at 1024 px too.
            On a phone only the language and theme buttons stay. */}
        <div className="flex items-center gap-2 md:gap-4 xl:gap-6">
          <div className="hidden md:flex items-center gap-2 text-muted-foreground dark:text-white/40 text-xs font-mono">
            <Wifi size={12} />
            <span>{t('factorySel.ksaNetwork')}</span>
          </div>
          <div className="hidden md:flex items-center gap-2 text-brand-700 dark:text-brand-300 text-sm font-mono">
            <Clock size={14} />
            <span suppressHydrationWarning dir="ltr" className="tabular-nums">
              {mounted && time ? time.toLocaleTimeString('en-SA', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '--:--:--'}
            </span>
          </div>
          <div className="hidden md:block text-muted-foreground dark:text-white/40 text-xs font-mono" suppressHydrationWarning>
            {mounted && time ? time.toLocaleDateString('en-SA', { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' }) : '---'}
          </div>
          {/* The language of the first page: the same switch the sign-in page has, kept for the next visit */}
          <button
            type="button"
            data-testid="map-language"
            onClick={() => setLocale(lang === 'ar' ? 'en' : 'ar')}
            className="flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-border text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors dark:border-white/10 dark:text-white/60 dark:hover:text-white dark:hover:bg-white/[0.06]"
          >
            <Languages size={14} />
            <span lang={lang === 'ar' ? 'en' : 'ar'}>{lang === 'ar' ? 'English' : 'العربية'}</span>
          </button>
          <button
            type="button"
            onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
            aria-label={tx('Theme')}
            title={tx('Theme')}
            className="flex items-center justify-center w-8 h-8 rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors dark:border-white/10 dark:text-white/50 dark:hover:text-white dark:hover:bg-white/[0.06]"
          >
            {resolvedTheme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        </div>
      </header>

      {/* Main content */}
      <main className="relative z-10 flex-1 flex flex-col px-8 py-4 gap-4 overflow-hidden">
        {/* Title row */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-foreground dark:text-white tracking-tight">
              {titlePlant ? (
                <span data-testid="map-plant-title">{pick(titlePlant)}</span>
              ) : (
                <>{t('factorySel.mfgNetwork')} <span className="text-brand-700 dark:text-brand-300">{t('factorySel.ksa')}</span></>
              )}
            </h1>
            <p className="text-muted-foreground dark:text-white/40 text-sm mt-0.5">
              {t('factorySel.selectFacilityDesc')}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {factories.map((f) => {
              const on = hovered === f.id || selected?.id === f.id;
              return (
                <button
                  key={f.id}
                  onClick={() => handleSelect(f)}
                  className={cn(
                    'flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono transition-all duration-200',
                    PLANT_FC,
                    on
                      ? 'border-[color:var(--fc)] text-[color:var(--fc)] bg-[color:color-mix(in_srgb,var(--fc)_8%,transparent)]'
                      : 'border-border text-muted-foreground bg-transparent dark:border-white/10 dark:text-white/40',
                  )}
                  style={plantVars(f.color)}
                  onMouseEnter={() => setHovered(f.id)}
                  onMouseLeave={() => setHovered(null)}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-[color:var(--fc)]" />
                  {f.code}
                </button>
              );
            })}
          </div>
        </div>

        {/* Global stats bar */}
        <GlobalStats summary={summary} />

        {/* Map + detail panel */}
        <div className="flex-1 flex gap-4 min-h-0">
          {/* Left panel — factory list */}
          <div className="w-64 flex flex-col gap-2 overflow-y-auto">
            <div className="text-[11px] text-muted-foreground dark:text-white/30 font-mono uppercase tracking-widest px-1 mb-1">
              {t('factorySel.facilities')} ({factories.length})
            </div>
            {factories.map((f) => {
              const isActive = hovered === f.id || selected?.id === f.id;
              return (
                <button
                  key={f.id}
                  onClick={() => handleSelect(f)}
                  onMouseEnter={() => setHovered(f.id)}
                  onMouseLeave={() => setHovered(null)}
                  className={cn(
                    'text-start rounded-xl border p-3 transition-all duration-200 group shadow-sm dark:shadow-none',
                    PLANT_FC,
                    isActive
                      ? 'border-[color:var(--fc)] bg-[color:color-mix(in_srgb,var(--fc)_6%,white)] dark:bg-[color:color-mix(in_srgb,var(--fc)_6%,transparent)]'
                      : 'border-border bg-card dark:border-white/[0.06] dark:bg-white/[0.02]',
                  )}
                  style={plantVars(f.color)}
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-2 mb-1.5">
                      <span className={cn('w-2 h-2 rounded-full flex-shrink-0 mt-0.5 bg-[color:var(--fc)]', isActive && 'dark:shadow-[0_0_8px_var(--fc)]')} />
                      <span className={cn('text-xs font-bold font-mono', TONE.plant)}>{f.code}</span>
                    </div>
                    <ChevronRight size={14} className="text-muted-foreground/60 group-hover:text-foreground dark:text-white/20 dark:group-hover:text-white/50 transition-colors mt-0.5 rtl:rotate-180" />
                  </div>
                  <div className="text-[11px] text-foreground/80 dark:text-white/70 leading-tight ps-4">{pick(f)}</div>
                  <div className="flex items-center gap-1 ps-4 mt-1.5">
                    <MapPin size={9} className="text-muted-foreground dark:text-white/30" />
                    <span className="text-[10px] text-muted-foreground dark:text-white/30">{pick(f, 'city')}</span>
                  </div>
                  {isActive && (
                    <div className="mt-2 pt-2 border-t border-border dark:border-white/5 ps-4 grid grid-cols-2 gap-1">
                      <div>
                        <div className="text-[10px] text-muted-foreground dark:text-white/30">FPY</div>
                        <div className={cn('text-xs font-mono font-bold', TONE.plant)}>{pct(f.kpis.fpy)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-muted-foreground dark:text-white/30">OTD</div>
                        <div className="text-xs font-mono font-bold text-foreground/80 dark:text-white/70">{pct(f.kpis.otd)}</div>
                      </div>
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Center — Map */}
          <div className="flex-1 relative rounded-2xl border border-border overflow-hidden shadow-sm bg-[#eaf0ed] dark:border-white/[0.06] dark:shadow-none dark:bg-[radial-gradient(ellipse_at_center,#0a1a16_0%,#05100c_100%)]">
            {/* Corner decorations */}
            <div className="absolute top-0 left-0 w-8 h-8 border-t-2 border-l-2 border-brand-600/30 dark:border-brand-400/30 rounded-tl-2xl" />
            <div className="absolute top-0 right-0 w-8 h-8 border-t-2 border-r-2 border-brand-600/30 dark:border-brand-400/30 rounded-tr-2xl" />
            <div className="absolute bottom-0 left-0 w-8 h-8 border-b-2 border-l-2 border-brand-600/30 dark:border-brand-400/30 rounded-bl-2xl" />
            <div className="absolute bottom-0 right-0 w-8 h-8 border-b-2 border-r-2 border-brand-600/30 dark:border-brand-400/30 rounded-br-2xl" />

            <div className="absolute top-3 left-1/2 -translate-x-1/2 text-[10px] font-mono text-muted-foreground dark:text-white/20 tracking-widest uppercase">
              {t('factorySel.mapTitle')}
            </div>

            <SaudiMap
              factories={factories}
              selectedId={selected?.id ?? null}
              hoveredId={hovered}
              onHover={setHovered}
              onSelect={handleSelect}
            />

            {/* Bottom coordinate display */}
            <div className="absolute bottom-3 right-4 text-[10px] font-mono text-foreground/60 dark:text-white/20" dir="ltr">
              23.8859° N, 45.0792° E
            </div>
          </div>

          {/* Right panel — selected factory detail */}
          <div className={cn('w-72 flex flex-col gap-3', PLANT_FC)} style={active ? plantVars(active.color) : undefined}>
            {active ? (
              <>
                {/* Factory identity */}
                <div className="rounded-xl border p-4 border-[color:color-mix(in_srgb,var(--fc)_25%,transparent)] bg-[color:color-mix(in_srgb,var(--fc)_3%,white)] shadow-sm dark:bg-[color:color-mix(in_srgb,var(--fc)_3%,transparent)] dark:shadow-none">
                  <div className="flex items-center gap-2 mb-3">
                    <span className="w-3 h-3 rounded-full bg-[color:var(--fc)] dark:shadow-[0_0_12px_var(--fc)]" />
                    <span className={cn('text-xs font-bold font-mono', TONE.plant)}>{active.code}</span>
                    <span className="ms-auto text-[10px] text-muted-foreground dark:text-white/30 font-mono">
                      {active.kpis.safetyAlerts + active.kpis.openAndon > 0 ? (
                        <span className="text-amber-700 dark:text-amber-400">{active.kpis.safetyAlerts + active.kpis.openAndon} {t('factorySel.openCalls', { defaultValue: 'open alerts' })}</span>
                      ) : (
                        <span className="text-green-700 dark:text-green-400">{t('factorySel.noAlarms')}</span>
                      )}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-foreground dark:text-white/90 leading-tight mb-1">{pick(active)}</div>
                  {/* The plant's name in the other language, when it has one */}
                  {(lang === 'ar' ? active.name : active.nameAr) !== pick(active) && (
                    <div className="text-xs text-muted-foreground dark:text-white/40" dir={lang === 'ar' ? 'ltr' : 'rtl'}>{lang === 'ar' ? active.name : active.nameAr}</div>
                  )}
                  {(active.areaM2 || active.twinLevel) && (
                    <div className="mt-1 text-[10px] font-mono text-muted-foreground dark:text-white/30">
                      <span dir="ltr">{active.areaM2 ? `${active.areaM2.toLocaleString()} m²` : ''}{active.twinLevel ? ` · twin ${active.twinLevel}` : ''}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-1 mt-2">
                    <MapPin size={11} className={TONE.plant} />
                    <span className="text-xs text-muted-foreground dark:text-white/50">{active.district ? `${active.district}, ` : ''}{pick(active, 'city')}</span>
                  </div>
                </div>

                {/* Yield gauge */}
                <div className="rounded-xl border border-border bg-card shadow-sm p-4 flex items-center justify-between dark:border-white/[0.06] dark:bg-white/[0.02] dark:shadow-none">
                  <YieldGauge value={active.kpis.fpy} label="FPY %" />
                  <div className="flex flex-col gap-2 flex-1 ms-3">
                    {[
                      { label: t('factorySel.fpy', { defaultValue: 'First-pass yield 30d' }), value: active.kpis.fpy },
                      { label: t('factorySel.otd', { defaultValue: 'On-time delivery 90d' }), value: active.kpis.otd },
                    ].map((m) => (
                      <div key={m.label}>
                        <div className="flex justify-between text-[10px] mb-0.5">
                          <span className="text-muted-foreground dark:text-white/40 font-mono">{m.label}</span>
                          <span className={cn('font-mono', TONE.plant)}>{pct(m.value)}</span>
                        </div>
                        <div className="h-1 rounded-full bg-border dark:bg-white/[0.06] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-700 bg-[color:var(--fc)] dark:shadow-[0_0_6px_var(--fc)]"
                            style={{ width: `${barPct(m.value)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* KPI grid */}
                <div className="grid grid-cols-2 gap-2">
                  <KPIBadge label={t('factorySel.wip', { defaultValue: 'Panels in work' })} value={active.kpis.wipPanels} icon={LayoutGrid} tone={TONE.plant} />
                  <KPIBadge label={t('factorySel.activeOrders', { defaultValue: 'Active orders' })} value={active.kpis.activeOrders} icon={ClipboardList} tone={TONE.gold} />
                  <KPIBadge label={t('factorySel.openNcrs', { defaultValue: 'Open NCRs' })} value={active.kpis.openNcrs} icon={ShieldAlert} tone={active.kpis.openNcrs ? TONE.warn : TONE.good} />
                  <KPIBadge label={t('factorySel.shipped30', { defaultValue: 'Shipped 30d' })} value={active.kpis.shippedPanels30d} unit={t('factorySel.panels', { defaultValue: 'panels' })} icon={Truck} tone={TONE.good} />
                  <KPIBadge label={t('factorySel.employees')} value={active.kpis.employees} icon={Users} tone={TONE.gold} />
                  <KPIBadge label={t('factorySel.safetyAlerts', { defaultValue: 'Safety alerts' })} value={active.kpis.safetyAlerts} icon={AlertTriangle} tone={active.kpis.safetyAlerts ? TONE.bad : TONE.good} />
                </div>

                {/* Enter button: solid in the plant's colour on the light page, a glowing outline on the dark one */}
                <button
                  onClick={() => handleSelect(active)}
                  className={cn(
                    'mt-auto w-full py-3 rounded-xl font-bold text-sm tracking-wider font-mono transition-all duration-200 flex items-center justify-center gap-2 border',
                    'border-transparent bg-[color:var(--fc)] text-white shadow-sm hover:brightness-110',
                    'dark:border-[color:color-mix(in_srgb,var(--fc)_38%,transparent)] dark:bg-transparent dark:bg-[image:linear-gradient(135deg,color-mix(in_srgb,var(--fc)_19%,transparent),color-mix(in_srgb,var(--fc)_8%,transparent))] dark:text-[color:var(--fc)] dark:shadow-[0_0_20px_color-mix(in_srgb,var(--fc)_13%,transparent)] dark:hover:brightness-100',
                  )}
                >
                  <Shield size={15} />
                  {t('factorySel.enter')} {active.code}
                  <ChevronRight size={15} className="rtl:rotate-180" />
                </button>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center gap-4 rounded-xl border border-border bg-card shadow-sm p-6 dark:border-white/[0.06] dark:bg-white/[0.01] dark:shadow-none">
                <div className="w-16 h-16 rounded-2xl border border-border dark:border-white/10 flex items-center justify-center">
                  <MapPin size={28} className="text-muted-foreground/60 dark:text-white/20" />
                </div>
                <div>
                  <div className="text-foreground/80 dark:text-white/50 text-sm font-semibold mb-1">{t('factorySel.selectFacility')}</div>
                  <div className="text-muted-foreground dark:text-white/25 text-xs leading-relaxed">
                    {t('factorySel.selectDesc')}
                  </div>
                </div>
                <div className="w-full space-y-2 mt-2">
                  {factories.map((f) => (
                    <div key={f.id} className={cn('flex items-center justify-between text-[11px]', PLANT_FC)} style={plantVars(f.color)}>
                      <div className="flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-[color:var(--fc)]" />
                        <span className="text-muted-foreground dark:text-white/40 font-mono">{f.code}</span>
                      </div>
                      <span className="text-muted-foreground dark:text-white/25">{pick(f, 'city')}</span>
                      <span className={cn('font-mono font-bold', TONE.plant)}>
                        {pct(f.kpis.fpy)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 px-8 py-2 border-t border-border dark:border-white/[0.04] flex items-center justify-between">
        <span className="text-[11px] text-muted-foreground dark:text-white/20 font-mono">{t('factorySel.confidential')}</span>
        <div className="flex items-center gap-4 text-[11px] text-muted-foreground dark:text-white/20 font-mono">
          <span>{t('factorySel.footerFacilities')}</span>
          <span>•</span>
          <span>{t('factorySel.footerCities')}</span>
          <span>•</span>
          <span>{t('factorySel.ksaRegion')}</span>
        </div>
      </footer>
    </div>
  );
}
