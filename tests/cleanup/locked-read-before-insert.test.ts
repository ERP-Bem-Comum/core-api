import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import { findInsertsAfterLockedRead } from '../support/locked-read-scan.ts';
import { PROJECT_ROOT, readSource } from '../support/source-scan.ts';
import { withSourceFiles } from '../support/ts-ast.ts';

const LOCKED_READ = ".for('update')";

const versionedSources = (): readonly string[] =>
  execFileSync('git', ['ls-files', 'src'], { cwd: PROJECT_ROOT, encoding: 'utf-8' })
    .split('\n')
    .filter((path) => path.endsWith('.ts'));

describe('leitura travada antes de INSERT — o idioma que trava o vão do índice', () => {
  const candidates = versionedSources().filter((path) => readSource(path).includes(LOCKED_READ));

  it('a varredura enxerga as leituras travadas de src/', () => {
    assert.ok(candidates.length > 0, 'nenhum arquivo de src/ com leitura travada foi encontrado');
  });

  it('nenhuma transação de src/ insere numa tabela depois de travar a leitura dela', () => {
    const absolute = candidates.map((path) => join(PROJECT_ROOT, path));
    const offenders = withSourceFiles(absolute, (files) =>
      candidates.flatMap((path) => {
        const sf = files.get(join(PROJECT_ROOT, path));
        if (sf === undefined) throw new Error(`a API do TypeScript não abriu ${path}`);
        return findInsertsAfterLockedRead(sf).map(
          (f) =>
            `${path}:${String(f.lockedReadLine)} trava a leitura de ${f.table} e a linha ` +
            `${String(f.insertLine)} insere na mesma tabela`,
        );
      }),
    );

    assert.deepEqual(
      offenders,
      [],
      'Para linha inexistente a leitura travada segura o vão do índice, e criações simultâneas ' +
        'entram em deadlock. Crie por INSERT direto num método `create` do port, ou materialize ' +
        'a linha antes de travá-la.',
    );
  });
});
