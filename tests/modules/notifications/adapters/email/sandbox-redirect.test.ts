import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { withSandboxRedirect } from '#src/modules/notifications/adapters/email/sandbox-redirect.ts';
import { createInMemoryEmailSender } from '#src/modules/notifications/adapters/email/in-memory.ts';
import {
  parseEmailAddress,
  parseEmailSubject,
  type EmailAddress,
  type EmailSubject,
} from '#src/modules/notifications/public-api/index.ts';

const addr = (raw: string): EmailAddress => {
  const r = parseEmailAddress(raw);
  if (!r.ok) throw new Error(`fixture addr invalido: ${raw}`);
  return r.value;
};

const subj = (raw: string): EmailSubject => {
  const r = parseEmailSubject(raw);
  if (!r.ok) throw new Error(`fixture subject invalido: ${raw}`);
  return r.value;
};

describe('withSandboxRedirect', () => {
  it('CA9: reescreve to para a caixa de sandbox e delega ao sender', async () => {
    const inner = createInMemoryEmailSender();
    const sandbox = addr('qa@example.com');
    const sender = withSandboxRedirect(inner, sandbox);

    const r = await sender.send({
      from: addr('no-reply@example.com'),
      to: [addr('user@destino.com')],
      subject: subj('Assunto'),
      textBody: 'corpo',
    });

    assert.equal(r.ok, true);
    const sent = inner.getSent();
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0]?.to, [sandbox]);
  });

  it('CA9: reescreve cc e bcc para a caixa de sandbox', async () => {
    const inner = createInMemoryEmailSender();
    const sandbox = addr('qa@example.com');
    const sender = withSandboxRedirect(inner, sandbox);

    await sender.send({
      from: addr('no-reply@example.com'),
      to: [addr('a@x.com'), addr('b@x.com')],
      cc: [addr('c@x.com')],
      bcc: [addr('d@x.com')],
      subject: subj('Assunto'),
      textBody: 'corpo',
    });

    const msg = inner.getSent()[0];
    assert.deepEqual(msg?.to, [sandbox]);
    assert.deepEqual(msg?.cc, [sandbox]);
    assert.deepEqual(msg?.bcc, [sandbox]);
  });

  it('CA9: preserva from, subject e corpo ao redirecionar', async () => {
    const inner = createInMemoryEmailSender();
    const sender = withSandboxRedirect(inner, addr('qa@example.com'));
    const from = addr('no-reply@example.com');
    const subject = subj('Assunto preservado');

    await sender.send({
      from,
      to: [addr('user@destino.com')],
      subject,
      textBody: 'corpo preservado',
      htmlBody: '<p>html</p>',
    });

    const msg = inner.getSent()[0];
    assert.equal(msg?.from, from);
    assert.equal(msg?.subject, subject);
    assert.equal(msg?.textBody, 'corpo preservado');
    assert.equal(msg?.htmlBody, '<p>html</p>');
  });
});
