'use client';

import { SlidersHorizontal } from 'lucide-react';

import { useTx } from '@/lib/swg';
import { usePlantSettings } from '@/lib/plant';
import { Page, PageHeader } from '@/components/swg/ui';
import { AdminNav } from '@/components/swg/admin';

/** Administration: one place to set up and control the plant, section by section. */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { tx, pick } = useTx();
  const { data } = usePlantSettings();
  return (
    <Page>
      <PageHeader
        icon={SlidersHorizontal}
        title={tx('Administration')}
        subtitle={tx('Set up and control the plant: people, sign-ins, process, quality and modules')}
        eyebrow={data ? <span><bdi>{data.plant.code}</bdi> · {pick(data.plant)}</span> : undefined}
      />
      <AdminNav />
      {children}
    </Page>
  );
}
