import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import process from 'node:process';

import { isOk } from '#src/shared/index.ts';
import * as ProgramId from '#src/modules/programs/domain/shared/program-id.ts';
import { Program } from '#src/modules/programs/domain/program/program.ts';
import type { Program as ProgramData } from '#src/modules/programs/domain/program/types.ts';
import { createMysqlProgramRepository } from '#src/modules/programs/adapters/persistence/repos/program-repository.mysql.ts';
import {
  buildProgramsReadPort,
  type ProgramsReadPort,
} from '#src/modules/programs/public-api/read.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';
import { clearPrograms, openPrograms } from './_mysql.ts';

const NOW = new Date('2026-06-20T12:00:00.000Z');

if (process.env['MYSQL_INTEGRATION'] === '1') {
  describe('ProgramsReadPort no MySQL', () => {
    const saved: ProgramData[] = [];
    let port: ProgramsReadPort;

    before(async () => {
      const db = await openPrograms();
      await clearPrograms(db);
      const repo = createMysqlProgramRepository(db);
      const rows = [
        [3, 'Captação de Recursos', 'CAPT'],
        [1, 'Saúde Comunitária', 'SAUD'],
        [2, 'Educação Infantil', 'EDUC'],
      ] as const;
      for (const [programNumber, name, sigla] of rows) {
        const created = Program.create({
          id: ProgramId.generate(),
          programNumber,
          name,
          sigla,
          director: null,
          generalCharacteristics: null,
          logoKey: null,
          now: NOW,
        });
        assert.ok(isOk(created));
        assert.ok(isOk(await repo.create(created.value.program, [created.value.event])));
        saved.push(created.value.program);
      }
      const [, inactive] = saved;
      assert.ok(inactive !== undefined);
      const deactivated = Program.deactivate(inactive, NOW);
      assert.ok(isOk(deactivated));
      assert.ok(isOk(await repo.save(deactivated.value.program, [])));
      await db.close();

      const opened = await buildProgramsReadPort({ connectionString: mysqlTestConnectionString() });
      assert.ok(isOk(opened));
      port = opened.value;
    });

    after(async () => {
      await port.close();
    });

    const viewOf = ({ id, name, sigla, programNumber }: ProgramData) => ({
      id: String(id),
      name,
      sigla: String(sigla),
      programNumber,
    });

    const inOrder = () => saved.toSorted((a, b) => a.programNumber - b.programNumber);

    it('listAll traz todos por programNumber, só com {id,name,sigla,programNumber}', async () => {
      assert.deepEqual(await port.listAll(), { ok: true, value: inOrder().map(viewOf) });
    });

    it('listCatalog traz todos por programNumber, com a situação', async () => {
      assert.deepEqual(await port.listCatalog(), {
        ok: true,
        value: inOrder().map((p) => ({
          ref: String(p.id),
          name: p.name,
          sigla: String(p.sigla),
          status: p.programNumber === 1 ? 'INATIVO' : 'ATIVO',
        })),
      });
    });

    it('getProgramViews traz só os pedidos que existem', async () => {
      const [first] = saved;
      assert.ok(first !== undefined);
      const found = await port.getProgramViews([String(first.id), String(ProgramId.generate())]);
      assert.deepEqual(found, { ok: true, value: new Map([[String(first.id), viewOf(first)]]) });
      assert.deepEqual(await port.getProgramViews([]), { ok: true, value: new Map() });
    });
  });
}
