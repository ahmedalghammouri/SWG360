'use client';

import { useTx } from '@/lib/swg';
import { AccountPanel } from '@/components/swg/account';
import { InfoTip } from '@/components/swg/info-tip';

/** The operator's own account on the tablet: language, password and signature PIN, with touch-sized controls. */
export default function HubAccountPage() {
  const { tx } = useTx();
  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6 space-y-4 select-text">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-1.5">{tx('My account')}<InfoTip size="md">{tx('Your profile, language, password and signature PIN')}</InfoTip></h1>
      </div>
      <AccountPanel touch />
    </div>
  );
}
