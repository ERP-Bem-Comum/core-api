import { describe } from 'node:test';

import { documentRepositoryContract } from './document-repository.suite.ts';
import { createInMemoryDocumentRepository } from '#src/modules/financial/adapters/persistence/repos/document-repository.in-memory.ts';

describe('financial/adapters/persistence/document-repository — in-memory', () => {
  documentRepositoryContract(() => createInMemoryDocumentRepository());
});
