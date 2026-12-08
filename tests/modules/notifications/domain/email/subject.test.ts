import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import * as EmailSubject from '#src/modules/notifications/domain/email/subject.ts';

describe('EmailSubject.parse', () => {
  it('CA-T4: subject valido retorna ok', () => {
    const r = EmailSubject.parse('Hello world');

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value, 'Hello world');
    }
  });

  it('CA-T5: string vazia retorna err empty-subject', () => {
    const r = EmailSubject.parse('');

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'empty-subject');
    }
  });

  it('CA-T6: string > 998 chars retorna err subject-too-long', () => {
    const tooLong = 'x'.repeat(999);

    const r = EmailSubject.parse(tooLong);

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.error, 'subject-too-long');
    }
  });
});
