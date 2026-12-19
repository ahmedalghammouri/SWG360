# 1. Platform, plant model and security

Enterprise, factories (sites on the map), areas and bays, stations, users, roles, permissions, sessions, audit, notifications, files, e-signatures.

```mermaid
erDiagram
    Enterprise ||--o{ Factory : "enterprise"
    Area ||--o{ Station : "area"
    Enterprise ||--o{ User : "enterprise"
    Area |o--o{ UserScope : "area"
    Permission ||--o{ RolePermission : "permission"
    StepEvidenceRule |o--o{ Attachment : "evidenceRule"
    Enterprise {
        String id PK
        String code UK
        String name
        String nameAr
        String industry
        String country
        String timezone
        String currency
        String language
        String logoUrl
        String crNumber
        String vatNumber
        Boolean isActive
        Json settings
    }
    Factory {
        String id PK
        String enterpriseId FK
        String code UK
        String name
        String nameAr
        String city
        String cityAr
        String district
        String country
        String address
        Float lat
        Float lng
        String color
        String glowColor
        String timezone
    }
    Area {
        String id PK
        String factoryId FK
        String code
        String name
        String nameAr
        AreaType type
        Int areaM2
        Float craneCapacityT
        Boolean isRestricted
        Int sortOrder
        String description
        Boolean isActive
    }
    Station {
        String id PK
        String factoryId FK
        String areaId FK
        String code
        String name
        String nameAr
        StationType type
        Int capacity
        Boolean hasScanner
        Boolean hasPrinter
        Boolean hasCamera
        String deviceId
        Boolean isActive
    }
    User {
        String id PK
        String enterpriseId FK
        String factoryId FK
        String email UK
        String name
        String nameAr
        String passwordHash
        UserRole role
        String department
        String jobTitle
        String phone
        String avatarUrl
        String badgeNo
        String pinHash
        String language
    }
    UserSession {
        String id PK
        String userId FK
        String refreshToken
        String userAgent
        String ipAddress
        String factoryId
        Boolean isRevoked
        DateTime expiresAt
    }
    UserScope {
        String id PK
        String userId FK
        String factoryId FK
        String areaId FK
    }
    Permission {
        String id PK
        String key UK
        String resource
        String action
        String label
        String labelAr
        String description
        String category
        Boolean isSystem
        Int sortOrder
    }
    RolePermission {
        String id PK
        UserRole role
        String permissionId FK
    }
    ESignature {
        String id PK
        String factoryId FK
        String userId FK
        SignatureMeaning meaning
        String entityType
        String entityId
        String reason
        String recordHash
        String ipAddress
        DateTime signedAt
    }
    AuditLog {
        String id PK
        String factoryId FK
        String userId FK
        String action
        String module
        String entityType
        String entityId
        Json oldValues
        Json newValues
        String ipAddress
        String userAgent
        Json metadata
    }
    Notification {
        String id PK
        String userId FK
        String factoryId FK
        NotificationType type
        NotificationCategory category
        NotificationSeverity severity
        String title
        String message
        Json data
        String link
        AlarmSeverity priority
        Boolean isRead
        DateTime readAt
        Boolean emailSent
        Boolean smsSent
    }
    NotificationPreference {
        String id PK
        String userId FK
        NotificationCategory category
        Boolean inApp
        Boolean email
        Boolean sms
        Boolean push
        NotificationSeverity minSeverity
    }
    NotificationRule {
        String id PK
        String factoryId FK
        String name
        String module
        String event
        Json condition
        Json channels
        Json recipients
        Int escalateAfterMin
        Json escalateTo
        Boolean isActive
    }
    Attachment {
        String id PK
        String factoryId FK
        String entityType
        String entityId
        String category
        String storageKey
        String originalName
        String mimeType
        Int size
        String sha256
        String description
        String uploadedById
        String uploadedByName
        String kind
        String title
    }
```

## Enterprise

Table `enterprises`. The client company. Top of the ISA-95 hierarchy.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| code | String | unique, required |  |
| name | String | required |  |
| nameAr | String |  |  |
| industry | String |  |  |
| country | String | default SA, required |  |
| timezone | String | default Asia/Riyadh, required |  |
| currency | String | default SAR, required |  |
| language | String | default en, required |  |
| logoUrl | String |  |  |
| crNumber | String |  | commercial registration |
| vatNumber | String |  |  |
| isActive | Boolean | default true, required |  |
| settings | Json | default "{}", required |  |

## Factory

Table `factories`. A plant (ISA-95 site) shown on the map; the tenant boundary.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| enterpriseId | String | FK → Enterprise, required |  |
| code | String | unique, required |  |
| name | String | required |  |
| nameAr | String |  |  |
| city | String |  |  |
| cityAr | String |  |  |
| district | String |  |  |
| country | String | default SA, required |  |
| address | String |  |  |
| lat | Float |  |  |
| lng | Float |  |  |
| color | String | default "#0B5134", required |  |
| glowColor | String | default "rgba(245,184,0,0.35)", required |  |
| timezone | String | default Asia/Riyadh, required |  |
| areaM2 | Int |  | built-up area |
| workWeek | String | default "SUN-THU", required |  |
| oracleOrgCode | String |  | Oracle inventory organisation |
| erpProfile | IntegrationSystem |  | ORACLE_EBS or ORACLE_FUSION (decision G-02) |
| twinLevel | TwinLevel | default T0, required |  |
| settings | Json | default "{}", required | plant options, e.g. alert thresholds (SOR 14) |
| isActive | Boolean | default true, required |  |
| metadata | Json |  |  |

## Area

Table `areas`. A bay or zone inside a factory: stores, Bay B electrical, Bay C mechanical, Bay D final, HV test, FAT, dispatch.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| name | String | required |  |
| nameAr | String |  |  |
| type | AreaType | required |  |
| areaM2 | Int |  |  |
| craneCapacityT | Float |  | largest crane serving the bay |
| isRestricted | Boolean | default false, required | restricted zone (e.g. HV test cage) |
| sortOrder | Int | default 0, required |  |
| description | String |  |  |
| isActive | Boolean | default true, required |  |
| *unique* | | factoryId, code | |

## Station

Table `stations`. A workstation where an operation is performed and recorded (tablet, scanner, printer, camera).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| areaId | String | FK → Area, required |  |
| code | String | required |  |
| name | String | required |  |
| nameAr | String |  |  |
| type | StationType | required |  |
| capacity | Int | default 1, required | panels worked in parallel |
| hasScanner | Boolean | default true, required |  |
| hasPrinter | Boolean | default false, required |  |
| hasCamera | Boolean | default false, required |  |
| deviceId | String |  | tablet asset tag |
| isActive | Boolean | default true, required |  |
| *unique* | | factoryId, code | |

## User

Table `users`. A person who signs in. Shop-floor identity and skills live on Employee.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| enterpriseId | String | FK → Enterprise, required |  |
| factoryId | String | FK → Factory | null = SUPER_ADMIN, all factories |
| email | String | unique, required |  |
| name | String | required |  |
| nameAr | String |  |  |
| passwordHash | String | required |  |
| role | UserRole | default OPERATOR, required |  |
| department | String |  |  |
| jobTitle | String |  |  |
| phone | String |  |  |
| avatarUrl | String |  |  |
| badgeNo | String |  | RFID / QR badge used at stations |
| pinHash | String |  | signature PIN for e-signatures |
| language | String | default en, required |  |
| timezone | String | default Asia/Riyadh, required |  |
| isActive | Boolean | default true, required |  |
| mfaEnabled | Boolean | default false, required |  |
| mfaSecret | String |  |  |
| passwordChangedAt | DateTime |  |  |
| lastLoginAt | DateTime |  |  |
| failedLoginAttempts | Int | default 0, required |  |
| lockedAt | DateTime |  |  |
| notifyEmail | Boolean | default true, required |  |
| notifyWhatsapp | Boolean | default false, required |  |
| notifySMS | Boolean | default false, required |  |
| passwordResetToken | String | unique |  |
| passwordResetExpiry | DateTime |  |  |

## UserSession

Table `user_sessions`. Refresh-token session per device.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| userId | String | FK → User, required |  |
| refreshToken | String | required |  |
| userAgent | String |  |  |
| ipAddress | String |  |  |
| factoryId | String |  | factory context |
| isRevoked | Boolean | default false, required |  |
| expiresAt | DateTime | required |  |

## UserScope

Table `user_scopes`. Limits a user to areas of a factory (ABAC on top of the role).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| userId | String | FK → User, required |  |
| factoryId | String | FK → Factory, required |  |
| areaId | String | FK → Area |  |
| *unique* | | userId, factoryId, areaId | |

## Permission

Table `permissions`. Canonical permission key resource:action.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| key | String | unique, required |  |
| resource | String | required |  |
| action | String | required |  |
| label | String | required |  |
| labelAr | String |  |  |
| description | String |  |  |
| category | String | default General, required |  |
| isSystem | Boolean | default true, required |  |
| sortOrder | Int | default 0, required |  |

## RolePermission

Table `role_permissions`. Grant of a permission to a role.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| role | UserRole | required |  |
| permissionId | String | FK → Permission, required |  |
| *unique* | | role, permissionId | |

## ESignature

Table `e_signatures`. Electronic signature: who, what, meaning, when, re-authenticated by PIN (21 CFR 11 style).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| userId | String | FK → User, required |  |
| meaning | SignatureMeaning | required |  |
| entityType | String | required |  |
| entityId | String | required |  |
| reason | String |  |  |
| recordHash | String | required | hash of the signed record content |
| ipAddress | String |  |  |
| signedAt | DateTime | default now, required |  |

## AuditLog

Table `audit_logs`. Append-only audit trail of every change.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory |  |
| userId | String | FK → User |  |
| action | String | required |  |
| module | String | required |  |
| entityType | String |  |  |
| entityId | String |  |  |
| oldValues | Json |  |  |
| newValues | Json |  |  |
| ipAddress | String |  |  |
| userAgent | String |  |  |
| metadata | Json |  |  |

## Notification

Table `notifications`. In-app notification for one user.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| userId | String | FK → User, required |  |
| factoryId | String | FK → Factory |  |
| type | NotificationType | required |  |
| category | NotificationCategory | default SYSTEM, required |  |
| severity | NotificationSeverity | default INFO, required |  |
| title | String | required |  |
| message | String | required |  |
| data | Json |  |  |
| link | String |  |  |
| priority | AlarmSeverity | default HIGH, required |  |
| isRead | Boolean | default false, required |  |
| readAt | DateTime |  |  |
| emailSent | Boolean | default false, required |  |
| smsSent | Boolean | default false, required |  |
| pushSent | Boolean | default false, required |  |

## NotificationPreference

Table `notification_preferences`. Per-user channel preference per category.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| userId | String | FK → User, required |  |
| category | NotificationCategory | required |  |
| inApp | Boolean | default true, required |  |
| email | Boolean | default false, required |  |
| sms | Boolean | default false, required |  |
| push | Boolean | default false, required |  |
| minSeverity | NotificationSeverity | default INFO, required |  |
| *unique* | | userId, category | |

## NotificationRule

Table `notification_rules`. Who is told what, when an event fires (escalation ladders included).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| name | String | required |  |
| module | String | required |  |
| event | String | required |  |
| condition | Json |  |  |
| channels | Json | required |  |
| recipients | Json | required |  |
| escalateAfterMin | Int |  | escalate if not acknowledged |
| escalateTo | Json |  |  |
| isActive | Boolean | default true, required |  |

## Attachment

Table `attachments`. A stored file (photo, PDF, CAD export) linked to any record.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| entityType | String | required |  |
| entityId | String | required |  |
| category | String | default EVIDENCE, required |  |
| storageKey | String | required |  |
| originalName | String | required |  |
| mimeType | String | required |  |
| size | Int | required |  |
| sha256 | String |  |  |
| description | String |  |  |
| uploadedById | String |  |  |
| uploadedByName | String |  |  |
| kind | String |  | what the file shows: DRAWING, CAD, PHOTO, RESULT, COMPONENT, VIDEO, DOCUMENT; on step evidence the code of the rule |
| title | String |  |  |
| titleAr | String |  |  |
| sortOrder | Int | default 0, required |  |
| evidenceRuleId | String | FK → StepEvidenceRule | step evidence: the rule this photo or file answers (ME-16, EL-17) |
