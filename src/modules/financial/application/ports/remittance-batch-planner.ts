import type { VanRoute } from '../../domain/payout/types.ts';

export type PlannablePayment = Readonly<{
  route: VanRoute;
  payeeBankCode: string | null;
  barcode: string | null;
  valueCents: number;
}>;

export type PlanBatchesInput = Readonly<{
  cedenteBankCode: string;
  payments: readonly PlannablePayment[];
}>;

export type PlannedBatch = Readonly<{
  launchForm: string;
  payeeBankCode: string | null;
  count: number;
  totalCents: number;
}>;

export type PlanBatchesResult = Readonly<{
  batches: readonly PlannedBatch[];
  unplannedCount: number;
  unplannedTotalCents: number;
}>;

export type RemittanceBatchPlanner = Readonly<{
  planBatches: (input: PlanBatchesInput) => PlanBatchesResult;
}>;
