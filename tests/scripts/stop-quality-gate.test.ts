import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import { gitFixtureEnv } from '../support/git-fixture.ts';

const REPO_ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));

const FAILING_TEST_SCRIPT = 'node -e "process.exit(1)"';

const NOOP_SCRIPT = 'node -e "process.exit(0)"';

const git = (dir: string, ...args: readonly string[]): void => {
  spawnSync('git', args, { cwd: dir, env: gitFixtureEnv() });
};

const fixtureRepo = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'stop-gate-'));
  git(dir, 'init', '-q');
  git(dir, 'config', 'user.email', 'fixture@example.com');
  git(dir, 'config', 'user.name', 'Fixture');
  git(dir, 'config', 'commit.gpgsign', 'false');
  mkdirSync(join(dir, '.claude/hooks'), { recursive: true });
  cpSync(
    join(REPO_ROOT, '.claude/hooks/stop-quality-gate.pl'),
    join(dir, '.claude/hooks/stop-quality-gate.pl'),
  );
  cpSync(join(REPO_ROOT, '.claude/hooks/lib'), join(dir, '.claude/hooks/lib'), { recursive: true });
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({
      name: 'stop-gate-fixture',
      private: true,
      scripts: {
        typecheck: NOOP_SCRIPT,
        'format:check': NOOP_SCRIPT,
        lint: NOOP_SCRIPT,
        test: FAILING_TEST_SCRIPT,
      },
    }),
  );
  writeFileSync(join(dir, '.gitignore'), '.claude/.last-quality-gate.log\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'base');
  return dir;
};

const runHook = (dir: string): number | null =>
  spawnSync('perl', [join(dir, '.claude/hooks/stop-quality-gate.pl')], {
    cwd: dir,
    env: { ...gitFixtureEnv(), CLAUDE_PROJECT_DIR: dir },
    input: '{}',
    encoding: 'utf-8',
    timeout: 60_000,
  }).status;

const withFixture = (change: (dir: string) => void): number | null => {
  const dir = fixtureRepo();
  try {
    change(dir);
    return runHook(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

describe('stop-quality-gate.pl — qualquer mudança no repositório aciona o gate', () => {
  it('com a árvore limpa, não roda o gate e sai com 0', () => {
    assert.equal(
      withFixture(() => undefined),
      0,
    );
  });

  it('um .ts novo dentro de diretório novo, não rastreado, aciona o gate', () => {
    const status = withFixture((dir) => {
      mkdirSync(join(dir, 'src/novo'), { recursive: true });
      writeFileSync(join(dir, 'src/novo/x.ts'), 'export const x = 1;\n');
    });
    assert.equal(status, 2);
  });

  it('mudança só no CLAUDE.md aciona o gate', () => {
    assert.equal(
      withFixture((dir) => {
        writeFileSync(join(dir, 'CLAUDE.md'), '# novo\n');
      }),
      2,
    );
  });

  it('mudança só num hook do harness aciona o gate', () => {
    assert.equal(
      withFixture((dir) => {
        writeFileSync(join(dir, '.claude/hooks/novo.pl'), '#!/usr/bin/env perl\n');
      }),
      2,
    );
  });
});
