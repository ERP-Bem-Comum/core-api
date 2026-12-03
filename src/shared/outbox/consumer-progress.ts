/**
 * Progresso registrado em `eventos_processados` para o par (consumidor, evento).
 * `undefined` — no lugar de uma linha — significa que este consumidor nunca tocou este evento.
 */
export type ConsumerProgress = Readonly<{
  consumerId: string;
  eventId: string;
  /** NULL = ainda não concluído por este consumidor. NOT NULL = entregue com sucesso. */
  processedAt: Date | null;
  /** Tentativas DESTE consumidor — nunca o contador global do outbox. */
  attempts: number;
  lastError: string | null;
  /** NOT NULL = este consumidor esgotou `maxAttempts` e desistiu (foi para a DLQ dele). */
  deadLetteredAt: Date | null;
}>;

/**
 * `isPendingForConsumer` — decide se um evento ainda deve ser ENTREGUE a este consumidor.
 *
 * É o predicado do claim: o adapter Drizzle traduz esta regra no `WHERE … NOT EXISTS (…)` e o
 * in-memory a chama diretamente. Uma resposta `true` significa "entregue de novo"; `false`
 * significa "este consumidor já resolveu este evento, de um jeito ou de outro".
 *
 * Os três estados possíveis do progresso:
 *
 *   | progresso                                   | significado                          |
 *   | ------------------------------------------- | ------------------------------------ |
 *   | `undefined`                                 | nunca visto por este consumidor      |
 *   | `processedAt: null`, `deadLetteredAt: null` | tentou e falhou; retry em aberto     |
 *   | `processedAt` preenchido                    | entregue com sucesso                 |
 *   | `deadLetteredAt` preenchido                 | desistiu — já está na DLQ dele       |
 *
 * ⚠️ Um evento na DLQ **continua no outbox**, à disposição dos OUTROS consumidores. Sob fanout,
 * apagar a linha de origem (que é o que `moveToDeadLetter` fazia) rouba o evento de quem ainda
 * não o processou — trocaria uma perda silenciosa por outra. Apagar a origem também quebrava, em
 * silêncio, a garantia do ADR-0022:27-29 — "o outbox RETÉM as entradas após a entrega: o worker
 * faz `markProcessed`…, NÃO deleta" — e com ela a reconstrução prometida em `0022:40`. Esse
 * defeito é anterior ao fanout: valia para um consumidor só.
 *
 * ## Por que dead-letter é TERMINAL aqui
 *
 * Porque é o que o sistema já faz, e a alternativa é pior. Não existe hoje nenhum caminho de
 * volta da DLQ — nenhum job, rota ou script republica de lá; `scripts/financial/diagnostics/
 * projection-health.ts:76,127` apenas conta as linhas. Reentregar um evento dead-lettered o
 * devolveria ao worker a cada poll (100ms no grupo `outbox`), onde ele falharia de novo pelo
 * mesmo motivo que já esgotou `maxAttempts`: um giro infinito sobre um evento venenoso, já que
 * não há backoff. Nenhum ADR decidiu se a DLQ é terminal ou reprocessável — é lacuna, não
 * decisão —, então a escolha vira norma nova e está registrada em ADR próprio.
 *
 * A volta continua possível, e é deliberada: limpar `dead_lettered_at` daquela linha torna o
 * evento elegível outra vez, porque ele nunca saiu do outbox. Recuperação por decisão humana,
 * não por reentrega automática.
 */
export const isPendingForConsumer = (progress: ConsumerProgress | undefined): boolean => {
  if (progress === undefined) return true;
  return progress.processedAt === null && progress.deadLetteredAt === null;
};
