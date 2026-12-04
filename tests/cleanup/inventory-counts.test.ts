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

/** Os inventários que a doc canônica costuma citar, contados no repositório VERSIONADO. */
const INVENTORIES: Readonly<Record<string, () => number>> = {
  rules: () => git('ls-files', '.claude/rules/*.md').length,
  skills: () => git('ls-files', '.claude/skills/*/SKILL.md').length,
  agents: () => git('ls-files', '.claude/agents/*.md').length,
  hooks: () =>
    git('ls-files', '.claude/hooks/*.pl').filter((p) => !p.startsWith('.claude/hooks/lib/')).length,
  adrs: () => git('ls-files', 'handbook/architecture/adr/*.md').length,
  módulos: () =>
    new Set(
      git('ls-files', 'src/modules/*')
        .map((p) => p.split('/')[2])
        .filter((m): m is string => m !== undefined),
    ).size,
};

/**
 * A doc que carrega sozinha, instrui a edição ou é a primeira coisa que se lê no repositório — onde
 * um número errado custa mais caro.
 */
const CANONICAL = [
  'CLAUDE.md',
  'README.md',
  'llms.txt',
  '.claude/settings.json',
  ...git('ls-files', '.claude/rules/*.md'),
];

const NOUNS = Object.keys(INVENTORIES).join('|');
/** "as 16 rules", "17 skills", "os 8 módulos" — número colado no substantivo do inventário. */
const CLAIM = new RegExp(`\\b(\\d{1,4})\\s+(${NOUNS})\\b`, 'giu');

interface Claim {
  readonly file: string;
  readonly line: number;
  readonly near: string;
  readonly stated: number;
  readonly noun: string;
}

const claimsIn = (file: string): readonly Claim[] =>
  readFileSync(resolve(PROJECT_ROOT, file), 'utf-8')
    .split('\n')
    .flatMap((text, i) =>
      [...text.matchAll(CLAIM)].map((m) => ({
        file,
        line: i + 1,
        near: text.slice(Math.max(0, (m.index ?? 0) - 40), (m.index ?? 0) + 40),
        stated: Number(m[1]),
        noun: (m[2] ?? '').toLowerCase(),
      })),
    );

/** Nem toda contagem é afirmação sobre o AGORA. */
const DATED = /\b(\d{1,2}\/\d{1,2}(\/\d{2,4})?|\d{4}-\d{2}-\d{2})\b/u;
const isHistoricalRecord = (line: string): boolean => DATED.test(line);

describe('INVENTORY-COUNTS — número escrito na doc canônica bate com o repositório', () => {
  it('toda contagem afirmada como atual confere', () => {
    const wrong = CANONICAL.flatMap(claimsIn)
      .filter((c) => !isHistoricalRecord(c.near))
      .flatMap((c) => {
        const count = INVENTORIES[c.noun];
        if (count === undefined) return [];
        const actual = count();
        return actual === c.stated
          ? []
          : [`${c.file}:${c.line} diz "${c.stated} ${c.noun}", são ${actual}`];
      })
      .sort();

    assert.deepEqual(
      wrong,
      [],
      'contagem cravada divergiu do repositório — corrija o número, ou reescreva a frase sem ele ' +
        'se a contagem não for o que importa:\n' +
        wrong.join('\n'),
    );
  });

  it('todo substantivo do padrão tem inventário que responde (guarda contra gate mudo)', () => {
    const orphans = NOUNS.split('|').filter((n) => INVENTORIES[n.toLowerCase()] === undefined);
    assert.deepEqual(
      orphans,
      [],
      'substantivo do padrão sem inventário — as ocorrências dele passam sem verificação:\n' +
        orphans.join('\n'),
    );
  });

  it('a varredura enxerga a doc canônica (guarda contra verde por vacuidade)', () => {
    assert.ok(
      CANONICAL.length >= 10,
      `só ${CANONICAL.length} arquivos canônicos lidos — o \`git ls-files\` falhou e a asserção ` +
        'acima passaria sobre nada',
    );
    assert.ok(
      Object.values(INVENTORIES).every((count) => count() > 0),
      'algum inventário contou zero — o glob do `git ls-files` não casou, e uma contagem errada ' +
        'na doc passaria despercebida',
    );
  });
});
