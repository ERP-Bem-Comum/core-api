import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { join, relative } from 'node:path';

import { PROJECT_ROOT, filesUsing, importSpecifiers, walkFiles } from '../support/source-scan.ts';

/** A primitiva de barramento do Node. Import é a forma de uso que importa aqui. */
const EVENTS_MODULE = /^node:events$/;

/** Instanciação direta, em linha de código — `filesUsing` já descarta comentário. */
const EMITTER_USE = /new\s+EventEmitter\s*\(/;

const SCANNED = ['src/modules', 'src/shared'] as const;

const scannedFiles = (): readonly string[] =>
  SCANNED.flatMap((d) => walkFiles(join(PROJECT_ROOT, d), { ext: '.ts' }));

describe('NO-INPROCESS-EVENT-BUS — o acoplamento cross-módulo passa pelo schema, não pela memória', () => {
  it('nenhum arquivo de módulo ou de shared importa `node:events`', () => {
    const offenders = scannedFiles()
      .filter((f) => importSpecifiers(relative(PROJECT_ROOT, f)).some((s) => EVENTS_MODULE.test(s)))
      .map((f) => relative(PROJECT_ROOT, f))
      .sort();
    assert.deepEqual(
      offenders,
      [],
      'Import de `node:events` em módulo ou shared. Cross-módulo é outbox (assíncrono) ou ' +
        '`public-api/` (síncrono) — um emitter compartilhado acopla sem deixar rastro no schema:\n' +
        offenders.join('\n'),
    );
  });

  it('nenhum arquivo instancia um EventEmitter', () => {
    const offenders = SCANNED.flatMap((d) => filesUsing(join(PROJECT_ROOT, d), EMITTER_USE))
      .map((f) => (f.startsWith(PROJECT_ROOT) ? relative(PROJECT_ROOT, f) : f))
      .sort();
    assert.deepEqual(
      offenders,
      [],
      '`new EventEmitter(` em linha de código. Se a necessidade é reagir a evento de outro ' +
        'módulo, o caminho é a outbox — ela sobrevive a restart, o emitter não:\n' +
        offenders.join('\n'),
    );
  });

  it('a varredura enxerga o fonte (guarda contra verde por vacuidade)', () => {
    const n = scannedFiles().length;
    assert.ok(n > 100, `esperado 100+ arquivos varridos em ${SCANNED.join(', ')}, encontrado ${n}`);
  });
});
