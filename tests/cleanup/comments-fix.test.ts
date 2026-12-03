import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { stripPaths } from '../support/comment-scan.ts';

const strip = (
  files: Readonly<Record<string, string>>,
): Readonly<{ stripped: ReadonlyMap<string, string>; unparsed: readonly string[] }> => {
  const root = mkdtempSync(join(tmpdir(), 'comments-fix-'));
  try {
    for (const [file, code] of Object.entries(files)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), code);
    }
    return stripPaths(root, Object.keys(files));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

const stripOne = (code: string, file = 'src/x.ts'): string | undefined =>
  strip({ [file]: code }).stripped.get(file);

describe('stripPaths — remove o que a regra de comentários proíbe', () => {
  it('remove a linha inteira de um `//` sozinho, mantendo o código vizinho', () => {
    assert.equal(
      stripOne('const a = 1;\n// explica a\nconst b = 2;\n'),
      'const a = 1;\nconst b = 2;\n',
    );
  });

  it('remove o `//` do fim da linha e mantém o código antes dele', () => {
    assert.equal(stripOne('const a = 1; // explica\n'), 'const a = 1;\n');
  });

  it('remove `/* */`', () => {
    assert.equal(stripOne('/* bloco */\nconst a = 1;\n'), 'const a = 1;\n');
  });

  it('remove o TSDoc solto de cabeçalho, separado da declaração por linha em branco', () => {
    assert.equal(stripOne('/** Cabeçalho. */\n\nconst a = 1;\n'), '\nconst a = 1;\n');
  });

  it('mantém o TSDoc colado à declaração', () => {
    assert.equal(stripOne('/** Um número. */\nexport const a = 1;\n'), undefined);
  });

  it('mantém, nesta passada, o TSDoc separado da declaração só por um `//` que sai', () => {
    assert.equal(
      stripOne('/** Um número. */\n// prosa\nexport const a = 1;\n'),
      '/** Um número. */\nexport const a = 1;\n',
    );
  });

  it('remove o TSDoc separado da declaração por outro TSDoc, que fica', () => {
    assert.equal(
      stripOne('/** Primeiro. */\n/** Um número. */\nexport const a = 1;\n'),
      '/** Um número. */\nexport const a = 1;\n',
    );
  });

  it('mantém a diretiva permitida', () => {
    const code = '// oxlint-disable-next-line no-explicit-any\nexport const a: any = 1;\n';
    assert.equal(stripOne(code), undefined);
  });

  it('mantém a diretiva fora da lista, que exige conserto no código e não remoção', () => {
    const code = '// eslint-disable-next-line no-control-regex\nexport const r = /\\x00/;\n';
    assert.equal(stripOne(code), undefined);
  });

  it('em tests/, reduz `// @ts-expect-error` com descrição à forma pura', () => {
    const code = '// @ts-expect-error — string não é número\nconst n: number = "x";\n';
    assert.equal(
      stripOne(code, 'tests/x.test.ts'),
      '// @ts-expect-error\nconst n: number = "x";\n',
    );
  });

  it('corta só a seção `@remarks` do TSDoc e mantém o resto', () => {
    const code = [
      '/**',
      ' * Soma.',
      ' * @param a - Parcela.',
      ' * @returns O total.',
      ' * @remarks',
      ' * Histórico da decisão.',
      ' */',
      'export const f = (a: number): number => a;',
      '',
    ].join('\n');
    assert.equal(
      stripOne(code),
      [
        '/**',
        ' * Soma.',
        ' * @param a - Parcela.',
        ' * @returns O total.',
        ' */',
        'export const f = (a: number): number => a;',
        '',
      ].join('\n'),
    );
  });

  it('encolhe a descrição à primeira frase e, sem tags, deixa o TSDoc numa linha só', () => {
    assert.equal(
      stripOne('/**\n * Soma dois números. Antes era outra coisa.\n */\nexport const a = 1;\n'),
      '/** Soma dois números. */\nexport const a = 1;\n',
    );
  });

  it('encolhe cada tag à primeira frase e mantém `@example` e `@see` como estão', () => {
    const code = [
      '/**',
      ' * Soma. Histórico da decisão.',
      ' * @param a - Parcela. Mais prosa',
      ' *   em duas linhas.',
      ' * @returns O total. Outra frase.',
      ' * @example',
      ' * ```ts',
      ' * f(1); // Dois. Três.',
      ' * ```',
      ' * @see tests/x.test.ts',
      ' */',
      'export const f = (a: number): number => a;',
      '',
    ].join('\n');
    assert.equal(
      stripOne(code),
      [
        '/**',
        ' * Soma.',
        ' * @param a - Parcela.',
        ' * @returns O total.',
        ' * @example',
        ' * ```ts',
        ' * f(1); // Dois. Três.',
        ' * ```',
        ' * @see tests/x.test.ts',
        ' */',
        'export const f = (a: number): number => a;',
        '',
      ].join('\n'),
    );
  });

  it('encolhe o TSDoc de membro mantendo a indentação e quebra a frase longa em 100 colunas', () => {
    const sentence = `Uma frase ${'longa '.repeat(18)}fim.`;
    const code = [
      'export interface I {',
      '  /**',
      `   * ${sentence} Segunda frase.`,
      '   */',
      '  readonly a: number;',
      '}',
      '',
    ].join('\n');
    const out = stripOne(code) ?? '';
    const doc = out.split('\n').slice(1, -3);
    assert.equal(doc[0], '  /**');
    assert.equal(doc.at(-1), '   */');
    assert.ok(
      doc.every((l) => l.length <= 100),
      doc.join('\n'),
    );
    assert.equal(
      doc
        .slice(1, -1)
        .map((l) => l.replace(/^ {3}\* /, ''))
        .join(' '),
      sentence,
    );
  });

  it('não encolhe o TSDoc cujo conteúdo proibido está na primeira frase: o conserto é à mão', () => {
    assert.equal(stripOne('/** Segue o ADR-0001. */\nexport const a = 1;\n'), undefined);
  });

  it('não toca em texto com cara de comentário dentro de string, template ou regex', () => {
    const code =
      "export const s = '// x';\nexport const t = `/* y */`;\nexport const r = /\\/\\/ z/;\n";
    assert.equal(stripOne(code), undefined);
  });

  it('deixa fora de `stripped` o arquivo que não muda', () => {
    const { stripped } = strip({
      'src/limpo.ts': 'export const a = 1;\n',
      'src/sujo.ts': '// x\n',
    });
    assert.deepEqual([...stripped.keys()], ['src/sujo.ts']);
  });

  it('põe em `unparsed` o caminho que o compilador não entrega', () => {
    const root = mkdtempSync(join(tmpdir(), 'comments-fix-'));
    try {
      assert.deepEqual(stripPaths(root, ['src/nao-existe.ts']).unparsed, ['src/nao-existe.ts']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
