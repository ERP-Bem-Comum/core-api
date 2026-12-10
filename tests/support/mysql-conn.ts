import process from 'node:process';

export const MYSQL_TEST_HOST = '127.0.0.1';
export const MYSQL_TEST_DEFAULT_PORT = '3306';

type TestEnv = Readonly<Record<string, string | undefined>>;

export type MysqlTestConnOptions = Readonly<{
  user?: string;
  password?: string;
  database?: string;
  env?: TestEnv;
}>;

const resolvePort = (env: TestEnv): string => {
  const raw = (env['MYSQL_PORT'] ?? '').trim();
  return raw === '' ? MYSQL_TEST_DEFAULT_PORT : raw;
};

export const mysqlTestConnectionString = (opts: MysqlTestConnOptions = {}): string => {
  const user = opts.user ?? 'root';
  const password = opts.password ?? 'rootpw-migration-test-only';
  const database = opts.database ?? 'core';
  const port = resolvePort(opts.env ?? process.env);
  return `mysql://${user}:${password}@${MYSQL_TEST_HOST}:${port}/${database}`;
};

/**
 * Nome do container MySQL alvo de `docker exec`: `<CORE_API_NAME_PREFIX>-mysql`, com
 * `core-api-mysql` (o do dev) quando a variável falta ou está em branco.
 *
 * @param env - ambiente lido, `process.env` por padrão
 * @returns o nome do container
 * @see tests/support/mysql-conn.test.ts
 */
export const mysqlTestContainer = (env: TestEnv = process.env): string => {
  const raw = (env['CORE_API_NAME_PREFIX'] ?? '').trim();
  return `${raw === '' ? 'core-api' : raw}-mysql`;
};

export const mysqlTestUrl = (env: TestEnv = process.env): string =>
  env['MYSQL_TEST_URL'] ?? mysqlTestConnectionString({ env });
