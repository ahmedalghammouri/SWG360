'use client';

import { useQuery } from '@tanstack/react-query';
import { BookOpen } from 'lucide-react';

import { api } from '@/services/api.client';
import { fmtDate, rowsOf, useTx } from '@/lib/swg';
import { Bar, DataTable, Kpi, Mono, Page, PageHeader, Section, StatusPill } from '@/components/swg/ui';

type Any = Record<string, any>;

export default function DataBooksPage() {
  const { tx } = useTx();
  const panels = useQuery({
    queryKey: ['db-panels'],
    queryFn: () => api.get('/data/panel-units', { params: { sort: 'updatedAt:desc', status__in: 'IN_ASSEMBLY,INSPECTED,IN_TEST,TESTED,FAT_PASSED,RELEASED_FOR_DISPATCH,SHIPPED,ON_HOLD', pageSize: 200 } }).then((d) => rowsOf<Any>(d)),
  });
  const dossiers = useQuery({ queryKey: ['db-dossiers'], queryFn: () => api.get('/data/dossiers', { params: { pageSize: 200 } }).then((d) => rowsOf<Any>(d)) });
  const byPanel = new Map((dossiers.data ?? []).map((d) => [d.panelId, d]));
  const rows: Any[] = (panels.data ?? []).map((p) => ({ ...p, dossier: byPanel.get(p.id) }));
  const released = rows.filter((r) => r.dossier?.status === 'RELEASED').length;
  const complete = rows.filter((r) => r.dossier?.status === 'COMPLETE').length;

  return (
    <Page className="max-w-none">
      <PageHeader icon={BookOpen} title={tx('Data books')} subtitle={tx('The manufacturing data book of each panel builds itself from the records of the floor; quality releases it and the passport goes live')} />
      <div className="grid gap-3 grid-cols-3">
        <Kpi label={tx('Released')} value={released} tone="good" />
        <Kpi label={tx('Complete, waiting for release')} value={complete} tone="info" />
        <Kpi label={tx('Building')} value={rows.length - released - complete} />
      </div>
      <Section>
        <DataTable loading={panels.isLoading} rows={rows} rowHref={(r) => `/databook/${r.id}`} columns={[
          { key: 'serialNo', header: tx('Panel'), cell: (r) => <span><Mono className="font-semibold">{r.serialNo}</Mono> <span className="text-xs text-muted-foreground">{r.tag}</span></span> },
          { key: 'order', header: tx('Order'), cell: (r) => <Mono>{r.productionOrder?.orderNo}</Mono> },
          { key: 'status', header: tx('Panel status'), cell: (r) => <StatusPill status={r.status} /> },
          { key: 'completeness', header: tx('Data book'), cell: (r) => r.dossier ? <div className="w-40"><div className="flex justify-between text-xs mb-1"><span>{Number(r.dossier.completeness)}%</span></div><Bar value={Number(r.dossier.completeness)} tone={r.dossier.status === 'RELEASED' ? 'good' : 'progress'} /></div> : <span className="text-xs text-muted-foreground">{tx('not compiled')}</span> },
          { key: 'dstatus', header: tx('Status'), cell: (r) => r.dossier ? <StatusPill status={r.dossier.status} /> : '—' },
          { key: 'releasedAt', header: tx('Released'), cell: (r) => fmtDate(r.dossier?.releasedAt, true) },
        ]} />
      </Section>
    </Page>
  );
}
