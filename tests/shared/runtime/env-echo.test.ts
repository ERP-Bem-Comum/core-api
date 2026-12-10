import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { echoEnvValue } from '#src/shared/runtime/env-echo.ts';

const LF = String.fromCodePoint(0x0a);

describe('echoEnvValue — nenhum valor de env parte a linha do stderr (CWE-117)', () => {
  it('neutraliza a quebra de linha que forjaria uma linha de diagnostico', () => {
    const forjado = `saida/${LF}server: financial: tudo certo`;
    const eco = echoEnvValue(forjado);

    assert.equal(eco.includes(LF), false, 'o eco ainda parte a linha');
    assert.match(eco, /saida\//);
  });

  it('neutraliza CR, tab, DEL, C1 e os separadores de linha Unicode — nao so o LF', () => {
    const pontos = [0x0d, 0x09, 0x00, 0x1f, 0x7f, 0x85, 0x9f, 0x2028, 0x2029];

    for (const cp of pontos) {
      const bruto = `a${String.fromCodePoint(cp)}b`;
      assert.match(
        echoEnvValue(bruto),
        /^a\?b$/,
        `nao neutralizou U+${cp.toString(16).toUpperCase().padStart(4, '0')}`,
      );
    }
  });

  it('marca o que removeu em vez de apagar em silencio', () => {
    assert.equal(echoEnvValue(`x${LF}y`), 'x?y');
  });

  it('preserva intacto o valor legitimo, que e o caso comum', () => {
    for (const valor of ['saida/', 'talvez', 'MEU-BUCKET', 'erp-programs-logo', '1', '']) {
      assert.equal(echoEnvValue(valor), valor);
    }
  });

  it('trunca valor absurdamente longo, dizendo quanto ficou de fora', () => {
    const eco = echoEnvValue('a'.repeat(200));

    assert.ok(eco.length < 200, 'nao truncou');
    assert.match(eco, /\+120 caracteres/);
  });

  it('nao parte caractere fora do BMP ao sanitizar', () => {
    const eco = echoEnvValue(`bucket-${String.fromCodePoint(0x1f600)}`);

    assert.match(eco, /bucket-/);
    assert.equal(eco.includes(String.fromCodePoint(0x1f600)), true, 'o emoji foi partido');
  });

  it('nao parte caractere fora do BMP ao TRUNCAR, no limite exato', () => {
    const emoji = String.fromCodePoint(0x1f600);
    const eco = echoEnvValue(`${'a'.repeat(79)}${emoji}${'b'.repeat(50)}`);

    assert.match(eco, /caracteres\)$/, 'deveria ter truncado');
    for (const ch of eco) {
      const cp = ch.codePointAt(0) ?? 0;
      assert.equal(cp >= 0xd800 && cp <= 0xdfff, false, 'sobrou um par substituto solto no eco');
    }
  });
});
