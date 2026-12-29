import type { DatabaseError } from './database-error.ts';

/** Quando refazer a transação inteira. */
export type RetryPolicy = Readonly<{
  /** Total de execuções, incluindo a primeira. */
  maxAttempts: number;
  /** Espera depois da execução de número `attempt`. */
  delayMsFor: (attempt: number) => number;
  retries: (error: DatabaseError) => boolean;
}>;

export const never: RetryPolicy = { maxAttempts: 1, delayMsFor: () => 0, retries: () => false };

/** Refaz só em deadlock, em que o banco já desfez tudo. */
export const onDeadlock = (
  options: Partial<Pick<RetryPolicy, 'maxAttempts' | 'delayMsFor'>> = {},
): RetryPolicy => ({
  maxAttempts: options.maxAttempts ?? 3,
  delayMsFor: options.delayMsFor ?? ((attempt) => 25 * attempt),
  retries: (error) => error.tag === 'deadlock',
});
