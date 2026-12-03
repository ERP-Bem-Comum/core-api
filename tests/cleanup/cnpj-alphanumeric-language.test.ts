import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { join } from 'node:path';

import { PROJECT_ROOT, walkFiles, readSource } from '../support/source-scan.ts';

/** Linha que fala de CNPJ e o descreve em termos numéricos. */
const mentionsCnpj = /cnpj/i;
const claimsDigits = /d[ií]gito|somente n[uú]mero|apenas n[uú]mero/i;

/**
 * 🔒 Allowlist PINADA — pontos onde o defeito é de CÓDIGO e a correção muda comportamento.
 * Registrados, não anistiados; cada um precisa de decisão própria.
 */
const KNOWN_CODE_DEFECTS: readonly string[] = [];

const offendingFiles = (): readonly string[] =>
  walkFiles(join(PROJECT_ROOT, 'src'), { ext: '.ts' })
    .filter((rel) =>
      readSource(rel)
        .split('\n')
        .some((line) => mentionsCnpj.test(line) && claimsDigits.test(line)),
    )
    .sort();

describe('CNPJ-ALPHANUMERIC — a linguagem acompanha o formato', () => {
  it('nenhum arquivo novo descreve CNPJ como "dígitos"', () => {
    const offenders = offendingFiles().filter((f) => !KNOWN_CODE_DEFECTS.includes(f));
    assert.deepEqual(
      offenders,
      [],
      'CNPJ descrito como numérico — desde 07/2026 ele aceita letras (ADR-0044), e a descrição ' +
        'de borda alimenta o OpenAPI público:\n' +
        offenders.join('\n'),
    );
  });

  it('a allowlist de defeitos de código está pinada (vazia desde o #627)', () => {
    assert.deepEqual(
      [...KNOWN_CODE_DEFECTS].sort(),
      [],
      'entrada nova na allowlist exige decisão própria: ela anistia o ARQUIVO inteiro, não a linha',
    );
  });

  it('o VO do kernel aceita letras (guarda contra regressão na fonte)', () => {
    const cnpj = readSource('src/shared/kernel/cnpj.ts');
    assert.match(
      cnpj,
      /\[0-9A-Z\]\{12\}\[0-9\]\{2\}/,
      'o shape do VO deixou de aceitar alfanumérico — é a única fonte que valida CNPJ',
    );
  });
});
