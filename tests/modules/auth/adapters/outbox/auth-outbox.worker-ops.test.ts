import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isOk } from '#src/shared/index.ts';
import { InMemoryAuthOutbox } from '#src/modules/auth/adapters/outbox/auth-outbox.in-memory.ts';
import type { OutboxMessage } from '#src/modules/auth/application/ports/outbox.ts';

const AT = new Date('2026-06-18T12:00:00.000Z');
const CONSUMER_ID = 'auth-outbox-worker-ops-test';

const mkMessage = (over: Partial<OutboxMessage> = {}): OutboxMessage => ({
  eventId: over.eventId ?? 'evt-1',
  aggregateId: over.aggregateId ?? 'user-1',
  aggregateType: over.aggregateType ?? 'User',
  eventType: over.eventType ?? 'PasswordResetRequested',
  occurredAt: over.occurredAt ?? AT,
  payload: over.payload ?? JSON.stringify({ email: 'a@b.com', resetUrl: 'https://x/y' }),
});

describe('auth_outbox InMemory — helpers do worker (CA1)', () => {
  it('findPendingForUpdate retorna apenas rows pendentes, ordenadas por occurredAt', async () => {
    const outbox = InMemoryAuthOutbox();
    await outbox.port.append([
      mkMessage({ eventId: 'evt-2', occurredAt: new Date('2026-06-18T12:00:02.000Z') }),
      mkMessage({ eventId: 'evt-1', occurredAt: new Date('2026-06-18T12:00:01.000Z') }),
    ]);
    const pending = await outbox.findPendingForUpdate(CONSUMER_ID, 10);
    assert.equal(isOk(pending), true);
    if (pending.ok) {
      assert.equal(pending.value.length, 2);
      assert.equal(pending.value[0]?.eventId, 'evt-1');
    }
  });

  it('markProcessed retira a row do pending pool (idempotente)', async () => {
    const outbox = InMemoryAuthOutbox();
    await outbox.port.append([mkMessage({ eventId: 'evt-1' })]);
    const r1 = await outbox.markProcessed(CONSUMER_ID, 'evt-1', AT);
    const r2 = await outbox.markProcessed(CONSUMER_ID, 'evt-1', AT);
    assert.equal(isOk(r1), true);
    assert.equal(isOk(r2), true);
    assert.equal(outbox.pendingFor(CONSUMER_ID).length, 0);
    assert.equal(outbox.all().length, 1);
  });

  it('markFailed incrementa attempts e mantem a row pendente', async () => {
    const outbox = InMemoryAuthOutbox();
    await outbox.port.append([mkMessage({ eventId: 'evt-1' })]);
    const r = await outbox.markFailed(CONSUMER_ID, 'evt-1', {
      now: AT,
      errorTag: 'DeliveryUnavailable',
      attempt: 1,
    });
    assert.equal(isOk(r), true);
    const pending = outbox.pendingFor(CONSUMER_ID);
    assert.equal(pending.length, 1);
    assert.equal(pending[0]?.attempts, 1);
  });

  it('moveToDeadLetter retira a row do pending pool (audit preservado, sem tabela DLQ)', async () => {
    const outbox = InMemoryAuthOutbox();
    await outbox.port.append([mkMessage({ eventId: 'evt-1' })]);
    const r = await outbox.moveToDeadLetter(
      CONSUMER_ID,
      'evt-1',
      AT,
      'delivery-error: DeliveryUnavailable',
    );
    assert.equal(isOk(r), true);
    assert.equal(outbox.pendingFor(CONSUMER_ID).length, 0);
  });

  it('withPendingBatch entrega rows + ops na mesma sessao; markProcessed remove do pending', async () => {
    const outbox = InMemoryAuthOutbox();
    await outbox.port.append([mkMessage({ eventId: 'evt-1' }), mkMessage({ eventId: 'evt-2' })]);
    const r = await outbox.withPendingBatch(CONSUMER_ID, 10, async (rows, ops) => {
      for (const row of rows) await ops.markProcessed(row.eventId, AT);
      return rows.length;
    });
    assert.equal(isOk(r), true);
    if (r.ok) assert.equal(r.value, 2);
    assert.equal(outbox.pendingFor(CONSUMER_ID).length, 0);
  });
});
