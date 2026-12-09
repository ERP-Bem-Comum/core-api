import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk, ok } from '#src/shared/index.ts';
import type { UserRef } from '#src/shared/kernel/user-ref.ts';
import { previewRemittance } from '#src/modules/financial/application/use-cases/preview-remittance.ts';
import { generateRemittance } from '#src/modules/financial/application/use-cases/generate-remittance.ts';
import type {
  RemittancePreviewReader,
  RemittancePreviewRow,
} from '#src/modules/financial/application/ports/remittance-preview-reader.ts';
import type { RemittancePaymentReader } from '#src/modules/financial/application/ports/remittance-payment-reader.ts';
import type { CedenteAccountStore } from '#src/modules/financial/application/ports/cedente-account-store.ts';
import { createInMemoryCedenteAccountStore } from '#src/modules/financial/adapters/persistence/repos/cedente-account-store.in-memory.ts';
import { createInMemoryRemittanceRepository } from '#src/modules/financial/adapters/persistence/repos/remittance-repository.in-memory.ts';
import { createInMemoryVanStorage } from '#src/modules/financial/adapters/van/van-storage.in-memory.ts';
import { createRemittanceBatchPlanner } from '#src/modules/financial/adapters/cnab/batch-planner.ts';
import { createBradescoMultipagTranslator } from '#src/modules/financial/adapters/cnab/bradesco-multipag-translator.ts';
import { inspectRemittanceFile } from '#src/modules/financial/adapters/cnab/remittance-inspector.ts';
import * as CedenteAccountId from '#src/modules/financial/domain/cedente/cedente-account-id.ts';
import * as RemittanceId from '#src/modules/financial/domain/remittance/remittance-id.ts';
import { create as createAccount } from '#src/modules/financial/domain/cedente/cedente-account.ts';

const NOW = new Date(Date.UTC(2026, 7, 11, 14, 26, 5));
const PAYMENT_DATE = new Date(Date.UTC(2026, 7, 12));

const PAYABLE_ID = 'pay-pix-1';
const DOCUMENT_ID = 'doc-pix-1';

const PAYEE_DOCUMENT = '00000000000191';
const PIX_KEY = '00000000-0000-4000-8000-000000000000';
const VALUE_CENTS = 100_00;

const CEDENTE_ACCOUNT_ID = CedenteAccountId.generate();

const previewRow: RemittancePreviewRow = {
  payableId: PAYABLE_ID,
  documentId: DOCUMENT_ID,
  status: 'Approved',
  paymentMethod: 'PIX',
  paymentDetail: null,
  valueCents: VALUE_CENTS,
  payee: {
    bank: null,
    agency: null,
    accountNumber: null,
    checkDigit: null,
    pixKey: { keyType: 'random-key', key: PIX_KEY },
    document: PAYEE_DOCUMENT,
  },
};

const previewReader: RemittancePreviewReader = {
  loadPreviewRows: (ids) => Promise.resolve(ok(ids.includes(PAYABLE_ID) ? [previewRow] : [])),
};

const paymentReader: RemittancePaymentReader = {
  loadPayments: (ids) =>
    Promise.resolve(
      ok(
        ids.includes(PAYABLE_ID)
          ? [
              {
                payableId: PAYABLE_ID,
                documentId: DOCUMENT_ID,
                route: 'pix' as const,
                payee: {
                  name: 'FORNECEDOR PIX',
                  documentType: '2' as const,
                  document: PAYEE_DOCUMENT,
                },
                pixKey: PIX_KEY,
                pixKeyType: 'random-key',
                valueCents: VALUE_CENTS,
                paymentDate: PAYMENT_DATE,
              },
            ]
          : [],
      ),
    ),
};

const setup = async () => {
  const accounts = createInMemoryCedenteAccountStore();
  const remittances = createInMemoryRemittanceRepository({
    payableStatuses: { [PAYABLE_ID]: 'Approved' },
  });
  const storage = createInMemoryVanStorage();

  const acc = createAccount({
    id: CEDENTE_ACCOUNT_ID,
    bankCode: '237',
    agency: '1234',
    accountNumber: '567890',
    accountDigit: '1',
    convenio: '000000',
    document: '12345678000199',
    bankName: 'BRADESCO',
  });
  assert.ok(isOk(acc));
  await accounts.create(acc.value);

  return {
    storage,
    preview: previewRemittance({
      preview: previewReader,
      cedenteAccounts: accounts as unknown as CedenteAccountStore,
      batchPlanner: createRemittanceBatchPlanner(),
    }),
    generate: generateRemittance({
      cedenteAccounts: accounts,
      remittances,
      payments: paymentReader,
      translator: createBradescoMultipagTranslator(),
      storage,
      now: () => NOW,
      newRemittanceId: RemittanceId.generate,
      contentHasher: { sha256HexOfText: (c: string) => `h${String(c.length)}` },
    }),
  };
};

const at = (line: string, from: number, to: number): string => line.slice(from - 1, to);

describe('#948 CA6 — o Pix vai do pré-voo ao objeto no armazenamento', () => {
  it('o pré-voo aprova, a geração emite e o objeto depositado tem a estrutura que o banco validou', async () => {
    const s = await setup();

    const preview = await s.preview({
      cedenteAccountId: CEDENTE_ACCOUNT_ID,
      payableIds: [PAYABLE_ID],
    });
    assert.ok(isOk(preview), `pré-voo falhou: ${isErr(preview) ? preview.error : '?'}`);

    assert.equal(preview.value.readyCount, 1, 'o pré-voo não aprovou o título de Pix');
    assert.equal(preview.value.lines[0]?.route, 'pix');
    assert.equal(preview.value.unplannedCount, 0);
    assert.equal(preview.value.batches.length, 1);
    assert.equal(preview.value.batches[0]?.launchForm, '45');

    const generated = await s.generate({
      cedenteAccountId: CEDENTE_ACCOUNT_ID,
      payableIds: [PAYABLE_ID],
      generatedBy: '7c2d9a51-3f4e-4b8a-9c1d-2e5f6a7b8c9d' as UserRef,
    });
    assert.ok(isOk(generated), `geração falhou: ${isErr(generated) ? generated.error : '?'}`);

    assert.equal(generated.value.files.length, 1);
    const file = generated.value.files[0];
    assert.ok(file !== undefined);
    assert.equal(file.totalCents, VALUE_CENTS);

    assert.equal(file.objectKey, `saida/${file.fileName}`);
    const stored = await s.storage.getText(file.objectKey);
    assert.ok(isOk(stored), 'o arquivo não chegou ao armazenamento');

    const content = stored.value;
    assert.deepEqual(
      inspectRemittanceFile(content),
      [],
      'o objeto depositado tem defeito de forma',
    );

    const lines = content.split(/\r?\n/).filter((l) => l.length > 0);

    assert.equal(lines.length, 6, 'o arquivo de Pix por chave tem 6 registros');

    assert.equal(
      lines.filter((l) => at(l, 8, 8) === '3' && at(l, 14, 14) === 'J').length,
      0,
      'apareceu Segmento J num arquivo de Pix',
    );

    const [header, batchHeader, segmentA, segmentB] = lines;
    assert.ok(header !== undefined && batchHeader !== undefined);
    assert.ok(segmentA !== undefined && segmentB !== undefined);

    assert.equal(at(header, 172, 174), 'PIX', 'header de arquivo sem a literal PIX (172-174)');
    assert.equal(at(batchHeader, 12, 13), '45', 'forma de lançamento não é a modalidade 45');
    assert.equal(at(batchHeader, 14, 16), '045', 'versão do layout de lote');
    assert.equal(at(segmentA, 15, 15), '0', 'código de movimento');
    assert.equal(at(segmentA, 16, 17), '09', 'instrução — pagamento bloqueado para autorização');
    assert.equal(at(segmentA, 18, 20), '009', 'câmara centralizadora');
    assert.equal(
      at(segmentA, 21, 42),
      '0'.repeat(22),
      'banco, agência e conta do favorecido deveriam sair ZERADOS (laudo de 05/09)',
    );
    assert.equal(at(segmentA, 43, 43), ' ', 'DV agência/conta sai em branco (#754)');
    assert.equal(at(segmentB, 15, 17), '04 ', 'G100 — chave aleatória, alfa à ESQUERDA, não `004`');
    assert.equal(at(segmentB, 233, 240), '0'.repeat(8), 'ISPB do PSP do recebedor');
  });
});
