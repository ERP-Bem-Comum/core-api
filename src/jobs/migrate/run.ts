import process from 'node:process';

import { readMigrateConfig } from './config.ts';
import { runMigrations, type ModuleMigrator } from './migrate.ts';
import { applyMigrations as authApply } from '#src/modules/auth/public-api/migrate.ts';
import { applyMigrations as budgetPlansApply } from '#src/modules/budget-plans/public-api/migrate.ts';
import { applyMigrations as contractsApply } from '#src/modules/contracts/public-api/migrate.ts';
import { applyMigrations as financialApply } from '#src/modules/financial/public-api/migrate.ts';
import { applyMigrations as notificationsApply } from '#src/modules/notifications/public-api/migrate.ts';
import { applyMigrations as partnersApply } from '#src/modules/partners/public-api/migrate.ts';
import { applyMigrations as programsApply } from '#src/modules/programs/public-api/migrate.ts';

const EX_CONFIG = 78;

const MIGRATORS: readonly ModuleMigrator[] = [
  { module: 'auth', apply: authApply },
  { module: 'budget-plans', apply: budgetPlansApply },
  { module: 'contracts', apply: contractsApply },
  { module: 'financial', apply: financialApply },
  { module: 'notifications', apply: notificationsApply },
  { module: 'partners', apply: partnersApply },
  { module: 'programs', apply: programsApply },
];

const main = async (): Promise<number> => {
  const configR = readMigrateConfig(process.env);
  if (!configR.ok) {
    process.stderr.write(`[migrate] configuração inválida: ${configR.error}\n`);
    return EX_CONFIG;
  }

  const r = await runMigrations(MIGRATORS, configR.value.connectionString, (module) => {
    process.stderr.write(`[migrate] ${module}: ok\n`);
  });
  if (!r.ok) {
    process.stderr.write(`[migrate] falha ao migrar ${r.error.module}: ${r.error.error}\n`);
    return 1;
  }

  process.stdout.write(`[migrate] ok: ${r.value.join(', ')}\n`);
  return 0;
};

await main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((cause: unknown) => {
    const detail = cause instanceof Error ? (cause.stack ?? cause.message) : String(cause);
    process.stderr.write(`[migrate] rejeição não tratada no main: ${detail}\n`);
    process.exitCode = 1;
  });
