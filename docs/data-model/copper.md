# 15. Copper and busbar shop

Copper work orders per item number, fabrication operations (CNC, cut, punch, bend, grind, tap, mill, finish), heat and batch traceability, outsourcing to the Steel Center, gate passes, scrap and chemical waste (CS-01..CS-24, UC-045..UC-060).

```mermaid
erDiagram
    ProductionOrder |o--o{ CopperWorkOrder : "productionOrder"
    Project |o--o{ CopperWorkOrder : "project"
    DocumentRevision |o--o{ CopperWorkOrder : "drawingRevision"
    Item |o--o{ CopperWorkOrder : "materialItem"
    Area |o--o{ CopperWorkOrder : "transferToArea"
    CopperWorkOrder ||--o{ CopperOperation : "cwo"
    Machine |o--o{ CopperOperation : "machine"
    CopperWorkOrder ||--o{ CopperMaterialIssue : "cwo"
    InventoryUnit |o--o{ CopperMaterialIssue : "inventoryUnit"
    Item ||--o{ CopperMaterialIssue : "item"
    CopperWorkOrder |o--o{ OutsourcingRequest : "cwo"
    Supplier |o--o{ OutsourcingRequest : "supplier"
    GatePass |o--o{ OutsourcingRequest : "gatePass"
    CopperWorkOrder |o--o{ ScrapRequest : "cwo"
    ProductionOrder |o--o{ ScrapRequest : "productionOrder"
    PanelUnit |o--o{ ScrapRequest : "panel"
    Item |o--o{ ScrapRequest : "item"
    InventoryUnit |o--o{ ScrapRequest : "inventoryUnit"
    ReasonCode |o--o{ ScrapRequest : "reasonCode"
    CopperWorkOrder {
        String id PK
        String factoryId FK
        String cwoNo
        String productionOrderId FK
        String projectId FK
        String jobNo
        String itemNo
        String drawingRevisionId FK
        String drawingControlNo
        String description
        Int quantity
        String materialItemId FK
        Float requiredLengthMm
        String finish
        CopperWoStatus status
    }
    CopperOperation {
        String id PK
        String factoryId FK
        String cwoId FK
        Int seq
        String clientStep
        CopperOpType type
        String name
        String nameAr
        String machineId FK
        OperationStatus status
        Boolean isOutsourced
        Int qtyPlanned
        Int qtyDone
        Int qtyRejected
        Json parameters
    }
    CopperMaterialIssue {
        String id PK
        String factoryId FK
        String cwoId FK
        String inventoryUnitId FK
        String itemId FK
        String heatNo
        String batchNo
        Int barCount
        Float lengthMm
        String issuedById FK
        DateTime issuedAt
        String verifiedById FK
        DateTime verifiedAt
        Float returnedLengthMm
    }
    OutsourcingRequest {
        String id PK
        String factoryId FK
        String requestNo
        String cwoId FK
        String supplierId FK
        Boolean isSteelCenter
        OutsourceService service
        Int qtySent
        String serialNos
        OutsourcingStatus status
        String requestedById FK
        String approvedById FK
        DateTime dispatchedAt
        DateTime expectedReturnAt
        DateTime returnedAt
    }
    GatePass {
        String id PK
        String factoryId FK
        String passNo
        GatePassDirection direction
        String purpose
        String destination
        String vehicleNo
        String driverName
        String itemsText
        Float quantity
        RequestStatus status
        String requestedById FK
        String approvedById FK
        DateTime approvedAt
        DateTime exitedAt
    }
    ScrapRequest {
        String id PK
        String factoryId FK
        String requestNo
        Department department
        String cwoId FK
        String productionOrderId FK
        String panelId FK
        String itemId FK
        String inventoryUnitId FK
        ScrapKind kind
        Float weightKg
        Float quantity
        String reasonCodeId FK
        String description
        RequestStatus status
    }
```

## CopperWorkOrder

Table `copper_work_orders`. Copper shop work order for busbar fabrication, raised per item number (CS-01, Q13).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| cwoNo | String | required |  |
| productionOrderId | String | FK → ProductionOrder |  |
| projectId | String | FK → Project |  |
| jobNo | String | required |  |
| itemNo | String | required |  |
| drawingRevisionId | String | FK → DocumentRevision |  |
| drawingControlNo | String |  | busbars are identified by job and drawing control number (Q19) |
| description | String | required |  |
| quantity | Int | required | pieces |
| materialItemId | String | FK → Item |  |
| requiredLengthMm | Float |  | total bar length needed |
| finish | String |  | TIN, SILVER, EPOXY, BARE |
| status | CopperWoStatus | default RECEIVED, required |  |
| priority | Int | default 3, required |  |
| shift | String |  |  |
| plannedStart | DateTime |  |  |
| dueDate | DateTime |  |  |
| startedAt | DateTime |  |  |
| completedAt | DateTime |  |  |
| drawingCheckedById | String | FK → User |  |
| drawingCheckedAt | DateTime |  |  |
| inspectedById | String | FK → User |  |
| inspectedAt | DateTime |  |  |
| inspectionResult | CheckResult | default PENDING, required |  |
| packedAt | DateTime |  |  |
| transferredAt | DateTime |  |  |
| transferToAreaId | String | FK → Area |  |
| receivedById | String | FK → User |  |
| stdMinutes | Float |  |  |
| actualMinutes | Float |  |  |
| goodQty | Int |  |  |
| reworkQty | Int | default 0, required |  |
| scrapKg | Float | default 0, required |  |
| *unique* | | factoryId, cwoNo | |

## CopperOperation

Table `copper_operations`. Fabrication step of a copper work order with machine, quantities and measured values (CS-07..CS-19, BB-04..BB-09).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| cwoId | String | FK → CopperWorkOrder, required |  |
| seq | Int | required |  |
| clientStep | String |  |  |
| type | CopperOpType | required |  |
| name | String | required |  |
| nameAr | String |  |  |
| machineId | String | FK → Machine |  |
| status | OperationStatus | default WAITING, required |  |
| isOutsourced | Boolean | default false, required |  |
| qtyPlanned | Int | required |  |
| qtyDone | Int | default 0, required |  |
| qtyRejected | Int | default 0, required |  |
| parameters | Json |  | dimensions, hole pattern, bend angles from the drawing |
| measured | Json |  |  |
| result | CheckResult |  |  |
| stdMinutes | Float |  |  |
| actualMinutes | Float |  |  |
| startedAt | DateTime |  |  |
| completedAt | DateTime |  |  |
| operatorId | String | FK → User |  |
| note | String |  |  |
| *unique* | | cwoId, seq | |

## CopperMaterialIssue

Table `copper_material_issues`. Copper bars issued to a work order with heat and batch numbers verified before processing (BB-02, BB-03, UC-060).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| cwoId | String | FK → CopperWorkOrder, required |  |
| inventoryUnitId | String | FK → InventoryUnit |  |
| itemId | String | FK → Item, required |  |
| heatNo | String |  |  |
| batchNo | String |  |  |
| barCount | Int | default 1, required |  |
| lengthMm | Float | required |  |
| issuedById | String | FK → User |  |
| issuedAt | DateTime | default now, required |  |
| verifiedById | String | FK → User |  |
| verifiedAt | DateTime |  |  |
| returnedLengthMm | Float |  |  |

## OutsourcingRequest

Table `outsourcing_requests`. Service request to the Steel Center or an external vendor, tracked through dispatch, return and inspection (CS-17, CS-23, UC-058, Q17, Q18).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| requestNo | String | required |  |
| cwoId | String | FK → CopperWorkOrder |  |
| supplierId | String | FK → Supplier |  |
| isSteelCenter | Boolean | default true, required |  |
| service | OutsourceService | required |  |
| qtySent | Int | required |  |
| serialNos | String |  |  |
| status | OutsourcingStatus | default REQUESTED, required |  |
| requestedById | String | FK → User |  |
| approvedById | String | FK → User |  |
| dispatchedAt | DateTime |  |  |
| expectedReturnAt | DateTime |  |  |
| returnedAt | DateTime |  |  |
| qtyReturned | Int |  |  |
| inspectionResult | CheckResult |  |  |
| inspectionNote | String |  |  |
| shortageQty | Int |  |  |
| gatePassId | String | FK → GatePass |  |
| *unique* | | factoryId, requestNo | |

## GatePass

Table `gate_passes`. Gate pass for material, equipment or busbars leaving or entering the facility (CS-24).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| passNo | String | required |  |
| direction | GatePassDirection | required |  |
| purpose | String | required |  |
| destination | String |  |  |
| vehicleNo | String |  |  |
| driverName | String |  |  |
| itemsText | String | required |  |
| quantity | Float |  |  |
| status | RequestStatus | default REQUESTED, required |  |
| requestedById | String | FK → User |  |
| approvedById | String | FK → User |  |
| approvedAt | DateTime |  |  |
| exitedAt | DateTime |  |  |
| returnedAt | DateTime |  |  |
| *unique* | | factoryId, passNo | |

## ScrapRequest

Table `scrap_requests`. Scrap by weight approved by the Production Manager (CS-21, UC-056, Q15, Q16); excess material and usable offcuts returned to stock after a quality check (Q20).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| requestNo | String | required |  |
| department | Department | default COPPER, required |  |
| cwoId | String | FK → CopperWorkOrder |  |
| productionOrderId | String | FK → ProductionOrder |  |
| panelId | String | FK → PanelUnit |  |
| itemId | String | FK → Item |  |
| inventoryUnitId | String | FK → InventoryUnit |  |
| kind | ScrapKind | default SCRAP, required |  |
| weightKg | Float |  |  |
| quantity | Float |  |  |
| reasonCodeId | String | FK → ReasonCode |  |
| description | String |  |  |
| status | RequestStatus | default REQUESTED, required |  |
| requestedById | String | FK → User |  |
| approvedById | String | FK → User |  |
| approvedAt | DateTime |  |  |
| decisionNote | String |  |  |
| postedAt | DateTime |  |  |
| qualityResult | CheckResult |  | excess and offcuts go back to stock only after a quality check (Q20) |
| qualityById | String | FK → User |  |
| qualityAt | DateTime |  |  |
| qualityNote | String |  |  |
| *unique* | | factoryId, requestNo | |
