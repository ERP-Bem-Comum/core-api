import type { Result } from '../../../../shared/primitives/result.ts';
import type { SourceFileRef } from '../../domain/document/source-file-ref.ts';
import type { DocumentId } from '../../domain/shared/document-id.ts';

export type SourceFileUploadInput = Readonly<{
  documentId: DocumentId;
  bytes: Uint8Array;
  mimeType: string;
  fileName: string;
}>;

export type SourceFileStorageError = 'source-file-upload-failed' | 'source-file-download-failed';

export type SourceFileDownload = Readonly<{ bytes: Uint8Array; mimeType: string }>;

export type SourceFileStoragePort = Readonly<{
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- bytes: Uint8Array sem variant readonly no TS 6
  upload: (input: SourceFileUploadInput) => Promise<Result<SourceFileRef, SourceFileStorageError>>;
  remove: (ref: SourceFileRef) => Promise<Result<void, SourceFileStorageError>>;
  download: (ref: SourceFileRef) => Promise<Result<SourceFileDownload, SourceFileStorageError>>;
}>;
