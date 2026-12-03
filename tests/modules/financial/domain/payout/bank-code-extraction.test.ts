import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isOk } from '#src/shared/index.ts';
import {
  decomposePayeeAccount,
  readPayeeBankCode,
} from '#src/modules/financial/domain/payout/payee-account.ts';
import type { PayeePaymentTarget } from '#src/modules/financial/domain/payout/types.ts';

const withBank = (bank: string): PayeePaymentTarget => ({
  bank,
  agency: '1234-3',
  accountNumber: '123456',
  checkDigit: '0',
  pixKey: null,
  document: null,
});

const codeOf = (bank: string): string | null => {
  const r = decomposePayeeAccount(withBank(bank));
  return isOk(r) ? r.value.bankCode : null;
};

describe('readBankCode — as grafias que existem no cadastro real', () => {
  const REAL: readonly (readonly [string, string])[] = [
    ['260 - NU Pagamentos S.A. – Nubank', '260'],
    ['077 - Banco Inter S.A.', '077'],
    ['237 - Banco Bradesco S.A.', '237'],
    ['336 - Banco C6 S.A – C6 Bank', '336'],
    ['001 - Banco do Brasil S.A.', '001'],
    ['341 - Itaú Unibanco S.A.', '341'],
    ['033 - Banco Santander (Brasil) S.A.', '033'],
    ['290 - Pagseguro Internet S.A. – PagBank', '290'],
    ['348 - Banco XP S.A.', '348'],
  ];

  for (const [raw, expected] of REAL) {
    it(`extrai ${expected} de "${raw}"`, () => {
      assert.equal(codeOf(raw), expected);
    });
  }

  it('não se confunde com o travessão dentro do nome', () => {
    assert.equal(codeOf('260 - NU Pagamentos S.A. – Nubank'), '260');
    assert.equal(codeOf('336 - Banco C6 S.A – C6 Bank'), '336');
  });
});

describe('readBankCode — variações de formatação que o cadastro pode produzir', () => {
  it('aceita o código puro, sem nome (o que já funcionava)', () => {
    assert.equal(codeOf('237'), '237');
    assert.equal(codeOf('1'), '001');
  });

  it('alinha o código em três dígitos', () => {
    assert.equal(codeOf('1 - Banco do Brasil'), '001');
    assert.equal(codeOf('77 - Inter'), '077');
  });

  it('tolera espaçamento irregular em volta do separador', () => {
    for (const raw of ['237-Bradesco', '237 -Bradesco', '237  -  Bradesco', '  237 - Bradesco  ']) {
      assert.equal(codeOf(raw), '237', raw);
    }
  });

  it('aceita travessão e traço longo como separador', () => {
    assert.equal(codeOf('237 – Bradesco'), '237');
    assert.equal(codeOf('237 — Bradesco'), '237');
  });
});

describe('readBankCode — o que continua sendo inconvertível', () => {
  it('recusa nome sem código, mesmo contendo dígitos', () => {
    for (const raw of ['Bradesco S.A.', 'Banco 237', 'Itau 341 Unibanco', 'Banco do Brasil']) {
      assert.equal(codeOf(raw), null, raw);
    }
  });

  it('recusa prefixo numérico que não cabe em três dígitos', () => {
    assert.equal(codeOf('2371 - Banco'), null);
    assert.equal(codeOf('12345 - Banco'), null);
  });

  it('recusa código sem nome depois do separador', () => {
    assert.equal(codeOf('237 - '), null);
    assert.equal(codeOf('237-'), null);
  });

  it('recusa campo vazio ou só espaços', () => {
    assert.equal(codeOf(''), null);
    assert.equal(codeOf('   '), null);
  });

  it('recusa código colado ao nome sem separador', () => {
    assert.equal(codeOf('237 Bradesco'), null);
    assert.equal(codeOf('237Bradesco'), null);
  });
});

describe('readPayeeBankCode — lê a instituição sem exigir cadastro emitível', () => {
  const bankOf = (raw: string | null): string | null => {
    const r = readPayeeBankCode(raw);
    return isOk(r) ? r.value : null;
  };

  it('concorda com a decomposição completa quando o cadastro é válido', () => {
    for (const [raw, expected] of [
      ['237 - Banco Bradesco S.A.', '237'],
      ['001 - Banco do Brasil S.A.', '001'],
      ['77 - Inter', '077'],
    ] as const) {
      assert.equal(bankOf(raw), expected, raw);
      assert.equal(codeOf(raw), expected, `${raw} (decomposição completa)`);
    }
  });

  it('lê o banco mesmo quando o resto do cadastro é inválido', () => {
    const dvErrado: PayeePaymentTarget = {
      bank: '237 - Banco Bradesco S.A.',
      agency: '1234-5',
      accountNumber: '123456',
      checkDigit: '9',
      pixKey: null,
      document: null,
    };

    assert.equal(isOk(decomposePayeeAccount(dvErrado)), false, 'o emissor recusa, e deve recusar');
    assert.equal(bankOf(dvErrado.bank), '237', 'a medição continua sabendo de qual banco é');
  });

  it('devolve a lacuna nomeada quando o banco é ilegível — não string vazia', () => {
    const semCodigo = readPayeeBankCode('Banco sem código');
    assert.ok(!isOk(semCodigo));
    assert.deepEqual(semCodigo.error, { field: 'payee-bank-code', reason: 'unmappable' });

    const vazio = readPayeeBankCode('');
    assert.ok(!isOk(vazio));
    assert.deepEqual(vazio.error, { field: 'payee-bank-code', reason: 'missing' });
  });

  it('trata null, undefined e branco como ausência — as três formas que o cadastro produz', () => {
    for (const raw of [null, undefined, '   ']) {
      const r = readPayeeBankCode(raw);
      assert.ok(!isOk(r), String(raw));
      assert.equal(r.error.reason, 'missing', String(raw));
    }
  });
});
