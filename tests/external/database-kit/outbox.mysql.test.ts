import { after, before, beforeEach, describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

import {
  Column,
  Database,
  type DatabaseError,
  Listener,
  type Observer,
  Outbox,
  Relation,
  SchemaCheck,
  Table,
} from '#external/database-kit/index.ts';
import { DONE, RULE_BROKEN, connectionId, openKit, rowsOf } from './_support.ts';

const events = Table.define('kit_outbox', {
  eventId: Column.fixedUuid().primaryKey(),
  aggregateId: Column.fixedUuid(),
  aggregateType: Column.text(32),
  eventType: Column.text(64),
  schemaVersion: Column.smallInteger(),
  occurredAt: Column.timestamp(),
  enqueuedAt: Column.timestamp(),
  processedAt: Column.timestamp().nullable(),
  attempts: Column.smallInteger().default(0),
  payload: Column.text(1024),
});

const progress = Table.define('kit_progress', {
  consumerId: Column.identifier(64).primaryKey(),
  eventId: Column.fixedUuid().primaryKey(),
  processedAt: Column.timestamp().nullable(),
  attempts: Column.smallInteger().default(0),
  lastError: Column.text(1024).nullable(),
  deadLetteredAt: Column.timestamp().nullable(),
});

const deadLetters = Table.define('kit_dead_letter', {
  consumerId: Column.identifier(64).primaryKey(),
  eventId: Column.fixedUuid().primaryKey(),
  aggregateId: Column.fixedUuid(),
  aggregateType: Column.text(32),
  eventType: Column.text(64),
  schemaVersion: Column.smallInteger(),
  occurredAt: Column.timestamp(),
  enqueuedAt: Column.timestamp(),
  payload: Column.text(1024),
  failedAt: Column.timestamp(),
  attempts: Column.smallInteger(),
  lastError: Column.text(1024),
});

const EXACT = 'CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL';

const EVENT_COLUMNS = `
  aggregate_id CHAR(36) ${EXACT}, aggregate_type VARCHAR(32) NOT NULL,
  event_type VARCHAR(64) NOT NULL, schema_version SMALLINT NOT NULL,
  occurred_at DATETIME(3) NOT NULL, enqueued_at DATETIME(3) NOT NULL,
  payload VARCHAR(1024) NOT NULL`;

const TABLES: Readonly<Record<string, string>> = {
  kit_outbox: `event_id CHAR(36) ${EXACT} PRIMARY KEY, ${EVENT_COLUMNS},
    processed_at DATETIME(3), attempts SMALLINT NOT NULL DEFAULT 0`,
  kit_progress: `consumer_id VARCHAR(64) ${EXACT}, event_id CHAR(36) ${EXACT},
    processed_at DATETIME(3), attempts SMALLINT NOT NULL DEFAULT 0, last_error VARCHAR(1024),
    dead_lettered_at DATETIME(3), PRIMARY KEY (consumer_id, event_id)`,
  kit_dead_letter: `consumer_id VARCHAR(64) ${EXACT}, event_id CHAR(36) ${EXACT}, ${EVENT_COLUMNS},
    failed_at DATETIME(3) NOT NULL, attempts SMALLINT NOT NULL, last_error VARCHAR(1024) NOT NULL,
    PRIMARY KEY (consumer_id, event_id)`,
  kit_effect: 'consumer VARCHAR(40), event CHAR(36)',
};

const newEvent = (n: number): Outbox.NewEvent => ({
  aggregateId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  aggregateType: 'Account',
  eventType: 'AccountOpened',
  schemaVersion: 1,
  occurredAt: new Date(Date.UTC(2026, 0, 1, 0, 0, n)),
  payload: JSON.stringify({ n }),
});

const numberOf = (event: Listener.StoredEvent): number =>
  (JSON.parse(event.payload) as { n: number }).n;

const upTo = (count: number): readonly number[] =>
  Array.from({ length: count }, (_, index) => index + 1);

const INSERT_EFFECT = 'INSERT INTO kit_effect VALUES (?, ?)';

const FAILED_STATEMENT = { text: 'INSERT INTO kit_missing VALUES (1)', params: [] };

if (process.env['MYSQL_INTEGRATION'] === '1') {
  describe('database-kit: outbox no MySQL', () => {
    let db: Database.Handle;
    let probe: Database.Handle;
    let seen: Observer.Observation[] = [];

    const observe = (observation: Observer.Observation): void => {
      seen.push(observation);
    };

    const clean = async (): Promise<void> => {
      for (const table of Object.keys(TABLES)) await rowsOf(probe, `DELETE FROM ${table}`);
      seen = [];
    };

    before(async () => {
      db = openKit({ observe });
      probe = openKit({ maxConnections: 2 });
      for (const [table, columns] of Object.entries(TABLES)) {
        await rowsOf(probe, `DROP TABLE IF EXISTS ${table}`);
        await rowsOf(probe, `CREATE TABLE ${table} (${columns})`);
      }
    });

    after(async () => {
      for (const table of Object.keys(TABLES)) await rowsOf(probe, `DROP TABLE IF EXISTS ${table}`);
      await db.close();
      await probe.close();
    });

    beforeEach(clean);

    const open = <const N extends string>(
      listeners: readonly Listener.Listener<N>[],
      options: Partial<Outbox.OutboxOptions<N>> = {},
    ): Outbox.Outbox<N> => {
      const outbox = Outbox.open({
        db,
        events,
        progress,
        deadLetters,
        listeners,
        queueCapacity: 100,
        maxAttempts: 3,
        ...options,
      });
      assert.ok(outbox.ok);
      return outbox.value;
    };

    const publish = async (
      outbox: Pick<Outbox.Outbox<string>, 'append'>,
      numbers: readonly number[],
    ) =>
      Database.transaction(db, {}, async (tx) => {
        await outbox.append(tx, numbers.map(newEvent));
        return DONE;
      });

    const seed = async (count: number): Promise<void> => {
      const silent = open([]);
      await silent.stop();
      await publish(silent, upTo(count));
    };

    const writing = <const N extends string>(
      id: N,
      react: (event: Listener.StoredEvent, tx: Database.Step) => Promise<unknown> = async () =>
        Promise.resolve(),
    ): Listener.Listener<N> =>
      Listener.define({
        id,
        handle: async (event, tx) => {
          await tx.execute({ text: INSERT_EFFECT, params: [id, event.eventId] });
          const refused = await react(event, tx);
          return typeof refused === 'string' ? Listener.retryLater(refused) : DONE;
        },
      });

    const effects = async () =>
      (
        await rowsOf(
          probe,
          `SELECT consumer, COUNT(*) AS total, COUNT(DISTINCT event) AS unique_events
           FROM kit_effect GROUP BY consumer ORDER BY consumer`,
        )
      ).map((row) => [row['consumer'], Number(row['total']), Number(row['unique_events'])]);

    const progressRows = async () =>
      (
        await rowsOf(
          probe,
          `SELECT o.payload, p.attempts, p.processed_at IS NOT NULL AS done,
             p.dead_lettered_at IS NOT NULL AS dead
           FROM kit_progress AS p JOIN kit_outbox AS o USING (event_id)
           ORDER BY o.occurred_at, p.consumer_id`,
        )
      ).map((row) => ({
        n: (JSON.parse(String(row['payload'])) as { n: number }).n,
        attempts: Number(row['attempts']),
        state: Number(row['done']) === 1 ? 'done' : Number(row['dead']) === 1 ? 'dead' : 'pending',
      }));

    const countingDb = (
      refusal: (session: number) => DatabaseError.DatabaseError | null = () => null,
    ) => {
      const counts = { sessions: 0, savepoints: 0 };
      const counted = Database.connect(
        {
          ...db.driver,
          openSession: async (isolation) => {
            counts.sessions += 1;
            const error = refusal(counts.sessions);
            if (error !== null) return { ok: false, error };
            const session = await db.driver.openSession(isolation);
            if (!session.ok) return session;
            const savepoint = async () => {
              counts.savepoints += 1;
              return session.value.savepoint();
            };
            return { ok: true, value: { ...session.value, savepoint } };
          },
        },
        { observe },
      );
      return { counts, counted };
    };

    const delivered = (count: number) => ({
      ok: true,
      value: { delivered: count, failed: 0, 'dead-lettered': 0, skipped: 0, unavailable: 0 },
    });

    it('as tabelas declaradas neste teste batem com o banco', async () => {
      const relations = [events, deadLetters].map((table) =>
        Relation.define(table, {
          aggregate: Relation.refersTo('kit.account', { by: 'aggregateId' }),
        }),
      );
      const mismatches = await SchemaCheck.compare(db, [events, progress, deadLetters], relations);
      assert.deepEqual(mismatches, { ok: true, value: [] });
    });

    it('o SchemaCheck lê o CHECK de um valor só, que o banco reescreve como igualdade', async () => {
      await rowsOf(db, 'DROP TABLE IF EXISTS kit_single');
      await rowsOf(
        db,
        `CREATE TABLE kit_single (
          id INT NOT NULL PRIMARY KEY,
          kind VARCHAR(8) NOT NULL CHECK (kind IN ('Only'))
        )`,
      );
      const wheres = async (kind: 'Only' | 'Other') => {
        const table = Table.define('kit_single', {
          id: Column.integer().primaryKey(),
          kind: Column.oneOf([kind], { length: 8 }),
        });
        const mismatches = await SchemaCheck.compare(db, [table], []);
        assert.ok(mismatches.ok);
        return mismatches.value.map((mismatch) => mismatch.where);
      };
      assert.deepEqual(await wheres('Only'), []);
      assert.deepEqual(await wheres('Other'), ['kit_single.kind values']);
      await rowsOf(db, 'DROP TABLE kit_single');
    });

    it('o SchemaCheck acusa tipo, coluna e relação declarados diferente do banco', async () => {
      const wrong = Table.define('kit_effect', {
        consumer: Column.text(39).nullable(),
        extra: Column.integer(),
      });
      const mismatches = await SchemaCheck.compare(db, [wrong, events], []);
      assert.ok(mismatches.ok);
      assert.deepEqual(
        mismatches.value.map((mismatch) => mismatch.where),
        [
          'kit_effect.consumer',
          'kit_effect.extra',
          'kit_effect.event',
          'kit_outbox.aggregate_id relation',
        ],
      );
    });

    it('depois do commit, cada listener recebe cada evento uma vez, em ordem e um por vez', async () => {
      const arrived: string[] = [];
      const running = { count: 0 };
      const listen = <const N extends string>(id: N) =>
        writing(id, async (event) => {
          running.count += 1;
          arrived.push(`${id}${numberOf(event)}/${running.count}`);
          await sleep(2);
          running.count -= 1;
        });
      const outbox = open([listen('a'), listen('b')]);
      await publish(outbox, [1, 2]);
      await publish(outbox, [3]);
      await outbox.idle();
      assert.deepEqual(arrived, ['a1/1', 'b1/1', 'a2/1', 'b2/1', 'a3/1', 'b3/1']);
      assert.deepEqual(await outbox.deliverPending('a', 10), delivered(0));
    });

    it('transação desfeita não entrega nada', async () => {
      const outbox = open([writing('a')]);
      await Database.transaction(db, {}, async (tx) => {
        await outbox.append(tx, [newEvent(1)]);
        return RULE_BROKEN;
      });
      await outbox.idle();
      assert.deepEqual(await effects(), []);
      assert.equal((await rowsOf(probe, 'SELECT 1 FROM kit_outbox')).length, 0);
    });

    it('falha passageira espera a passada seguinte e, esgotada, vira desistência', async () => {
      await seed(3);
      const outbox = open([
        writing('a', async (event) =>
          Promise.resolve(numberOf(event) === 2 ? 'fora do ar' : undefined),
        ),
      ]);
      const states: unknown[] = [];
      for (let round = 0; round < 4; round += 1) {
        await outbox.deliverPending('a', 10);
        states.push((await progressRows())[1]);
      }
      assert.deepEqual(states, [
        { n: 2, attempts: 1, state: 'pending' },
        { n: 2, attempts: 2, state: 'pending' },
        { n: 2, attempts: 2, state: 'dead' },
        { n: 2, attempts: 2, state: 'dead' },
      ]);
      assert.deepEqual(await effects(), [['a', 2, 2]]);
      const dead = await rowsOf(probe, 'SELECT consumer_id, last_error FROM kit_dead_letter');
      assert.deepEqual(
        dead.map((row) => ({ ...row })),
        [{ consumer_id: 'a', last_error: 'delivery-error: fora do ar' }],
      );
    });

    it('listener que usa o handle no lugar da transação não conta como entregue', async () => {
      await seed(1);
      const outbox = open([
        Listener.define({
          id: 'a',
          handle: async (event) => {
            const written = await db.execute({ text: INSERT_EFFECT, params: ['a', event.eventId] });
            return written.ok ? DONE : Listener.retryLater(written.error.tag);
          },
        }),
      ]);
      await outbox.deliverPending('a', 10);
      assert.deepEqual(await progressRows(), [{ n: 1, attempts: 1, state: 'pending' }]);
      assert.deepEqual(await effects(), []);
    });

    it('fila cheia avisa, e a tabela entrega o resto', async () => {
      const outbox = open([writing('a')], { queueCapacity: 2 });
      await publish(outbox, upTo(5));
      await outbox.idle();
      assert.equal(seen.filter((observation) => observation.event === 'queue-full').length, 3);
      assert.deepEqual(await effects(), [['a', 2, 2]]);
      assert.deepEqual(await outbox.deliverPending('a', 10), delivered(3));
    });

    it('quatro entregadores ao mesmo tempo: nenhum evento se perde nem se repete', async () => {
      for (let round = 0; round < 5; round += 1) {
        await clean();
        await seed(40);
        const workers = upTo(4).map(() => open([writing('a')]));
        await Promise.all(workers.map(async (worker) => worker.deliverPending('a', 100)));
        await workers[0]?.deliverPending('a', 100);
        assert.deepEqual(await effects(), [['a', 40, 40]]);
      }
    });

    it('evento terminado por outro entre a busca e a trava é pulado', async () => {
      await seed(3);
      const otherDb = openKit();
      const other = open([writing('a')], { db: otherDb });
      const slow = open(
        [
          writing('a', async (event) => {
            if (numberOf(event) === 1) await other.deliverPending('a', 10);
          }),
        ],
        { batchSize: 1 },
      );
      const round = await slow.deliverPending('a', 10);
      assert.ok(round.ok);
      assert.deepEqual([round.value.delivered, round.value.skipped], [1, 2]);
      assert.deepEqual(await effects(), [['a', 3, 3]]);
      await otherDb.close();
    });

    it('25 eventos vão em três transações, e só quem escreve no banco cria savepoint', async () => {
      const quiet = Listener.define({ id: 'a', handle: async () => Promise.resolve(DONE) });
      for (const { listener, savepoints } of [
        { listener: quiet, savepoints: 0 },
        { listener: writing('a'), savepoints: 25 },
      ]) {
        await clean();
        await seed(25);
        const { counts, counted } = countingDb();
        const outbox = open([listener], { db: counted });
        assert.deepEqual(await outbox.deliverPending('a', 100), delivered(25));
        assert.deepEqual(counts, { sessions: 3, savepoints });
      }
    });

    it('no lote, quem falha perde só o que gravou, na mesma transação dos vizinhos', async () => {
      await seed(6);
      const { counts, counted } = countingDb();
      const defect = new Error('defeito');
      const outbox = open(
        [
          Listener.define({
            id: 'a',
            handle: async (event, tx) => {
              await tx.execute({ text: INSERT_EFFECT, params: ['a', event.eventId] });
              if (numberOf(event) === 2) return Listener.retryLater('fora do ar');
              if (numberOf(event) === 3) throw defect;
              if (numberOf(event) === 4) await tx.execute(FAILED_STATEMENT);
              if (numberOf(event) === 5) return Listener.reject('payload inválido');
              return DONE;
            },
          }),
        ],
        { db: counted },
      );
      await outbox.deliverPending('a', 10);
      assert.equal(counts.sessions, 1);
      assert.deepEqual(await progressRows(), [
        { n: 1, attempts: 0, state: 'done' },
        { n: 2, attempts: 1, state: 'pending' },
        { n: 3, attempts: 1, state: 'pending' },
        { n: 4, attempts: 1, state: 'pending' },
        { n: 5, attempts: 0, state: 'dead' },
        { n: 6, attempts: 0, state: 'done' },
      ]);
      assert.deepEqual(await effects(), [['a', 2, 2]]);
      assert.ok(
        seen.some(
          (observation) => observation.event === 'listener-threw' && observation.cause === defect,
        ),
      );
    });

    it('deadlock no meio refaz o lote inteiro, sem gastar tentativa nem repetir efeito no banco', async () => {
      await seed(4);
      const { counts, counted } = countingDb();
      const third = { deliveries: 0 };
      const outbox = open(
        [
          writing('a', async (event, tx) => {
            if (numberOf(event) !== 3) return;
            third.deliveries += 1;
            if (third.deliveries === 1) tx.reject({ tag: 'deadlock' });
            await Promise.resolve();
          }),
        ],
        { db: counted },
      );
      assert.deepEqual(await outbox.deliverPending('a', 10), delivered(4));
      assert.deepEqual([counts.sessions, third.deliveries], [2, 2]);
      assert.deepEqual(await effects(), [['a', 4, 4]]);
      assert.ok((await progressRows()).every((row) => row.attempts === 0));
    });

    it('deadlock que não cede é isolado, e só o culpado gasta tentativa', async () => {
      await seed(3);
      const outbox = open([
        writing('a', async (event, tx) => {
          if (numberOf(event) === 2) tx.reject({ tag: 'deadlock' });
          await Promise.resolve();
        }),
      ]);
      await outbox.deliverPending('a', 10);
      assert.deepEqual(await progressRows(), [
        { n: 1, attempts: 0, state: 'done' },
        { n: 2, attempts: 1, state: 'pending' },
        { n: 3, attempts: 0, state: 'done' },
      ]);
    });

    it('banco que recusa conexão não gasta tentativa, e a passada para', async () => {
      await seed(12);
      const { counts, counted } = countingDb((session) =>
        session === 1 ? { tag: 'unavailable', code: '1040' } : null,
      );
      const outbox = open([writing('a')], { db: counted, maxAttempts: 1 });
      const refused = await outbox.deliverPending('a', 100);
      assert.ok(refused.ok);
      assert.deepEqual([refused.value.unavailable, refused.value.delivered], [10, 0]);
      assert.deepEqual([counts.sessions, await progressRows()], [1, []]);
      assert.deepEqual(await outbox.deliverPending('a', 100), delivered(12));
    });

    it('conexão morta durante a entrega não gasta tentativa', async () => {
      await seed(1);
      const kills = { count: 0 };
      const outbox = open([
        writing('a', async (_, tx) => {
          if (kills.count > 0) return;
          kills.count += 1;
          await rowsOf(probe, `KILL ${await connectionId(tx)}`);
        }),
      ]);
      await outbox.deliverPending('a', 10);
      assert.deepEqual(await progressRows(), []);
      assert.deepEqual(await outbox.deliverPending('a', 10), delivered(1));
      assert.deepEqual(await effects(), [['a', 1, 1]]);
    });

    it('configuração inválida é recusada', () => {
      const valid = { db, events, progress, listeners: [], queueCapacity: 1, maxAttempts: 1 };
      const invalid = [
        { queueCapacity: 0 },
        { maxAttempts: 0 },
        { batchSize: 0 },
        { listeners: [writing('a'), writing('a')] },
      ];
      for (const options of invalid)
        assert.equal(Outbox.open({ ...valid, ...options }).ok, false, Object.keys(options).join());
    });
  });
}
