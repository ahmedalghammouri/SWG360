'use client';

/**
 * A guided list of one kind of record: search it, add to it, edit it, switch a
 * row off, delete it, open a row to manage what belongs to it (the steps of a
 * routing, the members of a team), and move it through Excel.
 *
 * It is driven by the data model, so labels, drop-downs and reference pickers
 * come from the same source as the database; a screen only says which table,
 * which columns and which fields, in the words of the person who uses it.
 * Every call goes through the data API, which checks the permission, keeps the
 * plant boundary and writes the audit trail.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Loader2, Lock, Pencil, Plus, Search, Trash2 } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { useMeta, type Meta, type MetaModel } from '@/lib/meta';
import { fieldLabel, type RegField } from '@/lib/registry';
import { apiProblem, fmtNum, humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SelectMenu } from '@/components/ui/select-menu';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TablePagination } from '@/components/ui/table-pagination';
import { Empty, Loading, PAGE_SIZES, Problems } from '@/components/swg/ui';
import { CellValue } from '@/components/swg/cell-value';
import { ExcelMenu } from '@/components/swg/excel-menu';
import { RecordFields, editableFields, formFields, initialValues, isRequired, toPayload } from '@/components/swg/record-form';
import { ConfirmDialog, Toggle } from '@/components/swg/form-bits';
import { InfoTip } from '@/components/swg/info-tip';

export type Row = Record<string, unknown> & { id: string };
interface ListAnswer { rows: Row[]; total: number; page: number; pageSize: number }
interface Option { id: string; label: string; labelAr?: string | null; hint: string | null }

interface Wording {
  /** Field name → another table: a text field that holds that table's record id gets a search box. */
  pickers?: Record<string, string>;
  /** Field name → the label this screen uses for it. */
  labels?: Record<string, string>;
  /** Field name → one line of help under the control. */
  hints?: Record<string, string>;
  /** Field name → how its cell is drawn. */
  render?: Record<string, (row: Row) => React.ReactNode>;
  /** Field name → the values a free-text field may take on this screen, as a drop-down. */
  choices?: Record<string, Array<{ value: string; label: string }>>;
  /** Columns that are not a field of the table: something worked out from the row. */
  extra?: Array<{ key: string; label: string; cell: (row: Row) => React.ReactNode }>;
}

export interface ManageChild extends Wording {
  title: string;
  resource: string;
  /** The field of the child that points at the opened record. */
  parentField: string;
  noun?: string;
  hint?: string;
  columns?: string[];
  fields?: string[];
  sort?: string;
  /** Number a new row after the last one, e.g. the next step number. */
  autoNumber?: { field: string; step: number };
  /** What belongs to a row of this list in turn (the checkpoints of a routing step). */
  children?: ManageChild[];
}

export interface ManageProps extends Wording {
  /** Table slug of the data API, e.g. "areas". */
  resource: string;
  title: string;
  hint?: string;
  icon?: React.ElementType;
  /** What one row is called: dialogs read "New bay", "Delete bay". */
  noun?: string;
  columns?: string[];
  fields?: string[];
  /** Always-on filter; the same values are written on a new row. */
  fixed?: Record<string, string>;
  /** Values a new row starts with. */
  defaults?: Record<string, string>;
  sort?: string;
  /** Enum or yes/no fields offered as filters above the table. */
  filters?: string[];
  children?: ManageChild[];
  autoNumber?: { field: string; step: number };
  /** Inside an opened record: no card around it, every row on one page. */
  embedded?: boolean;
  excel?: boolean;
}

/** The label of a record known only by its id (a text field that points at another table). */
export function RefLabel({ slug, id }: { slug: string; id?: string | null }) {
  const q = useQuery({
    queryKey: ['options', slug, 'id', id], enabled: !!id,
    queryFn: () => api.get<Option[]>(`/data/${slug}/options`, { params: { ids: id } }),
  });
  const { lang } = useTx();
  if (!id) return <span className="text-muted-foreground">—</span>;
  const o = q.data?.[0];
  return <bdi>{o ? (lang === 'ar' && o.labelAr) || o.label : '…'}</bdi>;
}

/** One value of a row, drawn the way the screen asked for it: its own drawing, the label of a picked record, the wording of a choice, else by its type. */
function Cell({ meta, f, row, wording, twin }: { meta: Meta; f: RegField; row: Row; wording: Wording; twin?: boolean }) {
  const { tx, lang } = useTx();
  const n = f.name;
  if (wording.render?.[n]) return <>{wording.render[n](row)}</>;
  if (wording.pickers?.[n]) return <RefLabel slug={meta.models.find((m) => m.name === wording.pickers![n])?.slug ?? ''} id={row[n] as string | null} />;
  if (wording.choices?.[n]) {
    const v = row[n];
    if (v == null || v === '') return <span className="text-muted-foreground">—</span>;
    return <span>{tx(wording.choices[n].find((o) => o.value === v)?.label ?? String(v))}</span>;
  }
  // A text with an Arabic twin (name and nameAr) reads in the reader's language, unless the twin has its own column.
  const ar = twin && lang === 'ar' ? row[`${n}Ar`] : null;
  if (typeof ar === 'string' && ar.trim()) return <span className="line-clamp-2 max-w-[28ch]">{ar}</span>;
  return <CellValue meta={meta} f={f} row={row} />;
}

/** Columns that tell rows apart when a screen does not choose them. */
function defaultColumns(m: MetaModel): string[] {
  const f = m.fields.filter((x) => !x.list && x.kind !== 'json' && !['id', 'factoryId', 'deletedAt', 'updatedAt', 'createdAt'].includes(x.name) && !x.name.endsWith('Hash'));
  const out: string[] = [];
  const push = (n?: string | null) => { if (n && f.some((x) => x.name === n) && !out.includes(n)) out.push(n); };
  push(m.display); push(m.secondary);
  f.filter((x) => x.kind === 'enum').slice(0, 2).forEach((x) => push(x.name));
  f.filter((x) => x.kind === 'ref').slice(0, 2).forEach((x) => push(x.name));
  f.filter((x) => x.kind === 'scalar' && !/description|notes|Ar$/i.test(x.name)).slice(0, 3).forEach((x) => push(x.name));
  push('isActive');
  return out.slice(0, 7);
}

/** What the API said, in the words of someone filling in a form. */
function useFriendly(model: MetaModel, labels?: Record<string, string>) {
  const { tx } = useTx();
  const name = (f: string) => tx(labels?.[f] ?? fieldLabel(f));
  return (e: unknown): { title: string; problems: string[] } => {
    const p = apiProblem(e);
    const dup = /^Duplicate value for (.+)$/.exec(p.message);
    if (dup) {
      const fields = dup[1].split(',').map((s) => s.trim()).filter((s) => s && s !== 'factoryId' && !s.endsWith('Id'));
      return { title: tx('{{fields}} is already used. Choose another value.', { fields: (fields.length ? fields : [model.display]).map(name).join(', ') }), problems: [] };
    }
    if (/referenced by other records/.test(p.message)) {
      const canSwitchOff = model.fields.some((f) => f.name === 'isActive');
      return { title: tx(canSwitchOff ? 'Other records use this one, so it cannot be deleted. Remove them first, or switch it off instead.' : 'Other records use this one, so it cannot be deleted. Remove them first.'), problems: [] };
    }
    if (/ is required(;|$)/.test(p.message)) {
      const missing = p.message.split(';').map((s) => /^\s*(\w+) is required/.exec(s)?.[1]).filter((s): s is string => !!s);
      if (missing.length) return { title: tx('Fill in: {{fields}}', { fields: missing.map(name).join(', ') }), problems: [] };
    }
    if (p.status === 403) return { title: tx('You do not have the permission to change this'), problems: [p.message] };
    return { title: tx(p.message), problems: p.problems };
  };
}

export function Manage(props: ManageProps) {
  const { tx } = useTx();
  const { data: meta, isLoading } = useMeta();
  const model = meta?.models.find((m) => m.slug === props.resource);
  if (isLoading) return <Shell {...props}><Loading /></Shell>;
  if (!meta || !model) return <Shell {...props}><Empty>{tx('Unknown table')}</Empty></Shell>;
  return <ManageList {...props} meta={meta} model={model} />;
}

/**
 * Set by a page whose own header already names the list (Administration):
 * the card then keeps its hint and buttons and leaves the title to the page.
 */
export const ManageTitledByPage = React.createContext(false);

function Shell({ title, hint, icon: Icon, embedded, actions, children }: Pick<ManageProps, 'title' | 'hint' | 'icon' | 'embedded'> & { actions?: React.ReactNode; children: React.ReactNode }) {
  const { tx } = useTx();
  const titledByPage = React.useContext(ManageTitledByPage);
  if (embedded) return <div>{actions && <div className="flex flex-wrap items-center justify-end gap-2 mb-2">{actions}</div>}{children}</div>;
  return (
    <section className="rounded-xl border bg-card shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b">
        <div className="flex items-start gap-2.5 min-w-0">
          {Icon && !titledByPage && <Icon className="w-4 h-4 mt-0.5 text-brand-600 dark:text-brand-300 shrink-0" />}
          <div className="min-w-0">
            {!titledByPage && <h2 className="text-sm font-semibold">{tx(title)}</h2>}
            {hint && <p className={cn('text-xs text-muted-foreground max-w-3xl', !titledByPage && 'mt-0.5')}>{tx(hint)}</p>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
      </header>
      <div>{children}</div>
    </section>
  );
}

function ManageList(props: ManageProps & { meta: Meta; model: MetaModel }) {
  const { meta, model, embedded, fixed, children: kids } = props;
  const { tx, pick } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const canRead = has(`${model.permission}:read`);
  const canWrite = !model.readOnly && has(`${model.permission}:write`);
  const noun = tx(props.noun ?? 'record');
  const friendly = useFriendly(model, props.labels);

  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(embedded ? 200 : 10);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [form, setForm] = useState<{ row: Row | null } | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  // A link may open the list already searched, e.g. /admin/business/projects?q=P-1042 from the schedule.
  useEffect(() => {
    if (embedded) return;
    const start = new URLSearchParams(window.location.search).get('q');
    if (start) { setQ(start); setTerm(start.trim()); }
  }, [embedded]);
  useEffect(() => { const t = setTimeout(() => { setTerm(q.trim()); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);

  const byName = useMemo(() => new Map(model.fields.map((f) => [f.name, f])), [model]);
  const columns = useMemo(
    () => (props.columns ?? defaultColumns(model)).filter((n) => !(fixed && n in fixed)).map((n) => byName.get(n)).filter((f): f is RegField => !!f),
    [props.columns, model, fixed, byName],
  );
  const filterFields = (props.filters ?? []).map((n) => byName.get(n)).filter((f): f is RegField => !!f);
  const sort = props.sort ?? (byName.has('sortOrder') ? 'sortOrder:asc' : byName.has('code') ? 'code:asc' : undefined);

  const query: Record<string, string> = {
    ...(fixed ?? {}),
    ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== '')),
    ...(term ? { q: term } : {}),
    ...(sort ? { sort } : {}),
  };
  const list = useQuery({
    queryKey: ['data', model.slug, 'manage', page, pageSize, query],
    enabled: canRead,
    queryFn: () => api.get<ListAnswer>(`/data/${model.slug}`, { params: { page, pageSize, ...query } }),
    placeholderData: (p) => p,
  });
  const rows = list.data?.rows ?? [];
  const total = list.data?.total ?? 0;
  const label = (r: Row) => pick(r, model.display) || r.id;
  const hasActive = byName.has('isActive');
  const twins = useMemo(() => new Set(columns.map((c) => c.name)), [columns]);

  const toggleActive = useAction(
    (r: Row) => api.patch(`/data/${model.slug}/${r.id}`, { isActive: !r.isActive }),
    { success: (r) => tx((r as Row).isActive ? 'Switched on' : 'Switched off') },
  );
  const remove = useAction(
    (r: Row) => api.delete(`/data/${model.slug}/${r.id}`),
    { quiet: true, success: tx('Deleted'), onDone: () => setDeleting(null) },
  );
  const deleteError = remove.error ? friendly(remove.error).title : null;

  const nextNumber = () => {
    if (!props.autoNumber) return undefined;
    const { field, step } = props.autoNumber;
    const max = rows.reduce((m, r) => Math.max(m, Number(r[field]) || 0), 0);
    return String(Math.floor(max / step) * step + step);
  };

  if (!canRead) {
    return (
      <Shell {...props}>
        <div className="px-4 py-6 flex items-center gap-2 text-sm text-muted-foreground">
          <Lock className="w-4 h-4" />{tx('Your role cannot see this list')} <code className="text-xs font-mono">{model.permission}:read</code>
        </div>
      </Shell>
    );
  }

  const actions = (
    <>
      {!embedded && props.excel !== false && <ExcelMenu meta={meta} model={model} canWrite={canWrite} query={query} />}
      {canWrite && (
        <Button size={embedded ? 'sm' : 'default'} onClick={() => setForm({ row: null })}>
          <Plus className="w-4 h-4" />{tx('Add')} {noun}
        </Button>
      )}
    </>
  );
  const showTools = total > 8 || !!term || filterFields.length > 0 || Object.values(filters).some(Boolean);
  const openedRow = opened ? rows.find((r) => r.id === opened) ?? null : null;

  return (
    <Shell {...props} actions={actions}>
      {showTools && (
        <div className={cn('flex flex-wrap items-center gap-2', embedded ? 'mb-2' : 'px-4 py-2.5 border-b')}>
          <div className="relative w-full sm:w-64">
            <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('Search')} className="ps-9 h-8 text-sm" />
          </div>
          {filterFields.map((f) => {
            const all = `${tx(props.labels?.[f.name] ?? fieldLabel(f.name))}: ${tx('All')}`;
            return (
              <SelectMenu
                key={f.name} value={filters[f.name] ?? ''}
                onValueChange={(v) => { setFilters((x) => ({ ...x, [f.name]: v })); setPage(1); }}
                options={[{ value: '', label: all, text: all },
                  ...(f.type === 'Boolean' ? [{ value: 'true', label: tx('Yes') }, { value: 'false', label: tx('No') }] : (meta.enums[f.type] ?? []).map((e) => ({ value: e, label: tx(humanize(e)) })))]}
              />
            );
          })}
          <span className="ms-auto text-xs text-muted-foreground">{fmtNum(total)} {tx('records')}</span>
        </div>
      )}

      {list.isLoading ? <Loading /> : list.error ? <div className="p-4"><Problems title={apiProblem(list.error).message} /></div> : !rows.length ? (
        <div className="py-8 px-4 flex flex-col items-center gap-3 text-center">
          <p className="text-sm text-muted-foreground">{term || Object.values(filters).some(Boolean) ? tx('Nothing matches the search') : tx('Nothing here yet')}</p>
          {canWrite && !term && <Button variant="outline" size="sm" onClick={() => setForm({ row: null })}><Plus className="w-4 h-4" />{tx('Add')} {noun}</Button>}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b">
                {columns.map((c) => (
                  <th key={c.name} className="px-4 py-2 text-start text-[11px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap">{tx(props.labels?.[c.name] ?? fieldLabel(c.name))}</th>
                ))}
                {props.extra?.map((x) => (
                  <th key={x.key} className="px-4 py-2 text-start text-[11px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap">{tx(x.label)}</th>
                ))}
                <th className="px-4 py-2 w-px" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={cn('border-b last:border-0 group', (kids?.length || canWrite) && 'cursor-pointer hover:bg-muted/50', hasActive && r.isActive === false && 'opacity-60')}
                  onClick={() => { if (kids?.length) setOpened(r.id); else if (canWrite) setForm({ row: r }); }}>
                  {columns.map((c) => (
                    <td key={c.name} className={cn('px-4 py-2 align-middle', (c.name === model.display || c.name === 'name' || c.name === 'title') && 'min-w-[16ch]')}>
                      {c.name === 'isActive' && canWrite && !props.render?.isActive ? (
                        <span onClick={(e) => e.stopPropagation()}><Toggle checked={r.isActive !== false} disabled={toggleActive.isPending} onChange={() => toggleActive.mutate(r)} label={tx('Active')} /></span>
                      ) : <Cell meta={meta} f={c} row={r} wording={props} twin={!twins.has(`${c.name}Ar`)} />}
                    </td>
                  ))}
                  {props.extra?.map((x) => <td key={x.key} className="px-4 py-2 align-middle" onClick={(e) => e.stopPropagation()}>{x.cell(r)}</td>)}
                  <td className="px-2 py-1 align-middle">
                    <div className="flex items-center justify-end gap-0.5">
                      {canWrite && (
                        <>
                          <button type="button" title={tx('Edit')} aria-label={tx('Edit')} onClick={(e) => { e.stopPropagation(); setForm({ row: r }); }} className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted"><Pencil className="w-4 h-4" /></button>
                          <button type="button" title={tx('Delete')} aria-label={tx('Delete')} onClick={(e) => { e.stopPropagation(); remove.reset(); setDeleting(r); }} className="p-1.5 rounded-md text-muted-foreground hover:text-rose-600 hover:bg-rose-500/10"><Trash2 className="w-4 h-4" /></button>
                        </>
                      )}
                      {!!kids?.length && <ChevronRight className="w-4 h-4 text-muted-foreground rtl:rotate-180" />}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {total > (embedded ? pageSize : PAGE_SIZES[0]) && (
        <TablePagination page={page} total={total} limit={pageSize} onPageChange={setPage} isLoading={list.isFetching}
          limitOptions={embedded ? [50, 100, 200] : PAGE_SIZES} onLimitChange={(n) => { setPageSize(n); setPage(1); }} className="flex-wrap gap-2 px-2" />
      )}

      {form && (
        <RecordDialog
          meta={meta} model={model} row={form.row} noun={noun} fields={props.fields} fixed={fixed}
          defaults={{ ...(props.defaults ?? {}), ...(props.autoNumber && !form.row ? { [props.autoNumber.field]: nextNumber() ?? '' } : {}) }}
          pickers={props.pickers} labels={props.labels} hints={props.hints} choices={props.choices} friendly={friendly} onClose={() => setForm(null)}
        />
      )}

      <ConfirmDialog
        open={!!deleting} onOpenChange={(o) => { if (!o) setDeleting(null); }}
        title={`${tx('Delete')} ${noun}`}
        body={deleting ? tx('“{{name}}” will be deleted. This cannot be undone.', { name: label(deleting) }) : undefined}
        confirmLabel={tx('Delete')} busy={remove.isPending} error={deleteError}
        onConfirm={() => { if (deleting) remove.mutate(deleting); }}
      >
        {deleteError && deleting && hasActive && deleting.isActive !== false && (
          <Button variant="outline" size="sm" className="self-start" onClick={() => { toggleActive.mutate(deleting); setDeleting(null); }}>{tx('Switch it off instead')}</Button>
        )}
      </ConfirmDialog>

      {openedRow && kids?.length && (
        <RecordSheet meta={meta} model={model} row={openedRow} columns={columns} kids={kids} noun={noun} canWrite={canWrite} wording={props}
          onEdit={() => setForm({ row: openedRow })} onClose={() => setOpened(null)} />
      )}
    </Shell>
  );
}

// ─────────────────────────────────────────────────────────── add and edit

function RecordDialog({ meta, model, row, noun, fields: only, fixed, defaults, pickers, labels, hints, choices, friendly, onClose }: {
  meta: Meta; model: MetaModel; row: Row | null; noun: string; fields?: string[]; fixed?: Record<string, string>; defaults?: Record<string, string>;
  friendly: (e: unknown) => { title: string; problems: string[] }; onClose: () => void;
} & Wording) {
  const { tx, pick } = useTx();
  // A fixed value (the parent record, the kind of a list) is written, not asked.
  const names = useMemo(() => (only ?? editableFields(model).map((f) => f.name)).filter((n) => !(fixed && n in fixed)), [only, model, fixed]);
  const fields = useMemo(() => formFields(model, names), [model, names]);
  const [values, setValues] = useState<Record<string, string>>(() => {
    const v = initialValues(fields, row);
    if (!row) for (const [k, d] of Object.entries(defaults ?? {})) if (k in v && d !== '') v[k] = d;
    return v;
  });
  const missing = fields.filter((f) => isRequired(f) && !values[f.name]);
  const save = useAction(
    () => {
      const body = toPayload(fields, values);
      if (row) return api.patch<Row>(`/data/${model.slug}/${row.id}`, body);
      for (const k of Object.keys(body)) if (body[k] == null) delete body[k];
      return api.post<Row>(`/data/${model.slug}`, { ...body, ...(fixed ?? {}) });
    },
    { quiet: true, success: tx(row ? 'Saved' : 'Added'), onDone: onClose },
  );
  const err = save.error ? friendly(save.error) : null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{row ? `${tx('Edit')} ${noun}` : `${tx('Add')} ${noun}`}</DialogTitle>
          {row && <DialogDescription><bdi>{pick(row, model.display)}</bdi></DialogDescription>}
        </DialogHeader>
        <form onSubmit={(e) => { e.preventDefault(); if (!missing.length) save.mutate(); }} className="space-y-4">
          <RecordFields meta={meta} model={model} only={names} pickers={pickers} labels={labels} hints={hints} choices={choices} docs={false} values={values} onChange={(n, v) => setValues((x) => ({ ...x, [n]: v }))} />
          {err && <Problems title={err.title} problems={err.problems} />}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>{tx('Cancel')}</Button>
            <Button type="submit" disabled={!!missing.length || save.isPending} title={missing.length ? `${tx('Required')}: ${missing.map((f) => tx(labels?.[f.name] ?? fieldLabel(f.name))).join(', ')}` : undefined}>
              {save.isPending && <Loader2 className="w-4 h-4 animate-spin" />}{tx(row ? 'Save' : 'Add')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────────────────────────────────────── opened record

function RecordSheet({ meta, model, row, columns, kids, noun, canWrite, wording, onEdit, onClose }: {
  meta: Meta; model: MetaModel; row: Row; columns: RegField[]; kids: ManageChild[]; noun: string; canWrite: boolean; wording: Wording; onEdit: () => void; onClose: () => void;
}) {
  const { tx, pick } = useTx();
  const [tab, setTab] = useState(kids[0].resource + kids[0].parentField);
  const shown = new Set(columns.map((c) => c.name));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-5xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-start justify-between gap-3 pe-8">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{noun}</div>
              <DialogTitle className="mt-0.5"><bdi>{pick(row, model.display) || row.id}</bdi></DialogTitle>
              {model.secondary && !!row[model.secondary] && <DialogDescription className="mt-0.5">{pick(row, model.secondary)}</DialogDescription>}
            </div>
            {canWrite && <Button variant="outline" size="sm" onClick={onEdit}><Pencil className="w-4 h-4" />{tx('Edit')}</Button>}
          </div>
        </DialogHeader>
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-2 rounded-lg border bg-muted/30 px-4 py-3">
          {columns.filter((c) => c.name !== model.display && c.name !== model.secondary).slice(0, 8).map((c) => (
            <div key={c.name} className="min-w-0">
              <dt className="text-[11px] uppercase tracking-wider text-muted-foreground">{tx(wording.labels?.[c.name] ?? fieldLabel(c.name))}</dt>
              <dd className="text-sm font-medium truncate"><Cell meta={meta} f={c} row={row} wording={wording} twin={!shown.has(`${c.name}Ar`)} /></dd>
            </div>
          ))}
        </dl>
        <Tabs value={tab} onValueChange={setTab}>
          {kids.length > 1 && (
            <TabsList>{kids.map((k) => <TabsTrigger key={k.resource + k.parentField} value={k.resource + k.parentField}>{tx(k.title)}</TabsTrigger>)}</TabsList>
          )}
          {kids.map((k) => (
            <TabsContent key={k.resource + k.parentField} value={k.resource + k.parentField} className="mt-3">
              {kids.length === 1 && <div className="text-sm font-semibold mb-1 flex items-center gap-1">{tx(k.title)}{k.hint && <InfoTip>{tx(k.hint)}</InfoTip>}</div>}
              {kids.length > 1 && k.hint && <div className="flex justify-end -mb-1"><InfoTip align="end">{tx(k.hint)}</InfoTip></div>}
              <Manage embedded resource={k.resource} title={k.title} noun={k.noun} columns={k.columns} fields={k.fields} sort={k.sort} autoNumber={k.autoNumber}
                fixed={{ [k.parentField]: row.id }} pickers={k.pickers} labels={k.labels} hints={k.hints} render={k.render} choices={k.choices} extra={k.extra} children={k.children} />
            </TabsContent>
          ))}
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
