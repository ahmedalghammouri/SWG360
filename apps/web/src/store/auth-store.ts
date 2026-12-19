import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { immer } from 'zustand/middleware/immer';

import { isAdminRole } from '@/lib/roles';

export interface User {
  id: string;
  name: string;
  nameAr?: string;
  email: string;
  role: string;
  // Live permission-key set for the user's role (resolved server-side). Drives
  // nav/route gating. `platform:access` gates the desktop platform; its absence
  // hard-locks the user (OPERATOR / MAINTENANCE_TECHNICIAN) to the Operation Hub.
  permissions?: string[];
  enterpriseId: string;
  factoryId: string | null;
  factoryCode: string | null;
  department?: string;
  jobTitle?: string;
  phone?: string;
  avatarUrl?: string;
  mfaEnabled?: boolean;
  language: 'en' | 'ar';
  timezone: string;
  // Factory embedded in user profile response
  factory?: {
    id: string;
    code: string;
    name: string;
    nameAr?: string;
    city?: string;
    color: string;
    glowColor: string;
    lat?: number;
    lng?: number;
  } | null;
}

interface AuthState {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
}

interface AuthActions {
  setAuth: (user: User, accessToken: string, refreshToken: string) => void;
  setUser: (user: User) => void;
  setTokens: (accessToken: string, refreshToken: string) => void;
  logout: () => void;
  setLoading: (loading: boolean) => void;
  hasRole: (role: string | string[]) => boolean;
  hasPermission: (permission: string | string[]) => boolean;
  isSuperAdmin: () => boolean;
  canAccessFactory: (factoryId: string) => boolean;
}

export const useAuthStore = create<AuthState & AuthActions>()(
  persist(
    immer((set, get) => ({
      user: null,
      accessToken: null,
      refreshToken: null,
      isAuthenticated: false,
      isLoading: false,

      setAuth: (user, accessToken, refreshToken) => {
        set((state) => {
          state.user = user;
          state.accessToken = accessToken;
          state.refreshToken = refreshToken;
          state.isAuthenticated = true;
        });
      },

      setUser: (user) => {
        set((state) => { state.user = user; });
      },

      setTokens: (accessToken, refreshToken) => {
        set((state) => {
          state.accessToken = accessToken;
          state.refreshToken = refreshToken;
        });
      },

      logout: () => {
        set((state) => {
          state.user = null;
          state.accessToken = null;
          state.refreshToken = null;
          state.isAuthenticated = false;
        });
      },

      setLoading: (loading) => {
        set((state) => { state.isLoading = loading; });
      },

      hasRole: (role: string | string[]) => {
        const { user } = get();
        if (!user) return false;
        const roles = Array.isArray(role) ? role : [role];
        return roles.includes(user.role);
      },

      // Administrators (SUPER_ADMIN, FACTORY_ADMIN) hold every permission (matches the API).
      // For an array, ANY match grants (OR semantics) — nav items list alternatives.
      hasPermission: (permission: string | string[]) => {
        const { user } = get();
        if (!user) return false;
        if (isAdminRole(user.role)) return true;
        const needed = Array.isArray(permission) ? permission : [permission];
        if (needed.length === 0) return true;
        const held = user.permissions ?? [];
        return needed.some((p) => held.includes(p));
      },

      isSuperAdmin: () => {
        return get().user?.role === 'SUPER_ADMIN';
      },

      canAccessFactory: (factoryId: string) => {
        const { user } = get();
        if (!user) return false;
        if (user.role === 'SUPER_ADMIN') return true;
        return user.factoryId === factoryId;
      },
    })),
    {
      name: 'swg360-auth',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        user: state.user,
        accessToken: state.accessToken,
        refreshToken: state.refreshToken,
        isAuthenticated: state.isAuthenticated,
      }),
    },
  ),
);
