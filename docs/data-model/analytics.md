# 17. KPIs and analytics

The client KPI catalogue (definition, formula, target, owner, dashboard) and computed KPI snapshots per period.

```mermaid
erDiagram
    KpiDefinition ||--o{ KpiSnapshot : "kpi"
    KpiDefinition {
        String id PK
        String factoryId FK
        String code
        String name
        String nameAr
        Department department
        String definition
        String formula
        String unit
        String dataSource
        KpiFrequency frequency
        Float target
        String targetText
        KpiDirection direction
        String owner
    }
    KpiSnapshot {
        String id PK
        String factoryId FK
        String kpiId FK
        DateTime periodStart
        DateTime periodEnd
        Float value
        Float numerator
        Float denominator
        String status
    }
```

## KpiDefinition

Table `kpi_definitions`. KPI from the client catalogue with formula, target, owner and dashboard.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| name | String | required |  |
| nameAr | String |  |  |
| department | Department | required |  |
| definition | String | required |  |
| formula | String | required |  |
| unit | String | required |  |
| dataSource | String |  |  |
| frequency | KpiFrequency | default DAILY, required |  |
| target | Float |  |  |
| targetText | String |  |  |
| direction | KpiDirection | default HIGHER_BETTER, required |  |
| owner | String |  |  |
| processStep | String |  |  |
| dashboard | String |  |  |
| calcKey | String | required | calculator in the KPI service |
| sortOrder | Int | default 0, required |  |
| isActive | Boolean | default true, required |  |
| *unique* | | factoryId, code | |

## KpiSnapshot

Table `kpi_snapshots`. Computed value of a KPI for one period.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| kpiId | String | FK → KpiDefinition, required |  |
| periodStart | DateTime | required |  |
| periodEnd | DateTime | required |  |
| value | Float |  |  |
| numerator | Float |  |  |
| denominator | Float |  |  |
| status | String |  | ON_TARGET, OFF_TARGET, NO_DATA |
