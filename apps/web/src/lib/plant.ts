'use client';

/**
 * The plant's own settings as the menus need them: which modules are switched
 * on, whether the sample plant is loaded, and the profile shown in Administration.
 */
import { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';

export interface PlantModule {
  key: string;
  group: string;
  name: string;
  nameAr: string;
  description: string;
  descriptionAr: string;
  routes: string[];
  enabled: boolean;
}

export interface PlantHours { start: string; end: string; breakMinutes: number; workDays: string[] }

export interface PlantSettings {
  plant: {
    id: string; code: string; name: string; nameAr: string | null; city: string | null; cityAr: string | null; district: string | null;
    address: string | null; country: string; lat: number | null; lng: number | null; timezone: string; workWeek: string; areaM2: number | null; color: string;
  };
  company: { id: string; code: string; name: string; nameAr: string | null };
  hours: PlantHours | null;
  modules: PlantModule[];
  /** The sample plant is loaded: simulation buttons make sense. */
  demo: boolean;
  canEdit: boolean;
}

export function usePlantSettings() {
  const authed = useAuthStore((s) => s.isAuthenticated);
  return useQuery({
    queryKey: ['plant-settings'],
    queryFn: () => api.get<PlantSettings>('/plant/settings'),
    enabled: authed,
    staleTime: 60_000,
    retry: false,
  });
}

const under = (path: string, route: string) => path === route || path.startsWith(`${route}/`);

/**
 * Module switches, as the menus and tiles ask them. A switched-off module
 * leaves the menus; its records stay where they are and come back with it.
 */
export function useModules() {
  const { data, isLoading } = usePlantSettings();
  const off = useMemo(() => (data?.modules ?? []).filter((m) => !m.enabled), [data]);
  /** The switched-off module a route belongs to, if any. */
  const offModule = useCallback(
    (href?: string | null): PlantModule | null => {
      if (!href) return null;
      const path = href.split('?')[0];
      return off.find((m) => m.routes.some((r) => under(path, r))) ?? null;
    },
    [off],
  );
  const isOn = useCallback((href?: string | null) => !offModule(href), [offModule]);
  return { isOn, offModule, demo: data?.demo ?? false, settings: data, isLoading };
}

type NavLike = { href?: string; section?: string; children?: NavLike[] };

/** Drop the entries of switched-off modules from a menu tree, and the groups and headings left empty. */
export function filterNavByModule<T extends NavLike>(items: T[], isOn: (href?: string) => boolean): T[] {
  const kept: T[] = [];
  for (const item of items) {
    if (item.section) { kept.push(item); continue; }
    if (item.children?.length) {
      const kids = filterNavByModule(item.children as T[], isOn);
      if (kids.length) kept.push({ ...item, children: kids });
      continue;
    }
    if (isOn(item.href)) kept.push(item);
  }
  return kept.filter((item, i) => !item.section || (!!kept[i + 1] && !kept[i + 1].section));
}

/** What a starter pack creates, by the key the API reports. */
export const PACK_LABELS: Record<string, string> = {
  units: 'Units of measure',
  shiftPatterns: 'Shift patterns',
  reasonCodes: 'Reason codes',
  kpis: 'KPIs',
  areas: 'Bays',
  stations: 'Workstations',
  stockLocations: 'Stock locations',
  stages: 'Stages',
  skills: 'Skills',
  productFamilies: 'Product families',
  checkpoints: 'Checkpoints',
  defectCodes: 'Defect codes',
  safetyNotices: 'Safety notices',
  testPlans: 'Test plans',
  routings: 'Routings',
  inspectionPlans: 'Inspection and test plans',
};

export const WEEK_DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;
export const DAY_LABEL: Record<string, string> = { SUN: 'Sunday', MON: 'Monday', TUE: 'Tuesday', WED: 'Wednesday', THU: 'Thursday', FRI: 'Friday', SAT: 'Saturday' };

/** A short list for the time-zone picker, with the browser's own zone added when it is not in it. */
export function timeZones(): string[] {
  const list = ['Asia/Riyadh', 'Asia/Dubai', 'Asia/Kuwait', 'Asia/Qatar', 'Asia/Bahrain', 'Asia/Muscat', 'Asia/Baghdad', 'Asia/Amman', 'Africa/Cairo', 'Europe/Istanbul', 'Europe/London', 'UTC'];
  try {
    const mine = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (mine && !list.includes(mine)) list.unshift(mine);
  } catch { /* the list is enough */ }
  return list;
}

/** Where a plant without coordinates is drawn on the landing map. */
export const DEFAULT_PLANT_POSITION = { lat: 24.7136, lng: 46.6753 };

const CITY_POSITIONS: Array<[string[], number, number]> = [
  [['riyadh', 'الرياض'], 24.7136, 46.6753], [['jeddah', 'jidda', 'جدة', 'جده'], 21.4858, 39.1925], [['dammam', 'الدمام'], 26.4207, 50.0888],
  [['khobar', 'al khobar', 'الخبر'], 26.2172, 50.1971], [['jubail', 'al jubail', 'الجبيل'], 27.0046, 49.646], [['yanbu', 'ينبع'], 24.0895, 38.0618],
  [['makkah', 'mecca', 'مكة', 'مكة المكرمة'], 21.3891, 39.8579], [['madinah', 'medina', 'المدينة', 'المدينة المنورة'], 24.5247, 39.5692],
  [['al kharj', 'kharj', 'الخرج'], 24.1554, 47.3346], [['buraidah', 'buraydah', 'بريدة'], 26.326, 43.975], [['tabuk', 'تبوك'], 28.3835, 36.5662],
  [['abha', 'أبها', 'ابها'], 18.2164, 42.5053], [['hail', "ha'il", 'حائل'], 27.5114, 41.7208], [['dubai', 'دبي'], 25.2048, 55.2708],
  [['abu dhabi', 'أبوظبي', 'ابوظبي'], 24.4539, 54.3773], [['sharjah', 'الشارقة'], 25.3463, 55.4209], [['doha', 'الدوحة'], 25.2854, 51.531],
  [['kuwait', 'kuwait city', 'الكويت'], 29.3759, 47.9774], [['manama', 'المنامة'], 26.2285, 50.586], [['muscat', 'مسقط'], 23.588, 58.3829],
  [['cairo', 'القاهرة'], 30.0444, 31.2357], [['amman', 'عمان', 'عمّان'], 31.9454, 35.9284],
];

/** Coordinates of a well-known city of the region, so a new plant lands on the map without anyone typing them. */
export function cityPosition(city?: string | null): { lat: number; lng: number } | null {
  const c = (city ?? '').trim().toLowerCase();
  if (!c) return null;
  const hit = CITY_POSITIONS.find(([names]) => names.includes(c));
  return hit ? { lat: hit[1], lng: hit[2] } : null;
}
