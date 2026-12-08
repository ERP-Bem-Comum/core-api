import process from 'node:process';

import { ClockReal } from '#src/shared/adapters/clock-real.ts';
import { runLoop } from '#src/shared/outbox/index.ts';
import {
  installLastResortHandlers,
  processLastResortDeps,
} from '#src/shared/runtime/last-resort.ts';
import { openAuthMysql } from '#src/modules/auth/adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleAuthOutboxRepository } from '#src/modules/auth/adapters/persistence/repos/outbox-repository.drizzle.ts';
import {
  openPartnersMysql,
  type PartnersMysqlHandle,
} from '#src/modules/partners/adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleParEmailOutboxRepository } from '#src/modules/partners/adapters/persistence/repos/email-outbox-repository.drizzle.ts';
import {
  buildEmailSender,
  parseEmailConfig,
  resolveFrom,
} from '#src/modules/notifications/public-api/index.ts';
import { buildEmailDispatchDelivery, rowToEmailRow } from './delivery.ts';

const EX_CONFIG = 78;
const TAG = '[email-dispatch-worker] ';

const main = async (): Promise<number> => {
  const authUrl = process.env['AUTH_DATABASE_URL'];
  if (authUrl === undefined || authUrl.length === 0) {
    process.stderr.write(`${TAG}AUTH_DATABASE_URL e obrigatorio\n`);
    return EX_CONFIG;
  }

  const config = parseEmailConfig(process.env);
  if (!config.ok) {
    process.stderr.write(`${TAG}config de e-mail invalida (${config.error.tag})\n`);
    return EX_CONFIG;
  }
  const from = resolveFrom('reset', config.value) ?? resolveFrom('invite', config.value);
  if (from === undefined) {
    process.stderr.write(`${TAG}remetente (EMAIL_FROM) nao configurado\n`);
    return EX_CONFIG;
  }

  const senderR = buildEmailSender(process.env);
  if (!senderR.ok) {
    process.stderr.write(`${TAG}provider de e-mail invalido (${senderR.error.tag})\n`);
    return EX_CONFIG;
  }

  const authR = await openAuthMysql({ connectionString: authUrl, applyMigrations: false });
  if (!authR.ok) {
    process.stderr.write(`${TAG}falha ao abrir MySQL (auth): ${authR.error}\n`);
    return 1;
  }

  const authHandle = authR.value;
  const clock = ClockReal();
  const authOutbox = createDrizzleAuthOutboxRepository(authHandle);
  const delivery = buildEmailDispatchDelivery({ emailSender: senderR.value, from });

  const partnersUrl = process.env['PARTNERS_DATABASE_URL'];
  let partnersHandle: PartnersMysqlHandle | null = null;
  if (partnersUrl !== undefined && partnersUrl.length > 0) {
    const partnersR = await openPartnersMysql({
      connectionString: partnersUrl,
      applyMigrations: false,
    });
    if (!partnersR.ok) {
      process.stderr.write(`${TAG}falha ao abrir MySQL (partners): ${partnersR.error}\n`);
      await authHandle.close();
      return 1;
    }
    partnersHandle = partnersR.value;
  } else {
    process.stderr.write(`${TAG}PARTNERS_DATABASE_URL ausente — rodando so a fonte auth\n`);
  }

  const controller = new AbortController();
  const shutdown = (): void => {
    controller.abort();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  const drain = async (): Promise<void> => {
    controller.abort();
    await Promise.allSettled([
      authHandle.close(),
      ...(partnersHandle !== null ? [partnersHandle.close()] : []),
    ]);
  };
  installLastResortHandlers(drain, processLastResortDeps());

  process.stderr.write(
    `${TAG}iniciando — auth_outbox${partnersHandle !== null ? ' + par_email_outbox' : ''} -> EmailSender\n`,
  );

  const loopConfig = { batchSize: 10, maxAttempts: 5, pollIntervalMs: 500, idleSleepMs: 1000 };

  try {
    const loops: Promise<unknown>[] = [
      runLoop(
        {
          outbox: authOutbox,
          delivery,
          rowToProcessed: rowToEmailRow,
          clock,
          tag: `${TAG}[auth] `,
          abortSignal: controller.signal,
        },
        loopConfig,
      ),
    ];
    if (partnersHandle !== null) {
      const partnersOutbox = createDrizzleParEmailOutboxRepository(partnersHandle);
      loops.push(
        runLoop(
          {
            outbox: partnersOutbox,
            delivery,
            rowToProcessed: rowToEmailRow,
            clock,
            tag: `${TAG}[partners] `,
            abortSignal: controller.signal,
          },
          loopConfig,
        ),
      );
    }
    const stats = await Promise.all(loops);
    process.stderr.write(`${TAG}shutdown limpo — stats: ${JSON.stringify(stats)}\n`);
    return 0;
  } catch (cause) {
    const detail = cause instanceof Error ? (cause.stack ?? cause.message) : String(cause);
    process.stderr.write(`${TAG}erro fatal: ${detail}\n`);
    return 1;
  } finally {
    process.off('SIGTERM', shutdown);
    process.off('SIGINT', shutdown);
    await authHandle.close();
    if (partnersHandle !== null) await partnersHandle.close();
  }
};

await main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((cause: unknown) => {
    const detail = cause instanceof Error ? (cause.stack ?? cause.message) : String(cause);
    process.stderr.write(`${TAG}rejeicao nao tratada no main: ${detail}\n`);
    process.exitCode = 1;
  });
