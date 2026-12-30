'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Brain, Check, Eye, ScanEye, Sparkles, X } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useModules } from '@/lib/plant';
import { useAction } from '@/lib/actions';
import { useMeta } from '@/lib/meta';
import { fmtAgo, fmtDate, humanize, rowsOf, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DataTable, Empty, Kpi, Loading, Mono, Page, PageHeader, Section, StatusPill } from '@/components/swg/ui';
import { RefPicker } from '@/components/swg/record-form';
import { ClipButton, ClipDialog, useClips, type ClipSubject } from '@/components/video/clip-dialog';

type Any = Record<string, any>;
/** What each model looks for, in words (the record holds a code). */
const TASK_LABEL: Record<string, string> = {
  DEVICE_PRESENCE: 'Devices in place', PPE: 'Protective equipment worn', WIRE_MARKER: 'Wire markers in place', ZONE: 'Entry to a restricted zone',
};

const rows = (res: string, params: Record<string, unknown> = {}) => api.get(`/data/${res}`, { params: { pageSize: 100, ...params } }).then((d) => rowsOf<Any>(d));

/** The frame as the model saw it, cropped around what it found (bounding boxes in frame pixels). */
function Frame({ findings }: { findings: Any[] }) {
  const boxOf = (f: Any): number[] => (Array.isArray(f.bbox) && f.bbox.length === 4 ? f.bbox.map(Number) : [200, 120, 60, 40]);
  const boxes = findings.length ? findings.map(boxOf) : [[200, 120, 60, 40]];
  const cx = (Math.min(...boxes.map((b) => b[0])) + Math.max(...boxes.map((b) => b[0] + b[2]))) / 2;
  const minX0 = Math.max(0, Math.min(...boxes.map((b) => b[0])) - 160);
  const maxX0 = Math.max(...boxes.map((b) => b[0] + b[2])) + 160;
  const midY = (Math.min(...boxes.map((b) => b[1])) + Math.max(...boxes.map((b) => b[1] + b[3]))) / 2;
  const w = Math.max(720, maxX0 - minX0);
  const minX = Math.max(0, cx - w / 2);
  const h = Math.round(w * 0.42);
  const top = midY - h / 2;
  return (
    <svg viewBox={`${minX} ${top} ${w} ${h}`} className="w-full max-h-[380px] rounded-lg bg-slate-900" style={{ direction: 'ltr' }}>
      <rect x={minX} y={top} width={w} height={h} fill="#0f172a" />
      <rect x={minX + 10} y={midY - 22} width={w - 20} height="44" fill="#1e293b" stroke="#334155" />
      {Array.from({ length: Math.ceil(w / 34) }).map((_, i) => <rect key={i} x={minX + 14 + i * 34} y={midY - 18} width="26" height="36" rx="2" fill="#334155" />)}
      {findings.map((f, i) => {
        const [x, y, bw, bh] = boxOf(f);
        const c = f.isDefect ? (f.confirmed === false ? '#94a3b8' : '#f43f5e') : '#22c55e';
        const below = i % 2 === 1;
        const ly = below ? y + bh + 4 : y - 20;
        const label = `${f.label} ${Math.round(Number(f.confidence ?? 0) * 100)}%`;
        return (
          <g key={f.id}>
            <rect x={x} y={y} width={bw} height={bh} fill="none" stroke={c} strokeWidth="2.5" />
            <line x1={x + bw / 2} y1={below ? y + bh : y} x2={x + bw / 2} y2={below ? ly : ly + 16} stroke={c} strokeWidth="1" />
            <rect x={x} y={ly} width={label.length * 6.2 + 8} height="16" rx="2" fill={c} />
            <text x={x + 4} y={ly + 12} fontSize="10.5" fill="#fff" fontFamily="ui-monospace, monospace">{label}</text>
          </g>
        );
      })}
    </svg>
  );
}

export default function VisionPage() {
  const { tx, pick } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  // A made-up camera result is a demonstration aid: only the sample plant shows it.
  const { demo } = useModules();
  const { data: meta } = useMeta();
  const insp = useQuery({ queryKey: ['vision-insp'], queryFn: () => rows('vision-inspections', { sort: 'createdAt:desc' }) });
  const finds = useQuery({ queryKey: ['vision-find'], queryFn: () => rows('vision-findings', { pageSize: 200, sort: 'createdAt:desc' }) });
  const models = useQuery({ queryKey: ['vision-models'], queryFn: () => rows('vision-models', { sort: 'code:asc' }) });
  const [sel, setSel] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [simPanel, setSimPanel] = useState<string | null>(null);
  const review = useAction((v: { id: string; confirmed: boolean }) => api.post<Any>(`/safety/vision/findings/${v.id}/review`, { confirmed: v.confirmed, note: note || undefined }), {
    success: (r) => (r.ncrId ? tx('Confirmed: NCR opened and the panel held') : tx('Review recorded')),
  });
  const simulate = useAction(async () => {
    const r = await api.post<Any>('/safety/vision/ingest', {
      panelId: simPanel, cameraCode: 'CAM-QC-01', modelCode: 'VM-DEVICE', verdict: 'REVIEW',
      findings: [{ label: 'Device present -Q2', confidence: 0.97, bbox: [150, 120, 70, 90] }, { label: 'Label missing -Q3', confidence: 0.81, bbox: [300, 120, 70, 90], isDefect: true }],
    });
    // the sample plant has no camera behind it: the result gets the library clip that shows these findings
    await api.post(`/safety/vision/${r.id}/clip/sample`).catch(() => undefined);
    return r;
  }, { success: tx('Camera result received'), onDone: (r) => setSel(r.id) });
  // the camera clip of an inspection: which inspections have one, and whether it is being watched
  const clips = useClips();
  const [clipOpen, setClipOpen] = useState(false);

  if (insp.isLoading) return <Page><Loading /></Page>;
  const byInsp = new Map<string, Any[]>();
  (finds.data ?? []).forEach((f) => byInsp.set(f.inspectionId, [...(byInsp.get(f.inspectionId) ?? []), f]));
  const list = insp.data ?? [];
  const current = list.find((i) => i.id === sel) ?? list[0];
  const cf = current ? byInsp.get(current.id) ?? [] : [];
  const defects = (finds.data ?? []).filter((f) => f.isDefect);
  const reviewed = defects.filter((f) => f.confirmed != null);
  const confirmed = defects.filter((f) => f.confirmed === true);
  const subject: ClipSubject | null = current ? {
    target: 'inspection', id: current.id, no: current.panel?.serialNo ?? '', eventAt: current.createdAt,
    title: `${tx('Vision inspection')} ${current.panel?.serialNo ?? ''} · ${tx(humanize(current.verdict))}`,
    facts: [
      [tx('Unit'), <Mono key="u">{current.panel?.serialNo}</Mono>],
      [tx('Step'), current.operation?.name ?? '—'],
      [tx('Model'), <bdi key="m" dir="ltr">{current.model?.code} {current.model?.version}</bdi>],
      [tx('Verdict'), <StatusPill key="v" status={current.verdict} />],
    ],
  } : null;

  return (
    <Page className="max-w-none">
      <PageHeader icon={ScanEye} title={tx('AI vision')} info={tx('Station cameras check device presence and wire markers; a person confirms each defect before it becomes an NCR')} />
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Kpi label={tx('Inspections')} value={list.length} icon={Eye} />
        <Kpi label={tx('Needing review')} value={list.filter((i) => i.verdict !== 'PASS' && !i.reviewedAt).length} tone="warn" />
        <Kpi label={tx('Defects confirmed')} value={`${confirmed.length}/${reviewed.length || 0}`} hint={tx('confirmed / reviewed')} tone="info" />
        <Kpi label={tx('Active models')} value={(models.data ?? []).filter((m) => m.isActive).length} icon={Brain} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
        <Section title={tx('Inspections')} bodyClassName="p-2">
          {!list.length ? <Empty>{tx('No camera results yet')}</Empty> : list.map((i) => (
            <button key={i.id} onClick={() => setSel(i.id)} className={cn('w-full text-start rounded-lg px-3 py-2.5 mb-1', i.id === current?.id ? 'bg-brand-600/10 ring-1 ring-brand-600/40' : 'hover:bg-muted')}>
              <div className="flex items-center justify-between gap-2"><Mono className="font-semibold">{i.panel?.serialNo}</Mono><StatusPill status={i.verdict} /></div>
              <div className="text-xs text-muted-foreground mt-0.5">{i.camera?.code} · {i.model?.code} · {fmtAgo(i.createdAt)}</div>
            </button>
          ))}
          {has('quality:write') && meta && demo && (
            <div className="mt-3 rounded-lg border border-dashed p-2.5 space-y-2">
              <div className="text-xs font-medium flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5 text-amber-500" />{tx('Simulate a camera result (demo)')}</div>
              <RefPicker meta={meta} target="PanelUnit" value={simPanel} onChange={setSimPanel} placeholder={tx('Panel')} />
              <Button size="sm" className="w-full" disabled={!simPanel || simulate.isPending} onClick={() => simulate.mutate()}>{tx('Send frame')}</Button>
            </div>
          )}
        </Section>

        {!current ? <Empty>{tx('Pick an inspection')}</Empty> : (
          <div className="space-y-4 min-w-0">
            <Section title={<span className="flex items-center gap-2"><Link href={`/station/traveler/${current.panel?.id}`} className="hover:underline"><Mono>{current.panel?.serialNo}</Mono></Link><span className="text-sm font-normal text-muted-foreground">{current.operation?.name}</span><StatusPill status={current.verdict} /></span>}
              subtitle={`${current.camera?.code ?? ''} ${current.camera?.name ?? ''} · ${tx('model')} ${current.model?.code} · ${fmtDate(current.createdAt, true)}${current.reviewedBy ? ` · ${tx('reviewed by')} ${current.reviewedBy.name}` : ''}`}
              actions={<ClipButton clip={clips.byEntity.get(current.id)} target="inspection" onOpen={() => setClipOpen(true)} />}>
              {cf.length ? <Frame findings={cf} /> : <Empty>{tx('No findings on this frame: the camera saw nothing to report')}</Empty>}
            </Section>
            <Section title={tx('Findings')}>
              <ul className="divide-y">
                {cf.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                    <div>
                      <div className="font-medium flex items-center gap-2"><span className={cn('w-2.5 h-2.5 rounded-full', f.isDefect ? 'bg-rose-500' : 'bg-emerald-500')} />{f.label}</div>
                      <div className="text-xs text-muted-foreground">{Math.round(f.confidence * 100)}% · {f.isDefect ? tx('defect') : tx('OK')}{f.ncr && <> · <Link className="text-rose-600 hover:underline" href={`/quality/ncr/${f.ncrId}`}>{f.ncr.ncrNo}</Link></>}</div>
                    </div>
                    {f.isDefect && f.confirmed == null && has('quality:write') ? (
                      <div className="flex gap-2">
                        <Input className="w-56 h-8" placeholder={tx('Note')} value={note} onChange={(e) => setNote(e.target.value)} />
                        <Button size="sm" onClick={() => review.mutate({ id: f.id, confirmed: true })}><Check className="w-4 h-4" />{tx('Confirm defect')}</Button>
                        <Button size="sm" variant="outline" onClick={() => review.mutate({ id: f.id, confirmed: false })}><X className="w-4 h-4" />{tx('Not a defect')}</Button>
                      </div>
                    ) : f.confirmed != null && <StatusPill tone={f.confirmed ? 'bad' : 'muted'} label={f.confirmed ? tx('Confirmed') : tx('Rejected by reviewer')} />}
                  </li>
                ))}
              </ul>
            </Section>
          </div>
        )}
      </div>

      <ClipDialog subject={subject} clip={current ? clips.byEntity.get(current.id) : undefined} open={clipOpen && !!subject} onOpenChange={setClipOpen} />

      <Section title={tx('Models')} info={tx('Each model version is approved before use; precision and recall from its validation set')}>
        <DataTable rows={models.data} columns={[
          { key: 'code', header: tx('Model'), cell: (m) => <Mono className="font-semibold">{m.code}</Mono> },
          { key: 'version', header: tx('Version') },
          { key: 'task', header: tx('Task'), cell: (m) => tx(TASK_LABEL[m.task] ?? humanize(m.task)) },
          { key: 'precision', header: tx('Precision'), align: 'end', cell: (m) => `${(m.precision * 100).toFixed(1)}%` },
          { key: 'recall', header: tx('Recall'), align: 'end', cell: (m) => `${(m.recall * 100).toFixed(1)}%` },
          { key: 'trainedOn', header: tx('Trained on'), cell: (m) => m.trainedOn ?? '—' },
          { key: 'approvedBy', header: tx('Approved by'), cell: (m) => (m.approvedBy ? pick(m.approvedBy) : '—') },
          { key: 'isActive', header: tx('Active'), cell: (m) => <StatusPill tone={m.isActive ? 'good' : 'muted'} label={m.isActive ? tx('Active') : tx('Off')} /> },
        ]} />
      </Section>
    </Page>
  );
}
