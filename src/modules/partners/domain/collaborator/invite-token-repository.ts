import type { Result } from '#src/shared/primitives/result.ts';
import type { CollaboratorInviteToken } from './invite-token.ts';
import type { CollaboratorInviteTokenId } from './invite-token-id.ts';

export type CollaboratorInviteTokenRepositoryError = 'invite-token-repo-unavailable';

/** Mensagem de outbox de e-mail. */
export type CollaboratorInviteOutboxMessage = Readonly<{
  eventId: string;
  aggregateId: string;
  aggregateType: string;
  eventType: string;
  occurredAt: Date;
  payload: string;
}>;

export type CollaboratorInviteTokenRepository = Readonly<{
  /** Persiste um convite recém-emitido (insert; `usedAt` null). */
  save: (
    token: CollaboratorInviteToken,
  ) => Promise<Result<void, CollaboratorInviteTokenRepositoryError>>;
  /** saveWithEvents. */
  saveWithEvents: (
    token: CollaboratorInviteToken,
    events: readonly CollaboratorInviteOutboxMessage[],
  ) => Promise<Result<void, CollaboratorInviteTokenRepositoryError>>;
  findByTokenHash: (
    tokenHash: string,
  ) => Promise<Result<CollaboratorInviteToken | null, CollaboratorInviteTokenRepositoryError>>;
  /** Consume atômico: marca `used_at = usedAt` apenas se ainda `pending` (`used_at IS NULL`). */
  markUsed: (
    id: CollaboratorInviteTokenId,
    usedAt: Date,
  ) => Promise<Result<boolean, CollaboratorInviteTokenRepositoryError>>;
}>;
