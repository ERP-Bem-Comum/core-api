import process from 'node:process';

import { causeFieldsOf, recordEvent } from '#src/shared/observability/event-log.ts';

/**
 * Handlers de último recurso para erros FORA da cadeia de promise — throw síncrono num callback de
 * driver, `EventEmitter` sem catch, `setImmediate`.
 */
export type LastResortDeps = Readonly<{
  on: (
    event: 'uncaughtException' | 'unhandledRejection',
    listener: (cause: unknown) => void,
  ) => void;
  exit: (code: number) => void;
  write: (failure: LastResortFailure, cause: unknown) => void;
}>;

export type LastResortFailure = Readonly<{
  kind: 'uncaughtException' | 'unhandledRejection';
  stage: 'fatal' | 'shutdown-failed';
}>;

const MESSAGE_BY_STAGE: Readonly<Record<LastResortFailure['stage'], string>> = {
  fatal: 'Erro fatal fora da cadeia de promise; o processo vai encerrar',
  'shutdown-failed': 'O encerramento depois do erro fatal falhou',
};

/**
 * Deps do processo real, cujo `write` registra o evento com mensagem em PT-BR e a causa em campos.
 *
 * @see tests/shared/runtime/last-resort.test.ts
 */
export const processLastResortDeps = (): LastResortDeps => ({
  on: (event, listener) => {
    process.on(event, (cause: unknown) => {
      listener(cause);
    });
  },
  exit: (code) => {
    process.exit(code);
  },
  write: (failure, cause) => {
    recordEvent({
      level: 'error',
      scope: 'last-resort',
      event: failure.stage === 'fatal' ? 'process-fatal' : 'process-shutdown-failed',
      message: MESSAGE_BY_STAGE[failure.stage],
      fields: { kind: failure.kind, ...causeFieldsOf(cause) },
    });
  },
});

/**
 * Registra os handlers, que drenam pelo `shutdown` e saem com 1 mesmo quando o registro ou o shutdown lançam.
 *
 * @see tests/shared/runtime/last-resort.test.ts
 */
export const installLastResortHandlers = (
  shutdown: () => Promise<void>,
  deps: LastResortDeps,
): void => {
  const writeSafely = (failure: LastResortFailure, cause: unknown): void => {
    try {
      deps.write(failure, cause);
    } catch {
      return;
    }
  };
  const onFatal =
    (kind: LastResortFailure['kind']) =>
    (cause: unknown): void => {
      writeSafely({ kind, stage: 'fatal' }, cause);
      void Promise.resolve()
        .then(shutdown)
        .catch((reason: unknown) => {
          writeSafely({ kind, stage: 'shutdown-failed' }, reason);
        })
        .finally(() => {
          deps.exit(1);
        });
    };
  deps.on('uncaughtException', onFatal('uncaughtException'));
  deps.on('unhandledRejection', onFatal('unhandledRejection'));
};
