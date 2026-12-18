import { err, ok } from '#src/shared/primitives/result.ts';
import type { AuthContext, HttpGuards } from '#src/shared/http/auth-guards.ts';

/** Usuário que o {@link fakeGuards} autentica quando o teste não escolhe outro. */
export const FAKE_USER_ID = '99999999-9999-4999-8999-999999999999';

const BEARER_PREFIX = 'Bearer ';

/**
 * Guards de teste: todo Bearer autentica, e o token é a lista de permissões separadas por vírgula.
 *
 * @param options - `userId` do usuário autenticado
 * @returns os {@link HttpGuards} que os plugins recebem nos testes
 * @see tests/support/fake-guards.test.ts
 */
export const fakeGuards = (options: Readonly<{ userId?: string }> = {}): HttpGuards => {
  const userId = options.userId ?? FAKE_USER_ID;
  const permissions = new WeakMap<AuthContext, ReadonlySet<string>>();
  const permissionsOf = (ctx: AuthContext): ReadonlySet<string> | undefined => permissions.get(ctx);
  return {
    authenticate: (authorization) => {
      if (authorization === undefined || !authorization.startsWith(BEARER_PREFIX)) {
        return Promise.resolve(err('unauthenticated'));
      }
      const ctx: AuthContext = { userId };
      permissions.set(ctx, new Set(authorization.slice(BEARER_PREFIX.length).split(',')));
      return Promise.resolve(ok(ctx));
    },
    requirePermission: (permissionName) => (ctx) => {
      const granted = permissionsOf(ctx);
      if (granted === undefined) return Promise.resolve(err('unauthenticated'));
      return Promise.resolve(granted.has(permissionName) ? ok(undefined) : err('forbidden'));
    },
    hasPermission: (ctx, permissionName) =>
      Promise.resolve(permissionsOf(ctx)?.has(permissionName) ?? false),
  };
};
