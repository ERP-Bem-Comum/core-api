import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import * as RoleId from '../../../domain/authorization/role-id.ts';
import * as Permission from '../../../domain/authorization/permission.ts';
import * as Role from '../../../domain/authorization/role.ts';
import type { RoleRow, NewRoleRow, PermissionRow } from '../schemas/mysql.ts';

export type RoleMapperInvalidRoleId = Readonly<{
  tag: 'RoleMapperInvalidRoleId';
  attemptedValue: string;
}>;

export type RoleMapperInvalidPermission = Readonly<{
  tag: 'RoleMapperInvalidPermission';
  name: string;
  reason: string;
}>;

export type RoleMapperInvalidRole = Readonly<{
  tag: 'RoleMapperInvalidRole';
  roleId: string;
  reason: string;
}>;

export type RoleMapperError =
  | RoleMapperInvalidRoleId
  | RoleMapperInvalidPermission
  | RoleMapperInvalidRole;

const invalidRoleId = (attemptedValue: string): RoleMapperInvalidRoleId => ({
  tag: 'RoleMapperInvalidRoleId',
  attemptedValue,
});

const invalidPermission = (name: string, reason: string): RoleMapperInvalidPermission => ({
  tag: 'RoleMapperInvalidPermission',
  name,
  reason,
});

const invalidRole = (roleId: string, reason: string): RoleMapperInvalidRole => ({
  tag: 'RoleMapperInvalidRole',
  roleId,
  reason,
});

export type PermJoinRow = Readonly<{ roleId: string }> & PermissionRow;

export const roleFromRows = (
  roleRow: Readonly<RoleRow>,
  permRows: readonly Readonly<PermJoinRow>[],
): Result<Role.Role, RoleMapperError> => {
  const idR = RoleId.rehydrate(roleRow.id);
  if (!idR.ok) return err(invalidRoleId(roleRow.id));

  const permissions: Permission.Permission[] = [];
  for (const permRow of permRows) {
    const permR = Permission.parse(permRow.name);
    if (!permR.ok) return err(invalidPermission(permRow.name, permR.error));
    permissions.push(permR.value);
  }

  const status = roleRow.status === 'archived' ? 'archived' : 'active';
  const roleR = Role.rehydrate({
    id: idR.value,
    name: roleRow.name,
    permissions,
    status,
    approvalLimitCents: roleRow.approvalLimitCents,
  });
  if (!roleR.ok) return err(invalidRole(roleRow.id, roleR.error));

  return ok(roleR.value);
};

export const roleToInsert = (role: Role.Role, now: Date): NewRoleRow => ({
  id: role.id as unknown as string,
  name: role.name,
  description: null,
  status: role.status,
  approvalLimitCents: role.approvalLimit === null ? null : role.approvalLimit.cents,
  createdAt: now,
  updatedAt: now,
});
