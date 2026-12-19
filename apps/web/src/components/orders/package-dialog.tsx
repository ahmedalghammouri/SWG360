'use client';

/**
 * The engineering package of one order: bill of materials, wire marker table,
 * document register and name plate schedule. Engineering enters it (typed,
 * pasted from Excel, or copied from an earlier order of the same product
 * family), saves it, and approves it for construction with a signature. Until
 * then the order cannot be released. Everyone who may read engineering data
 * can open it.
 */
import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, CheckCircle2, ClipboardPaste, Copy, FileStack, GitPullRequest, Loader2, Lock, Plus, Save, Trash2, XCircle } from 'lucide-react';

import { api } from '@/services/api.client';
import { apiProblem, humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { SelectMenu } from '@/components/ui/select-menu';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { TabBar } from '@/components/swg/admin';
import { Empty, Loading, Mono, Pager, Problems, SignDialog, StatusPill, usePaged } from '@/components/swg/ui';
import { ApiRefusal, useOrderAction } from './forecast';
import { WAITING_APPROVAL, type BomLine, type OrderPackage, type PackageDoc, type Plate, type WireLine, fmtDay } from './types';
import { InfoTip } from '@/components/swg/info-tip';
import { DocFile } from '@/components/swg/doc-file';

const DOC_KINDS: Array<{ value: string; label: string }> = [
  { value: 'SLD', label: 'Single line diagram (SLD)' }, { value: 'GA', label: 'General arrangement (GA)' }, { value: 'SCHEMATIC', label: 'Schematic' },
  { value: 'WIRE_LIST', label: 'Wire marker table' }, { value: 'TERMINAL_DIAGRAM', label: 'Terminal diagram' }, { value: 'WORK_INSTRUCTION', label: 'Work instruction' },
  { value: 'BOM', label: 'Bill of materials' }, { value: 'ITP', label: 'Inspection and test plan' }, { value: 'TEST_PROCEDURE', label: 'Test procedure' },
  { value: 'DATASHEET', label: 'Datasheet' }, { value: 'MANUAL', label: 'Operating manual' }, { value: 'CERTIFICATE', label: 'Certificate' }, { value: 'OTHER', label: 'Other' },
];
export const docKindLabel = (t: string) => DOC_KINDS.find((k) => k.value === t)?.label ?? humanize(t);
const CUSTOMER_CODES: Array<{ value: string; label: string }> = [
  { value: '', label: 'Not reviewed yet' }, { value: 'CODE_1', label: 'Code 1: approved' }, { value: 'CODE_2', label: 'Code 2: approved with comments' },
  { value: 'CODE_3', label: 'Code 3: revise and resubmit' }, { value: 'CODE_4', label: 'Code 4: rejected' },
];
const PLATE_POSITIONS = ['PANEL', 'DOOR', 'COMPONENT', 'CT', 'BUSBAR'];
const PLATE_LABEL: Record<string, string> = { PANEL: 'On the panel', DOOR: 'On the door', COMPONENT: 'On a component', CT: 'On a current transformer', BUSBAR: 'On the busbars' };

type Tab = 'bom' | 'wires' | 'documents' | 'plates' | 'checklist';
interface Draft { revision: string; lines: BomLine[]; wires: WireLine[]; documents: PackageDoc[]; nameplates: Plate[] }

const draftOf = (p: OrderPackage): Draft => ({
  revision: p.bom?.revision ?? '0', lines: p.bom?.lines ?? [], wires: p.bom?.wires ?? [],
  documents: p.documents.map((d) => ({ ...d })), nameplates: p.nameplates.map((n) => ({ ...n })),
});

// ─────────────────────────────────────────────────────────── a small editable table

interface Col<T> {
  key: keyof T & string; header: string; kind?: 'text' | 'number' | 'select' | 'check'; options?: Array<{ value: string; label: string }>;
  className?: string; ltr?: boolean; mono?: boolean; placeholder?: string; rtl?: boolean;
  /** a cell that is shown, never typed (a status) */
  view?: (row: T) => React.ReactNode;
  /** this row's cell cannot be changed */
  fixed?: (row: T) => boolean;
}

function Grid<T extends object>({ rows, cols, edit, onChange, onRemove, canRemove, empty }: {
  rows: T[]; cols: Array<Col<T>>; edit: boolean; onChange: (index: number, patch: Partial<T>) => void; onRemove: (index: number) => void; canRemove?: (row: T) => boolean; empty: string;
}) {
  const { tx } = useTx();
  const numbered = useMemo(() => rows.map((row, index) => ({ row, index })), [rows]);
  const paged = usePaged(numbered, 25);
  if (!rows.length) return <Empty>{tx(empty)}</Empty>;
  return (
    <div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/40">
              <th className="px-2 py-1.5 text-[11px] font-semibold text-muted-foreground text-start w-10">#</th>
              {cols.map((c) => <th key={c.key} className={cn('px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap text-start', c.className)}>{tx(c.header)}</th>)}
              {edit && <th className="w-9" />}
            </tr>
          </thead>
          <tbody>
            {paged.pageRows.map(({ row, index }) => (
              <tr key={index} className="border-b last:border-0">
                <td className="px-2 py-1 text-xs text-muted-foreground tabular-nums">{index + 1}</td>
                {cols.map((c) => {
                  const value = (row as Record<string, unknown>)[c.key];
                  const locked = !edit || !!c.view || c.fixed?.(row);
                  if (c.view) return <td key={c.key} className={cn('px-2 py-1', c.className)}>{c.view(row)}</td>;
                  if (c.kind === 'check') {
                    return <td key={c.key} className={cn('px-2 py-1', c.className)}><input type="checkbox" className="h-4 w-4 rounded border-input bg-transparent text-brand-600 focus:ring-brand-600 focus:ring-offset-0 disabled:opacity-60" checked={!!value} disabled={locked} onChange={(e) => onChange(index, { [c.key]: e.target.checked } as Partial<T>)} aria-label={tx(c.header)} /></td>;
                  }
                  if (locked) {
                    const text = c.kind === 'select' ? tx(c.options?.find((o) => o.value === String(value ?? ''))?.label ?? '') : value == null || value === '' ? '' : String(value);
                    return <td key={c.key} className={cn('px-2 py-1.5', c.className)}>{text ? (c.mono ? <Mono>{text}</Mono> : <bdi>{text}</bdi>) : <span className="text-muted-foreground">—</span>}</td>;
                  }
                  if (c.kind === 'select') {
                    return <td key={c.key} className={cn('px-1 py-1', c.className)}><SelectMenu fullWidth size="sm" value={String(value ?? '')} onValueChange={(v) => onChange(index, { [c.key]: v } as Partial<T>)} options={(c.options ?? []).map((o) => ({ value: o.value, label: tx(o.label) }))} /></td>;
                  }
                  return (
                    <td key={c.key} className={cn('px-1 py-1', c.className)}>
                      <Input value={value == null ? '' : String(value)} type={c.kind === 'number' ? 'number' : 'text'} step={c.kind === 'number' ? 'any' : undefined} min={c.kind === 'number' ? 0 : undefined}
                        onChange={(e) => onChange(index, { [c.key]: c.kind === 'number' ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value } as Partial<T>)}
                        placeholder={c.placeholder} dir={c.rtl ? 'rtl' : c.ltr || c.mono || c.kind === 'number' ? 'ltr' : 'auto'} aria-label={tx(c.header)}
                        className={cn('h-8 px-2 text-[13px]', c.mono && 'font-mono')} />
                    </td>
                  );
                })}
                {edit && (
                  <td className="px-1 py-1 text-end">
                    {(canRemove?.(row) ?? true) && <button type="button" onClick={() => onRemove(index)} className="p-1.5 rounded text-muted-foreground hover:text-rose-600 hover:bg-rose-500/10" aria-label={tx('Remove the row')}><Trash2 className="w-4 h-4" /></button>}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager paged={paged} className="mt-1" />
    </div>
  );
}

/** Rows copied in Excel and pasted here: one row a line, cells split by tabs (or by semicolons or commas). */
function parseRows(text: string): string[][] {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim());
  const sep = lines.some((l) => l.includes('\t')) ? '\t' : lines.some((l) => l.includes(';')) ? ';' : ',';
  return lines.map((l) => l.split(sep).map((c) => c.trim()));
}
const num = (v: string | undefined) => { const n = Number(String(v ?? '').replace(',', '.')); return v != null && v !== '' && Number.isFinite(n) ? n : null; };

function PasteBox<T>({ columns, toRow, onReplace, onAdd, has }: { columns: string[]; toRow: (cells: string[]) => T | null; onReplace: (rows: T[]) => void; onAdd: (rows: T[]) => void; has: boolean }) {
  const { tx } = useTx();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const rows = useMemo(() => parseRows(text).map(toRow).filter((r): r is T => r != null), [text, toRow]);
  const skipped = text.trim() ? parseRows(text).length - rows.length : 0;
  if (!open) return <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}><ClipboardPaste className="w-4 h-4" />{tx('Paste from Excel')}</Button>;
  const done = (fn: (rows: T[]) => void) => { fn(rows); setText(''); setOpen(false); };
  return (
    <div className="w-full rounded-lg border bg-muted/30 p-3 space-y-2">
      <p className="text-xs text-muted-foreground">{tx('Copy the rows in Excel and paste them here. Columns in this order:')} <span className="font-medium text-foreground">{columns.map((c) => tx(c)).join(' · ')}</span></p>
      <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} dir="ltr" className="font-mono text-xs" autoFocus />
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">{tx('{{n}} row(s) read', { n: rows.length })}{skipped > 0 ? ` · ${tx('{{n}} skipped (a heading, or a row that is not complete)', { n: skipped })}` : ''}</span>
        <span className="flex-1" />
        <Button type="button" variant="ghost" size="sm" onClick={() => { setText(''); setOpen(false); }}>{tx('Cancel')}</Button>
        {has && <Button type="button" variant="outline" size="sm" disabled={!rows.length} onClick={() => done(onAdd)}>{tx('Add to the list')}</Button>}
        <Button type="button" size="sm" disabled={!rows.length} onClick={() => done(onReplace)}>{tx(has ? 'Replace the list' : 'Use these rows')}</Button>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────── the dialog

export function PackageDialog({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const { tx, pick } = useTx();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['order-package', orderId], queryFn: () => api.get<OrderPackage>(`/production/orders/${orderId}/package`), staleTime: 0 });
  const pkg = q.data;
  const [tab, setTab] = useState<Tab>('bom');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState({ bom: false, documents: false, nameplates: false });
  const [copyFrom, setCopyFrom] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const [saved, setSaved] = useState<string[] | null>(null);
  const [signing, setSigning] = useState(false);
  const [signErr, setSignErr] = useState<string | null>(null);
  const anyDirty = dirty.bom || dirty.documents || dirty.nameplates;

  // The editor starts from what is saved; a save or an approval answers with the package as it then stands.
  useEffect(() => { if (pkg && !anyDirty) setDraft(draftOf(pkg)); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [pkg]);
  const accept = (p: OrderPackage) => { qc.setQueryData(['order-package', orderId], p); setDraft(draftOf(p)); setDirty({ bom: false, documents: false, nameplates: false }); setCopied(null); };

  const copy = useOrderAction(
    () => api.get<{ from: string; bom: { revision: string; lines: BomLine[]; wires?: WireLine[] } | null; documents: PackageDoc[]; nameplates: Plate[] }>(`/production/orders/${orderId}/package/copy`, { params: { from: copyFrom } }),
    {
      onDone: (r) => {
        setDraft((d) => ({ revision: d?.revision || r.bom?.revision || '0', lines: r.bom?.lines ?? [], wires: r.bom?.wires ?? [], documents: r.documents, nameplates: r.nameplates }));
        setDirty({ bom: true, documents: true, nameplates: true });
        setCopied(r.from); setSaved(null);
      },
    },
  );
  const save = useOrderAction(
    () => {
      const d = draft!;
      const body: Record<string, unknown> = {};
      if (dirty.bom) body.bom = d.lines.length ? { revision: d.revision.trim(), lines: d.lines, wires: d.wires } : null;
      if (dirty.documents) body.documents = d.documents.map((x) => ({ docNo: x.docNo, title: x.title, titleAr: x.titleAr || undefined, type: x.type, revision: x.revision, customerCode: x.customerCode || null }));
      if (dirty.nameplates) body.nameplates = d.nameplates;
      return api.put<{ packageProblems: string[]; package: OrderPackage }>(`/production/orders/${orderId}/package`, body);
    },
    { success: tx('Engineering package saved'), onDone: (r) => { accept(r.package); setSaved(r.packageProblems); } },
  );
  const approve = useOrderAction(
    (pin: string) => api.post<{ approved: { bom: boolean; documents: number }; packageProblems: string[]; package: OrderPackage }>(`/production/orders/${orderId}/package/approve`, { pin }),
    { success: tx('Approved for construction'), onDone: (r) => { accept(r.package); setSaved(r.packageProblems); setSigning(false); } },
  );

  const edit = !!pkg?.canEdit;
  const bomApproved = !!pkg?.bom && ['AFC', 'APPROVED'].includes(pkg.bom.status);
  const pending = !!pkg && ((!!pkg.bom && ['DRAFT', 'IN_REVIEW'].includes(pkg.bom.status)) || pkg.documents.some((d) => ['DRAFT', 'IN_REVIEW', 'APPROVED'].includes(d.status ?? '')));
  const d = draft;
  const patchList = <K extends 'lines' | 'wires' | 'documents' | 'nameplates'>(list: K, part: 'bom' | 'documents' | 'nameplates') => ({
    onChange: (index: number, patch: Partial<Draft[K][number]>) => { setDraft((x) => (x ? { ...x, [list]: (x[list] as Array<Draft[K][number]>).map((r, i) => (i === index ? { ...r, ...patch } : r)) } : x)); setDirty((y) => ({ ...y, [part]: true })); },
    onRemove: (index: number) => { setDraft((x) => (x ? { ...x, [list]: (x[list] as Array<Draft[K][number]>).filter((_, i) => i !== index) } : x)); setDirty((y) => ({ ...y, [part]: true })); },
    set: (rows: Array<Draft[K][number]>) => { setDraft((x) => (x ? { ...x, [list]: rows } : x)); setDirty((y) => ({ ...y, [part]: true })); },
    add: (rows: Array<Draft[K][number]>) => { setDraft((x) => (x ? { ...x, [list]: [...(x[list] as Array<Draft[K][number]>), ...rows] } : x)); setDirty((y) => ({ ...y, [part]: true })); },
  });
  const lines = patchList('lines', 'bom');
  const wires = patchList('wires', 'bom');
  const docs = patchList('documents', 'documents');
  const plates = patchList('nameplates', 'nameplates');

  const close = () => { if (!save.isPending && !approve.isPending) onClose(); };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent className="sm:max-w-6xl max-h-[94vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2"><FileStack className="w-5 h-5 text-brand-600" />{tx('Engineering package')}{pkg && <Mono className="text-base">{pkg.order.orderNo}</Mono>}</DialogTitle>
          <DialogDescription>
            {pkg ? <><bdi>{pkg.order.tag}</bdi> · {pick(pkg.order.family)} · {tx('{{n}} unit(s)', { n: pkg.order.quantity })}. </> : null}
            {tx('What the panel is built from and built to: nothing is released to the floor before Engineering has approved it for construction.')}
          </DialogDescription>
        </DialogHeader>
        {q.isLoading ? <Loading /> : !pkg || !d ? <ApiRefusal error={q.error} /> : (
          <div className="space-y-4 min-w-0">
            {/* where the package stands */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              <div className="rounded-lg border px-3 py-2">
                <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{tx('Bill of materials')}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-sm">{pkg.bom ? <><span>{tx('rev')} <Mono>{pkg.bom.revision}</Mono> · {tx('{{n}} lines', { n: pkg.bom.lines.length })}</span><StatusPill status={pkg.bom.status} /></> : <StatusPill tone="bad" label={tx('Not entered')} />}</div>
              </div>
              <div className="rounded-lg border px-3 py-2">
                <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{tx('Documents')}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-sm">
                  <span>{tx('{{a}} of {{b}} approved', { a: pkg.documents.filter((x) => x.approvedRevision && x.approvedRevision === x.revision).length, b: pkg.documents.length })}</span>
                  {pkg.missingTypes.map((t) => <StatusPill key={t} tone="bad" label={`${tx('Missing')}: ${tx(docKindLabel(t))}`} />)}
                </div>
              </div>
              <div className="rounded-lg border px-3 py-2">
                <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{tx('Routing')}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-sm">{pkg.routing ? <><Mono>{pkg.routing.code}</Mono><StatusPill status={pkg.routing.status} /></> : '—'}</div>
              </div>
              <div className="rounded-lg border px-3 py-2">
                <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{tx('Inspection and test')}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">{pkg.itp ? <Mono>{pkg.itp.code}</Mono> : <StatusPill tone="bad" label={tx('No ITP')} />}{pkg.testPlan ? <Mono>{pkg.testPlan.code}</Mono> : <StatusPill tone="bad" label={tx('No test plan')} />}</div>
              </div>
            </div>

            {pkg.locked && (
              <div className="flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
                <Lock className="w-4 h-4 mt-0.5 shrink-0 text-muted-foreground" />
                <span>{tx(pkg.locked === 'released' ? 'The order is released to the floor. Its package is changed through an engineering change, not here.'
                  : pkg.locked === 'approved' ? 'The Production Supervisor has approved the production package and material is requested against it. A change now is an engineering change.'
                    : 'The order is cancelled. Reopen it to work on its package.')}</span>
                {pkg.canRaiseEcn && <Link href={`/engineering/ecn?orderId=${pkg.order.id}`} className="ms-auto shrink-0 font-medium text-brand-600 hover:underline">{tx('Raise an engineering change')}</Link>}
              </div>
            )}
            {pkg.ecn && (
              <div className="flex items-start gap-2 rounded-lg border border-fuchsia-500/30 bg-fuchsia-500/5 px-3 py-2 text-sm">
                <GitPullRequest className="w-4 h-4 mt-0.5 shrink-0 text-fuchsia-600" />
                <span>{tx('Changed under the approved engineering change {{ecn}}: {{title}}. A changed document or BOM is saved as a new revision and approved for construction here; the change is then implemented from its page.', { ecn: pkg.ecn.ecnNo, title: pkg.ecn.title })}</span>
                <Link href={`/engineering/ecn/${pkg.ecn.id}`} className="ms-auto shrink-0 font-medium text-brand-600 hover:underline">{pkg.ecn.ecnNo}</Link>
              </div>
            )}
            {!pkg.locked && !pkg.canEdit && <p className="text-xs text-muted-foreground">{tx('Your role reads the package. Engineering enters it and changes it.')}</p>}

            {edit && (
              <div className="flex flex-wrap items-end gap-2 rounded-lg border border-dashed px-3 py-2.5">
                <div className="min-w-[240px] flex-1">
                  <div className="text-xs font-medium">{tx('Start from an earlier order of this product family')}</div>
                  <div className="mt-1.5">
                    <SelectMenu fullWidth size="md" value={copyFrom} onValueChange={setCopyFrom} placeholder={pkg.sources.length ? tx('Pick an order to copy from') : tx('No earlier order of this family has a package')} disabled={!pkg.sources.length}
                      options={pkg.sources.map((s) => ({ value: s.id, text: `${s.orderNo} · ${s.tag ?? ''}`, label: <span className="block py-0.5"><bdi className="font-mono text-[13px]">{s.orderNo}</bdi> <span className="text-[11px] text-muted-foreground"><bdi>{s.tag}</bdi> · {tx('{{n}} BOM lines', { n: s.lines })}{s.approved ? '' : ` · ${tx('not approved yet')}`}</span></span> }))} />
                  </div>
                </div>
                <Button type="button" variant="outline" disabled={!copyFrom || copy.isPending} onClick={() => copy.mutate()}>{copy.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Copy className="w-4 h-4" />}{tx('Copy into the editor')}</Button>
                <p className="basis-full text-[11px] text-muted-foreground">{tx('BOM, wire table, documents and name plates are copied and renumbered for this order. Nothing is saved until you save.')}</p>
              </div>
            )}
            <ApiRefusal error={copy.error} />
            {copied && <Problems tone="warn" title={tx('Copied from {{order}}. Review it for this order, then save.', { order: copied })} />}

            <TabBar<Tab> value={tab} onChange={setTab} tabs={[
              { key: 'bom', label: `${tx('Bill of materials')} · ${d.lines.length}` }, { key: 'wires', label: `${tx('Wire marker table')} · ${d.wires.length}` },
              { key: 'documents', label: `${tx('Documents')} · ${d.documents.length}` }, { key: 'plates', label: `${tx('Name plates')} · ${d.nameplates.length}` },
              { key: 'checklist', label: tx('Production package check') },
            ]} />

            {tab === 'bom' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-end gap-2">
                  <label className="space-y-1">
                    <span className="block text-xs font-medium">{tx('BOM revision')}</span>
                    <Input value={d.revision} disabled={!edit} onChange={(e) => { setDraft({ ...d, revision: e.target.value }); setDirty((y) => ({ ...y, bom: true })); }} maxLength={10} dir="ltr" className="h-8 w-24 font-mono" />
                  </label>
                  {edit && bomApproved && <span className="pb-1.5 text-xs text-amber-700 dark:text-amber-300">{tx('Revision {{rev}} is approved. A changed BOM is saved as a new revision.', { rev: pkg.bom!.revision })}</span>}
                  <span className="flex-1" />
                  {edit && <Button type="button" variant="outline" size="sm" onClick={() => lines.add([{ itemNo: '', quantity: 1 }])}><Plus className="w-4 h-4" />{tx('Add a line')}</Button>}
                  {edit && <PasteBox<BomLine> has={!!d.lines.length} columns={['Item number', 'Quantity', 'Position', 'Routing step', 'Notes']} onReplace={lines.set} onAdd={lines.add}
                    toRow={(c) => (c[0] && num(c[1]) != null && num(c[1])! > 0 ? { itemNo: c[0], quantity: num(c[1])!, position: c[2] || null, operationCode: num(c[3]), notes: c[4] || null } : null)} />}
                </div>
                <Grid<BomLine> rows={d.lines} edit={edit} onChange={lines.onChange} onRemove={lines.onRemove} empty="No bill of materials yet" cols={[
                  { key: 'itemNo', header: 'Item number', mono: true, className: 'min-w-[150px]' },
                  { key: 'description', header: 'Description', view: (r) => <span className="text-xs text-muted-foreground">{pick(r, 'description') || '—'}</span>, className: 'min-w-[180px]' },
                  { key: 'quantity', header: 'Quantity', kind: 'number', className: 'w-24' },
                  { key: 'position', header: 'Position', ltr: true, className: 'w-28' },
                  { key: 'operationCode', header: 'Routing step', kind: 'number', className: 'w-28' },
                  { key: 'mustScan', header: 'Scan at installation', kind: 'check', className: 'w-28' },
                  { key: 'notes', header: 'Notes', className: 'min-w-[140px]' },
                ]} />
                {edit && <p className="text-[11px] text-muted-foreground">{tx('Every item number must be in the item master. The routing step is the step at which the part is installed; a part marked for scanning is verified by serial or lot at that step.')}</p>}
              </div>
            )}

            {tab === 'wires' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-end gap-2">
                  <InfoTip className="self-center">{tx('Every wire with its two terminals and the text of its marker. It is saved with the bill of materials.')}</InfoTip>
                  <span className="flex-1" />
                  {edit && <Button type="button" variant="outline" size="sm" onClick={() => wires.add([{ wireNo: '', fromTerminal: '', toTerminal: '' }])}><Plus className="w-4 h-4" />{tx('Add a wire')}</Button>}
                  {edit && <PasteBox<WireLine> has={!!d.wires.length} columns={['Wire number', 'From terminal', 'To terminal', 'Cross-section (mm²)', 'Colour', 'Marker text', 'Length (mm)']} onReplace={wires.set} onAdd={wires.add}
                    toRow={(c) => (c[0] && c[1] && c[2] && !/^(from|wire)/i.test(c[1]) ? { wireNo: c[0], fromTerminal: c[1], toTerminal: c[2], crossSectionMm2: num(c[3]), color: c[4] || null, markerText: c[5] || null, lengthMm: num(c[6]) } : null)} />}
                </div>
                {!d.lines.length && !!d.wires.length && <Problems tone="warn" title="The wire table is saved with the bill of materials: enter the BOM lines too" />}
                <Grid<WireLine> rows={d.wires} edit={edit} onChange={wires.onChange} onRemove={wires.onRemove} empty="No wire marker table yet" cols={[
                  { key: 'wireNo', header: 'Wire number', mono: true, className: 'w-28' },
                  { key: 'fromTerminal', header: 'From terminal', mono: true, className: 'min-w-[120px]' },
                  { key: 'toTerminal', header: 'To terminal', mono: true, className: 'min-w-[120px]' },
                  { key: 'crossSectionMm2', header: 'Cross-section (mm²)', kind: 'number', className: 'w-28' },
                  { key: 'color', header: 'Colour', ltr: true, className: 'w-24' },
                  { key: 'markerText', header: 'Marker text', mono: true, className: 'min-w-[120px]' },
                  { key: 'lengthMm', header: 'Length (mm)', kind: 'number', className: 'w-28' },
                ]} />
              </div>
            )}

            {tab === 'documents' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-end gap-2">
                  <InfoTip className="self-center">{tx('The release gate asks for a single line diagram, a general arrangement, a schematic and a wire marker table, each approved for construction and not returned by the customer (code 3 or 4).')}</InfoTip>
                  <span className="flex-1" />
                  {edit && <Button type="button" variant="outline" size="sm" onClick={() => docs.add([{ docNo: `${pkg.order.jobNo ?? pkg.order.orderNo}-${pkg.order.itemNo ?? '001'}-`, title: '', type: pkg.missingTypes.find((t) => !d.documents.some((x) => x.type === t)) ?? 'OTHER', revision: 'A', customerCode: '' }])}><Plus className="w-4 h-4" />{tx('Add a document')}</Button>}
                </div>
                <Grid<PackageDoc> rows={d.documents} edit={edit} onChange={docs.onChange} onRemove={docs.onRemove} canRemove={(r) => !r.approvedRevision} empty="No document registered yet" cols={[
                  { key: 'docNo', header: 'Document number', mono: true, className: 'min-w-[170px]', fixed: (r) => !!r.status },
                  { key: 'title', header: 'Title', className: 'min-w-[200px]' },
                  { key: 'type', header: 'Kind of document', kind: 'select', options: DOC_KINDS, className: 'min-w-[190px]' },
                  { key: 'revision', header: 'Revision', mono: true, className: 'w-24' },
                  { key: 'customerCode', header: 'Customer review', kind: 'select', options: CUSTOMER_CODES, className: 'min-w-[190px]' },
                  { key: 'file', header: 'Drawing file', className: 'min-w-[170px]', view: (r) => <DocFile revisionId={r.revisionId} file={r.file} locked={r.status === 'AFC' && !!r.file} onDone={() => q.refetch()} /> },
                  { key: 'status', header: 'Status', className: 'w-44', view: (r) => (r.status
                    ? <span className="flex flex-wrap items-center gap-1.5"><StatusPill status={r.status} label={r.status === 'IN_REVIEW' ? tx('Waiting for approval') : undefined} />{r.approvedRevision && r.approvedRevision !== r.revision && <span className="text-[11px] text-muted-foreground">{tx('rev {{rev}} approved', { rev: r.approvedRevision })}</span>}</span>
                    : <span className="text-[11px] text-muted-foreground">{tx('New')}</span>) },
                ]} />
                {edit && <p className="text-[11px] text-muted-foreground">{tx('A changed drawing gets a new revision: type it over the old one and save. The approved revision stays valid until the new one is approved for construction.')}</p>}
              </div>
            )}

            {tab === 'plates' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-end gap-2">
                  <InfoTip className="self-center">{tx('The plates to engrave and fit for each unit of the order, with their text in both languages.')}</InfoTip>
                  <span className="flex-1" />
                  {edit && <Button type="button" variant="outline" size="sm" onClick={() => plates.add([{ position: 'PANEL', designation: '', textEn: '', textAr: '', quantity: 1 }])}><Plus className="w-4 h-4" />{tx('Add a plate')}</Button>}
                  {edit && <PasteBox<Plate> has={!!d.nameplates.length} columns={['Designation', 'English text', 'Arabic text', 'Quantity']} onReplace={plates.set} onAdd={plates.add}
                    toRow={(c) => (c[0] && c[1] && !/^(english|text)/i.test(c[1]) ? { position: 'PANEL', designation: c[0], textEn: c[1], textAr: c[2] || null, quantity: Math.max(1, Math.round(num(c[3]) ?? 1)) } : null)} />}
                </div>
                <Grid<Plate> rows={d.nameplates} edit={edit} onChange={plates.onChange} onRemove={plates.onRemove} empty="No name plate schedule yet" cols={[
                  { key: 'position', header: 'Where it goes', kind: 'select', options: PLATE_POSITIONS.map((p) => ({ value: p, label: PLATE_LABEL[p] })), className: 'min-w-[180px]' },
                  { key: 'designation', header: 'Designation', className: 'min-w-[160px]' },
                  { key: 'textEn', header: 'English text', ltr: true, className: 'min-w-[220px]' },
                  { key: 'textAr', header: 'Arabic text', rtl: true, className: 'min-w-[200px]' },
                  { key: 'quantity', header: 'Quantity', kind: 'number', className: 'w-24' },
                ]} />
              </div>
            )}

            {tab === 'checklist' && (
              <div className="space-y-2">
                <div className="flex justify-end"><InfoTip align="end">{tx('What the Production Supervisor reviews before material is requested. It is checked again every time the package is saved or approved.')}</InfoTip></div>
                {!pkg.checklist.length ? <Empty>{tx('The check runs when the package is first saved')}</Empty> : (
                  <ul className="divide-y rounded-lg border">
                    {pkg.checklist.map((c, i) => {
                      const waiting = c.comment === WAITING_APPROVAL;
                      const ok = c.status === 'PRESENT';
                      return (
                        <li key={i} className="flex items-center justify-between gap-3 px-3 py-2">
                          <span className="flex items-center gap-2 text-sm min-w-0">
                            {ok ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <XCircle className={cn('w-4 h-4 shrink-0', c.isMandatory ? 'text-rose-600' : 'text-amber-500')} />}
                            <span className="truncate">{tx(c.title)}</span>
                            {c.revision && <span className="text-xs text-muted-foreground whitespace-nowrap">{tx('rev')} <bdi>{c.revision}</bdi></span>}
                            {!c.isMandatory && <span className="text-[11px] text-muted-foreground">({tx('advisory')})</span>}
                          </span>
                          <StatusPill status={c.status} tone={waiting ? 'warn' : undefined} label={waiting ? tx('Waiting for approval') : c.status === 'OBSOLETE' ? tx('Not current') : undefined} />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {saved && (saved.length
              ? <Problems tone="warn" title="Saved. The production package still lacks:" problems={saved} />
              : <Problems tone="good" title="Saved. The production package is complete for the supervisor's review." />)}
            {!!save.error && (
              <div className="space-y-1.5">
                <ApiRefusal error={save.error} />
                {/item master/i.test(apiProblem(save.error).message) && <p className="text-xs text-muted-foreground">{tx('Add the missing items first, by hand or from Excel:')} <Link href="/admin/business/items" className="font-medium text-brand-700 dark:text-brand-300 underline underline-offset-2">{tx('Administration, Customers and items')}</Link></p>}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
              {pkg.bom?.releasedAt && <span className="me-auto text-xs text-muted-foreground">{tx('BOM approved for construction on {{date}}', { date: fmtDay(pkg.bom.releasedAt) })}</span>}
              <Button type="button" variant="outline" onClick={close}>{tx('Close')}</Button>
              {edit && <Button type="button" disabled={!anyDirty || save.isPending} onClick={() => { setSaved(null); save.mutate(); }}>{save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}{tx('Save the package')}</Button>}
              {pkg.canApprove && (
                <Button type="button" variant={pending && !anyDirty ? 'default' : 'outline'} disabled={!pending || anyDirty || approve.isPending} title={anyDirty ? tx('Save the changes first') : !pending ? tx('Nothing waits for approval') : undefined}
                  onClick={() => { setSignErr(null); setSigning(true); }}>
                  <BadgeCheck className="w-4 h-4" />{tx('Approve for construction')}
                </Button>
              )}
            </div>
          </div>
        )}
        {pkg && (
          <SignDialog open={signing} onOpenChange={(o) => { if (!o) setSigning(false); }} title={`${tx('Approve for construction')} ${pkg.order.orderNo}`}
            meaning={tx('I checked the bill of materials, the wire marker table and the drawings of this order. They are complete and correct, and the panel may be built from them.')}
            busy={approve.isPending} error={signErr}
            onSign={(pin) => approve.mutate(pin, { onError: (e) => { const p = apiProblem(e); setSignErr(tx(p.message) + (p.problems.length ? `: ${p.problems.join(' · ')}` : '')); } })} />
        )}
      </DialogContent>
    </Dialog>
  );
}
