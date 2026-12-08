import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import {
  isCnabEmittableInscription,
  normalizeInscription,
} from '../../domain/payout/inscription.ts';

export type PositionalFieldError =
  | 'numeric-field-overflow'
  | 'numeric-field-invalid'
  | 'inscription-alphanumeric-unsupported';

const DIGITS_ONLY = /^\d+$/;

export const num = (value: number | string, size: number): Result<string, PositionalFieldError> => {
  const raw =
    typeof value === 'number'
      ? Number.isInteger(value) && value >= 0
        ? String(value)
        : ''
      : value.trim();

  if (raw === '' || !DIGITS_ONLY.test(raw)) return err('numeric-field-invalid');
  if (raw.length > size) return err('numeric-field-overflow');

  return ok(raw.padStart(size, '0'));
};

const stripCombiningMarks = (value: string): string => value.normalize('NFD').replace(/[̀-ͯ]/g, '');

const UNTRANSLITERABLE = ' ';

const TRANSLITERATIONS: ReadonlyMap<string, string> = new Map([
  ['º', 'O'],
  ['ª', 'A'],
  ['°', 'O'],
  ['№', 'NO'],
  ['‐', '-'],
  ['‑', '-'],
  ['‒', '-'],
  ['–', '-'],
  ['—', '-'],
  ['―', '-'],
  ['−', '-'],
  ['‘', "'"],
  ['’', "'"],
  ['‚', "'"],
  ['‛', "'"],
  ['´', "'"],
  ['“', '"'],
  ['”', '"'],
  ['„', '"'],
  ['‟', '"'],
  ['«', '"'],
  ['»', '"'],
  [String.fromCodePoint(0x00a0), ' '],
  [String.fromCodePoint(0x2007), ' '],
  [String.fromCodePoint(0x2009), ' '],
  [String.fromCodePoint(0x202f), ' '],
  [String.fromCodePoint(0x3000), ' '],
  ['…', '...'],
  ['·', '.'],
  ['•', '.'],
  ['½', '1/2'],
  ['¼', '1/4'],
  ['¾', '3/4'],
  ['⅓', '1/3'],
  ['⅔', '2/3'],
  ['Ø', 'O'],
  ['Æ', 'AE'],
  ['Œ', 'OE'],
  ['Ð', 'D'],
  ['Đ', 'D'],
  ['Þ', 'TH'],
  ['Ł', 'L'],
  ['×', 'X'],
  ['÷', '/'],
  ['©', '(C)'],
  ['®', '(R)'],
  ['™', 'TM'],
]);

const ASCII_PRINTABLE = /^[\x20-\x7E]$/;

const toPrintableAscii = (value: string): string =>
  value.replace(
    /./gsu,
    (char) => TRANSLITERATIONS.get(char) ?? (ASCII_PRINTABLE.test(char) ? char : UNTRANSLITERABLE),
  );

export const alpha = (value: string, size: number): string =>
  toPrintableAscii(stripCombiningMarks(value).toUpperCase()).slice(0, size).padEnd(size, ' ');

export const cents = (valueCents: number, size: number): Result<string, PositionalFieldError> =>
  num(valueCents, size);

const two = (value: number): string => String(value).padStart(2, '0');

export const dateDDMMYYYY = (at: Date): Result<string, PositionalFieldError> =>
  num(`${two(at.getUTCDate())}${two(at.getUTCMonth() + 1)}${String(at.getUTCFullYear())}`, 8);

export const timeHHMMSS = (at: Date): Result<string, PositionalFieldError> =>
  num(`${two(at.getUTCHours())}${two(at.getUTCMinutes())}${two(at.getUTCSeconds())}`, 6);

export const digits = (value: string, size: number): Result<string, PositionalFieldError> =>
  num(value.replace(/\D/g, ''), size);

export const inscription = (value: string, size: number): Result<string, PositionalFieldError> => {
  const normalized = normalizeInscription(value);

  if (normalized !== '' && !isCnabEmittableInscription(normalized))
    return err('inscription-alphanumeric-unsupported');

  return num(normalized, size);
};

export const blanks = (size: number): Result<string, PositionalFieldError> => ok(' '.repeat(size));

export const text = (value: string, size: number): Result<string, PositionalFieldError> =>
  ok(alpha(value, size));

export const joinFields = <E>(fields: readonly Result<string, E>[]): Result<string, E> => {
  const parts: string[] = [];
  for (const field of fields) {
    if (!field.ok) return field;
    parts.push(field.value);
  }
  return ok(parts.join(''));
};
