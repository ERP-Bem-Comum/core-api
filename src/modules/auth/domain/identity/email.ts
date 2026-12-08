import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Brand } from '../../../../shared/primitives/brand.ts';

export type Email = Brand<string, 'Email'>;

export type EmailError = 'email-empty' | 'email-invalid-format' | 'email-too-long';

const MAX_LENGTH = 254;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const parse = (raw: string): Result<Email, EmailError> => {
  const normalized = raw.trim().toLowerCase();
  if (normalized.length === 0) return err('email-empty');
  if (normalized.length > MAX_LENGTH) return err('email-too-long');
  if (!EMAIL_REGEX.test(normalized)) return err('email-invalid-format');
  return ok(normalized as Email);
};
