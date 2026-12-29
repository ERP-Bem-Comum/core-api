import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';

import { PROJECT_ROOT, readSource } from '../support/source-scan.ts';

const BUN_SCRIPTS = ['typecheck', 'format:check', 'lint', 'test'] as const;

const SETUP_BUN_PINNED = /uses:\s*oven-sh\/setup-bun@[0-9a-f]{40}\b/;

const VERSION_FROM_FILE = /^\s*bun-version-file:\s*\.bun-version\s*$/m;

const runsBun = (body: string): boolean => {
  const code = body.replace(/^\s*#.*$/gm, '');
  return (
    /^\s+(?:- )?(?:run:\s*)?bun /m.test(code) ||
    BUN_SCRIPTS.some((s) => new RegExp(`\\bpnpm (?:run )?${s}(?![:\\w-])`).test(code))
  );
};

const workflows = (): readonly string[] =>
  execFileSync('git', ['ls-files', '.github/workflows/*.yml', '.github/workflows/*.yaml'], {
    cwd: PROJECT_ROOT,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((p) => p.length > 0);

describe('BUN-VERSION — a versão do Bun vive no .bun-version', () => {
  it('.bun-version declara uma versão exata', () => {
    assert.match(readSource('.bun-version').trim(), /^\d+\.\d+\.\d+$/);
  });

  it('os scripts do gate de qualidade chamam o Bun', () => {
    const { scripts } = JSON.parse(readSource('package.json')) as {
      scripts: Readonly<Record<string, string>>;
    };
    for (const name of BUN_SCRIPTS) assert.match(scripts[name] ?? '', /^bun /, name);
  });

  it('todo workflow que chama o Bun o instala pinado por SHA e lê o .bun-version', () => {
    const running = workflows().filter((w) => runsBun(readSource(w)));
    assert.ok(running.length > 0, 'nenhum workflow chama o Bun: o padrão envelheceu');
    const offenders = running.filter((w) => {
      const body = readSource(w);
      return !SETUP_BUN_PINNED.test(body) || !VERSION_FROM_FILE.test(body);
    });
    assert.deepEqual(offenders, []);
  });
});

describe('BUN-RUNTIME — a aplicação roda no Bun do .bun-version (ADR-0084)', () => {
  const version = readSource('.bun-version').trim();

  it('a base da imagem é o Bun dessa versão, pinado por digest, e o LABEL cita a mesma tag', () => {
    const dockerfile = readSource('Dockerfile');
    assert.equal(
      /^FROM oven\/bun:(\S+)-slim@sha256:[0-9a-f]{64} AS base$/m.exec(dockerfile)?.[1],
      version,
    );
    assert.equal(
      /image\.base\.name="docker\.io\/oven\/bun:([^"]+)-slim"/.exec(dockerfile)?.[1],
      version,
    );
  });

  it('nenhum processo da aplicação é iniciado com `node`', () => {
    const startsApp = /\bnode['"]?,?\s[^\n]*src\/|tini['"]?,?\s*['"]?--['"]?,?\s*['"]?node\b/;
    const { scripts } = JSON.parse(readSource('package.json')) as {
      scripts: Readonly<Record<string, string>>;
    };
    const sources: readonly (readonly [string, string])[] = [
      ...['Dockerfile', 'compose.yaml', 'Procfile', 'scripts/debug/Procfile.logged'].map(
        (file) => [file, readSource(file).replace(/^\s*#.*$/gm, '')] as const,
      ),
      ...Object.entries(scripts),
    ];
    assert.ok(sources.some(([, text]) => /\bbun\b[^\n]*src\//.test(text)));
    assert.deepEqual(
      sources.filter(([, text]) => startsApp.test(text)).map(([name]) => name),
      [],
    );
  });

  it('a imagem leva o kit de banco e o bunfig.toml', () => {
    const dockerfile = readSource('Dockerfile');
    assert.match(dockerfile, /^COPY external \.\/external$/m);
    assert.match(dockerfile, /^COPY .*\bbunfig\.toml\b/m);
  });
});

describe('BUN-ENV — o Bun não carrega `.env` sozinho', () => {
  it('o bunfig.toml desliga o carregamento automático', () => {
    assert.match(readSource('bunfig.toml'), /^env = false$/m);
  });
});
