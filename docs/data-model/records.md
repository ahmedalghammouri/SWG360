# 8. Execution records and genealogy

Installed components, scan-to-verify events, checkpoint results, torque and wiring records, tool use and the materialised genealogy graph.

```mermaid
erDiagram
    Station |o--o{ ScanEvent : "station"
    PanelUnit |o--o{ ScanEvent : "panel"
    PanelOperation |o--o{ ScanEvent : "operation"
    DesignBomLine |o--o{ ScanEvent : "designBomLine"
    InventoryUnit |o--o{ ScanEvent : "inventoryUnit"
    Item |o--o{ ScanEvent : "expectedItem"
    Deviation |o--o{ ScanEvent : "deviation"
    PanelUnit ||--o{ InstalledComponent : "panel"
    PanelOperation |o--o{ InstalledComponent : "operation"
    DesignBomLine |o--o{ InstalledComponent : "designBomLine"
    Item ||--o{ InstalledComponent : "item"
    InventoryUnit |o--o{ InstalledComponent : "inventoryUnit"
    PanelOperation ||--o{ CheckpointResult : "operation"
    CheckpointDefinition ||--o{ CheckpointResult : "checkpoint"
    Tool |o--o{ CheckpointResult : "tool"
    PanelUnit ||--o{ TorqueRecord : "panel"
    PanelOperation |o--o{ TorqueRecord : "operation"
    Tool |o--o{ TorqueRecord : "tool"
    PanelUnit ||--o{ WiringCheckRecord : "panel"
    WireListLine |o--o{ WiringCheckRecord : "wireListLine"
    PanelOperation |o--o{ WiringCheckRecord : "operation"
    PanelOperation ||--o{ OperationToolUse : "operation"
    Tool ||--o{ OperationToolUse : "tool"
    ProductionOrder |o--o{ NameplateLine : "productionOrder"
    PanelUnit |o--o{ NameplateLine : "panel"
    PanelUnit ||--o{ CtRecord : "panel"
    InventoryUnit |o--o{ CtRecord : "inventoryUnit"
    ScanEvent {
        String id PK
        String factoryId FK
        String stationId FK
        String panelId FK
        String operationId FK
        String designBomLineId FK
        String scannedCode
        String inventoryUnitId FK
        String expectedItemId FK
        ScanResult result
        ScanRejectReason rejectReason
        String message
        String userId FK
        String deviationId FK
    }
    InstalledComponent {
        String id PK
        String factoryId FK
        String panelId FK
        String operationId FK
        String designBomLineId FK
        String position
        String itemId FK
        String inventoryUnitId FK
        Decimal quantity
        String installedById FK
        DateTime installedAt
        DateTime removedAt
        String removedReason
    }
    CheckpointResult {
        String id PK
        String factoryId FK
        String operationId FK
        String checkpointId FK
        CheckResult result
        Float valueNum
        String valueText
        Float lowerLimit
        Float upperLimit
        String unit
        String toolId FK
        String performedById FK
        String verifiedById FK
        DateTime verifiedAt
        String note
    }
    TorqueRecord {
        String id PK
        String factoryId FK
        String panelId FK
        String operationId FK
        String jointRef
        Float targetNm
        Float toleranceP
        Float actualNm
        CheckResult result
        Int attempt
        String toolId FK
        String performedById FK
        String verifiedById FK
        String source
        String manualApprovedById FK
    }
    WiringCheckRecord {
        String id PK
        String factoryId FK
        String panelId FK
        String wireListLineId FK
        String wireNo
        CheckResult result
        Boolean markerOk
        String checkedById FK
        String note
        WiringCircuitType circuitType
        String operationId FK
    }
    OperationToolUse {
        String id PK
        String operationId FK
        String toolId FK
        CalibrationStatus calibrationStatus
        String usedById FK
    }
    GenealogyEdge {
        String id PK
        String factoryId FK
        GenealogyNodeType parentType
        String parentId
        GenealogyNodeType childType
        String childId
        String relation
        String sourceRef
    }
    NameplateLine {
        String id PK
        String factoryId FK
        String productionOrderId FK
        String panelId FK
        NameplatePosition position
        String designation
        String textEn
        String textAr
        Int quantity
        String installedById FK
        DateTime installedAt
        String verifiedById FK
        DateTime verifiedAt
        CheckResult result
        String note
    }
    CtRecord {
        String id PK
        String factoryId FK
        String panelId FK
        String inventoryUnitId FK
        String position
        String ratio
        String accuracyClass
        String idLabel
        Boolean polarityOk
        Boolean spacingOk
        String wiredById FK
        DateTime wiredAt
        String verifiedById FK
        DateTime verifiedAt
        CheckResult result
    }
```

## ScanEvent

Table `scan_events`. Every scan-to-verify attempt, accepted or rejected, with the expected item (FR-CP-02).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| stationId | String | FK → Station |  |
| panelId | String | FK → PanelUnit |  |
| operationId | String | FK → PanelOperation |  |
| designBomLineId | String | FK → DesignBomLine |  |
| scannedCode | String | required |  |
| inventoryUnitId | String | FK → InventoryUnit |  |
| expectedItemId | String | FK → Item |  |
| result | ScanResult | required |  |
| rejectReason | ScanRejectReason |  |  |
| message | String |  |  |
| userId | String | FK → User |  |
| deviationId | String | FK → Deviation | accepted under an approved deviation |

## InstalledComponent

Table `installed_components`. Core genealogy link: this serial or lot is installed at this position of this panel.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| panelId | String | FK → PanelUnit, required |  |
| operationId | String | FK → PanelOperation |  |
| designBomLineId | String | FK → DesignBomLine |  |
| position | String |  |  |
| itemId | String | FK → Item, required |  |
| inventoryUnitId | String | FK → InventoryUnit |  |
| quantity | Decimal | default 1, required |  |
| installedById | String | FK → User |  |
| installedAt | DateTime | default now, required |  |
| removedAt | DateTime |  | replaced during rework |
| removedReason | String |  |  |

## CheckpointResult

Table `checkpoint_results`. Result of one checkpoint on one operation, with value, limits and second-person verification.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| operationId | String | FK → PanelOperation, required |  |
| checkpointId | String | FK → CheckpointDefinition, required |  |
| result | CheckResult | default PENDING, required |  |
| valueNum | Float |  |  |
| valueText | String |  |  |
| lowerLimit | Float |  |  |
| upperLimit | Float |  |  |
| unit | String |  |  |
| toolId | String | FK → Tool |  |
| performedById | String | FK → User |  |
| verifiedById | String | FK → User |  |
| verifiedAt | DateTime |  |  |
| note | String |  |  |

## TorqueRecord

Table `torque_records`. Torque per joint or terminal with tool and calibration (FR-CP-08, BR-08).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| panelId | String | FK → PanelUnit, required |  |
| operationId | String | FK → PanelOperation |  |
| jointRef | String | required | e.g. -Q2 L3 or busbar joint J-17 |
| targetNm | Float | required |  |
| toleranceP | Float | default 10, required |  |
| actualNm | Float | required |  |
| result | CheckResult | required |  |
| attempt | Int | default 1, required |  |
| toolId | String | FK → Tool |  |
| performedById | String | FK → User |  |
| verifiedById | String | FK → User |  |
| source | String | default MANUAL, required | MANUAL or TOOL |
| manualApprovedById | String | FK → User | supervisor approval of a manual entry (PX-12) |
| checklistRef | String |  | torque checklist line |

## WiringCheckRecord

Table `wiring_check_records`. Point-to-point check of a wire against the wire list.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| panelId | String | FK → PanelUnit, required |  |
| wireListLineId | String | FK → WireListLine |  |
| wireNo | String | required |  |
| result | CheckResult | required |  |
| markerOk | Boolean | default true, required |  |
| checkedById | String | FK → User |  |
| note | String |  |  |
| circuitType | WiringCircuitType | default CONTROL, required |  |
| operationId | String | FK → PanelOperation |  |

## OperationToolUse

Table `operation_tool_use`. Tool or instrument used on an operation; calibration status captured at use.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| operationId | String | FK → PanelOperation, required |  |
| toolId | String | FK → Tool, required |  |
| calibrationStatus | CalibrationStatus | required |  |
| usedById | String | FK → User |  |

## GenealogyEdge

Table `genealogy_edges`. Materialised trace graph for sub-second backward and forward trace (NFR-04).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| parentType | GenealogyNodeType | required |  |
| parentId | String | required |  |
| childType | GenealogyNodeType | required |  |
| childId | String | required |  |
| relation | String | required | INSTALLED_IN, CUT_FROM, TESTED_BY, SHIPPED_IN |
| sourceRef | String |  |  |

## NameplateLine

Table `nameplate_lines`. Approved nameplate schedule line with installation and accuracy check (UC-041, DA-02, PX-21, PX-22).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| productionOrderId | String | FK → ProductionOrder |  |
| panelId | String | FK → PanelUnit |  |
| position | NameplatePosition | default PANEL, required |  |
| designation | String | required |  |
| textEn | String | required |  |
| textAr | String |  |  |
| quantity | Int | default 1, required |  |
| installedById | String | FK → User |  |
| installedAt | DateTime |  |  |
| verifiedById | String | FK → User |  |
| verifiedAt | DateTime |  |  |
| result | CheckResult | default PENDING, required |  |
| note | String |  |  |

## CtRecord

Table `ct_records`. Current transformer installed in a unit: tag, ratio, class, polarity, position and wiring verification (UC-039, PX-16..PX-19, Q12).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| panelId | String | FK → PanelUnit, required |  |
| inventoryUnitId | String | FK → InventoryUnit |  |
| position | String | required | e.g. Feeder L1 |
| ratio | String | required | e.g. 600/5 |
| accuracyClass | String |  |  |
| idLabel | String |  |  |
| polarityOk | Boolean |  |  |
| spacingOk | Boolean |  |  |
| wiredById | String | FK → User |  |
| wiredAt | DateTime |  |  |
| verifiedById | String | FK → User |  |
| verifiedAt | DateTime |  |  |
| result | CheckResult | default PENDING, required |  |
