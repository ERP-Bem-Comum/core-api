import { describe, it, before } from 'node:test';
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

import type {
  MysqlConnectOptions,
  MysqlDriverError,
  MysqlHandle,
} from '#src/modules/contracts/adapters/persistence/drivers/mysql-driver.ts';
import { openMysql } from '#src/modules/contracts/adapters/persistence/drivers/mysql-driver.ts';
import { mysqlTestConnectionString, mysqlTestContainer } from '#tests/support/mysql-conn.ts';

const HERE = import.meta.dirname;
const PROJECT_ROOT = resolve(HERE, '..', '..', '..', '..', '..');
const PACKAGE_JSON = join(PROJECT_ROOT, 'package.json');

const VALID_CONN = mysqlTestConnectionString();
const BAD_AUTH_CONN = mysqlTestConnectionString({
  user: 'invalid',
  password: 'invalid',
  database: 'inexistente',
});

const integrationEnabled = (): boolean => process.env.MYSQL_INTEGRATION === '1';
const skipReason = (): string =>
  integrationEnabled() ? 'unexpected' : 'MYSQL_INTEGRATION≠1 (rode `pnpm test:integration`)';

const DUMMY_ROOT_PWD = 'rootpw-migration-test-only';
const CONTAINER = mysqlTestContainer();
const resetCoreDatabase = (): void => {
  spawnSync(
    'bash',
    [
      '-c',
      `docker exec ${CONTAINER} mysql --protocol=tcp -h 127.0.0.1 -uroot -p"${DUMMY_ROOT_PWD}" -e "DROP DATABASE IF EXISTS core; CREATE DATABASE core CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;" mysql`,
    ],
    { encoding: 'utf-8', timeout: 15_000 },
  );
};

describe('CTR-DB-DRIVER-MYSQL — CA-1: dependência mysql2', () => {
  it('CA-1: package.json#dependencies.mysql2 é major 3', () => {
    const pkg = JSON.parse(readFileSync(PACKAGE_JSON, 'utf-8')) as {
      dependencies?: Record<string, string>;
    };
    const v = pkg.dependencies?.['mysql2'];
    assert.ok(v, 'mysql2 não declarado em dependencies');
    assert.match(v, /^\^?3\./, `mysql2 deve ser major 3 (atual: ${v})`);
  });
});

describe('CTR-DB-DRIVER-MYSQL — CA-2: shape do mysql-driver.ts', () => {
  it('CA-2: openMysql é uma função async com a assinatura esperada', () => {
    assert.equal(typeof openMysql, 'function');
    assert.equal(openMysql.length, 1, 'openMysql deve receber 1 argumento (MysqlConnectOptions)');
  });

  it('CA-2: tipos exportados (validação via import — basta o arquivo compilar)', () => {
    type _Opts = MysqlConnectOptions;
    type _Handle = MysqlHandle;
    type _Err = MysqlDriverError;
    assert.ok(true);
  });
});

describe('CTR-DB-DRIVER-MYSQL — CA-5..8: runtime contra MySQL real', () => {
  let envReady = false;
  let skipMsg = '';

  before(() => {
    if (!integrationEnabled()) {
      skipMsg = skipReason();
      return;
    }
    envReady = true;
  });

  it('CA-5: openMysql contra container healthy retorna ok(handle)', async (t) => {
    if (!envReady) {
      t.skip(skipMsg);
      return;
    }
    const r = await openMysql({ connectionString: VALID_CONN, applyMigrations: false });
    assert.ok(r.ok, `openMysql falhou: ${!r.ok ? r.error : ''}`);
    if (!r.ok) return;
    await r.value.close();
  });

  it('CA-6: openMysql contra credenciais inválidas retorna mysql-driver-connect-failed', async (t) => {
    if (!envReady) {
      t.skip(skipMsg);
      return;
    }
    const r = await openMysql({ connectionString: BAD_AUTH_CONN, applyMigrations: false });
    assert.equal(r.ok, false, 'esperado err');
    if (r.ok) return;
    assert.equal(r.error, 'mysql-driver-connect-failed');
  });

  it('CA-7: openMysql com string mal-formada retorna mysql-driver-connection-string-invalid', async (t) => {
    if (!envReady) {
      t.skip(skipMsg);
      return;
    }
    const r = await openMysql({
      connectionString: 'http://not-a-mysql-url',
      applyMigrations: false,
    });
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.equal(r.error, 'mysql-driver-connection-string-invalid');
  });

  it('CA-8: openMysql com applyMigrations: true é idempotente (duas chamadas seguidas)', async (t) => {
    if (!envReady) {
      t.skip(skipMsg);
      return;
    }
    resetCoreDatabase();

    const r1 = await openMysql({ connectionString: VALID_CONN, applyMigrations: true });
    assert.ok(r1.ok, `1ª openMysql falhou: ${!r1.ok ? r1.error : ''}`);
    if (!r1.ok) return;
    await r1.value.close();

    const r2 = await openMysql({ connectionString: VALID_CONN, applyMigrations: true });
    assert.ok(r2.ok, `2ª openMysql falhou: ${!r2.ok ? r2.error : ''}`);
    if (!r2.ok) return;
    await r2.value.close();
  });
});
