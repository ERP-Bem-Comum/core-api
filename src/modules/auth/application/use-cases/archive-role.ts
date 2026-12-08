import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import * as RoleId from '../../domain/authorization/role-id.ts';
import * as Role from '../../domain/authorization/role.ts';
import type { RoleRepository } from '../../domain/authorization/role-repository.ts';

export type ArchiveRoleError =
  | 'role-id-invalid'
  | 'role-not-found'
  | 'role-in-use'
  | 'role-repo-unavailable';

type Deps = Readonly<{ roleRepository: RoleRepository }>;

export const archiveRole =
  (deps: Deps) =>
  async (rawId: string): Promise<Result<Role.Role, ArchiveRoleError>> => {
    const roleId = RoleId.rehydrate(rawId);
    if (!roleId.ok) return err('role-id-invalid');

    const found = await deps.roleRepository.findById(roleId.value);
    if (!found.ok) return found;
    if (found.value === null) return err('role-not-found');

    const inUse = await deps.roleRepository.isInUse(roleId.value);
    if (!inUse.ok) return inUse;

    const archived = Role.archive(found.value, inUse.value);
    if (!archived.ok) return err('role-in-use');

    const saved = await deps.roleRepository.save(archived.value);
    if (!saved.ok) {
      return err(saved.error === 'role-not-found' ? 'role-not-found' : 'role-repo-unavailable');
    }

    return ok(archived.value);
  };
