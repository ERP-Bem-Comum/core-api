import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { join } from 'node:path';

import { PROJECT_ROOT, walkFiles, importSpecifiers } from '../support/source-scan.ts';

const isZod = (specifier: string): boolean => specifier === 'zod' || specifier.startsWith('zod/');

/** A borda: HTTP de cada módulo mais o shell transversal. */
const isEdge = (rel: string): boolean =>
  rel.includes('/adapters/http/') || rel.startsWith('src/shared/http/');

describe('HTTP-EDGE — o Zod não vaza para dentro', () => {
  it('nenhum arquivo fora da borda importa zod', () => {
    const offenders = walkFiles(join(PROJECT_ROOT, 'src'), { ext: '.ts' })
      .filter((f) => !isEdge(f))
      .filter((f) => importSpecifiers(f).some(isZod))
      .sort();
    assert.deepEqual(
      offenders,
      [],
      'Zod fora da borda HTTP — a regra de negócio passa a depender do validador do contrato ' +
        'HTTP (ADR-0025/0027):\n' +
        offenders.join('\n'),
    );
  });

  it('a varredura encontra zod na borda (guarda contra verde por vacuidade)', () => {
    const naBorda = walkFiles(join(PROJECT_ROOT, 'src'), { ext: '.ts' })
      .filter(isEdge)
      .filter((f) => importSpecifiers(f).some(isZod));
    assert.ok(naBorda.length > 0, 'nenhum uso de zod encontrado — o parser parou de casar');
  });
});

describe('HTTP-EDGE — o shell transversal não conhece módulo', () => {
  it('nenhum arquivo de src/shared/http/ importa de modules/', () => {
    const offenders = walkFiles(join(PROJECT_ROOT, 'src', 'shared', 'http'), { ext: '.ts' })
      .filter((f) => importSpecifiers(f).some((s) => s.includes('modules/')))
      .sort();
    assert.deepEqual(
      offenders,
      [],
      'Shell HTTP importando módulo — o transversal passa a depender do específico e subir a app ' +
        'exige carregar todos os módulos (ADR-0028):\n' +
        offenders.join('\n'),
    );
  });
});
