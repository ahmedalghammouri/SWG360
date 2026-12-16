'use client';

/**
 * Records kept on the unit while it is built (client steps PX-02/PX-16/PX-19 for
 * CTs, DA-02/PX-21/PX-22 for name plates, and snags found on the way): CT
 * position, ratio, tag, polarity and wiring with second-person verification;
 * name plates installed and verified against the schedule; snags by department.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, CircleAlert, Plus, Tags, Zap } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { fmtDate, rowsOf, useTx } from '@/lib/swg';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SelectMenu } from '@/components/ui/select-menu';
import { Mono, Section, StatusPill } from '@/components/swg/ui';

type Any = Record<string, any>;
const DEPTS = ['MECHANICAL', 'ELECTRICAL', 'COPPER', 'QUALITY'];
const human = (s?: string | null) => (s ?? '').replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

export function UnitRecords({ panelId, operationId }: { panelId: string; operationId?: string }) {
  const { tx } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const exec = has('production:execute');
  const cts = useQuery({ queryKey: ['cts', panelId], queryFn: () => api.get('/data/ct-records', { params: { panelId, pageSize: 50, sort: 'position:asc' } }).then((d) => rowsOf<Any>(d)) });
  const plates = useQuery({ queryKey: ['nameplates', panelId], queryFn: () => api.get<Any[]>(`/floor/panels/${panelId}/nameplates`) });
  const snags = useQuery({ queryKey: ['snags', panelId], queryFn: () => api.get('/data/snag-items', { params: { panelId, pageSize: 50, sort: 'createdAt:desc' } }).then((d) => rowsOf<Any>(d)) });

  const [ct, setCt] = useState({ code: '', position: '', ratio: '600/1', accuracyClass: '5P20' });
  const [snag, setSnag] = useState({ description: '', department: 'ELECTRICAL', category: 'B' });
  const addCt = useAction(() => api.post(`/floor/panels/${panelId}/ct`, { code: ct.code || undefined, position: ct.position, ratio: ct.ratio, accuracyClass: ct.accuracyClass }), { success: tx('CT recorded'), onDone: () => setCt({ ...ct, code: '', position: '' }) });
  const wireCt = useAction((v: Any) => api.post(`/floor/panels/${panelId}/ct`, { id: v.id, position: v.position, ratio: v.ratio, idLabel: v.idLabel ?? `${v.position}`, polarityOk: true, spacingOk: true, wired: true }), { success: tx('CT wiring recorded') });
  const verifyCt = useAction((v: { id: string; result: 'PASS' | 'FAIL' }) => api.post(`/floor/ct/${v.id}/verify`, { result: v.result }), { success: tx('CT verified') });
  const plate = useAction((v: { id: string; action: 'INSTALL' | 'VERIFY' }) => api.post(`/floor/nameplates/${v.id}`, { action: v.action, panelId, result: v.action === 'VERIFY' ? 'PASS' : undefined }), { success: tx('Name plate updated') });
  const addSnag = useAction(() => api.post('/floor/snags', { panelId, operationId, ...snag }), { success: tx('Snag raised'), onDone: () => setSnag({ ...snag, description: '' }) });
  const closeSnag = useAction((id: string) => api.post(`/floor/snags/${id}/close`), { success: tx('Snag closed') });

  return (
    <>
      <Section title={tx('Current transformers')} icon={Zap} subtitle={tx('Each CT carries a unique warehouse tag; polarity and wiring are verified by a second person')}>
        <ul className="space-y-1.5 text-sm">
          {(cts.data ?? []).map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2">
              <span><Mono className="font-semibold">{c.position}</Mono> {c.ratio} {c.accuracyClass && <span className="text-xs text-muted-foreground">{c.accuracyClass}</span>}{c.idLabel && <span className="text-xs text-muted-foreground"> · {c.idLabel}</span>}</span>
              <span className="flex items-center gap-1.5">
                {c.wiredAt ? <StatusPill status={c.result} /> : <StatusPill status="PENDING" label={tx('Not wired')} />}
                {exec && !c.wiredAt && <Button size="sm" variant="ghost" onClick={() => wireCt.mutate(c)}>{tx('Wired')}</Button>}
                {has('quality:write') && c.wiredAt && !c.verifiedAt && <Button size="sm" variant="ghost" className="text-emerald-700" onClick={() => verifyCt.mutate({ id: c.id, result: 'PASS' })}><Check className="w-4 h-4" /></Button>}
              </span>
            </li>
          ))}
          {!cts.data?.length && <li className="text-muted-foreground text-xs">{tx('No CT recorded yet')}</li>}
        </ul>
        {exec && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Input className="h-8 col-span-2" placeholder={tx('Scan CT tag')} value={ct.code} onChange={(e) => setCt({ ...ct, code: e.target.value })} />
            <Input className="h-8" placeholder={tx('Position (e.g. CT-L1)')} value={ct.position} onChange={(e) => setCt({ ...ct, position: e.target.value })} />
            <Input className="h-8" placeholder={tx('Ratio')} value={ct.ratio} onChange={(e) => setCt({ ...ct, ratio: e.target.value })} />
            <Button size="sm" className="col-span-2" disabled={!ct.position.trim() || addCt.isPending} onClick={() => addCt.mutate()}><Plus className="w-4 h-4" />{tx('Record CT')}</Button>
          </div>
        )}
      </Section>

      <Section title={tx('Name plates')} icon={Tags} subtitle={tx('From the name plate schedule: install, then verify')}>
        <ul className="space-y-1.5 text-sm max-h-64 overflow-y-auto">
          {(plates.data ?? []).map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-2">
              <span className="min-w-0"><Mono className="text-xs">{l.designation}</Mono> <span className="truncate">{l.textEn}</span>{l.textAr && <span className="text-xs text-muted-foreground"> · {l.textAr}</span>}</span>
              <span className="flex items-center gap-1 shrink-0">
                {l.verifiedAt ? <StatusPill status={l.result} /> : l.installedAt ? <StatusPill status="PENDING" label={tx('Installed')} /> : null}
                {exec && !l.installedAt && <Button size="sm" variant="ghost" onClick={() => plate.mutate({ id: l.id, action: 'INSTALL' })}>{tx('Install')}</Button>}
                {has('quality:write') && l.installedAt && !l.verifiedAt && <Button size="sm" variant="ghost" className="text-emerald-700" onClick={() => plate.mutate({ id: l.id, action: 'VERIFY' })}>{tx('Verify')}</Button>}
              </span>
            </li>
          ))}
          {!plates.data?.length && <li className="text-muted-foreground text-xs">{tx('No name plate schedule')}</li>}
        </ul>
      </Section>

      <Section title={tx('Snags')} icon={CircleAlert} subtitle={tx('Small defects found during the build, sent to the department that fixes them')}>
        <ul className="space-y-1.5 text-sm">
          {(snags.data ?? []).map((s) => (
            <li key={s.id} className="flex items-start justify-between gap-2">
              <span className="min-w-0"><Mono className="text-xs">{s.snagNo}</Mono> {s.description}<span className="block text-xs text-muted-foreground">{tx(human(s.department))}{s.category ? ` · ${tx('Category')} ${s.category}` : ''} · {fmtDate(s.createdAt)}</span></span>
              <span className="flex items-center gap-1 shrink-0"><StatusPill status={s.status} />{exec && s.status !== 'DONE' && s.status !== 'VERIFIED' && <Button size="sm" variant="ghost" onClick={() => closeSnag.mutate(s.id)}>{tx('Close')}</Button>}</span>
            </li>
          ))}
          {!snags.data?.length && <li className="text-muted-foreground text-xs">{tx('No snag')}</li>}
        </ul>
        {exec && (
          <div className="mt-3 space-y-2">
            <Input className="h-8" placeholder={tx('Describe the snag')} value={snag.description} onChange={(e) => setSnag({ ...snag, description: e.target.value })} />
            <div className="flex gap-2">
              <SelectMenu size="sm" value={snag.department} onValueChange={(v) => setSnag({ ...snag, department: v })} options={DEPTS.map((d) => ({ value: d, label: tx(human(d)) }))} />
              <SelectMenu size="sm" value={snag.category} onValueChange={(v) => setSnag({ ...snag, category: v })} options={['A', 'B', 'C'].map((c) => ({ value: c, label: `${tx('Category')} ${c}` }))} />
              <Button size="sm" disabled={!snag.description.trim() || addSnag.isPending} onClick={() => addSnag.mutate()}>{tx('Raise')}</Button>
            </div>
          </div>
        )}
      </Section>
    </>
  );
}
