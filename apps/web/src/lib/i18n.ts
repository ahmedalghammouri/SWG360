'use client';

/**
 * Central react-i18next instance for the web app.
 *
 * Locale is NOT routed (no /en /ar URL prefixes). The source of truth is the
 * `locale` cookie (read by the server in app/layout.tsx to set <html lang dir>)
 * mirrored from `user.language`. See I18N-TECHNICAL-REFERENCE.md.
 */
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import enCommon from '@/locales/en/common.json';
import arCommon from '@/locales/ar/common.json';
import enShell from '@/locales/en/shell.json';
import arShell from '@/locales/ar/shell.json';
import enApps from '@/locales/en/apps.json';
import arApps from '@/locales/ar/apps.json';
import enModules from '@/locales/en/modules.json';
import arModules from '@/locales/ar/modules.json';
import arNav from '@/locales/ar/nav.json';
import arSwg from '@/locales/ar/swg.json';
// Administration, first-run setup, account and sign-in pages. Kept in a file of its own so that
// screens developed in parallel never collide at the end of swg.json; its keys are merged below.
import arAdmin from '@/locales/ar/admin.json';
// The planning board (orders, holds, engineering package), in a file of its own for the same reason.
import arOrders from '@/locales/ar/orders.json';
// The operator tablet (step screen, station, andon, clock), in a file of its own for the same reason.
import arTablet from '@/locales/ar/tablet.json';
// The quality control centre (NCRs, holds, hold points, CAPA), in a file of its own for the same reason.
import arQuality from '@/locales/ar/quality.json';
// Plan to floor: day plan approval, assignment to qualified people and teams, absence cover, in a file of its own for the same reason.
import arDispatch from '@/locales/ar/dispatch.json';
// Capacity of the schedule (shifts, overtime, people on shift, stops) and the date to promise, in a file of its own for the same reason.
import arSchedule from '@/locales/ar/schedule.json';
// Auto-schedule, the method behind the plan and "why at this time" of a step.
import arAutoSchedule from '@/locales/ar/autoschedule.json';
// Report centre: the document, its opening figures and chart titles, the export buttons.
import arReports from '@/locales/ar/reports.json';
import arQualityAnalysis from '@/locales/ar/qualityanalysis.json';
import arAiCentre from '@/locales/ar/aicentre.json';
import arCycle from '@/locales/ar/cycle.json';
import arTwinRecord from '@/locales/ar/twinrecord.json';
import arClips from '@/locales/ar/clips.json';
// The AI chat assistant: its screen, what it says about where a question goes, and the API's refusals.
import arAssistant from '@/locales/ar/assistant.json';
// Engineering changes (ECN: impact review, approval, implementation), in a file of its own for the same reason.
import arEcn from '@/locales/ar/ecn.json';
// The tablet without network (kept actions, refusals on replay), in a file of its own for the same reason.
import arOffline from '@/locales/ar/offline.json';
// The ERP-neutral integration page (connections, master data, readiness), in a file of its own for the same reason.
import arIntegration from '@/locales/ar/integration.json';
// The role inbox and the Job journey, in a file of its own for the same reason.
import arInbox from '@/locales/ar/inbox.json';
// The floor screens: station HMI and team tablet, in a file of its own for the same reason.
import arScreens from '@/locales/ar/screens.json';
// The menu's categories and the Quick Action dock, in a file of their own for the same reason.
import arNavigation from '@/locales/ar/navigation.json';
// OEE (cockpit, dashboards, the OEE page and the twin), in a file of its own for the same reason.
import arOee from '@/locales/ar/oee.json';
// Explanations behind the (i) beside titles and labels, in a file of its own for the same reason.
import arInfo from '@/locales/ar/info.json';
// Step guides (instructions, drawings, parts, the photos a step asks for) and their editor, in a file of its own for the same reason.
import arGuide from '@/locales/ar/guide.json';

export const SUPPORTED_LOCALES = ['en', 'ar'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];
export const RTL_LOCALES: Locale[] = ['ar'];

export const dirOf = (l?: string): 'rtl' | 'ltr' => (RTL_LOCALES.includes(l as Locale) ? 'rtl' : 'ltr');
export const isSupported = (l?: string): l is Locale => SUPPORTED_LOCALES.includes(l as Locale);

export const NAMESPACES = ['common', 'shell', 'apps', 'modules', 'nav', 'swg'] as const;

if (!i18n.isInitialized) {
  i18n.use(initReactI18next).init({
    resources: {
      en: {
        common: enCommon, shell: enShell, apps: enApps, modules: enModules,
        // 'swg' (product screens) uses English strings as keys, like 'nav'.
        swg: {},
        // 'nav' uses flat English-string keys; English IS the key → no en file needed.
        nav: {},
      },
      ar: {
        common: arCommon, shell: arShell, modules: arModules,
        apps: { ...arApps, ...arAdmin.apps, ...arOrders.apps, ...arQuality.apps, ...arOee.apps, ...arQualityAnalysis.apps, ...arAiCentre.apps, ...arCycle.apps, ...arAssistant.apps },
        nav: { ...arNav, ...arAdmin.nav, ...arOrders.nav, ...arQuality.nav, ...arEcn.nav, ...arInbox.nav, ...arOee.nav, ...arGuide.nav, ...arNavigation.nav, ...arQualityAnalysis.nav, ...arAiCentre.nav, ...arCycle.nav, ...arAssistant.nav },
        swg: { ...arSwg, ...arAdmin.swg, ...arOrders.swg, ...arQuality.swg, ...arTablet.swg, ...arDispatch.swg, ...arSchedule.swg, ...arAutoSchedule.swg, ...arReports.swg, ...arQualityAnalysis.swg, ...arAiCentre.swg, ...arCycle.swg, ...arTwinRecord.swg, ...arClips.swg, ...arEcn.swg, ...arOffline.swg, ...arIntegration.swg, ...arInbox.swg, ...arOee.swg, ...arScreens.swg, ...arInfo.swg, ...arGuide.swg, ...arAssistant.swg },
      },
    },
    lng: 'en',                 // overridden by LocaleProvider on mount
    fallbackLng: 'en',
    defaultNS: 'common',
    ns: NAMESPACES as unknown as string[],
    interpolation: { escapeValue: false }, // React already escapes
    returnEmptyString: false,
    react: { useSuspense: false },
  });
}

// in development the instance can be reached from the browser, so a test can ask which texts have no translation
if (process.env.NODE_ENV !== 'production' && typeof window !== 'undefined') (window as unknown as Record<string, unknown>).__i18n = i18n;

export default i18n;
