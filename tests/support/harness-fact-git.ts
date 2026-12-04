import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { gitFixtureEnv } from './git-fixture.ts';
import { isHarnessDoc, scanHarnessFacts } from './harness-fact-scan.ts';
import type { HarnessFactFinding, KnownPath } from './harness-fact-scan.ts';

/** Um fato escrito à mão, com o arquivo onde está. */
export type LocatedHarnessFact = HarnessFactFinding & Readonly<{ file: string }>;

const trackedFiles = (root: string): readonly string[] =>
  execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
    env: gitFixtureEnv(),
    encoding: 'utf8',
  })
    .split('\n')
    .filter((p) => p.length > 0);

const isIgnored = (root: string, path: string): boolean =>
  [path, `${path}/`].some(
    (candidate) =>
      spawnSync('git', ['check-ignore', '-q', '--no-index', candidate], {
        cwd: root,
        env: gitFixtureEnv(),
      }).status === 0,
  );

/**
 * Consulta ao git sobre caminhos citados: versionado, diretório de algo versionado, ou ignorado.
 *
 * @param root - Raiz do repositório.
 * @returns Função que responde por caminho, com cache.
 */
export const gitKnownPaths = (root: string): KnownPath => {
  const files = trackedFiles(root);
  const known = new Set<string>(files);
  for (const file of files) {
    const parts = file.split('/');
    for (let i = 1; i < parts.length; i += 1) known.add(parts.slice(0, i).join('/'));
  }
  const cache = new Map<string, boolean>();
  return (path) => {
    if (known.has(path)) return true;
    const cached = cache.get(path);
    if (cached !== undefined) return cached;
    const ignored = isIgnored(root, path);
    cache.set(path, ignored);
    return ignored;
  };
};

/**
 * Markdown versionado do harness que o gate de fatos cobre.
 *
 * @param root - Raiz do repositório.
 * @returns Caminhos relativos, na ordem do git.
 */
export const harnessDocs = (root: string): readonly string[] =>
  trackedFiles(root).filter(isHarnessDoc);

/**
 * Varre arquivos dados por caminho relativo a `root`.
 *
 * @param root - Raiz do repositório.
 * @param files - Caminhos a varrer.
 * @returns Os fatos, cada um com o arquivo.
 */
export const scanHarnessFiles = (
  root: string,
  files: readonly string[],
): readonly LocatedHarnessFact[] => {
  const isKnown = gitKnownPaths(root);
  return files.flatMap((file) =>
    scanHarnessFacts(readFileSync(join(root, file), 'utf8'), isKnown).map((f) => ({ ...f, file })),
  );
};

/**
 * Linha de relatório de um fato.
 *
 * @param fact - O fato.
 * @returns `arquivo:linha: [regra] trecho`.
 */
export const formatHarnessFact = (fact: LocatedHarnessFact): string =>
  `${fact.file}:${String(fact.line)}: [${fact.rule}] ${fact.match}`;
