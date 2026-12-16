'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Boxes, Check, ClipboardList, PackageSearch, PauseOctagon, X } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { fmtDate, fmtNum, rowsOf, useTx } from '@/lib/swg';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DataTable, Kpi, Mono, Page, PageHeader, Section, StatusPill } from '@/components/swg/ui';

type Any = Record<string, any>;
const rows = (res: string, params: Record<string, unknown> = {}) => api.get(`/data/${res}`, { params: { pageSize: 100, ...params } }).then((d) => rowsOf<Any>(d));

export default function MaterialsPage() {
  const { tx } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const [q, setQ] = useState('');
  const [note, setNote] = useState('');
  const stats = useQuery({ queryKey: ['inv-stats'], queryFn: () => api.get<Array<{ value: string; count: number }>>('/data/inventory-units/stats', { params: { groupBy: 'status' } }) });
  const iqc = useQuery({ queryKey: ['iqc-pending'], queryFn: () => rows('inventory-units', { iqcStatus: 'PENDING', sort: 'createdAt:desc' }) });
  const units = useQuery({ queryKey: ['inv-units', q], queryFn: () => rows('inventory-units', { sort: 'createdAt:desc', ...(q ? { q } : {}) }) });
  const kits = useQuery({ queryKey: ['kits'], queryFn: () => rows('kits', { sort: 'createdAt:desc' }) });
  const shorts = useQuery({ queryKey: ['kit-shorts'], queryFn: () => rows('kit-lines', { isShort: 'true' }) });
  const receipts = useQuery({ queryKey: ['grn'], queryFn: () => rows('goods-receipts', { sort: 'receivedAt:desc' }) });
  const decide = useAction((v: { id: string; result: 'PASSED' | 'FAILED' | 'CONCESSION' }) => api.post(`/quality/iqc/${v.id}`, { result: v.result, note: note || undefined }), {
    success: tx('Incoming inspection recorded'), onDone: () => setNote(''),
  });
  const count = (s: string) => stats.data?.find((x) => x.value === s)?.count ?? 0;

  return (
    <Page className="max-w-none">
      <PageHeader icon={Boxes} title={tx('Materials & IQC')} subtitle={tx('Every serial and lot from receipt to the panel: incoming inspection, quarantine, kits for the line and shortages')} />
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
        <Kpi label={tx('Available')} value={count('AVAILABLE')} tone="good" />
        <Kpi label={tx('Waiting for IQC')} value={iqc.data?.length ?? '—'} tone={iqc.data?.length ? 'warn' : 'good'} icon={PackageSearch} />
        <Kpi label={tx('Quarantine')} value={count('QUARANTINE')} tone="warn" />
        <Kpi label={tx('On hold')} value={count('ON_HOLD')} tone="bad" icon={PauseOctagon} />
        <Kpi label={tx('Kit lines short')} value={shorts.data?.length ?? '—'} tone={shorts.data?.length ? 'bad' : 'good'} icon={ClipboardList} />
      </div>

      <Tabs defaultValue="iqc">
        <TabsList>
          <TabsTrigger value="iqc">{tx('Incoming inspection')}</TabsTrigger>
          <TabsTrigger value="stock">{tx('Serials and lots')}</TabsTrigger>
          <TabsTrigger value="kits">{tx('Kits')}</TabsTrigger>
          <TabsTrigger value="short">{tx('Shortages')}</TabsTrigger>
          <TabsTrigger value="grn">{tx('Receipts')}</TabsTrigger>
        </TabsList>
        <TabsContent value="iqc">
          <Section subtitle={tx('Critical items stay in quarantine until inspected; a reject opens an NCR against the supplier')}>
            {has('quality:write') && <Input className="max-w-md mb-3" placeholder={tx('Inspection note (optional)')} value={note} onChange={(e) => setNote(e.target.value)} />}
            <DataTable loading={iqc.isLoading} rows={iqc.data} empty={tx('Nothing waiting for inspection')} columns={[
              { key: 'code', header: tx('Serial / lot'), cell: (u) => <Link href={`/trace?unit=${u.id}`} className="hover:underline"><Mono className="font-semibold">{u.serialNo ?? u.lotNo}</Mono></Link> },
              { key: 'item', header: tx('Item'), cell: (u) => <Mono>{u.item?.itemNo}</Mono> },
              { key: 'supplier', header: tx('Supplier'), cell: (u) => u.supplier?.name ?? '—' },
              { key: 'quantity', header: tx('Qty'), align: 'end', cell: (u) => fmtNum(u.quantity, 2) },
              { key: 'location', header: tx('Location'), cell: (u) => u.location?.code ?? '—' },
              { key: 'status', header: tx('Status'), cell: (u) => <StatusPill status={u.status} /> },
              { key: 'act', header: '', align: 'end', cell: (u) => has('quality:write') && (
                <div className="flex justify-end gap-1">
                  <Button size="sm" variant="outline" className="text-emerald-700" onClick={() => decide.mutate({ id: u.id, result: 'PASSED' })}><Check className="w-4 h-4" />{tx('Accept')}</Button>
                  <Button size="sm" variant="outline" onClick={() => decide.mutate({ id: u.id, result: 'CONCESSION' })}>{tx('Concession')}</Button>
                  <Button size="sm" variant="outline" className="text-rose-700" onClick={() => decide.mutate({ id: u.id, result: 'FAILED' })}><X className="w-4 h-4" />{tx('Reject')}</Button>
                </div>
              ) },
            ]} />
          </Section>
        </TabsContent>
        <TabsContent value="stock">
          <Section>
            <Input className="max-w-sm mb-3" placeholder={tx('Search serial or lot')} value={q} onChange={(e) => setQ(e.target.value)} />
            <DataTable loading={units.isLoading} rows={units.data} rowHref={(u) => `/trace?unit=${u.id}`} columns={[
              { key: 'code', header: tx('Serial / lot'), cell: (u) => <Mono className="font-semibold">{u.serialNo ?? u.lotNo}</Mono> },
              { key: 'item', header: tx('Item'), cell: (u) => <Mono>{u.item?.itemNo}</Mono> },
              { key: 'quantity', header: tx('Qty'), align: 'end', cell: (u) => `${fmtNum(u.remainingQty ?? u.quantity, 2)} / ${fmtNum(u.quantity, 2)}` },
              { key: 'location', header: tx('Location'), cell: (u) => u.location?.code ?? '—' },
              { key: 'supplier', header: tx('Supplier'), cell: (u) => u.supplier?.name ?? '—' },
              { key: 'iqcStatus', header: 'IQC', cell: (u) => <StatusPill status={u.iqcStatus} /> },
              { key: 'status', header: tx('Status'), cell: (u) => <StatusPill status={u.status} /> },
            ]} />
          </Section>
        </TabsContent>
        <TabsContent value="kits">
          <Section>
            <DataTable loading={kits.isLoading} rows={kits.data} rowHref={(k) => `/data/kits/${k.id}`} columns={[
              { key: 'kitNo', header: tx('Kit'), cell: (k) => <Mono className="font-semibold">{k.kitNo}</Mono> },
              { key: 'order', header: tx('Order'), cell: (k) => <Mono>{k.productionOrder?.orderNo}</Mono> },
              { key: 'panel', header: tx('Panel'), cell: (k) => <Mono>{k.panel?.serialNo ?? '—'}</Mono> },
              { key: 'forOpNo', header: tx('For op'), align: 'center', cell: (k) => k.forOpNo ?? '—' },
              { key: 'location', header: tx('Location'), cell: (k) => k.location?.code ?? '—' },
              { key: 'status', header: tx('Status'), cell: (k) => <StatusPill status={k.status} /> },
              { key: 'issuedAt', header: tx('Issued'), cell: (k) => fmtDate(k.issuedAt, true) },
            ]} />
          </Section>
        </TabsContent>
        <TabsContent value="short">
          <Section subtitle={tx('Lines that hold a kit, and when the material is expected')}>
            <DataTable loading={shorts.isLoading} rows={shorts.data} empty={tx('No shortages')} columns={[
              { key: 'kit', header: tx('Kit'), cell: (l) => <Mono>{l.kit?.kitNo}</Mono> },
              { key: 'item', header: tx('Item'), cell: (l) => <Mono>{l.item?.itemNo}</Mono> },
              { key: 'requiredQty', header: tx('Required'), align: 'end', cell: (l) => fmtNum(l.requiredQty, 2) },
              { key: 'pickedQty', header: tx('Picked'), align: 'end', cell: (l) => fmtNum(l.pickedQty, 2) },
              { key: 'expectedDate', header: tx('Expected'), cell: (l) => fmtDate(l.expectedDate) },
              { key: 'note', header: tx('Note'), cell: (l) => l.note ?? '—' },
            ]} />
          </Section>
        </TabsContent>
        <TabsContent value="grn">
          <Section>
            <DataTable loading={receipts.isLoading} rows={receipts.data} rowHref={(g) => `/data/goods-receipts/${g.id}`} columns={[
              { key: 'grnNo', header: tx('Receipt'), cell: (g) => <Mono className="font-semibold">{g.grnNo}</Mono> },
              { key: 'po', header: tx('Purchase order'), cell: (g) => <Mono>{g.purchaseOrder?.poNo}</Mono> },
              { key: 'receivedAt', header: tx('Received'), cell: (g) => fmtDate(g.receivedAt, true) },
              { key: 'by', header: tx('By'), cell: (g) => g.receivedBy?.name ?? '—' },
              { key: 'deliveryNote', header: tx('Delivery note'), cell: (g) => g.deliveryNote ?? '—' },
              { key: 'oracle', header: 'Oracle', cell: (g) => g.oracleReceiptId ? <Mono>{g.oracleReceiptId}</Mono> : <span className="text-xs text-muted-foreground">{tx('local')}</span> },
            ]} />
          </Section>
        </TabsContent>
      </Tabs>
    </Page>
  );
}
