# 10. Test, FAT, data book and dispatch

IEC 61439 / 62271 test plans, runs and results, certificates, FAT and punch lists, the manufacturing data book, digital passport, shipments and dispatch scans.

```mermaid
erDiagram
    ProductFamily |o--o{ TestPlan : "family"
    TestPlan ||--o{ TestPlanItem : "testPlan"
    PanelUnit ||--o{ TestRun : "panel"
    TestPlan ||--o{ TestRun : "testPlan"
    PanelOperation |o--o{ TestRun : "operation"
    Permit |o--o{ TestRun : "permit"
    Attachment |o--o{ TestRun : "certificateAttachment"
    TestRun ||--o{ TestResult : "testRun"
    TestPlanItem ||--o{ TestResult : "testPlanItem"
    Tool |o--o{ TestResult : "tool"
    TestResult |o--o{ TestResult : "retestOf"
    Project ||--o{ FatEvent : "project"
    ProductionOrder |o--o{ FatEvent : "productionOrder"
    FatEvent |o--o{ FatEvent : "previousFat"
    FatEvent ||--o{ FatPanel : "fat"
    PanelUnit ||--o{ FatPanel : "panel"
    FatEvent ||--o{ PunchItem : "fat"
    PanelUnit |o--o{ PunchItem : "panel"
    Ncr |o--o{ PunchItem : "ncr"
    PanelUnit ||--o{ Dossier : "panel"
    Attachment |o--o{ Dossier : "attachment"
    Dossier ||--o{ DossierSection : "dossier"
    Attachment |o--o{ DossierSection : "attachment"
    PanelUnit ||--o{ Passport : "panel"
    Project ||--o{ Shipment : "project"
    Shipment ||--o{ ShippingUnit : "shipment"
    ShippingUnit ||--o{ ShippingUnitContent : "shippingUnit"
    PanelUnit |o--o{ ShippingUnitContent : "panel"
    Item |o--o{ ShippingUnitContent : "item"
    Shipment ||--o{ DispatchScan : "shipment"
    ShippingUnit |o--o{ DispatchScan : "shippingUnit"
    PanelUnit ||--o{ ShippingPrep : "panel"
    ShippingPrep ||--o{ ShippingKitItem : "prep"
    ShippingPrep ||--o{ SplitShipmentTag : "prep"
    ShippingUnit |o--o{ SplitShipmentTag : "shippingUnit"
    TestPlan {
        String id PK
        String factoryId FK
        String code
        Int version
        String title
        TestType type
        String familyId FK
        String standard
        RevisionStatus status
        String approvedById FK
        DateTime approvedAt
    }
    TestPlanItem {
        String id PK
        String testPlanId FK
        Int seq
        String clause
        String name
        String nameAr
        String method
        String unit
        Float lowerLimit
        Float upperLimit
        String expectedText
        ToolType instrumentType
        Boolean isMandatory
    }
    TestRun {
        String id PK
        String factoryId FK
        String runNo
        String panelId FK
        String testPlanId FK
        String operationId FK
        String permitId FK
        TestRunStatus status
        Int attempt
        DateTime startedAt
        DateTime completedAt
        String testerId FK
        String qcId FK
        Float ambientC
        Float humidityPct
    }
    TestResult {
        String id PK
        String testRunId FK
        String testPlanItemId FK
        Float valueNum
        String valueText
        CheckResult result
        String toolId FK
        String source
        Json rawData
        String recordedById FK
        String retestOfId FK
    }
    FatEvent {
        String id PK
        String factoryId FK
        String fatNo
        String projectId FK
        String productionOrderId FK
        DateTime scheduledAt
        FatStatus status
        String customerWitness
        DateTime witnessSignedAt
        String leadId FK
        String minutes
        Int round
        String previousFatId FK
        DateTime startedAt
        DateTime completedAt
    }
    FatPanel {
        String id PK
        String fatId FK
        String panelId FK
        CheckResult result
    }
    PunchItem {
        String id PK
        String fatId FK
        String panelId FK
        Int itemNo
        String description
        String category
        PunchStatus status
        String ownerId FK
        DateTime closedAt
        String closedById FK
        String ncrId FK
        Department department
        String correctiveAction
        String actionById FK
        DateTime actionAt
    }
    Dossier {
        String id PK
        String factoryId FK
        String panelId FK
        String templateCode
        DossierStatus status
        Float completeness
        DateTime compiledAt
        String releasedById FK
        DateTime releasedAt
        String attachmentId FK
        String language
        String archivedById FK
        DateTime archivedAt
        String recordHash
    }
    DossierSection {
        String id PK
        String dossierId FK
        Int seq
        String code
        String title
        String titleAr
        SectionStatus status
        String sourceQuery
        Int itemCount
        String attachmentId FK
    }
    Passport {
        String id PK
        String factoryId FK
        String panelId FK
        String publicToken UK
        Boolean isPublic
        Json data
        DateTime publishedAt
        DateTime revokedAt
    }
    Shipment {
        String id PK
        String factoryId FK
        String shipmentNo
        String projectId FK
        String destination
        String carrier
        String vehicleNo
        ShipmentStatus status
        DateTime plannedAt
        DateTime dispatchedAt
        String dispatchedById FK
        String oracleDeliveryId
    }
    ShippingUnit {
        String id PK
        String shipmentId FK
        String unitNo
        String description
        Float weightKg
        String dimensions
        DateTime scannedAt
    }
    ShippingUnitContent {
        String id PK
        String shippingUnitId FK
        String panelId FK
        String itemId FK
        Decimal quantity
    }
    DispatchScan {
        String id PK
        String shipmentId FK
        String shippingUnitId FK
        String code
        ScanResult result
        String message
        String userId FK
    }
    ShippingPrep {
        String id PK
        String factoryId FK
        String panelId FK
        ShipPrepStatus status
        Boolean tempRemoved
        String tempRemovedById FK
        DateTime tempRemovedAt
        Boolean splitShipment
        DateTime packingStartedAt
        DateTime packingCompletedAt
        Boolean packedCorrectly
        Boolean damageFound
        String damageNote
        String damageVerifiedById FK
        String coordinatorId FK
    }
    ShippingKitItem {
        String id PK
        String prepId FK
        ShippingKitItemType type
        String description
        Boolean isRequired
        Boolean isPresent
        String verifiedById FK
        DateTime verifiedAt
    }
    SplitShipmentTag {
        String id PK
        String prepId FK
        String tagNo
        String component
        String shippingUnitId FK
        String taggedById FK
        DateTime taggedAt
    }
```

## TestPlan

Table `test_plans`. Test plan per family: IEC 61439-1 cl. 11 routine verifications, IEC 62271-200 routine tests, functional checks.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| version | Int | default 1, required |  |
| title | String | required |  |
| type | TestType | required |  |
| familyId | String | FK → ProductFamily |  |
| standard | String |  |  |
| status | RevisionStatus | default DRAFT, required |  |
| approvedById | String | FK → User |  |
| approvedAt | DateTime |  |  |
| *unique* | | factoryId, code, version | |

## TestPlanItem

Table `test_plan_items`. One verification with clause, method, unit and limits (e.g. 11.4 protective circuit continuity <= 0.1 ohm).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| testPlanId | String | FK → TestPlan, required |  |
| seq | Int | required |  |
| clause | String | required |  |
| name | String | required |  |
| nameAr | String |  |  |
| method | String |  |  |
| unit | String |  |  |
| lowerLimit | Float |  |  |
| upperLimit | Float |  |  |
| expectedText | String |  | for pass/fail items |
| instrumentType | ToolType |  |  |
| isMandatory | Boolean | default true, required |  |
| *unique* | | testPlanId, seq | |

## TestRun

Table `test_runs`. Execution of a test plan on a panel; requires an active permit for HV tests (BR-19).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| runNo | String | required |  |
| panelId | String | FK → PanelUnit, required |  |
| testPlanId | String | FK → TestPlan, required |  |
| operationId | String | FK → PanelOperation |  |
| permitId | String | FK → Permit |  |
| status | TestRunStatus | default PLANNED, required |  |
| attempt | Int | default 1, required |  |
| startedAt | DateTime |  |  |
| completedAt | DateTime |  |  |
| testerId | String | FK → User |  |
| qcId | String | FK → User |  |
| ambientC | Float |  |  |
| humidityPct | Float |  |  |
| certificateNo | String |  |  |
| certificateAttachmentId | String | FK → Attachment |  |
| *unique* | | factoryId, runNo | |

## TestResult

Table `test_results`. Measured value for one test item; an out-of-limit result opens an NCR automatically.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| testRunId | String | FK → TestRun, required |  |
| testPlanItemId | String | FK → TestPlanItem, required |  |
| valueNum | Float |  |  |
| valueText | String |  |  |
| result | CheckResult | default PENDING, required |  |
| toolId | String | FK → Tool |  |
| source | String | default MANUAL, required | MANUAL or INSTRUMENT |
| rawData | Json |  |  |
| recordedById | String | FK → User |  |
| retestOfId | String | FK → TestResult |  |

## FatEvent

Table `fat_events`. Factory acceptance test with the customer witness.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| fatNo | String | required |  |
| projectId | String | FK → Project, required |  |
| productionOrderId | String | FK → ProductionOrder |  |
| scheduledAt | DateTime | required |  |
| status | FatStatus | default SCHEDULED, required |  |
| customerWitness | String |  |  |
| witnessSignedAt | DateTime |  |  |
| leadId | String | FK → User |  |
| minutes | String |  |  |
| round | Int | default 1, required | 1 = FAT-1, 2 = FAT-2 |
| previousFatId | String | FK → FatEvent | FAT-2 follows its FAT-1 |
| startedAt | DateTime |  |  |
| completedAt | DateTime |  |  |
| customerAccepted | Boolean |  | customer acceptance KPI |
| *unique* | | factoryId, fatNo | |

## FatPanel

Table `fat_panels`. Panel presented at a FAT and its result.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| fatId | String | FK → FatEvent, required |  |
| panelId | String | FK → PanelUnit, required |  |
| result | CheckResult | default PENDING, required |  |
| *unique* | | fatId, panelId | |

## PunchItem

Table `punch_items`. Punch-list item from FAT; must be closed before release.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| fatId | String | FK → FatEvent, required |  |
| panelId | String | FK → PanelUnit |  |
| itemNo | Int | required |  |
| description | String | required |  |
| category | String |  | A must fix before ship, B on site |
| status | PunchStatus | default OPEN, required |  |
| ownerId | String | FK → User |  |
| closedAt | DateTime |  |  |
| closedById | String | FK → User |  |
| ncrId | String | FK → Ncr |  |
| department | Department |  |  |
| correctiveAction | String |  |  |
| actionById | String | FK → User |  |
| actionAt | DateTime |  |  |
| verifiedById | String | FK → User |  |
| verifiedAt | DateTime |  |  |
| *unique* | | fatId, itemNo | |

## Dossier

Table `dossiers`. Manufacturing data book of a panel, compiled from records; released by QM (BR-14).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| panelId | String | FK → PanelUnit, unique, required |  |
| templateCode | String | required |  |
| status | DossierStatus | default OPEN, required |  |
| completeness | Float | default 0, required |  |
| compiledAt | DateTime |  |  |
| releasedById | String | FK → User |  |
| releasedAt | DateTime |  |  |
| attachmentId | String | FK → Attachment | compiled PDF |
| language | String | default "en+ar", required |  |
| archivedById | String | FK → User |  |
| archivedAt | DateTime |  |  |
| recordHash | String |  | hash of the archived Manufacturing Record |

## DossierSection

Table `dossier_sections`. Section of the data book with its source and status.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| dossierId | String | FK → Dossier, required |  |
| seq | Int | required |  |
| code | String | required |  |
| title | String | required |  |
| titleAr | String |  |  |
| status | SectionStatus | default MISSING, required |  |
| sourceQuery | String |  | which records feed it |
| itemCount | Int | default 0, required |  |
| attachmentId | String | FK → Attachment |  |
| *unique* | | dossierId, seq | |

## Passport

Table `passports`. Digital product passport behind the nameplate QR.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| panelId | String | FK → PanelUnit, unique, required |  |
| publicToken | String | unique, required |  |
| isPublic | Boolean | default false, required |  |
| data | Json | required |  |
| publishedAt | DateTime |  |  |
| revokedAt | DateTime |  |  |

## Shipment

Table `shipments`. Dispatch to site; only quality-released panels can be loaded (BR-15).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| shipmentNo | String | required |  |
| projectId | String | FK → Project, required |  |
| destination | String |  |  |
| carrier | String |  |  |
| vehicleNo | String |  |  |
| status | ShipmentStatus | default PLANNED, required |  |
| plannedAt | DateTime |  |  |
| dispatchedAt | DateTime |  |  |
| dispatchedById | String | FK → User |  |
| oracleDeliveryId | String |  |  |
| *unique* | | factoryId, shipmentNo | |

## ShippingUnit

Table `shipping_units`. Crate or transport section.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| shipmentId | String | FK → Shipment, required |  |
| unitNo | String | required |  |
| description | String |  |  |
| weightKg | Float |  |  |
| dimensions | String |  |  |
| scannedAt | DateTime |  |  |
| *unique* | | shipmentId, unitNo | |

## ShippingUnitContent

Table `shipping_unit_contents`. What is inside a crate: panels or loose items.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| shippingUnitId | String | FK → ShippingUnit, required |  |
| panelId | String | FK → PanelUnit |  |
| itemId | String | FK → Item |  |
| quantity | Decimal | default 1, required |  |

## DispatchScan

Table `dispatch_scans`. Scan of a crate or panel at loading, accepted or rejected.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| shipmentId | String | FK → Shipment, required |  |
| shippingUnitId | String | FK → ShippingUnit |  |
| code | String | required |  |
| result | ScanResult | required |  |
| message | String |  |  |
| userId | String | FK → User |  |

## ShippingPrep

Table `shipping_preps`. Final disassembly and shipping preparation of a unit (SH-01..SH-04, Packing KPIs).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| panelId | String | FK → PanelUnit, unique, required |  |
| status | ShipPrepStatus | default IN_PROGRESS, required |  |
| tempRemoved | Boolean | default false, required |  |
| tempRemovedById | String | FK → User |  |
| tempRemovedAt | DateTime |  |  |
| splitShipment | Boolean | default false, required |  |
| packingStartedAt | DateTime |  |  |
| packingCompletedAt | DateTime |  |  |
| packedCorrectly | Boolean |  |  |
| damageFound | Boolean | default false, required |  |
| damageNote | String |  |  |
| damageVerifiedById | String | FK → User |  |
| coordinatorId | String | FK → User |  |
| readyAt | DateTime |  |  |
| releasedAt | DateTime |  |  |

## ShippingKitItem

Table `shipping_kit_items`. Item of the shipping kit and its verification.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| prepId | String | FK → ShippingPrep, required |  |
| type | ShippingKitItemType | required |  |
| description | String | required |  |
| isRequired | Boolean | default true, required |  |
| isPresent | Boolean | default false, required |  |
| verifiedById | String | FK → User |  |
| verifiedAt | DateTime |  |  |

## SplitShipmentTag

Table `split_shipment_tags`. Component tagged for a split shipment (SH-02).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| prepId | String | FK → ShippingPrep, required |  |
| tagNo | String | required |  |
| component | String | required |  |
| shippingUnitId | String | FK → ShippingUnit |  |
| taggedById | String | FK → User |  |
| taggedAt | DateTime | default now, required |  |
