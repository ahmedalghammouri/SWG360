'use client';

/**
 * Equipment and calibration: machine status, downtime by reason (replacing the
 * paper-then-Excel log), preventive and corrective maintenance, and the
 * calibration register of every tool with an alert before expiry.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertOctagon, CalendarClock, Cog, Gauge, PlayCircle, Ruler, Wrench } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAuthStore } from '@/store/auth-store';
import { useAction } from '@/lib/actions';
import { fmtDate, fmtNum, rowsOf, useTx } from '@/lib/swg';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SelectMenu } from '@/components/ui/select-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DataTable, Kpi, Loading, Mono, Page, PageHeader, Section, StatusPill } from '@/components/swg/ui';

type Any = Record<string, any>;
const human = (s?: string | null) => (s ?? '').replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

export default function EquipmentPage() {
  const { tx, pick } = useTx();
  const has = useAuthStore((s) => s.hasPermission);
  const q = useQuery({ queryKey: ['equipment'], queryFn: () => api.get<Any>('/equipment') });
  const reasons = useQuery({ queryKey: ['reason-codes-machine'], queryFn: () => api.get('/data/reason-codes', { params: { pageSize: 100 } }).then((d) => rowsOf<Any>(d).filter((r) => r.code?.startsWith('M-'))) });
  const [machineId, setMachineId] = useState('');
  const [kind, setKind] = useState('BREAKDOWN');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');

  const start = useAction(() => api.post('/equipment/downtime', { machineId, kind, reasonCodeId: reason || undefined, note: note || undefined }), { success: tx('Downtime started'), onDone: () => setNote('') });
  const end = useAction((id: string) => api.post(`/equipment/downtime/${id}/end`), { success: tx('Machine back in service') });
  const pm = useAction((v: { id: string; kind: string }) => api.post(`/equipment/machines/${v.id}/maintenance`, { kind: v.kind }), { success: tx('Maintenance recorded') });

  if (q.isLoading) return <Page><Loading /></Page>;
  const d = q.data ?? {};
  const machines: Any[] = d.machines ?? [];
  const downtime: Any[] = d.downtime ?? [];
  const tools: Any[] = d.tools ?? [];
  const open = downtime.filter((x) => !x.endAt);
  const lostH = downtime.reduce((a, x) => a + (x.minutes ?? (x.endAt ? 0 : (Date.now() - +new Date(x.startAt)) / 60000)), 0) / 60;
  const canWrite = has('equipment:write');

  return (
    <Page>
      <PageHeader icon={Cog} eyebrow={tx('Build')} title={tx('Equipment and calibration')}
        subtitle={tx('Machine status, downtime by reason, maintenance and the calibration register with alerts before expiry')} />

      <div className="grid gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label={tx('Machines')} value={machines.length} icon={Cog} />
        <Kpi label={tx('Running')} value={machines.filter((m) => m.status === 'RUNNING').length} tone="good" />
        <Kpi label={tx('Down now')} value={open.length} tone={open.length ? 'bad' : 'good'} icon={AlertOctagon} />
        <Kpi label={tx('Downtime (30 days)')} value={fmtNum(lostH, 1)} unit="h" tone="warn" />
        <Kpi label={tx('Calibration due soon')} value={tools.filter((t) => t.calibrationStatus === 'DUE_SOON').length} tone="warn" icon={CalendarClock} />
        <Kpi label={tx('Calibration overdue')} value={tools.filter((t) => t.calibrationStatus === 'OVERDUE' || (t.dueInDays ?? 1) < 0).length} tone="bad" icon={Ruler} />
      </div>

      <Tabs defaultValue="machines">
        <TabsList>
          <TabsTrigger value="machines">{tx('Machines and downtime')}</TabsTrigger>
          <TabsTrigger value="maintenance">{tx('Maintenance')}</TabsTrigger>
          <TabsTrigger value="tools">{tx('Calibration register')}</TabsTrigger>
        </TabsList>

        <TabsContent value="machines" className="space-y-4">
          <Section title={tx('Machines')} icon={Gauge}>
            <DataTable rows={machines} columns={[
              { key: 'code', header: tx('Machine'), cell: (m) => <span><Mono className="font-semibold">{m.code}</Mono> <span className="text-muted-foreground">{pick(m)}</span></span> },
              { key: 'department', header: tx('Department'), cell: (m) => tx(human(m.department)) },
              { key: 'area', header: tx('Area'), cell: (m) => pick(m.area) || '—' },
              { key: 'make', header: tx('Make'), cell: (m) => m.make ?? '—' },
              { key: 'status', header: tx('Status'), cell: (m) => <StatusPill status={m.status} /> },
              { key: 'nextPmDue', header: tx('Next PM'), cell: (m) => m.nextPmDue ? <span className={(m.pmDueInDays ?? 99) <= 3 ? 'text-amber-600 font-medium' : ''}>{fmtDate(m.nextPmDue)} <span className="text-xs text-muted-foreground">({m.pmDueInDays} {tx('days')})</span></span> : '—' },
              { key: 'act', header: '', align: 'end', cell: (m) => canWrite && (
                <Button size="sm" variant="ghost" onClick={() => pm.mutate({ id: m.id, kind: 'PREVENTIVE' })}><Wrench className="w-4 h-4" />{tx('PM done')}</Button>) },
            ]} />
          </Section>

          {canWrite && (
            <Section title={tx('Report downtime')} icon={AlertOctagon}>
              <div className="flex flex-wrap gap-2">
                <SelectMenu size="md" value={machineId} onValueChange={setMachineId} options={[{ value: '', label: tx('Pick a machine') }, ...machines.map((m) => ({ value: m.id, label: `${m.code} · ${pick(m)}` }))]} />
                <SelectMenu size="md" value={kind} onValueChange={setKind} options={['BREAKDOWN', 'UNPLANNED', 'PLANNED'].map((k) => ({ value: k, label: tx(human(k)) }))} />
                <SelectMenu size="md" value={reason} onValueChange={setReason} options={[{ value: '', label: tx('Reason') }, ...(reasons.data ?? []).map((r) => ({ value: r.id, label: `${r.code} · ${pick(r)}` }))]} />
                <Input className="flex-1 min-w-[220px]" placeholder={tx('What happened')} value={note} onChange={(e) => setNote(e.target.value)} />
                <Button disabled={!machineId || start.isPending} onClick={() => start.mutate()}>{tx('Start downtime')}</Button>
              </div>
            </Section>
          )}

          <Section title={tx('Downtime log')} subtitle={tx('Last 30 days')}>
            <DataTable rows={downtime} columns={[
              { key: 'machine', header: tx('Machine'), cell: (x) => <Mono>{x.machine?.code}</Mono> },
              { key: 'kind', header: tx('Kind'), cell: (x) => <StatusPill status={x.kind} /> },
              { key: 'reason', header: tx('Reason'), cell: (x) => (x.reasonCode ? `${x.reasonCode.code} · ${pick(x.reasonCode)}` : '—') },
              { key: 'startAt', header: tx('Start'), cell: (x) => fmtDate(x.startAt, true) },
              { key: 'endAt', header: tx('End'), cell: (x) => (x.endAt ? fmtDate(x.endAt, true) : <StatusPill status="DOWN" label={tx('Still down')} />) },
              { key: 'minutes', header: tx('Minutes'), align: 'end', cell: (x) => (x.minutes == null ? '—' : fmtNum(x.minutes)) },
              { key: 'note', header: tx('Note'), cell: (x) => <span className="text-xs">{x.note ?? '—'}</span> },
              { key: 'reportedBy', header: tx('Reported by'), cell: (x) => x.reportedBy?.name ?? '—' },
              { key: 'act', header: '', align: 'end', cell: (x) => !x.endAt && canWrite && <Button size="sm" variant="outline" className="text-emerald-700" onClick={() => end.mutate(x.id)}><PlayCircle className="w-4 h-4" />{tx('Back in service')}</Button> },
            ]} />
          </Section>
        </TabsContent>

        <TabsContent value="maintenance">
          <Section title={tx('Maintenance records')} icon={Wrench}>
            <DataTable rows={d.maintenance} columns={[
              { key: 'machine', header: tx('Machine'), cell: (x) => <span><Mono>{x.machine?.code}</Mono> <span className="text-muted-foreground text-xs">{x.machine?.name}</span></span> },
              { key: 'kind', header: tx('Kind'), cell: (x) => <StatusPill status={x.kind} /> },
              { key: 'doneAt', header: tx('Done'), cell: (x) => fmtDate(x.doneAt, true) },
              { key: 'nextDue', header: tx('Next due'), cell: (x) => fmtDate(x.nextDue) },
              { key: 'performedBy', header: tx('By'), cell: (x) => x.performedBy ?? '—' },
              { key: 'note', header: tx('Note'), cell: (x) => <span className="text-xs">{x.note ?? '—'}</span> },
            ]} />
          </Section>
        </TabsContent>

        <TabsContent value="tools">
          <Section title={tx('Calibration register')} icon={Ruler} subtitle={tx('Torque wrenches, crimp tools and instruments; an expired tool cannot be used at the pre-check')}>
            <DataTable rows={tools} rowClassName={(t) => ((t.dueInDays ?? 1) < 0 ? 'bg-rose-500/5' : undefined)} columns={[
              { key: 'assetNo', header: tx('Asset'), cell: (t) => <Mono className="font-semibold">{t.assetNo}</Mono> },
              { key: 'name', header: tx('Tool'), cell: (t) => pick(t) },
              { key: 'department', header: tx('Department'), cell: (t) => (t.department ? tx(human(t.department)) : tx('All')) },
              { key: 'range', header: tx('Range'), cell: (t) => (t.rangeMin != null ? `${t.rangeMin}–${t.rangeMax} ${t.unit ?? ''}` : '—') },
              { key: 'serialNo', header: tx('Serial'), cell: (t) => <Mono className="text-xs">{t.serialNo ?? '—'}</Mono> },
              { key: 'calibrationDue', header: tx('Calibration due'), cell: (t) => <span>{fmtDate(t.calibrationDue)} {t.dueInDays != null && <span className={t.dueInDays < 0 ? 'text-rose-600 text-xs' : t.dueInDays <= (t.alertDaysBefore ?? 30) ? 'text-amber-600 text-xs' : 'text-muted-foreground text-xs'}>({t.dueInDays} {tx('days')})</span>}</span> },
              { key: 'alertDaysBefore', header: tx('Alert before'), align: 'end', cell: (t) => `${t.alertDaysBefore ?? 30} ${tx('days')}` },
              { key: 'calibrationStatus', header: tx('Status'), cell: (t) => <StatusPill status={t.calibrationStatus} /> },
            ]} />
          </Section>
        </TabsContent>
      </Tabs>
    </Page>
  );
}
