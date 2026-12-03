import { ok } from '../../../../shared/primitives/result.ts';
import type { EventDelivery, ProcessedEvent } from '../../application/ports/event-delivery.ts';

/** Adapter InMemory do EventDelivery. */
export const InMemoryEventDelivery = (
  consumerId: string,
): EventDelivery & { deliveredEvents: () => readonly ProcessedEvent[] } => {
  const delivered: ProcessedEvent[] = [];

  return {
    consumerId,
    deliver: async (event) => {
      delivered.push(event);
      return ok(undefined);
    },
    deliveredEvents: () => delivered as readonly ProcessedEvent[],
  };
};
