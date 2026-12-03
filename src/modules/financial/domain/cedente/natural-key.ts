import { splitCheckDigit } from '../payout/payee-account.ts';

export type CedenteNaturalKeyParts = Readonly<{
  bankCode: string;
  agency: string;
  accountNumber: string;
  accountDigit: string;
}>;

const BANK_CODE_WIDTH = 3;

const digitsOnly = (raw: string): string => raw.replace(/\D/g, '');

const agencyBase = (raw: string): string => {
  const split = splitCheckDigit(raw.trim());
  return split === null ? digitsOnly(raw) : digitsOnly(split.base);
};

const accountParts = (
  accountNumber: string,
  accountDigit: string,
): Readonly<{ number: string; digit: string }> => {
  const digit = accountDigit.trim().toUpperCase();
  const split = splitCheckDigit(accountNumber.trim());

  if (split === null) return { number: digitsOnly(accountNumber), digit };
  return {
    number: digitsOnly(split.base),
    digit: digit === '' ? (split.digit ?? '') : digit,
  };
};

const withoutLeadingZeros = (raw: string): string => raw.replace(/^0+(?=.)/, '');

/**
 * A chave canônica, como string única.
 *
 * O separador `|` não pode aparecer em nenhuma das partes — todas são dígitos ou um caractere de DV
 * —, então não há como duas chaves diferentes colidirem por ambiguidade de junção.
 */
export const canonicalNaturalKey = (parts: CedenteNaturalKeyParts): string => {
  const bankCode = withoutLeadingZeros(digitsOnly(parts.bankCode)).padStart(BANK_CODE_WIDTH, '0');
  const agency = withoutLeadingZeros(agencyBase(parts.agency));
  const account = accountParts(parts.accountNumber, parts.accountDigit);

  return `${bankCode}|${agency}|${withoutLeadingZeros(account.number)}|${account.digit}`;
};

/** As duas escritas apontam para a mesma conta bancária? */
export const isSameCedenteAccount = (
  a: CedenteNaturalKeyParts,
  b: CedenteNaturalKeyParts,
): boolean => canonicalNaturalKey(a) === canonicalNaturalKey(b);
