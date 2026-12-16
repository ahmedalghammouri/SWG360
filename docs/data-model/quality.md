# 9. Quality

Inspections and results, NCRs with disposition, rework orders, deviations and concessions, CAPA and corrective actions.

```mermaid
erDiagram
    PanelUnit |o--o{ Inspection : "panel"
    PanelOperation |o--o{ Inspection : "operation"
    GoodsReceiptLine |o--o{ Inspection : "receiptLine"
    InventoryUnit |o--o{ Inspection : "inventoryUnit"
    ItpLine |o--o{ Inspection : "itpLine"
    FormTemplateVersion |o--o{ Inspection : "formVersion"
    CopperWorkOrder |o--o{ Inspection : "copperWorkOrder"
    Ncr |o--o{ Inspection : "ncr"
    Inspection ||--o{ InspectionResult : "inspection"
    DefectCode |o--o{ InspectionResult : "defectCode"
    PanelUnit |o--o{ Ncr : "panel"
    PanelOperation |o--o{ Ncr : "operation"
    InventoryUnit |o--o{ Ncr : "inventoryUnit"
    Item |o--o{ Ncr : "item"
    Supplier |o--o{ Ncr : "supplier"
    TestResult |o--o{ Ncr : "testResult"
    DefectCode |o--o{ Ncr : "defectCode"
    Capa |o--o{ Ncr : "capa"
    PanelUnit ||--o{ ReworkOrder : "panel"
    Ncr |o--o{ ReworkOrder : "ncr"
    Employee |o--o{ ReworkOrder : "assignedTo"
    ProductionOrder |o--o{ ReworkOrder : "productionOrder"
    PanelUnit |o--o{ Deviation : "panel"
    ProductionOrder |o--o{ Deviation : "productionOrder"
    Item |o--o{ Deviation : "item"
    Item |o--o{ Deviation : "alternateItem"
    ReasonCode |o--o{ Deviation : "reasonCode"
    Capa |o--o{ CorrectiveAction : "capa"
    Ncr |o--o{ CorrectiveAction : "ncr"
    Incident |o--o{ CorrectiveAction : "incident"
    PanelUnit ||--o{ SnagItem : "panel"
    PanelOperation |o--o{ SnagItem : "operation"
    Inspection {
        String id PK
        String factoryId FK
        String inspectionNo
        InspectionType type
        String panelId FK
        String operationId FK
        String receiptLineId FK
        String inventoryUnitId FK
        String itpLineId FK
        String formVersionId FK
        CheckResult result
        String inspectorId FK
        DateTime startedAt
        DateTime completedAt
        Int sampleSize
    }
    InspectionResult {
        String id PK
        String inspectionId FK
        String fieldKey
        String label
        Float valueNum
        String valueText
        CheckResult result
        String defectCodeId FK
    }
    Ncr {
        String id PK
        String factoryId FK
        String ncrNo
        NcrSource source
        NcrSeverity severity
        NcrStatus status
        String title
        String description
        String panelId FK
        String operationId FK
        String inventoryUnitId FK
        String itemId FK
        String supplierId FK
        String testResultId FK
        String defectCodeId FK
    }
    ReworkOrder {
        String id PK
        String factoryId FK
        String reworkNo
        String panelId FK
        String ncrId FK
        String instruction
        ActionStatus status
        String assignedToId FK
        DateTime completedAt
        String verifiedById FK
        String productionOrderId FK
        Float labourMinutes
        Decimal materialCostSar
    }
    Deviation {
        String id PK
        String factoryId FK
        String deviationNo
        String title
        String description
        String panelId FK
        String productionOrderId FK
        String itemId FK
        String alternateItemId FK
        String reasonCodeId FK
        DeviationStatus status
        String requestedById FK
        String approvedById FK
        DateTime approvedAt
        DateTime validUntil
    }
    Capa {
        String id PK
        String factoryId FK
        String capaNo
        String title
        String problem
        String rootCause
        CapaStatus status
        String ownerId FK
        DateTime dueDate
        DateTime closedAt
        String effectivenessCheck
    }
    CorrectiveAction {
        String id PK
        String factoryId FK
        String capaId FK
        String ncrId FK
        String incidentId FK
        String title
        String ownerId FK
        DateTime dueDate
        ActionStatus status
        DateTime completedAt
        String verifiedById FK
    }
    SnagItem {
        String id PK
        String factoryId FK
        String snagNo
        String panelId FK
        String operationId FK
        Department department
        String description
        String category
        ActionStatus status
        String raisedById FK
        String ownerId FK
        String closedById FK
        DateTime closedAt
    }
```

## Inspection

Table `inspections`. Inspection event (IQC, IPQC hold point, final, pre-FAT, audit) on a panel, receipt or lot.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| inspectionNo | String | required |  |
| type | InspectionType | required |  |
| panelId | String | FK → PanelUnit |  |
| operationId | String | FK → PanelOperation |  |
| receiptLineId | String | FK → GoodsReceiptLine |  |
| inventoryUnitId | String | FK → InventoryUnit |  |
| itpLineId | String | FK → ItpLine |  |
| formVersionId | String | FK → FormTemplateVersion |  |
| result | CheckResult | default PENDING, required |  |
| inspectorId | String | FK → User |  |
| startedAt | DateTime |  |  |
| completedAt | DateTime |  |  |
| sampleSize | Int |  |  |
| note | String |  |  |
| copperWorkOrderId | String | FK → CopperWorkOrder |  |
| approvalStatus | ApprovalStatus | default NOT_REQUIRED, required |  |
| approvedById | String | FK → User | Quality Supervisor (IQI-09) |
| approvedAt | DateTime |  |  |
| ncrId | String | FK → Ncr | NCR issued from this inspection |
| *unique* | | factoryId, inspectionNo | |

## InspectionResult

Table `inspection_results`. One answered field of an inspection form.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| inspectionId | String | FK → Inspection, required |  |
| fieldKey | String | required |  |
| label | String |  |  |
| valueNum | Float |  |  |
| valueText | String |  |  |
| result | CheckResult | default PENDING, required |  |
| defectCodeId | String | FK → DefectCode |  |

## Ncr

Table `ncrs`. Non-conformance report; opening one puts the panel or lot on hold (BR-12).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| ncrNo | String | required |  |
| source | NcrSource | required |  |
| severity | NcrSeverity | default MINOR, required |  |
| status | NcrStatus | default OPEN, required |  |
| title | String | required |  |
| description | String |  |  |
| panelId | String | FK → PanelUnit |  |
| operationId | String | FK → PanelOperation |  |
| inventoryUnitId | String | FK → InventoryUnit |  |
| itemId | String | FK → Item |  |
| supplierId | String | FK → Supplier |  |
| testResultId | String | FK → TestResult |  |
| defectCodeId | String | FK → DefectCode |  |
| disposition | NcrDisposition |  |  |
| dispositionNote | String |  |  |
| dispositionById | String | FK → User |  |
| dispositionAt | DateTime |  |  |
| raisedById | String | FK → User |  |
| closedById | String | FK → User |  |
| closedAt | DateTime |  |  |
| costSar | Decimal |  |  |
| capaId | String | FK → Capa |  |
| *unique* | | factoryId, ncrNo | |

## ReworkOrder

Table `rework_orders`. Rework instruction raised by an NCR or ECN; adds operations to the traveler.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| reworkNo | String | required |  |
| panelId | String | FK → PanelUnit, required |  |
| ncrId | String | FK → Ncr |  |
| instruction | String | required |  |
| status | ActionStatus | default OPEN, required |  |
| assignedToId | String | FK → Employee |  |
| completedAt | DateTime |  |  |
| verifiedById | String | FK → User |  |
| productionOrderId | String | FK → ProductionOrder | the separate rework work order (Q8) |
| labourMinutes | Float |  |  |
| materialCostSar | Decimal |  |  |
| *unique* | | factoryId, reworkNo | |

## Deviation

Table `deviations`. Concession or override approved by QM, time and scope limited.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| deviationNo | String | required |  |
| title | String | required |  |
| description | String |  |  |
| panelId | String | FK → PanelUnit |  |
| productionOrderId | String | FK → ProductionOrder |  |
| itemId | String | FK → Item |  |
| alternateItemId | String | FK → Item |  |
| reasonCodeId | String | FK → ReasonCode |  |
| status | DeviationStatus | default REQUESTED, required |  |
| requestedById | String | FK → User |  |
| approvedById | String | FK → User |  |
| approvedAt | DateTime |  |  |
| validUntil | DateTime |  |  |
| customerApproved | Boolean | default false, required |  |
| *unique* | | factoryId, deviationNo | |

## Capa

Table `capas`. Corrective and preventive action (8D).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| capaNo | String | required |  |
| title | String | required |  |
| problem | String |  |  |
| rootCause | String |  |  |
| status | CapaStatus | default OPEN, required |  |
| ownerId | String | FK → User |  |
| dueDate | DateTime |  |  |
| closedAt | DateTime |  |  |
| effectivenessCheck | String |  |  |
| *unique* | | factoryId, capaNo | |

## CorrectiveAction

Table `corrective_actions`. Action item shared by CAPA, NCR, incident and audit findings.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| capaId | String | FK → Capa |  |
| ncrId | String | FK → Ncr |  |
| incidentId | String | FK → Incident |  |
| title | String | required |  |
| ownerId | String | FK → User |  |
| dueDate | DateTime |  |  |
| status | ActionStatus | default OPEN, required |  |
| completedAt | DateTime |  |  |
| verifiedById | String | FK → User |  |

## SnagItem

Table `snag_items`. Mechanical or electrical punch/snag item tracked until closed (UC-030).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| snagNo | String | required |  |
| panelId | String | FK → PanelUnit, required |  |
| operationId | String | FK → PanelOperation |  |
| department | Department | required |  |
| description | String | required |  |
| category | String |  | A before inspection, B before shipping |
| status | ActionStatus | default OPEN, required |  |
| raisedById | String | FK → User |  |
| ownerId | String | FK → User |  |
| closedById | String | FK → User |  |
| closedAt | DateTime |  |  |
| *unique* | | factoryId, snagNo | |
