import { AsyncLocalStorage } from 'node:async_hooks';
import { setTimeout as sleep } from 'node:timers/promises';

import { type DatabaseError, endsTransaction } from './database-error.ts';
import * as Observer from './observer.ts';
import { type Result, err } from './result.ts';
import * as RetryPolicy from './retry-policy.ts';

export type SqlValue = string | number | boolean | Date | null;

export type Statement = Readonly<{ text: string; params: readonly SqlValue[] }>;

export type RawRow = Readonly<Record<string, unknown>>;

export type RawResult = Readonly<{
  rows: readonly RawRow[];
  columns: readonly string[];
  affectedRows: number;
}>;

type Execute = (statement: Statement) => Promise<Result<RawResult, DatabaseError>>;

/** O que muda de um banco para outro na hora de escrever SQL. */
export type Dialect = Readonly<{
  quote: (identifier: string) => string;
  escapeLike: (term: string) => string;
  /** Trecho que troca o INSERT por UPDATE quando a chave `by` já existe. */
  upsert: (by: readonly string[], update: readonly string[]) => string;
}>;

export type Isolation = 'read-committed' | 'repeatable-read' | 'serializable';

/** Uma conexão com transação aberta; `commit` e `rollback` a devolvem ao pool. */
export type Session = Readonly<{
  execute: Execute;
  /** Marca o ponto a que `rollbackToSavepoint` volta; marcar de novo troca o ponto. */
  savepoint: () => Promise<Result<void, DatabaseError>>;
  rollbackToSavepoint: () => Promise<Result<void, DatabaseError>>;
  commit: () => Promise<Result<void, DatabaseError>>;
  rollback: () => Promise<void>;
}>;

/** Porta que cada adaptador implementa; nenhuma função lança exceção. */
export type Driver = Readonly<{
  dialect: Dialect;
  execute: Execute;
  openSession: (isolation: Isolation | undefined) => Promise<Result<Session, DatabaseError>>;
  close: () => Promise<void>;
}>;

/** Onde uma consulta ou um comando pode rodar. */
export type Executor = Readonly<{
  dialect: Dialect;
  execute: Execute;
  /** Registra uma falha achada antes de falar com o banco. */
  reject: (error: DatabaseError) => Result<never, DatabaseError>;
}>;

export type Handle = Executor &
  Readonly<{
    kind: 'handle';
    driver: Driver;
    observe: Observer.Observer;
    close: () => Promise<void>;
  }>;

export type Step = Executor &
  Readonly<{
    kind: 'transaction';
    /** Agenda `action` para depois do commit; se a transação for desfeita, ela não roda. */
    afterCommit: (action: () => void) => void;
  }>;

export type Transaction = Step &
  Readonly<{
    /** Roda `work` como um passo que pode falhar sozinho: só o que ele gravou é desfeito. */
    isolate: <T, E>(
      work: (step: Step) => Promise<Result<T, E>>,
    ) => Promise<Result<T, E | DatabaseError>>;
  }>;

export type TransactionOptions = Readonly<{
  isolation?: Isolation;
  retry?: RetryPolicy.RetryPolicy;
  /** Nome da operação nas observações. */
  label?: string;
}>;

const activeDrivers = new AsyncLocalStorage<ReadonlySet<Driver>>();

const isInsideTransaction = (driver: Driver): boolean =>
  activeDrivers.getStore()?.has(driver) ?? false;

const invalid = (reason: string): Result<never, DatabaseError> =>
  err({ tag: 'invalid-query', reason });

export type ObserveOptions = Readonly<{
  observe?: Observer.Observer;
  /** A partir de quantos milissegundos um comando ou a espera por conexão é lento. */
  slowMs?: number;
}>;

const DEFAULT_SLOW_MS = 1000;

const watched = (driver: Driver, observe: Observer.Observer, slowMs: number): Driver => {
  const timed =
    (execute: Execute): Execute =>
    async (statement) => {
      const start = performance.now();
      const result = await execute(statement);
      const ms = Math.round(performance.now() - start);
      if (ms >= slowMs) observe({ event: 'statement-slow', ms, sql: statement.text });
      if (!result.ok)
        observe({ event: 'statement-failed', error: result.error, sql: statement.text });
      return result;
    };
  return {
    ...driver,
    execute: timed(driver.execute),
    openSession: async (isolation) => {
      const start = performance.now();
      const opened = await driver.openSession(isolation);
      const ms = Math.round(performance.now() - start);
      if (ms >= slowMs) observe({ event: 'connection-slow', ms });
      return opened.ok
        ? { ok: true, value: { ...opened.value, execute: timed(opened.value.execute) } }
        : opened;
    },
  };
};

/** Liga um adaptador ao kit. */
export const connect = (plain: Driver, options: ObserveOptions = {}): Handle => {
  const observe = Observer.guarded(options.observe ?? Observer.silent);
  const driver = watched(plain, observe, options.slowMs ?? DEFAULT_SLOW_MS);
  return {
    kind: 'handle',
    driver,
    observe,
    dialect: driver.dialect,
    execute: async (statement) =>
      isInsideTransaction(driver)
        ? invalid('handle-used-inside-transaction')
        : driver.execute(statement),
    reject: (error) => err(error),
    close: driver.close,
  };
};

type Attempt<T, E> = Readonly<{
  outcome: Result<T, E | DatabaseError>;
  failure: DatabaseError | null;
}>;

const attempt = async <T, E>(
  driver: Driver,
  isolation: Isolation | undefined,
  work: (tx: Transaction) => Promise<Result<T, E>>,
): Promise<Attempt<T, E>> => {
  const opened = await driver.openSession(isolation);
  if (!opened.ok) return { outcome: opened, failure: opened.error };
  const session = opened.value;

  const state: {
    failure: DatabaseError | null;
    ended: boolean;
    isolating: boolean;
    last: Promise<unknown>;
  } = {
    failure: null,
    ended: false,
    isolating: false,
    last: Promise.resolve(),
  };

  const afterCommit: (() => void)[] = [];

  const isolate: Transaction['isolate'] = async (stepWork) => {
    if (state.ended) return invalid('transaction-ended');
    if (state.isolating) return invalid('nested-isolate');
    state.isolating = true;
    await state.last;
    const step: {
      failure: DatabaseError | null;
      ended: boolean;
      isMarked: boolean;
      last: Promise<unknown>;
    } = {
      failure: null,
      ended: false,
      isMarked: false,
      last: Promise.resolve(),
    };
    const actions: (() => void)[] = [];

    const undo = async (): Promise<void> => {
      if (step.failure !== null && endsTransaction(step.failure)) state.failure ??= step.failure;
      if (state.failure !== null || !step.isMarked) return;
      const undone = await session.rollbackToSavepoint();
      if (!undone.ok) state.failure ??= undone.error;
    };
    const finish = async (): Promise<void> => {
      step.ended = true;
      await step.last;
    };

    try {
      const outcome = await stepWork({
        kind: 'transaction',
        dialect: driver.dialect,
        afterCommit: (action) => {
          actions.push(action);
        },
        reject: (error) => {
          step.failure ??= error;
          return err(error);
        },
        execute: async (statement) => {
          if (step.ended) return invalid('transaction-ended');
          const next = step.last.then(async (): Promise<Result<RawResult, DatabaseError>> => {
            const failure = state.failure ?? step.failure;
            if (failure !== null) return err(failure);
            if (!step.isMarked) {
              const marked = await session.savepoint();
              if (!marked.ok) {
                state.failure ??= marked.error;
                return marked;
              }
              step.isMarked = true;
            }
            const result = await session.execute(statement);
            if (!result.ok) step.failure ??= result.error;
            return result;
          });
          step.last = next;
          return next;
        },
      });
      await finish();
      const failure = state.failure ?? step.failure;
      if (outcome.ok && failure === null) {
        afterCommit.push(...actions);
        return outcome;
      }
      await undo();
      if (state.failure !== null) return err(state.failure);
      return outcome.ok && failure !== null ? err(failure) : outcome;
    } catch (cause) {
      await finish();
      await undo();
      throw cause;
    } finally {
      state.isolating = false;
    }
  };

  const tx: Transaction = {
    kind: 'transaction',
    isolate: async (stepWork) => {
      const running = isolate(stepWork);
      if (!state.ended) state.last = running.catch(() => undefined);
      return running;
    },
    afterCommit: (action) => {
      afterCommit.push(action);
    },
    dialect: driver.dialect,
    reject: (error) => {
      state.failure ??= error;
      return err(error);
    },
    execute: async (statement) => {
      if (state.ended) return invalid('transaction-ended');
      if (state.isolating) {
        const refused = invalid('transaction-used-inside-isolate');
        if (!refused.ok) state.failure ??= refused.error;
        return refused;
      }
      const next = state.last.then(async () => {
        if (state.failure !== null) return err(state.failure);
        const result = await session.execute(statement);
        if (!result.ok) state.failure ??= result.error;
        return result;
      });
      state.last = next;
      return next;
    },
  };

  const settle = async (): Promise<void> => {
    state.ended = true;
    await state.last;
  };

  const runWork = async (): Promise<Result<T, E>> => {
    const active = new Set([...(activeDrivers.getStore() ?? []), driver]);
    try {
      return await activeDrivers.run(active, async () => work(tx));
    } catch (cause) {
      await settle();
      await session.rollback();
      throw cause;
    }
  };

  const outcome = await runWork();
  await settle();
  const { failure } = state;
  if (failure !== null || !outcome.ok) {
    await session.rollback();
    return { outcome: outcome.ok && failure !== null ? err(failure) : outcome, failure };
  }
  const committed = await session.commit();
  if (!committed.ok) return { outcome: committed, failure: committed.error };
  for (const action of afterCommit) action();
  return { outcome, failure: null };
};

/**
 * Roda `work` numa transação: grava tudo se ele devolver `ok` e nenhum comando tiver falhado.
 * @returns o resultado de `work`, ou a primeira falha de banco que ele deixou passar.
 * @throws a exceção de `work`, depois de desfazer tudo.
 */
export const transaction = async <T, E = never>(
  db: Handle,
  { isolation, retry = RetryPolicy.never, label = 'unlabeled' }: TransactionOptions,
  work: (tx: Transaction) => Promise<Result<T, E>>,
): Promise<Result<T, E | DatabaseError>> => {
  if (isInsideTransaction(db.driver)) return invalid('nested-transaction');
  for (let count = 1; ; count += 1) {
    const { outcome, failure } = await attempt(db.driver, isolation, work);
    if (failure === null || !retry.retries(failure)) return outcome;
    const isLast = count >= retry.maxAttempts;
    db.observe({
      event: isLast ? 'transaction-retry-exhausted' : 'transaction-retry',
      label,
      error: failure,
      attempt: count,
      maxAttempts: retry.maxAttempts,
    });
    if (isLast) return outcome;
    const wait = retry.delayMsFor(count);
    await sleep(wait);
  }
};
