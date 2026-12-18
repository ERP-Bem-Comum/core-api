import type { Result } from '#src/shared/primitives/result.ts';

/** Quem fez a requisição, já autenticado. */
export type AuthContext = Readonly<{
  /** Id do usuário autenticado. */
  userId: string;
}>;

/** Motivo pelo qual um guard recusa a requisição. */
export type GuardFailure = 'unauthenticated' | 'forbidden';

/** Checagem de uma permissão já resolvida contra quem fez a requisição. */
export type PermissionCheck = (ctx: AuthContext) => Promise<Result<void, GuardFailure>>;

/** Autenticação e autorização da borda HTTP, sem depender do framework. */
export type HttpGuards = Readonly<{
  /** Autentica pelo valor do cabeçalho `Authorization`. */
  authenticate: (
    authorization: string | undefined,
  ) => Promise<Result<AuthContext, 'unauthenticated'>>;
  /** Resolve a permissão na montagem da rota e devolve a checagem de cada requisição. */
  requirePermission: (permissionName: string) => PermissionCheck;
  /** Diz se quem fez a requisição tem a permissão, sem recusar a requisição. */
  hasPermission: (ctx: AuthContext, permissionName: string) => Promise<boolean>;
}>;
