# 16. Machines, downtime and maintenance

Production machines with ideal cycle time, downtime events (planned, unplanned, breakdown) and preventive maintenance used by OEE and the Copper KPIs.

```mermaid
erDiagram
    Area |o--o{ Machine : "area"
    Machine |o--o{ MachineDowntime : "machine"
    Station |o--o{ MachineDowntime : "station"
    Area |o--o{ MachineDowntime : "area"
    ReasonCode |o--o{ MachineDowntime : "reasonCode"
    AndonCall |o--o{ MachineDowntime : "andonCall"
    Machine ||--o{ MaintenanceRecord : "machine"
    Machine {
        String id PK
        String factoryId FK
        String code
        String name
        String nameAr
        MachineType type
        Department department
        String areaId FK
        String make
        String model
        MachineStatus status
        Float idealCycleMin
        Float plannedHoursPerDay
        Int pmIntervalDays
        DateTime lastPmAt
    }
    MachineDowntime {
        String id PK
        String factoryId FK
        String machineId FK
        String stationId FK
        String areaId FK
        DowntimeKind kind
        String reasonCodeId FK
        DateTime startAt
        DateTime endAt
        Float minutes
        String reportedById FK
        String andonCallId FK
        String note
        DateTime expectedEndAt
    }
    MaintenanceRecord {
        String id PK
        String factoryId FK
        String machineId FK
        MaintenanceKind kind
        DateTime doneAt
        DateTime nextDue
        String performedBy
        String note
    }
```

## Machine

Table `machines`. Production machine or work-centre resource used for OEE, utilisation and maintenance (Copper CNC, bending, harness machine).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| name | String | required |  |
| nameAr | String |  |  |
| type | MachineType | required |  |
| department | Department | required |  |
| areaId | String | FK → Area |  |
| make | String |  |  |
| model | String |  |  |
| status | MachineStatus | default IDLE, required |  |
| idealCycleMin | Float |  | ideal cycle time per piece |
| plannedHoursPerDay | Float | default 10, required |  |
| pmIntervalDays | Int |  |  |
| lastPmAt | DateTime |  |  |
| nextPmDue | DateTime |  |  |
| isActive | Boolean | default true, required |  |
| *unique* | | factoryId, code | |

## MachineDowntime

Table `machine_downtimes`. Downtime event of a machine or station with reason (UC-088, Copper KPIs).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| machineId | String | FK → Machine |  |
| stationId | String | FK → Station |  |
| areaId | String | FK → Area |  |
| kind | DowntimeKind | default UNPLANNED, required |  |
| reasonCodeId | String | FK → ReasonCode |  |
| startAt | DateTime | required |  |
| endAt | DateTime |  |  |
| minutes | Float |  |  |
| reportedById | String | FK → User |  |
| andonCallId | String | FK → AndonCall |  |
| note | String |  |  |
| expectedEndAt | DateTime |  | when it is expected back; the schedule keeps the machine or station closed until then |

## MaintenanceRecord

Table `maintenance_records`. Preventive or corrective maintenance done on a machine.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| machineId | String | FK → Machine, required |  |
| kind | MaintenanceKind | required |  |
| doneAt | DateTime | required |  |
| nextDue | DateTime |  |  |
| performedBy | String |  |  |
| note | String |  |  |
