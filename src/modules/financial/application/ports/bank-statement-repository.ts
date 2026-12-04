import type { Result } from '../../../../shared/primitives/result.ts';
import type { BankStatement, StatementTransaction } from '../../domain/statement/types.ts';
import type { BankStatementEvent } from '../../domain/statement/events.ts';

export type BankStatementRepositoryError = 'bank-statement-repository-failure';

export type BankStatementRepository = Readonly<{
  save: (
    statement: BankStatement,
    events?: readonly BankStatementEvent[],
  ) => Promise<Result<void, BankStatementRepositoryError>>;
  knownFitids: (
    debitAccountRef: string,
    fitids: readonly string[],
  ) => Promise<Result<ReadonlySet<string>, BankStatementRepositoryError>>;
  listTransactions: (
    statementId: string,
  ) => Promise<Result<readonly StatementTransaction[] | null, BankStatementRepositoryError>>;
  deleteById: (statementId: string) => Promise<Result<void, BankStatementRepositoryError>>;
  findTransaction: (
    transactionId: string,
  ) => Promise<
    Result<
      Readonly<{ transaction: StatementTransaction; debitAccountRef: string }> | null,
      BankStatementRepositoryError
    >
  >;
  listTransactionsByPeriod: (
    debitAccountRef: string,
    periodStart: Date,
    periodEnd: Date,
  ) => Promise<Result<readonly StatementTransaction[], BankStatementRepositoryError>>;
}>;
