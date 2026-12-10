import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Brand } from '../../../../shared/primitives/brand.ts';
import { isCommon } from './password-blocklist.ts';

export type Password = Brand<string, 'Password'>;

export type PasswordPolicyError =
  | 'password-too-short'
  | 'password-too-long'
  | 'password-too-common';

export const minLength = 12;
export const maxLength = 128;

export const parse = (raw: string): Result<Password, PasswordPolicyError> => {
  if (raw.length < minLength) return err('password-too-short');
  if (raw.length > maxLength) return err('password-too-long');
  if (isCommon(raw)) return err('password-too-common');
  return ok(raw as Password);
};
