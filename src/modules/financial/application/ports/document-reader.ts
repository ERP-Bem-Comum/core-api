import type { Result } from '../../../../shared/primitives/result.ts';
import type { DocumentReaderResult } from '../../domain/document-reader/types.ts';
import type { DocumentReaderError } from '../../domain/document-reader/errors.ts';

export type DocumentReaderInput = Readonly<{
  bytes: Uint8Array;
  declaredMime?: string;
}>;

export type DocumentReaderPort = Readonly<{
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  read: (input: DocumentReaderInput) => Promise<Result<DocumentReaderResult, DocumentReaderError>>;
}>;
