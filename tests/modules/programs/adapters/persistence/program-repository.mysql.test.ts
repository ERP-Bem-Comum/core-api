import { describe, it, before, beforeEach, after } from 'node:test';
import { strict as assert } from 'node:assert';
import process from 'node:process';

import { type Database, Relation, SchemaCheck } from '#external/database-kit/index.ts';
import { createMysqlProgramRepository } from '#src/modules/programs/adapters/persistence/repos/program-repository.mysql.ts';
import { outbox, programs } from '#src/modules/programs/adapters/persistence/schemas/tables.ts';
import { isOk } from '#src/shared/index.ts';
import * as ProgramId from '#src/modules/programs/domain/shared/program-id.ts';
import { Program } from '#src/modules/programs/domain/program/program.ts';
import { countDeadlocksOnKitDuring } from '#tests/support/innodb-deadlocks.ts';
import { clearPrograms, openPrograms, rowsOf } from './_mysql.ts';
import { runProgramRepositoryContract } from './program-repository.suite.ts';

const NOW = new Date('2026-06-09T12:00:00.123Z');

const buildProgram = (index: number) => {
  const created = Program.create({
    id: ProgramId.generate(),
    programNumber: index + 1,
    name: `Programa ${String(index)}`,
    sigla: `CC${String(index)}`,
    director: null,
    generalCharacteristics: null,
    logoKey: null,
    now: NOW,
  });
  assert.ok(isOk(created));
  return created.value;
};

if (process.env['MYSQL_INTEGRATION'] === '1') {
  let db: Database.Handle;

  before(async () => {
    db = await openPrograms();
  });

  after(async () => {
    await db.close();
  });

  runProgramRepositoryContract('MySQL', {
    make: async () => {
      await clearPrograms(db);
      return { repo: createMysqlProgramRepository(db) };
    },
  });

  describe('createMysqlProgramRepository no MySQL', () => {
    beforeEach(async () => {
      await clearPrograms(db);
    });

    it('as tabelas declaradas para o kit batem com as que as migrations criaram', async () => {
      const relations = Relation.define(outbox, {
        program: Relation.refersTo('programs.program', { by: 'aggregateId' }),
      });
      assert.deepEqual(await SchemaCheck.compare(db, [programs, outbox], [relations]), {
        ok: true,
        value: [],
      });
    });

    it('criações concorrentes de programas DISTINTOS gravam todas sem deadlock', async () => {
      const repo = createMysqlProgramRepository(db);
      const built = Array.from({ length: 8 }, (_, index) => buildProgram(index));

      let results: Awaited<ReturnType<typeof repo.create>>[] = [];
      const deadlocks = await countDeadlocksOnKitDuring(db, async () => {
        results = await Promise.all(
          built.map(async ({ program, event }) => repo.create(program, [event])),
        );
      });

      assert.deepEqual(
        results.map((r) => (r.ok ? 'ok' : r.error)),
        built.map(() => 'ok'),
      );
      assert.equal(deadlocks, 0, `o InnoDB registrou ${String(deadlocks)} deadlock(s) na criação`);
      const listed = await repo.listPaged({ page: 1, limit: 50, order: 'ASC' });
      assert.ok(isOk(listed));
      assert.equal(listed.value.total, built.length);
    });

    it('o evento é gravado com o programa, no formato que o consumidor lê', async () => {
      const { program, event } = buildProgram(0);
      assert.ok(isOk(await createMysqlProgramRepository(db).create(program, [event])));
      const [row, ...others] = await rowsOf(db, 'SELECT * FROM prg_outbox');
      assert.deepEqual(others, []);
      assert.equal(row?.['aggregate_id'], String(program.id));
      assert.equal(row?.['aggregate_type'], 'Program');
      assert.equal(row?.['event_type'], event.type);
      assert.equal(row?.['schema_version'], 1);
      assert.deepEqual(row?.['occurred_at'], NOW);
      assert.equal(row?.['processed_at'], null);
      assert.equal(row?.['attempts'], 0);
      assert.deepEqual(JSON.parse(String(row?.['payload'])), {
        type: event.type,
        programId: String(program.id),
        occurredAt: NOW.toISOString(),
      });
    });

    it('evento recusado pelo banco desfaz o programa', async () => {
      const { program, event } = buildProgram(0);
      const repo = createMysqlProgramRepository(db);
      const refused = await repo.create(program, [{ ...event, type: '' as never }]);
      assert.deepEqual(refused, { ok: false, error: 'program-repo-unavailable' });
      const found = await repo.findById(program.id);
      assert.deepEqual(found, { ok: true, value: null });
    });

    it('criação e save recusados não deixam evento', async () => {
      const [first, second] = [buildProgram(0), buildProgram(1)];
      const repo = createMysqlProgramRepository(db);
      assert.ok(isOk(await repo.create(first.program, [first.event])));
      assert.ok(!isOk(await repo.create(first.program, [first.event])));
      assert.ok(!isOk(await repo.save(second.program, [second.event])));
      assert.equal((await rowsOf(db, 'SELECT 1 FROM prg_outbox')).length, 1);
    });

    it('save sem mudança de valor não é confundido com programa ausente', async () => {
      const { program, event } = buildProgram(0);
      const repo = createMysqlProgramRepository(db);
      assert.ok(isOk(await repo.create(program, [event])));
      assert.deepEqual(await repo.save(program, []), { ok: true, value: undefined });
    });

    it('a busca trata %, _ e \\ como texto', async () => {
      const { program, event } = buildProgram(0);
      const repo = createMysqlProgramRepository(db);
      assert.ok(isOk(await repo.create({ ...program, name: 'Meta 50%_a\\b' }, [event])));
      const totalOf = async (search: string) => {
        const page = await repo.listPaged({ page: 1, limit: 10, order: 'ASC', search });
        assert.ok(isOk(page));
        return page.value.total;
      };
      assert.equal(await totalOf('50%_a\\b'), 1);
      assert.equal(await totalOf('5%b'), 0);
      assert.equal(await totalOf('Meta_50'), 0);
    });
  });
}
