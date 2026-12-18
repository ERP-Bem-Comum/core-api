import type { FastifyReply, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';

import { currentCorrelationId } from '#src/shared/observability/correlation.ts';
import { toErrorEnvelope } from '#src/shared/http/errors.ts';
import type { AuthContext, GuardFailure, HttpGuards } from '#src/shared/http/auth-guards.ts';

declare module 'fastify' {
  interface FastifyRequest {
    /** Id do usuário autenticado, gravado pelo `requireAuth`. */
    userId: string;
  }
}

/** Hooks do Fastify que aplicam os {@link HttpGuards} numa rota. */
export type FastifyGuardHooks = Readonly<{
  /** Recusa com 401 a requisição que não autentica. */
  requireAuth: preHandlerAsyncHookHandler;
  /** Recusa com 401 ou 403 a requisição sem a permissão. */
  authorize: (permissionName: string) => preHandlerAsyncHookHandler;
  /** Diz se quem fez a requisição tem a permissão. */
  hasPermission: (req: FastifyRequest, permissionName: string) => Promise<boolean>;
}>;

const DENIAL: Readonly<
  Record<GuardFailure, Readonly<{ status: number; code: string; message: string }>>
> = {
  unauthenticated: { status: 401, code: 'unauthorized', message: 'Authentication required' },
  forbidden: { status: 403, code: 'forbidden', message: 'Forbidden' },
};

const deny = (req: FastifyRequest, reply: FastifyReply, failure: GuardFailure): FastifyReply => {
  const { status, code, message } = DENIAL[failure];
  return reply.code(status).send(toErrorEnvelope(code, message, currentCorrelationId() ?? req.id));
};

const contexts = new WeakMap<FastifyRequest, AuthContext>();

/**
 * Contexto de autenticação da requisição: o mesmo objeto que o `authenticate` devolveu.
 *
 * @param req - requisição Fastify autenticada
 * @returns o {@link AuthContext} da requisição
 * @see tests/shared/http/fastify-guards.test.ts
 */
export const authContextOf = (req: FastifyRequest): AuthContext =>
  contexts.get(req) ?? { userId: req.userId };

/**
 * `preHandler` que autentica a requisição pelo cabeçalho `Authorization`.
 *
 * @param authenticate - autenticação de {@link HttpGuards}
 * @returns o hook que responde 401 quando a autenticação falha
 * @see tests/shared/http/fastify-guards.test.ts
 */
export const fastifyRequireAuth =
  (authenticate: HttpGuards['authenticate']): preHandlerAsyncHookHandler =>
  async (req, reply) => {
    const result = await authenticate(req.headers.authorization);
    if (!result.ok) return deny(req, reply, result.error);
    contexts.set(req, result.value);
    req.userId = result.value.userId;
    return undefined;
  };

/**
 * Converte {@link HttpGuards} nos hooks do Fastify.
 *
 * @param guards - autenticação e autorização neutras
 * @returns os hooks `requireAuth`, `authorize` e `hasPermission`
 * @see tests/shared/http/fastify-guards.test.ts
 */
export const toFastifyGuards = (guards: HttpGuards): FastifyGuardHooks => ({
  requireAuth: fastifyRequireAuth(guards.authenticate),
  authorize: (permissionName) => {
    const check = guards.requirePermission(permissionName);
    return async (req, reply) => {
      const result = await check(authContextOf(req));
      return result.ok ? undefined : deny(req, reply, result.error);
    };
  },
  hasPermission: (req, permissionName) => guards.hasPermission(authContextOf(req), permissionName),
});
