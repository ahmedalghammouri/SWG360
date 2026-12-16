'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/auth-store';
import { FactorySelector } from '@/features/factory-selector/factory-selector';

/** Signed out: the factory map. Signed in: the cockpit, or the station terminal for station-locked roles. */
export default function RootPage() {
  const router = useRouter();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const hasPermission = useAuthStore((s) => s.hasPermission);

  useEffect(() => {
    if (!isAuthenticated) return;
    router.replace(hasPermission('platform:access') ? '/cockpit' : '/station');
  }, [isAuthenticated, hasPermission, router]);

  if (isAuthenticated) return null;
  return <FactorySelector />;
}
