import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isOk } from '#src/shared/index.ts';
import {
  buildRemittanceFile,
  LINE_TERMINATOR,
} from '#src/modules/financial/adapters/cnab/remittance-file.ts';
import type { CedenteHeaderData } from '#src/modules/financial/adapters/cnab/multipag-records.ts';
import type { Payee } from '#src/modules/financial/adapters/cnab/multipag-segments.ts';
import { inspectRemittanceFile } from '#src/modules/financial/adapters/cnab/remittance-inspector.ts';

const CEDENTE: CedenteHeaderData = {
  bankCode: '237',
  documentType: '2',
  document: '12345678000199',
  convenio: '000000',
  agency: '1234',
  agencyDigit: '5',
  accountNumber: '567890',
  accountDigit: '1',
  accountAgencyDigit: '2',
  companyName: 'ASSOCIACAO BEM COMUM',
};

const payee = (n: number): Payee => ({
  name: `FORNECEDOR ${n}`,
  documentType: '2',
  document: `9876543200011${n}`,
  bankCode: '341',
  agency: '4321',
  agencyDigit: '0',
  accountNumber: `11223${n}`,
  accountDigit: '4',
});

const validFile = (count = 2): string => {
  const r = buildRemittanceFile({
    cedente: CEDENTE,
    bankName: 'BRADESCO',
    nsa: 7,
    generatedAt: new Date(Date.UTC(2026, 7, 10, 14, 5, 9)),
    payments: Array.from({ length: count }, (_, i) => ({
      route: 'transfer' as const,
      payee: payee(i + 1),
      paymentDate: new Date(Date.UTC(2026, 7, 12)),
      valueCents: (i + 1) * 1000,
    })),
  });
  assert.ok(isOk(r));
  return r.value.content;
};

const multiBatchFile = (): string => {
  const r = buildRemittanceFile({
    cedente: CEDENTE,
    bankName: 'BRADESCO',
    nsa: 7,
    generatedAt: new Date(Date.UTC(2026, 7, 10, 14, 5, 9)),
    payments: [
      {
        route: 'transfer' as const,
        payee: payee(1),
        paymentDate: new Date(Date.UTC(2026, 7, 12)),
        valueCents: 1000,
      },
      {
        route: 'billet' as const,
        barcode: '3419001'.padEnd(44, '7'),
        beneficiaryName: 'FORNECEDOR BOLETO',
        beneficiaryDocumentType: '2' as const,
        beneficiaryDocument: '98765432000111',
        dueDate: new Date(Date.UTC(2026, 7, 20)),
        paymentDate: new Date(Date.UTC(2026, 7, 12)),
        valueCents: 2500,
      },
    ],
  });
  assert.ok(isOk(r));
  return r.value.content;
};

const recordsOf = (content: string): readonly string[] => {
  const parts = content.split(LINE_TERMINATOR);
  return parts.at(-1) === '' ? parts.slice(0, -1) : parts;
};

const patch = (content: string, lineIndex: number, from: number, value: string): string => {
  const lines = content.split(LINE_TERMINATOR);
  const line = lines[lineIndex] ?? '';
  lines[lineIndex] = line.slice(0, from - 1) + value + line.slice(from - 1 + value.length);
  return lines.join(LINE_TERMINATOR);
};

const codes = (content: string): readonly string[] =>
  inspectRemittanceFile(content).map((d) => d.code);

describe('Inspetor de remessa — arquivo bem formado', () => {
  it('não acusa defeito algum no que o montador produz', () => {
    for (const count of [1, 2, 5]) {
      assert.deepEqual(inspectRemittanceFile(validFile(count)), []);
    }
  });
});

describe('Inspetor de remessa — o que o banco recusaria', () => {
  it('acusa linha fora das 240 posições', () => {
    const truncated = validFile()
      .split(LINE_TERMINATOR)
      .map((l, i) => (i === 2 ? l.slice(0, 200) : l))
      .join(LINE_TERMINATOR);

    assert.ok(codes(truncated).includes('line-length'));
  });

  it('acusa contagem de registros do arquivo que não bate com as linhas', () => {
    const file = validFile(2);
    const lines = recordsOf(file);
    const corrupted = patch(file, lines.length - 1, 24, '000099');

    assert.ok(codes(corrupted).includes('file-record-count-mismatch'));
  });

  it('acusa contagem de registros do lote que não bate', () => {
    const file = validFile(2);
    const lines = recordsOf(file);
    const corrupted = patch(file, lines.length - 2, 18, '000099');

    assert.ok(codes(corrupted).includes('batch-record-count-mismatch'));
  });

  it('acusa somatória do lote diferente da soma dos pagamentos', () => {
    const file = validFile(2);
    const lines = recordsOf(file);
    const corrupted = patch(file, lines.length - 2, 24, '000000000000999999');

    assert.ok(codes(corrupted).includes('batch-total-mismatch'));
  });

  it('acusa buraco na numeração sequencial dos detalhes', () => {
    const corrupted = patch(validFile(2), 3, 9, '00009');
    assert.ok(codes(corrupted).includes('detail-sequence-gap'));
  });

  it('acusa Segmento A sem o B correspondente', () => {
    const corrupted = patch(validFile(1), 3, 14, 'A');
    assert.ok(codes(corrupted).includes('segment-a-without-b'));
  });

  it('acusa tipo de registro desconhecido', () => {
    const corrupted = patch(validFile(1), 2, 8, '7');
    assert.ok(codes(corrupted).includes('unknown-record-type'));
  });

  it('acusa arquivo vazio em vez de dizer que está bem formado', () => {
    assert.ok(codes('').includes('empty-file'));
    assert.ok(codes('   ').includes('empty-file'));
  });
});

describe('Inspetor de remessa — reporta tudo, não só o primeiro', () => {
  it('acumula defeitos independentes numa única passada', () => {
    const file = validFile(2);
    const lines = recordsOf(file);
    const corrupted = patch(patch(file, lines.length - 1, 24, '000099'), 3, 9, '00009');

    const found = codes(corrupted);
    assert.ok(found.includes('file-record-count-mismatch'));
    assert.ok(found.includes('detail-sequence-gap'));
  });

  it('aponta a linha do defeito, 1-indexed', () => {
    const truncated = validFile()
      .split(LINE_TERMINATOR)
      .map((l, i) => (i === 2 ? l.slice(0, 200) : l))
      .join(LINE_TERMINATOR);

    const defect = inspectRemittanceFile(truncated).find((d) => d.code === 'line-length');
    assert.ok(defect !== undefined);
    assert.equal(defect.line, 3);
  });
});

describe('Inspetor — arquivo de vários lotes (#711, CA6)', () => {
  it('aprova o arquivo de dois lotes que a busca por posição reprovaria', () => {
    assert.deepEqual(codes(multiBatchFile()), []);
  });

  it('confere cada trailer contra o SEU lote, não contra o arquivo', () => {
    const file = multiBatchFile();
    const lines = recordsOf(file);

    const trailerIndex = lines.findIndex((l) => l.slice(7, 8) === '5');
    const corrupted = patch(file, trailerIndex, 24, '0'.repeat(17) + '9');

    const found = codes(corrupted);
    assert.deepEqual(found, ['batch-total-mismatch']);
  });

  it('acusa lote aberto que nunca fecha', () => {
    const file = multiBatchFile();
    const lines = recordsOf(file);
    const trailerIndex = lines.findIndex((l) => l.slice(7, 8) === '5');

    assert.ok(codes(patch(file, trailerIndex, 8, '3')).includes('missing-batch-trailer'));
  });

  it('acusa detalhe fora de qualquer lote', () => {
    const file = validFile(1);
    const lines = recordsOf(file);
    const corrupted = patch(file, 1, 8, '0');

    assert.ok(codes(corrupted).includes('detail-outside-batch'));
    assert.ok(lines.length > 0);
  });

  it('acusa segmento de detalhe que a varredura não conhece, em vez de somar zero calado', () => {
    const file = validFile(1);
    assert.ok(codes(patch(file, 2, 14, 'X')).includes('unknown-segment'));
  });

  it('acusa quantidade de lotes divergente no trailer do arquivo', () => {
    const file = multiBatchFile();
    const lines = recordsOf(file);
    const corrupted = patch(file, lines.length - 1, 18, '000009');

    assert.ok(codes(corrupted).includes('file-batch-count-mismatch'));
  });

  it('acusa caractere não-ASCII e diz em que posição está', () => {
    const found = inspectRemittanceFile(patch(validFile(1), 2, 44, 'JOSÉ')).filter(
      (d) => d.code === 'non-ascii-character',
    );

    assert.equal(found.length, 1);
    assert.match(found[0]?.detail ?? '', /posição 47/);
  });

  it('acusa minúscula e diz em que posição está', () => {
    const found = inspectRemittanceFile(patch(validFile(1), 2, 44, 'jose')).filter(
      (d) => d.code === 'lowercase-character',
    );

    assert.equal(found.length, 1);
    assert.match(found[0]?.detail ?? '', /posição 44/);
  });

  const pixFile = (pixKey: string): string => {
    const r = buildRemittanceFile({
      cedente: CEDENTE,
      bankName: 'BRADESCO',
      nsa: 7,
      generatedAt: new Date(Date.UTC(2026, 7, 10, 14, 5, 9)),
      payments: [
        {
          route: 'pix' as const,
          payee: { name: 'FORNECEDOR PIX', documentType: '2', document: '98765432000111' },
          pixKey,
          pixKeyType: 'random-key',
          paymentDate: new Date(Date.UTC(2026, 7, 12)),
          valueCents: 1000,
        },
      ],
    });
    assert.ok(isOk(r));
    return r.value.content;
  };

  it('não acusa minúscula na chave do Segmento B Pix (128-226), que vai como foi cadastrada', () => {
    assert.ok(
      !codes(pixFile('1a2b3c4d-0000-4000-8000-00000000abcd')).includes('lowercase-character'),
    );
  });

  it('acusa minúscula no Segmento B Pix fora da chave', () => {
    const file = pixFile('00000000-0000-4000-8000-000000000000');
    assert.ok(codes(patch(file, 3, 68, 'abc')).includes('lowercase-character'));
  });

  it('acusa minúscula nas posições 128-226 de Segmento B que não é Pix', () => {
    assert.ok(codes(patch(validFile(1), 3, 128, 'abc')).includes('lowercase-character'));
  });

  it('não acusa ASCII nem caixa no arquivo bem formado', () => {
    const found = codes(validFile(2));

    assert.ok(!found.includes('non-ascii-character'));
    assert.ok(!found.includes('lowercase-character'));
  });

  it('REGISTRO-RÉGUA: cada campo com valor distinto, porque registro zerado não prova alinhamento', () => {
    const file = buildRemittanceFile({
      cedente: { ...CEDENTE, agency: '1111', agencyDigit: '2', accountNumber: '333333' },
      bankName: 'BRADESCO',
      nsa: 7,
      generatedAt: new Date(Date.UTC(2026, 7, 10, 14, 5, 9)),
      payments: [
        {
          route: 'transfer' as const,
          payee: {
            ...payee(1),
            agency: '4444',
            agencyDigit: '5',
            accountNumber: '666666',
            accountDigit: '7',
          },
          paymentDate: new Date(Date.UTC(2026, 7, 12)),
          valueCents: 123456,
        },
      ],
    });
    assert.ok(isOk(file));

    const segmentA = recordsOf(file.value.content)[2] ?? '';
    const at = (from: number, to: number): string => segmentA.slice(from - 1, to);

    assert.equal(at(24, 28), '04444', 'agência do favorecido, 024-028');
    assert.equal(at(29, 29), '5', 'DV da agência, 029 — a posição que o G059 AM cobra');
    assert.equal(at(30, 41), '000000666666', 'conta do favorecido, 030-041');
    assert.equal(at(42, 42), '7', 'DV da conta, 042');

    assert.equal(at(120, 134), '000000000123456', 'valor do pagamento, 120-134');

    assert.deepEqual(inspectRemittanceFile(file.value.content), []);
  });
});

describe('Inspetor — o boleto exige o par J + J-52 (#891, CA4)', () => {
  const columnsOf = (line: string, from: number, to: number): string => line.slice(from - 1, to);

  const isSegmentJ52 = (line: string): boolean =>
    columnsOf(line, 8, 8) === '3' &&
    columnsOf(line, 14, 14) === 'J' &&
    columnsOf(line, 18, 19) === '52' &&
    !/^\d{44}$/.test(columnsOf(line, 18, 61)) &&
    !/^\d$/.test(columnsOf(line, 15, 15));

  const billetFile = (issuerBank = '341'): string => {
    const r = buildRemittanceFile({
      cedente: CEDENTE,
      bankName: 'BRADESCO',
      nsa: 7,
      generatedAt: new Date(Date.UTC(2026, 7, 10, 14, 5, 9)),
      payments: [
        {
          route: 'billet' as const,
          barcode: `${issuerBank}9001`.padEnd(44, '7'),
          beneficiaryName: 'FORNECEDOR BOLETO',
          beneficiaryDocumentType: '2' as const,
          beneficiaryDocument: '98765432000111',
          dueDate: new Date(Date.UTC(2026, 7, 20)),
          paymentDate: new Date(Date.UTC(2026, 7, 12)),
          valueCents: 2500,
        },
      ],
    });
    assert.ok(isOk(r));
    return r.value.content;
  };

  const withoutSegmentJ52 = (content: string): string => {
    const records = recordsOf(content);
    const index = records.findIndex(isSegmentJ52);
    assert.notEqual(
      index,
      -1,
      'a fixture precisa conter um J-52 para que removê-lo signifique algo',
    );

    const kept = records.filter((_, i) => i !== index);
    const rebuilt = kept.map((l) => `${l}${LINE_TERMINATOR}`).join('');

    const batchTrailer = kept.findIndex((l) => columnsOf(l, 8, 8) === '5');
    const fileTrailer = kept.findIndex((l) => columnsOf(l, 8, 8) === '9');

    const repaired = patch(rebuilt, batchTrailer, 18, String(kept.length - 2).padStart(6, '0'));
    return patch(repaired, fileTrailer, 24, String(kept.length).padStart(6, '0'));
  };

  it('não acusa nada no arquivo de boleto que o montador emite hoje', () => {
    assert.deepEqual(inspectRemittanceFile(billetFile()), []);
  });

  it('acusa segment-j-without-j52 quando o complemento falta, com os totais fechando', () => {
    const mutilated = withoutSegmentJ52(billetFile());

    assert.deepEqual(codes(mutilated), ['segment-j-without-j52']);

    const [defect] = inspectRemittanceFile(mutilated);
    assert.equal(defect?.line, 3);
  });

  it('acusa o J seguido de outro J, que é o par quebrado no meio do lote', () => {
    const records = recordsOf(billetFile());
    const j = records.findIndex((l) => columnsOf(l, 8, 8) === '3' && !isSegmentJ52(l));
    const swapped = records
      .map((l) => (isSegmentJ52(l) ? (records[j] ?? '') : l))
      .map((l) => `${l}${LINE_TERMINATOR}`)
      .join('');

    assert.ok(
      codes(swapped).includes('segment-j-without-j52'),
      'dois J seguidos são dois pagamentos, e o primeiro ficou sem complemento',
    );
  });

  it('não exige J-52 de arquivo sem boleto algum', () => {
    assert.deepEqual(inspectRemittanceFile(validFile(2)), []);
  });

  it('não confunde boleto de banco 52x com o complemento J-52', () => {
    assert.deepEqual(inspectRemittanceFile(billetFile('341')), []);

    assert.deepEqual(
      inspectRemittanceFile(billetFile('520')),
      [],
      'boleto de banco 52x é pagamento legítimo — o valor dele tem de entrar na somatória do lote',
    );
  });
});
