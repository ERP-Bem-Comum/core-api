import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { planRemittanceBatches } from '#src/modules/financial/adapters/cnab/batch-planner.ts';
import type { PlannablePayment } from '#src/modules/financial/application/ports/remittance-batch-planner.ts';

const CEDENTE_BANK = '237';

const transfer = (payeeBankCode: string, valueCents: number): PlannablePayment => ({
  route: 'transfer',
  payeeBankCode,
  barcode: null,
  valueCents,
});

const billet = (barcode: string, valueCents: number): PlannablePayment => ({
  route: 'billet',
  payeeBankCode: null,
  barcode,
  valueCents,
});

const plan = (payments: readonly PlannablePayment[]) =>
  planRemittanceBatches({ cedenteBankCode: CEDENTE_BANK, payments });

describe('Planejador de lotes — a mesma régua do emissor', () => {
  it('separa favorecidos de bancos distintos em lotes próprios', () => {
    const result = plan([transfer('260', 100_00), transfer('555', 400_00), transfer('260', 23_25)]);

    assert.equal(result.batches.length, 2);
    assert.deepEqual(
      result.batches.map((b) => ({ bank: b.payeeBankCode, count: b.count, total: b.totalCents })),
      [
        { bank: '260', count: 2, total: 123_25 },
        { bank: '555', count: 1, total: 400_00 },
      ],
    );
  });

  it('mantém favorecidos do mesmo banco num lote só e preserva a ordem de aparição', () => {
    const result = plan([transfer('341', 10_00), transfer('033', 20_00), transfer('341', 30_00)]);

    assert.equal(result.batches.length, 2);
    assert.deepEqual(
      result.batches.map((b) => b.payeeBankCode),
      ['341', '033'],
    );
    assert.equal(result.batches[0]?.count, 2);
  });

  it('normaliza o código do banco antes de agrupar', () => {
    const result = plan([transfer('33', 10_00), transfer('033', 20_00)]);

    assert.equal(result.batches.length, 1);
    assert.equal(result.batches[0]?.payeeBankCode, '033');
    assert.equal(result.batches[0]?.totalCents, 30_00);
  });

  it('distingue crédito em conta de TED pela comparação com o banco do cedente', () => {
    const result = plan([transfer(CEDENTE_BANK, 10_00), transfer('341', 20_00)]);

    assert.equal(result.batches.length, 2);
    const forms = result.batches.map((b) => b.launchForm);
    assert.notEqual(forms[0], forms[1], 'mesmo banco e outro banco não compartilham forma');
  });

  it('agrupa boleto pela forma, sem banco de favorecido', () => {
    const result = plan([billet('2'.repeat(44), 50_00)]);

    assert.equal(result.batches.length, 1);
    assert.equal(result.batches[0]?.payeeBankCode, null);
    assert.equal(result.batches[0]?.totalCents, 50_00);
  });

  it('devolve nenhum lote para seleção vazia, em vez de um lote vazio', () => {
    assert.deepEqual(plan([]).batches, []);
  });
});

describe('Planejador de lotes — o que NÃO entra em lote algum', () => {
  it('contabiliza rota sem emissor com o valor que ficou de fora', () => {
    const result = plan([
      transfer('341', 100_00),
      { route: 'tax-guide', payeeBankCode: null, barcode: null, valueCents: 70_00 },
    ]);

    assert.equal(result.batches.length, 1);
    assert.equal(result.batches[0]?.totalCents, 100_00);
    assert.equal(result.unplannedCount, 1);
    assert.equal(result.unplannedTotalCents, 70_00);
  });

  it('contabiliza favorecido sem banco no cadastro', () => {
    const result = plan([
      { route: 'transfer', payeeBankCode: null, barcode: null, valueCents: 30_00 },
      transfer('341', 10_00),
    ]);

    assert.equal(result.unplannedCount, 1);
    assert.equal(result.unplannedTotalCents, 30_00);
  });

  it('contabiliza banco que não normaliza, em vez de agrupar pelo código cru', () => {
    const result = plan([transfer('BRADESCO', 25_00), transfer('341', 10_00)]);

    assert.equal(result.batches.length, 1);
    assert.equal(result.unplannedCount, 1);
    assert.equal(result.unplannedTotalCents, 25_00);
  });

  it('os lotes mais o não planejado somam a seleção inteira', () => {
    const payments = [
      transfer('341', 100_00),
      transfer('033', 50_00),
      { route: 'tax-guide' as const, payeeBankCode: null, barcode: null, valueCents: 7_00 },
      transfer('341', 25_00),
    ];
    const result = plan(payments);

    const inBatches = result.batches.reduce((sum, b) => sum + b.totalCents, 0);
    const selection = payments.reduce((sum, p) => sum + p.valueCents, 0);

    assert.equal(inBatches + result.unplannedTotalCents, selection);
  });

  it('seleção inteiramente planejável não reporta valor de fora', () => {
    const result = plan([transfer('341', 10_00)]);

    assert.equal(result.unplannedCount, 0);
    assert.equal(result.unplannedTotalCents, 0);
  });
});
