'use client';

import { useTx } from '@/lib/swg';
import { AccountPanel } from '@/components/swg/account';

/** The operator's own account on the tablet: language, password and signature PIN, with touch-sized controls. */
export default function HubAccountPage() {
  const { tx } = useTx();
  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6 space-y-4 select-text">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{tx('My account')}</h1>
        <p className="text-sm text-muted-foreground mt-0.5">{tx('Your profile, language, password and signature PIN')}</p>
      </div>
      <AccountPanel touch />
    </div>
  );
}
