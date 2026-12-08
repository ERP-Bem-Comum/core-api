import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { join } from 'node:path';

import { PROJECT_ROOT, filesUsing, importSpecifiers } from '../support/source-scan.ts';

const SRC_ROOT = join(PROJECT_ROOT, 'src');

const CREATE_POOL = /\bcreatePool\(/;

const poolCreators = (): readonly string[] => filesUsing(SRC_ROOT, CREATE_POOL, { ext: '.ts' });

const importsBuilder = (rel: string): boolean =>
  importSpecifiers(rel).some((s) => s.includes('mysql-pool-config.ts'));

describe('POOL-BUILDER — todo criador de pool passa pelo builder compartilhado', () => {
  it('nenhum arquivo chama createPool( sem importar mysql-pool-config.ts', () => {
    const offenders = poolCreators().filter((rel) => !importsBuilder(rel));
    assert.deepEqual(
      offenders,
      [],
      'Arquivos criam pool mysql2 sem delegar a src/shared/persistence/mysql-pool-config.ts ' +
        '(a invariante maxIdle < connectionLimit deixa de valer — Incident-0001):\n' +
        offenders.join('\n'),
    );
  });

  it('a varredura encontra criadores de pool (guarda contra regex que casa nada)', () => {
    assert.ok(
      poolCreators().length > 0,
      'nenhum criador de pool encontrado: a regex CREATE_POOL provavelmente parou de casar',
    );
  });
});
