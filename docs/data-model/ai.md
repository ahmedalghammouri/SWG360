# 12. AI vision and safety cameras

Cameras and zones, vision models, vision inspections and findings, safety alerts with escalation.

```mermaid
erDiagram
    Area |o--o{ Camera : "area"
    Station |o--o{ Camera : "station"
    RetentionPolicy |o--o{ Camera : "retentionPolicy"
    Camera ||--o{ CameraZone : "camera"
    RestrictedZone |o--o{ CameraZone : "restrictedZone"
    PanelUnit ||--o{ VisionInspection : "panel"
    PanelOperation |o--o{ VisionInspection : "operation"
    Camera |o--o{ VisionInspection : "camera"
    VisionModel ||--o{ VisionInspection : "model"
    Attachment |o--o{ VisionInspection : "imageAttachment"
    VisionInspection ||--o{ VisionFinding : "inspection"
    Ncr |o--o{ VisionFinding : "ncr"
    Camera |o--o{ SafetyAlert : "camera"
    Area |o--o{ SafetyAlert : "area"
    Attachment |o--o{ SafetyAlert : "snapshotAttachment"
    Permit |o--o{ SafetyAlert : "permit"
    Camera {
        String id PK
        String factoryId FK
        String code
        String name
        String areaId FK
        String stationId FK
        CameraPurpose purpose
        String streamUrl
        String retentionPolicyId FK
        Json privacyMaskJson
        Boolean complianceGateOk
        Boolean isActive
    }
    CameraZone {
        String id PK
        String cameraId FK
        String name
        Json polygon
        String restrictedZoneId FK
    }
    VisionModel {
        String id PK
        String factoryId FK
        String code
        String version
        String task
        Float precision
        Float recall
        String trainedOn
        Boolean isActive
        String approvedById FK
    }
    VisionInspection {
        String id PK
        String factoryId FK
        String panelId FK
        String operationId FK
        String cameraId FK
        String modelId FK
        String imageAttachmentId FK
        VisionVerdict verdict
        String reviewedById FK
        DateTime reviewedAt
        String overrideReason
    }
    VisionFinding {
        String id PK
        String inspectionId FK
        String label
        Float confidence
        Json bbox
        Boolean isDefect
        Boolean confirmed
        String ncrId FK
    }
    SafetyAlert {
        String id PK
        String factoryId FK
        String alertNo
        AlertType type
        String cameraId FK
        String areaId FK
        Float confidence
        AlarmSeverity severity
        AlertStatus status
        String snapshotAttachmentId FK
        String permitId FK
        Int escalationLevel
        String acknowledgedById FK
        DateTime acknowledgedAt
        DateTime closedAt
    }
```

## Camera

Table `cameras`. Camera with purpose and privacy settings; safety use only after the privacy gate (PDPL, camera law).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| name | String | required |  |
| areaId | String | FK → Area |  |
| stationId | String | FK → Station |  |
| purpose | CameraPurpose | required |  |
| streamUrl | String |  |  |
| retentionPolicyId | String | FK → RetentionPolicy |  |
| privacyMaskJson | Json |  |  |
| complianceGateOk | Boolean | default false, required |  |
| isActive | Boolean | default true, required |  |
| *unique* | | factoryId, code | |

## CameraZone

Table `camera_zones`. Polygon in a camera view linked to a restricted zone.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| cameraId | String | FK → Camera, required |  |
| name | String | required |  |
| polygon | Json | required |  |
| restrictedZoneId | String | FK → RestrictedZone |  |

## VisionModel

Table `vision_models`. Versioned AI model with measured accuracy.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| version | String | required |  |
| task | String | required | WIRE_MARKER, DEVICE_PRESENCE, PPE, ZONE |
| precision | Float |  |  |
| recall | Float |  |  |
| trainedOn | String |  |  |
| isActive | Boolean | default false, required |  |
| approvedById | String | FK → User |  |
| *unique* | | factoryId, code, version | |

## VisionInspection

Table `vision_inspections`. AI vision check of a panel at a station (second pair of eyes).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| panelId | String | FK → PanelUnit, required |  |
| operationId | String | FK → PanelOperation |  |
| cameraId | String | FK → Camera |  |
| modelId | String | FK → VisionModel, required |  |
| imageAttachmentId | String | FK → Attachment |  |
| verdict | VisionVerdict | required |  |
| reviewedById | String | FK → User |  |
| reviewedAt | DateTime |  |  |
| overrideReason | String |  |  |

## VisionFinding

Table `vision_findings`. One detection with box, label and confidence.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| inspectionId | String | FK → VisionInspection, required |  |
| label | String | required |  |
| confidence | Float | required |  |
| bbox | Json | required |  |
| isDefect | Boolean | default false, required |  |
| confirmed | Boolean |  |  |
| ncrId | String | FK → Ncr |  |

## SafetyAlert

Table `safety_alerts`. AI safety alert with escalation; snapshot stored blurred.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| alertNo | String | required |  |
| type | AlertType | required |  |
| cameraId | String | FK → Camera |  |
| areaId | String | FK → Area |  |
| confidence | Float |  |  |
| severity | AlarmSeverity | default HIGH, required |  |
| status | AlertStatus | default OPEN, required |  |
| snapshotAttachmentId | String | FK → Attachment |  |
| permitId | String | FK → Permit |  |
| escalationLevel | Int | default 0, required |  |
| acknowledgedById | String | FK → User |  |
| acknowledgedAt | DateTime |  |  |
| closedAt | DateTime |  |  |
| note | String |  |  |
| *unique* | | factoryId, alertNo | |
