'use client';

/**
 * Andon on the operator tablet: the call buttons, one per reason, and the
 * calls the person made with who answered them. Big touch targets; a call
 * carries the station, and the unit and step when the person is on one.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, Hand, Megaphone } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAction } from '@/lib/actions';
import { fmtAgo, rowsOf, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Mono } from '@/components/swg/ui';

interface Reason { id: string; code: string; name: string; nameAr?: string | null; kind: string }
export interface MyCall {
  id: string; status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED'; createdAt: string; acknowledgedAt: string | null; resolvedAt: string | null; note: string | null;
  station: { code: string; name: string; nameAr: string | null };
  reason: { code: string; name: string; nameAr: string | null };
  answeredBy: { name: string; nameAr: string | null } | null;
  panel: { id: string; serialNo: string } | null;
}

export function useAndonReasons() {
  return useQuery({
    queryKey: ['reasons', 'ANDON'],
    queryFn: () => api.get('/data/reason-codes', { params: { pageSize: 100, sort: 'code:asc' } }).then((d) => rowsOf<Reason>(d).filter((r) => r.kind === 'ANDON')),
    staleTime: 300_000,
  });
}

export function useMyCalls() {
  return useQuery({ queryKey: ['andon-mine'], queryFn: () => api.get<MyCall[]>('/production/andon/mine'), refetchInterval: 15_000 });
}

/** One big button per andon reason. Without a station the buttons say where to choose one. */
export function AndonButtons({ stationId, panelId, operationId, onDone }: { stationId: string | null | undefined; panelId?: string; operationId?: string; onDone?: () => void }) {
  const { tx, pick } = useTx();
  const qc = useQueryClient();
  const reasons = useAndonReasons();
  const call = useAction(
    (reasonCodeId: string) => api.post('/production/andon', { stationId, reasonCodeId, panelId, operationId }),
    { success: tx('Help is called. Your supervisor sees it now.'), onDone: () => { qc.invalidateQueries({ queryKey: ['andon-mine'] }); onDone?.(); } },
  );
  if (!stationId) return <div className="rounded-xl border border-dashed p-4 text-center text-muted-foreground">{tx('Choose your station first, so help knows where to come.')}</div>;
  return (
    <div className="grid gap-2.5 grid-cols-1 sm:grid-cols-2">
      {(reasons.data ?? []).map((r) => (
        <button key={r.id} type="button" disabled={call.isPending} onClick={() => call.mutate(r.id)}
          className="flex items-center gap-3 min-h-16 rounded-xl border-2 border-amber-500/40 bg-amber-500/5 px-4 py-3 text-start text-base font-semibold hover:bg-amber-500/15 active:scale-[0.98] disabled:opacity-50 transition">
          <Megaphone className="w-6 h-6 text-amber-600 shrink-0" />{pick(r)}
        </button>
      ))}
      {reasons.data && !reasons.data.length && <div className="text-sm text-muted-foreground">{tx('No andon reasons are set up. Ask your administrator.')}</div>}
    </div>
  );
}

/** The calls I made: open ones first, with who answered and since when. */
export function MyCalls({ calls, compact }: { calls: MyCall[]; compact?: boolean }) {
  const { tx, pick } = useTx();
  const qc = useQueryClient();
  const resolve = useAction((id: string) => api.post(`/production/andon/${id}/resolve`), { success: tx('Call closed'), onDone: () => qc.invalidateQueries({ queryKey: ['andon-mine'] }) });
  const since = (d: string | null) => (d && Date.now() - +new Date(d) < 60_000 ? tx('just now') : tx('{{t}} ago', { t: fmtAgo(d) }));
  const shown = compact ? calls.filter((c) => c.status !== 'RESOLVED') : calls;
  if (!shown.length) return compact ? null : <div className="rounded-xl border border-dashed p-4 text-center text-muted-foreground">{tx('You have not called for help today')}</div>;
  return (
    <ul className="space-y-2">
      {shown.map((c) => {
        const tone = c.status === 'OPEN' ? 'border-rose-500/50 bg-rose-500/5' : c.status === 'ACKNOWLEDGED' ? 'border-amber-500/50 bg-amber-500/5' : 'border-emerald-500/30';
        return (
          <li key={c.id} className={cn('rounded-xl border-2 px-4 py-3 flex flex-wrap items-center gap-3', tone)}>
            {c.status === 'OPEN' ? <Clock className="w-6 h-6 text-rose-600 shrink-0" /> : c.status === 'ACKNOWLEDGED' ? <Hand className="w-6 h-6 text-amber-600 shrink-0" /> : <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />}
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{pick(c.reason)} <span className="text-sm font-normal text-muted-foreground">· <Mono>{c.station.code}</Mono>{c.panel ? <> · <Mono>{c.panel.serialNo}</Mono></> : null}</span></div>
              <div className="text-sm text-muted-foreground">
                {c.status === 'OPEN'
                  ? tx('Waiting for someone to answer · called {{t}}', { t: since(c.createdAt) })
                  : c.status === 'ACKNOWLEDGED'
                    ? tx('{{name}} is coming · answered {{t}}', { name: c.answeredBy ? pick(c.answeredBy) : tx('Somebody'), t: since(c.acknowledgedAt) })
                    : tx('Solved {{t}}', { t: since(c.resolvedAt) })}
              </div>
            </div>
            {c.status !== 'RESOLVED' && (
              <button type="button" disabled={resolve.isPending} onClick={() => resolve.mutate(c.id)} className="h-12 px-4 rounded-xl border text-sm font-semibold hover:bg-accent active:scale-95 transition disabled:opacity-50">
                {tx('Problem solved')}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
