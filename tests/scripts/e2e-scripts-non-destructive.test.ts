import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readdirSync } from 'node:fs';

const E2E_DIR = 'scripts/e2e';
const HELPER = '_e2e-env.pl';

const HELPERS: ReadonlySet<string> = new Set([HELPER, 'server-env.pl']);

const scriptsUnderTest = (): readonly string[] =>
  readdirSync(E2E_DIR)
    .filter((f) => f.endsWith('.pl') && !HELPERS.has(f))
    .map((f) => join(E2E_DIR, f));

describe('scripts de e2e — não destroem o ambiente de dev (#517)', () => {
  it('há scripts de e2e a verificar', () => {
    assert.ok(scriptsUnderTest().length > 0, 'nenhum script encontrado em scripts/e2e/');
  });

  it('nenhum script invoca `docker compose` diretamente — todos passam pelo projeto isolado', () => {
    for (const path of scriptsUnderTest()) {
      const body = readFileSync(path, 'utf8');
      assert.equal(
        /^\s*docker\s+compose\b/m.test(body) || /['"]docker['"]\s*,\s*['"]compose['"]/.test(body),
        false,
        `${path} chama 'docker compose' direto; use e2e_compose (projeto core-api-test)`,
      );
    }
  });

  it('nenhum script apaga secrets sem passar pelo backup', () => {
    for (const path of scriptsUnderTest()) {
      const body = readFileSync(path, 'utf8');
      assert.equal(
        /rm\s+-f\s+secrets\//.test(body) || /\bunlink\b[^;\n]*secrets\//.test(body),
        false,
        `${path} apaga secrets/ direto; use e2e_setup/e2e_teardown, que restauram os do dev`,
      );
    }
  });

  it('todo script carrega o helper — a lógica vive num lugar só', () => {
    for (const path of scriptsUnderTest()) {
      const body = readFileSync(path, 'utf8');
      assert.ok(body.includes(HELPER), `${path} não carrega ${HELPER}`);
    }
  });

  it('o projeto do helper é o mesmo do runner de integração', () => {
    const helper = readFileSync(join(E2E_DIR, HELPER), 'utf8');
    const runner = readFileSync('scripts/ci/compose-project.ts', 'utf8');
    const nameOf = (src: string): string | undefined => /core-api-test/.exec(src)?.[0];
    assert.equal(nameOf(helper), nameOf(runner));
    assert.equal(nameOf(helper), 'core-api-test');
  });
});

describe('scripts de e2e — backup/restore dos secrets, exercitado de verdade', () => {
  const runInSandbox = (script: string): string => {
    const sandbox = mkdtempSync(join(tmpdir(), 'e2e-secrets-'));
    try {
      mkdirSync(join(sandbox, 'secrets'), { recursive: true });
      const helperSrc = readFileSync(join(E2E_DIR, HELPER), 'utf8');
      writeFileSync(join(sandbox, 'helper.pl'), helperSrc);
      writeFileSync(
        join(sandbox, 'run.pl'),
        `use strict;\nuse warnings;\nrequire './helper.pl';\n${script}\n`,
      );
      execFileSync('perl', ['run.pl'], { cwd: sandbox, stdio: 'pipe' });
      return sandbox;
    } catch (e) {
      rmSync(sandbox, { recursive: true, force: true });
      throw e;
    }
  };

  it('secret preexistente do dev volta byte-a-byte depois do teardown', () => {
    const sandbox = runInSandbox(`
      open my $out, '>', 'secrets/mysql_root_password.txt' or die $!;
      print {$out} 'SENTINELA-DO-DEV';
      close $out;
      e2e_setup();
      # durante o teste, o valor é o efêmero
      open my $in, '<', 'secrets/mysql_root_password.txt' or die $!;
      my $during = do { local $/; <$in> };
      close $in;
      exit 1 unless $during =~ /rootpw-migration-test-only/;
      e2e_restore_secrets();
    `);
    try {
      const restored = readFileSync(join(sandbox, 'secrets/mysql_root_password.txt'), 'utf8');
      assert.equal(restored, 'SENTINELA-DO-DEV');
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });

  it('secret que NÃO existia antes é removido, não deixado para trás', () => {
    const sandbox = runInSandbox(`
      e2e_setup();
      e2e_restore_secrets();
    `);
    try {
      assert.equal(
        existsSync(join(sandbox, 'secrets/mysql_root_password.txt')),
        false,
        'quem não tinha secrets deve continuar sem — não herdar os de teste',
      );
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });
});
