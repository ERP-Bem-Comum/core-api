import type { HttpGuards } from '#src/shared/http/auth-guards.ts';

import {
  type AuthorizationPolicy,
  allowAllPolicy,
  rbacPolicy,
} from '../../application/authorization-policy.ts';
import { allowAllPermissions } from './auth-hook.ts';

/** As peças de autorização do `auth` que mudam juntas com o modo: a política dos casos de uso e o decorator dos guards HTTP. */
export type AuthAuthorization = Readonly<{
  /** Política dos casos de uso que concedem alçada e da listagem de permissões. */
  policy: AuthorizationPolicy;
  /** Decorator aplicado aos guards HTTP. */
  guards: (guards: HttpGuards) => HttpGuards;
}>;

/**
 * Autorização RBAC: a política e os guards aplicam as permissões dos papéis.
 *
 * @see tests/modules/auth/adapters/http/rbac-bypass.routes.test.ts
 */
export const rbacAuthorization: AuthAuthorization = {
  policy: rbacPolicy,
  guards: (guards) => guards,
};

/**
 * Autorização libera-tudo: todo usuário autenticado passa na política e nos guards.
 *
 * @see tests/modules/auth/adapters/http/rbac-bypass.routes.test.ts
 */
export const allowAllAuthorization: AuthAuthorization = {
  policy: allowAllPolicy,
  guards: allowAllPermissions,
};
