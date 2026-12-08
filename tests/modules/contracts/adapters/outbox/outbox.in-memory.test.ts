import { InMemoryOutbox } from '#src/modules/contracts/adapters/outbox/outbox.in-memory.ts';
import { runOutboxContract } from '../../application/ports/outbox.contract.ts';

const CONSUMER_ID = 'outbox-contract-test';

runOutboxContract('InMemory', {
  make: async () => {
    await Promise.resolve();
    const outbox = InMemoryOutbox();
    return {
      port: outbox.port,
      helpers: {
        all: outbox.all,
        pending: () => outbox.pendingFor(CONSUMER_ID),
        markProcessed: (eventId) => {
          outbox.markProcessedSync(CONSUMER_ID, eventId);
        },
      },
    };
  },
});
