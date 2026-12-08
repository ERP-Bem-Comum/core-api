import type { Result } from '../../../../shared/primitives/result.ts';
import type { UserId } from '../identity/user-id.ts';
import type { PasswordResetToken } from './password-reset-token.ts';

export type PasswordResetTokenCreateError =
  | 'password-reset-token-repo-unavailable'
  | 'password-reset-token-already-exists';

export type PasswordResetTokenSaveError =
  | 'password-reset-token-repo-unavailable'
  | 'password-reset-token-not-found';

export type PasswordResetTokenRepositoryError =
  | PasswordResetTokenCreateError
  | PasswordResetTokenSaveError;

/**
 * Mensagem de outbox ja montada (payload opaco serializado), gravada na MESMA tx do save
 *.
 */
export type PasswordResetOutboxMessage = Readonly<{
  eventId: string;
  aggregateId: string;
  aggregateType: string;
  eventType: string;
  occurredAt: Date;
  payload: string;
}>;

export type PasswordResetTokenRepository = Readonly<{
  /**
   * Insere um token novo.
   *
   * @param token - o token que ainda não foi gravado.
   * @returns `ok` quando inseriu; `'password-reset-token-already-exists'` quando o id já está gravado, sem alterar o existente; `'password-reset-token-repo-unavailable'` quando o armazenamento falhou.
   * @see tests/modules/auth/adapters/persistence/password-reset-token-repository.inmemory.test.ts
   */
  create: (token: PasswordResetToken) => Promise<Result<void, PasswordResetTokenCreateError>>;
  /**
   * Insere um token novo e as mensagens de outbox na mesma gravação.
   *
   * @param token - o token que ainda não foi gravado.
   * @param events - as mensagens de outbox já montadas.
   * @returns `ok` quando inseriu; `'password-reset-token-already-exists'` quando o id já está gravado, sem gravar o outbox; `'password-reset-token-repo-unavailable'` quando o armazenamento falhou.
   * @see tests/modules/auth/adapters/persistence/password-reset-token-repository.inmemory.test.ts
   */
  createWithEvents: (
    token: PasswordResetToken,
    events: readonly PasswordResetOutboxMessage[],
  ) => Promise<Result<void, PasswordResetTokenCreateError>>;
  /**
   * Atualiza o uso de um token já gravado.
   *
   * @param token - o snapshot a gravar.
   * @returns `ok` quando atualizou; `'password-reset-token-not-found'` quando o id nunca foi gravado, sem gravar nada; `'password-reset-token-repo-unavailable'` quando o armazenamento falhou.
   * @see tests/modules/auth/adapters/persistence/password-reset-token-repository.inmemory.test.ts
   */
  save: (token: PasswordResetToken) => Promise<Result<void, PasswordResetTokenSaveError>>;
  findByTokenHash: (
    tokenHash: string,
  ) => Promise<Result<PasswordResetToken | null, PasswordResetTokenRepositoryError>>;
  findUnusedByUserId: (
    userId: UserId,
  ) => Promise<Result<readonly PasswordResetToken[], PasswordResetTokenRepositoryError>>;
}>;
