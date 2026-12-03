import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import process from 'node:process';
import { sql } from 'drizzle-orm';

import { openMysqlFinancial } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleDocumentSummaryByIdsView } from '#src/modules/financial/adapters/persistence/repos/document-summary-by-ids-view.drizzle.ts';
import { createDrizzleDocumentRepository } from '#src/modules/financial/adapters/persistence/repos/document-repository.drizzle.ts';
import { createDrizzleSupplierViewStore } from '#src/modules/financial/adapters/persistence/repos/supplier-view-store.drizzle.ts';
import { createInMemoryContractCategorizationReadStore } from '#src/modules/contracts/public-api/index.ts';
import { createInMemoryCedenteAccountStore } from '#src/modules/financial/adapters/persistence/repos/cedente-account-store.in-memory.ts';
import { ClockReal } from '#src/shared/adapters/clock-real.ts';
import { saveDocument } from '#src/modules/financial/application/use-cases/save-document.ts';
import { noDuplicateDocuments } from '#tests/support/no-duplicate-documents.ts';
import { newUuid } from '#src/shared/utils/id.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';

if (!process.env['MYSQL_INTEGRATION']) {
  process.stdout.write(
    '[financial:document-summary-by-ids-view] MYSQL_INTEGRATION não definido — pulando integração.\n',
  );
} else {
  const connectionString =
    process.env['FINANCIAL_DATABASE_URL'] ??
    process.env['CONTRACTS_DATABASE_URL'] ??
    mysqlTestConnectionString();

  describe('DocumentSummaryByIdsView — Drizzle + MySQL (integração) (#358)', () => {
    let handle: FinancialMysqlHandle;

    before(async () => {
      const r = await openMysqlFinancial({ connectionString, applyMigrations: true, poolLimit: 3 });
      if (!r.ok) throw new Error(`[financial:document-summary-by-ids-view] conexão: ${r.error}`);
      handle = r.value;
    });

    after(async () => {
      await handle?.close();
    });

    const seedDocument = async (opts?: {
      documentNumber?: string;
      supplierRef?: string;
    }): Promise<{ documentId: string; supplierRef: string }> => {
      const documentNumber = opts?.documentNumber ?? `NF-${newUuid().slice(0, 8)}`;
      const supplierRef = opts?.supplierRef ?? newUuid();

      const save = saveDocument({
        repo: createDrizzleDocumentRepository(handle),
        clock: ClockReal(),
        documentIdentityReader: noDuplicateDocuments,
        contractCategorizationReader: createInMemoryContractCategorizationReadStore(),
        cedenteAccountStore: createInMemoryCedenteAccountStore(),
      });

      const created = await save({
        documentNumber,
        type: 'NFS-e',
        supplierRef,
        paymentMethod: 'PIX',
        grossValueCents: 5000,
        retentions: [],
        registeredTaxes: [],
        dueDate: new Date('2026-08-01T00:00:00.000Z'),
        description: null,
      });

      if (!created.ok) throw new Error(`setup: saveDocument ${created.error}`);
      return { documentId: String(created.value.documentId), supplierRef };
    };

    it('CI1: refs vazio → ok([])', async () => {
      const view = createDrizzleDocumentSummaryByIdsView(handle);
      const r = await view.getDocumentsSummaryByIds([]);
      assert.equal(r.ok, true);
      if (!r.ok) return;
      assert.equal(r.value.length, 0);
    });

    it('CI2: supplierRef com linha em fin_supplier_view → LEFT JOIN resolve supplierName/supplierDocument', async () => {
      const { documentId, supplierRef } = await seedDocument();

      const supplierStore = createDrizzleSupplierViewStore(handle, ClockReal());
      const upserted = await supplierStore.upsert({
        supplierRef,
        name: 'Fornecedor Conhecido Ltda',
        document: '12345678000199',
        occurredAt: new Date('2026-07-01T00:00:00.000Z'),
      });
      assert.equal(upserted.ok, true, JSON.stringify(upserted));

      const view = createDrizzleDocumentSummaryByIdsView(handle);
      const r = await view.getDocumentsSummaryByIds([documentId]);
      assert.equal(r.ok, true, JSON.stringify(r));
      if (!r.ok) return;

      assert.equal(r.value.length, 1);
      const row = r.value[0];
      assert.equal(row?.documentId, documentId);
      assert.equal(row?.supplierRef, supplierRef);
      assert.equal(row?.status, 'Open');
      assert.equal(row?.supplierName, 'Fornecedor Conhecido Ltda');
      assert.equal(row?.supplierDocument, '12345678000199');
      assert.ok(row?.dueDate instanceof Date, 'dueDate deve ser Date');
    });

    it('CI3: supplierRef SEM linha em fin_supplier_view → degradação graciosa (supplierName/supplierDocument null)', async () => {
      const { documentId, supplierRef } = await seedDocument();

      const supplierStore = createDrizzleSupplierViewStore(handle, ClockReal());
      const existing = await supplierStore.get(supplierRef);
      assert.equal(existing.ok, true);
      if (existing.ok) {
        assert.equal(existing.value, null, 'precondição: fornecedor NÃO resolvido no read-model');
      }

      const view = createDrizzleDocumentSummaryByIdsView(handle);
      const r = await view.getDocumentsSummaryByIds([documentId]);
      assert.equal(r.ok, true, JSON.stringify(r));
      if (!r.ok) return;

      assert.equal(r.value.length, 1);
      const row = r.value[0];
      assert.equal(row?.documentId, documentId);
      assert.equal(row?.supplierRef, supplierRef);
      assert.equal(row?.supplierName, null);
      assert.equal(row?.supplierDocument, null);
    });

    it('CI4: ref inexistente misturado a um conhecido → linha inexistente OMITIDA (missing derivado na borda)', async () => {
      const unknown = newUuid();
      const { documentId } = await seedDocument();

      const view = createDrizzleDocumentSummaryByIdsView(handle);
      const r = await view.getDocumentsSummaryByIds([unknown, documentId]);
      assert.equal(r.ok, true, JSON.stringify(r));
      if (!r.ok) return;

      const ids = new Set(r.value.map((row) => row.documentId));
      assert.equal(
        ids.has(unknown),
        false,
        'id inexistente não deve aparecer (nem erro, nem null-row)',
      );
      assert.equal(ids.has(documentId), true, 'id existente deve aparecer');
    });

    it('CI5: documento Paid com TODOS os títulos Reconciled → status derivado = "Reconciled" (ADR-0022)', async () => {
      const { documentId } = await seedDocument();
      await handle.db.execute(sql`UPDATE fin_documents SET status='Paid' WHERE id = ${documentId}`);
      await handle.db.execute(
        sql`UPDATE fin_payables SET status='Reconciled' WHERE document_id = ${documentId}`,
      );

      const view = createDrizzleDocumentSummaryByIdsView(handle);
      const r = await view.getDocumentsSummaryByIds([documentId]);
      assert.equal(r.ok, true, JSON.stringify(r));
      if (!r.ok) return;

      assert.equal(r.value.length, 1);
      assert.equal(r.value[0]?.status, 'Reconciled');
    });
  });
}
