import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type { EventDelivery, RowToProcessed, DeliveryError } from '#src/shared/outbox/index.ts';
import { deliveryUnavailable } from '#src/shared/outbox/index.ts';
import { applySupplierEvent } from '#src/modules/financial/public-api/index.ts';
import type { SupplierViewStore } from '#src/modules/financial/public-api/index.ts';

/** Mensagem opaca extraída da row do `par_outbox` (sem desserializar evento de domínio). */
export type SupplierProjectionMessage = Readonly<{ eventType: string; payload: string }>;

export const rowToMessage: RowToProcessed<SupplierProjectionMessage> = (row) =>
  ok({ eventType: row.eventType, payload: row.payload });

export const createSupplierProjectionDelivery = (
  store: SupplierViewStore,
): EventDelivery<SupplierProjectionMessage> => ({
  consumerId: 'financial-supplier-view',
  deliver: async (message): Promise<Result<void, DeliveryError>> => {
    const applied = await applySupplierEvent({ store })(message);
    if (applied.ok) return ok(undefined);
    return err(deliveryUnavailable(`apply-supplier-event: ${applied.error}`));
  },
});
