import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { decodeUtf8, utf8ByteLength } from '#src/shared/utils/bytes.ts';

const LONE_SURROGATE = String.fromCharCode(0xd800);

describe('shared/utils/bytes', () => {
  it('utf8ByteLength conta 1 byte por caractere ASCII', () => {
    assert.equal(utf8ByteLength('contrato.pdf'), 12);
  });

  it('utf8ByteLength conta 2 bytes por letra acentuada e 4 por emoji', () => {
    assert.equal(utf8ByteLength('ação'), 6);
    assert.equal(utf8ByteLength('📄'), 4);
  });

  it('utf8ByteLength de string vazia é zero', () => {
    assert.equal(utf8ByteLength(''), 0);
  });

  it('utf8ByteLength dá o mesmo que Buffer.byteLength, inclusive com surrogate solto', () => {
    for (const text of ['a/b/c.pdf', 'relatório–final', '📄📄', `x${LONE_SURROGATE}y`]) {
      assert.equal(utf8ByteLength(text), Buffer.byteLength(text, 'utf8'), text);
    }
  });

  it('decodeUtf8 devolve o texto dos bytes em UTF-8', () => {
    assert.equal(decodeUtf8(new TextEncoder().encode('remessa ção')), 'remessa ção');
  });

  it('decodeUtf8 de sequência vazia é string vazia', () => {
    assert.equal(decodeUtf8(new Uint8Array([])), '');
  });
});
