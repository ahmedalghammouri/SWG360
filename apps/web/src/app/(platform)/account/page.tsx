'use client';

import { UserRound } from 'lucide-react';

import { useTx } from '@/lib/swg';
import { Page, PageHeader } from '@/components/swg/ui';
import { AccountPanel } from '@/components/swg/account';

export default function AccountPage() {
  const { tx } = useTx();
  return (
    <Page className="max-w-[1200px]">
      <PageHeader icon={UserRound} title={tx('My account')} subtitle={tx('Your profile, language, password and signature PIN')} />
      <AccountPanel />
    </Page>
  );
}
