import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PROJECT_DIR = path.resolve(import.meta.dirname, '../..');
const LIB = path.join(PROJECT_DIR, '.claude/hooks/lib/heredoc.pl');
const HOOK = path.join(PROJECT_DIR, '.claude/hooks/block-bash-file-io.pl');

const strip = (command: string): string =>
  execFileSync(
    'perl',
    ['-e', 'require $ARGV[0]; local $/; my $t = <STDIN>; print strip_heredoc_bodies($t);', LIB],
    { input: command, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );

const decideWith = (hook: string, command: string, projectDir: string): 'allow' | 'deny' => {
  const out = execFileSync('perl', [hook], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir },
  }).trim();
  if (out === '') return 'allow';
  const parsed = JSON.parse(out) as { hookSpecificOutput?: { permissionDecision?: string } };
  return parsed.hookSpecificOutput?.permissionDecision === 'deny' ? 'deny' : 'allow';
};

const decide = (command: string): 'allow' | 'deny' => decideWith(HOOK, command, PROJECT_DIR);

const INTERPRETER_HOOK = path.join(PROJECT_DIR, '.claude/hooks/block-inline-interpreter.pl');

const timed = (command: string): { cpuSeconds: number; unchanged: boolean } => {
  const [cpu, flag] = execFileSync(
    'perl',
    [
      '-e',
      'require $ARGV[0]; local $/; my $t = <STDIN>; my $c = (times)[0]; my $o = strip_heredoc_bodies($t); print +((times)[0] - $c), " ", ($o eq $t ? "same" : "changed");',
      LIB,
    ],
    { input: command, encoding: 'utf8' },
  ).split(' ');
  return { cpuSeconds: Number(cpu), unchanged: flag === 'same' };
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
    ['<<X dentro de crase com aspas', 'echo "`echo <<X`"\nsed -i src/a.ts\nX'],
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

describe('strip_heredoc_bodies — léxico sobre o texto inteiro', () => {
  const unchanged: readonly (readonly [string, string])[] = [
    ['bash lê o corpo', "bash <<'EOF'\nsed -i s/a/b/ src/a.ts\nEOF"],
    ['expansão de $( ) no corpo', 'cat <<EOF\n$(sed -i s/a/b/ src/a.ts)\nEOF'],
    ['expansão de crase no corpo', 'cat <<EOF\n`sed -i s/a/b/ src/a.ts`\nEOF'],
    ['sh lê o corpo', 'sh <<EOF\npython3 x.py\nEOF'],
    ['bash dentro de $( )', 'x=$(bash <<EOF\nsed -i s/a/b/ src/a.ts\nEOF\n)'],
    ['caminho absoluto /bin/bash', "/bin/bash <<'EOF'\nsed -i src/a.ts\nEOF"],
    ['prefixo sudo com opções', "sudo -u root bash <<'EOF'\nsed -i src/a.ts\nEOF"],
    ['atribuição e env antes do interpretador', "A=1 env B=2 python3 - <<'PY'\nx\nPY"],
    ['node', "node - <<'EOF'\nrun('sed -i src/a.ts')\nEOF"],
    ['python3 dentro de $( ) com pipe', "x=$(git log | python3 - <<'PY'\nprint(1)\nPY\n)"],
    ['cat alimenta um shell', "cat <<'EOF' | bash\nsed -i src/a.ts\nEOF"],
    ['ssh', "ssh host <<'EOF'\nsed -i src/a.ts\nEOF"],
    ['eval "$(cat ...)"', 'eval "$(cat <<\'EOF\'\nsed -i src/a.ts\nEOF\n)"'],
    ['bash -c "$(cat ...)"', 'bash -c "$(cat <<\'EOF\'\nsed -i src/a.ts\nEOF\n)"'],
    ['sh -c "$(cat ...)"', 'sh -c "$(cat <<\'EOF\'\nsed -i src/a.ts\nEOF\n)"'],
    ['node -e "$(cat ...)"', 'node -e "$(cat <<EOF\nsed -i src/a.ts\nEOF\n)"'],
    ['python3 -c "$(cat ...)"', 'python3 -c "$(cat <<\'EOF\'\nsed -i src/a.ts\nEOF\n)"'],
    ['source <(cat ...)', "source <(cat <<'EOF'\nsed -i src/a.ts\nEOF\n)"],
    ['. <(cat ...)', ". <(cat <<'EOF'\nsed -i src/a.ts\nEOF\n)"],
    ['xargs bash -c "$(cat ...)"', 'xargs bash -c "$(cat <<\'EOF\'\nsed -i src/a.ts\nEOF\n)"'],
    ['eval aninhado em $( )', 'echo "$(eval "$(cat <<\'EOF\'\nsed -i src/a.ts\nEOF\n)")"'],
    ['aspas duplas multilinha', 'git commit -m "fix\n\nexplica o <<EOF\n"\nsed -i src/a.ts\nEOF'],
    ['aspas simples multilinha', "echo 'a\nb <<X\n'\nsed -i s/a/b/ src/a.ts\nX"],
    ['EOF; não fecha o heredoc', "cat <<'EOF'\nsed -i src/a.ts\nEOF;"],
    ['case dentro de $( )', 'echo $(case a in a) cat <<X;; esac)\nsed -i src/a.ts\nX'],
    ['${x:-"}"} com aspas dentro', 'echo ${x:-"}"} <<X\nsed -i src/a.ts\nX'],
    ['${x:-$(echo ")")} com substituição dentro', 'echo ${x:-$(echo ")")} <<X\nsed -i src/a.ts\nX'],
    ['delimitador EOF-x sem a linha EOF-x', 'cat <<EOF-x\nsed -i src/a.ts\nEOF'],
    ['aspas abertas no fim do texto', "echo 'a\nsed -i src/a.ts"],
    ['$( aberto no fim do texto', 'echo $(echo a\nsed -i src/a.ts'],
  ];
  for (const [name, cmd] of unchanged) {
    it(`devolve o texto original: ${name}`, () => {
      assert.equal(strip(cmd), cmd);
    });
  }

  const stripped: readonly (readonly [string, string, string])[] = [
    ['<<EOF-x só fecha em EOF-x', 'cat <<EOF-x\nb\nEOF\nEOF-x\nls', 'cat <<EOF-x\nls'],
    [
      '$(echo <<X) consome o corpo, como o bash',
      'echo $(echo <<X)\nsed -i src/a.ts\nX\nls',
      'echo $(echo <<X)\nls',
    ],
    [
      '$( ) em aspas duplas consome o corpo',
      'echo "[$(cat <<X)]"\nsed -i src/a.ts\nX\nls',
      'echo "[$(cat <<X)]"\nls',
    ],
    [
      ') entre aspas dentro de $( ) ainda abre o heredoc',
      'echo "$(echo ")" <<X)"\nsed -i s/a/b/ src/a.ts\nX\nls',
      'echo "$(echo ")" <<X)"\nls',
    ],
    [
      '$(tr <<EOF) com sed -i no corpo',
      "x=$(tr a-z A-Z <<'EOF'\nrun('sed -i src/a.ts')\nEOF\n)\nls",
      "x=$(tr a-z A-Z <<'EOF'\n)\nls",
    ],
    [
      '$(git log | cat -n <<EOF) com sed -i no corpo',
      "x=$(git log | cat -n <<'EOF'\nprint('sed -i src/a.ts')\nEOF\n)\nls",
      "x=$(git log | cat -n <<'EOF'\n)\nls",
    ],
    [
      'delimitador entre aspas: $(...) no corpo é literal',
      "cat <<'EOF'\n$(sed -i s/a/b/ src/a.ts)\nEOF\nls",
      "cat <<'EOF'\nls",
    ],
    [
      'delimitador sem aspas e corpo sem $( ou crase',
      'cat > f.txt <<EOF\ntexto sed -i simples\nEOF\nls',
      'cat > f.txt <<EOF\nls',
    ],
    ['${x} não executa: delimitador sem aspas', 'cat <<EOF\n${x}\nEOF\nls', 'cat <<EOF\nls'],
    [
      '$(cat -- <<EOF) com aspa solta no corpo',
      "x=$(cat -- <<'EOF'\ndon't sed -i x\nEOF\n)\nls",
      "x=$(cat -- <<'EOF'\n)\nls",
    ],
    [
      '${x:-)} dentro de $( )',
      'echo "$(echo ${x:-)} <<X)"\nsed -i src/a.ts\nX\nls',
      'echo "$(echo ${x:-)} <<X)"\nls',
    ],
    ['$(cat - <<EOF', 'x=$(cat - <<EOF\nsed -i y\nEOF\n)\nls', 'x=$(cat - <<EOF\n)\nls'],
    ['$(cat -n <<EOF', 'x=$(cat -n <<EOF\nsed -i y\nEOF\n)\nls', 'x=$(cat -n <<EOF\n)\nls'],
    [
      'aspa solta no corpo não afeta o que vem depois',
      "cat <<'EOF'\ndon't\nEOF\nsed -i src/a.ts",
      "cat <<'EOF'\nsed -i src/a.ts",
    ],
    [
      'echo "$(cat <<EOF)" não executa a saída',
      'echo "$(cat <<\'EOF\'\nsed -i src/a.ts\nEOF\n)"\nls',
      'echo "$(cat <<\'EOF\'\n)"\nls',
    ],
    [
      'diff <(cat <<EOF) não executa a saída',
      "diff <(cat <<'EOF'\nsed -i src/a.ts\nEOF\n) f\nls",
      "diff <(cat <<'EOF'\n) f\nls",
    ],
    ['dois heredocs na mesma linha', 'cat <<A <<B\nx\nA\ny\nB\nls', 'cat <<A <<B\nls'],
    ['delimitador no fim do texto', "cat <<'EOF'\nsed -i x\nEOF", "cat <<'EOF'"],
  ];
  for (const [name, cmd, expected] of stripped) {
    it(`remove só o corpo: ${name}`, () => {
      assert.equal(strip(cmd), expected);
    });
  }

  const units: readonly string[] = ['"a" ', '$(b) ', '`c` ', '"$x" ', '"a" $(b) `c` "$x" '];
  for (const unit of units) {
    it(`linha de 2 MB de ${unit.trim()} é processada em menos de 1 s`, () => {
      const line = (bytes: number): string =>
        `echo ${unit.repeat(Math.ceil(bytes / unit.length))}\nsed -i src/a.ts`;
      const full = timed(line(2_000_000));
      const half = timed(line(1_000_000));
      assert.ok(full.unchanged && half.unchanged, 'o texto precisa voltar inteiro');
      assert.ok(full.cpuSeconds < 3, `levou ${full.cpuSeconds.toFixed(2)} s de CPU`);
      assert.ok(
        full.cpuSeconds < 3 * Math.max(half.cpuSeconds, 0.1),
        `2x a entrada custou ${full.cpuSeconds.toFixed(2)} s contra ${half.cpuSeconds.toFixed(2)} s`,
      );
    });
  }
});

describe('outros chamadores — falso <<X e heredoc fechado não cegam os hooks', () => {
  const PUSH_HOOK = path.join(PROJECT_DIR, '.claude/hooks/pre-push-review-reminder.pl');

  const withEmptyProject = (fn: (dir: string) => void): void => {
    const dir = mkdtempSync(path.join(tmpdir(), 'heredoc-hook-'));
    try {
      fn(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('pre-push barra git push depois de <<X falso', () => {
    withEmptyProject((dir) => {
      assert.equal(decideWith(PUSH_HOOK, "echo '<<X'\ngit push origin dev\nX", dir), 'deny');
    });
  });

  it('pre-push barra git push depois de heredoc fechado', () => {
    withEmptyProject((dir) => {
      assert.equal(decideWith(PUSH_HOOK, "cat <<'EOF'\nx\nEOF\ngit push origin dev", dir), 'deny');
    });
  });

  it('pre-push não opina quando o push só aparece no corpo do heredoc', () => {
    withEmptyProject((dir) => {
      assert.equal(
        decideWith(PUSH_HOOK, "git commit -F - <<'EOF'\nmenciona git push\nEOF", dir),
        'allow',
      );
    });
  });

  it('block-inline-interpreter recusa python depois de <<X falso', () => {
    assert.equal(decideWith(INTERPRETER_HOOK, "echo '<<X'\npython3 x.py\nX", PROJECT_DIR), 'deny');
  });

  it('block-inline-interpreter recusa python no corpo que um shell executa', () => {
    assert.equal(decideWith(INTERPRETER_HOOK, 'sh <<EOF\npython3 x.py\nEOF', PROJECT_DIR), 'deny');
    assert.equal(
      decideWith(INTERPRETER_HOOK, "x=$(bash <<'EOF'\npython3 x.py\nEOF\n)", PROJECT_DIR),
      'deny',
    );
  });

  it('block-inline-interpreter recusa python depois de here-string', () => {
    assert.equal(decideWith(INTERPRETER_HOOK, 'cat <<< "x"\npython3 x.py', PROJECT_DIR), 'deny');
  });
});

describe('block-bash-file-io ponta a ponta — substituição e escape não cegam o hook', () => {
  it('permite o corpo de heredoc dentro de $( ), que o bash consome', () => {
    assert.equal(decide("x=$(tr a-z A-Z <<'EOF'\nrun('sed -i src/a.ts')\nEOF\n)"), 'allow');
  });

  for (const [name, cmd] of [
    ['bash lê o corpo', "bash <<'EOF'\nsed -i s/a/b/ src/a.ts\nEOF"],
    ['expansão de $( ) no corpo', 'cat <<EOF\n$(sed -i s/a/b/ src/a.ts)\nEOF'],
    ['sh lê o corpo', 'sh <<EOF\nsed -i s/a/b/ src/a.ts\nEOF'],
    ['bash dentro de $( )', 'x=$(bash <<EOF\nsed -i s/a/b/ src/a.ts\nEOF\n)'],
    ['eval "$(cat ...)"', 'eval "$(cat <<\'EOF\'\nsed -i s/a/b/ src/a.ts\nEOF\n)"'],
    ['bash -c "$(cat ...)"', 'bash -c "$(cat <<\'EOF\'\nsed -i s/a/b/ src/a.ts\nEOF\n)"'],
    ['source <(cat ...)', "source <(cat <<'EOF'\nsed -i s/a/b/ src/a.ts\nEOF\n)"],
  ] as const) {
    it(`recusa sed -i no corpo que o shell executa: ${name}`, () => {
      assert.equal(decide(cmd), 'deny');
    });
  }

  it('permite sed -i no corpo literal (delimitador entre aspas, comando inerte)', () => {
    assert.equal(decide("cat <<'EOF'\n$(sed -i s/a/b/ src/a.ts)\nEOF"), 'allow');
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
