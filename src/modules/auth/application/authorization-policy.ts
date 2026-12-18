import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import { authorize } from '#src/modules/auth/domain/authorization/authorize.ts';
import { listPermissions } from '#src/modules/auth/domain/authorization/list-permissions.ts';
import {
  type Permission,
  parse as parsePermission,
} from '#src/modules/auth/domain/authorization/permission.ts';
import * as PermissionCatalog from '#src/modules/auth/domain/authorization/permission-catalog.ts';
import type { ActiveUser, UserCore } from '#src/modules/auth/domain/identity/user/types.ts';

/** Decide o que um usuário pode fazer, escolhida pelo composition root conforme o modo de autorização. */
export type AuthorizationPolicy = Readonly<{
  /** Diz se o ator tem a permissão nomeada; `forbidden` quando não tem. */
  authorize: (actor: ActiveUser, permissionName: string) => Result<void, 'forbidden'>;
  /** Permissões efetivas do usuário. */
  permissionsOf: (user: UserCore) => readonly Permission[];
}>;

/**
 * Política RBAC: a permissão vem dos papéis do usuário.
 *
 * @see tests/modules/auth/application/authorization-policy.test.ts
 */
export const rbacPolicy: AuthorizationPolicy = {
  authorize: (actor, permissionName) => {
    const required = parsePermission(permissionName);
    if (!required.ok) return err('forbidden');
    return authorize(actor, required.value).ok ? ok(undefined) : err('forbidden');
  },
  permissionsOf: listPermissions,
};

/**
 * Política libera-tudo: todo usuário autenticado tem toda permissão do catálogo.
 *
 * @see tests/modules/auth/application/authorization-policy.test.ts
 */
export const allowAllPolicy: AuthorizationPolicy = {
  authorize: () => ok(undefined),
  permissionsOf: () => PermissionCatalog.all,
};
