import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import {
  mysqlTestConnectionString,
  mysqlTestContainer,
  mysqlTestUrl,
  MYSQL_TEST_HOST,
  MYSQL_TEST_DEFAULT_PORT,
} from '../support/mysql-conn.ts';

const FROZEN_DEFAULT_CONN = 'mysql://root:rootpw-migration-test-only@127.0.0.1:3306/core';

describe('mysqlTestConnectionString — CA2 (compatibilidade retroativa)', () => {
  it('sem MYSQL_PORT, a conn é EXATAMENTE o literal congelado', () => {
    const env = {};
    const conn = mysqlTestConnectionString({ env });
    assert.equal(conn, FROZEN_DEFAULT_CONN);
  });
});

describe('mysqlTestConnectionString — CA3 (override de porta)', () => {
  it('MYSQL_PORT=3310 → a conn aponta para 3310', () => {
    const conn = mysqlTestConnectionString({ env: { MYSQL_PORT: '3310' } });
    assert.equal(conn, 'mysql://root:rootpw-migration-test-only@127.0.0.1:3310/core');
  });

  it('MYSQL_PORT=3310 → a conn NÃO contém a substring "3306"', () => {
    const conn = mysqlTestConnectionString({ env: { MYSQL_PORT: '3310' } });
    assert.equal(conn.includes('3306'), false, `fallback silencioso à 3306 detectado em: ${conn}`);
  });
});

describe('mysqlTestConnectionString — CA4 (sem fallback silencioso à 3306)', () => {
  it('MYSQL_PORT=9999 (porta provável sem MySQL) → conn aponta :9999, nunca :3306', () => {
    const conn = mysqlTestConnectionString({ env: { MYSQL_PORT: '9999' } });
    assert.equal(conn, 'mysql://root:rootpw-migration-test-only@127.0.0.1:9999/core');
    assert.equal(conn.includes('3306'), false);
  });
});

describe('mysqlTestConnectionString — endurecimento MYSQL_PORT vazio/branco', () => {
  for (const blank of ['', '   ']) {
    it(`MYSQL_PORT=${JSON.stringify(blank)} → cai no default 3306 (não vira ":/core")`, () => {
      const conn = mysqlTestConnectionString({ env: { MYSQL_PORT: blank } });
      assert.equal(conn, FROZEN_DEFAULT_CONN);
      assert.equal(conn.includes(':/core'), false, `porta vazia vazou como ":/core" em: ${conn}`);
    });
  }
});

describe('mysqlTestConnectionString — overrides user/password/database', () => {
  it('override user+password (ex.: mysql://core:pw@...)', () => {
    const conn = mysqlTestConnectionString({ user: 'core', password: 'pw', env: {} });
    assert.equal(conn, 'mysql://core:pw@127.0.0.1:3306/core');
  });

  it('override database (ex.: .../inexistente — caminho de erro de conexão)', () => {
    const conn = mysqlTestConnectionString({
      user: 'invalid',
      password: 'invalid',
      database: 'inexistente',
      env: {},
    });
    assert.equal(conn, 'mysql://invalid:invalid@127.0.0.1:3306/inexistente');
  });

  it('override de credencial + MYSQL_PORT juntos (porta e usuário)', () => {
    const conn = mysqlTestConnectionString({
      user: 'core_app',
      password: 'apppw-migration-test-only',
      env: { MYSQL_PORT: '3310' },
    });
    assert.equal(conn, 'mysql://core_app:apppw-migration-test-only@127.0.0.1:3310/core');
  });
});

describe('mysqlTestUrl — CA5 (precedência de MYSQL_TEST_URL)', () => {
  it('com MYSQL_TEST_URL presente → retorna-a verbatim (precedência preservada)', () => {
    const override = 'mysql://root:rootpw-migration-test-only@db-ci:7777/core';
    const url = mysqlTestUrl({ MYSQL_TEST_URL: override });
    assert.equal(url, override);
  });

  it('sem MYSQL_TEST_URL → cai na connectionString default', () => {
    const url = mysqlTestUrl({});
    assert.equal(url, FROZEN_DEFAULT_CONN);
  });

  it('sem MYSQL_TEST_URL mas com MYSQL_PORT → connectionString honra a porta', () => {
    const url = mysqlTestUrl({ MYSQL_PORT: '3310' });
    assert.equal(url, 'mysql://root:rootpw-migration-test-only@127.0.0.1:3310/core');
  });
});

describe('mysql-conn — constantes exportadas', () => {
  it('MYSQL_TEST_HOST === "127.0.0.1" (host fora de escopo — não parametrizável)', () => {
    assert.equal(MYSQL_TEST_HOST, '127.0.0.1');
  });

  it('MYSQL_TEST_DEFAULT_PORT === "3306"', () => {
    assert.equal(MYSQL_TEST_DEFAULT_PORT, '3306');
  });
});

describe('mysqlTestContainer — nome do container pelo prefixo do projeto', () => {
  it('sem CORE_API_NAME_PREFIX, é o container do dev', () => {
    assert.equal(mysqlTestContainer({}), 'core-api-mysql');
  });

  it('CORE_API_NAME_PREFIX em branco cai no do dev', () => {
    assert.equal(mysqlTestContainer({ CORE_API_NAME_PREFIX: '  ' }), 'core-api-mysql');
  });

  it('com o prefixo do projeto de teste, aponta para o container de teste', () => {
    assert.equal(
      mysqlTestContainer({ CORE_API_NAME_PREFIX: 'core-api-test' }),
      'core-api-test-mysql',
    );
  });
});
