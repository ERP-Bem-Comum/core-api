/** Identificador kebab-case de cada fato escrito à mão que o scanner acusa no harness. */
export type HarnessFactRule =
  | 'fact-version'
  | 'fact-count'
  | 'fact-date'
  | 'fact-line-reference'
  | 'fact-dead-path'
  | 'removed-artifact'
  | 'example-line-comment';

/** Um fato escrito à mão: a regra, a linha (1-based) e o trecho que casou. */
export type HarnessFactFinding = Readonly<{ rule: HarnessFactRule; line: number; match: string }>;

type Pattern = readonly [HarnessFactRule, RegExp];

const TOOLS = String.raw`Node(?:\.js)?|TypeScript|TS|pnpm|Fastify|Drizzle(?: ORM| Kit)?|drizzle-kit|drizzle-orm|Zod|mysql2|MySQL|oxlint|Nodemailer|Prettier|Docker|Compose|Hurl|Claude Code|tsgolint`;

const COUNTED = String.raw`arquivos?|testes?|suítes?|linhas?|ocorrências?|consumidores|use cases?|casos|jobs?|workers?|módulos|tabelas|rules|skills|agentes|hooks|ADRs|dependências|pacotes|chamadas|imports|rotas|sessões|descrições|migrations|schemas|scripts|commits|caracteres|segundos|minutos|tasks|processos|pastas|diretórios`;

const PROSE_PATTERNS: readonly Pattern[] = [
  ['fact-version', new RegExp(String.raw`\b(?:${TOOLS})\s+v?\d+(?:\.\d+|\.x)*\b`)],
  ['fact-version', /\bnode:\d+[\w.-]*/],
  ['fact-version', /[\w@/-]+@\^?\d+\.\d+(?:\.\d+)?/],
  ['fact-version', /\^\d+\.\d+\.\d+/],
  [
    'fact-count',
    new RegExp(
      String.raw`(?<![\w.:#-])~?\d+(?:\.\d+)?\s+(?:dos|de)\s+\d+\b|(?<![\w.:#-])~?\d+\s+(?:${COUNTED})\b`,
      'i',
    ),
  ],
  [
    'fact-date',
    /\b20\d\d-\d\d-\d\d\b|\b\d{1,2}\/\d{1,2}\/20\d\d\b|\bem \d{1,2}\/\d{2}\b|\bmedid[oa]s? em\b/i,
  ],
  ['fact-line-reference', /[\w-]\.(?:ts|md|pl|json|yaml|yml|sql)`?\)?:\d+/],
  [
    'removed-artifact',
    /\bETL\b|STATE\.(?:md|json)\b|REPORT\.md\b|\.pipeline\/|\bspec-kit\b|\bwaves?\b|\bW[0-3]\b/,
  ],
];

const REPO_PATH = /`((?:src|tests|scripts|\.claude|handbook|db|\.githooks)\/[^`\s]*)`/g;

const NOT_A_LITERAL_PATH = /[*<>{}…|$]|\.\.\.|^[^/]+\/$/;

const LINE_COMMENT_IN_CODE =
  /(^|[\s;{}(),])\/\/(?!\s*(?:oxlint-disable-next-line|eslint-disable-next-line|@ts-expect-error)\b)/;

const STRING_LITERAL = /'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g;

const TS_FENCE = /^\s*```(?:ts|typescript|tsx)\b/;

const FENCE = /^\s*```/;

const withoutInlineCode = (line: string): string =>
  line.replace(/\]\([^)]*\)/g, ']()').replace(/`[^`]*`/g, '``');

/** Diz se um caminho citado existe para o git: versionado, ou ignorado de propósito. */
export type KnownPath = (path: string) => boolean;

const HARNESS_DOC =
  /^(?:CLAUDE\.md|\.claude\/README\.md|\.claude\/(?:rules|agents)\/[^/]+\.md|\.claude\/skills\/.+\.md)$/;

const NORM_REFERENCE = /^\.claude\/skills\/cnab240-bradesco\/(?:referencias|dominios)\//;

/**
 * Diz se um caminho versionado é Markdown do harness sob o gate de fatos.
 *
 * @param path - Caminho relativo à raiz, em formato posix.
 * @returns `true` para `CLAUDE.md`, `.claude/README.md` e os `.md` de rules, agents e skills, menos a norma bancária da skill CNAB.
 * @see tests/cleanup/harness-facts.test.ts
 */
export const isHarnessDoc = (path: string): boolean =>
  HARNESS_DOC.test(path) && !NORM_REFERENCE.test(path);

const proseFindings = (
  line: string,
  lineNumber: number,
  isKnown: KnownPath,
): readonly HarnessFactFinding[] => {
  const prose = withoutInlineCode(line);
  const seen = new Set<HarnessFactRule>();
  const patternHits = PROSE_PATTERNS.flatMap(([rule, pattern]): readonly HarnessFactFinding[] => {
    if (seen.has(rule)) return [];
    const subject = rule === 'fact-line-reference' || rule === 'fact-version' ? line : prose;
    const hit = pattern.exec(subject);
    if (hit === null) return [];
    seen.add(rule);
    return [{ rule, line: lineNumber, match: hit[0] }];
  });
  const deadPaths = [...line.matchAll(REPO_PATH)]
    .map((m) => m[1] ?? '')
    .map((p) => p.replace(/[.,;:]+$/, ''))
    .filter((p) => !NOT_A_LITERAL_PATH.test(p) && !isKnown(p.replace(/\/$/, '')))
    .map((p): HarnessFactFinding => ({ rule: 'fact-dead-path', line: lineNumber, match: p }));
  return [...patternHits, ...deadPaths];
};

const frontmatterEnd = (lines: readonly string[]): number => {
  if (lines[0]?.trim() !== '---') return 0;
  const close = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
  return close === -1 ? 0 : close + 1;
};

/**
 * Fatos escritos à mão num Markdown do harness, na ordem do texto.
 *
 * @param text - Conteúdo do arquivo.
 * @param isKnown - Diz se um caminho citado entre crases existe para o git.
 * @returns Lista vazia quando o texto só tem regra e nenhum fato que envelhece.
 * @see tests/cleanup/harness-facts.test.ts
 */
export const scanHarnessFacts = (
  text: string,
  isKnown: KnownPath,
): readonly HarnessFactFinding[] => {
  const lines = text.split('\n');
  const out: HarnessFactFinding[] = [];
  let fence: 'none' | 'ts' | 'other' = 'none';
  for (let i = frontmatterEnd(lines); i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (FENCE.test(line)) {
      fence = fence !== 'none' ? 'none' : TS_FENCE.test(line) ? 'ts' : 'other';
      continue;
    }
    if (fence === 'ts') {
      const hit = LINE_COMMENT_IN_CODE.exec(line.replace(STRING_LITERAL, "''"));
      if (hit !== null) out.push({ rule: 'example-line-comment', line: i + 1, match: line.trim() });
    } else if (fence === 'none') {
      out.push(...proseFindings(line, i + 1, isKnown));
    }
  }
  return out;
};
