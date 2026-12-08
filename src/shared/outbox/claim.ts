import type { ConsumerProgress } from './consumer-progress.ts';

/** Isolamento da transação de claim — **READ COMMITTED**, e não o default do servidor. */
export const CLAIM_ISOLATION = { isolationLevel: 'read committed' } as const;

/** Tentativas a atribuir a um evento reivindicado, a partir do progresso DESTE consumidor. */
export const claimedAttempts = (
  progress: Readonly<Pick<ConsumerProgress, 'attempts'>> | undefined,
): number => progress?.attempts ?? 0;
