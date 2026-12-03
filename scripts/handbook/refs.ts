import process from 'node:process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { markdownFiles, stripCode } from './link-scan.ts';


/** `adr-0017`, `inquiry-0011`, `spec-041`. Minúsculas, hífen único, 3 ou 4 dígitos. */
export const REF_PATTERN = /\[\[([a-z]+-\d{3,4})\]\]/g;

export interface RefSource {
  /** Prefixo do identificador. */
  readonly kind: string;
  /** Diretório, relativo à raiz. */
  readonly dir: string;
  /** Se true, cada ENTRADA DE DIRETÓRIO é um documento (caso das specs). */
  readonly directories?: boolean;
}

export const REF_SOURCES: readonly RefSource[] = [
  { kind: 'adr', dir: 'handbook/architecture/adr' },
  { kind: 'inquiry', dir: 'handbook/inquiries' },
  { kind: 'spec', dir: 'handbook/specs', directories: true },
];

/**
 * Constrói o registro id → caminho. O número vem do PREFIXO do nome, que já é convenção cobrada
 * por `tests/cleanup/handbook-numbering.test.ts` — este registro não inventa identidade nova, só
 * torna endereçável a que já existe.
 */
export function buildRegistry(
  root: string,
  sources: readonly RefSource[] = REF_SOURCES,
): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const src of sources) {
    const abs = join(root, src.dir);
    for (const entry of readdirSync(abs)) {
      const full = join(abs, entry);
      const isDir = statSync(full).isDirectory();
      if (src.directories === true ? !isDir : isDir || !entry.endsWith('.md')) continue;
      const m = /^(\d{3,4})[-.]/.exec(entry);
      const num = m?.[1];
      if (num === undefined) continue;
      const id = `${src.kind}-${num}`;
      if (!out.has(id)) out.set(id, relative(root, full));
    }
  }
  return out;
}

export interface RefUse {
  readonly from: string;
  readonly id: string;
}

/** Toda citação `[[id]]` nos diretórios dados, ignorando código (menção não é uso). */
export function findRefs(root: string, dirs: readonly string[]): readonly RefUse[] {
  const out: RefUse[] = [];
  for (const dir of dirs) {
    for (const file of markdownFiles(join(root, dir))) {
      const body = stripCode(readFileSync(file, 'utf-8'));
      for (const m of body.matchAll(REF_PATTERN)) {
        const id = m[1];
        if (id !== undefined) out.push({ from: relative(root, file), id });
      }
    }
  }
  return out;
}

/** Citações que o registro não resolve. */
export function unresolved(
  refs: readonly RefUse[],
  registry: ReadonlyMap<string, string>,
): readonly RefUse[] {
  return refs.filter((r) => !registry.has(r.id));
}

function main(): void {
  const root = resolve(import.meta.dirname, '..', '..');
  const registry = buildRegistry(root);
  const refs = findRefs(root, ['handbook']);
  const bad = unresolved(refs, registry);

  process.stdout.write(`identificadores registrados: ${String(registry.size)}\n`);
  process.stdout.write(`citações [[id]] encontradas: ${String(refs.length)}\n`);
  process.stdout.write(`não resolvidas: ${String(bad.length)}\n`);

  if (process.argv.includes('--list')) {
    const ordered = [...registry].sort(([a], [b]) => a.localeCompare(b));
    for (const [id, path] of ordered) process.stdout.write(`  ${id}  ${path}\n`);
  }
  for (const r of bad) process.stderr.write(`  ✖ ${r.from} → [[${r.id}]]\n`);
  if (bad.length > 0) process.exitCode = 1;
}

if (process.argv[1] !== undefined && process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
