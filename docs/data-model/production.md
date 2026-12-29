# 6. Production execution

Production orders, panel units (the digital identity), the electronic traveler of operations, assignments, labour time, andon, holds, handovers, panel location.

```mermaid
erDiagram
    SalesOrderLine ||--o{ ProductionOrder : "salesOrderLine"
    ProductFamily ||--o{ ProductionOrder : "family"
    RoutingTemplate ||--o{ ProductionOrder : "routing"
    DesignBom |o--o{ ProductionOrder : "designBom"
    Itp |o--o{ ProductionOrder : "itp"
    TestPlan |o--o{ ProductionOrder : "testPlan"
    Prif |o--o{ ProductionOrder : "prif"
    ProductionOrder |o--o{ ProductionOrder : "parentOrder"
    ProductionOrder ||--o{ PanelUnit : "productionOrder"
    Area |o--o{ PanelUnit : "currentArea"
    Station |o--o{ PanelUnit : "currentStation"
    PanelUnit |o--o{ PanelUnit : "parentPanel"
    PanelUnit ||--o{ PanelOperation : "panel"
    RoutingOperation ||--o{ PanelOperation : "routingOperation"
    Stage ||--o{ PanelOperation : "stage"
    Area |o--o{ PanelOperation : "area"
    Station |o--o{ PanelOperation : "station"
    DocumentRevision |o--o{ PanelOperation : "documentRevision"
    SubAssembly |o--o{ PanelOperation : "subAssembly"
    PanelOperation ||--o{ PanelOperationDependency : "operation"
    PanelOperation ||--o{ PanelOperationDependency : "predecessor"
    PanelOperation ||--o{ TaskAssignment : "operation"
    Employee |o--o{ TaskAssignment : "employee"
    Team |o--o{ TaskAssignment : "team"
    Station |o--o{ TaskAssignment : "station"
    PanelOperation ||--o{ OperationLabour : "operation"
    Employee ||--o{ OperationLabour : "employee"
    ReasonCode |o--o{ OperationLabour : "reasonCode"
    Shift |o--o{ OperationLabour : "shift"
    Station ||--o{ AndonCall : "station"
    PanelUnit |o--o{ AndonCall : "panel"
    PanelOperation |o--o{ AndonCall : "operation"
    ReasonCode ||--o{ AndonCall : "reasonCode"
    PanelUnit |o--o{ Hold : "panel"
    ProductionOrder |o--o{ Hold : "productionOrder"
    InventoryUnit |o--o{ Hold : "inventoryUnit"
    Item |o--o{ Hold : "item"
    PanelOperation |o--o{ Hold : "operation"
    Ncr |o--o{ Hold : "ncr"
    Ecn |o--o{ Hold : "ecn"
    PanelUnit ||--o{ StageHandover : "panel"
    Area ||--o{ StageHandover : "fromArea"
    Area ||--o{ StageHandover : "toArea"
    DocumentRevision ||--o{ DocumentViewLog : "revision"
    PanelOperation |o--o{ DocumentViewLog : "operation"
    PanelUnit ||--o{ PanelLocationEvent : "panel"
    Area ||--o{ PanelLocationEvent : "area"
    Station |o--o{ PanelLocationEvent : "station"
    PanelUnit ||--o{ SubAssembly : "panel"
    PanelUnit |o--o{ OperatorPrecheck : "panel"
    PanelOperation |o--o{ OperatorPrecheck : "operation"
    CopperOperation |o--o{ OperatorPrecheck : "copperOperation"
    CopperWorkOrder |o--o{ OperatorPrecheck : "cwo"
    Area |o--o{ ShiftHandover : "area"
    ShiftHandover ||--o{ ShiftHandoverItem : "handover"
    PanelUnit |o--o{ ShiftHandoverItem : "panel"
    ProductionOrder |o--o{ ShiftHandoverItem : "productionOrder"
    CopperWorkOrder |o--o{ ShiftHandoverItem : "copperWorkOrder"
    ProductionOrder {
        String id PK
        String factoryId FK
        String orderNo
        String salesOrderLineId FK
        String familyId FK
        String routingId FK
        String designBomId FK
        String itpId FK
        String testPlanId FK
        Int quantity
        Int priority
        ProductionOrderStatus status
        DateTime plannedStart
        DateTime plannedEnd
        DateTime fatDate
    }
    PanelUnit {
        String id PK
        String factoryId FK
        String productionOrderId FK
        String serialNo
        String tag
        Int sectionNo
        PanelStatus status
        String currentAreaId FK
        String currentStationId FK
        Int currentOperationNo
        Int ratedCurrentA
        Float shortCircuitKa
        Int ratedVoltageV
        String ipRating
        String formOfSeparation
    }
    PanelOperation {
        String id PK
        String factoryId FK
        String panelId FK
        String routingOperationId FK
        Int opNo
        String name
        String nameAr
        String stageId FK
        String areaId FK
        String stationId FK
        OperationStatus status
        Float stdMinutes
        Float actualMinutes
        DateTime startedAt
        DateTime completedAt
    }
    PanelOperationDependency {
        String id PK
        String operationId FK
        String predecessorId FK
        DependencyType type
    }
    TaskAssignment {
        String id PK
        String factoryId FK
        String operationId FK
        String employeeId FK
        String teamId FK
        String assignedById FK
        DateTime plannedStart
        Float plannedMinutes
        Int sequence
        Boolean isActive
        String stationId FK
        Boolean pinned
        String note
        DateTime frozenAt
    }
    OperationLabour {
        String id PK
        String factoryId FK
        String operationId FK
        String employeeId FK
        LabourType type
        String reasonCodeId FK
        DateTime startAt
        DateTime endAt
        Float minutes
        String shiftId FK
        String note
    }
    AndonCall {
        String id PK
        String factoryId FK
        String stationId FK
        String panelId FK
        String operationId FK
        String reasonCodeId FK
        AndonStatus status
        String raisedById FK
        String acknowledgedById FK
        DateTime acknowledgedAt
        DateTime resolvedAt
        String note
    }
    Hold {
        String id PK
        String factoryId FK
        String holdNo
        HoldType type
        HoldTarget target
        String panelId FK
        String productionOrderId FK
        String inventoryUnitId FK
        String itemId FK
        String operationId FK
        String ncrId FK
        String reason
        String ecnId FK
        HoldStatus status
        String placedById FK
    }
    StageHandover {
        String id PK
        String factoryId FK
        String panelId FK
        String fromAreaId FK
        String toAreaId FK
        String handedById FK
        String receivedById FK
        String openPoints
        DateTime receivedAt
    }
    DocumentViewLog {
        String id PK
        String factoryId FK
        String revisionId FK
        String operationId FK
        String userId FK
    }
    PanelLocationEvent {
        String id PK
        String factoryId FK
        String panelId FK
        String areaId FK
        String stationId FK
        String movedById FK
        String method
    }
    SubAssembly {
        String id PK
        String factoryId FK
        String panelId FK
        SubAssemblyKind kind
        String serialNo
        String description
        DateTime completedAt
        ApprovalStatus approvalStatus
        String approvedById FK
        DateTime approvedAt
    }
    OperatorPrecheck {
        String id PK
        String factoryId FK
        String userId FK
        String panelId FK
        String operationId FK
        String copperOperationId FK
        String cwoId FK
        DateTime shiftDate
        DateTime docsReviewedAt
        DateTime toolsVerifiedAt
        Json toolIds
        DateTime safetyAckAt
        Boolean isReady
        String issues
    }
    ShiftHandover {
        String id PK
        String factoryId FK
        String handoverNo
        Department department
        String areaId FK
        DateTime shiftDate
        String fromShift
        String toShift
        String handedById FK
        String receivedById FK
        DateTime receivedAt
        HandoverStatus status
        String summary
        String safetyNotes
    }
    ShiftHandoverItem {
        String id PK
        String handoverId FK
        String panelId FK
        String productionOrderId FK
        String copperWorkOrderId FK
        String kind
        String description
        String ownerId FK
        Boolean isClosed
    }
```

## ProductionOrder

Table `production_orders`. Work order for one panel type and quantity; released only through the release gate (BR-01).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| orderNo | String | required |  |
| salesOrderLineId | String | FK → SalesOrderLine, required |  |
| familyId | String | FK → ProductFamily, required |  |
| routingId | String | FK → RoutingTemplate, required |  |
| designBomId | String | FK → DesignBom |  |
| itpId | String | FK → Itp |  |
| testPlanId | String | FK → TestPlan |  |
| quantity | Int | required |  |
| priority | Int | default 3, required |  |
| status | ProductionOrderStatus | default PLANNED, required |  |
| plannedStart | DateTime |  |  |
| plannedEnd | DateTime |  |  |
| fatDate | DateTime |  |  |
| releasedAt | DateTime |  |  |
| releasedById | String | FK → User |  |
| releaseChecks | Json |  | last gate evaluation |
| completedAt | DateTime |  |  |
| oracleJobId | String |  |  |
| oracleJobStatus | String |  |  |
| orderType | OrderType | default COMBINED, required |  |
| department | Department |  |  |
| jobNo | String |  | ERP job number, e.g. 12579 |
| itemNo | String |  | ERP item number, e.g. 001 |
| prifId | String | FK → Prif |  |
| prepStatus | PrepStatus | default PENDING_PREPARATION, required |  |
| packageApprovedById | String | FK → User |  |
| packageApprovedAt | DateTime |  |  |
| materialReadyAt | DateTime |  |  |
| readinessOverride | Boolean | default false, required |  |
| readinessOverrideById | String | FK → User |  |
| readinessNote | String |  |  |
| holdReason | String |  |  |
| edcSteelParts | DateTime |  | expected completion of steel parts (PRIF) |
| etaPurchased | DateTime |  | ETA of purchased materials (PRIF) |
| parentOrderId | String | FK → ProductionOrder | rework orders are charged to the parent (Q8) |
| readyForShippingAt | DateTime |  |  |
| planRank | Int |  | place in the loading sequence a planner approved (auto-schedule); empty = the standard rule |
| *unique* | | factoryId, orderNo | |

## PanelUnit

Table `panel_units`. The digital identity of one switchgear section: serial, ratings, status, location, genealogy root.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| productionOrderId | String | FK → ProductionOrder, required |  |
| serialNo | String | required |  |
| tag | String | required | customer tag MDB-03 |
| sectionNo | Int | default 1, required |  |
| status | PanelStatus | default PLANNED, required |  |
| currentAreaId | String | FK → Area |  |
| currentStationId | String | FK → Station |  |
| currentOperationNo | Int |  |  |
| ratedCurrentA | Int |  |  |
| shortCircuitKa | Float |  |  |
| ratedVoltageV | Int |  |  |
| ipRating | String |  |  |
| formOfSeparation | String |  |  |
| qrCode | String | unique, required | printed on the traveler and the nameplate |
| startedAt | DateTime |  |  |
| testedAt | DateTime |  |  |
| releasedAt | DateTime |  |  |
| shippedAt | DateTime |  |  |
| parentPanelId | String | FK → PanelUnit | shipping split back to the assembly |
| jobNo | String |  |  |
| itemNo | String |  |  |
| customerTagById | String | FK → User | quality adds the customer tag before the panel starts (Q33) |
| customerTagAt | DateTime |  |  |
| shipPrepStatus | ShipPrepStatus | default NOT_STARTED, required |  |
| archivedAt | DateTime |  | Manufacturing Record archived (SH-04) |
| closedAt | DateTime |  |  |
| *unique* | | factoryId, serialNo | |

## PanelOperation

Table `panel_operations`. The e-traveler: one routing operation instantiated for one panel, with its state and actuals.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| panelId | String | FK → PanelUnit, required |  |
| routingOperationId | String | FK → RoutingOperation, required |  |
| opNo | Int | required |  |
| name | String | required |  |
| nameAr | String |  |  |
| stageId | String | FK → Stage, required |  |
| areaId | String | FK → Area |  |
| stationId | String | FK → Station |  |
| status | OperationStatus | default WAITING, required |  |
| stdMinutes | Float |  |  |
| actualMinutes | Float |  |  |
| startedAt | DateTime |  |  |
| completedAt | DateTime |  |  |
| performedById | String | FK → User |  |
| verifiedById | String | FK → User |  |
| isHoldPoint | Boolean | default false, required |  |
| holdReleasedById | String | FK → User |  |
| blockedReason | String |  |  |
| documentRevisionId | String | FK → DocumentRevision | AFC revision used |
| department | Department |  |  |
| clientStep | String |  |  |
| approvalStatus | ApprovalStatus | default NOT_REQUIRED, required |  |
| approvedById | String | FK → User |  |
| approvedAt | DateTime |  |  |
| approvalNote | String |  |  |
| subAssemblyId | String | FK → SubAssembly |  |
| *unique* | | panelId, opNo | |

## PanelOperationDependency

Table `panel_operation_dependencies`. Instantiated precedence between traveler operations.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| operationId | String | FK → PanelOperation, required |  |
| predecessorId | String | FK → PanelOperation, required |  |
| type | DependencyType | default FINISH_TO_START, required |  |
| *unique* | | operationId, predecessorId | |

## TaskAssignment

Table `task_assignments`. Dispatch and schedule: who (a person, or a team any member of which may take it) works on which operation, where and when; a pinned row is a planner's manual move, or a step of an approved day plan, that the scheduler keeps.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| operationId | String | FK → PanelOperation, required |  |
| employeeId | String | FK → Employee |  |
| teamId | String | FK → Team |  |
| assignedById | String | FK → User |  |
| plannedStart | DateTime |  |  |
| plannedMinutes | Float |  |  |
| sequence | Int | default 0, required |  |
| isActive | Boolean | default true, required |  |
| stationId | String | FK → Station |  |
| pinned | Boolean | default false, required |  |
| note | String |  |  |
| frozenAt | DateTime |  | the supervisor approved the day's plan: station and start are held until released |

## OperationLabour

Table `operation_labour`. Time segment a person spent on an operation (direct, rework, waiting with cause).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| operationId | String | FK → PanelOperation, required |  |
| employeeId | String | FK → Employee, required |  |
| type | LabourType | default DIRECT, required |  |
| reasonCodeId | String | FK → ReasonCode |  |
| startAt | DateTime | required |  |
| endAt | DateTime |  |  |
| minutes | Float |  |  |
| shiftId | String | FK → Shift |  |
| note | String |  |  |

## AndonCall

Table `andon_calls`. Help call from a station (material, drawing, QC, tool, crane).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| stationId | String | FK → Station, required |  |
| panelId | String | FK → PanelUnit |  |
| operationId | String | FK → PanelOperation |  |
| reasonCodeId | String | FK → ReasonCode, required |  |
| status | AndonStatus | default OPEN, required |  |
| raisedById | String | FK → User |  |
| acknowledgedById | String | FK → User |  |
| acknowledgedAt | DateTime |  |  |
| resolvedAt | DateTime |  |  |
| note | String |  |  |

## Hold

Table `holds`. Quality, material, engineering or safety hold on a panel, order, serial, lot or item; blocks work until released.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| holdNo | String | required |  |
| type | HoldType | required |  |
| target | HoldTarget | required |  |
| panelId | String | FK → PanelUnit |  |
| productionOrderId | String | FK → ProductionOrder |  |
| inventoryUnitId | String | FK → InventoryUnit |  |
| itemId | String | FK → Item |  |
| operationId | String | FK → PanelOperation |  |
| ncrId | String | FK → Ncr |  |
| reason | String | required |  |
| ecnId | String | FK → Ecn | placed by an engineering change; lifted when the change is implemented |
| status | HoldStatus | default ACTIVE, required |  |
| placedById | String | FK → User |  |
| releasedById | String | FK → User |  |
| releasedAt | DateTime |  |  |
| releaseNote | String |  |  |
| *unique* | | factoryId, holdNo | |

## StageHandover

Table `stage_handovers`. Hand-over of a panel between bays with open points.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| panelId | String | FK → PanelUnit, required |  |
| fromAreaId | String | FK → Area, required |  |
| toAreaId | String | FK → Area, required |  |
| handedById | String | FK → User |  |
| receivedById | String | FK → User |  |
| openPoints | String |  |  |
| receivedAt | DateTime |  |  |

## DocumentViewLog

Table `document_view_logs`. Which document revision a person opened while working (proves AFC use, BR-10).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| revisionId | String | FK → DocumentRevision, required |  |
| operationId | String | FK → PanelOperation |  |
| userId | String | FK → User, required |  |

## PanelLocationEvent

Table `panel_location_events`. Movement of a panel between areas and stations (FR-WF-19, BR-30).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| panelId | String | FK → PanelUnit, required |  |
| areaId | String | FK → Area, required |  |
| stationId | String | FK → Station |  |
| movedById | String | FK → User |  |
| method | String |  | SCAN, CRANE, TROLLEY |

## SubAssembly

Table `sub_assemblies`. Power cell, LV compartment box, front line, busbar set or door of a unit, with its cell number and approval (PCA, LVC, AFL).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| panelId | String | FK → PanelUnit, required |  |
| kind | SubAssemblyKind | required |  |
| serialNo | String | required | cell number under the parent serial |
| description | String |  |  |
| completedAt | DateTime |  |  |
| approvalStatus | ApprovalStatus | default PENDING, required |  |
| approvedById | String | FK → User |  |
| approvedAt | DateTime |  |  |
| *unique* | | factoryId, serialNo | |

## OperatorPrecheck

Table `operator_prechecks`. Operator preparation before production starts: documents reviewed, tools and calibration verified, safety acknowledged (OP-01..OP-05).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| userId | String | FK → User, required |  |
| panelId | String | FK → PanelUnit |  |
| operationId | String | FK → PanelOperation |  |
| copperOperationId | String | FK → CopperOperation |  |
| cwoId | String | FK → CopperWorkOrder |  |
| shiftDate | DateTime | required |  |
| docsReviewedAt | DateTime |  |  |
| toolsVerifiedAt | DateTime |  |  |
| toolIds | Json |  |  |
| safetyAckAt | DateTime |  |  |
| isReady | Boolean | default false, required |  |
| issues | String |  |  |

## ShiftHandover

Table `shift_handovers`. Structured shift handover: outstanding work, issues and follow-ups (UC-018).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| handoverNo | String | required |  |
| department | Department | required |  |
| areaId | String | FK → Area |  |
| shiftDate | DateTime | required |  |
| fromShift | String | required | e.g. Day 07:00-17:00 |
| toShift | String | required |  |
| handedById | String | FK → User, required |  |
| receivedById | String | FK → User |  |
| receivedAt | DateTime |  |  |
| status | HandoverStatus | default OPEN, required |  |
| summary | String |  |  |
| safetyNotes | String |  |  |
| *unique* | | factoryId, handoverNo | |

## ShiftHandoverItem

Table `shift_handover_items`. One open point of a shift handover.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| handoverId | String | FK → ShiftHandover, required |  |
| panelId | String | FK → PanelUnit |  |
| productionOrderId | String | FK → ProductionOrder |  |
| copperWorkOrderId | String | FK → CopperWorkOrder |  |
| kind | String | default OUTSTANDING, required | OUTSTANDING, ISSUE, FOLLOW_UP |
| description | String | required |  |
| ownerId | String | FK → User |  |
| isClosed | Boolean | default false, required |  |
