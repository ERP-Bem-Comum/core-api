import process from 'node:process';

import { readSyncPermissionsConfig } from './config.ts';
import {
  syncPermissionCatalog,
  ADMIN_ROLE_NAME,
} from '#src/modules/auth/public-api/sync-permissions.ts';

const EX_CONFIG = 78;

const main = async (): Promise<number> => {
  const configR = readSyncPermissionsConfig(process.env);
  if (!configR.ok) {
    process.stderr.write(
      `[auth:sync-permissions] configuração inválida: ${configR.error} (defina AUTH_DATABASE_URL)\n`,
    );
    return EX_CONFIG;
  }

  const r = await syncPermissionCatalog(configR.value.connectionString);
  if (!r.ok) {
    process.stderr.write(`[auth:sync-permissions] falha ao sincronizar: ${r.error}\n`);
    return 1;
  }

  const { permissionsTotal, roleId, roleCreated } = r.value;
  process.stdout.write(
    `[auth:sync-permissions] ok: ${permissionsTotal} permissões em '${ADMIN_ROLE_NAME}' ` +
      `(role ${roleId}, ${roleCreated ? 'criada' : 'reconciliada'})\n`,
  );
  return 0;
};

await main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((cause: unknown) => {
    const detail = cause instanceof Error ? (cause.stack ?? cause.message) : String(cause);
    process.stderr.write(`[auth:sync-permissions] rejeição não tratada no main: ${detail}\n`);
    process.exitCode = 1;
  });
