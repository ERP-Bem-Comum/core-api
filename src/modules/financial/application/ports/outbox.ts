import type { Result } from '../../../../shared/primitives/result.ts';
import type { DocumentEvent } from '../../domain/document/events.ts';
import type { BankStatementEvent } from '../../domain/statement/events.ts';
import type { ReconciliationEvent } from '../../domain/reconciliation/events.ts';
import type { ExpectedCounterpartEvent } from '../../domain/expected-counterpart/events.ts';
import type { RemittanceEvent } from '../../domain/remittance/events.ts';
import type {
  ReconciliationPeriodClosed,
  ReconciliationPeriodReopened,
} from '../../domain/reconciliation/period.ts';

export type OutboxAppendError = 'outbox-append-failed';

export type FinancialAppendableEvent =
  | DocumentEvent
  | BankStatementEvent
  | ReconciliationEvent
  | ReconciliationPeriodClosed
  | ReconciliationPeriodReopened
  | ExpectedCounterpartEvent
  | RemittanceEvent;

export type FinancialOutbox = Readonly<{
  append: (events: readonly FinancialAppendableEvent[]) => Promise<Result<void, OutboxAppendError>>;
}>;
