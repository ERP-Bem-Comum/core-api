import { type Result, ok, err } from '../primitives/result.ts';
import type { Brand } from '../primitives/brand.ts';

/** Telefone validado: string brandada com a marca literal `'Telephone'`, só com dígitos. */
export type Telephone = Brand<string, 'Telephone'>;

/** Erro de {@link parse}, um código por guarda violada. */
export type TelephoneError =
  | 'telephone-invalid-character'
  | 'telephone-empty'
  | 'telephone-unsupported-country-code'
  | 'telephone-invalid-length'
  | 'telephone-unknown-area-code'
  | 'telephone-invalid-mobile';

const FIXED_LENGTH = 10;
const MOBILE_LENGTH = 11;
const MIN_AREA_CODE = 11;
const AREA_CODE_LENGTH = 2;
const MOBILE_PREFIX = '9';

const ALLOWED_CHARACTERS = /^ *\+?[0-9 ().-]*$/;

const hasOnlyAllowedCharacters = (raw: string): boolean => ALLOWED_CHARACTERS.test(raw);

const onlyDigits = (raw: string): string => raw.replace(/\D/g, '');

const BRAZIL_COUNTRY_CODE = '55';

const hasCountryCodePrefix = (raw: string): boolean => raw.trimStart().startsWith('+');

const hasUnsupportedCountryCode = (raw: string, digits: string): boolean =>
  hasCountryCodePrefix(raw) && !digits.startsWith(BRAZIL_COUNTRY_CODE);

const hasBareCountryCode = (digits: string): boolean =>
  digits.startsWith(BRAZIL_COUNTRY_CODE) &&
  (digits.length === BRAZIL_COUNTRY_CODE.length + FIXED_LENGTH ||
    digits.length === BRAZIL_COUNTRY_CODE.length + MOBILE_LENGTH);

const withoutCountryCode = (raw: string, digits: string): string =>
  hasCountryCodePrefix(raw) || hasBareCountryCode(digits)
    ? digits.slice(BRAZIL_COUNTRY_CODE.length)
    : digits;

const hasValidLength = (digits: string): boolean =>
  digits.length === FIXED_LENGTH || digits.length === MOBILE_LENGTH;

const hasValidAreaCode = (digits: string): boolean =>
  Number(digits.slice(0, AREA_CODE_LENGTH)) >= MIN_AREA_CODE;

const hasValidMobilePrefix = (digits: string): boolean =>
  digits.length !== MOBILE_LENGTH || digits.charAt(AREA_CODE_LENGTH) === MOBILE_PREFIX;

/**
 * Valida e normaliza um telefone nacional.
 * @param raw - Texto de entrada, com ou sem máscara e com ou sem o código do país 55.
 * @returns `ok` com o {@link Telephone} igual aos dígitos nacionais, sem o 55 do país, ou o erro da
 *   primeira guarda violada: `'telephone-invalid-character'` com caractere fora de dígito, espaço e
 *   `( ) . -` ou com `+` fora do primeiro caractere, `'telephone-empty'` sem dígito,
 *   `'telephone-unsupported-country-code'` com `+` seguido de código diferente de 55,
 *   `'telephone-invalid-length'` fora de 10 ou 11 dígitos nacionais, `'telephone-unknown-area-code'`
 *   com DDD menor que 11 e `'telephone-invalid-mobile'` com celular de 11 dígitos que não começa
 *   com 9.
 * @example
 * ```ts
 * import * as Telephone from '#src/shared/kernel/telephone.ts';
 *
 * Telephone.parse('(15)99713-3502'); // { ok: true, value: '15997133502' }
 * ```
 */
export const parse = (raw: string): Result<Telephone, TelephoneError> => {
  if (!hasOnlyAllowedCharacters(raw)) return err('telephone-invalid-character');
  const allDigits = onlyDigits(raw);
  if (allDigits.length === 0) return err('telephone-empty');
  if (hasUnsupportedCountryCode(raw, allDigits)) return err('telephone-unsupported-country-code');
  const digits = withoutCountryCode(raw, allDigits);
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
