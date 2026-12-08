import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

import { isDeadlock } from './driver-error.ts';

export type DeadlockRetryPolicy = Readonly<{
  /** Total de execuções, incluindo a primeira. */
  maxAttempts: number;
  /** Espera antes da repetição de número `attempt` (1 = antes da 2ª execução). */
  delayMsFor: (attempt: number) => number;
}>;

export type DeadlockRetryContext = Readonly<{
  /** Nome da operação repetida, como aparece na linha de log. */
  label?: string;
  /** Destino de cada linha de log, `process.stderr` quando ausente. */
  log?: (line: string) => void;
}>;

export const DEFAULT_DEADLOCK_RETRY: DeadlockRetryPolicy = {
  maxAttempts: 3,
  delayMsFor: (attempt) => 25 * attempt,
};

const UNLABELED = 'operação sem rótulo';

const writeToStderr = (line: string): void => {
  process.stderr.write(`${line}\n`);
};

/**
 * Executa `operation`, repetindo-a enquanto ela falhar por deadlock, e registra uma linha por deadlock.
 *
 * @typeParam T - o valor que a operação devolve.
 * @param operation - a transação a executar, refeita inteira a cada repetição.
 * @param policy - quantas execuções fazer e quanto esperar entre elas.
 * @param context - o rótulo da operação e o destino das linhas de log.
 * @returns o valor da primeira execução que não falhou.
 * @throws o erro da operação, quando ele não é deadlock ou quando as execuções se esgotam.
 * @see tests/shared/persistence/retry-on-deadlock.test.ts
 */
export const withDeadlockRetry = async <T>(
  operation: () => Promise<T>,
  policy: DeadlockRetryPolicy = DEFAULT_DEADLOCK_RETRY,
  context: DeadlockRetryContext = {},
): Promise<T> => {
  const label = context.label ?? UNLABELED;
  const log = context.log ?? writeToStderr;
  let attempt = 1;

  for (;;) {
    try {
      return await operation();
    } catch (cause) {
      if (!isDeadlock(cause)) throw cause;

      const execution = `execução ${String(attempt)} de ${String(policy.maxAttempts)}`;
      if (attempt >= policy.maxAttempts) {
        log(`[deadlock-retry] ${label}: deadlock na ${execution}, tentativas esgotadas`);
        throw cause;
      }

      const waitMs = policy.delayMsFor(attempt);
      log(`[deadlock-retry] ${label}: deadlock na ${execution}, repetindo em ${String(waitMs)} ms`);
      if (waitMs > 0) await sleep(waitMs);
      attempt += 1;
    }
  }
};
