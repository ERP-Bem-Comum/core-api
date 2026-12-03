import type { Result } from '../../../../shared/primitives/result.ts';
import type { UserId } from '../identity/user-id.ts';
import type { RefreshTokenId } from './refresh-token-id.ts';
import type { RefreshToken } from './refresh-token.ts';

export type RefreshTokenRepositoryError = 'refresh-token-repo-unavailable';

export type RefreshTokenRepository = Readonly<{
  save: (token: RefreshToken) => Promise<Result<void, RefreshTokenRepositoryError>>;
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
