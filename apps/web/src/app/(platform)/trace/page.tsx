'use client';

import Link from 'next/link';
import { Suspense, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { GitBranch, PauseOctagon, Truck } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { apiProblem, fmtDate, humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DataTable, Empty, Facts, Kpi, Loading, Mono, Page, PageHeader, Problems, ScanBox, Section, StatusPill } from '@/components/swg/ui';

type Any = Record<string, any>;
interface GNode { id: string; type: string; label: string; sub?: string; status?: string }
interface GEdge { from: string; to: string; label: string }

const TYPE_STYLE: Record<string, string> = {
  PROJECT: 'border-slate-400/50', ORDER: 'border-slate-400/50', PANEL: 'border-brand-600 bg-brand-600/10 ring-2 ring-brand-600/30',
  LOT: 'border-amber-500/50', SERIAL: 'border-sky-500/50', SUPPLIER: 'border-violet-500/40',
  TEST: 'border-emerald-500/50', NCR: 'border-rose-500/50', SHIPMENT: 'border-teal-500/50',
};
const NW = 210, NH = 54, GX = 70, GY = 10;

/** Genealogy as columns: where it came from on the left, what happened to it on the right. */
function Genealogy({ nodes, edges }: { nodes: GNode[]; edges: GEdge[] }) {
  const { tx } = useTx();
  const [hover, setHover] = useState<string | null>(null);
  const { pos, width, height } = useMemo(() => {
    const incoming = new Map<string, string[]>();
    edges.forEach((e) => incoming.set(e.to, [...(incoming.get(e.to) ?? []), e.from]));
    const level = new Map<string, number>();
    const visit = (id: string, seen: Set<string>): number => {
      if (level.has(id)) return level.get(id)!;
      if (seen.has(id)) return 0;
      seen.add(id);
      const ins = incoming.get(id) ?? [];
      const l = ins.length ? 1 + Math.max(...ins.map((i) => visit(i, seen))) : 0;
      level.set(id, l);
      return l;
    };
    nodes.forEach((n) => visit(n.id, new Set()));
    const cols = new Map<number, GNode[]>();
    nodes.forEach((n) => { const l = level.get(n.id)!; cols.set(l, [...(cols.get(l) ?? []), n]); });
    const levels = [...cols.keys()].sort((a, b) => a - b);
    const tallest = Math.max(...[...cols.values()].map((c) => c.length));
    const H = tallest * (NH + GY) + 20;
    const pos = new Map<string, { x: number; y: number }>();
    levels.forEach((l, ci) => {
      const col = cols.get(l)!.sort((a, b) => a.type.localeCompare(b.type) || a.label.localeCompare(b.label));
      const top = (H - col.length * (NH + GY)) / 2;
      col.forEach((n, i) => pos.set(n.id, { x: 10 + ci * (NW + GX), y: Math.max(10, top + i * (NH + GY)) }));
    });
    return { pos, width: 20 + levels.length * (NW + GX) - GX, height: H };
  }, [nodes, edges]);

  const lit = (e: GEdge) => !hover || e.from === hover || e.to === hover;
  return (
    <div className="overflow-auto max-h-[560px] rounded-lg border bg-muted/20" dir="ltr">
      <div className="relative" style={{ width, height }}>
        <svg width={width} height={height} className="absolute inset-0 pointer-events-none">
          {edges.map((e, i) => {
            const a = pos.get(e.from), b = pos.get(e.to);
            if (!a || !b) return null;
            const x1 = a.x + NW, y1 = a.y + NH / 2, x2 = b.x, y2 = b.y + NH / 2, dx = (x2 - x1) / 2;
            return <path key={i} d={`M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`} fill="none" stroke="currentColor" strokeWidth={hover && lit(e) ? 2 : 1.2} className={cn(hover && lit(e) ? 'text-amber-500' : 'text-brand-600/50', !lit(e) && 'opacity-10')} />;
          })}
        </svg>
        {nodes.map((n) => {
          const p = pos.get(n.id)!;
          return (
            <div key={n.id} onMouseEnter={() => setHover(n.id)} onMouseLeave={() => setHover(null)}
              className={cn('absolute rounded-lg border-2 bg-card px-2.5 py-1.5 shadow-sm', TYPE_STYLE[n.type])} style={{ left: p.x, top: p.y, width: NW, height: NH }}>
              <div className="flex items-center justify-between gap-1">
                <span className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">{tx(humanize(n.type))}</span>
                {n.status && <span className="text-[9px] font-semibold uppercase text-muted-foreground">{tx(humanize(n.status))}</span>}
              </div>
              <div className="font-mono text-[12.5px] font-semibold truncate">{n.label}</div>
              {n.sub && <div className="text-[10.5px] text-muted-foreground truncate">{n.sub}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PanelTrace({ id }: { id: string }) {
  const { tx, pick } = useTx();
  const q = useQuery({ queryKey: ['trace-panel', id], queryFn: () => api.get<Any>(`/trace/panel/${id}`) });
  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <Problems title={apiProblem(q.error).message} />;
  const t = q.data;
  const p = t.panel;
  const o = p.productionOrder;
  const proj = o.salesOrderLine.salesOrder.project;
  const passedRun = t.testRuns.find((r: Any) => r.status === 'PASSED');
  return (
    <div className="space-y-4">
      <Section title={<span className="flex items-center gap-3"><Mono className="text-lg">{p.serialNo}</Mono><span className="text-muted-foreground">{p.tag}</span><StatusPill status={p.status} /></span>}
        actions={<div className="flex gap-2"><Link href={`/station/traveler/${p.id}`}><Button size="sm" variant="outline">{tx('E-traveler')}</Button></Link><Link href={`/databook/${p.id}`}><Button size="sm" variant="outline">{tx('Data book')}</Button></Link></div>}>
        <Facts cols={6} items={[
          [tx('Project'), `${proj.code} ${proj.name}`], [tx('Customer'), proj.customer?.name], [tx('Order'), o.orderNo], [tx('Family'), pick(o.family)],
          [tx('Rating'), `${p.ratedCurrentA} A · ${p.shortCircuitKa} kA · ${p.ipRating}`], [tx('Form'), p.formOfSeparation],
          [tx('Routing'), `${o.routing?.code} v${o.routing?.version}`], [tx('Design BOM'), `${o.designBom?.code ?? ''} rev ${o.designBom?.revision ?? ''}`], [tx('ITP'), o.itp?.code], [tx('Test plan'), o.testPlan?.code],
          [tx('Routine test'), passedRun ? `${passedRun.runNo} · ${passedRun.certificateNo}` : tx('Not passed yet')], [tx('Shipped'), fmtDate(p.shippedAt, true)],
        ]} />
      </Section>
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-6">
        <Kpi label={tx('Parts traced')} value={t.components.length} />
        <Kpi label={tx('Operations')} value={t.operations.length} />
        <Kpi label={tx('Torqued joints')} value={t.torque.length} />
        <Kpi label={tx('Test runs')} value={t.testRuns.length} />
        <Kpi label={tx('NCRs')} value={t.ncrs.length} tone={t.ncrs.some((n: Any) => n.status !== 'CLOSED') ? 'warn' : 'neutral'} />
        <Kpi label={tx('People')} value={t.people.length} />
      </div>
      <Section title={tx('Genealogy')} subtitle={tx('Suppliers and lots on the left, tests, NCRs and shipments on the right. Hover a box to follow its links.')}>
        <Genealogy nodes={t.graph.nodes} edges={t.graph.edges} />
      </Section>
      <Tabs defaultValue="parts">
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="parts">{tx('Parts')}</TabsTrigger>
          <TabsTrigger value="ops">{tx('Operations')}</TabsTrigger>
          <TabsTrigger value="torque">{tx('Torque')}</TabsTrigger>
          <TabsTrigger value="tests">{tx('Tests')}</TabsTrigger>
          <TabsTrigger value="docs">{tx('Drawings used')}</TabsTrigger>
          <TabsTrigger value="people">{tx('People and tools')}</TabsTrigger>
          <TabsTrigger value="moves">{tx('Movements')}</TabsTrigger>
        </TabsList>
        <TabsContent value="parts"><Section><DataTable rows={t.components} columns={[
          { key: 'position', header: tx('Position'), cell: (c) => <Mono>{c.position ?? '—'}</Mono> },
          { key: 'item', header: tx('Item'), cell: (c) => <div><Mono>{c.item.itemNo}</Mono><div className="text-xs text-muted-foreground">{pick(c.item, 'description')}</div></div> },
          { key: 'mfr', header: tx('Make'), cell: (c) => c.item.manufacturer?.name ?? '—' },
          { key: 'unit', header: tx('Serial / lot'), cell: (c) => c.inventoryUnit ? <button className="hover:underline" onClick={() => window.location.assign(`/trace?unit=${c.inventoryUnit.id}`)}><Mono>{c.inventoryUnit.serialNo ?? c.inventoryUnit.lotNo}</Mono></button> : <span className="text-xs text-muted-foreground">{tx('bulk')}</span> },
          { key: 'qty', header: tx('Qty'), align: 'end', cell: (c) => Number(c.quantity) },
          { key: 'supplier', header: tx('Supplier'), cell: (c) => c.inventoryUnit?.supplier?.name ?? '—' },
          { key: 'po', header: tx('PO / receipt'), cell: (c) => { const r = c.inventoryUnit?.receiptLine?.receipt; return r ? <span className="text-xs"><Mono className="text-xs">{r.purchaseOrder?.poNo ?? '—'}</Mono> · {r.grnNo}</span> : '—'; } },
          { key: 'cert', header: tx('Certificates'), cell: (c) => (c.inventoryUnit?.inventoryUnitCertificates ?? []).map((x: Any) => x.certificate.certNo ?? x.certificate.type).join(', ') || '—' },
          { key: 'by', header: tx('Fitted'), cell: (c) => <div className="text-xs"><div>{c.installedBy?.name}</div><div className="text-muted-foreground">{fmtDate(c.installedAt, true)}</div></div> },
        ]} /></Section></TabsContent>
        <TabsContent value="ops"><Section><DataTable rows={t.operations} columns={[
          { key: 'opNo', header: '#', cell: (o) => <Mono>{o.opNo}</Mono> },
          { key: 'name', header: tx('Operation'), cell: (o) => <div>{pick(o)}<div className="text-xs text-muted-foreground">{pick(o.stage)} · {o.station?.code ?? '—'}</div></div> },
          { key: 'status', header: tx('Status'), cell: (o) => <StatusPill status={o.status} /> },
          { key: 'by', header: tx('Done by'), cell: (o) => o.performedBy?.name ?? '—' },
          { key: 'verified', header: tx('Verified by'), cell: (o) => o.verifiedBy?.name ?? (o.isHoldPoint ? <span className="text-amber-600 text-xs">{tx('hold point')}</span> : '—') },
          { key: 'cp', header: tx('Checks'), cell: (o) => `${o.checkpointResults.filter((c: Any) => c.result === 'PASS').length}/${o.checkpointResults.length}` },
          { key: 'time', header: tx('Started → done'), cell: (o) => <span className="text-xs">{fmtDate(o.startedAt, true)} → {fmtDate(o.completedAt, true)}</span> },
          { key: 'doc', header: tx('Drawing'), cell: (o) => o.documentRevision ? <span className="text-xs">rev {o.documentRevision.revision}</span> : '—' },
        ]} /></Section></TabsContent>
        <TabsContent value="torque"><Section><DataTable rows={t.torque} columns={[
          { key: 'jointRef', header: tx('Joint'), cell: (r) => <Mono>{r.jointRef}</Mono> },
          { key: 'actual', header: tx('Actual / target'), cell: (r) => <span className="font-mono">{r.actualNm} / {r.targetNm} Nm ±{r.toleranceP}%</span> },
          { key: 'attempt', header: tx('Attempt'), align: 'center', cell: (r) => r.attempt },
          { key: 'result', header: tx('Result'), cell: (r) => <StatusPill status={r.result} /> },
          { key: 'tool', header: tx('Tool'), cell: (r) => <Mono>{r.tool?.assetNo ?? '—'}</Mono> },
          { key: 'source', header: tx('Source'), cell: (r) => tx(humanize(r.source)) },
          { key: 'by', header: tx('By'), cell: (r) => r.performedBy?.name ?? '—' },
          { key: 'at', header: tx('Time'), cell: (r) => fmtDate(r.createdAt, true) },
        ]} /></Section></TabsContent>
        <TabsContent value="tests"><Section>
          {!t.testRuns.length ? <Empty>{tx('Not tested yet')}</Empty> : t.testRuns.map((r: Any) => (
            <div key={r.id} className="mb-4 last:mb-0">
              <div className="flex items-center gap-2 mb-1.5"><Link className="hover:underline" href={`/test/runs/${r.id}`}><Mono className="font-semibold">{r.runNo}</Mono></Link><StatusPill status={r.status} /><span className="text-xs text-muted-foreground">{tx('attempt')} {r.attempt} · {r.tester?.name} · {fmtDate(r.completedAt, true)} {r.certificateNo && `· ${r.certificateNo}`}</span></div>
              <div className="grid gap-1 sm:grid-cols-2 xl:grid-cols-3">{r.testResults.map((x: Any) => (
                <div key={x.id} className="flex items-center justify-between rounded border px-2 py-1 text-xs"><span><Mono className="text-xs">{x.testPlanItem.clause}</Mono> {pick(x.testPlanItem)}</span><span className="flex items-center gap-1.5">{x.valueNum != null && <b className="font-mono">{x.valueNum} {x.testPlanItem.unit}</b>}<StatusPill status={x.result} /></span></div>
              ))}</div>
            </div>
          ))}
        </Section></TabsContent>
        <TabsContent value="docs"><Section><DataTable rows={t.documents} columns={[
          { key: 'doc', header: tx('Document'), cell: (d) => <Mono>{d.document?.docNo}</Mono> },
          { key: 'type', header: tx('Type'), cell: (d) => d.document?.type },
          { key: 'revision', header: tx('Revision'), cell: (d) => d.revision },
          { key: 'status', header: tx('Status'), cell: (d) => <StatusPill status={d.status} /> },
          { key: 'code', header: tx('Customer code'), cell: (d) => tx(humanize(d.customerCode)) },
          { key: 'tool', header: tx('From'), cell: (d) => tx(humanize(d.sourceTool)) },
          { key: 'afc', header: tx('AFC'), cell: (d) => fmtDate(d.afcAt) },
        ]} /></Section></TabsContent>
        <TabsContent value="people"><div className="grid gap-4 lg:grid-cols-2">
          <Section title={tx('People who worked on it')}><DataTable rows={t.people} columns={[
            { key: 'employeeNo', header: tx('No.'), cell: (x) => <Mono>{x.employeeNo}</Mono> }, { key: 'name', header: tx('Name') },
            { key: 'ops', header: tx('Operations'), cell: (x) => x.ops.join(', ') }, { key: 'minutes', header: tx('Minutes'), align: 'end', cell: (x) => Math.round(x.minutes) },
          ]} /></Section>
          <Section title={tx('Tools and instruments used')}><DataTable rows={t.tools} columns={[
            { key: 'assetNo', header: tx('Asset'), cell: (x) => <Mono>{x.assetNo}</Mono> }, { key: 'name', header: tx('Name') },
            { key: 'calibrationDue', header: tx('Calibration due'), cell: (x) => fmtDate(x.calibrationDue) },
          ]} /></Section>
        </div></TabsContent>
        <TabsContent value="moves"><Section><DataTable rows={t.locations} columns={[
          { key: 'at', header: tx('Time'), cell: (l) => fmtDate(l.createdAt, true) },
          { key: 'area', header: tx('Area'), cell: (l) => pick(l.area) },
          { key: 'station', header: tx('Station'), cell: (l) => l.station?.code ?? '—' },
          { key: 'method', header: tx('Recorded by'), cell: (l) => tx(humanize(l.method)) },
        ]} /></Section></TabsContent>
      </Tabs>
    </div>
  );
}

function UnitTrace({ id }: { id: string }) {
  const { tx, pick } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const [reason, setReason] = useState('');
  const q = useQuery({ queryKey: ['trace-unit', id], queryFn: () => api.get<Any>(`/trace/unit/${id}`) });
  const hold = useAction(() => api.post<Any>('/quality/holds/trace', { inventoryUnitId: id, reason }), {
    success: (r) => `${r.code}: ${r.panelsHeld?.length ?? 0} ${tx('panels held')}, ${r.panelsShipped?.length ?? 0} ${tx('already shipped')}`,
  });
  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <Problems title={apiProblem(q.error).message} />;
  const { unit, children, panels, transactions } = q.data;
  const shipped = panels.filter((p: Any) => p.shipmentNo);
  const activeHold = unit.holds?.some((h: Any) => h.status === 'ACTIVE');
  return (
    <div className="space-y-4">
      <Section title={<span className="flex items-center gap-3"><Mono className="text-lg">{unit.serialNo ?? unit.lotNo}</Mono><span className="text-muted-foreground">{unit.serialNo ? tx('serial') : tx('lot')}</span><StatusPill status={unit.status} /><StatusPill status={unit.iqcStatus} label={`IQC ${tx(humanize(unit.iqcStatus))}`} /></span>}>
        <Facts cols={4} items={[
          [tx('Item'), <span key="i"><Mono>{unit.item.itemNo}</Mono> {pick(unit.item, 'description')}</span>], [tx('Supplier'), unit.supplier?.name],
          [tx('PO / receipt'), unit.receiptLine ? `${unit.receiptLine.receipt.purchaseOrder?.poNo ?? '—'} · ${unit.receiptLine.receipt.grnNo}` : '—'],
          [tx('Certificates'), (unit.inventoryUnitCertificates ?? []).map((c: Any) => c.certificate.certNo ?? c.certificate.type).join(', ') || '—'],
          [tx('Quantity'), `${Number(unit.quantity)} (${Number(unit.remainingQty ?? 0)} ${tx('left')})`], [tx('Made'), fmtDate(unit.mfgDate)], [tx('Cut pieces'), children.length], [tx('Holds'), (unit.holds ?? []).map((h: Any) => `${h.holdNo} ${h.status}`).join(', ') || '—'],
        ]} />
      </Section>
      <div className="grid gap-3 grid-cols-3">
        <Kpi label={tx('Panels built with it')} value={panels.length} />
        <Kpi label={tx('Still in the factory')} value={panels.length - shipped.length} tone="warn" />
        <Kpi label={tx('Already shipped')} value={shipped.length} tone={shipped.length ? 'bad' : 'neutral'} icon={Truck} />
      </div>
      {has('quality:write') && !activeHold && (
        <Section title={tx('Suspect lot')} icon={PauseOctagon}>
          <div className="flex flex-wrap gap-2">
            <Input className="flex-1 min-w-[260px]" placeholder={tx('Reason, e.g. supplier notice of nonconforming batch')} value={reason} onChange={(e) => setReason(e.target.value)} />
            <Button variant="destructive" disabled={!reason.trim() || hold.isPending} onClick={() => hold.mutate()}><PauseOctagon className="w-4 h-4" />{tx('Hold it and every panel built from it')}</Button>
          </div>
          <p className="text-xs text-muted-foreground mt-2">{tx('Panels still in the factory go on hold; shipped panels are listed for the customer notice.')}</p>
        </Section>
      )}
      <Section title={tx('Where it went')}>
        <DataTable rows={panels} rowHref={(p) => `/trace?panel=${p.id}`} empty={tx('Not fitted to any panel yet')} columns={[
          { key: 'serialNo', header: tx('Panel'), cell: (p) => <span><Mono className="font-semibold">{p.serialNo}</Mono> <span className="text-xs text-muted-foreground">{p.tag}</span></span> },
          { key: 'position', header: tx('Position'), cell: (p) => <Mono>{p.position ?? '—'}</Mono> },
          { key: 'quantity', header: tx('Qty'), align: 'end' },
          { key: 'orderNo', header: tx('Order'), cell: (p) => <Mono>{p.orderNo}</Mono> },
          { key: 'project', header: tx('Project'), cell: (p) => <div>{p.project}<div className="text-xs text-muted-foreground">{p.customer}</div></div> },
          { key: 'status', header: tx('Status'), cell: (p) => <StatusPill status={p.status} /> },
          { key: 'ship', header: tx('Shipment'), cell: (p) => p.shipmentNo ? <span><Mono>{p.shipmentNo}</Mono><div className="text-xs text-muted-foreground">{p.destination}</div></span> : '—' },
        ]} />
      </Section>
      <Section title={tx('Material movements')}>
        <DataTable rows={transactions} empty={tx('No movements')} columns={[
          { key: 'at', header: tx('Time'), cell: (x) => fmtDate(x.createdAt, true) },
          { key: 'type', header: tx('Type'), cell: (x) => tx(humanize(x.type)) },
          { key: 'quantity', header: tx('Qty'), align: 'end', cell: (x) => Number(x.quantity) },
          { key: 'from', header: tx('From'), cell: (x) => x.fromLocation?.code ?? '—' },
          { key: 'to', header: tx('To'), cell: (x) => x.toLocation?.code ?? '—' },
          { key: 'ref', header: tx('Reference'), cell: (x) => x.reference ?? '—' },
        ]} />
      </Section>
    </div>
  );
}

function Trace() {
  const { tx } = useTx();
  const router = useRouter();
  const sp = useSearchParams();
  const panel = sp.get('panel');
  const unit = sp.get('unit');
  const [err, setErr] = useState<string | null>(null);
  const resolve = async (code: string) => {
    setErr(null);
    try {
      const r = await api.get<{ kind: string; id: string }>('/trace/resolve', { params: { code } });
      if (r.kind === 'panel') router.push(`/trace?panel=${r.id}`);
      else if (r.kind === 'unit') router.push(`/trace?unit=${r.id}`);
      else if (r.kind === 'ncr') router.push(`/quality/ncr/${r.id}`);
      else if (r.kind === 'shipment') router.push(`/dispatch?id=${r.id}`);
      else if (r.kind === 'order') router.push(`/orders?id=${r.id}`);
    } catch (e) { setErr(apiProblem(e).message); }
  };
  return (
    <Page className="max-w-none">
      <PageHeader icon={GitBranch} title={tx('Traceability')} subtitle={tx('Scan a panel to see everything in it and everything done to it; scan a lot or serial to see every panel it went into')} />
      <div className="max-w-xl"><ScanBox onScan={resolve} placeholder={tx('Panel QR or serial, lot, component serial, NCR, shipment')} /></div>
      {err && <Problems title={err} />}
      {panel ? <PanelTrace id={panel} /> : unit ? <UnitTrace id={unit} /> : (
        <Empty icon={GitBranch}>{tx('Try 26-04718 (a shipped panel) or L-2295 (a copper lot on hold)')}</Empty>
      )}
    </Page>
  );
}

export default function TracePage() {
  return <Suspense fallback={<Loading />}><Trace /></Suspense>;
}
