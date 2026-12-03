import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { PROJECT_ROOT } from '../support/source-scan.ts';

const REFS = join(PROJECT_ROOT, '.claude/skills/cnab240-bradesco/referencias');
const INDEX_FILE = '00-indice-campos.md';

/** `| \`G029\` | Forma de Lançamento | 100 |` → G029 → 100. Serve para campos E ocorrências G059. */
const readIndex = (): ReadonlyMap<string, number> => {
  const map = new Map<string, number>();
  for (const line of readFileSync(join(REFS, INDEX_FILE), 'utf8').split('\n')) {
    const m = /^\|\s*`([A-Z0-9]{2,4})`\s*\|[^|]*\|\s*(\d{1,3})\s*\|/.exec(line);
    if (m?.[1] !== undefined && m[2] !== undefined) map.set(m[1], Number(m[2]));
  }
  return map;
};

const JUSTIFIED = new Map<string, string>([
  ['G021@15', 'tabela-delta do header de arquivo, onde vive a regra do arquivo separado'],
  ['G029@101', 'nota (2) do G029, que continua na página seguinte à definição'],
  ['G059@107', 'ocorrências AG/AM/AK/AQ, na segunda página da tabela G059'],
  ['G059@111', 'ocorrências HB/HC/HD, adiante na mesma tabela'],
  ['P001@101', 'citado na linha da nota (2) do G029, cuja página é a 101'],
  ['G059@95', 'linha que cita G009 (p. 95) e menciona G059 de passagem'],
]);

const codeRe = /\b([A-Z]\d{3})\b/g;
const pageRe = /(?:p[áa]g\.|p\.)\s*(\d{1,3})/gi;

type Offender = Readonly<{
  where: string;
  code: string;
  cited: readonly number[];
  expected: number;
}>;

const offenders = (): readonly Offender[] => {
  const index = readIndex();
  const found: Offender[] = [];

  for (const file of readdirSync(REFS).filter((f) => f.endsWith('.md') && f !== INDEX_FILE)) {
    readFileSync(join(REFS, file), 'utf8')
      .split('\n')
      .forEach((line, i) => {
        const pages = [...line.matchAll(pageRe)].map((m) => Number(m[1]));
        if (pages.length === 0) return;

        for (const [, raw] of line.matchAll(codeRe)) {
          const code = raw ?? '';
          const expected = index.get(code);
          if (expected === undefined) continue;
          if (pages.includes(expected)) continue;
          if (pages.some((p) => JUSTIFIED.has(`${code}@${String(p)}`))) continue;

          found.push({ where: `${file}:${String(i + 1)}`, code, cited: pages, expected });
        }
      });
  }
  return found;
};

describe('CNAB-REFS — a página citada é a desta edição do manual (#924)', () => {
  it('o índice derivado do PDF foi lido, e não está vazio', () => {
    const index = readIndex();
    assert.ok(index.size > 100, `índice com ${String(index.size)} entradas — esperado > 100`);
    assert.equal(index.get('G029'), 100, 'âncora conhecida: G029 na p. 100 da Versão 08');
    assert.equal(index.get('G059'), 106, 'âncora conhecida: G059 na p. 106 da Versão 08');
  });

  it('nenhuma referência cita página de outra edição', () => {
    const bad = offenders();
    assert.deepEqual(
      bad.map((o) => `${o.where} ${o.code}: citada ${o.cited.join('/')}, índice diz ${o.expected}`),
      [],
      'página de outra edição — reancorar contra o PDF, NUNCA ajustar por offset (o deslocamento varia por seção)',
    );
  });

  it('toda exceção justificada ainda é usada — allowlist morta anistia o arquivo inteiro', () => {
    const index = readIndex();
    const unused = [...JUSTIFIED.keys()].filter((key) => {
      const [code, page] = key.split('@');
      if (code === undefined || page === undefined) return true;
      if (!index.has(code)) return true;
      return !readdirSync(REFS)
        .filter((f) => f.endsWith('.md') && f !== INDEX_FILE)
        .some((f) =>
          readFileSync(join(REFS, f), 'utf8')
            .split('\n')
            .some(
              (l) =>
                new RegExp(`\\b${code}\\b`).test(l) &&
                new RegExp(`p[áa]g?\\.\\s*${page}\\b`).test(l),
            ),
        );
    });
    assert.deepEqual(unused, [], 'exceção que não casa com citação alguma — remover');
  });
});
