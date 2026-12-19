# 2. Workforce

Employees, teams, shifts, attendance, skills and qualifications that gate who may perform an operation.

```mermaid
erDiagram
    CostCenter |o--o{ Employee : "costCenter"
    Employee |o--o{ Employee : "supervisor"
    ShiftPattern |o--o{ Employee : "shiftPattern"
    Area |o--o{ Team : "area"
    Employee |o--o{ Team : "leader"
    Team ||--o{ TeamMember : "team"
    Employee ||--o{ TeamMember : "employee"
    ShiftPattern ||--o{ Shift : "pattern"
    Employee |o--o{ Shift : "supervisor"
    Employee ||--o{ Attendance : "employee"
    Shift |o--o{ Attendance : "shift"
    Employee ||--o{ EmployeeSkill : "employee"
    Skill ||--o{ EmployeeSkill : "skill"
    Employee ||--o{ TrainingRecord : "employee"
    Attachment |o--o{ TrainingRecord : "attachment"
    CostCenter {
        String id PK
        String factoryId FK
        String code
        String name
        String oracleId
    }
    Employee {
        String id PK
        String factoryId FK
        String userId FK
        String employeeNo
        String name
        String nameAr
        String badgeNo
        String jobTitle
        String department
        EmploymentType employmentType
        String costCenterId FK
        String supervisorId FK
        Decimal hourlyCost
        String language
        DateTime hiredAt
    }
    Team {
        String id PK
        String factoryId FK
        String areaId FK
        String code
        String name
        String leaderId FK
        Boolean isActive
    }
    TeamMember {
        String id PK
        String teamId FK
        String employeeId FK
        DateTime fromDate
        DateTime toDate
    }
    ShiftPattern {
        String id PK
        String factoryId FK
        String code
        String name
        String startTime
        String endTime
        Int breakMinutes
        String workDays
        Boolean isActive
        Boolean inSchedule
        Department department
    }
    OvertimeWindow {
        String id PK
        String factoryId FK
        Department department
        DateTime fromDate
        DateTime toDate
        String startTime
        String endTime
        String reason
        String createdById
        String createdByName
        Boolean isActive
    }
    Shift {
        String id PK
        String factoryId FK
        String patternId FK
        DateTime date
        DateTime startsAt
        DateTime endsAt
        String supervisorId FK
        String notes
    }
    Attendance {
        String id PK
        String factoryId FK
        String employeeId FK
        String shiftId FK
        DateTime clockIn
        DateTime clockOut
        AttendanceSource source
        String externalId
    }
    Skill {
        String id PK
        String factoryId FK
        String code
        String name
        String nameAr
        Int maxLevel
        Boolean requiresCertificate
        Int validityMonths
        String description
    }
    EmployeeSkill {
        String id PK
        String employeeId FK
        String skillId FK
        Int level
        DateTime certifiedAt
        DateTime validUntil
        String certificateRef
        String assessedById FK
    }
    TrainingRecord {
        String id PK
        String factoryId FK
        String employeeId FK
        String course
        String provider
        DateTime completedAt
        DateTime validUntil
        String certificateNo
        String attachmentId FK
    }
```

## CostCenter

Table `cost_centers`. Oracle cost centre for labour cost roll-up.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| name | String | required |  |
| oracleId | String |  |  |
| *unique* | | factoryId, code | |

## Employee

Table `employees`. A shop-floor person: badge, team, skills, cost centre. May have a User login.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| userId | String | FK → User, unique |  |
| employeeNo | String | required |  |
| name | String | required |  |
| nameAr | String |  |  |
| badgeNo | String |  |  |
| jobTitle | String |  |  |
| department | String |  |  |
| employmentType | EmploymentType | default PERMANENT, required |  |
| costCenterId | String | FK → CostCenter |  |
| supervisorId | String | FK → Employee |  |
| hourlyCost | Decimal |  | for labour costing; HR-restricted |
| language | String | default ar, required |  |
| hiredAt | DateTime |  |  |
| isActive | Boolean | default true, required |  |
| shiftPatternId | String | FK → ShiftPattern | the shift the person works; empty = the day shift. The schedule counts qualified people per shift. |
| *unique* | | factoryId, employeeNo | |

## Team

Table `teams`. A crew such as Busbar team 1 or Wiring team B.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| areaId | String | FK → Area |  |
| code | String | required |  |
| name | String | required |  |
| leaderId | String | FK → Employee |  |
| isActive | Boolean | default true, required |  |
| *unique* | | factoryId, code | |

## TeamMember

Table `team_members`. Membership of an employee in a team.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| teamId | String | FK → Team, required |  |
| employeeId | String | FK → Employee, required |  |
| fromDate | DateTime | default now, required |  |
| toDate | DateTime |  |  |
| *unique* | | teamId, employeeId | |

## ShiftPattern

Table `shift_patterns`. Shift template (A 06:00-14:30, B 14:30-23:00).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| name | String | required |  |
| startTime | String | required | HH:mm |
| endTime | String | required |  |
| breakMinutes | Int | default 30, required |  |
| workDays | String | default "SUN,MON,TUE,WED,THU", required |  |
| isActive | Boolean | default true, required |  |
| inSchedule | Boolean | default false, required | the schedule plans with this shift besides the day shift (DAY) and the copper shift (CU-1) |
| department | Department |  | the one department the shift works for; empty = every department but the copper shop |
| *unique* | | factoryId, code | |

## OvertimeWindow

Table `overtime_windows`. Planned overtime: extra working hours on each date of a range, for one department or the whole plant. The schedule and the forecast plan with it.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| department | Department |  | empty = every department |
| fromDate | DateTime | required |  |
| toDate | DateTime | required |  |
| startTime | String | required | HH:mm plant time |
| endTime | String | required | HH:mm; at or before the start = the next morning |
| reason | String |  |  |
| createdById | String |  |  |
| createdByName | String |  |  |
| isActive | Boolean | default true, required |  |

## Shift

Table `shifts`. A concrete shift on a date.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| patternId | String | FK → ShiftPattern, required |  |
| date | DateTime | required |  |
| startsAt | DateTime | required |  |
| endsAt | DateTime | required |  |
| supervisorId | String | FK → Employee |  |
| notes | String |  |  |
| *unique* | | patternId, date | |

## Attendance

Table `attendance`. Clock-in / clock-out imported from time and attendance (FR-LA-14).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| employeeId | String | FK → Employee, required |  |
| shiftId | String | FK → Shift |  |
| clockIn | DateTime | required |  |
| clockOut | DateTime |  |  |
| source | AttendanceSource | default TIME_ATTENDANCE, required |  |
| externalId | String |  |  |

## Skill

Table `skills`. A qualification such as BUSBAR_TORQUE, LV_WIRING, HV_TEST_AUTH.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| name | String | required |  |
| nameAr | String |  |  |
| maxLevel | Int | default 4, required |  |
| requiresCertificate | Boolean | default false, required |  |
| validityMonths | Int |  |  |
| description | String |  |  |
| *unique* | | factoryId, code | |

## EmployeeSkill

Table `employee_skills`. Level of a skill held by an employee; checked before an operation starts (BR-05).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| employeeId | String | FK → Employee, required |  |
| skillId | String | FK → Skill, required |  |
| level | Int | required |  |
| certifiedAt | DateTime |  |  |
| validUntil | DateTime |  |  |
| certificateRef | String |  |  |
| assessedById | String | FK → User |  |
| *unique* | | employeeId, skillId | |

## TrainingRecord

Table `training_records`. Operator training and certification (MES-17, MES-18).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| employeeId | String | FK → Employee, required |  |
| course | String | required |  |
| provider | String |  |  |
| completedAt | DateTime | required |  |
| validUntil | DateTime |  |  |
| certificateNo | String |  |  |
| attachmentId | String | FK → Attachment |  |
