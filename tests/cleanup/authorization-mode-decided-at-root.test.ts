import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { join, relative } from 'node:path';

import { PROJECT_ROOT } from '../support/source-scan.ts';
import { SyntaxKind, lineOf, withSourceFiles } from '../support/ts-ast.ts';
import type { Node, SourceFile } from '../support/ts-ast.ts';

/** O modo que desliga a autorização, como literal de string. */
const BYPASS = 'bypass';

/** Onde o modo pode ser nomeado: a configuração que o lê e o composition root que escolhe o comportamento. */
const ALLOWED = new Set(['src/shared/runtime/authorization-mode-config.ts', 'src/server.ts']);

const SOURCES = execFileSync('git', ['ls-files', 'src/*.ts', 'src/**/*.ts'], {
  cwd: PROJECT_ROOT,
  encoding: 'utf-8',
})
  .split('\n')
  .filter((path) => path.length > 0);

const STRING_KINDS = new Set([SyntaxKind.StringLiteral, SyntaxKind.NoSubstitutionTemplateLiteral]);

const bypassLiterals = (sf: SourceFile): readonly number[] => {
  const lines: number[] = [];
  const visit = (node: Node): void => {
    if (STRING_KINDS.has(node.kind) && (node as Node & { text: string }).text === BYPASS) {
      lines.push(lineOf(sf, node));
    }
    node.forEachChild((child) => {
      visit(child);
      return undefined;
    });
  };
  visit(sf);
  return lines;
};

const literalsByFile = (): ReadonlyMap<string, readonly number[]> =>
  withSourceFiles(
    SOURCES.map((path) => join(PROJECT_ROOT, path)),
    (files) =>
      new Map(
        [...files].map(([abs, sf]) => [relative(PROJECT_ROOT, abs), bypassLiterals(sf)] as const),
      ),
  );

describe("AUTHORIZATION-MODE — o literal 'bypass' só existe onde o modo é decidido", () => {
  const found = literalsByFile();

  it('nenhum módulo decide pelo modo: fora da configuração e do composition root, não há o literal', () => {
    const offenders = [...found]
      .filter(([path, lines]) => !ALLOWED.has(path) && lines.length > 0)
      .flatMap(([path, lines]) => lines.map((line) => `${path}:${line}`));

    assert.deepEqual(
      offenders,
      [],
      "o modo de autorização vazou para fora do composition root. Em vez de perguntar `=== 'bypass'`, " +
        'receba o comportamento já escolhido (a política, o decorator dos guards ou o proxy da alçada):\n' +
        offenders.join('\n'),
    );
  });

  it('a varredura enxerga o literal onde ele é permitido (guarda contra verde por vacuidade)', () => {
    assert.ok(found.size >= 500, `só ${found.size} arquivos de src/ foram lidos`);
    for (const path of ALLOWED) {
      assert.ok(
        (found.get(path) ?? []).length > 0,
        `${path} não tem o literal, ou a varredura parou de achá-lo`,
      );
    }
  });
});
