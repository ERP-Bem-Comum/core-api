import type { Result } from '#src/shared/primitives/result.ts';
import type { RoleRepository } from '#src/modules/auth/domain/authorization/role-repository.ts';
import type { Role } from '#src/modules/auth/domain/authorization/role.ts';

type Deps = Readonly<{ roleRepository: RoleRepository }>;

export const listRoles =
  (deps: Deps) => async (): Promise<Result<readonly Role[], 'role-repo-unavailable'>> =>
    deps.roleRepository.list();
