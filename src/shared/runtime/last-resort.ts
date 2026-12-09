import process from 'node:process';

import { recordEvent } from '../observability/event-log.ts';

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
  write: (message: string, failure: LastResortFailure) => void;
}>;

export type LastResortFailure = Readonly<{
  kind: 'uncaughtException' | 'unhandledRejection';
  stage: 'fatal' | 'shutdown-failed';
}>;

export const processLastResortDeps = (): LastResortDeps => ({
  on: (event, listener) => {
    process.on(event, (cause: unknown) => {
      listener(cause);
    });
  },
  exit: (code) => {
    process.exit(code);
  },
  write: (message, failure) => {
    recordEvent({
      level: 'error',
      scope: 'last-resort',
      event: failure.stage === 'fatal' ? 'process-fatal' : 'process-shutdown-failed',
      message: message.trimEnd(),
      fields: { kind: failure.kind },
    });
  },
});

/** Registra os handlers. */
export const installLastResortHandlers = (
  shutdown: () => Promise<void>,
  deps: LastResortDeps,
): void => {
  const onFatal =
    (kind: LastResortFailure['kind']) =>
    (cause: unknown): void => {
      deps.write(`❌ ${kind}: ${String(cause)}\n`, { kind, stage: 'fatal' });
      void shutdown()
        .catch((reason: unknown) => {
          deps.write(`❌ ${kind}: shutdown falhou: ${String(reason)}\n`, {
            kind,
            stage: 'shutdown-failed',
          });
        })
        .finally(() => {
          deps.exit(1);
        });
    };
  deps.on('uncaughtException', onFatal('uncaughtException'));
  deps.on('unhandledRejection', onFatal('unhandledRejection'));
};
