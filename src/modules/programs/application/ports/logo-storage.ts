import type { Result } from '#src/shared/primitives/result.ts';

export type LogoStorageError = 'logo-storage-unavailable';

export type LogoDownloadError = 'logo-object-missing' | LogoStorageError;

export type UploadLogoInput = Readonly<{
  key: string;
  bytes: Uint8Array;
  mimeType: string;
}>;

export type DownloadedLogo = Readonly<{ bytes: Uint8Array; contentType: string }>;

export type LogoStorage = Readonly<{
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  upload: (input: UploadLogoInput) => Promise<Result<void, LogoStorageError>>;
  remove: (key: string) => Promise<Result<void, LogoStorageError>>;
  download: (key: string) => Promise<Result<DownloadedLogo, LogoDownloadError>>;
}>;
