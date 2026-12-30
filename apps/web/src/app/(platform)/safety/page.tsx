'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Camera, Check, FileSignature, HardHat, Lock, LockOpen, Plus, ShieldAlert, Siren, Sparkles, Trash2, X, Zap } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { useMeta } from '@/lib/meta';
import { useModules } from '@/lib/plant';
import { apiProblem, fmtAgo, fmtDate, humanize, rowsOf, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { isAdminRole } from '@/lib/roles';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { SelectMenu } from '@/components/ui/select-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DataTable, Empty, Facts, Kpi, Loading, Mono, Page, PageHeader, Section, SignDialog, StatusPill } from '@/components/swg/ui';
import { RefPicker } from '@/components/swg/record-form';
import { ClipButton, ClipDialog, useClips, type ClipSubject } from '@/components/video/clip-dialog';

type Any = Record<string, any>;
const rows = (res: string, params: Record<string, unknown> = {}) => api.get(`/data/${res}`, { params: { pageSize: 100, ...params } }).then((d) => rowsOf<Any>(d));
const PERMIT_TYPES = ['HV_TEST', 'ELECTRICAL_ISOLATION', 'HOT_WORK', 'WORK_AT_HEIGHT', 'LIFTING', 'CONFINED_SPACE', 'GENERAL'];
/** What the sample plant's cameras can be made to report: the kind of alert and the camera that sees it. */
const SAMPLE_ALERTS = [
  { type: 'ZONE_INTRUSION', cameraCode: 'CAM-HVT-01', confidence: 0.89 },
  { type: 'PPE_MISSING', cameraCode: 'CAM-HVT-02', confidence: 0.93 },
];

function PermitDetail({ id }: { id: string }) {
  const { tx, pick } = useTx();
  const user = useAuthStore((s) => s.user);
  const has = useAuthStore((s) => s.hasPermission);
  const p = useQuery({ queryKey: ['permit', id], queryFn: () => api.get<Any>(`/data/permits/${id}`) });
  const steps = useQuery({ queryKey: ['permit-steps', id], queryFn: () => rows('permit-approvals', { permitId: id, sort: 'step:asc' }) });
  const iso = useQuery({ queryKey: ['permit-iso', id], queryFn: () => rows('isolation-records', { permitId: id, sort: 'createdAt:desc' }) });
  const isoId = iso.data?.[0]?.id;
  const points = useQuery({ queryKey: ['iso-points', isoId], enabled: !!isoId, queryFn: () => rows('isolation-points', { isolationId: isoId }) });
  const [sign, setSign] = useState<null | 'APPROVED' | 'REJECTED'>(null);
  const [signErr, setSignErr] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [newPoints, setNewPoints] = useState([{ pointRef: '', description: '', lockNo: '' }]);

  const decide = useAction((pin: string) => api.post(`/safety/permits/${id}/decide`, { decision: sign, comment: comment || undefined, pin }), { quiet: true, success: tx('Decision signed'), onDone: () => setSign(null) });
  const isolation = useAction((action: 'apply' | 'verify' | 'remove') => api.post<Any>(`/safety/permits/${id}/isolation`, { action, points: action === 'apply' ? newPoints.filter((x) => x.pointRef.trim()) : undefined }), { success: (r: Any) => `LOTO ${tx(humanize(r.status))}` });
  const activate = useAction(() => api.post(`/safety/permits/${id}/activate`, { hours: 8 }), { success: tx('Permit active for 8 hours') });
  const close = useAction((a: 'close' | 'suspend') => api.post(`/safety/permits/${id}/${a}`), { success: tx('Permit updated') });

  if (p.isLoading) return <Loading />;
  const x = p.data!;
  const pending = steps.data?.find((s) => s.decision === 'PENDING');
  const myStep = pending && x.status === 'REQUESTED' && (pending.role === user?.role || isAdminRole(user?.role)) && x.requestedById !== user?.id;
  const record = iso.data?.[0];
  const canWrite = has('safety:write');

  return (
    <div className="space-y-4">
      <Section title={<span className="flex items-center gap-2"><Mono>{x.permitNo}</Mono><StatusPill status={x.status} /><span className="text-sm font-normal text-muted-foreground">{tx(humanize(x.type))}</span></span>}
        actions={canWrite && (
          <div className="flex gap-2">
            {['APPROVED', 'SUSPENDED'].includes(x.status) && <Button size="sm" onClick={() => activate.mutate()}><Zap className="w-4 h-4" />{tx('Activate')}</Button>}
            {x.status === 'ACTIVE' && <Button size="sm" variant="outline" onClick={() => close.mutate('suspend')}>{tx('Suspend')}</Button>}
            {['ACTIVE', 'SUSPENDED', 'APPROVED'].includes(x.status) && <Button size="sm" variant="outline" onClick={() => close.mutate('close')}>{tx('Close')}</Button>}
          </div>
        )}>
        <p className="text-sm mb-3">{x.description}</p>
        <Facts cols={3} items={[
          [tx('Area'), x.area ? pick(x.area) : '—'], [tx('Station'), x.station?.code ?? '—'], [tx('Panel'), x.panel?.serialNo ?? '—'],
          [tx('Hazards'), x.hazards ?? '—'], [tx('Controls'), x.controls ?? '—'], [tx('Requested by'), x.requestedBy ? pick(x.requestedBy) : '—'],
          [tx('Valid from'), fmtDate(x.validFrom, true)], [tx('Valid to'), fmtDate(x.validTo, true)], [tx('Issued by'), x.issuedBy ? pick(x.issuedBy) : '—'],
        ]} />
      </Section>

      <Section title={tx('Approvals')} info={tx('Each step is a different person; the requester cannot approve')} icon={FileSignature}>
        <ol className="space-y-2">
          {(steps.data ?? []).map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
              <div><span className="font-mono text-xs text-muted-foreground me-2">{s.step}</span>{tx(humanize(s.role))}{s.approver && <span className="text-sm text-muted-foreground"> · {pick(s.approver)} · {fmtDate(s.decidedAt, true)}</span>}{s.comment && <div className="text-xs text-muted-foreground">{s.comment}</div>}</div>
              <StatusPill status={s.decision} />
            </li>
          ))}
        </ol>
        {myStep && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Input className="flex-1 min-w-[200px]" placeholder={tx('Comment')} value={comment} onChange={(e) => setComment(e.target.value)} />
            <Button onClick={() => { setSignErr(null); setSign('APPROVED'); }}><Check className="w-4 h-4" />{tx('Approve')}</Button>
            <Button variant="outline" className="text-rose-700" onClick={() => { setSignErr(null); setSign('REJECTED'); }}><X className="w-4 h-4" />{tx('Reject')}</Button>
          </div>
        )}
      </Section>

      <Section title={tx('Isolation (LOTO)')} info={tx('Locks applied by one person, proven dead by a second, removed before the permit closes')} icon={Lock}>
        {record ? (
          <>
            <div className="flex items-center gap-2 mb-2"><StatusPill status={record.status} /><span className="text-xs text-muted-foreground">{tx('applied by')} {record.appliedBy ? pick(record.appliedBy) : '—'}{record.verifiedBy && ` · ${tx('verified by')} ${pick(record.verifiedBy)}`}</span></div>
            <DataTable dense rows={points.data} columns={[
              { key: 'pointRef', header: tx('Point'), cell: (r) => <Mono>{r.pointRef}</Mono> },
              { key: 'description', header: tx('Description') },
              { key: 'lockNo', header: tx('Lock'), cell: (r) => r.lockNo ?? '—' },
              { key: 'isApplied', header: tx('Locked'), cell: (r) => (r.isApplied ? <Lock className="w-4 h-4 text-amber-600" /> : <LockOpen className="w-4 h-4 text-muted-foreground" />) },
              { key: 'isTestedDead', header: tx('Tested dead'), cell: (r) => (r.isTestedDead ? <Check className="w-4 h-4 text-emerald-600" /> : '—') },
            ]} />
            {canWrite && (
              <div className="mt-3 flex gap-2">
                {record.status === 'APPLIED' && <Button size="sm" onClick={() => isolation.mutate('verify')}>{tx('Verify dead (second person)')}</Button>}
                {['APPLIED', 'VERIFIED'].includes(record.status) && <Button size="sm" variant="outline" onClick={() => isolation.mutate('remove')}><LockOpen className="w-4 h-4" />{tx('Remove locks')}</Button>}
              </div>
            )}
          </>
        ) : canWrite && ['REQUESTED', 'APPROVED'].includes(x.status) ? (
          <div className="space-y-2">
            {newPoints.map((pt, i) => (
              <div key={i} className="flex gap-2">
                <Input className="w-32 font-mono" placeholder={tx('Point, e.g. -Q0')} value={pt.pointRef} onChange={(e) => setNewPoints((s) => s.map((y, j) => (j === i ? { ...y, pointRef: e.target.value } : y)))} />
                <Input className="flex-1" placeholder={tx('Description')} value={pt.description} onChange={(e) => setNewPoints((s) => s.map((y, j) => (j === i ? { ...y, description: e.target.value } : y)))} />
                <Input className="w-28" placeholder={tx('Lock no.')} value={pt.lockNo} onChange={(e) => setNewPoints((s) => s.map((y, j) => (j === i ? { ...y, lockNo: e.target.value } : y)))} />
                <Button size="sm" variant="ghost" onClick={() => setNewPoints((s) => s.filter((_, j) => j !== i))}><Trash2 className="w-4 h-4" /></Button>
              </div>
            ))}
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setNewPoints((s) => [...s, { pointRef: '', description: '', lockNo: '' }])}><Plus className="w-4 h-4" />{tx('Add point')}</Button>
              <Button size="sm" disabled={!newPoints.some((y) => y.pointRef.trim())} onClick={() => isolation.mutate('apply')}><Lock className="w-4 h-4" />{tx('Apply locks')}</Button>
            </div>
          </div>
        ) : <p className="text-sm text-muted-foreground">{tx('No isolation on this permit')}</p>}
      </Section>

      <SignDialog open={!!sign} onOpenChange={(o) => !o && setSign(null)} title={`${sign === 'APPROVED' ? tx('Approve') : tx('Reject')} ${x.permitNo}`}
        meaning={sign === 'APPROVED' ? tx('I checked the hazards and controls and approve this work under my name.') : tx('I refuse this permit; the work may not start.')}
        busy={decide.isPending} error={signErr} onSign={(pin) => decide.mutate(pin, { onError: (e) => setSignErr(apiProblem(e).message) })} />
    </div>
  );
}

function Safety() {
  const { tx, pick } = useTx();
  const router = useRouter();
  const sp = useSearchParams();
  const has = useAuthStore((s) => s.hasPermission);
  const { data: meta } = useMeta();
  const permits = useQuery({ queryKey: ['permits'], queryFn: () => rows('permits', { sort: 'createdAt:desc' }) });
  const alerts = useQuery({ queryKey: ['alerts'], queryFn: () => rows('safety-alerts', { sort: 'createdAt:desc' }) });
  const cameras = useQuery({ queryKey: ['cameras'], enabled: has('vision:read'), queryFn: () => rows('cameras', { sort: 'code:asc' }) });
  const sel = sp.get('permit') ?? permits.data?.find((p) => ['REQUESTED', 'APPROVED', 'ACTIVE'].includes(p.status))?.id ?? permits.data?.[0]?.id;
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ type: 'HV_TEST', areaId: '', description: '', hazards: '', controls: '' });
  const alertAct = useAction((v: { id: string; action: string }) => api.post(`/safety/alerts/${v.id}/action`, { action: v.action }), { success: tx('Alert updated') });
  // the camera clip of an alert: which alerts have one, and the one being watched
  const clips = useClips();
  const [clipOf, setClipOf] = useState<string | null>(null);
  // a made-up camera alert is a demonstration aid: only the sample plant shows it
  const { demo } = useModules();
  const [sample, setSample] = useState(SAMPLE_ALERTS[0].type);
  const simulate = useAction(async () => {
    const pick = SAMPLE_ALERTS.find((x) => x.type === sample) ?? SAMPLE_ALERTS[0];
    const alert = await api.post<Any>('/safety/alerts/ingest', pick);
    // the sample plant has no camera behind it: the alert gets the library clip of its kind
    await api.post(`/safety/alerts/${alert.id}/clip/sample`).catch(() => undefined);
    return alert;
  }, { success: (r) => tx('Alert {{no}} received from the camera', { no: r.alertNo }) });
  const request = useAction(() => api.post<Any>('/safety/permits', form), { success: (r) => `${r.permitNo} ${tx('requested')}`, onDone: (r) => { setCreating(false); router.replace(`/safety?permit=${r.id}`); } });

  if (permits.isLoading) return <Page><Loading /></Page>;
  const openAlerts = (alerts.data ?? []).filter((a) => ['OPEN', 'ESCALATED'].includes(a.status));
  const watched = (alerts.data ?? []).find((a) => a.id === clipOf);
  const subject: ClipSubject | null = watched ? {
    target: 'alert', id: watched.id, no: watched.alertNo, eventAt: watched.createdAt,
    title: `${tx('Safety alert')} ${watched.alertNo} · ${tx(humanize(watched.type))}`,
    facts: [
      [tx('What'), tx(humanize(watched.type))],
      [tx('Where'), pick(watched.area) ?? '—'],
      [tx('Severity'), <StatusPill key="s" status={watched.severity} />],
      [tx('Confidence'), watched.confidence != null ? <bdi key="c" dir="ltr">{Math.round(watched.confidence * 100)}%</bdi> : '—'],
    ],
  } : null;
  const gateOk = (cameras.data ?? []).filter((c) => c.complianceGateOk).length;

  return (
    <Page className="max-w-none">
      <PageHeader icon={HardHat} title={tx('Permits, LOTO & alerts')} info={tx('Permit to work with signed approvals, lock-out tag-out, and AI camera alerts checked against the permits in force')}
        actions={has('safety:write') && <Button onClick={() => setCreating(true)}><Plus className="w-4 h-4" />{tx('Request permit')}</Button>} />
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Kpi label={tx('Active permits')} value={(permits.data ?? []).filter((p) => p.status === 'ACTIVE').length} tone="good" icon={Zap} />
        <Kpi label={tx('Waiting approval')} value={(permits.data ?? []).filter((p) => p.status === 'REQUESTED').length} tone="warn" icon={FileSignature} />
        <Kpi label={tx('Open alerts')} value={openAlerts.length} tone={openAlerts.length ? 'bad' : 'good'} icon={Siren} />
        {has('vision:read') ? <Kpi label={tx('Cameras cleared for privacy')} value={`${gateOk}/${cameras.data?.length ?? 0}`} tone={gateOk === cameras.data?.length ? 'good' : 'warn'} icon={Camera} />
          : <Kpi label={tx('Permits closed')} value={(permits.data ?? []).filter((p) => p.status === 'CLOSED').length} icon={FileSignature} />}
      </div>

      <Tabs defaultValue={sp.get('tab') ?? 'permits'}>
        <TabsList>
          <TabsTrigger value="permits">{tx('Permits')}</TabsTrigger>
          <TabsTrigger value="alerts">{tx('Alerts')} {openAlerts.length > 0 && <span className="ms-1.5 rounded-full bg-rose-600 text-white text-[10px] px-1.5">{openAlerts.length}</span>}</TabsTrigger>
          {has('vision:read') && <TabsTrigger value="cameras">{tx('Cameras')}</TabsTrigger>}
        </TabsList>
        <TabsContent value="permits">
          <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
            <Section title={tx('Permits')} bodyClassName="p-2">
              {(permits.data ?? []).map((p) => (
                <button key={p.id} onClick={() => router.replace(`/safety?permit=${p.id}`)} className={cn('w-full text-start rounded-lg px-3 py-2.5 mb-1', p.id === sel ? 'bg-brand-600/10 ring-1 ring-brand-600/40' : 'hover:bg-muted')}>
                  <div className="flex items-center justify-between gap-2"><Mono className="font-semibold">{p.permitNo}</Mono><StatusPill status={p.status} /></div>
                  <div className="text-xs text-muted-foreground mt-0.5 truncate">{tx(humanize(p.type))} · {p.area ? pick(p.area) : '—'}</div>
                </button>
              ))}
            </Section>
            {sel ? <PermitDetail id={sel} /> : <Empty>{tx('No permits yet')}</Empty>}
          </div>
        </TabsContent>
        <TabsContent value="alerts">
          <Section>
            <DataTable rows={alerts.data} empty={tx('No alerts')} columns={[
              { key: 'alertNo', header: tx('Alert'), cell: (a) => <Mono className="font-semibold">{a.alertNo}</Mono> },
              { key: 'type', header: tx('What'), cell: (a) => <span className="flex items-center gap-1.5"><ShieldAlert className="w-4 h-4 text-rose-500" />{tx(humanize(a.type))}</span> },
              { key: 'severity', header: tx('Severity'), cell: (a) => <StatusPill status={a.severity} /> },
              { key: 'where', header: tx('Where'), cell: (a) => <div>{pick(a.area)}<div className="text-xs text-muted-foreground"><bdi dir="ltr">{a.camera?.code}</bdi></div></div> },
              { key: 'confidence', header: tx('Confidence'), align: 'end', cell: (a) => (a.confidence != null ? `${Math.round(a.confidence * 100)}%` : '—') },
              { key: 'permit', header: tx('Permit in force'), cell: (a) => (a.permit ? <Mono>{a.permit.permitNo}</Mono> : <span className="text-rose-600 text-xs font-medium">{tx('none')}</span>) },
              { key: 'at', header: tx('When'), cell: (a) => fmtAgo(a.createdAt) },
              { key: 'status', header: tx('Status'), cell: (a) => <StatusPill status={a.status} /> },
              // footage is for those who may see cameras: nobody else has the column
              ...(has('vision:read') ? [{ key: 'clip', header: tx('Camera clip'), cell: (a: Any) => <ClipButton clip={clips.byEntity.get(a.id)} target="alert" onOpen={() => setClipOf(a.id)} /> }] : []),
              { key: 'act', header: '', align: 'end', cell: (a) => ['OPEN', 'ESCALATED', 'ACKNOWLEDGED'].includes(a.status) && has('safety:write') && (
                <div className="flex justify-end gap-1">
                  {a.status !== 'ACKNOWLEDGED' && <Button size="sm" variant="outline" onClick={() => alertAct.mutate({ id: a.id, action: 'acknowledge' })}>{tx('Acknowledge')}</Button>}
                  <Button size="sm" variant="outline" onClick={() => alertAct.mutate({ id: a.id, action: 'escalate' })}>{tx('Escalate')}</Button>
                  <Button size="sm" variant="outline" onClick={() => alertAct.mutate({ id: a.id, action: 'close' })}>{tx('Close')}</Button>
                  <Button size="sm" variant="ghost" onClick={() => alertAct.mutate({ id: a.id, action: 'false_positive' })}>{tx('False alarm')}</Button>
                </div>
              ) },
            ]} />
            {demo && has('safety:write') && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-2.5 text-sm" data-guide="alert-simulate">
                <span className="flex items-center gap-1.5 text-xs font-medium"><Sparkles className="h-3.5 w-3.5 text-amber-500" />{tx('Simulate a camera alert (demo)')}</span>
                <SelectMenu size="sm" value={sample} onValueChange={setSample} options={SAMPLE_ALERTS.map((x) => ({ value: x.type, label: tx(humanize(x.type)) }))} />
                <Button size="sm" disabled={simulate.isPending} onClick={() => simulate.mutate()}>{tx('Send alert')}</Button>
              </div>
            )}
          </Section>
        </TabsContent>
        <TabsContent value="cameras">
          <Section info={tx('A camera goes live only after its privacy review (KSA camera law and PDPL): purpose, masking and retention set')}>
            <DataTable rows={cameras.data} columns={[
              { key: 'code', header: tx('Camera'), cell: (c) => <div><Mono className="font-semibold">{c.code}</Mono><div className="text-xs text-muted-foreground">{c.name}</div></div> },
              { key: 'area', header: tx('Area'), cell: (c) => pick(c.area) },
              { key: 'purpose', header: tx('Purpose'), cell: (c) => tx(humanize(c.purpose)) },
              { key: 'retention', header: tx('Retention'), cell: (c) => c.retentionPolicy?.code ?? <span className="text-amber-600 text-xs">{tx('not set')}</span> },
              { key: 'gate', header: tx('Privacy gate'), cell: (c) => <StatusPill tone={c.complianceGateOk ? 'good' : 'warn'} label={c.complianceGateOk ? tx('Cleared') : tx('Blocked until review')} /> },
              { key: 'isActive', header: tx('Active'), cell: (c) => (c.isActive ? tx('Yes') : tx('No')) },
            ]} />
          </Section>
        </TabsContent>
      </Tabs>

      <ClipDialog subject={subject} clip={watched ? clips.byEntity.get(watched.id) : undefined} open={!!subject} onOpenChange={(o) => { if (!o) setClipOf(null); }} />

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>{tx('Request permit to work')}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <SelectMenu fullWidth size="md" value={form.type} onValueChange={(v) => setForm((f) => ({ ...f, type: v }))} options={PERMIT_TYPES.map((t) => ({ value: t, label: tx(humanize(t)) }))} />
            {meta && <RefPicker meta={meta} target="Area" value={form.areaId || null} onChange={(v) => setForm((f) => ({ ...f, areaId: v ?? '' }))} placeholder={tx('Area')} />}
            <Textarea rows={2} placeholder={tx('Work to be done')} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
            <Input placeholder={tx('Hazards')} value={form.hazards} onChange={(e) => setForm((f) => ({ ...f, hazards: e.target.value }))} />
            <Input placeholder={tx('Controls')} value={form.controls} onChange={(e) => setForm((f) => ({ ...f, controls: e.target.value }))} />
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setCreating(false)}>{tx('Cancel')}</Button><Button disabled={!form.areaId || !form.description.trim() || request.isPending} onClick={() => request.mutate()}>{tx('Request')}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}

export default function SafetyPage() {
  return <Suspense fallback={<Loading />}><Safety /></Suspense>;
}
