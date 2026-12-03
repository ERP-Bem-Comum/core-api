import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { readSource } from '../support/source-scan.ts';

/** Flag → por que o Node 24 a tornou redundante, na mensagem que quem for mexer vai ler. */
const REDUNDANT: Readonly<Record<string, string>> = {
  '--experimental-strip-types':
    'o stripping é default desde o Node 23.6 (o `--help` lista `--no-strip-types` como negação) e ' +
    'o repo não tem enum nem namespace',
  '--no-warnings':
    'sem o ExperimentalWarning do stripping não sobra aviso algum para silenciar — e a flag ' +
    'engoliria DeprecationWarning, que é como o Node anuncia o que quebra na próxima major',
};

/**
 * Onde a flag morava, além do manifesto. São os pontos que INVOCAM `node`; documentação fica de
 * fora porque `handbook/specs/` e `handbook/interviews/` são acervo datado, onde a citação da
 * flag é registro histórico e não instrução.
 *
 * O critério de entrada é EXECUTAR o runtime, não citá-lo: `block-npm.pl` e
 * `block-inline-interpreter.pl` falam de `node` e `pnpm` dezenas de vezes no texto de ajuda que
 * imprimem, e nenhuma dessas linhas invoca coisa alguma. Lista por menção acusaria justamente os
 * arquivos que explicam a norma — a mesma armadilha que o `codeLines` abaixo registra.
 *
 * ⚠️ A lista é mantida à mão, e o caso `todo ponto de invocação listado existe` só guarda contra
 * entrada MORTA — nada guarda contra entrada AUSENTE. Os três hooks de `.claude/hooks/` entraram
 * em 06/10 por terem sido encontrados numa revisão, não pelo gate.
 */
const INVOCATION_POINTS: readonly string[] = [
  'package.json',
  'Dockerfile',
  'Procfile',
  'compose.yaml',
  'scripts/ci/test-integration.ts',
  'scripts/e2e/_e2e-env.pl',
  'scripts/debug/run-http-with-e2e-env.pl',
  '.githooks/commit-msg',
  '.claude/hooks/pre-commit-tombstone.pl',
  '.claude/hooks/regen-inquiry-index.pl',
  '.claude/hooks/pre-commit-typecheck.pl',
  '.claude/hooks/stop-quality-gate.pl',
  '.claude/hooks/prettier-write.pl',
];

const scripts = (): Readonly<Record<string, string>> =>
  (JSON.parse(readSource('package.json')) as { scripts: Record<string, string> }).scripts;

/**
 * Linhas de CÓDIGO do arquivo — comentário fora.
 *
 * A distinção não é preciosismo: na primeira execução deste gate ampliado, `Dockerfile` e
 * `scripts/ci/test-integration.ts` foram acusados porque **documentam** a remoção das flags em
 * comentário. Um gate que varre por nome reprova justamente o arquivo que explica a norma — a
 * armadilha que `tests/support/source-scan.ts` registra no próprio docstring, e que este gate
 * repetiu por usar `includes` sobre o texto cru.
 *
 * Cobre as duas sintaxes dos pontos de invocação: `#` (Dockerfile, shell, Procfile, YAML) e `//`
 * (TypeScript). O `package.json` não tem comentário e passa inteiro, como deve.
 */
const codeLines = (path: string): readonly string[] =>
  readSource(path)
    .split('\n')
    .filter((line) => {
      const t = line.trimStart();
      return !t.startsWith('#') && !t.startsWith('//') && !t.startsWith('*');
    });

const usesFlag = (path: string, flag: string): boolean =>
  codeLines(path).some((line) => line.includes(flag));

describe('NODE-FLAGS — nenhum ponto de invocação passa flag que o Node 24 já dá', () => {
  for (const [flag, why] of Object.entries(REDUNDANT)) {
    it(`${flag} não aparece em ponto de invocação algum`, () => {
      const offenders = INVOCATION_POINTS.filter((path) => usesFlag(path, flag)).sort();
      assert.deepEqual(
        offenders,
        [],
        `${offenders.length} arquivo(s) passam \`${flag}\`: ${offenders.join(', ')}.\n` +
          `Redundante porque ${why}.`,
      );
    });
  }

  it('todo ponto de invocação listado existe', () => {
    const missing = INVOCATION_POINTS.filter((path) => {
      try {
        readSource(path);
        return false;
      } catch {
        return true;
      }
    });
    assert.deepEqual(
      missing,
      [],
      `caminho(s) na lista que não existem mais: ${missing.join(', ')}. Remover da lista ou ` +
        'corrigir o caminho — entrada morta faz o gate falhar por motivo errado.',
    );
  });

  it('há scripts invocando `node` para varrer', () => {
    const nodeScripts = Object.entries(scripts()).filter(([, b]) => b.startsWith('node '));
    assert.ok(
      nodeScripts.length > 0,
      'nenhum script do package.json começa com `node ` — ou o manifesto mudou de forma, ou a ' +
        'leitura falhou, e os casos acima passariam sem verificar nada.',
    );
  });
});
