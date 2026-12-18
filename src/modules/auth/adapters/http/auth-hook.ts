import type { preHandlerAsyncHookHandler } from 'fastify';

import { err, ok, type Result } from '#src/shared/primitives/result.ts';
import type {
  AuthContext,
  GuardFailure,
  HttpGuards,
  PermissionCheck,
} from '#src/shared/http/auth-guards.ts';
import { fastifyRequireAuth } from '#src/shared/http/fastify-guards.ts';

import type { TokenIssuer } from '../../application/ports/token-issuer.ts';
import type { UserReader } from '../../domain/identity/user/repository.ts';
import {
  type Permission,
  parse as parsePermission,
} from '../../domain/authorization/permission.ts';
import { authorize } from '../../domain/authorization/authorize.ts';
import type { RbacMode } from '../../domain/authorization/rbac-mode.ts';
import * as UserId from '../../domain/identity/user-id.ts';
import * as User from '../../domain/identity/user/user.ts';

const BEARER_PREFIX = 'Bearer ';

const authenticateBearer =
  (verifyAccessToken: TokenIssuer['verifyAccessToken']): HttpGuards['authenticate'] =>
  async (authorization) => {
    if (typeof authorization !== 'string' || !authorization.startsWith(BEARER_PREFIX)) {
      return err('unauthenticated');
    }
    const result = await verifyAccessToken(authorization.slice(BEARER_PREFIX.length).trim());
    if (!result.ok) return err('unauthenticated');
    return ok({ userId: result.value.userId });
  };

const checkPermission = async (
  userReader: UserReader,
  ctx: AuthContext,
  required: Permission,
): Promise<Result<void, GuardFailure>> => {
  const idR = UserId.rehydrate(ctx.userId);
  if (!idR.ok) return err('unauthenticated');
  const found = await userReader.findById(idR.value);
  if (!found.ok || found.value === null) return err('unauthenticated');
  const active = User.parseActive(found.value);
  if (!active.ok) return err('forbidden');
  return authorize(active.value, required).ok ? ok(undefined) : err('forbidden');
};

const ALLOW: PermissionCheck = () => Promise.resolve(ok(undefined));

const parseWiredPermission = (permissionName: string): Permission => {
  const parsed = parsePermission(permissionName);
  if (!parsed.ok) {
    throw new Error(`auth-composition: permission invalida no wiring (${permissionName})`);
  }
  return parsed.value;
};

/** Dependências dos guards HTTP do módulo `auth`. */
export type HttpGuardsDeps = Readonly<{
  /** Verificador do access token. */
  verifyAccessToken: TokenIssuer['verifyAccessToken'];
  /** Leitura do usuário dono do token. */
  userReader: UserReader;
  /** Modo do RBAC. */
  rbacMode: RbacMode;
}>;

/**
 * Guards HTTP do `auth`: Bearer token na autenticação e RBAC por permissão na autorização.
 *
 * @param deps - verificador do token, leitura do usuário e modo do RBAC
 * @returns os {@link HttpGuards} que os plugins dos módulos recebem
 * @throws Error quando uma rota é montada com permissão que não existe
 * @see tests/modules/auth/adapters/http/http-guards.test.ts
 */
export const makeHttpGuards = (deps: HttpGuardsDeps): HttpGuards => ({
  authenticate: authenticateBearer(deps.verifyAccessToken),
  requirePermission: (permissionName) => {
    const required = parseWiredPermission(permissionName);
    return deps.rbacMode === 'bypass'
      ? ALLOW
      : (ctx) => checkPermission(deps.userReader, ctx, required);
  },
  hasPermission: async (ctx, permissionName) => {
    if (deps.rbacMode === 'bypass') return true;
    const required = parsePermission(permissionName);
    if (!required.ok) return false;
    return (await checkPermission(deps.userReader, ctx, required.value)).ok;
  },
});

export const makeRequireAuth = (
  verifyAccessToken: TokenIssuer['verifyAccessToken'],
): preHandlerAsyncHookHandler => fastifyRequireAuth(authenticateBearer(verifyAccessToken));
