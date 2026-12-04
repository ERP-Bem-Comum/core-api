import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { echoEnvValue } from '../../../../shared/runtime/env-echo.ts';

export type VanS3ConfigError =
  | Readonly<{ tag: 'missing-env'; field: string }>
  | Readonly<{ tag: 'invalid-prefix'; field: string; raw: string }>
  | Readonly<{ tag: 'invalid-env'; field: string; raw: string }>;

export const describeVanS3ConfigError = (error: VanS3ConfigError): string =>
  error.tag === 'missing-env'
    ? `van-storage: ${error.field} nao configurada — obrigatoria em todo ambiente`
    : `van-storage: ${error.field} com valor invalido "${echoEnvValue(error.raw)}"`;

export type VanPrefixes = Readonly<{
  outbound: string;
  processed: string;
  failed: string;
  returns: string;
  status: string;
  sandbox: string;
}>;

export type VanS3Config = Readonly<{
  bucket: string;
  region: string;
  endpoint?: string;
  forcePathStyle: boolean;
  credentials?: Readonly<{ accessKeyId: string; secretAccessKey: string }>;
  prefixes: VanPrefixes;
}>;

const DEFAULT_PREFIXES: VanPrefixes = {
  outbound: 'saida/',
  processed: 'processados/',
  failed: 'falhas/',
  returns: 'retorno/',
  status: 'status/',
  sandbox: 'sandbox/',
};

const LOCAL_HOST = /localhost|127\.0\.0\.1|0\.0\.0\.0/;

const FORCE_PATH_STYLE_VAR = 'VAN_S3_FORCE_PATH_STYLE';

const isPresent = (v: string | undefined): v is string => v !== undefined && v !== '';

const readBoolean = (raw: string): boolean | undefined => {
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return undefined;
};

const resolveForcePathStyle = (
  raw: string | undefined,
  endpoint: string | undefined,
): Result<boolean, VanS3ConfigError> => {
  if (!isPresent(raw)) return ok(isPresent(endpoint) ? LOCAL_HOST.test(endpoint) : false);
  const explicit = readBoolean(raw);
  if (explicit === undefined) {
    return err({ tag: 'invalid-env', field: FORCE_PATH_STYLE_VAR, raw });
  }
  return ok(explicit);
};

const normalizePrefix = (
  raw: string | undefined,
  fallback: string,
  field: string,
): Result<string, VanS3ConfigError> => {
  if (!isPresent(raw)) return ok(fallback);
  if (raw.startsWith('/')) return err({ tag: 'invalid-prefix', field, raw });
  return ok(raw.endsWith('/') ? raw : `${raw}/`);
};

export const parseVanS3Env = (
  env: Readonly<NodeJS.ProcessEnv>,
): Result<VanS3Config, VanS3ConfigError> => {
  for (const field of ['VAN_S3_REGION', 'VAN_S3_BUCKET'] as const) {
    if (!isPresent(env[field])) return err({ tag: 'missing-env', field });
  }

  const rawKey = env['VAN_S3_ACCESS_KEY_ID'];
  const rawSecret = env['VAN_S3_SECRET_ACCESS_KEY'];
  if (isPresent(rawKey) && !isPresent(rawSecret)) {
    return err({ tag: 'missing-env', field: 'VAN_S3_SECRET_ACCESS_KEY' });
  }
  if (!isPresent(rawKey) && isPresent(rawSecret)) {
    return err({ tag: 'missing-env', field: 'VAN_S3_ACCESS_KEY_ID' });
  }

  const entries: readonly (readonly [keyof VanPrefixes, string])[] = [
    ['outbound', 'VAN_S3_PREFIX_OUTBOUND'],
    ['processed', 'VAN_S3_PREFIX_PROCESSED'],
    ['failed', 'VAN_S3_PREFIX_FAILED'],
    ['returns', 'VAN_S3_PREFIX_RETURNS'],
    ['status', 'VAN_S3_PREFIX_STATUS'],
    ['sandbox', 'VAN_S3_PREFIX_SANDBOX'],
  ];

  const prefixes: Record<string, string> = {};
  for (const [key, field] of entries) {
    const resolved = normalizePrefix(env[field], DEFAULT_PREFIXES[key], field);
    if (!resolved.ok) return resolved;
    prefixes[key] = resolved.value;
  }

  const endpoint = env['VAN_S3_ENDPOINT'];
  const region = env['VAN_S3_REGION'] ?? '';

  const forcePathStyle = resolveForcePathStyle(env[FORCE_PATH_STYLE_VAR], endpoint);
  if (!forcePathStyle.ok) return forcePathStyle;

  return ok({
    bucket: env['VAN_S3_BUCKET'] ?? '',
    region,
    ...(isPresent(endpoint) ? { endpoint } : {}),
    forcePathStyle: forcePathStyle.value,
    ...(isPresent(rawKey) && isPresent(rawSecret)
      ? { credentials: { accessKeyId: rawKey, secretAccessKey: rawSecret } }
      : {}),
    prefixes: prefixes as unknown as VanPrefixes,
  });
};
