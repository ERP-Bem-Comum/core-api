import { immutable } from '../../../../shared/primitives/immutable.ts';

const BANK_BRADESCO = '237';

const weightAt = (positionFromRight: number): number => 2 + (positionFromRight % 6);

const DIGITS_ONLY_RE = /^\d+$/;

export type CheckDigitVerdict =
  | Readonly<{ status: 'match' }>
  | Readonly<{ status: 'mismatch'; expected: readonly string[] }>
  | Readonly<{ status: 'not-verifiable'; reason: CheckDigitUnverifiable }>;

export type CheckDigitUnverifiable = 'unsupported-bank' | 'account-not-numeric';

export const bradescoAccountCheckDigits = (accountDigits: string): readonly string[] => {
  let weightedSum = 0;
  let positionFromLeft = 0;
  for (const char of accountDigits) {
    weightedSum += Number(char) * weightAt(accountDigits.length - 1 - positionFromLeft);
    positionFromLeft += 1;
  }

  const rest = weightedSum % 11;
  if (rest === 0) return immutable(['0']);
  if (rest === 1) return immutable(['0', 'P']);
  return immutable([String(11 - rest)]);
};

export const verifyAccountCheckDigit = (
  bankCode: string,
  accountDigits: string,
  informedDigit: string,
): CheckDigitVerdict => {
  if (bankCode !== BANK_BRADESCO) {
    return immutable({ status: 'not-verifiable' as const, reason: 'unsupported-bank' as const });
  }
  if (!DIGITS_ONLY_RE.test(accountDigits)) {
    return immutable({
      status: 'not-verifiable' as const,
      reason: 'account-not-numeric' as const,
    });
  }

  const expected = bradescoAccountCheckDigits(accountDigits);
  return expected.includes(informedDigit.toUpperCase())
    ? immutable({ status: 'match' as const })
    : immutable({ status: 'mismatch' as const, expected });
};

export const verifyAgencyCheckDigit = (
  bankCode: string,
  agencyDigits: string,
  informedDigit: string,
): CheckDigitVerdict => verifyAccountCheckDigit(bankCode, agencyDigits, informedDigit);

const AGENCY_FIELD_WIDTH = 5;

/** O campo de agência traz o DV embutido, PROVADO por aritmética? */
export const agencyHasEmbeddedCheckDigit = (bankCode: string, agencyDigits: string): boolean => {
  if (bankCode !== BANK_BRADESCO) return false;
  if (agencyDigits.length !== AGENCY_FIELD_WIDTH) return false;
  if (!DIGITS_ONLY_RE.test(agencyDigits)) return false;

  const base = agencyDigits.slice(0, AGENCY_FIELD_WIDTH - 1);
  const last = agencyDigits.slice(AGENCY_FIELD_WIDTH - 1);
  return bradescoAccountCheckDigits(base).includes(last);
};
