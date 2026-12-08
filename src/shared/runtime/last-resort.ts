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
  write: (message: string) => void;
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
  write: (message) => {
    recordEvent({
      level: 'error',
      scope: 'last-resort',
      event: 'process-fatal',
      message: message.trimEnd(),
    });
  },
});

/** Registra os handlers. */
export const installLastResortHandlers = (
  shutdown: () => Promise<void>,
  deps: LastResortDeps,
): void => {
  const onFatal =
    (label: string) =>
    (cause: unknown): void => {
      deps.write(`❌ ${label}: ${String(cause)}\n`);
      void shutdown()
        .catch((reason: unknown) => {
          deps.write(`❌ ${label}: shutdown falhou: ${String(reason)}\n`);
        })
        .finally(() => {
          deps.exit(1);
        });
    };
  deps.on('uncaughtException', onFatal('uncaughtException'));
  deps.on('unhandledRejection', onFatal('unhandledRejection'));
};
