'use client';

/**
 * A plant can switch off the modules it does not run (Administration, Modules).
 * The menus drop them; this notice answers a bookmark or a typed address, so a
 * switched-off screen reads as a closed door and not as a broken page.
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { PowerOff } from 'lucide-react';

import { useAuthStore } from '@/store/auth-store';
import { useModules } from '@/lib/plant';
import { useTx } from '@/lib/swg';
import { Button } from '@/components/ui/button';

export function ModuleGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { offModule } = useModules();
  const { tx, lang } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const m = offModule(pathname);
  if (!m) return <>{children}</>;
  return (
    <div className="flex h-full items-center justify-center p-8">
      <div className="max-w-md text-center">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-muted flex items-center justify-center"><PowerOff className="w-6 h-6 text-muted-foreground" /></div>
        <h2 className="mt-4 text-lg font-semibold">{tx('{{name}} is switched off', { name: lang === 'ar' ? m.nameAr : m.name })}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{tx('This plant does not use this module, so it is hidden from the menus. Its records are kept and come back when it is switched on again.')}</p>
        <div className="mt-5 flex justify-center gap-2">
          <Button asChild variant="outline"><Link href="/apps">{tx('Back to the apps')}</Link></Button>
          {has('admin:write') && <Button asChild><Link href="/admin/modules">{tx('Open module settings')}</Link></Button>}
        </div>
      </div>
    </div>
  );
}
