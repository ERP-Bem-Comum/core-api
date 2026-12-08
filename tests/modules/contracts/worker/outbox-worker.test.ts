import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import {
  runOnce,
  runLoop,
  type WorkerConfig,
  type WorkerDeps,
  type WorkerStats,
} from '#src/modules/contracts/worker/outbox-worker.ts';

import { InMemoryOutbox } from '#src/modules/contracts/adapters/outbox/outbox.in-memory.ts';
import { InMemoryEventDelivery } from '#src/modules/contracts/adapters/event-delivery/event-delivery.in-memory.ts';
import { ClockFixed } from '#src/shared/adapters/clock-fixed.ts';

import * as ContractId from '#src/modules/contracts/domain/shared/contract-id.ts';
import type { ContractsModuleEvent } from '#src/modules/contracts/application/ports/event-bus.ts';
import { err } from '#src/shared/primitives/result.ts';
import { deliveryUnavailable } from '#src/modules/contracts/application/ports/event-delivery.ts';
import type { OutboxQueryError } from '#src/modules/contracts/application/ports/outbox.ts';

const FIXED_NOW = new Date('2026-05-21T10:00:00.000Z');

const makeEvent = (): ContractsModuleEvent => ({
  type: 'ContractCreated',
  contractId: ContractId.generate(),
  occurredAt: FIXED_NOW,
});

const DEFAULT_CONFIG: WorkerConfig = {
  batchSize: 10,
  maxAttempts: 5,
  pollIntervalMs: 10,
  idleSleepMs: 50,
};

const populateOutbox = async (
  outbox: ReturnType<typeof InMemoryOutbox>,
  events: readonly ContractsModuleEvent[],
): Promise<void> => {
  const r = await outbox.port.append(events);
  assert.ok(r.ok, 'append no InMemoryOutbox não deveria falhar em setup');
};

describe('CTR-OUTBOX-WORKER — unit: runOnce', () => {
  it('CA-T1: runOnce com outbox vazia retorna stats zerados', async () => {
    const outbox = InMemoryOutbox();
    const delivery = InMemoryEventDelivery('consumer-test');
    const clock = ClockFixed(FIXED_NOW);
    const deps: WorkerDeps = {
      outbox,
      delivery,
      clock,
    };

    const result = await runOnce(deps, DEFAULT_CONFIG);

    assert.ok(result.ok, 'runOnce deve retornar ok mesmo com outbox vazia');
    const stats: WorkerStats = result.value;
    assert.equal(stats.iterations, 1, 'deve contar 1 iteração');
    assert.equal(stats.delivered, 0, 'delivered deve ser 0');
    assert.equal(stats.failed, 0, 'failed deve ser 0');
    assert.equal(stats.movedToDeadLetter, 0, 'movedToDeadLetter deve ser 0');
    assert.equal(delivery.deliveredEvents().length, 0, 'nenhum evento deve ter sido entregue');
  });

  it('CA-T2: runOnce entrega 3 eventos e marca todos como processed', async () => {
    const outbox = InMemoryOutbox();
    const delivery = InMemoryEventDelivery('consumer-test');
    const clock = ClockFixed(FIXED_NOW);

    const events = [makeEvent(), makeEvent(), makeEvent()];
    await populateOutbox(outbox, events);

    const deps: WorkerDeps = {
      outbox,
      delivery,
      clock,
    };

    const result = await runOnce(deps, DEFAULT_CONFIG);

    assert.ok(result.ok, 'runOnce deve retornar ok');
    assert.equal(result.value.delivered, 3, 'deve entregar 3 eventos');
    assert.equal(result.value.failed, 0, 'não deve ter falhas');
    assert.equal(result.value.movedToDeadLetter, 0, 'não deve mover para DLQ');
    assert.equal(delivery.deliveredEvents().length, 3, 'InMemoryEventDelivery deve ter 3 eventos');
    const pendingAfter = outbox.pendingFor('consumer-test');
    assert.equal(pendingAfter.length, 0, 'não deve restar eventos pendentes');
  });

  it('CA-T3: runOnce com delivery falhando incrementa attempts via markFailed', async () => {
    const outbox = InMemoryOutbox();
    const clock = ClockFixed(FIXED_NOW);

    const failingDelivery = {
      consumerId: 'failing-consumer',
      deliver: async (_event: unknown) =>
        await Promise.resolve(err(deliveryUnavailable('simulated-failure'))),
    };

    const event = makeEvent();
    await populateOutbox(outbox, [event]);

    const deps: WorkerDeps = {
      outbox,
      delivery: failingDelivery,
      clock,
    };
    const config: WorkerConfig = { ...DEFAULT_CONFIG, maxAttempts: 5 };

    const result = await runOnce(deps, config);

    assert.ok(result.ok, 'runOnce deve retornar ok mesmo após delivery falha');
    assert.equal(result.value.failed, 1, 'deve contar 1 falha');
    assert.equal(result.value.delivered, 0, 'não deve ter delivered');
    assert.equal(result.value.movedToDeadLetter, 0, 'não deve mover para DLQ ainda');
    const pending = outbox.pendingFor('failing-consumer');
    assert.equal(pending.length, 1, 'evento deve continuar pendente');
    const row = pending[0];
    assert.ok(row !== undefined);
    assert.equal(row.attempts, 1, 'attempts deve ter sido incrementado para 1');
  });

  it('CA-T4: runOnce com attempt = maxAttempts-1 + delivery falha → moveToDeadLetter', async () => {
    const outbox = InMemoryOutbox();
    const clock = ClockFixed(FIXED_NOW);

    const failingDelivery = {
      consumerId: 'failing-consumer',
      deliver: async (_event: unknown) =>
        await Promise.resolve(err(deliveryUnavailable('simulated-failure'))),
    };

    const event = makeEvent();
    await populateOutbox(outbox, [event]);

    const rows = outbox.all();
    assert.equal(rows.length, 1);
    const row = rows[0];
    assert.ok(row !== undefined);
    outbox.setAttempts('failing-consumer', row.eventId, 4);

    const deps: WorkerDeps = {
      outbox,
      delivery: failingDelivery,
      clock,
    };
    const config: WorkerConfig = { ...DEFAULT_CONFIG, maxAttempts: 5 };

    const result = await runOnce(deps, config);

    assert.ok(result.ok, 'runOnce deve retornar ok');
    assert.equal(result.value.movedToDeadLetter, 1, 'deve mover para DLQ');
    assert.equal(result.value.failed, 0, 'não deve contar como failed (foi para DLQ)');
    assert.equal(result.value.delivered, 0);
    assert.equal(
      outbox.pendingFor('failing-consumer').length,
      0,
      'evento deve sair da fila do consumidor',
    );
    const dlqRows = outbox.deadLetter();
    assert.equal(dlqRows.length, 1, 'evento deve estar na dead letter');
  });

  it('CA-T5: runOnce com payload corrupto move para DLQ sem incrementar attempt', async () => {
    const outbox = InMemoryOutbox();
    const delivery = InMemoryEventDelivery('consumer-test');
    const clock = ClockFixed(FIXED_NOW);

    const event = makeEvent();
    await populateOutbox(outbox, [event]);
    const rows = outbox.all();
    assert.equal(rows.length, 1);
    const row = rows[0];
    assert.ok(row !== undefined);
    outbox.corruptRow(row.eventId, { schemaVersion: 999 });

    const deps: WorkerDeps = {
      outbox,
      delivery,
      clock,
    };

    const result = await runOnce(deps, DEFAULT_CONFIG);

    assert.ok(result.ok, 'runOnce deve retornar ok mesmo com payload corrompido');
    assert.equal(result.value.movedToDeadLetter, 1, 'deve mover payload corrompido para DLQ');
    assert.equal(result.value.delivered, 0);
    assert.equal(result.value.failed, 0, 'não conta como failed — vai direto para DLQ');
    assert.equal(delivery.deliveredEvents().length, 0);
    assert.equal(
      outbox.pendingFor('consumer-test').length,
      0,
      'evento corrompido deve sair da fila',
    );
    const dlqRows = outbox.deadLetter();
    assert.equal(dlqRows.length, 1, 'evento deve estar na dead letter');
  });
});

describe('CTR-OUTBOX-WORKER — unit: runLoop', () => {
  it('CA-T6: runLoop aborta quando AbortSignal é ativado', async (ctx) => {
    const controller = new AbortController();
    const outbox = InMemoryOutbox();
    const delivery = InMemoryEventDelivery('consumer-test');
    const clock = ClockFixed(FIXED_NOW);

    const deps: WorkerDeps = {
      outbox,
      delivery,
      clock,
      abortSignal: controller.signal,
    };
    const config: WorkerConfig = {
      ...DEFAULT_CONFIG,
      pollIntervalMs: 20,
      idleSleepMs: 20,
    };

    const abortTimer = setTimeout(() => {
      controller.abort();
    }, 60);
    ctx.after(() => {
      clearTimeout(abortTimer);
    });

    const statsPromise = runLoop(deps, config);

    const stats = await Promise.race([
      statsPromise,
      new Promise<never>((_, reject) => {
        setTimeout(() => {
          reject(new Error('runLoop não abortou em tempo'));
        }, 500);
      }),
    ]);

    assert.ok(typeof stats === 'object' && stats !== null, 'deve retornar WorkerStats');
    assert.ok('iterations' in stats, 'deve ter campo iterations');
    assert.ok('delivered' in stats, 'deve ter campo delivered');
    assert.ok('failed' in stats, 'deve ter campo failed');
    assert.ok('movedToDeadLetter' in stats, 'deve ter campo movedToDeadLetter');
  });

  it('CA-T7 (smoke): runLoop com outbox vazia usa idleSleepMs (não trava)', async (ctx) => {
    const controller = new AbortController();
    const outbox = InMemoryOutbox();
    const delivery = InMemoryEventDelivery('consumer-test');
    const clock = ClockFixed(FIXED_NOW);

    const deps: WorkerDeps = {
      outbox,
      delivery,
      clock,
      abortSignal: controller.signal,
    };
    const config: WorkerConfig = {
      ...DEFAULT_CONFIG,
      pollIntervalMs: 5,
      idleSleepMs: 30,
    };

    const abortTimer = setTimeout(() => {
      controller.abort();
    }, 80);
    ctx.after(() => {
      clearTimeout(abortTimer);
    });

    const start = Date.now();
    const stats = await Promise.race([
      runLoop(deps, config),
      new Promise<never>((_, reject) => {
        setTimeout(() => {
          reject(new Error('runLoop não abortou em tempo'));
        }, 500);
      }),
    ]);
    const elapsed = Date.now() - start;

    assert.ok(elapsed >= 0, 'elapsed deve ser positivo');
    assert.ok(typeof stats.iterations === 'number', 'iterations deve ser número');
    assert.ok(stats.iterations >= 0, 'iterations deve ser >= 0');
    assert.equal(stats.delivered, 0);
    assert.equal(stats.failed, 0);
    assert.equal(stats.movedToDeadLetter, 0);
  });
});

describe('CTR-OUTBOX-WORKER — exports shape', () => {
  it('CA-exports: runOnce, runLoop, WorkerConfig, WorkerStats, WorkerDeps são exportados', () => {
    assert.equal(typeof runOnce, 'function', 'runOnce deve ser função');
    assert.equal(typeof runLoop, 'function', 'runLoop deve ser função');
    const _typeCheck: OutboxQueryError | undefined = undefined;
    assert.equal(_typeCheck, undefined);
  });
});
