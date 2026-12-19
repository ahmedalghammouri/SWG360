/**
 * The roles of the plant in one line each, so an administrator can choose the
 * right one when adding a user. What a role may actually do is the permission
 * matrix (Administration, Roles); these lines only describe the intent.
 */
export const ROLE_NOTE: Record<string, string> = {
  SUPER_ADMIN: 'Administers every plant of the company and holds every permission',
  FACTORY_ADMIN: 'Administers this plant and holds every permission in it',
  PLANT_MANAGER: 'Sees the whole plant, releases orders and follows costs',
  PRODUCTION_MANAGER: 'Owns production: plans, releases and approves the work on the floor',
  PRODUCTION_SUPERVISOR: 'Leads a bay: assigns the crew, follows the steps and approves them',
  DEPARTMENT_LEADER: 'Leads a department crew and approves its work',
  PLANNER: 'Plans and schedules orders and prepares them for release',
  MASTER_PLANNER: 'Owns the master plan and the order dates',
  MATERIAL_PLANNER: 'Follows material requests, availability and shortages',
  DESIGN_ENGINEER: 'Releases drawings, bills of materials and engineering changes',
  QUALITY_MANAGER: 'Owns quality: approves plans, dispositions and releases holds',
  QUALITY_SUPERVISOR: 'Leads the inspectors, dispositions non-conformances and releases holds',
  QUALITY_ENGINEER: 'Writes inspection and test plans and follows defects',
  QC_INSPECTOR: 'Inspects at the checkpoints and raises non-conformances',
  TEST_ENGINEER: 'Runs the routine tests and signs the results',
  STOREKEEPER: 'Receives, stores and issues materials',
  WAREHOUSE_COORDINATOR: 'Coordinates kitting, deliveries to the floor and dispatch',
  HSE_OFFICER: 'Follows safety: permits, isolations, observations and incidents',
  LOGISTICS: 'Packs, loads and dispatches finished units',
  OPERATOR: 'Works on the tablet only: starts, pauses and completes steps',
  MANAGEMENT: 'Reads every screen and report without changing anything',
  VIEWER: 'Reads every screen without changing anything',
};

/** Roles in the order an administrator thinks of them: administration, production, planning, quality, stores, floor, readers. */
export const ROLE_ORDER = Object.keys(ROLE_NOTE);
export const byRoleOrder = (a: string, b: string) => {
  const ia = ROLE_ORDER.indexOf(a); const ib = ROLE_ORDER.indexOf(b);
  return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
};

/** The two administrator roles hold every permission, including ones a later release adds (as the API does). */
export const ADMIN_ROLES = ['SUPER_ADMIN', 'FACTORY_ADMIN'];
export const isAdminRole = (role?: string | null) => !!role && ADMIN_ROLES.includes(role);
