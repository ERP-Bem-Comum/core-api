import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { hasAsciiControl, replaceAsciiControl } from '#src/shared/utils/string.ts';

const C0 = Array.from({ length: 0x20 }, (_unused, cp) => String.fromCharCode(cp));

describe('hasAsciiControl', () => {
  it('acha cada caractere de U+0000 a U+001F', () => {
    for (const ch of C0)
      assert.equal(hasAsciiControl(`a${ch}b`), true, ch.charCodeAt(0).toString(16));
  });

  it('acha U+007F', () => {
    assert.equal(hasAsciiControl('fim\x7F'), true);
  });

  it('não acha controle no espaço, no til, no C1 U+0080 nem em texto acentuado', () => {
    assert.equal(hasAsciiControl(' ~'), false);
    assert.equal(hasAsciiControl('\u0080'), false);
    assert.equal(hasAsciiControl('Ação nº 1 — ok 🎉'), false);
  });

  it('não acha controle no texto vazio', () => {
    assert.equal(hasAsciiControl(''), false);
  });
});

describe('replaceAsciiControl', () => {
  it('troca cada caractere de controle pelo substituto', () => {
    assert.equal(replaceAsciiControl('a\r\nb\x00c\x7F', '_'), 'a__b_c_');
  });

  it('mantém intactos os demais caracteres, inclusive fora do BMP', () => {
    assert.equal(replaceAsciiControl('Ação 🎉 "x"', '_'), 'Ação 🎉 "x"');
  });
});
