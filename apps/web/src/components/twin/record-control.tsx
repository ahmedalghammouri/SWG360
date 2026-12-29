'use client';

/**
 * Recording the digital twin: the button in the page header, the dialog that
 * says what the video holds, the small bar over the picture while a recording
 * runs, and the frame the 3D picture stands in meanwhile. The video itself is
 * made in record.ts.
 *
 * While a video is made the 3D picture is drawn in a box of the video's own
 * shape (and with as many pixels as the video has), so the video is a sharp,
 * whole picture and not a stretched or cut copy of what the page happens to
 * show. The page's buttons stay around it and are never in the video.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Circle, Download, Square, Video, X } from 'lucide-react';

import { useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { RECORD_LIMIT_S, type BandInfo, type RecordSize, type Recording, recordFormat, recordName, saveBlob, snapshot, startRecording, viewfinder } from './record';

export interface RecorderOptions {
  /** the element that holds the 3D picture */
  picture: React.RefObject<HTMLElement | null>;
  /** what the band of the video says at this moment */
  info: () => BandInfo;
  /** the moment the picture shows, for the name of the file */
  moment: () => Date;
  plant: string;
  zone?: string;
  background: string;
  /** a time line on screen (a replayed day, the days ahead) that a recording can run from its start to its end */
  timeline: {
    kind: 'replay' | 'forecast';
    /** stand at the start, not playing */
    rewind: () => void;
    play: () => void;
    /** the time line stands at its end */
    ended: boolean;
    /** plant time played in all, in milliseconds */
    active: number;
    /** plant time played in each second, and the speeds the time bar offers */
    speed: number;
    setSpeed: (v: number) => void;
    speeds: Array<[number, number, 'min/s' | 'h/s']>;
  } | null;
  /** the 3D picture took another shape (the frame of a video went on or off): frame the view for it */
  onFrame?: () => void;
}

interface Saved { name: string; url: string; bytes: number; seconds: number | null }

export type TwinRecorder = ReturnType<typeof useTwinRecorder>;

const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

export function useTwinRecorder(o: RecorderOptions) {
  const { tx } = useTx();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'framing' | 'recording' | 'saving'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [last, setLast] = useState<Saved | null>(null);
  // while a video is made the 3D picture stands in a box of the video's own shape: this is its size and the space it stands in
  const [framed, setFramed] = useState<RecordSize | null>(null);
  const [space, setSpace] = useState<{ w: number; h: number } | null>(null);
  const rec = useRef<Recording | null>(null);
  const drawn = useRef<HTMLCanvasElement | null>(null);
  const whole = useRef(false);
  const run = useRef(0);
  const held = useRef<(() => void) | null>(null);
  const latest = useRef(o);
  latest.current = o;

  // the 3D picture is the canvas the engine draws on; other canvases of the page (the small map) are not it
  const source = () => latest.current.picture.current?.querySelector<HTMLCanvasElement>('canvas[data-engine]') ?? null;
  const fail = useCallback((e: unknown) => toast({ title: tx(e instanceof Error ? e.message : 'The recording failed'), variant: 'destructive' }), [toast, tx]);
  const keep = useCallback((blob: Blob, name: string, secs: number | null) => {
    held.current?.();
    const saved = saveBlob(blob, name);
    held.current = saved.release;
    setLast({ name, url: saved.url, bytes: blob.size, seconds: secs });
  }, []);
  /** Back to the page's own picture, framed for it again once it has its shape back. */
  const unframe = useCallback(() => {
    setFramed(null);
    window.setTimeout(() => latest.current.onFrame?.(), 300);
  }, []);

  const stop = useCallback(async () => {
    const r = rec.current;
    if (!r) return;
    rec.current = null;
    setPhase('saving');
    unframe();
    try {
      const out = await r.stop();
      const l = latest.current;
      const name = recordName(l.plant, l.info().mode, l.moment(), out.ext, l.zone);
      keep(out.blob, name, out.seconds);
      toast({ title: tx('Video saved to your downloads'), description: <bdi dir="ltr" className="break-all font-mono text-[11px]">{name}</bdi>, variant: 'success' });
    } catch (e) {
      fail(e);
    } finally {
      setPhase('idle');
    }
  }, [keep, toast, tx, fail, unframe]);
  const stopRef = useRef(stop);
  stopRef.current = stop;

  const start = useCallback(async (opts: { size: RecordSize; labels: boolean; whole: boolean; speed?: number }) => {
    const host = latest.current.picture.current;
    if (!host || !source()) { fail(new Error('The 3D picture is not ready yet')); return; }
    const mine = ++run.current;
    setOpen(false);
    try {
      whole.current = opts.whole && !!latest.current.timeline;
      if (whole.current) {
        if (opts.speed) latest.current.timeline!.setSpeed(opts.speed);
        latest.current.timeline!.rewind();
      }
      // the picture takes the shape of the video, the view is framed for it, and only then the first frame is taken
      setSpace({ w: host.clientWidth, h: host.clientHeight });
      setFramed(opts.size);
      setPhase('framing');
      await sleep(350);
      if (run.current !== mine) return;
      latest.current.onFrame?.();
      await sleep(1250);
      if (run.current !== mine) return;
      const canvas = source();
      if (!canvas) throw new Error('The 3D picture is not ready yet');
      const l = latest.current;
      rec.current = startRecording({
        source: canvas, size: opts.size, labels: opts.labels, background: l.background,
        info: () => latest.current.info(), onLimit: () => void stopRef.current(),
      });
      drawn.current = canvas;
      setSeconds(0);
      setPhase('recording');
      if (whole.current) latest.current.timeline?.play();
    } catch (e) {
      if (run.current !== mine) return;
      unframe();
      setPhase('idle');
      fail(e);
    }
  }, [fail, unframe]);

  const cancel = useCallback(() => {
    run.current++;
    rec.current?.cancel();
    rec.current = null;
    unframe();
    setPhase('idle');
  }, [unframe]);

  const picture = useCallback(async (opts: { size: RecordSize; labels: boolean }) => {
    const canvas = source();
    if (!canvas) { fail(new Error('The 3D picture is not ready yet')); return; }
    try {
      const l = latest.current;
      const blob = await snapshot({ source: canvas, size: opts.size, labels: opts.labels, background: l.background, info: () => latest.current.info() });
      const name = recordName(l.plant, l.info().mode, l.moment(), 'png', l.zone);
      keep(blob, name, null);
      setOpen(false);
      toast({ title: tx('Picture saved to your downloads'), description: <bdi dir="ltr" className="break-all font-mono text-[11px]">{name}</bdi>, variant: 'success' });
    } catch (e) {
      fail(e);
    }
  }, [fail, keep, toast, tx]);

  // the space the framed picture stands in follows the window
  useEffect(() => {
    const host = latest.current.picture.current;
    if (!framed || !host || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setSpace({ w: host.clientWidth, h: host.clientHeight }));
    ro.observe(host);
    return () => ro.disconnect();
  }, [framed]);
  // the time shown on the bar
  useEffect(() => {
    if (phase !== 'recording') return;
    const id = window.setInterval(() => {
      setSeconds(Math.floor(rec.current?.elapsed() ?? 0));
      // the picture left the page (the layout editor opened): keep what was recorded
      if (drawn.current && !drawn.current.isConnected) void stopRef.current();
    }, 250);
    return () => window.clearInterval(id);
  }, [phase]);
  // a time line recorded from its start stops at its end, a moment after the last picture
  const ended = !!o.timeline?.ended;
  useEffect(() => {
    if (phase !== 'recording' || !whole.current || !ended) return;
    const id = window.setTimeout(() => void stopRef.current(), 1200);
    return () => window.clearTimeout(id);
  }, [phase, ended]);
  // leaving the page ends a recording and frees the last file
  useEffect(() => () => { run.current++; rec.current?.cancel(); held.current?.(); }, []);

  const shot = useMemo(() => (framed && space ? viewfinder(space.w, space.h, framed) : null), [framed, space]);
  return { open, setOpen, phase, seconds, last, start, stop, cancel, picture, timeline: o.timeline, shot };
}

/** The button of the page header. While a recording runs it stops it. */
export function RecordButton({ rec }: { rec: TwinRecorder }) {
  const { tx } = useTx();
  const on = rec.phase === 'recording';
  return (
    <button onClick={() => (on ? void rec.stop() : rec.setOpen(true))} aria-pressed={on} disabled={rec.phase === 'saving' || rec.phase === 'framing'} data-guide="twin-record"
      className={cn('inline-flex items-center gap-1.5 rounded-lg border px-2.5 h-8 text-xs font-medium transition disabled:opacity-60', on ? 'bg-rose-600 text-white border-rose-600' : 'hover:bg-muted')}>
      {on ? <Square className="w-3.5 h-3.5 fill-current" /> : <Video className="w-3.5 h-3.5" />}
      {on ? <>{tx('Stop')} <span dir="ltr" className="font-mono tabular-nums">{clock(rec.seconds)}</span></> : tx('Record video')}
    </button>
  );
}

/** What the video holds and how it is recorded. */
export function RecordDialog({ rec }: { rec: TwinRecorder }) {
  const { tx } = useTx();
  const [size, setSize] = useState<RecordSize>(1080);
  const [labels, setLabels] = useState(true);
  const [whole, setWhole] = useState(false);
  // asked when the dialog opens: the answer is the browser's, not the server's
  const [format, setFormat] = useState<ReturnType<typeof recordFormat>>(null);
  // the speed a whole time line is played at, which decides how long its video is
  const [pace, setPace] = useState(0);
  const line = rec.timeline;
  /** how long the video of the whole time line is at a speed, in seconds */
  const length = (v: number) => (line ? line.active / v / 1000 : 0);
  const openedRef = useRef(false);
  useEffect(() => {
    if (!rec.open) { openedRef.current = false; return; }
    if (openedRef.current) return;
    openedRef.current = true;
    setFormat(recordFormat());
    setWhole(!!line);
    // the speed of the time bar when its video fits the limit, otherwise the slowest one that does
    if (line) setPace(length(line.speed) <= RECORD_LIMIT_S ? line.speed : line.speeds.find(([v]) => length(v) <= RECORD_LIMIT_S)?.[0] ?? line.speeds[line.speeds.length - 1][0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec.open]);
  const pick = (on: boolean) => cn('flex w-full items-start gap-2.5 rounded-lg border p-3 text-start text-sm transition', on ? 'border-brand-700 bg-brand-700/[0.06] ring-1 ring-brand-700/30' : 'hover:bg-muted/60');
  const dot = (on: boolean) => <span className={cn('mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border', on ? 'border-brand-700' : 'border-muted-foreground/50')}>{on && <span className="h-2 w-2 rounded-full bg-brand-700" />}</span>;
  return (
    <Dialog open={rec.open} onOpenChange={rec.setOpen}>
      <DialogContent className="max-w-lg" data-guide="twin-record-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Video className="h-5 w-5 text-brand-700" />{tx('Record a video of the twin')}</DialogTitle>
          <DialogDescription>{tx('The video holds the 3D picture with its labels, under a band with the plant, the day and the hour. The buttons of the page are not in it. It is made on this computer and saved to your downloads: nothing is uploaded.')}</DialogDescription>
        </DialogHeader>
        {format ? (
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-muted-foreground">{tx('What to record')}</div>
              {line && (
                <div className={cn(pick(whole), 'flex-col gap-0 p-0')}>
                  <button type="button" className="flex w-full items-start gap-2.5 p-3 text-start" onClick={() => setWhole(true)} aria-pressed={whole} data-guide="twin-record-whole">
                    {dot(whole)}
                    <span><span className="font-medium">{tx(line.kind === 'replay' ? 'The replayed day, from its start to its end' : 'The days ahead, from their start to their end')}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{tx('It starts from the beginning, and the recording stops by itself at the end.')}</span></span>
                  </button>
                  {whole && (
                    <div className="w-full border-t px-3 pb-3 pt-2.5">
                      <div className="mb-1.5 text-xs text-muted-foreground">{tx('Length of the video')}</div>
                      <div className="flex flex-wrap gap-1.5">
                        {line.speeds.map(([v, n, per]) => {
                          const secs = length(v);
                          const on = pace === v;
                          return (
                            <button key={v} type="button" disabled={secs > RECORD_LIMIT_S} onClick={() => setPace(v)} aria-pressed={on}
                              className={cn('rounded-md border px-2.5 py-1 text-xs transition disabled:cursor-not-allowed disabled:opacity-40', on ? 'border-brand-700 bg-brand-700 text-white' : 'bg-background hover:bg-muted')}>
                              <span dir="ltr" className="font-mono font-semibold tabular-nums">{clock(Math.max(1, Math.round(secs)))}</span>
                              <span className={cn('ms-1.5', on ? 'text-white/80' : 'text-muted-foreground')}><bdi dir="ltr">{n}</bdi> {tx(per)}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
              <button type="button" className={pick(!whole)} onClick={() => setWhole(false)} aria-pressed={!whole}>
                {dot(!whole)}
                <span><span className="font-medium">{tx('What is on screen, until I stop')}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{tx('Move the view, open an area or walk through the plant while it records.')}</span></span>
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <div>
                <div className="mb-1.5 text-xs font-semibold text-muted-foreground">{tx('Picture size')}</div>
                <div className="inline-flex h-8 overflow-hidden rounded-md border" role="group">
                  {([[720, 'HD 720'], [1080, 'Full HD 1080']] as Array<[RecordSize, string]>).map(([v, l]) => (
                    <button key={v} type="button" onClick={() => setSize(v)} aria-pressed={size === v} className={cn('px-3 text-xs font-medium', size === v ? 'bg-brand-700 text-white' : 'hover:bg-muted')}><bdi dir="ltr">{l}</bdi></button>
                  ))}
                </div>
              </div>
              <label className="flex cursor-pointer items-center gap-2 pt-5 text-sm">
                <input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} className="h-4 w-4 rounded border-muted-foreground/50 accent-[#0B5134]" />
                {tx('With the labels')}
              </label>
            </div>
            <p className="text-xs text-muted-foreground">
              {tx('File type')}: <bdi dir="ltr" className="font-mono font-semibold text-foreground">{format.ext.toUpperCase()}</bdi>
              {' · '}{tx('A recording stops by itself after {{n}} minutes.', { n: RECORD_LIMIT_S / 60 })}
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-4">
              <Button variant="outline" size="sm" className="gap-1.5" onClick={() => void rec.picture({ size, labels })} data-guide="twin-record-picture"><Camera className="h-4 w-4" />{tx('Save a picture')}</Button>
              <Button size="sm" className="gap-1.5 bg-rose-600 hover:bg-rose-700" onClick={() => void rec.start({ size, labels, whole, speed: whole && pace ? pace : undefined })} data-guide="twin-record-start"><Circle className="h-3.5 w-3.5 fill-current" />{tx('Start recording')}</Button>
            </div>
            {rec.last && (
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-muted/50 px-3 py-2 text-xs">
                <span className="text-muted-foreground">{tx('Last file')}:</span>
                <bdi dir="ltr" className="min-w-0 truncate font-mono">{rec.last.name}</bdi>
                <span className="text-muted-foreground"><bdi dir="ltr">{(rec.last.bytes / 1_048_576).toFixed(1)} MB{rec.last.seconds != null ? ` · ${clock(rec.last.seconds)}` : ''}</bdi></span>
                <a href={rec.last.url} download={rec.last.name} className="ms-auto inline-flex items-center gap-1 font-medium text-brand-700 hover:underline"><Download className="h-3.5 w-3.5" />{tx('Download again')}</a>
              </p>
            )}
          </div>
        ) : (
          <p className="rounded-md border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-sm">{tx('This browser cannot record video. Open the twin in a recent Chrome or Edge.')}</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The bar over the picture while a recording runs. It is part of the page, not of the video. */
export function RecordBar({ rec }: { rec: TwinRecorder }) {
  const { tx } = useTx();
  if (rec.phase === 'idle') return null;
  return (
    <div className="pointer-events-none absolute top-14 inset-x-0 flex justify-center px-3" data-guide="twin-record-bar" data-phase={rec.phase}>
      <div className="pointer-events-auto flex items-center gap-2.5 rounded-full border border-rose-500/50 bg-background/95 py-1.5 pe-1.5 ps-3.5 text-xs shadow-lg backdrop-blur-sm">
        {rec.phase === 'recording' ? (
          <>
            <span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-500 opacity-70" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-rose-600" /></span>
            <span className="font-semibold">{tx('Recording')}</span>
            <span dir="ltr" className="font-mono tabular-nums text-muted-foreground">{clock(rec.seconds)}</span>
            <button onClick={() => void rec.stop()} className="inline-flex h-7 items-center gap-1.5 rounded-full bg-rose-600 px-3 font-medium text-white hover:bg-rose-700" data-guide="twin-record-stop"><Square className="h-3 w-3 fill-current" />{tx('Stop and save')}</button>
            <button onClick={rec.cancel} title={tx('Cancel the recording')} aria-label={tx('Cancel the recording')} className="grid h-7 w-7 place-items-center rounded-full hover:bg-muted"><X className="h-3.5 w-3.5" /></button>
          </>
        ) : rec.phase === 'framing' ? (
          <>
            <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
            <span className="font-medium">{tx('Framing the picture…')}</span>
            <button onClick={rec.cancel} title={tx('Cancel the recording')} aria-label={tx('Cancel the recording')} className="grid h-7 w-7 place-items-center rounded-full hover:bg-muted"><X className="h-3.5 w-3.5" /></button>
          </>
        ) : (
          <span className="py-1 pe-2 font-medium">{tx('Saving the video…')}</span>
        )}
      </div>
    </div>
  );
}

/**
 * The frame of the video on the page: while a video is made the 3D picture
 * stands in a box of the video's shape, and this marks that box.
 */
export function RecordFrame({ rec }: { rec: TwinRecorder }) {
  if (!rec.shot) return null;
  const { left, top, width, height } = rec.shot;
  return <div aria-hidden className={cn('pointer-events-none absolute rounded-[2px] ring-2', rec.phase === 'recording' ? 'ring-rose-500' : 'ring-amber-400')} style={{ left, top, width, height }} data-guide="twin-record-frame" />;
}
