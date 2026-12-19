'use client';

/**
 * Offline mode of the operator tablet: the outbox is started, the screens
 * refresh when kept actions are sent, the service worker keeps the tablet's
 * pages and the data of the units opened, and a bar under the header says
 * what is going on: no network (work is kept), sending, or actions the server
 * did not accept, with the reason and Try again / Remove.
 */
import { useEffect, useMemo, useState } from 'react';
import { useQueryClient, type DefaultOptions } from '@tanstack/react-query';
import { AlertTriangle, CloudOff, Loader2, RotateCcw, Trash2 } from 'lucide-react';

import { useAuthStore } from '@/store/auth-store';
import { useToast } from '@/components/ui/use-toast';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { apiProblem, fmtDate, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { dropAction, onOutbox, retryAction, startOutbox, useOutbox, type QueuedAction } from '@/lib/offline/outbox';
import { KeepOfflineContext, useOnline } from '@/lib/offline/use-send';

/** The name of each kept action, as an English key of the tablet's language file. */
export const ACTION_LABEL: Record<QueuedAction['kind'], string> = {
  start: 'Start or resume the step', pause: 'Pause the step', complete: 'Complete the step', scan: 'Part scan', torque: 'Torque',
  checkpoint: 'Checkpoint', wiring: 'Wiring check', 'clock-in': 'Clock in', 'clock-out': 'Clock out',
};

const tabletDefaults = (d: DefaultOptions): DefaultOptions => ({ ...d, queries: { ...d.queries, networkMode: 'offlineFirst' }, mutations: { ...d.mutations, networkMode: 'always' } });

export function OfflineProvider({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { tx } = useTx();

  // On the tablet, queries ask even when the browser says it is offline (the service worker answers
  // from what it kept), and a button never waits for the network silently: the shop-floor actions are
  // kept by the outbox, anything else fails now and says so. Set before the screens below make their
  // queries; the desktop keeps the defaults.
  const [desktop] = useState(() => {
    const d = qc.getDefaultOptions();
    qc.setDefaultOptions(tabletDefaults(d));
    return d;
  });
  useEffect(() => {
    qc.setDefaultOptions(tabletDefaults(desktop));
    return () => qc.setDefaultOptions(desktop);
  }, [qc, desktop]);
  useEffect(() => startOutbox(), []);
  useEffect(() => onOutbox((e) => {
    void qc.invalidateQueries({ refetchType: 'active' });
    if (e.type === 'refused') toast({ title: tx('An action kept on the tablet was not accepted'), description: tx(ACTION_LABEL[e.item.kind]), variant: 'destructive' });
  }), [qc, toast, tx]);

  // The service worker keeps the tablet's pages, their scripts and the data last read, for a reload without network.
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    const keepThisPage = (sw: ServiceWorker | null) => {
      const urls = [location.pathname, ...performance.getEntriesByType('resource').map((r) => r.name).filter((u) => u.startsWith(`${location.origin}/_next/static/`))];
      sw?.postMessage({ type: 'keep', urls });
    };
    navigator.serviceWorker.register('/sw.js', { scope: '/' })
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => keepThisPage(reg.active))
      .catch(() => { /* no https, or a browser without service workers: the outbox still works */ });
  }, []);

  return <KeepOfflineContext.Provider value>{children}</KeepOfflineContext.Provider>;
}

export function OfflineBar() {
  const { tx } = useTx();
  const online = useOnline();
  const userId = useAuthStore((s) => s.user?.id);
  const all = useOutbox((s) => s.items);
  const mine = useMemo(() => all.filter((i) => i.userId === userId), [all, userId]);
  const waiting = mine.filter((i) => i.state !== 'refused');
  const refused = mine.filter((i) => i.state === 'refused');
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!refused.length) setOpen(false); }, [refused.length]);

  if (online && !waiting.length && !refused.length) return null;
  return (
    <>
      <div role="status" data-testid="offline-bar" className="shrink-0 border-b">
        {!online && (
          <div className="flex items-center gap-3 px-4 sm:px-6 py-2.5 bg-amber-500/15 text-amber-900 dark:text-amber-200">
            <CloudOff className="w-5 h-5 shrink-0" />
            <span className="font-semibold">{tx('No network')}</span>
            <span className="text-sm">{tx('Keep working: what you do is kept on this tablet and sent when the network returns.')}</span>
            {waiting.length > 0 && <span className="ms-auto text-sm font-semibold tabular-nums" data-testid="offline-waiting">{tx('{{n}} waiting to send', { n: waiting.length })}</span>}
          </div>
        )}
        {online && waiting.length > 0 && (
          <div className="flex items-center gap-3 px-4 sm:px-6 py-2.5 bg-sky-500/10 text-sky-900 dark:text-sky-200">
            <Loader2 className="w-5 h-5 shrink-0 animate-spin" />
            <span className="font-semibold" data-testid="offline-sending">{tx('Sending {{n}} kept actions', { n: waiting.length })}</span>
          </div>
        )}
        {refused.length > 0 && (
          <button type="button" onClick={() => setOpen(true)} className="w-full flex items-center gap-3 px-4 sm:px-6 py-2.5 bg-rose-500/10 text-rose-800 dark:text-rose-200 text-start">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <span className="font-semibold" data-testid="offline-refused">{tx('{{n}} kept actions were not accepted', { n: refused.length })}</span>
            <span className="ms-auto text-sm underline">{tx('See why')}</span>
          </button>
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle className="text-xl">{tx('Not accepted by the server')}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground -mt-2">{tx('These were done on the tablet without network. When they were sent, the server refused them for the reason shown. Fix the cause and try again, or remove the action.')}</p>
          <ul className="space-y-2.5 max-h-[60vh] overflow-auto">
            {refused.map((a) => <RefusedRow key={a.id} a={a} />)}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}

function RefusedRow({ a }: { a: QueuedAction }) {
  const { tx } = useTx();
  const p = apiProblem({ response: { status: a.refusal?.status ?? 0, data: a.refusal?.data ?? {} } });
  return (
    <li className="rounded-xl border-2 border-rose-500/30 px-4 py-3" data-testid="refused-action">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-semibold">{tx(ACTION_LABEL[a.kind])}</span>
        {a.where && <span className="font-mono text-sm"><bdi>{a.where}</bdi></span>}
        <span className="text-xs text-muted-foreground">{fmtDate(a.at, true)}</span>
      </div>
      <div className="mt-1.5 text-base text-rose-700 dark:text-rose-300" dir="auto">{tx(p.message)}</div>
      {p.problems.length > 0 && <ul className="mt-1 list-disc ps-5 text-sm" dir="auto">{p.problems.map((x) => <li key={x}>{tx(x)}</li>)}</ul>}
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => retryAction(a.id)} className={cn('h-11 px-4 rounded-xl border-2 flex items-center gap-2 text-sm font-semibold hover:bg-accent')}><RotateCcw className="w-4 h-4" />{tx('Try again')}</button>
        <button type="button" onClick={() => dropAction(a.id)} className="h-11 px-4 rounded-xl border-2 flex items-center gap-2 text-sm font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/10"><Trash2 className="w-4 h-4" />{tx('Remove')}</button>
      </div>
    </li>
  );
}
