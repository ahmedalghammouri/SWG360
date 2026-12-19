'use client';

import { useEffect, useState } from 'react';

/** True while the media query matches; false on the server and before mount. */
export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatches(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return matches;
}

/** Phones and small tablets in portrait: the sidebar becomes a drawer. */
export const NARROW_QUERY = '(max-width: 767px)';
export const useIsNarrow = () => useMediaQuery(NARROW_QUERY);
