import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import {
  createBucketName,
  type BucketName,
  type BucketNameError,
} from '../../application/ports/document-storage.types.ts';
import type { S3StorageConfig } from './s3-config-aws.ts';

export type MagaluRegion = 'br-ne1' | 'br-se1';

export type MagaluCloudConfigInput = Readonly<{
  region: MagaluRegion;
  bucket: BucketName;
  accessKeyId: string;
  secretAccessKey: string;
}>;

export type MagaluCloudEnvError =
  | Readonly<{ tag: 'missing-env'; field: string }>
  | Readonly<{ tag: 'invalid-region'; raw: string }>
  | Readonly<{ tag: 'invalid-bucket'; raw: string; error: BucketNameError }>;

const ENDPOINTS: Readonly<Record<MagaluRegion, string>> = {
  'br-ne1': 'https://br-ne1.magaluobjects.com',
  'br-se1': 'https://br-se1.magaluobjects.com',
};

const DEFAULT_REGION: MagaluRegion = 'br-ne1';

const isMagaluRegion = (raw: string): raw is MagaluRegion => raw === 'br-ne1' || raw === 'br-se1';

export const magaluCloudConfig = (input: MagaluCloudConfigInput): S3StorageConfig => ({
  endpoint: ENDPOINTS[input.region],
  region: input.region,
  bucket: input.bucket,
  accessKeyId: input.accessKeyId,
  secretAccessKey: input.secretAccessKey,
  forcePathStyle: true,
  disableChunkedEncoding: true,
});

const REQUIRED_FIELDS = [
  'MAGALU_BUCKET',
  'MAGALU_ACCESS_KEY_ID',
  'MAGALU_SECRET_ACCESS_KEY',
] as const;

export const parseMagaluCloudEnv = (
  env: Readonly<NodeJS.ProcessEnv>,
): Result<S3StorageConfig, MagaluCloudEnvError> => {
  for (const field of REQUIRED_FIELDS) {
    const v = env[field];
    if (v === undefined || v === '') {
      return err({ tag: 'missing-env', field });
    }
  }

  const regionRaw = env['MAGALU_REGION'];
  let region: MagaluRegion = DEFAULT_REGION;
  if (regionRaw !== undefined && regionRaw !== '') {
    if (!isMagaluRegion(regionRaw)) {
      return err({ tag: 'invalid-region', raw: regionRaw });
    }
    region = regionRaw;
  }

  const bucketRaw = env['MAGALU_BUCKET'] ?? '';
  const bucketR = createBucketName(bucketRaw);
  if (!bucketR.ok) {
    return err({ tag: 'invalid-bucket', raw: bucketRaw, error: bucketR.error });
  }

  return ok(
    magaluCloudConfig({
      region,
      bucket: bucketR.value,
      accessKeyId: env['MAGALU_ACCESS_KEY_ID'] ?? '',
      secretAccessKey: env['MAGALU_SECRET_ACCESS_KEY'] ?? '',
    }),
  );
};
