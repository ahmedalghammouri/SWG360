'use client';

import { Page } from '@/components/swg/ui';
import { AdminHeader } from '@/components/swg/admin';
import { ManageTitledByPage } from '@/components/swg/manage';

/**
 * Administration is part of the platform's menu: the sidebar lists its groups
 * and pages, and each page carries its own header (group, title, purpose).
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <Page>
      <AdminHeader />
      <ManageTitledByPage.Provider value>{children}</ManageTitledByPage.Provider>
    </Page>
  );
}
