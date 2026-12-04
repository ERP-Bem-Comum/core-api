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

const SOURCES = git('ls-files', 'src/*.ts', 'src/**/*.ts');

/** Onde cada `type XError =` começa. */
const ERROR_UNION_START = /\btype\s+(\w*Error)\s*=\s*/gu;
/** Membro que é UM LITERAL INTEIRO, não um literal em algum lugar do membro. */
const WHOLE_LITERAL = /^'([^']+)'$/u;

/** Comentário à direita não muda o que o membro É. */
const stripComment = (member: string): string =>
  member
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .replace(/\/\/.*$/gmu, '')
    .trim();
/** EN kebab-case: minúsculas e dígitos, separados por hífen simples. */
const KEBAB = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/u;

interface Offender {
  readonly where: string;
  readonly type: string;
  readonly literal: string;
}

/** Membros da union em PROFUNDIDADE ZERO, varrendo o texto a partir do `=`. */
const membersOf = (content: string, from: number): readonly string[] => {
  const members: string[] = [];
  let depth = 0;
  let current = '';
  for (let i = from; i < content.length; i += 1) {
    const c = content[i] ?? '';
    if (c === ';' && depth === 0) break;
    if (c === '>' && content[i - 1] === '=') {
      current += c;
      continue;
    }
    if ('{<(['.includes(c)) depth += 1;
    else if ('}>)]'.includes(c)) depth = Math.max(0, depth - 1);
    if (c === '|' && depth === 0) {
      members.push(current);
      current = '';
    } else current += c;
  }
  members.push(current);
  return members;
};

const badLiterals = (file: string): readonly Offender[] => {
  const content = readFileSync(resolve(PROJECT_ROOT, file), 'utf-8');
  return [...content.matchAll(ERROR_UNION_START)].flatMap((u) => {
    const name = u[1] ?? '';
    const start = (u.index ?? 0) + u[0].length;
    const line = content.slice(0, u.index ?? 0).split('\n').length;
    return membersOf(content, start)
      .map((member) => WHOLE_LITERAL.exec(stripComment(member))?.[1] ?? '')
      .filter((lit) => lit.length > 0 && !KEBAB.test(lit))
      .map((literal) => ({ where: `${file}:${line}`, type: name, literal }));
  });
};

describe('ERROR-LITERAL-CASING — erro interno é EN kebab-case', () => {
  it('todo literal de um type *Error está em kebab-case', () => {
    const bad = SOURCES.flatMap(badLiterals)
      .map((o) => `${o.where} — ${o.type} tem '${o.literal}'`)
      .sort();

    assert.deepEqual(
      bad,
      [],
      "erro interno fora de EN kebab-case ('contract-not-active') — este literal é chave de " +
        '`switch`, de tradução na borda e do contrato HTTP; a mensagem em PT-BR é outra coisa, e ' +
        'mora na borda:\n' +
        bad.join('\n'),
    );
  });

  it('a cobertura não encolhe em silêncio (guarda contra o gate que estreita sozinho)', () => {
    const covered = SOURCES.flatMap((f) => {
      const content = readFileSync(resolve(PROJECT_ROOT, f), 'utf-8');
      return [...content.matchAll(ERROR_UNION_START)].flatMap((u) =>
        membersOf(content, (u.index ?? 0) + u[0].length)
          .map((m) => WHOLE_LITERAL.exec(stripComment(m))?.[1] ?? '')
          .filter((l) => l.length > 0),
      );
    }).length;

    assert.ok(
      covered >= 850,
      `só ${covered} literais de erro sob verificação — eram 918 em 03/09/2026. Uma queda dessa ` +
        'ordem é o delimitador do corpo ou do membro tendo estreitado, e os literais que saíram ' +
        'passam sem conferência de casing.',
    );
  });

  it('a varredura enxerga as unions (guarda contra verde por vacuidade)', () => {
    const found = SOURCES.flatMap((f) => [
      ...readFileSync(resolve(PROJECT_ROOT, f), 'utf-8').matchAll(ERROR_UNION_START),
    ]).length;
    assert.ok(found >= 50, `só ${found} unions de erro encontradas — o padrão parou de casar`);
    assert.ok(KEBAB.test('contract-not-active'), 'o padrão rejeita a forma canônica');
    assert.ok(!KEBAB.test('ContractNotActive'), 'o padrão aceita PascalCase');
    assert.deepEqual(
      membersOf("Readonly<{ tag: 'A'; x: 1 }> | 'BadCasing';", 0).map((m) => m.trim()),
      ["Readonly<{ tag: 'A'; x: 1 }>", "'BadCasing'"],
      'o parser não separa membros em profundidade zero — union mista voltaria a passar verde',
    );
  });
});
