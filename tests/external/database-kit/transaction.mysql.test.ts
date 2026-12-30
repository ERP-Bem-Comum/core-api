import { after, before, beforeEach, describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

import { Command, Database, Filter, Query, RetryPolicy } from '#external/database-kit/index.ts';
import {
  ACCOUNT_DDL,
  DONE,
  RULE_BROKEN,
  accountRow,
  accounts,
  connectionId,
  gate,
  insertAccount,
  openKit,
  rowsOf,
  updateBalance,
} from './_support.ts';

if (process.env['MYSQL_INTEGRATION'] === '1') {
  describe('database-kit: transação no MySQL', () => {
    let db: Database.Handle;
    let probe: Database.Handle;

    before(async () => {
      db = openKit();
      probe = openKit({ maxConnections: 2 });
      await rowsOf(probe, 'DROP TABLE IF EXISTS kit_account');
      await rowsOf(probe, ACCOUNT_DDL);
    });

    after(async () => {
      await rowsOf(probe, 'DROP TABLE IF EXISTS kit_account');
      await db.close();
      await probe.close();
    });

    beforeEach(async () => {
      await rowsOf(probe, 'DELETE FROM kit_account');
      await rowsOf(probe, 'INSERT INTO kit_account (id, balance) VALUES (1, 0), (2, 0)');
    });

    const ids = async (): Promise<readonly number[]> =>
      (await rowsOf(probe, 'SELECT id FROM kit_account ORDER BY id')).map((row) =>
        Number(row['id']),
      );

    const deadlocks = async (): Promise<number> => {
      const [row] = await rowsOf(
        probe,
        "SELECT COUNT AS n FROM information_schema.INNODB_METRICS WHERE NAME = 'lock_deadlocks'",
      );
      return Number(row?.['n']);
    };

    it('all traz todas as linhas do filtro, na ordem pedida', async () => {
      await rowsOf(probe, 'INSERT INTO kit_account (id, balance) VALUES (3, 5), (4, 5)');
      const idsOf = async (query: Query.Query<typeof accounts.columns>) => {
        const found = await query.all(db);
        assert.ok(found.ok);
        return found.value.map((row) => row.id);
      };
      const all = Query.from(accounts).orderBy('id', 'desc');
      assert.deepEqual(await idsOf(all), [4, 3, 2, 1]);
      assert.deepEqual(await idsOf(all.where(Filter.equals('balance', 5))), [4, 3]);
      assert.deepEqual(await idsOf(all.where(Filter.equals('balance', 9))), []);
    });

    it('chave repetida e não conferida desfaz a transação inteira', async () => {
      const result = await Database.transaction(db, {}, async (tx) => {
        await Command.run(tx, insertAccount, accountRow(10));
        await Command.run(tx, insertAccount, accountRow(1));
        await Command.run(tx, insertAccount, accountRow(11));
        return DONE;
      });
      assert.deepEqual(result, {
        ok: false,
        error: { tag: 'duplicate-key', key: 'kit_account.PRIMARY' },
      });
      assert.deepEqual(await ids(), [1, 2]);
    });

    it('update sem mudança de valor conta a linha encontrada', async () => {
      const same = await Command.run(db, updateBalance, { id: 1, balance: 0 });
      const missing = await Command.run(db, updateBalance, { id: 99, balance: 0 });
      assert.deepEqual(same, { ok: true, value: { affectedRows: 1 } });
      assert.deepEqual(missing, { ok: true, value: { affectedRows: 0 } });
    });

    it('commit e rollback devolvem a conexão na hora', async () => {
      const single = openKit({ maxConnections: 1 });
      for (const result of [DONE, RULE_BROKEN]) {
        await Database.transaction<undefined, string>(single, {}, async () =>
          Promise.resolve(result),
        );
        const next = single.execute({ text: 'SELECT 1', params: [] }).then(() => 'free');
        assert.equal(await Promise.race([next, sleep(1000, 'held')]), 'free');
      }
      await single.close();
    });

    it('read-committed vale só para aquela transação', async () => {
      const single = openKit({ maxConnections: 1 });
      const seesChange = async (options: Database.TransactionOptions) =>
        Database.transaction(single, options, async (tx) => {
          const first = await Query.from(accounts).first(tx);
          await rowsOf(probe, 'UPDATE kit_account SET balance = balance + 1 WHERE id = 1');
          const second = await Query.from(accounts).first(tx);
          assert.ok(first.ok && second.ok);
          return { ok: true, value: first.value?.balance !== second.value?.balance };
        });
      assert.deepEqual(await seesChange({}), { ok: true, value: false });
      assert.deepEqual(await seesChange({ isolation: 'read-committed' }), {
        ok: true,
        value: true,
      });
      assert.deepEqual(await seesChange({}), { ok: true, value: false });
      await single.close();
    });

    const crossedUpdates = async (retry: RetryPolicy.RetryPolicy, ignoresError: boolean) => {
      const bothLocked = gate();
      const counts = { locked: 0, executions: 0 };
      const update = async (first: number, second: number) =>
        Database.transaction(db, { retry }, async (tx) => {
          counts.executions += 1;
          await Command.run(tx, updateBalance, { id: first, balance: 7 });
          counts.locked += 1;
          if (counts.locked === 2) bothLocked.open();
          await bothLocked.opened;
          const written = await Command.run(tx, updateBalance, { id: second, balance: 7 });
          if (!written.ok && !ignoresError) return written;
          await Command.run(tx, insertAccount, accountRow(100 + first));
          return DONE;
        });
      const results = await Promise.all([update(1, 2), update(2, 1)]);
      return {
        outcomes: results.map((result) => (result.ok ? 'ok' : result.error.tag)).sort(),
        executions: counts.executions,
      };
    };

    it('deadlock ignorado não grava nada fora da transação', async () => {
      const seen = await deadlocks();
      const { outcomes } = await crossedUpdates(RetryPolicy.never, true);
      assert.deepEqual(outcomes, ['deadlock', 'ok']);
      assert.equal((await ids()).filter((id) => id > 2).length, 1);
      assert.equal(await deadlocks(), seen + 1);
    });

    it('com onDeadlock, a transação perdedora é refeita inteira', async () => {
      const retry = RetryPolicy.onDeadlock({ delayMsFor: () => 1 });
      assert.deepEqual(await crossedUpdates(retry, false), {
        outcomes: ['ok', 'ok'],
        executions: 3,
      });
      assert.deepEqual(await ids(), [1, 2, 101, 102]);
    });

    it('conexão morta no meio é connection-lost, no commit é commit-unknown, e o pool se recupera', async () => {
      const killed = async (writesAfter: boolean) =>
        Database.transaction(db, {}, async (tx) => {
          await Command.run(tx, insertAccount, accountRow(10));
          await rowsOf(probe, `KILL ${await connectionId(tx)}`);
          if (writesAfter) await Command.run(tx, insertAccount, accountRow(11));
          return DONE;
        });
      assert.deepEqual(await killed(true), { ok: false, error: { tag: 'connection-lost' } });
      assert.deepEqual(await killed(false), { ok: false, error: { tag: 'commit-unknown' } });
      assert.deepEqual(await ids(), [1, 2]);
      assert.equal((await Command.run(db, insertAccount, accountRow(12))).ok, true);
    });

    it('200 transações concorrentes, metade desfeita: soma certa', async () => {
      const results = await Promise.all(
        Array.from({ length: 200 }, async (_, index) =>
          Database.transaction<undefined, string>(db, {}, async (tx) => {
            await rowsOf(tx, 'UPDATE kit_account SET balance = balance + 1 WHERE id = 1');
            return index % 2 === 0 ? DONE : RULE_BROKEN;
          }),
        ),
      );
      assert.equal(results.filter((result) => result.ok).length, 100);
      const [row] = await rowsOf(probe, 'SELECT balance FROM kit_account WHERE id = 1');
      assert.equal(row?.['balance'], 100);
    });

    it('isolate desfaz só o passo que falhou, inclusive quando ele lança', async () => {
      const result = await Database.transaction(db, {}, async (tx) => {
        await Command.run(tx, insertAccount, accountRow(10));
        await tx.isolate(async (step) => {
          await Command.run(step, insertAccount, accountRow(11));
          return Command.run(step, insertAccount, accountRow(1));
        });
        await assert.rejects(
          tx.isolate(async (step) => {
            await Command.run(step, insertAccount, accountRow(12));
            throw new Error('defeito');
          }),
        );
        await tx.isolate(async (step) => Command.run(step, insertAccount, accountRow(13)));
        await Command.run(tx, insertAccount, accountRow(14));
        return DONE;
      });
      assert.deepEqual(result, DONE);
      assert.deepEqual(await ids(), [1, 2, 10, 13, 14]);
    });

    it('o banco só vê as conexões que a carga pediu, até o limite', async () => {
      const kit = openKit({ maxConnections: 5 });
      const idsOf = async (count: number) => {
        const rows = await Promise.all(
          Array.from({ length: count }, async () =>
            rowsOf(kit, 'SELECT CONNECTION_ID() AS id, SLEEP(0.05) AS s'),
          ),
        );
        return new Set(rows.map(([row]) => Number(row?.['id'])));
      };
      const total = async () => {
        const [row] = await rowsOf(
          probe,
          'SELECT COUNT(*) AS n FROM information_schema.PROCESSLIST',
        );
        return Number(row?.['n']);
      };
      const baseline = await total();
      await idsOf(1);
      await idsOf(1);
      assert.equal((await total()) - baseline, 1);
      assert.equal((await idsOf(20)).size, 5);
      assert.equal((await total()) - baseline, 5);
      await kit.close();
    });

    it('conexão parada fecha; transação parada e consulta longa sobrevivem ao limite', async () => {
      const short = openKit({ maxConnections: 3, idleTimeoutSeconds: 1 });
      const first = await connectionId(short);
      const [idleTransaction] = await Promise.all([
        Database.transaction(short, {}, async (tx) => {
          await Command.run(tx, insertAccount, accountRow(10));
          await sleep(2500);
          return Command.run(tx, insertAccount, accountRow(11));
        }),
        rowsOf(short, 'SELECT SLEEP(2.5) AS s'),
      ]);
      assert.equal(idleTransaction.ok, true);
      await sleep(2500);
      const alive = await rowsOf(
        probe,
        'SELECT ID FROM information_schema.PROCESSLIST WHERE ID = ?',
        [first],
      );
      assert.equal(alive.length, 0);
      assert.ok((await connectionId(short)) > 0);
      await short.close();
    });
  });
}
