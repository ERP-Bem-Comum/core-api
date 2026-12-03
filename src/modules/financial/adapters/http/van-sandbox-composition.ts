import process from 'node:process';

import { createS3VanStorage } from '../van/van-storage.s3.ts';
import type { VanS3Config } from '../van/van-s3-config.ts';
import { createBradescoMultipagTranslator } from '../cnab/bradesco-multipag-translator.ts';
import { uploadSandboxRemittance } from '../../application/use-cases/upload-sandbox-remittance.ts';
import { readVanSandboxAuth } from './van-sandbox-auth.ts';
import { vanSandboxPlugin } from './van-sandbox-plugin.ts';

type Env = Readonly<Record<string, string | undefined>>;

const DEFAULT_SANDBOX_PREFIX = 'sandbox/';
const LOCAL_HOST = /localhost|127\.0\.0\.1|0\.0\.0\.0/u;

const present = (v: string | undefined): v is string => v !== undefined && v.length > 0;

const warn = (reason: string): void => {
  process.stderr.write(`[fin-van-sandbox] rota de exercicio NAO registrada: ${reason}.\n`);
};

const buildConfig = (env: Env, sandboxPrefix: string): VanS3Config | undefined => {
  const region = env['VAN_SANDBOX_S3_REGION'];
  const bucket = env['VAN_SANDBOX_S3_BUCKET'];

  if (!present(region) || !present(bucket)) {
    warn(
      `defina VAN_SANDBOX_S3_REGION e VAN_SANDBOX_S3_BUCKET (${!present(region) ? 'REGION' : 'BUCKET'} ausente)`,
    );
    return undefined;
  }

  const accessKeyId = env['VAN_SANDBOX_S3_ACCESS_KEY_ID'];
  const secretAccessKey = env['VAN_SANDBOX_S3_SECRET_ACCESS_KEY'];

  if (present(accessKeyId) !== present(secretAccessKey)) {
    warn('credencial pela metade — defina as DUAS chaves, ou NENHUMA para usar o IAM Role da task');
    return undefined;
  }

  const endpoint = env['VAN_SANDBOX_S3_ENDPOINT'];
  const forcePathStyleRaw = env['VAN_SANDBOX_S3_FORCE_PATH_STYLE'];

  return {
    bucket,
    region,
    ...(present(endpoint) ? { endpoint } : {}),
    forcePathStyle: present(forcePathStyleRaw)
      ? forcePathStyleRaw.trim().toLowerCase() === 'true'
      : present(endpoint) && LOCAL_HOST.test(endpoint),
    ...(present(accessKeyId) && present(secretAccessKey)
      ? { credentials: { accessKeyId, secretAccessKey } }
      : {}),
    prefixes: {
      outbound: 'saida/',
      processed: 'processados/',
      failed: 'falhas/',
      returns: 'retorno/',
      status: 'status/',
      sandbox: sandboxPrefix,
    },
  };
};

/**
 * `undefined` = a rota não deve existir neste processo.
 *
 * Duas condições independentes, e as duas avisam ao recusar: token presente e forte
 * (`van-sandbox-auth.ts`), e storage configurado. Nenhuma delas derruba o boot — a rota é
 * acessório, e um typo na env não pode custar a API inteira.
 */
export const buildVanSandboxPlugin = (
  env: Env,
): ReturnType<typeof vanSandboxPlugin> | undefined => {
  const auth = readVanSandboxAuth(env);
  if (auth === undefined) return undefined;

  const prefixRaw = env['VAN_SANDBOX_S3_PREFIX'];
  const sandboxPrefix = present(prefixRaw)
    ? prefixRaw.endsWith('/')
      ? prefixRaw
      : `${prefixRaw}/`
    : DEFAULT_SANDBOX_PREFIX;

  const config = buildConfig(env, sandboxPrefix);
  if (config === undefined) return undefined;

  const storage = createS3VanStorage(config);

  return vanSandboxPlugin({
    auth,
    uploadSandboxRemittance: uploadSandboxRemittance({
      translator: createBradescoMultipagTranslator(),
      putSandbox: storage.putSandbox,
      now: () => new Date(),
    }),
  });
};
