import { describe, it, before } from 'node:test';
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

import { mysqlTestContainer } from '#tests/support/mysql-conn.ts';

const HERE = import.meta.dirname;
const PROJECT_ROOT = resolve(HERE, '..', '..', '..', '..', '..', '..');
const DRIZZLE_MYSQL_CONFIG = join(PROJECT_ROOT, 'db/drizzle/contracts.ts');
const PACKAGE_JSON = join(PROJECT_ROOT, 'package.json');
const MIGRATIONS_DIR = join(
  PROJECT_ROOT,
  'src/modules/contracts/adapters/persistence/migrations/mysql',
);

interface ExecOk {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

const sh = (cmd: string, opts: { readonly timeoutMs?: number } = {}): ExecOk => {
  const r = spawnSync('bash', ['-c', cmd], {
    cwd: PROJECT_ROOT,
    encoding: 'utf-8',
    timeout: opts.timeoutMs ?? 30_000,
  });
  return { code: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
};

const dockerAvailable = (): boolean => sh('docker compose version').code === 0;

const findMigrationFile = (): string | null => {
  if (!existsSync(MIGRATIONS_DIR)) return null;
  const files = readdirSync(MIGRATIONS_DIR).filter(
    (f) => f.startsWith('0000_') && f.endsWith('.sql'),
  );
  if (files.length === 0) return null;
  return join(MIGRATIONS_DIR, files[0]!);
};

const readMigrationSql = (): string => {
  const file = findMigrationFile();
  if (file === null) return '';
  return readFileSync(file, 'utf-8');
};

const DUMMY_ROOT_PWD = 'rootpw-migration-test-only';
const CONTAINER = mysqlTestContainer();
const TEST_DB = 'core';

const MYSQL_CLI_FLAGS = `--protocol=tcp -h 127.0.0.1 -uroot -p"${DUMMY_ROOT_PWD}"`;

const dockerExecRoot = (sql: string, db = TEST_DB): ExecOk => {
  const escapedSql = sql.replace(/[\\"]/g, '\\$&');
  return sh(`docker exec ${CONTAINER} mysql ${MYSQL_CLI_FLAGS} -N -B -e "${escapedSql}" ${db}`, {
    timeoutMs: 15_000,
  });
};

const applyMigration = (): ExecOk => {
  const file = findMigrationFile();
  if (file === null) return { code: -1, stdout: '', stderr: 'migration file not found' };
  return sh(
    `sed -e 's|--> statement-breakpoint||g' "${file}" | docker exec -i ${CONTAINER} mysql ${MYSQL_CLI_FLAGS} ${TEST_DB}`,
    { timeoutMs: 30_000 },
  );
};

describe('CTR-DB-MIGRATION-MYSQL — CA-1/2: config files', () => {
  it('CA-1: db/drizzle/contracts.ts existe e tem dialect:mysql + schema/out corretos', () => {
    assert.ok(existsSync(DRIZZLE_MYSQL_CONFIG), `arquivo ${DRIZZLE_MYSQL_CONFIG} não encontrado`);
    const content = readFileSync(DRIZZLE_MYSQL_CONFIG, 'utf-8');
    assert.match(content, /dialect:\s*['"]mysql['"]/, 'config sem dialect:mysql');
    assert.match(content, /schemas\/mysql\.ts/, 'schema não aponta para mysql.ts');
    assert.match(content, /migrations\/mysql/, 'out não aponta para migrations/mysql');
  });

  it('CA-2: package.json#scripts.db:generate invoca drizzle-kit generate', () => {
    const pkg = JSON.parse(readFileSync(PACKAGE_JSON, 'utf-8')) as {
      scripts?: Record<string, string>;
    };
    const script = pkg.scripts?.['db:generate'];
    assert.ok(script, '"db:generate" não está em package.json#scripts');
    assert.match(script, /drizzle-kit\s+generate/, 'script não invoca drizzle-kit generate');
  });
});

describe('CTR-DB-MIGRATION-MYSQL — CA-3..9: SQL gerado contém estruturas esperadas', () => {
  it('CA-3: migrations/mysql/0000_*.sql existe', () => {
    const file = findMigrationFile();
    assert.ok(
      file !== null,
      `nenhum arquivo migrations/mysql/0000_*.sql encontrado. Rode 'pnpm db:generate:mysql' primeiro.`,
    );
  });

  it('CA-4: SQL cria 3 tabelas com prefix ctr_*', () => {
    const sql = readMigrationSql();
    assert.match(sql, /CREATE TABLE.*\bctr_contracts\b/i, 'CREATE TABLE ctr_contracts ausente');
    assert.match(sql, /CREATE TABLE.*\bctr_amendments\b/i, 'CREATE TABLE ctr_amendments ausente');
    assert.match(
      sql,
      /CREATE TABLE.*\bctr_contract_homologated_amendments\b/i,
      'CREATE TABLE ctr_contract_homologated_amendments ausente',
    );
  });

  it('CA-5: SQL cria os 3 índices declarados', () => {
    const sql = readMigrationSql();
    assert.match(sql, /\bctr_amendments_contract_id_idx\b/, 'índice contract_id ausente (F-H2)');
    assert.match(sql, /\bctr_contracts_status_idx\b/, 'índice status ausente (F-M2)');
    assert.match(sql, /\bctr_contracts_signed_at_idx\b/, 'índice signed_at ausente (F-M2)');
  });

  it('CA-6: SQL cria os 7 CHECKs (5 herdados com prefix + F-L1 + F-L2)', () => {
    const sql = readMigrationSql();
    const expectedChecks = [
      'ctr_contracts_original_period_kind_chk',
      'ctr_contracts_current_period_kind_chk',
      'ctr_contracts_status_chk',
      'ctr_amendments_kind_chk',
      'ctr_amendments_status_chk',
      'ctr_contracts_ended_at_consistency_chk',
      'ctr_amendments_homologation_completeness_chk',
    ];
    for (const name of expectedChecks) {
      assert.match(sql, new RegExp(`\\b${name}\\b`), `CHECK ${name} ausente do SQL`);
    }
  });

  it('CA-7: SQL cria FK ctr_amendments.contract_id -> ctr_contracts(id)', () => {
    const sql = readMigrationSql();
    assert.match(sql, /FOREIGN KEY[\s\S]*?contract_id[\s\S]*?REFERENCES[\s\S]*?ctr_contracts/i);
  });

  it('CA-8: SQL cria UNIQUE em ctr_contracts.sequential_number', () => {
    const sql = readMigrationSql();
    assert.match(sql, /UNIQUE[\s\S]{0,80}sequential_number/i);
  });

  it('CA-9: SQL cria PK composta (contract_id, amendment_id) em ctr_contract_homologated_amendments', () => {
    const sql = readMigrationSql();
    assert.match(
      sql,
      /PRIMARY KEY\s*\(?\s*`?contract_id`?\s*,\s*`?amendment_id`?\s*\)?/i,
      'PK composta (contract_id, amendment_id) ausente',
    );
  });
});

describe('CTR-DB-MIGRATION-MYSQL — CA-10..14: aplicação E2E contra MySQL real', () => {
  let appliedOk = false;
  let envReady = false;
  let skipReason = '';

  before(() => {
    if (process.env.MYSQL_INTEGRATION !== '1') {
      skipReason = 'MYSQL_INTEGRATION≠1 (rode `pnpm test:integration`)';
      return;
    }
    if (!dockerAvailable()) {
      skipReason = 'docker indisponível';
      return;
    }
    const inspect = sh(`docker inspect ${CONTAINER} --format '{{.State.Health.Status}}'`);
    if (inspect.code !== 0 || inspect.stdout.trim() !== 'healthy') {
      skipReason = `container ${CONTAINER} não está healthy (rode 'pnpm test:integration')`;
      return;
    }
    envReady = true;
    const dropR = dockerExecRoot('DROP DATABASE IF EXISTS core', 'mysql');
    if (dropR.code !== 0) {
      process.stderr.write(`DROP DATABASE falhou: ${dropR.stderr}\n`);
    }
    const createR = dockerExecRoot(
      'CREATE DATABASE core CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci',
      'mysql',
    );
    if (createR.code !== 0) {
      process.stderr.write(`CREATE DATABASE falhou: ${createR.stderr}\n`);
    }
    const r = applyMigration();
    appliedOk = r.code === 0;
    if (!appliedOk) {
      process.stderr.write(`apply migration falhou: ${r.stderr}\n`);
    }
  });

  it('CA-10: aplicar migration contra MySQL retorna exit 0', (t) => {
    if (!envReady) {
      t.skip(skipReason);
      return;
    }
    assert.ok(appliedOk, 'aplicação da migration falhou (ver stderr acima)');
  });

  it('CA-11: information_schema.tables lista as 3 tabelas ctr_*', (t) => {
    if (!envReady) {
      t.skip(skipReason);
      return;
    }
    const r = dockerExecRoot(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'core' ORDER BY table_name",
      'mysql',
    );
    assert.equal(r.code, 0, `query falhou: ${r.stderr}`);
    const lines = r.stdout
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    const expected = ['ctr_amendments', 'ctr_contract_homologated_amendments', 'ctr_contracts'];
    for (const tableName of expected) {
      assert.ok(
        lines.includes(tableName),
        `tabela ${tableName} ausente em information_schema; obtido: ${lines.join(', ')}`,
      );
    }
  });

  it('CA-12: information_schema.check_constraints contém os 7 CHECKs', (t) => {
    if (!envReady) {
      t.skip(skipReason);
      return;
    }
    const r = dockerExecRoot(
      "SELECT constraint_name FROM information_schema.check_constraints WHERE constraint_schema = 'core' ORDER BY constraint_name",
      'mysql',
    );
    assert.equal(r.code, 0, `query falhou: ${r.stderr}`);
    const got = r.stdout
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const expected = [
      'ctr_amendments_homologation_completeness_chk',
      'ctr_amendments_kind_chk',
      'ctr_amendments_status_chk',
      'ctr_contracts_current_period_kind_chk',
      'ctr_contracts_ended_at_consistency_chk',
      'ctr_contracts_original_period_kind_chk',
      'ctr_contracts_status_chk',
    ];
    for (const c of expected) {
      assert.ok(got.includes(c), `CHECK ${c} ausente; obtido: ${got.join(', ')}`);
    }
  });

  it('CA-13: INSERT que viola F-L1 (status=Active com ended_at populado) é rejeitado', (t) => {
    if (!envReady) {
      t.skip(skipReason);
      return;
    }
    const r = dockerExecRoot(
      `INSERT INTO ctr_contracts (
         id, sequential_number, title, objective, signed_at,
         original_value_cents, original_period_kind, original_period_start,
         current_value_cents, current_period_kind, current_period_start,
         status, ended_at
       ) VALUES (
         '00000000-0000-4000-8000-000000000001', 'TEST/2026', 't', 'o', NOW(3),
         1000, 'Fixed', NOW(3),
         1000, 'Fixed', NOW(3),
         'Active', NOW(3)
       )`,
    );
    assert.notEqual(r.code, 0, 'INSERT deveria ter sido rejeitado pelo CHECK F-L1');
    assert.match(r.stderr + r.stdout, /check\s+constraint|3819|violated/i);
  });

  it('CA-14: INSERT que viola F-L2 (status=Homologated sem completude) é rejeitado', (t) => {
    if (!envReady) {
      t.skip(skipReason);
      return;
    }
    const setup = dockerExecRoot(
      `INSERT INTO ctr_contracts (
         id, sequential_number, title, objective, signed_at,
         original_value_cents, original_period_kind, original_period_start,
         current_value_cents, current_period_kind, current_period_start,
         status, ended_at
       ) VALUES (
         '00000000-0000-4000-8000-000000000002', 'TEST/2026B', 't', 'o', NOW(3),
         1000, 'Fixed', NOW(3),
         1000, 'Fixed', NOW(3),
         'Active', NULL
       )`,
    );
    assert.equal(setup.code, 0, `setup contract falhou: ${setup.stderr}`);

    const r = dockerExecRoot(
      `INSERT INTO ctr_amendments (
         id, contract_id, amendment_number, description, created_at,
         kind, status
       ) VALUES (
         '00000000-0000-4000-8000-000000000003',
         '00000000-0000-4000-8000-000000000002',
         'AD 01-001/2026', 'd', NOW(3),
         'Misc', 'Homologated'
       )`,
    );
    assert.notEqual(r.code, 0, 'INSERT deveria ter sido rejeitado pelo CHECK F-L2');
    assert.match(r.stderr + r.stdout, /check\s+constraint|3819|violated/i);
  });
});
