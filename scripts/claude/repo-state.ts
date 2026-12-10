import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

/** Situação de um registro de decisão, lida da linha `**Status:**` dele. */
export type AdrStatus = Readonly<{
  kind: 'accepted' | 'superseded' | 'proposed' | 'rejected' | 'unknown';
  by: readonly string[];
}>;

/** Um registro de decisão: número, título, situação e os registros que o substituem em parte. */
export type AdrEntry = Readonly<{
  id: string;
  title: string;
  status: AdrStatus;
  partiallyReplacedBy: readonly string[];
}>;

/** Um módulo de `src/modules/` e os arquivos da `public-api/` dele. */
export type ModuleEntry = Readonly<{ name: string; publicApi: readonly string[] }>;

/** Os fatos do repositório que a skill `estado-do-repo` injeta. */
export type RepoState = Readonly<{
  node: Readonly<{ engines: string; nvmrc: string; dockerBase: string }>;
  packageManager: string;
  dependencies: readonly string[];
  devDependencies: readonly string[];
  scripts: readonly string[];
  modules: readonly ModuleEntry[];
  adrs: readonly AdrEntry[];
  testFiles: number;
}>;

type PackageJson = Readonly<{
  engines?: Readonly<Record<string, string>>;
  packageManager?: string;
  dependencies?: Readonly<Record<string, string>>;
  devDependencies?: Readonly<Record<string, string>>;
  scripts?: Readonly<Record<string, string>>;
}>;

const STATUS_LINE = /^- \*\*Status:\*\*\s*(.*)$/m;

const TITLE_LINE = /^# ADR-\d{4}:\s*(.*)$/m;

const ADR_FILE = /^(\d{4})-.*\.md$/;

const ADR_REFERENCE = /ADR-(\d{4})/g;

const DOCKER_BASE = /^FROM (node:[^@\s]+)/m;

const PACKAGE_MANAGER_HASH = /\+sha\d+\..*$/;

/**
 * Situação de um registro de decisão a partir do texto dele.
 *
 * @param text - Conteúdo do arquivo do registro.
 * @returns `superseded` com os números dos substitutos, `accepted`, `proposed`, `rejected`, ou
 *   `unknown` sem linha de status.
 * @see tests/scripts/repo-state.test.ts
 */
export const adrStatusOf = (text: string): AdrStatus => {
  const line = STATUS_LINE.exec(text)?.[1]?.replace(/\*\*/g, '').trim();
  if (line === undefined) return { kind: 'unknown', by: [] };
  if (/^superseded/i.test(line)) {
    return { kind: 'superseded', by: [...line.matchAll(ADR_REFERENCE)].map((m) => m[1] ?? '') };
  }
  if (/^accepted/i.test(line)) return { kind: 'accepted', by: [] };
  if (/^proposed/i.test(line)) return { kind: 'proposed', by: [] };
  if (/^rejected/i.test(line)) return { kind: 'rejected', by: [] };
  return { kind: 'unknown', by: [] };
};

const PARTIAL_SUPERSEDES_LINE = /^- \*\*Supersedes \(parcial\):\*\*([^\n]*)$/gm;

const SUPERSEDES_MARKED_PARTIAL = /^- \*\*Supersedes:\*\*([^\n]*?)\**parcialmente/gm;

const PARTIAL_IN_STATUS = /supersedes`?\s*\**parcialmente\**\s*(\[?ADR-\d{4})/gi;

const referencedIds = (text: string): readonly string[] =>
  [...text.matchAll(ADR_REFERENCE)].map((m) => m[1] ?? '');

/**
 * Registros de decisão que este registro substitui só em parte.
 *
 * @param text - Conteúdo do arquivo do registro.
 * @returns Os números lidos da linha `**Supersedes (parcial):**`, antes do travessão, e do
 *   "supersedes parcialmente" do status.
 * @see tests/scripts/repo-state.test.ts
 */
export const partiallySuperseded = (text: string): readonly string[] => {
  const fromLines = [...text.matchAll(PARTIAL_SUPERSEDES_LINE)].flatMap((m) =>
    referencedIds((m[1] ?? '').split(' — ')[0] ?? ''),
  );
  const fromMarked = [...text.matchAll(SUPERSEDES_MARKED_PARTIAL)].flatMap((m) =>
    referencedIds(m[1] ?? ''),
  );
  const fromStatus = [...text.matchAll(PARTIAL_IN_STATUS)].flatMap((m) =>
    referencedIds(m[1] ?? ''),
  );
  return [...new Set([...fromLines, ...fromMarked, ...fromStatus])];
};

const code = (items: readonly string[]): string => items.map((i) => `\`${i}\``).join(', ');

const adrLine = (adr: AdrEntry): string => {
  const prefix = `- ADR-${adr.id} (${adr.title}): `;
  switch (adr.status.kind) {
    case 'superseded':
      return `${prefix}substituído por ${adr.status.by.map((id) => `ADR-${id}`).join(', ')}`;
    case 'proposed':
      return `${prefix}proposto, não decidido`;
    case 'rejected':
      return `${prefix}rejeitado`;
    case 'unknown':
      return `${prefix}sem linha de status`;
    case 'accepted':
      return `${prefix}partes substituídas por ${adr.partiallyReplacedBy.map((id) => `ADR-${id}`).join(', ')}`;
    default: {
      const exhaustive: never = adr.status.kind;
      return exhaustive;
    }
  }
};

/**
 * Texto em Markdown com os fatos do repositório.
 *
 * @param state - Fatos lidos por {@link readRepoState}.
 * @returns Seções de versões, scripts, módulos, testes e registros de decisão que não valem inteiros.
 * @see tests/scripts/repo-state.test.ts
 */
export const renderRepoState = (state: RepoState): string => {
  const notAccepted = state.adrs.filter((a) => a.status.kind !== 'accepted');
  const partial = state.adrs.filter(
    (a) => a.status.kind === 'accepted' && a.partiallyReplacedBy.length > 0,
  );
  const whole = state.adrs.length - notAccepted.length - partial.length;
  return [
    '# Estado do repositório (lido agora do próprio repositório)',
    '',
    '## Versões',
    `- Node: engines \`${state.node.engines}\`, \`.nvmrc\` \`${state.node.nvmrc}\`, imagem \`${state.node.dockerBase}\``,
    `- Gerenciador: \`${state.packageManager}\``,
    `- Dependências: ${code(state.dependencies)}`,
    `- Dependências de desenvolvimento: ${code(state.devDependencies)}`,
    '',
    '## Scripts do package.json',
    code(state.scripts),
    '',
    '## Módulos (`src/modules/`)',
    ...state.modules.map(
      (m) =>
        `- \`${m.name}\`: ${m.publicApi.length === 0 ? 'sem public-api' : `public-api ${code(m.publicApi)}`}`,
    ),
    '',
    '## Testes',
    `${String(state.testFiles)} arquivos \`tests/**/*.test.ts\` versionados.`,
    '',
    '## ADRs que não valem, inteiros, como decisão vigente',
    ...notAccepted.map(adrLine),
    ...partial.map(adrLine),
    `Os outros ${String(whole)} ADRs aceitos valem inteiros como decisão; o código vale como presente.`,
    '',
  ].join('\n');
};

const readText = (file: string): string => (existsSync(file) ? readFileSync(file, 'utf8') : '');

const entriesOf = (record: Readonly<Record<string, string>> | undefined): readonly string[] =>
  Object.entries(record ?? {}).map(([name, version]) => `${name}@${version}`);

const readModules = (root: string): readonly ModuleEntry[] => {
  const modulesDir = path.join(root, 'src/modules');
  return readdirSync(modulesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
    .map((name) => {
      const apiDir = path.join(modulesDir, name, 'public-api');
      const publicApi = existsSync(apiDir)
        ? readdirSync(apiDir)
            .filter((f) => f.endsWith('.ts'))
            .sort()
        : [];
      return { name, publicApi };
    });
};

const readAdrs = (root: string): readonly AdrEntry[] => {
  const adrDir = path.join(root, 'handbook/architecture/adr');
  const files = readdirSync(adrDir)
    .filter((f) => ADR_FILE.test(f))
    .sort()
    .map((f) => ({ id: ADR_FILE.exec(f)?.[1] ?? f, text: readText(path.join(adrDir, f)) }));
  const replacers = new Map<string, readonly string[]>();
  for (const { id, text } of files) {
    for (const target of partiallySuperseded(text)) {
      replacers.set(target, [...(replacers.get(target) ?? []), id]);
    }
  }
  return files.map(({ id, text }) => ({
    id,
    title: TITLE_LINE.exec(text)?.[1]?.trim() ?? id,
    status: adrStatusOf(text),
    partiallyReplacedBy: replacers.get(id) ?? [],
  }));
};

const countTestFiles = (root: string): number =>
  execFileSync('git', ['ls-files', '--', 'tests/**/*.test.ts'], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter((l) => l.length > 0).length;

/**
 * Lê do disco e do git os fatos do repositório.
 *
 * @param root - Raiz do repositório.
 * @returns Os fatos, prontos para {@link renderRepoState}.
 */
export const readRepoState = (root: string): RepoState => {
  const pkg = JSON.parse(readText(path.join(root, 'package.json'))) as PackageJson;
  return {
    node: {
      engines: pkg.engines?.['node'] ?? '',
      nvmrc: readText(path.join(root, '.nvmrc')).trim(),
      dockerBase: DOCKER_BASE.exec(readText(path.join(root, 'Dockerfile')))?.[1] ?? '',
    },
    packageManager: (pkg.packageManager ?? '').replace(PACKAGE_MANAGER_HASH, ''),
    dependencies: entriesOf(pkg.dependencies),
    devDependencies: entriesOf(pkg.devDependencies),
    scripts: Object.keys(pkg.scripts ?? {}),
    modules: readModules(root),
    adrs: readAdrs(root),
    testFiles: countTestFiles(root),
  };
};

const isMain =
  process.argv[1] !== undefined && import.meta.filename === path.resolve(process.argv[1]);

if (isMain) {
  process.stdout.write(renderRepoState(readRepoState(path.resolve(import.meta.dirname, '../..'))));
}
