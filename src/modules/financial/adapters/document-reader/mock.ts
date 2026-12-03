import { ok, err } from '../../../../shared/primitives/result.ts';
import type { DocumentReaderPort } from '../../application/ports/document-reader.ts';
import type { DocumentReaderResult } from '../../domain/document-reader/types.ts';
import type { DocumentReaderError } from '../../domain/document-reader/errors.ts';

export type MockReaderSeed =
  | Readonly<{ result: DocumentReaderResult }>
  | Readonly<{ error: DocumentReaderError }>;

export const createMockDocumentReader = (seed: MockReaderSeed): DocumentReaderPort => ({
  read: async () => ('result' in seed ? ok(seed.result) : err(seed.error)),
});
