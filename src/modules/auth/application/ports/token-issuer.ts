import type { Result } from '../../../../shared/primitives/result.ts';
import type { UserId } from '../../domain/identity/user-id.ts';

export type TokenIssuerError = 'token-issue-failed' | 'token-invalid' | 'token-expired';

export type AccessTokenClaims = Readonly<{ userId: UserId }>;

export type TokenIssuer = Readonly<{
  issueAccessToken: (
    input: Readonly<{ userId: UserId }>,
  ) => Promise<Result<string, TokenIssuerError>>;
  verifyAccessToken: (token: string) => Promise<Result<AccessTokenClaims, TokenIssuerError>>;
}>;
