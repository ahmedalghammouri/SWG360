'use client';

/**
 * Process engineering writes the guide of each routing step here: what the
 * operator does, in order, with a drawing or picture per line; what goes in
 * and what comes out; safety and quality points; which drawings of the unit
 * the step opens; and the photos the operator must take, each with the
 * picture of how it should look. A change to an approved guide opens its next
 * revision, which the floor sees once it is approved again.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown, ArrowUp, BadgeCheck, BookOpenCheck, Camera, CheckCircle2, FileText, ImagePlus, Loader2, PackageCheck, PackageOpen, Plus, Save, ShieldAlert, Trash2, Upload,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { fmtDate, humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Mono, Section } from '@/components/swg/ui';
import { InfoTip } from '@/components/swg/info-tip';
import { Thumb, Viewer, type Media } from '@/components/swg/step-guide';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = Record<string, any>;

const MEDIA_KIND_LABEL: Record<string, string> = { DRAWING: 'Drawing', CAD: '3D model', RESULT: 'When done', COMPONENT: 'Part', PHOTO: 'Photo', VIDEO: 'Video', DOCUMENT: 'Document' };

export function StepGuideEditor() {
  const { tx, pick } = useTx();
  const [routingId, setRoutingId] = useState<string | undefined>();
  const [stepId, setStepId] = useState<string | null>(null);
  const list = useQuery({ queryKey: ['step-guides', routingId], queryFn: () => api.get<Any>('/process/step-guides', { params: routingId ? { routingId } : {} }) });
  const steps: Any[] = list.data?.steps ?? [];
  useEffect(() => { if (!stepId && steps.length) setStepId(steps[0].id); }, [steps, stepId]);
  const withGuide = steps.filter((s) => s.guide).length;
  const approved = steps.filter((s) => s.guide?.approvedAt).length;

  return (
    <div className="grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)] items-start">
      <Section
        icon={BookOpenCheck}
        title={tx('Step guides')}
        info={tx('What the operator sees at each step of a routing: the instructions with their drawings and pictures, what goes in and comes out, and the photos the step asks for before it can be completed.')}
        bodyClassName="p-0"
      >
        <div className="p-3 border-b space-y-2">
          <select value={list.data?.routingId ?? ''} onChange={(e) => { setRoutingId(e.target.value); setStepId(null); }} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
            {(list.data?.routings ?? []).map((r: Any) => <option key={r.id} value={r.id}>{r.code} v{r.version} · {r.family ? pick(r.family) : ''} · {tx(humanize(r.status))}</option>)}
          </select>
          <div className="text-xs text-muted-foreground">{tx('{{a}} of {{b}} steps have a guide, {{c}} approved', { a: withGuide, b: steps.length, c: approved })}</div>
        </div>
        <ol className="max-h-[calc(100vh-300px)] overflow-auto p-2 space-y-1">
          {steps.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => setStepId(s.id)} className={cn('w-full text-start rounded-lg px-3 py-2 hover:bg-muted/60', stepId === s.id && 'bg-brand-500/10 ring-1 ring-brand-500/40')}>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-muted-foreground">{s.opNo}</span>
                  <span className="text-sm font-medium truncate flex-1" dir="auto">{pick(s)}</span>
                  {s.guide ? (s.guide.approvedAt ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <span className="text-[10px] font-semibold rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 px-1.5">{tx('Draft')}</span>) : <span className="text-[10px] text-muted-foreground">—</span>}
                </div>
                {s.guide && (
                  <div className="text-[11px] text-muted-foreground mt-0.5 flex gap-2">
                    {s.clientStep && <Mono className="text-[11px]">{s.clientStep}</Mono>}
                    <span>{tx('Rev')} {s.guide.revision}</span><span>{s.guide.lines} {tx('lines')}</span><span>{s.guide.media} {tx('files')}</span>{s.guide.rules > 0 && <span className="flex items-center gap-0.5"><Camera className="w-3 h-3" />{s.guide.rules}</span>}
                  </div>
                )}
              </button>
            </li>
          ))}
        </ol>
      </Section>
      {stepId ? <GuideForm key={stepId} stepId={stepId} onSaved={() => list.refetch()} /> : <div />}
    </div>
  );
}

const blankLine = () => ({ kind: 'DO', text: '', textAr: '', mediaId: '' });
const blankItem = () => ({ name: '', nameAr: '', itemNo: '', from: '', fromAr: '', to: '', toAr: '', mediaId: '' });
const blankKey = () => ({ kind: 'SAFETY', text: '', textAr: '' });
const blankRule = () => ({ code: '', label: '', labelAr: '', hint: '', hintAr: '', minCount: 1, isMandatory: true, referenceId: '', kind: 'PHOTO' });

function GuideForm({ stepId, onSaved }: { stepId: string; onSaved: () => void }) {
  const { tx, pick } = useTx();
  const qc = useQueryClient();
  const canWrite = useAuthStore((s) => s.hasPermission)('config:write');
  const q = useQuery({ queryKey: ['step-guide-edit', stepId], queryFn: () => api.get<Any>(`/process/step-guides/steps/${stepId}`) });
  const [form, setForm] = useState<Any | null>(null);
  const [rules, setRules] = useState<Any[]>([]);
  const [view, setView] = useState<number | null>(null);
  const file = useRef<HTMLInputElement>(null);

  // What is typed stays while files are added or renamed; the form reloads when the guide or its photos were saved.
  const g0 = q.data?.guide;
  const formKey = g0 ? `${g0.id}|${g0.revision}|${g0.updatedAt}|${g0.approvedAt}` : q.data ? 'new' : '';
  const rulesKey = g0 ? (g0.stepEvidenceRules ?? []).map((r: Any) => `${r.id}:${r.updatedAt ?? ''}`).join(',') : '';
  useEffect(() => {
    if (!q.data) return;
    const g = q.data.guide ?? {};
    setForm({
      summary: g.summary ?? '', summaryAr: g.summaryAr ?? '', source: g.source ?? '',
      instructions: (g.instructions ?? []).map((l: Any) => ({ ...blankLine(), ...l, mediaId: l.mediaId ?? '' })),
      inputs: (g.inputs ?? []).map((i: Any) => ({ ...blankItem(), ...i, mediaId: i.mediaId ?? '' })),
      outputs: (g.outputs ?? []).map((i: Any) => ({ ...blankItem(), ...i, mediaId: i.mediaId ?? '' })),
      keyPoints: g.keyPoints ?? [], docTypes: g.docTypes ?? [],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formKey]);
  useEffect(() => {
    if (!q.data) return;
    setRules((q.data.guide?.stepEvidenceRules ?? []).map((r: Any) => ({ ...r, referenceId: r.referenceId ?? '' })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formKey, rulesKey]);

  const done = () => { qc.invalidateQueries({ queryKey: ['step-guide-edit', stepId] }); onSaved(); };
  const save = useAction(() => api.put(`/process/step-guides/steps/${stepId}`, form), { success: tx('Guide saved'), onDone: done });
  const saveRules = useAction(() => api.put(`/process/step-guides/steps/${stepId}/evidence`, { rules }), { success: tx('Photos asked for saved'), onDone: done });
  const approve = useAction(() => api.post(`/process/step-guides/steps/${stepId}/approve`), { success: tx('Guide approved for the floor'), onDone: done });
  const upload = useAction(async (f: File) => { const fd = new FormData(); fd.append('file', f); return api.upload(`/process/step-guides/steps/${stepId}/media`, fd); }, { success: tx('File added'), onDone: done });
  const patchMedia = useAction(({ id, ...body }: Any) => api.patch(`/process/step-guides/media/${id}`, body), { onDone: done });
  const dropMedia = useAction((id: string) => api.delete(`/process/step-guides/media/${id}`), { success: tx('File removed'), onDone: done });

  if (!q.data || !form) return <div className="rounded-xl border bg-card p-8 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>;
  const { step, guide, media, docTypes } = q.data as { step: Any; guide: Any; media: Media[]; docTypes: string[] };
  const titleOf = (m: Media) => pick(m, 'title') || m.originalName;
  const set = (k: string, v: unknown) => setForm((f: Any) => ({ ...f, [k]: v }));
  const rows = (k: string) => form[k] as Any[];
  const setRow = (k: string, i: number, patch: Any) => set(k, rows(k).map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (k: string, i: number, d: number) => { const a = [...rows(k)]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; set(k, a); };
  const drop = (k: string, i: number) => set(k, rows(k).filter((_, j) => j !== i));
  const mediaPick = (value: string, onChange: (v: string) => void, only?: (m: Media) => boolean) => (
    <select value={value} onChange={(e) => onChange(e.target.value)} disabled={!canWrite} className="h-9 rounded-md border bg-background px-2 text-xs max-w-[180px]">
      <option value="">{tx('No picture')}</option>
      {media.filter(only ?? (() => true)).map((m) => <option key={m.id} value={m.id}>{titleOf(m)}</option>)}
    </select>
  );
  const ro = !canWrite;

  return (
    <div className="space-y-4 min-w-0">
      <Section
        icon={BookOpenCheck}
        title={<span className="flex items-center gap-2 flex-wrap"><span className="font-mono text-muted-foreground">{step.opNo}</span>{pick(step)}{step.clientStep && <Mono className="text-xs text-muted-foreground">{step.clientStep}</Mono>}</span>}
        subtitle={guide ? `${tx('Rev')} ${guide.revision} · ${guide.approvedAt ? tx('Approved by {{who}} on {{when}}', { who: guide.approvedBy?.name ?? '—', when: fmtDate(guide.approvedAt) }) : tx('Not approved yet')}` : tx('No guide yet')}
        actions={canWrite ? (
          <div className="flex gap-2">
            <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}><Save className="w-4 h-4" />{tx('Save')}</Button>
            {guide && !guide.approvedAt && <Button size="sm" variant="outline" onClick={() => approve.mutate()} disabled={approve.isPending}><BadgeCheck className="w-4 h-4" />{tx('Approve')}</Button>}
          </div>
        ) : undefined}
      >
        <div className="grid gap-3 md:grid-cols-2">
          <Labelled label={tx('What the step does')}><Textarea dir="auto" rows={3} value={form.summary} onChange={(e) => set('summary', e.target.value)} disabled={ro} /></Labelled>
          <Labelled label={tx('What the step does (Arabic)')}><Textarea rows={3} dir="rtl" value={form.summaryAr} onChange={(e) => set('summaryAr', e.target.value)} disabled={ro} /></Labelled>
        </div>
        <div className="mt-3 grid gap-3 md:grid-cols-[1fr_1fr]">
          <Labelled label={tx('Drawings of the unit the step opens')} info={tx('The approved-for-construction revision of each type, for the unit being built, opens from the step.')}>
            <div className="flex flex-wrap gap-1.5">
              {docTypes.map((t) => {
                const on = form.docTypes.includes(t);
                return <button key={t} type="button" disabled={ro} onClick={() => set('docTypes', on ? form.docTypes.filter((x: string) => x !== t) : [...form.docTypes, t])} className={cn('rounded-full border px-2.5 py-1 text-xs', on ? 'bg-brand-600 text-white border-brand-600' : 'hover:bg-muted')}>{tx(humanize(t))}</button>;
              })}
            </div>
          </Labelled>
          <Labelled label={tx('Source')} info={tx('Where the content comes from, for example the customer process flow and its revision.')}><Input dir="auto" value={form.source} onChange={(e) => set('source', e.target.value)} disabled={ro} /></Labelled>
        </div>
      </Section>

      {/* Drawings, pictures, videos and CAD files of the guide */}
      <Section
        icon={ImagePlus}
        title={tx('Drawings and pictures')}
        info={tx('Pictures, drawings (PNG, JPG or PDF), short MP4 videos and CAD files (DWG, DXF, STEP, glTF). Pick them below for a line of the instructions, a part, or the photo asked for.')}
        actions={canWrite ? <><input ref={file} type="file" className="hidden" accept="image/*,application/pdf,video/mp4,.dwg,.dxf,.step,.stp,.igs,.iges,.glb,.gltf" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload.mutate(f); }} />
          <Button size="sm" variant="outline" onClick={() => file.current?.click()} disabled={upload.isPending}>{upload.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}{tx('Add file')}</Button></> : undefined}
      >
        {media.length ? (
          <div className="grid gap-3 grid-cols-2 md:grid-cols-3 2xl:grid-cols-4">
            {media.map((m, i) => (
              <div key={m.id} className="rounded-lg border overflow-hidden">
                <button type="button" onClick={() => setView(i)} className="block w-full aspect-[4/3]"><Thumb media={m} className="w-full h-full" fit="contain" /></button>
                <div className="p-2 space-y-1.5">
                  <Input dir="auto" defaultValue={m.title ?? ''} placeholder={tx('Title')} disabled={ro} className="h-8 text-xs" onBlur={(e) => e.target.value !== (m.title ?? '') && patchMedia.mutate({ id: m.id, title: e.target.value })} />
                  <Input defaultValue={m.titleAr ?? ''} placeholder={tx('Title (Arabic)')} dir="rtl" disabled={ro} className="h-8 text-xs" onBlur={(e) => e.target.value !== (m.titleAr ?? '') && patchMedia.mutate({ id: m.id, titleAr: e.target.value })} />
                  <div className="flex items-center gap-1.5">
                    <select value={m.kind ?? ''} disabled={ro} onChange={(e) => patchMedia.mutate({ id: m.id, kind: e.target.value })} className="h-8 flex-1 rounded-md border bg-background px-1.5 text-xs">
                      {q.data.mediaKinds.map((k: string) => <option key={k} value={k}>{tx(MEDIA_KIND_LABEL[k] ?? humanize(k))}</option>)}
                    </select>
                    {canWrite && <button type="button" aria-label={tx('Remove')} onClick={() => dropMedia.mutate(m.id)} className="h-8 w-8 rounded-md border flex items-center justify-center text-muted-foreground hover:text-rose-600"><Trash2 className="w-4 h-4" /></button>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : <div className="text-sm text-muted-foreground">{tx('No files yet')}</div>}
        <Viewer items={media.map((m) => ({ media: m, title: titleOf(m) }))} index={view} onIndex={setView} />
      </Section>

      {/* Instructions */}
      <Section icon={FileText} title={tx('Instructions, in order')} actions={canWrite ? <Button size="sm" variant="outline" onClick={() => set('instructions', [...rows('instructions'), blankLine()])}><Plus className="w-4 h-4" />{tx('Line')}</Button> : undefined}>
        <div className="space-y-2">
          {rows('instructions').map((l, i) => (
            <div key={i} className="grid gap-2 items-start md:grid-cols-[auto_110px_1fr_1fr_auto_auto]">
              <span className="font-mono text-xs text-muted-foreground pt-2.5 w-5 text-end">{i + 1}</span>
              <select value={l.kind} disabled={ro} onChange={(e) => setRow('instructions', i, { kind: e.target.value })} className="h-9 rounded-md border bg-background px-2 text-xs">
                <option value="DO">{tx('Do')}</option><option value="CHECK">{tx('Check')}</option><option value="CAUTION">{tx('Caution')}</option>
              </select>
              <Textarea dir="auto" rows={2} value={l.text} disabled={ro} onChange={(e) => setRow('instructions', i, { text: e.target.value })} className="min-h-9 text-sm" />
              <Textarea rows={2} dir="rtl" value={l.textAr ?? ''} disabled={ro} onChange={(e) => setRow('instructions', i, { textAr: e.target.value })} className="min-h-9 text-sm" />
              {mediaPick(l.mediaId ?? '', (v) => setRow('instructions', i, { mediaId: v }))}
              <RowTools ro={ro} onUp={() => move('instructions', i, -1)} onDown={() => move('instructions', i, 1)} onDrop={() => drop('instructions', i)} />
            </div>
          ))}
          {!rows('instructions').length && <div className="text-sm text-muted-foreground">{tx('No lines yet')}</div>}
        </div>
      </Section>

      <div className="grid gap-4 2xl:grid-cols-2">
        {(['inputs', 'outputs'] as const).map((k) => {
          const dir = k === 'inputs' ? 'from' : 'to';
          return (
            <Section key={k} icon={k === 'inputs' ? PackageOpen : PackageCheck} title={k === 'inputs' ? tx('What goes in') : tx('What comes out')} actions={canWrite ? <Button size="sm" variant="outline" onClick={() => set(k, [...rows(k), blankItem()])}><Plus className="w-4 h-4" />{tx('Item')}</Button> : undefined}>
              <div className="space-y-2">
                {rows(k).map((it, i) => (
                  <div key={i} className="rounded-lg border p-2 grid gap-1.5 grid-cols-2">
                    <Input dir="auto" placeholder={tx('Name')} value={it.name} disabled={ro} onChange={(e) => setRow(k, i, { name: e.target.value })} className="h-8 text-xs" />
                    <Input placeholder={tx('Name (Arabic)')} dir="rtl" value={it.nameAr ?? ''} disabled={ro} onChange={(e) => setRow(k, i, { nameAr: e.target.value })} className="h-8 text-xs" />
                    <Input dir="auto" placeholder={k === 'inputs' ? tx('From') : tx('Goes to')} value={it[dir] ?? ''} disabled={ro} onChange={(e) => setRow(k, i, { [dir]: e.target.value })} className="h-8 text-xs" />
                    <Input placeholder={k === 'inputs' ? tx('From (Arabic)') : tx('Goes to (Arabic)')} dir="rtl" value={it[`${dir}Ar`] ?? ''} disabled={ro} onChange={(e) => setRow(k, i, { [`${dir}Ar`]: e.target.value })} className="h-8 text-xs" />
                    <Input dir="auto" placeholder={tx('Item number')} value={it.itemNo ?? ''} disabled={ro} onChange={(e) => setRow(k, i, { itemNo: e.target.value })} className="h-8 text-xs font-mono" />
                    <div className="flex gap-1.5">{mediaPick(it.mediaId ?? '', (v) => setRow(k, i, { mediaId: v }))}<RowTools ro={ro} onUp={() => move(k, i, -1)} onDown={() => move(k, i, 1)} onDrop={() => drop(k, i)} /></div>
                  </div>
                ))}
                {!rows(k).length && <div className="text-sm text-muted-foreground">{tx('None')}</div>}
              </div>
            </Section>
          );
        })}
      </div>

      <Section icon={ShieldAlert} title={tx('Safety and quality points')} actions={canWrite ? <Button size="sm" variant="outline" onClick={() => set('keyPoints', [...rows('keyPoints'), blankKey()])}><Plus className="w-4 h-4" />{tx('Point')}</Button> : undefined}>
        <div className="space-y-2">
          {rows('keyPoints').map((k, i) => (
            <div key={i} className="grid gap-2 items-start md:grid-cols-[120px_1fr_1fr_auto]">
              <select value={k.kind} disabled={ro} onChange={(e) => setRow('keyPoints', i, { kind: e.target.value })} className="h-9 rounded-md border bg-background px-2 text-xs">
                <option value="SAFETY">{tx('Safety')}</option><option value="QUALITY">{tx('Quality')}</option><option value="TIP">{tx('Good practice')}</option>
              </select>
              <Input dir="auto" value={k.text} disabled={ro} onChange={(e) => setRow('keyPoints', i, { text: e.target.value })} />
              <Input dir="rtl" value={k.textAr ?? ''} disabled={ro} onChange={(e) => setRow('keyPoints', i, { textAr: e.target.value })} />
              <RowTools ro={ro} onUp={() => move('keyPoints', i, -1)} onDown={() => move('keyPoints', i, 1)} onDrop={() => drop('keyPoints', i)} />
            </div>
          ))}
          {!rows('keyPoints').length && <div className="text-sm text-muted-foreground">{tx('None')}</div>}
        </div>
      </Section>

      {/* Photos the operator must take */}
      <Section
        icon={Camera}
        title={tx('Photos the operator takes')}
        info={tx('Each photo asked for is taken on the tablet beside its reference picture. A required photo must be there before the step can be completed.')}
        actions={canWrite ? (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setRules((r) => [...r, blankRule()])} disabled={!guide}><Plus className="w-4 h-4" />{tx('Photo')}</Button>
            <Button size="sm" onClick={() => saveRules.mutate()} disabled={saveRules.isPending || !guide}><Save className="w-4 h-4" />{tx('Save photos')}</Button>
          </div>
        ) : undefined}
      >
        <div className="space-y-2">
          {rules.map((r, i) => (
            <div key={r.id ?? i} className="rounded-lg border p-2 grid gap-1.5 md:grid-cols-[110px_1fr_1fr_auto] items-start">
              <Input dir="auto" placeholder={tx('Code')} value={r.code} disabled={ro} onChange={(e) => setRules((a) => a.map((x, j) => (j === i ? { ...x, code: e.target.value.toUpperCase() } : x)))} className="h-8 text-xs font-mono" />
              <Input dir="auto" placeholder={tx('What the photo shows')} value={r.label} disabled={ro} onChange={(e) => setRules((a) => a.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} className="h-8 text-xs" />
              <Input placeholder={tx('What the photo shows (Arabic)')} dir="rtl" value={r.labelAr ?? ''} disabled={ro} onChange={(e) => setRules((a) => a.map((x, j) => (j === i ? { ...x, labelAr: e.target.value } : x)))} className="h-8 text-xs" />
              <div className="flex items-center gap-1.5">
                {mediaPick(r.referenceId ?? '', (v) => setRules((a) => a.map((x, j) => (j === i ? { ...x, referenceId: v } : x))), (m) => m.mimeType.startsWith('image/'))}
                {canWrite && <button type="button" aria-label={tx('Remove')} onClick={() => setRules((a) => a.filter((_, j) => j !== i))} className="h-8 w-8 rounded-md border flex items-center justify-center text-muted-foreground hover:text-rose-600"><Trash2 className="w-4 h-4" /></button>}
              </div>
              <div />
              <Input dir="auto" placeholder={tx('How to take it')} value={r.hint ?? ''} disabled={ro} onChange={(e) => setRules((a) => a.map((x, j) => (j === i ? { ...x, hint: e.target.value } : x)))} className="h-8 text-xs" />
              <Input placeholder={tx('How to take it (Arabic)')} dir="rtl" value={r.hintAr ?? ''} disabled={ro} onChange={(e) => setRules((a) => a.map((x, j) => (j === i ? { ...x, hintAr: e.target.value } : x)))} className="h-8 text-xs" />
              <div className="flex items-center gap-2 text-xs">
                <label className="flex items-center gap-1"><input type="checkbox" checked={r.isMandatory} disabled={ro} onChange={(e) => setRules((a) => a.map((x, j) => (j === i ? { ...x, isMandatory: e.target.checked } : x)))} />{tx('Required')}</label>
                <Input dir="auto" type="number" min={1} max={10} value={r.minCount} disabled={ro} onChange={(e) => setRules((a) => a.map((x, j) => (j === i ? { ...x, minCount: Number(e.target.value) } : x)))} className="h-8 w-14 text-xs" />
              </div>
            </div>
          ))}
          {!rules.length && <div className="text-sm text-muted-foreground">{guide ? tx('This step asks for no photo') : tx('Save the guide first')}</div>}
        </div>
      </Section>
    </div>
  );
}

function Labelled({ label, info, children }: { label: string; info?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">{label}{info && <InfoTip size="xs">{info}</InfoTip>}</div>
      {children}
    </div>
  );
}

function RowTools({ ro, onUp, onDown, onDrop }: { ro: boolean; onUp: () => void; onDown: () => void; onDrop: () => void }) {
  const { tx } = useTx();
  if (ro) return <span />;
  return (
    <div className="flex gap-0.5">
      <button type="button" aria-label={tx('Up')} onClick={onUp} className="h-9 w-7 rounded-md flex items-center justify-center text-muted-foreground hover:bg-muted"><ArrowUp className="w-3.5 h-3.5" /></button>
      <button type="button" aria-label={tx('Down')} onClick={onDown} className="h-9 w-7 rounded-md flex items-center justify-center text-muted-foreground hover:bg-muted"><ArrowDown className="w-3.5 h-3.5" /></button>
      <button type="button" aria-label={tx('Remove')} onClick={onDrop} className="h-9 w-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>
    </div>
  );
}
