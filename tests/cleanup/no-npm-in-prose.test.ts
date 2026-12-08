import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const PROJECT_ROOT = resolve(import.meta.dirname, '..', '..');

const git = (...args: readonly string[]): readonly string[] =>
  execFileSync('git', ['-C', PROJECT_ROOT, ...args], { encoding: 'utf-8' })
    .split('\n')
    .filter((l) => l.length > 0);

/** Fora do escopo, todos pela mesma razão — são REGISTRO, não instrução. */
const ARCHIVAL = ['handbook/', 'tests/bdd/', 'tests/reports/'];
const INSTRUCTIVE = git('ls-files', '*.md').filter(
  (p) => !ARCHIVAL.some((a) => p.startsWith(a)) && p !== 'CHANGELOG.md',
);

/** Mesma isenção do `inventory-counts.test.ts`: data explícita junto marca registro, não instrução. */
const DATED = /\b(\d{1,2}\/\d{1,2}(\/\d{2,4})?|\d{4}-\d{2}-\d{2})\b/u;

/** Forma imperativa: o que um leitor copia e cola. */
const IMPERATIVE = /\bnpm\s+(install|i|ci|run|test|exec|publish|audit|update|add)\b|\bnpx\s+\S/giu;
/** Cópia SEM a flag `g` para as asserções de guarda. */
const IMPERATIVE_ONCE = new RegExp(IMPERATIVE.source, 'iu');

/** `pnpm` na MESMA LINHA isenta. */
const OFFERS_PNPM = /\bpnpm\b/iu;

interface Hit {
  readonly where: string;
  readonly what: string;
}

const npmInProse = (file: string): readonly Hit[] =>
  readFileSync(resolve(PROJECT_ROOT, file), 'utf-8')
    .split('\n')
    .flatMap((text, i) =>
      OFFERS_PNPM.test(text) || DATED.test(text)
        ? []
        : [...text.matchAll(IMPERATIVE)].map((m) => ({
            where: `${file}:${i + 1}`,
            what: m[0].trim(),
          })),
    );

describe('NO-NPM-IN-PROSE — a doc que instrui não ensina npm', () => {
  it('nenhum comando npm imperativo na doc versionada fora do acervo', () => {
    const hits = INSTRUCTIVE.flatMap(npmInProse)
      .map((h) => `${h.where} escreve "${h.what}"`)
      .sort();

    assert.deepEqual(
      hits,
      [],
      'doc instrutiva ensina `npm` — o hook barra a execução, e o texto passa direto para o leitor. ' +
        'Use `pnpm` (ADR-0029). Se a menção for histórica, ela pertence ao `handbook/`:\n' +
        hits.join('\n'),
    );
  });

  it('a varredura enxerga a doc instrutiva (guarda contra verde por vacuidade)', () => {
    assert.ok(
      INSTRUCTIVE.length >= 20,
      `só ${INSTRUCTIVE.length} arquivos instrutivos lidos — o \`git ls-files\` falhou e a asserção ` +
        'acima passaria sobre nada',
    );
    assert.ok(
      IMPERATIVE_ONCE.test('npm install'),
      'o padrão parou de casar a forma que ele existe para pegar',
    );
    assert.ok(
      !IMPERATIVE_ONCE.test('registry.npmjs.org e o pacote npm-run-all'),
      'o padrão casa nome de registry ou de pacote — uso e menção confundidos',
    );
  });
});
