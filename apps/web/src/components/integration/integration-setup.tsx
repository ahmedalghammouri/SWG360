'use client';

/**
 * The ERP-neutral side of the integration page (gap 4): which ERP the plant
 * posts to, its connections with a test and the live/simulate switch, master
 * data by Excel or API with the sync log, and the readiness checklist.
 */
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, CircleDashed, Download, FileSpreadsheet, Loader2, Plug, Plus, RefreshCw, Upload, XCircle, Zap } from 'lucide-react';

import { api, apiClient } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { apiProblem, fmtAgo, fmtDate, fmtNum, sayIn, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SelectMenu } from '@/components/ui/select-menu';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DataTable, Mono, Problems, Section, StatusPill } from '@/components/swg/ui';
import { InfoTip } from '@/components/swg/info-tip';

type Any = Record<string, any>;

interface Check { key: string; ok: boolean; blocking: boolean; detail?: string; vars?: Record<string, string | number> }
export interface Readiness { ready: boolean; checks: Check[]; lastByKind: Record<string, string | null> }
interface Kind { kind: string; label: string; labelAr: string; permission: string; key: string; key2?: string; fields: Array<{ key: string; required?: boolean; help: string; helpAr: string }> }
export interface Connections { erpProfile: string | null; profiles: Array<{ system: string; label: string; transport: string; mapped: string[] }>; endpoints: Any[]; kinds: Kind[] }

/** What each readiness check means, and how its numbers read. */
const CHECKS: Record<string, { label: string; detail?: string }> = {
  'erp-chosen': { label: 'ERP chosen for the plant', detail: 'Profile: {{profile}}' },
  'erp-mapped': { label: 'Every MES event is mapped for that ERP', detail: '{{n}} of {{of}} events mapped' },
  endpoint: { label: 'The ERP connection has an address', detail: '{{name}}' },
  connection: { label: 'Connection test passed in the last 24 hours' },
  live: { label: 'Messages are posted live', detail: 'Now: {{mode}}' },
  outbox: { label: 'Outbox healthy: nothing parked or stuck', detail: '{{parked}} parked, {{stuck}} failing for over an hour' },
  'item-classes': { label: 'Item classes loaded', detail: '{{n}} records' },
  items: { label: 'Items loaded from the ERP', detail: '{{n}} records' },
  customers: { label: 'Customers loaded from the ERP', detail: '{{n}} records' },
  projects: { label: 'Projects loaded from the ERP', detail: '{{n}} records' },
  skills: { label: 'Skills loaded from HR', detail: '{{n}} records' },
  employees: { label: 'Every active employee has skills from HR', detail: '{{skilled}} of {{n}} with skills' },
  stock: { label: 'Stock snapshot from the ERP is less than a day old', detail: '{{n}} stock lines' },
  polling: { label: 'Master data arrives by itself (pushed by the ERP or polled)' },
};

const modeTone = (m?: string) => (m === 'live' ? 'good' : m === 'folder' ? 'info' : 'muted');

export function ReadinessSection({ data }: { data?: Readiness }) {
  const { tx } = useTx();
  if (!data) return null;
  const open = data.checks.filter((c) => !c.ok);
  return (
    <Section icon={CheckCircle2} title={tx('Integration readiness')}
      info={tx('What the plant still needs before the ERP link goes live. Real addresses and credentials come from the client\'s ERP team; until then the link runs in test mode.')}
      actions={<StatusPill tone={data.ready ? 'good' : 'warn'} label={data.ready ? tx('Ready for go-live') : tx('{{n}} open', { n: open.length })} />}>
      <ul className="divide-y">
        {data.checks.map((c) => {
          const def = CHECKS[c.key] ?? { label: c.key };
          return (
            <li key={c.key} className="flex items-start gap-3 py-2">
              {c.ok ? <CheckCircle2 className="mt-0.5 w-4 h-4 shrink-0 text-emerald-600" /> : c.blocking ? <XCircle className="mt-0.5 w-4 h-4 shrink-0 text-rose-600" /> : <CircleDashed className="mt-0.5 w-4 h-4 shrink-0 text-amber-600" />}
              <div className="min-w-0 flex-1">
                <div className="text-sm">{tx(def.label)}</div>
                <div className="text-xs text-muted-foreground">
                  {def.detail ? tx(def.detail, c.key === 'live' ? { mode: tx(c.vars?.mode === 'live' ? 'Live' : c.vars?.mode === 'folder' ? 'Folder' : 'Test mode') } : c.vars ?? {}) : null}
                  {c.key === 'connection' && c.vars?.at ? `${tx('last test')} ${fmtAgo(c.vars.at)}` : null}
                  {c.key === 'stock' && c.vars?.at ? ` · ${tx('as of')} ${fmtDate(c.vars.at, true)}` : null}
                  {c.detail && !['erp-chosen', 'endpoint', 'live', 'stock'].includes(c.key) ? <span> · {tx(c.detail)}</span> : null}
                </div>
              </div>
              {!c.ok && c.blocking && <StatusPill tone="bad" label={tx('Needed for go-live')} />}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

export function ConnectionsSection({ data }: { data?: Connections }) {
  const { tx } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const canWrite = has('governance:write');
  const [edit, setEdit] = useState<Any | null>(null);
  const [adding, setAdding] = useState(false);
  const profile = useAction((erpProfile: string) => api.patch('/integration/profile', { erpProfile }), { success: tx('ERP profile saved') });
  const test = useAction((id: string) => api.post<Any>(`/integration/endpoints/${id}/test`), { success: (r) => (r?.ok ? tx('Connection answered') : tx('No connection: {{e}}', { e: r?.error ?? '' })) });
  const mode = useAction((v: { id: string; mode: string }) => api.patch(`/integration/endpoints/${v.id}`, { mode: v.mode }), { success: tx('Saved') });
  const poll = useAction((id: string) => api.post<Any>(`/integration/endpoints/${id}/poll`), { success: tx('Poll done') });
  if (!data) return null;
  return (
    <Section icon={Plug} title={tx('ERP and HR connections')}
      info={tx('One adapter per ERP translates the neutral MES messages. A connection goes live only after a passing test.')}
      actions={canWrite && <Button size="sm" variant="outline" onClick={() => setAdding(true)}><Plus className="w-4 h-4" />{tx('Add connection')}</Button>}>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">{tx('The plant posts to')}</span>
        {canWrite ? (
          <SelectMenu value={data.erpProfile ?? ''} onValueChange={(v) => profile.mutate(v)} placeholder={tx('Choose the ERP')}
            options={data.profiles.map((p) => ({ value: p.system, label: tx(p.label), text: tx(p.label) }))} />
        ) : <b>{tx(data.profiles.find((p) => p.system === data.erpProfile)?.label ?? data.erpProfile ?? '—')}</b>}
      </div>
      <ul className="grid gap-2 lg:grid-cols-2">
        {data.endpoints.map((e) => {
          const c = e.config ?? {};
          const t = c.lastTest;
          return (
            <li key={e.id} className="rounded-lg border p-3 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-sm">{e.name}</span>
                <span className="flex gap-1"><StatusPill tone="neutral" label={e.system} /><StatusPill tone={modeTone(c.mode)} label={tx(c.mode === 'live' ? 'Live' : c.mode === 'folder' ? 'Folder' : 'Test mode')} />{!e.isActive && <StatusPill tone="muted" label={tx('Off')} />}</span>
              </div>
              <div className="text-xs text-muted-foreground break-all">{e.baseUrl ?? c.path ?? tx('No address yet')}</div>
              <div className="text-xs text-muted-foreground">{tx(e.adapter?.label ?? '')}</div>
              {t && (
                <div className={cn('text-xs', t.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600')}>
                  {t.ok ? tx('Test passed') : tx('Test failed')}{t.status ? ` · HTTP ${t.status}` : ''}{t.ms != null ? ` · ${t.ms} ms` : ''}{t.error ? ` · ${tx(t.error)}` : ''} · {fmtAgo(t.at)}
                </div>
              )}
              {c.poll?.enabled && <div className="text-xs text-muted-foreground">{tx('Polls every {{n}} min', { n: c.poll.everyMinutes })}: {(c.poll.kinds ?? []).join(', ')}{c.poll.lastPolledAt ? ` · ${fmtAgo(c.poll.lastPolledAt)}` : ''}</div>}
              {canWrite && c.mode !== 'folder' && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <Button size="sm" variant="outline" disabled={test.isPending || !e.baseUrl} onClick={() => test.mutate(e.id)}><Zap className="w-3.5 h-3.5" />{tx('Test connection')}</Button>
                  {c.mode === 'live'
                    ? <Button size="sm" variant="outline" onClick={() => mode.mutate({ id: e.id, mode: 'simulate' })}>{tx('Back to test mode')}</Button>
                    : <Button size="sm" variant="outline" disabled={!t?.ok} onClick={() => mode.mutate({ id: e.id, mode: 'live' })}>{tx('Go live')}</Button>}
                  <Button size="sm" variant="ghost" onClick={() => setEdit(e)}>{tx('Edit')}</Button>
                  {c.poll?.enabled && <Button size="sm" variant="ghost" disabled={poll.isPending} onClick={() => poll.mutate(e.id)}><RefreshCw className="w-3.5 h-3.5" />{tx('Poll now')}</Button>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {(edit || adding) && <EndpointDialog endpoint={edit} kinds={data.kinds} onClose={() => { setEdit(null); setAdding(false); }} />}
    </Section>
  );
}

const SYSTEMS = ['ORACLE_FUSION', 'ORACLE_EBS', 'GENERIC_ERP', 'HR', 'ATTENDANCE', 'CAD', 'TEST_SET', 'TORQUE_TOOL', 'EMAIL'];

function EndpointDialog({ endpoint, kinds, onClose }: { endpoint: Any | null; kinds: Kind[]; onClose: () => void }) {
  const { tx, lang } = useTx();
  const c = endpoint?.config ?? {};
  const [system, setSystem] = useState<string>(endpoint?.system ?? 'GENERIC_ERP');
  const [name, setName] = useState<string>(endpoint?.name ?? '');
  const [baseUrl, setBaseUrl] = useState<string>(endpoint?.baseUrl ?? '');
  const [pollOn, setPollOn] = useState<boolean>(!!c.poll?.enabled);
  const [every, setEvery] = useState<string>(String(c.poll?.everyMinutes ?? 60));
  const [pollKinds, setPollKinds] = useState<string[]>(c.poll?.kinds ?? []);
  const save = useAction(
    () => (endpoint
      ? api.patch(`/integration/endpoints/${endpoint.id}`, { name, baseUrl: baseUrl || null, poll: { enabled: pollOn, everyMinutes: Number(every), kinds: pollKinds } })
      : api.post('/integration/endpoints', { system, name, baseUrl: baseUrl || undefined })),
    { success: tx('Saved'), onDone: onClose },
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>{endpoint ? tx('Edit connection') : tx('Add connection')}</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          {!endpoint && (
            <label className="block space-y-1"><span className="text-xs text-muted-foreground">{tx('System')}</span>
              <SelectMenu fullWidth value={system} onValueChange={setSystem} options={SYSTEMS.map((s) => ({ value: s, label: s }))} /></label>
          )}
          <label className="block space-y-1"><span className="text-xs text-muted-foreground">{tx('Name')}</span><Input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="block space-y-1"><span className="text-xs text-muted-foreground">{tx('Address (https://…)')}</span><Input dir="ltr" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://" /></label>
          <InfoTip className="self-start">{tx('Credentials are never typed here: the client\'s integration user is set up on the server. A changed address needs a new test before going live.')}</InfoTip>
          {endpoint && (
            <div className="rounded-lg border p-2.5 space-y-2">
              <label className="flex items-center gap-2"><input type="checkbox" checked={pollOn} onChange={(e) => setPollOn(e.target.checked)} />{tx('Poll this ERP for master data (for an ERP that does not push)')}</label>
              {pollOn && (
                <>
                  <label className="flex items-center gap-2 text-xs">{tx('Every')} <Input className="w-20 h-8" type="number" min={5} max={1440} value={every} onChange={(e) => setEvery(e.target.value)} /> {tx('minutes')}</label>
                  <div className="flex flex-wrap gap-1.5">
                    {kinds.map((k) => (
                      <button key={k.kind} type="button" onClick={() => setPollKinds((s) => (s.includes(k.kind) ? s.filter((x) => x !== k.kind) : [...s, k.kind]))}
                        className={cn('rounded-full border px-2 py-0.5 text-xs', pollKinds.includes(k.kind) ? 'bg-brand-600 text-white border-brand-600' : 'text-muted-foreground')}>
                        {lang === 'ar' ? k.labelAr : k.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>{tx('Cancel')}</Button>
          <Button disabled={!name.trim() || save.isPending} onClick={() => save.mutate()}>{tx('Save')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

async function download(kind: string, lang: string) {
  const res = await apiClient.post(`/integration/master-data/${kind}/template`, { lang }, { responseType: 'blob' });
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `swg360-${kind}-template.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function MasterDataSection({ kinds, last }: { kinds?: Kind[]; last?: Record<string, string | null> }) {
  const { tx, lang } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const [upload, setUpload] = useState<Kind | null>(null);
  const log = useQuery({ queryKey: ['integration-sync-log'], queryFn: () => api.get<Any[]>('/integration/sync-log') });
  if (!kinds) return null;
  return (
    <>
      <Section icon={FileSpreadsheet} title={tx('Master data from the ERP and HR')}
        info={tx('The ERP sends these by API (POST /erp/master-data/<kind>), a polling adapter reads them, or someone uploads the Excel template. All three go through the same check, and a resend changes nothing.')}>
        <DataTable dense pageSize={false} rows={kinds.map((k) => ({ ...k, id: k.kind }))} columns={[
          { key: 'label', header: tx('Master data'), cell: (k) => <span className="font-medium">{lang === 'ar' ? k.labelAr : k.label}</span> },
          { key: 'key', header: tx('Matched by'), cell: (k) => <Mono>{k.key2 ? `${k.key} + ${k.key2}` : k.key}</Mono> },
          { key: 'kind', header: 'API', cell: (k) => <Mono className="text-[11px]">/erp/master-data/{k.kind}</Mono> },
          { key: 'last', header: tx('Last sync'), cell: (k) => (last?.[k.kind] ? fmtAgo(last[k.kind]) : <span className="text-muted-foreground">{tx('never')}</span>) },
          { key: 'act', header: '', align: 'end', cell: (k) => has(k.permission) && (
            <div className="flex justify-end gap-1">
              <Button size="sm" variant="ghost" onClick={() => download(k.kind, lang)}><Download className="w-3.5 h-3.5" />{tx('Template')}</Button>
              <Button size="sm" variant="outline" onClick={() => setUpload(k)}><Upload className="w-3.5 h-3.5" />{tx('Upload')}</Button>
            </div>
          ) },
        ]} />
      </Section>
      <Section title={tx('Sync log')} info={tx('Every master-data message received, with what it changed or why it was refused')}>
        <DataTable rows={log.data} loading={log.isLoading} empty={tx('No master data received yet')} columns={[
          { key: 'at', header: tx('Received'), cell: (r) => fmtDate(r.at, true) },
          { key: 'kind', header: tx('Master data'), cell: (r) => { const k = kinds.find((x) => x.kind === r.kind); return k ? (lang === 'ar' ? k.labelAr : k.label) : r.kind; } },
          { key: 'system', header: tx('From'), cell: (r) => <span className="text-xs">{r.system}{r.channel ? ` · ${tx(r.channel === 'EXCEL' ? 'Excel' : r.channel === 'POLL' ? 'Polling' : 'API')}` : ''}</span> },
          { key: 'n', header: tx('New / changed / unchanged'), align: 'end', cell: (r) => <Mono>{fmtNum(r.create)} / {fmtNum(r.update)} / {fmtNum(r.unchanged)}{r.removed ? ` −${fmtNum(r.removed)}` : ''}</Mono> },
          { key: 'skipped', header: tx('Left out'), align: 'end', cell: (r) => (r.skipped ? fmtNum(r.skipped) : '') },
          { key: 'resends', header: tx('Resent'), align: 'end', cell: (r) => (r.resends ? <span title={r.lastResendAt ? fmtDate(r.lastResendAt, true) : undefined}>{fmtNum(r.resends)}×</span> : '') },
          { key: 'status', header: tx('Status'), cell: (r) => <span className="flex flex-col"><StatusPill status={r.status === 'FAILED' ? 'REJECTED' : r.status} />{r.lastError && <span className="text-[11px] text-rose-600 truncate max-w-[18rem]" title={r.lastError}>{r.lastError}</span>}</span> },
        ]} />
      </Section>
      {upload && <UploadDialog kind={upload} onClose={() => setUpload(null)} />}
    </>
  );
}

function UploadDialog({ kind, onClose }: { kind: Kind; onClose: () => void }) {
  const { tx, lang } = useTx();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<'DELTA' | 'FULL'>('DELTA');
  const [report, setReport] = useState<Any | null>(null);
  const [busy, setBusy] = useState<'check' | 'commit' | null>(null);
  const [error, setError] = useState<{ message: string; problems: string[] } | null>(null);
  const load = useAction(async () => send(file!, true), { quiet: true });

  async function send(f: File, commit: boolean) {
    setBusy(commit ? 'commit' : 'check');
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', f);
      if (kind.kind === 'stock') fd.append('mode', mode);
      const r = await api.upload<Any>(`/integration/master-data/${kind.kind}/import?commit=${commit}`, fd);
      setReport(r);
      return r;
    } catch (e) {
      const p = apiProblem(e);
      setError({ message: p.message, problems: p.problems });
      return null;
    } finally {
      setBusy(null);
    }
  }
  const pick = (f?: File | null) => { if (!f) return; setFile(f); setReport(null); void send(f, false); };
  const writes = report ? report.create + report.update + report.removed : 0;
  const clean = !!report && !report.problems?.length;
  const done = !!report?.committed;

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><Upload className="w-5 h-5 text-brand-600" />{tx('Upload from Excel')} · {lang === 'ar' ? kind.labelAr : kind.label}</DialogTitle></DialogHeader>
        {!done && (
          <div className="rounded-xl border-2 border-dashed p-5 text-center" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files?.[0]); }}>
            <input ref={input} type="file" accept=".xlsx" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
            <FileSpreadsheet className="mx-auto mb-2 w-8 h-8 text-emerald-600" />
            <div className="text-sm font-medium flex items-center gap-1">{file ? <Mono>{file.name}</Mono> : tx('Choose the filled template')}<InfoTip>{tx('Every row is checked first; nothing is saved until the whole file is clean.')}</InfoTip></div>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <Button size="sm" onClick={() => input.current?.click()} disabled={!!busy}><Upload className="w-4 h-4" />{tx('Choose file')}</Button>
              <Button size="sm" variant="outline" onClick={() => download(kind.kind, lang)}><Download className="w-4 h-4" />{tx('Template')}</Button>
            </div>
            {kind.kind === 'stock' && (
              <div className="mt-3 flex items-center justify-center gap-2 text-xs">
                <span className="text-muted-foreground">{tx('This file is')}</span>
                <SelectMenu value={mode} onValueChange={(v) => { setMode(v as 'DELTA' | 'FULL'); if (file) { setReport(null); } }} options={[
                  { value: 'DELTA', label: tx('Some locations: change only these lines') },
                  { value: 'FULL', label: tx('The whole stock: remove lines not in the file') },
                ]} />
              </div>
            )}
          </div>
        )}
        {busy && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" />{tx(busy === 'check' ? 'Checking every row…' : 'Saving…')}</div>}
        {error && <Problems title={error.message} problems={error.problems.slice(0, 30)} />}
        {report && (
          <div className="space-y-3">
            {report.duplicate && <Problems tone="warn" title="This file was loaded before; nothing changed." />}
            {done && !report.duplicate && <Problems tone="good" title={tx('Loaded: {{c}} new, {{u}} changed, {{n}} unchanged', { c: report.create, u: report.update, n: report.unchanged })} />}
            {!done && (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {[['Rows', report.received], ['New', report.create], ['Update', report.update], ['Unchanged', report.unchanged], ['Removed', report.removed], ['Problems', report.problems?.length ?? 0]].map(([l, v]) => (
                  <div key={l as string} className="rounded-lg border px-2 py-1.5"><div className="text-[10px] uppercase tracking-wider text-muted-foreground">{tx(l as string)}</div><div className="text-lg font-semibold tabular-nums">{fmtNum(v)}</div></div>
                ))}
              </div>
            )}
            {!!report.skipped && <Problems tone="warn" title={tx('{{n}} lines of items Industry360 does not use were left out', { n: report.skipped })} problems={report.skippedKeys?.slice(0, 10)} />}
            {!!report.ignoredFields?.length && <Problems tone="warn" title="Columns that are not in the template were ignored" problems={[report.ignoredFields.join(', ')]} />}
            {!!report.problems?.length && <Problems title="Fix these rows in Excel and choose the file again. Nothing was saved." problems={report.problems.slice(0, 50).map((p: Any) => (p.text?.i18n ? sayIn(p.text.i18n) : p.text?.message ?? p.code))} />}
            {!done && clean && <Problems tone={writes ? 'good' : 'warn'} title={writes ? 'The file is clean. Nothing is saved until you press Load the file.' : 'Nothing to load: every row matches what Industry360 holds.'} />}
          </div>
        )}
        <DialogFooter className="gap-2">
          {done ? <Button onClick={onClose}>{tx('Close')}</Button> : (
            <>
              <Button variant="outline" onClick={onClose} disabled={!!busy}>{tx('Cancel')}</Button>
              {file && !report && !busy && <Button variant="outline" onClick={() => send(file, false)}><RefreshCw className="w-4 h-4" />{tx('Check again')}</Button>}
              <Button disabled={!file || !clean || !writes || !!busy} onClick={() => load.mutate()}>{tx('Load the file')}{clean && writes ? ` · ${fmtNum(writes)}` : ''}</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
