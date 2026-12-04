import type { Result } from '../../../../shared/primitives/result.ts';
import type {
  ReconciliationPeriod,
  ReconciliationPeriodClosed,
  ReconciliationPeriodReopened,
} from '../../domain/reconciliation/period.ts';
import type { ReconciliationPeriodId } from '../../domain/reconciliation/reconciliation-period-id.ts';

export type ReconciliationPeriodStoreError = 'reconciliation-period-store-failure';

export type ReconciliationPeriodStore = Readonly<{
  close: (
    period: ReconciliationPeriod,
    events?: readonly ReconciliationPeriodClosed[],
  ) => Promise<Result<void, ReconciliationPeriodStoreError>>;
  reopen: (
    period: ReconciliationPeriod,
    events?: readonly ReconciliationPeriodReopened[],
  ) => Promise<Result<void, ReconciliationPeriodStoreError>>;
  findById: (
    id: ReconciliationPeriodId,
  ) => Promise<Result<ReconciliationPeriod | null, ReconciliationPeriodStoreError>>;
  isClosed: (
    debitAccountRef: string,
    date: Date,
  ) => Promise<Result<boolean, ReconciliationPeriodStoreError>>;
  listByAccount: (
    debitAccountRef: string,
  ) => Promise<Result<readonly ReconciliationPeriod[], ReconciliationPeriodStoreError>>;
}>;
