import { ok } from '#src/shared/primitives/result.ts';
import type {
  PaymentPositionReadPort,
  PaymentPositionRow,
} from '../../application/ports/payment-position-read.ts';

export const InMemoryPaymentPositionRead = (
  seed: readonly PaymentPositionRow[] = [],
): PaymentPositionReadPort => ({
  list: async () => ok(seed),
});
