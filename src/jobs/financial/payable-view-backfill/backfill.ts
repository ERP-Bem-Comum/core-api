import { type Result, ok } from '#src/shared/primitives/result.ts';
import type { PayableView } from '#src/modules/financial/domain/payable-view/types.ts';
import type { PayableViewStore } from '#src/modules/financial/application/ports/payable-view-store.ts';

export type BackfillResult = Readonly<{ applied: number; failed: number }>;

export const backfillPayableViews = async (
  records: readonly PayableView[],
  store: Pick<PayableViewStore, 'upsert'>,
  occurredAt: Date,
): Promise<Result<BackfillResult, never>> => {
  if (records.length === 0) return ok({ applied: 0, failed: 0 });
  const result = await store.upsert(records, occurredAt);
  return ok(
    result.ok ? { applied: records.length, failed: 0 } : { applied: 0, failed: records.length },
  );
};
