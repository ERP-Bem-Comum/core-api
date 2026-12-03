import { setTimeout as sleep } from 'node:timers/promises';

import { isDeadlock } from './driver-error.ts';

export type DeadlockRetryPolicy = Readonly<{
  /** Total de execuções, incluindo a primeira. `1` desliga a repetição. */
  maxAttempts: number;
  /** Espera antes da repetição de número `attempt` (1 = antes da 2ª execução). */
  delayMsFor: (attempt: number) => number;
}>;

export const DEFAULT_DEADLOCK_RETRY: DeadlockRetryPolicy = {
  maxAttempts: 3,
  delayMsFor: (attempt) => 25 * attempt,
};

/**
 * Executa `operation`, repetindo-a enquanto ela falhar por deadlock (errno 1213).
 *
 * Só o deadlock é repetido. Lock-wait timeout (1205) NÃO é: ali nenhuma vítima foi eleita e
 * o lock segue com outra transação, então repetir apenas gasta outro `innodb_lock_wait_timeout`
 * antes da mesma falha. Qualquer outro erro sobe na primeira ocorrência, intacto — inclusive
 * violação de constraint, que é defeito de dado e não corrida.
 */
export const withDeadlockRetry = async <T>(
  operation: () => Promise<T>,
  policy: DeadlockRetryPolicy = DEFAULT_DEADLOCK_RETRY,
): Promise<T> => {
  let attempt = 1;

  for (;;) {
    try {
      return await operation();
    } catch (cause) {
      if (!isDeadlock(cause) || attempt >= policy.maxAttempts) throw cause;

      const waitMs = policy.delayMsFor(attempt);
      if (waitMs > 0) await sleep(waitMs);
      attempt += 1;
    }
  }
};
