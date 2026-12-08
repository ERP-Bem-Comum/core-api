import type { Result } from '../../../../shared/primitives/result.ts';
import type { PayableView, PayableViewStatus } from '../../domain/payable-view/types.ts';

export type PayableViewStoreError = 'payable-view-store-unavailable' | 'payable-view-row-invalid';

export type PayableViewStore = Readonly<{
  upsert: (
    rows: readonly PayableView[],
    occurredAt: Date,
  ) => Promise<Result<void, PayableViewStoreError>>;
  updateStatus: (
    payableIds: readonly string[],
    status: PayableViewStatus,
  ) => Promise<Result<void, PayableViewStoreError>>;
  markPaid: (
    payableIds: readonly string[],
    paidAt: string,
  ) => Promise<Result<void, PayableViewStoreError>>;
  unmarkPaid: (
    payableIds: readonly string[],
    status: PayableViewStatus,
  ) => Promise<Result<void, PayableViewStoreError>>;
  list: () => Promise<Result<readonly PayableView[], PayableViewStoreError>>;
  listRecentPaid: (limit: number) => Promise<Result<readonly PayableView[], PayableViewStoreError>>;
}>;
