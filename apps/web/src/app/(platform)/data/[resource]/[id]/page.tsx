'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Database, History, Link2, Lock, Pencil, Save, Trash2, X } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useMeta } from '@/lib/meta';
import { fieldLabel, modelLabel } from '@/lib/registry';
import { apiProblem, fmtDate, fmtNum, useCrumb, useTx } from '@/lib/swg';
import { Button } from '@/components/ui/button';
import { Empty, Loading, Mono, Page, PageHeader, Problems, Section } from '@/components/swg/ui';
import { CellValue } from '@/components/swg/cell-value';
import { RecordFields, editableFields, initialValues, toPayload } from '@/components/swg/record-form';
import { ConfirmDialog } from '@/components/swg/form-bits';

type Row = Record<string, unknown> & { id: string; _count?: Record<string, number> };
interface AuditRow { id: string; action: string; createdAt: string; user?: { name: string } | null; oldValues?: unknown; newValues?: unknown }

export default function RecordPage() {
  const { resource, id } = useParams<{ resource: string; id: string }>();
  const { tx } = useTx();
  const router = useRouter();
  const qc = useQueryClient();
  const has = useAuthStore((s) => s.hasPermission);
  const { data: meta } = useMeta();
  const model = meta?.models.find((m) => m.slug === resource);
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [deleting, setDeleting] = useState(false);

  const auditPerm = `${meta?.models.find((m) => m.name === 'AuditLog')?.permission ?? 'admin'}:read`;
  const canAudit = has(auditPerm);
  const rec = useQuery({ queryKey: ['data', resource, id], enabled: !!model, queryFn: () => api.get<Row>(`/data/${resource}/${id}`) });
  const audit = useQuery({
    queryKey: ['audit', model?.name, id], enabled: !!model && canAudit,
    queryFn: () => api.get<{ rows: AuditRow[] }>(`/data/audit-logs`, { params: { entityType: model!.name, entityId: id, sort: 'createdAt:desc', pageSize: 20 } }),
    retry: false,
  });
  const fields = useMemo(() => (model ? editableFields(model) : []), [model]);
  useCrumb(resource, model ? tx(modelLabel(model.name)) : null);
  useCrumb(id, model && rec.data ? String(rec.data[model.display] ?? '') : null);
  const save = useMutation({
    mutationFn: () => api.patch<Row>(`/data/${resource}/${id}`, toPayload(fields, values)),
    onSuccess: () => { setEditing(false); qc.invalidateQueries({ queryKey: ['data', resource] }); qc.invalidateQueries({ queryKey: ['audit'] }); },
  });

  const remove = useMutation({
    mutationFn: () => api.delete(`/data/${resource}/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['data', resource] }); router.replace(`/data/${resource}`); },
  });

  if (!meta || rec.isLoading) return <Page><Loading /></Page>;
  if (!model) return <Page><Empty icon={Database}>{tx('Unknown table')}</Empty></Page>;
  if (rec.error || !rec.data) return <Page><Problems title={apiProblem(rec.error).message} /></Page>;

  const row = rec.data;
  const canWrite = !model.readOnly && has(`${model.permission}:write`);
  const title = String(row[model.display] ?? row.id);
  const shown = model.fields.filter((f) => !f.list && !['id', 'deletedAt'].includes(f.name) && !f.name.endsWith('Hash'));
  const err = save.error ? apiProblem(save.error) : null;

  return (
    <Page>
      <PageHeader
        icon={Database}
        eyebrow={<span className="flex items-center gap-1.5"><Link href="/data" className="hover:underline">{tx('Records')}</Link>/<Link href={`/data/${resource}`} className="hover:underline">{tx(modelLabel(model.name))}</Link></span>}
        title={<bdi>{title}</bdi>}
        subtitle={model.secondary && row[model.secondary] ? String(row[model.secondary]) : undefined}
        info={model.doc ? tx(model.doc) : undefined}
        actions={
          model.readOnly ? <span className="inline-flex items-center gap-1.5 rounded-md border px-2.5 h-9 text-xs text-muted-foreground"><Lock className="w-3.5 h-3.5" />{tx('Written by its workflow')}</span>
            : canWrite && (editing
              ? <div className="flex gap-2"><Button variant="outline" onClick={() => setEditing(false)}><X className="w-4 h-4" />{tx('Cancel')}</Button><Button disabled={save.isPending} onClick={() => save.mutate()}><Save className="w-4 h-4" />{tx('Save')}</Button></div>
              : (
                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => { setValues(initialValues(fields, row)); setEditing(true); }}><Pencil className="w-4 h-4" />{tx('Edit')}</Button>
                  <Button variant="outline" className="text-rose-600 hover:text-rose-600" onClick={() => { remove.reset(); setDeleting(true); }}><Trash2 className="w-4 h-4" />{tx('Delete')}</Button>
                </div>
              ))
        }
      />

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Section title={editing ? tx('Edit record') : tx('Fields')}>
          {editing ? (
            <div className="space-y-3">
              <RecordFields meta={meta} model={model} values={values} onChange={(n, v) => setValues((x) => ({ ...x, [n]: v }))} />
              {err && <Problems title={err.message} problems={err.problems} />}
            </div>
          ) : (
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {shown.map((f) => (
                <div key={f.name} className={f.kind === 'json' || /description|notes/i.test(f.name) ? 'sm:col-span-2' : ''}>
                  <dt className="text-[11px] uppercase tracking-wider text-muted-foreground">{tx(fieldLabel(f.name))}</dt>
                  <dd className="text-sm mt-0.5 break-words">
                    {f.kind === 'json'
                      ? (row[f.name] == null ? '—' : <pre className="text-xs font-mono bg-muted/50 rounded-md p-2 overflow-x-auto max-h-60">{JSON.stringify(row[f.name], null, 2)}</pre>)
                      : <CellValue meta={meta} f={f} row={row} />}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </Section>

        <div className="space-y-4">
          {!!model.back.length && (
            <Section title={tx('Related records')} icon={Link2} bodyClassName="p-2">
              <div className="space-y-0.5">
                {model.back.map((b) => {
                  const target = meta.models.find((m) => m.name === b.model);
                  const fk = target?.fields.find((f) => f.kind === 'ref' && f.ref === model.name);
                  const n = row._count?.[b.name];
                  const href = target && fk ? `/data/${target.slug}?${fk.name}=${row.id}` : `/data/${target?.slug ?? ''}`;
                  return (
                    <Link key={b.name} href={href} className="flex items-center justify-between rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                      <span>{tx(fieldLabel(b.name))}</span>
                      <span className="font-mono text-xs text-muted-foreground">{n == null ? '' : fmtNum(n)}</span>
                    </Link>
                  );
                })}
              </div>
            </Section>
          )}
          <Section title={tx('History')} icon={History} bodyClassName="p-3">
            {!canAudit ? <p className="text-xs text-muted-foreground">{tx('The audit trail is visible to administrators.')}</p>
              : !audit.data?.rows?.length ? <p className="text-xs text-muted-foreground">{tx('No changes recorded through the records screens.')}</p>
              : (
                <ol className="space-y-2">
                  {audit.data.rows.map((a) => (
                    <li key={a.id} className="text-xs">
                      <div className="flex justify-between gap-2"><span className="font-medium">{a.action}</span><span className="text-muted-foreground">{fmtDate(a.createdAt, true)}</span></div>
                      <div className="text-muted-foreground">{a.user?.name ?? '—'}</div>
                      {a.newValues != null && <div className="font-mono text-[11px] text-muted-foreground truncate">{Object.keys(a.newValues as object).join(', ')}</div>}
                    </li>
                  ))}
                </ol>
              )}
          </Section>
          <Section title={tx('Record')} bodyClassName="p-3">
            <dl className="space-y-2 text-xs">
              <div><dt className="text-muted-foreground">ID</dt><dd><Mono className="text-[11px] break-all">{row.id}</Mono></dd></div>
              <div><dt className="text-muted-foreground">{tx('Table')}</dt><dd><Link href={`/data-model?model=${model.name}`} className="hover:underline"><Mono className="text-[11px]">{model.table}</Mono></Link></dd></div>
            </dl>
          </Section>
        </div>
      </div>
      <ConfirmDialog
        open={deleting} onOpenChange={(o) => { if (!o) setDeleting(false); }}
        title={`${tx('Delete')}: ${title}`} confirmLabel={tx('Delete')} busy={remove.isPending}
        body={tx('“{{name}}” will be deleted. This cannot be undone.', { name: title })}
        error={remove.error ? (/referenced/i.test(apiProblem(remove.error).message)
          ? tx(model.fields.some((f) => f.name === 'isActive') ? 'Other records use this one, so it cannot be deleted. Remove them first, or switch it off instead.' : 'Other records use this one, so it cannot be deleted. Remove them first.')
          : tx(apiProblem(remove.error).message)) : null}
        onConfirm={() => remove.mutate()}
      />
    </Page>
  );
}
