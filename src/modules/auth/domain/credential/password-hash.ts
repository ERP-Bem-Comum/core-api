import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Brand } from '../../../../shared/primitives/brand.ts';

export type PasswordHash = Brand<string, 'PasswordHash'>;

export type PasswordHashError = 'password-hash-empty';

export const fromString = (raw: string): Result<PasswordHash, PasswordHashError> => {
  if (raw.trim().length === 0) return err('password-hash-empty');
  return ok(raw as PasswordHash);
};
