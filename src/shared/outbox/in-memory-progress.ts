import { isPendingForConsumer, type ConsumerProgress } from './consumer-progress.ts';

export type InMemoryProgressStore = Readonly<{
  /** O evento ainda deve ser entregue a este consumidor? Delega ao predicado canônico. */
  isPending: (consumerId: string, eventId: string) => boolean;
  /** Tentativas DESTE consumidor sobre este evento (0 se nunca tocou). */
  attempts: (consumerId: string, eventId: string) => number;
  markProcessed: (consumerId: string, eventId: string, now: Date) => void;
  markFailed: (consumerId: string, eventId: string, errorTag: string, attempt: number) => void;
  markDeadLettered: (consumerId: string, eventId: string, now: Date, errorTag: string) => void;
  /** Inspeção em teste — o progresso registrado para um consumidor. */
  get: (consumerId: string, eventId: string) => ConsumerProgress | undefined;
  clear: () => void;
}>;

export const createInMemoryProgressStore = (): InMemoryProgressStore => {
  const byConsumer = new Map<string, Map<string, ConsumerProgress>>();

  const read = (consumerId: string, eventId: string): ConsumerProgress | undefined =>
    byConsumer.get(consumerId)?.get(eventId);

  const upsert = (
    consumerId: string,
    eventId: string,
    patch: Partial<Omit<ConsumerProgress, 'consumerId' | 'eventId'>>,
  ): void => {
    const events = byConsumer.getOrInsertComputed(
      consumerId,
      () => new Map<string, ConsumerProgress>(),
    );
    const current = events.get(eventId);
    events.set(eventId, {
      consumerId,
      eventId,
      processedAt: current?.processedAt ?? null,
      attempts: current?.attempts ?? 0,
      lastError: current?.lastError ?? null,
      deadLetteredAt: current?.deadLetteredAt ?? null,
      ...patch,
    });
  };

  return {
    isPending: (consumerId, eventId) => isPendingForConsumer(read(consumerId, eventId)),
    attempts: (consumerId, eventId) => read(consumerId, eventId)?.attempts ?? 0,
    markProcessed: (consumerId, eventId, now) => {
      upsert(consumerId, eventId, { processedAt: now });
    },
    markFailed: (consumerId, eventId, errorTag, attempt) => {
      upsert(consumerId, eventId, { attempts: attempt, lastError: errorTag });
    },
    markDeadLettered: (consumerId, eventId, now, errorTag) => {
      upsert(consumerId, eventId, { deadLetteredAt: now, lastError: errorTag });
    },
    get: read,
    clear: () => {
      byConsumer.clear();
    },
  };
};
