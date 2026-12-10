import { type Result, ok, err } from '../../../shared/primitives/result.ts';
import { openMysql, type MysqlDriverError } from '../adapters/persistence/drivers/mysql-driver.ts';

export type ApplyContractsMigrationsError = MysqlDriverError;

export const applyMigrations = async (
  connectionString: string,
): Promise<Result<true, ApplyContractsMigrationsError>> => {
  const handleR = await openMysql({ connectionString, applyMigrations: true });
  if (!handleR.ok) return err(handleR.error);
  await handleR.value.close();
  return ok(true);
};
