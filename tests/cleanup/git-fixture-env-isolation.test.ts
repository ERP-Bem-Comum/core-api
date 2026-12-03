import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { join } from 'node:path';

import { PROJECT_ROOT, readSource, walkFiles, isCommentLine } from '../support/source-scan.ts';

const INVOCATION = /\b(execFileSync|spawnSync|execFile|spawn)\(\s*'git'/g;

const REPO_ROOT_IDENTIFIERS = new Set(['PROJECT_ROOT', 'REPO_ROOT']);

type Invocation = Readonly<{
  file: string;
  line: number;
  block: string;
  /** `null` quando a chamada não declara `cwd` — herda o do processo, que é a raiz do repo. */
  cwd: string | null;
}>;

/**
 * O texto da chamada, do `(` de abertura até o `)` que o fecha.
 *
 * Conta parênteses ignorando o que está dentro de string, porque um `)` literal num argumento
 * (numa mensagem de erro, por exemplo) fecharia o bloco cedo e o gate leria metade da chamada —
 * classificando como "sem env" algo que tem env três linhas abaixo.
 */
const callBlock = (source: string, openIndex: number): string => {
  let depth = 0;
  let quote: string | null = null;
  for (let i = openIndex; i < source.length; i += 1) {
    const ch = source[i] ?? '';
    if (quote !== null) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') quote = ch;
    else if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return source.slice(openIndex, i + 1);
    }
  }
  return source.slice(openIndex);
};

/** O valor textual de `cwd:` — o identificador ou literal, sem o que vem depois da vírgula. */
const CWD_VALUE = /\bcwd:\s*([^,\n}]+)/;

/**
 * A propriedade `env` no objeto de opções — nas DUAS formas que JavaScript permite: `env: x` e o
 * shorthand `{ cwd, env }`.
 *
 * Exigir só `env:` foi o primeiro erro deste gate, e ele reprovou justamente o arquivo já
 * corrigido: `gate-blocker.test.ts` passa `{ cwd: dir, env }`. Um gate que acusa quem acertou é
 * desligado antes de pegar quem errou.
 *
 * O `[{,]` inicial exige que `env` comece uma propriedade, e é o que impede `process.env` (que
 * vem precedido de ponto) de ser lido como declaração de ambiente sanitizado.
 */
const ENV_PROPERTY = /[{,]\s*env\s*[:,}]/;

const invocationsIn = (file: string): readonly Invocation[] => {
  const source = readSource(file);
  const lines = source.split('\n');
  const out: Invocation[] = [];

  for (const match of source.matchAll(INVOCATION)) {
    const at = match.index;
    const line = source.slice(0, at).split('\n').length;
    if (isCommentLine(lines[line - 1] ?? '')) continue;

    const open = source.indexOf('(', at);
    const block = callBlock(source, open);
    const cwd = CWD_VALUE.exec(block)?.[1]?.trim() ?? null;
    out.push({ file, line, block, cwd });
  }

  return out;
};

/** Chamada contra um repositório que NÃO é este — a que precisa do ambiente sanitizado. */
const isFixture = (call: Invocation): boolean =>
  call.cwd !== null && !REPO_ROOT_IDENTIFIERS.has(call.cwd);

const allInvocations = (): readonly Invocation[] =>
  walkFiles(join(PROJECT_ROOT, 'tests'), { ext: '.ts' }).flatMap(invocationsIn);

describe('GIT-FIXTURE-ENV — todo `git` de fixture sanitiza o ambiente (#759)', () => {
  it('nenhuma invocação contra repositório de fixture herda o ambiente', () => {
    const offenders = allInvocations()
      .filter(isFixture)
      .filter((c) => !ENV_PROPERTY.test(c.block))
      .map((c) => `${c.file}:${String(c.line)} (cwd: ${c.cwd ?? '—'})`);

    assert.deepEqual(
      offenders,
      [],
      'invocação de `git` contra fixture sem `env` sanitizado — `cwd` NÃO isola dentro do ' +
        'pre-commit, porque `GIT_DIR` vence. Passe `env: gitFixtureEnv()` de ' +
        '`tests/support/git-fixture.ts`; se quem invoca o git é código de produção que herda o ' +
        'ambiente do processo, envolva a chamada em `withoutGitEnv(...)`:\n' +
        offenders.join('\n'),
    );
  });

  it('consulta ao próprio repositório continua livre de exigência de env', () => {
    const repoReads = allInvocations().filter((c) => !isFixture(c));

    assert.ok(
      repoReads.length > 0,
      'nenhuma consulta ao próprio repositório foi encontrada: ou a classificação inverteu, ou a ' +
        'varredura parou de enxergar os gates que usam `git ls-files`',
    );
    assert.ok(
      repoReads.some((c) => !ENV_PROPERTY.test(c.block)),
      'toda consulta ao próprio repositório passou a declarar `env` — o gate virou exigência ' +
        'universal e deixou de distinguir fixture de leitura legítima',
    );
  });

  it('a varredura enxerga as duas classes de invocação', () => {
    const all = allInvocations();

    assert.ok(all.length >= 8, `só ${String(all.length)} invocações de git: o padrão quebrou`);
    assert.ok(all.some(isFixture), 'nenhuma invocação classificada como fixture');
    assert.ok(
      all.some((c) => !isFixture(c)),
      'nenhuma invocação classificada como repo',
    );
  });

  it('lê a chamada inteira, inclusive multi-linha e com parêntese dentro de string', () => {
    const source = [
      "execFileSync('git', ['config', 'user.name', 'x (y)'], {",
      '  cwd: fixture,',
      '  env: gitFixtureEnv(),',
      '});',
    ].join('\n');
    const block = callBlock(source, source.indexOf('('));

    assert.ok(ENV_PROPERTY.test(block), 'o bloco terminou antes do `env`');
    assert.ok(block.trimEnd().endsWith(')'), 'o bloco não fechou no parêntese da chamada');
  });

  it('reconhece `env:` e o shorthand `env`, e não confunde com `process.env`', () => {
    assert.ok(ENV_PROPERTY.test('{ cwd: dir, env: gitFixtureEnv() }'), 'forma `env:`');
    assert.ok(ENV_PROPERTY.test('{ cwd: dir, env }'), 'shorthand no fim');
    assert.ok(ENV_PROPERTY.test('{ env, cwd: dir }'), 'shorthand no início');
    assert.equal(ENV_PROPERTY.test('{ cwd: dir, stdio: process.env }'), false, 'process.env');
  });
});
