import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import * as RefreshTokenId from '../../../domain/session/refresh-token-id.ts';
import * as UserId from '../../../domain/identity/user-id.ts';
import type { RefreshToken } from '../../../domain/session/refresh-token.ts';
import type { RefreshTokenRow, NewRefreshTokenRow } from '../schemas/mysql.ts';

export type RefreshTokenMapperInvalidId = Readonly<{
  tag: 'RefreshTokenMapperInvalidId';
  attemptedValue: string;
}>;

export type RefreshTokenMapperInvalidUserId = Readonly<{
  tag: 'RefreshTokenMapperInvalidUserId';
  attemptedValue: string;
}>;

export type RefreshTokenMapperInvalidReplacedBy = Readonly<{
  tag: 'RefreshTokenMapperInvalidReplacedBy';
  attemptedValue: string;
}>;

export type RefreshTokenMapperError =
  | RefreshTokenMapperInvalidId
  | RefreshTokenMapperInvalidUserId
  | RefreshTokenMapperInvalidReplacedBy;

const invalidId = (attemptedValue: string): RefreshTokenMapperInvalidId => ({
  tag: 'RefreshTokenMapperInvalidId',
  attemptedValue,
});

const invalidUserId = (attemptedValue: string): RefreshTokenMapperInvalidUserId => ({
  tag: 'RefreshTokenMapperInvalidUserId',
  attemptedValue,
});

const invalidReplacedBy = (attemptedValue: string): RefreshTokenMapperInvalidReplacedBy => ({
  tag: 'RefreshTokenMapperInvalidReplacedBy',
  attemptedValue,
});

export const refreshTokenFromRow = (
  row: Readonly<RefreshTokenRow>,
): Result<RefreshToken, RefreshTokenMapperError> => {
  const idR = RefreshTokenId.rehydrate(row.id);
  if (!idR.ok) return err(invalidId(row.id));

  const userIdR = UserId.rehydrate(row.userId);
  if (!userIdR.ok) return err(invalidUserId(row.userId));

  let replacedBy: RefreshTokenId.RefreshTokenId | null = null;
  if (row.replacedBy !== null) {
    const replacedByR = RefreshTokenId.rehydrate(row.replacedBy);
    if (!replacedByR.ok) return err(invalidReplacedBy(row.replacedBy));
    replacedBy = replacedByR.value;
  }

  const token: RefreshToken = {
    id: idR.value,
    userId: userIdR.value,
    tokenHash: row.tokenHash,
    issuedAt: row.issuedAt,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
    replacedBy,
  };

  return ok(token);
};

export const refreshTokenToInsert = (token: RefreshToken): NewRefreshTokenRow => ({
  id: token.id as unknown as string,
  userId: token.userId as unknown as string,
  tokenHash: token.tokenHash,
  issuedAt: token.issuedAt,
  expiresAt: token.expiresAt,
  revokedAt: token.revokedAt,
  replacedBy: token.replacedBy !== null ? (token.replacedBy as unknown as string) : null,
});
