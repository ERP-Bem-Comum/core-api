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
  | 'telephone-invalid-mobile'
  | 'telephone-invalid-landline';

const FIXED_LENGTH = 10;
const MOBILE_LENGTH = 11;
const NATIONAL_AREA_CODES: ReadonlySet<string> = new Set([
  ...['11', '12', '13', '14', '15', '16', '17', '18', '19'],
  ...['21', '22', '24', '27', '28'],
  ...['31', '32', '33', '34', '35', '37', '38'],
  ...['41', '42', '43', '44', '45', '46', '47', '48', '49'],
  ...['51', '53', '54', '55'],
  ...['61', '62', '63', '64', '65', '66', '67', '68', '69'],
  ...['71', '73', '74', '75', '77', '79'],
  ...['81', '82', '83', '84', '85', '86', '87', '88', '89'],
  ...['91', '92', '93', '94', '95', '96', '97', '98', '99'],
]);
const AREA_CODE_LENGTH = 2;
const MOBILE_FIRST_DIGITS: ReadonlySet<string> = new Set(['7', '8', '9']);
const LANDLINE_FIRST_DIGITS: ReadonlySet<string> = new Set(['2', '3', '4', '5', '6']);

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
  NATIONAL_AREA_CODES.has(digits.slice(0, AREA_CODE_LENGTH));

const hasValidMobilePrefix = (digits: string): boolean =>
  digits.length !== MOBILE_LENGTH || MOBILE_FIRST_DIGITS.has(digits.charAt(AREA_CODE_LENGTH));

const hasValidLandlinePrefix = (digits: string): boolean =>
  digits.length !== FIXED_LENGTH || LANDLINE_FIRST_DIGITS.has(digits.charAt(AREA_CODE_LENGTH));

/**
 * Valida e normaliza um telefone nacional.
 * @param raw - Texto de entrada, com ou sem máscara e com ou sem o código do país 55.
 * @returns `ok` com o {@link Telephone} igual aos dígitos nacionais, sem o 55 do país, ou o erro da
 *   primeira guarda violada: `'telephone-invalid-character'` com caractere fora de dígito, espaço e
 *   `( ) . -` ou com `+` fora do primeiro caractere, `'telephone-empty'` sem dígito,
 *   `'telephone-unsupported-country-code'` com `+` seguido de código diferente de 55,
 *   `'telephone-invalid-length'` fora de 10 ou 11 dígitos nacionais, `'telephone-unknown-area-code'`
 *   com DDD fora dos 67 atribuídos, `'telephone-invalid-mobile'` com celular de 11 dígitos cujo
 *   número não começa com 7, 8 ou 9 e `'telephone-invalid-landline'` com fixo de 10 dígitos cujo
 *   número não começa com 2 a 6.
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
  if (!hasValidLandlinePrefix(digits)) return err('telephone-invalid-landline');
  return ok(digits as Telephone);
};

/**
 * Igualdade por valor entre dois telefones.
 * @param a - Um telefone.
 * @param b - O outro telefone.
 * @returns `true` quando os dois têm os mesmos dígitos.
 */
export const equals = (a: Telephone, b: Telephone): boolean => a === b;
