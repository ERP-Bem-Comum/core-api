import process from 'node:process';

import { withNewCorrelation } from '#src/shared/observability/correlation.ts';
import { openMysql } from '#src/modules/contracts/adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleContractRepository } from '#src/modules/contracts/adapters/persistence/repos/contract-repository.drizzle.ts';
import { claimJobRun } from '#src/modules/contracts/adapters/persistence/repos/job-run.drizzle.ts';
import { runSweep, sweepExit } from './sweeper.ts';
import { readJobConfig } from './config.ts';
import { ClockSaoPaulo } from './clock-sao-paulo.ts';

const EX_CONFIG = 78;

const main = async (): Promise<number> => {
  const configR = readJobConfig(process.env);
  if (!configR.ok) {
    process.stderr.write(`[contracts-sweeper] configuração inválida: ${configR.error}\n`);
    return EX_CONFIG;
  }
  const config = configR.value;

  const handleR = await openMysql({
    connectionString: config.connectionString,
    applyMigrations: false,
  });
  if (!handleR.ok) {
    process.stderr.write(`[contracts-sweeper] falha ao abrir MySQL: ${handleR.error}\n`);
    return 1;
  }
  const handle = handleR.value;

  try {
    const contractRepo = createDrizzleContractRepository(handle);
    const clock = ClockSaoPaulo();

    const runKey = clock.now().toISOString().slice(0, 10);
    const claim = await claimJobRun(handle, 'contracts-sweeper', runKey, clock.now());
    if (!claim.ok) {
      process.stderr.write(
        `[contracts-sweeper] falha ao reivindicar execução (${runKey}): ${claim.error}\n`,
      );
      return 1;
    }
    if (!claim.value) {
      process.stdout.write(
        `[contracts-sweeper] execução de ${runKey} já reivindicada por outra instância — skip\n`,
      );
      return 0;
    }

    const result = await withNewCorrelation(async () =>
      runSweep({ contractRepo, clock }, { batchSize: config.batchSize }),
    );

    const exit = sweepExit(result);
    if (exit.stdout !== null) process.stdout.write(exit.stdout);
    if (exit.stderr !== null) process.stderr.write(exit.stderr);
    return exit.code;
  } catch (cause) {
    const detail = cause instanceof Error ? (cause.stack ?? cause.message) : String(cause);
    process.stderr.write(`[contracts-sweeper] erro fatal inesperado: ${detail}\n`);
    return 1;
  } finally {
    await handle.close();
  }
};

await main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((cause: unknown) => {
    const detail = cause instanceof Error ? (cause.stack ?? cause.message) : String(cause);
    process.stderr.write(`[contracts-sweeper] rejeição não tratada no main: ${detail}\n`);
    process.exitCode = 1;
  });
