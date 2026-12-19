'use client';

/**
 * Enter a job by hand: the job number and its project, then one item per
 * panel type with its tag, product family, quantity and dates. It becomes the
 * same job the ERP link creates (PRIF, one work order per item, the start of
 * preparation). Before saving, the planner can ask the forecast when the new
 * items would be finished and whether another order would be pushed late.
 */
import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, FilePlus2, Loader2, Plus, Telescope, Trash2 } from 'lucide-react';

import { api } from '@/services/api.client';
import { fmtNum, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SelectMenu } from '@/components/ui/select-menu';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/swg/form-bits';
import { Loading, Mono, Problems } from '@/components/swg/ui';
import type { ForecastChange, TwinForecast } from '@/components/twin/types';
import { ApiRefusal, ForecastEffect, useOrderAction, usePreview } from './forecast';
import { PriorityPicker } from './plan-dialog';
import { endOfDay, startOfDay, type FormFamily, type OrderForm } from './types';
import { InfoTip } from '@/components/swg/info-tip';

interface ItemDraft { key: number; itemNo: string; tag: string; familyCode: string; quantity: string; start: string; due: string; description: string; copyFrom: string }
interface JobAnswer { jobNo: string; prifNo: string; orders: Array<{ id: string; orderNo: string; itemNo: string; packageComplete: boolean; packageProblems: string[]; packageCopiedFrom: string | null }> }

const pad3 = (n: number) => String(n).padStart(3, '0');
const JOB_NO = /^[0-9A-Za-z]{1,12}$/;
/** What the forecast can be asked about at once. */
const PREVIEW_MAX = 12;

/** What a product family brings to a new order, and what it still lacks before the order can be released. */
function FamilyNote({ f }: { f: FormFamily }) {
  const { tx } = useTx();
  const routingOk = !!f.routing && ['AFC', 'APPROVED'].includes(f.routing.status);
  const lacks = [f.routing && !routingOk ? tx('an approved routing') : '', !f.testPlan ? tx('a test plan') : '', !f.itp ? tx('an inspection and test plan') : ''].filter(Boolean);
  return (
    <div className="space-y-0.5 text-[11px] leading-snug">
      {!f.routing && (
        <div className="flex items-start gap-1 text-rose-700 dark:text-rose-300">
          <AlertTriangle className="mt-px w-3.5 h-3.5 shrink-0" />
          <span>{tx('This family has no routing, so its orders cannot be planned. Give it a routing first:')} <Link href="/admin/process" className="underline underline-offset-2">{tx('Administration, Process and routings')}</Link></span>
        </div>
      )}
      {f.routing && (
        <div className="flex items-start gap-1 text-muted-foreground">
          <CheckCircle2 className={cn('mt-px w-3.5 h-3.5 shrink-0', routingOk ? 'text-emerald-600' : 'text-amber-600')} />
          <span>{tx('Routing')} <Mono className="text-[11px]">{f.routing.code}</Mono>: {tx('{{n}} steps, {{h}} h of work a unit', { n: f.routing.steps, h: fmtNum(f.routing.hours, 1) })}</span>
        </div>
      )}
      {!!lacks.length && (
        <div className="flex items-start gap-1 text-amber-700 dark:text-amber-300">
          <AlertTriangle className="mt-px w-3.5 h-3.5 shrink-0" />
          <span>{tx('The family has no {{what}} yet: the order can be entered, but not released until it has.', { what: lacks.join(tx(', ')) })}</span>
        </div>
      )}
    </div>
  );
}

export function NewJobDialog({ base, onClose, onCreated }: { base?: TwinForecast; onClose: () => void; onCreated: (orderId: string) => void }) {
  const { tx, pick } = useTx();
  const form = useQuery({ queryKey: ['order-form'], queryFn: () => api.get<OrderForm>('/production/order-form'), staleTime: 0 });
  const f = form.data;
  const [jobNo, setJobNo] = useState('');
  const [projectCode, setProjectCode] = useState('');
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState(3);
  const [required, setRequired] = useState('');
  const [items, setItems] = useState<ItemDraft[]>([{ key: 1, itemNo: '', tag: '', familyCode: '', quantity: '1', start: '', due: '', description: '', copyFrom: '' }]);
  const [tried, setTried] = useState(false);
  const preview = usePreview();

  const job = jobNo.trim();
  const known = f?.jobs.find((j) => j.jobNo === job);
  // The form opens on the next free job number; an item number left alone follows the job.
  useEffect(() => { if (f && !jobNo) setJobNo(f.suggestedJobNo); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [f]);
  const project = known ? known.projectCode : projectCode;
  const projectRow = f?.projects.find((p) => p.code === project);

  const first = known ? Number(known.next) : 1;
  /** Item numbers as they will be saved: typed ones as typed, the others following on (an item of n units takes n numbers). */
  const numbered = useMemo(() => {
    let next = first;
    return items.map((it) => {
      const typed = /^\d{1,3}$/.test(it.itemNo.trim()) ? Number(it.itemNo.trim()) : null;
      const no = typed ?? next;
      next = Math.max(next, no + Math.max(1, Number(it.quantity) || 1));
      return { ...it, no };
    });
  }, [items, first]);

  const max = f?.maxQuantity ?? 12;
  const itemProblems = numbered.map((it, i) => {
    const q = Number(it.quantity);
    const clash = numbered.find((o, j) => j !== i && it.no <= o.no + Math.max(1, Number(o.quantity) || 1) - 1 && o.no <= it.no + Math.max(1, q || 1) - 1);
    const dueDay = it.due || required;
    return {
      itemNo: it.itemNo.trim() && !/^\d{1,3}$/.test(it.itemNo.trim()) ? 'A number from 1 to 999'
        : it.no < 1 || it.no + Math.max(1, q || 1) - 1 > 999 ? 'A number from 1 to 999'
        : known?.items.includes(pad3(it.no)) ? 'The job already has this item'
        : clash ? 'Clashes with another item of this job' : null,
      tag: !it.tag.trim() ? 'The tag is required' : null,
      family: !it.familyCode ? 'Pick a product family' : f?.families.some((x) => x.code === it.familyCode && !x.routing) ? 'This family has no routing yet' : null,
      quantity: !Number.isInteger(q) || q < 1 || q > max ? 'A whole number from 1 to {{max}}' : null,
      due: it.start && dueDay && dueDay <= it.start ? 'The due date must be after the planned start' : null,
    };
  });
  const problems = {
    jobNo: !JOB_NO.test(job) ? 'The job number is 1 to 12 letters or digits, without spaces' : null,
    project: !project ? 'Pick the project of the job' : known && !projectRow ? 'The project of this job is closed' : null,
  };
  const blocked = Object.values(problems).some(Boolean) || itemProblems.some((p) => Object.values(p).some(Boolean));

  const set = (key: number, patch: Partial<ItemDraft>) => { setItems((list) => list.map((it) => (it.key === key ? { ...it, ...patch } : it))); preview.reset(); };
  const add = () => { setItems((list) => [...list, { key: Math.max(...list.map((x) => x.key)) + 1, itemNo: '', tag: '', familyCode: list[list.length - 1]?.familyCode ?? '', quantity: '1', start: list[list.length - 1]?.start ?? '', due: '', description: '', copyFrom: '' }]); preview.reset(); };
  const remove = (key: number) => { setItems((list) => (list.length > 1 ? list.filter((it) => it.key !== key) : list)); preview.reset(); };

  const orderNoOf = (no: number) => `WO-${job}-${pad3(no)}`;
  const changes: ForecastChange[] = numbered.filter((it) => it.familyCode).slice(0, PREVIEW_MAX).map((it) => ({
    kind: 'order', family: it.familyCode, quantity: Math.min(max, Math.max(1, Number(it.quantity) || 1)),
    start: it.start ? startOfDay(it.start) : undefined, due: it.due || required ? endOfDay(it.due || required) : undefined,
  }));
  const previewable = numbered.every((it) => it.familyCode) && numbered.length <= PREVIEW_MAX && !itemProblems.some((p) => p.quantity || p.due);

  const create = useOrderAction(
    () => api.post<JobAnswer>('/production/jobs', {
      jobNo: job, projectCode: project, title: title.trim() || undefined, priority, requiredDate: required ? endOfDay(required) : undefined,
      items: numbered.map((it) => ({
        itemNo: pad3(it.no), tag: it.tag.trim(), familyCode: it.familyCode, quantity: Number(it.quantity), description: it.description.trim() || undefined,
        plannedStart: it.start ? startOfDay(it.start) : undefined, plannedEnd: it.due ? endOfDay(it.due) : undefined, copyPackageFrom: it.copyFrom || undefined,
      })),
    }),
    {
      success: (r) => tx('{{prif}}: {{n}} work order(s) created for job {{job}}', { prif: r.prifNo, n: r.orders.length, job: r.jobNo }),
      detail: (r) => (r.orders.every((o) => o.packageCopiedFrom) ? tx('The engineering package waits for approval for construction.') : tx('The engineering package is entered next, then approved for construction.')),
      onDone: (r) => onCreated(r.orders[0].id),
    },
  );

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !create.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-4xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><FilePlus2 className="w-5 h-5 text-brand-600" />{tx('New job')}</DialogTitle>
          <DialogDescription>{tx('A job is a customer order for one project. Each item becomes a work order numbered by job and item, and starts production preparation.')}</DialogDescription>
        </DialogHeader>
        {form.isLoading ? <Loading /> : !f ? <ApiRefusal error={form.error} /> : !f.projects.length || !f.families.length ? (
          <div className="space-y-3">
            {!f.projects.length && <Problems tone="warn" title="There is no active project yet" problems={['A job belongs to a project of a customer. Add the customer and the project first.']} />}
            {!f.families.length && <Problems tone="warn" title="There is no product family yet" problems={['A product family carries the routing, the test plan and the inspection plan of its panels. Load the starter library or add a family first.']} />}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>{tx('Close')}</Button>
              {!f.projects.length && <Button asChild><Link href="/admin/business/projects">{tx('Open customers and projects')}</Link></Button>}
              {!!f.projects.length && <Button asChild><Link href="/admin/process">{tx('Open product families')}</Link></Button>}
            </DialogFooter>
          </div>
        ) : (
          <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); setTried(true); if (!blocked) create.mutate(); }}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Field label={tx('Job number')} required hint={known ? tx('Job {{job}} exists with {{n}} item(s): the new items are added to it', { job, n: known.items.length }) : tx('The next free number is suggested')} error={tried && problems.jobNo ? tx(problems.jobNo) : null}>
                <Input value={jobNo} onChange={(e) => { setJobNo(e.target.value); preview.reset(); }} maxLength={12} dir="ltr" className="font-mono" autoComplete="off" />
              </Field>
              <Field label={tx('Project')} required className="lg:col-span-2" hint={known ? tx('The project of job {{job}}', { job }) : projectRow ? pick(projectRow.customer) : undefined} error={tried && problems.project ? tx(problems.project) : null}>
                <SelectMenu fullWidth size="md" value={project} onValueChange={setProjectCode} disabled={!!known} placeholder={tx('Pick a project')}
                  options={(projectRow || !known ? f.projects : [...f.projects, { code: known.projectCode, name: known.projectCode, customer: { name: '' } }]).map((p) => ({ value: p.code, text: `${p.code} · ${pick(p)}`, label: <span className="block py-0.5"><span className="block font-medium"><bdi className="font-mono text-[13px]">{p.code}</bdi> · {pick(p)}</span><span className="block text-[11px] text-muted-foreground">{pick(p.customer)}</span></span> }))} />
                {!known && <Link href="/admin/business/projects" target="_blank" className="mt-1 inline-block text-[11px] font-medium text-brand-700 dark:text-brand-300 hover:underline underline-offset-2">{tx('Add, change or delete projects')}</Link>}
              </Field>
              <Field label={tx('Required date')} hint={tx('The due date of every item that has none of its own')}>
                <Input type="date" value={required} onChange={(e) => { setRequired(e.target.value); preview.reset(); }} />
              </Field>
              <Field label={tx('Title')} className="sm:col-span-2" hint={tx('What the job is, in a few words (optional)')}>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} dir="auto" />
              </Field>
              <Field label={tx('Priority')} className="sm:col-span-2" hint={tx('1 is worked first. Orders of the same priority go by due date.')}>
                <PriorityPicker value={priority} onChange={setPriority} />
              </Field>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold flex items-center gap-1">{tx('Items')}<InfoTip>{tx('One item per panel type. An item of several units makes one work order with a serial number per unit.')}</InfoTip></h3>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={add} disabled={items.length >= 20}><Plus className="w-4 h-4" />{tx('Add an item')}</Button>
              </div>
              {numbered.map((it, i) => {
                const fam = f.families.find((x) => x.code === it.familyCode);
                const p = itemProblems[i];
                return (
                  <div key={it.key} className="rounded-lg border p-3 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-sm font-medium">{tx('Item {{n}}', { n: i + 1 })}{JOB_NO.test(job) && <Mono className="text-xs text-muted-foreground">{orderNoOf(it.no)}</Mono>}</span>
                      {items.length > 1 && <Button type="button" variant="ghost" size="sm" className="text-rose-700" onClick={() => remove(it.key)} aria-label={tx('Remove the item')}><Trash2 className="w-4 h-4" /></Button>}
                    </div>
                    <div className="grid grid-cols-2 lg:grid-cols-12 gap-3">
                      <Field label={tx('Item no.')} className="lg:col-span-2" error={tried && p.itemNo ? tx(p.itemNo) : null}>
                        <Input value={it.itemNo} onChange={(e) => set(it.key, { itemNo: e.target.value.replace(/\D/g, '').slice(0, 3) })} placeholder={pad3(it.no)} dir="ltr" className="font-mono" inputMode="numeric" />
                      </Field>
                      <Field label={tx('Unit tag')} required className="lg:col-span-3" error={tried && p.tag ? tx(p.tag) : null}>
                        <Input value={it.tag} onChange={(e) => set(it.key, { tag: e.target.value })} maxLength={60} placeholder="SG-301" dir="ltr" />
                      </Field>
                      <Field label={tx('Product family')} required className="col-span-2 lg:col-span-5" error={tried && p.family ? tx(p.family) : null}>
                        <SelectMenu fullWidth size="md" value={it.familyCode} onValueChange={(v) => set(it.key, { familyCode: v, copyFrom: '' })} placeholder={tx('Pick a product family')}
                          options={f.families.map((x) => ({ value: x.code, text: `${x.code} · ${pick(x)}`, label: <span className="block py-0.5"><span className="block font-medium"><bdi className="font-mono text-[13px]">{x.code}</bdi> · {pick(x)}</span>{x.standard && <span className="block text-[11px] text-muted-foreground">{x.standard}</span>}</span> }))} />
                      </Field>
                      <Field label={tx('Quantity')} required className="lg:col-span-2" error={tried && p.quantity ? tx(p.quantity, { max }) : null}>
                        <Input type="number" min={1} max={max} step={1} value={it.quantity} onChange={(e) => set(it.key, { quantity: e.target.value })} dir="ltr" />
                      </Field>
                      <Field label={tx('Planned start')} className="lg:col-span-3" hint={tx('Empty: as soon as it is ready')}>
                        <Input type="date" value={it.start} onChange={(e) => set(it.key, { start: e.target.value })} />
                      </Field>
                      <Field label={tx('Due date')} className="lg:col-span-3" hint={!it.due && required ? tx('The required date of the job') : undefined} error={tried && p.due ? tx(p.due) : null}>
                        <Input type="date" value={it.due} onChange={(e) => set(it.key, { due: e.target.value })} />
                      </Field>
                      <Field label={tx('Engineering package')} className="col-span-2 lg:col-span-6" hint={it.copyFrom ? tx('Copied as a start; Engineering reviews it and approves it for construction') : tx('BOM, drawings, wire table and name plates of the item')}>
                        <SelectMenu fullWidth size="md" value={it.copyFrom} onValueChange={(v) => set(it.key, { copyFrom: v })} disabled={!fam}
                          options={[{ value: '', label: tx('Enter it after the job is saved') }, ...(fam?.sources ?? []).map((s) => ({ value: s.id, text: `${tx('Copy from')} ${s.orderNo}`, label: <span className="block py-0.5"><span className="block">{tx('Copy from')} <bdi className="font-mono text-[13px]">{s.orderNo}</bdi></span><span className="block text-[11px] text-muted-foreground"><bdi>{s.tag}</bdi> · {tx('{{n}} BOM lines', { n: s.lines })}{s.approved ? '' : ` · ${tx('not approved yet')}`}</span></span> }))]} />
                      </Field>
                      <Field label={tx('Description')} className="col-span-2 lg:col-span-12">
                        <Input value={it.description} onChange={(e) => set(it.key, { description: e.target.value })} maxLength={200} dir="auto" />
                      </Field>
                    </div>
                    {fam && <FamilyNote f={fam} />}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="outline" disabled={!previewable || preview.isPending} onClick={() => preview.mutate(changes)}>
                {preview.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Telescope className="w-4 h-4" />}{tx('Check the delivery date')}
              </Button>
              {numbered.length > PREVIEW_MAX
                ? <span className="text-xs text-muted-foreground">{tx('The check covers up to {{n}} items at a time', { n: PREVIEW_MAX })}</span>
                : <InfoTip>{tx('The forecast plans the new items into the plant as it is now. It counts the capacity of the floor, not the time engineering and material take. Nothing is saved by the check.')}</InfoTip>}
            </div>
            {preview.data && (
              <ForecastEffect result={preview.data} base={base} focus={(o) => !!o.isNew}
                label={(o) => { const it = numbered[Number(o.id.split(':')[1])]; return it ? <><Mono className="font-semibold">{JOB_NO.test(job) ? orderNoOf(it.no) : tx('Item {{n}}', { n: pad3(it.no) })}</Mono><span className="text-xs text-muted-foreground"><bdi>{it.tag}</bdi> · {it.familyCode} × {it.quantity}</span></> : undefined; }}
                note={priority !== 3 ? tx('The check plans the new items at normal priority. With priority {{p}} they come {{where}}.', { p: priority, where: tx(priority < 3 ? 'earlier' : 'later') }) : undefined} />
            )}
            <ApiRefusal error={preview.error} />
            <ApiRefusal error={create.error} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={create.isPending}>{tx('Cancel')}</Button>
              <Button type="submit" disabled={create.isPending}>{create.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <FilePlus2 className="w-4 h-4" />}{tx('Create the job')}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
