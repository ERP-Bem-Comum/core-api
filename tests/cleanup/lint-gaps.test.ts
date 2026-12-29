import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join, matchesGlob } from 'node:path';
import process from 'node:process';

import { GAP_RULES, findGaps, readLintConfig } from '../support/lint-gaps.ts';
import type { GapFinding } from '../support/lint-gaps.ts';
import { PROJECT_ROOT, readSource } from '../support/source-scan.ts';

/** Nomes fora do padrão por DECISÃO, cada um com o motivo. */
const NAMING_EXCEPTIONS: readonly Readonly<{ file: string; name: string; reason: string }>[] = [
  {
    file: 'src/shared/kernel/non-zero-money.ts',
    name: '__nonZeroMoney',
    reason: 'marcador de branded type — o duplo underscore evita colisão com propriedade real',
  },
  {
    file: 'src/shared/primitives/brand.ts',
    name: '__brand',
    reason: 'símbolo do branded type — o duplo underscore evita colisão com propriedade real',
  },
];

const TESTS_GLOB = 'tests/**/*.ts';

/** Diretórios fora do lint por decisão, também listados em `ignorePatterns` do `.oxlintrc.json`. */
const IGNORED_PREFIXES = ['tests/reports/'];

const trackedTs = (): readonly string[] =>
  execFileSync('git', ['ls-files', 'src', 'external', 'tests', 'scripts', 'db'], {
    cwd: PROJECT_ROOT,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((p) => p.endsWith('.ts') && !IGNORED_PREFIXES.some((d) => p.startsWith(d)));

const lintedFiles = (): ReadonlySet<string> =>
  new Set(
    execFileSync(process.execPath, ['lint', '--no-script', '--list-files'], {
      cwd: PROJECT_ROOT,
      encoding: 'utf8',
    }).split('\n'),
  );

const isException = (f: GapFinding): boolean =>
  NAMING_EXCEPTIONS.some((e) => e.file === f.file && f.detail.includes(`\`${e.name}\``));

const report = (xs: readonly GapFinding[]): string =>
  xs.map((f) => `${f.file}:${String(f.line)}  ${f.detail}`).join('\n');

describe('LINT-GAPS — class, casing e ordem de membros', () => {
  const tracked = trackedTs();
  const naming = findGaps(
    PROJECT_ROOT,
    tracked.filter((p) => !p.startsWith('tests/')),
    'naming-convention',
  );

  it('nenhuma classe no repositório', () => {
    const offenders = findGaps(PROJECT_ROOT, tracked, 'no-class');
    assert.deepEqual(offenders, [], `Classe encontrada:\n${report(offenders)}`);
  });

  it('nomes seguem a convenção (fora de tests/)', () => {
    const offenders = naming.filter((f) => !isException(f));
    assert.deepEqual(offenders, [], `Nome fora da convenção:\n${report(offenders)}`);
  });

  it('membros de interface e type literal na ordem padrão', () => {
    const offenders = findGaps(PROJECT_ROOT, tracked, 'member-ordering');
    assert.deepEqual(offenders, [], `Membro fora de ordem:\n${report(offenders)}`);
  });

  it('toda exceção de nome ainda é necessária (allowlist não apodrece)', () => {
    const stale = NAMING_EXCEPTIONS.filter(
      (e) => !naming.some((f) => f.file === e.file && f.detail.includes(`\`${e.name}\``)),
    );
    assert.deepEqual(stale, [], 'Exceção que não corresponde a nenhum achado — remover da lista');
  });

  it('as três regras estão ligadas no .oxlintrc.json, e só tests/ e as exceções desligam nomes', () => {
    const { rules, overrides } = readLintConfig();
    for (const rule of Object.values(GAP_RULES)) {
      const severity: unknown = [rules[rule]].flat()[0];
      assert.equal(severity, 'error', rule);
    }
    const relaxed = Object.fromEntries(
      Object.values(GAP_RULES).map((rule) => [
        rule,
        overrides.filter((o) => rule in o.rules).flatMap((o) => o.files),
      ]),
    );
    assert.deepEqual(relaxed, {
      [GAP_RULES['no-class']]: [],
      [GAP_RULES['member-ordering']]: [],
      [GAP_RULES['naming-convention']]: [...NAMING_EXCEPTIONS.map((e) => e.file), TESTS_GLOB],
    });
  });

  it('o git devolve fontes versionadas (guarda contra verde por lista vazia)', () => {
    assert.ok(tracked.length > 0, '`git ls-files` não devolveu `.ts` algum');
  });

  it('todo `.ts` versionado entra no `bun lint` (guarda contra verde por vacuidade)', () => {
    const linted = lintedFiles();
    const root = realpathSync(PROJECT_ROOT);
    assert.deepEqual(
      tracked.filter((p) => !linted.has(join(root, p))),
      [],
      'Arquivo versionado fora do lint. Tire-o de `ignorePatterns` no .oxlintrc.json, ou ' +
        'acrescente-o a IGNORED_PREFIXES com o motivo.',
    );
  });

  it('todo `.ts` versionado está sob um diretório do `include` do tsconfig.json', () => {
    const include = /"include"\s*:\s*\[([^\]]*)\]/.exec(readSource('tsconfig.json'))?.[1] ?? '';
    const globs = [...include.matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? '');
    assert.deepEqual(
      tracked.filter((p) => !globs.some((g) => matchesGlob(p, g))),
      [],
      'Arquivo versionado que a checagem de tipos não vê: acrescente o diretório ao `include`.',
    );
  });

  it('o `typescript` está em versão EXATA (ADR-0086 §2)', () => {
    const manifest = JSON.parse(readSource('package.json')) as {
      devDependencies?: Record<string, string>;
    };
    const spec = manifest.devDependencies?.['typescript'] ?? '(ausente)';
    assert.match(
      spec,
      /^\d+\.\d+\.\d+$/,
      `typescript declarado como "${spec}" — fixar a versão exata`,
    );
  });
});
