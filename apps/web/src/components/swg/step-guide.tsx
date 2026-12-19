'use client';

/**
 * The guide of a step, as the operator and the reviewer see it: what to do, in
 * order, with the drawing or the picture of each line; what goes in and what
 * comes out; the safety and quality points; the drawings of the unit to open;
 * and the photos the step asks for, each beside the picture of how it should
 * look, taken with the tablet's camera and kept on the step.
 *
 * Pictures come through the signed-in API as blobs and are kept for the
 * session, so going from step to step does not fetch them again.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle, BookOpenCheck, Box, Camera, CheckCircle2, ChevronLeft, ChevronRight, CircleCheck, Download, Eye, FileText, Film, ImageIcon, Images,
  Layers, Lightbulb, Loader2, Maximize2, PackageCheck, PackageOpen, PenTool, Plus, ShieldAlert, ShieldCheck, Trash2, WifiOff,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { fmtDate, humanize, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { useOnline } from '@/lib/offline/use-send';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Mono, Section } from '@/components/swg/ui';
import { InfoTip } from '@/components/swg/info-tip';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

export interface Media { id: string; kind?: string | null; title?: string | null; titleAr?: string | null; mimeType: string; originalName: string; size?: number; createdAt?: string; uploadedByName?: string | null }

// ─────────────────────────────────────────────────────────── files through the API

const urls = new Map<string, Promise<string>>();
/** An object URL for a file the API serves to the signed-in user, fetched once per session. */
function fileUrl(path: string, keep = true): Promise<string> {
  const hit = keep ? urls.get(path) : undefined;
  if (hit) return hit;
  const p = api.blob(path).then((b) => URL.createObjectURL(b));
  if (keep) { urls.set(path, p); p.catch(() => urls.delete(path)); }
  return p;
}
const dl = (id: string) => `/attachments/${id}/download`;

function useFileUrl(path?: string | null, keep = true) {
  const [state, setState] = useState<{ url: string | null; failed: boolean }>({ url: null, failed: false });
  useEffect(() => {
    let live = true;
    setState({ url: null, failed: false });
    if (path) fileUrl(path, keep).then((url) => live && setState({ url, failed: false }), () => live && setState({ url: null, failed: true }));
    return () => { live = false; };
  }, [path, keep]);
  return state;
}

const isImage = (m?: string) => !!m && m.startsWith('image/');
const isVideo = (m?: string) => !!m && m.startsWith('video/');
const isPdf = (m?: string) => m === 'application/pdf';

const KIND_ICON: Record<string, React.ElementType> = { DRAWING: PenTool, CAD: Box, RESULT: CircleCheck, COMPONENT: PackageOpen, PHOTO: ImageIcon, VIDEO: Film, DOCUMENT: FileText };
const KIND_LABEL: Record<string, string> = { DRAWING: 'Drawing', CAD: '3D model', RESULT: 'When done', COMPONENT: 'Part', PHOTO: 'Photo', VIDEO: 'Video', DOCUMENT: 'Document' };

/** A picture (or the sign of a file) that fills its box. */
export function Thumb({ media, path, className, fit = 'cover' }: { media: Pick<Media, 'mimeType' | 'kind'> & { id?: string }; path?: string; className?: string; fit?: 'cover' | 'contain' }) {
  const src = path ?? (media.id ? dl(media.id) : null);
  const { url, failed } = useFileUrl(isImage(media.mimeType) ? src : null);
  const Icon = KIND_ICON[media.kind ?? ''] ?? (isVideo(media.mimeType) ? Film : FileText);
  if (isImage(media.mimeType)) {
    return (
      <div className={cn('relative overflow-hidden bg-muted', className)}>
        {url ? <img src={url} alt="" draggable={false} className={cn('w-full h-full', fit === 'cover' ? 'object-cover' : 'object-contain')} />
          : <div className="absolute inset-0 flex items-center justify-center text-muted-foreground">{failed ? <ImageIcon className="w-5 h-5" /> : <Loader2 className="w-4 h-4 animate-spin" />}</div>}
      </div>
    );
  }
  return <div className={cn('flex items-center justify-center bg-muted text-muted-foreground', className)}><Icon className="w-6 h-6" /></div>;
}

/** The file itself, as large as its box allows: a picture, a video, a PDF, or a download for a CAD file. */
function FileView({ media, path, keep = true }: { media: Media; path: string; keep?: boolean }) {
  const { tx } = useTx();
  const { url, failed } = useFileUrl(path, keep);
  if (failed) return <div className="h-full flex items-center justify-center text-muted-foreground">{tx('The file could not be opened')}</div>;
  if (!url) return <div className="h-full flex items-center justify-center"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;
  if (isImage(media.mimeType)) return <img src={url} alt="" className="w-full h-full object-contain" />;
  if (isVideo(media.mimeType)) return <video src={url} controls playsInline className="w-full h-full bg-black" />;
  if (isPdf(media.mimeType)) return <iframe src={url} title={media.originalName} className="w-full h-full bg-white" />;
  return (
    <div className="h-full flex flex-col items-center justify-center gap-3 text-center p-6">
      <Box className="w-12 h-12 text-muted-foreground" />
      <div className="font-semibold">{media.originalName}</div>
      <a href={url} download={media.originalName} className="inline-flex items-center gap-2 rounded-xl border-2 px-4 h-11 font-semibold hover:bg-accent"><Download className="w-4 h-4" />{tx('Download to open in the CAD viewer')}</a>
    </div>
  );
}

export interface ViewItem { media: Media; path?: string; title: string; caption?: React.ReactNode; keep?: boolean }

/** Full-screen view of a list of files, one at a time, with previous and next. */
export function Viewer({ items, index, onIndex }: { items: ViewItem[]; index: number | null; onIndex: (i: number | null) => void }) {
  const { tx, isRtl } = useTx();
  const it = index != null ? items[index] : null;
  const go = (d: number) => index != null && items.length > 1 && onIndex((index + d + items.length) % items.length);
  useEffect(() => {
    if (index == null) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'ArrowRight') go(isRtl ? -1 : 1); if (e.key === 'ArrowLeft') go(isRtl ? 1 : -1); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });
  return (
    <Dialog open={!!it} onOpenChange={(o) => !o && onIndex(null)}>
      <DialogContent className="sm:max-w-[min(1280px,96vw)] p-0 gap-0 overflow-hidden">
        {it && (
          <>
            <DialogHeader className="px-5 py-3 border-b">
              <DialogTitle className="flex items-center gap-2 text-base pe-8">
                <span className="truncate" dir="auto">{it.title}</span>
                {it.media.kind && <span className="text-xs font-normal text-muted-foreground rounded-md bg-muted px-2 py-0.5">{tx(KIND_LABEL[it.media.kind] ?? humanize(it.media.kind))}</span>}
                {items.length > 1 && <span className="ms-auto text-xs font-normal text-muted-foreground">{(index ?? 0) + 1} / {items.length}</span>}
              </DialogTitle>
            </DialogHeader>
            <div className="relative h-[min(76vh,820px)] bg-neutral-950/95">
              <FileView media={it.media} path={it.path ?? dl(it.media.id)} keep={it.keep !== false} />
              {items.length > 1 && (
                <>
                  <button type="button" aria-label={tx('Previous')} onClick={() => go(-1)} className="absolute start-3 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-white/85 text-neutral-900 shadow flex items-center justify-center hover:bg-white"><ChevronLeft className="w-6 h-6 rtl:rotate-180" /></button>
                  <button type="button" aria-label={tx('Next')} onClick={() => go(1)} className="absolute end-3 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-white/85 text-neutral-900 shadow flex items-center justify-center hover:bg-white"><ChevronRight className="w-6 h-6 rtl:rotate-180" /></button>
                </>
              )}
            </div>
            {it.caption && <div className="px-5 py-3 border-t text-sm text-muted-foreground" dir="auto">{it.caption}</div>}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────────────────────────────────────── photos from the camera

/** A phone picture can be 10 MB; the step keeps it at a size that still shows every bolt. */
async function shrink(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1_500_000) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.86));
    return b && b.size < file.size ? new File([b], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  }
}

// ─────────────────────────────────────────────────────────── the guide of one step

const LINE_TONE: Record<string, string> = {
  DO: 'bg-brand-600 text-white',
  CHECK: 'bg-teal-600 text-white',
  CAUTION: 'bg-amber-500 text-white',
};
const KEY_STYLE: Record<string, { icon: React.ElementType; cls: string; label: string }> = {
  SAFETY: { icon: ShieldAlert, cls: 'border-rose-500/40 bg-rose-500/5 text-rose-800 dark:text-rose-200', label: 'Safety' },
  QUALITY: { icon: ShieldCheck, cls: 'border-teal-500/40 bg-teal-500/5 text-teal-800 dark:text-teal-200', label: 'Quality' },
  TIP: { icon: Lightbulb, cls: 'border-sky-500/40 bg-sky-500/5 text-sky-800 dark:text-sky-200', label: 'Good practice' },
};

/**
 * The guide of a step on one unit. `touch` makes every control finger-sized (the tablet);
 * `onChange` runs after a photo is added or removed, so the screen can ask again what is left.
 */
export function StepGuide({ opId, touch, onChange }: { opId: string; touch?: boolean; onChange?: () => void }) {
  const { tx, pick } = useTx();
  const q = useQuery({ queryKey: ['step-guide', opId], queryFn: () => api.get<Any>(`/production/operations/${opId}/guide`) });
  const [mainId, setMainId] = useState<string | null>(null);
  const [view, setView] = useState<{ items: ViewItem[]; index: number } | null>(null);
  useEffect(() => { setMainId(null); }, [opId]);

  const media: Media[] = q.data?.media ?? [];
  const byId = useMemo(() => new Map(media.map((m) => [m.id, m])), [media]);
  // The large picture: the one asked for, else the first drawing, else the first picture.
  const main = (mainId && byId.get(mainId)) || media.find((m) => m.kind === 'DRAWING') || media.find((m) => isImage(m.mimeType)) || media[0];
  const titleOf = (m: Media) => pick(m, 'title') || m.originalName;
  const gallery: ViewItem[] = media.map((m) => ({ media: m, title: titleOf(m) }));
  const openMedia = (id: string) => { const i = media.findIndex((m) => m.id === id); if (i >= 0) setView({ items: gallery, index: i }); };

  if (q.isLoading) return <div className="rounded-2xl border bg-card p-6 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>;
  if (!q.data) return null;
  const { guide, documents, evidence, operation } = q.data;
  if (!guide && !documents.length && !evidence.rules.length && !evidence.extra.length) return null;

  const lines: Any[] = guide?.instructions ?? [];
  const inputs: Any[] = guide?.inputs ?? [];
  const outputs: Any[] = guide?.outputs ?? [];
  const keys: Any[] = guide?.keyPoints ?? [];

  return (
    <div className="space-y-4" data-testid="step-guide">
      {guide && (
        <Section
          icon={BookOpenCheck}
          title={<span className="flex items-center gap-2">{tx('How to do this step')}<span className="text-[11px] font-mono font-normal rounded-md bg-muted px-1.5 py-0.5">{tx('Rev')} {guide.revision}</span></span>}
          info={[
            guide.approvedAt ? tx('Approved by {{who}} on {{when}}.', { who: guide.approvedBy ?? '—', when: fmtDate(guide.approvedAt) }) : tx('This revision is not approved yet.'),
            guide.source ? `${tx('Source')}: ${guide.source}` : null,
          ].filter(Boolean).join('\n')}
          bodyClassName="p-0"
        >
          {(guide.summary || guide.summaryAr) && <p className={cn('px-4 pt-3 leading-relaxed', touch ? 'text-base' : 'text-sm')} dir="auto">{pick(guide, 'summary')}</p>}

          <div className="grid gap-4 p-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
            {/* The large picture, and the others below it */}
            {main ? (
              <div className="space-y-2 min-w-0">
                <button type="button" onClick={() => openMedia(main.id)} className="group relative block w-full aspect-[4/3] rounded-xl border overflow-hidden bg-white dark:bg-neutral-900">
                  {isImage(main.mimeType) ? <Thumb media={main} fit="contain" className="absolute inset-0 bg-white dark:bg-neutral-900" />
                    : <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-muted-foreground">{React.createElement(KIND_ICON[main.kind ?? ''] ?? FileText, { className: 'w-12 h-12' })}<span className="text-sm font-medium">{tx('Tap to open')}</span></div>}
                  <span className="absolute top-2 start-2 rounded-md bg-black/65 text-white text-xs px-2 py-1 max-w-[85%] truncate" dir="auto">{titleOf(main)}</span>
                  <span className="absolute bottom-2 end-2 rounded-full bg-black/60 text-white p-2 opacity-80 group-hover:opacity-100"><Maximize2 className="w-4 h-4" /></span>
                </button>
                {media.length > 1 && (
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {media.map((m) => (
                      <button key={m.id} type="button" onClick={() => setMainId(m.id)} title={titleOf(m)}
                        className={cn('relative shrink-0 rounded-lg border-2 overflow-hidden', touch ? 'w-24 h-[72px]' : 'w-20 h-[60px]', main.id === m.id ? 'border-brand-600' : 'border-transparent hover:border-brand-300')}>
                        <Thumb media={m} className="w-full h-full" />
                        {m.kind && <span className="absolute bottom-0 inset-x-0 bg-black/55 text-white text-[10px] leading-4 truncate px-1">{tx(KIND_LABEL[m.kind] ?? humanize(m.kind))}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : null}

            {/* What to do, in order */}
            {lines.length > 0 && (
              <ol className="space-y-2 min-w-0">
                {lines.map((l, i) => {
                  const m = l.mediaId ? byId.get(l.mediaId) : null;
                  return (
                    <li key={i} className={cn('flex items-start gap-3 rounded-xl border px-3 py-2.5', l.kind === 'CAUTION' && 'border-amber-500/40 bg-amber-500/5', l.kind === 'CHECK' && 'border-teal-500/30')}>
                      <span className={cn('shrink-0 rounded-full flex items-center justify-center font-bold', touch ? 'w-8 h-8 text-sm' : 'w-7 h-7 text-xs', LINE_TONE[l.kind ?? 'DO'] ?? LINE_TONE.DO)}>
                        {l.kind === 'CAUTION' ? <AlertTriangle className="w-4 h-4" /> : l.kind === 'CHECK' ? <CheckCircle2 className="w-4 h-4" /> : i + 1}
                      </span>
                      <span className={cn('flex-1 min-w-0 leading-snug pt-1', touch ? 'text-base' : 'text-sm')} dir="auto">{pick(l, 'text')}</span>
                      {m && (
                        <button type="button" onClick={() => setMainId(m.id)} onDoubleClick={() => openMedia(m.id)} title={titleOf(m)} className={cn('shrink-0 rounded-lg overflow-hidden border-2', main?.id === m.id ? 'border-brand-600' : 'border-transparent hover:border-brand-300')}>
                          <Thumb media={m} className={touch ? 'w-16 h-12' : 'w-14 h-10'} />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>

          {/* What goes in, what comes out */}
          {(inputs.length > 0 || outputs.length > 0) && (
            <div className="grid gap-4 px-4 pb-4 md:grid-cols-2">
              <ItemList icon={PackageOpen} title={tx('What you need')} items={inputs} dir="from" byId={byId} onOpen={openMedia} touch={touch} />
              <ItemList icon={PackageCheck} title={tx('What comes out')} items={outputs} dir="to" byId={byId} onOpen={openMedia} touch={touch} />
            </div>
          )}

          {keys.length > 0 && (
            <div className="grid gap-2 px-4 pb-4 sm:grid-cols-2">
              {keys.map((k, i) => {
                const s = KEY_STYLE[k.kind ?? 'TIP'] ?? KEY_STYLE.TIP;
                return (
                  <div key={i} className={cn('flex items-start gap-2.5 rounded-xl border px-3 py-2.5', s.cls)}>
                    <s.icon className="w-5 h-5 shrink-0 mt-0.5" />
                    <div className="min-w-0"><div className="text-[11px] font-semibold uppercase tracking-wide opacity-80">{tx(s.label)}</div><div className={cn('leading-snug', touch ? 'text-base' : 'text-sm')} dir="auto">{pick(k, 'text')}</div></div>
                  </div>
                );
              })}
            </div>
          )}
        </Section>
      )}

      {documents.length > 0 && <StepDocuments opId={opId} documents={documents} touch={touch} />}

      {(evidence.rules.length > 0 || evidence.extra.length > 0 || q.data.canAddEvidence) && (
        <EvidencePanel opId={opId} status={operation.status} evidence={evidence} canAdd={q.data.canAddEvidence} touch={touch} onChange={onChange} />
      )}

      {view && <Viewer items={view.items} index={view.index} onIndex={(i) => setView(i == null ? null : { ...view, index: i })} />}
    </div>
  );
}

function ItemList({ icon: Icon, title, items, dir, byId, onOpen, touch }: { icon: React.ElementType; title: string; items: Any[]; dir: 'from' | 'to'; byId: Map<string, Media>; onOpen: (id: string) => void; touch?: boolean }) {
  const { pick } = useTx();
  if (!items.length) return <div />;
  return (
    <div className="rounded-xl border">
      <div className="flex items-center gap-2 px-3 py-2 border-b text-sm font-semibold"><Icon className="w-4 h-4 text-brand-600" />{title}<span className="text-xs font-normal text-muted-foreground">{items.length}</span></div>
      <ul className="divide-y">
        {items.map((it, i) => {
          const m = it.mediaId ? byId.get(it.mediaId) : null;
          const where = pick(it, dir);
          return (
            <li key={i} className="flex items-center gap-3 px-3 py-2">
              {m ? (
                <button type="button" onClick={() => onOpen(m.id)} className="shrink-0 rounded-lg overflow-hidden border"><Thumb media={m} className={touch ? 'w-16 h-12' : 'w-12 h-9'} /></button>
              ) : <span className={cn('shrink-0 rounded-lg bg-muted flex items-center justify-center text-muted-foreground', touch ? 'w-16 h-12' : 'w-12 h-9')}><Layers className="w-4 h-4" /></span>}
              <span className="min-w-0">
                <span className={cn('block font-medium leading-snug', touch ? 'text-base' : 'text-sm')} dir="auto">{pick(it)}</span>
                <span className="block text-xs text-muted-foreground" dir="auto">{[it.itemNo, where].filter(Boolean).join(' · ')}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The unit's approved drawings the step works to; each open is recorded against the step. */
function StepDocuments({ opId, documents, touch }: { opId: string; documents: Any[]; touch?: boolean }) {
  const { tx, pick } = useTx();
  const [view, setView] = useState<number | null>(null);
  const withFile = documents.filter((d) => d.file);
  const items: ViewItem[] = withFile.map((d) => ({
    media: { id: d.file.id, mimeType: d.file.mimeType, originalName: d.file.originalName, kind: 'DOCUMENT' },
    path: `/production/operations/${opId}/documents/${d.revisionId}/file`,
    title: `${d.docNo} · ${tx('Rev')} ${d.revision} · ${pick(d, 'title')}`,
    keep: false,
  }));
  return (
    <Section icon={FileText} title={tx('Drawings for this step')} info={tx('Approved-for-construction revisions of this unit. Each time one is opened, the step records who opened which revision.')}>
      <ul className="grid gap-2 md:grid-cols-2">
        {documents.map((d) => {
          const i = withFile.indexOf(d);
          return (
            <li key={d.revisionId} className="flex items-center gap-3 rounded-xl border px-3 py-2">
              <FileText className="w-5 h-5 text-brand-600 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2"><Mono className="text-sm">{d.docNo}</Mono><span className="text-xs text-muted-foreground">{tx(humanize(d.type))} · {tx('Rev')} {d.revision}</span></span>
                <span className="block text-sm text-muted-foreground truncate" dir="auto">{pick(d, 'title')}</span>
              </span>
              {d.lastOpened && <InfoTip label={tx('Opened')}>{tx('Last opened by {{who}} on {{when}}', { who: d.lastOpened.user?.name ?? '—', when: fmtDate(d.lastOpened.createdAt, true) })}</InfoTip>}
              {d.file ? (
                <button type="button" onClick={() => setView(i)} className={cn('shrink-0 inline-flex items-center gap-1.5 rounded-lg border-2 px-3 font-semibold hover:bg-accent', touch ? 'h-11 text-sm' : 'h-8 text-xs')}>
                  <Eye className="w-4 h-4" />{tx('Open')}
                </button>
              ) : <span className="text-xs text-muted-foreground shrink-0">{tx('No file yet')}</span>}
            </li>
          );
        })}
      </ul>
      <Viewer items={items} index={view} onIndex={setView} />
    </Section>
  );
}

/** The photos a step asks for: how it should look beside what was done. */
function EvidencePanel({ opId, status, evidence, canAdd, touch, onChange }: { opId: string; status: string; evidence: { rules: Any[]; extra: Any[] }; canAdd: boolean; touch?: boolean; onChange?: () => void }) {
  const { tx, pick } = useTx();
  const online = useOnline();
  const me = useAuthStore((s) => s.user?.id);
  const can = useAuthStore((s) => s.hasPermission);
  const input = useRef<HTMLInputElement>(null);
  const forRule = useRef<string | null>(null);
  const [view, setView] = useState<{ items: ViewItem[]; index: number } | null>(null);

  const add = useAction(async ({ file, ruleId }: { file: File; ruleId: string | null }) => {
    const fd = new FormData();
    fd.append('file', await shrink(file));
    if (ruleId) fd.append('ruleId', ruleId);
    return api.upload(`/production/operations/${opId}/evidence`, fd);
  }, { success: tx('Photo saved on the step'), onDone: () => onChange?.() });
  const remove = useAction((id: string) => api.delete(`/production/operations/${opId}/evidence/${id}`), { success: tx('Photo removed'), onDone: () => onChange?.() });

  const shoot = (ruleId: string | null) => { forRule.current = ruleId; input.current?.click(); };
  const asked = evidence.rules.filter((r) => r.isMandatory);
  const done = asked.filter((r) => r.ok).length;
  const mayAdd = canAdd && online;
  const mayRemove = (p: Any) => canAdd && (p.uploadedById === me || can('quality:write') || can('production:approve'));

  const photoItems = (photos: Any[], label: string): ViewItem[] => photos.map((p) => ({
    media: p, title: label, caption: [p.uploadedByName, fmtDate(p.createdAt, true), p.description].filter(Boolean).join(' · '),
  }));

  return (
    <Section
      icon={Camera}
      title={<span className="flex items-center gap-2">{tx('Photos of your work')}{asked.length > 0 && <span className={cn('text-xs font-semibold rounded-full px-2 py-0.5', done === asked.length ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300')}>{done}/{asked.length}</span>}</span>}
      info={tx('Take each photo from the same view as the picture beside it. The photos stay on the step with your name and the time, for the supervisor, quality and the data book. The step cannot be completed while a photo it asks for is missing.')}
      actions={mayAdd ? (
        <button type="button" onClick={() => shoot(null)} disabled={add.isPending} className={cn('inline-flex items-center gap-1.5 rounded-lg border px-3 font-medium hover:bg-accent disabled:opacity-50', touch ? 'h-11 text-sm' : 'h-8 text-xs')}>
          <Plus className="w-4 h-4" />{tx('Another photo')}
        </button>
      ) : undefined}
    >
      <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" data-testid="evidence-input"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) add.mutate({ file: f, ruleId: forRule.current }); }} />

      {canAdd && !online && <div className="mb-3 flex items-center gap-2 rounded-xl border-2 border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm font-medium"><WifiOff className="w-4 h-4" />{tx('Photos are sent with the network. Take them when the network is back.')}</div>}

      <div className="space-y-3">
        {evidence.rules.map((r) => (
          <div key={r.id} className={cn('rounded-xl border-2 p-3', r.ok ? 'border-emerald-500/30' : r.isMandatory ? 'border-amber-500/40' : 'border-border')} data-testid={`evidence-rule-${r.code}`}>
            <div className="flex items-center gap-2 mb-2.5">
              {r.ok && r.have > 0 ? <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" /> : <Camera className={cn('w-5 h-5 shrink-0', r.isMandatory ? 'text-amber-600' : 'text-muted-foreground')} />}
              <span className={cn('font-semibold', touch ? 'text-base' : 'text-sm')} dir="auto">{pick(r, 'label')}</span>
              {(r.hint || r.hintAr) && <InfoTip>{pick(r, 'hint')}</InfoTip>}
              <span className="ms-auto text-xs text-muted-foreground">{r.isMandatory ? tx('{{have}} of {{need}}', { have: Math.min(r.have, r.minCount), need: r.minCount }) : tx('Optional')}</span>
            </div>
            <div className="grid gap-3 grid-cols-2">
              <figure className="min-w-0">
                <figcaption className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">{tx('How it should look')}</figcaption>
                {r.reference ? (
                  <button type="button" onClick={() => setView({ items: [{ media: r.reference, title: pick(r, 'label') }], index: 0 })} className="block w-full aspect-[4/3] rounded-lg overflow-hidden border">
                    <Thumb media={r.reference} className="w-full h-full" />
                  </button>
                ) : <div className="aspect-[4/3] rounded-lg border border-dashed flex items-center justify-center text-muted-foreground"><Images className="w-6 h-6" /></div>}
              </figure>
              <figure className="min-w-0">
                <figcaption className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">{tx('Your photo')}</figcaption>
                {r.photos.length ? (
                  <PhotoGrid photos={r.photos} onOpen={(i) => setView({ items: photoItems(r.photos, pick(r, 'label')), index: i })} onRemove={(p) => mayRemove(p) && remove.mutate(p.id)} canRemove={mayRemove} busy={remove.isPending}
                    more={mayAdd && r.have < Math.max(r.minCount, 6) ? () => shoot(r.id) : undefined} pending={add.isPending && forRule.current === r.id} />
                ) : mayAdd ? (
                  <button type="button" onClick={() => shoot(r.id)} disabled={add.isPending}
                    className="w-full aspect-[4/3] rounded-lg border-2 border-dashed border-brand-500/50 bg-brand-500/5 flex flex-col items-center justify-center gap-1.5 text-brand-700 dark:text-brand-300 hover:bg-brand-500/10 active:scale-[0.99] disabled:opacity-50 transition">
                    {add.isPending && forRule.current === r.id ? <Loader2 className="w-7 h-7 animate-spin" /> : <Camera className="w-8 h-8" />}
                    <span className="font-semibold text-sm">{tx('Take photo')}</span>
                  </button>
                ) : (
                  <div className="aspect-[4/3] rounded-lg border border-dashed flex flex-col items-center justify-center gap-1 text-center text-muted-foreground text-xs px-3">
                    <Camera className="w-6 h-6" />{status === 'COMPLETED' ? tx('No photo was taken') : tx('Start the step to take the photo')}
                  </div>
                )}
              </figure>
            </div>
          </div>
        ))}

        {evidence.extra.length > 0 && (
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">{tx('Other photos')}</div>
            <PhotoGrid photos={evidence.extra} cols={4} onOpen={(i) => setView({ items: photoItems(evidence.extra, tx('Other photos')), index: i })} onRemove={(p) => mayRemove(p) && remove.mutate(p.id)} canRemove={mayRemove} busy={remove.isPending} />
          </div>
        )}
        {!evidence.rules.length && !evidence.extra.length && <div className="text-sm text-muted-foreground">{tx('No photos yet')}</div>}
      </div>
      {view && <Viewer items={view.items} index={view.index} onIndex={(i) => setView(i == null ? null : { ...view, index: i })} />}
    </Section>
  );
}

function PhotoGrid({ photos, onOpen, onRemove, canRemove, busy, more, pending, cols = 2 }: { photos: Any[]; onOpen: (i: number) => void; onRemove: (p: Any) => void; canRemove: (p: Any) => boolean; busy?: boolean; more?: () => void; pending?: boolean; cols?: number }) {
  const { tx } = useTx();
  const one = photos.length === 1 && !more;
  return (
    <div className={cn('grid gap-1.5', one ? 'grid-cols-1' : cols === 4 ? 'grid-cols-4' : 'grid-cols-2')}>
      {photos.map((p, i) => (
        <div key={p.id} className={cn('relative rounded-lg overflow-hidden border', one ? 'aspect-[4/3]' : 'aspect-square')}>
          <button type="button" onClick={() => onOpen(i)} className="absolute inset-0"><Thumb media={p} className="w-full h-full" /></button>
          <span className="absolute bottom-0 inset-x-0 bg-black/55 text-white text-[10px] leading-4 px-1.5 truncate pointer-events-none">{[p.uploadedByName, fmtDate(p.createdAt, true)].filter(Boolean).join(' · ')}</span>
          {canRemove(p) && (
            <button type="button" aria-label={tx('Remove photo')} disabled={busy} onClick={() => onRemove(p)} className="absolute top-1 end-1 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-rose-600 disabled:opacity-50">
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      ))}
      {more && (
        <button type="button" onClick={more} disabled={pending} className="aspect-square rounded-lg border-2 border-dashed flex flex-col items-center justify-center gap-1 text-muted-foreground hover:bg-accent disabled:opacity-50">
          {pending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Camera className="w-5 h-5" />}<span className="text-xs">{tx('Add')}</span>
        </button>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────── a whole unit, for review

/** Every step of a unit with the photos it asked for beside the photos taken: for the supervisor, quality and the data book. */
export function UnitEvidence({ panelId }: { panelId: string }) {
  const { tx, pick } = useTx();
  const q = useQuery({ queryKey: ['unit-evidence', panelId], queryFn: () => api.get<Any>(`/production/units/${panelId}/evidence`) });
  const [view, setView] = useState<{ items: ViewItem[]; index: number } | null>(null);
  const [all, setAll] = useState(false);
  if (!q.data) return null;
  const steps: Any[] = q.data.steps.filter((s: Any) => s.rules.length || s.extra.length);
  if (!steps.length) return null;
  const { totals } = q.data;
  const shown = all ? steps : steps.filter((s) => s.status === 'COMPLETED' || s.rules.some((r: Any) => r.have) || s.extra.length || ['IN_PROGRESS', 'PAUSED'].includes(s.status));

  return (
    <Section
      icon={Camera}
      title={<span className="flex items-center gap-2">{tx('Photos of the work')}<span className={cn('text-xs font-semibold rounded-full px-2 py-0.5', totals.done === totals.asked ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-muted text-muted-foreground')}>{tx('{{have}} of {{need}}', { have: totals.done, need: totals.asked })}</span></span>}
      info={tx('For each step that asks for photos: the picture of how it should look, and the photos the operator took, with who and when.')}
      actions={steps.length !== shown.length || all ? <button type="button" onClick={() => setAll((v) => !v)} className="text-xs font-medium text-brand-700 dark:text-brand-300 hover:underline">{all ? tx('Only steps with work') : tx('All {{n}} steps', { n: steps.length })}</button> : undefined}
      bodyClassName="p-0"
    >
      {shown.length ? (
        <ul className="divide-y">
          {shown.map((s) => (
            <li key={s.id} className="px-4 py-3">
              <div className="flex items-center gap-2 flex-wrap mb-2">
                <span className="font-mono text-xs text-muted-foreground">{s.opNo}</span>
                <span className="text-sm font-semibold" dir="auto">{pick(s)}</span>
                {s.clientStep && <Mono className="text-[11px] text-muted-foreground">{s.clientStep}</Mono>}
                <span className="ms-auto text-xs text-muted-foreground">{[s.performedBy, s.completedAt ? fmtDate(s.completedAt, true) : tx(humanize(s.status))].filter(Boolean).join(' · ')}</span>
              </div>
              <div className="flex flex-wrap gap-4">
                {s.rules.map((r: Any) => (
                  <div key={r.id} className="flex items-start gap-1.5">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1 text-xs font-medium max-w-[260px]">
                        {r.ok && r.have ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> : <Camera className="w-3.5 h-3.5 text-amber-600 shrink-0" />}
                        <span className="truncate" dir="auto">{pick(r, 'label')}</span>
                      </div>
                      <div className="flex gap-1.5">
                        {r.reference && (
                          <button type="button" title={tx('How it should look')} onClick={() => setView({ items: [{ media: r.reference, title: pick(r, 'label') }, ...r.photos.map((p: Any) => ({ media: p, title: pick(r, 'label'), caption: [p.uploadedByName, fmtDate(p.createdAt, true)].filter(Boolean).join(' · ') }))], index: 0 })} className="relative rounded-md overflow-hidden border-2 border-dashed border-muted-foreground/30">
                            <Thumb media={r.reference} className="w-24 h-[72px] opacity-80" />
                            <span className="absolute bottom-0 inset-x-0 bg-black/55 text-white text-[10px] leading-4 px-1 truncate">{tx('Expected')}</span>
                          </button>
                        )}
                        {r.photos.map((p: Any, i: number) => (
                          <button key={p.id} type="button" onClick={() => setView({ items: [...(r.reference ? [{ media: r.reference, title: pick(r, 'label') }] : []), ...r.photos.map((x: Any) => ({ media: x, title: pick(r, 'label'), caption: [x.uploadedByName, fmtDate(x.createdAt, true)].filter(Boolean).join(' · ') }))], index: i + (r.reference ? 1 : 0) })} className="relative rounded-md overflow-hidden border-2 border-emerald-500/40">
                            <Thumb media={p} className="w-24 h-[72px]" />
                          </button>
                        ))}
                        {!r.photos.length && <div className="w-24 h-[72px] rounded-md border-2 border-dashed flex items-center justify-center text-muted-foreground"><Camera className="w-4 h-4" /></div>}
                      </div>
                    </div>
                  </div>
                ))}
                {s.extra.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-muted-foreground">{tx('Other photos')}</div>
                    <div className="flex gap-1.5">
                      {s.extra.map((p: Any, i: number) => (
                        <button key={p.id} type="button" onClick={() => setView({ items: s.extra.map((x: Any) => ({ media: x, title: pick(s), caption: [x.uploadedByName, fmtDate(x.createdAt, true)].filter(Boolean).join(' · ') })), index: i })} className="rounded-md overflow-hidden border">
                          <Thumb media={p} className="w-24 h-[72px]" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : <div className="px-4 py-6 text-sm text-muted-foreground">{tx('No step has photos yet')}</div>}
      {view && <Viewer items={view.items} index={view.index} onIndex={(i) => setView(i == null ? null : { ...view, index: i })} />}
    </Section>
  );
}
