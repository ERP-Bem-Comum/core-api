import { describe, it, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';

import { ok, err } from '#src/shared/primitives/result.ts';
import type { Result } from '#src/shared/primitives/result.ts';
import { runOnce } from '#src/shared/outbox/outbox-worker.ts';
import { deliveryUnavailable } from '#src/shared/outbox/types.ts';
import type { EventDelivery, OutboxRow, DeliveryError } from '#src/shared/outbox/types.ts';
import { InMemoryOutbox } from '#src/modules/partners/adapters/outbox/outbox.in-memory.ts';
import { ClockReal } from '#src/shared/adapters/clock-real.ts';

/** Os dois consumidores reais do `par_outbox` em produção — o que só loga e a projeção. */
const LOGGER = 'partners-outbox-logger';
const PROJECTION = 'financial-supplier-view';

const LOOP = { batchSize: 10, maxAttempts: 3, pollIntervalMs: 1, idleSleepMs: 1 };
const clock = ClockReal();

const message = (n: number) => ({
  eventId: `0000000${n}-0000-4000-8000-000000000000`,
  aggregateId: 'aaaaaaaa-0000-4000-8000-000000000000',
  aggregateType: 'Supplier',
  eventType: 'SupplierRegistered',
  occurredAt: new Date(`2026-08-21T10:0${n}:00.000Z`),
  payload: `{"n":${n}}`,
});

/** Delivery que registra o que recebeu. `failing` faz toda entrega falhar. */
const recorder = (
  consumerId: string,
  failing = false,
): EventDelivery<OutboxRow> & { received: string[] } => {
  const received: string[] = [];
  return {
    consumerId,
    received,
    deliver: (event: OutboxRow): Promise<Result<void, DeliveryError>> => {
      received.push(event.eventId);
      return Promise.resolve(failing ? err(deliveryUnavailable('teste')) : ok(undefined));
    },
  };
};

const deps = (outbox: ReturnType<typeof InMemoryOutbox>, delivery: EventDelivery<OutboxRow>) => ({
  outbox,
  delivery,
  rowToProcessed: (row: OutboxRow) => ok(row),
  clock,
  tag: '[fanout-test] ',
});

describe('FANOUT — dois consumidores sobre o mesmo outbox (#800, #824)', () => {
  let outbox: ReturnType<typeof InMemoryOutbox>;

  beforeEach(async () => {
    outbox = InMemoryOutbox();
    await outbox.port.append([message(1), message(2), message(3)]);
  });

  it('CA1 — cada consumidor recebe TODOS os eventos, não uma fatia', async () => {
    const logger = recorder(LOGGER);
    const projection = recorder(PROJECTION);

    await runOnce(deps(outbox, logger), LOOP);
    await runOnce(deps(outbox, projection), LOOP);

    assert.deepEqual(logger.received.length, 3, 'o logger deveria receber os 3 eventos');
    assert.deepEqual(projection.received.length, 3, 'a projeção deveria receber os MESMOS 3');
    assert.deepEqual(logger.received, projection.received, 'os dois veem o mesmo conjunto');
  });

  it('CA1b — a ordem de execução não altera o resultado', async () => {
    const projection = recorder(PROJECTION);
    const logger = recorder(LOGGER);

    await runOnce(deps(outbox, projection), LOOP);
    await runOnce(deps(outbox, logger), LOOP);

    assert.equal(projection.received.length, 3);
    assert.equal(logger.received.length, 3);
  });

  it('CA3 — reprocessar não reentrega ao consumidor que já concluiu', async () => {
    const projection = recorder(PROJECTION);

    await runOnce(deps(outbox, projection), LOOP);
    assert.equal(projection.received.length, 3);

    await runOnce(deps(outbox, projection), LOOP);
    assert.equal(projection.received.length, 3, 'nada foi reentregue na 2ª rodada');
  });

  it('CA2 — o evento pendente segue pendente para quem ainda não o processou', async () => {
    const logger = recorder(LOGGER);
    await runOnce(deps(outbox, logger), LOOP);

    assert.equal(outbox.pendingFor(LOGGER).length, 0, 'nada pendente para quem já processou');
    assert.equal(outbox.pendingFor(PROJECTION).length, 3, 'tudo pendente para quem não rodou');
  });

  it('a desistência de um consumidor não rouba o evento do outro', async () => {
    const failing = recorder(LOGGER, true);

    await runOnce(deps(outbox, failing), LOOP);
    await runOnce(deps(outbox, failing), LOOP);
    await runOnce(deps(outbox, failing), LOOP);

    assert.equal(outbox.deadLetter().length, 3, 'os 3 eventos foram à DLQ do consumidor que falha');
    assert.equal(outbox.all().length, 3, 'e PERMANECEM no outbox — a origem não é apagada');
    assert.equal(outbox.pendingFor(LOGGER).length, 0, 'ele desistiu: não tenta mais');

    const healthy = recorder(PROJECTION);
    await runOnce(deps(outbox, healthy), LOOP);
    assert.equal(healthy.received.length, 3, 'a projeção recebe os 3 mesmo assim');
  });

  it('o orçamento de retry é por consumidor — a falha de um não gasta o do outro', async () => {
    const failing = recorder(LOGGER, true);
    await runOnce(deps(outbox, failing), LOOP);
    await runOnce(deps(outbox, failing), LOOP);

    const healthy = recorder(PROJECTION);
    const [row] = outbox.pendingFor(PROJECTION);
    assert.equal(row?.attempts, 0, 'a projeção começa com zero tentativas, não com as alheias');

    await runOnce(deps(outbox, healthy), LOOP);
    assert.equal(healthy.received.length, 3);
    assert.equal(outbox.deadLetter().length, 0, 'ninguém foi à DLQ por falha de terceiro');
  });
});
