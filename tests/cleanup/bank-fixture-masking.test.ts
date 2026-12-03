import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { join } from 'node:path';

import { PROJECT_ROOT, walkFiles, readSource } from '../support/source-scan.ts';

/** Os convênios RESERVADOS para fixture. */
const MASKS: readonly string[] = ['000000', '999999'];

/** Só para mensagem: a máscara a sugerir quando alguém erra. */
const DEFAULT_MASK = '000000';

/** `PAG_` seguido de quatro ou mais dígitos: a forma do nome de arquivo da VAN. */
const CONVENIO_IN_FILE_NAME = /PAG_(\d{4,})/g;

type Hit = Readonly<{ file: string; line: number }>;

/** Ocorrências com dígitos fora dos reservados. */
const unmaskedHits = (relPath: string): readonly Hit[] => {
  const out: Hit[] = [];
  readSource(relPath)
    .split('\n')
    .forEach((line, i) => {
      for (const m of line.matchAll(CONVENIO_IN_FILE_NAME)) {
        if (m[1] !== undefined && !MASKS.includes(m[1])) out.push({ file: relPath, line: i + 1 });
      }
    });
  return out;
};

const SCANNED = ['src', 'tests'] as const;

/**
 * O próprio gate fica de fora: ele precisa escrever um convênio fora da máscara para PROVAR que o
 * detector morde, e se auto-varresse reprovaria a si mesmo.
 */
const SELF = 'tests/cleanup/bank-fixture-masking.test.ts';

const scan = (): readonly Hit[] =>
  SCANNED.flatMap((dir) =>
    walkFiles(join(PROJECT_ROOT, dir), { ext: '.ts' })
      .filter((f) => f !== SELF)
      .flatMap((f) => unmaskedHits(f)),
  );

describe('BANK-FIXTURE-MASKING — o convênio não entra versionado', () => {
  it('nenhum nome de arquivo da VAN carrega convênio fora da máscara', () => {
    const hits = scan();
    assert.deepEqual(
      hits.map((h) => `${h.file}:${h.line}`),
      [],
      'Convênio fora dos valores reservados, em arquivo versionado.\n' +
        `Use \`PAG_${DEFAULT_MASK}\` — a mesma máscara do van-agent — ou \`PAG_999999\` quando o caso\n` +
        'for "arquivo de OUTRO convênio". O número real identifica o contrato junto ao banco, e\n' +
        'este repositório é público. Locais (valor omitido de propósito):\n' +
        hits.map((h) => `  ${h.file}:${h.line}`).join('\n'),
    );
  });

  it('o padrão ainda encontra a forma que vigia (guarda contra verde vazio)', () => {
    assert.ok(
      CONVENIO_IN_FILE_NAME.test(`PAG_${DEFAULT_MASK}.11082026142605_000007.REM`),
      'o padrão não casa mais a forma do nome de arquivo da VAN',
    );
    CONVENIO_IN_FILE_NAME.lastIndex = 0;
  });

  it('o detector acusa um convênio fora dos reservados', () => {
    const sintetico = 'PAG_123456.11082026142605_000007.REM';
    const casou = [...sintetico.matchAll(CONVENIO_IN_FILE_NAME)].some(
      (m) => m[1] !== undefined && !MASKS.includes(m[1]),
    );
    assert.ok(casou, 'o detector deixou passar um convênio fora dos reservados');
  });

  it('o detector aceita os dois valores reservados', () => {
    for (const mask of MASKS) {
      const mascarado = `PAG_${mask}.11082026142605_000007.REM`;
      const casou = [...mascarado.matchAll(CONVENIO_IN_FILE_NAME)].some(
        (m) => m[1] !== undefined && !MASKS.includes(m[1]),
      );
      assert.ok(!casou, `o detector reprovou o valor reservado ${mask}`);
    }
  });
});
