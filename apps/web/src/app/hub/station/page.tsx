'use client';

/**
 * The station on the operator tablet: choose the station this tablet stands at
 * (remembered on the device), see the work waiting there, scan a unit to open
 * its step, and call for help, with the calls already made and who answered.
 */
import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Eye, Flame, Loader2, Lock, MapPin, Megaphone, MonitorSmartphone, PauseOctagon, ScanLine, Users } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useStationChoice } from '@/lib/station';
import { apiProblem, fmtAgo, rowsOf, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Mono, StatusPill } from '@/components/swg/ui';
import { AndonButtons, MyCalls, useMyCalls } from '@/components/swg/andon';

interface StationRow { id: string; code: string; name: string; nameAr?: string; type: string; areaId: string; isActive?: boolean }
interface QueueOp {
  id: string; opNo: number; name: string; nameAr?: string; status: string; startedAt?: string;
  panel: { id: string; serialNo: string; tag: string; status: string; productionOrder: { orderNo: string; priority: number; plannedEnd?: string }; holds: Array<{ holdNo: string }> };
  stage: { code: string; name: string; nameAr?: string; color?: string }; performedBy?: { name: string; nameAr?: string | null } | null;
  /** where and when the plan puts the step: here or at another station of the same kind, held by the approved day plan or not */
  plan?: { start: string | null; end: string | null; station: { id: string; code: string } | null; here: boolean; fixed: boolean; held: boolean; late: boolean };
  assignee?: { name: string; nameAr?: string | null } | null;
  team?: { name: string } | null;
}

export default function TabletStationPage() {
  return <Suspense><StationScreen /></Suspense>;
}

function StationScreen() {
  const { tx, pick } = useTx();
  const router = useRouter();
  const search = useSearchParams();
  const can = useAuthStore((s) => s.hasPermission);
  const { stationId, choose } = useStationChoice();
  const [choosing, setChoosing] = useState(false);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const andonRef = useRef<HTMLDivElement>(null);

  const stations = useQuery({ queryKey: ['stations'], queryFn: () => api.get('/data/stations', { params: { pageSize: 200, sort: 'code:asc' } }).then((d) => rowsOf<StationRow>(d)) });
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api.get('/data/areas', { params: { pageSize: 100, sort: 'code:asc' } }).then((d) => rowsOf<{ id: string; code: string; name: string; nameAr?: string }>(d)) });
  // ?station=CODE opens another station's screen (from the twin, in a new tab) without changing the one this device stands at
  const shown = search.get('station');
  const mirror = shown ? stations.data?.find((s) => s.code === shown || s.id === shown) : undefined;
  const station = mirror ?? stations.data?.find((s) => s.id === stationId);
  const queue = useQuery({ queryKey: ['queue', stationId], queryFn: () => api.get<{ queue: QueueOp[] }>(`/production/stations/${stationId}/queue`), enabled: !!station, refetchInterval: 15_000 });
  const calls = useMyCalls();

  const wantsHelp = search.get('andon') === '1';
  useEffect(() => { if (wantsHelp && station) andonRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [wantsHelp, station]);

  const open = async (e: React.FormEvent) => {
    e.preventDefault();
    const c = code.trim();
    if (!c) return;
    setBusy(true); setErr('');
    try {
      const r = await api.get<{ kind: string; id: string; label: string }>('/trace/resolve', { params: { code: c } });
      if (r.kind === 'panel') router.push(`/hub/unit/${r.id}`);
      else setErr(tx('{{c}} is a part or lot, not a unit. Scan the unit label.', { c: r.label ?? c }));
    } catch (x) { setErr(apiProblem(x).message); } finally { setBusy(false); setCode(''); }
  };

  if (stations.isLoading) return <div className="py-24 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-muted-foreground" /></div>;

  if (!station || (choosing && !mirror)) {
    return (
      <div className="mx-auto max-w-6xl p-4 sm:p-6 space-y-4">
        <div>
          <h1 className="text-2xl font-bold">{tx('Which station is this tablet at?')}</h1>
          <p className="text-muted-foreground">{tx('Tap your station. The tablet remembers it.')}</p>
        </div>
        {(areas.data ?? []).map((a) => {
          const list = (stations.data ?? []).filter((s) => s.areaId === a.id && s.isActive !== false);
          if (!list.length) return null;
          return (
            <div key={a.id} className="rounded-2xl border bg-card p-4 shadow-sm">
              <div className="flex items-center gap-2 font-semibold mb-3"><MapPin className="w-5 h-5 text-brand-600" /><Mono>{a.code}</Mono> · {pick(a)}</div>
              <div className="grid gap-2.5 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
                {list.map((s) => (
                  <button key={s.id} type="button" onClick={() => { choose(s.id); setChoosing(false); }}
                    className={cn('min-h-20 rounded-xl border-2 px-4 py-3 text-start hover:border-brand-500 hover:bg-brand-500/5 active:scale-[0.98] transition', s.id === stationId && 'border-brand-500 bg-brand-500/10')}>
                    <Mono className="text-lg font-bold">{s.code}</Mono>
                    <div className="text-sm text-muted-foreground">{pick(s)}</div>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
        {station && <button type="button" onClick={() => setChoosing(false)} className="h-12 px-5 rounded-xl border font-semibold hover:bg-accent">{tx('Keep {{code}}', { code: station.code })}</button>}
      </div>
    );
  }

  const all = queue.data?.queue ?? [];
  const ops = all.filter((o) => o.plan?.here !== false);
  const elsewhere = all.filter((o) => o.plan?.here === false);
  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-sm text-muted-foreground">{tx('Station')}</div>
          <h1 className="text-2xl sm:text-3xl font-bold"><Mono>{station.code}</Mono> · {pick(station)}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/hmi/station/${encodeURIComponent(station.code)}`} target="_blank" rel="noopener" className="h-12 px-4 rounded-xl border text-sm font-semibold hover:bg-accent active:scale-95 transition inline-flex items-center gap-2"><MonitorSmartphone className="w-5 h-5" />{tx('Station screen (HMI)')}</a>
          {mirror ? (
            <button type="button" onClick={() => router.replace('/hub/station')} className="h-12 px-5 rounded-xl border text-sm font-semibold hover:bg-accent active:scale-95 transition">{tx('Back to this tablet\'s station')}</button>
          ) : (
            <button type="button" onClick={() => setChoosing(true)} className="h-12 px-5 rounded-xl border text-sm font-semibold hover:bg-accent active:scale-95 transition">{tx('Change station')}</button>
          )}
        </div>
      </div>
      {mirror && mirror.id !== stationId && (
        <div className="rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-2.5 text-sm text-sky-800 dark:text-sky-300 flex items-center gap-2">
          <Eye className="w-4 h-4 shrink-0" />{tx('You are looking at the tablet of {{code}}. The station this device stands at is not changed.', { code: mirror.code })}
        </div>
      )}

      <form onSubmit={open} className="rounded-2xl border-2 border-brand-500/40 bg-card p-3 sm:p-4 flex gap-3 items-center shadow-sm">
        <ScanLine className="w-8 h-8 text-brand-600 shrink-0" />
        <input value={code} onChange={(e) => setCode(e.target.value)} autoFocus={!wantsHelp} placeholder={tx('Scan or type the unit, cell or customer tag')}
          className="flex-1 min-w-0 h-14 bg-transparent text-xl font-mono placeholder:font-sans placeholder:text-base outline-none" />
        <button type="submit" disabled={busy || !code.trim()} className="h-14 px-6 rounded-xl bg-brand-600 text-white text-lg font-semibold disabled:opacity-50 active:scale-95 transition">
          {busy ? <Loader2 className="w-6 h-6 animate-spin" /> : tx('Open', { context: 'action' })}
        </button>
      </form>
      {err && <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-rose-700 dark:text-rose-300">{err}</div>}

      {station.type === 'BUSBAR' && can('copper:execute') && (
        <Link href="/station/copper" className="flex items-center gap-3 rounded-2xl border bg-card p-4 shadow-sm hover:bg-muted/40 active:scale-[0.99] transition">
          <Flame className="w-7 h-7 text-amber-700" /><div className="flex-1"><div className="font-semibold">{tx('Open copper work orders')}</div><div className="text-sm text-muted-foreground">{tx('Busbar cutting, punching, bending, plating and finishing for the copper work orders')}</div></div>
          <ChevronRight className="w-5 h-5 rtl:rotate-180 text-muted-foreground" />
        </Link>
      )}

      <div className="grid gap-5 lg:grid-cols-5 items-start">
        <div className="lg:col-span-3 rounded-2xl border bg-card p-4 shadow-sm">
          <div className="font-semibold">{tx('Work waiting at this station')}</div>
          <div className="text-sm text-muted-foreground">{tx('Running steps first, then the steps planned here in the order of the plan')}</div>
          {queue.isLoading ? <div className="py-8 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div> : !ops.length ? (
            <div className="mt-3 rounded-xl border border-dashed p-6 text-center text-muted-foreground">{tx('Nothing waiting at this station')}</div>
          ) : (
            <ul className="mt-3 space-y-2">
              {ops.map((o) => <QueueRow key={o.id} o={o} />)}
            </ul>
          )}
          {!!elsewhere.length && (
            <details className="mt-4">
              <summary className="cursor-pointer text-sm text-muted-foreground">{tx('Also possible here: {{n}} steps the plan puts at another station', { n: elsewhere.length })}</summary>
              <ul className="mt-2 space-y-2 opacity-80">{elsewhere.map((o) => <QueueRow key={o.id} o={o} />)}</ul>
            </details>
          )}
        </div>

        <div ref={andonRef} className={cn('lg:col-span-2 rounded-2xl border bg-card p-4 shadow-sm space-y-4 scroll-mt-4', wantsHelp && 'ring-2 ring-amber-500/60')}>
          <div>
            <div className="flex items-center gap-2 font-semibold"><Megaphone className="w-5 h-5 text-amber-600" />{tx('Call for help (andon)')}</div>
            <div className="text-sm text-muted-foreground">{tx('Your supervisor is told at once. If nobody answers in 15 minutes, the managers are told too.')}</div>
          </div>
          <AndonButtons stationId={station.id} />
          <div>
            <div className="text-sm font-semibold mb-2">{tx('My calls')}</div>
            {calls.data ? <MyCalls calls={calls.data} /> : <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />}
          </div>
        </div>
      </div>
    </div>
  );
}

/** One step waiting at the station: the unit, the step, when the plan wants it and who it is given to. */
function QueueRow({ o }: { o: QueueOp }) {
  const { tx, pick } = useTx();
  const held = o.panel.holds.length > 0;
  const at = o.plan?.start ? new Date(o.plan.start) : null;
  const when = at ? at.toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }) : null;
  return (
    <li>
      <Link href={`/hub/unit/${o.panel.id}?op=${o.id}`} className={cn('flex items-center gap-3 rounded-xl border-2 px-4 py-3 min-h-[76px] hover:bg-muted/40 active:scale-[0.99] transition', held && 'border-rose-500/40')}>
        <span className="w-1.5 self-stretch rounded-full" style={{ background: o.stage.color ?? '#1f8a5c' }} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap"><Mono className="text-lg font-bold">{o.panel.serialNo}</Mono><span className="text-sm text-muted-foreground">{o.panel.tag} · {o.panel.productionOrder.orderNo}</span></div>
          <div className="text-base"><span className="font-mono text-sm text-muted-foreground">{o.opNo}</span> {pick(o)}</div>
          <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-2">
            {o.status !== 'IN_PROGRESS' && o.status !== 'PAUSED' && when && <span className={cn('tabular-nums', o.plan?.late && 'text-amber-600')}>{tx('Planned {{when}}', { when })}</span>}
            {o.plan?.held && <span className="inline-flex items-center gap-1 text-emerald-700"><Lock className="w-3 h-3" />{tx('Held here by the day plan')}</span>}
            {o.plan && !o.plan.here && o.plan.station && <span>{tx('Planned at {{code}}', { code: o.plan.station.code })}</span>}
            {o.assignee ? <span>{tx('Given to {{name}}', { name: pick(o.assignee) })}</span> : o.team ? <span className="inline-flex items-center gap-1"><Users className="w-3 h-3" />{tx('Given to the team {{team}}', { team: tx(o.team.name) })}</span> : null}
          </div>
        </div>
        <div className="text-end shrink-0">
          {held ? <span className="inline-flex items-center gap-1 text-sm font-semibold text-rose-600"><PauseOctagon className="w-4 h-4" />{tx('On hold')}</span> : <StatusPill status={o.status} className="text-xs" />}
          {o.performedBy && <div className="text-xs text-muted-foreground mt-1">{pick(o.performedBy)} · {fmtAgo(o.startedAt)}</div>}
        </div>
        <ChevronRight className="w-5 h-5 text-muted-foreground rtl:rotate-180" />
      </Link>
    </li>
  );
}
