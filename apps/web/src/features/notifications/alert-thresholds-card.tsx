'use client';

/**
 * Alert thresholds (SOR §14): the plant sets when the watchdog raises its
 * alerts. Values are kept per plant; empty means the default.
 */
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BellRing, Save } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAction } from '@/lib/actions';
import { isAdminRole } from '@/lib/roles';
import { useTx } from '@/lib/swg';
import { useAuthStore } from '@/store/auth-store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Section } from '@/components/swg/ui';

type Settings = Record<string, number>;
const FIELDS: Array<{ key: string; label: string; unit: string; hint: string }> = [
  { key: 'downtimeMin', label: 'Machine downtime longer than', unit: 'min', hint: 'Escalates an open breakdown to the production manager' },
  { key: 'andonMin', label: 'Andon call unanswered for', unit: 'min', hint: 'Escalates a help call nobody acknowledged' },
  { key: 'slowFactor', label: 'Operation slower than standard by', unit: 'x', hint: 'Running time over standard time times this factor' },
  { key: 'slowExtraMin', label: 'and at least', unit: 'min', hint: 'Minutes over standard before the delay alert' },
  { key: 'scrapPct', label: 'Copper scrap above', unit: '%', hint: 'Scrap weight over issued weight in the last 7 days' },
  { key: 'shortageLeadDays', label: 'Material shortage within', unit: 'days', hint: 'Open shortage on an order that starts within these days' },
  { key: 'lateStartDays', label: 'Order not started after', unit: 'days', hint: 'Days after the planned start date (schedule delay)' },
  { key: 'pmLeadDays', label: 'Preventive maintenance due within', unit: 'days', hint: 'Days before a machine PM falls due' },
];

export function AlertThresholdsCard() {
  const { tx } = useTx();
  const canWrite = useAuthStore((s) => (s.user?.permissions ?? []).includes('config:write') || isAdminRole(s.user?.role));
  const q = useQuery({ queryKey: ['alert-settings'], queryFn: () => api.get<Settings>('/analytics/alert-settings'), retry: false });
  const [form, setForm] = useState<Record<string, string>>({});
  useEffect(() => {
    if (q.data) setForm(Object.fromEntries(FIELDS.map((f) => [f.key, String(q.data[f.key] ?? '')])));
  }, [q.data]);
  const save = useAction(() => api.post<Settings>('/analytics/alert-settings', Object.fromEntries(Object.entries(form).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)]))), { success: tx('Alert thresholds saved') });
  if (q.isError) return null;
  return (
    <Section title={tx('Alert thresholds')} icon={BellRing} subtitle={tx('When the plant raises its automatic alerts (SOR 14). Who receives them is set by the rules below.')}
      actions={canWrite ? <Button size="sm" disabled={save.isPending || !q.data} onClick={() => save.mutate()}><Save className="w-4 h-4" />{tx('Save')}</Button> : undefined}>
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <label key={f.key} className="block">
            <span className="text-xs font-medium">{tx(f.label)}</span>
            <div className="mt-1 flex items-center gap-2">
              <Input type="number" min={0} step="any" className="w-28" disabled={!canWrite} value={form[f.key] ?? ''} onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))} />
              <span className="text-xs text-muted-foreground">{tx(f.unit)}</span>
            </div>
            <span className="mt-0.5 block text-[11px] text-muted-foreground">{tx(f.hint)}</span>
          </label>
        ))}
      </div>
    </Section>
  );
}
