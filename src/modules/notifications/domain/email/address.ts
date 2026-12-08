import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Brand } from '../../../../shared/primitives/brand.ts';

export type EmailAddress = Brand<string, 'EmailAddress'>;

export type EmailAddressError = 'invalid-email-format' | 'email-address-too-long';

const MAX_LENGTH = 320;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const parse = (raw: string): Result<EmailAddress, EmailAddressError> => {
  if (raw.length > MAX_LENGTH) return err('email-address-too-long');
  if (!EMAIL_REGEX.test(raw)) return err('invalid-email-format');
  return ok(raw as EmailAddress);
};
