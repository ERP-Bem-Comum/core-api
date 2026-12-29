import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PROJECT_ROOT, walkFiles } from '../support/source-scan.ts';

describe('TEST-DISCOVERY — nenhum teste fica fora do alcance do runner', () => {
  it('nenhum arquivo *.test.ts vive fora de tests/', () => {
    const offenders = ['src', 'external', 'scripts']
      .flatMap((root) => walkFiles(join(PROJECT_ROOT, root), { ext: '.test.ts' }))
      .sort();
    assert.deepEqual(
      offenders,
      [],
      'Arquivo de teste fora de tests/ — o runner descobre só `tests/**/*.test.ts`, então este ' +
        'teste nunca executa e a cobertura que ele sugere é falsa:\n' +
        offenders.join('\n'),
    );
  });

  it('todo smoke e2e (*.e2e.pl, *.e2e.ts) está sob tests/e2e/ (rodam por script, não pelo runner)', () => {
    const offenders = ['.e2e.pl', '.e2e.ts']
      .flatMap((ext) => walkFiles(join(PROJECT_ROOT, 'tests'), { ext }))
      .filter((f) => !f.startsWith('tests/e2e/'))
      .sort();
    assert.deepEqual(
      offenders,
      [],
      'Smoke e2e fora de tests/e2e/ — os e2e rodam por `pnpm run test:e2e:*` contra um ' +
        'servidor real, e não entram no `pnpm test`:\n' +
        offenders.join('\n'),
    );
  });

  it('todo smoke e2e é alcançado por um orquestrador de scripts/e2e/', () => {
    const smokes = walkFiles(join(PROJECT_ROOT, 'tests/e2e'), { ext: '.e2e.pl' });
    const orchestrators = ['auth', 'contracts', 'collaborators']
      .map((s) => readFileSync(join(PROJECT_ROOT, 'scripts/e2e', `${s}.pl`), 'utf8'))
      .join('\n');
    const orphans = smokes.filter((f) => !orchestrators.includes(`'${f}'`));
    assert.ok(smokes.length > 0, 'nenhum tests/e2e/*.e2e.pl encontrado');
    assert.deepEqual(
      orphans,
      [],
      'Smoke e2e que nenhum scripts/e2e/*.pl roda — escrito e nunca executado:\n' +
        orphans.join('\n'),
    );
  });

  it('a varredura enxerga a suíte (guarda contra verde por vacuidade)', () => {
    const total = walkFiles(join(PROJECT_ROOT, 'tests'), { ext: '.test.ts' }).length;
    assert.ok(total > 500, `esperado 500+ arquivos .test.ts em tests/, encontrado ${total}`);
  });
});
