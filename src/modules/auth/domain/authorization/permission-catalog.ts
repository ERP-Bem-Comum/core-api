import * as Permission from './permission.ts';

const CATALOG_RAW = [
  'act:read',
  'act:write',
  'bank-account:read',
  'bank-account:write',
  'budget-plan:read',
  'budget-plan:write',
  'collaborator:read',
  'collaborator:read-sensitive',
  'collaborator:write',
  'contract:delete',
  'contract:mass-approve',
  'contract:read',
  'contract:write',
  'etl:mass-approver',
  'fiscal-document:cancel',
  'fiscal-document:read',
  'fiscal-document:write',
  'financier:read',
  'financier:write',
  'geography:read',
  'geography:write',
  'payable:approve',
  'program:deactivate',
  'program:read',
  'program:write',
  'reference:read',
  'remittance:generate',
  'remittance:read',
  'reconciliation:close',
  'reconciliation:import',
  'reconciliation:read',
  'reconciliation:write',
  'role:assign',
  'role:create',
  'role:read',
  'role:revoke',
  'role:update',
  'supplier:read',
  'supplier:write',
  'user:activate',
  'user:assign-role',
  'user:create',
  'user:deactivate',
  'user:list',
  'user:read',
  'user:register',
  'user:update',
] as const;

const build = (raws: readonly string[]): readonly Permission.Permission[] =>
  raws.flatMap((raw) => {
    const parsed = Permission.parse(raw);
    return parsed.ok ? [parsed.value] : [];
  });

/** Conjunto canonico de permissions do sistema, sem duplicatas. */
export const all: readonly Permission.Permission[] = [...new Set(build(CATALOG_RAW))];

const ALL_SET: ReadonlySet<Permission.Permission> = new Set(all);

/** Pertencimento ao catalogo (validacao de Role.setPermissions ⊆ catalogo). */
export const isInCatalog = (permission: Permission.Permission): boolean => ALL_SET.has(permission);
