export const DOCUMENT_READER_ERRORS = [
  'scanned-unsupported',
  'unsupported-pdf-structure',
  'decompression-limit-exceeded',
  'source-too-large',
  'empty-input',
  'malformed-document',
] as const;

export type DocumentReaderError = (typeof DOCUMENT_READER_ERRORS)[number];
