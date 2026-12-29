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

describe('BUN-ENV — o Bun não carrega `.env` sozinho', () => {
  it('o bunfig.toml desliga o carregamento automático', () => {
    assert.match(readSource('bunfig.toml'), /^env = false$/m);
  });
});
