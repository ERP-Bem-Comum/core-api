import { dirname, join } from 'node:path';

import { getTokenPosOfNode } from 'typescript/unstable/ast';
import type { Node, SourceFile } from 'typescript/unstable/ast';
import { API } from 'typescript/unstable/sync';

export { SyntaxKind, createScanner, getTokenPosOfNode } from 'typescript/unstable/ast';
export type { Node, SourceFile } from 'typescript/unstable/ast';

/**
 * Abre o projeto de um `tsconfig.json`, entrega as `SourceFile` selecionadas e fecha a API.
 * @param tsconfigPath - Caminho absoluto do `tsconfig.json`.
 * @param select - Filtro sobre o caminho absoluto de cada arquivo do programa.
 * @param use - Trabalho sobre a AST; roda com a API aberta.
 * @returns O que `use` devolver.
 */
export const withProject = <R>(
  tsconfigPath: string,
  select: (absPath: string) => boolean,
  use: (files: readonly SourceFile[]) => R,
): R => {
  const api = new API({ cwd: dirname(tsconfigPath) });
  try {
    const snapshot = api.updateSnapshot({ openProjects: [tsconfigPath] });
    const project = snapshot.getProjects()[0];
    if (project === undefined) {
      throw new Error(`a API do TypeScript não abriu o projeto ${tsconfigPath}`);
    }
    const files = project.program
      .getSourceFileNames()
      .filter(select)
      .map((name) => project.program.getSourceFile(name))
      .filter((sf): sf is SourceFile => sf !== undefined);
    return use(files);
  } finally {
    api.close();
  }
};

const SYNTHETIC_TSCONFIG_NAME = '.ts-ast-synthetic.tsconfig.json';

const SYNTHETIC_COMPILER_OPTIONS = {
  noResolve: true,
  noLib: true,
  noEmit: true,
  types: [],
  allowImportingTsExtensions: true,
} as const;

export const withSourceFiles = <R>(
  absPaths: readonly string[],
  use: (files: ReadonlyMap<string, SourceFile>) => R,
): R => {
  if (absPaths.length === 0) return use(new Map());
  const cwd = dirname(absPaths[0] ?? '.');
  const tsconfigPath = join(cwd, SYNTHETIC_TSCONFIG_NAME);
  const tsconfigText = JSON.stringify({
    compilerOptions: SYNTHETIC_COMPILER_OPTIONS,
    files: absPaths,
  });
  const api = new API({
    cwd,
    fs: {
      readFile: (name) => (name === tsconfigPath ? tsconfigText : undefined),
      fileExists: (name) => (name === tsconfigPath ? true : undefined),
    },
  });
  try {
    const project = api.updateSnapshot({ openProjects: [tsconfigPath] }).getProjects()[0];
    if (project === undefined) {
      throw new Error(`a API do TypeScript não abriu o projeto sintético ${tsconfigPath}`);
    }
    const files = new Map<string, SourceFile>();
    for (const absPath of absPaths) {
      const sf = project.program.getSourceFile(absPath);
      if (sf !== undefined) files.set(absPath, sf);
    }
    return use(files);
  } finally {
    api.close();
  }
};

/**
 * Linha (1-based) onde o nó começa, sem a trivia que o precede.
 * @param sf - Arquivo que contém o nó.
 * @param node - Nó cuja linha se quer.
 * @returns Número da linha, no formato que o editor e o ESLint reportam.
 */
export const lineOf = (sf: SourceFile, node: Node): number =>
  sf.getLineAndCharacterOfPosition(getTokenPosOfNode(node, sf)).line + 1;
