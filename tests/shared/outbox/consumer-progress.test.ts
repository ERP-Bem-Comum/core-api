import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import {
  isPendingForConsumer,
  type ConsumerProgress,
} from '#src/shared/outbox/consumer-progress.ts';

const CONSUMER = 'financial-supplier-view';
const EVENT = '11111111-1111-4111-8111-111111111111';

const progress = (patch: Partial<ConsumerProgress> = {}): ConsumerProgress => ({
  consumerId: CONSUMER,
  eventId: EVENT,
  processedAt: null,
  attempts: 0,
  lastError: null,
  deadLetteredAt: null,
  ...patch,
});

describe('isPendingForConsumer — pendência é por consumidor, não da linha', () => {
  it('evento nunca visto por este consumidor está pendente', () => {
    assert.equal(isPendingForConsumer(undefined), true);
  });

  it('evento que este consumidor tentou e falhou segue pendente', () => {
    assert.equal(
      isPendingForConsumer(progress({ attempts: 2, lastError: 'DeliveryUnavailable' })),
      true,
    );
  });

  it('evento já processado por este consumidor não é reentregue', () => {
    assert.equal(isPendingForConsumer(progress({ processedAt: new Date() })), false);
  });

  it('evento dead-lettered por este consumidor não é reentregue', () => {
    assert.equal(
      isPendingForConsumer(progress({ deadLetteredAt: new Date(), attempts: 5 })),
      false,
    );
  });

  it('`attempts` alto, sozinho, NÃO barra a entrega', () => {
    assert.equal(isPendingForConsumer(progress({ attempts: 999 })), true);
  });
});
