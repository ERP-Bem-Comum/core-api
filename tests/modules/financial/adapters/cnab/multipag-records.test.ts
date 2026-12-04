import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk } from '#src/shared/index.ts';
import {
  fileHeader,
  batchHeader,
  batchTrailer,
  fileTrailer,
  type CedenteHeaderData,
} from '#src/modules/financial/adapters/cnab/multipag-records.ts';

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

const AT = new Date(Date.UTC(2026, 7, 10, 14, 5, 9));

const TRANSFER_PROFILE = {
  serviceType: '20',
  launchForm: '41',
  batchLayoutVersion: '045',
  paymentIndicator: '01',
} as const;

const at = (line: string, from: number, to: number): string => line.slice(from - 1, to);

const line = (r: ReturnType<typeof fileHeader>): string => {
  assert.ok(isOk(r), `esperava ok, veio ${isErr(r) ? r.error : '?'}`);
  return r.value;
};

describe('Multipag — Header de Arquivo (tipo 0)', () => {
  const record = line(
    fileHeader({
      cedente: CEDENTE,
      bankName: 'BRADESCO',
      nsa: 42,
      generatedAt: AT,
      pixIdentification: null,
    }),
  );

  it('tem exatamente 240 posições', () => {
    assert.equal(record.length, 240);
  });

  it('abre com banco, lote 0000 e tipo de registro 0', () => {
    assert.equal(at(record, 1, 3), '237');
    assert.equal(at(record, 4, 7), '0000');
    assert.equal(at(record, 8, 8), '0');
  });

  it('carrega inscrição, convênio e conta do cedente nas posições do layout', () => {
    assert.equal(at(record, 18, 18), '2');
    assert.equal(at(record, 19, 32), '12345678000199');
    assert.equal(at(record, 53, 57), '01234');
    assert.equal(at(record, 59, 70), '000000567890');
  });

  it('escreve o convênio em 033-038 e deixa 039-052 em branco', () => {
    assert.equal(at(record, 33, 38), '000000');
    assert.equal(at(record, 39, 52), ' '.repeat(14));
    assert.equal(record.length, 240);
  });

  it('recusa convênio que não cabe em 6 posições, em vez de deixar o banco truncar', () => {
    const r = fileHeader({
      cedente: { ...CEDENTE, convenio: '0000001' },
      bankName: 'BRADESCO',
      nsa: 42,
      generatedAt: AT,
      pixIdentification: null,
    });
    assert.ok(isErr(r));
    assert.equal(r.error, 'convenio-field-overflow');
  });

  it('recusa convênio ausente, em vez de emitir o campo em branco', () => {
    const r = fileHeader({
      cedente: { ...CEDENTE, convenio: '   ' },
      bankName: 'BRADESCO',
      nsa: 42,
      generatedAt: AT,
      pixIdentification: null,
    });
    assert.ok(isErr(r));
    assert.equal(r.error, 'convenio-field-empty');
  });

  it('declara densidade de gravação dentro do domínio do layout', () => {
    assert.equal(at(record, 167, 171), '01600');
  });

  it('marca remessa, data, hora e NSA', () => {
    assert.equal(at(record, 143, 143), '1');
    assert.equal(at(record, 144, 151), '10082026');
    assert.equal(at(record, 152, 157), '140509');
    assert.equal(at(record, 158, 163), '000042');
  });

  it('declara a versão de layout de arquivo que o banco espera', () => {
    assert.equal(at(record, 164, 166), '089');
  });

  it('deixa 172-191 em branco no arquivo que não é de Pix', () => {
    assert.equal(at(record, 172, 174), '   ');
    assert.equal(at(record, 175, 191), ' '.repeat(17));
    assert.equal(record.length, 240);
  });

  it('escreve PIX em 172-174 e mantém 17 brancos em 175-191 no arquivo de Pix', () => {
    const pixRecord = line(
      fileHeader({
        cedente: CEDENTE,
        bankName: 'BRADESCO',
        nsa: 42,
        generatedAt: AT,
        pixIdentification: 'PIX',
      }),
    );

    assert.equal(at(pixRecord, 172, 174), 'PIX');
    assert.equal(at(pixRecord, 175, 191), ' '.repeat(17));
    assert.equal(pixRecord.length, 240);
  });

  it('não muda mais nada do header por ser arquivo de Pix', () => {
    const pixRecord = line(
      fileHeader({
        cedente: CEDENTE,
        bankName: 'BRADESCO',
        nsa: 42,
        generatedAt: AT,
        pixIdentification: 'PIX',
      }),
    );

    assert.equal(at(pixRecord, 1, 171), at(record, 1, 171));
    assert.equal(at(pixRecord, 175, 240), at(record, 175, 240));
  });

  it('recusa NSA que não cabe em 6 dígitos, em vez de truncar', () => {
    const r = fileHeader({
      cedente: CEDENTE,
      bankName: 'BRADESCO',
      nsa: 1234567,
      generatedAt: AT,
      pixIdentification: null,
    });
    assert.ok(isErr(r));
    assert.equal(r.error, 'numeric-field-overflow');
  });
});

describe('Multipag — Header de Lote (tipo 1)', () => {
  const record = line(batchHeader({ cedente: CEDENTE, batchNumber: 1, profile: TRANSFER_PROFILE }));

  it('tem exatamente 240 posições', () => {
    assert.equal(record.length, 240);
  });

  it('abre com banco, número do lote e tipo de registro 1', () => {
    assert.equal(at(record, 1, 3), '237');
    assert.equal(at(record, 4, 7), '0001');
    assert.equal(at(record, 8, 8), '1');
  });

  it('escreve o convênio em 033-038 e deixa 039-052 em branco', () => {
    assert.equal(at(record, 33, 38), '000000');
    assert.equal(at(record, 39, 52), ' '.repeat(14));
    assert.equal(record.length, 240);
  });

  it('recusa convênio que não cabe em 6 posições, em vez de deixar o banco truncar', () => {
    const r = batchHeader({
      cedente: { ...CEDENTE, convenio: '0000001' },
      batchNumber: 1,
      profile: TRANSFER_PROFILE,
    });
    assert.ok(isErr(r));
    assert.equal(r.error, 'convenio-field-overflow');
  });

  it('recusa convênio ausente, em vez de emitir o campo em branco', () => {
    const r = batchHeader({
      cedente: { ...CEDENTE, convenio: '' },
      batchNumber: 1,
      profile: TRANSFER_PROFILE,
    });
    assert.ok(isErr(r));
    assert.equal(r.error, 'convenio-field-empty');
  });

  it('marca operação C e escreve serviço, forma e versão de layout vindos do perfil', () => {
    assert.equal(at(record, 9, 9), 'C');
    assert.equal(at(record, 10, 11), TRANSFER_PROFILE.serviceType);
    assert.equal(at(record, 12, 13), TRANSFER_PROFILE.launchForm);
    assert.equal(at(record, 14, 16), TRANSFER_PROFILE.batchLayoutVersion);
  });

  it('a versão do layout acompanha o perfil, não uma constante do módulo', () => {
    const collection = line(
      batchHeader({
        cedente: CEDENTE,
        batchNumber: 1,
        profile: { ...TRANSFER_PROFILE, batchLayoutVersion: '040', paymentIndicator: null },
      }),
    );
    assert.equal(at(collection, 14, 16), '040');
  });

  it('emite o indicativo quando a seção o tem, e brancos quando não tem', () => {
    assert.equal(at(record, 223, 224), '01');
    assert.equal(at(record, 225, 230), ' '.repeat(6));

    const collection = line(
      batchHeader({
        cedente: CEDENTE,
        batchNumber: 1,
        profile: { ...TRANSFER_PROFILE, paymentIndicator: null },
      }),
    );
    assert.equal(at(collection, 223, 230), ' '.repeat(8));
    assert.equal(collection.length, 240);
  });
});

describe('Multipag — Trailer de Lote (tipo 5)', () => {
  const record = line(
    batchTrailer({ bankCode: '237', batchNumber: 1, recordCount: 4, totalCents: 123456 }),
  );

  it('tem exatamente 240 posições', () => {
    assert.equal(record.length, 240);
  });

  it('fecha o lote com tipo 5 e os totais de conferência', () => {
    assert.equal(at(record, 4, 7), '0001');
    assert.equal(at(record, 8, 8), '5');
    assert.equal(at(record, 18, 23), '000004');
    assert.equal(at(record, 24, 41), '000000000000123456');
  });
});

describe('Multipag — Trailer de Arquivo (tipo 9)', () => {
  const record = line(fileTrailer({ bankCode: '237', batchCount: 1, recordCount: 6 }));

  it('tem exatamente 240 posições', () => {
    assert.equal(record.length, 240);
  });

  it('usa o lote reservado 9999 e o tipo 9', () => {
    assert.equal(at(record, 4, 7), '9999');
    assert.equal(at(record, 8, 8), '9');
  });

  it('carrega quantidade de lotes e de registros do arquivo', () => {
    assert.equal(at(record, 18, 23), '000001');
    assert.equal(at(record, 24, 29), '000006');
  });
});

describe('Multipag — o envelope fecha sobre si mesmo', () => {
  it('a contagem declarada bate com as linhas efetivamente emitidas', () => {
    const detailCount = 2;
    const records = [
      line(
        fileHeader({
          cedente: CEDENTE,
          bankName: 'BRADESCO',
          nsa: 1,
          generatedAt: AT,
          pixIdentification: null,
        }),
      ),
      line(batchHeader({ cedente: CEDENTE, batchNumber: 1, profile: TRANSFER_PROFILE })),
      ...Array.from({ length: detailCount }, () => 'x'.repeat(240)),
      line(
        batchTrailer({
          bankCode: '237',
          batchNumber: 1,
          recordCount: detailCount + 2,
          totalCents: 1,
        }),
      ),
    ];
    const trailer = line(
      fileTrailer({ bankCode: '237', batchCount: 1, recordCount: records.length + 1 }),
    );

    assert.equal(at(trailer, 24, 29), '000006');
    assert.equal([...records, trailer].length, 6);
    assert.ok([...records, trailer].every((r) => r.length === 240));
  });
});
