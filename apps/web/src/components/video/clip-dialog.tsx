'use client';

/**
 * The camera clip of a safety alert or of a vision inspection: watch it, take
 * it out as a video that carries its own proof, attach or replace it.
 *
 * The exported video is the clip under a band (the plant, the alert or the
 * unit, the day and the hour of the event) and over a strip (the camera and
 * its area, who took the video out and when). It is made in the browser from
 * the clip as it plays, so it takes as long as the clip; the API writes the
 * export to the audit trail first and gives the name and the hour printed on
 * the strip.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Film, ImageDown, Loader2, Paperclip, Play, ShieldCheck, Sparkles, Trash2, Upload, X } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { usePlantSettings } from '@/lib/plant';
import { dateLocale, useTx } from '@/lib/swg';
import { useRefusal } from '@/lib/said';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { clipBitrate, clipFrame, clipName, clock, fileSize } from './clip-file';
import { composer, recordFormat, saveBlob, startRecording, videoDrive, type BandInfo, type FootInfo, type Recording } from './compose';

export interface Clip {
  id: string;
  target: 'alert' | 'inspection';
  entityId: string;
  no: string | null;
  mimeType: string;
  size: number;
  sample: boolean;
  storedAt: string;
  storedBy: string | null;
  eventAt: string | null;
  camera: { code: string; name: string; area: string | null; areaAr: string | null } | null;
  retention: { code: string; days: number } | null;
  keptUntil: string | null;
}

/** What the page knows of the event the clip belongs to: its words for the titles, the band and the file name. */
export interface ClipSubject {
  target: 'alert' | 'inspection';
  id: string;
  /** SA-0002, or the serial of the unit */
  no: string;
  /** "Safety alert SA-0002 · Zone intrusion": the line of the band */
  title: string;
  eventAt: string;
  facts: Array<[string, React.ReactNode]>;
}

const MAX_BYTES = 60 * 1024 * 1024;

/** The clips of the plant by the record they belong to. Empty for someone who may not see cameras. */
export function useClips() {
  const has = useAuthStore((s) => s.hasPermission);
  const q = useQuery({ queryKey: ['clips'], enabled: has('vision:read'), queryFn: () => api.get<Clip[]>('/safety/clips') });
  const byEntity = useMemo(() => new Map((q.data ?? []).map((c) => [c.entityId, c])), [q.data]);
  return { byEntity, isLoading: q.isLoading };
}

/**
 * What the reader may do with footage, as the API decides it: watch it; store
 * a clip with its event (the camera side, or the people answerable for the
 * event); take it out or remove it (only someone who is both).
 */
export function useClipRights(target: 'alert' | 'inspection') {
  const has = useAuthStore((s) => s.hasPermission);
  const view = has('vision:read');
  const own = has(target === 'alert' ? 'safety:write' : 'quality:write');
  return { view, store: view && (has('vision:write') || own), takeOut: view && has('vision:write') && own };
}

/** The small button of a table row or a header: opens the clip, or offers to attach one to whoever may. */
export function ClipButton({ clip, target, onOpen, className }: { clip: Clip | undefined; target: 'alert' | 'inspection'; onOpen: () => void; className?: string }) {
  const { tx } = useTx();
  const rights = useClipRights(target);
  if (!rights.view) return null;
  if (clip) {
    return (
      <Button size="sm" variant="outline" className={cn('gap-1.5', className)} onClick={onOpen} data-guide="clip-open" title={tx('Watch the camera clip of this event')}>
        <Play className="h-3.5 w-3.5 fill-current" />{tx('Clip')}
      </Button>
    );
  }
  if (!rights.store) return null;
  return (
    <Button size="sm" variant="ghost" className={cn('gap-1.5 text-muted-foreground', className)} onClick={onOpen} data-guide="clip-attach" title={tx('Attach the camera clip of this event')}>
      <Paperclip className="h-3.5 w-3.5" />{tx('Attach clip')}
    </Button>
  );
}

type Phase = 'idle' | 'exporting' | 'saving';

export function ClipDialog({ subject, clip, open, onOpenChange }: { subject: ClipSubject | null; clip: Clip | undefined; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { tx, lang } = useTx();
  const { toast } = useToast();
  const refusal = useRefusal();
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const { data: settings } = usePlantSettings();
  const rights = useClipRights(subject?.target ?? 'alert');
  const zone = settings?.plant.timezone;
  const rtl = lang === 'ar';

  // the file of the clip, fetched once with the session and played from memory
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [length, setLength] = useState(0);
  const clipId = open ? clip?.id ?? null : null;
  useEffect(() => {
    setUrl(null); setFailed(false); setLength(0);
    if (!clipId) return;
    let alive = true;
    let made: string | null = null;
    api.blob(`/safety/clips/${clipId}/file`, { timeout: 0 })
      .then((b) => { if (!alive) return; made = URL.createObjectURL(b); setUrl(made); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [clipId]);

  const playerRef = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [done, setDone] = useState(0);
  const [busy, setBusy] = useState<null | 'upload' | 'sample' | 'remove' | 'picture' | 'original'>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const work = useRef<{ rec: Recording; video: HTMLVideoElement; stop: () => void } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const say = useCallback((e: unknown, fallback: string) => {
    if (!(e as { response?: unknown })?.response) { toast({ title: tx(fallback), variant: 'destructive' }); return; }
    const r = refusal(e);
    toast({ title: r.title, description: r.problems.length ? r.problems.join(' · ') : undefined, variant: 'destructive' });
  }, [refusal, toast, tx]);

  const eventAt = useMemo(() => new Date(subject?.eventAt ?? clip?.eventAt ?? Date.now()), [subject?.eventAt, clip?.eventAt]);
  const day = (d: Date) => d.toLocaleDateString(dateLocale(), { day: '2-digit', month: 'short', year: 'numeric', timeZone: zone });
  const hour = (d: Date, seconds = true) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}), hourCycle: 'h23', timeZone: zone });
  const plantName = (rtl && settings?.plant.nameAr) || settings?.plant.name || '';
  const area = clip?.camera ? (rtl && clip.camera.areaAr) || clip.camera.area : null;

  /** The words of the band and of the strip, for a video that is `at` seconds into the clip. */
  const words = useCallback((video: HTMLVideoElement, by: string, at: Date) => {
    const info = (): BandInfo => ({
      plant: plantName, title: subject?.title ?? '', mode: 'camera', modeLabel: tx('Camera clip'), day: day(eventAt), time: hour(eventAt),
      progress: video.duration > 0 ? Math.min(1, video.currentTime / video.duration) : null, rtl,
    });
    // a camera has one name, as the plant typed it: beside Arabic words the strip keeps to the code and the area
    const lead = clip?.camera ? [`${tx('Camera')} ${clip.camera.code}`, rtl && clip.camera.areaAr ? null : clip.camera.name, area].filter(Boolean).join(' · ') : subject?.no ?? '';
    const foot = (): FootInfo => ({ lead, tail: `${tx('Exported by')} ${by} · ${day(at)} ${hour(at, false)}`, rtl });
    return { info, foot };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plantName, subject?.title, subject?.no, clip?.camera, area, eventAt, rtl, zone, tx]);

  /** The export is written to the audit trail before anything leaves; the answer is who and when, for the strip. */
  const stamp = useCallback(async () => {
    const r = await api.post<{ by: string | null; at: string }>(`/safety/clips/${clip!.id}/export`);
    // the person is the one the API wrote down; an Arabic strip reads their Arabic name
    return { by: (rtl && user?.nameAr) || r.by || user?.name || '', at: new Date(r.at) };
  }, [clip, user?.name, user?.nameAr, rtl]);

  /** A second copy of the clip, out of sight, to play from its start while the video is made. */
  const hidden = useCallback((src: string) => new Promise<HTMLVideoElement>((resolve, reject) => {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0;pointer-events:none';
    v.onloadeddata = () => resolve(v);
    v.onerror = () => { v.remove(); reject(new Error('The clip could not be read')); };
    document.body.appendChild(v);
    v.src = src;
  }), []);

  const endWork = useCallback(() => {
    const w = work.current;
    work.current = null;
    if (!w) return;
    w.stop();
    w.video.pause(); w.video.removeAttribute('src'); w.video.load(); w.video.remove();
  }, []);

  const exportVideo = useCallback(async () => {
    if (!clip || !subject || !url || phase !== 'idle') return;
    if (!recordFormat()) { toast({ title: tx('This browser cannot record video'), description: tx('Use a recent Chrome, Edge, Firefox or Safari.'), variant: 'destructive' }); return; }
    setPhase('exporting'); setDone(0);
    playerRef.current?.pause();
    try {
      const who = await stamp();
      const video = await hidden(url);
      const frame = clipFrame(video.videoWidth, video.videoHeight);
      const { info, foot } = words(video, who.by, who.at);
      const rec = startRecording({
        source: video, sourceSize: () => ({ width: video.videoWidth, height: video.videoHeight }), frame, info, foot, background: '#000000',
        drive: videoDrive(video), bitrate: clipBitrate(frame), onLimit: () => video.pause(),
      });
      const finished = new Promise<'ended' | 'left'>((resolve) => {
        video.onended = () => resolve('ended');
        video.onpause = () => { if (!video.ended) resolve('ended'); };
        // a tab in the background is not drawn: the video would hold a frozen picture
        const hide = () => { if (document.hidden) resolve('left'); };
        document.addEventListener('visibilitychange', hide);
        work.current = { rec, video, stop: () => document.removeEventListener('visibilitychange', hide) };
      });
      const tick = window.setInterval(() => setDone(video.currentTime), 200);
      let how: 'ended' | 'left';
      try {
        video.currentTime = 0;
        await video.play();
        how = await finished;
      } finally { window.clearInterval(tick); }
      if (!work.current) return;                 // cancelled meanwhile
      if (how === 'left') {
        rec.cancel(); endWork(); setPhase('idle');
        toast({ title: tx('The video was not made'), description: tx('Keep this page in front while the video is made, then export again.'), variant: 'destructive' });
        return;
      }
      setPhase('saving');
      // the last picture of the clip reaches the recorder before it stops
      await new Promise((r) => setTimeout(r, 180));
      const out = await rec.stop();
      endWork();
      const name = clipName(subject.no, clip.camera?.code, eventAt, out.ext, zone);
      const saved = saveBlob(out.blob, name);
      setTimeout(saved.release, 60_000);
      toast({ title: tx('Video saved to your downloads'), description: <span dir="ltr" className="block break-all font-mono text-xs">{name}</span>, variant: 'success' });
    } catch (e) {
      work.current?.rec.cancel(); endWork();
      say(e, 'The video could not be made');
    } finally { setPhase('idle'); }
  }, [clip, subject, url, phase, stamp, hidden, words, endWork, eventAt, zone, toast, tx, say]);

  const cancelExport = useCallback(() => { work.current?.rec.cancel(); endWork(); setPhase('idle'); }, [endWork]);
  // leaving the dialog or the page ends an export that is running
  useEffect(() => { if (!open) cancelExport(); }, [open, cancelExport]);
  useEffect(() => () => { work.current?.rec.cancel(); endWork(); }, [endWork]);

  /** One picture of the clip where the player stands, with the same band and strip. */
  const savePicture = useCallback(async () => {
    const video = playerRef.current;
    if (!clip || !subject || !video || busy) return;
    setBusy('picture');
    try {
      const who = await stamp();
      const frame = clipFrame(video.videoWidth, video.videoHeight);
      const { info, foot } = words(video, who.by, who.at);
      const comp = composer({ source: video, sourceSize: () => ({ width: video.videoWidth, height: video.videoHeight }), frame, info, foot, background: '#000000' });
      comp.draw();
      const blob = await new Promise<Blob | null>((r) => comp.canvas.toBlob(r, 'image/png'));
      if (!blob) throw new Error('The picture could not be made');
      const name = clipName(subject.no, clip.camera?.code, eventAt, 'png', zone);
      const saved = saveBlob(blob, name);
      setTimeout(saved.release, 60_000);
      toast({ title: tx('Picture saved to your downloads'), description: <span dir="ltr" className="block break-all font-mono text-xs">{name}</span>, variant: 'success' });
    } catch (e) { say(e, 'The picture could not be made'); } finally { setBusy(null); }
  }, [clip, subject, busy, stamp, words, eventAt, zone, toast, tx, say]);

  /** The file as the camera sent it, for whoever needs the untouched footage. */
  const saveOriginal = useCallback(async () => {
    if (!clip || !subject || !url || busy) return;
    setBusy('original');
    try {
      await stamp();
      const blob = await (await fetch(url)).blob();
      const name = clipName(subject.no, clip.camera?.code, eventAt, clip.mimeType === 'video/webm' ? 'webm' : 'mp4', zone).replace('Industry360-clip-', 'Industry360-clip-original-');
      const saved = saveBlob(blob, name);
      setTimeout(saved.release, 60_000);
      toast({ title: tx('Original file saved to your downloads'), description: <span dir="ltr" className="block break-all font-mono text-xs">{name}</span>, variant: 'success' });
    } catch (e) { say(e, 'The file could not be saved'); } finally { setBusy(null); }
  }, [clip, subject, url, busy, stamp, eventAt, zone, toast, tx, say]);

  const base = subject ? `/safety/${subject.target === 'alert' ? 'alerts' : 'vision'}/${subject.id}/clip` : '';
  const refresh = () => qc.invalidateQueries({ refetchType: 'active' });

  const upload = useCallback(async (file: File | undefined) => {
    if (!file || !subject) return;
    if (file.size > MAX_BYTES) { toast({ title: tx('The clip is larger than 60 MB'), description: tx('A clip is the seconds around the event. Cut it shorter and attach it again.'), variant: 'destructive' }); return; }
    setBusy('upload');
    try {
      const fd = new FormData();
      fd.append('file', file);
      await api.upload(base, fd, { timeout: 0 });
      await refresh();
      toast({ title: tx('Clip stored with the event'), variant: 'success' });
    } catch (e) { say(e, 'No network. This was not sent; try again when the network is back.'); } finally { setBusy(null); if (fileRef.current) fileRef.current.value = ''; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject, base, toast, tx, say]);

  const useSample = useCallback(async () => {
    if (!subject) return;
    setBusy('sample');
    try {
      await api.post(`${base}/sample`);
      await refresh();
      toast({ title: tx('Sample clip stored with the event'), variant: 'success' });
    } catch (e) { say(e, 'No network. This was not sent; try again when the network is back.'); } finally { setBusy(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject, base, toast, tx, say]);

  const remove = useCallback(async () => {
    if (!clip) return;
    setBusy('remove');
    try {
      await api.delete(`/safety/clips/${clip.id}`);
      setConfirmRemove(false);
      await refresh();
      toast({ title: tx('Clip removed'), variant: 'success' });
    } catch (e) { say(e, 'No network. This was not sent; try again when the network is back.'); } finally { setBusy(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip, toast, tx, say]);

  useEffect(() => { if (!open) { setConfirmRemove(false); setBusy(null); } }, [open]);

  if (!subject) return null;
  const working = phase !== 'idle';
  const share = length > 0 ? Math.min(1, done / length) : 0;
  const facts: Array<[string, React.ReactNode]> = clip ? [
    ...subject.facts,
    [tx('Camera'), clip.camera ? <span><bdi dir="ltr" className="font-mono text-[13px] font-semibold">{clip.camera.code}</bdi> <span className="text-muted-foreground">{clip.camera.name}</span></span> : '—'],
    [tx('Time of the event'), <span key="t"><bdi>{day(eventAt)}</bdi> <bdi dir="ltr" className="tabular-nums">{hour(eventAt)}</bdi></span>],
    [tx('Length'), length ? <bdi dir="ltr" className="tabular-nums">{clock(length)}</bdi> : '—'],
    [tx('File'), <bdi key="f" dir="ltr">{clip.mimeType === 'video/webm' ? 'WebM' : 'MP4'} · {fileSize(clip.size)}</bdi>],
    [tx('Stored'), <span key="s">{clip.sample ? tx('Sample library') : clip.storedBy ?? '—'} · <bdi>{day(new Date(clip.storedAt))}</bdi></span>],
    // how long footage of this camera is kept; a library sample shows nobody and stays
    ...(clip.retention ? [(clip.keptUntil
      ? [tx('Kept until'), <span key="k"><bdi>{day(new Date(clip.keptUntil))}</bdi> <span className="text-muted-foreground">(<bdi dir="ltr">{clip.retention.code}</bdi>: {tx('{{n}} days', { n: clip.retention.days })})</span></span>]
      : [tx('Retention'), <span key="k"><bdi dir="ltr">{clip.retention.code}</bdi>: {tx('{{n}} days', { n: clip.retention.days })}{clip.sample && <span className="text-muted-foreground"> · {tx('a sample stays')}</span>}</span>]) as [string, React.ReactNode]] : []),
  ] : subject.facts;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && working) cancelExport(); onOpenChange(o); }}>
      <DialogContent className="max-w-3xl" data-guide="clip-dialog">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2"><Film className="h-5 w-5 text-brand-700" />{tx('Camera clip')}<bdi dir="ltr" className="font-mono text-base">{subject.no}</bdi></DialogTitle>
          <DialogDescription>{subject.title}</DialogDescription>
        </DialogHeader>

        {clip ? (
          <div className="space-y-3">
            <div className="relative overflow-hidden rounded-lg bg-black" dir="ltr">
              {url ? (
                // the player offers no download of its own: footage leaves only through the export, which is written down
                <video ref={playerRef} src={url} controls controlsList="nodownload noremoteplayback" disablePictureInPicture playsInline preload="auto"
                  onContextMenu={(e) => e.preventDefault()} className="mx-auto block max-h-[52vh] w-full" data-guide="clip-player"
                  onLoadedMetadata={(e) => setLength(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)} />
              ) : (
                <div className="grid aspect-video place-items-center text-sm text-white/70">
                  {failed ? tx('The clip could not be opened') : <span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />{tx('Opening the clip…')}</span>}
                </div>
              )}
              {working && (
                <div className="absolute inset-0 grid place-items-center bg-black/70 p-6 text-white" dir={rtl ? 'rtl' : 'ltr'} data-guide="clip-exporting">
                  <div className="w-full max-w-sm space-y-3 text-center">
                    <div className="flex items-center justify-center gap-2 text-sm font-medium"><Loader2 className="h-4 w-4 animate-spin" />{phase === 'saving' ? tx('Saving the video…') : tx('Making the video…')}</div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/20" dir="ltr"><div className="h-full rounded-full bg-amber-400 transition-[width] duration-200" style={{ width: `${Math.round((phase === 'saving' ? 1 : share) * 100)}%` }} /></div>
                    <div className="text-xs text-white/75"><bdi dir="ltr" className="tabular-nums">{clock(done)} / {clock(length)}</bdi> · {tx('It takes as long as the clip. Keep this page in front.')}</div>
                    {phase === 'exporting' && <Button size="sm" variant="outline" className="border-white/40 bg-transparent text-white hover:bg-white/10 hover:text-white" onClick={cancelExport}><X className="h-3.5 w-3.5" />{tx('Cancel')}</Button>}
                  </div>
                </div>
              )}
            </div>

            {clip.sample && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200" data-guide="clip-sample">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{tx('Sample clip of the demonstration plant: a scene made with an AI video generator, not footage of a real plant. In a plant, the clip comes from its own cameras.')}</span>
              </div>
            )}

            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              {facts.map(([k, v], i) => (
                <div key={i} className="flex items-baseline justify-between gap-3 border-b border-dashed pb-1.5">
                  <dt className="shrink-0 text-muted-foreground">{k}</dt>
                  <dd className="min-w-0 text-end font-medium">{v}</dd>
                </div>
              ))}
            </dl>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {rights.takeOut && (
                <>
                  <Button onClick={exportVideo} disabled={!url || working || !!busy} data-guide="clip-export"><Download className="h-4 w-4" />{tx('Export video')}</Button>
                  <Button variant="outline" onClick={savePicture} disabled={!url || working || !!busy} data-guide="clip-picture">{busy === 'picture' ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageDown className="h-4 w-4" />}{tx('Save a picture')}</Button>
                  <Button variant="ghost" onClick={saveOriginal} disabled={!url || working || !!busy} title={tx('The file as the camera sent it, without the band')} data-guide="clip-original">{busy === 'original' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Film className="h-4 w-4" />}{tx('Original file')}</Button>
                  <span className="ms-auto flex items-center gap-1">
                    <Button variant="ghost" size="sm" className="text-muted-foreground" disabled={working || !!busy} onClick={() => fileRef.current?.click()} data-guide="clip-replace">{busy === 'upload' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}{tx('Replace')}</Button>
                    <Button variant="ghost" size="sm" className="text-rose-600 hover:text-rose-700" disabled={working || !!busy} onClick={() => setConfirmRemove(true)} data-guide="clip-remove"><Trash2 className="h-3.5 w-3.5" />{tx('Remove')}</Button>
                  </span>
                </>
              )}
            </div>

            {confirmRemove && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm dark:border-rose-500/40 dark:bg-rose-500/10">
                <span>{tx('Remove this clip? It cannot be brought back, and the removal is written to the audit trail.')}</span>
                <span className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setConfirmRemove(false)}>{tx('Keep')}</Button>
                  <Button size="sm" className="bg-rose-600 text-white hover:bg-rose-700" disabled={busy === 'remove'} onClick={remove} data-guide="clip-remove-confirm">{tx('Remove the clip')}</Button>
                </span>
              </div>
            )}

            <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{rights.takeOut
                ? tx('Every opening and every export of a clip is written to the audit trail. The exported video carries the event, the camera, your name and the hour of the export, and has no sound.')
                : tx('Every opening of a clip is written to the audit trail. Taking a clip out is for the people answerable for the event.')}</span>
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <button type="button" disabled={!rights.store || !!busy} onClick={() => fileRef.current?.click()} data-guide="clip-drop"
              onDragOver={(e) => { e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); if (rights.store && !busy) void upload(e.dataTransfer.files?.[0]); }}
              className="grid w-full place-items-center gap-2 rounded-lg border-2 border-dashed px-4 py-10 text-center transition hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-60">
              {busy === 'upload' ? <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /> : <Upload className="h-6 w-6 text-muted-foreground" />}
              <span className="text-sm font-medium">{busy === 'upload' ? tx('Storing the clip…') : tx('Choose the video of this event, or drop it here')}</span>
              <span className="text-xs text-muted-foreground">{tx('MP4 or WebM, up to 60 MB. A connected camera system attaches the clip of its alert by itself.')}</span>
            </button>
            {settings?.demo && rights.store && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-2 text-sm">
                <span className="flex items-center gap-1.5"><Sparkles className="h-3.5 w-3.5 text-amber-500" />{tx('Demonstration plant: use the sample clip of this kind of event')}</span>
                <Button size="sm" variant="outline" disabled={!!busy} onClick={useSample} data-guide="clip-sample-use">{busy === 'sample' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{tx('Use the sample')}</Button>
              </div>
            )}
          </div>
        )}
        <input ref={fileRef} type="file" accept="video/mp4,video/webm,.mp4,.webm" className="hidden" onChange={(e) => void upload(e.target.files?.[0])} />
      </DialogContent>
    </Dialog>
  );
}
