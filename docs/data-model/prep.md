# 14. Production preparation and material readiness

PRIF from the Master Planner, the production package review, material requests to the Steel and Material warehouses, the Short Material Report with replenishment and ETA, and material exchange between orders (PP-01..PP-11).

```mermaid
erDiagram
    Project |o--o{ Prif : "project"
    ProductionOrder ||--o{ ProductionPackageItem : "productionOrder"
    DocumentRevision |o--o{ ProductionPackageItem : "documentRevision"
    ProductionOrder |o--o{ MaterialRequest : "productionOrder"
    CopperWorkOrder |o--o{ MaterialRequest : "copperWorkOrder"
    MaterialRequest ||--o{ MaterialRequestLine : "request"
    Item ||--o{ MaterialRequestLine : "item"
    ProductionOrder |o--o{ ShortageItem : "productionOrder"
    CopperWorkOrder |o--o{ ShortageItem : "copperWorkOrder"
    MaterialRequestLine |o--o{ ShortageItem : "requestLine"
    Item ||--o{ ShortageItem : "item"
    ProductionOrder ||--o{ MaterialExchange : "fromOrder"
    ProductionOrder ||--o{ MaterialExchange : "toOrder"
    Item ||--o{ MaterialExchange : "item"
    InventoryUnit |o--o{ MaterialExchange : "inventoryUnit"
    Prif {
        String id PK
        String factoryId FK
        String prifNo
        String projectId FK
        String jobNo
        String title
        String masterPlannerId FK
        DateTime scheduledAt
        DateTime edcSteelParts
        DateTime etaPurchased
        DateTime requiredDate
        Int priority
        PrifStatus status
        String oracleRef
        String notes
    }
    ProductionPackageItem {
        String id PK
        String productionOrderId FK
        PackageItemType type
        String title
        String documentRevisionId FK
        String revision
        PackageItemStatus status
        Boolean isMandatory
        DateTime checkedAt
        String reviewedById FK
        DateTime reviewedAt
        String comment
    }
    MaterialRequest {
        String id PK
        String factoryId FK
        String mrNo
        String productionOrderId FK
        String copperWorkOrderId FK
        WarehouseType warehouse
        MaterialRequestStatus status
        DateTime neededBy
        String confirmedById FK
        DateTime confirmedAt
        String note
    }
    MaterialRequestLine {
        String id PK
        String requestId FK
        String itemId FK
        Decimal requiredQty
        Availability availability
        Decimal confirmedQty
        Decimal reservedQty
        String storageLocation
        String updatedById FK
    }
    ShortageItem {
        String id PK
        String factoryId FK
        String productionOrderId FK
        String copperWorkOrderId FK
        String requestLineId FK
        String itemId FK
        WarehouseType warehouse
        Decimal requiredQty
        Decimal availableQty
        Decimal shortQty
        ReplenishmentType replenishment
        String replenishmentRef
        DateTime eta
        ShortageStatus status
        String ownerId FK
    }
    MaterialExchange {
        String id PK
        String factoryId FK
        String exchangeNo
        String fromOrderId FK
        String toOrderId FK
        String itemId FK
        String inventoryUnitId FK
        Decimal quantity
        String reason
        RequestStatus status
        String requestedById FK
        String approvedById FK
        DateTime approvedAt
    }
```

## Prif

Table `prifs`. Production Requirement Information Form scheduled by the Master Planner with EDC for steel parts and ETA for purchased materials (PP-01).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| prifNo | String | required |  |
| projectId | String | FK → Project |  |
| jobNo | String | required |  |
| title | String | required |  |
| masterPlannerId | String | FK → User |  |
| scheduledAt | DateTime |  |  |
| edcSteelParts | DateTime |  |  |
| etaPurchased | DateTime |  |  |
| requiredDate | DateTime |  |  |
| priority | Int | default 3, required |  |
| status | PrifStatus | default DRAFT, required |  |
| oracleRef | String |  |  |
| notes | String |  |  |
| *unique* | | factoryId, prifNo | |

## ProductionPackageItem

Table `production_package_items`. Document of the production package with its revision check and the supervisor review (PP-02, PP-03).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| productionOrderId | String | FK → ProductionOrder, required |  |
| type | PackageItemType | required |  |
| title | String | required |  |
| documentRevisionId | String | FK → DocumentRevision |  |
| revision | String |  |  |
| status | PackageItemStatus | default PRESENT, required |  |
| isMandatory | Boolean | default true, required |  |
| checkedAt | DateTime |  |  |
| reviewedById | String | FK → User |  |
| reviewedAt | DateTime |  |  |
| comment | String |  |  |

## MaterialRequest

Table `material_requests`. Material request issued by MES to the Steel or Material warehouse from the BOM (PP-04).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| mrNo | String | required |  |
| productionOrderId | String | FK → ProductionOrder |  |
| copperWorkOrderId | String | FK → CopperWorkOrder |  |
| warehouse | WarehouseType | required |  |
| status | MaterialRequestStatus | default ISSUED, required |  |
| neededBy | DateTime |  |  |
| confirmedById | String | FK → User |  |
| confirmedAt | DateTime |  |  |
| note | String |  |  |
| *unique* | | factoryId, mrNo | |

## MaterialRequestLine

Table `material_request_lines`. Requested material with availability and confirmed, reserved quantity (PP-05..PP-08).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| requestId | String | FK → MaterialRequest, required |  |
| itemId | String | FK → Item, required |  |
| requiredQty | Decimal | required |  |
| availability | Availability | default PENDING, required |  |
| confirmedQty | Decimal |  |  |
| reservedQty | Decimal |  |  |
| storageLocation | String |  |  |
| updatedById | String | FK → User |  |

## ShortageItem

Table `shortage_items`. Line of the Short Material Report with the replenishment action and ETA (PP-09, PP-10, UC-048).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| productionOrderId | String | FK → ProductionOrder |  |
| copperWorkOrderId | String | FK → CopperWorkOrder |  |
| requestLineId | String | FK → MaterialRequestLine |  |
| itemId | String | FK → Item, required |  |
| warehouse | WarehouseType | required |  |
| requiredQty | Decimal | required |  |
| availableQty | Decimal | required |  |
| shortQty | Decimal | required |  |
| replenishment | ReplenishmentType | default NONE, required |  |
| replenishmentRef | String |  | Kanban WO or PR number |
| eta | DateTime |  |  |
| status | ShortageStatus | default OPEN, required |  |
| ownerId | String | FK → User |  |
| resolvedAt | DateTime |  |  |
| note | String |  |  |

## MaterialExchange

Table `material_exchanges`. Material moved from one production order to another through material planning (Q34).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| exchangeNo | String | required |  |
| fromOrderId | String | FK → ProductionOrder, required |  |
| toOrderId | String | FK → ProductionOrder, required |  |
| itemId | String | FK → Item, required |  |
| inventoryUnitId | String | FK → InventoryUnit |  |
| quantity | Decimal | required |  |
| reason | String | required |  |
| status | RequestStatus | default REQUESTED, required |  |
| requestedById | String | FK → User |  |
| approvedById | String | FK → User |  |
| approvedAt | DateTime |  |  |
| *unique* | | factoryId, exchangeNo | |
