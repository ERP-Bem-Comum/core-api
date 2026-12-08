import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type { EventDelivery, RowToProcessed, DeliveryError } from '#src/shared/outbox/index.ts';
import { deliveryUnavailable } from '#src/shared/outbox/index.ts';
import { applyPayableEvent } from '#src/modules/financial/public-api/index.ts';
import type { PayableViewStore } from '#src/modules/financial/public-api/index.ts';

/** Mensagem opaca extraída da row do `fin_outbox` (sem desserializar o evento de domínio). */
export type PayableProjectionMessage = Readonly<{
  eventType: string;
  payload: string;
  occurredAt: Date;
}>;

export const rowToMessage: RowToProcessed<PayableProjectionMessage> = (row) =>
  ok({ eventType: row.eventType, payload: row.payload, occurredAt: row.occurredAt });

export const createPayableProjectionDelivery = (
  store: PayableViewStore,
): EventDelivery<PayableProjectionMessage> => ({
  consumerId: 'financial-payable-view',
  deliver: async (message): Promise<Result<void, DeliveryError>> => {
    const applied = await applyPayableEvent({ store })(message);
    if (applied.ok) return ok(undefined);
    return err(deliveryUnavailable(`apply-payable-event: ${applied.error}`));
  },
});
