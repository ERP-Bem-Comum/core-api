import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk } from '#src/shared/index.ts';
import {
  hasInscription,
  isCnabEmittableInscription,
  normalizeInscription,
} from '#src/modules/financial/domain/payout/inscription.ts';
import { inscription } from '#src/modules/financial/adapters/cnab/positional.ts';
import {
  fileHeader,
  batchHeader,
  type CedenteHeaderData,
} from '#src/modules/financial/adapters/cnab/multipag-records.ts';
import { segmentB, segmentBPix } from '#src/modules/financial/adapters/cnab/multipag-segments.ts';

const ALPHANUMERIC = '12ABC34501DE35';
const NUMERIC = '11222333000181';
const MASKED = '12.345.678/0001-99';

describe('#863 — a inscrição alfanumérica é recusada, nunca destruída', () => {
  it('o que o pré-voo recusa, o campo posicional também recusa', () => {
    assert.equal(isCnabEmittableInscription(ALPHANUMERIC), false);

    const r = inscription(ALPHANUMERIC, 14);
    assert.ok(isErr(r), 'o campo aceitou inscrição alfanumérica — ela sairia como OUTRA inscrição');
    assert.equal(r.error, 'inscription-alphanumeric-unsupported');
  });

  it('a regressão que este caso existe para impedir: as letras somem e o resto vira inscrição válida', () => {
    const whatDigitsWouldHaveDone = ALPHANUMERIC.replace(/\D/g, '').padStart(14, '0');

    assert.equal(whatDigitsWouldHaveDone, '00000123450135');
    assert.match(whatDigitsWouldHaveDone, /^\d{14}$/, 'e é por isso que ninguém percebia');

    const r = inscription(ALPHANUMERIC, 14);
    assert.ok(isErr(r));
  });

  it('o que o pré-voo aprova, o campo posicional escreve', () => {
    for (const raw of [NUMERIC, MASKED, '123']) {
      assert.equal(isCnabEmittableInscription(raw), true, raw);

      const r = inscription(raw, 14);
      assert.ok(isOk(r), `o campo recusou '${raw}', que o pré-voo aprova`);
      assert.equal(r.value, normalizeInscription(raw).padStart(14, '0'));
    }
  });

  it('máscara continua sendo removida, e não é confundida com conteúdo', () => {
    const r = inscription(MASKED, 14);
    assert.ok(isOk(r));
    assert.equal(r.value, '12345678000199');
  });

  it('inscrição vazia continua sendo erro de campo numérico, não de alfanumérico', () => {
    for (const raw of ['', '   ', '///']) {
      const r = inscription(raw, 14);
      assert.ok(isErr(r), raw);
      assert.equal(r.error, 'numeric-field-invalid', raw);
    }
  });

  it('"vazio" é a MESMA definição nos dois lados, pontuação inclusive', () => {
    for (const raw of ['', '   ', '///', '---', '.', './-']) {
      assert.equal(hasInscription(raw), false, `'${raw}' deveria contar como inscrição ausente`);

      const r = inscription(raw, 14);
      assert.ok(isErr(r), raw);
      assert.equal(
        r.error,
        'numeric-field-invalid',
        `'${raw}' saiu como alfanumérico — isso manda escalar ao banco um cadastro incompleto`,
      );
    }
  });

  it('estouro continua sendo estouro', () => {
    const r = inscription('1'.repeat(15), 14);
    assert.ok(isErr(r));
    assert.equal(r.error, 'numeric-field-overflow');
  });

  it('a normalização é a MESMA dos dois lados, caixa inclusive', () => {
    assert.equal(normalizeInscription('12abc34501de35'), ALPHANUMERIC);
    assert.equal(normalizeInscription('12.345.678/0001-99'), '12345678000199');
  });
});

const CEDENTE_ALPHANUMERIC: CedenteHeaderData = {
  bankCode: '237',
  documentType: '2',
  document: ALPHANUMERIC,
  convenio: '000000',
  agency: '1234',
  agencyDigit: '5',
  accountNumber: '567890',
  accountDigit: '1',
  accountAgencyDigit: '2',
  companyName: 'ASSOCIACAO BEM COMUM',
};

const PAYEE_ALPHANUMERIC = {
  name: 'FORNECEDOR TESTE',
  documentType: '2',
  document: ALPHANUMERIC,
} as const;

const TRANSFER_PROFILE = {
  serviceType: '20',
  launchForm: '41',
  batchLayoutVersion: '045',
  paymentIndicator: '01',
} as const;

const AT = new Date(Date.UTC(2026, 8, 8, 12, 0, 0));

describe('#863 — os registros do emissor recusam inscrição alfanumérica', () => {
  it('fileHeader (019-032, cedente) recusa', () => {
    const r = fileHeader({
      cedente: CEDENTE_ALPHANUMERIC,
      bankName: 'BRADESCO',
      nsa: 1,
      generatedAt: AT,
      pixIdentification: null,
    });
    assert.ok(isErr(r), 'o header do arquivo aceitou inscrição alfanumérica do cedente');
    assert.equal(r.error, 'inscription-alphanumeric-unsupported');
  });

  it('batchHeader (019-032, cedente) recusa', () => {
    const r = batchHeader({
      cedente: CEDENTE_ALPHANUMERIC,
      batchNumber: 1,
      profile: TRANSFER_PROFILE,
    });
    assert.ok(isErr(r), 'o header de lote aceitou inscrição alfanumérica do cedente');
    assert.equal(r.error, 'inscription-alphanumeric-unsupported');
  });

  it('segmentB (018-032, favorecido) recusa', () => {
    const r = segmentB({
      bankCode: '237',
      batchNumber: 1,
      recordNumber: 2,
      payee: PAYEE_ALPHANUMERIC,
      dueDate: AT,
      titleValueCents: 10000,
    });
    assert.ok(isErr(r), 'o Segmento B aceitou inscrição alfanumérica do favorecido');
    assert.equal(r.error, 'inscription-alphanumeric-unsupported');
  });

  it('segmentBPix (018-032, favorecido) recusa', () => {
    const r = segmentBPix({
      bankCode: '237',
      batchNumber: 1,
      recordNumber: 2,
      payee: PAYEE_ALPHANUMERIC,
      initiation: '04',
      pixKey: 'chave@exemplo.test',
    });
    assert.ok(isErr(r), 'o Segmento B de Pix aceitou inscrição alfanumérica do favorecido');
    assert.equal(r.error, 'inscription-alphanumeric-unsupported');
  });
});
