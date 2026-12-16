/**
 * Factory-selector types. All factory data (branding, coordinates and KPIs)
 * comes live from `GET /auth/factories/overview` — there is no static list.
 */

export interface Factory {
  id: string;
  code: string;
  name: string;
  nameAr: string;
  city: string;
  cityAr?: string;
  district?: string;
  districtAr?: string;
  /** Real-world WGS84 coordinates */
  lat: number;
  lng: number;
  color: string;
  glowColor: string;
  isActive?: boolean;
  areaM2?: number | null;
  twinLevel?: string | null;
  kpis: import('@/services/auth.service').FactoryLiveKpis;
}

/** Same shape as FactoryLiveKpis (services/auth.service.ts): percentages nullable, counts plain. */
export type { FactoryLiveKpis as FactoryKPI } from '@/services/auth.service';
