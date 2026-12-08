import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import type {
  PasswordResetTokenCreateError,
  PasswordResetTokenRepository,
  PasswordResetOutboxMessage,
} from '../../../domain/session/password-reset-token-repository.ts';
import type { PasswordResetToken } from '../../../domain/session/password-reset-token.ts';
import type { OutboxPort, OutboxMessage } from '../../../application/ports/outbox.ts';

export type InMemoryPasswordResetTokenStore = Readonly<{
  repository: PasswordResetTokenRepository;
  clear: () => void;
}>;

/**
 * makeInMemoryPasswordResetTokenStore — opcionalmente recebe um `outbox` (OutboxPort InMemory) para
 * inspecao em testes.
 */
export const makeInMemoryPasswordResetTokenStore = (
  outbox?: OutboxPort,
): InMemoryPasswordResetTokenStore => {
  const map = new Map<string, PasswordResetToken>();

  const create = async (
    token: PasswordResetToken,
  ): Promise<Result<void, PasswordResetTokenCreateError>> => {
    if (map.has(token.id)) return err('password-reset-token-already-exists');
    map.set(token.id, token);
    return ok(undefined);
  };

  const createWithEvents = async (
    token: PasswordResetToken,
    events: readonly PasswordResetOutboxMessage[],
  ): Promise<Result<void, PasswordResetTokenCreateError>> => {
    const created = await create(token);
    if (!created.ok) return created;
    if (outbox !== undefined && events.length > 0) {
      const appended = await outbox.append(events as readonly OutboxMessage[]);
      if (!appended.ok) return err('password-reset-token-repo-unavailable');
    }
    return ok(undefined);
  };

  const repository: PasswordResetTokenRepository = {
    create,
    createWithEvents,
    save: async (token) => {
      if (!map.has(token.id)) return err('password-reset-token-not-found');
      map.set(token.id, token);
      return ok(undefined);
    },
    findByTokenHash: async (tokenHash) =>
      ok(map.values().find((t) => t.tokenHash === tokenHash) ?? null),
    findUnusedByUserId: async (userId) =>
      ok([...map.values()].filter((t) => t.userId === userId && t.usedAt === null)),
  };

  return {
    repository,
    clear: () => {
      map.clear();
    },
  };
};
