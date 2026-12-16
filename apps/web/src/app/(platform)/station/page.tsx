'use client';

import { useState } from 'react';
import { useStationChoice } from '@/lib/station';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TabletSmartphone, Megaphone, ChevronRight, MapPin, Flame } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { apiProblem, fmtAgo, rowsOf, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Empty, Loading, Mono, Page, PageHeader, Problems, ScanBox, Section, StatusPill } from '@/components/swg/ui';

interface StationRow { id: string; code: string; name: string; nameAr?: string; type: string; areaId: string }
interface QueueOp {
  id: string; opNo: number; name: string; nameAr?: string; status: string; startedAt?: string;
  panel: { id: string; serialNo: string; tag: string; status: string; productionOrder: { orderNo: string; priority: number; plannedEnd?: string }; holds: Array<{ holdNo: string }> };
  stage: { code: string; name: string; nameAr?: string; color?: string }; performedBy?: { name: string } | null;
}

export default function StationPage() {
  const { tx, pick } = useTx();
  const router = useRouter();
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const { stationId, choose } = useStationChoice();
  const [resolveErr, setResolveErr] = useState<string | null>(null);

  const stations = useQuery({ queryKey: ['stations'], queryFn: () => api.get('/data/stations', { params: { pageSize: 200, sort: 'code:asc' } }).then((d) => rowsOf<StationRow>(d)) });
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api.get('/data/areas', { params: { pageSize: 100, sort: 'code:asc' } }).then((d) => rowsOf<{ id: string; code: string; name: string; nameAr?: string }>(d)) });
  const station = stations.data?.find((s) => s.id === stationId);
  const queue = useQuery({
    queryKey: ['queue', stationId],
    queryFn: () => api.get<{ queue: QueueOp[] }>(`/production/stations/${stationId}/queue`),
    enabled: !!stationId, refetchInterval: 15_000,
  });
  const reasons = useQuery({ queryKey: ['reasons', 'ANDON'], queryFn: () => api.get('/data/reason-codes', { params: { pageSize: 100 } }).then((d) => rowsOf<{ id: string; code: string; name: string; nameAr?: string; kind: string }>(d)) });
  const andon = useMutation({
    mutationFn: (reasonCodeId: string) => api.post('/production/andon', { stationId, reasonCodeId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['sidebar-counts'] }),
  });

  async function openPanel(code: string) {
    setResolveErr(null);
    try {
      const r = await api.get<{ kind: string; id: string }>('/trace/resolve', { params: { code } });
      if (r.kind === 'panel') router.push(`/station/traveler/${r.id}`);
      else setResolveErr(tx('That code is not a panel'));
    } catch (e) { setResolveErr(apiProblem(e).message); }
  }

  if (!stationId || !station) {
    return (
      <Page>
        <PageHeader icon={TabletSmartphone} title={tx('Station terminal')} subtitle={tx('Choose the station this terminal stands at. It is remembered on this device.')} />
        {stations.isLoading ? <Loading /> : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {(areas.data ?? []).map((a) => {
              const list = (stations.data ?? []).filter((s) => s.areaId === a.id);
              if (!list.length) return null;
              return (
                <Section key={a.id} title={<span><Mono>{a.code}</Mono> · {pick(a)}</span>} icon={MapPin}>
                  <div className="grid grid-cols-2 gap-2">
                    {list.map((s) => (
                      <button key={s.id} onClick={() => choose(s.id)} className="rounded-lg border px-3 py-3 text-start hover:border-brand-500 hover:bg-brand-500/5 transition">
                        <Mono className="font-semibold">{s.code}</Mono>
                        <div className="text-xs text-muted-foreground">{pick(s)}</div>
                      </button>
                    ))}
                  </div>
                </Section>
              );
            })}
          </div>
        )}
      </Page>
    );
  }

  const ops = queue.data?.queue ?? [];
  const andonReasons = (reasons.data ?? []).filter((r) => r.kind === 'ANDON');
  return (
    <Page>
      <PageHeader
        icon={TabletSmartphone}
        eyebrow={user?.name}
        title={<span><Mono className="text-xl">{station.code}</Mono> · {pick(station)}</span>}
        subtitle={tx('Scan the panel QR on the traveler to open it, or pick from the queue')}
        actions={<Button variant="outline" size="sm" onClick={() => choose(null)}>{tx('Change station')}</Button>}
      />
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_360px] gap-4 items-start">
        <div className="space-y-4">
          {station.type === 'BUSBAR' && hasPermission('copper:execute') && (
            <Section title={tx('Copper shop')} icon={Flame} subtitle={tx('Busbar cutting, punching, bending, plating and finishing for the copper work orders')}>
              <Button asChild><Link href="/station/copper"><Flame className="w-4 h-4" />{tx('Open copper work orders')}</Link></Button>
            </Section>
          )}
          <Section>
            <ScanBox onScan={openPanel} placeholder={tx('Scan panel QR (SWG360:P:…) or type the serial')} />
            {resolveErr && <div className="mt-2"><Problems title={resolveErr} /></div>}
          </Section>
          <Section title={tx('Work queue')} subtitle={tx('Ready and running operations for this station')}>
            {queue.isLoading ? <Loading /> : !ops.length ? <Empty>{tx('Nothing waiting at this station')}</Empty> : (
              <ul className="space-y-2">
                {ops.map((o) => (
                  <li key={o.id}>
                    <Link href={`/station/traveler/${o.panel.id}?op=${o.id}`} className={cn('flex items-center gap-3 rounded-lg border px-3 py-2.5 hover:bg-muted/40', o.panel.holds.length && 'border-rose-500/40')}>
                      <span className="w-1.5 self-stretch rounded-full" style={{ background: o.stage.color ?? '#1f8a5c' }} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2"><Mono className="font-semibold">{o.panel.serialNo}</Mono><span className="text-xs text-muted-foreground">{o.panel.tag} · {o.panel.productionOrder.orderNo}</span></div>
                        <div className="text-sm"><span className="font-mono text-xs text-muted-foreground">{o.opNo}</span> {pick(o)}</div>
                      </div>
                      <div className="text-end">
                        <StatusPill status={o.panel.holds.length ? 'ON_HOLD' : o.status} />
                        {o.performedBy && <div className="text-[11px] text-muted-foreground mt-0.5">{o.performedBy.name} · {fmtAgo(o.startedAt)}</div>}
                      </div>
                      <ChevronRight className="w-4 h-4 text-muted-foreground rtl:rotate-180" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
        <Section title={tx('Andon')} icon={Megaphone} subtitle={tx('Call for help; the supervisor is notified at once')}>
          <div className="grid grid-cols-1 gap-2">
            {andonReasons.map((r) => (
              <Button key={r.id} variant="outline" className="justify-start h-11 border-amber-500/30 hover:bg-amber-500/10" disabled={andon.isPending} onClick={() => andon.mutate(r.id)}>
                <Megaphone className="w-4 h-4 text-amber-600" />{pick(r)}
              </Button>
            ))}
          </div>
          {andon.isSuccess && <div className="mt-3"><Problems tone="good" title={tx('Andon raised. Help is on the way.')} /></div>}
          {andon.isError && <div className="mt-3"><Problems title={apiProblem(andon.error).message} /></div>}
        </Section>
      </div>
    </Page>
  );
}
