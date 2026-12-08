import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type {
  ParseError,
  ParsedStatement,
  ParsedTransaction,
} from '../../application/ports/bank-statement-parser.ts';

const MONEY_RE = /\d{1,3}(?:\.\d{3})*,\d{2}/g;
const DATE_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const INVESTMENT_MARKER = 'Extrato de Investimentos';
const TABLE_HEADER_END = 'Saldo (R$)';

const toCents = (raw: string): number => {
  const [intPart = '0', fracPart = ''] = raw.replace(/\./g, '').split(',');
  return Number(intPart) * 100 + Number(`${fracPart}00`.slice(0, 2));
};

const toDate = (dd: string, mm: string, yyyy: string): Date =>
  new Date(Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd)));

const splitRows = (section: string): string[] =>
  section
    .split(/(?=\b\d{2}\/\d{2}\/\d{4}\b)/)
    .map((r) => r.trim())
    .filter((r) => r.length > 0);

export const parsePdf = (content: string): Result<ParsedStatement, ParseError> => {
  if (content.trim().length === 0) return err('empty-content');

  const contaCorrente = content.split(INVESTMENT_MARKER)[0] ?? content;

  const headerAt = contaCorrente.indexOf(TABLE_HEADER_END);
  if (headerAt === -1) return err('malformed-statement');
  const section = contaCorrente.slice(headerAt + TABLE_HEADER_END.length);

  const periodMatch =
    /Per[íi]odo:\s*(\d{2})\/(\d{2})\/(\d{4})\s*a\s*(\d{2})\/(\d{2})\/(\d{4})/.exec(contaCorrente);

  let openingBalanceCents: number | null = null;
  let prevBalance: number | null = null;
  const transactions: ParsedTransaction[] = [];

  for (const row of splitRows(section)) {
    const tokens = row.split(/\s+/);
    const dateMatch = DATE_RE.exec(tokens[0] ?? '');
    if (dateMatch === null) continue;

    const monies = row.match(MONEY_RE) ?? [];

    if (/SALDO ANTERIOR/i.test(row) && monies.length === 1) {
      openingBalanceCents = toCents(monies[0] as string);
      prevBalance = openingBalanceCents;
      continue;
    }
    if (monies.length < 2) continue;
    if (prevBalance === null) return err('malformed-statement');

    const valueCents = toCents(monies[0] ?? '0');
    const balanceAfterCents = toCents(monies[monies.length - 1] ?? '0');
    const movement: 'Debit' | 'Credit' = balanceAfterCents >= prevBalance ? 'Credit' : 'Debit';

    const signed: number = movement === 'Credit' ? valueCents : -valueCents;
    if (prevBalance + signed !== balanceAfterCents) return err('malformed-statement');

    const firstMoneyIdx = tokens.findIndex((t) => new RegExp(`^${MONEY_RE.source}$`).test(t));
    const documento = firstMoneyIdx > 0 ? (tokens[firstMoneyIdx - 1] ?? '') : '';
    const payeeName = tokens.slice(1, Math.max(1, firstMoneyIdx - 1)).join(' ');

    const [, dd = '', mm = '', yyyy = ''] = dateMatch;
    transactions.push({
      fitid: documento.length > 0 ? documento : null,
      date: toDate(dd, mm, yyyy),
      movement,
      entryType: 'Other',
      payeeName,
      memo: '',
      valueCents,
      balanceAfterCents,
    });
    prevBalance = balanceAfterCents;
  }

  if (transactions.length === 0) return err('malformed-statement');

  const first = transactions[0];
  const last = transactions[transactions.length - 1];
  const periodStart =
    periodMatch !== null
      ? toDate(periodMatch[1] ?? '', periodMatch[2] ?? '', periodMatch[3] ?? '')
      : (first?.date ?? new Date(0));
  const periodEnd =
    periodMatch !== null
      ? toDate(periodMatch[4] ?? '', periodMatch[5] ?? '', periodMatch[6] ?? '')
      : (last?.date ?? new Date(0));

  return ok({
    periodStart,
    periodEnd,
    openingBalanceCents: openingBalanceCents ?? 0,
    closingBalanceCents: last?.balanceAfterCents ?? 0,
    transactions,
  });
};
