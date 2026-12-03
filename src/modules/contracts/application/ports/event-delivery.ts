import type { ContractsModuleEvent } from './event-bus.ts';
import type { EventDelivery as SharedEventDelivery } from '#src/shared/outbox/index.ts';

/** Envelope de evento já lido do outbox — pronto para entrega ao consumer. */
export type ProcessedEvent = Readonly<{
  eventId: string;
  eventType: string;
  schemaVersion: number;
  event: ContractsModuleEvent;
}>;

export type {
  DeliveryError,
  DeliveryUnavailable,
  DeliveryRejectedByConsumer,
} from '#src/shared/outbox/index.ts';
export { deliveryUnavailable, deliveryRejectedByConsumer } from '#src/shared/outbox/index.ts';

/** EventDelivery — driven port para entrega de eventos a um consumer específico. */
export type EventDelivery = SharedEventDelivery<ProcessedEvent>;
