'use client';

import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, FileSpreadsheet, FileUp, Loader2, RefreshCw, Upload } from 'lucide-react';

import { api, apiClient } from '@/services/api.client';
import type { Meta, MetaModel } from '@/lib/meta';
import { fieldLabel, modelLabel } from '@/lib/registry';
import { apiProblem, fmtNum, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Mono, Problems, StatusPill } from '@/components/swg/ui';
import { InfoTip } from '@/components/swg/info-tip';

interface ImportProblem { row: number | null; column: string | null; code: string; detail?: string }
interface ImportReport {
  model: string;
  sheet: string;
  rows: number;
  create: number;
  update: number;
  unchanged: number;
  errorCount: number;
  errors: ImportProblem[];
  ignoredColumns: string[];
  preview: Array<{ row: number; action: 'create' | 'update' | 'unchanged'; key: string }>;
  committed: boolean;
}

/** What each import problem means, in words the screen translates. */
const PROBLEM: Record<string, string> = {
  required: 'Required value is empty',
  invalid_number: 'Not a number',
  invalid_integer: 'Not a whole number',
  invalid_date: 'Not a date (use yyyy-mm-dd)',
  invalid_bool: 'Use Yes or No',
  invalid_enum: 'Not one of the allowed values',
  ref_not_found: 'No matching record',
  ref_ambiguous: 'Matches more than one record: use the record id',
  duplicate_in_file: 'Same record as row',
  id_not_found: 'No record with this id',
  too_many_rows: 'Too many rows in the file',
  no_rows: 'The sheet has no data rows',
  no_factory: 'Select a factory first',
  db: 'Could not be saved',
};

/** Column and table names in the reader's language, so the template speaks it too. */
function labelMaps(meta: Meta, model: MetaModel, tx: (s: string) => string) {
  const names = new Set<string>();
  const models = new Set<string>([model.name]);
  for (const f of model.fields) {
    names.add(f.name);
    if (f.ref) models.add(f.ref);
  }
  for (const name of models) for (const f of meta.models.find((x) => x.name === name)?.fields ?? []) names.add(f.name);
  return {
    labels: Object.fromEntries([...names].map((n) => [n, tx(fieldLabel(n))])),
    models: Object.fromEntries([...models].map((n) => [n, tx(modelLabel(n))])),
  };
}

async function blobProblem(e: unknown): Promise<string> {
  const data = (e as { response?: { data?: unknown } })?.response?.data;
  if (data instanceof Blob) {
    try {
      const j = JSON.parse(await data.text()) as { message?: string | string[] };
      return Array.isArray(j.message) ? j.message.join('; ') : String(j.message ?? 'Request failed');
    } catch { /* not JSON */ }
  }
  return apiProblem(e).message;
}

async function downloadWorkbook(slug: string, body: Record<string, unknown>, kind: 'template' | 'export') {
  const res = await apiClient.post(`/data/${slug}/excel`, body, { responseType: 'blob' });
  const cd = String(res.headers['content-disposition'] ?? '');
  const name = /filename="([^"]+)"/.exec(cd)?.[1] ?? `${slug}-${kind}-${new Date().toISOString().slice(0, 10)}.xlsx`;
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * "Excel" button of a records table: download an import template in the
 * reader's language, export the records shown (filters and search apply),
 * and import a filled file after a row-by-row check.
 */
export function ExcelMenu({ meta, model, canWrite, query }: { meta: Meta; model: MetaModel; canWrite: boolean; query: Record<string, string> }) {
  const { tx, lang } = useTx();
  const [busy, setBusy] = useState<'none' | 'all' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const importable = canWrite && !model.readOnly;

  const download = async (rows: 'none' | 'all') => {
    setBusy(rows);
    setError(null);
    try {
      await downloadWorkbook(model.slug, { rows, lang, ...labelMaps(meta, model, tx), ...(rows === 'all' ? { query } : {}) }, rows === 'all' ? 'export' : 'template');
    } catch (e) {
      setError(await blobProblem(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      {error && <span className="max-w-[16rem] truncate text-xs text-rose-600" title={tx(error)}>{tx(error)}</span>}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" disabled={!!busy} aria-label={tx('Excel import and export')}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4 text-emerald-600" />}
            Excel
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {importable && (
            <DropdownMenuItem className="gap-2" onClick={() => download('none')}>
              <Download className="w-4 h-4 text-muted-foreground" />{tx('Download import template')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem className="gap-2" onClick={() => download('all')}>
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />{tx('Export to Excel')}
          </DropdownMenuItem>
          {importable && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="gap-2" onClick={() => setImporting(true)}>
                <Upload className="w-4 h-4 text-brand-600" />{tx('Import from Excel')}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {importing && <ImportDialog model={model} onTemplate={() => download('none')} onClose={() => setImporting(false)} />}
    </>
  );
}

function ImportDialog({ model, onTemplate, onClose }: { model: MetaModel; onTemplate: () => void; onClose: () => void }) {
  const { tx } = useTx();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState<'check' | 'commit' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const send = async (f: File, commit: boolean) => {
    setBusy(commit ? 'commit' : 'check');
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', f);
      const r = await api.upload<ImportReport>(`/data/${model.slug}/import?commit=${commit}`, fd);
      setReport(r);
      if (r.committed) {
        qc.invalidateQueries({ queryKey: ['data', model.slug] });
        qc.invalidateQueries({ queryKey: ['data-stats', model.slug] });
      }
    } catch (e) {
      setError(apiProblem(e).message);
      if (!commit) setReport(null);
    } finally {
      setBusy(null);
    }
  };

  const pickFile = (f: File | null | undefined) => {
    if (!f) return;
    setFile(f);
    setReport(null);
    void send(f, false);
  };

  const problemText = (p: ImportProblem) => {
    const base = tx(PROBLEM[p.code] ?? p.code);
    if (!p.detail) return base;
    if (p.code === 'duplicate_in_file') return `${base} ${p.detail}`;
    if (p.code === 'too_many_rows') return `${base} (${tx('at most')} ${fmtNum(Number(p.detail))})`;
    if (p.code === 'db') return `${base}: ${tx(p.detail)}`;
    return `${base}: ${p.detail}`;
  };

  const writes = report ? report.create + report.update : 0;
  const clean = !!report && !report.errorCount;
  const done = !!report?.committed;

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><FileUp className="w-5 h-5 text-brand-600" />{tx('Import from Excel')} · {tx(modelLabel(model.name))}</DialogTitle>
        </DialogHeader>

        {!done && (
          <div
            className="rounded-xl border-2 border-dashed p-5 text-center transition hover:bg-muted/40"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); pickFile(e.dataTransfer.files?.[0]); }}
          >
            <input ref={input} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }} />
            <FileSpreadsheet className="mx-auto mb-2 w-8 h-8 text-emerald-600" />
            {file
              ? <div className="text-sm font-medium"><Mono>{file.name}</Mono> <span className="text-muted-foreground">· <bdi>{fmtNum(Math.max(1, Math.round(file.size / 1024)))} KB</bdi></span></div>
              : <div className="text-sm font-medium flex items-center gap-1">{tx('Choose the Excel file')}<InfoTip>{tx('Use the import template or an export of this table. Row 1 must hold the column keys.')}</InfoTip></div>}
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <Button size="sm" onClick={() => input.current?.click()} disabled={!!busy}><Upload className="w-4 h-4" />{file ? tx('Choose another file') : tx('Choose file')}</Button>
              <Button size="sm" variant="outline" onClick={onTemplate}><Download className="w-4 h-4" />{tx('Download import template')}</Button>
            </div>
          </div>
        )}

        {busy === 'check' && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" />{tx('Checking every row…')}</div>}
        {busy === 'commit' && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" />{tx('Saving…')}</div>}
        {error && <Problems title={error} />}

        {report && (
          <div className="space-y-3">
            {done ? (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
                <div className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-200"><CheckCircle2 className="w-5 h-5" />{tx('Import complete')}</div>
                <p className="mt-1 text-sm">{fmtNum(report.create)} {tx('new records')} · {fmtNum(report.update)} {tx('updated')} · {fmtNum(report.unchanged)} {tx('unchanged')}</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {[
                  { label: 'Rows', value: report.rows, tone: '' },
                  { label: 'New', value: report.create, tone: 'text-emerald-700 dark:text-emerald-300' },
                  { label: 'Update', value: report.update, tone: 'text-sky-700 dark:text-sky-300' },
                  { label: 'Unchanged', value: report.unchanged, tone: 'text-muted-foreground' },
                  { label: 'Problems', value: report.errorCount, tone: report.errorCount ? 'text-rose-600' : 'text-emerald-700 dark:text-emerald-300' },
                ].map((k) => (
                  <div key={k.label} className="rounded-lg border bg-card px-3 py-2">
                    <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{tx(k.label)}</div>
                    <div className={cn('text-xl font-semibold tabular-nums', k.tone)}>{fmtNum(k.value)}</div>
                  </div>
                ))}
              </div>
            )}

            {!done && clean && (
              <Problems tone={writes ? 'good' : 'warn'} title={writes ? 'The file is clean. Nothing is saved until you press Import.' : 'Nothing to import: every row matches the current records.'} />
            )}
            {!done && !!report.errorCount && <Problems title="Fix these rows in Excel and choose the file again. Nothing was saved." />}
            {!!report.ignoredColumns.length && (
              <Problems tone="warn" title="Columns that are not in this table were ignored" problems={[report.ignoredColumns.join(', ')]} />
            )}

            {!!report.errors.length && (
              <div className="rounded-lg border overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50">
                    <tr className="text-[11px] uppercase tracking-wider text-muted-foreground">
                      <th className="px-3 py-1.5 text-start w-16">{tx('Row')}</th>
                      <th className="px-3 py-1.5 text-start">{tx('Column')}</th>
                      <th className="px-3 py-1.5 text-start">{tx('Problem')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.errors.map((p, i) => (
                      <tr key={i} className="border-t">
                        <td className="px-3 py-1.5 tabular-nums">{p.row ?? '–'}</td>
                        <td className="px-3 py-1.5">{p.column ? <>{tx(fieldLabel(p.column))} <Mono className="text-[11px] text-muted-foreground">{p.column}</Mono></> : '–'}</td>
                        <td className="px-3 py-1.5 text-rose-700 dark:text-rose-300">{problemText(p)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {report.errorCount > report.errors.length && (
                  <div className="border-t px-3 py-1.5 text-xs text-muted-foreground">{tx('More problems')}: {fmtNum(report.errorCount - report.errors.length)}</div>
                )}
              </div>
            )}

            {!done && clean && !!report.preview.filter((p) => p.action !== 'unchanged').length && (
              <div className="flex flex-wrap gap-1.5">
                {report.preview.filter((p) => p.action !== 'unchanged').slice(0, 24).map((p) => (
                  <StatusPill key={p.row} tone={p.action === 'create' ? 'good' : 'info'} label={`${tx('Row')} ${p.row} · ${p.key || '–'} · ${tx(p.action === 'create' ? 'New' : 'Update')}`} />
                ))}
              </div>
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          {done ? (
            <Button onClick={onClose}>{tx('Close')}</Button>
          ) : (
            <>
              <Button variant="outline" onClick={onClose} disabled={!!busy}>{tx('Cancel')}</Button>
              {file && report && !!report.errorCount && (
                <Button variant="outline" onClick={() => send(file, false)} disabled={!!busy}><RefreshCw className="w-4 h-4" />{tx('Check again')}</Button>
              )}
              <Button onClick={() => file && send(file, true)} disabled={!file || !clean || !writes || !!busy}>
                {busy === 'commit' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                {tx('Import')}{clean && writes ? ` · ${fmtNum(writes)}` : ''}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
