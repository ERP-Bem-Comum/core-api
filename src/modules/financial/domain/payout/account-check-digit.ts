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

/**
 * O campo de agência traz o DV embutido, PROVADO por aritmética?
 *
 * Responde `true` só quando o campo ocupa a largura inteira **e** o último dígito é exatamente o DV
 * módulo 11 dos anteriores. Nesse ponto a leitura deixa de ser palpite: `12343` é `1234` + DV `3`,
 * e a chance de um campo legítimo cair aí por acaso é de 1 em 11 — contra a certeza de que, quando
 * cai, o operador tem algo a conferir.
 *
 * ⚠️ Isto NÃO decompõe, e a recusa em decompor é a regra que atravessa `payee-account.ts`: **nada é
 * inventado**. Saber que `12343` provavelmente é `1234-3` não autoriza escrever `01234` na posição
 * 024-028 — um dígito errado ali não falha o arquivo, paga a conta de outra pessoa. A função existe
 * para produzir uma lacuna que devolve a decisão a quem tem a informação, o operador.
 *
 * Fora do 237 devolve `false` sempre: o algoritmo é do Bradesco, e aplicá-lo a outro banco
 * fabricaria suspeita a partir de aritmética que não vale ali.
 */
export const agencyHasEmbeddedCheckDigit = (bankCode: string, agencyDigits: string): boolean => {
  if (bankCode !== BANK_BRADESCO) return false;
  if (agencyDigits.length !== AGENCY_FIELD_WIDTH) return false;
  if (!DIGITS_ONLY_RE.test(agencyDigits)) return false;

  const base = agencyDigits.slice(0, AGENCY_FIELD_WIDTH - 1);
  const last = agencyDigits.slice(AGENCY_FIELD_WIDTH - 1);
  return bradescoAccountCheckDigits(base).includes(last);
};
