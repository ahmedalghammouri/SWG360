'use client';

/**
 * Station HMI: the fixed screen at a workstation, shown full screen without the
 * desktop menu. It only shows; the work itself is done on the tablets.
 */
import { useEffect, useState } from 'react';

export default function HmiLayout({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return <div className="min-h-screen bg-slate-100 dark:bg-slate-950 text-foreground select-none">{mounted ? children : null}</div>;
}
