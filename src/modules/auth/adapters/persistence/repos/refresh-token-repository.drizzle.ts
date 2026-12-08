import { and, eq, isNull } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import { describeDriverError } from '../../../../../shared/persistence/driver-error.ts';
import type {
  RefreshTokenCreateError,
  RefreshTokenRepository,
  RefreshTokenRepositoryError,
  RefreshTokenSaveError,
} from '../../../domain/session/refresh-token-repository.ts';
import type { RefreshToken } from '../../../domain/session/refresh-token.ts';
import type { RefreshTokenId } from '../../../domain/session/refresh-token-id.ts';
import type { UserId } from '../../../domain/identity/user-id.ts';
import type { AuthMysqlHandle } from '../drivers/mysql-driver.ts';
import { refreshTokenFromRow, refreshTokenToInsert } from '../mappers/refresh-token.mapper.ts';
import { isCollisionOn, matchedRowsOf } from './write-outcome.ts';

const REFRESH_TOKEN_PRIMARY_KEY = 'auth_refresh_token.PRIMARY';

const safe = async <T>(
  ctx: string,
  op: () => Promise<T>,
): Promise<Result<T, RefreshTokenRepositoryError>> => {
  try {
    return ok(await op());
  } catch (cause) {
    process.stderr.write(`[refresh-token-repo:${ctx}] ${String(cause)}\n`);
    return err('refresh-token-repo-unavailable');
  }
};

const buildRefreshToken = (
  row: Parameters<typeof refreshTokenFromRow>[0],
): Result<RefreshToken, RefreshTokenRepositoryError> => {
  const r = refreshTokenFromRow(row);
  if (!r.ok) {
    process.stderr.write(`[refresh-token-repo:mapper] ${r.error.tag}\n`);
    return err('refresh-token-repo-unavailable');
  }
  return ok(r.value);
};

export const createDrizzleRefreshTokenStore = (
  handle: AuthMysqlHandle,
): Readonly<{ repository: RefreshTokenRepository }> => {
  const { db, schema } = handle;

  const findById = async (
    id: RefreshTokenId,
  ): Promise<Result<RefreshToken | null, RefreshTokenRepositoryError>> =>
    safe('findById', async () => {
      const rows = await db
        .select()
        .from(schema.authRefreshToken)
        .where(eq(schema.authRefreshToken.id, id as unknown as string))
        .limit(1);

      const row = rows[0];
      if (row === undefined) return null;

      const r = buildRefreshToken(row);
      if (!r.ok) throw new Error(JSON.stringify(r.error));
      return r.value;
    });

  const findByTokenHash = async (
    tokenHash: string,
  ): Promise<Result<RefreshToken | null, RefreshTokenRepositoryError>> =>
    safe('findByTokenHash', async () => {
      const rows = await db
        .select()
        .from(schema.authRefreshToken)
        .where(eq(schema.authRefreshToken.tokenHash, tokenHash))
        .limit(1);

      const row = rows[0];
      if (row === undefined) return null;

      const r = buildRefreshToken(row);
      if (!r.ok) throw new Error(JSON.stringify(r.error));
      return r.value;
    });

  const findRevocableByUserId = async (
    userId: UserId,
  ): Promise<Result<readonly RefreshToken[], RefreshTokenRepositoryError>> =>
    safe('findRevocableByUserId', async () => {
      const rows = await db
        .select()
        .from(schema.authRefreshToken)
        .where(
          and(
            eq(schema.authRefreshToken.userId, userId as unknown as string),
            isNull(schema.authRefreshToken.revokedAt),
          ),
        );

      const tokens: RefreshToken[] = [];
      for (const row of rows) {
        const r = buildRefreshToken(row);
        if (!r.ok) throw new Error(JSON.stringify(r.error));
        tokens.push(r.value);
      }
      return tokens;
    });

  const create = async (token: RefreshToken): Promise<Result<void, RefreshTokenCreateError>> => {
    try {
      await db.insert(schema.authRefreshToken).values(refreshTokenToInsert(token));
      return ok(undefined);
    } catch (cause) {
      if (isCollisionOn(cause, REFRESH_TOKEN_PRIMARY_KEY)) {
        return err('refresh-token-already-exists');
      }
      process.stderr.write(`[refresh-token-repo:create] ${describeDriverError(cause)}\n`);
      return err('refresh-token-repo-unavailable');
    }
  };

  const save = async (token: RefreshToken): Promise<Result<void, RefreshTokenSaveError>> => {
    try {
      const result = await db
        .update(schema.authRefreshToken)
        .set({
          revokedAt: token.revokedAt,
          replacedBy: token.replacedBy !== null ? (token.replacedBy as unknown as string) : null,
        })
        .where(eq(schema.authRefreshToken.id, token.id as unknown as string));
      if (matchedRowsOf(result) === 0) return err('refresh-token-not-found');
      return ok(undefined);
    } catch (cause) {
      process.stderr.write(`[refresh-token-repo:save] ${describeDriverError(cause)}\n`);
      return err('refresh-token-repo-unavailable');
    }
  };

  const repository: RefreshTokenRepository = {
    create,
    save,
    findById,
    findByTokenHash,
    findRevocableByUserId,
  };

  return { repository };
};
