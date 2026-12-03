import { type Result, ok } from '../../../../../shared/primitives/result.ts';
import type { PayableView, PayableViewStatus } from '../../../domain/payable-view/types.ts';
import type {
  PayableViewStore,
  PayableViewStoreError,
} from '../../../application/ports/payable-view-store.ts';

export const createInMemoryPayableViewStore = (): PayableViewStore => {
  const rows = new Map<string, PayableView>();
  const seenAt = new Map<string, Date>();

  return {
    upsert: async (
      incoming: readonly PayableView[],
      occurredAt: Date,
    ): Promise<Result<void, PayableViewStoreError>> => {
      for (const row of incoming) {
        const existing = rows.get(row.payableId);
        if (existing !== undefined) {
          const previous = seenAt.get(row.payableId);
          if (previous !== undefined && occurredAt.getTime() < previous.getTime()) continue;
        }
        rows.set(
          row.payableId,
          existing === undefined
            ? row
            : { ...row, status: existing.status, paidAt: existing.paidAt },
        );
        seenAt.set(row.payableId, occurredAt);
      }
      return Promise.resolve(ok(undefined));
    },

    updateStatus: async (
      payableIds: readonly string[],
      status: PayableViewStatus,
    ): Promise<Result<void, PayableViewStoreError>> => {
      for (const id of payableIds) {
        const existing = rows.get(id);
        if (existing !== undefined) rows.set(id, { ...existing, status });
      }
      return Promise.resolve(ok(undefined));
    },

    markPaid: async (
      payableIds: readonly string[],
      paidAt: string,
    ): Promise<Result<void, PayableViewStoreError>> => {
      for (const id of payableIds) {
        const existing = rows.get(id);
        if (existing !== undefined) rows.set(id, { ...existing, status: 'Paid', paidAt });
      }
      return Promise.resolve(ok(undefined));
    },

    unmarkPaid: async (
      payableIds: readonly string[],
      status: PayableViewStatus,
    ): Promise<Result<void, PayableViewStoreError>> => {
      for (const id of payableIds) {
        const existing = rows.get(id);
        if (existing !== undefined) rows.set(id, { ...existing, status, paidAt: null });
      }
      return Promise.resolve(ok(undefined));
    },

    list: async (): Promise<Result<readonly PayableView[], PayableViewStoreError>> =>
      Promise.resolve(ok([...rows.values()])),

    listRecentPaid: async (
      limit: number,
    ): Promise<Result<readonly PayableView[], PayableViewStoreError>> =>
      Promise.resolve(
        ok(
          [...rows.values()]
            .filter((r) => r.status === 'Paid' && r.paidAt !== null)
            .sort((a, b) => (b.paidAt ?? '').localeCompare(a.paidAt ?? ''))
            .slice(0, limit),
        ),
      ),
  };
};
