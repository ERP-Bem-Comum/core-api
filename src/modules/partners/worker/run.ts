import process from 'node:process';

import { ClockReal } from '#src/shared/adapters/clock-real.ts';
import {
  installLastResortHandlers,
  processLastResortDeps,
} from '#src/shared/runtime/last-resort.ts';
import { openPartnersMysql } from '../adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleOutboxRepository } from '../adapters/persistence/repos/outbox-repository.drizzle.ts';
import { LoggerEventDelivery } from '../adapters/event-delivery/event-delivery.logger.ts';
import { runLoop } from './outbox-worker.ts';
import { readWorkerConfig } from './config.ts';

const EX_CONFIG = 78;

const main = async (): Promise<number> => {
  const configR = readWorkerConfig(process.env);
  if (!configR.ok) {
    process.stderr.write(`[partners-outbox-worker] configuração inválida: ${configR.error}\n`);
    return EX_CONFIG;
  }
  const config = configR.value;

  const handleR = await openPartnersMysql({
    connectionString: config.connectionString,
    applyMigrations: false,
  });
  if (!handleR.ok) {
    process.stderr.write(`[partners-outbox-worker] falha ao abrir MySQL: ${handleR.error}\n`);
    return 1;
  }
  const handle = handleR.value;
  const outbox = createDrizzleOutboxRepository(handle);
  const delivery = LoggerEventDelivery(config.consumerId, config.logFile);

  const controller = new AbortController();
  const shutdown = (): void => {
    controller.abort();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  const drain = async (): Promise<void> => {
    controller.abort();
    await handle.close();
  };
  installLastResortHandlers(drain, processLastResortDeps());

  process.stderr.write(
    `[partners-outbox-worker] iniciando — batch=${config.loop.batchSize} maxAttempts=${config.loop.maxAttempts} ` +
      `pollMs=${config.loop.pollIntervalMs} idleMs=${config.loop.idleSleepMs ?? config.loop.pollIntervalMs} ` +
      `consumer=${config.consumerId}\n`,
  );

  try {
    const stats = await runLoop(
      { outbox, delivery, clock: ClockReal(), abortSignal: controller.signal },
      config.loop,
    );
    process.stderr.write(
      `[partners-outbox-worker] shutdown limpo — stats: ${JSON.stringify(stats)}\n`,
    );
    return 0;
  } catch (cause) {
    const detail = cause instanceof Error ? (cause.stack ?? cause.message) : String(cause);
    process.stderr.write(`[partners-outbox-worker] erro fatal: ${detail}\n`);
    return 1;
  } finally {
    process.off('SIGTERM', shutdown);
    process.off('SIGINT', shutdown);
    await handle.close();
  }
};

await main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((cause: unknown) => {
    const detail = cause instanceof Error ? (cause.stack ?? cause.message) : String(cause);
    process.stderr.write(`[partners-outbox-worker] rejeição não tratada no main: ${detail}\n`);
    process.exitCode = 1;
  });
