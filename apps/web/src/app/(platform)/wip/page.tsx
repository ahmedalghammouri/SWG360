'use client';

/**
 * The WIP board: every panel in the building, in the stage it is at (or the
 * area it stands in), with what it is waiting for.
 *
 * One board for every screen. On a phone the columns are full-width pages you
 * swipe through, with the stage strip on top as tabs; on a desktop the columns
 * share the width and scroll on their own; on a wall screen it goes full screen.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle, ChevronLeft, ChevronRight, Columns3, Expand, Hammer, LayoutGrid, List, Loader2, Minimize, PauseOctagon,
  RefreshCw, Rows3, Search, SlidersHorizontal, StretchHorizontal, X,
} from 'lucide-react';

import { api } from '@/services/api.client';
import { useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import {
  filterPanels, groupPanels, NO_STAGE, scopePanels, sortPanels, summarize, projectOf,
  type WipColumn, type WipGroup, type WipPanel, type WipQuick, type WipSort,
} from '@/lib/wip-board';
import { useMediaQuery } from '@/hooks/use-media-query';
import { Empty, Loading, Page, PageHeader } from '@/components/swg/ui';
import { Button } from '@/components/ui/button';
import { SelectMenu } from '@/components/ui/select-menu';
import { WipCard, WipList } from '@/components/wip/wip-card';

type View = 'board' | 'list';
interface Prefs { view: View; group: WipGroup; sort: WipSort; compact: boolean }
const PREFS_KEY = 'swg360-wip-board';
const DEFAULT_PREFS: Prefs = { view: 'board', group: 'stage', sort: 'due', compact: false };

function usePrefs() {
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  useEffect(() => {
    try { setPrefs({ ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') }); } catch { /* first visit */ }
  }, []);
  const set = useCallback(<K extends keyof Prefs>(k: K, v: Prefs[K]) => {
    setPrefs((p) => {
      const next = { ...p, [k]: v };
      try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
  }, []);
  return [prefs, set] as const;
}

/** The board fills the screen below the toolbar on a desktop, so each column scrolls on its own. */
function useFitHeight(boardRef: React.RefObject<HTMLElement>, watchRef: React.RefObject<HTMLElement>, enabled: boolean) {
  const [h, setH] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!enabled) { setH(null); return; }
    const calc = () => {
      const el = boardRef.current;
      if (!el) return;
      const fs = document.fullscreenElement as HTMLElement | null;
      const box = fs ?? (el.closest('main') as HTMLElement | null);
      if (!box) return;
      const offset = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
      const next = Math.max(380, Math.floor(box.clientHeight - offset - (fs ? 16 : 20)));
      setH((prev) => (prev === next ? prev : next));
    };
    calc();
    const ro = new ResizeObserver(calc);
    if (watchRef.current) ro.observe(watchRef.current);
    window.addEventListener('resize', calc);
    document.addEventListener('fullscreenchange', calc);
    return () => { ro.disconnect(); window.removeEventListener('resize', calc); document.removeEventListener('fullscreenchange', calc); };
  }, [enabled, boardRef, watchRef]);
  return h;
}

function useNow(ms = 15_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

export default function WipBoardPage() {
  const { tx, pick, isRtl } = useTx();
  const { data, isLoading, isFetching, dataUpdatedAt, refetch } = useQuery({
    queryKey: ['wip'], queryFn: () => api.get<WipPanel[]>('/cockpit/wip'), refetchInterval: 20_000,
  });
  const [prefs, setPref] = usePrefs();
  const [q, setQ] = useState('');
  const [project, setProject] = useState('all');
  const [quick, setQuick] = useState<WipQuick>('all');
  const [showTools, setShowTools] = useState(false);
  const now = useNow();

  const rootRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const desktop = useMediaQuery('(min-width: 1024px)');
  const [fullscreen, setFullscreen] = useState(false);

  const all = data ?? [];
  const scoped = useMemo(() => scopePanels(all, { q, project }), [all, q, project]);
  const stats = useMemo(() => summarize(scoped, now), [scoped, now]);
  const shown = useMemo(() => sortPanels(filterPanels(all, { q, project, quick }, now), prefs.sort), [all, q, project, quick, now, prefs.sort]);
  const columns = useMemo(() => groupPanels(shown, prefs.group, all, now), [shown, prefs.group, all, now]);
  const projects = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of all) m.set(projectOf(p).code, projectOf(p).name);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [all]);
  const filtered = q.trim() !== '' || project !== 'all' || quick !== 'all';
  const clear = () => { setQ(''); setProject('all'); setQuick('all'); };

  const isBoard = prefs.view === 'board';
  const fitH = useFitHeight(boardRef, headRef, isBoard && (desktop || fullscreen) && !isLoading && all.length > 0);

  // "/" jumps to the search box, as on most boards.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === '/' && !['INPUT', 'TEXTAREA'].includes(t.tagName) && !t.isContentEditable) { e.preventDefault(); searchRef.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Full screen for a wall display.
  useEffect(() => {
    const on = () => setFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void rootRef.current?.requestFullscreen?.();
  };

  // ── which columns are in view, for the stage strip
  const [inView, setInView] = useState<string[]>([]);
  const measure = useCallback(() => {
    const board = boardRef.current;
    if (!board) return;
    const b = board.getBoundingClientRect();
    const keys: string[] = [];
    board.querySelectorAll<HTMLElement>('[data-col]').forEach((el) => {
      const r = el.getBoundingClientRect();
      const visible = Math.min(r.right, b.right) - Math.max(r.left, b.left);
      if (visible > r.width * 0.55) keys.push(el.dataset.col!);
    });
    setInView((prev) => (prev.join() === keys.join() ? prev : keys));
  }, []);
  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    let raf = 0;
    const on = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(measure); };
    on();
    board.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => { cancelAnimationFrame(raf); board.removeEventListener('scroll', on); window.removeEventListener('resize', on); };
  }, [measure, columns.length, isBoard, fullscreen]);

  // Keep the first column in view visible in the strip too (a phone shows only a few chips).
  const stripRef = useRef<HTMLDivElement>(null);
  const lead = inView[0];
  useEffect(() => {
    const strip = stripRef.current;
    const chip = lead ? strip?.querySelector<HTMLElement>(`[data-chip="${CSS.escape(lead)}"]`) : null;
    if (!strip || !chip) return;
    const s = strip.getBoundingClientRect();
    const r = chip.getBoundingClientRect();
    if (r.left < s.left || r.right > s.right) strip.scrollBy({ left: r.left - s.left - (s.width - r.width) / 2, behavior: 'smooth' });
  }, [lead]);

  const goTo = (key: string) => {
    boardRef.current?.querySelector<HTMLElement>(`[data-col="${CSS.escape(key)}"]`)?.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' });
  };
  // Towards the start (-1) or the end (+1) of the flow, whatever the reading direction.
  const step = (dir: 1 | -1) => {
    const board = boardRef.current;
    if (!board) return;
    board.scrollBy({ left: dir * (isRtl ? -1 : 1) * Math.max(280, board.clientWidth * 0.8), behavior: 'smooth' });
  };
  const atStart = inView.length > 0 && inView[0] === columns[0]?.key;
  const atEnd = inView.length > 0 && inView[inView.length - 1] === columns[columns.length - 1]?.key;

  const colName = (c: WipColumn) => (c.label ? pick(c.label) : prefs.group === 'stage' ? tx('Not started') : tx('Not placed'));
  const updated = dataUpdatedAt ? Math.max(0, Math.round((now - dataUpdatedAt) / 1000)) : null;
  const StartChevron = isRtl ? ChevronRight : ChevronLeft;
  const EndChevron = isRtl ? ChevronLeft : ChevronRight;

  return (
    <div ref={rootRef} className={cn(fullscreen && 'bg-background overflow-auto h-full')}>
      <Page className={cn('max-w-none', fullscreen ? 'p-4 lg:p-5 space-y-3' : 'space-y-4 px-3 sm:px-5')}>
        <div ref={headRef} className="space-y-3 sm:space-y-4">
          <PageHeader
            icon={LayoutGrid}
            title={tx('WIP board')}
            info={tx('Every panel in the building, where it is and what it is waiting for')}
            subtitle={
              <span className="inline-flex items-center gap-1.5">
                <span className={cn('w-1.5 h-1.5 rounded-full', isFetching ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500')} />
                {updated == null ? '—' : updated < 5 ? tx('Updated just now') : tx('Updated {{s}} s ago', { s: updated })}
              </span>
            }
            actions={
              <>
                <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => refetch()} disabled={isFetching} title={tx('Refresh')}>
                  <RefreshCw className={cn('w-3.5 h-3.5', isFetching && 'animate-spin')} />
                  <span className="hidden sm:inline">{tx('Refresh')}</span>
                </Button>
                <Button variant="outline" size="sm" className="h-8 gap-1.5 hidden md:inline-flex" onClick={toggleFullscreen} title={fullscreen ? tx('Exit full screen') : tx('Full screen')}>
                  {fullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Expand className="w-3.5 h-3.5" />}
                  <span className="hidden lg:inline">{fullscreen ? tx('Exit full screen') : tx('Full screen')}</span>
                </Button>
              </>
            }
          />

          {/* Tiles that count and filter at once */}
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 sm:gap-3">
            <Tile active={quick === 'all'} onClick={() => setQuick('all')} icon={Columns3} label={tx('Panels in work')} value={stats.total} hint={tx('{{n}}% average progress', { n: stats.avgProgress })} tone="brand" />
            <Tile active={quick === 'working'} onClick={() => setQuick(quick === 'working' ? 'all' : 'working')} icon={Hammer} label={tx('Working now')} value={stats.working} tone="sky" />
            <Tile active={quick === 'held'} onClick={() => setQuick(quick === 'held' ? 'all' : 'held')} icon={PauseOctagon} label={tx('On hold')} value={stats.held} tone="rose" />
            <Tile active={quick === 'late'} onClick={() => setQuick(quick === 'late' ? 'all' : 'late')} icon={AlertTriangle} label={tx('Late')} value={stats.late} tone="amber" />
          </div>

          {/* Search and view */}
          <div className="rounded-xl border bg-card p-2 shadow-sm">
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="absolute start-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                <input
                  ref={searchRef}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={tx('Search panel, tag, job, project or step')}
                  className="h-9 w-full rounded-lg border bg-background ps-8 pe-8 text-sm outline-none transition focus:border-brand-500/60 focus:ring-2 focus:ring-brand-500/20"
                />
                {q ? (
                  <button type="button" onClick={() => setQ('')} className="absolute end-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground" aria-label={tx('Clear')}><X className="w-3.5 h-3.5" /></button>
                ) : (
                  <kbd className="hidden md:inline absolute end-2 top-1/2 -translate-y-1/2 rounded border bg-muted px-1.5 text-[10px] font-mono text-muted-foreground">/</kbd>
                )}
              </div>
              <Segmented
                value={prefs.view}
                onChange={(v) => setPref('view', v as View)}
                options={[{ value: 'board', label: tx('Board'), icon: Columns3 }, { value: 'list', label: tx('List'), icon: List }]}
              />
              <Button variant="outline" size="icon" className={cn('h-9 w-9 shrink-0 lg:hidden', showTools && 'bg-muted')} onClick={() => setShowTools((s) => !s)} aria-label={tx('Filters')}>
                <SlidersHorizontal className="w-4 h-4" />
              </Button>
              <div className="hidden lg:flex items-center gap-2">
                {renderTools()}
              </div>
            </div>
            {showTools && <div className="lg:hidden mt-2 flex flex-wrap items-center gap-2 border-t pt-2">{renderTools()}</div>}
          </div>

        </div>

        {/* The stage strip: where the panels are along the flow, and a way to jump there */}
        {isBoard && !isLoading && all.length > 0 && (
          <div className="sticky top-0 z-20 -mx-3 sm:mx-0 px-3 sm:px-0 py-1.5 bg-background/95 backdrop-blur lg:static lg:bg-transparent lg:backdrop-blur-none">
            <div className="flex items-center gap-1.5">
              <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 hidden sm:inline-flex" disabled={atStart} onClick={() => step(-1)} aria-label={tx('Previous')}><StartChevron className="w-4 h-4" /></Button>
              <div ref={stripRef} className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto no-scrollbar">
                {columns.map((c, i) => {
                  const on = inView.includes(c.key);
                  return (
                    <div key={c.key} className="flex items-center gap-1 shrink-0">
                      {i > 0 && <EndChevron className="w-3 h-3 text-muted-foreground/40" />}
                      <button
                        type="button"
                        data-chip={c.key}
                        onClick={() => goTo(c.key)}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition',
                          on ? 'bg-brand-500/15 border-brand-500/50 text-foreground shadow-sm' : 'bg-card hover:bg-muted text-muted-foreground hover:text-foreground',
                        )}
                      >
                        <span className="w-2 h-2 rounded-full" style={{ background: c.color ?? (c.key === NO_STAGE ? '#94a3b8' : '#1f8a5c') }} />
                        {colName(c)}
                        <span className={cn('font-mono tabular-nums', on ? 'text-brand-700 dark:text-brand-300 font-semibold' : 'text-muted-foreground')}>{c.panels.length}</span>
                        {c.held > 0 && <span className="w-1.5 h-1.5 rounded-full bg-rose-500" title={tx('On hold')} />}
                      </button>
                    </div>
                  );
                })}
              </div>
              <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 hidden sm:inline-flex" disabled={atEnd} onClick={() => step(1)} aria-label={tx('Next')}><EndChevron className="w-4 h-4" /></Button>
            </div>
          </div>
        )}

        {isLoading ? <Loading /> : !all.length ? <Empty>{tx('No panels in work')}</Empty> : isBoard ? (
          <div
            ref={boardRef}
            className={cn(
              'flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-smooth scroll-px-3 sm:scroll-px-0 pb-3 -mx-3 px-3 sm:mx-0 sm:px-0 lg:snap-none',
              fitH ? 'items-stretch' : 'items-start',
            )}
            style={fitH ? { height: fitH } : undefined}
          >
            {columns.map((c) => (
              <section
                key={c.key}
                data-col={c.key}
                className={cn(
                  'snap-start shrink-0 basis-[88%] sm:basis-[20rem] lg:basis-0 lg:flex-1 lg:min-w-[18.5rem] lg:max-w-[26rem]',
                  'flex flex-col rounded-2xl border bg-muted/30 dark:bg-muted/20 overflow-hidden transition-opacity',
                  filtered && !c.panels.length && 'opacity-60',
                )}
              >
                <header className="flex items-center gap-2 border-b bg-card/80 px-3 py-2.5" style={{ boxShadow: `inset 0 3px 0 ${c.color ?? (c.key === NO_STAGE ? '#94a3b8' : '#1f8a5c')}` }}>
                  <span className="text-sm font-semibold truncate">{colName(c)}</span>
                  <span className="rounded-full bg-muted px-2 py-px font-mono text-[11px] tabular-nums text-muted-foreground">{c.panels.length}</span>
                  <div className="ms-auto flex items-center gap-1">
                    {c.held > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-1.5 py-px text-[10px] font-semibold text-rose-600 dark:text-rose-300" title={tx('On hold')}><PauseOctagon className="w-3 h-3" />{c.held}</span>}
                    {c.late > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-1.5 py-px text-[10px] font-semibold text-amber-700 dark:text-amber-300" title={tx('Late')}><AlertTriangle className="w-3 h-3" />{c.late}</span>}
                  </div>
                </header>
                <div className={cn('flex-1 p-2 space-y-2', fitH && 'overflow-y-auto overscroll-contain pb-16')}>
                  {c.panels.length ? c.panels.map((p) => <WipCard key={p.id} p={p} compact={prefs.compact} />) : (
                    <div className="py-8 text-center text-xs text-muted-foreground">{filtered ? tx('No panel matches') : tx('Empty')}</div>
                  )}
                </div>
              </section>
            ))}
          </div>
        ) : shown.length ? <WipList panels={shown} /> : (
          <Empty icon={Search}>{tx('No panel matches')}</Empty>
        )}
      </Page>
    </div>
  );

  // The secondary controls: on a desktop beside the search, on a phone behind the filter button.
  function renderTools() {
    return (
      <>
        {projects.length > 1 && (
          <SelectMenu
            value={project}
            onValueChange={setProject}
            className="h-9 max-w-[12rem]"
            options={[{ value: 'all', label: tx('All projects') }, ...projects.map(([code, name]) => ({ value: code, label: <span className="flex items-center gap-2"><span className="font-mono">{code}</span><span className="text-muted-foreground truncate">{name}</span></span>, text: code }))]}
          />
        )}
        {isBoard && (
          <SelectMenu
            value={prefs.group}
            onValueChange={(v) => setPref('group', v as WipGroup)}
            className="h-9"
            options={[{ value: 'stage', label: tx('By stage') }, { value: 'location', label: tx('By location') }]}
          />
        )}
        <SelectMenu
          value={prefs.sort}
          onValueChange={(v) => setPref('sort', v as WipSort)}
          className="h-9"
          menuLabel={tx('Sort by')}
          options={[
            { value: 'due', label: tx('Due date first') }, { value: 'priority', label: tx('Priority first') },
            { value: 'progress', label: tx('Most advanced first') }, { value: 'serial', label: tx('Serial number') },
          ]}
        />
        {isBoard && (
          <Button variant="outline" size="icon" className="h-9 w-9 shrink-0" onClick={() => setPref('compact', !prefs.compact)} title={prefs.compact ? tx('Detailed cards') : tx('Compact cards')} aria-label={prefs.compact ? tx('Detailed cards') : tx('Compact cards')}>
            {prefs.compact ? <StretchHorizontal className="w-4 h-4" /> : <Rows3 className="w-4 h-4" />}
          </Button>
        )}
        {filtered && (
          <Button variant="ghost" size="sm" className="h-9 gap-1 text-muted-foreground" onClick={clear}>
            <X className="w-3.5 h-3.5" />{tx('Clear filters')}
          </Button>
        )}
        {isFetching && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
      </>
    );
  }
}

const TILE_TONE = {
  brand: { icon: 'text-brand-700 dark:text-brand-300 bg-brand-500/10', ring: 'ring-brand-500/50 border-brand-500/50' },
  sky: { icon: 'text-sky-600 dark:text-sky-300 bg-sky-500/10', ring: 'ring-sky-500/50 border-sky-500/50' },
  rose: { icon: 'text-rose-600 dark:text-rose-300 bg-rose-500/10', ring: 'ring-rose-500/50 border-rose-500/50' },
  amber: { icon: 'text-amber-600 dark:text-amber-300 bg-amber-500/10', ring: 'ring-amber-500/50 border-amber-500/50' },
} as const;

function Tile({ label, value, hint, icon: Icon, tone, active, onClick }: {
  label: string; value: number; hint?: string; icon: React.ElementType; tone: keyof typeof TILE_TONE; active: boolean; onClick: () => void;
}) {
  const t = TILE_TONE[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'flex items-center gap-3 rounded-xl border bg-card px-3 py-2.5 sm:px-4 sm:py-3 text-start shadow-sm transition hover:shadow-md',
        active && `ring-2 ${t.ring}`,
      )}
    >
      <span className={cn('flex w-9 h-9 sm:w-10 sm:h-10 shrink-0 items-center justify-center rounded-lg', t.icon)}><Icon className="w-4 h-4 sm:w-5 sm:h-5" /></span>
      <span className="min-w-0">
        <span className="block text-[11px] font-medium uppercase tracking-wider text-muted-foreground truncate">{label}</span>
        <span className="block text-xl sm:text-2xl font-bold font-mono tabular-nums leading-tight">{value}</span>
        {hint && <span className="hidden sm:block text-[11px] text-muted-foreground truncate">{hint}</span>}
      </span>
    </button>
  );
}

function Segmented({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: Array<{ value: string; label: string; icon: React.ElementType }> }) {
  return (
    <div className="inline-flex h-9 shrink-0 items-center rounded-lg bg-muted p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          title={o.label}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition',
            value === o.value ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <o.icon className="w-4 h-4" /><span className="hidden sm:inline">{o.label}</span>
        </button>
      ))}
    </div>
  );
}
