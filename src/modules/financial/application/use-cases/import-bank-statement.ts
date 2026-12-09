import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Clock } from '../../../../shared/ports/clock.ts';
import type { ContentHasher } from '../../../../shared/ports/content-hasher.ts';

import * as Fitid from '../../domain/statement/fitid.ts';
import * as CedenteAccountId from '../../domain/cedente/cedente-account-id.ts';
import { isClosed } from '../../domain/cedente/cedente-account.ts';
import { importStatement } from '../../domain/statement/bank-statement.ts';
import type { BankStatementError } from '../../domain/statement/errors.ts';
import type { BankStatementId } from '../../domain/statement/bank-statement-id.ts';
import type {
  ImportStatementInput,
  ParsedTransaction as DomainTransaction,
  StatementFile,
  StatementPeriod,
} from '../../domain/statement/types.ts';
import type {
  BankStatementParser,
  ParseError,
  ParsedTransaction,
} from '../ports/bank-statement-parser.ts';
import type {
  BankStatementRepository,
  BankStatementRepositoryError,
} from '../ports/bank-statement-repository.ts';
import type {
  ReconciliationPeriodStore,
  ReconciliationPeriodStoreError,
} from '../ports/reconciliation-period-store.ts';
import type {
  CedenteAccountStore,
  CedenteAccountStoreError,
} from '../ports/cedente-account-store.ts';

export type ImportBankStatementDeps = Readonly<{
  parser: BankStatementParser;
  repo: BankStatementRepository;
  periods: Pick<ReconciliationPeriodStore, 'isClosed'>;
  cedenteStore: Pick<CedenteAccountStore, 'findById'>;
  clock: Pick<Clock, 'now'>;
  contentHasher: Pick<ContentHasher, 'sha256HexOfText'>;
}>;

export type ImportBankStatementInput = Readonly<{
  debitAccountRef: string;
  format: 'OFX' | 'CSV' | 'PDF';
  content: string;
  fileName?: string;
}>;

export type ImportBankStatementOutput = Readonly<{
  statementId: BankStatementId;
  imported: number;
  discardedDuplicates: number;
  period: StatementPeriod;
}>;

export type ImportBankStatementError =
  | ParseError
  | BankStatementError
  | 'period-closed'
  | 'account-closed'
  | 'account-not-found'
  | BankStatementRepositoryError
  | ReconciliationPeriodStoreError
  | CedenteAccountStoreError;

const resolveFitid = (debitAccountRef: string, tx: ParsedTransaction, seq: number): Fitid.Fitid => {
  if (tx.fitid !== null) {
    const native = Fitid.fromNative(tx.fitid);
    if (native.ok) return native.value;
  }
  return Fitid.synthesize({
    debitAccountRef,
    dateIso: tx.date.toISOString(),
    valueCents: tx.valueCents,
    memo: tx.memo,
    seq,
  });
};

export const importBankStatement =
  (deps: ImportBankStatementDeps) =>
  async (
    input: ImportBankStatementInput,
  ): Promise<Result<ImportBankStatementOutput, ImportBankStatementError>> => {
    const accId = CedenteAccountId.rehydrate(input.debitAccountRef);
    if (!accId.ok) return err('account-not-found');
    const accR = await deps.cedenteStore.findById(accId.value);
    if (!accR.ok) return err(accR.error);
    if (accR.value === null) return err('account-not-found');
    if (isClosed(accR.value)) return err('account-closed');

    const parsed = await deps.parser.parse(input.format, input.content);
    if (!parsed.ok) return err(parsed.error);

    for (const at of [parsed.value.periodStart, parsed.value.periodEnd]) {
      const closedR = await deps.periods.isClosed(input.debitAccountRef, at);
      if (!closedR.ok) return err(closedR.error);
      if (closedR.value) return err('period-closed');
    }

    const transactions: DomainTransaction[] = parsed.value.transactions.map((tx, seq) => ({
      fitid: resolveFitid(input.debitAccountRef, tx, seq),
      date: tx.date,
      movement: tx.movement,
      entryType: tx.entryType,
      payeeName: tx.payeeName,
      memo: tx.memo,
      valueCents: tx.valueCents,
      balanceAfterCents: tx.balanceAfterCents,
    }));

    const knownR = await deps.repo.knownFitids(
      input.debitAccountRef,
      transactions.map((tx) => tx.fitid),
    );
    if (!knownR.ok) return err(knownR.error);

    const file: StatementFile = {
      name: input.fileName ?? `extrato.${input.format.toLowerCase()}`,
      format: input.format,
      hash: deps.contentHasher.sha256HexOfText(input.content),
    };
    const domainInput: ImportStatementInput = {
      debitAccountRef: input.debitAccountRef,
      period: { start: parsed.value.periodStart, end: parsed.value.periodEnd },
      file,
      openingBalanceCents: parsed.value.openingBalanceCents,
      closingBalanceCents: parsed.value.closingBalanceCents,
      transactions,
      occurredAt: deps.clock.now(),
    };

    const imported = importStatement(domainInput, knownR.value);
    if (!imported.ok) return err(imported.error);

    const saved = await deps.repo.save(imported.value.statement, imported.value.events);
    if (!saved.ok) return err(saved.error);

    return ok({
      statementId: imported.value.statement.id,
      imported: imported.value.statement.transactions.length,
      discardedDuplicates: imported.value.discardedDuplicates,
      period: imported.value.statement.period,
    });
  };
