import { and, eq, isNull } from 'drizzle-orm';

import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import { recordEvent, recordFailure } from '../../../../../shared/observability/event-log.ts';
import { describeDriverError } from '../../../../../shared/persistence/driver-error.ts';
import type {
  PasswordResetTokenCreateError,
  PasswordResetTokenRepository,
  PasswordResetTokenRepositoryError,
  PasswordResetTokenSaveError,
  PasswordResetOutboxMessage,
} from '../../../domain/session/password-reset-token-repository.ts';
import type { PasswordResetToken } from '../../../domain/session/password-reset-token.ts';
import type { UserId } from '../../../domain/identity/user-id.ts';
import type { AuthMysqlHandle } from '../drivers/mysql-driver.ts';
import {
  passwordResetTokenFromRow,
  passwordResetTokenToInsert,
} from '../mappers/password-reset-token.mapper.ts';
import { appendOutboxInTx } from './outbox-repository.drizzle.ts';
import { isCollisionOn, matchedRowsOf } from './write-outcome.ts';

const PASSWORD_RESET_PRIMARY_KEY = 'auth_password_reset.PRIMARY';
const LOG_SCOPE = 'password-reset-repo';

const safe = async <T>(
  ctx: string,
  op: () => Promise<T>,
): Promise<Result<T, PasswordResetTokenRepositoryError>> => {
  try {
    return ok(await op());
  } catch (cause) {
    recordFailure(LOG_SCOPE, ctx, cause);
    return err('password-reset-token-repo-unavailable');
  }
};

const build = (
  row: Parameters<typeof passwordResetTokenFromRow>[0],
): Result<PasswordResetToken, PasswordResetTokenRepositoryError> => {
  const r = passwordResetTokenFromRow(row);
  if (!r.ok) {
    recordEvent({
      level: 'error',
      scope: LOG_SCOPE,
      event: 'mapper-rejected-row',
      message: 'O mapeamento rejeitou a linha lida do banco',
      fields: { tag: r.error.tag },
    });
    return err('password-reset-token-repo-unavailable');
  }
  return ok(r.value);
};

export const createDrizzlePasswordResetTokenStore = (
  handle: AuthMysqlHandle,
): Readonly<{ repository: PasswordResetTokenRepository }> => {
  const { db, schema } = handle;

  const findByTokenHash = async (
    tokenHash: string,
  ): Promise<Result<PasswordResetToken | null, PasswordResetTokenRepositoryError>> =>
    safe('findByTokenHash', async () => {
      const rows = await db
        .select()
        .from(schema.authPasswordReset)
        .where(eq(schema.authPasswordReset.tokenHash, tokenHash))
        .limit(1);

      const row = rows[0];
      if (row === undefined) return null;

      const r = build(row);
      if (!r.ok) throw new Error(JSON.stringify(r.error));
      return r.value;
    });

  const findUnusedByUserId = async (
    userId: UserId,
  ): Promise<Result<readonly PasswordResetToken[], PasswordResetTokenRepositoryError>> =>
    safe('findUnusedByUserId', async () => {
      const rows = await db
        .select()
        .from(schema.authPasswordReset)
        .where(
          and(
            eq(schema.authPasswordReset.userId, userId as unknown as string),
            isNull(schema.authPasswordReset.usedAt),
          ),
        );

      const tokens: PasswordResetToken[] = [];
      for (const row of rows) {
        const r = build(row);
        if (!r.ok) throw new Error(JSON.stringify(r.error));
        tokens.push(r.value);
      }
      return tokens;
    });

  const create = async (
    token: PasswordResetToken,
  ): Promise<Result<void, PasswordResetTokenCreateError>> => {
    try {
      await db.insert(schema.authPasswordReset).values(passwordResetTokenToInsert(token));
      return ok(undefined);
    } catch (cause) {
      if (isCollisionOn(cause, PASSWORD_RESET_PRIMARY_KEY)) {
        return err('password-reset-token-already-exists');
      }
      recordFailure(LOG_SCOPE, 'create', describeDriverError(cause));
      return err('password-reset-token-repo-unavailable');
    }
  };

  const createWithEvents = async (
    token: PasswordResetToken,
    events: readonly PasswordResetOutboxMessage[],
  ): Promise<Result<void, PasswordResetTokenCreateError>> => {
    try {
      await db.transaction(async (tx) => {
        await tx.insert(schema.authPasswordReset).values(passwordResetTokenToInsert(token));
        await appendOutboxInTx(tx, schema, events);
      });
      return ok(undefined);
    } catch (cause) {
      if (isCollisionOn(cause, PASSWORD_RESET_PRIMARY_KEY)) {
        return err('password-reset-token-already-exists');
      }
      recordFailure(LOG_SCOPE, 'createWithEvents', describeDriverError(cause));
      return err('password-reset-token-repo-unavailable');
    }
  };

  const save = async (
    token: PasswordResetToken,
  ): Promise<Result<void, PasswordResetTokenSaveError>> => {
    try {
      const result = await db
        .update(schema.authPasswordReset)
        .set({ usedAt: token.usedAt })
        .where(eq(schema.authPasswordReset.id, token.id as unknown as string));
      if (matchedRowsOf(result) === 0) return err('password-reset-token-not-found');
      return ok(undefined);
    } catch (cause) {
      recordFailure(LOG_SCOPE, 'save', describeDriverError(cause));
      return err('password-reset-token-repo-unavailable');
    }
  };

  const repository: PasswordResetTokenRepository = {
    create,
    createWithEvents,
    save,
    findByTokenHash,
    findUnusedByUserId,
  };

  return { repository };
};
