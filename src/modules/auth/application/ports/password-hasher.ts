import type { Result } from '../../../../shared/primitives/result.ts';
import type { Password } from '../../domain/credential/password-policy.ts';
import type { PasswordHash } from '../../domain/credential/password-hash.ts';

export type PasswordHasherError = 'password-hash-failed' | 'password-verify-failed';

export type PasswordHasher = Readonly<{
  hash: (plain: Password) => Promise<Result<PasswordHash, PasswordHasherError>>;
  verify: (plain: Password, hash: PasswordHash) => Promise<Result<boolean, PasswordHasherError>>;
}>;
