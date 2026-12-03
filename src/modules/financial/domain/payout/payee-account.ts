import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { immutable } from '../../../../shared/primitives/immutable.ts';
import {
  type CheckDigitVerdict,
  agencyHasEmbeddedCheckDigit,
  verifyAccountCheckDigit,
  verifyAgencyCheckDigit,
} from './account-check-digit.ts';
import type { PayeePaymentTarget, PayoutGap } from './types.ts';

const BANK_CODE_WIDTH = 3;
const AGENCY_WIDTH = 5;
const ACCOUNT_WIDTH = 12;

const BANK_CODE_RE = /^\d{1,3}$/;

const BANK_CODE_PREFIX_RE = /^(\d{1,3})[ \t]*[-–—][ \t]*\S/;
const WITH_CHECK_DIGIT_RE = /^(\d+)\s*[-./]\s*([0-9XxPp]{1,2})$/;
const DIGITS_ONLY_RE = /^\d+$/;
const CHECK_DIGIT_RE = /^[0-9XxPp]{1,2}$/;

export type PayeeAccountParts = Readonly<{
  bankCode: string;
  agency: string;
  agencyDigit: string;
  accountNumber: string;
  accountDigit: string;
}>;

type FieldRead<T> = Readonly<{ value: T; gaps: readonly PayoutGap[] }>;

const gap = (field: PayoutGap['field'], reason: PayoutGap['reason']): PayoutGap =>
  immutable({ field, reason });

const trimmed = (value: string | null | undefined): string => value?.trim() ?? '';

export type CheckDigitSplit = Readonly<{ base: string; digit: string | null }>;

export const splitCheckDigit = (raw: string): CheckDigitSplit | null => {
  const withDigit = WITH_CHECK_DIGIT_RE.exec(raw);
  if (withDigit !== null) {
    const [, base, digit] = withDigit;
    if (base === undefined || digit === undefined) return null;
    return immutable({ base, digit: (digit[0] ?? '').toUpperCase() });
  }
  if (DIGITS_ONLY_RE.test(raw)) return immutable({ base: raw, digit: null });
  return null;
};

const readBankCode = (raw: string): FieldRead<string> => {
  if (raw === '') return { value: '', gaps: [gap('payee-bank-code', 'missing')] };

  if (BANK_CODE_RE.test(raw)) return { value: raw.padStart(BANK_CODE_WIDTH, '0'), gaps: [] };

  const prefixed = BANK_CODE_PREFIX_RE.exec(raw);
  const code = prefixed?.[1];
  if (code !== undefined) return { value: code.padStart(BANK_CODE_WIDTH, '0'), gaps: [] };

  return { value: '', gaps: [gap('payee-bank-code', 'unmappable')] };
};

const checkDigitGaps = (
  field: 'payee-agency' | 'payee-account-digit',
  verdict: CheckDigitVerdict,
): readonly PayoutGap[] => {
  switch (verdict.status) {
    case 'match':
      return [];
    case 'mismatch':
      return [gap(field, 'check-digit-mismatch')];
    case 'not-verifiable':
      return [];
  }
};

type AgencyParts = Readonly<{ agency: string; agencyDigit: string }>;

const NO_AGENCY: AgencyParts = { agency: '', agencyDigit: '' };

const readAgency = (raw: string, bankCode: string): FieldRead<AgencyParts> => {
  if (raw === '') return { value: NO_AGENCY, gaps: [gap('payee-agency', 'missing')] };

  const split = splitCheckDigit(raw);
  if (split === null || split.base.length > AGENCY_WIDTH) {
    return { value: NO_AGENCY, gaps: [gap('payee-agency', 'malformed')] };
  }
  const agency = split.base.padStart(AGENCY_WIDTH, '0');

  if (split.digit !== null) {
    return {
      value: { agency, agencyDigit: split.digit },
      gaps: checkDigitGaps('payee-agency', verifyAgencyCheckDigit(bankCode, agency, split.digit)),
    };
  }

  if (agencyHasEmbeddedCheckDigit(bankCode, split.base)) {
    return { value: NO_AGENCY, gaps: [gap('payee-agency', 'malformed')] };
  }

  return { value: { agency, agencyDigit: '' }, gaps: [] };
};

type AccountParts = Readonly<{ accountNumber: string; accountDigit: string }>;

const NO_ACCOUNT: AccountParts = { accountNumber: '', accountDigit: '' };

const readAccount = (
  rawNumber: string,
  rawDigit: string,
  bankCode: string,
): FieldRead<AccountParts> => {
  if (rawNumber === '') {
    return {
      value: NO_ACCOUNT,
      gaps: [gap('payee-account-number', 'missing'), gap('payee-account-digit', 'missing')],
    };
  }
  const split = splitCheckDigit(rawNumber);
  if (split === null || split.base.length > ACCOUNT_WIDTH) {
    return { value: NO_ACCOUNT, gaps: [gap('payee-account-number', 'malformed')] };
  }
  const accountNumber = split.base.padStart(ACCOUNT_WIDTH, '0');

  if (split.digit !== null) {
    return {
      value: { accountNumber, accountDigit: split.digit },
      gaps: checkDigitGaps(
        'payee-account-digit',
        verifyAccountCheckDigit(bankCode, accountNumber, split.digit),
      ),
    };
  }
  if (rawDigit === '') {
    return {
      value: { accountNumber, accountDigit: '' },
      gaps: [gap('payee-account-digit', 'missing')],
    };
  }
  if (!CHECK_DIGIT_RE.test(rawDigit)) {
    return {
      value: { accountNumber, accountDigit: '' },
      gaps: [gap('payee-account-digit', 'malformed')],
    };
  }
  const accountDigit = (rawDigit[0] ?? '').toUpperCase();
  return {
    value: { accountNumber, accountDigit },
    gaps: checkDigitGaps(
      'payee-account-digit',
      verifyAccountCheckDigit(bankCode, accountNumber, accountDigit),
    ),
  };
};

/**
 * O CÓDIGO DE COMPENSAÇÃO sozinho, sem exigir que o resto do cadastro decomponha.
 *
 * Existe para MEDIR, não para emitir. Um cadastro do Bradesco recusado por dígito divergente
 * continua sendo do Bradesco — e é justamente essa população que a #755 precisa dimensionar e a
 * #734 investiga. Passar por `decomposePayeeAccount` para contá-la a perderia inteira, porque
 * aquela função é **tudo-ou-nada de propósito**: quem emite não pode aproveitar meio cadastro.
 *
 * ⚠️ A saída é a razão de NÃO relaxar `decomposePayeeAccount` para servir à medição. As duas
 * perguntas são diferentes — "para qual instituição isto vai?" e "isto pode virar Segmento A?" —, e
 * uma função que respondesse as duas ao mesmo tempo acabaria respondendo mal a segunda, que é a que
 * move dinheiro. A régua continua sendo esta mesma leitura, não uma cópia no script.
 */
export const readPayeeBankCode = (raw: string | null | undefined): Result<string, PayoutGap> => {
  const read = readBankCode(trimmed(raw));
  const [firstGap] = read.gaps;
  return firstGap === undefined ? ok(read.value) : err(firstGap);
};

export const decomposePayeeAccount = (
  target: PayeePaymentTarget | null,
): Result<PayeeAccountParts, readonly PayoutGap[]> => {
  const bank = readBankCode(trimmed(target?.bank));
  const agency = readAgency(trimmed(target?.agency), bank.value);
  const account = readAccount(
    trimmed(target?.accountNumber),
    trimmed(target?.checkDigit),
    bank.value,
  );

  const gaps = [...bank.gaps, ...agency.gaps, ...account.gaps];
  if (gaps.length > 0) return err(immutable(gaps));

  return ok(
    immutable({
      bankCode: bank.value,
      agency: agency.value.agency,
      agencyDigit: agency.value.agencyDigit,
      accountNumber: account.value.accountNumber,
      accountDigit: account.value.accountDigit,
    }),
  );
};
