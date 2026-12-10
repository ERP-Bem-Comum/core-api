import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Brand } from '../../../../shared/primitives/brand.ts';

export type Cpf = Brand<string, 'Cpf'>;

export type CpfError = 'cpf-empty' | 'cpf-invalid-length' | 'cpf-invalid-checksum';

const CPF_LENGTH = 11;

const onlyDigits = (raw: string): string => raw.replace(/\D/g, '');

const allDigitsEqual = (digits: string): boolean => /^(\d)\1{10}$/.test(digits);

const checkDigit = (base: string, factorStart: number): string => {
  let sum = 0;
  let factor = factorStart;
  for (const ch of base) {
    sum += Number(ch) * factor;
    factor -= 1;
  }
  const rest = sum % 11;
  return String(rest < 2 ? 0 : 11 - rest);
};

export const parse = (raw: string): Result<Cpf, CpfError> => {
  const digits = onlyDigits(raw);
  if (digits.length === 0) return err('cpf-empty');
  if (digits.length !== CPF_LENGTH) return err('cpf-invalid-length');
  if (allDigitsEqual(digits)) return err('cpf-invalid-checksum');

  const base = digits.slice(0, 9);
  const dv1 = checkDigit(base, 10);
  const dv2 = checkDigit(base + dv1, 11);
  if (digits !== base + dv1 + dv2) return err('cpf-invalid-checksum');

  return ok(digits as Cpf);
};
