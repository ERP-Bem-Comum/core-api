import { type Result, ok, err } from '#src/shared/primitives/result.ts';

export type ModuleMigrator = Readonly<{
  module: string;
  apply: (connectionString: string) => Promise<Result<true, string>>;
}>;

export type MigrateFailure = Readonly<{ module: string; error: string }>;

export const runMigrations = async (
  migrators: readonly ModuleMigrator[],
  connectionString: string,
  onMigrated?: (module: string) => void,
): Promise<Result<readonly string[], MigrateFailure>> => {
  const migrated: string[] = [];
  for (const migrator of migrators) {
    const r = await migrator.apply(connectionString);
    if (!r.ok) return err({ module: migrator.module, error: r.error });
    migrated.push(migrator.module);
    onMigrated?.(migrator.module);
  }
  return ok(migrated);
};
