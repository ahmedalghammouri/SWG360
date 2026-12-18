'use client';

/** Customers and items: customers with their projects, suppliers, items, item classes, units and manufacturers. */
import { Building2, FolderKanban, Package, Ruler, Shapes, Stamp, Truck } from 'lucide-react';

import { Manage } from '@/components/swg/manage';
import { AdminGuard, TabBar, useUrlTab } from '@/components/swg/admin';

const TABS = ['customers', 'projects', 'suppliers', 'items', 'classes', 'units', 'makers'] as const;

const PROJECT_FIELDS = ['code', 'name', 'nameAr', 'endUser', 'consultant', 'siteLocation', 'status', 'fatRequired', 'witnessRequired', 'penaltyClause', 'dossierTemplate'];
const PROJECT_LABELS = { customerId: 'Customer', endUser: 'End user', siteLocation: 'Site', fatRequired: 'Factory acceptance test', witnessRequired: 'Customer witnesses tests', penaltyClause: 'Late-delivery penalty', dossierTemplate: 'Data book template' };

export default function AdminBusinessPage() {
  const [tab, setTab] = useUrlTab(TABS, 'customers');
  return (
    <AdminGuard need={['master:read']}>
      <div className="space-y-4">
        <TabBar value={tab} onChange={setTab} tabs={[
          { key: 'customers', label: 'Customers', icon: Building2 },
          { key: 'projects', label: 'Projects', icon: FolderKanban },
          { key: 'suppliers', label: 'Suppliers', icon: Truck },
          { key: 'items', label: 'Items', icon: Package },
          { key: 'classes', label: 'Item classes', icon: Shapes },
          { key: 'units', label: 'Units', icon: Ruler },
          { key: 'makers', label: 'Manufacturers', icon: Stamp },
        ]} />
        {tab === 'customers' && (
          <Manage
            resource="customers" title="Customers" icon={Building2} noun="customer"
            hint="Who the panels are built for. Open a customer to manage its projects."
            columns={['code', 'name', 'country', 'specRef', 'portalAccess']} fields={['code', 'name', 'nameAr', 'country', 'specRef', 'portalAccess', 'oracleId']}
            hints={{ specRef: "The specification set this customer's panels must meet." }}
            labels={{ specRef: 'Customer specification', portalAccess: 'May follow orders online', oracleId: 'ERP reference' }}
            children={[{
              title: 'Projects', resource: 'projects', parentField: 'customerId', noun: 'project',
              columns: ['code', 'name', 'endUser', 'status', 'fatRequired'], fields: PROJECT_FIELDS, labels: PROJECT_LABELS,
            }]}
          />
        )}
        {tab === 'projects' && (
          <Manage
            resource="projects" title="Projects" icon={FolderKanban} noun="project"
            hint="A customer contract. Orders, drawings and the data book belong to a project."
            columns={['code', 'name', 'customerId', 'endUser', 'status', 'fatRequired', 'witnessRequired']}
            fields={['customerId', ...PROJECT_FIELDS]} labels={PROJECT_LABELS} filters={['status']}
          />
        )}
        {tab === 'suppliers' && (
          <Manage
            resource="suppliers" title="Suppliers" icon={Truck} noun="supplier"
            hint="Who material is bought from. Receipts and supplier non-conformances refer to them."
            columns={['code', 'name', 'country', 'rating', 'isActive']} fields={['code', 'name', 'nameAr', 'country', 'rating', 'oracleId', 'isActive']}
            labels={{ rating: 'Rating (0 to 5)', oracleId: 'ERP reference', isActive: 'In use' }}
          />
        )}
        {tab === 'items' && (
          <Manage
            resource="items" title="Items" icon={Package} noun="item"
            hint="Breakers, busbars, relays, wire and every other part or material. Tracking decides whether a part is followed by serial number, by lot, or not at all."
            columns={['itemNo', 'description', 'itemClassId', 'uomId', 'tracking', 'criticality', 'isActive']}
            fields={['itemNo', 'description', 'descriptionAr', 'itemClassId', 'uomId', 'manufacturerId', 'mpn', 'tracking', 'criticality', 'ratingA', 'ratingV', 'poles', 'breakingKa', 'shelfLifeDays', 'barcodePattern', 'source', 'isActive']}
            hints={{ barcodePattern: 'The pattern a supplier label must match when it is scanned (a regular expression). Leave empty to accept any label.' }}
            labels={{ itemNo: 'Item number', itemClassId: 'Item class', uomId: 'Unit', manufacturerId: 'Manufacturer', mpn: 'Manufacturer part number', ratingA: 'Rated current (A)', ratingV: 'Rated voltage (V)', breakingKa: 'Breaking capacity (kA)', shelfLifeDays: 'Shelf life (days)', barcodePattern: 'Barcode pattern', source: 'Comes from', isActive: 'In use' }}
            filters={['tracking', 'criticality']}
          />
        )}
        {tab === 'classes' && (
          <Manage
            resource="item-classes" title="Item classes" icon={Shapes} noun="item class"
            hint="Groups of items that are handled the same way: tracking, incoming inspection, scan-to-verify at installation."
            columns={['code', 'name', 'tracking', 'criticality', 'iqcRequired', 'scanToVerify']} fields={['code', 'name', 'nameAr', 'tracking', 'criticality', 'iqcRequired', 'scanToVerify']}
            hints={{ scanToVerify: 'Items of this class should be scanned when they are installed.' }}
            labels={{ iqcRequired: 'Incoming inspection', scanToVerify: 'Scan when installed' }}
          />
        )}
        {tab === 'units' && (
          <Manage resource="uoms" title="Units of measure" icon={Ruler} noun="unit" hint="Each, metre, kilogram, set." columns={['code', 'name', 'nameAr']} fields={['code', 'name', 'nameAr']} />
        )}
        {tab === 'makers' && (
          <Manage resource="manufacturers" title="Manufacturers" icon={Stamp} noun="manufacturer" hint="The makers of the parts you install, as named on approved vendor lists." columns={['code', 'name']} fields={['code', 'name']} />
        )}
      </div>
    </AdminGuard>
  );
}
