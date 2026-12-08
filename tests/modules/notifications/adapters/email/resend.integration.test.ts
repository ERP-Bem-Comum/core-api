import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { createResendEmailSender } from '#src/modules/notifications/adapters/email/resend.ts';
import { parseResendConfig } from '#src/modules/notifications/adapters/email/resend-config.ts';
import * as EmailAddress from '#src/modules/notifications/domain/email/address.ts';
import * as EmailSubject from '#src/modules/notifications/domain/email/subject.ts';
import type { EmailMessage } from '#src/modules/notifications/domain/email/types.ts';

const integrationOn =
  process.env['NOTIFICATIONS_INTEGRATION'] === '1' && (process.env['RESEND_API_KEY'] ?? '') !== '';

const makeMessage = (): EmailMessage => {
  const fromR = EmailAddress.parse('onboarding@resend.dev');
  const toR = EmailAddress.parse('delivered@resend.dev');
  const subjR = EmailSubject.parse('Hello from Resend integration test');
  if (!fromR.ok || !toR.ok || !subjR.ok) {
    throw new Error('fixture invalida');
  }
  return {
    from: fromR.value,
    to: [toR.value],
    subject: subjR.value,
    textBody: 'corpo de teste',
  };
};

describe('createResendEmailSender (integration)', () => {
  if (!integrationOn) {
    it.skip('SKIP - NOTIFICATIONS_INTEGRATION=1 + RESEND_API_KEY ausentes');
    return;
  }

  it('CA-T5: send real retorna ok(receipt) com messageId UUID', async () => {
    const configR = parseResendConfig(process.env);
    assert.equal(configR.ok, true);
    if (!configR.ok) return;
    const sender = createResendEmailSender(configR.value);

    const r = await sender.send(makeMessage());

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.ok(r.value.messageId.length > 0, 'messageId deve ser non-empty');
      assert.match(
        r.value.acceptedAt,
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
        `acceptedAt deve ser ISO-8601; obtido: ${r.value.acceptedAt}`,
      );
    }
  });
});
