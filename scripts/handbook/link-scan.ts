import process from 'node:process';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';


/** Onde o link aparece e para onde aponta, tudo relativo à raiz do repositório. */
export interface LinkRef {
  /** Arquivo que cita, relativo à raiz. */
  readonly from: string;
  /** O destino exatamente como escrito no markdown. */
  readonly raw: string;
  /** Destino resolvido, relativo à raiz. */
  readonly target: string;
}

export type LinkClass =
  | 'escapes-repo'
  | 'local-only'
  | 'mirror'
  | 'live'
  | 'redirected'
  | 'tombstoned'
  | 'historical'
  | 'unaddressed';

export interface ClassifyInput {
  readonly link: LinkRef;
  /** O alvo está NO REPOSITÓRIO — não "existe neste disco". */
  readonly targetTracked: boolean;
  /** O `.gitignore` exclui o alvo de propósito. */
  readonly targetIgnored: boolean;
  /** Prefixo do material de terceiro espelhado. */
  readonly mirrorPrefix: string;
  /** Prefixos de aparato expurgado. */
  readonly historicalPrefixes: readonly string[];
  /** `from` morto → destino, ou `null` para "declarado perdido". */
  readonly redirects: ReadonlyMap<string, string | null>;
}

/** Destinos que não são caminho de arquivo e não interessam a esta varredura. */
const EXTERNAL = /^(https?:|mailto:|data:|tel:|#)/;

/** Allowlist pinada das referências ao aparato de processo expurgado, que não se atualizam. */
export const HISTORICAL_PREFIXES: readonly string[] = [
  '.claude/.pipeline/',
  '.claude/.planning/',
  '.claude/skills/pipeline-maestro/',
  '.claude/skills/speckit-',
  '.specify/',
  'scripts/pipeline/',
  'AGENTS.md',
  'ERP-CONTRACTS/',
];

/** Remove o que é AMOSTRA de sintaxe, não citação: blocos cercados e código inline. */
export function stripCode(markdown: string): string {
  return markdown.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
}

/** Extrai os destinos de link markdown que são caminho relativo. */
export function extractRelativeLinks(markdown: string): readonly string[] {
  const out: string[] = [];
  for (const m of stripCode(markdown).matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const raw = m[1];
    if (raw === undefined || EXTERNAL.test(raw)) continue;
    const withoutAnchor = decodeURIComponent(raw.split('#')[0] ?? '');
    if (withoutAnchor === '') continue;
    out.push(raw);
  }
  return out;
}

/** A ordem é a definição. */
export function classifyLink(input: ClassifyInput): LinkClass {
  const { link, targetTracked, targetIgnored, mirrorPrefix, historicalPrefixes, redirects } = input;
  if (link.target.startsWith('..')) return 'escapes-repo';
  if (targetTracked) return 'live';
  if (targetIgnored) return 'local-only';
  if (link.from.startsWith(mirrorPrefix)) return 'mirror';
  if (historicalPrefixes.some((p) => link.target.startsWith(p))) return 'historical';
  if (redirects.has(link.target)) {
    return redirects.get(link.target) === null ? 'tombstoned' : 'redirected';
  }
  return 'unaddressed';
}

export interface ScanOptions {
  readonly mirrorPrefix?: string;
  /** Injetáveis para teste; em produção vêm do git. */
  readonly tracked?: ReadonlySet<string>;
  readonly ignored?: ReadonlySet<string>;
  readonly historicalPrefixes?: readonly string[];
  readonly redirects?: ReadonlyMap<string, string | null>;
}

export type ScanResult = ReadonlyMap<LinkClass, readonly LinkRef[]>;

export const markdownFiles = (dir: string): readonly string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return markdownFiles(p);
    return e.name.endsWith('.md') ? [p] : [];
  });

/** Caminhos rastreados pelo git — a resposta a "está no repositório", independente deste disco. */
export function trackedPaths(root: string): ReadonlySet<string> {
  const raw = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf-8', maxBuffer: 64e6 });
  return new Set(raw.split('\n').filter(Boolean));
}

/** Quais dos candidatos o `.gitignore` exclui. */
export function ignoredPaths(root: string, candidates: readonly string[]): ReadonlySet<string> {
  if (candidates.length === 0) return new Set();
  const probes = candidates.flatMap((c) => [c, `${c}/`]);
  try {
    const out = execFileSync('git', ['check-ignore', '--stdin'], {
      cwd: root,
      input: probes.join('\n'),
      encoding: 'utf-8',
      maxBuffer: 64e6,
    });
    return new Set(out.split('\n').filter(Boolean).map((p) => p.replace(/\/$/, '')));
  } catch {
    return new Set();
  }
}

export interface RepoPaths {
  /** O caminho está versionado. */
  readonly isTracked: (target: string) => boolean;
  /** O `.gitignore` exclui o caminho de propósito. */
  readonly isIgnored: (target: string) => boolean;
  /**
   * "Está no repositório" — a única pergunta que um gate estrutural deve fazer sobre existência.
   */
  readonly exists: (target: string) => boolean;
}

/**
 * Resolve existência pelo git, nunca pelo disco — ver `.claude/rules/testing.md` §"Gate estrutural
 * pergunta ao git".
 */
export function repoPaths(
  root: string,
  candidates: readonly string[],
  injected: {
    readonly tracked?: ReadonlySet<string> | undefined;
    readonly ignored?: ReadonlySet<string> | undefined;
  } = {},
): RepoPaths {
  const tracked = injected.tracked ?? trackedPaths(root);
  const isTracked = (target: string): boolean => {
    const clean = target.replace(/\/$/, '');
    if (tracked.has(clean)) return true;
    for (const p of tracked) if (p.startsWith(`${clean}/`)) return true;
    return false;
  };

  const toAsk = candidates.filter((t) => !t.startsWith('..') && !isTracked(t));
  const ignored = injected.ignored ?? ignoredPaths(root, toAsk);
  const isIgnored = (target: string): boolean => {
    const clean = target.replace(/\/$/, '');
    if (ignored.has(clean)) return true;
    for (const p of ignored) if (clean.startsWith(`${p}/`)) return true;
    return false;
  };

  return { isTracked, isIgnored, exists: (t) => isTracked(t) || isIgnored(t) };
}

/** Varre `<root>/handbook` e classifica todo link relativo encontrado. */
export function scanHandbook(root: string, opts: ScanOptions = {}): ScanResult {
  const mirrorPrefix = opts.mirrorPrefix ?? 'handbook/reference/';
  const historicalPrefixes = opts.historicalPrefixes ?? HISTORICAL_PREFIXES;
  const redirects = opts.redirects ?? new Map<string, string | null>();

  const found: LinkRef[] = [];
  for (const file of markdownFiles(join(root, 'handbook'))) {
    const from = relative(root, file);
    for (const raw of extractRelativeLinks(readFileSync(file, 'utf-8'))) {
      const clean = decodeURIComponent(raw.split('#')[0] ?? '');
      found.push({ from, raw, target: relative(root, resolve(dirname(file), clean)) });
    }
  }

  const repo = repoPaths(root, [...new Set(found.map((l) => l.target))], {
    tracked: opts.tracked,
    ignored: opts.ignored,
  });

  const out = new Map<LinkClass, LinkRef[]>();
  for (const link of found) {
    const cls = classifyLink({
      link,
      targetTracked: repo.isTracked(link.target),
      targetIgnored: repo.isIgnored(link.target),
      mirrorPrefix,
      historicalPrefixes,
      redirects,
    });
    out.set(cls, [...(out.get(cls) ?? []), link]);
  }
  return out;
}

/** Lê `handbook/redirects.json` se existir. */
export function loadRedirects(root: string): ReadonlyMap<string, string | null> {
  const file = join(root, 'handbook/redirects.json');
  if (!existsSync(file)) return new Map();
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf-8'));
  const out = new Map<string, string | null>();
  if (typeof parsed === 'object' && parsed !== null) {
    for (const [from, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof entry === 'object' && entry !== null && 'to' in entry) {
        const to = (entry as { to: unknown }).to;
        out.set(from, typeof to === 'string' ? to : null);
      }
    }
  }
  return out;
}

function main(): void {
  const root = resolve(import.meta.dirname, '..', '..');
  const result = scanHandbook(root, { redirects: loadRedirects(root) });
  const count = (c: LinkClass): number => (result.get(c) ?? []).length;

  const unaddressed = result.get('unaddressed') ?? [];
  for (const c of [
    'escapes-repo',
    'mirror',
    'live',
    'local-only',
    'redirected',
    'tombstoned',
    'historical',
  ] as const) {
    process.stdout.write(`${c.padEnd(14)} ${String(count(c)).padStart(5)}\n`);
  }
  process.stdout.write(`${'unaddressed'.padEnd(14)} ${String(unaddressed.length).padStart(5)}\n`);

  if (process.argv.includes('--list') || process.argv.includes('--check')) {
    const byTarget = new Map<string, number>();
    for (const l of unaddressed) byTarget.set(l.target, (byTarget.get(l.target) ?? 0) + 1);
    for (const [t, n] of [...byTarget].sort((a, b) => b[1] - a[1])) {
      process.stdout.write(`${String(n).padStart(5)}  ${t}\n`);
    }
  }

  if (process.argv.includes('--check') && unaddressed.length > 0) process.exitCode = 1;
}

if (process.argv[1] !== undefined && process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
