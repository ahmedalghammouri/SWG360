'use client';

/**
 * The forms of the quality control centre: raise an NCR, stop something with
 * a hold (a lot with everything built from it), open a CAPA, cancel an NCR
 * raised in error. A refusal of the API stays beside the form, in the
 * language of the screen.
 */
import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { AlertOctagon, Ban, ClipboardCheck, GitBranch, Loader2, PauseOctagon } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAction } from '@/lib/actions';
import { useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { SelectMenu } from '@/components/ui/select-menu';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/swg/form-bits';
import { Mono } from '@/components/swg/ui';
import { ApiRefusal } from '@/components/swg/refusal';
import { TargetPicker } from './target-picker';
import { HOLD_TYPES, NCR_SOURCES, SEVERITIES, SOURCE_LABEL, type QualityForm, type Target } from './types';

export function useQualityForm() {
  return useQuery({ queryKey: ['quality-form'], queryFn: () => api.get<QualityForm>('/quality/form'), staleTime: 60_000 });
}

function Choice<T extends string>({ value, options, onChange, cols = 3 }: { value: T; options: ReadonlyArray<{ value: T; label: string; hint?: string; disabled?: boolean }>; onChange: (v: T) => void; cols?: 2 | 3 | 5 }) {
  const { tx } = useTx();
  return (
    <div className={cn('grid grid-cols-1 gap-2', cols === 2 ? 'sm:grid-cols-2' : cols === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-5')} role="radiogroup">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} disabled={o.disabled} onClick={() => onChange(o.value)}
          className={cn('rounded-lg border px-3 py-2 text-start transition disabled:opacity-40 disabled:cursor-not-allowed', value === o.value ? 'border-brand-600 bg-brand-600/10 ring-1 ring-brand-600/40' : 'hover:bg-muted')}>
          <div className="text-sm font-medium">{tx(o.label)}</div>
          {o.hint && <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{tx(o.hint)}</div>}
        </button>
      ))}
    </div>
  );
}

// ═════════════════════════════════════════════════════════ raise an NCR

export function RaiseNcrDialog({ onClose, initial }: { onClose: () => void; initial?: Target | null }) {
  const { tx, pick } = useTx();
  const router = useRouter();
  const form = useQualityForm();
  const [target, setTarget] = useState<Target | null>(initial ?? null);
  const [operationId, setOperationId] = useState('');
  const [source, setSource] = useState<string>('IN_PROCESS');
  const [severity, setSeverity] = useState<(typeof SEVERITIES)[number]['value']>('MAJOR');
  const [defectCodeId, setDefect] = useState('');
  const [supplierId, setSupplier] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [hold, setHold] = useState(true);
  const [tried, setTried] = useState(false);
  const holdable = target?.kind === 'PANEL' || target?.kind === 'INVENTORY_UNIT';
  const raise = useAction(
    () => api.post<{ id: string; ncrNo: string }>('/quality/ncr', {
      title: title.trim(), description: description.trim() || undefined, source, severity, defectCodeId: defectCodeId || undefined,
      panelId: target?.kind === 'PANEL' ? target.id : undefined, operationId: target?.kind === 'PANEL' && operationId ? operationId : undefined,
      inventoryUnitId: target?.kind === 'INVENTORY_UNIT' ? target.id : undefined, itemId: target?.kind === 'ITEM' ? target.id : undefined,
      supplierId: supplierId || undefined, hold: holdable ? hold : false,
    }),
    { quiet: true, success: (r) => tx('{{ncr}} raised', { ncr: r.ncrNo }), onDone: (r) => { onClose(); router.push(`/quality/ncr/${r.id}`); } },
  );
  const codes = form.data?.defectCodes ?? [];
  const ok = !!title.trim() && (!!target || !!supplierId);
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !raise.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-2xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><AlertOctagon className="w-5 h-5 text-rose-600" />{tx('Raise an NCR')}</DialogTitle>
          <DialogDescription>{tx('Record what does not conform. The unit or the lot is put on hold until quality decides what happens to it.')}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setTried(true); if (ok) raise.mutate(); }}>
          <Field label={tx('What is nonconforming')} required error={tried && !target && !supplierId ? tx('Name a unit, a lot or serial, an item or a supplier') : null}>
            <TargetPicker kinds={['PANEL', 'INVENTORY_UNIT', 'ITEM']} value={target} onChange={(t) => { setTarget(t); setOperationId(''); if (t?.kind === 'INVENTORY_UNIT' && source === 'IN_PROCESS') setSource('IQC'); }} autoFocus={!initial} />
          </Field>
          {target?.kind === 'PANEL' && !!target.steps?.length && (
            <Field label={tx('Step where it was found')} hint={tx('Optional: the step of the traveler it belongs to')}>
              <SelectMenu fullWidth size="md" value={operationId} onValueChange={setOperationId} placeholder={tx('No particular step')}
                options={[{ value: '', label: tx('No particular step') }, ...target.steps.map((s) => ({ value: s.id, label: `${s.opNo} ${pick(s)}` }))]} />
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tx('Found at')}>
              <SelectMenu fullWidth size="md" value={source} onValueChange={setSource} options={NCR_SOURCES.map((s) => ({ value: s, label: tx(SOURCE_LABEL[s]) }))} />
            </Field>
            <Field label={tx('Defect code')} hint={codes.length ? undefined : tx('No defect code is set up yet')}>
              <SelectMenu fullWidth size="md" value={defectCodeId} disabled={!codes.length} onValueChange={(v) => { setDefect(v); const c = codes.find((x) => x.id === v); if (c) setSeverity(c.severity as typeof severity); }} placeholder={tx('Pick a defect code')}
                options={[{ value: '', label: tx('None') }, ...codes.map((c) => ({ value: c.id, label: `${c.code} · ${pick(c)}`, text: c.code }))]} />
            </Field>
          </div>
          <Field label={tx('Severity')}><Choice value={severity} options={SEVERITIES} onChange={setSeverity} /></Field>
          {(source === 'SUPPLIER' || source === 'IQC' || target?.kind === 'ITEM') && (
            <Field label={tx('Supplier')} hint={target?.kind === 'INVENTORY_UNIT' ? tx('The supplier of the lot is taken when none is picked') : undefined}>
              <SelectMenu fullWidth size="md" value={supplierId} onValueChange={setSupplier} placeholder={tx('Pick a supplier')}
                options={[{ value: '', label: tx('None') }, ...(form.data?.suppliers ?? []).map((s) => ({ value: s.id, label: `${s.code} · ${pick(s)}`, text: s.code }))]} />
            </Field>
          )}
          <Field label={tx('Title')} required error={tried && !title.trim() ? tx('Say what is wrong in the title') : null}>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} dir="auto" placeholder={tx('e.g. Busbar joint J-17 under torque')} />
          </Field>
          <Field label={tx('Description')} hint={tx('What was found, where, measured values, how many')}>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={3} dir="auto" />
          </Field>
          {holdable && (
            <label className="flex items-start gap-2 text-sm rounded-lg border px-3 py-2">
              <input type="checkbox" className="accent-brand-600 mt-0.5" checked={hold} onChange={(e) => setHold(e.target.checked)} />
              <span><span className="font-medium">{tx('Put it on hold')}</span><span className="block text-[11px] text-muted-foreground">{target?.kind === 'PANEL' ? tx('No step of the unit can start until the NCR is closed.') : tx('The lot cannot be issued or installed until the NCR is closed.')}</span></span>
            </label>
          )}
          <ApiRefusal error={raise.error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={raise.isPending}>{tx('Cancel')}</Button>
            <Button type="submit" variant="destructive" disabled={raise.isPending}>{raise.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <AlertOctagon className="w-4 h-4" />}{tx('Raise the NCR')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ═════════════════════════════════════════════════════════ place a hold

interface TraceAnswer { hold: { holdNo: string }; code: string; panelsHeld: string[]; panelsShipped: Array<{ serialNo: string; project: string; customer: string }> }

export function PlaceHoldDialog({ onClose, allowed }: { onClose: () => void; allowed: string[] }) {
  const { tx } = useTx();
  const [target, setTarget] = useState<Target | null>(null);
  const [type, setType] = useState<string>(allowed.includes('QUALITY') ? 'QUALITY' : allowed[0] ?? 'QUALITY');
  const [reason, setReason] = useState('');
  const [trace, setTrace] = useState(true);
  const [tried, setTried] = useState(false);
  const [traced, setTraced] = useState<TraceAnswer | null>(null);
  const lot = target?.kind === 'INVENTORY_UNIT';
  const place = useAction(
    async () => {
      if (lot && trace) return { traced: await api.post<TraceAnswer>('/quality/holds/trace', { inventoryUnitId: target!.id, reason: reason.trim(), type }) };
      const key = { PANEL: 'panelId', PRODUCTION_ORDER: 'productionOrderId', INVENTORY_UNIT: 'inventoryUnitId', ITEM: 'itemId' }[target!.kind];
      return { hold: await api.post<{ holdNo: string }>('/quality/holds', { type, target: target!.kind, [key]: target!.id, reason: reason.trim() }) };
    },
    {
      quiet: true,
      success: (r) => (r.traced ? tx('{{hold}} placed: {{n}} unit(s) built with it are on hold too', { hold: r.traced.hold.holdNo, n: r.traced.panelsHeld.length }) : tx('{{hold}} placed', { hold: r.hold!.holdNo })),
      onDone: (r) => { if (r.traced?.panelsShipped.length) setTraced(r.traced); else onClose(); },
    },
  );
  if (traced) {
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><GitBranch className="w-5 h-5 text-amber-600" />{tx('Units already shipped')}</DialogTitle>
            <DialogDescription>{tx('{{code}} is in units that have left the plant. Tell these customers:', { code: traced.code })}</DialogDescription>
          </DialogHeader>
          <ul className="space-y-1.5 text-sm">{traced.panelsShipped.map((p) => <li key={p.serialNo} className="flex justify-between gap-2"><Mono>{p.serialNo}</Mono><span><bdi>{p.customer}</bdi> · {p.project}</span></li>)}</ul>
          <DialogFooter><Button onClick={onClose}>{tx('Close')}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !place.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-2xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><PauseOctagon className="w-5 h-5 text-rose-600" />{tx('Place a hold')}</DialogTitle>
          <DialogDescription>{tx('Stop a unit, a work order, a lot or an item with a reason. Nothing that is held can be released, started or issued until the hold is released.')}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setTried(true); if (target && reason.trim()) place.mutate(); }}>
          <Field label={tx('What is held')} required error={tried && !target ? tx('Pick what is held') : null}>
            <TargetPicker kinds={['PANEL', 'PRODUCTION_ORDER', 'INVENTORY_UNIT', 'ITEM']} value={target} onChange={setTarget} autoFocus />
          </Field>
          <Field label={tx('Kind of hold')}>
            <Choice value={type} cols={5} onChange={setType} options={HOLD_TYPES.map((h) => ({ ...h, disabled: !allowed.includes(h.value) }))} />
          </Field>
          {lot && (
            <label className="flex items-start gap-2 text-sm rounded-lg border px-3 py-2">
              <input type="checkbox" className="accent-brand-600 mt-0.5" checked={trace} onChange={(e) => setTrace(e.target.checked)} />
              <span><span className="font-medium">{tx('Hold everything built with it')}</span><span className="block text-[11px] text-muted-foreground">{tx('Every unit that has this lot or serial installed is put on hold too; units already shipped are listed for a customer notice.')}</span></span>
            </label>
          )}
          <Field label={tx('Reason')} required hint={tx('Everyone who opens the record reads this')} error={tried && !reason.trim() ? tx('A reason is required') : null}>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} dir="auto" />
          </Field>
          <ApiRefusal error={place.error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={place.isPending}>{tx('Cancel')}</Button>
            <Button type="submit" variant="destructive" disabled={place.isPending}>{place.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <PauseOctagon className="w-4 h-4" />}{tx('Place the hold')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ═════════════════════════════════════════════════════════ open a CAPA

export function NewCapaDialog({ onClose, ncrs = [] }: { onClose: () => void; ncrs?: Array<{ id: string; ncrNo: string; title: string }> }) {
  const { tx, pick } = useTx();
  const router = useRouter();
  const form = useQualityForm();
  const [title, setTitle] = useState(ncrs.length === 1 ? ncrs[0].title : '');
  const [problem, setProblem] = useState('');
  const [ownerId, setOwner] = useState('');
  const [due, setDue] = useState(new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10));
  const [tried, setTried] = useState(false);
  const open = useAction(
    () => api.post<{ id: string; capaNo: string }>('/quality/capa', { title: title.trim(), problem: problem.trim() || undefined, ownerId: ownerId || undefined, dueDate: due || undefined, ncrIds: ncrs.map((n) => n.id) }),
    { quiet: true, success: (r) => tx('{{capa}} opened', { capa: r.capaNo }), onDone: (r) => { onClose(); router.push(`/quality/capa/${r.id}`); } },
  );
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !open.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ClipboardCheck className="w-5 h-5 text-brand-600" />{tx('Open a CAPA')}</DialogTitle>
          <DialogDescription>{tx('A corrective and preventive action removes the cause of a problem, so it does not come back. Find the root cause, plan the actions, then check that they worked.')}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setTried(true); if (title.trim()) open.mutate(); }}>
          {!!ncrs.length && <div className="flex flex-wrap gap-1.5">{ncrs.map((n) => <Mono key={n.id} className="rounded border px-1.5 py-0.5 text-xs">{n.ncrNo}</Mono>)}</div>}
          <Field label={tx('Problem in one line')} required error={tried && !title.trim() ? tx('Say what the problem is in the title') : null}>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} dir="auto" autoFocus />
          </Field>
          <Field label={tx('What happens')} hint={ncrs.length ? tx('Left empty, the descriptions of the NCRs are taken') : undefined}>
            <Textarea value={problem} onChange={(e) => setProblem(e.target.value)} maxLength={4000} rows={3} dir="auto" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tx('Responsible')} hint={tx('Left empty, you own it')}>
              <SelectMenu fullWidth size="md" value={ownerId} onValueChange={setOwner} placeholder={tx('Pick a person')}
                options={(form.data?.people ?? []).map((p) => ({ value: p.id, label: pick(p) }))} />
            </Field>
            <Field label={tx('Due date')}><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
          </div>
          <ApiRefusal error={open.error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={open.isPending}>{tx('Cancel')}</Button>
            <Button type="submit" disabled={open.isPending}>{open.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <ClipboardCheck className="w-4 h-4" />}{tx('Open the CAPA')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ═════════════════════════════════════════════════════════ cancel an NCR

export function CancelNcrDialog({ ncr, onClose }: { ncr: { id: string; ncrNo: string; holds?: Array<{ status: string }> }; onClose: () => void }) {
  const { tx } = useTx();
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const held = (ncr.holds ?? []).filter((h) => h.status === 'ACTIVE').length;
  const cancel = useAction(
    () => api.post<{ holdsReleased: string[] }>(`/quality/ncr/${ncr.id}/cancel`, { reason: reason.trim() }),
    { quiet: true, success: (r) => tx('{{ncr}} cancelled; {{n}} hold(s) lifted', { ncr: ncr.ncrNo, n: r.holdsReleased.length }), onDone: onClose },
  );
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !cancel.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Ban className="w-5 h-5 text-rose-600" />{tx('Cancel')} <Mono className="text-base">{ncr.ncrNo}</Mono></DialogTitle>
          <DialogDescription>{tx('For an NCR raised in error, before its disposition. It keeps its number and its history.')}{held ? ` ${tx('{{n}} hold(s) it placed are lifted.', { n: held })}` : ''}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setTried(true); if (reason.trim()) cancel.mutate(); }}>
          <Field label={tx('Reason')} required error={tried && !reason.trim() ? tx('A reason is required') : null}>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} dir="auto" autoFocus />
          </Field>
          <ApiRefusal error={cancel.error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={cancel.isPending}>{tx('Keep it')}</Button>
            <Button type="submit" variant="destructive" disabled={cancel.isPending}>{cancel.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Ban className="w-4 h-4" />}{tx('Cancel the NCR')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
