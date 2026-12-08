import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Brand } from '../../../../shared/primitives/brand.ts';

export type Telephone = Brand<string, 'Telephone'>;

export type TelephoneError = 'telephone-empty' | 'telephone-invalid';

const FIXED_LENGTH = 10;
const MOBILE_LENGTH = 11;
const MIN_DDD = 11;

const onlyDigits = (raw: string): string => raw.replace(/\D/g, '');

export const parse = (raw: string): Result<Telephone, TelephoneError> => {
  const digits = onlyDigits(raw);
  if (digits.length === 0) return err('telephone-empty');
  if (digits.length !== FIXED_LENGTH && digits.length !== MOBILE_LENGTH) {
    return err('telephone-invalid');
  }

  const ddd = Number(digits.slice(0, 2));
  if (ddd < MIN_DDD) return err('telephone-invalid');

  if (digits.length === MOBILE_LENGTH && digits.slice(2, 3) !== '9') {
    return err('telephone-invalid');
  }

  return ok(digits as Telephone);
};
