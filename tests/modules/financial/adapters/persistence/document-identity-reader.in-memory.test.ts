import { describe } from 'node:test';

import { documentIdentityReaderContract } from './document-identity-reader.suite.ts';
import {
  createInMemoryDocumentRepository,
  type DocumentStore,
} from '#src/modules/financial/adapters/persistence/repos/document-repository.in-memory.ts';
import { createInMemoryDocumentIdentityReader } from '#src/modules/financial/adapters/persistence/repos/document-identity-reader.in-memory.ts';

describe('financial/adapters/persistence/document-identity-reader — in-memory', () => {
  documentIdentityReaderContract(() => {
    const store: DocumentStore = new Map();
    return {
      reader: createInMemoryDocumentIdentityReader(store),
      repo: createInMemoryDocumentRepository(undefined, undefined, undefined, store),
    };
  });
});
