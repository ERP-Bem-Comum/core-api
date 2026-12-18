import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk } from '#src/shared/index.ts';
import { inscriptionType } from '#src/modules/financial/domain/payout/inscription.ts';
import { inspectRemittanceFile } from '#src/modules/financial/adapters/cnab/remittance-inspector.ts';
import type { CedenteHeaderData } from '#src/modules/financial/adapters/cnab/multipag-records.ts';
import type { Payee } from '#src/modules/financial/adapters/cnab/multipag-segments.ts';
import {
  buildRemittanceFile,
  LINE_TERMINATOR,
  planRemittanceFiles,
  type RemittancePayment,
} from '#src/modules/financial/adapters/cnab/remittance-file.ts';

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

const payee = (n: number, bankCode = '341'): Payee => ({
  name: `FORNECEDOR ${n}`,
  documentType: '2',
  document: `9876543200011${n}`,
  bankCode,
  agency: '4321',
  agencyDigit: '0',
  accountNumber: `11223${n}`,
  accountDigit: '4',
});

const PAYMENT_DATE = new Date(Date.UTC(2026, 7, 12));

const payment = (n: number, valueCents: number, payeeBank = '341'): RemittancePayment => ({
  route: 'transfer',
  payee: payee(n, payeeBank),
  paymentDate: PAYMENT_DATE,
  valueCents,
});

const barcodeOf = (issuerBank: string, n: number): string =>
  `${issuerBank}9${String(n).padStart(3, '0')}`.padEnd(44, '7');

const billet = (n: number, valueCents: number, issuerBank = '341'): RemittancePayment => ({
  route: 'billet',
  barcode: barcodeOf(issuerBank, n),
  beneficiaryName: `FORNECEDOR ${n}`,
  beneficiaryDocumentType: '2',
  beneficiaryDocument: `9876543200011${n}`,
  dueDate: new Date(Date.UTC(2026, 7, 20)),
  paymentDate: PAYMENT_DATE,
  valueCents,
});

const base = {
  cedente: CEDENTE,
  bankName: 'BRADESCO',
  nsa: 7,
  generatedAt: new Date(Date.UTC(2026, 7, 10, 14, 5, 9)),
};

const at = (line: string, from: number, to: number): string => line.slice(from - 1, to);

const build = (payments: readonly RemittancePayment[]) => {
  const r = buildRemittanceFile({ ...base, payments });
  assert.ok(isOk(r), `esperava ok, veio ${isErr(r) ? r.error : '?'}`);
  return r.value;
};

const linesOf = (content: string): readonly string[] => {
  const parts = content.split(LINE_TERMINATOR);
  return parts.at(-1) === '' ? parts.slice(0, -1) : parts;
};

const launchFormOf = (line: string): string => at(line, 12, 13);
const clearingOf = (line: string): string => at(line, 18, 20);
const payeeBankOf = (line: string): string => at(line, 21, 23);
const tedPurposeOf = (line: string): string => at(line, 220, 224);

const isSegmentA = (line: string): boolean => at(line, 8, 8) === '3' && at(line, 14, 14) === 'A';

const batchDetailsOf = (content: string): readonly (readonly string[])[] => {
  const batches: string[][] = [];
  for (const line of linesOf(content)) {
    const type = at(line, 8, 8);
    if (type === '1') batches.push([]);
    else if (type === '3') batches[batches.length - 1]?.push(line);
  }
  return batches;
};

describe('Remessa Multipag — estrutura do arquivo', () => {
  it('um pagamento produz 6 linhas: envelope de arquivo, de lote e o par A+B', () => {
    const file = build([payment(1, 1000)]);
    const lines = linesOf(file.content);

    assert.equal(lines.length, 6);
    assert.equal(at(lines[0] ?? '', 8, 8), '0');
    assert.equal(at(lines[1] ?? '', 8, 8), '1');
    assert.equal(at(lines[2] ?? '', 14, 14), 'A');
    assert.equal(at(lines[3] ?? '', 14, 14), 'B');
    assert.equal(at(lines[4] ?? '', 8, 8), '5');
    assert.equal(at(lines[5] ?? '', 8, 8), '9');
  });

  it('toda linha tem 240 posições, sem exceção', () => {
    const file = build([payment(1, 1000), payment(2, 2000), payment(3, 3000)]);
    assert.ok(linesOf(file.content).every((l) => l.length === 240));
  });

  it('numera os detalhes em sequência dentro do lote, a partir de 1', () => {
    const file = build([payment(1, 1000), payment(2, 2000)]);
    const lines = linesOf(file.content);

    assert.equal(at(lines[2] ?? '', 9, 13), '00001');
    assert.equal(at(lines[3] ?? '', 9, 13), '00002');
    assert.equal(at(lines[4] ?? '', 9, 13), '00003');
    assert.equal(at(lines[5] ?? '', 9, 13), '00004');
  });
});

describe('Remessa Multipag — os totais são DERIVADOS, não informados', () => {
  it('a quantidade de registros do trailer de arquivo bate com as linhas emitidas', () => {
    for (const count of [1, 2, 5]) {
      const file = build(Array.from({ length: count }, (_, i) => payment(i + 1, 100)));
      const lines = linesOf(file.content);
      const trailer = lines[lines.length - 1] ?? '';

      assert.equal(Number(at(trailer, 24, 29)), lines.length);
      assert.equal(file.lineCount, lines.length);
    }
  });

  it('a quantidade de registros do trailer de LOTE conta o próprio envelope do lote', () => {
    const file = build([payment(1, 100), payment(2, 200)]);
    const lines = linesOf(file.content);
    const batchTrailerLine = lines[lines.length - 2] ?? '';

    assert.equal(Number(at(batchTrailerLine, 18, 23)), 6);
  });

  it('a somatória do trailer de lote bate com a soma dos pagamentos', () => {
    const file = build([payment(1, 12345), payment(2, 6789), payment(3, 1)]);
    const lines = linesOf(file.content);
    const batchTrailerLine = lines[lines.length - 2] ?? '';

    assert.equal(Number(at(batchTrailerLine, 24, 41)), 12345 + 6789 + 1);
    assert.equal(file.totalCents, 19135);
  });

  it('declara um lote quando há uma forma só', () => {
    const file = build([payment(1, 100)]);
    const lines = linesOf(file.content);
    assert.equal(Number(at(lines[lines.length - 1] ?? '', 18, 23)), 1);
  });
});

describe('Remessa Multipag — um lote por forma de lançamento (#711)', () => {
  it('separa transferência e boleto em lotes próprios, cada um com header e trailer', () => {
    const file = build([payment(1, 1000), billet(2, 2000)]);
    const lines = linesOf(file.content);
    const types = lines.map((l) => at(l, 8, 8)).join('');

    assert.equal(types, '0133513359');
    assert.equal(file.batchCount, 2);
  });

  it('numera os lotes a partir de 1, e todo registro repete o número do seu lote', () => {
    const lines = linesOf(build([payment(1, 1000), billet(2, 2000)]).content);
    const batchOf = (line: string): string => at(line, 4, 7);

    assert.equal(batchOf(lines[1] ?? ''), '0001');
    assert.equal(batchOf(lines[2] ?? ''), '0001');
    assert.equal(batchOf(lines[3] ?? ''), '0001');
    assert.equal(batchOf(lines[4] ?? ''), '0001');
    assert.equal(batchOf(lines[5] ?? ''), '0002');
    assert.equal(batchOf(lines[6] ?? ''), '0002');
    assert.equal(batchOf(lines[7] ?? ''), '0002');
    assert.equal(batchOf(lines[8] ?? ''), '0002');
  });

  it('o sequencial do detalhe reinicia em 1 a cada lote', () => {
    const lines = linesOf(build([payment(1, 1000), payment(2, 1000), billet(3, 2000)]).content);

    assert.equal(at(lines[2] ?? '', 9, 13), '00001');
    assert.equal(at(lines[5] ?? '', 9, 13), '00004');
    assert.equal(at(lines[8] ?? '', 9, 13), '00001');
  });

  it('cada trailer de lote conta e soma APENAS o seu lote', () => {
    const lines = linesOf(build([payment(1, 1500), billet(2, 700), billet(3, 300)]).content);
    const transferTrailer = lines[4] ?? '';
    const billetTrailer = lines[lines.length - 2] ?? '';

    assert.equal(Number(at(transferTrailer, 18, 23)), 4);
    assert.equal(Number(at(transferTrailer, 24, 41)), 1500);

    assert.equal(Number(at(billetTrailer, 18, 23)), 6);
    assert.equal(Number(at(billetTrailer, 24, 41)), 1000);
  });

  it('o trailer do arquivo declara a quantidade real de lotes, não 1', () => {
    const lines = linesOf(build([payment(1, 100), billet(2, 200)]).content);
    assert.equal(Number(at(lines[lines.length - 1] ?? '', 18, 23)), 2);
  });

  it('boletos do mesmo banco emissor ficam no mesmo lote, ainda que intercalados na seleção', () => {
    const file = build([billet(1, 100), payment(2, 200), billet(3, 300)]);

    assert.equal(file.batchCount, 2);
  });

  it('ordena os lotes pela primeira aparição da forma na seleção', () => {
    const billetFirst = linesOf(build([billet(1, 100), payment(2, 200)]).content);
    assert.equal(at(billetFirst[2] ?? '', 14, 14), 'J');

    const transferFirst = linesOf(build([payment(1, 100), billet(2, 200)]).content);
    assert.equal(at(transferFirst[2] ?? '', 14, 14), 'A');
  });

  it('boleto do próprio banco e de outro banco não dividem lote', () => {
    const file = build([billet(1, 100, '237'), billet(2, 200, '341')]);
    assert.equal(file.batchCount, 2);
  });
});

describe('Remessa Multipag — crédito em conta e câmara, pelo banco do favorecido (#751)', () => {
  it('favorecido no banco do cedente sai como crédito em conta, com a câmara zerada', () => {
    const lines = linesOf(build([payment(1, 1000, CEDENTE.bankCode)]).content);

    assert.equal(launchFormOf(lines[1] ?? ''), '01');
    assert.equal(clearingOf(lines[2] ?? ''), '000');
  });

  it('favorecido de outra instituição mantém transferência interbancária e a câmara dela', () => {
    const lines = linesOf(build([payment(1, 1000, '341')]).content);

    assert.equal(launchFormOf(lines[1] ?? ''), '41');
    assert.equal(clearingOf(lines[2] ?? ''), '018');
    assert.notEqual(clearingOf(lines[2] ?? ''), '000');
  });

  it('nenhum Segmento A de favorecido do próprio banco carrega câmara de TED', () => {
    const file = build([
      payment(1, 100, CEDENTE.bankCode),
      payment(2, 200, '341'),
      payment(3, 300, CEDENTE.bankCode),
    ]);
    const segmentsA = linesOf(file.content).filter(isSegmentA);

    assert.equal(segmentsA.length, 3, 'guarda contra verde por vacuidade');
    for (const a of segmentsA) {
      const expected = payeeBankOf(a) === CEDENTE.bankCode ? '000' : '018';
      assert.equal(clearingOf(a), expected, `banco ${payeeBankOf(a)}`);
    }
  });

  it('nenhum lote mistura bancos de favorecido', () => {
    const file = build([
      payment(1, 100, CEDENTE.bankCode),
      payment(2, 200, '341'),
      payment(3, 300, '001'),
      payment(4, 400, CEDENTE.bankCode),
    ]);

    for (const details of batchDetailsOf(file.content)) {
      const banks = new Set(details.filter(isSegmentA).map(payeeBankOf));
      assert.equal(banks.size, 1, `um lote reuniu ${[...banks].join(', ')}`);
    }
  });

  it('favorecidos do MESMO banco continuam num lote só, ainda que intercalados', () => {
    const file = build([
      payment(1, 100, '341'),
      payment(2, 200, CEDENTE.bankCode),
      payment(3, 300, '341'),
    ]);

    assert.equal(file.batchCount, 2);
  });
});

describe('Remessa Multipag — a finalidade da TED sai da forma do lote (#813)', () => {
  it('todo Segmento A de lote TED declara pagamento a fornecedores', () => {
    const file = build([payment(1, 1000, '341'), payment(2, 2000, '341')]);
    const segmentsA = linesOf(file.content).filter(isSegmentA);

    assert.equal(segmentsA.length, 2, 'guarda contra verde por vacuidade');
    for (const a of segmentsA) assert.equal(tedPurposeOf(a), '00005');
  });

  it('crédito em conta sai com 220-224 em branco — CA2 pendente do validador', () => {
    const file = build([payment(1, 1000, CEDENTE.bankCode)]);
    const [a] = linesOf(file.content).filter(isSegmentA);

    assert.equal(launchFormOf(linesOf(file.content)[1] ?? ''), '01', 'a fixture precisa ser `01`');
    assert.equal(tedPurposeOf(a ?? ''), '     ');
  });

  it('num arquivo misto, cada Segmento A carrega a finalidade da forma do seu lote', () => {
    const file = build([
      payment(1, 100, CEDENTE.bankCode),
      payment(2, 200, '341'),
      payment(3, 300, CEDENTE.bankCode),
      payment(4, 400, '001'),
    ]);
    const segmentsA = linesOf(file.content).filter(isSegmentA);

    assert.equal(segmentsA.length, 4, 'guarda contra verde por vacuidade');
    for (const a of segmentsA) {
      const expected = clearingOf(a) === '018' ? '00005' : '     ';
      assert.equal(tedPurposeOf(a), expected, `banco ${payeeBankOf(a)}, câmara ${clearingOf(a)}`);
    }
  });

  it('nenhum Segmento A declara aluguel no lugar de pagamento a fornecedores', () => {
    const file = build([payment(1, 100, '341'), payment(2, 200, CEDENTE.bankCode)]);

    for (const a of linesOf(file.content).filter(isSegmentA)) {
      assert.notEqual(tedPurposeOf(a), '00007', 'aluguel — a tabela errada');
      assert.notEqual(tedPurposeOf(a), '07   ', 'código de DOC alinhado à esquerda');
    }
  });
});

describe('Remessa Multipag — decisões que o layout NÃO especifica', () => {
  it('separa as linhas com CRLF', () => {
    const file = build([payment(1, 100)]);
    assert.equal(LINE_TERMINATOR, '\r\n');
    assert.ok(file.content.includes('\r\n'));
  });

  it('emite terminador após TODAS as linhas, a última inclusive', () => {
    const file = build([payment(1, 100)]);
    assert.ok(file.content.endsWith(LINE_TERMINATOR));
    assert.equal(file.content.length, (240 + LINE_TERMINATOR.length) * 6);
  });
});

describe('Remessa Multipag — recusas', () => {
  it('recusa remessa sem pagamento algum, em vez de gerar arquivo vazio', () => {
    const r = buildRemittanceFile({ ...base, payments: [] });
    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-without-payments');
  });

  it('recusa a remessa inteira quando um título é de rota sem emissor', () => {
    for (const route of ['tax-guide'] as const) {
      const r = buildRemittanceFile({
        ...base,
        payments: [payment(1, 100), { route, valueCents: 500, paymentDate: PAYMENT_DATE }],
      });
      assert.ok(isErr(r), route);
      assert.equal(r.error, 'remittance-launch-form-unsupported');
    }
  });

  it('recusa boleto cujo código de barras não permite ler o banco emissor', () => {
    const r = buildRemittanceFile({
      ...base,
      payments: [
        { ...(billet(1, 100) as Extract<RemittancePayment, { route: 'billet' }>), barcode: 'XX' },
      ],
    });
    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-billet-bank-unreadable');
  });

  it('propaga o erro de um pagamento sem emitir arquivo parcial', () => {
    const r = buildRemittanceFile({
      ...base,
      payments: [payment(1, 100), { ...payment(2, 100), valueCents: 10 ** 16 }],
    });
    assert.ok(isErr(r));
    assert.equal(r.error, 'numeric-field-overflow');
  });
});

describe('Remessa Multipag — a referência do retorno (G064, #752)', () => {
  const yourNumberOf = (line: string): string => at(line, 74, 93);

  it('preenche G064 em todo Segmento A — nunca em branco', () => {
    const file = build([payment(1, 1000), payment(2, 2000)]);
    const segmentsA = linesOf(file.content).filter(isSegmentA);

    assert.equal(segmentsA.length, 2);
    for (const line of segmentsA) {
      assert.notEqual(yourNumberOf(line).trim(), '', 'G064 em branco é retorno sem chave');
    }
  });

  it('compõe convênio + NSA + posição, ocupando as 20 posições do campo', () => {
    const file = build([payment(1, 1000)]);
    const [firstA] = linesOf(file.content).filter(isSegmentA);

    assert.equal(yourNumberOf(firstA ?? ''), '00000000000007000001');
    assert.equal(yourNumberOf(firstA ?? '').length, 20);
  });

  it('devolve uma referência por pagamento, na ordem de ENTRADA', () => {
    const file = build([payment(1, 1000), payment(2, 2000), payment(3, 3000)]);

    assert.deepEqual(file.yourNumbers, [
      '00000000000007000001',
      '00000000000007000002',
      '00000000000007000003',
    ]);
  });

  it('mantém a ordem de ENTRADA mesmo quando o agrupamento reordena os pagamentos', () => {
    const file = build([payment(1, 1000, '341'), payment(2, 2000, '033'), payment(3, 3000, '341')]);

    assert.equal(file.batchCount, 2, 'o cenário precisa de dois lotes para reordenar');

    const emittedOrder = batchDetailsOf(file.content).flat().filter(isSegmentA).map(yourNumberOf);

    assert.deepEqual(emittedOrder, [
      '00000000000007000001',
      '00000000000007000003',
      '00000000000007000002',
    ]);
    assert.notDeepEqual(emittedOrder, file.yourNumbers, 'o cenário precisa mesmo reordenar');

    assert.deepEqual(file.yourNumbers, [
      '00000000000007000001',
      '00000000000007000002',
      '00000000000007000003',
    ]);

    assert.deepEqual([...emittedOrder].sort(), [...file.yourNumbers].sort());
  });

  it('não repete referência entre pagamentos do mesmo arquivo', () => {
    const file = build([payment(1, 100), billet(2, 200), payment(3, 300), billet(4, 400)]);
    assert.equal(new Set(file.yourNumbers).size, file.yourNumbers.length);
  });

  it('não repete referência entre remessas — NSA e convênio entram na composição', () => {
    const a = build([payment(1, 100)]);
    const b = buildRemittanceFile({ ...base, nsa: 8, payments: [payment(1, 100)] });
    const outraConta = buildRemittanceFile({
      ...base,
      cedente: { ...CEDENTE, convenio: '999999' },
      payments: [payment(1, 100)],
    });

    assert.ok(isOk(b) && isOk(outraConta));
    assert.notEqual(a.yourNumbers[0], b.value.yourNumbers[0], 'NSA distinto → referência distinta');
    assert.notEqual(
      a.yourNumbers[0],
      outraConta.value.yourNumbers[0],
      'conta distinta com o MESMO NSA → referência distinta',
    );
  });

  it('recusa o convênio no campo, antes de a referência chegar a estourar', () => {
    const r = buildRemittanceFile({
      ...base,
      cedente: { ...CEDENTE, convenio: '123456789' },
      payments: [payment(1, 100)],
    });
    assert.ok(isErr(r));
    assert.equal(r.error, 'convenio-field-overflow');
  });
});

describe('Remessa Multipag — todo pagamento entra BLOQUEADO para liberação master (#805)', () => {
  const movementOf = (line: string): string => at(line, 15, 15);
  const instructionOf = (line: string): string => at(line, 16, 17);
  const segmentOf = (line: string): string => at(line, 14, 14);
  const sequenceOf = (line: string): string => at(line, 9, 13);

  const isSegmentJ52 = (line: string): boolean =>
    segmentOf(line) === 'J' && at(line, 18, 19) === '52';

  const isPaymentDetail = (line: string): boolean =>
    at(line, 8, 8) === '3' &&
    !isSegmentJ52(line) &&
    (segmentOf(line) === 'A' || segmentOf(line) === 'J');

  it('grava a instrução 09 em TODO detalhe de pagamento, seja transferência ou boleto', () => {
    const file = build([payment(1, 10_000), billet(2, 5_000), payment(3, 7_500), billet(4, 2_000)]);
    const details = linesOf(file.content).filter(isPaymentDetail);

    const countOf = (segment: string): number =>
      details.filter((l) => segmentOf(l) === segment).length;
    assert.ok(countOf('A') >= 1, 'o cenário precisa de ao menos um Segmento A');
    assert.ok(countOf('J') >= 1, 'o cenário precisa de ao menos um Segmento J');

    for (const line of details) {
      const where = `segmento ${segmentOf(line)}, detalhe ${sequenceOf(line)}`;
      assert.equal(instructionOf(line), '09', `${where}: instrução liberada é porta lateral`);
      assert.equal(movementOf(line), '0', `${where}: G060 tem de seguir inclusão`);
    }
  });

  it('não escreve instrução no Segmento B, cujas posições 015-017 são CNAB em branco', () => {
    const file = build([payment(1, 10_000), billet(2, 5_000)]);
    const segmentsB = linesOf(file.content).filter(
      (l) => at(l, 8, 8) === '3' && segmentOf(l) === 'B',
    );

    assert.equal(segmentsB.length, 1, 'guarda contra verde por vacuidade');
    for (const line of segmentsB) {
      assert.equal(at(line, 15, 17), '   ', `detalhe ${sequenceOf(line)}`);
    }
  });

  it('não repete a instrução do J no Segmento J-52: 015 é branco e 016-017 é o C004 zerado', () => {
    const file = build([payment(1, 10_000), billet(2, 5_000)]);
    const segmentsJ52 = linesOf(file.content).filter((l) => at(l, 8, 8) === '3' && isSegmentJ52(l));

    assert.equal(segmentsJ52.length, 1, 'guarda contra verde por vacuidade');
    for (const line of segmentsJ52) {
      const where = `detalhe ${sequenceOf(line)}`;
      assert.equal(movementOf(line), ' ', `${where}: 015 é G004 (CNAB), não o G060 do Segmento J`);
      assert.equal(instructionOf(line), '00', `${where}: 016-017 é C004, e '09' ali é PROTESTAR`);
    }
  });
});

describe('Remessa Multipag — boleto emite o par J + J-52 (#891)', () => {
  const segmentOf = (line: string): string => at(line, 14, 14);
  const isJ52 = (line: string): boolean => segmentOf(line) === 'J' && at(line, 18, 19) === '52';
  const detailsOf = (content: string): readonly string[] =>
    linesOf(content).filter((l) => at(l, 8, 8) === '3');

  it('emite o J-52 imediatamente depois do J, com o sequencial seguinte', () => {
    const details = detailsOf(build([billet(1, 5_000)]).content);

    assert.equal(details.length, 2, 'o boleto passou a ser um PAR de registros');
    assert.equal(segmentOf(details[0] ?? ''), 'J');
    assert.ok(!isJ52(details[0] ?? ''), 'o primeiro é o J do pagamento, não o complemento');
    assert.ok(isJ52(details[1] ?? ''), 'o segundo é o J-52');

    assert.equal(at(details[0] ?? '', 9, 13), '00001');
    assert.equal(at(details[1] ?? '', 9, 13), '00002');
  });

  it('mantém o par consecutivo com vários boletos no mesmo lote', () => {
    const details = detailsOf(build([billet(1, 100), billet(2, 200), billet(3, 300)]).content);

    assert.equal(details.length, 6);
    assert.deepEqual(details.map(isJ52), [false, true, false, true, false, true]);
    assert.deepEqual(
      details.map((l) => at(l, 9, 13)),
      ['00001', '00002', '00003', '00004', '00005', '00006'],
    );
  });

  it('grava o mesmo nome de cedente no J e no J-52', () => {
    const details = detailsOf(build([billet(1, 5_000)]).content);
    const noJ52 = at(details[0] ?? '', 62, 91);
    const noJ52Complement = at(details[1] ?? '', 92, 131);

    assert.equal(noJ52.trim(), 'FORNECEDOR 1');
    assert.equal(noJ52Complement.trim(), noJ52.trim());
  });

  it('grava como sacado a empresa do header do arquivo', () => {
    const file = build([billet(1, 5_000)]);
    const j52 = detailsOf(file.content).find(isJ52) ?? '';
    const fileHeader = linesOf(file.content)[0] ?? '';

    assert.equal(at(j52, 20, 20), CEDENTE.documentType);
    assert.equal(at(j52, 21, 35), CEDENTE.document.padStart(15, '0'));
    assert.equal(at(j52, 36, 75).trim(), CEDENTE.companyName);
    assert.equal(at(fileHeader, 19, 32), CEDENTE.document);
  });

  it('o trailer do lote conta o J-52 e não soma o valor dele duas vezes', () => {
    const lines = linesOf(build([billet(1, 700), billet(2, 300)]).content);
    const batchTrailer = lines.find((l) => at(l, 8, 8) === '5') ?? '';

    assert.equal(Number(at(batchTrailer, 18, 23)), 6, 'header + (J + J-52) × 2 + trailer');
    assert.equal(Number(at(batchTrailer, 24, 41)), 1000, 'o J-52 não carrega valor');
  });
});

describe('Remessa Multipag — o arquivo de Pix por chave (#838)', () => {
  const PIX_KEY = '00000000-0000-4000-8000-000000000000';

  const pix = (n: number, valueCents: number): RemittancePayment => {
    const { name, documentType, document } = payee(n);
    return {
      route: 'pix',
      payee: { name, documentType, document },
      pixKey: PIX_KEY,
      pixKeyType: 'random-key',
      paymentDate: PAYMENT_DATE,
      valueCents,
    };
  };

  const buildPix = (payments: readonly RemittancePayment[]) => {
    const r = buildRemittanceFile({ ...base, payments });
    assert.ok(isOk(r), `esperava arquivo, veio ${isErr(r) ? r.error : '?'}`);
    return r.value;
  };

  it('tem os 6 registros do golden — sem Segmento J', () => {
    const lines = linesOf(buildPix([pix(1, 100_00)]).content);

    assert.equal(lines.length, 6);
    assert.deepEqual(
      lines.map((l) => at(l, 8, 8)),
      ['0', '1', '3', '3', '5', '9'],
    );
    assert.deepEqual(
      lines.filter((l) => at(l, 8, 8) === '3').map((l) => at(l, 14, 14)),
      ['A', 'B'],
    );
  });

  const pixWithKey = (pixKeyType: string, pixKey: string): RemittancePayment => {
    const { name, documentType, document } = payee(1);
    return {
      route: 'pix',
      payee: { name, documentType, document },
      pixKey,
      pixKeyType,
      paymentDate: PAYMENT_DATE,
      valueCents: 100_00,
    };
  };

  const g101Of = (pixKeyType: string, pixKey: string): string => {
    const file = buildPix([pixWithKey(pixKeyType, pixKey)]);
    assert.deepEqual(inspectRemittanceFile(file.content), [], 'o inspetor aprova o arquivo');
    const b = linesOf(file.content).find((l) => at(l, 8, 8) === '3' && at(l, 14, 14) === 'B');
    return at(b ?? '', 128, 226).trimEnd();
  };

  it('a chave de telefone vai para o G101 em E.164, qualquer que seja a máscara cadastrada', () => {
    assert.equal(g101Of('phone', '(85) 99999-8888'), '+5585999998888');
    assert.equal(g101Of('phone', '+55 85 99999-8888'), '+5585999998888');
  });

  it('a chave aleatória e a de e-mail vão para o G101 como foram cadastradas, sem mudar a caixa', () => {
    assert.equal(
      g101Of('random-key', '1a2b3c4d-0000-4000-8000-00000000abcd'),
      '1a2b3c4d-0000-4000-8000-00000000abcd',
    );
    assert.equal(g101Of('email', 'Fulano.Tal@Exemplo.com'), 'Fulano.Tal@Exemplo.com');
  });

  it('a chave de telefone que não é celular válido não vira arquivo', () => {
    const r = buildRemittanceFile({
      ...base,
      payments: [pixWithKey('phone', '8533334444')],
    });
    assert.equal(isErr(r) ? r.error : null, 'pix-key-unrepresentable');
  });

  it('declara o arquivo como sendo de Pix no header (G021)', () => {
    const header = linesOf(buildPix([pix(1, 100_00)]).content)[0] ?? '';
    assert.equal(at(header, 172, 174), 'PIX');
  });

  it('abre o lote com serviço `20`, forma `45` e layout `045`', () => {
    const batchHeader = linesOf(buildPix([pix(1, 100_00)]).content)[1] ?? '';

    assert.equal(at(batchHeader, 10, 11), '20');
    assert.equal(at(batchHeader, 12, 13), '45');
    assert.equal(at(batchHeader, 14, 16), '045');
  });

  it('o Segmento A transita pelo SPI e ZERA o bloco bancário do favorecido', () => {
    const a = linesOf(buildPix([pix(1, 100_00)]).content)[2] ?? '';

    assert.equal(at(a, 18, 20), '009', 'câmara do SPI');
    assert.equal(at(a, 21, 23), '000', 'banco do favorecido');
    assert.equal(at(a, 24, 28), '00000', 'agência');
    assert.equal(at(a, 29, 29), '0', 'DV da agência');
    assert.equal(at(a, 30, 41), '000000000000', 'conta');
    assert.equal(at(a, 42, 42), '0', 'DV da conta');
  });

  it('a coluna 043 continua em BRANCO, e não zerada junto com o resto do bloco', () => {
    const a = linesOf(buildPix([pix(1, 100_00)]).content)[2] ?? '';

    assert.equal(at(a, 43, 43), ' ');
  });

  it('o Segmento A não leva finalidade de TED nem finalidade complementar', () => {
    const a = linesOf(buildPix([pix(1, 100_00)]).content)[2] ?? '';

    assert.equal(at(a, 220, 224), ' '.repeat(5), 'P011');
    assert.equal(at(a, 225, 226), ' '.repeat(2), 'P013');
  });

  it('a Informação 2 carrega inscrição, ISPB e tipo de conta, nessa ordem', () => {
    const a = linesOf(buildPix([pix(1, 100_00)]).content)[2] ?? '';
    const p = payee(1);

    assert.equal(at(a, 178, 191), p.document.padStart(14, '0'), 'inscrição do favorecido');
    assert.equal(at(a, 192, 199), '00000000', 'ISPB — zeros, por laudo do banco (#923)');
    assert.equal(at(a, 200, 201), '01', 'conta corrente — premissa da P.O., ver #817');
    assert.equal(at(a, 202, 217), ' '.repeat(16));
  });

  it('o Segmento B carrega a chave, e não o endereço do favorecido', () => {
    const b = linesOf(buildPix([pix(1, 100_00)]).content)[3] ?? '';

    assert.equal(at(b, 15, 17), '04 ', 'chave aleatória, alinhada à esquerda');
    assert.equal(at(b, 33, 67), ' '.repeat(35), 'TXID');
    assert.equal(at(b, 128, 226).trimEnd(), PIX_KEY);
    assert.equal(at(b, 227, 232), '000000', 'UG SIAPE zerada, como no golden');
    assert.equal(at(b, 233, 240), '00000000', 'ISPB do PSP — zeros, por laudo do banco (#923)');
  });

  it('o ISPB do Segmento A e o do Segmento B são o mesmo — um só literal para um só fato', () => {
    const lines = linesOf(buildPix([pix(1, 100_00)]).content);
    const [a, b] = [lines[2] ?? '', lines[3] ?? ''];

    assert.equal(at(a, 192, 199), at(b, 233, 240));
  });

  it('o trailer do lote conta 4 registros e soma só o Segmento A', () => {
    const lines = linesOf(buildPix([pix(1, 100_00)]).content);
    const batchTrailer = lines.find((l) => at(l, 8, 8) === '5') ?? '';

    assert.equal(Number(at(batchTrailer, 18, 23)), 4, 'header + A + B + trailer');
    assert.equal(Number(at(batchTrailer, 24, 41)), 100_00, 'o Segmento B não carrega valor');
  });

  it('recusa a seleção que mistura Pix com outra modalidade', () => {
    const r = buildRemittanceFile({ ...base, payments: [pix(1, 100_00), payment(2, 50_00)] });
    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-mixed-file-modalities');
  });

  describe('#948 CA4 — o Pix sai em remessa exclusiva', () => {
    const plan = (payments: readonly RemittancePayment[]) =>
      planRemittanceFiles(payments, CEDENTE.bankCode);

    it('recusa a seleção que mistura Pix com outra modalidade, e recusa ANTES de montar', () => {
      const r = plan([pix(1, 100_00), payment(2, 50_00)]);

      assert.ok(isErr(r), 'a partição aceitou a mistura — ela viraria dois arquivos calados');
      assert.equal(r.error, 'remittance-pix-requires-exclusive-file');
    });

    it('recusa independentemente da ordem em que as modalidades aparecem', () => {
      const r = plan([payment(1, 50_00), pix(2, 100_00)]);

      assert.ok(isErr(r));
      assert.equal(r.error, 'remittance-pix-requires-exclusive-file');
    });

    it('a seleção só de Pix passa, num arquivo só', () => {
      const r = plan([pix(1, 100_00), pix(2, 200_00)]);

      assert.ok(isOk(r), `esperava plano, veio ${isErr(r) ? r.error : '?'}`);
      assert.equal(r.value.length, 1);
      assert.deepEqual(r.value[0]?.paymentIndices, [0, 1]);
    });

    it('não toca a seleção sem Pix: as três modalidades validadas seguem num arquivo só', () => {
      const r = plan([payment(1, 50_00), billet(2, 70_00), payment(3, 30_00, '237')]);

      assert.ok(isOk(r), `esperava plano, veio ${isErr(r) ? r.error : '?'}`);
      assert.equal(r.value.length, 1, 'a partição repartiu o que sempre coube num arquivo');
      assert.deepEqual(r.value[0]?.paymentIndices, [0, 1, 2]);
    });
  });

  it('emite sem consultar banco algum do favorecido — a recusa por ISPB desconhecido não existe mais', () => {
    const r = buildRemittanceFile({ ...base, payments: [pix(1, 100_00)] });

    assert.ok(isOk(r), `esperava arquivo, veio ${isErr(r) ? r.error : '?'}`);
    assert.equal(linesOf(r.value.content).length, 6);
  });
});

describe('Remessa Multipag — favorecido pessoa física (CPF) nas três rotas (#1022)', () => {
  const CPF = '12345678909';
  const CPF_TYPE = inscriptionType(CPF);
  const PERSON_NAME = 'MARIA DA SILVA';

  const segmentOf = (line: string): string => at(line, 14, 14);
  const detailsOf = (content: string): readonly string[] =>
    linesOf(content).filter((l) => at(l, 8, 8) === '3');

  const assertWellFormed = (content: string): void => {
    assert.deepEqual(inspectRemittanceFile(content), []);
  };

  it('a régua do reader classifica 11 posições como pessoa física', () => {
    assert.equal(CPF_TYPE, '1');
  });

  it('transferência: o Segmento B grava tipo `1` e o CPF com três zeros à esquerda', () => {
    const cpfPayee: Payee = {
      ...payee(1),
      name: PERSON_NAME,
      documentType: CPF_TYPE,
      document: CPF,
    };
    const file = build([
      { route: 'transfer', payee: cpfPayee, paymentDate: PAYMENT_DATE, valueCents: 1_500_00 },
    ]);
    const b = detailsOf(file.content).find((l) => segmentOf(l) === 'B') ?? '';

    assert.equal(at(b, 18, 18), '1', 'G005 — tipo de inscrição do favorecido');
    assert.equal(at(b, 19, 32), '00012345678909', 'G006 — 14 posições, Num, zeros à esquerda');
    assertWellFormed(file.content);
  });

  it('transferência: CPF e CNPJ no mesmo lote, cada Segmento B com o tipo do seu favorecido', () => {
    const cpfPayee: Payee = {
      ...payee(1),
      name: PERSON_NAME,
      documentType: CPF_TYPE,
      document: CPF,
    };
    const file = build([
      { route: 'transfer', payee: cpfPayee, paymentDate: PAYMENT_DATE, valueCents: 100_00 },
      payment(2, 200_00),
    ]);
    const bs = batchDetailsOf(file.content);

    assert.equal(bs.length, 1, 'mesmo banco de favorecido — um lote só');
    const segmentsB = (bs[0] ?? []).filter((l) => segmentOf(l) === 'B');
    assert.deepEqual(
      segmentsB.map((l) => at(l, 18, 32)),
      ['1' + '00012345678909', '2' + payee(2).document],
    );
    assertWellFormed(file.content);
  });

  const cpfBillet: RemittancePayment = {
    route: 'billet',
    barcode: barcodeOf('341', 1),
    beneficiaryName: PERSON_NAME,
    beneficiaryDocumentType: CPF_TYPE,
    beneficiaryDocument: CPF,
    dueDate: new Date(Date.UTC(2026, 7, 20)),
    paymentDate: PAYMENT_DATE,
    valueCents: 5_000,
  };

  it('boleto: o J-52 grava o CEDENTE com tipo `1` e o CPF com quatro zeros à esquerda', () => {
    const file = build([cpfBillet]);
    const j52 = detailsOf(file.content).find((l) => at(l, 18, 19) === '52') ?? '';

    assert.equal(at(j52, 76, 76), '1', 'G005 — tipo de inscrição do cedente (quem recebe)');
    assert.equal(at(j52, 77, 91), '000012345678909', 'G006 — 15 posições, Num, zeros à esquerda');
    assert.equal(at(j52, 92, 131).trim(), PERSON_NAME);
    assertWellFormed(file.content);
  });

  it('boleto: o favorecido CPF não reclassifica o SACADO, que segue sendo a empresa do header', () => {
    const file = build([cpfBillet]);
    const j52 = detailsOf(file.content).find((l) => at(l, 18, 19) === '52') ?? '';

    assert.equal(at(j52, 20, 20), CEDENTE.documentType);
    assert.equal(at(j52, 21, 35), CEDENTE.document.padStart(15, '0'));
  });

  it('Pix: o Segmento B grava tipo `1`, o CPF alinhado e a chave CPF com iniciação `03`', () => {
    const file = build([
      {
        route: 'pix',
        payee: { name: PERSON_NAME, documentType: CPF_TYPE, document: CPF },
        pixKey: CPF,
        pixKeyType: 'cpf',
        paymentDate: PAYMENT_DATE,
        valueCents: 100_00,
      },
    ]);
    const b = detailsOf(file.content).find((l) => segmentOf(l) === 'B') ?? '';

    assert.equal(at(b, 15, 17), '03 ', 'G100 — chave CPF/CNPJ, Alfa alinhado à esquerda');
    assert.equal(at(b, 18, 18), '1', 'G005 — tipo de inscrição do favorecido');
    assert.equal(at(b, 19, 32), '00012345678909', 'G006 — 14 posições, Num, zeros à esquerda');
    assert.equal(at(b, 128, 226).trimEnd(), CPF, 'G101 — a chave');
    assertWellFormed(file.content);
  });

  it('Pix: a Informação 2 do Segmento A leva o CPF em 14 posições, igual ao Segmento B', () => {
    const file = build([
      {
        route: 'pix',
        payee: { name: PERSON_NAME, documentType: CPF_TYPE, document: CPF },
        pixKey: CPF,
        pixKeyType: 'cpf',
        paymentDate: PAYMENT_DATE,
        valueCents: 100_00,
      },
    ]);
    const details = detailsOf(file.content);
    const a = details.find((l) => segmentOf(l) === 'A') ?? '';
    const b = details.find((l) => segmentOf(l) === 'B') ?? '';

    assert.equal(at(a, 178, 191), '00012345678909', 'inscrição do favorecido');
    assert.equal(at(a, 192, 199), '00000000', 'ISPB — intacto depois da inscrição');
    assert.equal(at(a, 200, 201), '01', 'tipo de conta');
    assert.equal(at(a, 178, 191), at(b, 19, 32), 'A e B declaram a mesma inscrição');
  });
});
