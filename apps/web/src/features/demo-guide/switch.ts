/**
 * The demo guide's switch, kept in this browser only.
 *
 * The guide is off unless this browser was told to show it: `?guide=on` after any
 * address of the platform switches it on, `?guide=off` (or End in the guide itself)
 * switches it off. `?guide=focus` and `?guide=full` switch it on with that tour, from
 * its start. Nothing is stored on the server and no other browser sees it.
 * This file is the only part loaded while the guide is off, so it stays tiny and
 * never throws: a browser without storage simply has no guide.
 */
export const GUIDE_KEY = 'swg360-demo-guide';
export const GUIDE_EVENT = 'swg360-demo-guide-change';
/** Id of the guide's place in the top bar (bar-slot.tsx). The guide draws its button there once it is on. */
export const GUIDE_BAR_ID = 'swg360-guide-bar';

export interface GuideState {
  on: boolean;
  /** The tour being followed: the focused one (the client's questions) or the complete one. Unset: the focused one. */
  tour?: 'focus' | 'full';
  /** Id of the step being shown. */
  step?: string;
  /** Folded to a small chip. */
  min?: boolean;
  /** Corner of the screen: the end side (default) or the start side. */
  side?: 'start' | 'end';
  /** The explanation is shown (default); false hides it and keeps the title and the steps to try. */
  text?: boolean;
  /** Where the card was dragged to (left and top, in pixels); unset: its corner. */
  pos?: { x: number; y: number };
}

export function readGuide(): GuideState {
  try {
    const raw = window.localStorage.getItem(GUIDE_KEY);
    if (!raw) return { on: false };
    const v = JSON.parse(raw) as GuideState | null;
    if (!v || typeof v !== 'object' || v.on !== true) return { ...(v && typeof v === 'object' ? v : {}), on: false };
    return v;
  } catch {
    return { on: false };
  }
}

export function writeGuide(patch: Partial<GuideState>): GuideState {
  const next = { ...readGuide(), ...patch };
  try {
    window.localStorage.setItem(GUIDE_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event(GUIDE_EVENT));
  } catch { /* no storage: no guide */ }
  return next;
}

export function clearGuide(): void {
  try {
    window.localStorage.removeItem(GUIDE_KEY);
    window.dispatchEvent(new Event(GUIDE_EVENT));
  } catch { /* nothing to clear */ }
}

/**
 * Read `?guide=on|off|focus|full` from the address. Returns the address without the
 * parameter when one was found (so the caller can tidy the address bar), else null.
 */
export function switchFromAddress(): string | null {
  try {
    const url = new URL(window.location.href);
    const v = url.searchParams.get('guide');
    if (v === null) return null;
    const want = v.trim().toLowerCase();
    if (want === 'on' || want === '1' || want === 'true') writeGuide({ on: true, min: false });
    else if (want === 'focus' || want === 'full') writeGuide({ on: true, min: false, tour: want, step: undefined });
    else if (want === 'off' || want === '0' || want === 'false') clearGuide();
    url.searchParams.delete('guide');
    return url.pathname + (url.searchParams.toString() ? `?${url.searchParams.toString()}` : '') + url.hash;
  } catch {
    return null;
  }
}
