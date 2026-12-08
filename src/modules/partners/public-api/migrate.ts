import { type Result, ok, err } from '../../../shared/primitives/result.ts';
import {
  openPartnersMysql,
  type PartnersMysqlDriverError,
} from '../adapters/persistence/drivers/mysql-driver.ts';

export type ApplyPartnersMigrationsError = PartnersMysqlDriverError;

export const applyMigrations = async (
  connectionString: string,
): Promise<Result<true, ApplyPartnersMigrationsError>> => {
  const handleR = await openPartnersMysql({ connectionString, applyMigrations: true });
  if (!handleR.ok) return err(handleR.error);
  await handleR.value.close();
  return ok(true);
};
