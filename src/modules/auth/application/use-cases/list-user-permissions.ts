import { type Result, ok } from '#src/shared/primitives/result.ts';
import * as UserId from '#src/modules/auth/domain/identity/user-id.ts';
import type { AuthorizationPolicy } from '#src/modules/auth/application/authorization-policy.ts';
import type { UserReader } from '#src/modules/auth/domain/identity/user/repository.ts';

type Deps = Readonly<{ userReader: UserReader; authorizationPolicy: AuthorizationPolicy }>;

export const listUserPermissions =
  (deps: Deps) =>
  async (rawUserId: string): Promise<Result<readonly string[], never>> => {
    const idR = UserId.rehydrate(rawUserId);
    if (!idR.ok) return ok([]);

    const found = await deps.userReader.findById(idR.value);
    if (!found.ok) return ok([]);
    const user = found.value;
    if (user?.status !== 'active') return ok([]);

    return ok(deps.authorizationPolicy.permissionsOf(user).map((permission) => String(permission)));
  };
