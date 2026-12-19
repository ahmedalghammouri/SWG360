'use client';

/**
 * Operator pre-check before a step starts (client steps OP-01..OP-05): review the
 * current drawings and work instructions, verify the calibrated tools in hand,
 * and acknowledge the mandatory safety notices for the department. SWG360 blocks
 * the start until all three are done for this shift.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, FileText, HardHat, ShieldCheck, Wrench, XCircle } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAction } from '@/lib/actions';
import { fmtDate, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Mono, Section, StatusPill } from '@/components/swg/ui';

type Any = Record<string, any>;
type Target = { panelId?: string; operationId?: string; cwoId?: string };

export function Precheck({ target, compact }: { target: Target; compact?: boolean }) {
  const { tx, pick } = useTx();
  const key = JSON.stringify(target);
  const q = useQuery({ queryKey: ['precheck', key], queryFn: () => api.get<Any>('/floor/precheck', { params: target }) });
  const [picked, setPicked] = useState<string[] | null>(null);
  const docs = useAction(() => api.post('/floor/precheck/docs', target), { success: tx('Documents reviewed') });
  const tools = useAction((ids: string[]) => api.post('/floor/precheck/tools', { ...target, toolIds: ids }), { success: tx('Tools verified') });
  const safety = useAction((ids: string[]) => api.post('/floor/precheck/safety', { ...target, noticeIds: ids }), { success: tx('Safety notices acknowledged') });

  const d = q.data;
  if (!d) return null;
  const pc: Any = d.precheck ?? {};
  const okTools: Any[] = (d.tools ?? []).filter((t: Any) => t.ok);
  const sel = picked ?? okTools.slice(0, 3).map((t) => t.id);
  const pending: Any[] = (d.notices ?? []).filter((n: Any) => n.mandatory && !n.acknowledged);
  const Step = ({ done, icon: Icon, title, children }: { done: boolean; icon: React.ElementType; title: string; children: React.ReactNode }) => (
    <div className={cn('rounded-lg border p-3', done ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-amber-500/30 bg-amber-500/5')}>
      <div className="flex items-center gap-2 text-sm font-medium mb-2">
        {done ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <Icon className="w-4 h-4 text-amber-600" />}{title}
      </div>
      {children}
    </div>
  );

  return (
    <Section icon={ShieldCheck} title={tx('Before you start')} subtitle={d.ready ? tx('Pre-check complete for this shift') : undefined}
      info={d.ready ? undefined : tx('Review documents, verify tools and acknowledge safety notices')}
      actions={<StatusPill status={d.ready ? 'PASS' : 'PENDING'} label={d.ready ? tx('Ready') : tx('Not ready')} />}>
      <div className={cn('grid gap-3', compact ? 'grid-cols-1' : 'lg:grid-cols-3')}>
        <Step done={!!pc.docsReviewedAt} icon={FileText} title={tx('Drawings and work instructions')}>
          <ul className="space-y-1 text-xs mb-2">
            {(d.docs ?? []).map((x: Any, i: number) => <li key={i} className="flex justify-between gap-2"><span className="truncate">{tx(x.title)}</span><span className="text-muted-foreground shrink-0">{tx('rev')} {x.revision ?? '—'}</span></li>)}
            {!d.docs?.length && <li className="text-muted-foreground">{tx('No document linked')}</li>}
          </ul>
          {pc.docsReviewedAt ? <div className="text-[11px] text-muted-foreground">{tx('Reviewed')} {fmtDate(pc.docsReviewedAt, true)}</div>
            : <Button size="sm" onClick={() => docs.mutate()} disabled={docs.isPending}>{tx('I reviewed the current revision')}</Button>}
        </Step>
        <Step done={!!pc.toolsVerifiedAt} icon={Wrench} title={tx('Calibrated tools')}>
          <ul className="space-y-1 text-xs mb-2 max-h-36 overflow-y-auto">
            {(d.tools ?? []).map((t: Any) => (
              <li key={t.id} className="flex items-center justify-between gap-2">
                <label className={cn('flex items-center gap-2 min-w-0', !t.ok && 'opacity-60')}>
                  <input type="checkbox" disabled={!t.ok || !!pc.toolsVerifiedAt} checked={sel.includes(t.id)} onChange={(e) => setPicked(e.target.checked ? [...sel, t.id] : sel.filter((x) => x !== t.id))} />
                  <Mono>{t.assetNo}</Mono><span className="truncate">{t.name}</span>
                </label>
                {t.ok ? <span className="text-muted-foreground shrink-0">{fmtDate(t.calibrationDue)}</span> : <span className="flex items-center gap-1 text-rose-600 shrink-0"><XCircle className="w-3 h-3" />{tx('Calibration expired')}</span>}
              </li>
            ))}
          </ul>
          {pc.toolsVerifiedAt ? <div className="text-[11px] text-muted-foreground">{tx('Verified')} {fmtDate(pc.toolsVerifiedAt, true)}</div>
            : !(d.tools ?? []).length
              ? <><div className="text-[11px] text-muted-foreground">{tx('No calibrated tool is registered for this work')}</div><Button size="sm" onClick={() => tools.mutate([])} disabled={tools.isPending}>{tx('No tool needed')}</Button></>
              : <Button size="sm" onClick={() => tools.mutate(sel)} disabled={!sel.length || tools.isPending}>{tx('Verify {{n}} tool(s)', { n: sel.length })}</Button>}
        </Step>
        <Step done={!pending.length && !!pc.safetyAckAt} icon={HardHat} title={tx('Safety notices')}>
          <ul className="space-y-1.5 text-xs mb-2 max-h-36 overflow-y-auto">
            {(d.notices ?? []).map((n: Any) => (
              <li key={n.id}><div className="flex items-center gap-1.5 font-medium">{n.acknowledged ? <CheckCircle2 className="w-3 h-3 text-emerald-600" /> : <HardHat className="w-3 h-3 text-amber-600" />}<Mono>{n.code}</Mono> {pick(n, 'title')}</div>
                {!compact && <div className="text-muted-foreground ms-4">{pick(n, 'body')}</div>}</li>
            ))}
          </ul>
          {pending.length ? <Button size="sm" onClick={() => safety.mutate(pending.map((n) => n.id))} disabled={safety.isPending}>{tx('Acknowledge {{n}} notice(s)', { n: pending.length })}</Button>
            : <div className="text-[11px] text-muted-foreground">{tx('All mandatory notices acknowledged')}</div>}
        </Step>
      </div>
    </Section>
  );
}
