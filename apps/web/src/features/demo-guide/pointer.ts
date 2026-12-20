/**
 * Finding what a step points at on the page. Read-only: nothing here clicks,
 * focuses, scrolls or changes the page. A pointer that finds nothing is simply
 * not drawn.
 */
export type Translate = (ns: string, key: string) => string;

const CLICKABLE = 'button, a, [role="tab"], [role="button"], [role="menuitem"], summary, select, tr, label';
const GUIDE = '[data-demo-guide]';

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

function byText(text: string): Element | null {
  const want = norm(text);
  if (!want) return null;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n: Node | null;
  let seen = 0;
  while ((n = walker.nextNode()) && seen++ < 60000) {
    if (norm(n.nodeValue) !== want) continue;
    const parent = n.parentElement;
    if (!parent || parent.closest(GUIDE)) continue;
    const el = parent.closest(CLICKABLE) ?? parent;
    if (shown(el)) return el;
  }
  return null;
}

/** Drawn, inside the window, and not covered by something else at its middle. */
export function shown(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return false;
  if (r.bottom < 0 || r.right < 0 || r.top > window.innerHeight || r.left > window.innerWidth) return false;
  const x = Math.min(Math.max(r.left + r.width / 2, 1), window.innerWidth - 1);
  const y = Math.min(Math.max(r.top + r.height / 2, 1), window.innerHeight - 1);
  const top = document.elementFromPoint(x, y);
  if (!top) return false;
  if (top.closest(GUIDE)) return false;
  return el.contains(top) || top.contains(el);
}

const q = (sel: string): Element | null => {
  try {
    for (const el of Array.from(document.querySelectorAll(sel))) if (!el.closest(GUIDE) && shown(el)) return el;
  } catch { /* a selector this browser does not know */ }
  return null;
};

const esc = (s: string) => s.replace(/["\\]/g, '\\$&');

export function findPointer(pointer: string, tr: Translate): Element | null {
  const at = pointer.indexOf(':');
  if (at < 0) return null;
  const kind = pointer.slice(0, at);
  const value = pointer.slice(at + 1);
  switch (kind) {
    case 'nav': return q(`aside a[href="${esc(value)}"]`);
    case 'text': return byText(tr('swg', value));
    case 'lit': return byText(value);
    case 'title': return q(`button[title="${esc(tr('swg', value))}"]`);
    case 'aria': return q(`[aria-label="${esc(tr('swg', value))}"]`);
    case 'css': return q(value);
    default: return null;
  }
}

export function findFirst(pointers: string[] | undefined, tr: Translate): Element | null {
  for (const p of pointers ?? []) {
    try {
      const el = findPointer(p, tr);
      if (el) return el;
    } catch { /* keep looking */ }
  }
  return null;
}
