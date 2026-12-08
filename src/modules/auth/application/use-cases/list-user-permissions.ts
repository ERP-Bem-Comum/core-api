import { type Result, ok } from '#src/shared/primitives/result.ts';
import * as UserId from '#src/modules/auth/domain/identity/user-id.ts';
import { listPermissions } from '#src/modules/auth/domain/authorization/list-permissions.ts';
import * as PermissionCatalog from '#src/modules/auth/domain/authorization/permission-catalog.ts';
import type { RbacMode } from '#src/modules/auth/domain/authorization/rbac-mode.ts';
import type { UserReader } from '#src/modules/auth/domain/identity/user/repository.ts';

type Deps = Readonly<{ userReader: UserReader; rbacMode: RbacMode }>;

export const listUserPermissions =
  (deps: Deps) =>
  async (rawUserId: string): Promise<Result<readonly string[], never>> => {
    const idR = UserId.rehydrate(rawUserId);
    if (!idR.ok) return ok([]);

    const found = await deps.userReader.findById(idR.value);
    if (!found.ok) return ok([]);
    const user = found.value;
    if (user?.status !== 'active') return ok([]);

    if (deps.rbacMode === 'bypass') {
      return ok(PermissionCatalog.all.map((permission) => String(permission)));
    }

    return ok(listPermissions(user).map((permission) => String(permission)));
  };
