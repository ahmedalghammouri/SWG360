-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('SUPER_ADMIN', 'FACTORY_ADMIN', 'PLANT_MANAGER', 'PRODUCTION_MANAGER', 'PRODUCTION_SUPERVISOR', 'PLANNER', 'DESIGN_ENGINEER', 'QUALITY_MANAGER', 'QC_INSPECTOR', 'TEST_ENGINEER', 'STOREKEEPER', 'HSE_OFFICER', 'LOGISTICS', 'OPERATOR', 'VIEWER');

-- CreateEnum
CREATE TYPE "AreaType" AS ENUM ('STORES', 'MECHANICAL', 'ELECTRICAL', 'FINAL_ASSEMBLY', 'BUSBAR', 'COPPER', 'PLATING', 'HV_TEST', 'FAT', 'DISPATCH', 'OFFICE', 'UTILITY');

-- CreateEnum
CREATE TYPE "StationType" AS ENUM ('RECEIVING', 'KITTING', 'MECHANICAL', 'BUSBAR', 'DEVICE_MOUNTING', 'WIRING', 'INSPECTION', 'TEST', 'FAT', 'PACKING', 'DISPATCH');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('ALARM', 'PRODUCTION', 'QUALITY', 'MATERIALS', 'SAFETY', 'ENGINEERING', 'TEST', 'SYSTEM', 'INFO');

-- CreateEnum
CREATE TYPE "NotificationCategory" AS ENUM ('ALARM', 'PRODUCTION', 'QUALITY', 'MATERIALS', 'SAFETY', 'ENGINEERING', 'TEST', 'SYSTEM');

-- CreateEnum
CREATE TYPE "NotificationSeverity" AS ENUM ('INFO', 'SUCCESS', 'WARNING', 'ERROR', 'CRITICAL');

-- CreateEnum
CREATE TYPE "AlarmSeverity" AS ENUM ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO');

-- CreateEnum
CREATE TYPE "SignatureMeaning" AS ENUM ('PERFORMED', 'VERIFIED', 'APPROVED', 'WITNESSED', 'RELEASED', 'REJECTED');

-- CreateEnum
CREATE TYPE "EmploymentType" AS ENUM ('PERMANENT', 'CONTRACT', 'AGENCY', 'TRAINEE');

-- CreateEnum
CREATE TYPE "AttendanceSource" AS ENUM ('TIME_ATTENDANCE', 'MANUAL', 'MES_LOGIN');

-- CreateEnum
CREATE TYPE "TrackingPolicy" AS ENUM ('NONE', 'LOT', 'SERIAL');

-- CreateEnum
CREATE TYPE "Criticality" AS ENUM ('CRITICAL', 'MAJOR', 'MINOR');

-- CreateEnum
CREATE TYPE "SourceSystem" AS ENUM ('ORACLE', 'CAD', 'MES', 'MANUAL');

-- CreateEnum
CREATE TYPE "ProjectStatus" AS ENUM ('TENDER', 'ACTIVE', 'ON_HOLD', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SalesOrderStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PurchaseOrderStatus" AS ENUM ('OPEN', 'PARTIAL', 'RECEIVED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DocType" AS ENUM ('SLD', 'GA', 'SCHEMATIC', 'TERMINAL_DIAGRAM', 'WIRE_LIST', 'BOM', 'ITP', 'WORK_INSTRUCTION', 'DATASHEET', 'TEST_PROCEDURE', 'MANUAL', 'CERTIFICATE', 'OTHER');

-- CreateEnum
CREATE TYPE "RevisionStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'APPROVED', 'AFC', 'SUPERSEDED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ApprovalDecision" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'COMMENTED');

-- CreateEnum
CREATE TYPE "CustomerCode" AS ENUM ('CODE_1', 'CODE_2', 'CODE_3', 'CODE_4');

-- CreateEnum
CREATE TYPE "CadTool" AS ENUM ('EPLAN_P8', 'EPLAN_PRO_PANEL', 'AUTOCAD_ELECTRICAL', 'AUTOCAD', 'OTHER');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('UPLOADED', 'VALIDATED', 'FAILED', 'APPLIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "EcnStatus" AS ENUM ('DRAFT', 'IMPACT_REVIEW', 'APPROVED', 'IMPLEMENTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EcnDisposition" AS ENUM ('NOT_STARTED_ONLY', 'REWORK', 'USE_AS_IS', 'SCRAP_REPLACE');

-- CreateEnum
CREATE TYPE "TqStatus" AS ENUM ('OPEN', 'ANSWERED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TransmittalDirection" AS ENUM ('TO_CUSTOMER', 'FROM_CUSTOMER', 'TO_SUPPLIER', 'FROM_SUPPLIER');

-- CreateEnum
CREATE TYPE "CheckpointType" AS ENUM ('SCAN_VERIFY', 'TORQUE', 'MEASUREMENT', 'VISUAL', 'PHOTO', 'CHECKLIST', 'SIGNATURE', 'VISION');

-- CreateEnum
CREATE TYPE "ItpPointType" AS ENUM ('HOLD', 'WITNESS', 'REVIEW', 'INSPECTION');

-- CreateEnum
CREATE TYPE "ReasonKind" AS ENUM ('WAITING', 'PAUSE', 'SCRAP', 'REWORK', 'DEVIATION', 'ANDON', 'OVERRIDE');

-- CreateEnum
CREATE TYPE "ToolType" AS ENUM ('TORQUE_WRENCH', 'SMART_TORQUE_TOOL', 'HV_TESTER', 'IR_TESTER', 'MICRO_OHMMETER', 'MULTIMETER', 'PRIMARY_INJECTION', 'CRIMP_TOOL', 'OTHER');

-- CreateEnum
CREATE TYPE "CalibrationStatus" AS ENUM ('VALID', 'DUE_SOON', 'OVERDUE', 'OUT_OF_SERVICE');

-- CreateEnum
CREATE TYPE "ProductionOrderStatus" AS ENUM ('PLANNED', 'RELEASE_BLOCKED', 'RELEASED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PanelStatus" AS ENUM ('PLANNED', 'RELEASED', 'KITTED', 'IN_ASSEMBLY', 'IN_TEST', 'ON_HOLD', 'TESTED', 'FAT_PASSED', 'RELEASED_FOR_DISPATCH', 'SHIPPED', 'SCRAPPED');

-- CreateEnum
CREATE TYPE "OperationStatus" AS ENUM ('WAITING', 'READY', 'IN_PROGRESS', 'PAUSED', 'BLOCKED', 'COMPLETED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "DependencyType" AS ENUM ('FINISH_TO_START', 'START_TO_START');

-- CreateEnum
CREATE TYPE "LabourType" AS ENUM ('DIRECT', 'INDIRECT', 'REWORK', 'WAITING');

-- CreateEnum
CREATE TYPE "AndonStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "HoldType" AS ENUM ('QUALITY', 'MATERIAL', 'ENGINEERING', 'SAFETY', 'CUSTOMER');

-- CreateEnum
CREATE TYPE "HoldStatus" AS ENUM ('ACTIVE', 'RELEASED');

-- CreateEnum
CREATE TYPE "HoldTarget" AS ENUM ('PANEL', 'PRODUCTION_ORDER', 'INVENTORY_UNIT', 'ITEM', 'OPERATION');

-- CreateEnum
CREATE TYPE "LocationType" AS ENUM ('WAREHOUSE', 'QUARANTINE', 'KIT_AREA', 'LINE_SIDE', 'WIP', 'FINISHED_GOODS', 'SHIPPING', 'SCRAP');

-- CreateEnum
CREATE TYPE "InventoryUnitStatus" AS ENUM ('QUARANTINE', 'AVAILABLE', 'RESERVED', 'ISSUED', 'INSTALLED', 'CONSUMED', 'ON_HOLD', 'REJECTED', 'RETURNED', 'SCRAPPED');

-- CreateEnum
CREATE TYPE "IqcStatus" AS ENUM ('NOT_REQUIRED', 'PENDING', 'PASSED', 'FAILED', 'CONCESSION');

-- CreateEnum
CREATE TYPE "CertificateType" AS ENUM ('COC', 'MILL_CERT', 'TEST_REPORT', 'CALIBRATION', 'TYPE_TEST', 'OTHER');

-- CreateEnum
CREATE TYPE "KitStatus" AS ENUM ('PLANNED', 'PICKING', 'SHORT', 'COMPLETE', 'ISSUED');

-- CreateEnum
CREATE TYPE "TxnType" AS ENUM ('RECEIPT', 'ISSUE_TO_WIP', 'RETURN_FROM_WIP', 'TRANSFER', 'ADJUSTMENT', 'SCRAP', 'COMPLETION', 'SHIPMENT');

-- CreateEnum
CREATE TYPE "PostingStatus" AS ENUM ('NOT_REQUIRED', 'PENDING', 'SENT', 'CONFIRMED', 'FAILED');

-- CreateEnum
CREATE TYPE "ScanResult" AS ENUM ('ACCEPTED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ScanRejectReason" AS ENUM ('WRONG_ITEM', 'WRONG_RATING', 'UNKNOWN_SERIAL', 'NOT_IN_KIT', 'ALREADY_INSTALLED', 'ON_HOLD', 'IQC_PENDING', 'NOT_RELEASED', 'EXPIRED_CERT');

-- CreateEnum
CREATE TYPE "CheckResult" AS ENUM ('PENDING', 'PASS', 'FAIL', 'NA');

-- CreateEnum
CREATE TYPE "GenealogyNodeType" AS ENUM ('PANEL', 'INVENTORY_UNIT', 'ITEM', 'PRODUCTION_ORDER', 'DOCUMENT_REVISION', 'TEST_RUN', 'NCR', 'OPERATION', 'SHIPMENT');

-- CreateEnum
CREATE TYPE "InspectionType" AS ENUM ('IQC', 'IPQC', 'FINAL', 'PRE_FAT', 'AUDIT');

-- CreateEnum
CREATE TYPE "NcrSource" AS ENUM ('IQC', 'IN_PROCESS', 'TEST', 'FAT', 'CUSTOMER', 'SUPPLIER', 'VISION', 'AUDIT');

-- CreateEnum
CREATE TYPE "NcrSeverity" AS ENUM ('MINOR', 'MAJOR', 'CRITICAL');

-- CreateEnum
CREATE TYPE "NcrStatus" AS ENUM ('OPEN', 'UNDER_REVIEW', 'DISPOSITIONED', 'IN_REWORK', 'VERIFICATION', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "NcrDisposition" AS ENUM ('USE_AS_IS', 'REWORK', 'REPAIR', 'RETURN_TO_VENDOR', 'SCRAP', 'CONCESSION');

-- CreateEnum
CREATE TYPE "DeviationStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "CapaStatus" AS ENUM ('OPEN', 'ROOT_CAUSE', 'ACTION', 'VERIFICATION', 'CLOSED');

-- CreateEnum
CREATE TYPE "ActionStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'DONE', 'VERIFIED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TestType" AS ENUM ('ROUTINE_61439', 'ROUTINE_62271', 'FUNCTIONAL', 'PROTECTION', 'FAT');

-- CreateEnum
CREATE TYPE "TestRunStatus" AS ENUM ('PLANNED', 'IN_PROGRESS', 'PASSED', 'FAILED', 'ABORTED');

-- CreateEnum
CREATE TYPE "FatStatus" AS ENUM ('SCHEDULED', 'IN_PROGRESS', 'PASSED', 'PASSED_WITH_PUNCH', 'FAILED');

-- CreateEnum
CREATE TYPE "PunchStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "DossierStatus" AS ENUM ('OPEN', 'COMPLETE', 'RELEASED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "SectionStatus" AS ENUM ('MISSING', 'PARTIAL', 'COMPLETE', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "ShipmentStatus" AS ENUM ('PLANNED', 'PACKING', 'READY', 'DISPATCHED', 'DELIVERED');

-- CreateEnum
CREATE TYPE "PermitType" AS ENUM ('HV_TEST', 'ELECTRICAL_ISOLATION', 'HOT_WORK', 'WORK_AT_HEIGHT', 'LIFTING', 'CONFINED_SPACE', 'GENERAL');

-- CreateEnum
CREATE TYPE "PermitStatus" AS ENUM ('DRAFT', 'REQUESTED', 'APPROVED', 'ACTIVE', 'SUSPENDED', 'CLOSED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "IsolationStatus" AS ENUM ('PLANNED', 'APPLIED', 'VERIFIED', 'REMOVED');

-- CreateEnum
CREATE TYPE "ObservationType" AS ENUM ('UNSAFE_ACT', 'UNSAFE_CONDITION', 'NEAR_MISS', 'GOOD_PRACTICE');

-- CreateEnum
CREATE TYPE "IncidentSeverity" AS ENUM ('FIRST_AID', 'MEDICAL_TREATMENT', 'LOST_TIME', 'PROPERTY_DAMAGE', 'ENVIRONMENT', 'HIGH_POTENTIAL');

-- CreateEnum
CREATE TYPE "IncidentStatus" AS ENUM ('REPORTED', 'INVESTIGATING', 'ACTIONS', 'CLOSED');

-- CreateEnum
CREATE TYPE "CameraPurpose" AS ENUM ('SAFETY', 'QUALITY_VISION', 'SECURITY');

-- CreateEnum
CREATE TYPE "VisionVerdict" AS ENUM ('PASS', 'REVIEW', 'FAIL');

-- CreateEnum
CREATE TYPE "AlertType" AS ENUM ('ZONE_INTRUSION', 'PPE_MISSING', 'CRANE_EXCLUSION', 'PERSON_DOWN', 'FIRE_SMOKE', 'OTHER');

-- CreateEnum
CREATE TYPE "AlertStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'ESCALATED', 'CLOSED', 'FALSE_POSITIVE');

-- CreateEnum
CREATE TYPE "LegalBasis" AS ENUM ('CONSENT', 'CONTRACT', 'LEGAL_OBLIGATION', 'VITAL_INTEREST', 'PUBLIC_INTEREST', 'LEGITIMATE_INTEREST');

-- CreateEnum
CREATE TYPE "IntegrationSystem" AS ENUM ('ORACLE_EBS', 'ORACLE_FUSION', 'CAD', 'TEST_SET', 'TORQUE_TOOL', 'ATTENDANCE', 'EMAIL');

-- CreateEnum
CREATE TYPE "MessageDirection" AS ENUM ('INBOUND', 'OUTBOUND');

-- CreateEnum
CREATE TYPE "MessageStatus" AS ENUM ('PENDING', 'SENT', 'ACKNOWLEDGED', 'FAILED', 'DEAD_LETTER');

-- CreateEnum
CREATE TYPE "TwinLevel" AS ENUM ('T0', 'T1', 'T2', 'T3');

-- CreateTable
CREATE TABLE "enterprises" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "industry" TEXT,
    "country" TEXT NOT NULL DEFAULT 'SA',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Riyadh',
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "language" TEXT NOT NULL DEFAULT 'en',
    "logoUrl" TEXT,
    "crNumber" TEXT,
    "vatNumber" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "enterprises_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "factories" (
    "id" TEXT NOT NULL,
    "enterpriseId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "city" TEXT,
    "cityAr" TEXT,
    "district" TEXT,
    "country" TEXT NOT NULL DEFAULT 'SA',
    "address" TEXT,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "color" TEXT NOT NULL DEFAULT '#0B5134',
    "glowColor" TEXT NOT NULL DEFAULT 'rgba(245,184,0,0.35)',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Riyadh',
    "areaM2" INTEGER,
    "workWeek" TEXT NOT NULL DEFAULT 'SUN-THU',
    "oracleOrgCode" TEXT,
    "erpProfile" "IntegrationSystem",
    "twinLevel" "TwinLevel" NOT NULL DEFAULT 'T0',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "factories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "areas" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "type" "AreaType" NOT NULL,
    "areaM2" INTEGER,
    "craneCapacityT" DOUBLE PRECISION,
    "isRestricted" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "areas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stations" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "areaId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "type" "StationType" NOT NULL,
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "hasScanner" BOOLEAN NOT NULL DEFAULT true,
    "hasPrinter" BOOLEAN NOT NULL DEFAULT false,
    "hasCamera" BOOLEAN NOT NULL DEFAULT false,
    "deviceId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "enterpriseId" TEXT NOT NULL,
    "factoryId" TEXT,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "passwordHash" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'OPERATOR',
    "department" TEXT,
    "jobTitle" TEXT,
    "phone" TEXT,
    "avatarUrl" TEXT,
    "badgeNo" TEXT,
    "pinHash" TEXT,
    "language" TEXT NOT NULL DEFAULT 'en',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Riyadh',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
    "mfaSecret" TEXT,
    "passwordChangedAt" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedAt" TIMESTAMP(3),
    "notifyEmail" BOOLEAN NOT NULL DEFAULT true,
    "notifyWhatsapp" BOOLEAN NOT NULL DEFAULT false,
    "notifySMS" BOOLEAN NOT NULL DEFAULT false,
    "passwordResetToken" TEXT,
    "passwordResetExpiry" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "userAgent" TEXT,
    "ipAddress" TEXT,
    "factoryId" TEXT,
    "isRevoked" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_scopes" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "areaId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_scopes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "labelAr" TEXT,
    "description" TEXT,
    "category" TEXT NOT NULL DEFAULT 'General',
    "isSystem" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "id" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "permissionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "e_signatures" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "meaning" "SignatureMeaning" NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "reason" TEXT,
    "recordHash" TEXT NOT NULL,
    "ipAddress" TEXT,
    "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "e_signatures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "entityType" TEXT,
    "entityId" TEXT,
    "oldValues" JSONB,
    "newValues" JSONB,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "factoryId" TEXT,
    "type" "NotificationType" NOT NULL,
    "category" "NotificationCategory" NOT NULL DEFAULT 'SYSTEM',
    "severity" "NotificationSeverity" NOT NULL DEFAULT 'INFO',
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "data" JSONB,
    "link" TEXT,
    "priority" "AlarmSeverity" NOT NULL DEFAULT 'HIGH',
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "readAt" TIMESTAMP(3),
    "emailSent" BOOLEAN NOT NULL DEFAULT false,
    "smsSent" BOOLEAN NOT NULL DEFAULT false,
    "pushSent" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "category" "NotificationCategory" NOT NULL,
    "inApp" BOOLEAN NOT NULL DEFAULT true,
    "email" BOOLEAN NOT NULL DEFAULT false,
    "sms" BOOLEAN NOT NULL DEFAULT false,
    "push" BOOLEAN NOT NULL DEFAULT false,
    "minSeverity" "NotificationSeverity" NOT NULL DEFAULT 'INFO',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_rules" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "condition" JSONB,
    "channels" JSONB NOT NULL,
    "recipients" JSONB NOT NULL,
    "escalateAfterMin" INTEGER,
    "escalateTo" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attachments" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'EVIDENCE',
    "storageKey" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT,
    "description" TEXT,
    "uploadedById" TEXT,
    "uploadedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cost_centers" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "oracleId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cost_centers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "userId" TEXT,
    "employeeNo" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "badgeNo" TEXT,
    "jobTitle" TEXT,
    "department" TEXT,
    "employmentType" "EmploymentType" NOT NULL DEFAULT 'PERMANENT',
    "costCenterId" TEXT,
    "supervisorId" TEXT,
    "hourlyCost" DECIMAL(10,2),
    "language" TEXT NOT NULL DEFAULT 'ar',
    "hiredAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teams" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "areaId" TEXT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "leaderId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_members" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "fromDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "toDate" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shift_patterns" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "breakMinutes" INTEGER NOT NULL DEFAULT 30,
    "workDays" TEXT NOT NULL DEFAULT 'SUN,MON,TUE,WED,THU',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shift_patterns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shifts" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "patternId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "supervisorId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "shiftId" TEXT,
    "clockIn" TIMESTAMP(3) NOT NULL,
    "clockOut" TIMESTAMP(3),
    "source" "AttendanceSource" NOT NULL DEFAULT 'TIME_ATTENDANCE',
    "externalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "skills" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "maxLevel" INTEGER NOT NULL DEFAULT 4,
    "requiresCertificate" BOOLEAN NOT NULL DEFAULT false,
    "validityMonths" INTEGER,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "skills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_skills" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "skillId" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "certifiedAt" TIMESTAMP(3),
    "validUntil" TIMESTAMP(3),
    "certificateRef" TEXT,
    "assessedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employee_skills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uoms" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "uoms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_classes" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "tracking" "TrackingPolicy" NOT NULL DEFAULT 'NONE',
    "criticality" "Criticality" NOT NULL DEFAULT 'MINOR',
    "iqcRequired" BOOLEAN NOT NULL DEFAULT false,
    "scanToVerify" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "item_classes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "manufacturers" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "manufacturers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "items" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "itemNo" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "descriptionAr" TEXT,
    "itemClassId" TEXT,
    "uomId" TEXT NOT NULL,
    "manufacturerId" TEXT,
    "mpn" TEXT,
    "tracking" "TrackingPolicy" NOT NULL DEFAULT 'NONE',
    "criticality" "Criticality" NOT NULL DEFAULT 'MINOR',
    "ratingA" DOUBLE PRECISION,
    "ratingV" DOUBLE PRECISION,
    "poles" INTEGER,
    "breakingKa" DOUBLE PRECISION,
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "barcodePattern" TEXT,
    "shelfLifeDays" INTEGER,
    "oracleId" TEXT,
    "source" "SourceSystem" NOT NULL DEFAULT 'ORACLE',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_alternates" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "alternateId" TEXT NOT NULL,
    "approvedById" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "item_alternates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suppliers" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "country" TEXT,
    "rating" DOUBLE PRECISION,
    "oracleId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approved_vendors" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "itemId" TEXT,
    "itemClassId" TEXT,
    "manufacturerId" TEXT,
    "customerId" TEXT,
    "validFrom" TIMESTAMP(3),
    "validTo" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "approved_vendors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customers" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "country" TEXT,
    "specRef" TEXT,
    "portalAccess" BOOLEAN NOT NULL DEFAULT false,
    "oracleId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projects" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "endUser" TEXT,
    "consultant" TEXT,
    "siteLocation" TEXT,
    "status" "ProjectStatus" NOT NULL DEFAULT 'ACTIVE',
    "penaltyClause" BOOLEAN NOT NULL DEFAULT false,
    "fatRequired" BOOLEAN NOT NULL DEFAULT true,
    "witnessRequired" BOOLEAN NOT NULL DEFAULT false,
    "dossierTemplate" TEXT,
    "oracleId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_orders" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "orderNo" TEXT NOT NULL,
    "customerPo" TEXT,
    "orderDate" TIMESTAMP(3) NOT NULL,
    "promisedDate" TIMESTAMP(3),
    "status" "SalesOrderStatus" NOT NULL DEFAULT 'OPEN',
    "oracleId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_order_lines" (
    "id" TEXT NOT NULL,
    "salesOrderId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "itemId" TEXT,
    "tag" TEXT NOT NULL,
    "description" TEXT,
    "familyId" TEXT,
    "quantity" INTEGER NOT NULL,
    "ratedCurrentA" INTEGER,
    "shortCircuitKa" DOUBLE PRECISION,
    "ipRating" TEXT,
    "formOfSeparation" TEXT,
    "standard" TEXT,
    "requiredDate" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_orders" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "poNo" TEXT NOT NULL,
    "orderDate" TIMESTAMP(3) NOT NULL,
    "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'OPEN',
    "projectId" TEXT,
    "oracleId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_order_lines" (
    "id" TEXT NOT NULL,
    "purchaseOrderId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "receivedQty" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "promisedDate" TIMESTAMP(3),
    "oracleId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documents" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "titleAr" TEXT,
    "type" "DocType" NOT NULL,
    "projectId" TEXT,
    "salesOrderLineId" TEXT,
    "familyId" TEXT,
    "ownerId" TEXT,
    "isControlled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_revisions" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "revision" TEXT NOT NULL,
    "status" "RevisionStatus" NOT NULL DEFAULT 'DRAFT',
    "customerCode" "CustomerCode",
    "attachmentId" TEXT,
    "changeSummary" TEXT,
    "ecnId" TEXT,
    "issuedAt" TIMESTAMP(3),
    "afcAt" TIMESTAMP(3),
    "supersededAt" TIMESTAMP(3),
    "sourceTool" "CadTool",
    "checksum" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "document_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_approvals" (
    "id" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "step" INTEGER NOT NULL,
    "approverId" TEXT,
    "approverName" TEXT,
    "isCustomer" BOOLEAN NOT NULL DEFAULT false,
    "decision" "ApprovalDecision" NOT NULL DEFAULT 'PENDING',
    "comment" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "document_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_transmittals" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "transmittalNo" TEXT NOT NULL,
    "direction" "TransmittalDirection" NOT NULL,
    "counterparty" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3),
    "purpose" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "document_transmittals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transmittal_items" (
    "id" TEXT NOT NULL,
    "transmittalId" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "returnedCode" "CustomerCode",
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transmittal_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cad_imports" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "salesOrderLineId" TEXT NOT NULL,
    "tool" "CadTool" NOT NULL,
    "profile" TEXT NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'UPLOADED',
    "attachmentId" TEXT,
    "lineCount" INTEGER NOT NULL DEFAULT 0,
    "errorCount" INTEGER NOT NULL DEFAULT 0,
    "warnings" JSONB,
    "importedById" TEXT,
    "appliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cad_imports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "design_boms" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "salesOrderLineId" TEXT NOT NULL,
    "revision" TEXT NOT NULL,
    "status" "RevisionStatus" NOT NULL DEFAULT 'DRAFT',
    "cadImportId" TEXT,
    "lineCount" INTEGER NOT NULL DEFAULT 0,
    "releasedAt" TIMESTAMP(3),
    "releasedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "design_boms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "design_bom_lines" (
    "id" TEXT NOT NULL,
    "designBomId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "position" TEXT,
    "location" TEXT,
    "itemId" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "section" TEXT,
    "operationCode" INTEGER,
    "mustScan" BOOLEAN NOT NULL DEFAULT false,
    "torqueNm" DOUBLE PRECISION,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "design_bom_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wire_list_lines" (
    "id" TEXT NOT NULL,
    "designBomId" TEXT NOT NULL,
    "wireNo" TEXT NOT NULL,
    "fromTerminal" TEXT NOT NULL,
    "toTerminal" TEXT NOT NULL,
    "crossSectionMm2" DOUBLE PRECISION,
    "color" TEXT,
    "markerText" TEXT,
    "ferrule" TEXT,
    "lengthMm" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wire_list_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ecns" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "ecnNo" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "reason" TEXT,
    "projectId" TEXT,
    "salesOrderLineId" TEXT,
    "status" "EcnStatus" NOT NULL DEFAULT 'DRAFT',
    "requestedById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "effectiveFrom" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ecns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ecn_impacts" (
    "id" TEXT NOT NULL,
    "ecnId" TEXT NOT NULL,
    "panelId" TEXT NOT NULL,
    "disposition" "EcnDisposition" NOT NULL,
    "reworkOrderId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ecn_impacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "technical_queries" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "tqNo" TEXT NOT NULL,
    "projectId" TEXT,
    "panelId" TEXT,
    "operationId" TEXT,
    "question" TEXT NOT NULL,
    "answer" TEXT,
    "status" "TqStatus" NOT NULL DEFAULT 'OPEN',
    "raisedById" TEXT,
    "answeredById" TEXT,
    "answeredAt" TIMESTAMP(3),
    "blocksWork" BOOLEAN NOT NULL DEFAULT false,
    "resultingEcnId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "technical_queries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_families" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "standard" TEXT,
    "defaultRoutingId" TEXT,
    "defaultTestPlanId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_families_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stages" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "sortOrder" INTEGER NOT NULL,
    "color" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "routing_templates" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "RevisionStatus" NOT NULL DEFAULT 'DRAFT',
    "description" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "routing_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "routing_operations" (
    "id" TEXT NOT NULL,
    "routingId" TEXT NOT NULL,
    "opNo" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "stageId" TEXT NOT NULL,
    "areaType" "AreaType" NOT NULL,
    "stationType" "StationType",
    "skillId" TEXT,
    "minSkillLevel" INTEGER NOT NULL DEFAULT 1,
    "stdMinutes" DOUBLE PRECISION,
    "stdDriver" TEXT,
    "isHoldPoint" BOOLEAN NOT NULL DEFAULT false,
    "requiresPermit" "PermitType",
    "instructionsDocId" TEXT,
    "parallelGroup" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "routing_operations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "routing_op_dependencies" (
    "id" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "predecessorId" TEXT NOT NULL,
    "type" "DependencyType" NOT NULL DEFAULT 'FINISH_TO_START',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "routing_op_dependencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checkpoint_definitions" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "type" "CheckpointType" NOT NULL,
    "unit" TEXT,
    "lowerLimit" DOUBLE PRECISION,
    "upperLimit" DOUBLE PRECISION,
    "target" DOUBLE PRECISION,
    "requiresSecondPerson" BOOLEAN NOT NULL DEFAULT false,
    "requiresPhoto" BOOLEAN NOT NULL DEFAULT false,
    "clause" TEXT,
    "instructions" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "checkpoint_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checkpoint_matrix" (
    "id" TEXT NOT NULL,
    "routingOperationId" TEXT NOT NULL,
    "checkpointId" TEXT NOT NULL,
    "itemClassId" TEXT,
    "customerId" TEXT,
    "sampling" TEXT,
    "isMandatory" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "checkpoint_matrix_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "form_templates" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "module" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "form_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "form_template_versions" (
    "id" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "schema" JSONB NOT NULL,
    "status" "RevisionStatus" NOT NULL DEFAULT 'DRAFT',
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "form_template_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "itps" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "title" TEXT NOT NULL,
    "familyId" TEXT,
    "projectId" TEXT,
    "status" "RevisionStatus" NOT NULL DEFAULT 'DRAFT',
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "itps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "itp_lines" (
    "id" TEXT NOT NULL,
    "itpId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "activity" TEXT NOT NULL,
    "activityAr" TEXT,
    "pointType" "ItpPointType" NOT NULL,
    "routingOpNo" INTEGER,
    "checkpointId" TEXT,
    "reference" TEXT,
    "acceptance" TEXT,
    "customerWitness" BOOLEAN NOT NULL DEFAULT false,
    "formId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "itp_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reason_codes" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "kind" "ReasonKind" NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reason_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "defect_codes" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "category" TEXT,
    "severity" "NcrSeverity" NOT NULL DEFAULT 'MINOR',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "defect_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tools" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "assetNo" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "ToolType" NOT NULL,
    "make" TEXT,
    "model" TEXT,
    "serialNo" TEXT,
    "rangeMin" DOUBLE PRECISION,
    "rangeMax" DOUBLE PRECISION,
    "unit" TEXT,
    "dataInterface" TEXT,
    "calibrationIntervalDays" INTEGER NOT NULL DEFAULT 365,
    "calibrationDue" TIMESTAMP(3),
    "calibrationStatus" "CalibrationStatus" NOT NULL DEFAULT 'VALID',
    "stationId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tools_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "calibration_records" (
    "id" TEXT NOT NULL,
    "toolId" TEXT NOT NULL,
    "calibratedAt" TIMESTAMP(3) NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "result" "CheckResult" NOT NULL,
    "lab" TEXT,
    "certificateNo" TEXT,
    "attachmentId" TEXT,
    "recordedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "calibration_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_orders" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "orderNo" TEXT NOT NULL,
    "salesOrderLineId" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "routingId" TEXT NOT NULL,
    "designBomId" TEXT,
    "itpId" TEXT,
    "testPlanId" TEXT,
    "quantity" INTEGER NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 3,
    "status" "ProductionOrderStatus" NOT NULL DEFAULT 'PLANNED',
    "plannedStart" TIMESTAMP(3),
    "plannedEnd" TIMESTAMP(3),
    "fatDate" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "releasedById" TEXT,
    "releaseChecks" JSONB,
    "completedAt" TIMESTAMP(3),
    "oracleJobId" TEXT,
    "oracleJobStatus" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "production_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "panel_units" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "productionOrderId" TEXT NOT NULL,
    "serialNo" TEXT NOT NULL,
    "tag" TEXT NOT NULL,
    "sectionNo" INTEGER NOT NULL DEFAULT 1,
    "status" "PanelStatus" NOT NULL DEFAULT 'PLANNED',
    "currentAreaId" TEXT,
    "currentStationId" TEXT,
    "currentOperationNo" INTEGER,
    "ratedCurrentA" INTEGER,
    "shortCircuitKa" DOUBLE PRECISION,
    "ratedVoltageV" INTEGER,
    "ipRating" TEXT,
    "formOfSeparation" TEXT,
    "qrCode" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3),
    "testedAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "shippedAt" TIMESTAMP(3),
    "parentPanelId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "panel_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "panel_operations" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "panelId" TEXT NOT NULL,
    "routingOperationId" TEXT NOT NULL,
    "opNo" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "stageId" TEXT NOT NULL,
    "areaId" TEXT,
    "stationId" TEXT,
    "status" "OperationStatus" NOT NULL DEFAULT 'WAITING',
    "stdMinutes" DOUBLE PRECISION,
    "actualMinutes" DOUBLE PRECISION,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "performedById" TEXT,
    "verifiedById" TEXT,
    "isHoldPoint" BOOLEAN NOT NULL DEFAULT false,
    "holdReleasedById" TEXT,
    "blockedReason" TEXT,
    "documentRevisionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "panel_operations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "panel_operation_dependencies" (
    "id" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "predecessorId" TEXT NOT NULL,
    "type" "DependencyType" NOT NULL DEFAULT 'FINISH_TO_START',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "panel_operation_dependencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_assignments" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "employeeId" TEXT,
    "teamId" TEXT,
    "assignedById" TEXT,
    "plannedStart" TIMESTAMP(3),
    "plannedMinutes" DOUBLE PRECISION,
    "sequence" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "task_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "operation_labour" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "type" "LabourType" NOT NULL DEFAULT 'DIRECT',
    "reasonCodeId" TEXT,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3),
    "minutes" DOUBLE PRECISION,
    "shiftId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "operation_labour_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "andon_calls" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "panelId" TEXT,
    "operationId" TEXT,
    "reasonCodeId" TEXT NOT NULL,
    "status" "AndonStatus" NOT NULL DEFAULT 'OPEN',
    "raisedById" TEXT,
    "acknowledgedById" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "andon_calls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holds" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "holdNo" TEXT NOT NULL,
    "type" "HoldType" NOT NULL,
    "target" "HoldTarget" NOT NULL,
    "panelId" TEXT,
    "productionOrderId" TEXT,
    "inventoryUnitId" TEXT,
    "itemId" TEXT,
    "operationId" TEXT,
    "ncrId" TEXT,
    "reason" TEXT NOT NULL,
    "status" "HoldStatus" NOT NULL DEFAULT 'ACTIVE',
    "placedById" TEXT,
    "releasedById" TEXT,
    "releasedAt" TIMESTAMP(3),
    "releaseNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "holds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stage_handovers" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "panelId" TEXT NOT NULL,
    "fromAreaId" TEXT NOT NULL,
    "toAreaId" TEXT NOT NULL,
    "handedById" TEXT,
    "receivedById" TEXT,
    "openPoints" TEXT,
    "receivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stage_handovers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_view_logs" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "operationId" TEXT,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_view_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "panel_location_events" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "panelId" TEXT NOT NULL,
    "areaId" TEXT NOT NULL,
    "stationId" TEXT,
    "movedById" TEXT,
    "method" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "panel_location_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_locations" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "LocationType" NOT NULL,
    "areaId" TEXT,
    "oracleSubinventory" TEXT,
    "oracleLocator" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goods_receipts" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "grnNo" TEXT NOT NULL,
    "purchaseOrderId" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "receivedById" TEXT,
    "deliveryNote" TEXT,
    "oracleReceiptId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "goods_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goods_receipt_lines" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "poLineId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "iqcStatus" "IqcStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
    "locationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "goods_receipt_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_units" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "serialNo" TEXT,
    "lotNo" TEXT,
    "quantity" DECIMAL(14,3) NOT NULL DEFAULT 1,
    "remainingQty" DECIMAL(14,3) NOT NULL DEFAULT 1,
    "status" "InventoryUnitStatus" NOT NULL DEFAULT 'QUARANTINE',
    "iqcStatus" "IqcStatus" NOT NULL DEFAULT 'PENDING',
    "locationId" TEXT,
    "receiptLineId" TEXT,
    "supplierId" TEXT,
    "parentLotId" TEXT,
    "mfgDate" TIMESTAMP(3),
    "expiryDate" TIMESTAMP(3),
    "labelData" JSONB,
    "printedLabel" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "certificates" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "type" "CertificateType" NOT NULL,
    "certNo" TEXT,
    "issuer" TEXT,
    "issuedAt" TIMESTAMP(3),
    "attachmentId" TEXT,
    "supplierId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "certificates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_unit_certificates" (
    "id" TEXT NOT NULL,
    "inventoryUnitId" TEXT NOT NULL,
    "certificateId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_unit_certificates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kits" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "kitNo" TEXT NOT NULL,
    "productionOrderId" TEXT NOT NULL,
    "panelId" TEXT,
    "forOpNo" INTEGER,
    "status" "KitStatus" NOT NULL DEFAULT 'PLANNED',
    "locationId" TEXT,
    "preparedById" TEXT,
    "completedAt" TIMESTAMP(3),
    "issuedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kit_lines" (
    "id" TEXT NOT NULL,
    "kitId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "designBomLineId" TEXT,
    "requiredQty" DECIMAL(14,3) NOT NULL,
    "pickedQty" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "isShort" BOOLEAN NOT NULL DEFAULT false,
    "expectedDate" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kit_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kit_line_units" (
    "id" TEXT NOT NULL,
    "kitLineId" TEXT NOT NULL,
    "inventoryUnitId" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kit_line_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "material_transactions" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "type" "TxnType" NOT NULL,
    "itemId" TEXT NOT NULL,
    "inventoryUnitId" TEXT,
    "quantity" DECIMAL(14,3) NOT NULL,
    "fromLocationId" TEXT,
    "toLocationId" TEXT,
    "productionOrderId" TEXT,
    "panelId" TEXT,
    "reference" TEXT,
    "postingStatus" "PostingStatus" NOT NULL DEFAULT 'PENDING',
    "integrationMessageId" TEXT,
    "performedById" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "material_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scan_events" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "stationId" TEXT,
    "panelId" TEXT,
    "operationId" TEXT,
    "designBomLineId" TEXT,
    "scannedCode" TEXT NOT NULL,
    "inventoryUnitId" TEXT,
    "expectedItemId" TEXT,
    "result" "ScanResult" NOT NULL,
    "rejectReason" "ScanRejectReason",
    "message" TEXT,
    "userId" TEXT,
    "deviationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "scan_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "installed_components" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "panelId" TEXT NOT NULL,
    "operationId" TEXT,
    "designBomLineId" TEXT,
    "position" TEXT,
    "itemId" TEXT NOT NULL,
    "inventoryUnitId" TEXT,
    "quantity" DECIMAL(14,3) NOT NULL DEFAULT 1,
    "installedById" TEXT,
    "installedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    "removedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "installed_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checkpoint_results" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "checkpointId" TEXT NOT NULL,
    "result" "CheckResult" NOT NULL DEFAULT 'PENDING',
    "valueNum" DOUBLE PRECISION,
    "valueText" TEXT,
    "lowerLimit" DOUBLE PRECISION,
    "upperLimit" DOUBLE PRECISION,
    "unit" TEXT,
    "toolId" TEXT,
    "performedById" TEXT,
    "verifiedById" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "checkpoint_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "torque_records" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "panelId" TEXT NOT NULL,
    "operationId" TEXT,
    "jointRef" TEXT NOT NULL,
    "targetNm" DOUBLE PRECISION NOT NULL,
    "toleranceP" DOUBLE PRECISION NOT NULL DEFAULT 10,
    "actualNm" DOUBLE PRECISION NOT NULL,
    "result" "CheckResult" NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "toolId" TEXT,
    "performedById" TEXT,
    "verifiedById" TEXT,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "torque_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wiring_check_records" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "panelId" TEXT NOT NULL,
    "wireListLineId" TEXT,
    "wireNo" TEXT NOT NULL,
    "result" "CheckResult" NOT NULL,
    "markerOk" BOOLEAN NOT NULL DEFAULT true,
    "checkedById" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wiring_check_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "operation_tool_use" (
    "id" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "toolId" TEXT NOT NULL,
    "calibrationStatus" "CalibrationStatus" NOT NULL,
    "usedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operation_tool_use_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "genealogy_edges" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "parentType" "GenealogyNodeType" NOT NULL,
    "parentId" TEXT NOT NULL,
    "childType" "GenealogyNodeType" NOT NULL,
    "childId" TEXT NOT NULL,
    "relation" TEXT NOT NULL,
    "sourceRef" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "genealogy_edges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspections" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "inspectionNo" TEXT NOT NULL,
    "type" "InspectionType" NOT NULL,
    "panelId" TEXT,
    "operationId" TEXT,
    "receiptLineId" TEXT,
    "inventoryUnitId" TEXT,
    "itpLineId" TEXT,
    "formVersionId" TEXT,
    "result" "CheckResult" NOT NULL DEFAULT 'PENDING',
    "inspectorId" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "sampleSize" INTEGER,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inspections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection_results" (
    "id" TEXT NOT NULL,
    "inspectionId" TEXT NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "label" TEXT,
    "valueNum" DOUBLE PRECISION,
    "valueText" TEXT,
    "result" "CheckResult" NOT NULL DEFAULT 'PENDING',
    "defectCodeId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inspection_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ncrs" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "ncrNo" TEXT NOT NULL,
    "source" "NcrSource" NOT NULL,
    "severity" "NcrSeverity" NOT NULL DEFAULT 'MINOR',
    "status" "NcrStatus" NOT NULL DEFAULT 'OPEN',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "panelId" TEXT,
    "operationId" TEXT,
    "inventoryUnitId" TEXT,
    "itemId" TEXT,
    "supplierId" TEXT,
    "testResultId" TEXT,
    "defectCodeId" TEXT,
    "disposition" "NcrDisposition",
    "dispositionNote" TEXT,
    "dispositionById" TEXT,
    "dispositionAt" TIMESTAMP(3),
    "raisedById" TEXT,
    "closedById" TEXT,
    "closedAt" TIMESTAMP(3),
    "costSar" DECIMAL(12,2),
    "capaId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ncrs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rework_orders" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "reworkNo" TEXT NOT NULL,
    "panelId" TEXT NOT NULL,
    "ncrId" TEXT,
    "instruction" TEXT NOT NULL,
    "status" "ActionStatus" NOT NULL DEFAULT 'OPEN',
    "assignedToId" TEXT,
    "completedAt" TIMESTAMP(3),
    "verifiedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rework_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deviations" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "deviationNo" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "panelId" TEXT,
    "productionOrderId" TEXT,
    "itemId" TEXT,
    "alternateItemId" TEXT,
    "reasonCodeId" TEXT,
    "status" "DeviationStatus" NOT NULL DEFAULT 'REQUESTED',
    "requestedById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "validUntil" TIMESTAMP(3),
    "customerApproved" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "deviations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "capas" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "capaNo" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "problem" TEXT,
    "rootCause" TEXT,
    "status" "CapaStatus" NOT NULL DEFAULT 'OPEN',
    "ownerId" TEXT,
    "dueDate" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "effectivenessCheck" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "capas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "corrective_actions" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "capaId" TEXT,
    "ncrId" TEXT,
    "incidentId" TEXT,
    "title" TEXT NOT NULL,
    "ownerId" TEXT,
    "dueDate" TIMESTAMP(3),
    "status" "ActionStatus" NOT NULL DEFAULT 'OPEN',
    "completedAt" TIMESTAMP(3),
    "verifiedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "corrective_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "test_plans" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "title" TEXT NOT NULL,
    "type" "TestType" NOT NULL,
    "familyId" TEXT,
    "standard" TEXT,
    "status" "RevisionStatus" NOT NULL DEFAULT 'DRAFT',
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "test_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "test_plan_items" (
    "id" TEXT NOT NULL,
    "testPlanId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "clause" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "method" TEXT,
    "unit" TEXT,
    "lowerLimit" DOUBLE PRECISION,
    "upperLimit" DOUBLE PRECISION,
    "expectedText" TEXT,
    "instrumentType" "ToolType",
    "isMandatory" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "test_plan_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "test_runs" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "runNo" TEXT NOT NULL,
    "panelId" TEXT NOT NULL,
    "testPlanId" TEXT NOT NULL,
    "operationId" TEXT,
    "permitId" TEXT,
    "status" "TestRunStatus" NOT NULL DEFAULT 'PLANNED',
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "testerId" TEXT,
    "qcId" TEXT,
    "ambientC" DOUBLE PRECISION,
    "humidityPct" DOUBLE PRECISION,
    "certificateNo" TEXT,
    "certificateAttachmentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "test_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "test_results" (
    "id" TEXT NOT NULL,
    "testRunId" TEXT NOT NULL,
    "testPlanItemId" TEXT NOT NULL,
    "valueNum" DOUBLE PRECISION,
    "valueText" TEXT,
    "result" "CheckResult" NOT NULL DEFAULT 'PENDING',
    "toolId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "rawData" JSONB,
    "recordedById" TEXT,
    "retestOfId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "test_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fat_events" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "fatNo" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "productionOrderId" TEXT,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "status" "FatStatus" NOT NULL DEFAULT 'SCHEDULED',
    "customerWitness" TEXT,
    "witnessSignedAt" TIMESTAMP(3),
    "leadId" TEXT,
    "minutes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fat_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fat_panels" (
    "id" TEXT NOT NULL,
    "fatId" TEXT NOT NULL,
    "panelId" TEXT NOT NULL,
    "result" "CheckResult" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fat_panels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "punch_items" (
    "id" TEXT NOT NULL,
    "fatId" TEXT NOT NULL,
    "panelId" TEXT,
    "itemNo" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT,
    "status" "PunchStatus" NOT NULL DEFAULT 'OPEN',
    "ownerId" TEXT,
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "punch_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dossiers" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "panelId" TEXT NOT NULL,
    "templateCode" TEXT NOT NULL,
    "status" "DossierStatus" NOT NULL DEFAULT 'OPEN',
    "completeness" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "compiledAt" TIMESTAMP(3),
    "releasedById" TEXT,
    "releasedAt" TIMESTAMP(3),
    "attachmentId" TEXT,
    "language" TEXT NOT NULL DEFAULT 'en+ar',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dossiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dossier_sections" (
    "id" TEXT NOT NULL,
    "dossierId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "titleAr" TEXT,
    "status" "SectionStatus" NOT NULL DEFAULT 'MISSING',
    "sourceQuery" TEXT,
    "itemCount" INTEGER NOT NULL DEFAULT 0,
    "attachmentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dossier_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "passports" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "panelId" TEXT NOT NULL,
    "publicToken" TEXT NOT NULL,
    "isPublic" BOOLEAN NOT NULL DEFAULT false,
    "data" JSONB NOT NULL,
    "publishedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "passports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipments" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "shipmentNo" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "destination" TEXT,
    "carrier" TEXT,
    "vehicleNo" TEXT,
    "status" "ShipmentStatus" NOT NULL DEFAULT 'PLANNED',
    "plannedAt" TIMESTAMP(3),
    "dispatchedAt" TIMESTAMP(3),
    "dispatchedById" TEXT,
    "oracleDeliveryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shipments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipping_units" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "unitNo" TEXT NOT NULL,
    "description" TEXT,
    "weightKg" DOUBLE PRECISION,
    "dimensions" TEXT,
    "scannedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shipping_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipping_unit_contents" (
    "id" TEXT NOT NULL,
    "shippingUnitId" TEXT NOT NULL,
    "panelId" TEXT,
    "itemId" TEXT,
    "quantity" DECIMAL(14,3) NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shipping_unit_contents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispatch_scans" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "shippingUnitId" TEXT,
    "code" TEXT NOT NULL,
    "result" "ScanResult" NOT NULL,
    "message" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dispatch_scans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permits" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "permitNo" TEXT NOT NULL,
    "type" "PermitType" NOT NULL,
    "areaId" TEXT NOT NULL,
    "stationId" TEXT,
    "description" TEXT NOT NULL,
    "hazards" TEXT,
    "controls" TEXT,
    "status" "PermitStatus" NOT NULL DEFAULT 'DRAFT',
    "requestedById" TEXT,
    "issuedById" TEXT,
    "validFrom" TIMESTAMP(3),
    "validTo" TIMESTAMP(3),
    "closedById" TEXT,
    "closedAt" TIMESTAMP(3),
    "panelId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "permits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permit_approvals" (
    "id" TEXT NOT NULL,
    "permitId" TEXT NOT NULL,
    "step" INTEGER NOT NULL,
    "role" "UserRole" NOT NULL,
    "approverId" TEXT,
    "decision" "ApprovalDecision" NOT NULL DEFAULT 'PENDING',
    "comment" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "permit_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "isolation_records" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "permitId" TEXT NOT NULL,
    "status" "IsolationStatus" NOT NULL DEFAULT 'PLANNED',
    "appliedById" TEXT,
    "verifiedById" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "isolation_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "isolation_points" (
    "id" TEXT NOT NULL,
    "isolationId" TEXT NOT NULL,
    "pointRef" TEXT NOT NULL,
    "description" TEXT,
    "lockNo" TEXT,
    "tagNo" TEXT,
    "isApplied" BOOLEAN NOT NULL DEFAULT false,
    "isTestedDead" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "isolation_points_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "toolbox_talks" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "areaId" TEXT,
    "topic" TEXT NOT NULL,
    "heldAt" TIMESTAMP(3) NOT NULL,
    "leaderId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "toolbox_talks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "toolbox_attendance" (
    "id" TEXT NOT NULL,
    "talkId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "toolbox_attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ppe_checks" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "areaId" TEXT,
    "employeeId" TEXT,
    "result" "CheckResult" NOT NULL,
    "items" JSONB,
    "checkedById" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ppe_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "safety_observations" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "obsNo" TEXT NOT NULL,
    "type" "ObservationType" NOT NULL,
    "areaId" TEXT,
    "description" TEXT NOT NULL,
    "immediateAction" TEXT,
    "reportedById" TEXT,
    "status" "ActionStatus" NOT NULL DEFAULT 'OPEN',
    "safetyAlertId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "safety_observations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incidents" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "incidentNo" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "areaId" TEXT,
    "severity" "IncidentSeverity" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "injuredEmployeeId" TEXT,
    "rootCause" TEXT,
    "status" "IncidentStatus" NOT NULL DEFAULT 'REPORTED',
    "reportedById" TEXT,
    "investigatorId" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "restricted_zones" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "areaId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "requiresPermit" BOOLEAN NOT NULL DEFAULT true,
    "allowedSkillId" TEXT,
    "polygon" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "restricted_zones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cameras" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "areaId" TEXT,
    "stationId" TEXT,
    "purpose" "CameraPurpose" NOT NULL,
    "streamUrl" TEXT,
    "retentionPolicyId" TEXT,
    "privacyMaskJson" JSONB,
    "complianceGateOk" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cameras_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "camera_zones" (
    "id" TEXT NOT NULL,
    "cameraId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "polygon" JSONB NOT NULL,
    "restrictedZoneId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "camera_zones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vision_models" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "task" TEXT NOT NULL,
    "precision" DOUBLE PRECISION,
    "recall" DOUBLE PRECISION,
    "trainedOn" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "approvedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vision_models_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vision_inspections" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "panelId" TEXT NOT NULL,
    "operationId" TEXT,
    "cameraId" TEXT,
    "modelId" TEXT NOT NULL,
    "imageAttachmentId" TEXT,
    "verdict" "VisionVerdict" NOT NULL,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "overrideReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vision_inspections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vision_findings" (
    "id" TEXT NOT NULL,
    "inspectionId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "bbox" JSONB NOT NULL,
    "isDefect" BOOLEAN NOT NULL DEFAULT false,
    "confirmed" BOOLEAN,
    "ncrId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vision_findings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "safety_alerts" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "alertNo" TEXT NOT NULL,
    "type" "AlertType" NOT NULL,
    "cameraId" TEXT,
    "areaId" TEXT,
    "confidence" DOUBLE PRECISION,
    "severity" "AlarmSeverity" NOT NULL DEFAULT 'HIGH',
    "status" "AlertStatus" NOT NULL DEFAULT 'OPEN',
    "snapshotAttachmentId" TEXT,
    "permitId" TEXT,
    "escalationLevel" INTEGER NOT NULL DEFAULT 0,
    "acknowledgedById" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "safety_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "retention_policies" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "recordClass" TEXT NOT NULL,
    "retentionDays" INTEGER NOT NULL,
    "legalReference" TEXT,
    "action" TEXT NOT NULL DEFAULT 'DELETE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "retention_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "processing_activities" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "legalBasis" "LegalBasis" NOT NULL,
    "dataCategories" TEXT NOT NULL,
    "dataSubjects" TEXT NOT NULL,
    "recipients" TEXT,
    "transfersOutsideKsa" BOOLEAN NOT NULL DEFAULT false,
    "retentionPolicyId" TEXT,
    "ownerId" TEXT,
    "dpiaDone" BOOLEAN NOT NULL DEFAULT false,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "processing_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_holds" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "holdNo" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "placedById" TEXT,
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "legal_holds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_hold_items" (
    "id" TEXT NOT NULL,
    "legalHoldId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "legal_hold_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_endpoints" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "system" "IntegrationSystem" NOT NULL,
    "name" TEXT NOT NULL,
    "baseUrl" TEXT,
    "config" JSONB NOT NULL DEFAULT '{}',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastSuccessAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "integration_endpoints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_messages" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "endpointId" TEXT,
    "direction" "MessageDirection" NOT NULL,
    "system" "IntegrationSystem" NOT NULL,
    "messageType" TEXT NOT NULL,
    "entityType" TEXT,
    "entityId" TEXT,
    "payload" JSONB NOT NULL,
    "response" JSONB,
    "status" "MessageStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3),
    "ackAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "integration_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "twin_scenes" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "level" "TwinLevel" NOT NULL DEFAULT 'T0',
    "modelAttachmentId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "twin_scenes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "twin_objects" (
    "id" TEXT NOT NULL,
    "sceneId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "areaId" TEXT,
    "stationId" TEXT,
    "panelId" TEXT,
    "transform" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "twin_objects_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "enterprises_code_key" ON "enterprises"("code");

-- CreateIndex
CREATE UNIQUE INDEX "factories_code_key" ON "factories"("code");

-- CreateIndex
CREATE INDEX "factories_enterpriseId_idx" ON "factories"("enterpriseId");

-- CreateIndex
CREATE UNIQUE INDEX "areas_factoryId_code_key" ON "areas"("factoryId", "code");

-- CreateIndex
CREATE INDEX "stations_areaId_idx" ON "stations"("areaId");

-- CreateIndex
CREATE UNIQUE INDEX "stations_factoryId_code_key" ON "stations"("factoryId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_passwordResetToken_key" ON "users"("passwordResetToken");

-- CreateIndex
CREATE INDEX "users_enterpriseId_idx" ON "users"("enterpriseId");

-- CreateIndex
CREATE INDEX "users_email_idx" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_factoryId_idx" ON "users"("factoryId");

-- CreateIndex
CREATE INDEX "user_sessions_userId_idx" ON "user_sessions"("userId");

-- CreateIndex
CREATE INDEX "user_scopes_factoryId_idx" ON "user_scopes"("factoryId");

-- CreateIndex
CREATE INDEX "user_scopes_areaId_idx" ON "user_scopes"("areaId");

-- CreateIndex
CREATE UNIQUE INDEX "user_scopes_userId_factoryId_areaId_key" ON "user_scopes"("userId", "factoryId", "areaId");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_key_key" ON "permissions"("key");

-- CreateIndex
CREATE INDEX "permissions_resource_idx" ON "permissions"("resource");

-- CreateIndex
CREATE INDEX "role_permissions_role_idx" ON "role_permissions"("role");

-- CreateIndex
CREATE INDEX "role_permissions_permissionId_idx" ON "role_permissions"("permissionId");

-- CreateIndex
CREATE UNIQUE INDEX "role_permissions_role_permissionId_key" ON "role_permissions"("role", "permissionId");

-- CreateIndex
CREATE INDEX "e_signatures_entityType_entityId_idx" ON "e_signatures"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "e_signatures_factoryId_idx" ON "e_signatures"("factoryId");

-- CreateIndex
CREATE INDEX "e_signatures_userId_idx" ON "e_signatures"("userId");

-- CreateIndex
CREATE INDEX "audit_logs_factoryId_createdAt_idx" ON "audit_logs"("factoryId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_entityType_entityId_idx" ON "audit_logs"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "audit_logs_userId_idx" ON "audit_logs"("userId");

-- CreateIndex
CREATE INDEX "notifications_userId_isRead_idx" ON "notifications"("userId", "isRead");

-- CreateIndex
CREATE INDEX "notifications_userId_createdAt_idx" ON "notifications"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "notifications_factoryId_idx" ON "notifications"("factoryId");

-- CreateIndex
CREATE UNIQUE INDEX "notification_preferences_userId_category_key" ON "notification_preferences"("userId", "category");

-- CreateIndex
CREATE INDEX "notification_rules_factoryId_idx" ON "notification_rules"("factoryId");

-- CreateIndex
CREATE INDEX "attachments_entityType_entityId_idx" ON "attachments"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "attachments_factoryId_idx" ON "attachments"("factoryId");

-- CreateIndex
CREATE UNIQUE INDEX "cost_centers_factoryId_code_key" ON "cost_centers"("factoryId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "employees_userId_key" ON "employees"("userId");

-- CreateIndex
CREATE INDEX "employees_costCenterId_idx" ON "employees"("costCenterId");

-- CreateIndex
CREATE INDEX "employees_supervisorId_idx" ON "employees"("supervisorId");

-- CreateIndex
CREATE UNIQUE INDEX "employees_factoryId_employeeNo_key" ON "employees"("factoryId", "employeeNo");

-- CreateIndex
CREATE INDEX "teams_areaId_idx" ON "teams"("areaId");

-- CreateIndex
CREATE INDEX "teams_leaderId_idx" ON "teams"("leaderId");

-- CreateIndex
CREATE UNIQUE INDEX "teams_factoryId_code_key" ON "teams"("factoryId", "code");

-- CreateIndex
CREATE INDEX "team_members_employeeId_idx" ON "team_members"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "team_members_teamId_employeeId_key" ON "team_members"("teamId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "shift_patterns_factoryId_code_key" ON "shift_patterns"("factoryId", "code");

-- CreateIndex
CREATE INDEX "shifts_factoryId_idx" ON "shifts"("factoryId");

-- CreateIndex
CREATE INDEX "shifts_supervisorId_idx" ON "shifts"("supervisorId");

-- CreateIndex
CREATE UNIQUE INDEX "shifts_patternId_date_key" ON "shifts"("patternId", "date");

-- CreateIndex
CREATE INDEX "attendance_employeeId_clockIn_idx" ON "attendance"("employeeId", "clockIn");

-- CreateIndex
CREATE INDEX "attendance_factoryId_idx" ON "attendance"("factoryId");

-- CreateIndex
CREATE INDEX "attendance_shiftId_idx" ON "attendance"("shiftId");

-- CreateIndex
CREATE UNIQUE INDEX "skills_factoryId_code_key" ON "skills"("factoryId", "code");

-- CreateIndex
CREATE INDEX "employee_skills_skillId_idx" ON "employee_skills"("skillId");

-- CreateIndex
CREATE INDEX "employee_skills_assessedById_idx" ON "employee_skills"("assessedById");

-- CreateIndex
CREATE UNIQUE INDEX "employee_skills_employeeId_skillId_key" ON "employee_skills"("employeeId", "skillId");

-- CreateIndex
CREATE UNIQUE INDEX "uoms_code_key" ON "uoms"("code");

-- CreateIndex
CREATE UNIQUE INDEX "item_classes_factoryId_code_key" ON "item_classes"("factoryId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "manufacturers_code_key" ON "manufacturers"("code");

-- CreateIndex
CREATE INDEX "items_mpn_idx" ON "items"("mpn");

-- CreateIndex
CREATE INDEX "items_itemClassId_idx" ON "items"("itemClassId");

-- CreateIndex
CREATE INDEX "items_uomId_idx" ON "items"("uomId");

-- CreateIndex
CREATE INDEX "items_manufacturerId_idx" ON "items"("manufacturerId");

-- CreateIndex
CREATE UNIQUE INDEX "items_factoryId_itemNo_key" ON "items"("factoryId", "itemNo");

-- CreateIndex
CREATE INDEX "item_alternates_alternateId_idx" ON "item_alternates"("alternateId");

-- CreateIndex
CREATE INDEX "item_alternates_approvedById_idx" ON "item_alternates"("approvedById");

-- CreateIndex
CREATE UNIQUE INDEX "item_alternates_itemId_alternateId_key" ON "item_alternates"("itemId", "alternateId");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_factoryId_code_key" ON "suppliers"("factoryId", "code");

-- CreateIndex
CREATE INDEX "approved_vendors_factoryId_idx" ON "approved_vendors"("factoryId");

-- CreateIndex
CREATE INDEX "approved_vendors_supplierId_idx" ON "approved_vendors"("supplierId");

-- CreateIndex
CREATE INDEX "approved_vendors_itemId_idx" ON "approved_vendors"("itemId");

-- CreateIndex
CREATE INDEX "approved_vendors_itemClassId_idx" ON "approved_vendors"("itemClassId");

-- CreateIndex
CREATE INDEX "approved_vendors_manufacturerId_idx" ON "approved_vendors"("manufacturerId");

-- CreateIndex
CREATE INDEX "approved_vendors_customerId_idx" ON "approved_vendors"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "customers_factoryId_code_key" ON "customers"("factoryId", "code");

-- CreateIndex
CREATE INDEX "projects_customerId_idx" ON "projects"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "projects_factoryId_code_key" ON "projects"("factoryId", "code");

-- CreateIndex
CREATE INDEX "sales_orders_projectId_idx" ON "sales_orders"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_orders_factoryId_orderNo_key" ON "sales_orders"("factoryId", "orderNo");

-- CreateIndex
CREATE INDEX "sales_order_lines_itemId_idx" ON "sales_order_lines"("itemId");

-- CreateIndex
CREATE INDEX "sales_order_lines_familyId_idx" ON "sales_order_lines"("familyId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_order_lines_salesOrderId_lineNo_key" ON "sales_order_lines"("salesOrderId", "lineNo");

-- CreateIndex
CREATE INDEX "purchase_orders_supplierId_idx" ON "purchase_orders"("supplierId");

-- CreateIndex
CREATE INDEX "purchase_orders_projectId_idx" ON "purchase_orders"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_orders_factoryId_poNo_key" ON "purchase_orders"("factoryId", "poNo");

-- CreateIndex
CREATE INDEX "purchase_order_lines_itemId_idx" ON "purchase_order_lines"("itemId");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_order_lines_purchaseOrderId_lineNo_key" ON "purchase_order_lines"("purchaseOrderId", "lineNo");

-- CreateIndex
CREATE INDEX "documents_projectId_idx" ON "documents"("projectId");

-- CreateIndex
CREATE INDEX "documents_salesOrderLineId_idx" ON "documents"("salesOrderLineId");

-- CreateIndex
CREATE INDEX "documents_familyId_idx" ON "documents"("familyId");

-- CreateIndex
CREATE INDEX "documents_ownerId_idx" ON "documents"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "documents_factoryId_docNo_key" ON "documents"("factoryId", "docNo");

-- CreateIndex
CREATE INDEX "document_revisions_status_idx" ON "document_revisions"("status");

-- CreateIndex
CREATE INDEX "document_revisions_attachmentId_idx" ON "document_revisions"("attachmentId");

-- CreateIndex
CREATE INDEX "document_revisions_ecnId_idx" ON "document_revisions"("ecnId");

-- CreateIndex
CREATE UNIQUE INDEX "document_revisions_documentId_revision_key" ON "document_revisions"("documentId", "revision");

-- CreateIndex
CREATE INDEX "document_approvals_approverId_idx" ON "document_approvals"("approverId");

-- CreateIndex
CREATE UNIQUE INDEX "document_approvals_revisionId_step_key" ON "document_approvals"("revisionId", "step");

-- CreateIndex
CREATE INDEX "document_transmittals_projectId_idx" ON "document_transmittals"("projectId");

-- CreateIndex
CREATE INDEX "document_transmittals_createdById_idx" ON "document_transmittals"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "document_transmittals_factoryId_transmittalNo_key" ON "document_transmittals"("factoryId", "transmittalNo");

-- CreateIndex
CREATE INDEX "transmittal_items_revisionId_idx" ON "transmittal_items"("revisionId");

-- CreateIndex
CREATE UNIQUE INDEX "transmittal_items_transmittalId_revisionId_key" ON "transmittal_items"("transmittalId", "revisionId");

-- CreateIndex
CREATE INDEX "cad_imports_factoryId_idx" ON "cad_imports"("factoryId");

-- CreateIndex
CREATE INDEX "cad_imports_salesOrderLineId_idx" ON "cad_imports"("salesOrderLineId");

-- CreateIndex
CREATE INDEX "cad_imports_attachmentId_idx" ON "cad_imports"("attachmentId");

-- CreateIndex
CREATE INDEX "cad_imports_importedById_idx" ON "cad_imports"("importedById");

-- CreateIndex
CREATE INDEX "design_boms_factoryId_idx" ON "design_boms"("factoryId");

-- CreateIndex
CREATE INDEX "design_boms_cadImportId_idx" ON "design_boms"("cadImportId");

-- CreateIndex
CREATE INDEX "design_boms_releasedById_idx" ON "design_boms"("releasedById");

-- CreateIndex
CREATE UNIQUE INDEX "design_boms_salesOrderLineId_revision_key" ON "design_boms"("salesOrderLineId", "revision");

-- CreateIndex
CREATE INDEX "design_bom_lines_position_idx" ON "design_bom_lines"("position");

-- CreateIndex
CREATE INDEX "design_bom_lines_itemId_idx" ON "design_bom_lines"("itemId");

-- CreateIndex
CREATE UNIQUE INDEX "design_bom_lines_designBomId_lineNo_key" ON "design_bom_lines"("designBomId", "lineNo");

-- CreateIndex
CREATE INDEX "wire_list_lines_designBomId_wireNo_idx" ON "wire_list_lines"("designBomId", "wireNo");

-- CreateIndex
CREATE INDEX "ecns_projectId_idx" ON "ecns"("projectId");

-- CreateIndex
CREATE INDEX "ecns_salesOrderLineId_idx" ON "ecns"("salesOrderLineId");

-- CreateIndex
CREATE INDEX "ecns_requestedById_idx" ON "ecns"("requestedById");

-- CreateIndex
CREATE INDEX "ecns_approvedById_idx" ON "ecns"("approvedById");

-- CreateIndex
CREATE UNIQUE INDEX "ecns_factoryId_ecnNo_key" ON "ecns"("factoryId", "ecnNo");

-- CreateIndex
CREATE INDEX "ecn_impacts_panelId_idx" ON "ecn_impacts"("panelId");

-- CreateIndex
CREATE INDEX "ecn_impacts_reworkOrderId_idx" ON "ecn_impacts"("reworkOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "ecn_impacts_ecnId_panelId_key" ON "ecn_impacts"("ecnId", "panelId");

-- CreateIndex
CREATE INDEX "technical_queries_projectId_idx" ON "technical_queries"("projectId");

-- CreateIndex
CREATE INDEX "technical_queries_panelId_idx" ON "technical_queries"("panelId");

-- CreateIndex
CREATE INDEX "technical_queries_operationId_idx" ON "technical_queries"("operationId");

-- CreateIndex
CREATE INDEX "technical_queries_raisedById_idx" ON "technical_queries"("raisedById");

-- CreateIndex
CREATE INDEX "technical_queries_answeredById_idx" ON "technical_queries"("answeredById");

-- CreateIndex
CREATE INDEX "technical_queries_resultingEcnId_idx" ON "technical_queries"("resultingEcnId");

-- CreateIndex
CREATE UNIQUE INDEX "technical_queries_factoryId_tqNo_key" ON "technical_queries"("factoryId", "tqNo");

-- CreateIndex
CREATE UNIQUE INDEX "product_families_factoryId_code_key" ON "product_families"("factoryId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "stages_factoryId_code_key" ON "stages"("factoryId", "code");

-- CreateIndex
CREATE INDEX "routing_templates_familyId_idx" ON "routing_templates"("familyId");

-- CreateIndex
CREATE INDEX "routing_templates_approvedById_idx" ON "routing_templates"("approvedById");

-- CreateIndex
CREATE UNIQUE INDEX "routing_templates_factoryId_code_version_key" ON "routing_templates"("factoryId", "code", "version");

-- CreateIndex
CREATE INDEX "routing_operations_stageId_idx" ON "routing_operations"("stageId");

-- CreateIndex
CREATE INDEX "routing_operations_skillId_idx" ON "routing_operations"("skillId");

-- CreateIndex
CREATE INDEX "routing_operations_instructionsDocId_idx" ON "routing_operations"("instructionsDocId");

-- CreateIndex
CREATE UNIQUE INDEX "routing_operations_routingId_opNo_key" ON "routing_operations"("routingId", "opNo");

-- CreateIndex
CREATE INDEX "routing_op_dependencies_predecessorId_idx" ON "routing_op_dependencies"("predecessorId");

-- CreateIndex
CREATE UNIQUE INDEX "routing_op_dependencies_operationId_predecessorId_key" ON "routing_op_dependencies"("operationId", "predecessorId");

-- CreateIndex
CREATE UNIQUE INDEX "checkpoint_definitions_factoryId_code_key" ON "checkpoint_definitions"("factoryId", "code");

-- CreateIndex
CREATE INDEX "checkpoint_matrix_routingOperationId_idx" ON "checkpoint_matrix"("routingOperationId");

-- CreateIndex
CREATE INDEX "checkpoint_matrix_checkpointId_idx" ON "checkpoint_matrix"("checkpointId");

-- CreateIndex
CREATE INDEX "checkpoint_matrix_itemClassId_idx" ON "checkpoint_matrix"("itemClassId");

-- CreateIndex
CREATE INDEX "checkpoint_matrix_customerId_idx" ON "checkpoint_matrix"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "form_templates_factoryId_code_key" ON "form_templates"("factoryId", "code");

-- CreateIndex
CREATE INDEX "form_template_versions_approvedById_idx" ON "form_template_versions"("approvedById");

-- CreateIndex
CREATE UNIQUE INDEX "form_template_versions_formId_version_key" ON "form_template_versions"("formId", "version");

-- CreateIndex
CREATE INDEX "itps_familyId_idx" ON "itps"("familyId");

-- CreateIndex
CREATE INDEX "itps_projectId_idx" ON "itps"("projectId");

-- CreateIndex
CREATE INDEX "itps_approvedById_idx" ON "itps"("approvedById");

-- CreateIndex
CREATE UNIQUE INDEX "itps_factoryId_code_version_key" ON "itps"("factoryId", "code", "version");

-- CreateIndex
CREATE INDEX "itp_lines_checkpointId_idx" ON "itp_lines"("checkpointId");

-- CreateIndex
CREATE INDEX "itp_lines_formId_idx" ON "itp_lines"("formId");

-- CreateIndex
CREATE UNIQUE INDEX "itp_lines_itpId_seq_key" ON "itp_lines"("itpId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "reason_codes_factoryId_kind_code_key" ON "reason_codes"("factoryId", "kind", "code");

-- CreateIndex
CREATE UNIQUE INDEX "defect_codes_factoryId_code_key" ON "defect_codes"("factoryId", "code");

-- CreateIndex
CREATE INDEX "tools_stationId_idx" ON "tools"("stationId");

-- CreateIndex
CREATE UNIQUE INDEX "tools_factoryId_assetNo_key" ON "tools"("factoryId", "assetNo");

-- CreateIndex
CREATE INDEX "calibration_records_toolId_idx" ON "calibration_records"("toolId");

-- CreateIndex
CREATE INDEX "calibration_records_attachmentId_idx" ON "calibration_records"("attachmentId");

-- CreateIndex
CREATE INDEX "calibration_records_recordedById_idx" ON "calibration_records"("recordedById");

-- CreateIndex
CREATE INDEX "production_orders_status_idx" ON "production_orders"("status");

-- CreateIndex
CREATE INDEX "production_orders_salesOrderLineId_idx" ON "production_orders"("salesOrderLineId");

-- CreateIndex
CREATE INDEX "production_orders_familyId_idx" ON "production_orders"("familyId");

-- CreateIndex
CREATE INDEX "production_orders_routingId_idx" ON "production_orders"("routingId");

-- CreateIndex
CREATE INDEX "production_orders_designBomId_idx" ON "production_orders"("designBomId");

-- CreateIndex
CREATE INDEX "production_orders_itpId_idx" ON "production_orders"("itpId");

-- CreateIndex
CREATE INDEX "production_orders_testPlanId_idx" ON "production_orders"("testPlanId");

-- CreateIndex
CREATE INDEX "production_orders_releasedById_idx" ON "production_orders"("releasedById");

-- CreateIndex
CREATE UNIQUE INDEX "production_orders_factoryId_orderNo_key" ON "production_orders"("factoryId", "orderNo");

-- CreateIndex
CREATE UNIQUE INDEX "panel_units_qrCode_key" ON "panel_units"("qrCode");

-- CreateIndex
CREATE INDEX "panel_units_status_idx" ON "panel_units"("status");

-- CreateIndex
CREATE INDEX "panel_units_tag_idx" ON "panel_units"("tag");

-- CreateIndex
CREATE INDEX "panel_units_productionOrderId_idx" ON "panel_units"("productionOrderId");

-- CreateIndex
CREATE INDEX "panel_units_currentAreaId_idx" ON "panel_units"("currentAreaId");

-- CreateIndex
CREATE INDEX "panel_units_currentStationId_idx" ON "panel_units"("currentStationId");

-- CreateIndex
CREATE INDEX "panel_units_parentPanelId_idx" ON "panel_units"("parentPanelId");

-- CreateIndex
CREATE UNIQUE INDEX "panel_units_factoryId_serialNo_key" ON "panel_units"("factoryId", "serialNo");

-- CreateIndex
CREATE INDEX "panel_operations_status_idx" ON "panel_operations"("status");

-- CreateIndex
CREATE INDEX "panel_operations_stationId_status_idx" ON "panel_operations"("stationId", "status");

-- CreateIndex
CREATE INDEX "panel_operations_factoryId_idx" ON "panel_operations"("factoryId");

-- CreateIndex
CREATE INDEX "panel_operations_routingOperationId_idx" ON "panel_operations"("routingOperationId");

-- CreateIndex
CREATE INDEX "panel_operations_stageId_idx" ON "panel_operations"("stageId");

-- CreateIndex
CREATE INDEX "panel_operations_areaId_idx" ON "panel_operations"("areaId");

-- CreateIndex
CREATE INDEX "panel_operations_performedById_idx" ON "panel_operations"("performedById");

-- CreateIndex
CREATE INDEX "panel_operations_verifiedById_idx" ON "panel_operations"("verifiedById");

-- CreateIndex
CREATE INDEX "panel_operations_holdReleasedById_idx" ON "panel_operations"("holdReleasedById");

-- CreateIndex
CREATE INDEX "panel_operations_documentRevisionId_idx" ON "panel_operations"("documentRevisionId");

-- CreateIndex
CREATE UNIQUE INDEX "panel_operations_panelId_opNo_key" ON "panel_operations"("panelId", "opNo");

-- CreateIndex
CREATE INDEX "panel_operation_dependencies_predecessorId_idx" ON "panel_operation_dependencies"("predecessorId");

-- CreateIndex
CREATE UNIQUE INDEX "panel_operation_dependencies_operationId_predecessorId_key" ON "panel_operation_dependencies"("operationId", "predecessorId");

-- CreateIndex
CREATE INDEX "task_assignments_factoryId_idx" ON "task_assignments"("factoryId");

-- CreateIndex
CREATE INDEX "task_assignments_operationId_idx" ON "task_assignments"("operationId");

-- CreateIndex
CREATE INDEX "task_assignments_employeeId_idx" ON "task_assignments"("employeeId");

-- CreateIndex
CREATE INDEX "task_assignments_teamId_idx" ON "task_assignments"("teamId");

-- CreateIndex
CREATE INDEX "task_assignments_assignedById_idx" ON "task_assignments"("assignedById");

-- CreateIndex
CREATE INDEX "operation_labour_employeeId_startAt_idx" ON "operation_labour"("employeeId", "startAt");

-- CreateIndex
CREATE INDEX "operation_labour_factoryId_idx" ON "operation_labour"("factoryId");

-- CreateIndex
CREATE INDEX "operation_labour_operationId_idx" ON "operation_labour"("operationId");

-- CreateIndex
CREATE INDEX "operation_labour_reasonCodeId_idx" ON "operation_labour"("reasonCodeId");

-- CreateIndex
CREATE INDEX "operation_labour_shiftId_idx" ON "operation_labour"("shiftId");

-- CreateIndex
CREATE INDEX "andon_calls_status_idx" ON "andon_calls"("status");

-- CreateIndex
CREATE INDEX "andon_calls_factoryId_idx" ON "andon_calls"("factoryId");

-- CreateIndex
CREATE INDEX "andon_calls_stationId_idx" ON "andon_calls"("stationId");

-- CreateIndex
CREATE INDEX "andon_calls_panelId_idx" ON "andon_calls"("panelId");

-- CreateIndex
CREATE INDEX "andon_calls_operationId_idx" ON "andon_calls"("operationId");

-- CreateIndex
CREATE INDEX "andon_calls_reasonCodeId_idx" ON "andon_calls"("reasonCodeId");

-- CreateIndex
CREATE INDEX "andon_calls_raisedById_idx" ON "andon_calls"("raisedById");

-- CreateIndex
CREATE INDEX "andon_calls_acknowledgedById_idx" ON "andon_calls"("acknowledgedById");

-- CreateIndex
CREATE INDEX "holds_status_idx" ON "holds"("status");

-- CreateIndex
CREATE INDEX "holds_panelId_idx" ON "holds"("panelId");

-- CreateIndex
CREATE INDEX "holds_productionOrderId_idx" ON "holds"("productionOrderId");

-- CreateIndex
CREATE INDEX "holds_inventoryUnitId_idx" ON "holds"("inventoryUnitId");

-- CreateIndex
CREATE INDEX "holds_itemId_idx" ON "holds"("itemId");

-- CreateIndex
CREATE INDEX "holds_operationId_idx" ON "holds"("operationId");

-- CreateIndex
CREATE INDEX "holds_ncrId_idx" ON "holds"("ncrId");

-- CreateIndex
CREATE INDEX "holds_placedById_idx" ON "holds"("placedById");

-- CreateIndex
CREATE INDEX "holds_releasedById_idx" ON "holds"("releasedById");

-- CreateIndex
CREATE UNIQUE INDEX "holds_factoryId_holdNo_key" ON "holds"("factoryId", "holdNo");

-- CreateIndex
CREATE INDEX "stage_handovers_factoryId_idx" ON "stage_handovers"("factoryId");

-- CreateIndex
CREATE INDEX "stage_handovers_panelId_idx" ON "stage_handovers"("panelId");

-- CreateIndex
CREATE INDEX "stage_handovers_fromAreaId_idx" ON "stage_handovers"("fromAreaId");

-- CreateIndex
CREATE INDEX "stage_handovers_toAreaId_idx" ON "stage_handovers"("toAreaId");

-- CreateIndex
CREATE INDEX "stage_handovers_handedById_idx" ON "stage_handovers"("handedById");

-- CreateIndex
CREATE INDEX "stage_handovers_receivedById_idx" ON "stage_handovers"("receivedById");

-- CreateIndex
CREATE INDEX "document_view_logs_factoryId_idx" ON "document_view_logs"("factoryId");

-- CreateIndex
CREATE INDEX "document_view_logs_revisionId_idx" ON "document_view_logs"("revisionId");

-- CreateIndex
CREATE INDEX "document_view_logs_operationId_idx" ON "document_view_logs"("operationId");

-- CreateIndex
CREATE INDEX "document_view_logs_userId_idx" ON "document_view_logs"("userId");

-- CreateIndex
CREATE INDEX "panel_location_events_panelId_createdAt_idx" ON "panel_location_events"("panelId", "createdAt");

-- CreateIndex
CREATE INDEX "panel_location_events_factoryId_idx" ON "panel_location_events"("factoryId");

-- CreateIndex
CREATE INDEX "panel_location_events_areaId_idx" ON "panel_location_events"("areaId");

-- CreateIndex
CREATE INDEX "panel_location_events_stationId_idx" ON "panel_location_events"("stationId");

-- CreateIndex
CREATE INDEX "panel_location_events_movedById_idx" ON "panel_location_events"("movedById");

-- CreateIndex
CREATE INDEX "inventory_locations_areaId_idx" ON "inventory_locations"("areaId");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_locations_factoryId_code_key" ON "inventory_locations"("factoryId", "code");

-- CreateIndex
CREATE INDEX "goods_receipts_purchaseOrderId_idx" ON "goods_receipts"("purchaseOrderId");

-- CreateIndex
CREATE INDEX "goods_receipts_receivedById_idx" ON "goods_receipts"("receivedById");

-- CreateIndex
CREATE UNIQUE INDEX "goods_receipts_factoryId_grnNo_key" ON "goods_receipts"("factoryId", "grnNo");

-- CreateIndex
CREATE INDEX "goods_receipt_lines_receiptId_idx" ON "goods_receipt_lines"("receiptId");

-- CreateIndex
CREATE INDEX "goods_receipt_lines_poLineId_idx" ON "goods_receipt_lines"("poLineId");

-- CreateIndex
CREATE INDEX "goods_receipt_lines_itemId_idx" ON "goods_receipt_lines"("itemId");

-- CreateIndex
CREATE INDEX "goods_receipt_lines_locationId_idx" ON "goods_receipt_lines"("locationId");

-- CreateIndex
CREATE INDEX "inventory_units_serialNo_idx" ON "inventory_units"("serialNo");

-- CreateIndex
CREATE INDEX "inventory_units_lotNo_idx" ON "inventory_units"("lotNo");

-- CreateIndex
CREATE INDEX "inventory_units_status_idx" ON "inventory_units"("status");

-- CreateIndex
CREATE INDEX "inventory_units_itemId_idx" ON "inventory_units"("itemId");

-- CreateIndex
CREATE INDEX "inventory_units_locationId_idx" ON "inventory_units"("locationId");

-- CreateIndex
CREATE INDEX "inventory_units_receiptLineId_idx" ON "inventory_units"("receiptLineId");

-- CreateIndex
CREATE INDEX "inventory_units_supplierId_idx" ON "inventory_units"("supplierId");

-- CreateIndex
CREATE INDEX "inventory_units_parentLotId_idx" ON "inventory_units"("parentLotId");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_units_factoryId_itemId_serialNo_key" ON "inventory_units"("factoryId", "itemId", "serialNo");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_units_factoryId_itemId_lotNo_key" ON "inventory_units"("factoryId", "itemId", "lotNo");

-- CreateIndex
CREATE INDEX "certificates_factoryId_idx" ON "certificates"("factoryId");

-- CreateIndex
CREATE INDEX "certificates_attachmentId_idx" ON "certificates"("attachmentId");

-- CreateIndex
CREATE INDEX "certificates_supplierId_idx" ON "certificates"("supplierId");

-- CreateIndex
CREATE INDEX "inventory_unit_certificates_certificateId_idx" ON "inventory_unit_certificates"("certificateId");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_unit_certificates_inventoryUnitId_certificateId_key" ON "inventory_unit_certificates"("inventoryUnitId", "certificateId");

-- CreateIndex
CREATE INDEX "kits_productionOrderId_idx" ON "kits"("productionOrderId");

-- CreateIndex
CREATE INDEX "kits_panelId_idx" ON "kits"("panelId");

-- CreateIndex
CREATE INDEX "kits_locationId_idx" ON "kits"("locationId");

-- CreateIndex
CREATE INDEX "kits_preparedById_idx" ON "kits"("preparedById");

-- CreateIndex
CREATE UNIQUE INDEX "kits_factoryId_kitNo_key" ON "kits"("factoryId", "kitNo");

-- CreateIndex
CREATE INDEX "kit_lines_kitId_idx" ON "kit_lines"("kitId");

-- CreateIndex
CREATE INDEX "kit_lines_itemId_idx" ON "kit_lines"("itemId");

-- CreateIndex
CREATE INDEX "kit_lines_designBomLineId_idx" ON "kit_lines"("designBomLineId");

-- CreateIndex
CREATE INDEX "kit_line_units_inventoryUnitId_idx" ON "kit_line_units"("inventoryUnitId");

-- CreateIndex
CREATE UNIQUE INDEX "kit_line_units_kitLineId_inventoryUnitId_key" ON "kit_line_units"("kitLineId", "inventoryUnitId");

-- CreateIndex
CREATE UNIQUE INDEX "material_transactions_idempotencyKey_key" ON "material_transactions"("idempotencyKey");

-- CreateIndex
CREATE INDEX "material_transactions_postingStatus_idx" ON "material_transactions"("postingStatus");

-- CreateIndex
CREATE INDEX "material_transactions_itemId_createdAt_idx" ON "material_transactions"("itemId", "createdAt");

-- CreateIndex
CREATE INDEX "material_transactions_factoryId_idx" ON "material_transactions"("factoryId");

-- CreateIndex
CREATE INDEX "material_transactions_inventoryUnitId_idx" ON "material_transactions"("inventoryUnitId");

-- CreateIndex
CREATE INDEX "material_transactions_fromLocationId_idx" ON "material_transactions"("fromLocationId");

-- CreateIndex
CREATE INDEX "material_transactions_toLocationId_idx" ON "material_transactions"("toLocationId");

-- CreateIndex
CREATE INDEX "material_transactions_productionOrderId_idx" ON "material_transactions"("productionOrderId");

-- CreateIndex
CREATE INDEX "material_transactions_panelId_idx" ON "material_transactions"("panelId");

-- CreateIndex
CREATE INDEX "material_transactions_integrationMessageId_idx" ON "material_transactions"("integrationMessageId");

-- CreateIndex
CREATE INDEX "material_transactions_performedById_idx" ON "material_transactions"("performedById");

-- CreateIndex
CREATE INDEX "scan_events_result_createdAt_idx" ON "scan_events"("result", "createdAt");

-- CreateIndex
CREATE INDEX "scan_events_factoryId_idx" ON "scan_events"("factoryId");

-- CreateIndex
CREATE INDEX "scan_events_stationId_idx" ON "scan_events"("stationId");

-- CreateIndex
CREATE INDEX "scan_events_panelId_idx" ON "scan_events"("panelId");

-- CreateIndex
CREATE INDEX "scan_events_operationId_idx" ON "scan_events"("operationId");

-- CreateIndex
CREATE INDEX "scan_events_designBomLineId_idx" ON "scan_events"("designBomLineId");

-- CreateIndex
CREATE INDEX "scan_events_inventoryUnitId_idx" ON "scan_events"("inventoryUnitId");

-- CreateIndex
CREATE INDEX "scan_events_expectedItemId_idx" ON "scan_events"("expectedItemId");

-- CreateIndex
CREATE INDEX "scan_events_userId_idx" ON "scan_events"("userId");

-- CreateIndex
CREATE INDEX "scan_events_deviationId_idx" ON "scan_events"("deviationId");

-- CreateIndex
CREATE INDEX "installed_components_inventoryUnitId_idx" ON "installed_components"("inventoryUnitId");

-- CreateIndex
CREATE INDEX "installed_components_factoryId_idx" ON "installed_components"("factoryId");

-- CreateIndex
CREATE INDEX "installed_components_panelId_idx" ON "installed_components"("panelId");

-- CreateIndex
CREATE INDEX "installed_components_operationId_idx" ON "installed_components"("operationId");

-- CreateIndex
CREATE INDEX "installed_components_designBomLineId_idx" ON "installed_components"("designBomLineId");

-- CreateIndex
CREATE INDEX "installed_components_itemId_idx" ON "installed_components"("itemId");

-- CreateIndex
CREATE INDEX "installed_components_installedById_idx" ON "installed_components"("installedById");

-- CreateIndex
CREATE INDEX "checkpoint_results_factoryId_idx" ON "checkpoint_results"("factoryId");

-- CreateIndex
CREATE INDEX "checkpoint_results_operationId_idx" ON "checkpoint_results"("operationId");

-- CreateIndex
CREATE INDEX "checkpoint_results_checkpointId_idx" ON "checkpoint_results"("checkpointId");

-- CreateIndex
CREATE INDEX "checkpoint_results_toolId_idx" ON "checkpoint_results"("toolId");

-- CreateIndex
CREATE INDEX "checkpoint_results_performedById_idx" ON "checkpoint_results"("performedById");

-- CreateIndex
CREATE INDEX "checkpoint_results_verifiedById_idx" ON "checkpoint_results"("verifiedById");

-- CreateIndex
CREATE INDEX "torque_records_panelId_jointRef_idx" ON "torque_records"("panelId", "jointRef");

-- CreateIndex
CREATE INDEX "torque_records_factoryId_idx" ON "torque_records"("factoryId");

-- CreateIndex
CREATE INDEX "torque_records_operationId_idx" ON "torque_records"("operationId");

-- CreateIndex
CREATE INDEX "torque_records_toolId_idx" ON "torque_records"("toolId");

-- CreateIndex
CREATE INDEX "torque_records_performedById_idx" ON "torque_records"("performedById");

-- CreateIndex
CREATE INDEX "torque_records_verifiedById_idx" ON "torque_records"("verifiedById");

-- CreateIndex
CREATE INDEX "wiring_check_records_factoryId_idx" ON "wiring_check_records"("factoryId");

-- CreateIndex
CREATE INDEX "wiring_check_records_panelId_idx" ON "wiring_check_records"("panelId");

-- CreateIndex
CREATE INDEX "wiring_check_records_wireListLineId_idx" ON "wiring_check_records"("wireListLineId");

-- CreateIndex
CREATE INDEX "wiring_check_records_checkedById_idx" ON "wiring_check_records"("checkedById");

-- CreateIndex
CREATE INDEX "operation_tool_use_operationId_idx" ON "operation_tool_use"("operationId");

-- CreateIndex
CREATE INDEX "operation_tool_use_toolId_idx" ON "operation_tool_use"("toolId");

-- CreateIndex
CREATE INDEX "operation_tool_use_usedById_idx" ON "operation_tool_use"("usedById");

-- CreateIndex
CREATE INDEX "genealogy_edges_parentType_parentId_idx" ON "genealogy_edges"("parentType", "parentId");

-- CreateIndex
CREATE INDEX "genealogy_edges_childType_childId_idx" ON "genealogy_edges"("childType", "childId");

-- CreateIndex
CREATE INDEX "genealogy_edges_factoryId_idx" ON "genealogy_edges"("factoryId");

-- CreateIndex
CREATE INDEX "inspections_panelId_idx" ON "inspections"("panelId");

-- CreateIndex
CREATE INDEX "inspections_operationId_idx" ON "inspections"("operationId");

-- CreateIndex
CREATE INDEX "inspections_receiptLineId_idx" ON "inspections"("receiptLineId");

-- CreateIndex
CREATE INDEX "inspections_inventoryUnitId_idx" ON "inspections"("inventoryUnitId");

-- CreateIndex
CREATE INDEX "inspections_itpLineId_idx" ON "inspections"("itpLineId");

-- CreateIndex
CREATE INDEX "inspections_formVersionId_idx" ON "inspections"("formVersionId");

-- CreateIndex
CREATE INDEX "inspections_inspectorId_idx" ON "inspections"("inspectorId");

-- CreateIndex
CREATE UNIQUE INDEX "inspections_factoryId_inspectionNo_key" ON "inspections"("factoryId", "inspectionNo");

-- CreateIndex
CREATE INDEX "inspection_results_inspectionId_idx" ON "inspection_results"("inspectionId");

-- CreateIndex
CREATE INDEX "inspection_results_defectCodeId_idx" ON "inspection_results"("defectCodeId");

-- CreateIndex
CREATE INDEX "ncrs_status_idx" ON "ncrs"("status");

-- CreateIndex
CREATE INDEX "ncrs_panelId_idx" ON "ncrs"("panelId");

-- CreateIndex
CREATE INDEX "ncrs_operationId_idx" ON "ncrs"("operationId");

-- CreateIndex
CREATE INDEX "ncrs_inventoryUnitId_idx" ON "ncrs"("inventoryUnitId");

-- CreateIndex
CREATE INDEX "ncrs_itemId_idx" ON "ncrs"("itemId");

-- CreateIndex
CREATE INDEX "ncrs_supplierId_idx" ON "ncrs"("supplierId");

-- CreateIndex
CREATE INDEX "ncrs_testResultId_idx" ON "ncrs"("testResultId");

-- CreateIndex
CREATE INDEX "ncrs_defectCodeId_idx" ON "ncrs"("defectCodeId");

-- CreateIndex
CREATE INDEX "ncrs_dispositionById_idx" ON "ncrs"("dispositionById");

-- CreateIndex
CREATE INDEX "ncrs_raisedById_idx" ON "ncrs"("raisedById");

-- CreateIndex
CREATE INDEX "ncrs_closedById_idx" ON "ncrs"("closedById");

-- CreateIndex
CREATE INDEX "ncrs_capaId_idx" ON "ncrs"("capaId");

-- CreateIndex
CREATE UNIQUE INDEX "ncrs_factoryId_ncrNo_key" ON "ncrs"("factoryId", "ncrNo");

-- CreateIndex
CREATE INDEX "rework_orders_panelId_idx" ON "rework_orders"("panelId");

-- CreateIndex
CREATE INDEX "rework_orders_ncrId_idx" ON "rework_orders"("ncrId");

-- CreateIndex
CREATE INDEX "rework_orders_assignedToId_idx" ON "rework_orders"("assignedToId");

-- CreateIndex
CREATE INDEX "rework_orders_verifiedById_idx" ON "rework_orders"("verifiedById");

-- CreateIndex
CREATE UNIQUE INDEX "rework_orders_factoryId_reworkNo_key" ON "rework_orders"("factoryId", "reworkNo");

-- CreateIndex
CREATE INDEX "deviations_panelId_idx" ON "deviations"("panelId");

-- CreateIndex
CREATE INDEX "deviations_productionOrderId_idx" ON "deviations"("productionOrderId");

-- CreateIndex
CREATE INDEX "deviations_itemId_idx" ON "deviations"("itemId");

-- CreateIndex
CREATE INDEX "deviations_alternateItemId_idx" ON "deviations"("alternateItemId");

-- CreateIndex
CREATE INDEX "deviations_reasonCodeId_idx" ON "deviations"("reasonCodeId");

-- CreateIndex
CREATE INDEX "deviations_requestedById_idx" ON "deviations"("requestedById");

-- CreateIndex
CREATE INDEX "deviations_approvedById_idx" ON "deviations"("approvedById");

-- CreateIndex
CREATE UNIQUE INDEX "deviations_factoryId_deviationNo_key" ON "deviations"("factoryId", "deviationNo");

-- CreateIndex
CREATE INDEX "capas_ownerId_idx" ON "capas"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "capas_factoryId_capaNo_key" ON "capas"("factoryId", "capaNo");

-- CreateIndex
CREATE INDEX "corrective_actions_factoryId_idx" ON "corrective_actions"("factoryId");

-- CreateIndex
CREATE INDEX "corrective_actions_capaId_idx" ON "corrective_actions"("capaId");

-- CreateIndex
CREATE INDEX "corrective_actions_ncrId_idx" ON "corrective_actions"("ncrId");

-- CreateIndex
CREATE INDEX "corrective_actions_incidentId_idx" ON "corrective_actions"("incidentId");

-- CreateIndex
CREATE INDEX "corrective_actions_ownerId_idx" ON "corrective_actions"("ownerId");

-- CreateIndex
CREATE INDEX "corrective_actions_verifiedById_idx" ON "corrective_actions"("verifiedById");

-- CreateIndex
CREATE INDEX "test_plans_familyId_idx" ON "test_plans"("familyId");

-- CreateIndex
CREATE INDEX "test_plans_approvedById_idx" ON "test_plans"("approvedById");

-- CreateIndex
CREATE UNIQUE INDEX "test_plans_factoryId_code_version_key" ON "test_plans"("factoryId", "code", "version");

-- CreateIndex
CREATE UNIQUE INDEX "test_plan_items_testPlanId_seq_key" ON "test_plan_items"("testPlanId", "seq");

-- CreateIndex
CREATE INDEX "test_runs_panelId_idx" ON "test_runs"("panelId");

-- CreateIndex
CREATE INDEX "test_runs_testPlanId_idx" ON "test_runs"("testPlanId");

-- CreateIndex
CREATE INDEX "test_runs_operationId_idx" ON "test_runs"("operationId");

-- CreateIndex
CREATE INDEX "test_runs_permitId_idx" ON "test_runs"("permitId");

-- CreateIndex
CREATE INDEX "test_runs_testerId_idx" ON "test_runs"("testerId");

-- CreateIndex
CREATE INDEX "test_runs_qcId_idx" ON "test_runs"("qcId");

-- CreateIndex
CREATE INDEX "test_runs_certificateAttachmentId_idx" ON "test_runs"("certificateAttachmentId");

-- CreateIndex
CREATE UNIQUE INDEX "test_runs_factoryId_runNo_key" ON "test_runs"("factoryId", "runNo");

-- CreateIndex
CREATE INDEX "test_results_testRunId_idx" ON "test_results"("testRunId");

-- CreateIndex
CREATE INDEX "test_results_testPlanItemId_idx" ON "test_results"("testPlanItemId");

-- CreateIndex
CREATE INDEX "test_results_toolId_idx" ON "test_results"("toolId");

-- CreateIndex
CREATE INDEX "test_results_recordedById_idx" ON "test_results"("recordedById");

-- CreateIndex
CREATE INDEX "test_results_retestOfId_idx" ON "test_results"("retestOfId");

-- CreateIndex
CREATE INDEX "fat_events_projectId_idx" ON "fat_events"("projectId");

-- CreateIndex
CREATE INDEX "fat_events_productionOrderId_idx" ON "fat_events"("productionOrderId");

-- CreateIndex
CREATE INDEX "fat_events_leadId_idx" ON "fat_events"("leadId");

-- CreateIndex
CREATE UNIQUE INDEX "fat_events_factoryId_fatNo_key" ON "fat_events"("factoryId", "fatNo");

-- CreateIndex
CREATE INDEX "fat_panels_panelId_idx" ON "fat_panels"("panelId");

-- CreateIndex
CREATE UNIQUE INDEX "fat_panels_fatId_panelId_key" ON "fat_panels"("fatId", "panelId");

-- CreateIndex
CREATE INDEX "punch_items_panelId_idx" ON "punch_items"("panelId");

-- CreateIndex
CREATE INDEX "punch_items_ownerId_idx" ON "punch_items"("ownerId");

-- CreateIndex
CREATE INDEX "punch_items_closedById_idx" ON "punch_items"("closedById");

-- CreateIndex
CREATE UNIQUE INDEX "punch_items_fatId_itemNo_key" ON "punch_items"("fatId", "itemNo");

-- CreateIndex
CREATE UNIQUE INDEX "dossiers_panelId_key" ON "dossiers"("panelId");

-- CreateIndex
CREATE INDEX "dossiers_factoryId_idx" ON "dossiers"("factoryId");

-- CreateIndex
CREATE INDEX "dossiers_releasedById_idx" ON "dossiers"("releasedById");

-- CreateIndex
CREATE INDEX "dossiers_attachmentId_idx" ON "dossiers"("attachmentId");

-- CreateIndex
CREATE INDEX "dossier_sections_attachmentId_idx" ON "dossier_sections"("attachmentId");

-- CreateIndex
CREATE UNIQUE INDEX "dossier_sections_dossierId_seq_key" ON "dossier_sections"("dossierId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "passports_panelId_key" ON "passports"("panelId");

-- CreateIndex
CREATE UNIQUE INDEX "passports_publicToken_key" ON "passports"("publicToken");

-- CreateIndex
CREATE INDEX "passports_factoryId_idx" ON "passports"("factoryId");

-- CreateIndex
CREATE INDEX "shipments_projectId_idx" ON "shipments"("projectId");

-- CreateIndex
CREATE INDEX "shipments_dispatchedById_idx" ON "shipments"("dispatchedById");

-- CreateIndex
CREATE UNIQUE INDEX "shipments_factoryId_shipmentNo_key" ON "shipments"("factoryId", "shipmentNo");

-- CreateIndex
CREATE UNIQUE INDEX "shipping_units_shipmentId_unitNo_key" ON "shipping_units"("shipmentId", "unitNo");

-- CreateIndex
CREATE INDEX "shipping_unit_contents_shippingUnitId_idx" ON "shipping_unit_contents"("shippingUnitId");

-- CreateIndex
CREATE INDEX "shipping_unit_contents_panelId_idx" ON "shipping_unit_contents"("panelId");

-- CreateIndex
CREATE INDEX "shipping_unit_contents_itemId_idx" ON "shipping_unit_contents"("itemId");

-- CreateIndex
CREATE INDEX "dispatch_scans_shipmentId_idx" ON "dispatch_scans"("shipmentId");

-- CreateIndex
CREATE INDEX "dispatch_scans_shippingUnitId_idx" ON "dispatch_scans"("shippingUnitId");

-- CreateIndex
CREATE INDEX "dispatch_scans_userId_idx" ON "dispatch_scans"("userId");

-- CreateIndex
CREATE INDEX "permits_status_idx" ON "permits"("status");

-- CreateIndex
CREATE INDEX "permits_areaId_idx" ON "permits"("areaId");

-- CreateIndex
CREATE INDEX "permits_stationId_idx" ON "permits"("stationId");

-- CreateIndex
CREATE INDEX "permits_requestedById_idx" ON "permits"("requestedById");

-- CreateIndex
CREATE INDEX "permits_issuedById_idx" ON "permits"("issuedById");

-- CreateIndex
CREATE INDEX "permits_closedById_idx" ON "permits"("closedById");

-- CreateIndex
CREATE INDEX "permits_panelId_idx" ON "permits"("panelId");

-- CreateIndex
CREATE UNIQUE INDEX "permits_factoryId_permitNo_key" ON "permits"("factoryId", "permitNo");

-- CreateIndex
CREATE INDEX "permit_approvals_approverId_idx" ON "permit_approvals"("approverId");

-- CreateIndex
CREATE UNIQUE INDEX "permit_approvals_permitId_step_key" ON "permit_approvals"("permitId", "step");

-- CreateIndex
CREATE INDEX "isolation_records_factoryId_idx" ON "isolation_records"("factoryId");

-- CreateIndex
CREATE INDEX "isolation_records_permitId_idx" ON "isolation_records"("permitId");

-- CreateIndex
CREATE INDEX "isolation_records_appliedById_idx" ON "isolation_records"("appliedById");

-- CreateIndex
CREATE INDEX "isolation_records_verifiedById_idx" ON "isolation_records"("verifiedById");

-- CreateIndex
CREATE INDEX "isolation_records_removedById_idx" ON "isolation_records"("removedById");

-- CreateIndex
CREATE INDEX "isolation_points_isolationId_idx" ON "isolation_points"("isolationId");

-- CreateIndex
CREATE INDEX "toolbox_talks_factoryId_idx" ON "toolbox_talks"("factoryId");

-- CreateIndex
CREATE INDEX "toolbox_talks_areaId_idx" ON "toolbox_talks"("areaId");

-- CreateIndex
CREATE INDEX "toolbox_talks_leaderId_idx" ON "toolbox_talks"("leaderId");

-- CreateIndex
CREATE INDEX "toolbox_attendance_employeeId_idx" ON "toolbox_attendance"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "toolbox_attendance_talkId_employeeId_key" ON "toolbox_attendance"("talkId", "employeeId");

-- CreateIndex
CREATE INDEX "ppe_checks_factoryId_idx" ON "ppe_checks"("factoryId");

-- CreateIndex
CREATE INDEX "ppe_checks_areaId_idx" ON "ppe_checks"("areaId");

-- CreateIndex
CREATE INDEX "ppe_checks_employeeId_idx" ON "ppe_checks"("employeeId");

-- CreateIndex
CREATE INDEX "ppe_checks_checkedById_idx" ON "ppe_checks"("checkedById");

-- CreateIndex
CREATE INDEX "safety_observations_areaId_idx" ON "safety_observations"("areaId");

-- CreateIndex
CREATE INDEX "safety_observations_reportedById_idx" ON "safety_observations"("reportedById");

-- CreateIndex
CREATE INDEX "safety_observations_safetyAlertId_idx" ON "safety_observations"("safetyAlertId");

-- CreateIndex
CREATE UNIQUE INDEX "safety_observations_factoryId_obsNo_key" ON "safety_observations"("factoryId", "obsNo");

-- CreateIndex
CREATE INDEX "incidents_areaId_idx" ON "incidents"("areaId");

-- CreateIndex
CREATE INDEX "incidents_injuredEmployeeId_idx" ON "incidents"("injuredEmployeeId");

-- CreateIndex
CREATE INDEX "incidents_reportedById_idx" ON "incidents"("reportedById");

-- CreateIndex
CREATE INDEX "incidents_investigatorId_idx" ON "incidents"("investigatorId");

-- CreateIndex
CREATE UNIQUE INDEX "incidents_factoryId_incidentNo_key" ON "incidents"("factoryId", "incidentNo");

-- CreateIndex
CREATE INDEX "restricted_zones_areaId_idx" ON "restricted_zones"("areaId");

-- CreateIndex
CREATE INDEX "restricted_zones_allowedSkillId_idx" ON "restricted_zones"("allowedSkillId");

-- CreateIndex
CREATE UNIQUE INDEX "restricted_zones_factoryId_code_key" ON "restricted_zones"("factoryId", "code");

-- CreateIndex
CREATE INDEX "cameras_areaId_idx" ON "cameras"("areaId");

-- CreateIndex
CREATE INDEX "cameras_stationId_idx" ON "cameras"("stationId");

-- CreateIndex
CREATE INDEX "cameras_retentionPolicyId_idx" ON "cameras"("retentionPolicyId");

-- CreateIndex
CREATE UNIQUE INDEX "cameras_factoryId_code_key" ON "cameras"("factoryId", "code");

-- CreateIndex
CREATE INDEX "camera_zones_cameraId_idx" ON "camera_zones"("cameraId");

-- CreateIndex
CREATE INDEX "camera_zones_restrictedZoneId_idx" ON "camera_zones"("restrictedZoneId");

-- CreateIndex
CREATE INDEX "vision_models_approvedById_idx" ON "vision_models"("approvedById");

-- CreateIndex
CREATE UNIQUE INDEX "vision_models_factoryId_code_version_key" ON "vision_models"("factoryId", "code", "version");

-- CreateIndex
CREATE INDEX "vision_inspections_factoryId_idx" ON "vision_inspections"("factoryId");

-- CreateIndex
CREATE INDEX "vision_inspections_panelId_idx" ON "vision_inspections"("panelId");

-- CreateIndex
CREATE INDEX "vision_inspections_operationId_idx" ON "vision_inspections"("operationId");

-- CreateIndex
CREATE INDEX "vision_inspections_cameraId_idx" ON "vision_inspections"("cameraId");

-- CreateIndex
CREATE INDEX "vision_inspections_modelId_idx" ON "vision_inspections"("modelId");

-- CreateIndex
CREATE INDEX "vision_inspections_imageAttachmentId_idx" ON "vision_inspections"("imageAttachmentId");

-- CreateIndex
CREATE INDEX "vision_inspections_reviewedById_idx" ON "vision_inspections"("reviewedById");

-- CreateIndex
CREATE INDEX "vision_findings_inspectionId_idx" ON "vision_findings"("inspectionId");

-- CreateIndex
CREATE INDEX "vision_findings_ncrId_idx" ON "vision_findings"("ncrId");

-- CreateIndex
CREATE INDEX "safety_alerts_status_idx" ON "safety_alerts"("status");

-- CreateIndex
CREATE INDEX "safety_alerts_cameraId_idx" ON "safety_alerts"("cameraId");

-- CreateIndex
CREATE INDEX "safety_alerts_areaId_idx" ON "safety_alerts"("areaId");

-- CreateIndex
CREATE INDEX "safety_alerts_snapshotAttachmentId_idx" ON "safety_alerts"("snapshotAttachmentId");

-- CreateIndex
CREATE INDEX "safety_alerts_permitId_idx" ON "safety_alerts"("permitId");

-- CreateIndex
CREATE INDEX "safety_alerts_acknowledgedById_idx" ON "safety_alerts"("acknowledgedById");

-- CreateIndex
CREATE UNIQUE INDEX "safety_alerts_factoryId_alertNo_key" ON "safety_alerts"("factoryId", "alertNo");

-- CreateIndex
CREATE UNIQUE INDEX "retention_policies_factoryId_code_key" ON "retention_policies"("factoryId", "code");

-- CreateIndex
CREATE INDEX "processing_activities_factoryId_idx" ON "processing_activities"("factoryId");

-- CreateIndex
CREATE INDEX "processing_activities_retentionPolicyId_idx" ON "processing_activities"("retentionPolicyId");

-- CreateIndex
CREATE INDEX "processing_activities_ownerId_idx" ON "processing_activities"("ownerId");

-- CreateIndex
CREATE INDEX "legal_holds_placedById_idx" ON "legal_holds"("placedById");

-- CreateIndex
CREATE UNIQUE INDEX "legal_holds_factoryId_holdNo_key" ON "legal_holds"("factoryId", "holdNo");

-- CreateIndex
CREATE INDEX "legal_hold_items_legalHoldId_idx" ON "legal_hold_items"("legalHoldId");

-- CreateIndex
CREATE INDEX "integration_endpoints_factoryId_idx" ON "integration_endpoints"("factoryId");

-- CreateIndex
CREATE UNIQUE INDEX "integration_messages_idempotencyKey_key" ON "integration_messages"("idempotencyKey");

-- CreateIndex
CREATE INDEX "integration_messages_status_createdAt_idx" ON "integration_messages"("status", "createdAt");

-- CreateIndex
CREATE INDEX "integration_messages_factoryId_idx" ON "integration_messages"("factoryId");

-- CreateIndex
CREATE INDEX "integration_messages_endpointId_idx" ON "integration_messages"("endpointId");

-- CreateIndex
CREATE INDEX "twin_scenes_factoryId_idx" ON "twin_scenes"("factoryId");

-- CreateIndex
CREATE INDEX "twin_scenes_modelAttachmentId_idx" ON "twin_scenes"("modelAttachmentId");

-- CreateIndex
CREATE INDEX "twin_objects_sceneId_idx" ON "twin_objects"("sceneId");

-- CreateIndex
CREATE INDEX "twin_objects_areaId_idx" ON "twin_objects"("areaId");

-- CreateIndex
CREATE INDEX "twin_objects_stationId_idx" ON "twin_objects"("stationId");

-- CreateIndex
CREATE INDEX "twin_objects_panelId_idx" ON "twin_objects"("panelId");

-- AddForeignKey
ALTER TABLE "factories" ADD CONSTRAINT "factories_enterpriseId_fkey" FOREIGN KEY ("enterpriseId") REFERENCES "enterprises"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "areas" ADD CONSTRAINT "areas_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stations" ADD CONSTRAINT "stations_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stations" ADD CONSTRAINT "stations_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_enterpriseId_fkey" FOREIGN KEY ("enterpriseId") REFERENCES "enterprises"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_scopes" ADD CONSTRAINT "user_scopes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_scopes" ADD CONSTRAINT "user_scopes_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_scopes" ADD CONSTRAINT "user_scopes_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "e_signatures" ADD CONSTRAINT "e_signatures_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "e_signatures" ADD CONSTRAINT "e_signatures_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_rules" ADD CONSTRAINT "notification_rules_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_centers" ADD CONSTRAINT "cost_centers_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_costCenterId_fkey" FOREIGN KEY ("costCenterId") REFERENCES "cost_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_supervisorId_fkey" FOREIGN KEY ("supervisorId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_leaderId_fkey" FOREIGN KEY ("leaderId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_patterns" ADD CONSTRAINT "shift_patterns_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_patternId_fkey" FOREIGN KEY ("patternId") REFERENCES "shift_patterns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_supervisorId_fkey" FOREIGN KEY ("supervisorId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "skills" ADD CONSTRAINT "skills_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_skills" ADD CONSTRAINT "employee_skills_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_skills" ADD CONSTRAINT "employee_skills_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_skills" ADD CONSTRAINT "employee_skills_assessedById_fkey" FOREIGN KEY ("assessedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_classes" ADD CONSTRAINT "item_classes_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_itemClassId_fkey" FOREIGN KEY ("itemClassId") REFERENCES "item_classes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_uomId_fkey" FOREIGN KEY ("uomId") REFERENCES "uoms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "manufacturers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_alternates" ADD CONSTRAINT "item_alternates_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_alternates" ADD CONSTRAINT "item_alternates_alternateId_fkey" FOREIGN KEY ("alternateId") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_alternates" ADD CONSTRAINT "item_alternates_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approved_vendors" ADD CONSTRAINT "approved_vendors_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approved_vendors" ADD CONSTRAINT "approved_vendors_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approved_vendors" ADD CONSTRAINT "approved_vendors_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approved_vendors" ADD CONSTRAINT "approved_vendors_itemClassId_fkey" FOREIGN KEY ("itemClassId") REFERENCES "item_classes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approved_vendors" ADD CONSTRAINT "approved_vendors_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "manufacturers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approved_vendors" ADD CONSTRAINT "approved_vendors_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_salesOrderId_fkey" FOREIGN KEY ("salesOrderId") REFERENCES "sales_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "product_families"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "purchase_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_salesOrderLineId_fkey" FOREIGN KEY ("salesOrderLineId") REFERENCES "sales_order_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "product_families"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_revisions" ADD CONSTRAINT "document_revisions_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_revisions" ADD CONSTRAINT "document_revisions_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "attachments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_revisions" ADD CONSTRAINT "document_revisions_ecnId_fkey" FOREIGN KEY ("ecnId") REFERENCES "ecns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_approvals" ADD CONSTRAINT "document_approvals_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "document_revisions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_approvals" ADD CONSTRAINT "document_approvals_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_transmittals" ADD CONSTRAINT "document_transmittals_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_transmittals" ADD CONSTRAINT "document_transmittals_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_transmittals" ADD CONSTRAINT "document_transmittals_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transmittal_items" ADD CONSTRAINT "transmittal_items_transmittalId_fkey" FOREIGN KEY ("transmittalId") REFERENCES "document_transmittals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transmittal_items" ADD CONSTRAINT "transmittal_items_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "document_revisions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cad_imports" ADD CONSTRAINT "cad_imports_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cad_imports" ADD CONSTRAINT "cad_imports_salesOrderLineId_fkey" FOREIGN KEY ("salesOrderLineId") REFERENCES "sales_order_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cad_imports" ADD CONSTRAINT "cad_imports_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "attachments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cad_imports" ADD CONSTRAINT "cad_imports_importedById_fkey" FOREIGN KEY ("importedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_boms" ADD CONSTRAINT "design_boms_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_boms" ADD CONSTRAINT "design_boms_salesOrderLineId_fkey" FOREIGN KEY ("salesOrderLineId") REFERENCES "sales_order_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_boms" ADD CONSTRAINT "design_boms_cadImportId_fkey" FOREIGN KEY ("cadImportId") REFERENCES "cad_imports"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_boms" ADD CONSTRAINT "design_boms_releasedById_fkey" FOREIGN KEY ("releasedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_bom_lines" ADD CONSTRAINT "design_bom_lines_designBomId_fkey" FOREIGN KEY ("designBomId") REFERENCES "design_boms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_bom_lines" ADD CONSTRAINT "design_bom_lines_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wire_list_lines" ADD CONSTRAINT "wire_list_lines_designBomId_fkey" FOREIGN KEY ("designBomId") REFERENCES "design_boms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecns" ADD CONSTRAINT "ecns_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecns" ADD CONSTRAINT "ecns_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecns" ADD CONSTRAINT "ecns_salesOrderLineId_fkey" FOREIGN KEY ("salesOrderLineId") REFERENCES "sales_order_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecns" ADD CONSTRAINT "ecns_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecns" ADD CONSTRAINT "ecns_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecn_impacts" ADD CONSTRAINT "ecn_impacts_ecnId_fkey" FOREIGN KEY ("ecnId") REFERENCES "ecns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecn_impacts" ADD CONSTRAINT "ecn_impacts_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecn_impacts" ADD CONSTRAINT "ecn_impacts_reworkOrderId_fkey" FOREIGN KEY ("reworkOrderId") REFERENCES "rework_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "technical_queries" ADD CONSTRAINT "technical_queries_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "technical_queries" ADD CONSTRAINT "technical_queries_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "technical_queries" ADD CONSTRAINT "technical_queries_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "technical_queries" ADD CONSTRAINT "technical_queries_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "panel_operations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "technical_queries" ADD CONSTRAINT "technical_queries_raisedById_fkey" FOREIGN KEY ("raisedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "technical_queries" ADD CONSTRAINT "technical_queries_answeredById_fkey" FOREIGN KEY ("answeredById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "technical_queries" ADD CONSTRAINT "technical_queries_resultingEcnId_fkey" FOREIGN KEY ("resultingEcnId") REFERENCES "ecns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_families" ADD CONSTRAINT "product_families_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stages" ADD CONSTRAINT "stages_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routing_templates" ADD CONSTRAINT "routing_templates_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routing_templates" ADD CONSTRAINT "routing_templates_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "product_families"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routing_templates" ADD CONSTRAINT "routing_templates_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routing_operations" ADD CONSTRAINT "routing_operations_routingId_fkey" FOREIGN KEY ("routingId") REFERENCES "routing_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routing_operations" ADD CONSTRAINT "routing_operations_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "stages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routing_operations" ADD CONSTRAINT "routing_operations_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "skills"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routing_operations" ADD CONSTRAINT "routing_operations_instructionsDocId_fkey" FOREIGN KEY ("instructionsDocId") REFERENCES "documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routing_op_dependencies" ADD CONSTRAINT "routing_op_dependencies_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "routing_operations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routing_op_dependencies" ADD CONSTRAINT "routing_op_dependencies_predecessorId_fkey" FOREIGN KEY ("predecessorId") REFERENCES "routing_operations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkpoint_definitions" ADD CONSTRAINT "checkpoint_definitions_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkpoint_matrix" ADD CONSTRAINT "checkpoint_matrix_routingOperationId_fkey" FOREIGN KEY ("routingOperationId") REFERENCES "routing_operations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkpoint_matrix" ADD CONSTRAINT "checkpoint_matrix_checkpointId_fkey" FOREIGN KEY ("checkpointId") REFERENCES "checkpoint_definitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkpoint_matrix" ADD CONSTRAINT "checkpoint_matrix_itemClassId_fkey" FOREIGN KEY ("itemClassId") REFERENCES "item_classes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkpoint_matrix" ADD CONSTRAINT "checkpoint_matrix_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form_templates" ADD CONSTRAINT "form_templates_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form_template_versions" ADD CONSTRAINT "form_template_versions_formId_fkey" FOREIGN KEY ("formId") REFERENCES "form_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form_template_versions" ADD CONSTRAINT "form_template_versions_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "itps" ADD CONSTRAINT "itps_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "itps" ADD CONSTRAINT "itps_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "product_families"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "itps" ADD CONSTRAINT "itps_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "itps" ADD CONSTRAINT "itps_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "itp_lines" ADD CONSTRAINT "itp_lines_itpId_fkey" FOREIGN KEY ("itpId") REFERENCES "itps"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "itp_lines" ADD CONSTRAINT "itp_lines_checkpointId_fkey" FOREIGN KEY ("checkpointId") REFERENCES "checkpoint_definitions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "itp_lines" ADD CONSTRAINT "itp_lines_formId_fkey" FOREIGN KEY ("formId") REFERENCES "form_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reason_codes" ADD CONSTRAINT "reason_codes_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "defect_codes" ADD CONSTRAINT "defect_codes_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tools" ADD CONSTRAINT "tools_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tools" ADD CONSTRAINT "tools_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calibration_records" ADD CONSTRAINT "calibration_records_toolId_fkey" FOREIGN KEY ("toolId") REFERENCES "tools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calibration_records" ADD CONSTRAINT "calibration_records_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "attachments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calibration_records" ADD CONSTRAINT "calibration_records_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_salesOrderLineId_fkey" FOREIGN KEY ("salesOrderLineId") REFERENCES "sales_order_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "product_families"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_routingId_fkey" FOREIGN KEY ("routingId") REFERENCES "routing_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_designBomId_fkey" FOREIGN KEY ("designBomId") REFERENCES "design_boms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_itpId_fkey" FOREIGN KEY ("itpId") REFERENCES "itps"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_testPlanId_fkey" FOREIGN KEY ("testPlanId") REFERENCES "test_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_releasedById_fkey" FOREIGN KEY ("releasedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_units" ADD CONSTRAINT "panel_units_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_units" ADD CONSTRAINT "panel_units_productionOrderId_fkey" FOREIGN KEY ("productionOrderId") REFERENCES "production_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_units" ADD CONSTRAINT "panel_units_currentAreaId_fkey" FOREIGN KEY ("currentAreaId") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_units" ADD CONSTRAINT "panel_units_currentStationId_fkey" FOREIGN KEY ("currentStationId") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_units" ADD CONSTRAINT "panel_units_parentPanelId_fkey" FOREIGN KEY ("parentPanelId") REFERENCES "panel_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_operations" ADD CONSTRAINT "panel_operations_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_operations" ADD CONSTRAINT "panel_operations_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_operations" ADD CONSTRAINT "panel_operations_routingOperationId_fkey" FOREIGN KEY ("routingOperationId") REFERENCES "routing_operations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_operations" ADD CONSTRAINT "panel_operations_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "stages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_operations" ADD CONSTRAINT "panel_operations_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_operations" ADD CONSTRAINT "panel_operations_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_operations" ADD CONSTRAINT "panel_operations_performedById_fkey" FOREIGN KEY ("performedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_operations" ADD CONSTRAINT "panel_operations_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_operations" ADD CONSTRAINT "panel_operations_holdReleasedById_fkey" FOREIGN KEY ("holdReleasedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_operations" ADD CONSTRAINT "panel_operations_documentRevisionId_fkey" FOREIGN KEY ("documentRevisionId") REFERENCES "document_revisions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_operation_dependencies" ADD CONSTRAINT "panel_operation_dependencies_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "panel_operations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_operation_dependencies" ADD CONSTRAINT "panel_operation_dependencies_predecessorId_fkey" FOREIGN KEY ("predecessorId") REFERENCES "panel_operations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_assignments" ADD CONSTRAINT "task_assignments_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_assignments" ADD CONSTRAINT "task_assignments_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "panel_operations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_assignments" ADD CONSTRAINT "task_assignments_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_assignments" ADD CONSTRAINT "task_assignments_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_assignments" ADD CONSTRAINT "task_assignments_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operation_labour" ADD CONSTRAINT "operation_labour_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operation_labour" ADD CONSTRAINT "operation_labour_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "panel_operations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operation_labour" ADD CONSTRAINT "operation_labour_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operation_labour" ADD CONSTRAINT "operation_labour_reasonCodeId_fkey" FOREIGN KEY ("reasonCodeId") REFERENCES "reason_codes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operation_labour" ADD CONSTRAINT "operation_labour_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "andon_calls" ADD CONSTRAINT "andon_calls_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "andon_calls" ADD CONSTRAINT "andon_calls_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "stations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "andon_calls" ADD CONSTRAINT "andon_calls_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "andon_calls" ADD CONSTRAINT "andon_calls_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "panel_operations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "andon_calls" ADD CONSTRAINT "andon_calls_reasonCodeId_fkey" FOREIGN KEY ("reasonCodeId") REFERENCES "reason_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "andon_calls" ADD CONSTRAINT "andon_calls_raisedById_fkey" FOREIGN KEY ("raisedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "andon_calls" ADD CONSTRAINT "andon_calls_acknowledgedById_fkey" FOREIGN KEY ("acknowledgedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holds" ADD CONSTRAINT "holds_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holds" ADD CONSTRAINT "holds_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holds" ADD CONSTRAINT "holds_productionOrderId_fkey" FOREIGN KEY ("productionOrderId") REFERENCES "production_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holds" ADD CONSTRAINT "holds_inventoryUnitId_fkey" FOREIGN KEY ("inventoryUnitId") REFERENCES "inventory_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holds" ADD CONSTRAINT "holds_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holds" ADD CONSTRAINT "holds_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "panel_operations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holds" ADD CONSTRAINT "holds_ncrId_fkey" FOREIGN KEY ("ncrId") REFERENCES "ncrs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holds" ADD CONSTRAINT "holds_placedById_fkey" FOREIGN KEY ("placedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holds" ADD CONSTRAINT "holds_releasedById_fkey" FOREIGN KEY ("releasedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stage_handovers" ADD CONSTRAINT "stage_handovers_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stage_handovers" ADD CONSTRAINT "stage_handovers_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stage_handovers" ADD CONSTRAINT "stage_handovers_fromAreaId_fkey" FOREIGN KEY ("fromAreaId") REFERENCES "areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stage_handovers" ADD CONSTRAINT "stage_handovers_toAreaId_fkey" FOREIGN KEY ("toAreaId") REFERENCES "areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stage_handovers" ADD CONSTRAINT "stage_handovers_handedById_fkey" FOREIGN KEY ("handedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stage_handovers" ADD CONSTRAINT "stage_handovers_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_view_logs" ADD CONSTRAINT "document_view_logs_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_view_logs" ADD CONSTRAINT "document_view_logs_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "document_revisions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_view_logs" ADD CONSTRAINT "document_view_logs_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "panel_operations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_view_logs" ADD CONSTRAINT "document_view_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_location_events" ADD CONSTRAINT "panel_location_events_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_location_events" ADD CONSTRAINT "panel_location_events_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_location_events" ADD CONSTRAINT "panel_location_events_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_location_events" ADD CONSTRAINT "panel_location_events_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "panel_location_events" ADD CONSTRAINT "panel_location_events_movedById_fkey" FOREIGN KEY ("movedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_locations" ADD CONSTRAINT "inventory_locations_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_locations" ADD CONSTRAINT "inventory_locations_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "goods_receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_poLineId_fkey" FOREIGN KEY ("poLineId") REFERENCES "purchase_order_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "inventory_locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_units" ADD CONSTRAINT "inventory_units_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_units" ADD CONSTRAINT "inventory_units_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_units" ADD CONSTRAINT "inventory_units_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "inventory_locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_units" ADD CONSTRAINT "inventory_units_receiptLineId_fkey" FOREIGN KEY ("receiptLineId") REFERENCES "goods_receipt_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_units" ADD CONSTRAINT "inventory_units_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_units" ADD CONSTRAINT "inventory_units_parentLotId_fkey" FOREIGN KEY ("parentLotId") REFERENCES "inventory_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "attachments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_unit_certificates" ADD CONSTRAINT "inventory_unit_certificates_inventoryUnitId_fkey" FOREIGN KEY ("inventoryUnitId") REFERENCES "inventory_units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_unit_certificates" ADD CONSTRAINT "inventory_unit_certificates_certificateId_fkey" FOREIGN KEY ("certificateId") REFERENCES "certificates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kits" ADD CONSTRAINT "kits_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kits" ADD CONSTRAINT "kits_productionOrderId_fkey" FOREIGN KEY ("productionOrderId") REFERENCES "production_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kits" ADD CONSTRAINT "kits_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kits" ADD CONSTRAINT "kits_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "inventory_locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kits" ADD CONSTRAINT "kits_preparedById_fkey" FOREIGN KEY ("preparedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kit_lines" ADD CONSTRAINT "kit_lines_kitId_fkey" FOREIGN KEY ("kitId") REFERENCES "kits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kit_lines" ADD CONSTRAINT "kit_lines_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kit_lines" ADD CONSTRAINT "kit_lines_designBomLineId_fkey" FOREIGN KEY ("designBomLineId") REFERENCES "design_bom_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kit_line_units" ADD CONSTRAINT "kit_line_units_kitLineId_fkey" FOREIGN KEY ("kitLineId") REFERENCES "kit_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kit_line_units" ADD CONSTRAINT "kit_line_units_inventoryUnitId_fkey" FOREIGN KEY ("inventoryUnitId") REFERENCES "inventory_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_transactions" ADD CONSTRAINT "material_transactions_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_transactions" ADD CONSTRAINT "material_transactions_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_transactions" ADD CONSTRAINT "material_transactions_inventoryUnitId_fkey" FOREIGN KEY ("inventoryUnitId") REFERENCES "inventory_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_transactions" ADD CONSTRAINT "material_transactions_fromLocationId_fkey" FOREIGN KEY ("fromLocationId") REFERENCES "inventory_locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_transactions" ADD CONSTRAINT "material_transactions_toLocationId_fkey" FOREIGN KEY ("toLocationId") REFERENCES "inventory_locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_transactions" ADD CONSTRAINT "material_transactions_productionOrderId_fkey" FOREIGN KEY ("productionOrderId") REFERENCES "production_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_transactions" ADD CONSTRAINT "material_transactions_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_transactions" ADD CONSTRAINT "material_transactions_integrationMessageId_fkey" FOREIGN KEY ("integrationMessageId") REFERENCES "integration_messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_transactions" ADD CONSTRAINT "material_transactions_performedById_fkey" FOREIGN KEY ("performedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scan_events" ADD CONSTRAINT "scan_events_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scan_events" ADD CONSTRAINT "scan_events_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scan_events" ADD CONSTRAINT "scan_events_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scan_events" ADD CONSTRAINT "scan_events_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "panel_operations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scan_events" ADD CONSTRAINT "scan_events_designBomLineId_fkey" FOREIGN KEY ("designBomLineId") REFERENCES "design_bom_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scan_events" ADD CONSTRAINT "scan_events_inventoryUnitId_fkey" FOREIGN KEY ("inventoryUnitId") REFERENCES "inventory_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scan_events" ADD CONSTRAINT "scan_events_expectedItemId_fkey" FOREIGN KEY ("expectedItemId") REFERENCES "items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scan_events" ADD CONSTRAINT "scan_events_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scan_events" ADD CONSTRAINT "scan_events_deviationId_fkey" FOREIGN KEY ("deviationId") REFERENCES "deviations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installed_components" ADD CONSTRAINT "installed_components_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installed_components" ADD CONSTRAINT "installed_components_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installed_components" ADD CONSTRAINT "installed_components_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "panel_operations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installed_components" ADD CONSTRAINT "installed_components_designBomLineId_fkey" FOREIGN KEY ("designBomLineId") REFERENCES "design_bom_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installed_components" ADD CONSTRAINT "installed_components_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installed_components" ADD CONSTRAINT "installed_components_inventoryUnitId_fkey" FOREIGN KEY ("inventoryUnitId") REFERENCES "inventory_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installed_components" ADD CONSTRAINT "installed_components_installedById_fkey" FOREIGN KEY ("installedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkpoint_results" ADD CONSTRAINT "checkpoint_results_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkpoint_results" ADD CONSTRAINT "checkpoint_results_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "panel_operations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkpoint_results" ADD CONSTRAINT "checkpoint_results_checkpointId_fkey" FOREIGN KEY ("checkpointId") REFERENCES "checkpoint_definitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkpoint_results" ADD CONSTRAINT "checkpoint_results_toolId_fkey" FOREIGN KEY ("toolId") REFERENCES "tools"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkpoint_results" ADD CONSTRAINT "checkpoint_results_performedById_fkey" FOREIGN KEY ("performedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checkpoint_results" ADD CONSTRAINT "checkpoint_results_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "torque_records" ADD CONSTRAINT "torque_records_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "torque_records" ADD CONSTRAINT "torque_records_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "torque_records" ADD CONSTRAINT "torque_records_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "panel_operations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "torque_records" ADD CONSTRAINT "torque_records_toolId_fkey" FOREIGN KEY ("toolId") REFERENCES "tools"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "torque_records" ADD CONSTRAINT "torque_records_performedById_fkey" FOREIGN KEY ("performedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "torque_records" ADD CONSTRAINT "torque_records_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wiring_check_records" ADD CONSTRAINT "wiring_check_records_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wiring_check_records" ADD CONSTRAINT "wiring_check_records_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wiring_check_records" ADD CONSTRAINT "wiring_check_records_wireListLineId_fkey" FOREIGN KEY ("wireListLineId") REFERENCES "wire_list_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wiring_check_records" ADD CONSTRAINT "wiring_check_records_checkedById_fkey" FOREIGN KEY ("checkedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operation_tool_use" ADD CONSTRAINT "operation_tool_use_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "panel_operations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operation_tool_use" ADD CONSTRAINT "operation_tool_use_toolId_fkey" FOREIGN KEY ("toolId") REFERENCES "tools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operation_tool_use" ADD CONSTRAINT "operation_tool_use_usedById_fkey" FOREIGN KEY ("usedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "genealogy_edges" ADD CONSTRAINT "genealogy_edges_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "panel_operations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_receiptLineId_fkey" FOREIGN KEY ("receiptLineId") REFERENCES "goods_receipt_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_inventoryUnitId_fkey" FOREIGN KEY ("inventoryUnitId") REFERENCES "inventory_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_itpLineId_fkey" FOREIGN KEY ("itpLineId") REFERENCES "itp_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_formVersionId_fkey" FOREIGN KEY ("formVersionId") REFERENCES "form_template_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_inspectorId_fkey" FOREIGN KEY ("inspectorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_results" ADD CONSTRAINT "inspection_results_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "inspections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_results" ADD CONSTRAINT "inspection_results_defectCodeId_fkey" FOREIGN KEY ("defectCodeId") REFERENCES "defect_codes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ncrs" ADD CONSTRAINT "ncrs_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ncrs" ADD CONSTRAINT "ncrs_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ncrs" ADD CONSTRAINT "ncrs_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "panel_operations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ncrs" ADD CONSTRAINT "ncrs_inventoryUnitId_fkey" FOREIGN KEY ("inventoryUnitId") REFERENCES "inventory_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ncrs" ADD CONSTRAINT "ncrs_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ncrs" ADD CONSTRAINT "ncrs_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ncrs" ADD CONSTRAINT "ncrs_testResultId_fkey" FOREIGN KEY ("testResultId") REFERENCES "test_results"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ncrs" ADD CONSTRAINT "ncrs_defectCodeId_fkey" FOREIGN KEY ("defectCodeId") REFERENCES "defect_codes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ncrs" ADD CONSTRAINT "ncrs_dispositionById_fkey" FOREIGN KEY ("dispositionById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ncrs" ADD CONSTRAINT "ncrs_raisedById_fkey" FOREIGN KEY ("raisedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ncrs" ADD CONSTRAINT "ncrs_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ncrs" ADD CONSTRAINT "ncrs_capaId_fkey" FOREIGN KEY ("capaId") REFERENCES "capas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rework_orders" ADD CONSTRAINT "rework_orders_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rework_orders" ADD CONSTRAINT "rework_orders_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rework_orders" ADD CONSTRAINT "rework_orders_ncrId_fkey" FOREIGN KEY ("ncrId") REFERENCES "ncrs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rework_orders" ADD CONSTRAINT "rework_orders_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rework_orders" ADD CONSTRAINT "rework_orders_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deviations" ADD CONSTRAINT "deviations_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deviations" ADD CONSTRAINT "deviations_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deviations" ADD CONSTRAINT "deviations_productionOrderId_fkey" FOREIGN KEY ("productionOrderId") REFERENCES "production_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deviations" ADD CONSTRAINT "deviations_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deviations" ADD CONSTRAINT "deviations_alternateItemId_fkey" FOREIGN KEY ("alternateItemId") REFERENCES "items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deviations" ADD CONSTRAINT "deviations_reasonCodeId_fkey" FOREIGN KEY ("reasonCodeId") REFERENCES "reason_codes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deviations" ADD CONSTRAINT "deviations_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deviations" ADD CONSTRAINT "deviations_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capas" ADD CONSTRAINT "capas_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capas" ADD CONSTRAINT "capas_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corrective_actions" ADD CONSTRAINT "corrective_actions_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corrective_actions" ADD CONSTRAINT "corrective_actions_capaId_fkey" FOREIGN KEY ("capaId") REFERENCES "capas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corrective_actions" ADD CONSTRAINT "corrective_actions_ncrId_fkey" FOREIGN KEY ("ncrId") REFERENCES "ncrs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corrective_actions" ADD CONSTRAINT "corrective_actions_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "incidents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corrective_actions" ADD CONSTRAINT "corrective_actions_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corrective_actions" ADD CONSTRAINT "corrective_actions_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_plans" ADD CONSTRAINT "test_plans_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_plans" ADD CONSTRAINT "test_plans_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "product_families"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_plans" ADD CONSTRAINT "test_plans_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_plan_items" ADD CONSTRAINT "test_plan_items_testPlanId_fkey" FOREIGN KEY ("testPlanId") REFERENCES "test_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_runs" ADD CONSTRAINT "test_runs_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_runs" ADD CONSTRAINT "test_runs_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_runs" ADD CONSTRAINT "test_runs_testPlanId_fkey" FOREIGN KEY ("testPlanId") REFERENCES "test_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_runs" ADD CONSTRAINT "test_runs_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "panel_operations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_runs" ADD CONSTRAINT "test_runs_permitId_fkey" FOREIGN KEY ("permitId") REFERENCES "permits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_runs" ADD CONSTRAINT "test_runs_testerId_fkey" FOREIGN KEY ("testerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_runs" ADD CONSTRAINT "test_runs_qcId_fkey" FOREIGN KEY ("qcId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_runs" ADD CONSTRAINT "test_runs_certificateAttachmentId_fkey" FOREIGN KEY ("certificateAttachmentId") REFERENCES "attachments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_results" ADD CONSTRAINT "test_results_testRunId_fkey" FOREIGN KEY ("testRunId") REFERENCES "test_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_results" ADD CONSTRAINT "test_results_testPlanItemId_fkey" FOREIGN KEY ("testPlanItemId") REFERENCES "test_plan_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_results" ADD CONSTRAINT "test_results_toolId_fkey" FOREIGN KEY ("toolId") REFERENCES "tools"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_results" ADD CONSTRAINT "test_results_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_results" ADD CONSTRAINT "test_results_retestOfId_fkey" FOREIGN KEY ("retestOfId") REFERENCES "test_results"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fat_events" ADD CONSTRAINT "fat_events_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fat_events" ADD CONSTRAINT "fat_events_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fat_events" ADD CONSTRAINT "fat_events_productionOrderId_fkey" FOREIGN KEY ("productionOrderId") REFERENCES "production_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fat_events" ADD CONSTRAINT "fat_events_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fat_panels" ADD CONSTRAINT "fat_panels_fatId_fkey" FOREIGN KEY ("fatId") REFERENCES "fat_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fat_panels" ADD CONSTRAINT "fat_panels_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "punch_items" ADD CONSTRAINT "punch_items_fatId_fkey" FOREIGN KEY ("fatId") REFERENCES "fat_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "punch_items" ADD CONSTRAINT "punch_items_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "punch_items" ADD CONSTRAINT "punch_items_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "punch_items" ADD CONSTRAINT "punch_items_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dossiers" ADD CONSTRAINT "dossiers_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dossiers" ADD CONSTRAINT "dossiers_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dossiers" ADD CONSTRAINT "dossiers_releasedById_fkey" FOREIGN KEY ("releasedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dossiers" ADD CONSTRAINT "dossiers_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "attachments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dossier_sections" ADD CONSTRAINT "dossier_sections_dossierId_fkey" FOREIGN KEY ("dossierId") REFERENCES "dossiers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dossier_sections" ADD CONSTRAINT "dossier_sections_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "attachments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "passports" ADD CONSTRAINT "passports_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "passports" ADD CONSTRAINT "passports_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_dispatchedById_fkey" FOREIGN KEY ("dispatchedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipping_units" ADD CONSTRAINT "shipping_units_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "shipments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipping_unit_contents" ADD CONSTRAINT "shipping_unit_contents_shippingUnitId_fkey" FOREIGN KEY ("shippingUnitId") REFERENCES "shipping_units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipping_unit_contents" ADD CONSTRAINT "shipping_unit_contents_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipping_unit_contents" ADD CONSTRAINT "shipping_unit_contents_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch_scans" ADD CONSTRAINT "dispatch_scans_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "shipments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch_scans" ADD CONSTRAINT "dispatch_scans_shippingUnitId_fkey" FOREIGN KEY ("shippingUnitId") REFERENCES "shipping_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch_scans" ADD CONSTRAINT "dispatch_scans_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permits" ADD CONSTRAINT "permits_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permits" ADD CONSTRAINT "permits_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permits" ADD CONSTRAINT "permits_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permits" ADD CONSTRAINT "permits_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permits" ADD CONSTRAINT "permits_issuedById_fkey" FOREIGN KEY ("issuedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permits" ADD CONSTRAINT "permits_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permits" ADD CONSTRAINT "permits_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permit_approvals" ADD CONSTRAINT "permit_approvals_permitId_fkey" FOREIGN KEY ("permitId") REFERENCES "permits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permit_approvals" ADD CONSTRAINT "permit_approvals_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "isolation_records" ADD CONSTRAINT "isolation_records_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "isolation_records" ADD CONSTRAINT "isolation_records_permitId_fkey" FOREIGN KEY ("permitId") REFERENCES "permits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "isolation_records" ADD CONSTRAINT "isolation_records_appliedById_fkey" FOREIGN KEY ("appliedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "isolation_records" ADD CONSTRAINT "isolation_records_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "isolation_records" ADD CONSTRAINT "isolation_records_removedById_fkey" FOREIGN KEY ("removedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "isolation_points" ADD CONSTRAINT "isolation_points_isolationId_fkey" FOREIGN KEY ("isolationId") REFERENCES "isolation_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "toolbox_talks" ADD CONSTRAINT "toolbox_talks_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "toolbox_talks" ADD CONSTRAINT "toolbox_talks_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "toolbox_talks" ADD CONSTRAINT "toolbox_talks_leaderId_fkey" FOREIGN KEY ("leaderId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "toolbox_attendance" ADD CONSTRAINT "toolbox_attendance_talkId_fkey" FOREIGN KEY ("talkId") REFERENCES "toolbox_talks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "toolbox_attendance" ADD CONSTRAINT "toolbox_attendance_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppe_checks" ADD CONSTRAINT "ppe_checks_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppe_checks" ADD CONSTRAINT "ppe_checks_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppe_checks" ADD CONSTRAINT "ppe_checks_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppe_checks" ADD CONSTRAINT "ppe_checks_checkedById_fkey" FOREIGN KEY ("checkedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_observations" ADD CONSTRAINT "safety_observations_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_observations" ADD CONSTRAINT "safety_observations_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_observations" ADD CONSTRAINT "safety_observations_reportedById_fkey" FOREIGN KEY ("reportedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_observations" ADD CONSTRAINT "safety_observations_safetyAlertId_fkey" FOREIGN KEY ("safetyAlertId") REFERENCES "safety_alerts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_injuredEmployeeId_fkey" FOREIGN KEY ("injuredEmployeeId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_reportedById_fkey" FOREIGN KEY ("reportedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_investigatorId_fkey" FOREIGN KEY ("investigatorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restricted_zones" ADD CONSTRAINT "restricted_zones_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restricted_zones" ADD CONSTRAINT "restricted_zones_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restricted_zones" ADD CONSTRAINT "restricted_zones_allowedSkillId_fkey" FOREIGN KEY ("allowedSkillId") REFERENCES "skills"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cameras" ADD CONSTRAINT "cameras_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cameras" ADD CONSTRAINT "cameras_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cameras" ADD CONSTRAINT "cameras_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cameras" ADD CONSTRAINT "cameras_retentionPolicyId_fkey" FOREIGN KEY ("retentionPolicyId") REFERENCES "retention_policies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "camera_zones" ADD CONSTRAINT "camera_zones_cameraId_fkey" FOREIGN KEY ("cameraId") REFERENCES "cameras"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "camera_zones" ADD CONSTRAINT "camera_zones_restrictedZoneId_fkey" FOREIGN KEY ("restrictedZoneId") REFERENCES "restricted_zones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vision_models" ADD CONSTRAINT "vision_models_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vision_models" ADD CONSTRAINT "vision_models_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vision_inspections" ADD CONSTRAINT "vision_inspections_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vision_inspections" ADD CONSTRAINT "vision_inspections_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vision_inspections" ADD CONSTRAINT "vision_inspections_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "panel_operations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vision_inspections" ADD CONSTRAINT "vision_inspections_cameraId_fkey" FOREIGN KEY ("cameraId") REFERENCES "cameras"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vision_inspections" ADD CONSTRAINT "vision_inspections_modelId_fkey" FOREIGN KEY ("modelId") REFERENCES "vision_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vision_inspections" ADD CONSTRAINT "vision_inspections_imageAttachmentId_fkey" FOREIGN KEY ("imageAttachmentId") REFERENCES "attachments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vision_inspections" ADD CONSTRAINT "vision_inspections_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vision_findings" ADD CONSTRAINT "vision_findings_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "vision_inspections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vision_findings" ADD CONSTRAINT "vision_findings_ncrId_fkey" FOREIGN KEY ("ncrId") REFERENCES "ncrs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_alerts" ADD CONSTRAINT "safety_alerts_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_alerts" ADD CONSTRAINT "safety_alerts_cameraId_fkey" FOREIGN KEY ("cameraId") REFERENCES "cameras"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_alerts" ADD CONSTRAINT "safety_alerts_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_alerts" ADD CONSTRAINT "safety_alerts_snapshotAttachmentId_fkey" FOREIGN KEY ("snapshotAttachmentId") REFERENCES "attachments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_alerts" ADD CONSTRAINT "safety_alerts_permitId_fkey" FOREIGN KEY ("permitId") REFERENCES "permits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_alerts" ADD CONSTRAINT "safety_alerts_acknowledgedById_fkey" FOREIGN KEY ("acknowledgedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "retention_policies" ADD CONSTRAINT "retention_policies_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "processing_activities" ADD CONSTRAINT "processing_activities_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "processing_activities" ADD CONSTRAINT "processing_activities_retentionPolicyId_fkey" FOREIGN KEY ("retentionPolicyId") REFERENCES "retention_policies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "processing_activities" ADD CONSTRAINT "processing_activities_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_holds" ADD CONSTRAINT "legal_holds_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_holds" ADD CONSTRAINT "legal_holds_placedById_fkey" FOREIGN KEY ("placedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_hold_items" ADD CONSTRAINT "legal_hold_items_legalHoldId_fkey" FOREIGN KEY ("legalHoldId") REFERENCES "legal_holds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_endpoints" ADD CONSTRAINT "integration_endpoints_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_messages" ADD CONSTRAINT "integration_messages_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_messages" ADD CONSTRAINT "integration_messages_endpointId_fkey" FOREIGN KEY ("endpointId") REFERENCES "integration_endpoints"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "twin_scenes" ADD CONSTRAINT "twin_scenes_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "twin_scenes" ADD CONSTRAINT "twin_scenes_modelAttachmentId_fkey" FOREIGN KEY ("modelAttachmentId") REFERENCES "attachments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "twin_objects" ADD CONSTRAINT "twin_objects_sceneId_fkey" FOREIGN KEY ("sceneId") REFERENCES "twin_scenes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "twin_objects" ADD CONSTRAINT "twin_objects_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "twin_objects" ADD CONSTRAINT "twin_objects_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "twin_objects" ADD CONSTRAINT "twin_objects_panelId_fkey" FOREIGN KEY ("panelId") REFERENCES "panel_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;
