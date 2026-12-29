import type { Step } from './database.ts';
import type { Result } from './result.ts';

/** Evento gravado no outbox e já confirmado. */
export type StoredEvent = Readonly<{
  eventId: string;
  aggregateId: string;
  aggregateType: string;
  eventType: string;
  schemaVersion: number;
  occurredAt: Date;
  payload: string;
}>;

export type Refusal = Readonly<{ kind: 'retry-later' | 'reject'; reason: string }>;

/** Reage a um evento confirmado; o que for escrito em `tx` é gravado junto com a marca de entregue. */
export type Listener<N extends string = string> = Readonly<{
  id: N;
  handle: (event: StoredEvent, tx: Step) => Promise<Result<void, Refusal>>;
}>;

export const define = <const N extends string>(listener: Listener<N>): Listener<N> => listener;

/** Falha passageira: o evento volta até esgotar as tentativas. */
export const retryLater = (reason: string): Result<never, Refusal> => ({
  ok: false,
  error: { kind: 'retry-later', reason },
});

/** Falha definitiva: o evento vai direto para a lista de desistências. */
export const reject = (reason: string): Result<never, Refusal> => ({
  ok: false,
  error: { kind: 'reject', reason },
});
