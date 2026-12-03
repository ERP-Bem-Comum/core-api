import type { Result } from '#src/shared/primitives/result.ts';

export type ProfilePhotoStorageError = 'photo-storage-unavailable';

export type ProfilePhotoDownloadError = 'photo-object-missing' | ProfilePhotoStorageError;

export type UploadPhotoInput = Readonly<{
  key: string;
  bytes: Uint8Array;
  mimeType: string;
}>;

export type DownloadedPhoto = Readonly<{ bytes: Uint8Array; contentType: string }>;

export type ProfilePhotoStorage = Readonly<{
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  upload: (input: UploadPhotoInput) => Promise<Result<void, ProfilePhotoStorageError>>;
  remove: (key: string) => Promise<Result<void, ProfilePhotoStorageError>>;
  download: (key: string) => Promise<Result<DownloadedPhoto, ProfilePhotoDownloadError>>;
}>;
