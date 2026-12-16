# 3. Items, partners and orders

Items and their tracking policy, manufacturers, suppliers and the approved vendor list, customers, projects, sales and purchase orders (Oracle-mastered).

```mermaid
erDiagram
    ItemClass |o--o{ Item : "itemClass"
    Uom ||--o{ Item : "uom"
    Manufacturer |o--o{ Item : "manufacturer"
    Item ||--o{ ItemAlternate : "item"
    Item ||--o{ ItemAlternate : "alternate"
    Supplier ||--o{ ApprovedVendor : "supplier"
    Item |o--o{ ApprovedVendor : "item"
    ItemClass |o--o{ ApprovedVendor : "itemClass"
    Manufacturer |o--o{ ApprovedVendor : "manufacturer"
    Customer |o--o{ ApprovedVendor : "customer"
    Customer ||--o{ Project : "customer"
    Project ||--o{ SalesOrder : "project"
    SalesOrder ||--o{ SalesOrderLine : "salesOrder"
    Item |o--o{ SalesOrderLine : "item"
    ProductFamily |o--o{ SalesOrderLine : "family"
    Supplier ||--o{ PurchaseOrder : "supplier"
    Project |o--o{ PurchaseOrder : "project"
    PurchaseOrder ||--o{ PurchaseOrderLine : "purchaseOrder"
    Item ||--o{ PurchaseOrderLine : "item"
    Uom {
        String id PK
        String code UK
        String name
        String nameAr
    }
    ItemClass {
        String id PK
        String factoryId FK
        String code
        String name
        String nameAr
        TrackingPolicy tracking
        Criticality criticality
        Boolean iqcRequired
        Boolean scanToVerify
    }
    Manufacturer {
        String id PK
        String code UK
        String name
    }
    Item {
        String id PK
        String factoryId FK
        String itemNo
        String description
        String descriptionAr
        String itemClassId FK
        String uomId FK
        String manufacturerId FK
        String mpn
        TrackingPolicy tracking
        Criticality criticality
        Float ratingA
        Float ratingV
        Int poles
        Float breakingKa
    }
    ItemAlternate {
        String id PK
        String itemId FK
        String alternateId FK
        String approvedById FK
        String note
    }
    Supplier {
        String id PK
        String factoryId FK
        String code
        String name
        String nameAr
        String country
        Float rating
        String oracleId
        Boolean isActive
    }
    ApprovedVendor {
        String id PK
        String factoryId FK
        String supplierId FK
        String itemId FK
        String itemClassId FK
        String manufacturerId FK
        String customerId FK
        DateTime validFrom
        DateTime validTo
    }
    Customer {
        String id PK
        String factoryId FK
        String code
        String name
        String nameAr
        String country
        String specRef
        Boolean portalAccess
        String oracleId
    }
    Project {
        String id PK
        String factoryId FK
        String customerId FK
        String code
        String name
        String nameAr
        String endUser
        String consultant
        String siteLocation
        ProjectStatus status
        Boolean penaltyClause
        Boolean fatRequired
        Boolean witnessRequired
        String dossierTemplate
        String oracleId
    }
    SalesOrder {
        String id PK
        String factoryId FK
        String projectId FK
        String orderNo
        String customerPo
        DateTime orderDate
        DateTime promisedDate
        SalesOrderStatus status
        String oracleId
    }
    SalesOrderLine {
        String id PK
        String salesOrderId FK
        Int lineNo
        String itemId FK
        String tag
        String description
        String familyId FK
        Int quantity
        Int ratedCurrentA
        Float shortCircuitKa
        String ipRating
        String formOfSeparation
        String standard
        DateTime requiredDate
    }
    PurchaseOrder {
        String id PK
        String factoryId FK
        String supplierId FK
        String poNo
        DateTime orderDate
        PurchaseOrderStatus status
        String projectId FK
        String oracleId
    }
    PurchaseOrderLine {
        String id PK
        String purchaseOrderId FK
        Int lineNo
        String itemId FK
        Decimal quantity
        Decimal receivedQty
        DateTime promisedDate
        String oracleId
    }
```

## Uom

Table `uoms`. Unit of measure.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| code | String | unique, required |  |
| name | String | required |  |
| nameAr | String |  |  |

## ItemClass

Table `item_classes`. Item class with default tracking policy and IQC rule (e.g. BREAKER, CT, BUSBAR_CU, TERMINAL).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| name | String | required |  |
| nameAr | String |  |  |
| tracking | TrackingPolicy | default NONE, required |  |
| criticality | Criticality | default MINOR, required |  |
| iqcRequired | Boolean | default false, required |  |
| scanToVerify | Boolean | default false, required | must be scanned before install |
| *unique* | | factoryId, code | |

## Manufacturer

Table `manufacturers`. Device manufacturer (ABB, Schneider, Siemens, ...).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| code | String | unique, required |  |
| name | String | required |  |

## Item

Table `items`. A part or material. Mastered in Oracle; MES adds tracking and verification attributes.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| itemNo | String | required |  |
| description | String | required |  |
| descriptionAr | String |  |  |
| itemClassId | String | FK → ItemClass |  |
| uomId | String | FK → Uom, required |  |
| manufacturerId | String | FK → Manufacturer |  |
| mpn | String |  | manufacturer part number |
| tracking | TrackingPolicy | default NONE, required |  |
| criticality | Criticality | default MINOR, required |  |
| ratingA | Float |  | rated current |
| ratingV | Float |  |  |
| poles | Int |  |  |
| breakingKa | Float |  |  |
| attributes | Json | default "{}", required |  |
| barcodePattern | String |  | regex for supplier labels |
| shelfLifeDays | Int |  |  |
| oracleId | String |  |  |
| source | SourceSystem | default ORACLE, required |  |
| isActive | Boolean | default true, required |  |
| *unique* | | factoryId, itemNo | |

## ItemAlternate

Table `item_alternates`. Approved alternate for an item (scan of the alternate is accepted).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| itemId | String | FK → Item, required |  |
| alternateId | String | FK → Item, required |  |
| approvedById | String | FK → User |  |
| note | String |  |  |
| *unique* | | itemId, alternateId | |

## Supplier

Table `suppliers`. Supplier from Oracle.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| name | String | required |  |
| nameAr | String |  |  |
| country | String |  |  |
| rating | Float |  |  |
| oracleId | String |  |  |
| isActive | Boolean | default true, required |  |
| *unique* | | factoryId, code | |

## ApprovedVendor

Table `approved_vendors`. Approved vendor list per item or item class; customer-specific AVLs allowed.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| supplierId | String | FK → Supplier, required |  |
| itemId | String | FK → Item |  |
| itemClassId | String | FK → ItemClass |  |
| manufacturerId | String | FK → Manufacturer |  |
| customerId | String | FK → Customer | customer-specific AVL |
| validFrom | DateTime |  |  |
| validTo | DateTime |  |  |

## Customer

Table `customers`. Customer (utility, EPC, giga-project owner).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| name | String | required |  |
| nameAr | String |  |  |
| country | String |  |  |
| specRef | String |  | customer specification set |
| portalAccess | Boolean | default false, required |  |
| oracleId | String |  |  |
| *unique* | | factoryId, code | |

## Project

Table `projects`. Customer project (e.g. P-2618 Substation Dammam).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| customerId | String | FK → Customer, required |  |
| code | String | required |  |
| name | String | required |  |
| nameAr | String |  |  |
| endUser | String |  |  |
| consultant | String |  |  |
| siteLocation | String |  |  |
| status | ProjectStatus | default ACTIVE, required |  |
| penaltyClause | Boolean | default false, required |  |
| fatRequired | Boolean | default true, required |  |
| witnessRequired | Boolean | default false, required |  |
| dossierTemplate | String |  |  |
| oracleId | String |  |  |
| *unique* | | factoryId, code | |

## SalesOrder

Table `sales_orders`. Sales order from Oracle OM.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| projectId | String | FK → Project, required |  |
| orderNo | String | required |  |
| customerPo | String |  |  |
| orderDate | DateTime | required |  |
| promisedDate | DateTime |  |  |
| status | SalesOrderStatus | default OPEN, required |  |
| oracleId | String |  |  |
| *unique* | | factoryId, orderNo | |

## SalesOrderLine

Table `sales_order_lines`. One panel type on a sales order (e.g. MDB-03 x 3).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| salesOrderId | String | FK → SalesOrder, required |  |
| lineNo | Int | required |  |
| itemId | String | FK → Item |  |
| tag | String | required | customer tag, e.g. MDB-03 |
| description | String |  |  |
| familyId | String | FK → ProductFamily |  |
| quantity | Int | required |  |
| ratedCurrentA | Int |  |  |
| shortCircuitKa | Float |  |  |
| ipRating | String |  |  |
| formOfSeparation | String |  |  |
| standard | String |  | IEC 61439-2, IEC 62271-200 |
| requiredDate | DateTime |  |  |
| *unique* | | salesOrderId, lineNo | |

## PurchaseOrder

Table `purchase_orders`. Purchase order from Oracle PO.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| supplierId | String | FK → Supplier, required |  |
| poNo | String | required |  |
| orderDate | DateTime | required |  |
| status | PurchaseOrderStatus | default OPEN, required |  |
| projectId | String | FK → Project |  |
| oracleId | String |  |  |
| *unique* | | factoryId, poNo | |

## PurchaseOrderLine

Table `purchase_order_lines`. PO line with expected date.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| purchaseOrderId | String | FK → PurchaseOrder, required |  |
| lineNo | Int | required |  |
| itemId | String | FK → Item, required |  |
| quantity | Decimal | required |  |
| receivedQty | Decimal | default 0, required |  |
| promisedDate | DateTime |  |  |
| oracleId | String |  |  |
| *unique* | | purchaseOrderId, lineNo | |
