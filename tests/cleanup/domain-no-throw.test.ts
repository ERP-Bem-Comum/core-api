import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { PROJECT_ROOT, filesUsing, walkFiles } from '../support/source-scan.ts';

/** `throw` como palavra, em linha de código. Não casa `throwing`, `rethrow` nem prosa. */
const THROW_STATEMENT = /\bthrow\b/;

/** Diretórios de domínio puro: os `domain/` de cada módulo, mais o shared kernel. */
const pureDirs = (): readonly string[] => {
  const modulesRoot = join(PROJECT_ROOT, 'src', 'modules');
  const domains = readdirSync(modulesRoot)
    .map((m) => join(modulesRoot, m, 'domain'))
    .filter((d) => {
      try {
        return statSync(d).isDirectory();
      } catch {
        return false;
      }
    });
  return [...domains, join(PROJECT_ROOT, 'src', 'shared', 'kernel')];
};

describe('DOMAIN-NO-THROW — erro de domínio é valor, não exceção', () => {
  it('nenhum arquivo de domínio ou do kernel usa throw', () => {
    const offenders = pureDirs()
      .flatMap((d) => filesUsing(d, THROW_STATEMENT, { ext: '.ts' }))
      .sort();
    assert.deepEqual(
      offenders,
      [],
      'Domínio lançando exceção — a falha sai da assinatura e o compilador para de cobrar que ' +
        'seja tratada. Devolver `Result<T, E>` com erro em string literal union:\n' +
        offenders.join('\n'),
    );
  });

  it('a varredura enxerga o domínio (guarda contra verde por vacuidade)', () => {
    const scanned = pureDirs().flatMap((d) => walkFiles(d, { ext: '.ts' })).length;
    assert.ok(scanned > 100, `esperado 100+ arquivos de domínio varridos, encontrado ${scanned}`);
  });
});
