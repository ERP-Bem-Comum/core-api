import { spawnSync } from 'node:child_process';
import { globSync } from 'node:fs';
import process from 'node:process';
import {
  composeDownArgs,
  composeLogsArgs,
  composePsIdsArgs,
  composeUpArgs,
  infraFailureMessage,
  inspectStateArgs,
  TEST_COMPOSE_ENV,
} from './compose-project.ts';
import { backupAndWriteTestSecrets, restoreSecrets, type SecretBackup } from './secrets-vault.ts';

const EX_USAGE = 64;
const TEST_TIMEOUT_MS = 60_000;

type Suite = Readonly<{
  services: readonly ('mysql' | 'minio' | 'mailpit')[];
  env: Readonly<Record<string, string>>;
  paths: readonly string[];
}>;

const SECRETS_DIR = TEST_COMPOSE_ENV['CORE_API_SECRETS_DIR'] ?? './secrets-test';

const TEST_SECRETS: Readonly<Record<string, string>> = {
  'mysql_root_password.txt': 'rootpw-migration-test-only',
  'mysql_app_password.txt': 'apppw-migration-test-only',
  'mysql_readonly_password.txt': 'ropw-migration-test-only',
  'minio_root_user.txt': TEST_COMPOSE_ENV['MINIO_ROOT_USER'] ?? '',
  'minio_root_password.txt': TEST_COMPOSE_ENV['MINIO_ROOT_PASSWORD'] ?? '',
};

const mysqlSuite = (env: Readonly<Record<string, string>>, paths: readonly string[]): Suite => ({
  services: ['mysql'],
  env,
  paths,
});

const SUITES: Readonly<Record<string, Suite>> = {
  'database-kit': mysqlSuite({ MYSQL_INTEGRATION: '1' }, [
    'tests/external/database-kit/transaction.mysql.test.ts',
    'tests/external/database-kit/outbox.mysql.test.ts',
  ]),
  contracts: mysqlSuite({ MYSQL_INTEGRATION: '1' }, [
    'tests/modules/contracts/adapters/persistence/migrations/*.test.ts',
    'tests/modules/contracts/adapters/persistence/mysql-driver.test.ts',
    'tests/modules/contracts/adapters/persistence/drizzle-mysql.test.ts',
    'tests/modules/contracts/adapters/persistence/concurrent-create.drizzle-mysql.test.ts',
    'tests/modules/contracts/adapters/persistence/contract-contractor-schema.mysql.test.ts',
    'tests/modules/contracts/adapters/persistence/contract-taxonomy-refs.drizzle-mysql.test.ts',
    'tests/modules/contracts/adapters/persistence/renumber-by-vigencia.drizzle-mysql.test.ts',
    'tests/modules/contracts/adapters/persistence/contract-sequential-number-informed.drizzle-mysql.test.ts',
    'tests/modules/contracts/adapters/persistence/contract-repository-paged.integration.test.ts',
    'tests/modules/contracts/adapters/persistence/outbox-schema.test.ts',
    'tests/modules/contracts/adapters/persistence/repos/outbox-repository.drizzle.test.ts',
    'tests/modules/contracts/adapters/persistence/repos/find-expirable.mysql.test.ts',
    'tests/modules/contracts/adapters/persistence/job-run.drizzle-mysql.test.ts',
    'tests/modules/contracts/public-api/contract-number-read.drizzle-mysql.test.ts',
    'tests/modules/contracts/worker/outbox-worker.integration.test.ts',
  ]),
  auth: mysqlSuite({ MYSQL_INTEGRATION: '1' }, [
    'tests/modules/auth/adapters/persistence/refresh-token-repository.drizzle.test.ts',
    'tests/modules/auth/adapters/persistence/user-repository.drizzle.test.ts',
    'tests/modules/auth/adapters/persistence/user-query.drizzle.test.ts',
    'tests/modules/auth/adapters/persistence/role-repository.drizzle.test.ts',
    'tests/modules/auth/adapters/persistence/approver-authority.drizzle.test.ts',
    'tests/modules/auth/adapters/persistence/remove-etl-mass-approver-permission.drizzle.test.ts',
    'tests/modules/auth/adapters/persistence/schema-hardening.test.ts',
    'tests/modules/auth/adapters/persistence/login-lockout-store.drizzle.test.ts',
    'tests/modules/auth/adapters/persistence/password-reset-token-repository.drizzle.test.ts',
    'tests/modules/auth/adapters/persistence/concurrent-create.drizzle.test.ts',
  ]),
  partners: mysqlSuite({ MYSQL_INTEGRATION: '1' }, [
    'tests/modules/partners/adapters/persistence/repos/financier-repository.drizzle.test.ts',
    'tests/modules/partners/adapters/persistence/repos/supplier-repository.drizzle.test.ts',
    'tests/modules/partners/adapters/persistence/outbox-repository.drizzle-mysql.test.ts',
    'tests/modules/partners/adapters/persistence/repos/collaborator-repository.drizzle.test.ts',
    'tests/modules/partners/adapters/persistence/repos/collaborator-invite-token-repository.drizzle.test.ts',
    'tests/modules/partners/adapters/persistence/collaborator-personal-data.drizzle-mysql.test.ts',
    'tests/modules/partners/adapters/persistence/collaborator-pwd.drizzle-mysql.test.ts',
    'tests/modules/partners/adapters/persistence/repos/contract-count-store.drizzle.test.ts',
    'tests/jobs/partners/contract-count-backfill.integration.test.ts',
    'tests/modules/partners/adapters/persistence/repos/user-profile-repository.drizzle.test.ts',
    'tests/modules/partners/adapters/persistence/repos/suppliers-batch-reader.drizzle.test.ts',
    'tests/modules/partners/public-api/collaborator-projection.drizzle-mysql.test.ts',
    'tests/modules/partners/public-api/partners-read-port.integration.test.ts',
  ]),
  programs: mysqlSuite({ MYSQL_INTEGRATION: '1' }, [
    'tests/modules/programs/adapters/persistence/program-repository.mysql.test.ts',
    'tests/modules/programs/adapters/persistence/program-readers.mysql.test.ts',
  ]),
  'budget-plans': mysqlSuite({ MYSQL_INTEGRATION: '1' }, [
    'tests/modules/budget-plans/adapters/persistence/cost-structure.drizzle-mysql.test.ts',
    'tests/modules/budget-plans/adapters/persistence/budget-result.drizzle-mysql.test.ts',
    'tests/modules/budget-plans/adapters/persistence/plan-lifecycle.drizzle-mysql.test.ts',
    'tests/modules/budget-plans/adapters/persistence/consolidated.drizzle-mysql.test.ts',
    'tests/modules/budget-plans/adapters/persistence/drizzle-mysql.test.ts',
    'tests/modules/budget-plans/adapters/persistence/remove-budget-atomic.drizzle-mysql.test.ts',
    'tests/modules/budget-plans/adapters/persistence/plan-clone-writer.drizzle-mysql.test.ts',
    'tests/regression/budget-plans-1092/f02-race-false-orphan.mysql.test.ts',
    'tests/regression/budget-plans-1092/f03-concurrent-import-503.mysql.test.ts',
    'tests/regression/budget-plans-1092/f05-log-leaks-params.mysql.test.ts',
    'tests/regression/budget-plans-1092/f08-gap-lock-blocks-other-plans.mysql.test.ts',
    'tests/modules/budget-plans/public-api/budget-plans-read-port.integration.test.ts',
  ]),
  financial: mysqlSuite({ MYSQL_INTEGRATION: '1' }, [
    'tests/modules/financial/adapters/persistence/document-repository.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/document-repository-concurrency.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/document-identity-reader.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/document-identity-reservation.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/document-identity-backfill.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/http/draft-lifecycle.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/subcategory-ref-stamp.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/supplier-view-store.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/document-supplier-view-join.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/cedente-account-store.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/nsa-allocation.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/convenio-nsa-backfill.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/remittance-repository.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/remittance-read.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/van-return-quarantine-store.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/van-return-match-reader.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/bank-statement-repository.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/reconciliation-repository.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/reconciliation-reclassify.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/payable-status-width.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/expected-counterpart-store.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/match-suggestion.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/payable-list-view.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/manual-entry.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/manual-entry-taxonomy.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/manual-payment.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/payable-cas-concurrency.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/reconciliation-period.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/category-read.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/cost-center-read.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/fin-outbox-schema.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/document-outbox-atomic.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/reconciliation-outbox-atomic.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/statement-period-outbox-atomic.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/payable-document-view.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/payable-summary-by-ids-view.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/document-summary-by-ids-view.drizzle-mysql.test.ts',
    'tests/modules/financial/adapters/persistence/payable-reconciliation-view.drizzle-mysql.test.ts',
    'tests/modules/financial/public-api/suppliers-without-contract.drizzle-mysql.test.ts',
    'tests/modules/financial/public-api/suppliers-without-contract-top.drizzle-mysql.test.ts',
    'tests/modules/financial/public-api/dashboard-cost-centers.drizzle-mysql.test.ts',
    'tests/modules/financial/public-api/payment-position.drizzle-mysql.test.ts',
    'tests/modules/financial/public-api/payables-analysis.drizzle-mysql.test.ts',
    'tests/modules/financial/public-api/general-report.drizzle-mysql.test.ts',
    'tests/modules/financial/public-api/cashflow.drizzle-mysql.test.ts',
    'tests/modules/financial/public-api/cashflow-chart.drizzle-mysql.test.ts',
    'tests/modules/financial/public-api/realized-by-plan.drizzle-mysql.test.ts',
    'tests/modules/financial/public-api/realized-provisioned.drizzle-mysql.test.ts',
    'tests/modules/financial/public-api/realized-provisioned-subcategory.drizzle-mysql.test.ts',
    'tests/workers/supplier-view-projection/projection.integration.test.ts',
  ]),
  storage: {
    services: ['minio'],
    env: { STORAGE_INTEGRATION: '1' },
    paths: [
      'tests/modules/contracts/adapters/storage/s3.integration.test.ts',
      'tests/modules/financial/adapters/van/van-storage.s3.integration.test.ts',
    ],
  },
  photo: {
    services: ['minio'],
    env: { STORAGE_INTEGRATION: '1' },
    paths: ['tests/modules/auth/adapters/storage/profile-photo-storage.s3.integration.test.ts'],
  },
  logo: {
    services: ['minio'],
    env: { STORAGE_INTEGRATION: '1' },
    paths: ['tests/modules/programs/adapters/storage/logo-storage.s3.integration.test.ts'],
  },
  infra: {
    services: [],
    env: { COMPOSE_INTEGRATION: '1' },
    paths: ['tests/infra/mysql-compose.test.ts'],
  },
  notifications: {
    services: ['mailpit'],
    env: {
      NOTIFICATIONS_INTEGRATION: '1',
      EMAIL_PROVIDER: 'smtp',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: TEST_COMPOSE_ENV['MAILPIT_SMTP_PORT'] ?? '',
      SMTP_SECURE: 'false',
      SMTP_REQUIRE_TLS: 'false',
      SMTP_USER: 'ci',
      SMTP_PASS: 'ci',
      EMAIL_FROM: 'CI <ci@local>',
    },
    paths: ['tests/modules/notifications/**/*.test.ts'],
  },
};

/** Ambiente de todo comando do projeto de teste: sem ele, o compose resolve os nomes do dev. */
const composeEnv = (): NodeJS.ProcessEnv => ({ ...process.env, ...TEST_COMPOSE_ENV });

const dockerUp = (services: readonly string[]): number =>
  spawnSync('docker', composeUpArgs(services), { stdio: 'inherit', env: composeEnv() }).status ?? 1;

const diagnoseInfra = (services: readonly string[], status: number): void => {
  process.stderr.write(infraFailureMessage(services, status));
  try {
    const ids = spawnSync('docker', composePsIdsArgs(), { encoding: 'utf-8', env: composeEnv() })
      .stdout.split('\n')
      .filter((id) => id.length > 0);
    if (ids.length > 0) {
      process.stderr.write('── docker inspect (State) ──\n');
      spawnSync('docker', inspectStateArgs(ids), { stdio: 'inherit' });
    }
    process.stderr.write('── docker compose logs ──\n');
    spawnSync('docker', composeLogsArgs(), { stdio: 'inherit', env: composeEnv() });
  } catch (error) {
    process.stderr.write(`(diagnóstico indisponível: ${String(error)})\n`);
  }
};

const dockerDown = (): void => {
  spawnSync('docker', composeDownArgs(), { stdio: 'ignore', env: composeEnv() });
};

/**
 * Arquivos da suíte, com os globs expandidos.
 *
 * @param suite - a suíte a executar.
 * @returns caminhos relativos começando por `./`, a forma que o `bun test` trata como arquivo.
 * @throws quando um caminho declarado não casa arquivo algum.
 */
const testFilesOf = (suite: Suite): readonly string[] =>
  suite.paths.flatMap((pattern) => {
    const files = globSync(pattern).sort();
    if (files.length === 0) throw new Error(`nenhum arquivo de teste em ${pattern}`);
    return files.map((file) => `./${file}`);
  });

const runTests = (suite: Suite): number =>
  spawnSync('bun', ['test', `--timeout=${TEST_TIMEOUT_MS}`, ...testFilesOf(suite)], {
    stdio: 'inherit',
    env: { ...composeEnv(), ...suite.env },
  }).status ?? 1;

const main = (): number => {
  const name = process.argv[2];
  const suite = name === undefined ? undefined : SUITES[name];
  if (suite === undefined) {
    process.stderr.write(
      `uso: bun scripts/ci/test-integration.ts <suite>\nsuites: ${Object.keys(SUITES).join(', ')}\n`,
    );
    return EX_USAGE;
  }

  const backup: SecretBackup = backupAndWriteTestSecrets(SECRETS_DIR, TEST_SECRETS);
  try {
    if (suite.services.length > 0) {
      const up = dockerUp(suite.services);
      if (up !== 0) {
        diagnoseInfra(suite.services, up);
        return up;
      }
    }
    return runTests(suite);
  } finally {
    if (suite.services.length > 0) dockerDown();
    restoreSecrets(backup);
  }
};

process.exitCode = main();
