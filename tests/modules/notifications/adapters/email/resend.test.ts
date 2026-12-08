import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { mapResendError } from '#src/modules/notifications/adapters/email/resend.ts';

describe('mapResendError', () => {
  it('CA-T3: erro de destinatario invalido vira invalid-recipient', () => {
    const error = {
      name: 'validation_error',
      message: 'Invalid `to` field. The recipient address is malformed.',
    };

    const mapped = mapResendError(error);

    assert.equal(mapped.tag, 'invalid-recipient');
    assert.equal(mapped.reason, error.message);
  });

  it('CA-T4: rejeicao generica do provider vira smtp-rejected', () => {
    const error = {
      name: 'rate_limit_exceeded',
      message: 'Too many requests. Please slow down.',
    };

    const mapped = mapResendError(error);

    assert.equal(mapped.tag, 'smtp-rejected');
    assert.equal(mapped.reason, error.message);
  });

  it('CA-T4b: auth invalida (api key) vira smtp-rejected', () => {
    const error = {
      name: 'invalid_api_key',
      message: 'API key is invalid.',
    };

    const mapped = mapResendError(error);

    assert.equal(mapped.tag, 'smtp-rejected');
  });
});
