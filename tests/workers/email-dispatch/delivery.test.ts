import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { err } from '#src/shared/primitives/result.ts';
import { isOk } from '#src/shared/index.ts';
import { runOnce } from '#src/shared/outbox/index.ts';
import type { OutboxRow, RowToProcessed } from '#src/shared/outbox/index.ts';
import { ClockFixed } from '#src/shared/adapters/clock-fixed.ts';
import { InMemoryAuthOutbox } from '#src/modules/auth/adapters/outbox/auth-outbox.in-memory.ts';
import type { OutboxMessage } from '#src/modules/auth/application/ports/outbox.ts';
import { createInMemoryEmailSender } from '#src/modules/notifications/adapters/email/in-memory.ts';
import { parseEmailAddress } from '#src/modules/notifications/public-api/index.ts';
import type { EmailSender } from '#src/modules/notifications/application/ports/email-sender.ts';
import { buildEmailDispatchDelivery } from '#src/workers/email-dispatch/delivery.ts';

const AT = new Date('2026-06-18T12:00:00.000Z');
const clock = ClockFixed(AT);
const CONSUMER_ID = 'notifications-email-dispatch';

const identityRow: RowToProcessed<OutboxRow> = (r) => ({ ok: true, value: r });

const resetMessage = (eventId: string): OutboxMessage => ({
  eventId,
  aggregateId: 'user-1',
  aggregateType: 'User',
  eventType: 'PasswordResetRequested',
  occurredAt: AT,
  payload: JSON.stringify({
    email: 'user@example.com',
    resetUrl: 'https://app.local/reset?token=abc',
    occurredAt: AT.toISOString(),
  }),
});

const buildDelivery = (sender: EmailSender) => {
  const f = parseEmailAddress('no-reply@bemcomum.org');
  if (!f.ok) throw new Error('setup');
  return buildEmailDispatchDelivery({ emailSender: sender, from: f.value });
};

describe('email-dispatch worker (CA1/CA3/CA6)', () => {
  it('sucesso: claim -> envia -> markProcessed (sai do pending)', async () => {
    const outbox = InMemoryAuthOutbox();
    await outbox.port.append([resetMessage('evt-1')]);
    const sender = createInMemoryEmailSender();
    const delivery = buildDelivery(sender);
    const stats = await runOnce<OutboxRow>(
      { outbox, delivery, rowToProcessed: identityRow, clock, tag: '[email-dispatch-test] ' },
      { batchSize: 10, maxAttempts: 5, pollIntervalMs: 1 },
    );
    assert.equal(isOk(stats), true);
    if (stats.ok) assert.equal(stats.value.delivered, 1);
    assert.equal(sender.getSent().length, 1);
    assert.equal(outbox.pendingFor(CONSUMER_ID).length, 0);
  });

  it('falha transitoria: markFailed, segue pendente (attempts incrementado)', async () => {
    const outbox = InMemoryAuthOutbox();
    await outbox.port.append([resetMessage('evt-1')]);
    const failing: EmailSender = {
      send: () => Promise.resolve(err({ tag: 'transport-failed', reason: 'smtp-down' })),
    };
    const delivery = buildDelivery(failing);
    const stats = await runOnce<OutboxRow>(
      { outbox, delivery, rowToProcessed: identityRow, clock, tag: '[email-dispatch-test] ' },
      { batchSize: 10, maxAttempts: 3, pollIntervalMs: 1 },
    );
    assert.equal(isOk(stats), true);
    if (stats.ok) assert.equal(stats.value.failed, 1);
    const pending = outbox.pendingFor(CONSUMER_ID);
    assert.equal(pending.length, 1);
    assert.equal(pending[0]?.attempts, 1);
  });

  it('falha persistente: ao atingir maxAttempts -> moveToDeadLetter (sai do pending)', async () => {
    const outbox = InMemoryAuthOutbox();
    await outbox.port.append([resetMessage('evt-1')]);
    outbox.setAttempts(CONSUMER_ID, 'evt-1', 2);
    const failing: EmailSender = {
      send: () => Promise.resolve(err({ tag: 'transport-failed', reason: 'smtp-down' })),
    };
    const delivery = buildDelivery(failing);
    const stats = await runOnce<OutboxRow>(
      { outbox, delivery, rowToProcessed: identityRow, clock, tag: '[email-dispatch-test] ' },
      { batchSize: 10, maxAttempts: 3, pollIntervalMs: 1 },
    );
    assert.equal(isOk(stats), true);
    if (stats.ok) assert.equal(stats.value.movedToDeadLetter, 1);
    assert.equal(outbox.pendingFor(CONSUMER_ID).length, 0);
  });
});
