'use client';

/** Quality setup: checkpoints, inspection and test plans, test plans, defect codes and safety notices. */
import { Bug, ClipboardCheck, ListChecks, ShieldAlert, TestTube2 } from 'lucide-react';

import { Manage } from '@/components/swg/manage';
import { AdminGuard, TabBar, useUrlTab } from '@/components/swg/admin';

const TABS = ['checkpoints', 'itps', 'tests', 'defects', 'notices'] as const;

export default function AdminQualityPage() {
  const [tab, setTab] = useUrlTab(TABS, 'checkpoints');
  return (
    <AdminGuard need={['config:read']}>
      <div className="space-y-4">
        <TabBar value={tab} onChange={setTab} tabs={[
          { key: 'checkpoints', label: 'Checkpoints', icon: ListChecks },
          { key: 'itps', label: 'Inspection and test plans', icon: ClipboardCheck },
          { key: 'tests', label: 'Test plans', icon: TestTube2 },
          { key: 'defects', label: 'Defect codes', icon: Bug },
          { key: 'notices', label: 'Safety notices', icon: ShieldAlert },
        ]} />
        {tab === 'checkpoints' && (
          <Manage
            resource="checkpoint-definitions" title="Checkpoints" icon={ListChecks} noun="checkpoint"
            hint="The checks recorded on the floor: a torque, a measurement with limits, a scan, a photo, a second-person check. They are attached to routing steps under Process, Routings."
            columns={['code', 'name', 'type', 'unit', 'lowerLimit', 'upperLimit', 'isCtq', 'requiresSecondPerson']}
            fields={['code', 'name', 'nameAr', 'type', 'unit', 'lowerLimit', 'target', 'upperLimit', 'isCtq', 'requiresSecondPerson', 'requiresPhoto', 'clause', 'instructions']}
            labels={{ type: 'Kind of check', lowerLimit: 'Lowest allowed', upperLimit: 'Highest allowed', target: 'Target value', isCtq: 'Critical to quality', requiresSecondPerson: 'Second person signs', requiresPhoto: 'Photo needed', clause: 'Standard clause', instructions: 'How to check' }}
            hints={{ clause: 'The clause of the standard this check proves, for example IEC 61439-1 11.4.', isCtq: 'Critical checks feed the quality KPIs and block the step when they fail.', requiresSecondPerson: 'Someone other than the person who did the work must confirm it.' }}
            filters={['type', 'isCtq']}
          />
        )}
        {tab === 'itps' && (
          <Manage
            resource="itps" title="Inspection and test plans" icon={ClipboardCheck} noun="inspection plan"
            hint="What is inspected, by whom, and where the customer witnesses. Open a plan to edit its lines. Only an approved plan is used for new orders."
            columns={['code', 'version', 'title', 'familyId', 'projectId', 'status']}
            fields={['code', 'version', 'title', 'familyId', 'projectId', 'status']}
            labels={{ familyId: 'Product family', projectId: 'Only for project' }}
            hints={{ status: 'Set to Approved or AFC when the plan may be used. Your name is recorded as the approver.' }}
            filters={['status']}
            children={[{
              title: 'Lines', resource: 'itp-lines', parentField: 'itpId', noun: 'line', sort: 'seq:asc', autoNumber: { field: 'seq', step: 1 },
              columns: ['seq', 'activity', 'pointType', 'routingOpNo', 'checkpointId', 'customerWitness', 'acceptance'],
              fields: ['seq', 'activity', 'activityAr', 'pointType', 'routingOpNo', 'checkpointId', 'reference', 'acceptance', 'customerWitness', 'formId'],
              labels: { seq: 'Line', pointType: 'Kind of point', routingOpNo: 'At routing step number', checkpointId: 'Checkpoint', reference: 'Reference document', acceptance: 'Acceptance criteria', customerWitness: 'Customer witnesses', formId: 'Form' },
              hints: { pointType: 'Hold: work stops until verified. Witness: the customer is invited. Review: records are checked. Inspection: an inspector checks.' },
            }]}
          />
        )}
        {tab === 'tests' && (
          <Manage
            resource="test-plans" title="Test plans" icon={TestTube2} noun="test plan"
            hint="The routine tests of a product family with their limits, as the test bay runs them. Open a plan to edit its tests."
            columns={['code', 'version', 'title', 'type', 'familyId', 'standard', 'status']}
            fields={['code', 'version', 'title', 'type', 'familyId', 'standard', 'status']}
            labels={{ familyId: 'Product family', type: 'Kind of test' }}
            hints={{ status: 'Set to Approved or AFC when the plan may be used. Your name is recorded as the approver.' }}
            filters={['type', 'status']}
            children={[{
              title: 'Tests', resource: 'test-plan-items', parentField: 'testPlanId', noun: 'test', sort: 'seq:asc', autoNumber: { field: 'seq', step: 1 },
              columns: ['seq', 'clause', 'name', 'unit', 'lowerLimit', 'upperLimit', 'instrumentType', 'isMandatory'],
              fields: ['seq', 'clause', 'name', 'nameAr', 'method', 'unit', 'lowerLimit', 'upperLimit', 'expectedText', 'instrumentType', 'isMandatory'],
              hints: { expectedText: 'For a pass or fail item: the result that counts as a pass.' },
                labels: { seq: 'Order', clause: 'Standard clause', lowerLimit: 'Lowest allowed', upperLimit: 'Highest allowed', expectedText: 'Expected result (text)', instrumentType: 'Instrument', isMandatory: 'Must be run' },
            }]}
          />
        )}
        {tab === 'defects' && (
          <Manage
            resource="defect-codes" title="Defect codes" icon={Bug} noun="defect code"
            hint="What went wrong, in the words quality uses on a non-conformance report. They drive the defect Pareto."
            columns={['code', 'name', 'category', 'severity']} fields={['code', 'name', 'nameAr', 'category', 'severity']}
            labels={{ severity: 'Usual severity' }} filters={['severity']}
          />
        )}
        {tab === 'notices' && (
          <Manage
            resource="safety-notices" title="Safety notices" icon={ShieldAlert} noun="safety notice"
            hint="What every operator reads and acknowledges on the tablet before starting work."
            columns={['code', 'title', 'department', 'isMandatory', 'validTo', 'isActive']}
            fields={['code', 'title', 'titleAr', 'body', 'bodyAr', 'department', 'isMandatory', 'validFrom', 'validTo', 'isActive']}
            labels={{ body: 'Text', bodyAr: 'Text in Arabic', titleAr: 'Title in Arabic', isMandatory: 'Must be acknowledged', validFrom: 'Shown from', validTo: 'Shown until', isActive: 'Shown', department: 'Only for department' }}
          />
        )}
      </div>
    </AdminGuard>
  );
}
