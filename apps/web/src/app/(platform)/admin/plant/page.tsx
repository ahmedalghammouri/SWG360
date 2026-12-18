'use client';

/**
 * Plant: its profile and working hours, the bays, the workstations operators
 * sign in at, and the stock locations.
 */
import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Factory, LayoutGrid, Loader2, MapPin, MonitorSmartphone, Warehouse } from 'lucide-react';

import { api } from '@/services/api.client';
import { useAction } from '@/lib/actions';
import { DAY_LABEL, WEEK_DAYS, timeZones, usePlantSettings, type PlantSettings } from '@/lib/plant';
import { apiProblem, useTx } from '@/lib/swg';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SelectMenu } from '@/components/ui/select-menu';
import { Loading, Problems, Section } from '@/components/swg/ui';
import { Field } from '@/components/swg/form-bits';
import { Manage } from '@/components/swg/manage';
import { AdminGuard, TabBar, useUrlTab } from '@/components/swg/admin';

const TABS = ['profile', 'bays', 'stations', 'locations'] as const;

export default function AdminPlantPage() {
  const [tab, setTab] = useUrlTab(TABS, 'profile');
  return (
    <AdminGuard need={['plant:read']}>
      <div className="space-y-4">
        <TabBar value={tab} onChange={setTab} tabs={[
          { key: 'profile', label: 'Profile and hours', icon: Factory },
          { key: 'bays', label: 'Bays and zones', icon: LayoutGrid },
          { key: 'stations', label: 'Workstations', icon: MonitorSmartphone },
          { key: 'locations', label: 'Stock locations', icon: Warehouse },
        ]} />
        {tab === 'profile' && <ProfileAndHours />}
        {tab === 'bays' && (
          <Manage
            resource="areas" title="Bays and zones" icon={LayoutGrid} noun="bay"
            hint="The areas of the floor: stores, mechanical and electrical assembly, copper shop, test, dispatch. Open a bay to manage its workstations."
            columns={['code', 'name', 'type', 'areaM2', 'craneCapacityT', 'isRestricted', 'isActive']}
            fields={['code', 'name', 'nameAr', 'type', 'areaM2', 'craneCapacityT', 'isRestricted', 'sortOrder', 'description', 'isActive']}
            labels={{ areaM2: 'Floor area (m²)', craneCapacityT: 'Crane capacity (t)', isRestricted: 'Restricted zone', isActive: 'In use', sortOrder: 'Order on screens' }}
            hints={{ craneCapacityT: 'The largest crane that serves this bay, in tonnes.', type: 'The kind of work done here. Routing steps look for a bay of their kind.', isRestricted: 'Entry needs a permit, as in the high-voltage test area.' }}
            filters={['type']}
            children={[{
              title: 'Workstations of this bay', resource: 'stations', parentField: 'areaId', noun: 'workstation',
              columns: ['code', 'name', 'type', 'capacity', 'hasScanner', 'isActive'],
              fields: ['code', 'name', 'nameAr', 'type', 'capacity', 'hasScanner', 'hasPrinter', 'hasCamera', 'deviceId', 'isActive'],
              labels: STATION_LABELS, hints: STATION_HINTS,
            }]}
          />
        )}
        {tab === 'stations' && (
          <Manage
            resource="stations" title="Workstations" icon={MonitorSmartphone} noun="workstation"
            hint="Where work is done and booked. Operators choose their workstation on the tablet; the schedule loads work onto them."
            columns={['code', 'name', 'areaId', 'type', 'capacity', 'hasScanner', 'isActive']}
            fields={['areaId', 'code', 'name', 'nameAr', 'type', 'capacity', 'hasScanner', 'hasPrinter', 'hasCamera', 'deviceId', 'isActive']}
            labels={STATION_LABELS} hints={STATION_HINTS} filters={['type']}
          />
        )}
        {tab === 'locations' && (
          <Manage
            resource="inventory-locations" title="Stock locations" icon={Warehouse} noun="stock location"
            hint="Where material is received, stored, quarantined and staged for kits."
            columns={['code', 'name', 'type', 'areaId', 'isActive']}
            fields={['code', 'name', 'type', 'areaId', 'oracleSubinventory', 'oracleLocator', 'isActive']}
            labels={{ areaId: 'Bay', isActive: 'In use', oracleSubinventory: 'ERP sub-inventory', oracleLocator: 'ERP locator' }}
            filters={['type']}
          />
        )}
      </div>
    </AdminGuard>
  );
}

const STATION_LABELS = { areaId: 'Bay', capacity: 'People at once', hasScanner: 'Scanner', hasPrinter: 'Label printer', hasCamera: 'Camera', deviceId: 'Tablet or device ID', isActive: 'In use' };
const STATION_HINTS = { type: 'The kind of work done here. A routing step of this kind can be given to this workstation.', capacity: 'How many people can work here at the same time.', deviceId: 'The asset tag of the tablet or terminal at this workstation.' };

function ProfileAndHours() {
  const { tx } = useTx();
  const settings = usePlantSettings();
  if (settings.isLoading) return <Loading />;
  if (settings.error || !settings.data) return <Problems title={apiProblem(settings.error).message} />;
  return (
    <div className="grid gap-4 xl:grid-cols-5">
      <div className="xl:col-span-3"><ProfileForm s={settings.data} /></div>
      <div className="xl:col-span-2"><HoursForm s={settings.data} /></div>
      {!settings.data.canEdit && <p className="xl:col-span-5 text-xs text-muted-foreground">{tx('Only an administrator can change the plant profile and the working hours.')}</p>}
    </div>
  );
}

function ProfileForm({ s }: { s: PlantSettings }) {
  const { tx } = useTx();
  const zones = useMemo(() => { const z = timeZones(); return z.includes(s.plant.timezone) ? z : [s.plant.timezone, ...z]; }, [s.plant.timezone]);
  const initial = useMemo(() => ({
    name: s.plant.name ?? '', nameAr: s.plant.nameAr ?? '', city: s.plant.city ?? '', cityAr: s.plant.cityAr ?? '', district: s.plant.district ?? '',
    address: s.plant.address ?? '', timezone: s.plant.timezone, lat: s.plant.lat == null ? '' : String(s.plant.lat), lng: s.plant.lng == null ? '' : String(s.plant.lng),
    areaM2: s.plant.areaM2 == null ? '' : String(s.plant.areaM2),
  }), [s.plant]);
  const [f, setF] = useState(initial);
  useEffect(() => setF(initial), [initial]);
  const dirty = JSON.stringify(f) !== JSON.stringify(initial);
  const save = useAction(
    () => api.patch('/plant/settings', { plant: { ...f, lat: f.lat === '' ? null : f.lat, lng: f.lng === '' ? null : f.lng, areaM2: f.areaM2 === '' ? null : f.areaM2 } }),
    { success: tx('Plant profile saved') },
  );
  const off = !s.canEdit;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Section title={tx('Plant profile')} icon={MapPin} subtitle={`${s.company.name} · ${s.plant.code}`}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (dirty && f.name.trim().length >= 2) save.mutate(); }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={tx('Plant name')} required><Input disabled={off} value={f.name} onChange={set('name')} /></Field>
          <Field label={tx('Plant name in Arabic')}><Input disabled={off} dir="rtl" value={f.nameAr} onChange={set('nameAr')} /></Field>
          <Field label={tx('City')}><Input disabled={off} value={f.city} onChange={set('city')} /></Field>
          <Field label={tx('City in Arabic')}><Input disabled={off} dir="rtl" value={f.cityAr} onChange={set('cityAr')} /></Field>
          <Field label={tx('District')}><Input disabled={off} value={f.district} onChange={set('district')} /></Field>
          <Field label={tx('Floor area (m²)')}><Input disabled={off} type="number" min={0} dir="ltr" value={f.areaM2} onChange={set('areaM2')} /></Field>
          <Field label={tx('Address')} className="sm:col-span-2"><Input disabled={off} value={f.address} onChange={set('address')} /></Field>
          <Field label={tx('Time zone')} hint={tx('Shift times, due dates and reports use the plant clock.')}>
            <SelectMenu fullWidth size="md" disabled={off} value={f.timezone} onValueChange={(v) => setF((x) => ({ ...x, timezone: v }))} options={zones.map((z) => ({ value: z, label: z }))} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={tx('Latitude')} hint={tx('For the map on the landing page')}><Input disabled={off} type="number" step="any" dir="ltr" value={f.lat} onChange={set('lat')} /></Field>
            <Field label={tx('Longitude')}><Input disabled={off} type="number" step="any" dir="ltr" value={f.lng} onChange={set('lng')} /></Field>
          </div>
        </div>
        {!off && (
          <div className="flex justify-end">
            <Button type="submit" disabled={!dirty || save.isPending || f.name.trim().length < 2}>{save.isPending && <Loader2 className="w-4 h-4 animate-spin" />}{tx('Save profile')}</Button>
          </div>
        )}
      </form>
    </Section>
  );
}

function HoursForm({ s }: { s: PlantSettings }) {
  const { tx } = useTx();
  const initial = useMemo(() => ({
    start: s.hours?.start ?? '07:00', end: s.hours?.end ?? '17:00', breakMinutes: String(s.hours?.breakMinutes ?? 60),
    workDays: s.hours?.workDays ?? ['SUN', 'MON', 'TUE', 'WED', 'THU'],
  }), [s.hours]);
  const [f, setF] = useState(initial);
  useEffect(() => setF(initial), [initial]);
  const dirty = JSON.stringify(f) !== JSON.stringify(initial) || !s.hours;
  const valid = f.start < f.end && f.workDays.length > 0 && /^\d+$/.test(f.breakMinutes) && Number(f.breakMinutes) <= 240;
  const save = useAction(
    () => api.patch('/plant/settings', { hours: { start: f.start, end: f.end, breakMinutes: Number(f.breakMinutes), workDays: f.workDays } }),
    { success: tx('Working hours saved') },
  );
  const off = !s.canEdit;
  const net = (() => {
    const [h1, m1] = f.start.split(':').map(Number); const [h2, m2] = f.end.split(':').map(Number);
    const mins = h2 * 60 + m2 - (h1 * 60 + m1) - (Number(f.breakMinutes) || 0);
    return mins > 0 ? Math.round((mins / 60) * 10) / 10 : 0;
  })();
  return (
    <Section title={tx('Working hours')} icon={CalendarClock} subtitle={tx('The day shift the schedule plans against')}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (dirty && valid) save.mutate(); }}>
        <Field label={tx('Working days')} required>
          <div className="flex flex-wrap gap-1.5">
            {WEEK_DAYS.map((d) => {
              const on = f.workDays.includes(d);
              return (
                <button key={d} type="button" disabled={off} onClick={() => setF((x) => ({ ...x, workDays: on ? x.workDays.filter((y) => y !== d) : WEEK_DAYS.filter((y) => y === d || x.workDays.includes(y)) }))}
                  className={cn('h-9 px-3 rounded-lg border text-xs font-medium transition disabled:opacity-60', on ? 'border-brand-600 bg-brand-600 text-white' : 'hover:bg-muted text-muted-foreground')}>
                  {tx(DAY_LABEL[d])}
                </button>
              );
            })}
          </div>
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label={tx('Shift starts')} required><Input disabled={off} type="time" dir="ltr" value={f.start} onChange={(e) => setF((x) => ({ ...x, start: e.target.value }))} /></Field>
          <Field label={tx('Shift ends')} required><Input disabled={off} type="time" dir="ltr" value={f.end} onChange={(e) => setF((x) => ({ ...x, end: e.target.value }))} /></Field>
          <Field label={tx('Break (minutes)')} required><Input disabled={off} type="number" min={0} max={240} dir="ltr" value={f.breakMinutes} onChange={(e) => setF((x) => ({ ...x, breakMinutes: e.target.value }))} /></Field>
        </div>
        <p className="text-xs text-muted-foreground">
          {valid ? tx('{{hours}} working hours a day, {{days}} days a week', { hours: net, days: f.workDays.length }) : tx('The shift must end after it starts')}
          {' · '}{tx('More shifts are added under People, Shifts.')}
        </p>
        {!off && (
          <div className="flex justify-end">
            <Button type="submit" disabled={!dirty || !valid || save.isPending}>{save.isPending && <Loader2 className="w-4 h-4 animate-spin" />}{tx('Save hours')}</Button>
          </div>
        )}
      </form>
    </Section>
  );
}
