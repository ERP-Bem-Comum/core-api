import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isOk } from '#src/shared/index.ts';
import { decomposePayeeAccount } from '#src/modules/financial/domain/payout/payee-account.ts';
import { segmentA } from '#src/modules/financial/adapters/cnab/multipag-segments.ts';
import type { PayeePaymentTarget } from '#src/modules/financial/domain/payout/types.ts';

const NBSP = ' ';
const ZWSP = '​';

const target = (patch: Partial<PayeePaymentTarget>): PayeePaymentTarget => ({
  bank: '237',
  agency: '1234-5',
  accountNumber: '123456',
  checkDigit: '7',
  pixKey: null,
  document: null,
  ...patch,
});

const BANKS = ['237', '1', '001', `237${NBSP}`, '\t237', ' 237 '];
const AGENCIES = [
  '1234-5',
  '0001-2',
  '0001',
  '00000',
  '1-2',
  `1234${NBSP}-${NBSP}5`,
  ' 1234 - 5 ',
  '12345-6',
];
const ACCOUNTS = ['123456', '123456-7', '123456-X', '123456789012', `123456${NBSP}`];
const DIGITS = ['7', 'X', 'x', '0', `7${NBSP}`];

describe('decomposePayeeAccount — o que passa cabe no segmento A', () => {
  it('todo cadastro aprovado produz campos com a largura exata das posições', () => {
    let checked = 0;
    for (const bank of BANKS) {
      for (const agency of AGENCIES) {
        for (const accountNumber of ACCOUNTS) {
          for (const checkDigit of DIGITS) {
            const r = decomposePayeeAccount(target({ bank, agency, accountNumber, checkDigit }));
            if (!isOk(r)) continue;
            checked += 1;
            const where = JSON.stringify({ bank, agency, accountNumber, checkDigit });
            assert.match(r.value.bankCode, /^\d{3}$/, where);
            assert.match(r.value.agency, /^\d{5}$/, where);
            assert.match(r.value.agencyDigit, /^[0-9X]?$/, where);
            assert.match(r.value.accountNumber, /^\d{12}$/, where);
            assert.match(r.value.accountDigit, /^[0-9X]$/, where);
          }
        }
      }
    }
    assert.ok(checked > 100, `esperava exercitar muitos aprovados, exercitou ${String(checked)}`);
  });

  it('todo cadastro aprovado monta um segmento A de 240 posições', () => {
    for (const agency of AGENCIES) {
      for (const accountNumber of ACCOUNTS) {
        const r = decomposePayeeAccount(target({ agency, accountNumber }));
        if (!isOk(r)) continue;
        const line = segmentA({
          bankCode: '237',
          batchNumber: 1,
          recordNumber: 1,
          payee: {
            name: 'FORNECEDOR TESTE',
            documentType: '2',
            document: '11222333000181',
            bankCode: r.value.bankCode,
            agency: r.value.agency,
            agencyDigit: r.value.agencyDigit,
            accountNumber: r.value.accountNumber,
            accountDigit: r.value.accountDigit,
          },
          yourNumber: '000001000001',
          paymentDate: new Date('2026-08-14T12:00:00Z'),
          valueCents: 123_456,
          clearingHouse: '018',
          tedPurpose: '00005',
          complementPurpose: 'CC',
        });
        assert.ok(isOk(line), `segmento A recusou cadastro aprovado: ${agency} / ${accountNumber}`);
        assert.equal(line.value.length, 240);
        assert.equal(line.value.slice(20, 23), r.value.bankCode);
        assert.equal(line.value.slice(23, 28), r.value.agency);
        assert.equal(line.value.slice(28, 29), r.value.agencyDigit.padEnd(1, ' '));
        assert.equal(line.value.slice(29, 41), r.value.accountNumber);
      }
    }
  });
});

describe('decomposePayeeAccount — whitespace invisível não decide pagamento', () => {
  for (const [nome, ws] of [
    ['espaço não-quebrável', NBSP],
    ['tabulação', '\t'],
    ['quebra de linha', '\n'],
  ] as const) {
    it(`tolera ${nome} nas bordas`, () => {
      const r = decomposePayeeAccount(
        target({
          bank: `${ws}237${ws}`,
          agency: `${ws}1234-3${ws}`,
          accountNumber: `${ws}123456${ws}`,
          checkDigit: `${ws}0${ws}`,
        }),
      );
      assert.ok(isOk(r), `esperava aprovar com ${nome}`);
      assert.equal(r.value.agency, '01234');
      assert.equal(r.value.agencyDigit, '3');
    });
  }

  it('recusa zero-width space, que não é whitespace em lugar nenhum', () => {
    const r = decomposePayeeAccount(target({ agency: `1234-3${ZWSP}` }));
    assert.ok(!isOk(r));
  });

  it('recusa dígito full-width', () => {
    const r = decomposePayeeAccount(target({ bank: '２３７' }));
    assert.ok(!isOk(r));
  });
});
