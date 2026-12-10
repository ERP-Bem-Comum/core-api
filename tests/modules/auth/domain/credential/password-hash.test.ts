import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import * as PasswordHash from '#src/modules/auth/domain/credential/password-hash.ts';

describe('PasswordHash.fromString', () => {
  it('CA4: hash nao-vazio retorna ok com valor preservado', () => {
    const raw = '$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHQ$aGFzaHZhbHVl';

    const r = PasswordHash.fromString(raw);

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value, raw);
    }
  });

  it('CA5: string vazia retorna err password-hash-empty', () => {
    const r = PasswordHash.fromString('');

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'password-hash-empty');
    }
  });

  it('CA5: so espacos retorna err password-hash-empty', () => {
    const r = PasswordHash.fromString('   ');

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'password-hash-empty');
    }
  });
});
