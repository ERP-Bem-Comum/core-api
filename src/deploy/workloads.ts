/**
 * Capacidade externa que o ambiente precisa fornecer para a unidade funcionar.
 *
 */
export type Capability =
  | Readonly<{ kind: 'mysql'; version: '8.4' }>
  | Readonly<{ kind: 's3-compat' }>
  | Readonly<{ kind: 'smtp' }>
  | Readonly<{ kind: 'filesystem' }>;

/**
 * Relação entre variáveis que nenhuma lista sozinha expressa.
 *
 */
export type EnvConstraint =
  | Readonly<{ rule: 'all-or-none'; envs: readonly string[]; because: string }>
  | Readonly<{ rule: 'xor'; envs: readonly string[]; because: string }>
  | Readonly<{ rule: 'at-least-one'; envs: readonly string[]; because: string }>;

/**
 * Se a unidade tem execução observada no ambiente ou existe apenas declarada aqui.
 *
 */
export type Provisioning = 'provisioned' | 'declared-only';

/**
 * Campos comuns a todo regime de execução.
 *
 */
type Common = Readonly<{
  /** Nome da unidade; casa com `/ecs/erp-bem-comum-<name>-<env>`. */
  name: string;
  /** Argumentos do processo. O primeiro elemento é sempre `node`. */
  command: readonly string[];
  /** O que o ambiente precisa fornecer. */
  requires: readonly Capability[];
  /** Obrigatórias — ausência derruba o boot (ADR-0068). */
  env: readonly string[];
  /** Têm substituto no código; ausência não derruba. */
  envWithDefault: readonly string[];
  /** Obrigatórias apenas sob `NODE_ENV=production`. */
  envProductionOnly: readonly string[];
  /** Relações entre variáveis que as listas acima não expressam. */
  constraints: readonly EnvConstraint[];
  /**
   * Unidades que precisam ter concluído com sucesso antes desta começar.
   *
   */
  dependsOn: readonly string[];
  /** Se há execução observada no ambiente. */
  provisioning: Provisioning;
  /** Motivo da aposentadoria, quando a unidade não deve mais ser executada. */
  retired?: string;
}>;

/**
 * Unidade executável deste repositório, discriminada pelo regime de execução.
 *
 */
export type Workload =
  | (Common &
      Readonly<{
        kind: 'service';
        /**
         * Segundos entre o `SIGTERM` e o `SIGKILL`.
         *
         */
        stopTimeoutSeconds: number;
      }>)
  | (Common & Readonly<{ kind: 'task' }>)
  | (Common &
      Readonly<{
        kind: 'scheduled';
        /** Expressão cron, no dialeto de 6 campos do EventBridge Scheduler. */
        cron: string;
        /** Fuso em que o cron é avaliado. Explícito sempre — o cutoff de negócio depende dele. */
        timezone: string;
      }>);

/** MySQL 8.4 — o único dialeto do projeto (ADR-0020). */
const MYSQL: Capability = { kind: 'mysql', version: '8.4' };

/** Ajuste fino da borda HTTP; todos com default em `shared/http/config.ts`. */
const HTTP_TUNING = [
  'PORT',
  'HOST',
  'CORS_ORIGINS',
  'RATE_LIMIT_MAX',
  'RATE_LIMIT_WINDOW',
  'TRUST_PROXY',
  'REQUEST_TIMEOUT_MS',
  'KEEP_ALIVE_TIMEOUT_MS',
  'LOG_LEVEL',
  'NODE_ENV',
] as const;

/** Prefixos do bucket da VAN; cada um tem default em `van-s3-config.ts`. */
const VAN_S3_PREFIXES = [
  'VAN_S3_PREFIX_OUTBOUND',
  'VAN_S3_PREFIX_PROCESSED',
  'VAN_S3_PREFIX_FAILED',
  'VAN_S3_PREFIX_RETURNS',
  'VAN_S3_PREFIX_STATUS',
  'VAN_S3_PREFIX_SANDBOX',
] as const;

/**
 * Rota de sandbox da VAN.
 *
 */
const VAN_SANDBOX = [
  'VAN_SANDBOX_TOKEN',
  'VAN_SANDBOX_S3_REGION',
  'VAN_SANDBOX_S3_BUCKET',
  'VAN_SANDBOX_S3_ENDPOINT',
  'VAN_SANDBOX_S3_ACCESS_KEY_ID',
  'VAN_SANDBOX_S3_SECRET_ACCESS_KEY',
  'VAN_SANDBOX_S3_FORCE_PATH_STYLE',
  'VAN_SANDBOX_S3_PREFIX',
] as const;

/** Cadência do consumidor de outbox; todas com default em `<módulo>/worker/config.ts`. */
const OUTBOX_TUNING = [
  'OUTBOX_BATCH_SIZE',
  'OUTBOX_MAX_ATTEMPTS',
  'OUTBOX_POLL_MS',
  'OUTBOX_IDLE_SLEEP_MS',
  'OUTBOX_CONSUMER_ID',
  'OUTBOX_LOG_FILE',
] as const;

/**
 * Catálogo das unidades executáveis do core-api.
 *
 */
export const WORKLOADS = [
  {
    kind: 'service',
    name: 'backend',
    dependsOn: ['migrate', 'sync-permissions'],
    command: ['node', 'src/server.ts'],
    requires: [MYSQL, { kind: 's3-compat' }],
    stopTimeoutSeconds: 30,
    provisioning: 'provisioned',
    env: [
      'AUTH_DRIVER',
      'CONTRACTS_DRIVER',
      'PARTNERS_DRIVER',
      'PROGRAMS_DRIVER',
      'FINANCIAL_DRIVER',
      'BUDGET_PLANS_DRIVER',
      'REPORTS_DRIVER',
      'AUTH_DATABASE_URL',
      'CONTRACTS_DATABASE_URL',
      'PARTNERS_DATABASE_URL',
      'PROGRAMS_DATABASE_URL',
      'FINANCIAL_DATABASE_URL',
      'BUDGET_PLANS_DATABASE_URL',
      'S3_REGION',
      'S3_BUCKET',
      'VAN_S3_REGION',
      'VAN_S3_BUCKET',
      'PROGRAMS_LOGO_S3_ENDPOINT',
      'PROGRAMS_LOGO_S3_BUCKET',
    ],
    envProductionOnly: [
      'AUTH_JWT_PRIVATE_KEY',
      'AUTH_JWT_PUBLIC_KEY',
      'AUTH_RESET_BASE_URL',
      'AUTH_ACTIVATION_BASE_URL',
      'PARTNERS_SELF_REGISTRATION_BASE_URL',
    ],
    envWithDefault: [
      ...HTTP_TUNING,
      ...VAN_S3_PREFIXES,
      ...VAN_SANDBOX,
      'REPORTS_DATABASE_URL',
      'REPORTS_FINANCIAL_DATABASE_URL',
      'REPORTS_CONTRACTS_DATABASE_URL',
      'REPORTS_BUDGET_PLANS_DATABASE_URL',
      'S3_ENDPOINT',
      'S3_ACCESS_KEY_ID',
      'S3_SECRET_ACCESS_KEY',
      'S3_FORCE_PATH_STYLE',
      'VAN_S3_ENDPOINT',
      'VAN_S3_ACCESS_KEY_ID',
      'VAN_S3_SECRET_ACCESS_KEY',
      'VAN_S3_FORCE_PATH_STYLE',
      'PROGRAMS_LOGO_S3_REGION',
      'PROGRAMS_LOGO_S3_ACCESS_KEY_ID',
      'PROGRAMS_LOGO_S3_SECRET_ACCESS_KEY',
      'PROGRAMS_LOGO_S3_FORCE_PATH_STYLE',
      'AUTH_RBAC_MODE',
      'AUTH_SEED_JSON',
      'CORE_API_E2E',
      'AUTH_LOGIN_RATE_LIMIT_MAX',
      'AUTH_LOGIN_RATE_LIMIT_WINDOW',
      'CONTRACTS_READER_URL',
      'PARTNERS_READER_URL',
    ],
    constraints: [
      {
        rule: 'all-or-none',
        envs: ['S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'],
        because: 'uma sem a outra é config pela metade; ausentes caem na provider chain do IAM',
      },
      {
        rule: 'all-or-none',
        envs: ['VAN_S3_ACCESS_KEY_ID', 'VAN_S3_SECRET_ACCESS_KEY'],
        because: 'mesmo XOR do bloco S3, aplicado ao bucket da VAN',
      },
    ],
  },
  {
    kind: 'service',
    name: 'worker-outbox',
    dependsOn: ['migrate'],
    command: ['node', 'src/workers/runner/run.ts'],
    requires: [MYSQL],
    stopTimeoutSeconds: 30,
    provisioning: 'provisioned',
    env: ['WORKER_GROUP', 'CONTRACTS_DATABASE_URL', 'PARTNERS_DATABASE_URL'],
    envProductionOnly: [],
    envWithDefault: [...OUTBOX_TUNING, ...HTTP_TUNING],
    constraints: [],
  },
  {
    kind: 'service',
    name: 'worker-projections',
    dependsOn: ['migrate'],
    command: ['node', 'src/workers/runner/run.ts'],
    requires: [MYSQL],
    stopTimeoutSeconds: 30,
    provisioning: 'provisioned',
    env: [
      'WORKER_GROUP',
      'CONTRACTS_DATABASE_URL',
      'PARTNERS_DATABASE_URL',
      'FINANCIAL_DATABASE_URL',
    ],
    envProductionOnly: [],
    envWithDefault: [...OUTBOX_TUNING, ...HTTP_TUNING],
    constraints: [],
  },
  {
    kind: 'service',
    name: 'worker-email',
    dependsOn: ['migrate'],
    command: ['node', 'src/workers/runner/run.ts'],
    requires: [MYSQL, { kind: 'smtp' }],
    stopTimeoutSeconds: 30,
    provisioning: 'provisioned',
    env: ['WORKER_GROUP', 'AUTH_DATABASE_URL'],
    envProductionOnly: [],
    envWithDefault: [
      ...HTTP_TUNING,
      'EMAIL_PROVIDER',
      'PARTNERS_DATABASE_URL',
      'EMAIL_RATE_LIMIT_MAX',
      'EMAIL_RATE_LIMIT_WINDOW_MS',
      'EMAIL_FROM_ALLOWED_DOMAINS',
      'EMAIL_FROM_NOTIFICATION',
      'EMAIL_SANDBOX_TO',
    ],
    constraints: [
      {
        rule: 'at-least-one',
        envs: [
          'EMAIL_FROM',
          'EMAIL_FROM_RESET',
          'AUTH_RESET_FROM',
          'EMAIL_FROM_INVITE',
          'AUTH_INVITE_FROM',
        ],
        because: 'sem nenhum remetente configurado a spec de e-mail não monta',
      },
    ],
  },
  {
    kind: 'service',
    name: 'worker-van',
    dependsOn: ['migrate'],
    command: ['node', 'src/workers/runner/run.ts'],
    requires: [MYSQL, { kind: 's3-compat' }],
    stopTimeoutSeconds: 30,
    provisioning: 'declared-only',
    env: ['WORKER_GROUP', 'FINANCIAL_DATABASE_URL', 'VAN_S3_REGION', 'VAN_S3_BUCKET'],
    envProductionOnly: [],
    envWithDefault: [
      ...HTTP_TUNING,
      ...VAN_S3_PREFIXES,
      'VAN_S3_ENDPOINT',
      'VAN_S3_FORCE_PATH_STYLE',
    ],
    constraints: [
      {
        rule: 'all-or-none',
        envs: ['VAN_S3_ACCESS_KEY_ID', 'VAN_S3_SECRET_ACCESS_KEY'],
        because: 'XOR de credenciais; ausentes caem na provider chain do IAM',
      },
    ],
  },
  {
    kind: 'task',
    name: 'migrate',
    dependsOn: [],
    command: ['node', 'src/jobs/migrate/run.ts'],
    requires: [MYSQL],
    provisioning: 'provisioned',
    env: ['MIGRATE_DATABASE_URL'],
    envProductionOnly: [],
    envWithDefault: [...HTTP_TUNING],
    constraints: [],
  },
  {
    kind: 'task',
    name: 'sync-permissions',
    dependsOn: ['migrate'],
    command: ['node', 'src/jobs/auth/sync-permissions/run.ts'],
    requires: [MYSQL],
    provisioning: 'provisioned',
    env: ['AUTH_DATABASE_URL'],
    envProductionOnly: [],
    envWithDefault: [...HTTP_TUNING],
    constraints: [],
  },
  {
    kind: 'task',
    name: 'payable-view-backfill',
    dependsOn: ['migrate'],
    command: ['node', 'src/jobs/financial/payable-view-backfill/run.ts'],
    requires: [MYSQL],
    provisioning: 'provisioned',
    env: ['FINANCIAL_DATABASE_URL'],
    envProductionOnly: [],
    envWithDefault: [...HTTP_TUNING],
    constraints: [],
  },
  {
    kind: 'task',
    name: 'supplier-view-backfill',
    dependsOn: ['migrate'],
    command: ['node', 'src/jobs/financial/supplier-view-backfill/run.ts'],
    requires: [MYSQL],
    provisioning: 'declared-only',
    env: ['PARTNERS_DATABASE_URL', 'FINANCIAL_DATABASE_URL'],
    envProductionOnly: [],
    envWithDefault: [...HTTP_TUNING],
    constraints: [],
  },
  {
    kind: 'task',
    name: 'contract-count-backfill',
    dependsOn: ['migrate'],
    command: ['node', 'src/jobs/partners/contract-count-backfill/run.ts'],
    requires: [MYSQL],
    provisioning: 'declared-only',
    env: ['CONTRACTS_DATABASE_URL', 'PARTNERS_DATABASE_URL'],
    envProductionOnly: [],
    envWithDefault: [...HTTP_TUNING],
    constraints: [],
  },
  {
    kind: 'task',
    name: 'renumber-by-vigencia',
    dependsOn: ['migrate'],
    command: ['node', 'src/jobs/contracts/renumber-by-vigencia/run.ts'],
    requires: [MYSQL],
    provisioning: 'declared-only',
    retired: 'backfill pontual da #425, executado em produção em 31/07/2026; não reexecutar',
    env: ['CONTRACTS_DATABASE_URL'],
    envProductionOnly: [],
    envWithDefault: [...HTTP_TUNING],
    constraints: [],
  },
  {
    kind: 'scheduled',
    name: 'contracts-sweeper',
    dependsOn: ['migrate'],
    command: ['node', 'src/jobs/contracts/sweeper/run.ts'],
    requires: [MYSQL, { kind: 'filesystem' }],
    cron: 'cron(5 0 * * ? *)',
    timezone: 'America/Sao_Paulo',
    provisioning: 'declared-only',
    env: [],
    envProductionOnly: [],
    envWithDefault: [...HTTP_TUNING, 'SWEEP_BATCH_SIZE'],
    constraints: [
      {
        rule: 'xor',
        envs: ['CONTRACTS_DATABASE_URL', 'CONTRACTS_DATABASE_URL_FILE'],
        because: 'as duas juntas devolvem sweeper-ambiguous-connection-config',
      },
    ],
  },
  {
    kind: 'scheduled',
    name: 'outbox-sweeper',
    dependsOn: ['migrate'],
    command: ['node', 'src/jobs/shared/outbox-sweeper/run.ts'],
    requires: [MYSQL],
    cron: 'cron(0 * * * ? *)',
    timezone: 'America/Sao_Paulo',
    provisioning: 'declared-only',
    env: ['CONTRACTS_DATABASE_URL'],
    envProductionOnly: [],
    envWithDefault: [
      ...HTTP_TUNING,
      'OUTBOX_CONSUMER_ID',
      'PARTNERS_DATABASE_URL',
      'FINANCIAL_DATABASE_URL',
      'AUTH_DATABASE_URL',
    ],
    constraints: [],
  },
] as const satisfies readonly Workload[];
