'use client';

import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';

import { Sidebar } from './sidebar';
import { Topbar } from './topbar';
import { QuickDock } from './quick-dock';
import { AssistantLauncher } from './assistant-launcher';
import { usePathname } from 'next/navigation';
import { useSidebarStore } from '@/store/ui-store';
import { useIsNarrow } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';
import { NavigationProgress } from '@/components/ui/navigation-progress';
import { useNotificationFeed } from '@/hooks/use-websocket';
import { ModuleGate } from '@/components/swg/module-gate';

export function AppShell({ children }: { children: React.ReactNode }) {
  const { isCollapsed, collapse } = useSidebarStore();
  // On a phone the sidebar is a drawer over the page: closed by default, closed again after each move.
  const narrow = useIsNarrow();
  const pathname = usePathname();
  useEffect(() => { if (narrow) collapse(); }, [narrow, pathname, collapse]);
  useNotificationFeed(); // live per-user notification toasts + bell badge
  // Screens depend on the signed-in user's permissions, which live in the browser:
  // render them on the client only, so the server and the first client paint agree.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <div className="flex h-screen bg-background overflow-hidden print:block print:h-auto print:overflow-visible">
      <NavigationProgress />
      <div className={cn('print:hidden', narrow && isCollapsed && 'hidden')}><Sidebar /></div>
      {narrow && !isCollapsed && (
        <button type="button" aria-label="Close menu" onClick={collapse} className="fixed inset-0 z-[45] bg-black/40 backdrop-blur-[1px] print:hidden" />
      )}
      <div
        className="flex flex-1 flex-col overflow-hidden transition-[margin] duration-300 ease-in-out print:!ms-0 print:overflow-visible print:block"
        style={{ marginInlineStart: narrow ? 0 : isCollapsed ? '64px' : '260px' }}
      >
        <div className="print:hidden"><Topbar /></div>
        <main className="relative flex-1 overflow-auto print:overflow-visible">{mounted ? <ModuleGate>{children}</ModuleGate> : <div className="py-24 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-brand-600" /></div>}</main>
      </div>
      {/* The Quick Action dock, on every page */}
      {mounted && <QuickDock />}
      {/* The AI chat assistant's button, floating in the corner while the assistant is connected */}
      {mounted && <AssistantLauncher />}
    </div>
  );
}
