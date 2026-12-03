import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

type CorrelationStore = Readonly<{ correlationId: string }>;

const storage = new AsyncLocalStorage<CorrelationStore>();

/** Roda `fn` num escopo de correlação com o id fornecido. Retorna o valor de `fn`. */
export const runWithCorrelation = <T>(correlationId: string, fn: () => T): T =>
  storage.run({ correlationId }, fn);

/** Roda `fn` num escopo de correlação com um UUID v4 recém-gerado. */
export const withNewCorrelation = <T>(fn: () => T): T =>
  storage.run({ correlationId: randomUUID() }, fn);

/** Id de correlação do escopo atual, ou `undefined` fora de qualquer escopo. */
export const currentCorrelationId = (): string | undefined => storage.getStore()?.correlationId;
