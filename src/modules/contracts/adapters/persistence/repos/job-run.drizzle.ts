import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type { MysqlHandle } from '../drivers/mysql-driver.ts';

export type JobRunClaimError = 'job-run-claim-failed';

/**
 * Tenta reivindicar a execução de `(jobName, runKey)`. Retorna `ok(true)` se esta instância adquiriu
 * (deve rodar o job), `ok(false)` se outra instância já reivindicou (deve pular). `runKey` é a janela
 * de execução (ex.: a data do sweep diário) — torna o claim idempotente por execução.
 */
export const claimJobRun = async (
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  handle: MysqlHandle,
  jobName: string,
  runKey: string,
  now: Date,
): Promise<Result<boolean, JobRunClaimError>> => {
  const { db, schema } = handle;
  try {
    const result = await db
      .insert(schema.ctrJobRuns)
      .ignore()
      .values({ jobName, runKey, startedAt: now });
    const affectedRows = (result as unknown as [{ affectedRows: number }])[0].affectedRows;
    return ok(affectedRows > 0);
  } catch (cause) {
    process.stderr.write(
      `[contracts-job-run] claim falhou (${jobName}/${runKey}): ${String(cause)}\n`,
    );
    return err('job-run-claim-failed');
  }
};
