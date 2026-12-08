import type { EventDelivery as SharedEventDelivery } from '#src/shared/outbox/index.ts';

/** Envelope de mensagem já lida do outbox — pronta para entrega ao consumer. */
export type ProcessedEvent = Readonly<{
  eventId: string;
  eventType: string;
  aggregateId: string;
  aggregateType: string;
  schemaVersion: number;
  occurredAt: Date;
  payload: string;
}>;

export type {
  DeliveryError,
  DeliveryUnavailable,
  DeliveryRejectedByConsumer,
} from '#src/shared/outbox/index.ts';
export { deliveryUnavailable, deliveryRejectedByConsumer } from '#src/shared/outbox/index.ts';

/** EventDelivery — driven port para entrega de mensagens a um consumer. */
export type EventDelivery = SharedEventDelivery<ProcessedEvent>;
