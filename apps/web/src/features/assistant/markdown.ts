/**
 * The Markdown of an assistant's answer, read into a small tree.
 *
 * The answer is text a model wrote, so it is never handed to the browser as
 * HTML: it is read here into blocks and inline pieces, and the screen draws
 * those with its own elements. Only what an answer needs is understood:
 * paragraphs, headings, lists (nested), tables, bold, italic, struck text,
 * inline code, code blocks, quotes and rules. A link is shown as its words and
 * an image as its caption; neither is followed.
 *
 * An answer arrives piece by piece. While it is still being written
 * (`streaming`), what is open at its end is drawn as if it were closed: a bold
 * run, a code block, the first row of a table. That keeps the marks themselves
 * from flashing on the screen.
 */

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'strong' | 'em' | 'del'; c: Inline[] }
  | { t: 'code'; v: string }
  | { t: 'br' };

export type Align = 'start' | 'center' | 'end' | null;

export interface Item { c: Inline[]; children: Block[] }

export type Block =
  | { t: 'p'; c: Inline[] }
  | { t: 'h'; level: 1 | 2 | 3 | 4; c: Inline[] }
  | { t: 'ul'; items: Item[] }
  | { t: 'ol'; start: number; items: Item[] }
  | { t: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][] }
  | { t: 'pre'; v: string }
  | { t: 'quote'; c: Block[] }
  | { t: 'hr' };

export interface MarkdownOptions { streaming?: boolean }

/* ------------------------------------------------------------------ */
/* Inline                                                             */
/* ------------------------------------------------------------------ */

const WORD = /[\p{L}\p{N}]/u;

/** Adds text to the run, joining it to the text before it. */
function push(out: Inline[], v: string) {
  if (!v) return;
  const last = out[out.length - 1];
  if (last && last.t === 'text') last.v += v;
  else out.push({ t: 'text', v });
}

/**
 * Where the run opened at `from` with `mark` closes, or -1. A closing mark
 * stands right after something that is not a space.
 */
function closing(s: string, from: number, mark: string): number {
  for (let i = from; i < s.length; i++) {
    if (s[i] === '\\') { i++; continue; }
    if (s[i] === '`') {
      const end = s.indexOf('`', i + 1);
      if (end < 0) return -1;
      i = end;
      continue;
    }
    if (s.startsWith(mark, i) && i > from && !/\s/.test(s[i - 1])) {
      // a single star or underscore that is half of a double one does not close a single run
      if (mark.length === 1 && (s[i + 1] === mark || s[i - 1] === mark)) continue;
      return i;
    }
  }
  return -1;
}

export function parseInline(s: string, o: MarkdownOptions = {}): Inline[] {
  const out: Inline[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];

    if (ch === '\\' && i + 1 < s.length && /[\\`*_~[\]()#|>!-]/.test(s[i + 1])) { push(out, s[i + 1]); i += 2; continue; }
    if (ch === '\n') { out.push({ t: 'br' }); i++; continue; }

    if (ch === '`') {
      const end = s.indexOf('`', i + 1);
      if (end > i) { out.push({ t: 'code', v: s.slice(i + 1, end) }); i = end + 1; continue; }
      if (o.streaming) { out.push({ t: 'code', v: s.slice(i + 1) }); break; }
      push(out, ch); i++; continue;
    }

    // an image is shown as its caption, a link as its words
    if (ch === '!' && s[i + 1] === '[') {
      const m = /^!\[([^\]]*)\]\([^)\s]*(?:\s+"[^"]*")?\)/.exec(s.slice(i));
      if (m) { push(out, m[1]); i += m[0].length; continue; }
    }
    if (ch === '[') {
      const m = /^\[([^\]]+)\]\(([^)\s]*)(?:\s+"[^"]*")?\)/.exec(s.slice(i));
      if (m) { for (const piece of parseInline(m[1], o)) { if (piece.t === 'text') push(out, piece.v); else out.push(piece); } i += m[0].length; continue; }
    }

    const two = s.slice(i, i + 2);
    if (two === '**' || two === '__' || two === '~~') {
      const after = s[i + 2];
      const flanks = after !== undefined && !/\s/.test(after) && (two !== '__' || i === 0 || !WORD.test(s[i - 1]));
      if (flanks) {
        const end = closing(s, i + 2, two);
        const kind = two === '~~' ? 'del' : 'strong';
        if (end > 0) { out.push({ t: kind, c: parseInline(s.slice(i + 2, end), o) }); i = end + 2; continue; }
        if (o.streaming && two !== '__') { out.push({ t: kind, c: parseInline(s.slice(i + 2), o) }); break; }
      } else if (o.streaming && after === undefined && two !== '__') {
        break; // the mark itself has just arrived: nothing to show for it yet
      }
      push(out, two); i += 2; continue;
    }

    if (ch === '*' || ch === '_') {
      const after = s[i + 1];
      const before = i > 0 ? s[i - 1] : '';
      // an underscore inside a word (a code such as PRIORITY_EDD) is itself
      const flanks = after !== undefined && !/\s/.test(after) && after !== ch && (ch === '*' || !WORD.test(before));
      if (flanks) {
        const end = closing(s, i + 1, ch);
        if (end > 0 && (ch === '*' || end + 1 >= s.length || !WORD.test(s[end + 1]))) {
          out.push({ t: 'em', c: parseInline(s.slice(i + 1, end), o) }); i = end + 1; continue;
        }
      }
      push(out, ch); i++; continue;
    }

    push(out, ch); i++;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Blocks                                                             */
/* ------------------------------------------------------------------ */

const DIGIT = '0-9\\u0660-\\u0669\\u06F0-\\u06F9';
const BULLET = new RegExp(`^(\\s*)(?:([-*+•])|([${DIGIT}]{1,3})[.)])\\s+(.*)$`);
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s{0,3}(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/;
const FENCE = /^\s{0,3}(```+|~~~+)\s*([\w-]*)\s*$/;
const ROW = /^\s*\|.*\|\s*$/;
const DIVIDER = /^\s*\|?\s*:?-{1,}:?\s*(?:\|\s*:?-{1,}:?\s*)*\|?\s*$/;
const DIVIDER_START = /^\s*\|?[\s:|-]*$/;

/** A number written with Western or Arabic digits. */
function numberOf(raw: string): number {
  const western = raw.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  return Number(western) || 1;
}

const indentOf = (line: string) => (/^\s*/.exec(line)?.[0].replace(/\t/g, '    ').length ?? 0);

/** The cells of one table row; a bar inside inline code or after a backslash stays in its cell. */
export function cellsOf(line: string): string[] {
  const body = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells: string[] = [];
  let cur = '';
  let code = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '\\' && body[i + 1] === '|') { cur += '|'; i++; continue; }
    if (ch === '`') code = !code;
    if (ch === '|' && !code) { cells.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

function alignOf(cell: string): Align {
  const c = cell.trim();
  const left = c.startsWith(':');
  const right = c.endsWith(':');
  return left && right ? 'center' : right ? 'end' : left ? 'start' : null;
}

/** A list read from `lines[at]` on: its items, their nested lists, and where it ends. */
function list(lines: string[], at: number, o: MarkdownOptions): { block: Block; next: number } {
  const first = BULLET.exec(lines[at])!;
  const base = indentOf(lines[at]);
  const ordered = first[3] !== undefined;
  const items: Item[] = [];
  let i = at;
  while (i < lines.length) {
    const m = BULLET.exec(lines[i]);
    if (!m || indentOf(lines[i]) !== base || (m[3] !== undefined) !== ordered) break;
    const text: string[] = [m[4]];
    const children: Block[] = [];
    i++;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) {
        // an empty line ends the list unless the list goes on right after it
        const after = lines[i + 1];
        if (after !== undefined && BULLET.test(after) && indentOf(after) >= base) { i++; continue; }
        break;
      }
      const deeper = indentOf(line) > base;
      if (BULLET.test(line)) {
        if (!deeper) break;
        const inner = list(lines, i, o);
        children.push(inner.block);
        i = inner.next;
        continue;
      }
      if (!deeper || HEADING.test(line) || FENCE.test(line) || ROW.test(line)) break;
      // a line that goes on under its item
      if (children.length) break;
      text.push(line.trim());
      i++;
    }
    items.push({ c: parseInline(text.join('\n'), o), children });
  }
  return { block: ordered ? { t: 'ol', start: numberOf(first[3]), items } : { t: 'ul', items }, next: i };
}

export function parseMarkdown(source: string, o: MarkdownOptions = {}): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    const fence = FENCE.exec(line);
    if (fence) {
      const body: string[] = [];
      let j = i + 1;
      let closed = false;
      for (; j < lines.length; j++) {
        if (new RegExp(`^\\s{0,3}${fence[1][0]}{${fence[1].length},}\\s*$`).test(lines[j])) { closed = true; break; }
        body.push(lines[j]);
      }
      if (closed || o.streaming) { out.push({ t: 'pre', v: body.join('\n') }); i = closed ? j + 1 : lines.length; continue; }
    }

    const h = HEADING.exec(line);
    if (h) { out.push({ t: 'h', level: Math.min(4, h[1].length) as 1 | 2 | 3 | 4, c: parseInline(h[2], o) }); i++; continue; }

    if (RULE.test(line) && !ROW.test(line)) { out.push({ t: 'hr' }); i++; continue; }

    if (ROW.test(line)) {
      const next = lines[i + 1];
      const head = cellsOf(line);
      const divided = next !== undefined && DIVIDER.test(next) && next.includes('-');
      // while the answer is being written the row under the header may not be there yet, or only its start
      const coming = !!o.streaming && (next === undefined || (i + 2 >= lines.length && DIVIDER_START.test(next)));
      if (divided || coming) {
        const align = divided ? cellsOf(next!).map(alignOf) : [];
        const rows: Inline[][][] = [];
        let j = divided ? i + 2 : lines.length;
        for (; j < lines.length && ROW.test(lines[j]); j++) {
          const cells = cellsOf(lines[j]);
          rows.push(head.map((_, k) => parseInline(cells[k] ?? '', o)));
        }
        // a last row still being written has no closing bar yet
        if (o.streaming && divided && j === lines.length - 1 && /^\s*\|/.test(lines[j])) {
          const cells = cellsOf(`${lines[j]}|`);
          rows.push(head.map((_, k) => parseInline(cells[k] ?? '', o)));
          j++;
        }
        out.push({ t: 'table', align: head.map((_, k) => align[k] ?? null), head: head.map((c) => parseInline(c, o)), rows });
        i = j;
        continue;
      }
    }

    if (/^\s{0,3}>/.test(line)) {
      const body: string[] = [];
      let j = i;
      for (; j < lines.length && /^\s{0,3}>/.test(lines[j]); j++) body.push(lines[j].replace(/^\s{0,3}>\s?/, ''));
      out.push({ t: 'quote', c: parseMarkdown(body.join('\n'), o) });
      i = j;
      continue;
    }

    if (BULLET.test(line)) {
      const l = list(lines, i, o);
      out.push(l.block);
      i = l.next;
      continue;
    }

    // a paragraph: every line until an empty one or the start of another block
    const text: string[] = [line.trim()];
    let j = i + 1;
    for (; j < lines.length; j++) {
      const l = lines[j];
      if (!l.trim() || HEADING.test(l) || FENCE.test(l) || BULLET.test(l) || /^\s{0,3}>/.test(l) || (RULE.test(l) && !ROW.test(l))) break;
      if (ROW.test(l) && lines[j + 1] !== undefined && DIVIDER.test(lines[j + 1])) break;
      if (ROW.test(l) && o.streaming && j === lines.length - 1) break;
      text.push(l.trim());
    }
    out.push({ t: 'p', c: parseInline(text.join('\n'), o) });
    i = j;
  }
  return out;
}

/** The words of an answer without its marks: for the clipboard and for a screen reader. */
export function plainOf(blocks: Block[]): string {
  const inline = (c: Inline[]): string => c.map((x) => (x.t === 'text' || x.t === 'code' ? x.v : x.t === 'br' ? '\n' : inline(x.c))).join('');
  const block = (b: Block, depth = 0): string => {
    switch (b.t) {
      case 'p': case 'h': return inline(b.c);
      case 'pre': return b.v;
      case 'hr': return '';
      case 'quote': return b.c.map((x) => block(x, depth)).join('\n');
      case 'table': return [b.head, ...b.rows].map((r) => r.map(inline).join('\t')).join('\n');
      case 'ul': case 'ol':
        return b.items.map((it, n) => `${'  '.repeat(depth)}${b.t === 'ol' ? `${b.start + n}.` : '•'} ${inline(it.c)}${it.children.length ? `\n${it.children.map((x) => block(x, depth + 1)).join('\n')}` : ''}`).join('\n');
    }
  };
  return blocks.map((b) => block(b)).filter(Boolean).join('\n\n');
}
