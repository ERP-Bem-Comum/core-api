import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import * as UserId from '#src/modules/auth/domain/identity/user-id.ts';
import { listPermissions } from '#src/modules/auth/domain/authorization/list-permissions.ts';
import type { UserReader } from '#src/modules/auth/domain/identity/user/repository.ts';

export type GetUserPermissionsError = 'user-id-invalid' | 'user-not-found';

type Deps = Readonly<{ userReader: UserReader }>;

export const getUserPermissions =
  (deps: Deps) =>
  async (rawUserId: string): Promise<Result<readonly string[], GetUserPermissionsError>> => {
    const idR = UserId.rehydrate(rawUserId);
    if (!idR.ok) return err('user-id-invalid');

    const found = await deps.userReader.findById(idR.value);
    if (!found.ok || found.value === null) return err('user-not-found');

    return ok(listPermissions(found.value).map((permission) => String(permission)));
  };
