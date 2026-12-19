'use client';

/**
 * Raise an engineering change from an order, a unit or a document. The change
 * covers the panel type (order line) the source belongs to; the dialog shows
 * which orders it reaches and how many of their units are already in work.
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { GitPullRequest, Loader2 } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAction } from '@/lib/actions';
import { humanize, useTx } from '@/lib/swg';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { SelectMenu } from '@/components/ui/select-menu';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/swg/form-bits';
import { Mono, StatusPill } from '@/components/swg/ui';
import { ApiRefusal } from '@/components/swg/refusal';
import type { Ecn, EcnForm } from './types';

export interface EcnFrom { orderId?: string; panelId?: string; documentId?: string }

export function RaiseEcnDialog({ from, onClose }: { from?: EcnFrom | null; onClose: () => void }) {
  const { tx, pick } = useTx();
  const router = useRouter();
  const [orderId, setOrderId] = useState(from?.orderId ?? '');
  const given = from?.panelId || from?.documentId ? from : null;
  const params = given ?? (orderId ? { orderId } : {});
  const form = useQuery({ queryKey: ['ecn-form', params], queryFn: () => api.get<EcnForm>('/engineering/ecn/form', { params }) });
  const [title, setTitle] = useState('');
  const [reason, setReason] = useState('');
  const [instruction, setInstruction] = useState('');
  const [tried, setTried] = useState(false);
  const src = form.data?.source ?? null;
  const raise = useAction(
    () => api.post<Ecn>('/engineering/ecn', { ...params, title: title.trim(), reason: reason.trim(), instruction: instruction.trim() || undefined }),
    { quiet: true, success: (r) => tx('{{ecn}} raised', { ecn: r.ecnNo }), onDone: (r) => { onClose(); router.push(`/engineering/ecn/${r.id}`); } },
  );
  const ok = !!title.trim() && !!reason.trim() && !!src;
  const started = src?.orders.reduce((n, o) => n + o.started, 0) ?? 0;

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !raise.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-2xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><GitPullRequest className="w-5 h-5 text-fuchsia-600" />{tx('Raise an engineering change')}</DialogTitle>
          <DialogDescription>{tx('A design change to a panel type that is planned or on the floor. Engineering reviews what it does to every order and unit, approves it with the PIN, and only then does the floor work to the new revision.')}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setTried(true); if (ok) raise.mutate(); }}>
          {!given && (
            <Field label={tx('Order it is raised from')} required error={tried && !orderId ? tx('Pick the order the change affects') : null}>
              <SelectMenu fullWidth size="md" value={orderId} onValueChange={setOrderId} placeholder={tx('Pick an order')}
                options={(form.data?.orders ?? []).map((o) => ({ value: o.id, text: `${o.orderNo} ${o.tag}`, label: <span><bdi className="font-mono text-[13px]">{o.orderNo}</bdi> <span className="text-xs text-muted-foreground"><bdi>{o.tag}</bdi> · {tx(humanize(o.status))}</span></span> }))} />
            </Field>
          )}
          {form.isLoading && <div className="flex justify-center py-2"><Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /></div>}
          <ApiRefusal error={form.error} />
          {src && (
            <div className="rounded-lg border bg-muted/30 px-3 py-2.5 text-sm space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">{tx('Panel type')}</span><bdi className="font-medium">{src.line.tag}</bdi>
                {src.line.project && <span className="text-xs text-muted-foreground">· {src.line.project.code} {pick(src.line.project)}</span>}
                {given && <span className="text-xs text-muted-foreground">· {tx('raised from')} <Mono>{src.label}</Mono></span>}
              </div>
              <div className="text-xs text-muted-foreground">
                {src.orders.length ? tx('Reaches {{n}} open order(s); {{s}} unit(s) already in work.', { n: src.orders.length, s: started }) : tx('No open order of this panel type yet.')}
              </div>
              {!!src.orders.length && (
                <div className="flex flex-wrap gap-1.5">{src.orders.map((o) => <span key={o.id} className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-0.5 text-xs"><Mono className="text-xs">{o.orderNo}</Mono><StatusPill status={o.status} /></span>)}</div>
              )}
            </div>
          )}
          <Field label={tx('What changes')} required error={tried && !title.trim() ? tx('Say what changes') : null}>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} dir="auto" placeholder={tx('e.g. Outgoing feeder Q3 from 160 A to 250 A frame')} />
          </Field>
          <Field label={tx('Why')} required error={tried && !reason.trim() ? tx('Say why the design changes') : null}>
            <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} dir="auto" placeholder={tx('Customer comment, consultant revision, design error, obsolete part')} />
          </Field>
          <Field label={tx('Instruction for units already built')} hint={tx('Becomes the rework instruction of every unit to be reworked')}>
            <Textarea rows={2} value={instruction} onChange={(e) => setInstruction(e.target.value)} maxLength={2000} dir="auto" placeholder={tx('What the floor does on a unit already built')} />
          </Field>
          <ApiRefusal error={raise.error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={raise.isPending}>{tx('Cancel')}</Button>
            <Button type="submit" disabled={raise.isPending || (tried && !ok)}>{raise.isPending && <Loader2 className="w-4 h-4 animate-spin" />}{tx('Raise and review the impact')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
