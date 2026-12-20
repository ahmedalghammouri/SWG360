'use client';

/**
 * Mount point of the demo guide, in the root providers so that it follows the
 * presenter across the plant map, the sign-in page, the platform and the tablet.
 *
 * While the guide is off this renders nothing and loads nothing else: the guide
 * itself (panel, steps, texts) is a separate chunk fetched only once it is
 * switched on. A failure inside the guide is caught here and the guide is simply
 * not drawn: it can never take a screen down with it.
 */
import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';

import { GUIDE_EVENT, GUIDE_KEY, readGuide, switchFromAddress } from './switch';

const GuidePanel = dynamic(() => import('./panel').then((m) => m.GuidePanel), { ssr: false, loading: () => null });

class GuideBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { console.warn('[demo guide] not shown:', error); }
  render() { return this.state.failed ? null : this.props.children; }
}

export function DemoGuideMount() {
  const [on, setOn] = useState(false);
  const router = useRouter();

  useEffect(() => {
    const sync = () => setOn(readGuide().on === true);
    try {
      const tidy = switchFromAddress();
      if (tidy !== null) router.replace(tidy, { scroll: false });
    } catch { /* the address stays as typed */ }
    sync();
    const onStorage = (e: StorageEvent) => { if (e.key === null || e.key === GUIDE_KEY) sync(); };
    window.addEventListener(GUIDE_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => { window.removeEventListener(GUIDE_EVENT, sync); window.removeEventListener('storage', onStorage); };
    // once per page load: the switch is typed in the address bar, which always loads the page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!on) return null;
  return <GuideBoundary><GuidePanel /></GuideBoundary>;
}
