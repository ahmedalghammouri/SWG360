# 4. Engineering, documents and change

Controlled documents and revisions, customer approval codes, CAD imports, design BOM and wire lists, ECNs with effectivity, technical queries and transmittals.

```mermaid
erDiagram
    Project |o--o{ Document : "project"
    SalesOrderLine |o--o{ Document : "salesOrderLine"
    ProductFamily |o--o{ Document : "family"
    Document ||--o{ DocumentRevision : "document"
    Attachment |o--o{ DocumentRevision : "attachment"
    Ecn |o--o{ DocumentRevision : "ecn"
    DocumentRevision ||--o{ DocumentApproval : "revision"
    Project ||--o{ DocumentTransmittal : "project"
    DocumentTransmittal ||--o{ TransmittalItem : "transmittal"
    DocumentRevision ||--o{ TransmittalItem : "revision"
    SalesOrderLine ||--o{ CadImport : "salesOrderLine"
    Attachment |o--o{ CadImport : "attachment"
    SalesOrderLine ||--o{ DesignBom : "salesOrderLine"
    CadImport |o--o{ DesignBom : "cadImport"
    DesignBom ||--o{ DesignBomLine : "designBom"
    Item ||--o{ DesignBomLine : "item"
    DesignBom ||--o{ WireListLine : "designBom"
    Project |o--o{ Ecn : "project"
    SalesOrderLine |o--o{ Ecn : "salesOrderLine"
    Ecn ||--o{ EcnImpact : "ecn"
    PanelUnit ||--o{ EcnImpact : "panel"
    ReworkOrder |o--o{ EcnImpact : "reworkOrder"
    Project |o--o{ TechnicalQuery : "project"
    PanelUnit |o--o{ TechnicalQuery : "panel"
    PanelOperation |o--o{ TechnicalQuery : "operation"
    Ecn |o--o{ TechnicalQuery : "resultingEcn"
    Document {
        String id PK
        String factoryId FK
        String docNo
        String title
        String titleAr
        DocType type
        String projectId FK
        String salesOrderLineId FK
        String familyId FK
        String ownerId FK
        Boolean isControlled
    }
    DocumentRevision {
        String id PK
        String documentId FK
        String revision
        RevisionStatus status
        CustomerCode customerCode
        String attachmentId FK
        String changeSummary
        String ecnId FK
        DateTime issuedAt
        DateTime afcAt
        DateTime supersededAt
        CadTool sourceTool
        String checksum
    }
    DocumentApproval {
        String id PK
        String revisionId FK
        Int step
        String approverId FK
        String approverName
        Boolean isCustomer
        ApprovalDecision decision
        String comment
        DateTime decidedAt
    }
    DocumentTransmittal {
        String id PK
        String factoryId FK
        String projectId FK
        String transmittalNo
        TransmittalDirection direction
        String counterparty
        DateTime sentAt
        DateTime receivedAt
        String purpose
        String createdById FK
    }
    TransmittalItem {
        String id PK
        String transmittalId FK
        String revisionId FK
        CustomerCode returnedCode
        String remarks
    }
    CadImport {
        String id PK
        String factoryId FK
        String salesOrderLineId FK
        CadTool tool
        String profile
        ImportStatus status
        String attachmentId FK
        Int lineCount
        Int errorCount
        Json warnings
        String importedById FK
        DateTime appliedAt
    }
    DesignBom {
        String id PK
        String factoryId FK
        String salesOrderLineId FK
        String revision
        RevisionStatus status
        String cadImportId FK
        Int lineCount
        DateTime releasedAt
        String releasedById FK
    }
    DesignBomLine {
        String id PK
        String designBomId FK
        Int lineNo
        String position
        String location
        String itemId FK
        Decimal quantity
        String section
        Int operationCode
        Boolean mustScan
        Float torqueNm
        String notes
    }
    WireListLine {
        String id PK
        String designBomId FK
        String wireNo
        String fromTerminal
        String toTerminal
        Float crossSectionMm2
        String color
        String markerText
        String ferrule
        Int lengthMm
    }
    Ecn {
        String id PK
        String factoryId FK
        String ecnNo
        String title
        String reason
        String projectId FK
        String salesOrderLineId FK
        EcnStatus status
        String requestedById FK
        String approvedById FK
        DateTime approvedAt
        DateTime effectiveFrom
        String instruction
        String sourceType
        String sourceId
    }
    EcnImpact {
        String id PK
        String ecnId FK
        String panelId FK
        EcnDisposition disposition
        String reworkOrderId FK
        String note
    }
    TechnicalQuery {
        String id PK
        String factoryId FK
        String tqNo
        String projectId FK
        String panelId FK
        String operationId FK
        String question
        String answer
        TqStatus status
        String raisedById FK
        String answeredById FK
        DateTime answeredAt
        Boolean blocksWork
        String resultingEcnId FK
    }
```

## Document

Table `documents`. A controlled document (drawing, wire list, ITP, instruction) for a project, order line or family.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| docNo | String | required |  |
| title | String | required |  |
| titleAr | String |  |  |
| type | DocType | required |  |
| projectId | String | FK → Project |  |
| salesOrderLineId | String | FK → SalesOrderLine |  |
| familyId | String | FK → ProductFamily |  |
| ownerId | String | FK → User |  |
| isControlled | Boolean | default true, required |  |
| *unique* | | factoryId, docNo | |

## DocumentRevision

Table `document_revisions`. A revision of a document; only AFC revisions reach stations (BR-10).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| documentId | String | FK → Document, required |  |
| revision | String | required | A, B, C ... |
| status | RevisionStatus | default DRAFT, required |  |
| customerCode | CustomerCode |  |  |
| attachmentId | String | FK → Attachment |  |
| changeSummary | String |  |  |
| ecnId | String | FK → Ecn |  |
| issuedAt | DateTime |  |  |
| afcAt | DateTime |  |  |
| supersededAt | DateTime |  |  |
| sourceTool | CadTool |  |  |
| checksum | String |  |  |
| *unique* | | documentId, revision | |

## DocumentApproval

Table `document_approvals`. Internal or customer approval step on a revision.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| revisionId | String | FK → DocumentRevision, required |  |
| step | Int | required |  |
| approverId | String | FK → User |  |
| approverName | String |  | external approver |
| isCustomer | Boolean | default false, required |  |
| decision | ApprovalDecision | default PENDING, required |  |
| comment | String |  |  |
| decidedAt | DateTime |  |  |
| *unique* | | revisionId, step | |

## DocumentTransmittal

Table `document_transmittals`. Formal transmittal of documents to or from the customer or a supplier (FR-WF-20).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| projectId | String | FK → Project, required |  |
| transmittalNo | String | required |  |
| direction | TransmittalDirection | required |  |
| counterparty | String | required |  |
| sentAt | DateTime |  |  |
| receivedAt | DateTime |  |  |
| purpose | String |  |  |
| createdById | String | FK → User |  |
| *unique* | | factoryId, transmittalNo | |

## TransmittalItem

Table `transmittal_items`. Revision listed on a transmittal and the code returned.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| transmittalId | String | FK → DocumentTransmittal, required |  |
| revisionId | String | FK → DocumentRevision, required |  |
| returnedCode | CustomerCode |  |  |
| remarks | String |  |  |
| *unique* | | transmittalId, revisionId | |

## CadImport

Table `cad_imports`. One import of CAD exports (parts list, terminal and wire reports) with its validation result.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| salesOrderLineId | String | FK → SalesOrderLine, required |  |
| tool | CadTool | required |  |
| profile | String | required | adapter profile name |
| status | ImportStatus | default UPLOADED, required |  |
| attachmentId | String | FK → Attachment |  |
| lineCount | Int | default 0, required |  |
| errorCount | Int | default 0, required |  |
| warnings | Json |  |  |
| importedById | String | FK → User |  |
| appliedAt | DateTime |  |  |

## DesignBom

Table `design_boms`. Design BOM of a panel type at a revision, imported from CAD.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| salesOrderLineId | String | FK → SalesOrderLine, required |  |
| revision | String | required |  |
| status | RevisionStatus | default DRAFT, required |  |
| cadImportId | String | FK → CadImport |  |
| lineCount | Int | default 0, required |  |
| releasedAt | DateTime |  |  |
| releasedById | String | FK → User |  |
| *unique* | | salesOrderLineId, revision | |

## DesignBomLine

Table `design_bom_lines`. BOM line with its position designation (-Q1, -T1, -X1) and verification rule.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| designBomId | String | FK → DesignBom, required |  |
| lineNo | Int | required |  |
| position | String |  | device tag, e.g. -Q2 |
| location | String |  | rail or compartment, e.g. R3 |
| itemId | String | FK → Item, required |  |
| quantity | Decimal | required |  |
| section | String |  | shipping section / cubicle |
| operationCode | Int |  | routing op that installs it |
| mustScan | Boolean | default false, required |  |
| torqueNm | Float |  | terminal torque |
| notes | String |  |  |
| *unique* | | designBomId, lineNo | |

## WireListLine

Table `wire_list_lines`. Point-to-point wire from the CAD wire list.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| designBomId | String | FK → DesignBom, required |  |
| wireNo | String | required |  |
| fromTerminal | String | required |  |
| toTerminal | String | required |  |
| crossSectionMm2 | Float |  |  |
| color | String |  |  |
| markerText | String |  |  |
| ferrule | String |  |  |
| lengthMm | Int |  |  |

## Ecn

Table `ecns`. Engineering change notice with effectivity on panels.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| ecnNo | String | required |  |
| title | String | required |  |
| reason | String |  |  |
| projectId | String | FK → Project |  |
| salesOrderLineId | String | FK → SalesOrderLine |  |
| status | EcnStatus | default DRAFT, required |  |
| requestedById | String | FK → User |  |
| approvedById | String | FK → User |  |
| approvedAt | DateTime |  |  |
| effectiveFrom | DateTime |  |  |
| instruction | String |  | what to change on units already built (rework instruction) |
| sourceType | String |  | ORDER, UNIT or DOCUMENT it was raised from |
| sourceId | String |  |  |
| implementedById | String | FK → User |  |
| implementedAt | DateTime |  |  |
| cancelledReason | String |  |  |
| *unique* | | factoryId, ecnNo | |

## EcnImpact

Table `ecn_impacts`. What an ECN does to one panel: disposition and the rework it triggers.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| ecnId | String | FK → Ecn, required |  |
| panelId | String | FK → PanelUnit, required |  |
| disposition | EcnDisposition | required |  |
| reworkOrderId | String | FK → ReworkOrder |  |
| note | String |  |  |
| *unique* | | ecnId, panelId | |

## TechnicalQuery

Table `technical_queries`. Question from the floor to engineering; may pause an operation (FR-WF-18, BR-35).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| tqNo | String | required |  |
| projectId | String | FK → Project |  |
| panelId | String | FK → PanelUnit |  |
| operationId | String | FK → PanelOperation |  |
| question | String | required |  |
| answer | String |  |  |
| status | TqStatus | default OPEN, required |  |
| raisedById | String | FK → User |  |
| answeredById | String | FK → User |  |
| answeredAt | DateTime |  |  |
| blocksWork | Boolean | default false, required |  |
| resultingEcnId | String | FK → Ecn |  |
| *unique* | | factoryId, tqNo | |
