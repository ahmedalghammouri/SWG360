'use client';

import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, Cpu, Factory, Loader2, ShieldCheck, Zap } from 'lucide-react';

import { api } from '@/services/api.client';
import { apiProblem, fmtDate, useTx } from '@/lib/swg';

type Any = Record<string, any>;

/**
 * Public digital passport behind the nameplate QR: what this assembly is, how it
 * is rated, which devices are in it and its test certificate. No sign-in.
 */
export default function PassportPage() {
  const { token } = useParams<{ token: string }>();
  const { tx, lang } = useTx();
  const q = useQuery({ queryKey: ['passport', token], queryFn: () => api.get<{ token: string; publishedAt: string; data: Any }>(`/passport/${token}`), retry: false });

  if (q.isLoading) return <div className="min-h-screen grid place-items-center"><Loader2 className="w-6 h-6 animate-spin text-brand-600" /></div>;
  if (q.error || !q.data) {
    return (
      <div className="min-h-screen grid place-items-center p-6 text-center">
        <div><ShieldCheck className="w-10 h-10 mx-auto text-muted-foreground" /><h1 className="mt-3 font-semibold">{tx('Passport not found')}</h1><p className="text-sm text-muted-foreground mt-1">{apiProblem(q.error).message}</p></div>
      </div>
    );
  }
  const d = q.data.data;
  const fact = (k: string, v: React.ReactNode) => (
    <div className="rounded-xl bg-white/5 border border-white/10 p-3"><div className="text-[11px] uppercase tracking-wider text-emerald-100/60">{k}</div><div className="font-semibold mt-0.5">{v ?? '—'}</div></div>
  );

  return (
    <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="min-h-screen bg-[#06251a] text-white">
      <div className="max-w-2xl mx-auto px-5 py-8">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#f5b800] grid place-items-center font-black text-[#0b5134] text-xs">SWG</div>
          <div><div className="font-bold">{tx('Digital product passport')}</div><div className="text-xs text-emerald-100/70">{d.manufacturer}</div></div>
        </div>

        <div className="mt-6 rounded-2xl bg-gradient-to-br from-[#0b5134] to-[#083b26] border border-emerald-400/20 p-6 shadow-xl">
          <div className="flex items-center gap-2 text-emerald-300 text-sm font-medium"><BadgeCheck className="w-4 h-4" />{tx('Tested and released')} · {fmtDate(d.releasedAt)}</div>
          <h1 className="mt-2 text-3xl font-bold font-mono"><bdi>{d.serialNo}</bdi></h1>
          <div className="text-emerald-100/80">{d.tag} · {d.family}</div>
          <div className="mt-1 text-sm text-emerald-100/60">{d.project}</div>
          <div className="text-sm text-emerald-100/60">{d.customer}</div>
        </div>

        <h2 className="mt-7 mb-2 flex items-center gap-2 font-semibold"><Zap className="w-4 h-4 text-[#f5b800]" />{tx('Ratings')}</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {fact(tx('Rated current'), `${d.ratedCurrentA} A`)}
          {fact(tx('Short-circuit'), `${d.shortCircuitKa} kA`)}
          {fact(tx('Voltage'), d.ratedVoltageV ? `${d.ratedVoltageV} V` : '400 V')}
          {fact(tx('Protection'), d.ipRating)}
          {fact(tx('Form'), d.formOfSeparation)}
          {fact(tx('Standard'), d.standard)}
        </div>

        <h2 className="mt-7 mb-2 flex items-center gap-2 font-semibold"><ShieldCheck className="w-4 h-4 text-[#f5b800]" />{tx('Routine verification')}</h2>
        <div className="grid grid-cols-2 gap-2">
          {fact(tx('Test certificate'), <bdi className="font-mono">{d.testCertificate}</bdi>)}
          {fact(tx('Tested'), fmtDate(d.testedAt))}
        </div>

        <h2 className="mt-7 mb-2 flex items-center gap-2 font-semibold"><Cpu className="w-4 h-4 text-[#f5b800]" />{tx('Main devices')} · {d.devices?.length ?? 0}</h2>
        <div className="rounded-xl border border-white/10 divide-y divide-white/10 overflow-hidden">
          {(d.devices ?? []).map((x: Any, i: number) => (
            <div key={i} className="flex items-center justify-between gap-3 px-3 py-2.5 bg-white/[0.03]">
              <div className="min-w-0"><div className="text-sm font-medium truncate">{x.description}</div><div className="text-xs text-emerald-100/60">{x.manufacturer} · <bdi className="font-mono">{x.item}</bdi></div></div>
              <div className="text-end shrink-0"><div className="font-mono text-xs"><bdi>{x.serial}</bdi></div><div className="text-[11px] text-emerald-100/60 font-mono">{x.position}</div></div>
            </div>
          ))}
        </div>

        <div className="mt-8 flex items-center gap-2 text-xs text-emerald-100/50"><Factory className="w-3.5 h-3.5" />{tx('Published')} {fmtDate(q.data.publishedAt, true)} · SWG360 · Industry360</div>
      </div>
    </div>
  );
}
