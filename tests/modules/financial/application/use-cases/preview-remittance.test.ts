import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isOk, isErr, ok, err } from '#src/shared/index.ts';
import { previewRemittance } from '#src/modules/financial/application/use-cases/preview-remittance.ts';
import type {
  RemittancePreviewReader,
  RemittancePreviewRow,
} from '#src/modules/financial/application/ports/remittance-preview-reader.ts';
import type { PayeePaymentTarget } from '#src/modules/financial/domain/payout/types.ts';
import type { CedenteAccountStore } from '#src/modules/financial/application/ports/cedente-account-store.ts';
import type { CedenteAccount } from '#src/modules/financial/domain/cedente/types.ts';
import * as CedenteAccountId from '#src/modules/financial/domain/cedente/cedente-account-id.ts';
import { createRemittanceBatchPlanner } from '#src/modules/financial/adapters/cnab/batch-planner.ts';

const PAYEE_DOCUMENT = '11222333000181';

const BANK_ACCOUNT_ONLY: PayeePaymentTarget = {
  bank: '237',
  agency: '1234-3',
  accountNumber: '123456',
  checkDigit: '0',
  pixKey: null,
  document: PAYEE_DOCUMENT,
};

const PIX_COMPLETE: PayeePaymentTarget = {
  ...BANK_ACCOUNT_ONLY,
  pixKey: { keyType: 'email', key: 'a@b.com' },
};

const PIX_KEY_ONLY: PayeePaymentTarget = {
  bank: null,
  agency: null,
  accountNumber: null,
  checkDigit: null,
  pixKey: { keyType: 'email', key: 'a@b.com' },
  document: PAYEE_DOCUMENT,
};

const NO_DESTINATION_NULLS: PayeePaymentTarget = {
  bank: null,
  agency: null,
  accountNumber: null,
  checkDigit: null,
  pixKey: null,
  document: null,
};

const NO_DESTINATION_BLANKS: PayeePaymentTarget = {
  bank: '',
  agency: '   ',
  accountNumber: '',
  checkDigit: '',
  pixKey: { keyType: 'email', key: '' },
  document: '',
};

const row = (over: Partial<RemittancePreviewRow>): RemittancePreviewRow => ({
  payableId: 'pay-1',
  documentId: 'doc-1',
  status: 'Approved',
  paymentMethod: 'TED',
  paymentDetail: null,
  valueCents: 10_000,
  payee: BANK_ACCOUNT_ONLY,
  ...over,
});

const reader = (rows: readonly RemittancePreviewRow[]): RemittancePreviewReader => ({
  loadPreviewRows: (ids) => Promise.resolve(ok(rows.filter((r) => ids.includes(r.payableId)))),
});

const CEDENTE_ACCOUNT_ID = CedenteAccountId.generate();

const CEDENTE_ACCOUNT: CedenteAccount = {
  id: CEDENTE_ACCOUNT_ID,
  bankCode: '237',
  agency: '1234',
  accountNumber: '567890',
  accountDigit: '1',
  convenio: '000000',
  document: '12345678000199',
  status: 'Active',
  nextNsa: 1,
};

const accountStore = (account: CedenteAccount | null): CedenteAccountStore =>
  ({
    findById: () => Promise.resolve(ok(account)),
  }) as unknown as CedenteAccountStore;

const runPreview = (deps: Readonly<{ preview: RemittancePreviewReader }>) => {
  const useCase = previewRemittance({
    preview: deps.preview,
    cedenteAccounts: accountStore(CEDENTE_ACCOUNT),
    batchPlanner: createRemittanceBatchPlanner(),
  });
  return (input: Readonly<{ payableIds: readonly string[] }>) =>
    useCase({ cedenteAccountId: CEDENTE_ACCOUNT_ID, payableIds: input.payableIds });
};

const line = (r: Awaited<ReturnType<ReturnType<typeof previewRemittance>>>, id: string) => {
  assert.ok(isOk(r));
  const found = r.value.lines.find((l) => l.payableId === id);
  assert.ok(found, `linha ${id} ausente no pré-voo`);
  return found;
};

describe('previewRemittance — responde por título, sem gerar arquivo', () => {
  it('classifica cada título pela regra da forma de pagamento', async () => {
    const rows = [
      row({ payableId: 'ted-ok' }),
      row({ payableId: 'ted-sem-banco', payee: NO_DESTINATION_NULLS }),
      row({ payableId: 'pix-ok', paymentMethod: 'PIX', payee: PIX_COMPLETE }),
      row({ payableId: 'pix-sem-chave', paymentMethod: 'PIX', payee: BANK_ACCOUNT_ONLY }),
      row({ payableId: 'pix-sem-conta', paymentMethod: 'PIX', payee: PIX_KEY_ONLY }),
      row({
        payableId: 'boleto-ok',
        paymentMethod: 'Boleto',
        paymentDetail: '23791234500000150000123456789012345678901234',
      }),
      row({ payableId: 'boleto-sem-linha', paymentMethod: 'Boleto', payee: NO_DESTINATION_NULLS }),
      row({
        payableId: 'guia-ok',
        paymentMethod: 'GuiaRecolhimento',
        paymentDetail: '23791234500000150000123456789012345678901234',
      }),
      row({ payableId: 'cambio', paymentMethod: 'Cambio' }),
    ];
    const ids = rows.map((r) => r.payableId);

    const r = await runPreview({ preview: reader(rows) })({ payableIds: ids });
    assert.ok(isOk(r));

    assert.equal(line(r, 'ted-ok').status, 'ready');
    assert.equal(line(r, 'ted-sem-banco').status, 'blocked');
    assert.equal(line(r, 'boleto-ok').status, 'ready');
    assert.equal(line(r, 'boleto-sem-linha').status, 'blocked');

    assert.equal(line(r, 'pix-ok').status, 'ready');

    assert.equal(line(r, 'guia-ok').status, 'no-issuer');

    assert.equal(line(r, 'pix-sem-conta').status, 'ready');
    assert.deepEqual(line(r, 'pix-sem-conta').missing, [], 'não há cadastro a cobrar');

    assert.equal(line(r, 'pix-sem-chave').status, 'blocked');
    assert.deepEqual(line(r, 'pix-sem-chave').missing, ['pix-key']);

    assert.equal(line(r, 'guia-ok').route, 'tax-guide');
    assert.deepEqual(line(r, 'guia-ok').missing, [], 'não há campo a apontar: o cadastro está bom');

    assert.equal(line(r, 'cambio').status, 'out-of-van');
    assert.equal(line(r, 'cambio').route, null);
  });

  it('devolve os campos faltantes em lista, não em mensagem', async () => {
    const rows = [row({ payableId: 'sem-nada', payee: NO_DESTINATION_NULLS })];
    const r = await runPreview({ preview: reader(rows) })({ payableIds: ['sem-nada'] });

    const l = line(r, 'sem-nada');
    assert.deepEqual(l.missing, [
      'payee-bank-code',
      'payee-agency',
      'payee-account-number',
      'payee-account-digit',
    ]);
  });

  it('ausência por string vazia e por null levam ao MESMO veredito', async () => {
    const rows = [
      row({ payableId: 'nulo', payee: NO_DESTINATION_NULLS }),
      row({ payableId: 'vazio', payee: NO_DESTINATION_BLANKS }),
      row({ payableId: 'pix-nulo', paymentMethod: 'PIX', payee: NO_DESTINATION_NULLS }),
      row({ payableId: 'pix-vazio', paymentMethod: 'PIX', payee: NO_DESTINATION_BLANKS }),
    ];
    const r = await runPreview({ preview: reader(rows) })({
      payableIds: rows.map((x) => x.payableId),
    });

    assert.deepEqual(line(r, 'vazio').missing, line(r, 'nulo').missing);
    assert.equal(line(r, 'vazio').status, line(r, 'nulo').status);
    assert.ok(line(r, 'pix-vazio').missing.includes('pix-key'));
    assert.deepEqual(line(r, 'pix-vazio').missing, line(r, 'pix-nulo').missing);
  });

  it('distingue campo a corrigir de campo a preencher', async () => {
    const rows = [
      row({ payableId: 'banco-nome', payee: { ...BANK_ACCOUNT_ONLY, bank: 'Bradesco S.A.' } }),
    ];
    const r = await runPreview({ preview: reader(rows) })({ payableIds: ['banco-nome'] });

    const l = line(r, 'banco-nome');
    assert.deepEqual(l.missing, ['payee-bank-code']);
    assert.equal(l.gaps[0]?.reason, 'unmappable');
  });
});

describe('previewRemittance — os números do pré-voo', () => {
  it('conta e soma os dois lados separadamente', async () => {
    const rows = [
      row({ payableId: 'a', valueCents: 10_000 }),
      row({ payableId: 'b', valueCents: 25_000 }),
      row({ payableId: 'c', valueCents: 7_000, payee: NO_DESTINATION_NULLS }),
      row({ payableId: 'd', valueCents: 3_000, payee: NO_DESTINATION_NULLS }),
      row({ payableId: 'e', valueCents: 99_000, paymentMethod: 'Cambio' }),
    ];
    const r = await runPreview({ preview: reader(rows) })({
      payableIds: ['a', 'b', 'c', 'd', 'e'],
    });
    assert.ok(isOk(r));

    assert.equal(r.value.readyCount, 2);
    assert.equal(r.value.blockedCount, 2);
    assert.equal(r.value.outOfVanCount, 1);
    assert.equal(r.value.readyTotalCents, 35_000);
    assert.equal(r.value.blockedTotalCents, 10_000);
    assert.equal(r.value.readyTotalCents + r.value.blockedTotalCents, 45_000);
  });
});

describe('previewRemittance — o que não pode sumir', () => {
  it('reporta o documento inexistente em vez de omiti-lo', async () => {
    const r = await runPreview({ preview: reader([row({ payableId: 'existe' })]) })({
      payableIds: ['existe', 'fantasma'],
    });
    assert.ok(isOk(r));
    assert.equal(r.value.lines.length, 2);
    assert.equal(line(r, 'fantasma').status, 'not-found');
    assert.equal(line(r, 'fantasma').valueCents, 0);
  });

  it('preserva a ordem em que o operador selecionou', async () => {
    const rows = [row({ payableId: 'x' }), row({ payableId: 'y' }), row({ payableId: 'z' })];
    const r = await runPreview({ preview: reader(rows) })({
      payableIds: ['z', 'x', 'y'],
    });
    assert.ok(isOk(r));
    assert.deepEqual(
      r.value.lines.map((l) => l.payableId),
      ['z', 'x', 'y'],
    );
  });

  it('título não aprovado (Draft/Open) vira not-approved, mesmo com cadastro apto', async () => {
    const rows = [
      row({ payableId: 'draft', status: 'Draft', paymentMethod: null }),
      row({ payableId: 'open', status: 'Open', payee: BANK_ACCOUNT_ONLY }),
    ];
    const r = await runPreview({ preview: reader(rows) })({
      payableIds: ['draft', 'open'],
    });
    assert.ok(isOk(r));
    assert.equal(line(r, 'draft').status, 'not-approved');
    assert.equal(line(r, 'open').status, 'not-approved');
    assert.equal(line(r, 'open').route, null);
    assert.equal(r.value.notApprovedCount, 2);
  });

  it('título já transmitido vira `transmitted` — nunca `ready`, nunca `not-approved`', async () => {
    const rows = [
      row({ payableId: 'ja-foi', status: 'Transmitted', payee: BANK_ACCOUNT_ONLY }),
      row({ payableId: 'pode-ir', status: 'Approved', payee: BANK_ACCOUNT_ONLY }),
    ];
    const r = await runPreview({ preview: reader(rows) })({
      payableIds: ['ja-foi', 'pode-ir'],
    });
    assert.ok(isOk(r));

    assert.equal(line(r, 'ja-foi').status, 'transmitted');
    assert.notEqual(
      line(r, 'ja-foi').status,
      'ready',
      'prometer `ready` faria a recusa chegar no último clique — o defeito da #792',
    );
    assert.notEqual(
      line(r, 'ja-foi').status,
      'not-approved',
      'mandaria o operador aprovar um título que já está aprovado e já foi ao banco',
    );
    assert.equal(r.value.transmittedCount, 1);
    assert.equal(r.value.notApprovedCount, 0, 'o balde de não-aprovado não absorve o transmitido');
  });

  it('o transmitido fica fora do lote, e não contamina o título que pode ir', async () => {
    const rows = [
      row({ payableId: 'ja-foi', status: 'Transmitted', payee: BANK_ACCOUNT_ONLY }),
      row({ payableId: 'pode-ir', status: 'Approved', payee: BANK_ACCOUNT_ONLY }),
    ];
    const r = await runPreview({ preview: reader(rows) })({
      payableIds: ['ja-foi', 'pode-ir'],
    });
    assert.ok(isOk(r));

    assert.equal(line(r, 'pode-ir').status, 'ready');
    assert.equal(r.value.readyCount, 1);
    assert.equal(
      r.value.readyTotalCents,
      line(r, 'pode-ir').valueCents,
      'o valor do transmitido não entra no total do que seria enviado',
    );
    assert.equal(line(r, 'ja-foi').route, null);
  });

  it('seleção vazia devolve pré-voo vazio, não erro', async () => {
    const r = await runPreview({ preview: reader([]) })({ payableIds: [] });
    assert.ok(isOk(r));
    assert.deepEqual(r.value.lines, []);
    assert.equal(r.value.readyCount, 0);
  });

  it('propaga a indisponibilidade da leitura', async () => {
    const broken: RemittancePreviewReader = {
      loadPreviewRows: () => Promise.resolve(err('remittance-preview-reader-unavailable' as const)),
    };
    const r = await runPreview({ preview: broken })({ payableIds: ['a'] });
    assert.ok(isErr(r));
    assert.equal(r.error, 'remittance-preview-unavailable');
  });
});

describe('previewRemittance — a composição dos lotes (#804, CA7)', () => {
  const OUTRO_BANCO: PayeePaymentTarget = { ...BANK_ACCOUNT_ONLY, bank: '341' };
  const TERCEIRO_BANCO: PayeePaymentTarget = { ...BANK_ACCOUNT_ONLY, bank: '033' };

  it('reparte a seleção em lotes por forma e banco do favorecido', async () => {
    const rows = [
      row({ payableId: 'a', payee: OUTRO_BANCO, valueCents: 100_00 }),
      row({ payableId: 'b', payee: TERCEIRO_BANCO, valueCents: 400_00 }),
      row({ payableId: 'c', payee: OUTRO_BANCO, valueCents: 23_25 }),
    ];
    const r = await runPreview({ preview: reader(rows) })({ payableIds: ['a', 'b', 'c'] });

    assert.ok(isOk(r));
    assert.equal(r.value.batches.length, 2);
    assert.deepEqual(
      r.value.batches.map((b) => ({ bank: b.payeeBankCode, n: b.count, total: b.totalCents })),
      [
        { bank: '341', n: 2, total: 123_25 },
        { bank: '033', n: 1, total: 400_00 },
      ],
    );
  });

  it('separa crédito no próprio banco de transferência interbancária', async () => {
    const rows = [
      row({ payableId: 'interno', payee: BANK_ACCOUNT_ONLY, valueCents: 10_00 }),
      row({ payableId: 'externo', payee: OUTRO_BANCO, valueCents: 20_00 }),
    ];
    const r = await runPreview({ preview: reader(rows) })({ payableIds: ['interno', 'externo'] });

    assert.ok(isOk(r));
    assert.equal(r.value.batches.length, 2);
    assert.notEqual(r.value.batches[0]?.launchForm, r.value.batches[1]?.launchForm);
  });

  it('só o que está pronto entra em lote — impedido e não-aprovado ficam de fora', async () => {
    const rows = [
      row({ payableId: 'ok', payee: OUTRO_BANCO, valueCents: 100_00 }),
      row({ payableId: 'sem-banco', payee: NO_DESTINATION_NULLS, valueCents: 50_00 }),
      row({ payableId: 'nao-aprovado', status: 'Draft', payee: OUTRO_BANCO, valueCents: 70_00 }),
    ];
    const r = await runPreview({ preview: reader(rows) })({
      payableIds: ['ok', 'sem-banco', 'nao-aprovado'],
    });

    assert.ok(isOk(r));
    assert.equal(r.value.batches.length, 1);
    assert.equal(r.value.batches[0]?.totalCents, 100_00);
  });

  it('a soma dos lotes bate com o total pronto do pré-voo', async () => {
    const rows = [
      row({ payableId: 'a', payee: OUTRO_BANCO, valueCents: 100_00 }),
      row({ payableId: 'b', payee: TERCEIRO_BANCO, valueCents: 250_00 }),
      row({ payableId: 'c', payee: NO_DESTINATION_NULLS, valueCents: 999_00 }),
    ];
    const r = await runPreview({ preview: reader(rows) })({ payableIds: ['a', 'b', 'c'] });

    assert.ok(isOk(r));
    const inBatches = r.value.batches.reduce((sum, b) => sum + b.totalCents, 0);
    assert.equal(inBatches, r.value.readyTotalCents);
  });

  it('seleção sem nenhum título pronto não inventa lote', async () => {
    const rows = [row({ payableId: 'x', payee: NO_DESTINATION_NULLS })];
    const r = await runPreview({ preview: reader(rows) })({ payableIds: ['x'] });

    assert.ok(isOk(r));
    assert.deepEqual(r.value.batches, []);
  });

  it('lotes + não planejado = a seleção inteira, em contagem e em valor', async () => {
    const rows = [
      row({ payableId: 'a', payee: OUTRO_BANCO, valueCents: 100_00 }),
      row({ payableId: 'b', payee: TERCEIRO_BANCO, valueCents: 250_00 }),
      row({ payableId: 'c', payee: NO_DESTINATION_NULLS, valueCents: 999_00 }),
      row({ payableId: 'd', status: 'Draft', payee: OUTRO_BANCO, valueCents: 70_00 }),
    ];
    const r = await runPreview({ preview: reader(rows) })({ payableIds: ['a', 'b', 'c', 'd'] });

    assert.ok(isOk(r));

    const batchedCount = r.value.batches.reduce((n, b) => n + b.count, 0);
    const batchedCents = r.value.batches.reduce((n, b) => n + b.totalCents, 0);

    assert.equal(
      batchedCount + r.value.unplannedCount,
      r.value.lines.length,
      'a contagem não fecha — a tela não conseguiria explicar a diferença',
    );
    assert.equal(
      batchedCents + r.value.unplannedTotalCents,
      rows.reduce((n, x) => n + x.valueCents, 0),
      'o valor não fecha',
    );
  });

  it('a seleção inteiramente planejável reporta zero, e não omite o par', async () => {
    const rows = [row({ payableId: 'a', payee: OUTRO_BANCO, valueCents: 100_00 })];
    const r = await runPreview({ preview: reader(rows) })({ payableIds: ['a'] });

    assert.ok(isOk(r));
    assert.equal(r.value.unplannedCount, 0);
    assert.equal(r.value.unplannedTotalCents, 0);
  });

  it('recusa quando a conta-cedente não existe, em vez de devolver lote vazio', async () => {
    const useCase = previewRemittance({
      preview: reader([row({ payableId: 'a' })]),
      cedenteAccounts: accountStore(null),
      batchPlanner: createRemittanceBatchPlanner(),
    });
    const r = await useCase({
      cedenteAccountId: CEDENTE_ACCOUNT_ID,
      payableIds: ['a'],
    });

    assert.ok(isErr(r));
    assert.equal(r.error, 'cedente-account-not-found');
  });
});
