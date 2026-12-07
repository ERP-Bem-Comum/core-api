import type { Result } from '../../../../shared/primitives/result.ts';
import type { UserId } from '../identity/user-id.ts';
import type { RefreshTokenId } from './refresh-token-id.ts';
import type { RefreshToken } from './refresh-token.ts';

export type RefreshTokenCreateError =
  | 'refresh-token-repo-unavailable'
  | 'refresh-token-already-exists';

export type RefreshTokenSaveError = 'refresh-token-repo-unavailable' | 'refresh-token-not-found';

export type RefreshTokenRepositoryError = RefreshTokenCreateError | RefreshTokenSaveError;

export type RefreshTokenRepository = Readonly<{
  /**
   * Insere um token novo.
   *
   * @param token - o token que ainda não foi gravado.
   * @returns `ok` quando inseriu; `'refresh-token-already-exists'` quando o id já está gravado, sem alterar o existente; `'refresh-token-repo-unavailable'` quando o armazenamento falhou.
   * @see tests/modules/auth/adapters/persistence/refresh-token-repository.inmemory.test.ts
   */
  create: (token: RefreshToken) => Promise<Result<void, RefreshTokenCreateError>>;
  /**
   * Atualiza a revogação e a substituição de um token já gravado.
   *
   * @param token - o snapshot a gravar.
   * @returns `ok` quando atualizou; `'refresh-token-not-found'` quando o id nunca foi gravado, sem gravar nada; `'refresh-token-repo-unavailable'` quando o armazenamento falhou.
   * @see tests/modules/auth/adapters/persistence/refresh-token-repository.inmemory.test.ts
   */
  save: (token: RefreshToken) => Promise<Result<void, RefreshTokenSaveError>>;
  findById: (
    id: RefreshTokenId,
  ) => Promise<Result<RefreshToken | null, RefreshTokenRepositoryError>>;
  findByTokenHash: (
    tokenHash: string,
  ) => Promise<Result<RefreshToken | null, RefreshTokenRepositoryError>>;
  findRevocableByUserId: (
    userId: UserId,
  ) => Promise<Result<readonly RefreshToken[], RefreshTokenRepositoryError>>;
}>;
