'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Package, Plus, Truck, XCircle } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { fmtAgo, fmtDate, rowsOf, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Empty, Facts, Loading, Mono, Page, PageHeader, Pager, ScanBox, Section, StatusPill, usePaged } from '@/components/swg/ui';
import { RefPicker } from '@/components/swg/record-form';
import { useMeta } from '@/lib/meta';

type Any = Record<string, any>;

function Dispatch() {
  const { tx, pick } = useTx();
  const router = useRouter();
  const sp = useSearchParams();
  const has = useAuthStore((s) => s.hasPermission);
  const { data: meta } = useMeta();
  const list = useQuery({ queryKey: ['shipments'], queryFn: () => api.get('/data/shipments', { params: { pageSize: 50, sort: 'createdAt:desc' } }).then((d) => rowsOf<Any>(d)) });
  const id = sp.get('id') ?? list.data?.find((s) => !['DISPATCHED', 'DELIVERED'].includes(s.status))?.id ?? list.data?.[0]?.id;
  const view = useQuery({ queryKey: ['shipment', id], enabled: !!id, queryFn: () => api.get<Any>(`/dispatch/shipments/${id}`) });
  const [last, setLast] = useState<{ result: string; message: string } | null>(null);
  const [vehicle, setVehicle] = useState('');
  const [carrier, setCarrier] = useState('');
  const [creating, setCreating] = useState(false);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [destination, setDestination] = useState('');

  const scan = useAction((code: string) => api.post<{ result: string; message: string }>(`/dispatch/shipments/${id}/scan`, { code }), { onDone: setLast });
  const go = useAction(() => api.post<{ panels: number }>(`/dispatch/shipments/${id}/dispatch`, { vehicleNo: vehicle || undefined, carrier: carrier || undefined }), { success: (r) => `${tx('Dispatched')} · ${r.panels} ${tx('panels')} · ${tx('Oracle ship confirmation queued')}` });
  const create = useAction(() => api.post<Any>('/dispatch/shipments', { projectId, destination: destination || undefined }), { success: (r) => `${r.shipmentNo} ${tx('created')}`, onDone: (r) => { setCreating(false); router.replace(`/dispatch?id=${r.id}`); } });

  const pList = usePaged<Any>(list.data, 10);
  if (list.isLoading) return <Page><Loading /></Page>;
  const s = view.data;
  const canRun = has('dispatch:execute');
  const loaded = (s?.shippingUnits ?? []).flatMap((u: Any) => u.shippingUnitContents.map((c: Any) => ({ ...c, unit: u })));
  const open = s && !['DISPATCHED', 'DELIVERED'].includes(s.status);

  return (
    <Page className="max-w-none">
      <PageHeader icon={Truck} title={tx('Dispatch')} info={tx('Only panels released by quality can be loaded; each loading scan is checked against the project and recorded')}
        actions={canRun && <Button onClick={() => setCreating(true)}><Plus className="w-4 h-4" />{tx('New shipment')}</Button>} />
      <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
        <Section title={tx('Shipments')} bodyClassName="p-2">
          {!list.data?.length ? <Empty>{tx('No shipments')}</Empty> : <>{pList.pageRows.map((x) => (
            <button key={x.id} onClick={() => { setLast(null); router.replace(`/dispatch?id=${x.id}`); }} className={cn('w-full text-start rounded-lg px-3 py-2.5 mb-1', x.id === id ? 'bg-brand-600/10 ring-1 ring-brand-600/40' : 'hover:bg-muted')}>
              <div className="flex items-center justify-between gap-2"><Mono className="font-semibold">{x.shipmentNo}</Mono><StatusPill status={x.status} /></div>
              <div className="text-xs text-muted-foreground mt-0.5 truncate">{x.project?.code} · {x.destination ?? '—'}</div>
            </button>
          ))}<Pager paged={pList} /></>}
        </Section>

        {!s ? (view.isLoading ? <Loading /> : <Empty>{tx('Pick a shipment')}</Empty>) : (
          <div className="space-y-4 min-w-0">
            <Section title={<span className="flex items-center gap-2"><Mono>{s.shipmentNo}</Mono><StatusPill status={s.status} /></span>}>
              <Facts cols={3} items={[
                [tx('Project'), <span key="p"><Mono>{s.project?.code}</Mono> <bdi>{pick(s.project)}</bdi></span>], [tx('Customer'), <bdi key="c">{pick(s.project?.customer)}</bdi>], [tx('Destination'), s.destination],
                [tx('Planned'), fmtDate(s.plannedAt)], [tx('Carrier / vehicle'), [s.carrier, s.vehicleNo].filter(Boolean).join(' · ') || '—'], [tx('Dispatched'), fmtDate(s.dispatchedAt, true)],
              ]} />
            </Section>

            {open && canRun && (
              <Section title={tx('Loading scan')} info={tx('Scan the nameplate QR of each panel as it goes on the truck')}>
                <ScanBox onScan={(c) => scan.mutate(c)} busy={scan.isPending} placeholder={tx('Panel QR or serial')} />
                {last && (
                  <div className={cn('mt-3 flex items-center gap-3 rounded-xl border-2 p-4', last.result === 'ACCEPTED' ? 'border-emerald-500 bg-emerald-500/10' : 'border-rose-500 bg-rose-500/10')}>
                    {last.result === 'ACCEPTED' ? <CheckCircle2 className="w-8 h-8 text-emerald-600" /> : <XCircle className="w-8 h-8 text-rose-600" />}
                    <div><div className="font-bold text-lg">{last.result === 'ACCEPTED' ? tx('Loaded') : tx('Refused')}</div><div className="text-sm">{last.message}</div></div>
                  </div>
                )}
              </Section>
            )}

            <div className="grid gap-4 xl:grid-cols-2">
              <Section title={`${tx('On this shipment')} · ${loaded.length}`} icon={Package}>
                {!loaded.length ? <Empty>{tx('Nothing loaded yet')}</Empty> : (
                  <ul className="divide-y">{loaded.map((c: Any) => (
                    <li key={c.id} className="flex items-center justify-between py-2"><div><Mono className="font-semibold">{c.panel?.serialNo}</Mono> <span className="text-sm text-muted-foreground">{c.panel?.tag}</span></div><div className="text-xs text-muted-foreground"><Mono className="text-xs">{c.unit.unitNo}</Mono> · {fmtDate(c.unit.scannedAt, true)}</div></li>
                  ))}</ul>
                )}
                {open && canRun && loaded.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Input className="w-44" placeholder={tx('Carrier')} value={carrier} onChange={(e) => setCarrier(e.target.value)} />
                    <Input className="w-36" placeholder={tx('Vehicle no.')} value={vehicle} onChange={(e) => setVehicle(e.target.value)} />
                    <Button disabled={go.isPending} onClick={() => go.mutate()}><Truck className="w-4 h-4" />{tx('Dispatch')}</Button>
                  </div>
                )}
              </Section>
              <Section title={tx('Panels of this project')} info={tx('What is ready to go and what is not')}>
                <ul className="divide-y">{(s.candidates ?? []).map((p: Any) => (
                  <li key={p.id} className="flex items-center justify-between py-2"><div><Mono>{p.serialNo}</Mono> <span className="text-sm text-muted-foreground">{p.tag}</span></div><StatusPill status={p.status} /></li>
                ))}</ul>
              </Section>
            </div>

            <Section title={tx('Scan log')}>
              {!s.dispatchScans?.length ? <p className="text-sm text-muted-foreground">{tx('No scans yet')}</p> : (
                <ul className="space-y-1.5">{s.dispatchScans.map((d: Any) => (
                  <li key={d.id} className="flex items-center gap-2 text-sm">{d.result === 'ACCEPTED' ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <XCircle className="w-4 h-4 text-rose-600" />}<span>{d.message}</span><span className="ms-auto text-xs text-muted-foreground">{d.user?.name} · {fmtAgo(d.createdAt)}</span></li>
                ))}</ul>
              )}
            </Section>
          </div>
        )}
      </div>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{tx('New shipment')}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            {meta && <RefPicker meta={meta} target="Project" value={projectId} onChange={setProjectId} placeholder={tx('Project')} />}
            <Input placeholder={tx('Destination (site)')} value={destination} onChange={(e) => setDestination(e.target.value)} />
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setCreating(false)}>{tx('Cancel')}</Button><Button disabled={!projectId || create.isPending} onClick={() => create.mutate()}>{tx('Create')}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}

export default function DispatchPage() {
  return <Suspense fallback={<Loading />}><Dispatch /></Suspense>;
}
