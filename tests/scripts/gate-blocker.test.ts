import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import { gitFixtureEnv } from '../support/git-fixture.ts';

const REPO_ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const PRE_COMMIT_SCRIPT = join(REPO_ROOT, '.claude/hooks/pre-commit-typecheck.pl');
const GITHOOKS_PRE_COMMIT = join(REPO_ROOT, '.githooks/pre-commit');

const tryRead = (path: string): string => {
  try {
    return readFileSync(path, 'utf-8');
  } catch {
    return '';
  }
};

const TSCONFIG_FIXTURE = JSON.stringify(
  {
    compilerOptions: {
      strict: true,
      target: 'ES2022',
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      skipLibCheck: true,
    },
    include: ['*.ts'],
  },
  null,
  2,
);

const tsFixtureContent = (valid: boolean): string =>
  valid ? 'export const ok: number = 1;\n' : 'export const ok: number = "broken";\n';

describe('CA-6 — pre-commit-typecheck.pl não referencia ERP-CONTRACTS nem path inexistente', () => {
  const content = tryRead(PRE_COMMIT_SCRIPT);

  it('não contém a substring literal "ERP-CONTRACTS" (nem no path-check, nem no filtro de staged)', () => {
    assert.ok(content.length > 0, '.claude/hooks/pre-commit-typecheck.pl não encontrado');
    assert.doesNotMatch(
      content,
      /ERP-CONTRACTS/,
      'o script referencia ERP-CONTRACTS — diretório que não existe nesta topologia (core-api é a raiz do repo)',
    );
  });

  it('toda referência a ${REPO_ROOT}/<subpath> aponta para um caminho que EXISTE no repo', () => {
    assert.ok(content.length > 0, '.claude/hooks/pre-commit-typecheck.pl não encontrado');
    const referenced = [...content.matchAll(/\$\{REPO_ROOT\}\/([A-Za-z0-9_./-]+)/g)].map(
      (m) => m[1] ?? '',
    );
    for (const rel of new Set(referenced)) {
      assert.ok(
        existsSync(join(REPO_ROOT, rel)),
        `\${REPO_ROOT}/${rel} não existe — script referencia path morto`,
      );
    }
  });
});

describe('CA-4/CA-5 — .githooks/pre-commit existe, é executável, e core.hooksPath aponta pra lá', () => {
  it('.githooks/pre-commit existe e é executável', () => {
    assert.ok(
      existsSync(GITHOOKS_PRE_COMMIT),
      '.githooks/pre-commit ainda não existe — nenhum git hook de commit está instalado',
    );
    const mode = statSync(GITHOOKS_PRE_COMMIT).mode;
    assert.notEqual(mode & 0o111, 0, '.githooks/pre-commit existe mas não é executável (chmod +x)');
  });

  it('CLAUDE.md documenta o comando de instalação do hook', () => {
    const canonical = readFileSync(join(REPO_ROOT, 'CLAUDE.md'), 'utf-8');
    assert.match(
      canonical,
      /git config core\.hooksPath \.githooks/,
      'CLAUDE.md precisa trazer o comando exato de instalação — o hook não se instala sozinho',
    );
  });

  it('quando core.hooksPath ESTÁ instalado, resolve para um diretório com "pre-commit"', (t) => {
    const cfg = spawnSync('git', ['config', '--get', 'core.hooksPath'], {
      cwd: REPO_ROOT,
      encoding: 'utf-8',
    });
    if (cfg.status !== 0) {
      t.skip('core.hooksPath não instalado nesta cópia — instalação é manual (ver CLAUDE.md)');
      return;
    }
    const raw = cfg.stdout.trim();
    assert.ok(raw.length > 0, 'core.hooksPath configurado, mas com valor vazio');
    const resolved = isAbsolute(raw) ? raw : join(REPO_ROOT, raw);
    assert.ok(
      existsSync(join(resolved, 'pre-commit')),
      `core.hooksPath resolve para "${resolved}", que não contém um arquivo "pre-commit"`,
    );
  });
});

describe('CA-4 — o gate roda também quando o commit só apaga ou renomeia um .ts', () => {
  it('o filtro de staged usa --diff-filter que inclui D e R', () => {
    const content = readFileSync(PRE_COMMIT_SCRIPT, 'utf-8');
    const match = /--diff-filter=([A-Z]+)/.exec(content);
    assert.ok(match, 'o script precisa declarar --diff-filter explicitamente');
    const filter = match[1] ?? '';
    assert.ok(
      filter.includes('D'),
      `--diff-filter=${filter} não inclui D — apagar um .ts importado por outros quebra o tsc e o gate seria pulado`,
    );
    assert.ok(
      filter.includes('R'),
      `--diff-filter=${filter} não inclui R — git mv vira R100 e sumiria do filtro`,
    );
  });
});

describe('CA-4 — gate que não pôde rodar não aprova (fail-closed)', () => {
  it('o ramo "bun ausente" marca falha em vez de seguir', () => {
    const content = readFileSync(PRE_COMMIT_SCRIPT, 'utf-8');
    const start = content.indexOf('} else {');
    const end = content.indexOf('\n}', start);
    assert.ok(start >= 0 && end > start, 'o ramo "bun ausente" de run_bun_script não foi achado');
    const elseBranch = content.slice(start, end);
    assert.match(
      elseBranch,
      /\$FAILED = 1;/,
      'sem bun no PATH o script precisa setar $FAILED = 1 — git hooks rodam em shell ' +
        'não-login, que não carrega o rc onde o instalador do Bun ajusta o PATH',
    );
  });
});

describe('CA-4 — git commit é recusado com o gate vermelho e aceito com o gate verde (repo isolado)', () => {
  const buildFixtureRepo = (scriptOverrides: Readonly<Record<string, string>> = {}): string => {
    const dir = mkdtempSync(join(tmpdir(), 'hrn blocking gate-'));

    const env = gitFixtureEnv();
    spawnSync('git', ['init', '-q'], { cwd: dir, env });
    spawnSync('git', ['config', 'user.email', 'w0-fixture@example.com'], { cwd: dir, env });
    spawnSync('git', ['config', 'user.name', 'W0 Fixture'], { cwd: dir, env });
    spawnSync('git', ['config', 'commit.gpgsign', 'false'], { cwd: dir, env });
    spawnSync('git', ['config', 'core.hooksPath', '.githooks'], { cwd: dir, env });

    mkdirSync(join(dir, '.githooks'), { recursive: true });
    cpSync(GITHOOKS_PRE_COMMIT, join(dir, '.githooks/pre-commit'));
    chmodSync(join(dir, '.githooks/pre-commit'), 0o755);

    if (existsSync(PRE_COMMIT_SCRIPT)) {
      mkdirSync(join(dir, '.claude/hooks'), { recursive: true });
      cpSync(PRE_COMMIT_SCRIPT, join(dir, '.claude/hooks/pre-commit-typecheck.pl'));
      chmodSync(join(dir, '.claude/hooks/pre-commit-typecheck.pl'), 0o755);
    }

    const noop = 'node -e "process.exit(0)"';
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify(
        {
          name: 'hrn-blocking-gate-fixture',
          private: true,
          scripts: {
            'format:check': noop,
            lint: noop,
            test: noop,
            typecheck: 'bun check --no-script',
            ...scriptOverrides,
          },
        },
        null,
        2,
      ),
    );
    writeFileSync(join(dir, 'tsconfig.json'), TSCONFIG_FIXTURE);
    return dir;
  };

  const commitFixture = (dir: string, valid: boolean, message: string) => {
    writeFileSync(join(dir, 'fixture.ts'), tsFixtureContent(valid));
    spawnSync('git', ['add', '-A'], { cwd: dir, env: gitFixtureEnv() });
    return spawnSync('git', ['commit', '-m', message], {
      cwd: dir,
      env: gitFixtureEnv(),
      encoding: 'utf-8',
      timeout: 60_000,
    });
  };

  const commitCount = (dir: string): string =>
    spawnSync('git', ['log', '--oneline'], {
      cwd: dir,
      env: gitFixtureEnv(),
      encoding: 'utf-8',
    }).stdout.trim();

  it('pré-condição: .githooks/pre-commit precisa existir para este teste ter sinal', () => {
    assert.ok(
      existsSync(GITHOOKS_PRE_COMMIT),
      '.githooks/pre-commit ausente — não há hook para instalar no repositório isolado',
    );
  });

  it('RED: commit com erro de tipo staged é recusado (exit != 0), nenhum commit é criado', () => {
    if (!existsSync(GITHOOKS_PRE_COMMIT)) {
      assert.fail('.githooks/pre-commit ausente — pulando cenário RED (ver teste de pré-condição)');
    }
    const dir = buildFixtureRepo();
    try {
      const r = commitFixture(dir, false, 'red: tipo quebrado');
      assert.notEqual(
        r.status,
        0,
        `commit deveria ter sido recusado; status=${String(r.status)} stdout=${r.stdout} stderr=${r.stderr}`,
      );
      assert.equal(commitCount(dir), '', 'nenhum commit deveria existir após a recusa');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('GREEN: commit com tipos válidos passa (exit 0), o commit é criado', () => {
    if (!existsSync(GITHOOKS_PRE_COMMIT)) {
      assert.fail(
        '.githooks/pre-commit ausente — pulando cenário GREEN (ver teste de pré-condição)',
      );
    }
    const dir = buildFixtureRepo();
    try {
      const r = commitFixture(dir, true, 'green: tipos ok');
      assert.equal(
        r.status,
        0,
        `commit deveria ter passado; status=${String(r.status)} stdout=${r.stdout} stderr=${r.stderr}`,
      );
      assert.notEqual(commitCount(dir), '', 'deveria existir 1 commit após o gate verde');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('sem bun no PATH, o commit é recusado', () => {
    const dir = buildFixtureRepo();
    try {
      writeFileSync(join(dir, 'fixture.ts'), tsFixtureContent(true));
      const env = { ...gitFixtureEnv(), PATH: '/usr/bin:/bin' };
      spawnSync('git', ['add', '-A'], { cwd: dir, env });
      const r = spawnSync('git', ['commit', '-m', 'sem bun'], { cwd: dir, env, encoding: 'utf-8' });
      assert.notEqual(r.status, 0);
      assert.match(r.stderr, /bun não encontrado no PATH/);
      assert.equal(commitCount(dir), '');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('QUALQUER gate vermelho recusa o commit — não só o typecheck', () => {
    if (!existsSync(GITHOOKS_PRE_COMMIT)) {
      assert.fail('.githooks/pre-commit ausente — pulando (ver teste de pré-condição)');
    }
    const dir = buildFixtureRepo({ 'format:check': 'node -e "process.exit(1)"' });
    try {
      const r = commitFixture(dir, true, 'red: format quebrado, tipos ok');
      assert.notEqual(
        r.status,
        0,
        `commit deveria ter sido recusado por format:check; status=${String(r.status)} stderr=${r.stderr}`,
      );
      assert.equal(
        commitCount(dir),
        '',
        'nenhum commit deveria existir — format:check é o único gate vermelho',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
