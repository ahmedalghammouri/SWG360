# 11. Safety (HSE)

Permits to work, approvals, LOTO isolations, toolbox talks, PPE checks, observations, incidents and restricted zones.

```mermaid
erDiagram
    Area ||--o{ Permit : "area"
    Station |o--o{ Permit : "station"
    PanelUnit |o--o{ Permit : "panel"
    Permit ||--o{ PermitApproval : "permit"
    Permit ||--o{ IsolationRecord : "permit"
    IsolationRecord ||--o{ IsolationPoint : "isolation"
    Area |o--o{ ToolboxTalk : "area"
    ToolboxTalk ||--o{ ToolboxAttendance : "talk"
    Employee ||--o{ ToolboxAttendance : "employee"
    Area |o--o{ PpeCheck : "area"
    Employee |o--o{ PpeCheck : "employee"
    Area |o--o{ SafetyObservation : "area"
    SafetyAlert |o--o{ SafetyObservation : "safetyAlert"
    Area |o--o{ Incident : "area"
    Employee |o--o{ Incident : "injuredEmployee"
    Area ||--o{ RestrictedZone : "area"
    Skill |o--o{ RestrictedZone : "allowedSkill"
    SafetyNotice ||--o{ SafetyAcknowledgement : "notice"
    CopperWorkOrder |o--o{ WasteDisposalRequest : "copperWorkOrder"
    Permit {
        String id PK
        String factoryId FK
        String permitNo
        PermitType type
        String areaId FK
        String stationId FK
        String description
        String hazards
        String controls
        PermitStatus status
        String requestedById FK
        String issuedById FK
        DateTime validFrom
        DateTime validTo
        String closedById FK
    }
    PermitApproval {
        String id PK
        String permitId FK
        Int step
        UserRole role
        String approverId FK
        ApprovalDecision decision
        String comment
        DateTime decidedAt
    }
    IsolationRecord {
        String id PK
        String factoryId FK
        String permitId FK
        IsolationStatus status
        String appliedById FK
        String verifiedById FK
        DateTime verifiedAt
        String removedById FK
        DateTime removedAt
    }
    IsolationPoint {
        String id PK
        String isolationId FK
        String pointRef
        String description
        String lockNo
        String tagNo
        Boolean isApplied
        Boolean isTestedDead
    }
    ToolboxTalk {
        String id PK
        String factoryId FK
        String areaId FK
        String topic
        DateTime heldAt
        String leaderId FK
        String notes
    }
    ToolboxAttendance {
        String id PK
        String talkId FK
        String employeeId FK
    }
    PpeCheck {
        String id PK
        String factoryId FK
        String areaId FK
        String employeeId FK
        CheckResult result
        Json items
        String checkedById FK
        String note
    }
    SafetyObservation {
        String id PK
        String factoryId FK
        String obsNo
        ObservationType type
        String areaId FK
        String description
        String immediateAction
        String reportedById FK
        ActionStatus status
        String safetyAlertId FK
    }
    Incident {
        String id PK
        String factoryId FK
        String incidentNo
        DateTime occurredAt
        String areaId FK
        IncidentSeverity severity
        String title
        String description
        String injuredEmployeeId FK
        String rootCause
        IncidentStatus status
        String reportedById FK
        String investigatorId FK
        DateTime closedAt
    }
    RestrictedZone {
        String id PK
        String factoryId FK
        String areaId FK
        String code
        String name
        Boolean requiresPermit
        String allowedSkillId FK
        Json polygon
    }
    SafetyNotice {
        String id PK
        String factoryId FK
        String code
        String title
        String titleAr
        String body
        String bodyAr
        String kind
        Department department
        Boolean isMandatory
        DateTime validFrom
        DateTime validTo
        Boolean isActive
    }
    SafetyAcknowledgement {
        String id PK
        String factoryId FK
        String noticeId FK
        String userId FK
        DateTime shiftDate
        DateTime acknowledgedAt
    }
    WasteDisposalRequest {
        String id PK
        String factoryId FK
        String requestNo
        String copperWorkOrderId FK
        WasteType wasteType
        Float quantity
        String unit
        String sourceOperation
        RequestStatus status
        String requestedById FK
        String approvedById FK
        DateTime approvedAt
        String contractor
        String manifestNo
        DateTime disposedAt
    }
```

## Permit

Table `permits`. Permit to work; HV testing cannot start without an ACTIVE permit (BR-19).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| permitNo | String | required |  |
| type | PermitType | required |  |
| areaId | String | FK → Area, required |  |
| stationId | String | FK → Station |  |
| description | String | required |  |
| hazards | String |  |  |
| controls | String |  |  |
| status | PermitStatus | default DRAFT, required |  |
| requestedById | String | FK → User |  |
| issuedById | String | FK → User |  |
| validFrom | DateTime |  |  |
| validTo | DateTime |  |  |
| closedById | String | FK → User |  |
| closedAt | DateTime |  |  |
| panelId | String | FK → PanelUnit |  |
| *unique* | | factoryId, permitNo | |

## PermitApproval

Table `permit_approvals`. Approval step of a permit (area owner, HSE).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| permitId | String | FK → Permit, required |  |
| step | Int | required |  |
| role | UserRole | required |  |
| approverId | String | FK → User |  |
| decision | ApprovalDecision | default PENDING, required |  |
| comment | String |  |  |
| decidedAt | DateTime |  |  |
| *unique* | | permitId, step | |

## IsolationRecord

Table `isolation_records`. Lock-out tag-out under a permit, verified by two people.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| permitId | String | FK → Permit, required |  |
| status | IsolationStatus | default PLANNED, required |  |
| appliedById | String | FK → User |  |
| verifiedById | String | FK → User |  |
| verifiedAt | DateTime |  |  |
| removedById | String | FK → User |  |
| removedAt | DateTime |  |  |

## IsolationPoint

Table `isolation_points`. One isolation point with lock and tag number.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| isolationId | String | FK → IsolationRecord, required |  |
| pointRef | String | required |  |
| description | String |  |  |
| lockNo | String |  |  |
| tagNo | String |  |  |
| isApplied | Boolean | default false, required |  |
| isTestedDead | Boolean | default false, required |  |

## ToolboxTalk

Table `toolbox_talks`. Toolbox talk at shift start.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| areaId | String | FK → Area |  |
| topic | String | required |  |
| heldAt | DateTime | required |  |
| leaderId | String | FK → User |  |
| notes | String |  |  |

## ToolboxAttendance

Table `toolbox_attendance`. Attendee of a toolbox talk.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| talkId | String | FK → ToolboxTalk, required |  |
| employeeId | String | FK → Employee, required |  |
| *unique* | | talkId, employeeId | |

## PpeCheck

Table `ppe_checks`. PPE check of a person or area.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| areaId | String | FK → Area |  |
| employeeId | String | FK → Employee |  |
| result | CheckResult | required |  |
| items | Json |  |  |
| checkedById | String | FK → User |  |
| note | String |  |  |

## SafetyObservation

Table `safety_observations`. Unsafe act or condition, near miss or good practice.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| obsNo | String | required |  |
| type | ObservationType | required |  |
| areaId | String | FK → Area |  |
| description | String | required |  |
| immediateAction | String |  |  |
| reportedById | String | FK → User |  |
| status | ActionStatus | default OPEN, required |  |
| safetyAlertId | String | FK → SafetyAlert |  |
| *unique* | | factoryId, obsNo | |

## Incident

Table `incidents`. Incident with investigation and actions.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| incidentNo | String | required |  |
| occurredAt | DateTime | required |  |
| areaId | String | FK → Area |  |
| severity | IncidentSeverity | required |  |
| title | String | required |  |
| description | String |  |  |
| injuredEmployeeId | String | FK → Employee |  |
| rootCause | String |  |  |
| status | IncidentStatus | default REPORTED, required |  |
| reportedById | String | FK → User |  |
| investigatorId | String | FK → User |  |
| closedAt | DateTime |  |  |
| *unique* | | factoryId, incidentNo | |

## RestrictedZone

Table `restricted_zones`. Zone with an access list (HV cage, crane path); entry checked by badge or camera.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| areaId | String | FK → Area, required |  |
| code | String | required |  |
| name | String | required |  |
| requiresPermit | Boolean | default true, required |  |
| allowedSkillId | String | FK → Skill |  |
| polygon | Json |  | floor-plan polygon |
| *unique* | | factoryId, code | |

## SafetyNotice

Table `safety_notices`. Mandatory safety instruction, PPE requirement or production notice that operators acknowledge before starting (OP-04).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| title | String | required |  |
| titleAr | String |  |  |
| body | String | required |  |
| bodyAr | String |  |  |
| kind | String | default NOTICE, required | PPE, NOTICE, PRECAUTION |
| department | Department |  |  |
| isMandatory | Boolean | default true, required |  |
| validFrom | DateTime |  |  |
| validTo | DateTime |  |  |
| isActive | Boolean | default true, required |  |
| *unique* | | factoryId, code | |

## SafetyAcknowledgement

Table `safety_acknowledgements`. Electronic acknowledgement of a safety notice by an operator, per shift date.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| noticeId | String | FK → SafetyNotice, required |  |
| userId | String | FK → User, required |  |
| shiftDate | DateTime | required |  |
| acknowledgedAt | DateTime | default now, required |  |
| *unique* | | noticeId, userId, shiftDate | |

## WasteDisposalRequest

Table `waste_disposal_requests`. Chemical waste from plating, coating or cleaning routed for EHS disposal (CS-22, UC-057).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| requestNo | String | required |  |
| copperWorkOrderId | String | FK → CopperWorkOrder |  |
| wasteType | WasteType | required |  |
| quantity | Float | required |  |
| unit | String | default L, required |  |
| sourceOperation | String |  |  |
| status | RequestStatus | default REQUESTED, required |  |
| requestedById | String | FK → User |  |
| approvedById | String | FK → User |  |
| approvedAt | DateTime |  |  |
| contractor | String |  |  |
| manifestNo | String |  |  |
| disposedAt | DateTime |  |  |
| note | String |  |  |
| *unique* | | factoryId, requestNo | |
