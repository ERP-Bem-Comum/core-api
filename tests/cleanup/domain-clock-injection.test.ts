import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { PROJECT_ROOT, filesUsing, walkFiles } from '../support/source-scan.ts';

const CLOCK_READ = /new Date\(\s*\)/;

/** Diretórios de domínio puro: os `domain/` de cada módulo, mais o shared kernel. */
const domainDirs = (): readonly string[] => {
  const modulesRoot = join(PROJECT_ROOT, 'src', 'modules');
  const dirs = readdirSync(modulesRoot)
    .map((m) => join(modulesRoot, m, 'domain'))
    .filter((d) => {
      try {
        return statSync(d).isDirectory();
      } catch {
        return false;
      }
    });
  return [...dirs, join(PROJECT_ROOT, 'src', 'shared', 'kernel')];
};

const clockReaders = (): readonly string[] =>
  domainDirs()
    .flatMap((d) => filesUsing(d, CLOCK_READ, { ext: '.ts' }))
    .sort();

describe('DOMAIN-CLOCK — o domínio recebe o instante, não o lê', () => {
  it('nenhum arquivo de domínio ou do kernel chama new Date() sem argumento', () => {
    const offenders = clockReaders();
    assert.deepEqual(
      offenders,
      [],
      'Domínio lendo o relógio do sistema — a operação deixa de ser reproduzível a partir dos ' +
        'seus argumentos. Injetar o instante via port Clock (ClockReal/ClockFixed):\n' +
        offenders.join('\n'),
    );
  });

  it('a varredura enxerga arquivos de domínio (guarda contra verde por vacuidade)', () => {
    const scanned = domainDirs().flatMap((d) => walkFiles(d, { ext: '.ts' })).length;
    assert.ok(scanned > 50, `esperado 50+ arquivos de domínio varridos, encontrado ${scanned}`);
  });
});
