import type { Result } from '#src/shared/primitives/result.ts';

export type {
  OutboxRow,
  OutboxQueryError,
  OutboxQueryUnavailable,
  OutboxEventNotFound,
  OutboxBatchOps,
  OutboxFailure,
  WorkerOutboxOps,
} from '#src/shared/outbox/index.ts';
export { outboxQueryUnavailable, outboxEventNotFound } from '#src/shared/outbox/index.ts';

export type OutboxMessage = Readonly<{
  eventId: string;
  aggregateId: string;
  aggregateType: string;
  eventType: string;
  occurredAt: Date;
  payload: string;
}>;

export type OutboxAppendUnavailable = Readonly<{ tag: 'OutboxAppendUnavailable' }>;
export type OutboxAppendDuplicateEventId = Readonly<{
  tag: 'OutboxAppendDuplicateEventId';
  eventId: string;
}>;

export type OutboxAppendError = OutboxAppendUnavailable | OutboxAppendDuplicateEventId;

export const outboxAppendUnavailable = (): OutboxAppendUnavailable => ({
  tag: 'OutboxAppendUnavailable',
});

export const outboxAppendDuplicateEventId = (eventId: string): OutboxAppendDuplicateEventId => ({
  tag: 'OutboxAppendDuplicateEventId',
  eventId,
});

/**
 * EmailOutboxPort — driven port para persistencia de mensagens no outbox de e-mail do partners.
 *
 * Consumido pelo adapter de repositorio (dentro da transacao do save, via `appendEmailOutboxInTx`)
 * ou diretamente em testes. A assinatura sem `tx` e intencional: o InMemory funciona sem transacao;
 * a versao Drizzle usa `appendEmailOutboxInTx(tx, ...)` internamente mas expoe este port simples.
 */
export type EmailOutboxPort = Readonly<{
  append: (messages: readonly OutboxMessage[]) => Promise<Result<void, OutboxAppendError>>;
}>;
