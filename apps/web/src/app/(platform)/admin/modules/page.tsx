'use client';

/**
 * Modules: switch the optional parts of the system on or off for this plant,
 * and load the starter library (units, layout, process) into it.
 */
import React, { useState } from 'react';
import { Boxes, CheckCircle2, Loader2, PackagePlus, Power } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAction } from '@/lib/actions';
import { PACK_LABELS, usePlantSettings, type PlantModule } from '@/lib/plant';
import { apiProblem, fmtNum, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Loading, Problems, Section } from '@/components/swg/ui';
import { Toggle } from '@/components/swg/form-bits';
import { AdminGuard } from '@/components/swg/admin';

const GROUPS: Array<{ key: string; title: string }> = [
  { key: 'monitor', title: 'Monitor' },
  { key: 'plan', title: 'Plan' },
  { key: 'build', title: 'Build' },
  { key: 'quality', title: 'Quality' },
  { key: 'ship', title: 'Ship' },
  { key: 'analyze', title: 'Analyze' },
  { key: 'safety', title: 'Safety' },
  { key: 'data', title: 'Data and integration' },
];

const PACKS: Array<{ key: 'base' | 'layout' | 'process'; title: string; hint: string }> = [
  { key: 'base', title: 'Basics', hint: 'Units of measure, the day shift, reason codes for waiting and downtime, and the standard KPIs.' },
  { key: 'layout', title: 'Plant layout', hint: 'The bays of a typical switchgear plant with their workstations and stock locations.' },
  { key: 'process', title: 'Process and quality', hint: 'Stages, skills, product families, checkpoints, defect codes, test plans, a medium-voltage routing and its inspection plan.' },
];

interface LibraryAnswer { packs: string[]; created: Record<string, number>; total: number }

export default function AdminModulesPage() {
  return (
    <AdminGuard need={['admin:read']}>
      <ModulesScreen />
    </AdminGuard>
  );
}

function ModulesScreen() {
  const { tx, lang } = useTx();
  const settings = usePlantSettings();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const flip = useAction((m: PlantModule) => api.patch('/plant/settings', { modules: { [m.key]: !m.enabled } }), {
    success: tx('Saved'),
  });

  if (settings.isLoading) return <Loading />;
  if (settings.error || !settings.data) return <Problems title={settings.error ? apiProblem(settings.error).message : 'Could not load the plant settings'} />;
  const { modules, canEdit } = settings.data;
  const on = modules.filter((m) => m.enabled).length;

  return (
    <div className="space-y-4">
      <Section
        icon={Power} title={tx('Modules')}
        subtitle={tx('{{on}} of {{total}} switched on', { on, total: modules.length })}
      >
        <p className="text-sm text-muted-foreground max-w-4xl">
          {tx('Switch off what this plant does not use, and its menus and tiles disappear for everyone. The records stay where they are and come back when the module is switched on again. Orders, work at the stations, quality, records, users and administration are always on. Who may do what is still decided by roles.')}
        </p>
        {!canEdit && <div className="mt-3"><Problems tone="warn" title="Your role can see the modules but not switch them" /></div>}
        <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
          {GROUPS.map((g) => {
            const list = modules.filter((m) => m.group === g.key);
            if (!list.length) return null;
            return (
              <div key={g.key} className="rounded-lg border">
                <h3 className="px-3 py-2 border-b bg-muted/30 rounded-t-lg text-xs font-semibold uppercase tracking-wider text-muted-foreground">{tx(g.title)}</h3>
                <ul className="divide-y">
                  {list.map((m) => {
                    const busy = flip.isPending && busyKey === m.key;
                    return (
                      <li key={m.key} className={cn('flex items-center gap-3 px-3 py-2.5', !m.enabled && 'bg-muted/20')}>
                        <div className="min-w-0 flex-1">
                          <div className={cn('text-sm font-medium', !m.enabled && 'text-muted-foreground')}>{lang === 'ar' ? m.nameAr : m.name}</div>
                          <div className="text-xs text-muted-foreground">{lang === 'ar' ? m.descriptionAr : m.description}</div>
                        </div>
                        {busy && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground shrink-0" />}
                        <Toggle
                          checked={m.enabled} disabled={!canEdit || flip.isPending} label={lang === 'ar' ? m.nameAr : m.name}
                          onChange={() => { setBusyKey(m.key); flip.mutate(m); }}
                        />
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </Section>

      <Section icon={Boxes} title={tx('Starter library')} subtitle={tx('Ready-made records for a switchgear plant, to adapt instead of typing from nothing')}>
        <p className="text-sm text-muted-foreground max-w-4xl">
          {tx('Loading a pack only adds what is missing. A record whose code already exists is left exactly as it is, so a pack can be loaded again safely.')}
        </p>
        <div className="mt-4 grid grid-cols-1 lg:grid-cols-3 gap-3">
          {PACKS.map((p) => <PackCard key={p.key} pack={p} canEdit={canEdit} />)}
        </div>
      </Section>
    </div>
  );
}

function PackCard({ pack, canEdit }: { pack: (typeof PACKS)[number]; canEdit: boolean }) {
  const { tx } = useTx();
  const load = useAction(() => api.post<LibraryAnswer>('/plant/library', { packs: [pack.key] }), { quiet: true });
  const created = load.data ? Object.entries(load.data.created).filter(([, n]) => n > 0) : [];
  return (
    <div className="rounded-lg border p-3 flex flex-col gap-3">
      <div>
        <h3 className="text-sm font-semibold">{tx(pack.title)}</h3>
        <p className="text-xs text-muted-foreground mt-1">{tx(pack.hint)}</p>
      </div>
      {load.data && (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/5 px-2.5 py-2 text-xs text-emerald-800 dark:text-emerald-200">
          <div className="flex items-center gap-1.5 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {load.data.total ? tx('{{n}} records added', { n: fmtNum(load.data.total) }) : tx('Nothing to add: everything in this pack is already there')}
          </div>
          {!!created.length && (
            <ul className="mt-1 ms-5 list-disc space-y-0.5">
              {created.map(([k, n]) => <li key={k}>{fmtNum(n)} · {tx(PACK_LABELS[k] ?? k)}</li>)}
            </ul>
          )}
        </div>
      )}
      {load.error && <Problems title={apiProblem(load.error).message} problems={apiProblem(load.error).problems} />}
      <Button variant="outline" size="sm" className="mt-auto self-start" disabled={!canEdit || load.isPending} onClick={() => load.mutate()}>
        {load.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <PackagePlus className="w-4 h-4" />}{tx('Load this pack')}
      </Button>
    </div>
  );
}
