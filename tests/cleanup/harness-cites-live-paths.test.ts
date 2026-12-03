import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const PROJECT_ROOT = resolve(import.meta.dirname, '..', '..');

const git = (...args: readonly string[]): readonly string[] =>
  execFileSync('git', ['-C', PROJECT_ROOT, ...args], { encoding: 'utf-8' })
    .split('\n')
    .filter((l) => l.length > 0);

/** Os módulos e as camadas que EXISTEM, lidos do repositório versionado. */
const tracked = git('ls-files', 'src/modules/*');
const seg = (p: string, i: number): string | undefined => p.split('/')[i];
const isName = (v: string | undefined): v is string => v !== undefined && v !== '';

const MODULES = new Set(tracked.map((p) => seg(p, 2)).filter(isName));
const LAYERS = new Set(tracked.map((p) => seg(p, 3)).filter(isName));

const HARNESS = [
  ...git('ls-files', '.claude/skills/**/*.md'),
  ...git('ls-files', '.claude/agents/*.md'),
];

/** `src/modules/<mod>/` e `modules/<mod>/`, com ou sem o `src/` na frente. */
const CITATION = /\b(?:src\/)?modules\/([A-Za-z][A-Za-z0-9-]*)\//giu;
const DATED = /\b(\d{1,2}\/\d{1,2}(\/\d{2,4})?|\d{4}-\d{2}-\d{2})\b/u;
/** `modules/X/`, `modules/Y/`, `modules/NNN/` — placeholder de template, não citação de módulo. */
const PLACEHOLDER = /^[A-Z][A-Za-z0-9]*$/u;

interface Dead {
  readonly where: string;
  readonly cited: string;
  readonly why: string;
}

const deadCitations = (file: string): readonly Dead[] =>
  readFileSync(resolve(PROJECT_ROOT, file), 'utf-8')
    .split('\n')
    .flatMap((text, i) =>
      [...text.matchAll(CITATION)].flatMap((m) => {
        const near = text.slice(Math.max(0, (m.index ?? 0) - 40), (m.index ?? 0) + 40);
        if (DATED.test(near)) return [];

        const mod = m[1] ?? '';
        if (mod.length === 0 || PLACEHOLDER.test(mod) || MODULES.has(mod)) return [];

        return [
          {
            where: `${file}:${i + 1}`,
            cited: m[0],
            why: `módulo "${mod}" não existe (são: ${[...MODULES].sort().join(', ')})`,
          },
        ];
      }),
    );

describe('HARNESS-CITES-LIVE-PATHS — skill e agent citam código que existe', () => {
  it('nenhum path de src/ citado por skill ou agent está morto', () => {
    const dead = HARNESS.flatMap(deadCitations)
      .map((d) => `${d.where} cita "${d.cited}" — ${d.why}`)
      .sort();

    assert.deepEqual(
      dead,
      [],
      'skill ou agent instrui sobre código que não existe — é a mentira que se propaga mais rápido, ' +
        'porque o próximo agente a lê antes de abrir o repositório:\n' +
        dead.join('\n'),
    );
  });

  it('a varredura enxerga o harness e o código (guarda contra verde por vacuidade)', () => {
    assert.ok(HARNESS.length >= 20, `só ${HARNESS.length} arquivos de harness lidos`);
    assert.ok(MODULES.size >= 5, `só ${MODULES.size} módulos lidos de src/modules/`);
    assert.ok(
      LAYERS.has('domain') && LAYERS.has('public-api'),
      'camadas conhecidas não apareceram',
    );
  });
});
