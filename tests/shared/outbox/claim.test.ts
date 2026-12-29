import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { pendingClaims } from '#src/shared/outbox/claim.ts';
import type { ConsumerProgress } from '#src/shared/outbox/consumer-progress.ts';

const NOW = new Date('2026-08-21T10:00:00.000Z');

const progress = (eventId: string, patch: Partial<ConsumerProgress> = {}): ConsumerProgress => ({
  consumerId: 'consumer',
  eventId,
  processedAt: null,
  attempts: 0,
  lastError: null,
  deadLetteredAt: null,
  ...patch,
});

const claimed = (...ids: readonly string[]) =>
  ids.map((eventId) => ({ eventId, attempts: 99, payload: `payload-${eventId}` }));

const byEvent = (...rows: readonly ConsumerProgress[]) =>
  new Map(rows.map((row) => [row.eventId, row]));

describe('pendingClaims — o progresso lido depois da trava decide o que ainda se entrega', () => {
  it('descarta o evento que outra instância do mesmo consumidor concluiu antes da trava', () => {
    const rows = pendingClaims(
      claimed('a', 'b'),
      byEvent(progress('a', { processedAt: NOW }), progress('b')),
    );
    assert.deepEqual(
      rows.map((r) => r.eventId),
      ['b'],
    );
  });

  it('descarta o evento de que este consumidor já desistiu', () => {
    const rows = pendingClaims(claimed('a'), byEvent(progress('a', { deadLetteredAt: NOW })));
    assert.deepEqual(rows, []);
  });

  it('mantém a ordem e o conteúdo, com as tentativas deste consumidor e não as da linha', () => {
    const rows = pendingClaims(claimed('c', 'a', 'b'), byEvent(progress('a', { attempts: 2 })));
    assert.deepEqual(rows, [
      { eventId: 'c', attempts: 0, payload: 'payload-c' },
      { eventId: 'a', attempts: 2, payload: 'payload-a' },
      { eventId: 'b', attempts: 0, payload: 'payload-b' },
    ]);
  });
});
