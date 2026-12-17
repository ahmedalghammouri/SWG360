'use client';

import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Database, Lock, Plus, Search } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { refHint, refLabel, useMeta, type Meta, type MetaModel } from '@/lib/meta';
import { fieldLabel, modelLabel, type RegField } from '@/lib/registry';
import { apiProblem, fmtNum, humanize, useCrumb, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { TablePagination } from '@/components/ui/table-pagination';
import { Input } from '@/components/ui/input';
import { SelectMenu } from '@/components/ui/select-menu';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Empty, Loading, Mono, Page, PageHeader, PAGE_SIZES, Problems, StatusPill } from '@/components/swg/ui';
import { RecordFields, editableFields, initialValues, isRequired, toPayload } from '@/components/swg/record-form';
import { CellValue, STATUSY } from '@/components/swg/cell-value';
import { ExcelMenu } from '@/components/swg/excel-menu';

interface ListAnswer { rows: Record<string, unknown>[]; total: number; page: number; pageSize: number }

/** Pick the columns that tell rows apart: label, status-like enums, references, key numbers, dates. */
function pickColumns(m: MetaModel): RegField[] {
  const f = m.fields.filter((x) => !x.list && x.kind !== 'json' && !['id', 'factoryId', 'deletedAt', 'updatedAt'].includes(x.name) && !x.name.endsWith('Hash'));
  const label = f.find((x) => x.name === m.display);
  const secondary = f.find((x) => x.name === m.secondary);
  const enums = f.filter((x) => x.kind === 'enum').sort((a, b) => Number(STATUSY.test(b.name)) - Number(STATUSY.test(a.name)));
  const refs = f.filter((x) => x.kind === 'ref');
  const scalars = f.filter((x) => x.kind === 'scalar' && x !== label && x !== secondary && x.name !== 'createdAt' && !/description|notes|text$/i.test(x.name));
  const out: RegField[] = [];
  const push = (x?: RegField) => { if (x && !out.includes(x)) out.push(x); };
  push(label); push(secondary);
  enums.slice(0, 2).forEach(push);
  refs.slice(0, 3).forEach(push);
  scalars.slice(0, Math.max(1, 8 - out.length - 1)).forEach(push);
  push(f.find((x) => x.name === 'createdAt'));
  return out.slice(0, 9);
}

export default function ResourceListPage() {
  const { resource } = useParams<{ resource: string }>();
  const router = useRouter();
  const { tx } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const qc = useQueryClient();
  const { data: meta, isLoading: metaLoading } = useMeta();
  const model = meta?.models.find((m) => m.slug === resource);
  useCrumb(resource, model ? tx(modelLabel(model.name)) : null);

  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sort, setSort] = useState<{ field: string; dir: 'asc' | 'desc' }>({ field: 'createdAt', dir: 'desc' });
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);
  const sp = useSearchParams();
  // Filters handed over in the address, e.g. /data/ncrs?panelId=... from a related-records link.
  useEffect(() => {
    if (!model) return;
    const init: Record<string, string> = {};
    sp.forEach((v, k) => { if (model.fields.some((f) => f.name === k.replace(/__\w+$/, ''))) init[k] = v; });
    if (Object.keys(init).length) setFilters(init);
  }, [model, sp]);
  const refFilters = model ? Object.entries(filters).filter(([k, v]) => v && model.fields.find((f) => f.name === k)?.kind === 'ref') : [];
  useEffect(() => { const t = setTimeout(() => { setTerm(q); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);

  const columns = useMemo(() => (model ? pickColumns(model) : []), [model]);
  const enumFilters = useMemo(() => (model ? model.fields.filter((f) => f.kind === 'enum' || f.type === 'Boolean').slice(0, 3) : []), [model]);
  const statusField = enumFilters.find((f) => f.name === 'status') ?? enumFilters.find((f) => STATUSY.test(f.name)) ?? enumFilters[0];
  const hasCreated = !!model?.fields.find((f) => f.name === sort.field);

  const list = useQuery({
    queryKey: ['data', resource, page, pageSize, term, sort, filters],
    enabled: !!model,
    queryFn: () => api.get<ListAnswer>(`/data/${resource}`, {
      params: { page, pageSize, ...(term ? { q: term } : {}), ...(hasCreated ? { sort: `${sort.field}:${sort.dir}` } : {}), ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== '')) },
    }),
    placeholderData: (p) => p,
  });
  const stats = useQuery({
    queryKey: ['data-stats', resource, statusField?.name],
    enabled: !!statusField,
    queryFn: () => api.get<Array<{ value: string | boolean; count: number }>>(`/data/${resource}/stats`, { params: { groupBy: statusField!.name } }),
  });

  if (metaLoading) return <Page><Loading /></Page>;
  if (!model) return <Page><Empty icon={Database}>{tx('Unknown table')} <Mono>{resource}</Mono></Empty></Page>;

  const canWrite = !model.readOnly && has(`${model.permission}:write`);
  const total = list.data?.total ?? 0;
  // The export follows what the table shows: search, filters and order.
  const exportQuery: Record<string, string> = {
    ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== '')),
    ...(term ? { q: term } : {}),
    ...(hasCreated ? { sort: `${sort.field}:${sort.dir}` } : {}),
  };

  return (
    <Page className="max-w-none">
      <PageHeader
        icon={Database}
        eyebrow={<Link href="/data" className="hover:underline">{tx('Records')}</Link>}
        title={tx(modelLabel(model.name))}
        subtitle={model.doc ? tx(model.doc) : undefined}
        actions={
          <div className="flex items-center gap-2">
            <Link href={`/data-model?model=${model.name}`} className="text-sm text-muted-foreground hover:text-foreground"><Mono>{model.table}</Mono></Link>
            {meta && <ExcelMenu meta={meta} model={model} canWrite={canWrite} query={exportQuery} />}
            {model.readOnly
              ? <span className="inline-flex items-center gap-1.5 rounded-md border px-2.5 h-9 text-xs text-muted-foreground"><Lock className="w-3.5 h-3.5" />{tx('Written by its workflow')}</span>
              : canWrite && <Button onClick={() => setCreating(true)}><Plus className="w-4 h-4" />{tx('New')}</Button>}
          </div>
        }
      />

      {statusField && !!stats.data?.length && (
        <div className="flex flex-wrap gap-2">
          {stats.data.map((s) => {
            const val = String(s.value);
            const on = filters[statusField.name] === val;
            return (
              <button key={val} onClick={() => { setFilters((f) => ({ ...f, [statusField.name]: on ? '' : val })); setPage(1); }} className={cn('rounded-full border transition', on ? 'ring-2 ring-brand-500/50' : 'opacity-90 hover:opacity-100')}>
                <StatusPill status={val} label={`${statusField.type === 'Boolean' ? (s.value ? tx('Yes') : tx('No')) : tx(humanize(val))} · ${s.count}`} />
              </button>
            );
          })}
        </div>
      )}

      <div className="rounded-xl border bg-card">
        <div className="flex flex-wrap items-center gap-2 p-3 border-b">
          <div className="relative w-full sm:w-72">
            <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('Search')} className="ps-9 h-9" />
          </div>
          {enumFilters.filter((f) => f !== statusField).map((f) => (
            <SelectMenu
              key={f.name} size="md" value={filters[f.name] ?? ''}
              onValueChange={(v) => { setFilters((x) => ({ ...x, [f.name]: v })); setPage(1); }}
              options={[{ value: '', label: `${tx(fieldLabel(f.name))}: ${tx('All')}`, text: `${tx(fieldLabel(f.name))}: ${tx('All')}` },
                ...(f.type === 'Boolean' ? ['true', 'false'] : meta!.enums[f.type] ?? []).map((e) => ({ value: e, label: tx(humanize(e)) }))]}
            />
          ))}
          {refFilters.map(([k]) => (
            <button key={k} onClick={() => { setFilters((x) => ({ ...x, [k]: '' })); router.replace(`/data/${resource}`); }} className="inline-flex items-center gap-1.5 rounded-full border bg-brand-500/10 border-brand-500/30 px-2.5 h-7 text-xs">
              {tx(fieldLabel(k))}: {tx('selected record')} <span className="text-muted-foreground">✕</span>
            </button>
          ))}
          <span className="ms-auto text-xs text-muted-foreground">{fmtNum(total)} {tx('records')}</span>
        </div>
        {list.isLoading ? <Loading /> : !list.data?.rows.length ? <Empty>{tx('No records')}</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b">
                  {columns.map((c) => {
                    const sortable = c.kind !== 'ref';
                    const active = sort.field === c.name;
                    return (
                      <th key={c.name} className="px-4 py-2 text-start text-[11px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap">
                        <button disabled={!sortable} onClick={() => setSort((s) => ({ field: c.name, dir: s.field === c.name && s.dir === 'asc' ? 'desc' : 'asc' }))} className={cn('inline-flex items-center gap-1', sortable && 'hover:text-foreground')}>
                          {tx(fieldLabel(c.name))}
                          {active && (sort.dir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {list.data.rows.map((r) => (
                  <tr key={String(r.id)} onClick={() => router.push(`/data/${resource}/${r.id}`)} className="border-b last:border-0 cursor-pointer hover:bg-muted/50">
                    {columns.map((c) => <td key={c.name} className="px-4 py-2.5 align-middle"><CellValue meta={meta} f={c} row={r} /></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <TablePagination page={page} total={total} limit={pageSize} onPageChange={setPage} isLoading={list.isLoading}
          limitOptions={PAGE_SIZES} onLimitChange={(n) => { setPageSize(n); setPage(1); }} className="flex-wrap gap-2" />
      </div>

      {creating && (
        <CreateDialog meta={meta!} model={model} onClose={() => setCreating(false)} onCreated={(id) => { qc.invalidateQueries({ queryKey: ['data', resource] }); router.push(`/data/${resource}/${id}`); }} />
      )}
    </Page>
  );
}

function CreateDialog({ meta, model, onClose, onCreated }: { meta: Meta; model: MetaModel; onClose: () => void; onCreated: (id: string) => void }) {
  const { tx } = useTx();
  const fields = useMemo(() => editableFields(model), [model]);
  const [values, setValues] = useState(() => initialValues(fields));
  const missing = fields.filter((f) => isRequired(f) && !values[f.name]);
  const save = useMutation({
    mutationFn: () => {
      const body = toPayload(fields, values);
      for (const k of Object.keys(body)) if (body[k] == null) delete body[k];
      return api.post<{ id: string }>(`/data/${model.slug}`, body);
    },
    onSuccess: (r) => onCreated(r.id),
  });
  const err = save.error ? apiProblem(save.error) : null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{tx('New')} · {tx(modelLabel(model.name))}</DialogTitle></DialogHeader>
        <RecordFields meta={meta} model={model} values={values} onChange={(n, v) => setValues((x) => ({ ...x, [n]: v }))} />
        {err && <Problems title={err.message} problems={err.problems} />}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{tx('Cancel')}</Button>
          <Button disabled={!!missing.length || save.isPending} onClick={() => save.mutate()} title={missing.length ? `${tx('Required')}: ${missing.map((f) => tx(fieldLabel(f.name))).join(', ')}` : undefined}>{tx('Create')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
