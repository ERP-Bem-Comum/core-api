import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { join } from 'node:path';

import { PROJECT_ROOT, walkFiles, filesUsing } from '../support/source-scan.ts';

/** Entrypoints long-running: `run.ts` sob workers/, worker/ de módulo, e o server. */
const longRunningEntrypoints = (): readonly string[] => {
  const workers = walkFiles(join(PROJECT_ROOT, 'src', 'workers'), { ext: 'run.ts' });
  const moduleWorkers = walkFiles(join(PROJECT_ROOT, 'src', 'modules'), { ext: 'run.ts' }).filter(
    (f) => f.includes('/worker/'),
  );
  return [...workers, ...moduleWorkers, 'src/server.ts'].sort();
};

const installsLastResort = (rel: string): boolean =>
  filesUsing(
    join(PROJECT_ROOT, rel.split('/').slice(0, -1).join('/')),
    'installLastResortHandlers',
    {
      ext: '.ts',
    },
  ).includes(rel);

describe('LONGRUNNING — quem segura pool drena em falha fatal', () => {
  it('todo entrypoint long-running instala installLastResortHandlers', () => {
    const offenders = longRunningEntrypoints()
      .filter((f) => !installsLastResort(f))
      .sort();
    assert.deepEqual(
      offenders,
      [],
      'Entrypoint long-running sem handler de último recurso — um throw fora da cadeia de promise ' +
        'encerra o processo sem drenar o pool, que fica pendurado até o wait_timeout ' +
        '(Incident-0001):\n' +
        offenders.join('\n'),
    );
  });

  it('a varredura enxerga os entrypoints (guarda contra verde por vacuidade)', () => {
    const found = longRunningEntrypoints();
    assert.ok(
      found.length >= 6,
      `esperado 6+ entrypoints long-running, encontrado ${found.length}`,
    );
  });

  it('nenhum job one-shot instala o handler (ADR-0041)', () => {
    const jobs = filesUsing(join(PROJECT_ROOT, 'src', 'jobs'), 'installLastResortHandlers', {
      ext: '.ts',
    });
    assert.deepEqual(jobs, [], `job one-shot não instala handler de shutdown: ${jobs.join(', ')}`);
  });
});
