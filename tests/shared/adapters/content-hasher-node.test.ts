import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { ContentHasherNode } from '#src/shared/adapters/content-hasher-node.ts';

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

describe('shared/adapters/content-hasher-node', () => {
  it('sha256Hex devolve o SHA-256 em hexadecimal minúsculo (vetor "abc")', () => {
    assert.equal(
      ContentHasherNode().sha256Hex(bytesOf('abc')),
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('sha256Hex de conteúdo vazio é o hash conhecido da entrada vazia', () => {
    assert.equal(
      ContentHasherNode().sha256Hex(new Uint8Array([])),
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });

  it('o mesmo conteúdo dá o mesmo hash, e um byte diferente muda o hash', () => {
    const hasher = ContentHasherNode();
    assert.equal(hasher.sha256Hex(bytesOf('nota')), hasher.sha256Hex(bytesOf('nota')));
    assert.notEqual(hasher.sha256Hex(bytesOf('nota')), hasher.sha256Hex(bytesOf('notb')));
  });

  it('sha256HexOfText é o hash dos bytes UTF-8 do texto, igual ao de sha256Hex sobre esses bytes', () => {
    const hasher = ContentHasherNode();
    for (const text of ['abc', '', 'remessa çãé ✓']) {
      assert.equal(hasher.sha256HexOfText(text), hasher.sha256Hex(bytesOf(text)));
    }
    assert.equal(
      hasher.sha256HexOfText('abc'),
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});
