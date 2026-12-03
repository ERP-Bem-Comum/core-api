import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { echoEnvValue } from '../../../../shared/runtime/env-echo.ts';
import {
  createBucketName,
  type BucketName,
  type BucketNameError,
} from '../../application/ports/document-storage.types.ts';

export type S3StorageConfig = Readonly<{
  endpoint: string;
  region: string;
  bucket: BucketName;
  /** Ausente quando SDK deve resolver via provider chain (IAM Role ECS/IMDS — prod AWS). */
  accessKeyId?: string;
  /** Ausente quando SDK deve resolver via provider chain (IAM Role ECS/IMDS — prod AWS). */
  secretAccessKey?: string;
  forcePathStyle: boolean;
  /** Opt-in para Magalu Cloud (proximo ticket). Default undefined / false. */
  disableChunkedEncoding?: boolean;
}>;

export type AwsS3ConfigInput = Readonly<{
  region: string;
  bucket: BucketName;
  /** Ausente quando SDK deve resolver via provider chain (IAM Role ECS/IMDS — prod AWS). */
  accessKeyId?: string;
  /** Ausente quando SDK deve resolver via provider chain (IAM Role ECS/IMDS — prod AWS). */
  secretAccessKey?: string;
  endpoint?: string;
  forcePathStyle?: boolean;
}>;

export type AwsS3EnvError =
  | Readonly<{ tag: 'missing-env'; field: string }>
  | Readonly<{ tag: 'invalid-bucket'; raw: string; error: BucketNameError }>;

export const describeAwsS3EnvError = (error: AwsS3EnvError): string =>
  error.tag === 'missing-env'
    ? `s3-storage: ${error.field} nao configurada — obrigatoria em todo ambiente`
    : `s3-storage: S3_BUCKET com valor invalido "${echoEnvValue(error.raw)}" (${error.error})`;

const LOCAL_HOST_PATTERN = /(?:localhost|127\.0\.0\.1|0\.0\.0\.0)/;

const inferForcePathStyle = (endpoint: string | undefined): boolean => {
  if (endpoint === undefined) return false;
  return LOCAL_HOST_PATTERN.test(endpoint);
};

const defaultEndpoint = (region: string): string => `https://s3.${region}.amazonaws.com`;

export const awsS3Config = (input: AwsS3ConfigInput): S3StorageConfig => {
  const endpoint = input.endpoint ?? defaultEndpoint(input.region);
  const forcePathStyle = input.forcePathStyle ?? inferForcePathStyle(input.endpoint);
  const base: S3StorageConfig = {
    endpoint,
    region: input.region,
    bucket: input.bucket,
    forcePathStyle,
  };
  if (input.accessKeyId !== undefined && input.secretAccessKey !== undefined) {
    return { ...base, accessKeyId: input.accessKeyId, secretAccessKey: input.secretAccessKey };
  }
  return base;
};

const ALWAYS_REQUIRED = ['S3_REGION', 'S3_BUCKET'] as const;

const isPresent = (v: string | undefined): v is string => v !== undefined && v !== '';

export const parseAwsS3Env = (
  env: Readonly<NodeJS.ProcessEnv>,
): Result<S3StorageConfig, AwsS3EnvError> => {
  for (const field of ALWAYS_REQUIRED) {
    if (!isPresent(env[field])) {
      return err({ tag: 'missing-env', field });
    }
  }

  const rawKey = env['S3_ACCESS_KEY_ID'];
  const rawSecret = env['S3_SECRET_ACCESS_KEY'];

  if (isPresent(rawKey) && !isPresent(rawSecret)) {
    return err({ tag: 'missing-env', field: 'S3_SECRET_ACCESS_KEY' });
  }
  if (!isPresent(rawKey) && isPresent(rawSecret)) {
    return err({ tag: 'missing-env', field: 'S3_ACCESS_KEY_ID' });
  }

  const bucketRaw = env['S3_BUCKET'] ?? '';
  const bucketR = createBucketName(bucketRaw);
  if (!bucketR.ok) {
    return err({ tag: 'invalid-bucket', raw: bucketRaw, error: bucketR.error });
  }

  const endpointEnv = env['S3_ENDPOINT'];
  const forcePathStyleEnv = env['S3_FORCE_PATH_STYLE'];

  const credentialInput: Pick<AwsS3ConfigInput, 'accessKeyId' | 'secretAccessKey'> =
    isPresent(rawKey) && isPresent(rawSecret)
      ? { accessKeyId: rawKey, secretAccessKey: rawSecret }
      : {};

  const baseInput: AwsS3ConfigInput = {
    region: env['S3_REGION'] ?? '',
    bucket: bucketR.value,
    ...credentialInput,
  };

  const withEndpoint: AwsS3ConfigInput =
    endpointEnv !== undefined && endpointEnv !== ''
      ? { ...baseInput, endpoint: endpointEnv }
      : baseInput;

  const withForce: AwsS3ConfigInput =
    forcePathStyleEnv !== undefined && forcePathStyleEnv !== ''
      ? { ...withEndpoint, forcePathStyle: forcePathStyleEnv === 'true' }
      : withEndpoint;

  return ok(awsS3Config(withForce));
};
