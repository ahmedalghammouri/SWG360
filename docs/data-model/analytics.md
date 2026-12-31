# 17. KPIs and analytics

The client KPI catalogue (definition, formula, target, owner, dashboard), computed KPI snapshots per period, and the conversations of the AI assistant.

```mermaid
erDiagram
    KpiDefinition ||--o{ KpiSnapshot : "kpi"
    AssistantConversation ||--o{ AssistantTurn : "conversation"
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
    AssistantConversation {
        String id PK
        String factoryId FK
        String userId FK
        String title
        String language
        String model
        String bound
        String transcript
        Int turns
        DateTime lastAt
    }
    AssistantTurn {
        String id PK
        String conversationId FK
        String question
        String answer
        String status
        Json sources
        Json tools
        String model
        Int inputTokens
        Int outputTokens
        Int cachedTokens
        Int ms
        String screen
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

## AssistantConversation

Table `assistant_conversations`. A conversation of one person with the AI assistant, kept in the plant. Only that person reads it.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| userId | String | FK → User, required |  |
| title | String | required |  |
| language | String | default en, required |  |
| model | String |  | the model that answered last |
| bound | String |  | fingerprint of the instructions, the tools and the model the transcript was made with |
| transcript | String | default "[]", required | the conversation in the form the model takes it back: appended to, never rewritten |
| turns | Int | default 0, required |  |
| lastAt | DateTime | default now, required |  |

## AssistantTurn

Table `assistant_turns`. One question to the AI assistant and its answer as the person saw them, with what the assistant read and what it cost.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| conversationId | String | FK → AssistantConversation, required |  |
| question | String | required |  |
| answer | String | default "", required |  |
| status | String | default DONE, required | DONE, STOPPED by the person, REFUSED by the model, CUT at the length limit, FAILED |
| sources | Json | default "[]", required | the screens the answer was read from |
| tools | Json | default "[]", required | each reading: tool, what was asked of it, whether it answered, how long it took |
| model | String |  |  |
| inputTokens | Int | default 0, required |  |
| outputTokens | Int | default 0, required |  |
| cachedTokens | Int | default 0, required |  |
| ms | Int | default 0, required |  |
| screen | String |  | the screen the question was asked from |
