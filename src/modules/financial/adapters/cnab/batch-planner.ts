import { batchKeyFor, batchProfileFor, normalizeBankCode } from './batch-profile.ts';
import type { ProfiledPayment } from './batch-profile.ts';
import type {
  PlanBatchesInput,
  PlanBatchesResult,
  PlannablePayment,
  PlannedBatch,
  RemittanceBatchPlanner,
} from '../../application/ports/remittance-batch-planner.ts';

const profiledOf = (payment: PlannablePayment): ProfiledPayment | null => {
  switch (payment.route) {
    case 'transfer':
      return payment.payeeBankCode === null
        ? null
        : { route: 'transfer', payeeBankCode: payment.payeeBankCode };
    case 'billet':
      return payment.barcode === null ? null : { route: 'billet', barcode: payment.barcode };
    case 'pix':
      return { route: 'pix' };
    case 'tax-guide':
      return { route: 'tax-guide' };
  }
};

interface OpenBatch {
  launchForm: string;
  payeeBankCode: string | null;
  count: number;
  totalCents: number;
}

export const planRemittanceBatches = (input: PlanBatchesInput): PlanBatchesResult => {
  const byKey = new Map<string, OpenBatch>();
  let unplannedCount = 0;
  let unplannedTotalCents = 0;

  for (const payment of input.payments) {
    const profiled = profiledOf(payment);
    const profile = profiled === null ? null : batchProfileFor(profiled, input.cedenteBankCode);

    if (profile?.ok !== true) {
      unplannedCount += 1;
      unplannedTotalCents += payment.valueCents;
      continue;
    }

    const isTransfer = payment.route === 'transfer';
    const key = batchKeyFor(isTransfer, profile.value.launchForm, payment.payeeBankCode);
    const open = byKey.get(key);

    if (open === undefined) {
      byKey.set(key, {
        launchForm: profile.value.launchForm,
        payeeBankCode: isTransfer ? normalizeBankCode(payment.payeeBankCode ?? '') : null,
        count: 1,
        totalCents: payment.valueCents,
      });
      continue;
    }

    open.count += 1;
    open.totalCents += payment.valueCents;
  }

  const batches: readonly PlannedBatch[] = [...byKey.values()].map((b) => ({
    launchForm: b.launchForm,
    payeeBankCode: b.payeeBankCode,
    count: b.count,
    totalCents: b.totalCents,
  }));

  return { batches, unplannedCount, unplannedTotalCents };
};

export const createRemittanceBatchPlanner = (): RemittanceBatchPlanner => ({
  planBatches: planRemittanceBatches,
});
