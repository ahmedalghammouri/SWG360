'use client';

/**
 * An answer of the AI chat assistant, drawn from the tree that
 * features/assistant/markdown.ts reads it into. Every piece is one of the
 * screen's own elements; nothing the model wrote is taken for HTML.
 *
 * Each block finds its own direction from its first letters (dir="auto"), so
 * an English answer reads left to right on an Arabic screen and the other way
 * round, and a code or an order number keeps its order inside Arabic text.
 */
import React, { useMemo } from 'react';

import { cn } from '@/lib/utils';
import { type Align, type Block, type Inline, type Item, parseMarkdown } from '@/features/assistant/markdown';

function Pieces({ c }: { c: Inline[] }) {
  return (
    <>
      {c.map((x, i) => {
        switch (x.t) {
          case 'text': return <React.Fragment key={i}>{x.v}</React.Fragment>;
          case 'br': return <br key={i} />;
          case 'code': return <code key={i} dir="ltr" className="rounded-[5px] border border-border/70 bg-muted/60 px-1 py-px font-mono text-[0.86em] text-foreground [unicode-bidi:isolate]">{x.v}</code>;
          case 'strong': return <strong key={i} className="font-semibold text-foreground"><Pieces c={x.c} /></strong>;
          case 'em': return <em key={i}><Pieces c={x.c} /></em>;
          case 'del': return <del key={i} className="text-muted-foreground"><Pieces c={x.c} /></del>;
        }
      })}
    </>
  );
}

const ALIGN: Record<Exclude<Align, null>, string> = { start: 'text-start', center: 'text-center', end: 'text-end' };

function Items({ items }: { items: Item[] }) {
  return (
    <>
      {items.map((it, i) => (
        <li key={i} className="ps-1 marker:text-muted-foreground">
          <Pieces c={it.c} />
          {it.children.length > 0 && <div className="mt-1 space-y-1"><Blocks blocks={it.children} nested /></div>}
        </li>
      ))}
    </>
  );
}

function Blocks({ blocks, nested }: { blocks: Block[]; nested?: boolean }) {
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.t) {
          case 'p':
            return <p key={i} dir="auto" className="leading-[1.75]"><Pieces c={b.c} /></p>;
          case 'h': {
            const cls = b.level <= 2 ? 'text-[15.5px] font-semibold' : 'text-[14.5px] font-semibold';
            return <div key={i} role="heading" aria-level={Math.min(6, b.level + 2)} dir="auto" className={cn(cls, 'tracking-tight text-foreground', i > 0 && 'pt-1.5')}><Pieces c={b.c} /></div>;
          }
          case 'ul':
            return <ul key={i} dir="auto" className={cn('list-disc space-y-1 ps-5 leading-[1.7]', nested && 'list-[circle]')}><Items items={b.items} /></ul>;
          case 'ol':
            return <ol key={i} dir="auto" start={b.start} className="list-decimal space-y-1 ps-5 leading-[1.7]"><Items items={b.items} /></ol>;
          case 'pre':
            return <pre key={i} dir="ltr" className="overflow-x-auto rounded-lg border bg-muted/50 p-3 text-start font-mono text-[12.5px] leading-relaxed"><code>{b.v}</code></pre>;
          case 'quote':
            return <blockquote key={i} dir="auto" className="space-y-2 border-s-2 border-brand-700/35 ps-3 text-muted-foreground"><Blocks blocks={b.c} /></blockquote>;
          case 'hr':
            return <hr key={i} className="border-border/70" />;
          case 'table':
            return (
              <div key={i} className="overflow-x-auto rounded-lg border bg-card">
                <table dir="auto" className="w-full border-collapse text-[13px]">
                  <thead>
                    <tr className="border-b bg-muted/50">
                      {b.head.map((h, k) => (
                        <th key={k} scope="col" className={cn('whitespace-nowrap px-3 py-2 text-[11.5px] font-semibold text-muted-foreground', ALIGN[b.align[k] ?? 'start'])}><Pieces c={h} /></th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, n) => (
                      <tr key={n} className="border-b border-border/60 last:border-b-0">
                        {r.map((cell, k) => (
                          <td key={k} className={cn('px-3 py-1.5 align-top tabular-nums', ALIGN[b.align[k] ?? 'start'])}><Pieces c={cell} /></td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </>
  );
}

/** The answer. `streaming` while it is still being written, so that an open mark does not flash. */
export function MarkdownView({ text, streaming, className }: { text: string; streaming?: boolean; className?: string }) {
  const blocks = useMemo(() => parseMarkdown(text, { streaming }), [text, streaming]);
  return <div className={cn('space-y-3 text-[14.5px] text-foreground/90', className)}><Blocks blocks={blocks} /></div>;
}
