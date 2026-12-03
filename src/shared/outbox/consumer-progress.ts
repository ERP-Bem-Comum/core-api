/** Progresso registrado em `eventos_processados` para o par (consumidor, evento). */
export type ConsumerProgress = Readonly<{
  consumerId: string;
  eventId: string;
  /** NULL = ainda não concluído por este consumidor. */
  processedAt: Date | null;
  /** Tentativas DESTE consumidor — nunca o contador global do outbox. */
  attempts: number;
  lastError: string | null;
  /** NOT NULL = este consumidor esgotou `maxAttempts` e desistiu (foi para a DLQ dele). */
  deadLetteredAt: Date | null;
}>;

/** `isPendingForConsumer` — decide se um evento ainda deve ser ENTREGUE a este consumidor. */
export const isPendingForConsumer = (progress: ConsumerProgress | undefined): boolean => {
  if (progress === undefined) return true;
  return progress.processedAt === null && progress.deadLetteredAt === null;
};
