import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import type { OutboxRow } from '#src/shared/outbox/index.ts';
import { createEmailEventDelivery } from '#src/modules/notifications/public-api/index.ts';
import { parseEmailAddress } from '#src/modules/notifications/public-api/index.ts';
import { createInMemoryEmailSender } from '#src/modules/notifications/adapters/email/in-memory.ts';

const AT = new Date('2026-06-18T12:00:00.000Z');

const from = () => {
  const f = parseEmailAddress('no-reply@bemcomum.org');
  if (!f.ok) throw new Error('setup');
  return f.value;
};

const collaboratorInvitedRow = (over?: Partial<OutboxRow>): OutboxRow => ({
  eventId: 'evt-1',
  aggregateId: 'collab-1',
  aggregateType: 'Collaborator',
  eventType: 'CollaboratorInvited',
  schemaVersion: 1,
  occurredAt: AT,
  enqueuedAt: AT,
  processedAt: null,
  attempts: 0,
  payload: JSON.stringify({
    email: 'colaborador@example.com',
    autocadastroUrl: 'https://app.local/autocadastro?token=abc',
    recipientName: 'Fulano <script>',
    occurredAt: AT.toISOString(),
  }),
  ...over,
});

const passwordResetRow = (): OutboxRow => ({
  eventId: 'evt-2',
  aggregateId: 'user-1',
  aggregateType: 'User',
  eventType: 'PasswordResetRequested',
  schemaVersion: 1,
  occurredAt: AT,
  enqueuedAt: AT,
  processedAt: null,
  attempts: 0,
  payload: JSON.stringify({
    email: 'user@example.com',
    resetUrl: 'https://app.local/reset?token=abc',
    occurredAt: AT.toISOString(),
  }),
});

describe('createEmailEventDelivery multi-fonte (CA4/CA7)', () => {
  it('CA4 — CollaboratorInvited: monta o e-mail de autocadastro e envia', async () => {
    const sender = createInMemoryEmailSender();
    const delivery = createEmailEventDelivery({ emailSender: sender, from: from() });
    const r = await delivery.deliver(collaboratorInvitedRow());
    assert.equal(r.ok, true);
    const sent = sender.getSent();
    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.textBody.includes('https://app.local/autocadastro?token=abc'), true);
    assert.equal(sent[0]?.subject, 'Bem Comum - Complete seu Cadastro de Colaborador');
    const html = sent[0]?.htmlBody;
    assert.notEqual(html, undefined);
    if (html !== undefined) {
      assert.equal(html.includes('<script>'), false);
      assert.equal(html.includes('Fulano &lt;script&gt;'), true);
      assert.equal(html.includes('<table'), true);
      assert.equal(html.includes('style="'), true);
      assert.equal(html.includes('#33609C'), true);
      assert.equal(html.includes('https://app.local/images/logo-bem-comum-email.png'), true);
      assert.equal(html.includes('Completar meu cadastro'), true);
      assert.equal(html.includes('Ol&aacute;'), true);
      assert.equal(html.includes('href="https://app.local/autocadastro?token=abc"'), true);
    }
  });

  it('logo degrada p/ texto quando o autocadastroUrl e malformado (sem throw)', async () => {
    const sender = createInMemoryEmailSender();
    const delivery = createEmailEventDelivery({ emailSender: sender, from: from() });
    const r = await delivery.deliver(
      collaboratorInvitedRow({
        payload: JSON.stringify({
          email: 'colaborador@example.com',
          autocadastroUrl: 'nao-e-uma-url',
          recipientName: 'Fulano',
          occurredAt: AT.toISOString(),
        }),
      }),
    );
    assert.equal(r.ok, true);
    const html = sender.getSent()[0]?.htmlBody ?? '';
    assert.equal(html.includes('<img'), false);
    assert.equal(html.includes('Bem Comum'), true);
  });

  it('nome com aspas nao escapa do atributo HTML (anti-XSS em contexto de atributo)', async () => {
    const sender = createInMemoryEmailSender();
    const delivery = createEmailEventDelivery({ emailSender: sender, from: from() });
    const r = await delivery.deliver(
      collaboratorInvitedRow({
        payload: JSON.stringify({
          email: 'colaborador@example.com',
          autocadastroUrl: 'https://app.local/autocadastro?token=abc',
          recipientName: 'Fulano" onmouseover="alert(1)',
          occurredAt: AT.toISOString(),
        }),
      }),
    );
    assert.equal(r.ok, true);
    const html = sender.getSent()[0]?.htmlBody ?? '';
    assert.equal(html.includes('Fulano&quot;'), true);
    assert.equal(html.includes('Fulano" onmouseover'), false);
  });

  it('CA7 — a MESMA delivery continua entregando PasswordResetRequested (auth_outbox)', async () => {
    const sender = createInMemoryEmailSender();
    const delivery = createEmailEventDelivery({ emailSender: sender, from: from() });
    const r = await delivery.deliver(passwordResetRow());
    assert.equal(r.ok, true);
    assert.equal(sender.getSent().length, 1);
  });

  it('CA3 — payload de CollaboratorInvited corrupto -> erro tratavel (sem throw)', async () => {
    const sender = createInMemoryEmailSender();
    const delivery = createEmailEventDelivery({ emailSender: sender, from: from() });
    const r = await delivery.deliver(collaboratorInvitedRow({ payload: 'corrupt{' }));
    assert.equal(r.ok, false);
    assert.equal(sender.getSent().length, 0);
  });
});
