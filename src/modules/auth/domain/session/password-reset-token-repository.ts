import type { Result } from '../../../../shared/primitives/result.ts';
import type { UserId } from '../identity/user-id.ts';
import type { PasswordResetToken } from './password-reset-token.ts';

export type PasswordResetTokenRepositoryError = 'password-reset-token-repo-unavailable';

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
  save: (token: PasswordResetToken) => Promise<Result<void, PasswordResetTokenRepositoryError>>;
  /** saveWithEvents. */
  saveWithEvents: (
    token: PasswordResetToken,
    events: readonly PasswordResetOutboxMessage[],
  ) => Promise<Result<void, PasswordResetTokenRepositoryError>>;
  findByTokenHash: (
    tokenHash: string,
  ) => Promise<Result<PasswordResetToken | null, PasswordResetTokenRepositoryError>>;
  findUnusedByUserId: (
    userId: UserId,
  ) => Promise<Result<readonly PasswordResetToken[], PasswordResetTokenRepositoryError>>;
}>;
