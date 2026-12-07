import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import * as Permission from '../../domain/authorization/permission.ts';
import * as RoleId from '../../domain/authorization/role-id.ts';
import * as Role from '../../domain/authorization/role.ts';
import type { RoleRepository } from '../../domain/authorization/role-repository.ts';

export type UpdateRoleCommand = Readonly<{
  id: string;
  name?: string;
  permissions?: readonly string[];
  approvalLimitCents?: number | null;
}>;

export type UpdateRoleError =
  | 'role-id-invalid'
  | 'role-not-found'
  | 'role-name-invalid'
  | 'role-permission-not-in-catalog'
  | 'role-name-duplicate'
  | 'role-approval-limit-invalid'
  | 'role-repo-unavailable';

type Deps = Readonly<{ roleRepository: RoleRepository }>;

export const updateRole =
  (deps: Deps) =>
  async (cmd: UpdateRoleCommand): Promise<Result<Role.Role, UpdateRoleError>> => {
    const roleId = RoleId.rehydrate(cmd.id);
    if (!roleId.ok) return err('role-id-invalid');

    const found = await deps.roleRepository.findById(roleId.value);
    if (!found.ok) return found;
    if (found.value === null) return err('role-not-found');

    let next = found.value;

    if (cmd.name !== undefined) {
      const renamed = Role.rename(next, cmd.name);
      if (!renamed.ok) return err('role-name-invalid');

      const existing = await deps.roleRepository.list();
      if (!existing.ok) return existing;
      const duplicate = existing.value.some(
        (role) => role.id !== renamed.value.id && role.name === renamed.value.name,
      );
      if (duplicate) return err('role-name-duplicate');

      next = renamed.value;
    }

    if (cmd.permissions !== undefined) {
      const permissions: Permission.Permission[] = [];
      for (const raw of cmd.permissions) {
        const parsed = Permission.parse(raw);
        if (!parsed.ok) return err('role-permission-not-in-catalog');
        permissions.push(parsed.value);
      }
      const updated = Role.setPermissions(next, permissions);
      if (!updated.ok) return err('role-permission-not-in-catalog');
      next = updated.value;
    }

    if (cmd.approvalLimitCents !== undefined) {
      const limited = Role.setApprovalLimit(next, cmd.approvalLimitCents);
      if (!limited.ok) return err('role-approval-limit-invalid');
      next = limited.value;
    }

    const saved = await deps.roleRepository.save(next);
    if (!saved.ok) {
      return err(saved.error === 'role-already-exists' ? 'role-name-duplicate' : saved.error);
    }

    return ok(next);
  };
