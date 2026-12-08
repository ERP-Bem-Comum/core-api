import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PROJECT_ROOT, filesContaining } from '../support/source-scan.ts';

const TESTS_ROOT = join(PROJECT_ROOT, 'tests');

const NEEDLE = '127.0.0.1:3306';

const EXCLUDED_DIRS = new Set(['reports']);

const ALLOWLIST: readonly string[] = [
  'tests/support/mysql-conn.ts',
  'tests/support/mysql-conn.test.ts',
  'tests/cleanup/mysql-test-port-single-source.test.ts',
  'tests/jobs/auth/sync-permissions.drizzle-mysql.test.ts',
];

const filesContainingNeedle = (): readonly string[] =>
  filesContaining(TESTS_ROOT, NEEDLE, { excludeTopLevel: [...EXCLUDED_DIRS] });

describe('MYSQL-TEST-PORT — CA1: nenhum literal 127.0.0.1:3306 fora da allowlist', () => {
  it('offenders fora da allowlist === [] (hoje: 68 → RED; W1 migra para 0)', () => {
    const allow = new Set(ALLOWLIST);
    const offenders = filesContainingNeedle().filter((f) => !allow.has(f));
    assert.deepEqual(
      offenders,
      [],
      `Arquivos ainda fixam "${NEEDLE}" fora da allowlist (migrar para o helper mysql-conn):\n${offenders.join('\n')}`,
    );
  });

  it('a allowlist está pinada (não cresce em silêncio)', () => {
    assert.deepEqual([...ALLOWLIST].sort(), [
      'tests/cleanup/mysql-test-port-single-source.test.ts',
      'tests/jobs/auth/sync-permissions.drizzle-mysql.test.ts',
      'tests/support/mysql-conn.test.ts',
      'tests/support/mysql-conn.ts',
    ]);
  });
});

describe('MYSQL-TEST-PORT — CA7: runner usa a fonte única de porta', () => {
  const runner = join(PROJECT_ROOT, 'scripts/ci/test-integration.ts');
  const content = readFileSync(runner, 'utf-8');

  it('não mantém sua própria derivação de porta default (sem `MYSQL_PORT ?? ...` inline)', () => {
    assert.doesNotMatch(
      content,
      /process\.env\[['"]MYSQL_PORT['"]\]\s*\?\?/,
      'runner ainda deriva a porta por conta própria — deve delegar ao helper mysql-conn',
    );
  });

  it('não constrói a conn inline com host:porta interpolada (`127.0.0.1:${...}`)', () => {
    assert.doesNotMatch(
      content,
      /127\.0\.0\.1:\$\{/,
      'runner ainda monta a conn inline — deve delegar ao helper mysql-conn',
    );
  });

  it('se monta conexão MySQL, consome o helper mysql-conn', () => {
    const buildsConnection = /mysqlTestConnectionString|mysql:\/\//.test(content);
    if (!buildsConnection) return;
    assert.match(
      content,
      /mysql-conn/,
      'runner monta conexão MySQL sem o helper mysql-conn — deve importar a fonte única',
    );
  });
});

describe('MYSQL-TEST-PORT — CA6: caso protegido (sync-permissions) intacto', () => {
  const protectedFile = join(
    PROJECT_ROOT,
    'tests/jobs/auth/sync-permissions.drizzle-mysql.test.ts',
  );
  const content = readFileSync(protectedFile, 'utf-8');

  it("AUTH_SYNC_TEST_DATABASE_URL ?? '' segue sem default de conexão", () => {
    assert.match(content, /AUTH_SYNC_TEST_DATABASE_URL['"]\]\s*\?\?\s*''/);
  });

  it('não passou a consumir o helper mysql-conn (nenhum caminho novo até um banco com dados)', () => {
    assert.doesNotMatch(content, /mysql-conn/);
  });
});
