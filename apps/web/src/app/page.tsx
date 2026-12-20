'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { FactorySelector } from '@/features/factory-selector/factory-selector';

/**
 * Signed out: the factory map, or the first-run setup while the system has no
 * user yet. Signed in: the cockpit, or the tablet for station-locked roles.
 */
export default function RootPage() {
  const router = useRouter();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) return;
    router.replace(hasPermission('platform:access') ? '/cockpit' : '/hub');
  }, [isAuthenticated, hasPermission, router]);

  // A new installation has nobody to sign in as: send the first visitor to the setup.
  useEffect(() => {
    if (isAuthenticated) return;
    let alive = true;
    api.get<{ needsSetup: boolean }>('/setup/status')
      .then((s) => { if (!alive) return; if (s.needsSetup) router.replace('/setup'); else setReady(true); })
      .catch(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, [isAuthenticated, router]);

  if (isAuthenticated) return null;
  if (!ready) return <div className="min-h-screen flex items-center justify-center bg-background dark:bg-[#04120b]"><Loader2 className="w-6 h-6 animate-spin text-brand-600 dark:text-emerald-500" /></div>;
  return <FactorySelector />;
}
