/**
 * RBAC seed. The permission catalogue and the default role matrix live with
 * the API (src/common/rbac/catalog.ts) because the API also applies them when
 * it starts, so a plant that never ran the demo seed still gets them.
 */
export { PERMISSION_CATALOG, ROLE_MATRIX, seedRbac } from '../../src/common/rbac/catalog';
