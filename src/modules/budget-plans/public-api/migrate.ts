import { type Result, ok, err } from '../../../shared/primitives/result.ts';
import {
  openBudgetPlansMysql,
  type BudgetPlansMysqlDriverError,
} from '../adapters/persistence/drivers/mysql-driver.ts';

export type ApplyBudgetPlansMigrationsError = BudgetPlansMysqlDriverError;

export const applyMigrations = async (
  connectionString: string,
): Promise<Result<true, ApplyBudgetPlansMigrationsError>> => {
  const handleR = await openBudgetPlansMysql({ connectionString, applyMigrations: true });
  if (!handleR.ok) return err(handleR.error);
  await handleR.value.close();
  return ok(true);
};
