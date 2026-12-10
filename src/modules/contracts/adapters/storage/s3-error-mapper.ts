import type { DocumentStorageError } from '../../application/ports/document-storage.ts';

const NOT_FOUND_NAMES = new Set(['NoSuchKey', 'NotFound']);

const PERMISSION_NAMES = new Set(['AccessDenied', 'InvalidAccessKeyId', 'SignatureDoesNotMatch']);

const INTEGRITY_NAMES = new Set(['BadDigest', 'InvalidDigest', 'XAmzContentSHA256Mismatch']);

const NETWORK_NAMES = new Set(['NetworkingError']);

const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);

export const mapS3Error = (caught: unknown): DocumentStorageError => {
  if (!(caught instanceof Error)) {
    return 'storage-upload-failed';
  }

  const name = caught.name;
  if (NOT_FOUND_NAMES.has(name)) return 'storage-not-found';
  if (PERMISSION_NAMES.has(name)) return 'storage-permission-denied';
  if (INTEGRITY_NAMES.has(name)) return 'storage-integrity-mismatch';
  if (NETWORK_NAMES.has(name)) return 'storage-unavailable';

  const code = (caught as NodeJS.ErrnoException).code;
  if (typeof code === 'string' && NETWORK_CODES.has(code)) {
    return 'storage-unavailable';
  }

  return 'storage-upload-failed';
};
