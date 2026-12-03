import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import nodemailer from 'nodemailer';

import { createNodemailerEmailSender } from '#src/modules/notifications/adapters/email/nodemailer.ts';
import type { SmtpConfig } from '#src/modules/notifications/adapters/email/nodemailer-config.ts';
import * as EmailAddress from '#src/modules/notifications/domain/email/address.ts';
import * as EmailSubject from '#src/modules/notifications/domain/email/subject.ts';
import type { EmailMessage } from '#src/modules/notifications/domain/email/types.ts';

const integrationOn = process.env['NOTIFICATIONS_INTEGRATION'] === '1';

const makeMessage = (overrides: Partial<{ toRaw: string }> = {}): EmailMessage => {
  const fromR = EmailAddress.parse('sender@example.com');
  const toR = EmailAddress.parse(overrides.toRaw ?? 'rcpt@example.com');
  const subjR = EmailSubject.parse('Hello from integration test');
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

const smtpConfig = async (): Promise<SmtpConfig> => {
  const host = process.env['SMTP_HOST'];
  if (host !== undefined && host.length > 0) {
    return {
      host,
      port: Number(process.env['SMTP_PORT'] ?? '1025'),
      secure: process.env['SMTP_SECURE'] === 'true',
      user: process.env['SMTP_USER'] ?? 'ci',
      pass: process.env['SMTP_PASS'] ?? 'ci',
      pool: false,
      maxConnections: 1,
      requireTLS: process.env['SMTP_REQUIRE_TLS'] === 'true',
    };
  }
  const account = await nodemailer.createTestAccount();
  return {
    host: account.smtp.host,
    port: account.smtp.port,
    secure: account.smtp.secure,
    user: account.user,
    pass: account.pass,
    pool: false,
    maxConnections: 1,
    requireTLS: false,
  };
};

describe('createNodemailerEmailSender (integration)', () => {
  if (!integrationOn) {
    it.skip('SKIP - NOTIFICATIONS_INTEGRATION=1 desligado');
    return;
  }

  it('CA-T7: send com Ethereal retorna ok(receipt) com messageId', async () => {
    const config = await smtpConfig();
    const sender = createNodemailerEmailSender(config);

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

  it('CA-T8: envelope sem recipient valido retorna err invalid-recipient', async () => {
    const config = await smtpConfig();
    const sender = createNodemailerEmailSender(config);
    const fromR = EmailAddress.parse('sender@example.com');
    const subjR = EmailSubject.parse('Test');
    if (!fromR.ok || !subjR.ok) throw new Error('fixture invalida');
    const badMessage = {
      from: fromR.value,
      to: [] as EmailMessage['to'],
      subject: subjR.value,
      textBody: 'corpo',
    } as EmailMessage;

    const r = await sender.send(badMessage);

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.ok(
        r.error.tag === 'invalid-recipient' || r.error.tag === 'smtp-rejected',
        `tag esperado invalid-recipient|smtp-rejected; obtido: ${r.error.tag}`,
      );
    }
  });

  it('CA-T9: host inexistente retorna err transport-failed', async () => {
    const config: SmtpConfig = {
      host: 'nonexistent.invalid.local',
      port: 587,
      secure: false,
      user: 'u',
      pass: 'p',
      pool: false,
      maxConnections: 1,
      requireTLS: false,
    };
    const sender = createNodemailerEmailSender(config);

    const r = await sender.send(makeMessage());

    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(
        r.error.tag,
        'transport-failed',
        `tag esperado transport-failed; obtido: ${r.error.tag}`,
      );
    }
  });
});
