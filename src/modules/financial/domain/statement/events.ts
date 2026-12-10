import type { BankStatementId } from './bank-statement-id.ts';

export type BankStatementImported = Readonly<{
  type: 'BankStatementImported';
  statementId: BankStatementId;
  debitAccountRef: string;
  importedCount: number;
  occurredAt: Date;
}>;

export type BankStatementEvent = BankStatementImported;
