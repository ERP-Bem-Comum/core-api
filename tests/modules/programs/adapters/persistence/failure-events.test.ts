import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import {
  openProgramsMysql,
  type ProgramsMysqlHandle,
} from '#src/modules/programs/adapters/persistence/drivers/mysql-driver.ts';
import * as schema from '#src/modules/programs/adapters/persistence/schemas/mysql.ts';
import { createDrizzleProgramCatalogReader } from '#src/modules/programs/adapters/persistence/repos/program-catalog-read.drizzle.ts';
import { createDrizzleProgramListReader } from '#src/modules/programs/adapters/persistence/repos/program-list-read.drizzle.ts';
import { createDrizzleProgramReadStore } from '#src/modules/programs/adapters/persistence/repos/program-read.drizzle.ts';
import { createDrizzleProgramRepository } from '#src/modules/programs/adapters/persistence/repos/program-repository.drizzle.ts';
import { captureEvents } from '#tests/support/event-log-capture.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';

const boom = (): never => {
  throw Object.assign(new Error('db down'), { code: 'ECONNREFUSED' });
};

const brokenHandle = {
  db: { select: boom, transaction: () => Promise.reject(new Error('db down')) },
  schema,
  close: () => Promise.resolve(),
} as unknown as ProgramsMysqlHandle;

const failureOf = (events: readonly Readonly<Record<string, unknown>>[]) => {
  assert.equal(events.length, 1);
  return events[0]!;
};

describe('programs: falha de persistência vira evento operation-failed', () => {
  it('o driver registra pool-config quando o limite do pool é inválido', async () => {
    const { result, events } = await captureEvents(() =>
      openProgramsMysql({
        connectionString: mysqlTestConnectionString({ user: 'core', password: 'pw' }),
        poolLimit: 0,
      }),
    );
    assert.deepEqual(result, { ok: false, error: 'programs-mysql-driver-pool-config-invalid' });
    const event = failureOf(events);
    assert.equal(event['level'], 50);
    assert.equal(event['scope'], 'programs-mysql-driver');
    assert.equal(event['event'], 'operation-failed');
    assert.equal(event['operation'], 'pool-config');
    assert.equal(event['cause'], 'pool-config-connection-limit-invalid');
  });

  it('o leitor de catálogo registra listCatalog', async () => {
    const { result, events } = await captureEvents(() =>
      createDrizzleProgramCatalogReader(brokenHandle).listCatalog(),
    );
    assert.deepEqual(result, { ok: false, error: 'program-catalog-read-unavailable' });
    const event = failureOf(events);
    assert.equal(event['scope'], 'program-catalog-read');
    assert.equal(event['operation'], 'listCatalog');
    assert.equal(event['code'], 'ECONNREFUSED');
  });

  it('o leitor de lista registra listAll', async () => {
    const { result, events } = await captureEvents(() =>
      createDrizzleProgramListReader(brokenHandle).listAll(),
    );
    assert.deepEqual(result, { ok: false, error: 'program-read-unavailable' });
    const event = failureOf(events);
    assert.equal(event['scope'], 'program-list-read');
    assert.equal(event['operation'], 'listAll');
  });

  it('o leitor de views registra getProgramViews', async () => {
    const { result, events } = await captureEvents(() =>
      createDrizzleProgramReadStore(brokenHandle).getProgramViews(['p1']),
    );
    assert.deepEqual(result, { ok: false, error: 'program-read-unavailable' });
    const event = failureOf(events);
    assert.equal(event['scope'], 'program-read');
    assert.equal(event['operation'], 'getProgramViews');
  });

  it('o repositório registra a operação que falhou', async () => {
    const { result, events } = await captureEvents(() =>
      createDrizzleProgramRepository(brokenHandle).findById('p1' as never),
    );
    assert.deepEqual(result, { ok: false, error: 'program-repo-unavailable' });
    const event = failureOf(events);
    assert.equal(event['level'], 50);
    assert.equal(event['scope'], 'program-repo');
    assert.equal(event['operation'], 'findById');
  });

  it('o create que bate em chave duplicada devolve conflito sem evento de erro', async () => {
    const duplicate = Object.assign(new Error('Duplicate entry'), {
      code: 'ER_DUP_ENTRY',
      errno: 1062,
    });
    const conflictHandle = {
      db: { transaction: () => Promise.reject(duplicate) },
      schema,
      close: () => Promise.resolve(),
    } as unknown as ProgramsMysqlHandle;
    const { result, events } = await captureEvents(() =>
      createDrizzleProgramRepository(conflictHandle).create({} as never, []),
    );
    assert.deepEqual(result, { ok: false, error: 'program-repo-conflict' });
    assert.deepEqual(events, []);
  });

  it('o create que falha por indisponibilidade registra o evento de erro', async () => {
    const { result, events } = await captureEvents(() =>
      createDrizzleProgramRepository(brokenHandle).create({} as never, []),
    );
    assert.deepEqual(result, { ok: false, error: 'program-repo-unavailable' });
    assert.equal(failureOf(events)['operation'], 'create');
  });
});
