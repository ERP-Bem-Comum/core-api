import { isPendingForConsumer, type ConsumerProgress } from './consumer-progress.ts';

/** Isolamento da transação de claim — **READ COMMITTED**, e não o default do servidor. */
export const CLAIM_ISOLATION = { isolationLevel: 'read committed' } as const;

/** Tentativas a atribuir a um evento reivindicado, a partir do progresso DESTE consumidor. */
export const claimedAttempts = (
  progress: Readonly<Pick<ConsumerProgress, 'attempts'>> | undefined,
): number => progress?.attempts ?? 0;

/** Linhas travadas que o consumidor ainda não concluiu, na mesma ordem e com as tentativas dele. */
export const pendingClaims = <R extends Readonly<{ eventId: string; attempts: number }>>(
  claimed: readonly R[],
  progressByEvent: ReadonlyMap<string, ConsumerProgress>,
): readonly R[] =>
  claimed
    .filter((row) => isPendingForConsumer(progressByEvent.get(row.eventId)))
    .map((row) => ({ ...row, attempts: claimedAttempts(progressByEvent.get(row.eventId)) }));
