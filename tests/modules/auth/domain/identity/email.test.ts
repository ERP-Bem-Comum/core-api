import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import * as Email from '#src/modules/auth/domain/identity/email.ts';

describe('Email.parse', () => {
  it('CA1: email valido retorna ok', () => {
    const r = Email.parse('user@example.com');

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value, 'user@example.com');
    }
  });

  it('CA1: normaliza trim + lowercase', () => {
    const r = Email.parse('  USER@Example.COM  ');

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value, 'user@example.com');
    }
  });

  it('CA2: string vazia retorna err email-empty', () => {
    const r = Email.parse('');

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'email-empty');
    }
  });

  it('CA2: so espacos retorna err email-empty', () => {
    const r = Email.parse('   ');

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'email-empty');
    }
  });

  it('CA3: string sem @ retorna err email-invalid-format', () => {
    const r = Email.parse('invalid');

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'email-invalid-format');
    }
  });

  it('CA3: dominio sem ponto retorna err email-invalid-format', () => {
    const r = Email.parse('user@localhost');

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'email-invalid-format');
    }
  });

  it('CA4: acima de 254 chars retorna err email-too-long', () => {
    const local = 'a'.repeat(64);
    const domain = 'b'.repeat(200);
    const tooLong = `${local}@${domain}.com`;

    const r = Email.parse(tooLong);

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'email-too-long');
    }
  });

  it('CA5: parse nunca lanca - entrada estranha retorna Result', () => {
    const r = Email.parse('@@@');

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'email-invalid-format');
    }
  });
});
