import type { Result } from '../../../../shared/primitives/result.ts';
import type { EntryType } from '../../domain/statement/entry-type.ts';

export type ParseError = 'malformed-statement' | 'unsupported-format' | 'empty-content';

export type StatementFormat = 'OFX' | 'CSV' | 'PDF';

export type ParsedTransaction = Readonly<{
  fitid: string | null;
  date: Date;
  movement: 'Debit' | 'Credit';
  entryType: EntryType;
  payeeName: string;
  memo: string;
  valueCents: number;
  balanceAfterCents: number;
}>;

export type ParsedStatement = Readonly<{
  periodStart: Date;
  periodEnd: Date;
  openingBalanceCents: number;
  closingBalanceCents: number;
  transactions: readonly ParsedTransaction[];
}>;

export type BankStatementParser = Readonly<{
  parse: (format: StatementFormat, content: string) => Promise<Result<ParsedStatement, ParseError>>;
}>;
