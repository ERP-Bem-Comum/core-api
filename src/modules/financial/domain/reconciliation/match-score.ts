import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Brand } from '../../../../shared/primitives/brand.ts';

export type MatchScore = Brand<number, 'MatchScore'>;
export type MatchScoreError = 'score-out-of-range';
export type MatchBand = 'alta' | 'media' | 'baixa';

export type MatchCriteria = Readonly<{
  payeeMatch: boolean;
  exactValue: boolean;
  dateD0: boolean;
  memoRef: boolean;
  supplierOpenCount: number;
}>;

export type MatchInput = Readonly<{
  payeeName: string;
  supplierName: string | null;
  transactionValueCents: number;
  payableValueCents: number;
  transactionDate: Date;
  payableDueDate: Date;
  paidAt: Date | null;
  memo: string;
  documentNumber: string | null;
  supplierOpenCount: number;
}>;

const W_EXACT_VALUE = 40;
const W_PAYEE = 25;
const W_DATE_D0 = 20;
const W_MEMO_REF = 10;
const W_SUPPLIER_OPEN = 5;

const MIN = 0;
const MAX = 100;
const BAND_HIGH = 75;
const BAND_MID = 50;

export const fromValue = (raw: number): Result<MatchScore, MatchScoreError> =>
  Number.isInteger(raw) && raw >= MIN && raw <= MAX
    ? ok(raw as MatchScore)
    : err('score-out-of-range');

export const band = (score: MatchScore): MatchBand =>
  score >= BAND_HIGH ? 'alta' : score >= BAND_MID ? 'media' : 'baixa';

export const compute = (criteria: MatchCriteria): MatchScore => {
  const total =
    (criteria.exactValue ? W_EXACT_VALUE : 0) +
    (criteria.payeeMatch ? W_PAYEE : 0) +
    (criteria.dateD0 ? W_DATE_D0 : 0) +
    (criteria.memoRef ? W_MEMO_REF : 0) +
    (criteria.supplierOpenCount > 0 ? W_SUPPLIER_OPEN : 0);
  const clamped = total > MAX ? MAX : total < MIN ? MIN : total;
  return clamped as MatchScore;
};

export type CriterionKey = 'exactValue' | 'payeeMatch' | 'dateD0' | 'memoRef' | 'supplierOpen';
export type CriterionOutcome = 'ok' | 'parcial' | 'falha';
export type CriterionResult = Readonly<{
  criterion: CriterionKey;
  weight: number;
  result: CriterionOutcome;
  detail: string;
}>;

const boolOutcome = (passed: boolean): CriterionOutcome => (passed ? 'ok' : 'falha');

const supplierOutcome = (count: number): CriterionOutcome =>
  count === 0 ? 'falha' : count === 1 ? 'ok' : 'parcial';

export const criteriaBreakdown = (criteria: MatchCriteria): readonly CriterionResult[] => [
  {
    criterion: 'exactValue',
    weight: W_EXACT_VALUE,
    result: boolOutcome(criteria.exactValue),
    detail: '',
  },
  {
    criterion: 'payeeMatch',
    weight: W_PAYEE,
    result: boolOutcome(criteria.payeeMatch),
    detail: '',
  },
  { criterion: 'dateD0', weight: W_DATE_D0, result: boolOutcome(criteria.dateD0), detail: '' },
  { criterion: 'memoRef', weight: W_MEMO_REF, result: boolOutcome(criteria.memoRef), detail: '' },
  {
    criterion: 'supplierOpen',
    weight: W_SUPPLIER_OPEN,
    result: supplierOutcome(criteria.supplierOpenCount),
    detail: String(criteria.supplierOpenCount),
  },
];

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const memoMentions = (memo: string, ref: string): boolean =>
  ref.length > 0 && new RegExp(`\\b${escapeRegex(ref)}\\b`).test(memo.toUpperCase());

const NAME_STOPWORDS: ReadonlySet<string> = new Set(['LTDA', 'EIRELI', 'EPP', 'MEI', 'CIA']);

const nameTokens = (value: string): readonly string[] =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((t) => t.length >= 3 && !NAME_STOPWORDS.has(t));

const PAYEE_MATCH_MIN_RATIO = 0.6;
const payeeMatches = (payeeName: string, supplierName: string): boolean => {
  const supplier = nameTokens(supplierName);
  if (supplier.length === 0) return false;
  const payee = new Set(nameTokens(payeeName));
  const hits = supplier.filter((t) => payee.has(t)).length;
  return hits / supplier.length >= PAYEE_MATCH_MIN_RATIO;
};

const DATE_TOLERANCE_DAYS = 5;
const MS_PER_DAY = 86_400_000;
const utcDayNumber = (d: Date): number =>
  Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / MS_PER_DAY);
export const dateWithinTolerance = (a: Date, b: Date): boolean =>
  Math.abs(utcDayNumber(a) - utcDayNumber(b)) <= DATE_TOLERANCE_DAYS;

export const evaluateCriteria = (input: MatchInput): MatchCriteria => {
  const doc = input.documentNumber === null ? '' : input.documentNumber.trim().toUpperCase();
  return {
    payeeMatch: input.supplierName !== null && payeeMatches(input.payeeName, input.supplierName),
    exactValue: input.transactionValueCents === input.payableValueCents,
    dateD0: dateWithinTolerance(input.transactionDate, input.paidAt ?? input.payableDueDate),
    memoRef: memoMentions(input.memo, doc),
    supplierOpenCount: input.supplierOpenCount,
  };
};
