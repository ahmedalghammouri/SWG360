'use client';

/** Process: product families, routings with their steps, stages, reason codes and tools. */
import { Boxes, ListOrdered, MessageSquareWarning, Route, Wrench } from 'lucide-react';

import { Manage } from '@/components/swg/manage';
import { StepAfter } from '@/components/swg/routing-steps';
import { AdminGuard, TabBar, useUrlTab } from '@/components/swg/admin';

const TABS = ['families', 'routings', 'stages', 'reasons', 'tools'] as const;

export default function AdminProcessPage() {
  const [tab, setTab] = useUrlTab(TABS, 'families');
  return (
    <AdminGuard need={['config:read']}>
      <div className="space-y-4">
        <TabBar value={tab} onChange={setTab} tabs={[
          { key: 'families', label: 'Product families', icon: Boxes },
          { key: 'routings', label: 'Routings', icon: Route },
          { key: 'stages', label: 'Stages', icon: ListOrdered },
          { key: 'reasons', label: 'Reason codes', icon: MessageSquareWarning },
          { key: 'tools', label: 'Tools', icon: Wrench },
        ]} />
        {tab === 'families' && (
          <Manage
            resource="product-families" title="Product families" icon={Boxes} noun="product family"
            hint="The kinds of panel the plant builds. A new order takes the routing and the test plan of its family."
            columns={['code', 'name', 'standard', 'defaultRoutingId', 'defaultTestPlanId', 'requiresCustomerTag', 'isActive']}
            fields={['code', 'name', 'nameAr', 'standard', 'defaultRoutingId', 'defaultTestPlanId', 'requiresCustomerTag', 'isActive']}
            pickers={{ defaultRoutingId: 'RoutingTemplate', defaultTestPlanId: 'TestPlan' }}
            labels={{ defaultRoutingId: 'Routing', defaultTestPlanId: 'Test plan', requiresCustomerTag: 'Customer tag needed', isActive: 'In use', standard: 'Standard' }}
            hints={{ standard: 'For example IEC 61439-2 or IEC 62271-200.', defaultRoutingId: 'The routing new orders of this family follow.', requiresCustomerTag: 'A unit cannot be released until the customer tag is entered.' }}
          />
        )}
        {tab === 'routings' && (
          <Manage
            resource="routing-templates" title="Routings" icon={Route} noun="routing"
            hint="The steps a panel goes through, in order. Open a routing to edit its steps. Only an approved routing is used for new orders; orders already released keep the steps they were released with."
            columns={['code', 'version', 'familyId', 'status', 'description']}
            fields={['familyId', 'code', 'version', 'status', 'description']}
            labels={{ familyId: 'Product family' }}
            hints={{ status: 'Set to Approved or AFC when the routing may be used. Your name is recorded as the approver.' }}
            filters={['status']}
            children={[{
              title: 'Steps', resource: 'routing-operations', parentField: 'routingId', noun: 'step', sort: 'opNo:asc',
              hint: 'Each step is worked in a bay of its kind, at a workstation of its kind, by someone who holds its skill. "Starts after" sets the order: tick the steps that must be finished first.',
              autoNumber: { field: 'opNo', step: 10 },
              columns: ['opNo', 'name', 'stageId', 'areaType', 'stationType', 'skillId', 'stdMinutes', 'isHoldPoint'],
              fields: ['opNo', 'name', 'nameAr', 'stageId', 'department', 'areaType', 'stationType', 'skillId', 'minSkillLevel', 'stdMinutes', 'isHoldPoint', 'requiresApproval', 'selfInspection', 'isCritical', 'requiresPermit', 'parallelGroup', 'clientStep', 'notifyOnComplete', 'instructionsDocId'],
              labels: {
                opNo: 'Step number', stageId: 'Stage', areaType: 'Kind of bay', stationType: 'Kind of workstation', skillId: 'Skill', minSkillLevel: 'Skill level needed',
                stdMinutes: 'Standard minutes', isHoldPoint: 'Hold point', requiresApproval: 'Supervisor approves', selfInspection: 'Operator self-inspection', isCritical: 'Critical step',
                requiresPermit: 'Permit needed', parallelGroup: 'Parallel group', clientStep: 'Customer step code', notifyOnComplete: 'Tell this role when done', instructionsDocId: 'Work instruction',
              },
              hints: {
                parallelGroup: "Steps that carry the same group may run at the same time.", clientStep: "The customer's own code for this task, for example PCA-03.", isCritical: "The step is marked as critical on the unit traveler.", selfInspection: "The operator who did the work records the checklist of the step before it can be completed.", notifyOnComplete: "The role that is told when this step is completed, for example PRODUCTION_SUPERVISOR.",
                isHoldPoint: 'Work stops here until quality verifies the step.', requiresApproval: 'The next step waits until the supervisor approves this one.',
                stationType: 'Leave empty when any workstation of the bay will do.', stdMinutes: 'Planned time for one unit; the schedule and the labour variance use it.',
              },
              extra: [{ key: 'after', label: 'Starts after', cell: (row) => <StepAfter step={row} /> }],
              children: [{
                title: 'Checkpoints at this step', resource: 'checkpoint-matrix', parentField: 'routingOperationId', noun: 'checkpoint',
                hint: 'The checks the operator or the inspector records before the step can be finished.',
                columns: ['checkpointId', 'isMandatory', 'sampling', 'customerId', 'sortOrder'],
                fields: ['checkpointId', 'isMandatory', 'sampling', 'itemClassId', 'customerId', 'sortOrder'],
                hints: { sampling: 'How many units are checked: ALL, 1_IN_N or FIRST_ARTICLE.' },
                labels: { checkpointId: 'Checkpoint', isMandatory: 'Must be recorded', sampling: 'Sampling', itemClassId: 'Only for item class', customerId: 'Only for customer', sortOrder: 'Order' },
              }],
            }]}
          />
        )}
        {tab === 'stages' && (
          <Manage
            resource="stages" title="Stages" icon={ListOrdered} noun="stage"
            hint="The columns of the WIP board and the phases of a routing, from kitting to dispatch."
            columns={['sortOrder', 'code', 'name', 'color']} fields={['code', 'name', 'nameAr', 'sortOrder', 'color']} sort="sortOrder:asc"
            labels={{ sortOrder: 'Order', color: 'Colour' }} hints={{ color: 'A colour code such as #0B5134' }}
            render={{ color: (r) => (r.color ? <span className="inline-flex items-center gap-1.5 font-mono text-xs"><span className="w-3.5 h-3.5 rounded border" style={{ background: String(r.color) }} />{String(r.color)}</span> : <span className="text-muted-foreground">—</span>) }}
          />
        )}
        {tab === 'reasons' && (
          <Manage
            resource="reason-codes" title="Reason codes" icon={MessageSquareWarning} noun="reason"
            hint="The reasons people choose from on the floor: why work is waiting or paused, why a part was scrapped or reworked, what an andon call is about."
            columns={['kind', 'code', 'name', 'isActive']} fields={['kind', 'code', 'name', 'nameAr', 'isActive']} sort="kind:asc"
            labels={{ kind: 'Used for', isActive: 'In use' }} filters={['kind']}
          />
        )}
        {tab === 'tools' && (
          <Manage
            resource="tools" title="Tools and instruments" icon={Wrench} noun="tool"
            hint="Torque tools and test instruments with their calibration. A tool overdue for calibration cannot be used for a recorded check."
            columns={['assetNo', 'name', 'type', 'serialNo', 'calibrationDue', 'calibrationStatus', 'stationId', 'isActive']}
            fields={['assetNo', 'name', 'type', 'make', 'model', 'serialNo', 'rangeMin', 'rangeMax', 'unit', 'calibrationIntervalDays', 'calibrationDue', 'alertDaysBefore', 'calibrationStatus', 'stationId', 'department', 'location', 'isActive']}
            labels={{ assetNo: 'Asset number', serialNo: 'Serial number', rangeMin: 'Range from', rangeMax: 'Range to', calibrationIntervalDays: 'Calibrate every (days)', calibrationDue: 'Next calibration', alertDaysBefore: 'Warn (days before)', stationId: 'Kept at workstation', isActive: 'In use' }}
            hints={{ alertDaysBefore: 'How many days before the due date the calibration warning starts.' }}
            filters={['type', 'calibrationStatus']}
          />
        )}
      </div>
    </AdminGuard>
  );
}
