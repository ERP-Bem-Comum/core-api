import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

import { PROJECT_ROOT, filesUsing } from '../support/source-scan.ts';

/** Mecanismos de formatação de apresentação. Exigem a forma de USO, não o nome solto. */
const PRESENTATION = /toLocaleString\(|Intl\.NumberFormat|Intl\.DateTimeFormat/;

/**
 * 🔒 Allowlist PINADA — formatação na borda com razão declarada no código.
 * Cada entrada exige a razão escrita no ponto de uso; o pin impede crescimento silencioso.
 */
const DECLARED_EXCEPTIONS: readonly string[] = [
  'src/modules/budget-plans/adapters/http/budget-plan-csv.ts',
];

const httpDirs = (): readonly string[] =>
  readdirSync(join(PROJECT_ROOT, 'src', 'modules'))
    .map((m) => join(PROJECT_ROOT, 'src', 'modules', m, 'adapters', 'http'))
    .filter((d) => existsSync(d));

const formattingFiles = (): readonly string[] =>
  httpDirs()
    .flatMap((d) => filesUsing(d, PRESENTATION, { ext: '.ts' }))
    .map((f) => (f.startsWith(PROJECT_ROOT) ? relative(PROJECT_ROOT, f) : f))
    .sort();

describe('CANONICAL-UNITS-ON-EDGE — o core devolve dado, o BFF devolve apresentação', () => {
  it('nenhuma rota formata apresentação fora da allowlist', () => {
    const offenders = formattingFiles().filter((f) => !DECLARED_EXCEPTIONS.includes(f));
    assert.deepEqual(
      offenders,
      [],
      'Formatação de apresentação na borda do core. Dinheiro sai em cents (`bigint`), data em ' +
        'ISO-8601, enum como união EN — renderizar é trabalho do BFF (ADR-0049). Se a paridade com ' +
        'o legado exigir formatação, a exceção MUST ser decidida por escrito no ponto do código e ' +
        'entrar na allowlist deste gate:\n' +
        offenders.join('\n'),
    );
  });

  it('a allowlist está pinada', () => {
    assert.deepEqual(
      [...DECLARED_EXCEPTIONS].sort(),
      ['src/modules/budget-plans/adapters/http/budget-plan-csv.ts'],
      'A allowlist mudou. Cada entrada é exceção a um ADR aceito e exige razão escrita no código — ' +
        'crescer aqui é decisão, não manutenção.',
    );
  });

  it('a exceção declarada ainda existe (allowlist não vira entrada morta)', () => {
    const alive = formattingFiles();
    const dead = DECLARED_EXCEPTIONS.filter((f) => !alive.includes(f));
    assert.deepEqual(
      dead,
      [],
      'Entrada de allowlist que não corresponde a nenhuma formatação real. Se a exceção foi ' +
        'removida do código, remova-a daqui — allowlist morta cega o gate para o mesmo arquivo:\n' +
        dead.join('\n'),
    );
  });

  it('a varredura enxerga a borda (guarda contra verde por vacuidade)', () => {
    assert.ok(
      httpDirs().length > 3,
      `esperado 4+ módulos com adapters/http, achei ${httpDirs().length}`,
    );
  });
});
