import { eq } from 'drizzle-orm';

import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import { recordFailure } from '../../../../../shared/observability/event-log.ts';
import {
  describeDriverError,
  isDuplicateEntry,
} from '../../../../../shared/persistence/driver-error.ts';
import type {
  LoginLockoutStore,
  LoginLockoutStoreError,
} from '../../../application/ports/login-lockout-store.ts';
import * as AccountLockout from '../../../domain/session/account-lockout.ts';
import type { UserId } from '../../../domain/identity/user-id.ts';
import type { AuthMysqlHandle } from '../drivers/mysql-driver.ts';
import {
  accountLockoutFromRow,
  accountLockoutToInsert,
} from '../mappers/account-lockout.mapper.ts';

const LOG_SCOPE = 'login-lockout-repo';

const safe = async <T>(
  ctx: string,
  op: () => Promise<T>,
): Promise<Result<T, LoginLockoutStoreError>> => {
  try {
    return ok(await op());
  } catch (cause) {
    recordFailure(LOG_SCOPE, ctx, describeDriverError(cause));
    return err('lockout-store-failed');
  }
};

export const createDrizzleLoginLockoutStore = (
  handle: AuthMysqlHandle,
): Readonly<{ repository: LoginLockoutStore }> => {
  const { db, schema } = handle;

  const findByUserId = async (
    userId: UserId,
  ): Promise<Result<AccountLockout.AccountLockout | null, LoginLockoutStoreError>> =>
    safe('findByUserId', async () => {
      const rows = await db
        .select()
        .from(schema.authLoginLockout)
        .where(eq(schema.authLoginLockout.userId, userId as unknown as string))
        .limit(1);

      const row = rows[0];
      if (row === undefined) return null;

      const r = accountLockoutFromRow(row);
      if (!r.ok) throw new Error(JSON.stringify(r.error));
      return r.value;
    });

  const materialize = async (userId: UserId): Promise<void> => {
    try {
      await db
        .insert(schema.authLoginLockout)
        .values(accountLockoutToInsert(AccountLockout.initial(userId)));
    } catch (cause) {
      if (!isDuplicateEntry(cause)) throw cause;
    }
  };

  const update = async (
    userId: UserId,
    transition: (current: AccountLockout.AccountLockout) => AccountLockout.AccountLockout,
  ): Promise<Result<AccountLockout.AccountLockout, LoginLockoutStoreError>> =>
    safe('update', async () => {
      await materialize(userId);

      return db.transaction(async (tx) => {
        const rows = await tx
          .select()
          .from(schema.authLoginLockout)
          .where(eq(schema.authLoginLockout.userId, userId as unknown as string))
          .for('update')
          .limit(1);

        const row = rows[0];
        if (row === undefined) throw new Error('linha de bloqueio ausente após a materialização');

        const current = accountLockoutFromRow(row);
        if (!current.ok) throw new Error(JSON.stringify(current.error));

        const next = transition(current.value);
        await tx
          .update(schema.authLoginLockout)
          .set({ failedAttempts: next.failedAttempts, lockedUntil: next.lockedUntil })
          .where(eq(schema.authLoginLockout.userId, userId as unknown as string));
        return next;
      });
    });

  return { repository: { findByUserId, update } };
};
