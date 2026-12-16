'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { LayoutGrid, MapPin, PauseOctagon } from 'lucide-react';

import { api } from '@/services/api.client';
import { fmtAgo, fmtDate, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Bar, Empty, Loading, Mono, Page, PageHeader, StatusPill } from '@/components/swg/ui';

interface Stage { code: string; name: string; nameAr: string | null; sortOrder: number; color: string | null }
interface WipPanel {
  id: string; serialNo: string; tag: string; status: string; progress: number; opsDone: number; opsTotal: number;
  productionOrder: { orderNo: string; plannedEnd?: string; priority: number; salesOrderLine: { salesOrder: { project: { code: string; name: string } } } };
  currentArea?: { code: string; name: string; nameAr?: string } | null; currentStation?: { code: string } | null;
  holds: Array<{ holdNo: string; reason: string }>;
  current: { opNo: number; name: string; nameAr?: string; status: string; startedAt?: string } | null;
  stage: Stage | null;
}

export default function WipBoardPage() {
  const { tx, pick } = useTx();
  const { data, isLoading } = useQuery({ queryKey: ['wip'], queryFn: () => api.get<WipPanel[]>('/cockpit/wip'), refetchInterval: 20_000 });

  const stages = new Map<string, Stage>();
  for (const p of data ?? []) if (p.stage) stages.set(p.stage.code, p.stage);
  const cols = [...stages.values()].sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <Page className="max-w-none">
      <PageHeader icon={LayoutGrid} title={tx('WIP board')} subtitle={tx('Every panel in the building, where it is and what it is waiting for')} actions={<span className="text-sm text-muted-foreground">{data?.length ?? 0} {tx('panels')}</span>} />
      {isLoading ? <Loading /> : !data?.length ? <Empty>{tx('No panels in work')}</Empty> : (
        <div className="flex gap-3 overflow-x-auto pb-4">
          {cols.map((st) => {
            const panels = data.filter((p) => p.stage?.code === st.code);
            return (
              <div key={st.code} className="w-72 shrink-0">
                <div className="flex items-center justify-between px-1 pb-2">
                  <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full" style={{ background: st.color ?? '#1f8a5c' }} /><span className="text-sm font-semibold">{pick(st)}</span></div>
                  <span className="text-xs font-mono text-muted-foreground">{panels.length}</span>
                </div>
                <div className="space-y-2 rounded-xl bg-muted/40 p-2 min-h-[120px]">
                  {panels.map((p) => {
                    const held = p.holds.length > 0;
                    return (
                      <Link key={p.id} href={`/station/traveler/${p.id}`} className={cn('block rounded-lg border bg-card p-3 shadow-sm hover:shadow transition', held && 'border-rose-500/40')}>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <Mono className="font-semibold">{p.serialNo}</Mono>
                            <div className="text-xs text-muted-foreground">{p.tag}</div>
                          </div>
                          <StatusPill status={p.status} />
                        </div>
                        <div className="mt-2 text-xs text-muted-foreground flex items-center gap-1.5"><Mono className="text-xs">{p.productionOrder.orderNo}</Mono>·<Mono className="text-xs">{p.productionOrder.salesOrderLine.salesOrder.project.code}</Mono>·{fmtDate(p.productionOrder.plannedEnd)}</div>
                        {p.current && (
                          <div className="mt-2 text-sm">
                            <span className="font-mono text-xs text-muted-foreground">{p.current.opNo}</span> {pick(p.current)}
                            <div className="flex items-center gap-2 mt-1"><StatusPill status={p.current.status} />{p.current.startedAt && <span className="text-[11px] text-muted-foreground">{fmtAgo(p.current.startedAt)}</span>}</div>
                          </div>
                        )}
                        <div className="mt-2"><Bar value={p.progress} tone={held ? 'bad' : 'progress'} /><div className="flex justify-between text-[11px] text-muted-foreground mt-1"><span>{p.opsDone}/{p.opsTotal} {tx('operations')}</span>{(p.currentStation || p.currentArea) && <span className="flex items-center gap-1"><MapPin className="w-3 h-3" />{p.currentStation?.code ?? p.currentArea?.code}</span>}</div></div>
                        {held && <div className="mt-2 text-xs text-rose-600 flex items-start gap-1"><PauseOctagon className="w-3.5 h-3.5 shrink-0 mt-px" />{p.holds.map((h) => `${h.holdNo}: ${h.reason}`).join('; ')}</div>}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Page>
  );
}
