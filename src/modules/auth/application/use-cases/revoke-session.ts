import { type Result, ok } from '../../../../shared/primitives/result.ts';
import type { Clock } from '../../../../shared/ports/clock.ts';
import * as RefreshToken from '../../domain/session/refresh-token.ts';
import type { UserId } from '../../domain/identity/user-id.ts';
import type {
  RefreshTokenRepository,
  RefreshTokenRepositoryError,
} from '../../domain/session/refresh-token-repository.ts';
import type { RefreshTokenMinter } from '../ports/refresh-token-minter.ts';

export type RevokeSessionCommand = Readonly<{ refreshToken: string }>;

export type RevokeSessionError = RefreshTokenRepositoryError;

type Deps = Readonly<{
  refreshTokenMinter: RefreshTokenMinter;
  refreshTokenRepo: RefreshTokenRepository;
  clock: Clock;
}>;

export const revokeSession =
  (deps: Deps) =>
  async (cmd: RevokeSessionCommand): Promise<Result<void, RevokeSessionError>> => {
    const found = await deps.refreshTokenRepo.findByTokenHash(
      deps.refreshTokenMinter.hash(cmd.refreshToken),
    );
    if (!found.ok) return found;
    if (found.value === null) return ok(undefined);
    return deps.refreshTokenRepo.save(RefreshToken.revoke(found.value, deps.clock.now()));
  };

export const revokeAllSessions =
  (deps: Deps) =>
  async (cmd: RevokeSessionCommand): Promise<Result<void, RevokeSessionError>> => {
    const found = await deps.refreshTokenRepo.findByTokenHash(
      deps.refreshTokenMinter.hash(cmd.refreshToken),
    );
    if (!found.ok) return found;
    if (found.value === null) return ok(undefined);

    const now = deps.clock.now();
    const revocable = await deps.refreshTokenRepo.findRevocableByUserId(found.value.userId);
    if (!revocable.ok) return revocable;
    for (const token of revocable.value) {
      const saved = await deps.refreshTokenRepo.save(RefreshToken.revoke(token, now));
      if (!saved.ok) return saved;
    }
    return ok(undefined);
  };

type RevokeAllForUserDeps = Readonly<{
  refreshTokenRepo: RefreshTokenRepository;
  clock: Clock;
}>;

export type RevokeAllSessionsForUserCommand = Readonly<{ userId: UserId }>;

export const revokeAllSessionsForUser =
  (deps: RevokeAllForUserDeps) =>
  async (cmd: RevokeAllSessionsForUserCommand): Promise<Result<void, RevokeSessionError>> => {
    const revocable = await deps.refreshTokenRepo.findRevocableByUserId(cmd.userId);
    if (!revocable.ok) return revocable;
    const now = deps.clock.now();
    for (const token of revocable.value) {
      const saved = await deps.refreshTokenRepo.save(RefreshToken.revoke(token, now));
      if (!saved.ok) return saved;
    }
    return ok(undefined);
  };
