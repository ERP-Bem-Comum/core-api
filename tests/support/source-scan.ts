import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, relative, sep } from 'node:path';

const HERE = import.meta.dirname;

/** Raiz do repositório, derivada da posição deste arquivo (`tests/support/`). */
export const PROJECT_ROOT = resolve(HERE, '..', '..');

export type WalkOptions = Readonly<{
  /** Extensão a filtrar, com ponto (ex.: `.ts`). */
  ext?: string;
  /** Nomes de diretório a pular em QUALQUER nível, além de `node_modules` e dot-dirs. */
  excludeDirs?: readonly string[];
  /** Nomes a pular apenas no PRIMEIRO nível de `absDir`. */
  excludeTopLevel?: readonly string[];
}>;

/** Lista recursiva de arquivos sob `absDir`. */
export const walkFiles = (absDir: string, options: WalkOptions = {}): readonly string[] => {
  const excluded = new Set(['node_modules', ...(options.excludeDirs ?? [])]);
  const topLevelExcluded = new Set(options.excludeTopLevel ?? []);
  const out: string[] = [];
  const visit = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      if (entry.startsWith('.') || excluded.has(entry)) continue;
      if (dir === absDir && topLevelExcluded.has(entry)) continue;
      const full = join(dir, entry);
      const st = statSync(full);
      if (st.isDirectory()) visit(full);
      else if (st.isFile() && (options.ext === undefined || entry.endsWith(options.ext))) {
        out.push(relative(PROJECT_ROOT, full).split(sep).join('/'));
      }
    }
  };
  visit(absDir);
  return out.sort();
};

/** Conteúdo de um arquivo, dado o caminho relativo ao PROJECT_ROOT. */
export const readSource = (relPath: string): string =>
  readFileSync(join(PROJECT_ROOT, relPath), 'utf-8');

/** Linha de comentário de bloco (` * …`) ou de linha (`// …`). */
export const isCommentLine = (line: string): boolean => {
  const t = line.trimStart();
  return t.startsWith('*') || t.startsWith('//') || t.startsWith('/*');
};

const matches = (line: string, pattern: string | RegExp): boolean =>
  typeof pattern === 'string' ? line.includes(pattern) : pattern.test(line);

/** Arquivos cujo TEXTO CRU casa `pattern` — comentário conta. */
export const filesContaining = (
  absDir: string,
  pattern: string | RegExp,
  options: WalkOptions = {},
): readonly string[] => walkFiles(absDir, options).filter((f) => matches(readSource(f), pattern));

/** Arquivos que USAM `pattern` em linha de código — comentário é ignorado. */
export const filesUsing = (
  absDir: string,
  pattern: string | RegExp,
  options: WalkOptions = {},
): readonly string[] =>
  walkFiles(absDir, options).filter((f) =>
    readSource(f)
      .split('\n')
      .some((line) => !isCommentLine(line) && matches(line, pattern)),
  );

const IMPORT_SPECIFIER = /from\s+['"]([^'"]+)['"]|^\s*import\s+['"]([^'"]+)['"]/gm;

/** Specifiers estáticos de um texto-fonte, depois de `from` ou num `import` só de efeito, nunca texto solto. */
export const importSpecifiersIn = (source: string): readonly string[] => {
  const out: string[] = [];
  for (const m of source.matchAll(IMPORT_SPECIFIER)) {
    const spec = m[1] ?? m[2];
    if (spec !== undefined) out.push(spec);
  }
  return out;
};

/** Specifiers estáticos de um arquivo, lidos por {@link importSpecifiersIn}. */
export const importSpecifiers = (relPath: string): readonly string[] =>
  importSpecifiersIn(readSource(relPath));
