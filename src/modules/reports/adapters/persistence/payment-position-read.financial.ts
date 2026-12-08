import { ok, err } from '#src/shared/primitives/result.ts';
import type { PaymentPositionReader } from '#src/modules/financial/public-api/index.ts';
import type {
  PaymentPositionReadPort,
  PaymentPositionReadError,
} from '../../application/ports/payment-position-read.ts';

export const PaymentPositionReadFromFinancial = (
  listAggregation: PaymentPositionReader['list'],
): PaymentPositionReadPort => ({
  list: async (filter) => {
    const listed = await listAggregation(filter);
    if (!listed.ok) return err<PaymentPositionReadError>('payment-position-read-unavailable');
    return ok(listed.value);
  },
});
