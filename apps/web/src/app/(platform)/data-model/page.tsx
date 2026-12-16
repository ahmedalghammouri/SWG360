'use client';

import Link from 'next/link';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ExternalLink, KeyRound, Link2, Maximize2, Minus, Network, Plus, Search, Table2 } from 'lucide-react';

import { DOMAINS, ENUMS, MODELS, fieldLabel, modelByName, slugOf, type RegModel } from '@/lib/registry';
import { useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Kpi, Loading, Mono, Page, PageHeader, Section } from '@/components/swg/ui';

// ─────────────────────────────────────────────────────────── ERD (own layout, no dependency)

const W = 268, HEAD = 42, ROW = 22, GAP_X = 110, GAP_Y = 26, PAD = 24;
type Row = { name: string; type: string; key?: 'PK' | 'FK' | 'UK'; ref?: string; external?: boolean; optional?: boolean };
interface Box { m: RegModel; x: number; y: number; h: number; rows: Row[]; level: number }

function rowsOf(m: RegModel, keysOnly: boolean): Row[] {
  const rows: Row[] = [{ name: 'id', type: 'uuid', key: 'PK' }];
  for (const f of m.fields) {
    if (f.list || f.name === 'factoryId') continue;
    const isKey = f.kind === 'ref' || f.unique || f.name === m.label || f.kind === 'enum';
    if (keysOnly && !isKey) continue;
    rows.push({
      name: f.name,
      type: f.kind === 'ref' ? (f.ref ?? 'uuid') : f.type,
      key: f.kind === 'ref' ? 'FK' : f.unique ? 'UK' : undefined,
      ref: f.ref ?? undefined,
      external: f.kind === 'ref' && modelByName(f.ref ?? '')?.domain !== m.domain,
      optional: f.optional,
    });
  }
  return rows;
}

/** Parents to the left, children to the right; within a column, children sit near their parents. */
function layout(domain: string, keysOnly: boolean) {
  const own = MODELS.filter((m) => m.domain === domain);
  const names = new Set(own.map((m) => m.name));
  const parents = new Map(own.map((m) => [m.name, [...new Set(m.fields.filter((f) => f.kind === 'ref' && f.ref && names.has(f.ref) && f.ref !== m.name).map((f) => f.ref!))]]));
  const level = new Map<string, number>();
  const visit = (n: string, stack: Set<string>): number => {
    if (level.has(n)) return level.get(n)!;
    if (stack.has(n)) return 0;
    stack.add(n);
    const ps = parents.get(n) ?? [];
    const l = ps.length ? 1 + Math.max(...ps.map((p) => visit(p, stack))) : 0;
    stack.delete(n);
    level.set(n, l);
    return l;
  };
  own.forEach((m) => visit(m.name, new Set()));
  const cols = new Map<number, RegModel[]>();
  for (const m of own) { const l = level.get(m.name)!; cols.set(l, [...(cols.get(l) ?? []), m]); }
  const boxes = new Map<string, Box>();
  const levels = [...cols.keys()].sort((a, b) => a - b);
  for (const l of levels) {
    const list = cols.get(l)!;
    const centre = (m: RegModel) => {
      const ys = (parents.get(m.name) ?? []).map((p) => boxes.get(p)).filter(Boolean).map((b) => b!.y + b!.h / 2);
      return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : 0;
    };
    list.sort((a, b) => centre(a) - centre(b) || a.name.localeCompare(b.name));
    let y = PAD;
    for (const m of list) {
      const rows = rowsOf(m, keysOnly);
      const h = HEAD + rows.length * ROW + 6;
      boxes.set(m.name, { m, x: PAD + levels.indexOf(l) * (W + GAP_X), y, h, rows, level: l });
      y += h + GAP_Y;
    }
  }
  const all = [...boxes.values()];
  const width = Math.max(...all.map((b) => b.x + W)) + PAD;
  const height = Math.max(...all.map((b) => b.y + b.h)) + PAD;
  const edges: Array<{ id: string; from: string; to: string; d: string; optional: boolean }> = [];
  for (const b of all) {
    b.rows.forEach((r, i) => {
      if (r.key !== 'FK' || !r.ref || r.external || r.ref === b.m.name) return;
      const p = boxes.get(r.ref);
      if (!p) return;
      const y2 = b.y + HEAD + i * ROW + ROW / 2;
      const y1 = p.y + HEAD / 2;
      let d: string;
      if (p.x < b.x) {
        const x1 = p.x + W, x2 = b.x, dx = Math.max(40, (x2 - x1) / 2);
        d = `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
      } else {
        // Same column (a cycle or a sibling): loop round the left side.
        const x = Math.min(p.x, b.x);
        d = `M${x},${y1} C${x - 60},${y1} ${x - 60},${y2} ${x},${y2}`;
      }
      edges.push({ id: `${b.m.name}.${r.name}`, from: r.ref, to: b.m.name, d, optional: !!r.optional });
    });
  }
  return { boxes: all, edges, width, height };
}

function Erd({ domain, keysOnly, onPick }: { domain: string; keysOnly: boolean; onPick: (name: string) => void }) {
  const { tx } = useTx();
  const ref = useRef<HTMLDivElement>(null);
  const { boxes, edges, width, height } = useMemo(() => layout(domain, keysOnly), [domain, keysOnly]);
  const [zoom, setZoom] = useState(1);
  const [hover, setHover] = useState<string | null>(null);
  const fit = () => setZoom(Math.min(1, Math.max(0.3, ((ref.current?.clientWidth ?? 1000) - 8) / width)));
  useEffect(fit, [width]); // eslint-disable-line react-hooks/exhaustive-deps

  const lit = (e: { from: string; to: string }) => !hover || e.from === hover || e.to === hover;
  const near = hover ? new Set([hover, ...edges.filter((e) => e.from === hover || e.to === hover).flatMap((e) => [e.from, e.to])]) : null;

  return (
    <div className="relative rounded-lg border bg-muted/20">
      <div className="absolute top-2 end-2 z-10 flex gap-1">
        <Button size="sm" variant="outline" className="h-7 w-7 p-0 bg-background" onClick={() => setZoom((z) => Math.max(0.3, z - 0.1))}><Minus className="w-3.5 h-3.5" /></Button>
        <Button size="sm" variant="outline" className="h-7 w-7 p-0 bg-background" onClick={() => setZoom((z) => Math.min(1.6, z + 0.1))}><Plus className="w-3.5 h-3.5" /></Button>
        <Button size="sm" variant="outline" className="h-7 px-2 bg-background text-xs" title={tx('Fit to frame')} onClick={fit}><Maximize2 className="w-3.5 h-3.5" /></Button>
      </div>
      <div ref={ref} className="overflow-auto max-h-[640px]" dir="ltr">
        <div style={{ width: width * zoom, height: height * zoom }}>
          <div className="relative" style={{ width, height, transform: `scale(${zoom})`, transformOrigin: '0 0' }}>
            <svg width={width} height={height} className="absolute inset-0 pointer-events-none">
              <defs>
                <marker id="crow" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="12" markerHeight="12" orient="auto">
                  <path d="M0,6 L11,6 M11,1 L4,6 L11,11" fill="none" stroke="currentColor" strokeWidth="1.3" />
                </marker>
              </defs>
              {edges.map((e) => (
                <path key={e.id} d={e.d} fill="none" markerEnd="url(#crow)"
                  className={cn('transition-opacity', hover && lit(e) ? 'text-amber-500' : 'text-brand-600/70 dark:text-brand-400/60', !lit(e) && 'opacity-10')}
                  stroke="currentColor" strokeWidth={hover && lit(e) ? 2 : 1.3} strokeDasharray={e.optional ? '5 4' : undefined} />
              ))}
            </svg>
            {boxes.map((b) => (
              <div key={b.m.name}
                onMouseEnter={() => setHover(b.m.name)} onMouseLeave={() => setHover(null)} onClick={() => onPick(b.m.name)}
                className={cn('absolute rounded-lg border bg-card shadow-sm cursor-pointer overflow-hidden transition-opacity', near && !near.has(b.m.name) && 'opacity-30', hover === b.m.name && 'ring-2 ring-amber-500/70')}
                style={{ left: b.x, top: b.y, width: W, height: b.h }}>
                <div className="flex items-center justify-between px-3 bg-brand-700 text-white" style={{ height: HEAD }}>
                  <span className="font-semibold text-[13px] truncate">{b.m.name}</span>
                  <span className="font-mono text-[10px] opacity-75 truncate ms-2">{b.m.table}</span>
                </div>
                {b.rows.map((r, i) => (
                  <div key={r.name} className={cn('flex items-center gap-1.5 px-2.5 text-[11.5px]', i % 2 ? 'bg-muted/40' : '')} style={{ height: ROW }}>
                    <span className={cn('w-6 shrink-0 font-mono text-[9px] font-bold', r.key === 'PK' ? 'text-amber-500' : r.key === 'FK' ? 'text-sky-500' : 'text-violet-500')}>{r.key ?? ''}</span>
                    <span className="font-mono truncate flex-1">{r.name}</span>
                    <span className={cn('font-mono text-[10px] truncate max-w-[110px]', r.external ? 'text-sky-600 dark:text-sky-400' : 'text-muted-foreground')}>{r.key === 'FK' ? `→ ${r.type}` : r.type}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────── page

function DataModel() {
  const { tx, lang } = useTx();
  const sp = useSearchParams();
  const focus = sp.get('model');
  const [domain, setDomain] = useState(() => (focus && modelByName(focus)?.domain) || 'production');
  const [keysOnly, setKeysOnly] = useState(true);

  const [q, setQ] = useState('');

  useEffect(() => {
    if (!focus) return;
    const m = modelByName(focus);
    if (m) { setDomain(m.domain); setTimeout(() => document.getElementById(`t-${m.name}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 400); }
  }, [focus]);

  const stats = useMemo(() => ({
    tables: MODELS.length,
    fields: MODELS.reduce((n, m) => n + m.fields.length, 0) + MODELS.length,
    refs: MODELS.reduce((n, m) => n + m.fields.filter((f) => f.kind === 'ref').length, 0),
    enums: Object.keys(ENUMS).length,
  }), []);

  const term = q.trim().toLowerCase();
  const hits = term ? MODELS.filter((m) => m.name.toLowerCase().includes(term) || m.table.includes(term) || m.fields.some((f) => f.name.toLowerCase().includes(term)) || (m.doc ?? '').toLowerCase().includes(term)) : null;
  const d = DOMAINS.find((x) => x.key === domain)!;
  const models = MODELS.filter((m) => m.domain === domain);
  const external = useMemo(() => [...new Set(MODELS.filter((m) => m.domain === domain).flatMap((m) => m.fields.filter((f) => f.kind === 'ref' && f.ref && f.ref !== 'Factory' && modelByName(f.ref)?.domain !== domain).map((f) => f.ref!)))], [domain]);
  const enumsUsed = [...new Set(models.flatMap((m) => m.fields.filter((f) => f.kind === 'enum').map((f) => f.type)))];

  return (
    <Page className="max-w-none">
      <PageHeader
        icon={Network}
        title={tx('Data model')}
        subtitle={tx('One model file generates the database schema, the API, the record screens and this dictionary, so they never drift apart.')}
        actions={<div className="relative w-72"><Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('Find a table or field')} className="ps-9" /></div>}
      />
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
        <Kpi label={tx('Domains')} value={DOMAINS.length} icon={Network} />
        <Kpi label={tx('Tables')} value={stats.tables} icon={Table2} />
        <Kpi label={tx('Columns')} value={stats.fields} />
        <Kpi label={tx('Relations')} value={stats.refs} icon={Link2} />
        <Kpi label={tx('Value lists')} value={stats.enums} icon={KeyRound} />
      </div>

      {hits && (
        <Section title={`${tx('Search results')} · ${hits.length}`}>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {hits.slice(0, 30).map((m) => (
              <button key={m.name} onClick={() => { setDomain(m.domain); setQ(''); setTimeout(() => document.getElementById(`t-${m.name}`)?.scrollIntoView({ behavior: 'smooth' }), 300); }} className="text-start rounded-lg border p-2.5 hover:bg-muted">
                <div className="font-medium text-sm">{m.name}</div>
                <div className="text-xs text-muted-foreground"><Mono className="text-[11px]">{m.table}</Mono> · {DOMAINS.find((x) => x.key === m.domain)?.title}</div>
              </button>
            ))}
          </div>
        </Section>
      )}

      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <nav className="space-y-1 lg:sticky lg:top-4 self-start">
          {DOMAINS.map((x) => {
            const n = MODELS.filter((m) => m.domain === x.key).length;
            return (
              <button key={x.key} onClick={() => setDomain(x.key)} className={cn('w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm text-start transition', x.key === domain ? 'bg-brand-600/15 text-brand-800 dark:text-brand-200 font-semibold' : 'hover:bg-muted text-muted-foreground')}>
                <span className="truncate">{lang === 'ar' ? x.titleAr : x.title}</span>
                <span className="font-mono text-xs">{n}</span>
              </button>
            );
          })}
        </nav>

        <div className="space-y-4 min-w-0">
          <Section
            title={lang === 'ar' ? d.titleAr : d.title}
            subtitle={tx(d.desc)}
            actions={
              <div className="flex rounded-lg border p-0.5 text-xs">
                <button onClick={() => setKeysOnly(true)} className={cn('px-2.5 py-1 rounded-md', keysOnly && 'bg-muted font-medium')}>{tx('Keys')}</button>
                <button onClick={() => setKeysOnly(false)} className={cn('px-2.5 py-1 rounded-md', !keysOnly && 'bg-muted font-medium')}>{tx('All columns')}</button>
              </div>
            }
          >
            <Erd domain={domain} keysOnly={keysOnly} onPick={(n) => document.getElementById(`t-${n}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })} />
            <p className="mt-2 text-xs text-muted-foreground">
              {tx('Lines link tables of this domain (dashed when optional); blue names point to other domains. Every table also carries its plant, created and updated times. Hover a table to follow its links, click it for its columns.')}
              {!!external.length && <> {tx('Linked tables from other domains')}: {external.map((x, i) => <span key={x}>{i ? ', ' : ''}<button className="underline-offset-2 hover:underline" onClick={() => { const m = modelByName(x); if (m) setDomain(m.domain); }}>{x}</button></span>)}</>}
            </p>
          </Section>

          {models.map((m) => <TableCard key={m.name} m={m} highlight={m.name === focus} />)}

          {!!enumsUsed.length && (
            <Section title={tx('Value lists in this domain')}>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {enumsUsed.map((e) => (
                  <div key={e} className="rounded-lg border p-2.5">
                    <div className="font-mono text-xs font-semibold mb-1.5">{e}</div>
                    <div className="flex flex-wrap gap-1">{ENUMS[e]?.map((v) => <span key={v} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">{v}</span>)}</div>
                  </div>
                ))}
              </div>
            </Section>
          )}
        </div>
      </div>
    </Page>
  );
}

function TableCard({ m, highlight }: { m: RegModel; highlight: boolean }) {
  const { tx } = useTx();
  return (
    <section id={`t-${m.name}`} className={cn('rounded-xl border bg-card scroll-mt-4', highlight && 'ring-2 ring-brand-500/60')}>
      <div className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 border-b">
        <div className="min-w-0">
          <div className="flex items-center gap-2"><span className="font-semibold">{m.name}</span><Mono className="text-xs text-muted-foreground">{m.table}</Mono></div>
          {m.doc && <p className="text-sm text-muted-foreground mt-0.5">{tx(m.doc)}</p>}
          <div className="flex flex-wrap gap-1.5 mt-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
            {m.tenant && <span className="rounded border px-1.5 py-0.5">{tx('per plant')}</span>}
            {m.soft && <span className="rounded border px-1.5 py-0.5">{tx('soft delete')}</span>}
            {m.uniques.map((u) => <span key={u.join()} className="rounded border px-1.5 py-0.5 normal-case font-mono">{tx('unique')} ({u.join(', ')})</span>)}
          </div>
        </div>
        <Link href={`/data/${slugOf(m)}`} className="inline-flex items-center gap-1 text-sm text-brand-700 dark:text-brand-300 hover:underline shrink-0">{tx('Open records')}<ExternalLink className="w-3.5 h-3.5" /></Link>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-[11px] uppercase tracking-wider text-muted-foreground">
              <th className="px-4 py-1.5 text-start font-semibold">{tx('Column')}</th>
              <th className="px-4 py-1.5 text-start font-semibold">{tx('Type')}</th>
              <th className="px-4 py-1.5 text-start font-semibold">{tx('Required')}</th>
              <th className="px-4 py-1.5 text-start font-semibold">{tx('Meaning')}</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b"><td className="px-4 py-1.5"><Mono className="text-xs">id</Mono> <KeyRound className="inline w-3 h-3 text-amber-500" /></td><td className="px-4 py-1.5 font-mono text-xs">uuid</td><td className="px-4 py-1.5 text-xs">✓</td><td className="px-4 py-1.5 text-xs text-muted-foreground">{tx('Primary key')}</td></tr>
            {m.fields.map((f) => {
              const target = f.ref ? modelByName(f.ref) : null;
              return (
                <tr key={f.name} className="border-b last:border-0">
                  <td className="px-4 py-1.5 whitespace-nowrap"><Mono className="text-xs">{f.name}</Mono>{f.unique && <span className="ms-1.5 text-[10px] text-amber-600">UK</span>}</td>
                  <td className="px-4 py-1.5 font-mono text-xs whitespace-nowrap">
                    {f.kind === 'ref' && target
                      ? <button onClick={() => document.getElementById(`t-${target.name}`)?.scrollIntoView({ behavior: 'smooth' }) ?? undefined} className="text-brand-700 dark:text-brand-300 hover:underline">→ {f.ref}</button>
                      : f.kind === 'enum' ? <span title={ENUMS[f.type]?.join(', ')} className="text-violet-600 dark:text-violet-300">{f.type}</span>
                      : `${f.type}${f.list ? '[]' : ''}`}
                  </td>
                  <td className="px-4 py-1.5 text-xs">{f.optional ? '' : '✓'}{f.default != null && <span className="ms-1 text-muted-foreground">= {f.default}</span>}</td>
                  <td className="px-4 py-1.5 text-xs text-muted-foreground">{(f.doc && tx(f.doc)) ?? (f.kind === 'ref' ? tx(fieldLabel(f.name)) : '')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!!m.back.length && (
        <div className="px-4 py-2 border-t text-xs text-muted-foreground">
          {tx('Referenced by')}: {m.back.map((b, i) => <span key={b.name}>{i ? ', ' : ''}<span className="font-mono">{b.model}</span></span>)}
        </div>
      )}
    </section>
  );
}

export default function DataModelPage() {
  return <Suspense fallback={<Loading />}><DataModel /></Suspense>;
}
