import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { isHarnessDoc, scanHarnessFacts } from '../support/harness-fact-scan.ts';
import type { HarnessFactRule } from '../support/harness-fact-scan.ts';
import {
  formatHarnessFact,
  gitKnownPaths,
  harnessDocs,
  scanHarnessFiles,
} from '../support/harness-fact-git.ts';
import { PROJECT_ROOT } from '../support/source-scan.ts';

const KNOWN: ReadonlySet<string> = new Set([
  'src/shared/primitives/result.ts',
  'src',
  'src/shared',
]);

const rulesOf = (text: string): readonly (readonly [HarnessFactRule, number])[] =>
  scanHarnessFacts(text, (p) => KNOWN.has(p)).map((f) => [f.rule, f.line] as const);

describe('scanHarnessFacts — fato escrito à mão no Markdown do harness', () => {
  it('acusa versão de ferramenta, imagem e pacote, inclusive entre crases', () => {
    assert.deepEqual(
      rulesOf(
        'Roda em Node 24.\nImagem `node:24-bookworm-slim`.\nUsa `mysql2@3.22.3` e `^0.45.2`.\nTypeScript 6 e Fastify 5.x.\n',
      ),
      [
        ['fact-version', 1],
        ['fact-version', 2],
        ['fact-version', 3],
        ['fact-version', 4],
      ],
    );
  });

  it('acusa contagem em prosa e aceita número entre crases e id de ADR', () => {
    assert.deepEqual(
      rulesOf(
        'São 785 arquivos de teste.\n153 dos 157 use cases.\nO registro tem `240` posições, ver ADR-0076.\n',
      ),
      [
        ['fact-count', 1],
        ['fact-count', 2],
      ],
    );
  });

  it('acusa data e "medido em"', () => {
    assert.deepEqual(rulesOf('Removido em 2026-08-06.\nVisto em 18/08.\nMedido em produção.\n'), [
      ['fact-date', 1],
      ['fact-date', 2],
      ['fact-date', 3],
    ]);
  });

  it('não conta data nem número no alvo de um link', () => {
    assert.deepEqual(
      rulesOf('Ver o [Incident](./0001-falha-2026-07-10.md) e o [laudo](./12-casos.md).\n'),
      [],
    );
  });

  it('acusa referência a arquivo com número de linha', () => {
    assert.deepEqual(rulesOf('Ver `revoke-role.ts:88` e [ADR](./x.md):28.\n'), [
      ['fact-line-reference', 1],
    ]);
  });

  it('acusa caminho entre crases que o git não conhece e aceita glob, placeholder e diretório conhecido', () => {
    assert.deepEqual(
      rulesOf(
        'Use `src/shared/result.ts`.\nUse `src/shared/primitives/result.ts`, `src/modules/<m>/x.ts`, `src/**/*.ts` e `src/shared/`.\n',
      ),
      [['fact-dead-path', 1]],
    );
  });

  it('acusa artefato removido do repositório', () => {
    assert.deepEqual(rulesOf('Quebra o ETL.\nAtualize o STATE.md.\nNa wave W2.\n'), [
      ['removed-artifact', 1],
      ['removed-artifact', 2],
      ['removed-artifact', 3],
    ]);
  });

  it('acusa `//` em prosa dentro de exemplo ts e aceita diretiva permitida, string e outra linguagem', () => {
    const text = [
      '```ts',
      'const a = 1; // explica',
      '// oxlint-disable-next-line no-explicit-any',
      "const url = 'https://x';",
      '```',
      '```bash',
      'echo // não é ts',
      '```',
      '',
    ].join('\n');
    assert.deepEqual(rulesOf(text), [['example-line-comment', 2]]);
  });

  it('ignora o frontmatter, onde ficam globs e afirmações verificáveis', () => {
    assert.deepEqual(
      rulesOf('---\npaths:\n  - "src/**/*.ts"\ndescription: Node 24\n---\n\nRegra.\n'),
      [],
    );
  });
});

describe('HARNESS-FACTS — nenhum fato escrito à mão no Markdown do harness', () => {
  it('CLAUDE.md, .claude/README.md e os .md de rules, agents e skills só guardam regra', () => {
    const facts = scanHarnessFiles(PROJECT_ROOT, harnessDocs(PROJECT_ROOT)).map(formatHarnessFact);
    assert.deepEqual(
      facts,
      [],
      `Fato escrito à mão no harness — quem precisa do fato invoca a skill estado-do-repo:\n${facts.join('\n')}`,
    );
  });

  it('o escopo não está vazio', () => {
    assert.ok(harnessDocs(PROJECT_ROOT).includes('CLAUDE.md'));
  });
});

describe('isHarnessDoc e gitKnownPaths', () => {
  it('cobre CLAUDE.md, o README do .claude e rules, agents e skills, menos a norma bancária', () => {
    assert.equal(isHarnessDoc('CLAUDE.md'), true);
    assert.equal(isHarnessDoc('.claude/README.md'), true);
    assert.equal(isHarnessDoc('.claude/rules/testing.md'), true);
    assert.equal(isHarnessDoc('.claude/agents/infra-expert.md'), true);
    assert.equal(isHarnessDoc('.claude/skills/inquiry/SKILL.md'), true);
    assert.equal(isHarnessDoc('.claude/skills/cnab240-bradesco/referencias/01.md'), false);
    assert.equal(isHarnessDoc('README.md'), false);
    assert.equal(isHarnessDoc('.claude/agent-memory/x/MEMORY.md'), false);
  });

  it('conhece arquivo versionado, diretório dele e caminho ignorado de propósito, e não conhece o resto', () => {
    const isKnown = gitKnownPaths(PROJECT_ROOT);
    assert.equal(isKnown('package.json'), true);
    assert.equal(isKnown('src/shared'), true);
    assert.equal(isKnown('handbook/guidelines'), true);
    assert.equal(isKnown('src/nao-existe.ts'), false);
  });

  it('o CLI sai com 1 e imprime arquivo:linha quando há fato, e sai com 0 sem fato', () => {
    const dir = mkdtempSync(join(tmpdir(), 'harness-facts-'));
    try {
      const dirty = join(dir, 'dirty.md');
      const clean = join(dir, 'clean.md');
      writeFileSync(dirty, 'Roda em Node 24.\n');
      writeFileSync(clean, 'Só regra.\n');
      const cli = join(PROJECT_ROOT, 'scripts/ci/check-harness-facts.ts');
      const run = (file: string): ReturnType<typeof spawnSync> =>
        spawnSync(process.execPath, ['--enable-source-maps', cli, file], {
          cwd: PROJECT_ROOT,
          encoding: 'utf8',
        });
      const red = run(dirty);
      assert.equal(red.status, 1);
      assert.match(String(red.stdout), /dirty\.md:1: \[fact-version\] Node 24/);
      assert.equal(run(clean).status, 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
