import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import path from 'node:path';

const PROJECT_DIR = path.resolve(import.meta.dirname, '../..');
const HOOK = path.join(PROJECT_DIR, '.claude/hooks/block-bash-file-io.pl');

type Decision = 'allow' | 'deny';

const run = (command: string): string =>
  execFileSync('perl', [HOOK], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: PROJECT_DIR },
  }).trim();

const decide = (command: string): Decision => {
  const out = run(command);
  if (out === '') return 'allow';
  const parsed: unknown = JSON.parse(out);
  const decision = (parsed as { hookSpecificOutput?: { permissionDecision?: string } })
    .hookSpecificOutput?.permissionDecision;
  return decision === 'deny' ? 'deny' : 'allow';
};

describe('block-bash-file-io — o hook alcança este repositório', () => {
  it('existe e é executável', () => {
    assert.doesNotThrow(() => {
      accessSync(HOOK, constants.X_OK);
    }, `${HOOK} ausente ou sem bit +x — o hook não roda`);
  });

  it('a lib de heredoc que ele compartilha existe e é legível', () => {
    assert.doesNotThrow(() => {
      accessSync(path.join(PROJECT_DIR, '.claude/hooks/lib/heredoc.pl'), constants.R_OK);
    }, 'lib/heredoc.pl ausente — os hooks que a consomem quebram juntos');
  });
});

describe('block-bash-file-io — recusa LEITURA de código por Bash', () => {
  it('recusa o comando que originou o gate', () => {
    assert.equal(decide('head -15 src/shared/kernel/cnpj.ts'), 'deny');
  });

  for (const cmd of [
    'cat src/server.ts',
    'tail -20 tests/cleanup/module-boundary.test.ts',
    "sed -n '1,20p' src/server.ts",
    'cat compose.yaml',
    'cat package.json',
    'less src/modules/contracts/domain/contract.ts',
  ]) {
    it(`recusa: ${cmd}`, () => {
      assert.equal(decide(cmd), 'deny');
    });
  }
});

describe('block-bash-file-io — recusa ESCRITA de código por Bash', () => {
  for (const cmd of [
    'echo "export const a = 1" > src/foo.ts',
    'echo x >> src/modules/contracts/domain/contract.ts',
    "sed -i '' 's/a/b/' src/server.ts",
    'tee src/foo.ts',
  ]) {
    it(`recusa: ${cmd}`, () => {
      assert.equal(decide(cmd), 'deny');
    });
  }

  it('recusa heredoc que grava arquivo de código', () => {
    assert.equal(decide("cat > src/novo.ts <<'EOF'\nexport const a = 1\nEOF"), 'deny');
  });
});

describe('block-bash-file-io — o shell continua utilizável', () => {
  for (const cmd of [
    'cat src/server.ts | grep -n fastify',
    'head -50 src/server.ts | grep prefix',
    'grep -rn "createPool" src/',
    'rg "AUTH_RBAC_MODE" src/',
    'wc -l src/server.ts',
    'ls src/modules/*/public-api/index.ts',
    'jq -r .version package.json',
    'git show HEAD:src/server.ts',
    'git diff src/server.ts',
    'pnpm test',
  ]) {
    it(`permite: ${cmd}`, () => {
      assert.equal(decide(cmd), 'allow');
    });
  }

  for (const cmd of [
    'cat .claude/.last-quality-gate.log',
    'cat .claude/.last-instructions.log',
    'head -5 scripts/e2e/auth.sh',
    'cat db/drizzle/0001_init.sql',
  ]) {
    it(`permite (não é código formatável): ${cmd}`, () => {
      assert.equal(decide(cmd), 'allow');
    });
  }

  for (const cmd of [
    'echo x > /tmp/foo.ts',
    'cat /tmp/analise.json',
    'cat /tmp/a.ts > /tmp/b.ts',
  ]) {
    it(`permite (fora do repo): ${cmd}`, () => {
      assert.equal(decide(cmd), 'allow');
    });
  }
});

describe('block-bash-file-io — MENÇÃO não é uso', () => {
  it('permite commit cuja mensagem descreve o próprio gate', () => {
    const cmd = [
      "git commit -F - <<'EOF'",
      'chore(harness): barra leitura de código por Bash',
      '',
      'O hook recusa `cat src/x.ts` e `sed -i` em .ts porque não disparam',
      'o path_glob_match das rules.',
      'EOF',
    ].join('\n');
    assert.equal(decide(cmd), 'allow');
  });

  it('permite quando o nome do arquivo é argumento de busca, não alvo de leitura', () => {
    assert.equal(decide('grep -l "server.ts" docs/*.md'), 'allow');
  });
});

describe('block-bash-file-io — a recusa é acionável', () => {
  it('nomeia a ferramenta a usar e ecoa o comando bloqueado', () => {
    const parsed = JSON.parse(run('cat src/server.ts')) as {
      hookSpecificOutput: { permissionDecisionReason: string };
    };
    const reason = parsed.hookSpecificOutput.permissionDecisionReason;
    assert.match(reason, /Read/, 'a recusa precisa apontar a ferramenta a usar');
    assert.match(reason, /cat src\/server\.ts/, 'a recusa precisa ecoar o comando bloqueado');
    assert.match(
      reason,
      /path_glob_match|rules/,
      'a recusa precisa dizer POR QUE — senão vira burocracia e é contornada',
    );
  });
});
