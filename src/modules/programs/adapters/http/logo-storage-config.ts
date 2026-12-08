import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type { LogoS3Config } from '../storage/logo-storage.s3.ts';

type Env = Readonly<Record<string, string | undefined>>;

const ENDPOINT_VAR = 'PROGRAMS_LOGO_S3_ENDPOINT';
const BUCKET_VAR = 'PROGRAMS_LOGO_S3_BUCKET';
const REGION_VAR = 'PROGRAMS_LOGO_S3_REGION';
const KEY_VAR = 'PROGRAMS_LOGO_S3_ACCESS_KEY_ID';
const SECRET_VAR = 'PROGRAMS_LOGO_S3_SECRET_ACCESS_KEY';
const FORCE_PATH_STYLE_VAR = 'PROGRAMS_LOGO_S3_FORCE_PATH_STYLE';

const present = (v: string | undefined): v is string => v !== undefined && v.length > 0;

const missingError = (vars: readonly string[]): string =>
  `programs: storage de logo nao configurado — defina ${vars.join(' e ')}. ` +
  `Obrigatorio em TODO ambiente (ADR-0068): sem isso o logo enviado pelo usuario seria aceito e ` +
  `perdido no proximo restart.`;

const xorError = (defined: string, absent: string): string =>
  `programs: credencial de storage de logo pela metade — ${defined} definida sem ${absent}. ` +
  `Defina as duas, ou NENHUMA para autenticar pelo IAM Role da task (provider chain).`;

export const readProgramsLogoConfig = (env: Env): Result<LogoS3Config, readonly string[]> => {
  const endpoint = env[ENDPOINT_VAR];
  const bucket = env[BUCKET_VAR];

  if (!present(endpoint) || !present(bucket)) {
    const missing = [
      ...(present(endpoint) ? [] : [ENDPOINT_VAR]),
      ...(present(bucket) ? [] : [BUCKET_VAR]),
    ];
    return err([missingError(missing)]);
  }

  const accessKeyId = env[KEY_VAR];
  const secretAccessKey = env[SECRET_VAR];
  const hasKey = present(accessKeyId);
  const hasSecret = present(secretAccessKey);

  if (hasKey !== hasSecret) {
    return err([hasKey ? xorError(KEY_VAR, SECRET_VAR) : xorError(SECRET_VAR, KEY_VAR)]);
  }

  const credentialFields: Readonly<{ accessKeyId?: string; secretAccessKey?: string }> =
    hasKey && hasSecret ? { accessKeyId, secretAccessKey } : {};

  return ok({
    endpoint,
    region: env[REGION_VAR] ?? 'us-east-1',
    ...credentialFields,
    bucket,
    forcePathStyle: env[FORCE_PATH_STYLE_VAR] !== 'false',
  });
};
