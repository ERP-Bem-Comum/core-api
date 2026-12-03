import { type Result, ok, isErr } from '#src/shared/primitives/result.ts';
import type { OutboxQueryError } from '#src/shared/outbox/types.ts';
import type { Clock } from '#src/shared/ports/clock.ts';

export type OutboxSweepPort = Readonly<{
  /**
   * Marca `processed_at = now` nas linhas em que **todos** os `consumerIds` já concluíram ou
   * desistiram, limitado a `limit` linhas. Devolve quantas marcou.
   *
   * O adapter MUST resolver os candidatos por JOIN, nunca por subquery correlacionada: medido,
   * um `UPDATE` correlacionado sobre 50k travou 117.571 linhas por 17 minutos.
   */
  markFullyResolved: (
    input: Readonly<{ consumerIds: readonly string[]; now: Date; limit: number }>,
  ) => Promise<Result<number, OutboxQueryError>>;
}>;

export type OutboxSweepDeps = Readonly<{
  sweeper: OutboxSweepPort;
  clock: Clock;
}>;

export type OutboxSweepConfig = Readonly<{
  /**
   * Linhas por lote. **Pequeno de propósito:** o lote é o número de registros travados de uma vez.
   * Medido — 500 → 253ms travando 500; 5.000 → 341ms travando 5.000. O ganho de throughput não
   * compensa travar dez vezes mais, e lote grande ainda suja o buffer pool o bastante para
   * distorcer a latência das consultas seguintes.
   */
  batchSize: number;
  /** Teto de lotes por execução — impede o job one-shot de rodar indefinidamente. */
  maxBatches: number;
}>;

export type OutboxSweepResult = Readonly<{
  /** Linhas marcadas nesta execução. */
  marked: number;
  /** Lotes efetivamente executados. */
  batches: number;
  /** `true` se parou por atingir `maxBatches` — ou seja, ainda havia trabalho. */
  reachedLimit: boolean;
}>;

/**
 * Roda o sweep em lotes até esgotar o trabalho ou atingir `maxBatches`.
 *
 * Para no primeiro lote que marca zero: sob a semântica do port, zero significa "não há mais
 * linha totalmente resolvida", e não "tente de novo". Diferente do claim do worker, aqui não há
 * `SKIP LOCKED` — nenhum outro processo está disputando estas linhas com o sweeper.
 */
export const runOutboxSweep = async (
  deps: OutboxSweepDeps,
  config: OutboxSweepConfig,
  consumerIds: readonly string[],
): Promise<Result<OutboxSweepResult, OutboxQueryError>> => {
  if (consumerIds.length === 0) {
    return ok({ marked: 0, batches: 0, reachedLimit: false });
  }

  let marked = 0;
  let batches = 0;

  while (batches < config.maxBatches) {
    const batch = await deps.sweeper.markFullyResolved({
      consumerIds,
      now: deps.clock.now(),
      limit: config.batchSize,
    });
    if (isErr(batch)) return batch;

    batches += 1;
    marked += batch.value;
    if (batch.value === 0) {
      return ok({ marked, batches, reachedLimit: false });
    }
  }

  return ok({ marked, batches, reachedLimit: true });
};
