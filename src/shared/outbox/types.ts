import type { Result } from '#src/shared/primitives/result.ts';
import type { Clock } from '#src/shared/ports/clock.ts';

export type OutboxRow = Readonly<{
  eventId: string;
  aggregateId: string;
  aggregateType: string;
  eventType: string;
  schemaVersion: number;
  occurredAt: Date;
  enqueuedAt: Date;
  /** Coluna GLOBAL da linha do outbox — não diz nada sobre um consumidor específico. */
  processedAt: Date | null;
  /** Tentativas DESTE consumidor, lidas do progresso — nunca o contador global da linha. */
  attempts: number;
  payload: string;
}>;

export type OutboxQueryUnavailable = Readonly<{ tag: 'OutboxQueryUnavailable'; cause: string }>;
export type OutboxEventNotFound = Readonly<{ tag: 'OutboxEventNotFound'; eventId: string }>;
export type OutboxQueryError = OutboxQueryUnavailable | OutboxEventNotFound;

export const outboxQueryUnavailable = (cause: string): OutboxQueryUnavailable => ({
  tag: 'OutboxQueryUnavailable',
  cause,
});
export const outboxEventNotFound = (eventId: string): OutboxEventNotFound => ({
  tag: 'OutboxEventNotFound',
  eventId,
});

/** Dados de uma entrega malsucedida, agrupados. */
export type OutboxFailure = Readonly<{
  now: Date;
  errorTag: string;
  attempt: number;
}>;

export type OutboxBatchOps = Readonly<{
  markProcessed: (eventId: string, now: Date) => Promise<Result<void, OutboxQueryError>>;
  markFailed: (eventId: string, failure: OutboxFailure) => Promise<Result<void, OutboxQueryError>>;
  moveToDeadLetter: (
    eventId: string,
    now: Date,
    errorMessage: string,
  ) => Promise<Result<void, OutboxQueryError>>;
}>;

/** Operações de consumo do outbox. */
export type WorkerOutboxOps = Readonly<{
  withPendingBatch: <R>(
    consumerId: string,
    limit: number,
    handler: (rows: readonly OutboxRow[], ops: OutboxBatchOps) => Promise<R>,
  ) => Promise<Result<R, OutboxQueryError>>;
  findPendingForUpdate: (
    consumerId: string,
    limit: number,
  ) => Promise<Result<readonly OutboxRow[], OutboxQueryError>>;
  markProcessed: (
    consumerId: string,
    eventId: string,
    now: Date,
  ) => Promise<Result<void, OutboxQueryError>>;
  markFailed: (
    consumerId: string,
    eventId: string,
    failure: OutboxFailure,
  ) => Promise<Result<void, OutboxQueryError>>;
  moveToDeadLetter: (
    consumerId: string,
    eventId: string,
    now: Date,
    errorMessage: string,
  ) => Promise<Result<void, OutboxQueryError>>;
}>;

export type DeliveryUnavailable = Readonly<{ tag: 'DeliveryUnavailable'; cause: string }>;
export type DeliveryRejectedByConsumer = Readonly<{
  tag: 'DeliveryRejectedByConsumer';
  consumerId: string;
  reason: string;
}>;
export type DeliveryError = DeliveryUnavailable | DeliveryRejectedByConsumer;

export const deliveryUnavailable = (cause: string): DeliveryUnavailable => ({
  tag: 'DeliveryUnavailable',
  cause,
});
export const deliveryRejectedByConsumer = (
  consumerId: string,
  reason: string,
): DeliveryRejectedByConsumer => ({
  tag: 'DeliveryRejectedByConsumer',
  consumerId,
  reason,
});

/** EventDelivery — driven port para entrega de um evento processado (`P`) a um consumer. */
export type EventDelivery<P> = Readonly<{
  consumerId: string;
  deliver: (event: P) => Promise<Result<void, DeliveryError>>;
}>;

export type WorkerConfig = Readonly<{
  batchSize: number;
  maxAttempts: number;
  pollIntervalMs: number;
  idleSleepMs?: number;
}>;

export type WorkerStats = Readonly<{
  iterations: number;
  delivered: number;
  failed: number;
  movedToDeadLetter: number;
}>;

/** Mapeia a row do outbox no envelope `P`. */
export type RowToProcessed<P> = (row: OutboxRow) => Result<P, { tag: string }>;

/** Dependências do worker genérico. */
export type SharedWorkerDeps<P> = Readonly<{
  outbox: WorkerOutboxOps;
  delivery: EventDelivery<P>;
  rowToProcessed: RowToProcessed<P>;
  clock: Clock;
  /** Prefixo de log do worker (ex.: `'[contracts-outbox-worker] '`). */
  tag: string;
  abortSignal?: AbortSignal;
}>;
