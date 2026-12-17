'use client';

/**
 * Genealogy: the whole family tree of a switchgear unit on one screen.
 * Backward from a unit: cells and sub-assemblies, the devices fitted in each
 * with serial or lot, supplier, receipt and certificate, the busbars with the
 * copper heat and batch, the steps, people, tools, tests, FAT, NCRs and the
 * shipment. Forward from a lot, serial or copper heat: every unit built from it
 * and where it went. Scan or type any code; click a card for its details.
 */
import Link from 'next/link';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  Award, BadgeCheck, Box, Building2, ChevronDown, ChevronRight, ClipboardList, Cpu, ExternalLink, FileText, Flame, FlaskConical,
  FolderTree, Layers, ListTree, Minimize2, Maximize2, PackageCheck, RotateCcw, Ruler, ScanBarcode, ShieldAlert, Thermometer, Truck,
  User, Workflow, Wrench, Search,
} from 'lucide-react';
import { api } from '@/services/api.client';
import { apiProblem, fmtDate, fmtNum, useTx, type Tone } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Empty, Kpi, Loading, Mono, Page, PageHeader, ScanBox, Section, StatusPill } from '@/components/swg/ui';

type GType =
  | 'UNIT' | 'ORDER' | 'SUB' | 'PART' | 'LOT' | 'SUPPLIER' | 'RECEIPT' | 'CERT' | 'COPPER' | 'HEAT'
  | 'GROUP' | 'STEP' | 'TEST' | 'FAT' | 'NCR' | 'REWORK' | 'SHIPMENT' | 'PERSON' | 'TOOL' | 'DOC';
interface GNode {
  id: string; type: GType; label: string; title?: string | null; titleAr?: string | null; status?: string | null;
  tone?: 'ok' | 'warn' | 'bad' | 'info' | 'muted'; facts?: Array<[string, string | number | null]>; href?: string; collapsed?: boolean; children?: GNode[];
}
interface Summary {
  nodes: number; subAssemblies: number; parts: number; partsTraced: number; tracePct: number | null; certificates: number; heats: number; suppliers: number;
  steps: number; stepsDone: number; people: number; tools: number; tests: number; testsPassed: number; ncrs: number; ncrsOpen: number; units: number; shipments: number; copperOrders: number; lots: number;
}
interface View { kind: string; root: GNode; summary: Summary; recent: Array<{ id: string; serialNo: string; tag: string; status: string }> }

const TYPE: Record<GType, { name: string; icon: React.ElementType; color: string }> = {
  UNIT: { name: 'Unit', icon: Box, color: '#1f8a5c' },
  ORDER: { name: 'Order', icon: ClipboardList, color: '#2a78d6' },
  SUB: { name: 'Cell / sub-assembly', icon: Layers, color: '#6366f1' },
  PART: { name: 'Device', icon: Cpu, color: '#d99a00' },
  LOT: { name: 'Serial / lot', icon: ScanBarcode, color: '#eb6834' },
  SUPPLIER: { name: 'Supplier', icon: Building2, color: '#64748b' },
  RECEIPT: { name: 'Goods receipt', icon: PackageCheck, color: '#64748b' },
  CERT: { name: 'Certificate', icon: Award, color: '#0ea5a4' },
  COPPER: { name: 'Busbars', icon: Flame, color: '#b45309' },
  HEAT: { name: 'Copper heat', icon: Thermometer, color: '#c2410c' },
  GROUP: { name: 'Group', icon: FolderTree, color: '#94a3b8' },
  STEP: { name: 'Step', icon: Wrench, color: '#2a78d6' },
  TEST: { name: 'Test', icon: FlaskConical, color: '#0891b2' },
  FAT: { name: 'FAT', icon: BadgeCheck, color: '#0d9488' },
  NCR: { name: 'NCR', icon: ShieldAlert, color: '#e11d48' },
  REWORK: { name: 'Rework', icon: RotateCcw, color: '#be123c' },
  SHIPMENT: { name: 'Shipment', icon: Truck, color: '#ca8a04' },
  PERSON: { name: 'Person', icon: User, color: '#65a30d' },
  TOOL: { name: 'Tool', icon: Ruler, color: '#475569' },
  DOC: { name: 'Drawing', icon: FileText, color: '#7c3aed' },
};
const TONE: Record<string, Tone> = { ok: 'good', warn: 'warn', bad: 'bad', info: 'info', muted: 'muted' };
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/**
 * Ids of the nodes that start closed. The first view shows the structure:
 * the root, its cells (with the devices in them) and the busbars (with their
 * heats); every other branch starts closed and shows its count.
 */
function initialClosed(root: GNode): Set<string> {
  const out = new Set<string>();
  const keepOpen = (n: GNode, depth: number) => depth === 0 || (depth === 1 && (n.type === 'SUB' || n.type === 'COPPER' || n.type === 'UNIT'));
  const walk = (n: GNode, depth: number) => {
    if (n.children?.length && (n.collapsed || !keepOpen(n, depth))) out.add(n.id);
    n.children?.forEach((c) => walk(c, depth + 1));
  };
  walk(root, 0);
  return out;
}
function allIds(root: GNode): string[] {
  const out: string[] = [];
  const walk = (n: GNode) => { if (n.children?.length) out.push(n.id); n.children?.forEach(walk); };
  walk(root);
  return out;
}
function pathTo(root: GNode, id: string): GNode[] {
  const walk = (n: GNode, trail: GNode[]): GNode[] | null => {
    const t = [...trail, n];
    if (n.id === id) return t;
    for (const c of n.children ?? []) { const r = walk(c, t); if (r) return r; }
    return null;
  };
  return walk(root, []) ?? [root];
}

export default function GenealogyPage() {
  return <Suspense fallback={<Loading />}><Genealogy /></Suspense>;
}

function Genealogy() {
  const { tx, lang } = useTx();
  const router = useRouter();
  const sp = useSearchParams();
  const code = sp.get('code') ?? '';
  const q = useQuery({
    queryKey: ['genealogy', code],
    queryFn: () => api.get<View>('/genealogy', { params: code ? { code } : {} }),
    retry: false,
  });
  const data = q.data;
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string>('');
  useEffect(() => {
    if (!data) return;
    setClosed(initialClosed(data.root));
    setSelected(data.root.id);
  }, [data]);

  const go = useCallback((c: string) => router.push(`/genealogy?code=${encodeURIComponent(c)}`), [router]);
  const toggle = (id: string) => setClosed((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const pick = (n: GNode) => (lang === 'ar' && n.titleAr ? n.titleAr : n.title ?? '');
  const node = useMemo(() => (data ? pathTo(data.root, selected) : []), [data, selected]);
  const sel = node[node.length - 1];
  const s = data?.summary;

  return (
    <Page>
      <PageHeader
        icon={Workflow}
        eyebrow={tx('Traceability')}
        title={tx('Genealogy')}
        subtitle={tx('Parent serial, cells, devices, lots, copper heats, tests and shipment in one tree. Scan or type a serial, customer tag, cell number, lot, heat number, order or shipment.')}
        actions={data?.root.type === 'UNIT' && data.root.href ? (
          <div className="flex gap-2">
            <Link href={data.root.href} className="inline-flex items-center gap-1.5 rounded-lg border px-3 h-9 text-sm hover:bg-muted"><ListTree className="w-4 h-4" />{tx('Traveler')}</Link>
            <Link href={`/databook/${data.root.href.split("/").pop()}`} className="inline-flex items-center gap-1.5 rounded-lg border px-3 h-9 text-sm hover:bg-muted"><FileText className="w-4 h-4" />{tx('Data book')}</Link>
          </div>
        ) : undefined}
      />

      <div className="grid gap-3 lg:grid-cols-[minmax(320px,460px)_1fr] items-start">
        <ScanBox onScan={go} busy={q.isFetching} autoFocus={false} placeholder={tx('Serial, tag, cell, lot, heat, order or shipment')} />
        <div className="flex flex-wrap gap-1.5 items-center">
          <span className="text-xs text-muted-foreground me-1">{tx('Recent units')}</span>
          {data?.recent.map((r) => (
            <button key={r.id} onClick={() => go(r.serialNo)}
              className={cn('rounded-full border px-2.5 h-7 text-xs font-mono hover:border-brand-500/50 hover:bg-muted transition',
                data.root.label === r.serialNo && 'bg-brand-600 text-white border-brand-600 hover:bg-brand-600')}>
              {r.serialNo}
            </button>
          ))}
        </div>
      </div>

      {q.isLoading ? <Loading /> : q.isError ? (
        <Empty icon={Search}>{apiProblem(q.error).message}</Empty>
      ) : data && s && (
        <>
          <div className="grid gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
            {data.kind === 'heat' || data.kind === 'lot' ? (
              <>
                <Kpi label={tx('Units built from it')} value={s.units} icon={Box} tone="progress" hint={tx('Forward trace')} />
                <Kpi label={tx('Shipments')} value={s.shipments} icon={Truck} hint={tx('Where it went')} />
                <Kpi label={tx('Copper work orders')} value={s.copperOrders} icon={Flame} hint={tx('Busbars cut from it')} />
                <Kpi label={tx('Lots and serials')} value={s.lots} icon={ScanBarcode} />
                <Kpi label={tx('Certificates')} value={s.certificates} icon={Award} tone={s.certificates ? 'good' : 'neutral'} />
                <Kpi label={tx('Records in the tree')} value={s.nodes} icon={Workflow} />
              </>
            ) : (
              <>
                <Kpi label={tx('Cells and sub-assemblies')} value={s.subAssemblies} icon={Layers} tone="progress" hint={tx('Under the parent serial')} />
                <Kpi label={tx('Devices traced')} value={`${s.partsTraced}/${s.parts}`} icon={Cpu} tone={s.parts && s.partsTraced === s.parts ? 'good' : 'warn'} hint={s.tracePct != null ? `${s.tracePct}% ${tx('with serial or lot')}` : tx('No devices fitted yet')} />
                <Kpi label={tx('Certificates and heats')} value={s.certificates + s.heats} icon={Award} tone={s.certificates ? 'good' : 'neutral'} hint={`${s.certificates} ${tx('certificates')} · ${s.heats} ${tx('copper heats')}`} />
                <Kpi label={tx('Steps done')} value={`${s.stepsDone}/${s.steps}`} icon={Wrench} tone={s.steps && s.stepsDone === s.steps ? 'good' : 'info'} hint={`${s.people} ${tx('people')} · ${s.tools} ${tx('tools')}`} />
                <Kpi label={tx('Tests passed')} value={`${s.testsPassed}/${s.tests}`} icon={FlaskConical} tone={s.tests && s.testsPassed === s.tests ? 'good' : s.tests ? 'warn' : 'neutral'} hint={tx('Routine tests and FAT')} />
                <Kpi label={tx('NCRs')} value={s.ncrs} icon={ShieldAlert} tone={s.ncrsOpen ? 'bad' : s.ncrs ? 'good' : 'neutral'} hint={s.ncrs ? `${s.ncrsOpen} ${tx('open')}` : tx('None raised')} />
              </>
            )}
          </div>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px] items-start">
            <Section
              icon={Workflow}
              title={tx('Family tree')}
              subtitle={tx('Click a card for its details; the arrow opens or closes its branch.')}
              bodyClassName="p-0"
              actions={(
                <div className="flex gap-1.5">
                  <button onClick={() => setClosed(new Set())} className="inline-flex items-center gap-1 rounded-md border px-2 h-7 text-xs hover:bg-muted"><Maximize2 className="w-3.5 h-3.5" />{tx('Open all')}</button>
                  <button onClick={() => setClosed(new Set(allIds(data.root).filter((id) => id !== data.root.id)))} className="inline-flex items-center gap-1 rounded-md border px-2 h-7 text-xs hover:bg-muted"><Minimize2 className="w-3.5 h-3.5" />{tx('Close all')}</button>
                </div>
              )}
            >
              <div className="overflow-auto max-h-[calc(100vh-260px)] min-h-[420px] p-5">
                <TreeNode n={data.root} closed={closed} toggle={toggle} selected={selected} onSelect={setSelected} pick={pick} root />
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 border-t px-5 py-2.5 text-[11px] text-muted-foreground">
                {(['UNIT', 'SUB', 'PART', 'LOT', 'CERT', 'COPPER', 'HEAT', 'STEP', 'TEST', 'NCR', 'SHIPMENT'] as GType[]).map((t) => (
                  <span key={t} className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: TYPE[t].color }} />{tx(TYPE[t].name)}</span>
                ))}
              </div>
            </Section>

            {sel && (
              <div className="xl:sticky xl:top-4 rounded-xl border bg-card shadow-sm overflow-hidden">
                <div className="h-1.5" style={{ background: TYPE[sel.type].color }} />
                <div className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                    {node.map((p, i) => (
                      <span key={p.id} className="inline-flex items-center gap-1">
                        {i > 0 && <ChevronRight className="w-3 h-3 rtl:rotate-180" />}
                        <button onClick={() => setSelected(p.id)} className={cn('hover:text-foreground font-mono', i === node.length - 1 && 'text-foreground font-semibold')}>{p.type === 'GROUP' ? tx(p.title ?? '') : p.label}</button>
                      </span>
                    ))}
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{ background: `${TYPE[sel.type].color}1f`, color: TYPE[sel.type].color }}>
                      {(() => { const I = TYPE[sel.type].icon; return <I className="w-5 h-5" />; })()}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{tx(TYPE[sel.type].name)}</div>
                      <div className="font-mono font-semibold break-all">{sel.type === 'GROUP' ? tx(sel.title ?? '') : sel.label}</div>
                      {sel.type !== 'GROUP' && pick(sel) && <div className="text-sm text-muted-foreground mt-0.5">{sel.type === 'SUB' || sel.type === 'SUPPLIER' || sel.type === 'RECEIPT' || sel.type === 'CERT' || sel.type === 'COPPER' ? tx(pick(sel)) : pick(sel)}</div>}
                    </div>
                  </div>
                  {sel.status && <StatusPill tone={TONE[sel.tone ?? 'info']} label={tx(sel.status.includes('_') || sel.status === sel.status.toUpperCase() ? humanizeStatus(sel.status) : sel.status)} />}
                  {sel.facts && sel.facts.some(([, v]) => v != null && v !== '') ? (
                    <dl className="divide-y rounded-lg border text-sm">
                      {sel.facts.filter(([, v]) => v != null && v !== '').map(([k, v]) => (
                        <div key={k} className="flex justify-between gap-3 px-3 py-1.5">
                          <dt className="text-muted-foreground shrink-0">{tx(k)}</dt>
                          <dd className="text-end font-medium break-words min-w-0">{fmtFact(v, tx)}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : sel.children?.length ? (
                    <p className="text-sm text-muted-foreground">{sel.children.length} {tx('records under it')}</p>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    {sel.href && (sel.href.startsWith('/genealogy') ? (
                      <Link href={sel.href} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 text-white px-3 h-8 text-sm hover:bg-brand-700"><Workflow className="w-4 h-4" />{tx('Trace from here')}</Link>
                    ) : (
                      <Link href={sel.href} className="inline-flex items-center gap-1.5 rounded-lg border px-3 h-8 text-sm hover:bg-muted"><ExternalLink className="w-4 h-4" />{tx('Open', { context: 'action' })}</Link>
                    ))}
                    {sel.children?.length ? (
                      <button onClick={() => toggle(sel.id)} className="inline-flex items-center gap-1.5 rounded-lg border px-3 h-8 text-sm hover:bg-muted">
                        {closed.has(sel.id) ? <Maximize2 className="w-4 h-4" /> : <Minimize2 className="w-4 h-4" />}{closed.has(sel.id) ? tx('Open branch') : tx('Close branch')}
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </Page>
  );
}

const humanizeStatus = (s: string) => (s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ')).replace(/\b(ncr|fat|coc|afc|iqc|lv|mv|ok)\b/gi, (w) => w.toUpperCase());
function fmtFact(v: string | number | null, tx: (s: string) => string) {
  if (typeof v === 'number') return fmtNum(v, 1);
  if (typeof v === 'string' && ISO.test(v)) return fmtDate(v, true);
  if (typeof v === 'string' && /^[A-Z][A-Z_]+$/.test(v)) return tx(humanizeStatus(v));
  if (v === 'Yes' || v === 'No') return tx(v);
  return v;
}

/** One card and, to its side, its children joined by connector lines (works left-to-right and right-to-left). */
function TreeNode({ n, closed, toggle, selected, onSelect, pick, root }: {
  n: GNode; closed: Set<string>; toggle: (id: string) => void; selected: string; onSelect: (id: string) => void; pick: (n: GNode) => string; root?: boolean;
}) {
  const { tx } = useTx();
  const kids = n.children ?? [];
  const open = kids.length > 0 && !closed.has(n.id);
  const t = TYPE[n.type];
  const Icon = t.icon;
  const isGroup = n.type === 'GROUP';
  const sub = isGroup ? null : n.type === 'SUB' || n.type === 'SUPPLIER' || n.type === 'RECEIPT' || n.type === 'CERT' || n.type === 'COPPER' ? tx(pick(n)) : pick(n);
  return (
    <div className="flex items-center">
      <div className={cn('relative shrink-0', !root && 'ps-6 before:absolute before:top-1/2 before:start-0 before:w-6 before:border-t before:border-border')}>
        <div
          role="button"
          tabIndex={0}
          onClick={() => onSelect(n.id)}
          onKeyDown={(e) => { if (e.key === 'Enter') onSelect(n.id); }}
          className={cn(
            'group relative w-[232px] rounded-xl border bg-card text-start shadow-sm transition cursor-pointer hover:shadow-md hover:-translate-y-px',
            selected === n.id ? 'ring-2 ring-brand-500 border-brand-500/60' : 'hover:border-foreground/20',
            isGroup && 'bg-muted/40 border-dashed',
            root && 'w-[256px] border-2',
          )}
          style={{ borderInlineStartColor: t.color, borderInlineStartWidth: 4 }}
        >
          <div className="px-3 py-1.5">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-muted-foreground">
              <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: t.color }} />
              <span className="truncate">{isGroup ? tx(n.title ?? '') : tx(t.name)}</span>
              {n.status && (
                <span className={cn('ms-auto shrink-0 w-2 h-2 rounded-full',
                  n.tone === 'ok' ? 'bg-emerald-500' : n.tone === 'bad' ? 'bg-rose-500' : n.tone === 'warn' ? 'bg-amber-500' : 'bg-sky-500')}
                  title={n.status} />
              )}
            </div>
            <div className={cn('font-mono font-semibold text-[13px] truncate mt-0.5', root && 'text-base')} title={n.label}>
              {isGroup ? <span className="font-sans">{n.label} <span className="text-muted-foreground font-normal text-xs">{n.label.includes('/') ? tx('done') : tx('records')}</span></span> : n.label}
            </div>
            {sub && <div className="text-[11px] text-muted-foreground truncate" title={sub}>{sub}</div>}
          </div>
          {kids.length > 0 && (
            <button
              onClick={(e) => { e.stopPropagation(); toggle(n.id); }}
              className="absolute top-1/2 -translate-y-1/2 -end-3 z-10 w-6 h-6 rounded-full border bg-background shadow-sm flex items-center justify-center text-[10px] font-semibold hover:bg-muted"
              title={open ? tx('Close branch') : tx('Open branch')}
            >
              {open ? <ChevronDown className="w-3.5 h-3.5 -rotate-90 rtl:rotate-90" /> : kids.length}
            </button>
          )}
        </div>
      </div>
      {open && (
        <div className="relative ms-6 ps-0 before:absolute before:top-1/2 before:-start-6 before:w-6 before:border-t before:border-border">
          {kids.map((c, i) => (
            <div
              key={c.id}
              className={cn('relative py-1',
                'after:absolute after:start-0 after:border-s after:border-border',
                kids.length === 1 ? 'after:hidden' : i === 0 ? 'after:top-1/2 after:bottom-0' : i === kids.length - 1 ? 'after:top-0 after:bottom-1/2' : 'after:top-0 after:bottom-0')}
            >
              <TreeNode n={c} closed={closed} toggle={toggle} selected={selected} onSelect={onSelect} pick={pick} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
