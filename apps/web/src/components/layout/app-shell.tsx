'use client';

import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';

import { Sidebar } from './sidebar';
import { Topbar } from './topbar';
import { QuickDock } from './quick-dock';
import { useSidebarStore } from '@/store/ui-store';
import { NavigationProgress } from '@/components/ui/navigation-progress';
import { useNotificationFeed } from '@/hooks/use-websocket';
import { ModuleGate } from '@/components/swg/module-gate';

export function AppShell({ children }: { children: React.ReactNode }) {
  const { isCollapsed } = useSidebarStore();
  useNotificationFeed(); // live per-user notification toasts + bell badge
  // Screens depend on the signed-in user's permissions, which live in the browser:
  // render them on the client only, so the server and the first client paint agree.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <div className="flex h-screen bg-background overflow-hidden print:block print:h-auto print:overflow-visible">
      <NavigationProgress />
      <div className="print:hidden"><Sidebar /></div>
      <div
        className="flex flex-1 flex-col overflow-hidden transition-[margin] duration-300 ease-in-out print:!ms-0 print:overflow-visible print:block"
        style={{ marginInlineStart: isCollapsed ? '64px' : '260px' }}
      >
        <div className="print:hidden"><Topbar /></div>
        <main className="relative flex-1 overflow-auto print:overflow-visible">{mounted ? <ModuleGate>{children}</ModuleGate> : <div className="py-24 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-brand-600" /></div>}</main>
      </div>
      {/* The Quick Action dock, on every page */}
      {mounted && <QuickDock />}
    </div>
  );
}
