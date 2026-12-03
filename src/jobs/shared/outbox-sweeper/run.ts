import process from 'node:process';

import { withNewCorrelation } from '#src/shared/observability/correlation.ts';
import { ClockReal } from '#src/shared/adapters/clock-real.ts';
import { openMysql } from '#src/modules/contracts/adapters/persistence/drivers/mysql-driver.ts';
import * as ctrSchema from '#src/modules/contracts/adapters/persistence/schemas/mysql.ts';
import * as parSchema from '#src/modules/partners/adapters/persistence/schemas/mysql.ts';
import * as finSchema from '#src/modules/financial/adapters/persistence/schemas/mysql.ts';
import * as authSchema from '#src/modules/auth/adapters/persistence/schemas/mysql.ts';
import { createDrizzleOutboxSweeper } from '#src/shared/persistence/outbox-sweeper.drizzle.ts';
import { registeredConsumers, type OutboxName } from '#src/shared/outbox/registered-consumers.ts';
import { runOutboxSweep } from './sweep.ts';

const EX_CONFIG = 78;

/**
 * Lote pequeno de propósito: é o número de registros travados de uma vez (ADR-0064 §3).
 *
 * ⚠️ `batchSize × maxBatches` é o teto por EXECUÇÃO — 10.000 linhas aqui. Um backlog de 50k
 * precisa de cinco execuções, e `reachedLimit` no resultado é o que avisa que sobrou trabalho.
 * Dimensionar frequência do cron contra a taxa de eventos é decisão consciente, não default.
 */
const SWEEP_CONFIG = { batchSize: 500, maxBatches: 20 };

/**
 * As **quatro** URLs que cobrem as **cinco** tabelas de outbox, e que precisam apontar para o
 * mesmo banco. Quatro e não cinco porque `par_email_outbox` vive no módulo `partners`, sob a
 * mesma `PARTNERS_DATABASE_URL` do `par_outbox`.
 */
const DATABASE_URL_VARS = [
  'CONTRACTS_DATABASE_URL',
  'PARTNERS_DATABASE_URL',
  'FINANCIAL_DATABASE_URL',
  'AUTH_DATABASE_URL',
] as const;

/** `host:porta/database` de uma URL de conexão — sem usuário, senha ou query string. */
const targetOf = (raw: string): string | null => {
  try {
    const url = new URL(raw);
    return `${url.hostname}:${url.port}${url.pathname}`;
  } catch {
    return null;
  }
};

const main = async (): Promise<number> => {
  const urlTargets = new Map<string, string>();
  for (const name of DATABASE_URL_VARS) {
    const raw = process.env[name];
    if (raw === undefined || raw === '') continue;
    const target = targetOf(raw);
    if (target === null) {
      process.stderr.write(`[outbox-sweeper] ${name} não é uma URL válida\n`);
      return EX_CONFIG;
    }
    urlTargets.set(name, target);
  }

  const distinct = new Set(urlTargets.values());
  if (distinct.size > 1) {
    const detail = [...urlTargets].map(([name, t]) => `${name}=${t}`).join(' · ');
    process.stderr.write(
      `[outbox-sweeper] as *_DATABASE_URL apontam para bancos DIFERENTES, e este job varre as ` +
        `cinco tabelas por uma conexão só: ${detail}\n` +
        '[outbox-sweeper] com bancos separados, o sweep precisa de um pool por URL — ver ADR-0064 §3\n',
    );
    return EX_CONFIG;
  }

  const connectionString = process.env['CONTRACTS_DATABASE_URL'];
  if (connectionString === undefined || connectionString === '') {
    process.stderr.write('[outbox-sweeper] CONTRACTS_DATABASE_URL ausente\n');
    return EX_CONFIG;
  }

  process.stderr.write(`[outbox-sweeper] alvo: ${targetOf(connectionString) ?? 'desconhecido'}\n`);

  const handleR = await openMysql({ connectionString, applyMigrations: false });
  if (!handleR.ok) {
    process.stderr.write(`[outbox-sweeper] falha ao abrir MySQL: ${handleR.error}\n`);
    return 1;
  }
  const handle = handleR.value;

  try {
    const clock = ClockReal();
    const consumers = registeredConsumers(process.env);

    const targets: readonly (readonly [
      OutboxName,
      Parameters<typeof createDrizzleOutboxSweeper>[1],
    ])[] = [
      ['ctr_outbox', ctrSchema.ctrOutbox],
      ['par_outbox', parSchema.parOutbox],
      ['fin_outbox', finSchema.finOutbox],
      ['auth_outbox', authSchema.authOutbox],
      ['par_email_outbox', parSchema.parEmailOutbox],
    ];

    let failed = false;
    for (const [name, table] of targets) {
      const sweeper = createDrizzleOutboxSweeper(handle.db, table);
      const result = await runOutboxSweep({ sweeper, clock }, SWEEP_CONFIG, consumers[name]);

      if (!result.ok) {
        process.stderr.write(`[outbox-sweeper] ${name}: ${result.error.tag}\n`);
        failed = true;
        continue;
      }

      process.stderr.write(
        `[outbox-sweeper] ${name}: marked=${result.value.marked} batches=${result.value.batches}` +
          `${result.value.reachedLimit ? ' (teto de lotes atingido — sobrou trabalho)' : ''}\n`,
      );
    }

    return failed ? 1 : 0;
  } finally {
    await handle.close();
  }
};

process.exitCode = await withNewCorrelation(main);
