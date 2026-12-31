'use client';

/**
 * The tour guide's place in the top bar.
 *
 * It is an empty box, and an empty box is not shown: while the guide is off
 * the top bar carries nothing of it, and nothing of the guide is loaded. Once
 * the guide is switched on in this browser it draws its own button here (the
 * compass, the step it stands on, and Next); the button opens and folds the
 * guide's card. Switched off again, the box is empty and gone.
 *
 * The box tells the guide when it arrives and when it leaves, so the guide
 * knows whether this screen has a top bar. Where there is none (the plant
 * map, the sign-in pages, the tablet) the folded guide is a floating chip.
 */
import { useEffect } from 'react';

import { GUIDE_BAR_ID, GUIDE_EVENT } from './switch';

export function GuideBarSlot() {
  useEffect(() => {
    const tell = () => { try { window.dispatchEvent(new Event(GUIDE_EVENT)); } catch { /* no guide to tell */ } };
    tell();
    // on the way out the box is still on the page: tell once it has gone
    return () => { window.setTimeout(tell, 0); };
  }, []);
  return <div id={GUIDE_BAR_ID} className="shrink-0 empty:hidden" />;
}
