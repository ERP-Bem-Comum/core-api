import { describe, it, before, beforeEach, after } from 'node:test';
import { strict as assert } from 'node:assert';
import process from 'node:process';

import { openMysqlFinancial } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleVanReturnMatchReader } from '#src/modules/financial/adapters/persistence/repos/van-return-match-reader.drizzle.ts';
import {
  finDocuments,
  finPayables,
  finRemittancePayables,
  finRemittances,
} from '#src/modules/financial/adapters/persistence/schemas/mysql.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';

const REMITTANCE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ACCOUNT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const DOC_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const DOC_B = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

const PAY_A = 'cccccccc-cccc-4ccc-8ccc-11111111111a';
const PAY_B = 'dddddddd-dddd-4ddd-8ddd-11111111111b';
const DOC_C = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const PAY_C = 'ffffffff-ffff-4fff-8fff-11111111111c';

const FILE_NAME = 'PAG_000000.19082026120000_000001.REM';
const REF_A = '000000000001000001';
const REF_B = '000000000001000002';

if (!process.env['MYSQL_INTEGRATION']) {
  process.stdout.write('[financial:van-return-match] MYSQL_INTEGRATION não definido — pulando.\n');
} else {
  const connectionString =
    process.env['FINANCIAL_DATABASE_URL'] ??
    process.env['CONTRACTS_DATABASE_URL'] ??
    mysqlTestConnectionString();

  describe('VanReturnMatchReader — Drizzle + MySQL (integração)', () => {
    let handle: FinancialMysqlHandle;

    before(async () => {
      const r = await openMysqlFinancial({ connectionString, applyMigrations: true, poolLimit: 4 });
      if (!r.ok) throw new Error(`[financial:van-return-match] Falha ao conectar: ${r.error}`);
      handle = r.value;
    });

    const seedDocumentWithPayable = async (
      documentId: string,
      payableId: string,
    ): Promise<void> => {
      await handle.db.insert(finDocuments).values({
        id: documentId,
        status: 'Open',
        createdAt: new Date('2026-08-19T00:00:00.000Z'),
      });
      await handle.db.insert(finPayables).values({
        id: payableId,
        documentId,
        kind: 'Parent',
        status: 'Open',
        value: 250000,
        dueDate: new Date('2026-09-30T00:00:00.000Z'),
        paymentMethod: 'TED',
        createdAt: new Date('2026-08-19T00:00:00.000Z'),
      });
    };

    beforeEach(async () => {
      await handle.db.delete(finRemittancePayables);
      await handle.db.delete(finRemittances);
      await handle.db.delete(finPayables);
      await handle.db.delete(finDocuments);

      await seedDocumentWithPayable(DOC_A, PAY_A);
      await seedDocumentWithPayable(DOC_B, PAY_B);
      await seedDocumentWithPayable(DOC_C, PAY_C);

      await handle.db.insert(finRemittances).values({
        id: REMITTANCE,
        cedenteAccountId: ACCOUNT,
        nsa: 1,
        fileName: FILE_NAME,
        contentHash: 'a'.repeat(64),
        status: 'Transmitted',
        generatedAt: '2026-08-19 12:00:00.000',
      });
      await handle.db.insert(finRemittancePayables).values([
        { remittanceId: REMITTANCE, payableId: PAY_A, documentId: DOC_A, yourNumber: REF_A },
        { remittanceId: REMITTANCE, payableId: PAY_B, documentId: DOC_B, yourNumber: REF_B },
      ]);
    });

    after(async () => {
      await handle.db.delete(finRemittancePayables);
      await handle.db.delete(finRemittances);
      await handle.db.delete(finPayables);
      await handle.db.delete(finDocuments);
      await handle?.close();
    });

    it('encontra os vínculos pelas chaves pedidas, com o nome do arquivo pelo JOIN', async () => {
      const reader = createDrizzleVanReturnMatchReader(handle);

      const found = await reader.findByYourNumbers([REF_A, REF_B]);
      assert.ok(found.ok);
      assert.equal(found.value.length, 2);

      const a = found.value.find((r) => r.yourNumber === REF_A);
      assert.equal(a?.documentId, DOC_A);
      assert.equal(a?.remittanceId, REMITTANCE);
      assert.equal(a?.fileName, FILE_NAME, 'o JOIN é o que permite dizer de qual envio veio');
    });

    it('a resposta é um conjunto: a ordem da pergunta não atravessa o port', async () => {
      const reader = createDrizzleVanReturnMatchReader(handle);

      const found = await reader.findByYourNumbers([REF_B, REF_A]);
      assert.ok(found.ok);
      assert.deepEqual(
        found.value.map((r) => r.yourNumber).sort(),
        [REF_A, REF_B],
        'os mesmos vínculos, seja qual for a ordem da pergunta',
      );
    });

    it('chave desconhecida não vem na resposta — ausência é informação, não erro', async () => {
      const reader = createDrizzleVanReturnMatchReader(handle);

      const found = await reader.findByYourNumbers([REF_A, 'REFERENCIA-DE-OUTRO-CONVENIO']);
      assert.ok(found.ok, 'a caixa é compartilhada: referência alheia é NORMAL');
      assert.deepEqual(
        found.value.map((r) => r.yourNumber),
        [REF_A],
      );
    });

    it('lista vazia devolve vazio sem tocar o banco', async () => {
      const reader = createDrizzleVanReturnMatchReader(handle);
      const found = await reader.findByYourNumbers([]);
      assert.ok(found.ok);
      assert.deepEqual(found.value, []);
    });

    it('a UNIQUE de `your_number` existe de verdade e recusa referência repetida', async () => {
      await assert.rejects(
        handle.db.insert(finRemittancePayables).values({
          remittanceId: REMITTANCE,
          payableId: PAY_C,
          documentId: DOC_C,
          yourNumber: REF_A,
        }),
      );
    });

    it('busca em lote acima do teto de chunk continua completa', async () => {
      const reader = createDrizzleVanReturnMatchReader(handle);

      const muitas = [
        ...Array.from({ length: 599 }, (_, i) => `INEXISTENTE-${String(i).padStart(6, '0')}`),
        REF_A,
      ];

      const found = await reader.findByYourNumbers(muitas);
      assert.ok(found.ok);
      assert.deepEqual(
        found.value.map((r) => r.yourNumber),
        [REF_A],
      );
    });
  });
}
