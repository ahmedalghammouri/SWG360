# SWG360 data model

177 entities and 114 enumerations in 17 domains, generated from `tools/datamodel/model.py`.
PostgreSQL 16 through Prisma. Every transactional table carries `factoryId` (tenant key, ISA-95 site).

| # | Domain | Entities | What it holds |
|---|---|---|---|
| 1 | [1. Platform, plant model and security](platform.md) | 15 | Enterprise, factories (sites on the map), areas and bays, stations, users, roles, permissions, sessions, audit, notifications, files, e-signatures. |
| 2 | [2. Workforce](workforce.md) | 11 | Employees, teams, shifts, attendance, skills and qualifications that gate who may perform an operation. |
| 3 | [3. Items, partners and orders](master.md) | 13 | Items and their tracking policy, manufacturers, suppliers and the approved vendor list, customers, projects, sales and purchase orders (Oracle-mastered). |
| 4 | [4. Engineering, documents and change](engineering.md) | 12 | Controlled documents and revisions, customer approval codes, CAD imports, design BOM and wire lists, ECNs with effectivity, technical queries and transmittals. |
| 5 | [5. Manufacturing configuration](config.md) | 17 | Product families, stages, routing templates, checkpoint definitions and matrix, ITPs, digital forms, reason and defect codes, tools and instruments with calibration. |
| 6 | [6. Production execution](production.md) | 15 | Production orders, panel units (the digital identity), the electronic traveler of operations, assignments, labour time, andon, holds, handovers, panel location. |
| 7 | [7. Materials and inventory](materials.md) | 11 | Locations, goods receipts, serial and lot inventory units, supplier certificates, kits and the material transaction ledger posted to Oracle. |
| 8 | [8. Execution records and genealogy](records.md) | 9 | Installed components, scan-to-verify events, checkpoint results, torque and wiring records, tool use and the materialised genealogy graph. |
| 9 | [9. Quality](quality.md) | 8 | Inspections and results, NCRs with disposition, rework orders, deviations and concessions, CAPA and corrective actions. |
| 10 | [10. Test, FAT, data book and dispatch](test.md) | 17 | IEC 61439 / 62271 test plans, runs and results, certificates, FAT and punch lists, the manufacturing data book, digital passport, shipments and dispatch scans. |
| 11 | [11. Safety (HSE)](safety.md) | 13 | Permits to work, approvals, LOTO isolations, toolbox talks, PPE checks, observations, incidents and restricted zones. |
| 12 | [12. AI vision and safety cameras](ai.md) | 6 | Cameras and zones, vision models, vision inspections and findings, safety alerts with escalation. |
| 13 | [13. Privacy, integration and digital twin](governance.md) | 11 | PDPL records of processing, retention policies and legal holds, the integration outbox and inbox for Oracle and CAD, and the optional digital-twin scene. |
| 14 | [14. Production preparation and material readiness](prep.md) | 6 | PRIF from the Master Planner, the production package review, material requests to the Steel and Material warehouses, the Short Material Report with replenishment and ETA, and material exchange between orders (PP-01..PP-11). |
| 15 | [15. Copper and busbar shop](copper.md) | 6 | Copper work orders per item number, fabrication operations (CNC, cut, punch, bend, grind, tap, mill, finish), heat and batch traceability, outsourcing to the Steel Center, gate passes, scrap and chemical waste (CS-01..CS-24, UC-045..UC-060). |
| 16 | [16. Machines, downtime and maintenance](equipment.md) | 3 | Production machines with ideal cycle time, downtime events (planned, unplanned, breakdown) and preventive maintenance used by OEE and the Copper KPIs. |
| 17 | [17. KPIs and analytics](analytics.md) | 4 | The client KPI catalogue (definition, formula, target, owner, dashboard), computed KPI snapshots per period, and the conversations of the AI assistant. |

## Enumerations

| Enum | Values |
|---|---|
| UserRole | SUPER_ADMIN, FACTORY_ADMIN, PLANT_MANAGER, PRODUCTION_MANAGER, PRODUCTION_SUPERVISOR, PLANNER, DESIGN_ENGINEER, QUALITY_MANAGER, QC_INSPECTOR, TEST_ENGINEER, STOREKEEPER, HSE_OFFICER, LOGISTICS, OPERATOR, VIEWER, MASTER_PLANNER, MATERIAL_PLANNER, DEPARTMENT_LEADER, QUALITY_SUPERVISOR, QUALITY_ENGINEER, WAREHOUSE_COORDINATOR, MANAGEMENT |
| AreaType | STORES, MECHANICAL, ELECTRICAL, FINAL_ASSEMBLY, BUSBAR, COPPER, PLATING, HV_TEST, FAT, DISPATCH, OFFICE, UTILITY |
| StationType | RECEIVING, KITTING, MECHANICAL, BUSBAR, DEVICE_MOUNTING, WIRING, INSPECTION, TEST, FAT, PACKING, DISPATCH |
| NotificationType | ALARM, PRODUCTION, QUALITY, MATERIALS, SAFETY, ENGINEERING, TEST, SYSTEM, INFO |
| NotificationCategory | ALARM, PRODUCTION, QUALITY, MATERIALS, SAFETY, ENGINEERING, TEST, SYSTEM |
| NotificationSeverity | INFO, SUCCESS, WARNING, ERROR, CRITICAL |
| AlarmSeverity | CRITICAL, HIGH, MEDIUM, LOW, INFO |
| SignatureMeaning | PERFORMED, VERIFIED, APPROVED, WITNESSED, RELEASED, REJECTED |
| EmploymentType | PERMANENT, CONTRACT, AGENCY, TRAINEE |
| AttendanceSource | TIME_ATTENDANCE, MANUAL, MES_LOGIN |
| TrackingPolicy | NONE, LOT, SERIAL |
| Criticality | CRITICAL, MAJOR, MINOR |
| SourceSystem | ORACLE, CAD, MES, MANUAL |
| ProjectStatus | TENDER, ACTIVE, ON_HOLD, CLOSED, CANCELLED |
| SalesOrderStatus | OPEN, IN_PROGRESS, CLOSED, CANCELLED |
| PurchaseOrderStatus | OPEN, PARTIAL, RECEIVED, CLOSED, CANCELLED |
| DocType | SLD, GA, SCHEMATIC, TERMINAL_DIAGRAM, WIRE_LIST, BOM, ITP, WORK_INSTRUCTION, DATASHEET, TEST_PROCEDURE, MANUAL, CERTIFICATE, OTHER |
| EvidenceKind | PHOTO, FILE |
| RevisionStatus | DRAFT, IN_REVIEW, APPROVED, AFC, SUPERSEDED, REJECTED |
| ApprovalDecision | PENDING, APPROVED, REJECTED, COMMENTED |
| CustomerCode | CODE_1, CODE_2, CODE_3, CODE_4 |
| CadTool | EPLAN_P8, EPLAN_PRO_PANEL, AUTOCAD_ELECTRICAL, AUTOCAD, OTHER |
| ImportStatus | UPLOADED, VALIDATED, FAILED, APPLIED, REJECTED |
| EcnStatus | DRAFT, IMPACT_REVIEW, APPROVED, IMPLEMENTED, CANCELLED |
| EcnDisposition | NOT_STARTED_ONLY, REWORK, USE_AS_IS, SCRAP_REPLACE |
| TqStatus | OPEN, ANSWERED, CLOSED, CANCELLED |
| TransmittalDirection | TO_CUSTOMER, FROM_CUSTOMER, TO_SUPPLIER, FROM_SUPPLIER |
| CheckpointType | SCAN_VERIFY, TORQUE, MEASUREMENT, VISUAL, PHOTO, CHECKLIST, SIGNATURE, VISION |
| ItpPointType | HOLD, WITNESS, REVIEW, INSPECTION |
| ReasonKind | WAITING, PAUSE, SCRAP, REWORK, DEVIATION, ANDON, OVERRIDE |
| ToolType | TORQUE_WRENCH, SMART_TORQUE_TOOL, HV_TESTER, IR_TESTER, MICRO_OHMMETER, MULTIMETER, PRIMARY_INJECTION, CRIMP_TOOL, OTHER |
| CalibrationStatus | VALID, DUE_SOON, OVERDUE, OUT_OF_SERVICE |
| ProductionOrderStatus | PLANNED, RELEASE_BLOCKED, RELEASED, IN_PROGRESS, COMPLETED, CLOSED, CANCELLED |
| PanelStatus | PLANNED, RELEASED, KITTED, IN_ASSEMBLY, INSPECTED, IN_TEST, ON_HOLD, TESTED, FAT_PASSED, RELEASED_FOR_DISPATCH, SHIPPED, SCRAPPED |
| OperationStatus | WAITING, READY, IN_PROGRESS, PAUSED, BLOCKED, COMPLETED, SKIPPED |
| DependencyType | FINISH_TO_START, START_TO_START |
| LabourType | DIRECT, INDIRECT, REWORK, WAITING |
| AndonStatus | OPEN, ACKNOWLEDGED, RESOLVED |
| HoldType | QUALITY, MATERIAL, ENGINEERING, SAFETY, CUSTOMER |
| HoldStatus | ACTIVE, RELEASED |
| HoldTarget | PANEL, PRODUCTION_ORDER, INVENTORY_UNIT, ITEM, OPERATION |
| LocationType | WAREHOUSE, QUARANTINE, KIT_AREA, LINE_SIDE, WIP, FINISHED_GOODS, SHIPPING, SCRAP |
| InventoryUnitStatus | QUARANTINE, AVAILABLE, RESERVED, ISSUED, INSTALLED, CONSUMED, ON_HOLD, REJECTED, RETURNED, SCRAPPED |
| IqcStatus | NOT_REQUIRED, PENDING, PASSED, FAILED, CONCESSION |
| CertificateType | COC, MILL_CERT, TEST_REPORT, CALIBRATION, TYPE_TEST, OTHER |
| KitStatus | PLANNED, PICKING, SHORT, COMPLETE, ISSUED |
| TxnType | RECEIPT, ISSUE_TO_WIP, RETURN_FROM_WIP, TRANSFER, ADJUSTMENT, SCRAP, COMPLETION, SHIPMENT |
| PostingStatus | NOT_REQUIRED, PENDING, SENT, CONFIRMED, FAILED |
| ScanResult | ACCEPTED, REJECTED |
| ScanRejectReason | WRONG_ITEM, WRONG_RATING, UNKNOWN_SERIAL, NOT_IN_KIT, ALREADY_INSTALLED, ON_HOLD, IQC_PENDING, NOT_RELEASED, EXPIRED_CERT |
| CheckResult | PENDING, PASS, FAIL, NA |
| GenealogyNodeType | PANEL, INVENTORY_UNIT, ITEM, PRODUCTION_ORDER, DOCUMENT_REVISION, TEST_RUN, NCR, OPERATION, SHIPMENT |
| InspectionType | IQC, IPQC, FINAL, PRE_FAT, AUDIT, INTEGRATED, COPPER, SELF, RETURN |
| NcrSource | IQC, IN_PROCESS, TEST, FAT, CUSTOMER, SUPPLIER, VISION, AUDIT |
| NcrSeverity | MINOR, MAJOR, CRITICAL |
| NcrStatus | OPEN, UNDER_REVIEW, DISPOSITIONED, IN_REWORK, VERIFICATION, CLOSED, CANCELLED |
| NcrDisposition | USE_AS_IS, REWORK, REPAIR, RETURN_TO_VENDOR, SCRAP, CONCESSION |
| DeviationStatus | REQUESTED, APPROVED, REJECTED, EXPIRED |
| CapaStatus | OPEN, ROOT_CAUSE, ACTION, VERIFICATION, CLOSED |
| ActionStatus | OPEN, IN_PROGRESS, DONE, VERIFIED, CANCELLED |
| TestType | ROUTINE_61439, ROUTINE_62271, FUNCTIONAL, PROTECTION, FAT |
| TestRunStatus | PLANNED, IN_PROGRESS, PASSED, FAILED, ABORTED |
| FatStatus | SCHEDULED, IN_PROGRESS, PASSED, PASSED_WITH_PUNCH, FAILED |
| PunchStatus | OPEN, ACTION_DONE, VERIFIED, CLOSED, REOPENED |
| DossierStatus | OPEN, COMPLETE, RELEASED, ARCHIVED, SUPERSEDED |
| SectionStatus | MISSING, PARTIAL, COMPLETE, NOT_APPLICABLE |
| ShipmentStatus | PLANNED, PACKING, READY, DISPATCHED, DELIVERED |
| PermitType | HV_TEST, ELECTRICAL_ISOLATION, HOT_WORK, WORK_AT_HEIGHT, LIFTING, CONFINED_SPACE, GENERAL |
| PermitStatus | DRAFT, REQUESTED, APPROVED, ACTIVE, SUSPENDED, CLOSED, CANCELLED, EXPIRED |
| IsolationStatus | PLANNED, APPLIED, VERIFIED, REMOVED |
| ObservationType | UNSAFE_ACT, UNSAFE_CONDITION, NEAR_MISS, GOOD_PRACTICE |
| IncidentSeverity | FIRST_AID, MEDICAL_TREATMENT, LOST_TIME, PROPERTY_DAMAGE, ENVIRONMENT, HIGH_POTENTIAL |
| IncidentStatus | REPORTED, INVESTIGATING, ACTIONS, CLOSED |
| CameraPurpose | SAFETY, QUALITY_VISION, SECURITY |
| VisionVerdict | PASS, REVIEW, FAIL |
| AlertType | ZONE_INTRUSION, PPE_MISSING, CRANE_EXCLUSION, PERSON_DOWN, FIRE_SMOKE, OTHER |
| AlertStatus | OPEN, ACKNOWLEDGED, ESCALATED, CLOSED, FALSE_POSITIVE |
| LegalBasis | CONSENT, CONTRACT, LEGAL_OBLIGATION, VITAL_INTEREST, PUBLIC_INTEREST, LEGITIMATE_INTEREST |
| IntegrationSystem | ORACLE_EBS, ORACLE_FUSION, CAD, TEST_SET, TORQUE_TOOL, ATTENDANCE, EMAIL, GENERIC_ERP, HR |
| MessageDirection | INBOUND, OUTBOUND |
| MessageStatus | PENDING, SENT, ACKNOWLEDGED, FAILED, DEAD_LETTER |
| TwinLevel | T0, T1, T2, T3 |
| Department | PLANNING, WAREHOUSE, COPPER, MECHANICAL, ELECTRICAL, QUALITY, SHIPPING, ENGINEERING |
| OrderType | MECHANICAL, ELECTRICAL, COPPER, COMBINED, REWORK |
| PrepStatus | PENDING_PREPARATION, PACKAGE_REVIEW, PACKAGE_APPROVED, MATERIAL_REQUESTED, MATERIAL_SHORT, MATERIAL_READY, READY_FOR_PRODUCTION, ON_HOLD |
| ApprovalStatus | NOT_REQUIRED, PENDING, APPROVED, REJECTED |
| SubAssemblyKind | POWER_CELL, LV_COMPARTMENT, FRONT_LINE, BUSBAR_SET, DOOR, CT_ASSEMBLY |
| HandoverStatus | OPEN, ACKNOWLEDGED |
| ShipPrepStatus | NOT_STARTED, IN_PROGRESS, READY_FOR_SHIPMENT, RELEASED |
| PrifStatus | DRAFT, SCHEDULED, RELEASED, CLOSED |
| PackageItemType | BOM, ROUTING, PRODUCT_CONFIG, DRAWING, WORK_INSTRUCTION, QUALITY_REQUIREMENT, CTQ_LIST, WIRE_MARKER_TABLE, NAMEPLATE_SCHEDULE, TORQUE_CHECKLIST, FAT_PROCEDURE |
| PackageItemStatus | PRESENT, MISSING, OBSOLETE, APPROVED, CORRECTION_REQUESTED |
| WarehouseType | STEEL, MATERIAL, COPPER |
| MaterialRequestStatus | ISSUED, IN_REVIEW, CONFIRMED, PARTIAL, CANCELLED |
| Availability | PENDING, AVAILABLE, PARTIAL, NO_STOCK |
| ReplenishmentType | NONE, KANBAN, PURCHASE_REQUEST, TRANSFER_FROM_ORDER |
| ShortageStatus | OPEN, ACTION_ASSIGNED, CRITICAL, RESOLVED |
| RequestStatus | REQUESTED, APPROVED, REJECTED, COMPLETED, CANCELLED |
| CopperWoStatus | RECEIVED, DRAWING_CHECKED, MATERIAL_SHORT, MATERIAL_READY, IN_PROGRESS, AT_VENDOR, INSPECTION, ACCEPTED, REJECTED, PACKED, TRANSFERRED, CLOSED |
| CopperOpType | CNC_PROGRAM, CUT, PUNCH, DRILL, BEND, GRIND_DEBURR, TAP, MILL_CHAMFER, SHOT_BLAST, EPOXY_COAT, SILVER_PLATE, TIN_PLATE, CLEAN_BUFF, INSPECT, PACK, TRANSFER |
| OutsourceService | SHOT_BLAST, SHEARING, BENDING, MILLING, NOTCHING, PUNCHING, PLATING, OTHER |
| OutsourcingStatus | REQUESTED, APPROVED, DISPATCHED, RETURNED, VERIFIED, SHORTAGE, CLOSED, CANCELLED |
| ScrapKind | SCRAP, USABLE_OFFCUT, REJECTED_PIECE, EXCESS_RETURN |
| WasteType | PLATING_CHEMICAL, COATING_RESIDUE, CLEANING_SOLVENT, COPPER_DUST, OTHER |
| GatePassDirection | OUT, IN, RETURNABLE_OUT |
| MachineType | CNC_PUNCH_CUT, CNC_BEND, MANUAL_CUT, MANUAL_PUNCH, MANUAL_BEND, GRINDER, TAPPING, MILLING, PLATING_LINE, HARNESS, WIRE_CUT, CRIMP, CRANE, OTHER |
| MachineStatus | RUNNING, IDLE, DOWN, MAINTENANCE, RETIRED |
| DowntimeKind | PLANNED, UNPLANNED, BREAKDOWN |
| MaintenanceKind | PREVENTIVE, CORRECTIVE, INSPECTION |
| WiringCircuitType | CONTROL, INTERCONNECTION, CT, FIBER, CAT6, RG58, ARC_FLASH, GROUNDING, DOOR, LIGHTING, HARNESS_TOC, HARNESS_MOC, HARNESS_CT, PATCH_PANEL |
| NameplatePosition | PANEL, DOOR, COMPONENT, CT, BUSBAR |
| ShippingKitItemType | FASTENING_FORMS, PACKING_LIST, QUALITY_DOCUMENTS, SHIPPING_DOCUMENTS, CERTIFICATES, ACCESSORIES |
| KpiFrequency | DAILY, WEEKLY, MONTHLY, PER_BATCH, PER_PROJECT |
| KpiDirection | HIGHER_BETTER, LOWER_BETTER, TARGET |
