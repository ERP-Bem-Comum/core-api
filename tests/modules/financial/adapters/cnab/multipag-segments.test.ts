import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk } from '#src/shared/index.ts';
import {
  segmentA,
  segmentB,
  paymentRecords,
  type Payee,
} from '#src/modules/financial/adapters/cnab/multipag-segments.ts';

const PAYEE: Payee = {
  name: 'FORNECEDOR EXEMPLO LTDA',
  documentType: '2',
  document: '98765432000111',
  bankCode: '341',
  agency: '4321',
  agencyDigit: '0',
  accountNumber: '112233',
  accountDigit: '4',
};

const PAY_DATE = new Date(Date.UTC(2026, 7, 12));

const DUE_DATE = new Date(Date.UTC(2026, 8, 3));

const at = (line: string, from: number, to: number): string => line.slice(from - 1, to);

const line = (r: ReturnType<typeof segmentA>): string => {
  assert.ok(isOk(r), `esperava ok, veio ${isErr(r) ? r.error : '?'}`);
  return r.value;
};

const TED_CLEARING = '018';

const YOUR_NUMBER = '000042000001';

const TED_PURPOSE = '00005';

const COMPLEMENT_PURPOSE = 'CC';

const baseA = {
  bankCode: '237',
  batchNumber: 1,
  recordNumber: 1,
  payee: PAYEE,
  paymentDate: PAY_DATE,
  valueCents: 123456,
  clearingHouse: TED_CLEARING,
  yourNumber: YOUR_NUMBER,
  tedPurpose: TED_PURPOSE,
  complementPurpose: COMPLEMENT_PURPOSE,
};

describe('Multipag — Segmento A (pagamento)', () => {
  const record = line(segmentA(baseA));

  it('tem exatamente 240 posições', () => {
    assert.equal(record.length, 240);
  });

  it('identifica-se como detalhe do lote, com o sequencial e a letra A', () => {
    assert.equal(at(record, 1, 3), '237');
    assert.equal(at(record, 4, 7), '0001');
    assert.equal(at(record, 8, 8), '3');
    assert.equal(at(record, 9, 13), '00001');
    assert.equal(at(record, 14, 14), 'A');
  });

  it('inclui o pagamento BLOQUEADO, aguardando liberação master no Net Empresa', () => {
    assert.equal(at(record, 15, 15), '0');
    assert.equal(at(record, 16, 17), '09');
  });

  it('leva o banco, a agência e a conta do FAVORECIDO — não os do cedente', () => {
    assert.equal(at(record, 21, 23), '341');
    assert.equal(at(record, 24, 28), '04321');
    assert.equal(at(record, 29, 29), '0');
    assert.equal(at(record, 30, 41), '000000112233');
    assert.equal(at(record, 42, 42), '4');
  });

  it('deixa o DV agência/conta (043) em branco — preenchê-lo é erro para o banco', () => {
    assert.equal(at(record, 43, 43), ' ');
  });

  it('leva nome do favorecido, data e valor do pagamento', () => {
    assert.equal(at(record, 44, 73), 'FORNECEDOR EXEMPLO LTDA       ');
    assert.equal(at(record, 94, 101), '12082026');
    assert.equal(at(record, 120, 134), '000000000123456');
  });

  it('zera os campos que só o RETORNO preenche (data real e valor real)', () => {
    assert.equal(at(record, 155, 162), '00000000');
    assert.equal(at(record, 163, 177), '000000000000000');
  });

  it('declara a moeda em real', () => {
    assert.equal(at(record, 102, 104), 'BRL');
  });

  it('escreve a câmara que recebeu, sem valor por omissão', () => {
    assert.equal(at(record, 18, 20), TED_CLEARING);
    assert.equal(at(line(segmentA({ ...baseA, clearingHouse: '000' })), 18, 20), '000');
  });

  it('escreve a finalidade da TED nas colunas 220-224, com os zeros à esquerda', () => {
    assert.equal(at(record, 220, 224), '00005');
  });

  it('deixa 220-224 em branco quando a rota não tem finalidade — CA2 pendente do validador', () => {
    assert.equal(at(line(segmentA({ ...baseA, tedPurpose: null })), 220, 224), '     ');
  });

  it('escreve o tipo da conta do favorecido em 225-226, ao lado da finalidade', () => {
    assert.equal(at(record, 220, 224), '00005');
    assert.equal(at(record, 225, 226), 'CC');
  });

  it('deixa 225-226 em branco quando a rota não tem o campo', () => {
    assert.equal(at(line(segmentA({ ...baseA, complementPurpose: null })), 225, 226), '  ');
  });

  it('aceita PP, e recusa qualquer coisa fora do domínio de dois valores', () => {
    assert.equal(at(line(segmentA({ ...baseA, complementPurpose: 'PP' })), 225, 226), 'PP');
    for (const invalid of ['C', 'cc', 'CC ', 'XX', '', '00']) {
      const r = segmentA({ ...baseA, complementPurpose: invalid });
      assert.ok(isErr(r), `esperava recusa para '${invalid}'`);
      assert.equal(r.error, 'numeric-field-invalid', invalid);
    }
  });

  it('recusa finalidade fora do formato, em vez de escrever código que não existe', () => {
    for (const invalid of ['5', '00005 ', '0000', '000005', 'ABCDE', '', '  5  ']) {
      const r = segmentA({ ...baseA, tedPurpose: invalid });
      assert.ok(isErr(r), `esperava recusa para '${invalid}'`);
      assert.equal(r.error, 'numeric-field-invalid', invalid);
    }
  });

  it('aceita qualquer código bem formado, inclusive fora dos valores hoje conhecidos', () => {
    for (const other of ['00010', '99999', '00039', '12345']) {
      assert.equal(at(line(segmentA({ ...baseA, tedPurpose: other })), 220, 224), other);
    }
  });

  it('recusa valor que estoura o campo, em vez de truncar', () => {
    const r = segmentA({ ...baseA, valueCents: 10 ** 16 });
    assert.ok(isErr(r));
    assert.equal(r.error, 'numeric-field-overflow');
  });

  it('recusa o registro que passa do teto de 99.999 do lote, em vez de truncar', () => {
    assert.ok(isOk(segmentA({ ...baseA, recordNumber: 99_999 })), 'o teto ainda cabe');

    const r = segmentA({ ...baseA, recordNumber: 100_000 });
    assert.ok(isErr(r));
    assert.equal(r.error, 'numeric-field-overflow');
  });
});

const baseB = {
  bankCode: '237',
  batchNumber: 1,
  recordNumber: 2,
  payee: PAYEE,
  dueDate: DUE_DATE,
  titleValueCents: 123456,
};

describe('Multipag — Segmento B (dados complementares do favorecido)', () => {
  const record = line(
    segmentB({
      ...baseB,
      address: {
        street: 'RUA DAS FLORES',
        number: 100,
        district: 'CENTRO',
        city: 'FORTALEZA',
        zipCode: '60000',
        zipSuffix: '000',
        state: 'CE',
      },
    }),
  );

  it('tem exatamente 240 posições', () => {
    assert.equal(record.length, 240);
  });

  it('identifica-se como detalhe do lote com a letra B', () => {
    assert.equal(at(record, 8, 8), '3');
    assert.equal(at(record, 9, 13), '00002');
    assert.equal(at(record, 14, 14), 'B');
  });

  it('carrega a inscrição do favorecido — o que o A não tem espaço para levar', () => {
    assert.equal(at(record, 18, 18), '2');
    assert.equal(at(record, 19, 32), '98765432000111');
  });

  it('carrega o endereço do favorecido nas posições do layout', () => {
    assert.equal(at(record, 33, 62), 'RUA DAS FLORES                ');
    assert.equal(at(record, 63, 67), '00100');
    assert.equal(at(record, 98, 117), 'FORTALEZA           ');
    assert.equal(at(record, 118, 122), '60000');
    assert.equal(at(record, 126, 127), 'CE');
  });

  it('funciona sem endereço — o layout aceita brancos, e o domínio pode não ter o dado', () => {
    assert.equal(line(segmentB(baseB)).length, 240);
  });

  it('aceita CNPJ mascarado e produz o mesmo registro que o sem máscara', () => {
    const masked = line(
      segmentB({ ...baseB, payee: { ...PAYEE, document: '98.765.432/0001-11' } }),
    );
    const plain = line(segmentB(baseB));

    assert.equal(at(masked, 19, 32), '98765432000111');
    assert.equal(masked, plain);
  });

  it('CA1 — 128-135 traz o vencimento nominal em DDMMAAAA, nunca zerado', () => {
    assert.equal(at(record, 128, 135), '03092026');
  });

  it('CA2 — 136-150 traz o valor nominal em centavos, nunca zerado', () => {
    assert.equal(at(record, 136, 150), '000000000123456');
  });

  it('CA3 — recusa valor nominal que estoura as 15 posições, em vez de truncar', () => {
    const r = segmentB({ ...baseB, titleValueCents: 10 ** 16 });
    assert.ok(isErr(r));
    assert.equal(r.error, 'numeric-field-overflow');
  });

  it('não desloca os vizinhos: o estado antes, o abatimento depois', () => {
    assert.equal(at(record, 126, 127), 'CE');
    assert.equal(at(record, 151, 165), '000000000000000');
    assert.equal(record.length, 240);
  });

  it('mantém abatimento, desconto, mora e multa zerados — não se aplicam a crédito em conta', () => {
    assert.equal(at(record, 151, 210), '0'.repeat(60));
  });
});

describe('Multipag — o par A+B de um pagamento', () => {
  it('emite A e B em sequência, numerados a partir do registro informado', () => {
    const r = paymentRecords({
      bankCode: '237',
      batchNumber: 1,
      firstRecordNumber: 5,
      payee: PAYEE,
      paymentDate: PAY_DATE,
      valueCents: 5000,
      clearingHouse: TED_CLEARING,
      yourNumber: YOUR_NUMBER,
      tedPurpose: TED_PURPOSE,
      complementPurpose: COMPLEMENT_PURPOSE,
    });
    assert.ok(isOk(r));
    const [a, b] = r.value;

    assert.equal(r.value.length, 2);
    assert.equal(at(a ?? '', 14, 14), 'A');
    assert.equal(at(b ?? '', 14, 14), 'B');
    assert.equal(at(a ?? '', 9, 13), '00005');
    assert.equal(at(b ?? '', 9, 13), '00006');
    assert.ok(r.value.every((rec) => rec.length === 240));
  });

  it('repassa vencimento e valor ao B, hoje iguais aos do A — e é decisão, não acaso', () => {
    const r = paymentRecords({
      bankCode: '237',
      batchNumber: 1,
      firstRecordNumber: 5,
      payee: PAYEE,
      paymentDate: PAY_DATE,
      valueCents: 5000,
      clearingHouse: TED_CLEARING,
      yourNumber: YOUR_NUMBER,
      tedPurpose: TED_PURPOSE,
      complementPurpose: COMPLEMENT_PURPOSE,
    });
    assert.ok(isOk(r));
    const [a, b] = r.value;

    assert.equal(at(b ?? '', 128, 135), '12082026');
    assert.equal(at(b ?? '', 136, 150), '000000000005000');

    assert.equal(at(b ?? '', 128, 135), at(a ?? '', 94, 101));
    assert.equal(at(b ?? '', 136, 150), at(a ?? '', 120, 134));
  });

  it('nunca emite o A sozinho', () => {
    const r = paymentRecords({
      bankCode: '237',
      batchNumber: 1,
      firstRecordNumber: 1,
      payee: PAYEE,
      paymentDate: PAY_DATE,
      valueCents: 1,
      clearingHouse: TED_CLEARING,
      yourNumber: YOUR_NUMBER,
      tedPurpose: TED_PURPOSE,
      complementPurpose: COMPLEMENT_PURPOSE,
    });
    assert.ok(isOk(r));
    assert.equal(r.value.length, 2);
  });

  it('propaga o erro do A sem emitir o B', () => {
    const r = paymentRecords({
      bankCode: '237',
      batchNumber: 1,
      firstRecordNumber: 1,
      payee: { ...PAYEE, document: 'nao-e-numero' },
      paymentDate: PAY_DATE,
      valueCents: 1,
      clearingHouse: TED_CLEARING,
      yourNumber: YOUR_NUMBER,
      tedPurpose: TED_PURPOSE,
      complementPurpose: COMPLEMENT_PURPOSE,
    });
    assert.ok(isErr(r));
  });
});
