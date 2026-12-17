import { api } from './api.client';
import type { User } from '@/store/auth-store';

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  user: User;
}

export interface FactoryInfo {
  id: string;
  code: string;
  name: string;
  nameAr: string | null;
  city: string | null;
  lat: number | null;
  lng: number | null;
  color: string;
  glowColor: string;
  isActive: boolean;
}

/**
 * Landing KPIs for one factory. Percentages are null when nothing was measured
 * in their window (no test run, no delivery due): render an em-dash, never 0%.
 * Counts are plain numbers: zero is a real zero.
 */
export interface FactoryLiveKpis {
  /** Routine tests passed at the first attempt, last 30 days. */
  fpy: number | null;
  /** Panels shipped by the promised date, last 90 days. */
  otd: number | null;
  wipPanels: number;
  openNcrs: number;
  activeHolds: number;
  safetyAlerts: number;
  openAndon: number;
  employees: number;
  activeOrders: number;
  shippedPanels30d: number;
}

export interface FactoryOverviewItem extends FactoryInfo {
  cityAr?: string | null;
  areaM2?: number | null;
  twinLevel?: string | null;
  kpis: FactoryLiveKpis;
}

export interface FactoriesOverview {
  factories: FactoryOverviewItem[];
  summary: {
    totalFactories: number;
    wipPanels: number;
    avgFpy: number | null;
    avgOtd: number | null;
    openNcrs: number;
    safetyAlerts: number;
    totalEmployees: number;
  };
}

export const authService = {
  // Factory selector — load all active factories from the backend
  getFactories: () => api.get<FactoryInfo[]>('/auth/factories'),

  // Landing page — factories enriched with live KPIs + network summary
  getFactoriesOverview: () => api.get<FactoriesOverview>('/auth/factories/overview'),

  // Factory-scoped login: pass factoryCode so JWT gets the right factoryId
  login: (email: string, password: string, factoryCode?: string) =>
    api.post<LoginResponse>('/auth/login', { email, password, factoryCode }),

  logout: () => api.post('/auth/logout').catch(() => {}),

  refreshToken: (refreshToken: string) =>
    api.post<LoginResponse & { user: User }>('/auth/refresh', { refreshToken }),

  getProfile: () => api.get<User>('/auth/me'),

  forgotPassword: (email: string) =>
    api.post('/auth/forgot-password', { email }),

  resetPassword: (token: string, password: string) =>
    api.post('/auth/reset-password', { token, newPassword: password }),

  changePassword: (currentPassword: string, newPassword: string) =>
    api.patch('/auth/change-password', { currentPassword, newPassword }),
};
