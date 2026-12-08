import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import * as Permission from '../../domain/authorization/permission.ts';
import * as RoleId from '../../domain/authorization/role-id.ts';
import * as Role from '../../domain/authorization/role.ts';
import type { RoleRepository } from '../../domain/authorization/role-repository.ts';

export type CreateRoleCommand = Readonly<{
  name: string;
  permissions: readonly string[];
  approvalLimitCents?: number | null;
}>;

export type CreateRoleError =
  | 'role-name-invalid'
  | 'role-permission-not-in-catalog'
  | 'role-name-duplicate'
  | 'role-approval-limit-invalid'
  | 'role-repo-unavailable';

export type CreateRoleOutput = Readonly<{ id: string }>;

type Deps = Readonly<{ roleRepository: RoleRepository }>;

export const createRole =
  (deps: Deps) =>
  async (cmd: CreateRoleCommand): Promise<Result<CreateRoleOutput, CreateRoleError>> => {
    const permissions: Permission.Permission[] = [];
    for (const raw of cmd.permissions) {
      const parsed = Permission.parse(raw);
      if (!parsed.ok) return err('role-permission-not-in-catalog');
      permissions.push(parsed.value);
    }

    const created = Role.create({
      id: RoleId.generate(),
      name: cmd.name,
      permissions,
      ...(cmd.approvalLimitCents !== undefined
        ? { approvalLimitCents: cmd.approvalLimitCents }
        : {}),
    });
    if (!created.ok) {
      return err(
        created.error === 'role-approval-limit-invalid' ? created.error : 'role-name-invalid',
      );
    }

    const checked = Role.setPermissions(created.value, created.value.permissions);
    if (!checked.ok) return err('role-permission-not-in-catalog');

    const existing = await deps.roleRepository.list();
    if (!existing.ok) return existing;

    const duplicate = existing.value.some((role) => role.name === checked.value.name);
    if (duplicate) return err('role-name-duplicate');

    const saved = await deps.roleRepository.create(checked.value);
    if (!saved.ok) {
      return err(saved.error === 'role-already-exists' ? 'role-name-duplicate' : saved.error);
    }

    return ok({ id: String(checked.value.id) });
  };
