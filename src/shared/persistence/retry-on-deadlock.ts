import { setTimeout as sleep } from 'node:timers/promises';

import { recordEvent } from '#src/shared/observability/event-log.ts';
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
  /** Destino de cada linha de log, o registro de eventos quando ausente. */
  log?: (line: string) => void;
}>;

export const DEFAULT_DEADLOCK_RETRY: DeadlockRetryPolicy = {
  maxAttempts: 3,
  delayMsFor: (attempt) => 25 * attempt,
};

const UNLABELED = 'operação sem rótulo';

type DeadlockOccurrence = Readonly<{
  label: string;
  attempt: number;
  maxAttempts: number;
  waitMs: number | null;
}>;

const outcomeOf = (occurrence: DeadlockOccurrence): string =>
  occurrence.waitMs === null
    ? 'tentativas esgotadas'
    : `repetindo em ${String(occurrence.waitMs)} ms`;

const sentenceOf = (occurrence: DeadlockOccurrence): string =>
  `${occurrence.label}: deadlock na execução ${String(occurrence.attempt)} de ${String(occurrence.maxAttempts)}, ${outcomeOf(occurrence)}`;

const recordOccurrence = (occurrence: DeadlockOccurrence): void => {
  recordEvent({
    level: occurrence.waitMs === null ? 'error' : 'warn',
    scope: 'deadlock-retry',
    event: occurrence.waitMs === null ? 'deadlock-retry-exhausted' : 'deadlock-retry',
    message: sentenceOf(occurrence),
    fields: {
      label: occurrence.label,
      attempt: occurrence.attempt,
      maxAttempts: occurrence.maxAttempts,
      waitMs: occurrence.waitMs,
    },
  });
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
  const { log } = context;
  const report =
    log === undefined
      ? recordOccurrence
      : (occurrence: DeadlockOccurrence): void => {
          log(`[deadlock-retry] ${sentenceOf(occurrence)}`);
        };
  let attempt = 1;

  for (;;) {
    try {
      return await operation();
    } catch (cause) {
      if (!isDeadlock(cause)) throw cause;

      if (attempt >= policy.maxAttempts) {
        report({ label, attempt, maxAttempts: policy.maxAttempts, waitMs: null });
        throw cause;
      }

      const waitMs = policy.delayMsFor(attempt);
      report({ label, attempt, maxAttempts: policy.maxAttempts, waitMs });
      if (waitMs > 0) await sleep(waitMs);
      attempt += 1;
    }
  }
};
