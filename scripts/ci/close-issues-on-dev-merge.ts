import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * Verbos que DECLARAM fechamento.
 *
 */
const CLOSING_VERBS = [
  'fecha',
  'fecham',
  'fechando',
  'encerra',
  'closes',
  'close',
  'closed',
  'fixes',
  'fix',
  'fixed',
  'resolve',
  'resolves',
  'resolved',
] as const;

/** Artigo opcional entre o verbo e a referência. */
const ARTICLES = '(?:a|o|as|os|tamb[ée]m\\s+a)';

/** Uma referência: `**#123**`, `#123`, `a #123`. */
const ONE_REF = `(?:${ARTICLES}\\s+)?\\*{0,2}#\\d{1,5}\\b`;

/**
 * Cláusula de fechamento inteira, com a LISTA que compartilha o verbo.
 *
 */
const CLOSING_CLAUSE = new RegExp(
  `\\b(?:${CLOSING_VERBS.join('|')})\\s+(${ONE_REF}(?:\\s*(?:,|e|and)\\s*${ONE_REF})*)`,
  'giu',
);

const REF_NUMBER = /#(\d{1,5})\b/gu;

/**
 * Negação ADJACENTE ao verbo de fechamento.
 *
 */
const ADJACENT_NEGATION = /\b(?:n[ãa]o|nunca|jamais)\s+(?:\w+\s+)?$/iu;

/**
 * Remove do texto o que é CITAÇÃO, não declaração.
 *
 */
export function stripQuotations(text: string): string {
  return text
    .replace(/```[\s\S]*?```/gu, ' ')
    .replace(/`[^`\n]*`/gu, ' ')
    .replace(/^[ \t]*>.*$/gmu, ' ');
}

/**
 * Extrai os números de issue que o texto DECLARA fechar, em ordem crescente e sem repetição.
 *
 * @param text - título e corpo do PR, concatenados.
 */
export function extractClosingRefs(text: string): number[] {
  const refs = new Set<number>();
  const clean = stripQuotations(text);

  for (const match of clean.matchAll(CLOSING_CLAUSE)) {
    const clause = match[1];
    if (clause === undefined) continue;

    const before = clean.slice(0, match.index);
    if (ADJACENT_NEGATION.test(before)) continue;

    for (const ref of clause.matchAll(REF_NUMBER)) {
      const raw = ref[1];
      if (raw === undefined) continue;
      const parsed = Number.parseInt(raw, 10);
      if (Number.isSafeInteger(parsed) && parsed > 0) refs.add(parsed);
    }
  }

  return [...refs].sort((a, b) => a - b);
}

/** Corpo do comentário que acompanha o fechamento. */
export function closingComment(prNumber: string): string {
  return [
    `Integrada na \`dev\` pelo #${prNumber}.`,
    '',
    'A entrega em **produção** acontece na próxima release — é ela o ajuntamento que vai à `main`.',
    'Até lá, o código existe e está integrado, mas não está no ar.',
    '',
    'Fechada por `.github/workflows/close-issues-on-dev-merge.yml`.',
  ].join('\n');
}

/**
 * O que a API disse sobre a referência.
 *
 */
export type RefProbe =
  | Readonly<{ tag: 'issue'; state: string }>
  | Readonly<{ tag: 'pull-request' }>
  | Readonly<{ tag: 'not-found' }>
  | Readonly<{ tag: 'unreachable'; detail: string }>;

/**
 * Classifica a saída do `gh api` sobre uma referência.
 *
 */
export function classifyProbe(raw: string): RefProbe {
  const [state = '', kind = ''] = raw.trim().split('|');
  if (kind === 'pr') return { tag: 'pull-request' };
  if (state === '') return { tag: 'unreachable', detail: 'resposta sem campo state' };
  return { tag: 'issue', state: state.toUpperCase() };
}

/**
 * Decide, pela mensagem de erro do `gh`, se a falha é 404 (erro do autor) ou transporte (defeito).
 *
 */
export function isNotFound(message: string): boolean {
  return /\b404\b|not found/iu.test(message);
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.trim() === '') {
    process.stderr.write(`[close-issues] a variavel ${name} nao esta definida\n`);
    process.exit(1);
  }
  return value;
}

function probeRef(repo: string, id: string): RefProbe {
  try {
    const raw = execFileSync(
      'gh',
      [
        'api',
        `repos/${repo}/issues/${id}`,
        '-q',
        '.state + "|" + (if .pull_request then "pr" else "issue" end)',
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    return classifyProbe(raw);
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    return isNotFound(detail) ? { tag: 'not-found' } : { tag: 'unreachable', detail };
  }
}

function main(): void {
  const repo = requireEnv('REPO');
  const prNumber = requireEnv('PR_NUMBER');
  const text = `${process.env['PR_TITLE'] ?? ''}\n${process.env['PR_BODY'] ?? ''}`;

  const refs = extractClosingRefs(text);
  if (refs.length === 0) {
    process.stdout.write('Nenhuma issue declarada para fechamento neste PR.\n');
    return;
  }

  process.stdout.write(`Declaradas para fechamento: ${refs.map((n) => `#${n}`).join(', ')}\n`);
  const comment = closingComment(prNumber);
  let failed = 0;

  for (const number of refs) {
    const id = String(number);
    const probe = probeRef(repo, id);

    switch (probe.tag) {
      case 'not-found':
        process.stdout.write(`  #${id}: ignorada — não existe neste repositório\n`);
        continue;

      case 'pull-request':
        process.stdout.write(`  #${id}: ignorada — é um pull request, não uma issue\n`);
        continue;

      case 'unreachable':
        failed += 1;
        process.stderr.write(`  #${id}: FALHOU ao consultar — ${probe.detail}\n`);
        continue;

      case 'issue':
        if (probe.state !== 'OPEN') {
          process.stdout.write(`  #${id}: já estava ${probe.state.toLowerCase()}\n`);
          continue;
        }
        break;
    }

    try {
      execFileSync('gh', ['issue', 'close', id, '--repo', repo, '--comment', comment], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      process.stdout.write(`  #${id}: fechada\n`);
    } catch (cause) {
      failed += 1;
      process.stderr.write(`  #${id}: FALHOU ao fechar — ${String(cause)}\n`);
    }
  }

  if (failed > 0) process.exit(1);
}

if (process.argv[1] !== undefined && process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
