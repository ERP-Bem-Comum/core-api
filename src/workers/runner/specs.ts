import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import { echoEnvValue } from '#src/shared/runtime/env-echo.ts';
import type { PoolRegistry } from '#src/shared/persistence/pool-registry.ts';
import { ClockReal } from '#src/shared/adapters/clock-real.ts';
import { runLoop as runGenericLoop } from '#src/shared/outbox/index.ts';
import type { WorkerOutboxOps } from '#src/shared/outbox/index.ts';
import type { WorkerSpec } from './group.ts';

import { readWorkerConfig as readContractsWorkerConfig } from '#src/modules/contracts/worker/config.ts';
import { runLoop as runContractsOutboxLoop } from '#src/modules/contracts/worker/outbox-worker.ts';
import { LoggerEventDelivery as ContractsLoggerEventDelivery } from '#src/modules/contracts/adapters/event-delivery/event-delivery.logger.ts';
import { createDrizzleOutboxRepository as createContractsOutboxRepo } from '#src/modules/contracts/adapters/persistence/repos/outbox-repository.drizzle.ts';
import { openMysqlOnPool as openContractsOnPool } from '#src/modules/contracts/adapters/persistence/drivers/mysql-driver.ts';

import { readWorkerConfig as readPartnersWorkerConfig } from '#src/modules/partners/worker/config.ts';
import { runLoop as runPartnersOutboxLoop } from '#src/modules/partners/worker/outbox-worker.ts';
import { LoggerEventDelivery as PartnersLoggerEventDelivery } from '#src/modules/partners/adapters/event-delivery/event-delivery.logger.ts';
import { createDrizzleOutboxRepository as createPartnersOutboxRepo } from '#src/modules/partners/adapters/persistence/repos/outbox-repository.drizzle.ts';
import { createDrizzleParEmailOutboxRepository } from '#src/modules/partners/adapters/persistence/repos/email-outbox-repository.drizzle.ts';
import { createDrizzleContractCountStore } from '#src/modules/partners/adapters/persistence/repos/contract-count-store.drizzle.ts';
import { openPartnersMysqlOnPool } from '#src/modules/partners/adapters/persistence/drivers/mysql-driver.ts';

import { createDrizzleSupplierViewStore } from '#src/modules/financial/adapters/persistence/repos/supplier-view-store.drizzle.ts';
import { createDrizzleFinancialOutboxReader } from '#src/modules/financial/adapters/persistence/repos/fin-outbox-reader.drizzle.ts';
import { createDrizzlePayableViewStore } from '#src/modules/financial/adapters/persistence/repos/payable-view-store.drizzle.ts';
import { openMysqlFinancialOnPool } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';

import { createDrizzleAuthOutboxRepository } from '#src/modules/auth/adapters/persistence/repos/outbox-repository.drizzle.ts';
import { openAuthMysqlOnPool } from '#src/modules/auth/adapters/persistence/drivers/mysql-driver.ts';

import { createDrizzleRemittanceRepository } from '#src/modules/financial/adapters/persistence/repos/remittance-repository.drizzle.ts';
import { createS3VanStorage } from '#src/modules/financial/adapters/van/van-storage.s3.ts';
import { createVanStatusEnvelopeReader } from '#src/modules/financial/adapters/van/status-envelope.ts';
import { parseVanS3Env } from '#src/modules/financial/adapters/van/van-s3-config.ts';
import { confirmRemittance } from '#src/modules/financial/application/use-cases/confirm-remittance.ts';
import { runScanLoop } from '../van-status-scan/scan-loop.ts';

import { createDrizzleVanReturnQuarantineStore } from '#src/modules/financial/adapters/persistence/repos/van-return-quarantine-store.drizzle.ts';
import { scanVanReturns } from '#src/modules/financial/application/use-cases/scan-van-returns.ts';
import { runReturnScanLoop } from '../van-return-scan/scan-loop.ts';

import {
  buildEmailSender,
  describeEmailConfigError,
  parseEmailConfig,
  resolveFrom,
} from '#src/modules/notifications/public-api/index.ts';

import {
  createSupplierProjectionDelivery,
  rowToMessage as supplierRowToMessage,
} from '../supplier-view-projection/delivery.ts';
import {
  createPayableProjectionDelivery,
  rowToMessage as payableRowToMessage,
} from '../payable-view-projection/delivery.ts';
import {
  createContractCountProjectionDelivery,
  rowToMessage as contractCountRowToMessage,
} from '../contract-count-projection/delivery.ts';
import { buildEmailDispatchDelivery, rowToEmailRow } from '../email-dispatch/delivery.ts';

/**
 * SpecBuilder — monta um `WorkerSpec` sobre o pool compartilhado do `registry`, lendo a config do
 * `env`. Falha de config/pool → `err(mensagem-humana)`; sucesso → `ok(spec)`.
 */
export type SpecBuilder = (
  registry: PoolRegistry,
  env: Readonly<Record<string, string | undefined>>,
) => Result<WorkerSpec, string>;

const PROJECTION_LOOP = { batchSize: 10, maxAttempts: 5, pollIntervalMs: 500, idleSleepMs: 1000 };

export const buildContractsOutboxSpec: SpecBuilder = (registry, env) => {
  const configR = readContractsWorkerConfig(env);
  if (!configR.ok) return err(`config outbox contracts: ${configR.error}`);
  const config = configR.value;

  const pool = registry.getOrCreate(config.connectionString);
  if (!pool.ok) return err(`pool config inválida (contracts): ${pool.error}`);
  const handle = openContractsOnPool(pool.value);

  const outbox = createContractsOutboxRepo(handle);
  const delivery = ContractsLoggerEventDelivery(config.consumerId, config.logFile);

  return ok({
    name: 'contracts-outbox',

    run: async (signal) => {
      await runContractsOutboxLoop(
        { outbox, delivery, clock: ClockReal(), abortSignal: signal },
        config.loop,
      );
    },
  });
};

export const buildPartnersOutboxSpec: SpecBuilder = (registry, env) => {
  const configR = readPartnersWorkerConfig(env);
  if (!configR.ok) return err(`config outbox partners: ${configR.error}`);
  const config = configR.value;

  const pool = registry.getOrCreate(config.connectionString);
  if (!pool.ok) return err(`pool config inválida (partners): ${pool.error}`);
  const handle = openPartnersMysqlOnPool(pool.value);

  const outbox = createPartnersOutboxRepo(handle);
  const delivery = PartnersLoggerEventDelivery(config.consumerId, config.logFile);

  return ok({
    name: 'partners-outbox',

    run: async (signal) => {
      await runPartnersOutboxLoop(
        { outbox, delivery, clock: ClockReal(), abortSignal: signal },
        config.loop,
      );
    },
  });
};

export const buildSupplierProjectionSpec: SpecBuilder = (registry, env) => {
  const partnersUrl = env['PARTNERS_DATABASE_URL'];
  if (partnersUrl === undefined || partnersUrl === '') {
    return err('supplier-view-projection: PARTNERS_DATABASE_URL ausente');
  }
  const financialUrl = env['FINANCIAL_DATABASE_URL'];
  if (financialUrl === undefined || financialUrl === '') {
    return err('supplier-view-projection: FINANCIAL_DATABASE_URL ausente');
  }

  const partnersPool = registry.getOrCreate(partnersUrl);
  if (!partnersPool.ok) return err(`pool config inválida (partners): ${partnersPool.error}`);
  const financialPool = registry.getOrCreate(financialUrl);
  if (!financialPool.ok) return err(`pool config inválida (financial): ${financialPool.error}`);

  const clock = ClockReal();
  const outbox = createPartnersOutboxRepo(openPartnersMysqlOnPool(partnersPool.value));
  const store = createDrizzleSupplierViewStore(
    openMysqlFinancialOnPool(financialPool.value),
    clock,
  );
  const delivery = createSupplierProjectionDelivery(store);

  return ok({
    name: 'supplier-view-projection',

    run: async (signal) => {
      await runGenericLoop(
        {
          outbox,
          delivery,
          rowToProcessed: supplierRowToMessage,
          clock,
          tag: '[supplier-projection-worker] ',
          abortSignal: signal,
        },
        PROJECTION_LOOP,
      );
    },
  });
};

export const buildPayableProjectionSpec: SpecBuilder = (registry, env) => {
  const financialUrl = env['FINANCIAL_DATABASE_URL'];
  if (financialUrl === undefined || financialUrl === '') {
    return err('payable-view-projection: FINANCIAL_DATABASE_URL ausente');
  }

  const financialPool = registry.getOrCreate(financialUrl);
  if (!financialPool.ok) return err(`pool config inválida (financial): ${financialPool.error}`);

  const clock = ClockReal();
  const handle = openMysqlFinancialOnPool(financialPool.value);
  const outbox = createDrizzleFinancialOutboxReader(handle);
  const store = createDrizzlePayableViewStore(handle, clock);
  const delivery = createPayableProjectionDelivery(store);

  return ok({
    name: 'payable-view-projection',

    run: async (signal) => {
      await runGenericLoop(
        {
          outbox,
          delivery,
          rowToProcessed: payableRowToMessage,
          clock,
          tag: '[payable-projection-worker] ',
          abortSignal: signal,
        },
        PROJECTION_LOOP,
      );
    },
  });
};

export const buildContractCountSpec: SpecBuilder = (registry, env) => {
  const contractsUrl = env['CONTRACTS_DATABASE_URL'];
  if (contractsUrl === undefined || contractsUrl === '') {
    return err('contract-count-projection: CONTRACTS_DATABASE_URL ausente');
  }
  const partnersUrl = env['PARTNERS_DATABASE_URL'];
  if (partnersUrl === undefined || partnersUrl === '') {
    return err('contract-count-projection: PARTNERS_DATABASE_URL ausente');
  }

  const contractsPool = registry.getOrCreate(contractsUrl);
  if (!contractsPool.ok) return err(`pool config inválida (contracts): ${contractsPool.error}`);
  const partnersPool = registry.getOrCreate(partnersUrl);
  if (!partnersPool.ok) return err(`pool config inválida (partners): ${partnersPool.error}`);

  const clock = ClockReal();
  const outbox = createContractsOutboxRepo(openContractsOnPool(contractsPool.value));
  const store = createDrizzleContractCountStore(openPartnersMysqlOnPool(partnersPool.value));
  const delivery = createContractCountProjectionDelivery(store);

  return ok({
    name: 'contract-count-projection',

    run: async (signal) => {
      await runGenericLoop(
        {
          outbox,
          delivery,
          rowToProcessed: contractCountRowToMessage,
          clock,
          tag: '[contract-count-projection-worker] ',
          abortSignal: signal,
        },
        PROJECTION_LOOP,
      );
    },
  });
};

export const buildEmailDispatchSpec: SpecBuilder = (registry, env) => {
  const authUrl = env['AUTH_DATABASE_URL'];
  if (authUrl === undefined || authUrl.length === 0) {
    return err('email-dispatch: AUTH_DATABASE_URL ausente');
  }

  const config = parseEmailConfig(env);
  if (!config.ok) {
    return err(
      `email-dispatch: config de e-mail inválida — ${describeEmailConfigError(config.error)}`,
    );
  }
  const from = resolveFrom('reset', config.value) ?? resolveFrom('invite', config.value);
  if (from === undefined) {
    return err('email-dispatch: remetente (EMAIL_FROM) não configurado');
  }
  const senderR = buildEmailSender(env);
  if (!senderR.ok) {
    return err(`email-dispatch: provider de e-mail inválido (${senderR.error.tag})`);
  }

  const authPool = registry.getOrCreate(authUrl);
  if (!authPool.ok) return err(`pool config inválida (auth): ${authPool.error}`);

  const clock = ClockReal();
  const authOutbox = createDrizzleAuthOutboxRepository(openAuthMysqlOnPool(authPool.value));
  const delivery = buildEmailDispatchDelivery({ emailSender: senderR.value, from });

  const partnersUrl = env['PARTNERS_DATABASE_URL'];
  let partnersOutbox: WorkerOutboxOps | null = null;
  if (partnersUrl !== undefined && partnersUrl.length > 0) {
    const partnersPool = registry.getOrCreate(partnersUrl);
    if (!partnersPool.ok) return err(`pool config inválida (partners): ${partnersPool.error}`);
    partnersOutbox = createDrizzleParEmailOutboxRepository(
      openPartnersMysqlOnPool(partnersPool.value),
    );
  }

  return ok({
    name: 'email-dispatch',

    run: async (signal) => {
      const loops: Promise<unknown>[] = [
        runGenericLoop(
          {
            outbox: authOutbox,
            delivery,
            rowToProcessed: rowToEmailRow,
            clock,
            tag: '[email-dispatch-worker] [auth] ',
            abortSignal: signal,
          },
          PROJECTION_LOOP,
        ),
      ];
      if (partnersOutbox !== null) {
        loops.push(
          runGenericLoop(
            {
              outbox: partnersOutbox,
              delivery,
              rowToProcessed: rowToEmailRow,
              clock,
              tag: '[email-dispatch-worker] [partners] ',
              abortSignal: signal,
            },
            PROJECTION_LOOP,
          ),
        );
      }
      await Promise.all(loops);
    },
  });
};

const VAN_SCAN_LOOP = { pollIntervalMs: 5 * 60 * 1000 };

/**
 * Diferente dos demais specs, este NÃO consome outbox: a fila é um prefixo de bucket escrito por um
 * agente fora deste repositório.
 *
 * Mora em grupo PRÓPRIO, e não em `projections`, por causa do contrato do `run.ts`: spec que devolve
 * `err` derruba o processo do grupo inteiro. Registrado junto das projeções, um ambiente sem
 * `VAN_S3_*` — dev, QA, e a produção enquanto a VAN não sobe — derrubaria supplier-view,
 * payable-view e contract-count junto. Em grupo separado o fail-fast fica honesto: quem subiu
 * `WORKER_GROUP=van` quer a VAN, e config faltando DEVE parar o processo.
 */
export const buildVanStatusScanSpec: SpecBuilder = (registry, env) => {
  const financialUrl = env['FINANCIAL_DATABASE_URL'];
  if (financialUrl === undefined || financialUrl === '') {
    return err('van-status-scan: FINANCIAL_DATABASE_URL ausente');
  }

  const vanConfig = parseVanS3Env(env);
  if (!vanConfig.ok) {
    const detail =
      vanConfig.error.tag === 'missing-env'
        ? `${vanConfig.error.field} ausente`
        : `${vanConfig.error.field} inválido (${echoEnvValue(vanConfig.error.raw)})`;
    return err(`van-status-scan: config S3 da VAN — ${detail}`);
  }

  const financialPool = registry.getOrCreate(financialUrl);
  if (!financialPool.ok) return err(`pool config inválida (financial): ${financialPool.error}`);

  const remittances = createDrizzleRemittanceRepository(
    openMysqlFinancialOnPool(financialPool.value),
  );
  const confirm = confirmRemittance({
    storage: createS3VanStorage(vanConfig.value),
    statusReader: createVanStatusEnvelopeReader(),
    remittances,
  });

  return ok({
    name: 'van-status-scan',

    run: async (signal) => {
      await runScanLoop({ confirm, tag: '[van-status-scan] ', abortSignal: signal }, VAN_SCAN_LOOP);
    },
  });
};

/**
 * Segunda varredura do grupo `van` (#753). Mesma cadência do agente, prefixo e pergunta diferentes:
 * `status/` resolve o desfecho de uma remessa NOSSA; `retorno/` decide o que da caixa do CONVÊNIO
 * tem direito de entrar.
 *
 * Spec PRÓPRIA, e não um segundo passo dentro do `van-status-scan`: são responsabilidades distintas
 * (a rule `jobs-and-workers` pede spec nova, nunca processo novo), e fundi-las faria a falha de uma
 * calar a outra. Convivem no mesmo grupo porque compartilham a condição de existência — sem
 * `VAN_S3_*` nenhuma das duas faz sentido, e o fail-fast do grupo já é o desejado.
 *
 * ⚠️ Reusa o MESMO pool do `financial` pela chave da connection-string: o `PoolRegistry` deduplica,
 * então a segunda spec do grupo não abre pool novo contra o RDS (Incident-0001).
 */
export const buildVanReturnScanSpec: SpecBuilder = (registry, env) => {
  const financialUrl = env['FINANCIAL_DATABASE_URL'];
  if (financialUrl === undefined || financialUrl === '') {
    return err('van-return-scan: FINANCIAL_DATABASE_URL ausente');
  }

  const vanConfig = parseVanS3Env(env);
  if (!vanConfig.ok) {
    const detail =
      vanConfig.error.tag === 'missing-env'
        ? `${vanConfig.error.field} ausente`
        : `${vanConfig.error.field} inválido (${echoEnvValue(vanConfig.error.raw)})`;
    return err(`van-return-scan: config S3 da VAN — ${detail}`);
  }

  const financialPool = registry.getOrCreate(financialUrl);
  if (!financialPool.ok) return err(`pool config inválida (financial): ${financialPool.error}`);

  const scan = scanVanReturns({
    storage: createS3VanStorage(vanConfig.value),
    statusReader: createVanStatusEnvelopeReader(),
    quarantine: createDrizzleVanReturnQuarantineStore(
      openMysqlFinancialOnPool(financialPool.value),
    ),
    clock: ClockReal(),
  });

  return ok({
    name: 'van-return-scan',

    run: async (signal) => {
      await runReturnScanLoop(
        { scan, tag: '[van-return-scan] ', abortSignal: signal },
        VAN_SCAN_LOOP,
      );
    },
  });
};

export const GROUPS: Readonly<
  Record<'outbox' | 'projections' | 'email' | 'van', readonly SpecBuilder[]>
> = {
  outbox: [buildContractsOutboxSpec, buildPartnersOutboxSpec],
  projections: [buildSupplierProjectionSpec, buildPayableProjectionSpec, buildContractCountSpec],
  email: [buildEmailDispatchSpec],
  van: [buildVanStatusScanSpec, buildVanReturnScanSpec],
};
