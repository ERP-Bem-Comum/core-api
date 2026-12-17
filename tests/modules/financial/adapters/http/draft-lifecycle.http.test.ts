import { describe } from 'node:test';

import { err } from '#src/shared/primitives/result.ts';
import type { FinancialOutbox } from '#src/modules/financial/application/ports/outbox.ts';
import {
  createInMemoryDocumentRepository,
  type DocumentStore,
} from '#src/modules/financial/adapters/persistence/repos/document-repository.in-memory.ts';
import { createInMemoryDocumentIdentityReader } from '#src/modules/financial/adapters/persistence/repos/document-identity-reader.in-memory.ts';
import { createInMemoryOutbox } from '#src/modules/financial/adapters/outbox/outbox.in-memory.ts';
import { draftLifecycleSuite, type DraftLifecycleBackend } from './draft-lifecycle.suite.ts';

const memoryBackend = async (): Promise<DraftLifecycleBackend> => {
  const store: DocumentStore = new Map();
  const inner = createInMemoryOutbox().port;
  let failing = false;
  const outbox: FinancialOutbox = {
    append: async (events) =>
      failing ? Promise.resolve(err('outbox-append-failed')) : inner.append(events),
  };

  return Promise.resolve({
    repo: createInMemoryDocumentRepository(undefined, undefined, outbox, store),
    documentIdentityReader: createInMemoryDocumentIdentityReader(store),
    withFailingWrites: async (run) => {
      failing = true;
      try {
        return await run();
      } finally {
        failing = false;
      }
    },
    close: async () => Promise.resolve(),
  });
};

describe('Ciclo de vida do rascunho — repositório em memória', () => {
  draftLifecycleSuite(memoryBackend);
});
