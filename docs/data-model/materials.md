# 7. Materials and inventory

Locations, goods receipts, serial and lot inventory units, supplier certificates, kits and the material transaction ledger posted to Oracle.

```mermaid
erDiagram
    Area |o--o{ InventoryLocation : "area"
    Item ||--o{ StockLevel : "item"
    InventoryLocation |o--o{ StockLevel : "location"
    IntegrationMessage |o--o{ StockLevel : "integrationMessage"
    PurchaseOrder ||--o{ GoodsReceipt : "purchaseOrder"
    GoodsReceipt ||--o{ GoodsReceiptLine : "receipt"
    PurchaseOrderLine ||--o{ GoodsReceiptLine : "poLine"
    Item ||--o{ GoodsReceiptLine : "item"
    InventoryLocation |o--o{ GoodsReceiptLine : "location"
    Item ||--o{ InventoryUnit : "item"
    InventoryLocation |o--o{ InventoryUnit : "location"
    GoodsReceiptLine |o--o{ InventoryUnit : "receiptLine"
    Supplier |o--o{ InventoryUnit : "supplier"
    InventoryUnit |o--o{ InventoryUnit : "parentLot"
    Attachment |o--o{ Certificate : "attachment"
    Supplier |o--o{ Certificate : "supplier"
    InventoryUnit ||--o{ InventoryUnitCertificate : "inventoryUnit"
    Certificate ||--o{ InventoryUnitCertificate : "certificate"
    ProductionOrder ||--o{ Kit : "productionOrder"
    PanelUnit |o--o{ Kit : "panel"
    InventoryLocation |o--o{ Kit : "location"
    Kit ||--o{ KitLine : "kit"
    Item ||--o{ KitLine : "item"
    DesignBomLine |o--o{ KitLine : "designBomLine"
    KitLine ||--o{ KitLineUnit : "kitLine"
    InventoryUnit ||--o{ KitLineUnit : "inventoryUnit"
    Item ||--o{ MaterialTransaction : "item"
    InventoryUnit |o--o{ MaterialTransaction : "inventoryUnit"
    InventoryLocation |o--o{ MaterialTransaction : "fromLocation"
    InventoryLocation |o--o{ MaterialTransaction : "toLocation"
    ProductionOrder |o--o{ MaterialTransaction : "productionOrder"
    PanelUnit |o--o{ MaterialTransaction : "panel"
    IntegrationMessage |o--o{ MaterialTransaction : "integrationMessage"
    InventoryLocation {
        String id PK
        String factoryId FK
        String code
        String name
        LocationType type
        String areaId FK
        String oracleSubinventory
        String oracleLocator
        Boolean isActive
    }
    StockLevel {
        String id PK
        String factoryId FK
        String itemId FK
        String locationCode
        String locationId FK
        WarehouseType warehouse
        Decimal quantity
        DateTime asOf
        IntegrationSystem source
        String integrationMessageId FK
    }
    GoodsReceipt {
        String id PK
        String factoryId FK
        String grnNo
        String purchaseOrderId FK
        DateTime receivedAt
        String receivedById FK
        String deliveryNote
        String oracleReceiptId
    }
    GoodsReceiptLine {
        String id PK
        String receiptId FK
        String poLineId FK
        String itemId FK
        Decimal quantity
        IqcStatus iqcStatus
        String locationId FK
    }
    InventoryUnit {
        String id PK
        String factoryId FK
        String itemId FK
        String serialNo
        String lotNo
        Decimal quantity
        Decimal remainingQty
        InventoryUnitStatus status
        IqcStatus iqcStatus
        String locationId FK
        String receiptLineId FK
        String supplierId FK
        String parentLotId FK
        DateTime mfgDate
        DateTime expiryDate
    }
    Certificate {
        String id PK
        String factoryId FK
        CertificateType type
        String certNo
        String issuer
        DateTime issuedAt
        String attachmentId FK
        String supplierId FK
    }
    InventoryUnitCertificate {
        String id PK
        String inventoryUnitId FK
        String certificateId FK
    }
    Kit {
        String id PK
        String factoryId FK
        String kitNo
        String productionOrderId FK
        String panelId FK
        Int forOpNo
        KitStatus status
        String locationId FK
        String preparedById FK
        DateTime completedAt
        DateTime issuedAt
    }
    KitLine {
        String id PK
        String kitId FK
        String itemId FK
        String designBomLineId FK
        Decimal requiredQty
        Decimal pickedQty
        Boolean isShort
        DateTime expectedDate
        String note
    }
    KitLineUnit {
        String id PK
        String kitLineId FK
        String inventoryUnitId FK
        Decimal quantity
    }
    MaterialTransaction {
        String id PK
        String factoryId FK
        TxnType type
        String itemId FK
        String inventoryUnitId FK
        Decimal quantity
        String fromLocationId FK
        String toLocationId FK
        String productionOrderId FK
        String panelId FK
        String reference
        PostingStatus postingStatus
        String integrationMessageId FK
        String performedById FK
        String idempotencyKey UK
    }
```

## InventoryLocation

Table `inventory_locations`. Stock location (warehouse bin, quarantine, kit area, line side, WIP, FG, shipping).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| code | String | required |  |
| name | String | required |  |
| type | LocationType | required |  |
| areaId | String | FK → Area |  |
| oracleSubinventory | String |  |  |
| oracleLocator | String |  |  |
| isActive | Boolean | default true, required |  |
| *unique* | | factoryId, code | |

## StockLevel

Table `stock_levels`. On-hand quantity of an item at an ERP stock location, from the last stock snapshot the ERP sent. A suggestion for the warehouse confirmation (PP-05), never a reservation.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| itemId | String | FK → Item, required |  |
| locationCode | String | required | ERP subinventory / locator / bin as the ERP names it |
| locationId | String | FK → InventoryLocation |  |
| warehouse | WarehouseType |  |  |
| quantity | Decimal | required |  |
| asOf | DateTime | required | time of the ERP snapshot |
| source | IntegrationSystem | required |  |
| integrationMessageId | String | FK → IntegrationMessage |  |
| *unique* | | factoryId, itemId, locationCode | |

## GoodsReceipt

Table `goods_receipts`. Receipt against a PO (Oracle GRN mirrored, MES adds serials and certificates).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| grnNo | String | required |  |
| purchaseOrderId | String | FK → PurchaseOrder, required |  |
| receivedAt | DateTime | default now, required |  |
| receivedById | String | FK → User |  |
| deliveryNote | String |  |  |
| oracleReceiptId | String |  |  |
| *unique* | | factoryId, grnNo | |

## GoodsReceiptLine

Table `goods_receipt_lines`. Receipt line; IQC status gates use.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| receiptId | String | FK → GoodsReceipt, required |  |
| poLineId | String | FK → PurchaseOrderLine, required |  |
| itemId | String | FK → Item, required |  |
| quantity | Decimal | required |  |
| iqcStatus | IqcStatus | default NOT_REQUIRED, required |  |
| locationId | String | FK → InventoryLocation |  |

## InventoryUnit

Table `inventory_units`. A serial-tracked device or a lot (busbar lot, copper lot) with status, location and IQC.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| itemId | String | FK → Item, required |  |
| serialNo | String |  | for SERIAL items |
| lotNo | String |  | for LOT items |
| quantity | Decimal | default 1, required |  |
| remainingQty | Decimal | default 1, required |  |
| status | InventoryUnitStatus | default QUARANTINE, required |  |
| iqcStatus | IqcStatus | default PENDING, required |  |
| locationId | String | FK → InventoryLocation |  |
| receiptLineId | String | FK → GoodsReceiptLine |  |
| supplierId | String | FK → Supplier |  |
| parentLotId | String | FK → InventoryUnit | lot this unit was cut from |
| mfgDate | DateTime |  |  |
| expiryDate | DateTime |  |  |
| labelData | Json |  | parsed supplier label |
| printedLabel | Boolean | default false, required |  |
| heatNo | String |  | copper heat number |
| lengthMm | Float |  | copper bar length (Q14) |
| tagPrintedAt | DateTime |  | unique tag printed by the warehouse (Q9) |
| tagPrintedById | String | FK → User |  |
| *unique* | | factoryId, itemId, serialNo | |
| *unique* | | factoryId, itemId, lotNo | |

## Certificate

Table `certificates`. Supplier certificate (CoC, mill certificate, routine test report).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| type | CertificateType | required |  |
| certNo | String |  |  |
| issuer | String |  |  |
| issuedAt | DateTime |  |  |
| attachmentId | String | FK → Attachment |  |
| supplierId | String | FK → Supplier |  |

## InventoryUnitCertificate

Table `inventory_unit_certificates`. Certificate covering a serial or lot.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| inventoryUnitId | String | FK → InventoryUnit, required |  |
| certificateId | String | FK → Certificate, required |  |
| *unique* | | inventoryUnitId, certificateId | |

## Kit

Table `kits`. Kit of materials for a panel or order, staged for an operation.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| kitNo | String | required |  |
| productionOrderId | String | FK → ProductionOrder, required |  |
| panelId | String | FK → PanelUnit |  |
| forOpNo | Int |  |  |
| status | KitStatus | default PLANNED, required |  |
| locationId | String | FK → InventoryLocation |  |
| preparedById | String | FK → User |  |
| completedAt | DateTime |  |  |
| issuedAt | DateTime |  |  |
| *unique* | | factoryId, kitNo | |

## KitLine

Table `kit_lines`. Required and picked quantity per item; shortages drive the release gate.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| kitId | String | FK → Kit, required |  |
| itemId | String | FK → Item, required |  |
| designBomLineId | String | FK → DesignBomLine |  |
| requiredQty | Decimal | required |  |
| pickedQty | Decimal | default 0, required |  |
| isShort | Boolean | default false, required |  |
| expectedDate | DateTime |  |  |
| note | String |  |  |

## KitLineUnit

Table `kit_line_units`. Which serial or lot was picked into a kit line.

| Field | Type | Rules | Meaning |
|---|---|---|---|
| kitLineId | String | FK → KitLine, required |  |
| inventoryUnitId | String | FK → InventoryUnit, required |  |
| quantity | Decimal | default 1, required |  |
| *unique* | | kitLineId, inventoryUnitId | |

## MaterialTransaction

Table `material_transactions`. Inventory ledger line; posted to Oracle with idempotency (DT-10).

| Field | Type | Rules | Meaning |
|---|---|---|---|
| factoryId | String | FK → Factory, required |  |
| type | TxnType | required |  |
| itemId | String | FK → Item, required |  |
| inventoryUnitId | String | FK → InventoryUnit |  |
| quantity | Decimal | required |  |
| fromLocationId | String | FK → InventoryLocation |  |
| toLocationId | String | FK → InventoryLocation |  |
| productionOrderId | String | FK → ProductionOrder |  |
| panelId | String | FK → PanelUnit |  |
| reference | String |  |  |
| postingStatus | PostingStatus | default PENDING, required |  |
| integrationMessageId | String | FK → IntegrationMessage |  |
| performedById | String | FK → User |  |
| idempotencyKey | String | unique, required |  |
