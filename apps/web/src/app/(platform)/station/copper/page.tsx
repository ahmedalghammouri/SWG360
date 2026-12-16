'use client';

/**
 * Copper shop terminal. Copper operators are station-locked (no desktop platform),
 * so their copper work orders open here: start and complete CNC, bending, plating
 * and finishing steps with measured values, and raise scrap, returns and waste.
 */
import { Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Flame } from 'lucide-react';

import { api } from '@/services/api.client';
import { fmtDate, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Empty, Loading, Mono, Page, PageHeader, Section, StatusPill } from '@/components/swg/ui';
import { CopperOrder } from '@/features/copper/copper-order';

type Any = Record<string, any>;

function CopperTerminal() {
  const { tx } = useTx();
  const router = useRouter();
  const sp = useSearchParams();
  const board = useQuery({ queryKey: ['copper-board'], queryFn: () => api.get<Any>('/copper/board'), refetchInterval: 20_000 });
  const orders: Any[] = (board.data?.orders ?? []).filter((o: Any) => !['TRANSFERRED', 'CLOSED', 'CANCELLED'].includes(o.status));
  const id = sp.get('id') ?? orders.find((o) => o.status === 'IN_PROGRESS')?.id ?? orders[0]?.id;

  return (
    <Page className="max-w-none">
      <PageHeader icon={Flame} title={tx('Copper shop terminal')}
        subtitle={tx('Copper work orders per item number; measured values are checked against the drawing tolerance')}
        actions={<Button asChild variant="outline" size="sm"><Link href="/station"><ArrowLeft className="w-4 h-4 rtl:rotate-180" />{tx('Station')}</Link></Button>} />
      {board.isLoading ? <Loading /> : !orders.length ? <Empty>{tx('No open copper work order')}</Empty> : (
        <div className="grid grid-cols-1 xl:grid-cols-[300px_1fr] gap-4 items-start">
          <Section title={tx('Copper work orders')}>
            <ul className="space-y-1.5">
              {orders.map((o) => (
                <li key={o.id}>
                  <button onClick={() => router.replace(`/station/copper?id=${o.id}`)}
                    className={cn('w-full rounded-lg border px-3 py-2 text-start hover:bg-muted/40', o.id === id && 'border-brand-500 bg-brand-500/5')}>
                    <div className="flex items-center justify-between gap-2"><Mono className="font-semibold">{o.cwoNo}</Mono><StatusPill status={o.status} /></div>
                    <div className="text-xs text-muted-foreground">{o.jobNo} / {o.itemNo} · {o.quantity} {tx('pcs')} · {tx('Due')} {fmtDate(o.dueDate)}</div>
                  </button>
                </li>
              ))}
            </ul>
          </Section>
          {id ? <CopperOrder id={id} /> : <Empty>{tx('Pick a copper work order')}</Empty>}
        </div>
      )}
    </Page>
  );
}

export default function StationCopperPage() {
  return <Suspense fallback={<Loading />}><CopperTerminal /></Suspense>;
}
