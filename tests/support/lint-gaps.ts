import { runLint } from './lint-facts.ts';
import type { LintDiagnostic } from './lint-facts.ts';
import { readSource } from './source-scan.ts';

/** As três regras de estilo que este gate confere, pelo nome delas no `.oxlintrc.json`. */
export const GAP_RULES = {
  'no-class': 'eslint/no-restricted-syntax',
  'member-ordering': 'typescript/member-ordering',
  'naming-convention': 'typescript/naming-convention',
} as const;

export type GapRule = keyof typeof GAP_RULES;

/** Um achado: a regra violada, o arquivo, a linha e a mensagem do linter. */
export type GapFinding = Readonly<{ rule: GapRule; file: string; line: number; detail: string }>;

type LintConfig = Readonly<{
  rules: Readonly<Record<string, unknown>>;
  overrides: readonly Readonly<{
    files: readonly string[];
    rules: Readonly<Record<string, unknown>>;
  }>[];
}>;

/** Conteúdo do `.oxlintrc.json` do repositório. */
export const readLintConfig = (): LintConfig =>
  JSON.parse(readSource('.oxlintrc.json')) as LintConfig;

const codeOf = (rule: GapRule): string => {
  const [plugin = '', name = ''] = GAP_RULES[rule].split('/');
  return `${plugin}(${name})`;
};

const located =
  (rule: GapRule) =>
  (d: LintDiagnostic): GapFinding => ({
    rule,
    file: d.filename,
    line: d.labels[0]?.span.line ?? 0,
    detail: d.message,
  });

/**
 * Roda uma das regras com as opções do `.oxlintrc.json`, sem as exceções por arquivo dele.
 * @param root - Diretório absoluto ao qual os caminhos são relativos.
 * @param relPaths - Arquivos a verificar.
 * @param rule - A regra.
 * @returns Os achados da regra.
 * @throws Quando o linter acusa algo além da regra, como erro de sintaxe.
 */
export const findGaps = (
  root: string,
  relPaths: readonly string[],
  rule: GapRule,
): readonly GapFinding[] => {
  const name = GAP_RULES[rule];
  const diagnostics = runLint(root, relPaths, {
    plugins: ['typescript'],
    categories: { correctness: 'off' },
    rules: { [name]: readLintConfig().rules[name] },
  });
  const other = diagnostics.find((d) => d.code !== codeOf(rule));
  if (other !== undefined) throw new Error(`${other.filename}: ${other.message}`);
  return diagnostics.map(located(rule));
};
