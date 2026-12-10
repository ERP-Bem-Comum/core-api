import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { ok, err } from '#src/shared/primitives/result.ts';
import { outboxQueryUnavailable } from '#src/shared/outbox/types.ts';
import { runOutboxSweep, type OutboxSweepPort } from '#src/jobs/shared/outbox-sweeper/sweep.ts';

const clock = { now: () => new Date('2026-08-23T09:00:00.000Z'), today: () => 'unused' as never };
const CONFIG = { batchSize: 500, maxBatches: 20 };
const CONSUMERS = ['worker-outbox', 'financial-supplier-view'];

/** Port que devolve uma sequência pré-definida de contagens, registrando como foi chamado. */
const portReturning = (
  counts: readonly number[],
): OutboxSweepPort & { calls: { consumerIds: readonly string[]; limit: number }[] } => {
  const calls: { consumerIds: readonly string[]; limit: number }[] = [];
  let i = 0;
  return {
    calls,
    markFullyResolved: ({ consumerIds, limit }) => {
      calls.push({ consumerIds, limit });
      const next = counts[i] ?? 0;
      i += 1;
      return Promise.resolve(ok(next));
    },
  };
};

describe('OUTBOX-SWEEP — marca só o que todos resolveram', () => {
  it('sem consumidor registrado, NÃO marca nada e nem chama o port', async () => {
    const port = portReturning([500]);
    const result = await runOutboxSweep({ sweeper: port, clock }, CONFIG, []);

    assert.equal(result.ok, true);
    assert.deepEqual(result.ok && result.value, { marked: 0, batches: 0, reachedLimit: false });
    assert.equal(port.calls.length, 0, 'não deve nem consultar o banco');
  });

  it('varre em lotes até o primeiro lote vazio', async () => {
    const port = portReturning([500, 500, 137, 0]);
    const result = await runOutboxSweep({ sweeper: port, clock }, CONFIG, CONSUMERS);

    assert.equal(result.ok, true);
    assert.deepEqual(result.ok && result.value, {
      marked: 1137,
      batches: 4,
      reachedLimit: false,
    });
  });

  it('para no teto de lotes e sinaliza que sobrou trabalho', async () => {
    const port = portReturning(Array.from({ length: 30 }, () => 500));
    const result = await runOutboxSweep(
      { sweeper: port, clock },
      { ...CONFIG, maxBatches: 3 },
      CONSUMERS,
    );

    assert.equal(result.ok, true);
    assert.deepEqual(result.ok && result.value, { marked: 1500, batches: 3, reachedLimit: true });
  });

  it('propaga erro do port sem marcar nada além do que já marcou', async () => {
    const failing: OutboxSweepPort = {
      markFullyResolved: () => Promise.resolve(err(outboxQueryUnavailable('conexão caiu'))),
    };
    const result = await runOutboxSweep({ sweeper: failing, clock }, CONFIG, CONSUMERS);

    assert.equal(result.ok, false);
    assert.equal(!result.ok && result.error.tag, 'OutboxQueryUnavailable');
  });

  it('repassa a lista de consumidores e o tamanho de lote ao port', async () => {
    const port = portReturning([0]);
    await runOutboxSweep({ sweeper: port, clock }, CONFIG, CONSUMERS);

    assert.deepEqual(port.calls[0]?.consumerIds, CONSUMERS);
    assert.equal(port.calls[0]?.limit, 500);
  });
});
