'use client';

/**
 * Copper and busbar shop (client steps CS-01..CS-22, BB-01..BB-09): copper work
 * orders per item number, drawing control, material issue by bar length with
 * heat-number verification, CNC cut / punch / bend / plate with measured values
 * against tolerance, inspection, packing and transfer to the assembly bay;
 * plus Steel Center outsourcing, gate passes, scrap by weight and waste disposal.
 */
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Check, Factory, Flame, Plus, Recycle, Send, Ticket, Truck, X } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { fmtDate, fmtNum, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SelectMenu } from '@/components/ui/select-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Bar, DataTable, Empty, Kpi, Loading, Mono, Page, PageHeader, Pager, Section, StatusPill, usePaged } from '@/components/swg/ui';
import { CopperOrder, human, isReturn } from '@/features/copper/copper-order';

type Any = Record<string, any>;

function Copper() {
  const { tx, pick } = useTx();
  const router = useRouter();
  const sp = useSearchParams();
  const has = useAuthStore((s) => s.hasPermission);
  const board = useQuery({ queryKey: ['copper-board'], queryFn: () => api.get<Any>('/copper/board') });
  const orders: Any[] = board.data?.orders ?? [];
  const id = sp.get('id') ?? orders.find((o) => o.status === 'IN_PROGRESS')?.id ?? orders[0]?.id;

  const decideScrap = useAction((v: { id: string; approve: boolean }) => api.post(`/copper/scrap/${v.id}/decide`, v), { success: tx('Scrap decision recorded') });
  const checkReturn = useAction((v: { id: string; result: 'PASS' | 'FAIL' }) => api.post(`/copper/scrap/${v.id}/quality`, { result: v.result }), { success: tx('Quality check recorded') });
  const decideWaste = useAction((v: { id: string; action: string }) => api.post(`/copper/waste/${v.id}/decide`, v), { success: tx('Waste request updated') });
  const decidePass = useAction((v: { id: string; action: string }) => api.post(`/copper/gate-passes/${v.id}`, v), { success: tx('Gate pass updated') });
  const outsource = useAction((v: { id: string; step: 'approve' | 'dispatch' }) => api.post(`/copper/outsourcing/${v.id}/${v.step}`), { success: tx('Outsourcing updated') });
  const returnOut = useAction((v: { id: string; qtyReturned: number }) => api.post(`/copper/outsourcing/${v.id}/return`, { qtyReturned: v.qtyReturned, result: 'PASS' }), { success: tx('Returned material inspected') });
  const [newWo, setNewWo] = useState({ productionOrderId: '', pieces: '24', finish: 'TIN' });
  const generate = useAction(() => api.post<Any>('/copper/orders/generate', { productionOrderId: newWo.productionOrderId, pieces: Number(newWo.pieces) || undefined, finish: newWo.finish }), { success: (r) => `${r.cwoNo} ${tx('created')}`, onDone: (r) => { setNewWo((s) => ({ ...s, productionOrderId: '' })); router.replace(`/copper?id=${r.id}`); } });

  const pOrders = usePaged<Any>(orders, 10);
  if (board.isLoading) return <Page><Loading /></Page>;
  const d = board.data ?? {};
  const machines: Any[] = d.machines ?? [];
  const canApprove = has('copper:approve');

  return (
    <Page className="max-w-none">
      <PageHeader icon={Flame} eyebrow={tx('Build')} title={tx('Copper and busbar shop')}
        subtitle={tx('Copper work orders per item number, identified by job and drawing control number; two shifts with overtime to 19:00')} />

      <div className="grid gap-3 grid-cols-2 md:grid-cols-4 xl:grid-cols-6">
        <Kpi label={tx('Open copper WOs')} value={orders.length} icon={Factory} />
        <Kpi label={tx('In progress')} value={orders.filter((o) => o.status === 'IN_PROGRESS').length} tone="progress" />
        <Kpi label={tx('Machines down')} value={machines.filter((m) => m.status === 'DOWN').length} tone={machines.some((m) => m.status === 'DOWN') ? 'bad' : 'good'} href="/equipment" />
        <Kpi label={tx('Scrap to approve')} value={(d.scrap ?? []).filter((r: Any) => !isReturn(r)).length} tone={(d.scrap ?? []).some((r: Any) => !isReturn(r)) ? 'warn' : 'muted'} />
        <Kpi label={tx('At Steel Center / vendor')} value={(d.outsourcing ?? []).length} tone="info" />
        <Kpi label={tx('Gate passes open')} value={(d.passes ?? []).length} tone="info" />
      </div>

      {has('copper:write') && (d.candidates ?? []).length > 0 && (
        <Section title={tx('Raise a copper work order')} icon={Plus} subtitle={tx('One per item number, identified by job and drawing control number (CS-01). Jobs from ERP with a busbar block get theirs automatically.')}>
          <div className="flex flex-wrap items-center gap-2">
            <SelectMenu size="md" value={newWo.productionOrderId} onValueChange={(v) => setNewWo((s) => ({ ...s, productionOrderId: v }))} placeholder={tx('Work order')}
              options={(d.candidates as Any[]).map((c) => ({ value: c.id, label: `${c.orderNo} · ${c.jobNo}M${c.itemNo}` }))} />
            <Input type="number" min={1} className="w-24" value={newWo.pieces} onChange={(e) => setNewWo((s) => ({ ...s, pieces: e.target.value }))} aria-label={tx('Pieces')} />
            <span className="text-xs text-muted-foreground">{tx('pcs')}</span>
            <SelectMenu size="md" value={newWo.finish} onValueChange={(v) => setNewWo((s) => ({ ...s, finish: v }))}
              options={['TIN', 'SILVER', 'EPOXY', 'TIN+EPOXY', 'SILVER+EPOXY', 'BARE'].map((f) => ({ value: f, label: tx(`Finish ${f}`) }))} />
            <Button disabled={!newWo.productionOrderId || generate.isPending} onClick={() => generate.mutate()}><Plus className="w-4 h-4" />{tx('Create')}</Button>
          </div>
        </Section>
      )}

      <div className="flex flex-wrap gap-2">
        {machines.map((m) => (
          <div key={m.id} className="rounded-lg border bg-card px-3 py-2 text-xs flex items-center gap-2">
            <Mono className="font-semibold">{m.code}</Mono><span className="text-muted-foreground">{pick(m)}</span><StatusPill status={m.status} />
          </div>
        ))}
      </div>

      <Tabs defaultValue="orders">
        <TabsList>
          <TabsTrigger value="orders">{tx('Copper work orders')}</TabsTrigger>
          <TabsTrigger value="scrap">{tx('Scrap and waste')}</TabsTrigger>
          <TabsTrigger value="out">{tx('Outsourcing and gate passes')}</TabsTrigger>
        </TabsList>

        <TabsContent value="orders">
          <div className="grid gap-4 xl:grid-cols-[380px_1fr]">
            <Section title={tx('Copper work orders')} bodyClassName="p-2">
              {!orders.length ? <Empty>{tx('No open copper work order')}</Empty> : <>{pOrders.pageRows.map((o) => (
                <button key={o.id} onClick={() => router.replace(`/copper?id=${o.id}`)} className={cn('w-full text-start rounded-lg px-3 py-2.5 mb-1', o.id === id ? 'bg-brand-600/10 ring-1 ring-brand-600/40' : 'hover:bg-muted')}>
                  <div className="flex items-center justify-between gap-2"><Mono className="font-semibold">{o.cwoNo}</Mono><StatusPill status={o.status} /></div>
                  <div className="text-xs text-muted-foreground mt-0.5 truncate"><Mono>{o.drawingControlNo}</Mono> · {o.quantity} {tx('pcs')} · {tx(o.finish === 'TIN' ? 'Tin plated' : human(o.finish))} · {tx('Due')} {fmtDate(o.dueDate)}</div>
                  <div className="flex items-center gap-2 mt-1.5"><Bar value={o.progress} className="flex-1" /><span className="text-[11px] text-muted-foreground w-9 text-end">{o.progress}%</span></div>
                  {o.current && <div className="text-[11px] mt-1 text-brand-700 dark:text-brand-300 truncate">{o.current.seq} · {pick(o.current)}</div>}
                </button>
              ))}<Pager paged={pOrders} /></>}
            </Section>
            {id ? <CopperOrder id={id} /> : <Empty>{tx('Pick a copper work order')}</Empty>}
          </div>
        </TabsContent>

        <TabsContent value="scrap" className="space-y-4">
          <Section title={tx('Scrap and returns to stock')} icon={Recycle} subtitle={tx('Scrap is recorded by weight and approved by the Production Manager; excess material and usable offcuts go back to stock after a quality check')}>
            <DataTable rows={d.scrap} empty={tx('No scrap or return waiting')} columns={[
              { key: 'requestNo', header: tx('Request'), cell: (r) => <Mono>{r.requestNo}</Mono> },
              { key: 'cwo', header: tx('Copper WO'), cell: (r) => <Mono>{r.cwo?.cwoNo ?? '—'}</Mono> },
              { key: 'kind', header: tx('Kind'), cell: (r) => tx(human(r.kind)) },
              { key: 'item', header: tx('Item'), cell: (r) => <Mono>{r.item?.itemNo ?? '—'}</Mono> },
              { key: 'weightKg', header: tx('Weight / quantity'), align: 'end', cell: (r) => (r.weightKg != null ? `${fmtNum(r.weightKg, 1)} kg` : r.quantity != null ? fmtNum(r.quantity, 1) : '—') },
              { key: 'description', header: tx('Reason'), cell: (r) => r.description ?? '—' },
              { key: 'act', header: '', align: 'end', cell: (r) => isReturn(r) ? (has('quality:write') ? (
                <div className="flex justify-end gap-1">
                  <Button size="sm" variant="outline" className="text-emerald-700" onClick={() => checkReturn.mutate({ id: r.id, result: 'PASS' })}><Check className="w-4 h-4" />{tx('Quality pass: back to stock')}</Button>
                  <Button size="sm" variant="outline" className="text-rose-700" onClick={() => checkReturn.mutate({ id: r.id, result: 'FAIL' })}><X className="w-4 h-4" />{tx('Quality fail: scrap')}</Button>
                </div>) : <span className="text-xs text-muted-foreground">{tx('Waiting for the quality check')}</span>) : canApprove ? (
                <div className="flex justify-end gap-1">
                  <Button size="sm" variant="outline" className="text-emerald-700" onClick={() => decideScrap.mutate({ id: r.id, approve: true })}><Check className="w-4 h-4" />{tx('Approve')}</Button>
                  <Button size="sm" variant="outline" className="text-rose-700" onClick={() => decideScrap.mutate({ id: r.id, approve: false })}><X className="w-4 h-4" />{tx('Reject')}</Button>
                </div>) : <span className="text-xs text-muted-foreground">{tx('Waiting for the Production Manager')}</span> },
            ]} />
          </Section>
          <Section title={tx('Waste disposal')} subtitle={tx('Plating chemicals, coating residue and copper dust go out through an approved contractor')}>
            <DataTable rows={d.waste} empty={tx('No waste disposal request')} columns={[
              { key: 'requestNo', header: tx('Request'), cell: (r) => <Mono>{r.requestNo}</Mono> },
              { key: 'wasteType', header: tx('Waste'), cell: (r) => tx(human(r.wasteType)) },
              { key: 'quantity', header: tx('Quantity'), align: 'end', cell: (r) => `${fmtNum(r.quantity)} ${r.unit ?? ''}` },
              { key: 'sourceOperation', header: tx('Source'), cell: (r) => r.sourceOperation ?? '—' },
              { key: 'status', header: tx('Status'), cell: (r) => <StatusPill status={r.status} /> },
              { key: 'act', header: '', align: 'end', cell: (r) => canApprove && (
                r.status === 'REQUESTED'
                  ? <div className="flex justify-end gap-1"><Button size="sm" variant="outline" onClick={() => decideWaste.mutate({ id: r.id, action: 'APPROVE' })}>{tx('Approve')}</Button><Button size="sm" variant="ghost" className="text-rose-700" onClick={() => decideWaste.mutate({ id: r.id, action: 'REJECT' })}>{tx('Reject')}</Button></div>
                  : <Button size="sm" variant="outline" onClick={() => decideWaste.mutate({ id: r.id, action: 'DISPOSED' })}>{tx('Mark disposed')}</Button>) },
            ]} />
          </Section>
        </TabsContent>

        <TabsContent value="out" className="space-y-4">
          <Section title={tx('Outsourcing')} icon={Truck} subtitle={tx('Steel Center is a separate entity: documents carry quantity and serial numbers; returned material is inspected')}>
            <DataTable rows={d.outsourcing} empty={tx('Nothing outsourced')} columns={[
              { key: 'requestNo', header: tx('Request'), cell: (r) => <Mono>{r.requestNo}</Mono> },
              { key: 'cwo', header: tx('Copper WO'), cell: (r) => <Mono>{r.cwo?.cwoNo ?? '—'}</Mono> },
              { key: 'to', header: tx('To'), cell: (r) => (r.isSteelCenter ? tx('Steel Center') : r.supplier?.name ?? '—') },
              { key: 'service', header: tx('Service'), cell: (r) => tx(human(r.service)) },
              { key: 'qtySent', header: tx('Qty sent'), align: 'end' },
              { key: 'serialNos', header: tx('Serial numbers'), cell: (r) => <span className="text-xs">{r.serialNos ?? '—'}</span> },
              { key: 'expectedReturnAt', header: tx('Expected back'), cell: (r) => fmtDate(r.expectedReturnAt) },
              { key: 'status', header: tx('Status'), cell: (r) => <StatusPill status={r.status} /> },
              { key: 'act', header: '', align: 'end', cell: (r) => (
                r.status === 'REQUESTED' && canApprove ? <Button size="sm" variant="outline" onClick={() => outsource.mutate({ id: r.id, step: 'approve' })}>{tx('Approve')}</Button>
                  : r.status === 'APPROVED' ? <Button size="sm" variant="outline" onClick={() => outsource.mutate({ id: r.id, step: 'dispatch' })}><Send className="w-4 h-4" />{tx('Dispatch')}</Button>
                    : r.status === 'DISPATCHED' ? <Button size="sm" variant="outline" onClick={() => returnOut.mutate({ id: r.id, qtyReturned: r.qtySent })}>{tx('Receive back')}</Button> : null) },
            ]} />
          </Section>
          <Section title={tx('Gate passes')} icon={Ticket} subtitle={tx('Material leaving or returning to the plant')}>
            <DataTable rows={d.passes} empty={tx('No open gate pass')} columns={[
              { key: 'passNo', header: tx('Gate pass'), cell: (r) => <Mono>{r.passNo}</Mono> },
              { key: 'direction', header: tx('Direction'), cell: (r) => tx(human(r.direction)) },
              { key: 'purpose', header: tx('Purpose') },
              { key: 'destination', header: tx('Destination'), cell: (r) => r.destination ?? '—' },
              { key: 'itemsText', header: tx('Items'), cell: (r) => <span className="text-xs">{r.itemsText ?? '—'}</span> },
              { key: 'status', header: tx('Status'), cell: (r) => <StatusPill status={r.status} /> },
              { key: 'act', header: '', align: 'end', cell: (r) => (
                r.status === 'REQUESTED' && canApprove ? <div className="flex justify-end gap-1"><Button size="sm" variant="outline" onClick={() => decidePass.mutate({ id: r.id, action: 'APPROVE' })}>{tx('Approve')}</Button><Button size="sm" variant="ghost" className="text-rose-700" onClick={() => decidePass.mutate({ id: r.id, action: 'REJECT' })}>{tx('Reject')}</Button></div>
                  : r.status === 'APPROVED' ? <Button size="sm" variant="outline" onClick={() => decidePass.mutate({ id: r.id, action: r.exitAt ? 'RETURN' : 'EXIT' })}>{r.exitAt ? tx('Record return') : tx('Record exit')}</Button> : null) },
            ]} />
          </Section>
        </TabsContent>
      </Tabs>
    </Page>
  );
}

export default function CopperPage() {
  return <Suspense fallback={<Loading />}><Copper /></Suspense>;
}
