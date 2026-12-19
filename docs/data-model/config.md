# 5. Manufacturing configuration

Product families, stages, routing templates, checkpoint definitions and matrix, ITPs, digital forms, reason and defect codes, tools and instruments with calibration.

```mermaid
erDiagram
    ProductFamily ||--o{ RoutingTemplate : "family"
    RoutingTemplate ||--o{ RoutingOperation : "routing"
    Stage ||--o{ RoutingOperation : "stage"
    Skill |o--o{ RoutingOperation : "skill"
    Document |o--o{ RoutingOperation : "instructionsDoc"
    RoutingOperation ||--o{ RoutingOpDependency : "operation"
    RoutingOperation ||--o{ RoutingOpDependency : "predecessor"
    RoutingOperation ||--o{ CheckpointMatrix : "routingOperation"
    CheckpointDefinition ||--o{ CheckpointMatrix : "checkpoint"
    ItemClass |o--o{ CheckpointMatrix : "itemClass"
    Customer |o--o{ CheckpointMatrix : "customer"
    RoutingOperation ||--o{ StepGuide : "routingOperation"
    StepGuide ||--o{ StepEvidenceRule : "guide"
    Attachment |o--o{ StepEvidenceRule : "reference"
    FormTemplate ||--o{ FormTemplateVersion : "form"
    ProductFamily |o--o{ Itp : "family"
    Project |o--o{ Itp : "project"
    Itp ||--o{ ItpLine : "itp"
    CheckpointDefinition |o--o{ ItpLine : "checkpoint"
    FormTemplate |o--o{ ItpLine : "form"
    Station |o--o{ Tool : "station"
    Tool ||--o{ CalibrationRecord : "tool"
    Attachment |o--o{ CalibrationRecord : "attachment"
    ProductFamily {
        String id PK
        String factoryId FK
        String code
        String name
        String nameAr
        String standard
        String defaultRoutingId
        String defaultTestPlanId
        Boolean isActive
        Boolean requiresCustomerTag
    }
    Stage {
        String id PK
        String factoryId FK
        String code
        String name
        String nameAr
        Int sortOrder
        String color
    }
    RoutingTemplate {
        String id PK
        String factoryId FK
        String familyId FK
        String code
        Int version
        RevisionStatus status
        String description
        String approvedById FK
        DateTime approvedAt
    }
    RoutingOperation {
        String id PK
        String routingId FK
        Int opNo
        String name
        String nameAr
        String stageId FK
        AreaType areaType
        StationType stationType
        String skillId FK
        Int minSkillLevel
        Float stdMinutes
        String stdDriver
        Boolean isHoldPoint
        PermitType requiresPermit
        String instructionsDocId FK
    }
    RoutingOpDependency {
        String id PK
        String operationId FK
        String predecessorId FK
        DependencyType type
    }
    CheckpointDefinition {
        String id PK
        String factoryId FK
        String code
        String name
        String nameAr
        CheckpointType type
        String unit
        Float lowerLimit
        Float upperLimit
        Float target
        Boolean requiresSecondPerson
        Boolean requiresPhoto
        Boolean isCtq
        String clause
        String instructions
    }
    CheckpointMatrix {
        String id PK
        String routingOperationId FK
        String checkpointId FK
        String itemClassId FK
        String customerId FK
        String sampling
        Boolean isMandatory
        Int sortOrder
    }
    StepGuide {
        String id PK
        String factoryId FK
        String routingOperationId FK
        String revision
        String summary
        String summaryAr
        Json instructions
        Json inputs
        Json outputs
        Json keyPoints
        Json docTypes
        String source
        String approvedById FK
        DateTime approvedAt
        String updatedById FK
    }
    StepEvidenceRule {
        String id PK
        String guideId FK
        String code
        String label
        String labelAr
        String hint
        String hintAr
        EvidenceKind kind
        Int minCount
        Boolean isMandatory
        String referenceId FK
        Int sortOrder
    }
    FormTemplate {
        String id PK
        String factoryId FK
        String code
        String name
        String nameAr
        String module
        Boolean isActive
    }
    FormTemplateVersion {
        String id PK
        String formId FK
        Int version
        Json schema
        RevisionStatus status
        String approvedById FK
        DateTime approvedAt
    }
    Itp {
        String id PK
        String factoryId FK
        String code
        Int version
        String title
        String familyId FK
        String projectId FK
        RevisionStatus status
        String approvedById FK
        DateTime approvedAt
    }
    ItpLine {
        String id PK
        String itpId FK
        Int seq
        String activity
        String activityAr
        ItpPointType pointType
        Int routingOpNo
        String checkpointId FK
        String reference
        String acceptance
        Boolean customerWitness
        String formId FK
    }
    ReasonCode {
        String id PK
        String factoryId FK
        ReasonKind kind
        String code
        String name
        String nameAr
        Boolean isActive
    }
    DefectCode {
        String id PK
        String factoryId FK
        String code
        String name
        String nameAr
        String category
        NcrSeverity severity
    }
    Tool {
        String id PK
        String factoryId FK
        String assetNo
        String name
        ToolType type
        String make
        String model
        String serialNo
        Float rangeMin
        Float rangeMax
        String unit
        String dataInterface
        Int calibrationIntervalDays
        DateTime calibrationDue
        CalibrationStatus calibrationStatus
    }
    CalibrationRecord {
        String id PK
        String toolId FK
        DateTime calibratedAt
        DateTime dueAt
        CheckResult result
        String lab
        String certificateNo
        String attachmentId FK
        String recordedById FK
    }
```

## ProductFamily

Table `product_families`. Panel family: LV MDB, SMDB, MCC, ATS, MV switchgear.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| name | String | required |  |
| nameAr | String |  |  |
| standard | String |  | IEC 61439-2 / IEC 62271-200 |
| defaultRoutingId | String |  |  |
| defaultTestPlanId | String |  |  |
| isActive | Boolean | default true, required |  |
| requiresCustomerTag | Boolean | default false, required | client rule: quality adds the customer tag before the unit starts |
| *unique* | | factoryId, code | |

## Stage

Table `stages`. Stage of build used for WIP views (KITTING, MECH, BUSBAR, DEVICE, WIRING, IPQC, FINAL, TEST, FAT, PACK).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| name | String | required |  |
| nameAr | String |  |  |
| sortOrder | Int | required |  |
| color | String |  |  |
| *unique* | | factoryId, code | |

## RoutingTemplate

Table `routing_templates`. Versioned routing of a family; instantiated per panel as the e-traveler.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| familyId | String | FK → ProductFamily, required |  |
| code | String | required |  |
| version | Int | default 1, required |  |
| status | RevisionStatus | default DRAFT, required |  |
| description | String |  |  |
| approvedById | String | FK → User |  |
| approvedAt | DateTime |  |  |
| *unique* | | factoryId, code, version | |

## RoutingOperation

Table `routing_operations`. Operation of a routing with its standard time driver, area, skill and checks.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| routingId | String | FK → RoutingTemplate, required |  |
| opNo | Int | required |  |
| name | String | required |  |
| nameAr | String |  |  |
| stageId | String | FK → Stage, required |  |
| areaType | AreaType | required |  |
| stationType | StationType |  |  |
| skillId | String | FK → Skill |  |
| minSkillLevel | Int | default 1, required |  |
| stdMinutes | Float |  | per driver unit |
| stdDriver | String |  | per section, per joint, per device, per wire |
| isHoldPoint | Boolean | default false, required |  |
| requiresPermit | PermitType |  |  |
| instructionsDocId | String | FK → Document |  |
| parallelGroup | String |  | ops in the same group may run in parallel |
| department | Department |  |  |
| clientStep | String |  | client task code, e.g. PCA-03 |
| requiresApproval | Boolean | default false, required | supervisor approval before release (UC-016) |
| isCritical | Boolean | default false, required | critical operation checklist (UC-013) |
| selfInspection | Boolean | default false, required | operator self-inspection (UC-064) |
| notifyOnComplete | String |  | role told when the stage is released, e.g. PRODUCTION_SUPERVISOR |
| *unique* | | routingId, opNo | |

## RoutingOpDependency

Table `routing_op_dependencies`. Precedence between routing operations (parallel mechanical and electrical streams).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| operationId | String | FK → RoutingOperation, required |  |
| predecessorId | String | FK → RoutingOperation, required |  |
| type | DependencyType | default FINISH_TO_START, required |  |
| *unique* | | operationId, predecessorId | |

## CheckpointDefinition

Table `checkpoint_definitions`. A reusable check: scan, torque, measurement, photo, visual, vision.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| name | String | required |  |
| nameAr | String |  |  |
| type | CheckpointType | required |  |
| unit | String |  |  |
| lowerLimit | Float |  |  |
| upperLimit | Float |  |  |
| target | Float |  |  |
| requiresSecondPerson | Boolean | default false, required |  |
| requiresPhoto | Boolean | default false, required |  |
| isCtq | Boolean | default false, required | critical-to-quality characteristic (UC-062) |
| clause | String |  | standard clause, e.g. IEC 61439-1 11.4 |
| instructions | String |  |  |
| *unique* | | factoryId, code | |

## CheckpointMatrix

Table `checkpoint_matrix`. Which checkpoints apply at which routing operation, for which item class or customer.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| routingOperationId | String | FK → RoutingOperation, required |  |
| checkpointId | String | FK → CheckpointDefinition, required |  |
| itemClassId | String | FK → ItemClass |  |
| customerId | String | FK → Customer |  |
| sampling | String |  | ALL, 1_IN_N, FIRST_ARTICLE |
| isMandatory | Boolean | default true, required |  |
| sortOrder | Int | default 0, required |  |

## StepGuide

Table `step_guides`. Work instruction of one routing step: purpose, numbered instructions, inputs and outputs, key points and the evidence the worker leaves (OP-02, PCA-02, ME-10, EL-14).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| routingOperationId | String | FK → RoutingOperation, unique, required |  |
| revision | String | default A, required |  |
| summary | String |  |  |
| summaryAr | String |  |  |
| instructions | Json | default [], required | [{ text, textAr, kind: DO|CHECK|CAUTION, mediaId? }] in order |
| inputs | Json | default [], required | [{ name, nameAr, from, fromAr, itemNo?, qty?, mediaId? }] |
| outputs | Json | default [], required | [{ name, nameAr, to, toAr, mediaId? }] |
| keyPoints | Json | default [], required | [{ kind: SAFETY|QUALITY|TIP, text, textAr }] |
| docTypes | Json | default [], required | the unit documents the step opens, by type (GA, SCHEMATIC, WIRE_LIST...): the AFC revision of the unit is shown (PP-02, ME-31) |
| source | String |  | where the content comes from, e.g. the client task list |
| approvedById | String | FK → User |  |
| approvedAt | DateTime |  |  |
| updatedById | String | FK → User |  |

## StepEvidenceRule

Table `step_evidence_rules`. Evidence the worker leaves on a step before it can be completed, such as a photo of the assembly as built (ME-16, EL-17, AS-17).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| guideId | String | FK → StepGuide, required |  |
| code | String | required |  |
| label | String | required |  |
| labelAr | String |  |  |
| hint | String |  |  |
| hintAr | String |  |  |
| kind | EvidenceKind | default PHOTO, required |  |
| minCount | Int | default 1, required |  |
| isMandatory | Boolean | default true, required |  |
| referenceId | String | FK → Attachment | the picture of how the work must look |
| sortOrder | Int | default 0, required |  |
| *unique* | | guideId, code | |

## FormTemplate

Table `form_templates`. Digital form (IPQC checklist, PPE check, toolbox talk).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| name | String | required |  |
| nameAr | String |  |  |
| module | String | required |  |
| isActive | Boolean | default true, required |  |
| *unique* | | factoryId, code | |

## FormTemplateVersion

Table `form_template_versions`. Version of a form with its JSON field schema.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| formId | String | FK → FormTemplate, required |  |
| version | Int | required |  |
| schema | Json | required |  |
| status | RevisionStatus | default DRAFT, required |  |
| approvedById | String | FK → User |  |
| approvedAt | DateTime |  |  |
| *unique* | | formId, version | |

## Itp

Table `itps`. Inspection and test plan per family or project.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| version | Int | default 1, required |  |
| title | String | required |  |
| familyId | String | FK → ProductFamily |  |
| projectId | String | FK → Project |  |
| status | RevisionStatus | default DRAFT, required |  |
| approvedById | String | FK → User |  |
| approvedAt | DateTime |  |  |
| *unique* | | factoryId, code, version | |

## ItpLine

Table `itp_lines`. ITP activity with H/W/R/P point, reference document and acceptance criteria.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| itpId | String | FK → Itp, required |  |
| seq | Int | required |  |
| activity | String | required |  |
| activityAr | String |  |  |
| pointType | ItpPointType | required |  |
| routingOpNo | Int |  |  |
| checkpointId | String | FK → CheckpointDefinition |  |
| reference | String |  |  |
| acceptance | String |  |  |
| customerWitness | Boolean | default false, required |  |
| formId | String | FK → FormTemplate |  |
| *unique* | | itpId, seq | |

## ReasonCode

Table `reason_codes`. Reason codes for waiting, pause, scrap, rework, andon, deviation, override.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| kind | ReasonKind | required |  |
| code | String | required |  |
| name | String | required |  |
| nameAr | String |  |  |
| isActive | Boolean | default true, required |  |
| *unique* | | factoryId, kind, code | |

## DefectCode

Table `defect_codes`. Defect catalogue for NCRs and Pareto.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| name | String | required |  |
| nameAr | String |  |  |
| category | String |  |  |
| severity | NcrSeverity | default MINOR, required |  |
| *unique* | | factoryId, code | |

## Tool

Table `tools`. Tool or measuring instrument with calibration status; out-of-cal tools are blocked (BR-08).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| assetNo | String | required |  |
| name | String | required |  |
| type | ToolType | required |  |
| make | String |  |  |
| model | String |  |  |
| serialNo | String |  |  |
| rangeMin | Float |  |  |
| rangeMax | Float |  |  |
| unit | String |  |  |
| dataInterface | String |  | USB, LAN, CSV, NONE |
| calibrationIntervalDays | Int | default 365, required |  |
| calibrationDue | DateTime |  |  |
| calibrationStatus | CalibrationStatus | default VALID, required |  |
| stationId | String | FK → Station |  |
| isActive | Boolean | default true, required |  |
| alertDaysBefore | Int | default 30, required | calibration expiry alert (Q7) |
| department | Department |  |  |
| location | String |  |  |
| *unique* | | factoryId, assetNo | |

## CalibrationRecord

Table `calibration_records`. Calibration event with certificate.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| toolId | String | FK → Tool, required |  |
| calibratedAt | DateTime | required |  |
| dueAt | DateTime | required |  |
| result | CheckResult | required |  |
| lab | String |  |  |
| certificateNo | String |  |  |
| attachmentId | String | FK → Attachment |  |
| recordedById | String | FK → User |  |
