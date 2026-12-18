'use client';

import { useEffect, useState } from 'react';

/**
 * Draws its children in the browser only.
 *
 * The pages a visitor sees before signing in (sign-in, password reset, first-time
 * setup) speak the reader's language: their saved choice, or the one last used on
 * this device. The server does not know it when it sends the page, so these pages
 * wait for the browser instead of showing English first and then switching.
 */
export function ClientOnly({ children, className }: { children: React.ReactNode; className?: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => { setReady(true); }, []);
  return <div className={className}>{ready ? children : null}</div>;
}
