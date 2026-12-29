import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { Database, type DatabaseError, RetryPolicy } from '#external/database-kit/index.ts';
import { dialect } from '#external/database-kit/adapters/bun-mysql/dialect.ts';
import { DONE, RULE_BROKEN } from './_support.ts';

type Failures = Readonly<Record<string, DatabaseError.DatabaseError>>;

const EMPTY = { rows: [], columns: [], affectedRows: 0 };

const recordingDb = (failures: Failures = {}) => {
  const log: string[] = [];
  const send = async (text: string) => {
    log.push(text);
    const error = failures[text];
    return Promise.resolve(
      error === undefined ? ({ ok: true, value: EMPTY } as const) : ({ ok: false, error } as const),
    );
  };
  const control = async (text: string) => {
    const sent = await send(text);
    return sent.ok ? DONE : sent;
  };
  const db = Database.connect({
    dialect,
    execute: async ({ text }) => send(text),
    openSession: async () => {
      const opened = await control('BEGIN');
      if (!opened.ok) return opened;
      return {
        ok: true,
        value: {
          execute: async ({ text }) => send(text),
          savepoint: async () => control('SAVEPOINT'),
          rollbackToSavepoint: async () => control('ROLLBACK TO'),
          commit: async () => control('COMMIT'),
          rollback: async () => {
            await send('ROLLBACK');
          },
        },
      };
    },
    close: async () => Promise.resolve(),
  });
  return { db, log };
};

const run = async (executor: Database.Executor, text: string) =>
  executor.execute({ text, params: [] });

const DEADLOCK = { tag: 'deadlock' } as const;

const CHECK_FAILED = { tag: 'check', constraint: 'chk' } as const;

describe('database-kit: transação', () => {
  it('ok confirma e err desfaz', async () => {
    const { db, log } = recordingDb();
    assert.deepEqual(await Database.transaction(db, {}, async () => Promise.resolve(DONE)), DONE);
    assert.deepEqual(
      await Database.transaction(db, {}, async () => Promise.resolve(RULE_BROKEN)),
      RULE_BROKEN,
    );
    assert.deepEqual(log, ['BEGIN', 'COMMIT', 'BEGIN', 'ROLLBACK']);
  });

  it('falha não conferida por quem escreveu a transação não vira commit, e nada mais é enviado', async () => {
    const { db, log } = recordingDb({ ruim: CHECK_FAILED });
    const result = await Database.transaction(db, {}, async (tx) => {
      await run(tx, 'ruim');
      await run(tx, 'depois');
      return DONE;
    });
    assert.deepEqual(result, { ok: false, error: CHECK_FAILED });
    assert.deepEqual(log, ['BEGIN', 'ruim', 'ROLLBACK']);
  });

  it('o commit espera o comando que ficou sem await', async () => {
    const { db, log } = recordingDb();
    await Database.transaction(db, {}, async (tx) => {
      void run(tx, 'um');
      void run(tx, 'dois');
      return Promise.resolve(DONE);
    });
    assert.deepEqual(log, ['BEGIN', 'um', 'dois', 'COMMIT']);
  });

  it('exceção desfaz e chega intacta', async () => {
    const { db, log } = recordingDb();
    const defect = new Error('defeito');
    await assert.rejects(
      Database.transaction(db, {}, async () => Promise.reject(defect)),
      (cause) => cause === defect,
    );
    assert.deepEqual(log, ['BEGIN', 'ROLLBACK']);
  });

  it('afterCommit só roda depois do commit, e não roda quando a transação é desfeita', async () => {
    const { db, log } = recordingDb();
    for (const result of [DONE, RULE_BROKEN])
      await Database.transaction<undefined, string>(db, {}, async (tx) => {
        tx.afterCommit(() => {
          log.push('aviso');
        });
        return Promise.resolve(result);
      });
    assert.deepEqual(log, ['BEGIN', 'COMMIT', 'aviso', 'BEGIN', 'ROLLBACK']);
  });

  it('usar o handle ou abrir outra transação dentro da transação é recusado', async () => {
    const { db, log } = recordingDb();
    const reasons: string[] = [];
    await Database.transaction(db, {}, async () => {
      const outside = await run(db, 'fora');
      const nested = await Database.transaction(db, {}, async () => Promise.resolve(DONE));
      for (const refused of [outside, nested])
        if (!refused.ok && refused.error.tag === 'invalid-query')
          reasons.push(refused.error.reason);
      return DONE;
    });
    assert.deepEqual(reasons, ['handle-used-inside-transaction', 'nested-transaction']);
    assert.deepEqual(log, ['BEGIN', 'COMMIT']);
  });

  it('transação guardada para depois do fim é recusada', async () => {
    const { db } = recordingDb();
    const kept: Database.Transaction[] = [];
    await Database.transaction(db, {}, async (tx) => {
      kept.push(tx);
      return Promise.resolve(DONE);
    });
    assert.deepEqual(await run(kept[0]!, 'tarde'), {
      ok: false,
      error: { tag: 'invalid-query', reason: 'transaction-ended' },
    });
  });

  it('só deadlock é repetido, e no máximo o combinado', async () => {
    const attempts = async (error: DatabaseError.DatabaseError, maxAttempts: number) => {
      const { db, log } = recordingDb({ ruim: error });
      const retry = RetryPolicy.onDeadlock({ maxAttempts, delayMsFor: () => 0 });
      await Database.transaction(db, { retry }, async (tx) => run(tx, 'ruim'));
      return log.filter((text) => text === 'BEGIN').length;
    };
    assert.equal(await attempts(DEADLOCK, 3), 3);
    assert.equal(await attempts(DEADLOCK, 1), 1);
    assert.equal(await attempts(CHECK_FAILED, 3), 1);
    assert.equal(await attempts({ tag: 'commit-unknown' }, 3), 1);
  });
});

describe('database-kit: isolate', () => {
  it('passo que não escreve não cria savepoint', async () => {
    const { db, log } = recordingDb();
    await Database.transaction(db, {}, async (tx) => tx.isolate(async () => Promise.resolve(DONE)));
    assert.deepEqual(log, ['BEGIN', 'COMMIT']);
  });

  it('passo que falha volta ao savepoint, e a transação segue e confirma', async () => {
    const { db, log } = recordingDb({ ruim: CHECK_FAILED });
    const result = await Database.transaction(db, {}, async (tx) => {
      await run(tx, 'antes');
      const step = await tx.isolate(async (inner) => {
        inner.afterCommit(() => {
          log.push('aviso do passo desfeito');
        });
        await run(inner, 'ruim');
        return DONE;
      });
      assert.deepEqual(step, { ok: false, error: CHECK_FAILED });
      await run(tx, 'depois');
      return DONE;
    });
    assert.deepEqual(result, DONE);
    assert.deepEqual(log, [
      'BEGIN',
      'antes',
      'SAVEPOINT',
      'ruim',
      'ROLLBACK TO',
      'depois',
      'COMMIT',
    ]);
  });

  it('deadlock e conexão perdida dentro do passo condenam a transação inteira', async () => {
    for (const error of [DEADLOCK, { tag: 'connection-lost' } as const]) {
      const { db, log } = recordingDb({ ruim: error });
      const result = await Database.transaction(db, {}, async (tx) => {
        await tx.isolate(async (step) => run(step, 'ruim'));
        return DONE;
      });
      assert.deepEqual(result, { ok: false, error });
      assert.deepEqual(log, ['BEGIN', 'SAVEPOINT', 'ruim', 'ROLLBACK']);
    }
  });

  it('usar a transação de fora dentro do passo condena tudo, sem pendurar', async () => {
    const { db, log } = recordingDb();
    const result = await Database.transaction(db, {}, async (tx) => {
      await tx.isolate(async () => run(tx, 'fora'));
      return DONE;
    });
    assert.deepEqual(result, {
      ok: false,
      error: { tag: 'invalid-query', reason: 'transaction-used-inside-isolate' },
    });
    assert.deepEqual(log, ['BEGIN', 'ROLLBACK']);
  });
});
