import { type Result, ok, err } from '../../../shared/primitives/result.ts';
import {
  openNotificationsMysql,
  type NotificationsMysqlDriverError,
} from '../adapters/persistence/drivers/mysql-driver.ts';

export type ApplyNotificationsMigrationsError = NotificationsMysqlDriverError;

export const applyMigrations = async (
  connectionString: string,
): Promise<Result<true, ApplyNotificationsMigrationsError>> => {
  const handleR = await openNotificationsMysql({ connectionString, applyMigrations: true });
  if (!handleR.ok) return err(handleR.error);
  await handleR.value.close();
  return ok(true);
};
