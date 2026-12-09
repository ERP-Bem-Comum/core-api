import { type Result, err } from '#src/shared/primitives/result.ts';
import { withNewCorrelation } from '#src/shared/observability/correlation.ts';
import { recordEvent } from '#src/shared/observability/event-log.ts';
import { sleep } from '#src/shared/runtime/sleep.ts';
import { deliveryUnavailable } from './types.ts';
import type { SharedWorkerDeps, WorkerConfig, WorkerStats, OutboxQueryError } from './types.ts';

const scopeOf = (tag: string): string => tag.replace(/[[\]\s]/gu, '');

/** Uma iteração do worker: reivindica um lote (SKIP LOCKED) e entrega cada linha. */
export const runOnce = async <P>(
  deps: SharedWorkerDeps<P>,
  config: WorkerConfig,
): Promise<Result<WorkerStats, OutboxQueryError>> => {
  const scope = scopeOf(deps.tag);

  return deps.outbox.withPendingBatch(
    deps.delivery.consumerId,
    config.batchSize,
    async (rows, ops) => {
      let delivered = 0;
      let failed = 0;
      let dlqMoved = 0;

      for (const row of rows) {
        const mapped = deps.rowToProcessed(row);
        if (!mapped.ok) {
          const dlqResult = await ops.moveToDeadLetter(
            row.eventId,
            deps.clock.now(),
            `mapper-error: ${mapped.error.tag}`,
          );
          if (!dlqResult.ok) {
            recordEvent({
              level: 'error',
              scope,
              event: 'outbox-dead-letter-failed',
              message: 'falha ao mover evento corrompido para a dead letter',
              fields: { eventId: row.eventId, reason: dlqResult.error.tag, stage: 'mapper-error' },
            });
          }
          dlqMoved += 1;
          continue;
        }

        const deliveryResult = await deps.delivery.deliver(mapped.value).catch((cause: unknown) => {
          recordEvent({
            level: 'error',
            scope,
            event: 'outbox-delivery-threw',
            message: 'a entrega lançou exceção',
            fields: { eventId: row.eventId, cause: String(cause) },
          });
          return err(deliveryUnavailable(`deliver-threw: ${String(cause)}`));
        });

        if (deliveryResult.ok) {
          recordEvent({
            level: 'info',
            scope,
            event: 'outbox-delivered',
            message: 'evento entregue',
            fields: { eventId: row.eventId, eventType: row.eventType },
          });
          const markResult = await ops.markProcessed(row.eventId, deps.clock.now());
          if (!markResult.ok) {
            recordEvent({
              level: 'error',
              scope,
              event: 'outbox-mark-processed-failed',
              message: 'falha ao marcar o evento como processado',
              fields: { eventId: row.eventId, reason: markResult.error.tag },
            });
          }
          delivered += 1;
        } else {
          const newAttempt = row.attempts + 1;
          recordEvent({
            level: 'warn',
            scope,
            event: 'outbox-delivery-failed',
            message: 'a entrega do evento falhou',
            fields: {
              eventId: row.eventId,
              reason: deliveryResult.error.tag,
              attempt: newAttempt,
              maxAttempts: config.maxAttempts,
            },
          });
          if (newAttempt >= config.maxAttempts) {
            const dlqResult = await ops.moveToDeadLetter(
              row.eventId,
              deps.clock.now(),
              `delivery-error: ${deliveryResult.error.tag}`,
            );
            if (!dlqResult.ok) {
              recordEvent({
                level: 'error',
                scope,
                event: 'outbox-dead-letter-failed',
                message: 'falha ao mover o evento para a dead letter',
                fields: {
                  eventId: row.eventId,
                  reason: dlqResult.error.tag,
                  stage: 'max-attempts',
                },
              });
            }
            dlqMoved += 1;
          } else {
            const failResult = await ops.markFailed(row.eventId, {
              now: deps.clock.now(),
              errorTag: deliveryResult.error.tag,
              attempt: newAttempt,
            });
            if (!failResult.ok) {
              recordEvent({
                level: 'error',
                scope,
                event: 'outbox-mark-failed-failed',
                message: 'falha ao registrar a tentativa de entrega que falhou',
                fields: { eventId: row.eventId, reason: failResult.error.tag },
              });
            }
            failed += 1;
          }
        }
      }

      return { iterations: 1, delivered, failed, movedToDeadLetter: dlqMoved };
    },
  );
};

/** runLoop — chama `runOnce` até `abortSignal.aborted`. */
export const runLoop = async <P>(
  deps: SharedWorkerDeps<P>,
  config: WorkerConfig,
): Promise<WorkerStats> => {
  let totals: WorkerStats = { iterations: 0, delivered: 0, failed: 0, movedToDeadLetter: 0 };

  while (deps.abortSignal?.aborted !== true) {
    const round = await withNewCorrelation(async () => {
      const r = await runOnce(deps, config);
      if (!r.ok) {
        recordEvent({
          level: 'error',
          scope: scopeOf(deps.tag),
          event: 'outbox-run-failed',
          message: 'a iteração do worker falhou',
          fields: { reason: r.error.tag },
        });
      }
      return r;
    });

    if (!round.ok) {
      await sleep(config.pollIntervalMs, deps.abortSignal);
      continue;
    }

    totals = {
      iterations: totals.iterations + round.value.iterations,
      delivered: totals.delivered + round.value.delivered,
      failed: totals.failed + round.value.failed,
      movedToDeadLetter: totals.movedToDeadLetter + round.value.movedToDeadLetter,
    };

    const wasIdle =
      round.value.delivered === 0 &&
      round.value.failed === 0 &&
      round.value.movedToDeadLetter === 0;
    const sleepMs = wasIdle ? (config.idleSleepMs ?? config.pollIntervalMs) : config.pollIntervalMs;

    await sleep(sleepMs, deps.abortSignal);
  }

  return totals;
};
