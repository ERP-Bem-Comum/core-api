import { type Result, ok, err } from '../primitives/result.ts';
import type { Brand } from '../primitives/brand.ts';

/** Telefone validado: string brandada com a marca literal `'Telephone'`, só com dígitos. */
export type Telephone = Brand<string, 'Telephone'>;

/** Erro de {@link parse}, um código por guarda violada. */
export type TelephoneError =
  | 'telephone-empty'
  | 'telephone-invalid-length'
  | 'telephone-unknown-area-code'
  | 'telephone-invalid-mobile';

const FIXED_LENGTH = 10;
const MOBILE_LENGTH = 11;
const MIN_AREA_CODE = 11;
const AREA_CODE_LENGTH = 2;
const MOBILE_PREFIX = '9';

const onlyDigits = (raw: string): string => raw.replace(/\D/g, '');

const hasValidLength = (digits: string): boolean =>
  digits.length === FIXED_LENGTH || digits.length === MOBILE_LENGTH;

const hasValidAreaCode = (digits: string): boolean =>
  Number(digits.slice(0, AREA_CODE_LENGTH)) >= MIN_AREA_CODE;

const hasValidMobilePrefix = (digits: string): boolean =>
  digits.length !== MOBILE_LENGTH || digits.charAt(AREA_CODE_LENGTH) === MOBILE_PREFIX;

/**
 * Valida e normaliza um telefone nacional.
 * @param raw - Texto de entrada, com ou sem máscara.
 * @returns `ok` com o {@link Telephone} igual aos dígitos sem máscara, ou o erro da primeira guarda
 *   violada: `'telephone-empty'` sem dígito, `'telephone-invalid-length'` fora de 10 ou 11 dígitos,
 *   `'telephone-unknown-area-code'` com DDD menor que 11 e `'telephone-invalid-mobile'` com celular
 *   de 11 dígitos que não começa com 9.
 * @example
 * ```ts
 * import * as Telephone from '#src/shared/kernel/telephone.ts';
 *
 * Telephone.parse('(15)99713-3502'); // { ok: true, value: '15997133502' }
 * ```
 */
export const parse = (raw: string): Result<Telephone, TelephoneError> => {
  const digits = onlyDigits(raw);
  if (digits.length === 0) return err('telephone-empty');
  if (!hasValidLength(digits)) return err('telephone-invalid-length');
  if (!hasValidAreaCode(digits)) return err('telephone-unknown-area-code');
  if (!hasValidMobilePrefix(digits)) return err('telephone-invalid-mobile');
  return ok(digits as Telephone);
};

/**
 * Igualdade por valor entre dois telefones.
 * @param a - Um telefone.
 * @param b - O outro telefone.
 * @returns `true` quando os dois têm os mesmos dígitos.
 */
export const equals = (a: Telephone, b: Telephone): boolean => a === b;
