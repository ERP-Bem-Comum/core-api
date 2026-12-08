import process from 'node:process';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { ASSISTED_BY_FORMAT } from './check-commit-trailers.ts';

export type MessageViolation =
  | { readonly kind: 'missing-assisted-by' }
  | { readonly kind: 'malformed-assisted-by'; readonly value: string };

export const parseTrailers = (message: string, key: string): readonly string[] => {
  const parsed = execFileSync('git', ['interpret-trailers', '--parse'], {
    input: message,
    encoding: 'utf8',
  });
  const prefix = `${key}:`;
  return parsed
    .split('\n')
    .filter((line) => line.toLowerCase().startsWith(prefix.toLowerCase()))
    .map((line) => line.slice(prefix.length).trim());
};

export const checkCommitMessage = (
  trailers: readonly string[],
  opts: { readonly requirePresence: boolean },
): readonly MessageViolation[] => {
  if (trailers.length === 0) {
    return opts.requirePresence ? [{ kind: 'missing-assisted-by' }] : [];
  }
  return trailers
    .filter((value) => !ASSISTED_BY_FORMAT.test(value))
    .map((value) => ({ kind: 'malformed-assisted-by', value }) as const);
};

const explain = (violations: readonly MessageViolation[]): string => {
  const lines = violations.map((v) =>
    v.kind === 'missing-assisted-by'
      ? '  • trailer `Assisted-by` ausente (ou fora de um bloco de trailers válido)'
      : `  • trailer mal formado: "${v.value}"`,
  );
  return [
    '❌ commit-msg: o trailer Assisted-by não passou (ADR-0054 §1).',
    '',
    ...lines,
    '',
    'Formato: Assisted-by: AGENT_NAME:MODEL_VERSION [ferramenta]',
    'Exemplo: Assisted-by: Claude-Code:claude-opus-5',
    '',
    '⚠️ O trailer precisa estar no ÚLTIMO parágrafo, separado do corpo por uma linha',
    '   em branco. Uma linha comum logo acima dele — como "Refs #123" — quebra o bloco,',
    '   e o git deixa de reconhecê-lo. Verifique com:',
    '',
    '     git interpret-trailers --parse < .git/COMMIT_EDITMSG',
    '',
    'A IA NUNCA assina Signed-off-by — só um humano certifica o DCO (ADR-0054 §2).',
    '',
    'Escape deliberado: git commit --no-verify',
  ].join('\n');
};

const main = (): void => {
  const [, , messagePath] = process.argv;
  if (messagePath === undefined) {
    process.stderr.write('uso: check-commit-message.ts <caminho-da-mensagem>\n');
    process.exit(2);
  }

  const message = readFileSync(messagePath, 'utf8');

  if (/^Merge /m.test(message.split('\n')[0] ?? '')) process.exit(0);

  const requirePresence = (process.env['CLAUDECODE'] ?? '') !== '';

  const violations = checkCommitMessage(parseTrailers(message, 'Assisted-by'), { requirePresence });
  if (violations.length === 0) process.exit(0);

  process.stderr.write(`${explain(violations)}\n`);
  process.exit(1);
};

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
