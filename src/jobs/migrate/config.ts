import { type Result, ok, err } from '#src/shared/primitives/result.ts';

export type MigrateConfig = Readonly<{ connectionString: string }>;

export type MigrateConfigError = 'migrate-database-url-missing';

export const readMigrateConfig = (
  env: Readonly<Record<string, string | undefined>>,
): Result<MigrateConfig, MigrateConfigError> => {
  const url = env['MIGRATE_DATABASE_URL']?.trim();
  if (url === undefined || url.length === 0) return err('migrate-database-url-missing');
  return ok({ connectionString: url });
};
