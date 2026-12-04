import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const PROJECT_DIR = path.resolve(import.meta.dirname, '../..');
const LIB = path.join(PROJECT_DIR, '.claude/hooks/lib/heredoc.pl');
const HOOK = path.join(PROJECT_DIR, '.claude/hooks/block-bash-file-io.pl');

const strip = (command: string): string =>
  execFileSync(
    'perl',
    ['-e', 'require $ARGV[0]; local $/; my $t = <STDIN>; print strip_heredoc_bodies($t);', LIB],
    { input: command, encoding: 'utf8' },
  );

const decide = (command: string): 'allow' | 'deny' => {
  const out = execFileSync('perl', [HOOK], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: PROJECT_DIR },
  }).trim();
  if (out === '') return 'allow';
  const parsed = JSON.parse(out) as { hookSpecificOutput?: { permissionDecision?: string } };
  return parsed.hookSpecificOutput?.permissionDecision === 'deny' ? 'deny' : 'allow';
};

describe('strip_heredoc_bodies — o que NÃO é heredoc não esconde o resto', () => {
  it('here-string com aspas não abre heredoc', () => {
    const cmd = 'cat <<< "x"\nsed -i s/a/b/ src/a.ts';
    assert.equal(strip(cmd), cmd);
  });

  it('here-string de palavra solta não abre heredoc', () => {
    const cmd = 'cat <<<word\ngit push origin dev';
    assert.equal(strip(cmd), cmd);
  });

  it('shift aritmético em $(( )) não abre heredoc', () => {
    const cmd = 'echo $((1<<N))\nsed -i s/a/b/ src/a.ts';
    assert.equal(strip(cmd), cmd);
  });

  it('shift aritmético em (( )) não abre heredoc', () => {
    const cmd = '(( x <<= 2 ))\n(( y << Z ))\nsed -i s/a/b/ src/a.ts';
    assert.equal(strip(cmd), cmd);
  });

  it('heredoc sem delimitador de fechamento não esconde o resto', () => {
    const cmd = "cat <<'EOF'\nsed -i s/a/b/ src/a.ts\nfim sem fechar";
    assert.equal(strip(cmd), cmd);
  });
});

describe('strip_heredoc_bodies — heredoc legítimo segue com o corpo removido', () => {
  it('fechado: some o corpo, fica a linha de abertura e o que vem depois', () => {
    assert.equal(strip("cat <<'EOF'\nsed -i x\nEOF\nls"), "cat <<'EOF'\nls");
  });

  it('<<- aceita tabs antes do fechamento', () => {
    assert.equal(strip('cat <<-EOF\n\tsed -i x\n\tEOF\nls'), 'cat <<-EOF\nls');
  });

  it('<<  sem -, tab antes do fechamento NÃO fecha (fail closed)', () => {
    const cmd = 'cat <<EOF\nsed -i x\n\tEOF';
    assert.equal(strip(cmd), cmd);
  });

  it('delimitador entre aspas duplas e com barra', () => {
    assert.equal(strip('cat <<"EOF"\na\nEOF\nls'), 'cat <<"EOF"\nls');
    assert.equal(strip('cat <<\\EOF\na\nEOF\nls'), 'cat <<\\EOF\nls');
  });

  it('here-string seguida de heredoc real: só o heredoc some', () => {
    assert.equal(strip("cat <<< x; cat <<'E'\nsed -i\nE\nls"), "cat <<< x; cat <<'E'\nls");
  });
});

describe('strip_heredoc_bodies — aspas e comentário não abrem heredoc', () => {
  it('aspas simples com <<X não abrem heredoc', () => {
    const cmd = "echo '<<X'\nsed -i src/a.ts\nX";
    assert.equal(strip(cmd), cmd);
  });

  it('aspas duplas com <<X não abrem heredoc', () => {
    const cmd = 'echo "<<X"\ngit push\nX';
    assert.equal(strip(cmd), cmd);
  });

  it('comentário com <<X não abre heredoc', () => {
    const cmd = 'true # <<X\nsed -i src/a.ts\nX';
    assert.equal(strip(cmd), cmd);
  });

  it('aspas sem fechamento mascaram até o fim da linha (fail closed)', () => {
    const cmd = 'echo "abc <<X\nsed -i src/a.ts\nX';
    assert.equal(strip(cmd), cmd);
  });

  it('aspas antes do opener real não impedem o heredoc', () => {
    assert.equal(strip('echo "a" <<EOF\nsed -i x\nEOF\nls'), 'echo "a" <<EOF\nls');
  });

  it('delimitador quotado segue abrindo heredoc e o corpo some', () => {
    assert.equal(
      strip("git commit -F - <<'EOF'\nmenciona sed -i\nEOF\nls"),
      "git commit -F - <<'EOF'\nls",
    );
    assert.equal(strip('cat <<"EOF"\nmenciona sed -i\nEOF\nls'), 'cat <<"EOF"\nls');
  });

  it('# dentro de $#, ${#x} e a#b não é comentário', () => {
    assert.equal(
      strip('echo $# ${#x} a#b <<EOF\nsed -i x\nEOF\nls'),
      'echo $# ${#x} a#b <<EOF\nls',
    );
  });
});

describe('strip_heredoc_bodies — tabela: só o contexto simples abre heredoc', () => {
  const bypasses: readonly (readonly [string, string])[] = [
    ['aspas simples', "echo '<<X'\nsed -i src/a.ts\nX"],
    ['aspas duplas', 'echo "<<X"\ngit push\nX'],
    ['comentário', 'true # <<X\nsed -i src/a.ts\nX'],
    ['barra antes do <<', 'echo a\\<<X\nsed -i src/a.ts\nX'],
    ["$'...' com \\' escapado", "echo $'a\\' <<X'\nsed -i src/a.ts\nX"],
    ['crase', 'echo `echo <<X`\nsed -i src/a.ts\nX'],
    ['$( ) que não é cat', 'echo $(echo <<X)\nsed -i src/a.ts\nX'],
    ['$( ) dentro de aspas duplas', 'echo "$(echo <<X)"\nsed -i src/a.ts\nX'],
    ['aspas dentro de $( ) em aspas', 'echo "$(echo "<<X")"\nsed -i src/a.ts\nX'],
  ];
  for (const [name, cmd] of bypasses) {
    it(`não esconde o resto: ${name}`, () => {
      assert.equal(strip(cmd), cmd);
    });
  }

  const legit: readonly (readonly [string, string, string])[] = [
    ['<<EOF', 'cat <<EOF\nsed -i x\nEOF\nls', 'cat <<EOF\nls'],
    ["<<'EOF'", "cat <<'EOF'\nsed -i x\nEOF\nls", "cat <<'EOF'\nls"],
    ['<<"EOF"', 'cat <<"EOF"\nsed -i x\nEOF\nls', 'cat <<"EOF"\nls'],
    ['<<\\EOF', 'cat <<\\EOF\nsed -i x\nEOF\nls', 'cat <<\\EOF\nls'],
    ['<<-EOF com tab', 'cat <<-EOF\n\tsed -i x\n\tEOF\nls', 'cat <<-EOF\nls'],
    [
      'git commit -F -',
      "git commit -F - <<'EOF'\nmenciona sed -i\nEOF\nls",
      "git commit -F - <<'EOF'\nls",
    ],
    [
      'git commit -m "$(cat <<\'EOF\' ...)"',
      'git commit -m "$(cat <<\'EOF\'\nmenciona sed -i src/a.ts\nEOF\n)"',
      'git commit -m "$(cat <<\'EOF\'\n)"',
    ],
    ['aspas antes do opener real', 'echo "a" <<EOF\nsed -i x\nEOF\nls', 'echo "a" <<EOF\nls'],
  ];
  for (const [name, cmd, expected] of legit) {
    it(`remove o corpo: ${name}`, () => {
      assert.equal(strip(cmd), expected);
    });
  }
});

describe('block-bash-file-io ponta a ponta — substituição e escape não cegam o hook', () => {
  it('recusa sed -i depois de $(echo <<X)', () => {
    assert.equal(decide('echo $(echo <<X)\nsed -i s/a/b/ src/a.ts\nX'), 'deny');
  });

  it('recusa sed -i depois de crase com <<X', () => {
    assert.equal(decide('echo `echo <<X`\nsed -i s/a/b/ src/a.ts\nX'), 'deny');
  });

  it('recusa sed -i depois de \\<<X', () => {
    assert.equal(decide('echo a\\<<X\nsed -i s/a/b/ src/a.ts\nX'), 'deny');
  });

  it('permite o commit padrão com $(cat <<EOF) cujo corpo cita sed -i', () => {
    assert.equal(
      decide('git commit -m "$(cat <<\'EOF\'\nmenciona sed -i src/a.ts\nEOF\n)"'),
      'allow',
    );
  });
});

describe('block-bash-file-io ponta a ponta — aspas e comentário não cegam o hook', () => {
  it('recusa sed -i depois de <<X entre aspas simples', () => {
    assert.equal(decide("echo '<<X'\nsed -i s/a/b/ src/a.ts\nX"), 'deny');
  });

  it('recusa sed -i depois de <<X em comentário', () => {
    assert.equal(decide('true # <<X\nsed -i s/a/b/ src/a.ts\nX'), 'deny');
  });
});

describe('block-bash-file-io ponta a ponta — here-string e shift não cegam o hook', () => {
  it('recusa sed -i em código depois de here-string', () => {
    assert.equal(decide('cat <<< "x"\nsed -i s/a/b/ src/a.ts'), 'deny');
  });

  it('recusa sed -i em código depois de $((1<<4))', () => {
    assert.equal(decide('echo $((1<<4))\nsed -i s/a/b/ src/a.ts'), 'deny');
  });

  it('recusa sed -i depois de heredoc sem fechamento', () => {
    assert.equal(decide("cat <<'EOF'\nsed -i s/a/b/ src/a.ts"), 'deny');
  });

  it('continua permitindo a mensagem de commit em heredoc fechado', () => {
    assert.equal(decide("git commit -F - <<'EOF'\nfix: menciona sed -i src/a.ts\nEOF"), 'allow');
  });
});
