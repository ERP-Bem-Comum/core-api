import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { openProgramsMysql } from '#src/modules/programs/adapters/persistence/drivers/mysql-driver.ts';
import { createMysqlProgramCatalogReader } from '#src/modules/programs/adapters/persistence/repos/program-catalog-read.mysql.ts';
import { createMysqlProgramListReader } from '#src/modules/programs/adapters/persistence/repos/program-list-read.mysql.ts';
import { createMysqlProgramReadStore } from '#src/modules/programs/adapters/persistence/repos/program-read.mysql.ts';
import { createMysqlProgramRepository } from '#src/modules/programs/adapters/persistence/repos/program-repository.mysql.ts';
import { Program } from '#src/modules/programs/domain/program/program.ts';
import * as ProgramId from '#src/modules/programs/domain/shared/program-id.ts';
import { isOk } from '#src/shared/index.ts';
import { captureEvents } from '#tests/support/event-log-capture.ts';
import { failingDatabase } from '#tests/support/failing-database.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';

const brokenDb = failingDatabase({ tag: 'unavailable', code: 'ERR_MYSQL_CONNECTION_REFUSED' });

const conflictDb = failingDatabase({ tag: 'duplicate-key', key: 'prg_programs_sigla_uq' });

const buildProgram = () => {
  const created = Program.create({
    id: ProgramId.generate(),
    programNumber: 1,
    name: 'Programa',
    sigla: 'PRG',
    director: null,
    generalCharacteristics: null,
    logoKey: null,
    now: new Date('2026-06-09T12:00:00.000Z'),
  });
  assert.ok(isOk(created));
  return created.value.program;
};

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

  it('o driver registra smoke quando o servidor recusa a conexão, sem expor a senha', async () => {
    const { result, events, lines } = await captureEvents(() =>
      openProgramsMysql({ connectionString: 'mysql://core:segredo@127.0.0.1:1/core' }),
    );
    assert.deepEqual(result, { ok: false, error: 'programs-mysql-driver-connect-failed' });
    assert.equal(failureOf(events)['operation'], 'smoke');
    assert.doesNotMatch(lines.join(''), /segredo/);
  });

  it('o leitor de catálogo registra listCatalog', async () => {
    const { result, events } = await captureEvents(() =>
      createMysqlProgramCatalogReader(brokenDb).listCatalog(),
    );
    assert.deepEqual(result, { ok: false, error: 'program-catalog-read-unavailable' });
    const event = failureOf(events);
    assert.equal(event['scope'], 'program-catalog-read');
    assert.equal(event['operation'], 'listCatalog');
    assert.equal(event['code'], 'ERR_MYSQL_CONNECTION_REFUSED');
  });

  it('o leitor de lista registra listAll', async () => {
    const { result, events } = await captureEvents(() =>
      createMysqlProgramListReader(brokenDb).listAll(),
    );
    assert.deepEqual(result, { ok: false, error: 'program-read-unavailable' });
    const event = failureOf(events);
    assert.equal(event['scope'], 'program-list-read');
    assert.equal(event['operation'], 'listAll');
  });

  it('o leitor de views registra getProgramViews, e lista vazia nem consulta', async () => {
    const reader = createMysqlProgramReadStore(brokenDb);
    const { result, events } = await captureEvents(() => reader.getProgramViews(['p1']));
    assert.deepEqual(result, { ok: false, error: 'program-read-unavailable' });
    const event = failureOf(events);
    assert.equal(event['scope'], 'program-read');
    assert.equal(event['operation'], 'getProgramViews');
    assert.deepEqual(await reader.getProgramViews([]), { ok: true, value: new Map() });
  });

  it('o repositório registra a operação que falhou', async () => {
    const repo = createMysqlProgramRepository(brokenDb);
    const program = buildProgram();
    const operations = {
      findById: () => repo.findById(program.id),
      findBySigla: () => repo.findBySigla('PRG'),
      listPaged: () => repo.listPaged({ page: 1, limit: 10, order: 'ASC' }),
      nextProgramNumber: () => repo.nextProgramNumber(),
      create: () => repo.create(program, []),
      save: () => repo.save(program, []),
    };
    for (const [operation, run] of Object.entries(operations)) {
      const { result, events } = await captureEvents<unknown>(run);
      assert.deepEqual(result, { ok: false, error: 'program-repo-unavailable' }, operation);
      const event = failureOf(events);
      assert.equal(event['level'], 50);
      assert.equal(event['scope'], 'program-repo');
      assert.equal(event['operation'], operation);
    }
  });

  it('o create que bate em chave duplicada devolve conflito sem evento de erro', async () => {
    const { result, events } = await captureEvents(() =>
      createMysqlProgramRepository(conflictDb).create(buildProgram(), []),
    );
    assert.deepEqual(result, { ok: false, error: 'program-repo-conflict' });
    assert.deepEqual(events, []);
  });
});
