import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Clock } from '../../../../shared/ports/clock.ts';
import * as Password from '../../domain/credential/password-policy.ts';
import * as User from '../../domain/identity/user/user.ts';
import * as ResetToken from '../../domain/session/password-reset-token.ts';
import * as RefreshToken from '../../domain/session/refresh-token.ts';
import type { UserId } from '../../domain/identity/user-id.ts';
import type {
  UserReader,
  UserRepository,
  UserRepositoryError,
} from '../../domain/identity/user/repository.ts';
import type {
  PasswordResetTokenRepository,
  PasswordResetTokenRepositoryError,
} from '../../domain/session/password-reset-token-repository.ts';
import type {
  RefreshTokenRepository,
  RefreshTokenRepositoryError,
} from '../../domain/session/refresh-token-repository.ts';
import type { PasswordHasher, PasswordHasherError } from '../ports/password-hasher.ts';
import type { PasswordResetTokenMinter } from '../ports/password-reset-token-minter.ts';

export type ConfirmPasswordResetCommand = Readonly<{ token: string; newPassword: string }>;

export type ConfirmPasswordResetError =
  | 'reset-token-invalid'
  | 'user-disabled'
  | ResetToken.PasswordResetTokenError
  | Password.PasswordPolicyError
  | PasswordHasherError
  | UserRepositoryError
  | PasswordResetTokenRepositoryError
  | RefreshTokenRepositoryError;

type Deps = Readonly<{
  resetTokenRepo: PasswordResetTokenRepository;
  minter: PasswordResetTokenMinter;
  userReader: UserReader;
  userRepo: UserRepository;
  passwordHasher: PasswordHasher;
  refreshTokenRepo: RefreshTokenRepository;
  clock: Clock;
}>;

const revokeAllForUser = async (
  repo: RefreshTokenRepository,
  userId: UserId,
  at: Date,
): Promise<Result<void, RefreshTokenRepositoryError>> => {
  const revocable = await repo.findRevocableByUserId(userId);
  if (!revocable.ok) return revocable;
  for (const token of revocable.value) {
    const saved = await repo.save(RefreshToken.revoke(token, at));
    if (!saved.ok) return saved;
  }
  return ok(undefined);
};

export const confirmPasswordReset =
  (deps: Deps) =>
  async (cmd: ConfirmPasswordResetCommand): Promise<Result<void, ConfirmPasswordResetError>> => {
    const found = await deps.resetTokenRepo.findByTokenHash(deps.minter.hash(cmd.token));
    if (!found.ok) return found;
    if (found.value === null) return err('reset-token-invalid');

    const newPassword = Password.parse(cmd.newPassword);
    if (!newPassword.ok) return newPassword;

    const now = deps.clock.now();
    const consumed = ResetToken.consume(found.value, now);
    if (!consumed.ok) return consumed;

    const userR = await deps.userReader.findById(found.value.userId);
    if (!userR.ok) return userR;
    if (userR.value === null) return err('reset-token-invalid');

    const active = User.parseActive(userR.value);
    if (!active.ok) return err('user-disabled');

    const newHash = await deps.passwordHasher.hash(newPassword.value);
    if (!newHash.ok) return newHash;

    const { user } = User.changePassword(active.value, newHash.value, now);
    const savedUser = await deps.userRepo.save(user);
    if (!savedUser.ok) return savedUser;

    const savedToken = await deps.resetTokenRepo.save(consumed.value);
    if (!savedToken.ok) return savedToken;

    return revokeAllForUser(deps.refreshTokenRepo, found.value.userId, now);
  };
