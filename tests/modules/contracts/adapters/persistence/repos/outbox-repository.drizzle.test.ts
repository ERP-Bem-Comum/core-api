import { describe, it, before, after, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';

import { openMysql } from '#src/modules/contracts/adapters/persistence/drivers/mysql-driver.ts';
import type { MysqlHandle } from '#src/modules/contracts/adapters/persistence/drivers/mysql-driver.ts';

import { createDrizzleOutboxRepository } from '#src/modules/contracts/adapters/persistence/repos/outbox-repository.drizzle.ts';

import { runOutboxContract } from '../../../application/ports/outbox.contract.ts';

import * as ContractId from '#src/modules/contracts/domain/shared/contract-id.ts';
import type { ContractsModuleEvent } from '#src/modules/contracts/application/ports/event-bus.ts';
import { isOk } from '#src/shared/index.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';

const VALID_CONN = mysqlTestConnectionString();

const integrationEnabled = (): boolean => process.env.MYSQL_INTEGRATION === '1';

const makeContractCreatedEvent = (at?: Date): ContractsModuleEvent => ({
  type: 'ContractCreated',
  contractId: ContractId.generate(),
  occurredAt: at ?? new Date(),
});

const truncateOutbox = async (handle: MysqlHandle): Promise<void> => {
  const { db, schema } = handle;
  await db.delete(schema.ctrOutboxDeadLetter);
  await db.delete(schema.ctrOutbox);
};

describe('CTR-OUTBOX-ADAPTER-DRIZZLE — CA-1: shape do adapter', () => {
  it('CA-1: createDrizzleOutboxRepository é uma função', () => {
    assert.equal(typeof createDrizzleOutboxRepository, 'function');
  });
});

if (integrationEnabled()) {
  let handle: MysqlHandle | null = null;

  before(async () => {
    const r = await openMysql({ connectionString: VALID_CONN, applyMigrations: true });
    if (!r.ok) {
      throw new Error(`fixture: openMysql falhou — ${r.error}`);
    }
    handle = r.value;
  });

  after(async () => {
    if (handle !== null) {
      await handle.close();
      handle = null;
    }
  });

  beforeEach(async () => {
    if (handle === null) throw new Error('fixture: handle MySQL não inicializado');
    await truncateOutbox(handle);
  });

  runOutboxContract('Drizzle/MySQL', {
    make: async () => {
      if (handle === null) throw new Error('fixture: handle MySQL não inicializado');
      await truncateOutbox(handle);
      const repo = createDrizzleOutboxRepository(handle);
      return {
        port: repo,
        helpers: repo.testHelpers,
      };
    },
  });

  describe('CTR-OUTBOX-ADAPTER-DRIZZLE — CA-2: append batch + ER_DUP_ENTRY', () => {
    it('CA-2a: append([e1, e2]) insere 2 rows em 1 round-trip', async () => {
      if (handle === null) throw new Error('fixture: handle não inicializado');
      const repo = createDrizzleOutboxRepository(handle);

      const e1 = makeContractCreatedEvent(new Date('2026-01-15T10:00:00.000Z'));
      const e2 = makeContractCreatedEvent(new Date('2026-01-15T10:01:00.000Z'));

      const result = await repo.append([e1, e2]);
      assert.equal(
        isOk(result),
        true,
        `append falhou: ${JSON.stringify(!result.ok ? result.error : '')}`,
      );

      const rows = await handle.db.select().from(handle.schema.ctrOutbox);
      assert.equal(rows.length, 2, 'deve existir 2 rows na ctr_outbox após append de 2 eventos');
    });

    it('CA-2b: append com eventId duplicado retorna err OutboxAppendDuplicateEventId', async () => {
      if (handle === null) throw new Error('fixture: handle não inicializado');
      const repo = createDrizzleOutboxRepository(handle);

      const event = makeContractCreatedEvent();

      const first = await repo.append([event]);
      assert.equal(
        isOk(first),
        true,
        `1º append falhou: ${JSON.stringify(!first.ok ? first.error : '')}`,
      );

      const rowsBefore = await handle.db.select().from(handle.schema.ctrOutbox);
      assert.ok(rowsBefore.length >= 1, 'deve existir ao menos 1 row após 1º append');
      const firstRow = rowsBefore[0];
      assert.ok(firstRow !== undefined);

      const { sql: drizzleSql } = await import('drizzle-orm');
      const existingEventId = firstRow.eventId;

      await assert.rejects(
        async () => {
          if (handle === null) throw new Error('fixture: handle não inicializado');
          await handle.db.execute(drizzleSql`
            INSERT INTO ctr_outbox
              (event_id, aggregate_id, aggregate_type, event_type, schema_version,
               occurred_at, enqueued_at, processed_at, attempts, payload)
            SELECT
              ${existingEventId}, aggregate_id, aggregate_type, event_type, schema_version,
              occurred_at, enqueued_at, processed_at, attempts, payload
            FROM ctr_outbox
            WHERE event_id = ${existingEventId}
          `);
        },
        (err: unknown) => {
          const candidates: unknown[] = [err];
          if (err instanceof Error && err.cause !== undefined) candidates.push(err.cause);
          const isDup = candidates.some((e) => {
            if (typeof e === 'object' && e !== null) {
              const obj = e as Record<string, unknown>;
              if (obj['errno'] === 1062) return true;
              const code = typeof obj['code'] === 'string' ? obj['code'] : '';
              if (code === 'ER_DUP_ENTRY') return true;
            }
            return String(e).includes('Duplicate entry') || String(e).includes('ER_DUP_ENTRY');
          });
          assert.ok(isDup, `erro esperado ER_DUP_ENTRY (errno 1062); recebido: ${String(err)}`);
          return true;
        },
        'INSERT com event_id duplicado deve lançar ER_DUP_ENTRY no MySQL',
      );

      const repoWithFixedId = createDrizzleOutboxRepository(handle, {
        idGenerator: () => existingEventId,
      });
      const dupResult = await repoWithFixedId.append([makeContractCreatedEvent()]);
      assert.equal(dupResult.ok, false, 'append com eventId duplicado deve retornar err');
      if (!dupResult.ok) {
        assert.equal(
          dupResult.error.tag,
          'OutboxAppendDuplicateEventId',
          `tag esperada OutboxAppendDuplicateEventId; recebida: ${dupResult.error.tag}`,
        );
        const e = dupResult.error as { tag: string; eventId: string };
        assert.equal(e.eventId, existingEventId, 'eventId no error deve bater com o conflito');
      }
    });

    it('CA-2c: append([]) é no-op — retorna ok e não insere rows', async () => {
      if (handle === null) throw new Error('fixture: handle não inicializado');
      const repo = createDrizzleOutboxRepository(handle);

      const result = await repo.append([]);
      assert.equal(
        isOk(result),
        true,
        `append([]) falhou: ${JSON.stringify(!result.ok ? result.error : '')}`,
      );

      const rows = await handle.db.select().from(handle.schema.ctrOutbox);
      assert.equal(rows.length, 0, 'ctr_outbox deve estar vazia após append([])');
    });
  });

  describe('CTR-OUTBOX-ADAPTER-DRIZZLE — CA-3: findPendingForUpdate', () => {
    it('CA-3a: retorna apenas rows com processed_at IS NULL, ordenadas por occurred_at', async () => {
      if (handle === null) throw new Error('fixture: handle não inicializado');
      const repo = createDrizzleOutboxRepository(handle);

      const t1 = new Date('2026-01-15T10:00:00.000Z');
      const t2 = new Date('2026-01-15T10:01:00.000Z');
      const t3 = new Date('2026-01-15T10:02:00.000Z');
      await repo.append([
        makeContractCreatedEvent(t2),
        makeContractCreatedEvent(t1),
        makeContractCreatedEvent(t3),
      ]);

      const CONSUMER_ID = 'ctr-outbox-drizzle-test-3a';
      const allRows = await handle.db
        .select({ eventId: handle.schema.ctrOutbox.eventId })
        .from(handle.schema.ctrOutbox);
      assert.equal(allRows.length, 3, 'deve haver 3 rows na ctr_outbox');

      const { eq } = await import('drizzle-orm');
      const t2Rows = await handle.db
        .select({ eventId: handle.schema.ctrOutbox.eventId })
        .from(handle.schema.ctrOutbox)
        .where(eq(handle.schema.ctrOutbox.occurredAt, t2));
      const t2Row = t2Rows[0];
      assert.ok(t2Row !== undefined, 'row com occurred_at = t2 deve existir');
      const markResult = await repo.markProcessed(CONSUMER_ID, t2Row.eventId, new Date());
      assert.ok(markResult.ok, 'markProcessed deve ter sucesso');

      const pending = await repo.findPendingForUpdate(CONSUMER_ID, 10);
      assert.equal(
        isOk(pending),
        true,
        `findPendingForUpdate falhou: ${JSON.stringify(!pending.ok ? pending.error : '')}`,
      );
      if (!pending.ok) return;

      const rows = pending.value;
      assert.equal(rows.length, 2, 'deve retornar 2 rows pendentes (a com t2 foi marcada)');

      assert.ok(rows[0] !== undefined && rows[1] !== undefined, 'rows[0] e rows[1] devem existir');
      assert.ok(
        rows[0].occurredAt.getTime() <= rows[1].occurredAt.getTime(),
        `rows devem estar ordenadas por occurred_at: ${rows[0].occurredAt.toISOString()} > ${rows[1].occurredAt.toISOString()}`,
      );
      assert.equal(
        rows[0].occurredAt.getTime(),
        t1.getTime(),
        'primeiro evento pendente deve ser t1',
      );
      assert.equal(
        rows[1].occurredAt.getTime(),
        t3.getTime(),
        'segundo evento pendente deve ser t3',
      );
    });

    it('CA-3b: limit é respeitado — findPendingForUpdate(1) retorna no máximo 1 row', async () => {
      if (handle === null) throw new Error('fixture: handle não inicializado');
      const repo = createDrizzleOutboxRepository(handle);

      await repo.append([
        makeContractCreatedEvent(new Date('2026-01-15T10:00:00.000Z')),
        makeContractCreatedEvent(new Date('2026-01-15T10:01:00.000Z')),
        makeContractCreatedEvent(new Date('2026-01-15T10:02:00.000Z')),
      ]);

      const pending = await repo.findPendingForUpdate('ctr-outbox-drizzle-test-3b', 1);
      assert.equal(isOk(pending), true);
      if (!pending.ok) return;
      assert.equal(pending.value.length, 1, 'limit=1 deve retornar exatamente 1 row');
    });
  });

  describe('CTR-OUTBOX-ADAPTER-DRIZZLE — CA-4: markProcessed idempotente', () => {
    it('CA-4: markProcessed chamado 2x retorna ok ambas as vezes; processed_at reflete a chamada MAIS RECENTE', async () => {
      if (handle === null) throw new Error('fixture: handle não inicializado');
      const repo = createDrizzleOutboxRepository(handle);
      const CONSUMER_ID = 'ctr-outbox-drizzle-test-4';

      const event = makeContractCreatedEvent(new Date('2026-01-15T10:00:00.000Z'));
      await repo.append([event]);

      const rows = await handle.db.select().from(handle.schema.ctrOutbox);
      assert.equal(rows.length, 1);
      const row = rows[0];
      assert.ok(row !== undefined);

      const t1 = new Date('2026-05-21T12:00:00.000Z');
      const t2 = new Date('2026-05-21T12:05:00.000Z');

      const r1 = await repo.markProcessed(CONSUMER_ID, row.eventId, t1);
      assert.equal(
        isOk(r1),
        true,
        `1ª markProcessed falhou: ${JSON.stringify(!r1.ok ? r1.error : '')}`,
      );

      const r2 = await repo.markProcessed(CONSUMER_ID, row.eventId, t2);
      assert.equal(
        isOk(r2),
        true,
        `2ª markProcessed falhou (deve ser idempotente): ${JSON.stringify(!r2.ok ? r2.error : '')}`,
      );

      const { and, eq } = await import('drizzle-orm');
      const progress = await handle.db
        .select({ processedAt: handle.schema.eventosProcessados.processedAt })
        .from(handle.schema.eventosProcessados)
        .where(
          and(
            eq(handle.schema.eventosProcessados.consumerId, CONSUMER_ID),
            eq(handle.schema.eventosProcessados.eventId, row.eventId),
          ),
        );
      assert.equal(progress.length, 1);
      const progressRow = progress[0];
      assert.ok(progressRow !== undefined);
      assert.ok(
        progressRow.processedAt !== null,
        'processed_at não deve ser null após markProcessed',
      );
      assert.equal(
        progressRow.processedAt?.getTime(),
        t2.getTime(),
        'processed_at deve ser t2 (a chamada MAIS RECENTE) — upsert por consumidor, não "primeira vence"',
      );
    });
  });

  describe('CTR-OUTBOX-ADAPTER-DRIZZLE — CA-5: moveToDeadLetter atômico', () => {
    it('CA-5a: moveToDeadLetter registra a DLQ e RETÉM a row de origem', async () => {
      if (handle === null) throw new Error('fixture: handle não inicializado');
      const repo = createDrizzleOutboxRepository(handle);

      const event = makeContractCreatedEvent(new Date('2026-01-15T10:00:00.000Z'));
      await repo.append([event]);

      const rows = await handle.db.select().from(handle.schema.ctrOutbox);
      assert.equal(rows.length, 1);
      const row = rows[0];
      assert.ok(row !== undefined);

      const failedAt = new Date('2026-05-21T12:00:00.000Z');
      const errorMsg = 'max-retries-exceeded: delivery failed 5 times';

      const moveResult = await repo.moveToDeadLetter(
        'ctr-outbox-drizzle-test-5a',
        row.eventId,
        failedAt,
        errorMsg,
      );
      assert.equal(
        isOk(moveResult),
        true,
        `moveToDeadLetter falhou: ${JSON.stringify(!moveResult.ok ? moveResult.error : '')}`,
      );

      const outboxAfter = await handle.db.select().from(handle.schema.ctrOutbox);
      assert.equal(outboxAfter.length, 1, 'ctr_outbox deve reter a row após moveToDeadLetter');

      const dlq = await handle.db.select().from(handle.schema.ctrOutboxDeadLetter);
      assert.equal(dlq.length, 1, 'ctr_outbox_dead_letter deve ter 1 row após moveToDeadLetter');
      const dlqRow = dlq[0];
      assert.ok(dlqRow !== undefined);
      assert.equal(dlqRow.eventId, row.eventId, 'DLQ deve ter o mesmo eventId');
      assert.equal(dlqRow.lastError, errorMsg, 'DLQ deve ter a mensagem de erro');
      assert.equal(
        dlqRow.failedAt.getTime(),
        failedAt.getTime(),
        'DLQ deve ter o failedAt correto',
      );
      assert.equal(dlqRow.eventType, row.eventType, 'DLQ deve copiar eventType da outbox');
      assert.equal(dlqRow.payload, row.payload, 'DLQ deve copiar payload da outbox');
    });

    it('CA-5b: moveToDeadLetter para eventId inexistente retorna err OutboxEventNotFound', async () => {
      if (handle === null) throw new Error('fixture: handle não inicializado');
      const repo = createDrizzleOutboxRepository(handle);

      const nonExistentId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
      const result = await repo.moveToDeadLetter(
        'ctr-outbox-drizzle-test-5b',
        nonExistentId,
        new Date(),
        'not-found',
      );

      assert.equal(result.ok, false, 'deve retornar err para eventId inexistente');
      if (!result.ok) {
        assert.equal(
          result.error.tag,
          'OutboxEventNotFound',
          `tag esperada OutboxEventNotFound; recebida: ${result.error.tag}`,
        );
      }
    });
  });

  describe('CTR-OUTBOX-ADAPTER-DRIZZLE — CA-7: FOR UPDATE SKIP LOCKED (2 connections)', () => {
    it('CA-7: findPendingForUpdate em 2 connections paralelas retorna conjuntos disjuntos', async () => {
      if (handle === null) throw new Error('fixture: handle não inicializado');
      const h1 = handle;
      const repo1 = createDrizzleOutboxRepository(h1);

      const events = [
        makeContractCreatedEvent(new Date('2026-01-15T10:00:00.000Z')),
        makeContractCreatedEvent(new Date('2026-01-15T10:01:00.000Z')),
        makeContractCreatedEvent(new Date('2026-01-15T10:02:00.000Z')),
        makeContractCreatedEvent(new Date('2026-01-15T10:03:00.000Z')),
      ];
      const appendResult = await repo1.append(events);
      assert.equal(isOk(appendResult), true);

      const h2Result = await openMysql({ connectionString: VALID_CONN });
      assert.equal(
        isOk(h2Result),
        true,
        `openMysql h2 falhou: ${JSON.stringify(!h2Result.ok ? h2Result.error : '')}`,
      );
      if (!h2Result.ok) return;
      const handle2 = h2Result.value;

      try {
        const repo2 = createDrizzleOutboxRepository(handle2);

        let set1: readonly string[] = [];
        let set2: readonly string[] = [];

        await h1.db.transaction(async (tx) => {
          const { isNull: isNullInner, asc: ascInner } = await import('drizzle-orm');

          const lockedRows = await tx
            .select({ eventId: h1.schema.ctrOutbox.eventId })
            .from(h1.schema.ctrOutbox)
            .where(isNullInner(h1.schema.ctrOutbox.processedAt))
            .orderBy(ascInner(h1.schema.ctrOutbox.occurredAt))
            .limit(2)
            .for('update', { skipLocked: true });

          set1 = lockedRows.map((r) => r.eventId);
          assert.equal(set1.length, 2, 'h1 deve adquirir lock em 2 rows');

          const pending2 = await repo2.findPendingForUpdate('ctr-outbox-drizzle-test-h2', 2);
          assert.equal(
            isOk(pending2),
            true,
            `h2 findPendingForUpdate falhou: ${JSON.stringify(!pending2.ok ? pending2.error : '')}`,
          );
          if (!pending2.ok) return;
          set2 = pending2.value.map((r) => r.eventId);
          assert.equal(set2.length, 2, 'h2 deve ver 2 rows (as que h1 não bloqueou)');
        });

        const intersection = set1.filter((id) => set2.includes(id));
        assert.equal(
          intersection.length,
          0,
          `conjuntos devem ser disjuntos (SKIP LOCKED); interseção: ${JSON.stringify(intersection)}`,
        );

        const allEventIds = (
          await handle.db
            .select({ eventId: handle.schema.ctrOutbox.eventId })
            .from(handle.schema.ctrOutbox)
        ).map((r) => r.eventId);
        const union = new Set([...set1, ...set2]);
        assert.equal(union.size, 4, 'union dos 2 conjuntos deve cobrir todos os 4 eventos');
        for (const id of allEventIds) {
          assert.ok(union.has(id), `eventId ${id} deve estar em algum dos dois conjuntos`);
        }
      } finally {
        await handle2.close();
      }
    });
  });

  describe('CTR-OUTBOX-ADAPTER-DRIZZLE — markFailed: incrementa attempts e registra last_error', () => {
    it('markFailed atualiza attempts e last_error do progresso DESTE consumidor', async () => {
      if (handle === null) throw new Error('fixture: handle não inicializado');
      const repo = createDrizzleOutboxRepository(handle);
      const CONSUMER_ID = 'ctr-outbox-drizzle-test-markfailed';

      const event = makeContractCreatedEvent(new Date('2026-01-15T10:00:00.000Z'));
      await repo.append([event]);

      const rows = await handle.db.select().from(handle.schema.ctrOutbox);
      const row = rows[0];
      assert.ok(row !== undefined);

      const markResult = await repo.markFailed(CONSUMER_ID, row.eventId, {
        now: new Date(),
        errorTag: 'delivery-timeout',
        attempt: 1,
      });
      assert.equal(
        isOk(markResult),
        true,
        `markFailed falhou: ${JSON.stringify(!markResult.ok ? markResult.error : '')}`,
      );

      const { and, eq } = await import('drizzle-orm');
      const progress = await handle.db
        .select({
          attempts: handle.schema.eventosProcessados.attempts,
          lastError: handle.schema.eventosProcessados.lastError,
        })
        .from(handle.schema.eventosProcessados)
        .where(
          and(
            eq(handle.schema.eventosProcessados.consumerId, CONSUMER_ID),
            eq(handle.schema.eventosProcessados.eventId, row.eventId),
          ),
        );
      const progressRow = progress[0];
      assert.ok(progressRow !== undefined);
      assert.equal(progressRow.attempts, 1, 'attempts deve ser 1 após markFailed com attempt=1');
      assert.equal(
        progressRow.lastError,
        'delivery-timeout',
        'last_error deve registrar o errorTag',
      );
    });
  });
}
