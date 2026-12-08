import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import * as EmailAddress from '#src/modules/notifications/domain/email/address.ts';

describe('EmailAddress.parse', () => {
  it('CA-T1: email valido retorna ok', () => {
    const r = EmailAddress.parse('valid@example.com');

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value, 'valid@example.com');
    }
  });

  it('CA-T2: string sem @ retorna err invalid-email-format', () => {
    const r = EmailAddress.parse('invalid');

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'invalid-email-format');
    }
  });

  it('CA-T3: string > 320 chars retorna err email-address-too-long', () => {
    const local = 'a'.repeat(64);
    const domain = 'b'.repeat(255);
    const tooLong = `${local}@${domain}.com`;

    const r = EmailAddress.parse(tooLong);

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'email-address-too-long');
    }
  });
});
