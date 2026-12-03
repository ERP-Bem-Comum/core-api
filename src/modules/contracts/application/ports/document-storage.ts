import type { Result } from '../../../../shared/primitives/result.ts';
import type { BucketName, StorageKey, StorageRef } from './document-storage.types.ts';

export type StorageObjectId = Readonly<{
  bucket: BucketName;
  key: StorageKey;
}>;

export type StorageContent = Readonly<{
  bytes: Buffer;
  contentType: string;
}>;

export type DocumentStorageError =
  | 'storage-upload-failed'
  | 'storage-not-found'
  | 'storage-integrity-mismatch'
  | 'storage-invalid-ttl'
  | 'storage-unavailable'
  | 'storage-permission-denied';

export type UploadInput = Readonly<{
  bucket: BucketName;
  key: StorageKey;
  bytes: Uint8Array;
  mimeType: string;
  expectedSha256?: string;
}>;

export type DocumentStorage = Readonly<{
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  upload: (input: UploadInput) => Promise<Result<StorageRef, DocumentStorageError>>;
  download: (ref: StorageRef) => Promise<Result<Uint8Array, DocumentStorageError>>;
  getContent: (id: StorageObjectId) => Promise<Result<StorageContent, DocumentStorageError>>;
  exists: (ref: StorageRef) => Promise<Result<boolean, DocumentStorageError>>;
  signedUrl: (ref: StorageRef, ttlSeconds: number) => Promise<Result<URL, DocumentStorageError>>;
}>;
