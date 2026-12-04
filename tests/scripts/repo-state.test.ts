import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import {
  adrStatusOf,
  partiallySuperseded,
  renderRepoState,
} from '../../scripts/claude/repo-state.ts';
import type { RepoState } from '../../scripts/claude/repo-state.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');

const SCRIPT = path.join(ROOT, 'scripts/claude/repo-state.ts');

const adr = (statusLine: string): string =>
  `[← Voltar](./README.md)\n\n# ADR-0001: Título\n\n- **Status:** ${statusLine}\n- **Date:** 2026-01-01\n`;

const STATE: RepoState = {
  node: { engines: '>=26.13.0', nvmrc: '26.13.1', dockerBase: 'node:26.13-bookworm-slim' },
  packageManager: 'pnpm@12.22.0',
  dependencies: ['fastify@5.12.6'],
  devDependencies: ['typescript@7.0.2'],
  scripts: ['lint', 'test'],
  modules: [{ name: 'auth', publicApi: ['index.ts'] }],
  adrs: [
    {
      id: '0009',
      title: 'Node 24',
      status: { kind: 'accepted', by: [] },
      partiallyReplacedBy: ['0067', '0073'],
    },
    {
      id: '0012',
      title: 'pnpm 10',
      status: { kind: 'superseded', by: ['0029'] },
      partiallyReplacedBy: [],
    },
    { id: '0030', title: 'Valkey', status: { kind: 'proposed', by: [] }, partiallyReplacedBy: [] },
    { id: '0031', title: 'Vale', status: { kind: 'accepted', by: [] }, partiallyReplacedBy: [] },
  ],
  testFiles: 42,
};

describe('adrStatusOf — lê a linha **Status:** do ADR', () => {
  it('Accepted, com ou sem complemento, é accepted', () => {
    assert.deepEqual(adrStatusOf(adr('Accepted')), { kind: 'accepted', by: [] });
    assert.deepEqual(adrStatusOf(adr('Accepted (`supersedes` parcialmente [ADR-0009](./x.md))')), {
      kind: 'accepted',
      by: [],
    });
  });

  it('Superseded traz os ADRs que o substituem, com ou sem link', () => {
    assert.deepEqual(adrStatusOf(adr('Superseded by [ADR-0076](./0076-x.md) em 2026-11-23')), {
      kind: 'superseded',
      by: ['0076'],
    });
    assert.deepEqual(adrStatusOf(adr('Superseded by ADR-0050')), {
      kind: 'superseded',
      by: ['0050'],
    });
  });

  it('Proposed, Rejected em negrito e linha ausente', () => {
    assert.equal(adrStatusOf(adr('Proposed')).kind, 'proposed');
    assert.equal(adrStatusOf(adr('**Rejected** (2026-07-20 — motivo)')).kind, 'rejected');
    assert.equal(adrStatusOf('# ADR sem status\n').kind, 'unknown');
  });
});

describe('partiallySuperseded — ADRs que este substitui só em parte', () => {
  it('lê a linha **Supersedes (parcial):**, só o alvo antes do travessão', () => {
    const text =
      '- **Status:** Accepted\n- **Supersedes (parcial):** [ADR-0009](./x.md) — seções. Já havia sido superseded pelo [ADR-0058](./y.md).\n';
    assert.deepEqual(partiallySuperseded(text), ['0009']);
  });

  it('lê o "supersedes parcialmente" dentro do status', () => {
    const text =
      '- **Status:** Accepted (`supersedes` **parcialmente** [ADR-0058](./x.md): apenas a §2)\n';
    assert.deepEqual(partiallySuperseded(text), ['0058']);
  });

  it('lê a linha **Supersedes:** marcada "parcialmente" depois do alvo', () => {
    const text =
      '- **Supersedes:** [ADR-0041](./x.md), **parcialmente**: a §1. Seguem vigentes a §4 e o ADR-0022.\n';
    assert.deepEqual(partiallySuperseded(text), ['0041']);
  });

  it('não conta substituição total nem ADR sem a marca', () => {
    assert.deepEqual(partiallySuperseded('- **Supersedes:** [ADR-0012](./x.md)\n'), []);
    assert.deepEqual(partiallySuperseded('- **Status:** Accepted\n'), []);
  });
});

describe('renderRepoState — o texto que a skill estado-do-repo injeta', () => {
  const out = renderRepoState(STATE);

  it('traz as versões lidas, sem número escrito à mão', () => {
    assert.match(out, /engines `>=26\.13\.0`/);
    assert.match(out, /`\.nvmrc` `26\.13\.1`/);
    assert.match(out, /`node:26\.13-bookworm-slim`/);
    assert.match(out, /`pnpm@12\.22\.0`/);
    assert.match(out, /`typescript@7\.0\.2`/);
  });

  it('lista scripts, módulos com public-api e a contagem de testes', () => {
    assert.match(out, /`lint`, `test`/);
    assert.match(out, /`auth`: public-api `index\.ts`/);
    assert.match(out, /42 arquivos `tests\/\*\*\/\*\.test\.ts`/);
  });

  it('lista só os ADRs que não valem como decisão, e conta os aceitos', () => {
    assert.match(out, /ADR-0012 \(pnpm 10\): substituído por ADR-0029/);
    assert.match(out, /ADR-0030 \(Valkey\): proposto/);
    assert.doesNotMatch(out, /ADR-0031/);
    assert.match(out, /1 ADRs aceitos valem inteiros/);
  });

  it('lista o ADR aceito que tem partes substituídas, com os substitutos', () => {
    assert.match(out, /ADR-0009 \(Node 24\): partes substituídas por ADR-0067, ADR-0073/);
  });
});

describe('repo-state.ts no repositório real — o `!` da skill não pode falhar', () => {
  it('sai com 0 e traz o engines do package.json', () => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
      engines: { node: string };
    };
    const out = execFileSync(process.execPath, ['--enable-source-maps', SCRIPT], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    assert.ok(out.includes(`engines \`${pkg.engines.node}\``), out);
  });
});
