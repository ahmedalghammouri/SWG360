# 13. Privacy, integration and digital twin

PDPL records of processing, retention policies and legal holds, the integration outbox and inbox for Oracle and CAD, and the optional digital-twin scene.

```mermaid
erDiagram
    RetentionPolicy |o--o{ ProcessingActivity : "retentionPolicy"
    LegalHold ||--o{ LegalHoldItem : "legalHold"
    IntegrationEndpoint |o--o{ IntegrationMessage : "endpoint"
    Attachment |o--o{ TwinScene : "modelAttachment"
    TwinScene ||--o{ TwinObject : "scene"
    Area |o--o{ TwinObject : "area"
    Station |o--o{ TwinObject : "station"
    PanelUnit |o--o{ TwinObject : "panel"
    Machine |o--o{ TwinObject : "machine"
    PanelUnit ||--o{ ForecastSnapshot : "panel"
    RetentionPolicy {
        String id PK
        String factoryId FK
        String code
        String recordClass
        Int retentionDays
        String legalReference
        String action
    }
    ProcessingActivity {
        String id PK
        String factoryId FK
        String name
        String purpose
        LegalBasis legalBasis
        String dataCategories
        String dataSubjects
        String recipients
        Boolean transfersOutsideKsa
        String retentionPolicyId FK
        String ownerId FK
        Boolean dpiaDone
        DateTime reviewedAt
    }
    LegalHold {
        String id PK
        String factoryId FK
        String holdNo
        String reason
        String placedById FK
        DateTime releasedAt
    }
    LegalHoldItem {
        String id PK
        String legalHoldId FK
        String entityType
        String entityId
    }
    IntegrationEndpoint {
        String id PK
        String factoryId FK
        IntegrationSystem system
        String name
        String baseUrl
        Json config
        Boolean isActive
        DateTime lastSuccessAt
    }
    IntegrationMessage {
        String id PK
        String factoryId FK
        String endpointId FK
        MessageDirection direction
        IntegrationSystem system
        String messageType
        String entityType
        String entityId
        Json payload
        Json response
        MessageStatus status
        Int attempts
        String lastError
        String idempotencyKey UK
        DateTime sentAt
    }
    ClientAction {
        String id PK
        String factoryId FK
        String key UK
        String userId
        String method
        String path
        Int status
        Json response
        DateTime occurredAt
    }
    TwinScene {
        String id PK
        String factoryId FK
        String name
        TwinLevel level
        String modelAttachmentId FK
        Boolean isActive
        Json layout
        Json settings
    }
    TwinObject {
        String id PK
        String sceneId FK
        String name
        String areaId FK
        String stationId FK
        String panelId FK
        String machineId FK
        Json transform
    }
    TwinScenario {
        String id PK
        String factoryId FK
        String name
        String note
        Json changes
        Json result
        String createdById FK
        String createdByName
    }
    ForecastSnapshot {
        String id PK
        String factoryId FK
        String panelId FK
        DateTime day
        DateTime takenAt
        DateTime finish
        DateTime safe
        DateTime due
        Float remainingMin
        DateTime actualFinish
        Float errorDays
    }
```

## RetentionPolicy

Table `retention_policies`. Retention per record class (camera footage per MOI requirement, quality records 10 years).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| recordClass | String | required |  |
| retentionDays | Int | required |  |
| legalReference | String |  |  |
| action | String | default DELETE, required | DELETE, ANONYMISE, ARCHIVE |
| *unique* | | factoryId, code | |

## ProcessingActivity

Table `processing_activities`. PDPL record of processing activity (kept 5 years).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| name | String | required |  |
| purpose | String | required |  |
| legalBasis | LegalBasis | required |  |
| dataCategories | String | required |  |
| dataSubjects | String | required |  |
| recipients | String |  |  |
| transfersOutsideKsa | Boolean | default false, required |  |
| retentionPolicyId | String | FK → RetentionPolicy |  |
| ownerId | String | FK → User |  |
| dpiaDone | Boolean | default false, required |  |
| reviewedAt | DateTime |  |  |

## LegalHold

Table `legal_holds`. Freeze deletion of records under investigation.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| holdNo | String | required |  |
| reason | String | required |  |
| placedById | String | FK → User |  |
| releasedAt | DateTime |  |  |
| *unique* | | factoryId, holdNo | |

## LegalHoldItem

Table `legal_hold_items`. Record covered by a legal hold.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| legalHoldId | String | FK → LegalHold, required |  |
| entityType | String | required |  |
| entityId | String | required |  |

## IntegrationEndpoint

Table `integration_endpoints`. Configured connection to Oracle, CAD, test sets or attendance.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| system | IntegrationSystem | required |  |
| name | String | required |  |
| baseUrl | String |  |  |
| config | Json | default "{}", required |  |
| isActive | Boolean | default true, required |  |
| lastSuccessAt | DateTime |  |  |

## IntegrationMessage

Table `integration_messages`. Outbox and inbox message with idempotency and retries.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| endpointId | String | FK → IntegrationEndpoint |  |
| direction | MessageDirection | required |  |
| system | IntegrationSystem | required |  |
| messageType | String | required | e.g. WIP_COMPLETION, MATERIAL_ISSUE |
| entityType | String |  |  |
| entityId | String |  |  |
| payload | Json | required |  |
| response | Json |  |  |
| status | MessageStatus | default PENDING, required |  |
| attempts | Int | default 0, required |  |
| lastError | String |  |  |
| idempotencyKey | String | unique, required |  |
| sentAt | DateTime |  |  |
| ackAt | DateTime |  |  |

## ClientAction

Table `client_actions`. A shop-floor action sent with an action id by the operator tablet, which keeps actions while the network is down and sends them again in order; a resend with the same id answers the first result instead of doing the work twice.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory |  |
| key | String | unique, required | action id made by the tablet, one per tap |
| userId | String | required |  |
| method | String | required |  |
| path | String | required |  |
| status | Int |  | HTTP status of the first answer; empty while it is being done |
| response | Json |  | the first answer, given again to a resend |
| occurredAt | DateTime |  | when the operator did it on the tablet, if it was sent later |

## TwinScene

Table `twin_scenes`. Digital-twin scene of a factory (option, level T0-T3).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| name | String | required |  |
| level | TwinLevel | default T0, required |  |
| modelAttachmentId | String | FK → Attachment |  |
| isActive | Boolean | default false, required |  |
| layout | Json |  | floor plan in metres: building outline and one rectangle per area, from the approved drawing (DXF import or the layout editor) |
| settings | Json |  | viewer options of the scene, e.g. the tour order |

## TwinObject

Table `twin_objects`. Object in the twin bound to exactly one MES record (area, station, machine or panel) with its position on the floor plan.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| sceneId | String | FK → TwinScene, required |  |
| name | String | required |  |
| areaId | String | FK → Area |  |
| stationId | String | FK → Station |  |
| panelId | String | FK → PanelUnit |  |
| machineId | String | FK → Machine |  |
| transform | Json |  |  |

## TwinScenario

Table `twin_scenarios`. A saved what-if scenario of the digital twin (level T2): the changes tried against the plan, such as one more crew, overtime, late material, a station down or a new order, with the key figures of the result when it was saved.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| name | String | required |  |
| note | String |  |  |
| changes | Json | required | the list of changes, each with its kind and figures |
| result | Json |  | key figures of the forecast when the scenario was saved |
| createdById | String | FK → User |  |
| createdByName | String |  |  |

## ForecastSnapshot

Table `forecast_snapshots`. The forecast finish of a unit as it stood on one day (level T3), kept so the forecast can be checked against what happened.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| panelId | String | FK → PanelUnit, required |  |
| day | DateTime | required | plant-local day of the forecast |
| takenAt | DateTime | required |  |
| finish | DateTime | required | most likely finish |
| safe | DateTime | required | finish reached in 8 of 10 runs |
| due | DateTime |  |  |
| remainingMin | Float |  | standard minutes still to do |
| actualFinish | DateTime |  | filled when the unit finishes |
| errorDays | Float |  | forecast finish minus actual finish, in days |
| *unique* | | panelId, day | |
