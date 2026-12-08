import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import path from 'node:path';

const HOOK = path.resolve(import.meta.dirname, '../../.claude/hooks/block-inline-interpreter.pl');

type Decision = 'allow' | 'deny';

const decide = (command: string): Decision => {
  const out = execFileSync('perl', [HOOK], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
    encoding: 'utf8',
  }).trim();
  if (out === '') return 'allow';
  const parsed: unknown = JSON.parse(out);
  const decision = (parsed as { hookSpecificOutput?: { permissionDecision?: string } })
    .hookSpecificOutput?.permissionDecision;
  return decision === 'deny' ? 'deny' : 'allow';
};

describe('block-inline-interpreter — o hook alcança este repositório', () => {
  it('existe e é executável', () => {
    assert.doesNotThrow(() => {
      accessSync(HOOK, constants.X_OK);
    }, `${HOOK} ausente ou sem bit +x — o hook não roda`);
  });
});

describe('block-inline-interpreter — recusa interpretador em posição de comando', () => {
  it('recusa o heredoc python que editou arquivo nesta base', () => {
    assert.equal(decide("python3 - <<'PY'\nprint(1)\nPY"), 'deny');
  });

  for (const cmd of [
    'python -c "print(1)"',
    'python3 script.py',
    'cat x | python3 -',
    'pnpm build && python3 gen.py',
    'FOO=1 python3 x.py',
  ]) {
    it(`recusa: ${cmd.split('\n')[0] ?? cmd}`, () => {
      assert.equal(decide(cmd), 'deny');
    });
  }

  for (const cmd of [
    "perl -0pi -e 's/a/b/' arquivo.ts",
    "perl -e 'print 1'",
    "perl -pe 's/x/y/' f",
    "cat f | perl -ne 'print'",
  ]) {
    it(`recusa perl inline: ${cmd}`, () => {
      assert.equal(decide(cmd), 'deny');
    });
  }
});

describe('block-inline-interpreter — MENÇÃO não é uso', () => {
  for (const cmd of [
    'grep python arquivo.txt',
    'brew list | grep python',
    'ls /usr/bin/python3',
    'echo "use python?" >> notas.md',
    'rg "python" src/',
  ]) {
    it(`permite: ${cmd}`, () => {
      assert.equal(decide(cmd), 'allow');
    });
  }

  it('permite heredoc cujo CORPO menciona python e perl', () => {
    const cmd = [
      "git commit -F - <<'EOF'",
      'chore: descreve o gate',
      '',
      'python para inserir teste e um `perl -0pi -e` para editar fakes.',
      'perl -e também aparece aqui, como menção.',
      'EOF',
    ].join('\n');
    assert.equal(decide(cmd), 'allow');
  });

  it('ainda recusa quando o interpretador ABRE o heredoc', () => {
    assert.equal(decide("python3 - <<'PY'\nprint('oi')\nPY"), 'deny');
    assert.equal(decide("cat <<'EOF' | python3 -\nx\nEOF"), 'deny');
  });

  for (const cmd of [
    'perl script.pl',
    "sed -i '' 's/a/b/' f.ts",
    "awk '{print $1}' f",
    'jq -r .name package.json',
    'pnpm test',
  ]) {
    it(`permite: ${cmd}`, () => {
      assert.equal(decide(cmd), 'allow');
    });
  }
});

describe('block-inline-interpreter — a recusa é acionável', () => {
  it('nomeia a alternativa em vez de só negar', () => {
    const out = execFileSync('perl', [HOOK], {
      input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'python3 x.py' } }),
      encoding: 'utf8',
    });
    const reason = (JSON.parse(out) as { hookSpecificOutput: { permissionDecisionReason: string } })
      .hookSpecificOutput.permissionDecisionReason;
    assert.match(reason, /Edit/, 'a recusa precisa apontar a ferramenta a usar');
    assert.match(reason, /python3 x\.py/, 'a recusa precisa ecoar o comando bloqueado');
  });
});
