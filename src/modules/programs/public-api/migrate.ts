import { type Result, ok, err } from '../../../shared/primitives/result.ts';
import {
  openProgramsMysql,
  type ProgramsMysqlDriverError,
} from '../adapters/persistence/drivers/mysql-driver.ts';

export type ApplyProgramsMigrationsError = ProgramsMysqlDriverError;

export const applyMigrations = async (
  connectionString: string,
): Promise<Result<true, ApplyProgramsMigrationsError>> => {
  const handleR = await openProgramsMysql({ connectionString, applyMigrations: true });
  if (!handleR.ok) return err(handleR.error);
  await handleR.value.close();
  return ok(true);
};
