import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';

const PLUGIN_PATH = join(import.meta.dirname, 'lint-facts-plugin.ts');

const BUN = process.versions['bun'] === undefined ? 'bun' : process.execPath;

const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;

const PLUGIN_CRASH = 'Error running JS plugin';

/** Uma violação que o `bun lint` reportou. */
export type LintDiagnostic = Readonly<{
  message: string;
  code?: string;
  filename: string;
  labels: readonly Readonly<{ span: Readonly<{ line: number }> }>[];
}>;

/** Fatos coletados por arquivo e os caminhos que o linter não conseguiu abrir. */
export type CollectedFacts<T> = Readonly<{
  facts: ReadonlyMap<string, T>;
  unparsed: readonly string[];
}>;

/**
 * Roda o `bun lint` com uma configuração dada, sem obedecer a diretivas escritas nos arquivos.
 * @param root - Diretório absoluto onde o linter roda.
 * @param relPaths - Arquivos a verificar, relativos a `root`.
 * @param config - Conteúdo do `.oxlintrc.json` a usar.
 * @returns As violações reportadas.
 * @throws Quando o linter não devolve um relatório ou uma regra de plugin quebra.
 */
export const runLint = (
  root: string,
  relPaths: readonly string[],
  config: unknown,
): readonly LintDiagnostic[] => {
  if (relPaths.length === 0) return [];
  const dir = mkdtempSync(join(tmpdir(), 'lint-config-'));
  try {
    const configPath = join(dir, 'oxlintrc.json');
    writeFileSync(configPath, JSON.stringify(config));
    const args = ['lint', '--no-script', '--no-ignore', '--no-inline-config', '--format', 'json'];
    const result = spawnSync(BUN, [...args, '--config', configPath, ...relPaths], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: MAX_OUTPUT_BYTES,
    });
    if (!result.stdout.trimStart().startsWith('{')) {
      throw new Error(`o bun lint não devolveu relatório: ${result.stderr}${result.stdout}`);
    }
    const { diagnostics } = JSON.parse(result.stdout) as {
      diagnostics: readonly LintDiagnostic[];
    };
    const crash = diagnostics.find((d) => d.message.startsWith(PLUGIN_CRASH));
    if (crash !== undefined) throw new Error(crash.message);
    return diagnostics;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/**
 * Coleta, com uma regra do plugin de fatos, um valor por arquivo.
 * @typeParam T - Formato do fato que a regra devolve.
 * @param root - Diretório absoluto ao qual os caminhos são relativos.
 * @param relPaths - Arquivos a ler.
 * @param rule - Nome da regra em `lint-facts-plugin.ts`.
 * @returns Os fatos por caminho; em `unparsed`, os caminhos sem fato.
 */
export const collectFacts = <T>(
  root: string,
  relPaths: readonly string[],
  rule: string,
): CollectedFacts<T> => {
  const present = relPaths.filter((p) => existsSync(join(root, p)));
  const diagnostics = runLint(root, present, {
    categories: { correctness: 'off' },
    jsPlugins: [PLUGIN_PATH],
    rules: { [`facts/${rule}`]: 'error' },
  });
  const realRoot = realpathSync(root);
  const byFile = new Map(
    diagnostics
      .filter((d) => d.code === `facts(${rule})`)
      .map((d) => [realpathSync(resolve(realRoot, d.filename)), JSON.parse(d.message) as T]),
  );
  const facts = new Map<string, T>();
  for (const path of present) {
    const fact = byFile.get(realpathSync(join(root, path)));
    if (fact !== undefined) facts.set(path, fact);
  }
  return { facts, unparsed: relPaths.filter((p) => !facts.has(p)) };
};
