import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Seções do CHANGELOG, em PT-BR (o documento é para humano — ver tabela de idioma do CLAUDE.md). */
export type ChangelogSection = 'Adicionado' | 'Corrigido' | 'Alterado' | 'Interno';

export const SECTION_ORDER: readonly ChangelogSection[] = [
  'Adicionado',
  'Corrigido',
  'Alterado',
  'Interno',
];

export interface ReleaseEntry {
  readonly sha: string;
  /** Nº do PR quando o merge veio do GitHub; `null` em merge local. */
  readonly pr: number | null;
  /** Tipo convencional: feat, fix, chore, docs, ci, test, revert… */
  readonly type: string;
  /** Escopo entre parênteses — quase sempre o módulo (`financial`, `auth`, `cnab`). */
  readonly scope: string | null;
  readonly description: string;
  /** `true` quando o commit marca quebra de contrato (`feat!:` ou `BREAKING CHANGE:` no corpo). */
  readonly breaking: boolean;
}

const MERGE_PR = /^Merge pull request #(\d+) from /;
/** Sufixo que o GitHub anexa ao assunto num squash merge: `fix(reports): … (#499)`. */
const SQUASH_PR = /\(#(\d+)\)\s*$/;
const CONVENTIONAL = /^(?<type>[a-z]+)(?:\((?<scope>[^)]+)\))?(?<bang>!)?:\s*(?<description>.+)$/;
/**
 * A mesma forma, precedida do marcador de lista — como a entrega consolidada escreve cada mudança
 * no corpo do merge.
 */
const BULLET_CONVENTIONAL =
  /^[-*]\s+(?<type>[a-z]+)(?:\((?<scope>[^)]+)\))?(?<bang>!)?:\s*(?<description>.+)$/;

/** Extrai uma entrada do par (assunto, corpo) de um merge commit. */
export function parseEntry(sha: string, subject: string, body: string): readonly ReleaseEntry[] {
  const mergeCommitPr = MERGE_PR.exec(subject);

  const candidates = mergeCommitPr === null ? [subject, ...body.split('\n')] : body.split('\n');

  const squashPr = SQUASH_PR.exec(subject);
  const prNumber = (mergeCommitPr ?? squashPr)?.[1];
  const breakingFooter = /^BREAKING[ -]CHANGE:/m.test(body);

  const build = (
    groups: Readonly<Record<string, string | undefined>> | undefined,
  ): ReleaseEntry | null => {
    const { type, scope, bang, description } = groups ?? {};
    if (type === undefined || description === undefined) return null;
    return {
      sha,
      pr: prNumber === undefined ? null : Number(prNumber),
      type,
      scope: scope ?? null,
      description: description.replace(SQUASH_PR, '').trim(),
      breaking: bang === '!' || breakingFooter,
    };
  };

  const bulleted = candidates
    .map((line) => BULLET_CONVENTIONAL.exec(line.trim()))
    .filter((match) => match !== null)
    .map((match) => build(match.groups))
    .filter((entry) => entry !== null);
  if (bulleted.length > 0) return bulleted;

  const conventional = candidates
    .map((line) => CONVENTIONAL.exec(line.trim()))
    .find((match) => match !== null);
  if (conventional === undefined) return [];
  const single = build(conventional.groups);
  return single === null ? [] : [single];
}

/**
 * Tipos convencionais que, por declaração do próprio autor, não alteram comportamento observável —
 * qualquer que seja o escopo.
 */
const NEVER_USER_FACING: ReadonlySet<string> = new Set(['docs', 'test', 'ci', 'style', 'refactor']);

/** Escopos que descrevem PROCESSO — harness, acervo, CI, tooling, infraestrutura de teste. */
const PROCESS_SCOPES: ReadonlySet<string> = new Set([
  'adr',
  'ci',
  'cleanup',
  'deadman',
  'deploy',
  'deps',
  'docs',
  'dx',
  'handbook',
  'harness',
  'incidents',
  'infra',
  'integration',
  'lint',
  'pipeline',
  'release',
  'rules',
  'scripts',
  'spec',
  'tooling',
  'ts',
]);

/** Decide em qual seção do CHANGELOG uma entrada aparece. */
export function sectionFor(entry: ReleaseEntry): ChangelogSection {
  if (entry.breaking) return 'Alterado';

  switch (entry.type) {
    case 'feat':
      return 'Adicionado';
    case 'fix':
      return 'Corrigido';
    case 'revert':
      return 'Alterado';
    default:
      if (NEVER_USER_FACING.has(entry.type)) return 'Interno';
      return entry.scope === null || !PROCESS_SCOPES.has(entry.scope) ? 'Alterado' : 'Interno';
  }
}

/** Agrupa preservando a ordem de aparição (git log já vem do mais recente para o mais antigo). */
export function groupBySection(
  entries: readonly ReleaseEntry[],
): ReadonlyMap<ChangelogSection, readonly ReleaseEntry[]> {
  const grouped = new Map<ChangelogSection, ReleaseEntry[]>();
  for (const entry of entries) {
    const section = sectionFor(entry);
    const bucket = grouped.get(section);
    if (bucket === undefined) grouped.set(section, [entry]);
    else bucket.push(entry);
  }
  return grouped;
}

/** Usada só quando o manifesto não declara `repository` — o valor de verdade vive lá. */
const FALLBACK_REPO_URL = 'https://github.com/ERP-Bem-Comum/core-api';

/**
 * Normaliza o `repository.url` do `package.json` para a forma navegável:
 * `git+https://github.com/org/repo.git` → `https://github.com/org/repo`.
 */
export function repoUrlFrom(raw: unknown): string {
  const url = typeof raw === 'string' ? raw : undefined;
  if (url === undefined || url.trim() === '') return FALLBACK_REPO_URL;
  return url
    .trim()
    .replace(/^git\+/, '')
    .replace(/\.git$/, '');
}

function renderEntry(entry: ReleaseEntry, repoUrl: string): string {
  const scope = entry.scope === null ? '' : `**${entry.scope}:** `;
  const ref = entry.pr === null ? '' : ` ([#${entry.pr}](${repoUrl}/pull/${entry.pr}))`;
  return `- ${scope}${entry.description}${ref}`;
}

export interface RenderOptions {
  /** Merges que nenhuma linha convencional descreveu. */
  readonly skipped?: readonly { readonly sha: string; readonly subject: string }[];
  /** Base dos links de PR. */
  readonly repoUrl?: string;
}

export function renderChangelog(
  version: string,
  date: string,
  entries: readonly ReleaseEntry[],
  options: RenderOptions = {},
): string {
  const skipped = options.skipped ?? [];
  const repoUrl = options.repoUrl ?? FALLBACK_REPO_URL;
  const grouped = groupBySection(entries.filter((entry) => !entry.breaking));
  const lines: string[] = [
    '# Changelog',
    '',
    'Gerado por `pnpm release:notes` a partir de `git log --first-parent`. **Não editar à mão** —',
    'cada geração acrescenta a versão nova no topo e preserva as anteriores; um CHANGELOG divergente',
    'do histórico é registro que mente.',
    '',
    'Formato: [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) ·',
    'versionamento: [SemVer 2.0.0](https://semver.org/lang/pt-BR/).',
    '',
    `## [${version}] — ${date}`,
    '',
  ];

  const breaking = entries.filter((entry) => entry.breaking);
  if (breaking.length > 0) {
    lines.push('### ⚠️ Mudanças incompatíveis', '');
    for (const entry of breaking) lines.push(renderEntry(entry, repoUrl));
    lines.push('');
  }

  for (const section of SECTION_ORDER) {
    const bucket = grouped.get(section);
    if (bucket === undefined || bucket.length === 0) continue;
    lines.push(`### ${section}`, '');
    for (const entry of bucket) lines.push(renderEntry(entry, repoUrl));
    lines.push('');
  }

  if (skipped.length > 0) {
    lines.push(
      '### Não classificado',
      '',
      `${String(skipped.length)} merge(s) do range sem linha de mensagem convencional no corpo —`,
      'listados aqui para que a ausência seja visível, e não deduzida:',
      '',
    );
    for (const merge of skipped) {
      lines.push(`- \`${merge.sha.slice(0, 8)}\` — ${merge.subject}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

/** Seções de versão (`## [x] …` até o próximo `## [`) de um CHANGELOG, na ordem do arquivo. */
function versionSections(doc: string): readonly { version: string; text: string }[] {
  const starts = [...doc.matchAll(/^## \[([^\]]+)\]/gm)];
  return starts.map((match, i) => {
    const start = match.index;
    const end = starts[i + 1]?.index ?? doc.length;
    return { version: match[1] ?? '', text: doc.slice(start, end).trimEnd() };
  });
}

/** Junta a geração nova ao CHANGELOG que já existe, em vez de sobrescrevê-lo. */
export function mergeChangelog(existing: string, rendered: string): string {
  const fresh = versionSections(rendered);
  const freshVersions = new Set(fresh.map((section) => section.version));
  const older = versionSections(existing).filter((section) => !freshVersions.has(section.version));
  if (older.length === 0) return rendered;
  return `${rendered.trimEnd()}\n\n${older.map((section) => section.text).join('\n\n')}\n`;
}

const FIELD_SEP = String.fromCharCode(0x1f);
const RECORD_SEP = String.fromCharCode(0x1e);

function git(args: readonly string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
}

export interface ReadResult {
  readonly entries: readonly ReleaseEntry[];
  /** Merges do range que nenhuma linha convencional descreveu — reportados, nunca engolidos. */
  readonly skipped: readonly { readonly sha: string; readonly subject: string }[];
}

/** Lê os merges do range. */
export function readEntries(range: string): ReadResult {
  const raw = git([
    'log',
    '--first-parent',
    `--format=%H${FIELD_SEP}%s${FIELD_SEP}%b${RECORD_SEP}`,
    range,
  ]);
  const entries: ReleaseEntry[] = [];
  const skipped: { sha: string; subject: string }[] = [];
  for (const record of raw.split(RECORD_SEP)) {
    const trimmed = record.trim();
    if (trimmed === '') continue;
    const [sha, subject, body] = trimmed.split(FIELD_SEP);
    if (sha === undefined || subject === undefined) continue;
    const parsed = parseEntry(sha, subject, body ?? '');
    if (parsed.length === 0) skipped.push({ sha, subject });
    else entries.push(...parsed);
  }
  return { entries, skipped };
}

export function readChangelogIfPresent(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return '';
    throw error;
  }
}

function main(): void {
  const range = process.argv[2] ?? 'origin/main..HEAD';
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const parsed: unknown = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'));
  const manifest: Record<string, unknown> =
    typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};

  const version = 'version' in manifest ? String(manifest['version']) : 'desconhecida';

  const repository = manifest['repository'];
  const repoUrl = repoUrlFrom(
    typeof repository === 'object' && repository !== null
      ? (repository as { url?: unknown }).url
      : repository,
  );

  const date = git(['log', '-1', '--format=%ad', '--date=short', range.split('..').pop() ?? 'HEAD'])
    .trim()
    .slice(0, 10);

  const { entries, skipped } = readEntries(range);
  const changelogPath = `${root}/CHANGELOG.md`;
  const existing = readChangelogIfPresent(changelogPath);
  writeFileSync(
    changelogPath,
    mergeChangelog(existing, renderChangelog(version, date, entries, { skipped, repoUrl })),
    'utf8',
  );
  for (const merge of skipped) {
    process.stderr.write(`  nao classificado: ${merge.sha.slice(0, 8)} ${merge.subject}\n`);
  }
  process.stderr.write(
    `CHANGELOG.md gerado: ${String(entries.length)} entradas, ${String(skipped.length)} nao classificados, de ${range} (versao ${version})\n`,
  );
}

if (process.argv[1] !== undefined && process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
