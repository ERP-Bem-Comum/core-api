import type { Result } from '../../../../shared/primitives/result.ts';
import type {
  PaidPayableView,
  PayableReconciliationView,
  PayableReconciliationViewError,
} from '../ports/payable-reconciliation-view.ts';

export type SearchPaidPayablesDeps = Readonly<{
  payables: Pick<PayableReconciliationView, 'searchPaid'>;
}>;

export type SearchPaidPayablesInput = Readonly<Record<string, never>>;

export const searchPaidPayables =
  (deps: SearchPaidPayablesDeps) =>
  async (
    _input: SearchPaidPayablesInput,
  ): Promise<Result<readonly PaidPayableView[], PayableReconciliationViewError>> => {
    const result = await deps.payables.searchPaid();
    return result;
  };
