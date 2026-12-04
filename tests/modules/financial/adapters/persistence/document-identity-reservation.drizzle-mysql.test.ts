import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import { randomInt } from 'node:crypto';
import { eq } from 'drizzle-orm';

import * as Money from '#src/shared/kernel/money.ts';
import { newUuid } from '#src/shared/utils/id.ts';
import { SupplierRef } from '#src/modules/partners/public-api/refs.ts';
import * as DocumentId from '#src/modules/financial/domain/shared/document-id.ts';
import * as Document from '#src/modules/financial/domain/document/document.ts';
import type { Document as AnyDocument } from '#src/modules/financial/domain/document/types.ts';
import {
  openMysqlFinancial,
  type FinancialMysqlHandle,
} from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleDocumentRepository } from '#src/modules/financial/adapters/persistence/repos/document-repository.drizzle.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';

const money = (cents: number): Money.Money => {
  const r = Money.fromCents(cents);
  if (!r.ok) throw new Error('test setup: money');
  return r.value;
};

const freshSupplier = (): SupplierRef => {
  const r = SupplierRef.rehydrate(newUuid());
  if (!r.ok) throw new Error('test setup: supplier');
  return r.value;
};

const freshAccessKey = (): string =>
  Array.from({ length: 44 }, () => String(randomInt(10))).join('');

const openDanfe = (supplier: SupplierRef, accessKey: string, documentNumber = '1245') => {
  const created = Document.create({
    id: DocumentId.generate(),
    documentNumber,
    series: '1',
    type: 'DANFE',
    supplier,
    paymentMethod: 'TED',
    grossValue: money(100000),
    sourceDiscounts: Money.ZERO,
    discounts: Money.ZERO,
    penalty: Money.ZERO,
    interest: Money.ZERO,
    retentions: [],
    registeredTaxes: [],
    dueDate: new Date('2026-12-30'),
    accessKey,
  });
  if (!created.ok) throw new Error(`test setup: create ${created.error}`);
  return { document: created.value.document, payables: created.value.payables };
};

const draftReceipt = (supplier: SupplierRef, documentNumber: string) => {
  const draft = Document.saveDraft({
    id: DocumentId.generate(),
    documentNumber,
    type: 'Recibo',
    supplier,
  });
  if (!draft.ok) throw new Error(`test setup: draft ${draft.error}`);
  return { document: draft.value.document, payables: null };
};

if (!process.env['MYSQL_INTEGRATION']) {
  process.stdout.write(
    '[financial:document-identity-reservation] MYSQL_INTEGRATION não definido — pulando.\n',
  );
} else {
  const connectionString =
    process.env['FINANCIAL_DATABASE_URL'] ??
    process.env['CONTRACTS_DATABASE_URL'] ??
    mysqlTestConnectionString();

  describe('fin_document_identities — reserva de identidade fiscal no save (integração)', () => {
    let handle: FinancialMysqlHandle;

    before(async () => {
      const r = await openMysqlFinancial({ connectionString, applyMigrations: true, poolLimit: 4 });
      if (!r.ok) throw new Error(`[document-identity-reservation] falha ao conectar: ${r.error}`);
      handle = r.value;
    });

    after(async () => {
      await handle?.close();
    });

    const reservationsOf = async (documentId: string) =>
      handle.db
        .select({
          identityKey: handle.schema.finDocumentIdentities.identityKey,
          kind: handle.schema.finDocumentIdentities.kind,
        })
        .from(handle.schema.finDocumentIdentities)
        .where(eq(handle.schema.finDocumentIdentities.documentId, documentId));

    it('duas gravações concorrentes da mesma chave: exatamente uma passa', async () => {
      const repoA = createDrizzleDocumentRepository(handle);
      const repoB = createDrizzleDocumentRepository(handle);
      const accessKey = freshAccessKey();
      const a = openDanfe(freshSupplier(), accessKey, '1');
      const b = openDanfe(freshSupplier(), accessKey, '2');

      const results = await Promise.all([repoA.save(a, []), repoB.save(b, [])]);

      assert.equal(results.filter((r) => r.ok).length, 1, JSON.stringify(results));
      assert.deepEqual(
        results.filter((r) => !r.ok),
        [{ ok: false, error: 'document-duplicate-access-key' }],
      );
    });

    it('duas gravações concorrentes do mesmo quarteto: exatamente uma passa', async () => {
      const repoA = createDrizzleDocumentRepository(handle);
      const repoB = createDrizzleDocumentRepository(handle);
      const supplier = freshSupplier();

      const results = await Promise.all([
        repoA.save(draftReceipt(supplier, '77'), []),
        repoB.save(draftReceipt(supplier, ' 77 '), []),
      ]);

      assert.equal(results.filter((r) => r.ok).length, 1, JSON.stringify(results));
      assert.deepEqual(
        results.filter((r) => !r.ok),
        [{ ok: false, error: 'document-duplicate-number' }],
      );
    });

    it('a recusa reverte a transação inteira: o documento recusado não fica gravado', async () => {
      const repo = createDrizzleDocumentRepository(handle);
      const accessKey = freshAccessKey();
      assert.equal((await repo.save(openDanfe(freshSupplier(), accessKey, '1'), [])).ok, true);
      const loser = openDanfe(freshSupplier(), accessKey, '2');

      const saved = await repo.save(loser, []);

      assert.deepEqual(saved, { ok: false, error: 'document-duplicate-access-key' });
      assert.deepEqual(await repo.findById(loser.document.id), {
        ok: false,
        error: 'document-not-found',
      });
    });

    it('o save grava uma reserva por identidade do documento', async () => {
      const repo = createDrizzleDocumentRepository(handle);
      const doc = openDanfe(freshSupplier(), freshAccessKey());

      assert.equal((await repo.save(doc, [])).ok, true);

      const kinds = (await reservationsOf(doc.document.id)).map((r) => r.kind).sort();
      assert.deepEqual(kinds, ['access-key', 'supplier-number']);
    });

    it('documento Recusado libera a identidade para outro documento', async () => {
      const repo = createDrizzleDocumentRepository(handle);
      const accessKey = freshAccessKey();
      const first = openDanfe(freshSupplier(), accessKey, '1');
      assert.equal((await repo.save(first, [])).ok, true);
      const refused = { ...first.document, status: 'Refused' } as unknown as AnyDocument;

      assert.equal((await repo.save({ document: refused, payables: null }, [], 0)).ok, true);

      assert.deepEqual(await reservationsOf(first.document.id), []);
      assert.equal((await repo.save(openDanfe(freshSupplier(), accessKey, '2'), [])).ok, true);
    });

    it('mudar a identidade de um documento libera a antiga e reserva a nova', async () => {
      const repo = createDrizzleDocumentRepository(handle);
      const supplier = freshSupplier();
      const draft = draftReceipt(supplier, '14');
      assert.equal((await repo.save(draft, [])).ok, true);
      const renumbered = { ...draft.document, documentNumber: '15' };

      assert.equal((await repo.save({ document: renumbered, payables: null }, [], 0)).ok, true);

      assert.equal((await repo.save(draftReceipt(supplier, '14'), [])).ok, true);
      assert.deepEqual(await repo.save(draftReceipt(supplier, '15'), []), {
        ok: false,
        error: 'document-duplicate-number',
      });
    });

    it('apagar o documento apaga as reservas dele', async () => {
      const repo = createDrizzleDocumentRepository(handle);
      const doc = openDanfe(freshSupplier(), freshAccessKey());
      assert.equal((await repo.save(doc, [])).ok, true);

      assert.equal((await repo.delete(doc.document.id, 0)).ok, true);

      assert.deepEqual(await reservationsOf(doc.document.id), []);
    });

    it("identityReservation 'skip' grava o documento sem reservar identidade", async () => {
      const repo = createDrizzleDocumentRepository(handle, { identityReservation: 'skip' });
      const accessKey = freshAccessKey();
      const a = openDanfe(freshSupplier(), accessKey, '1');
      const b = openDanfe(freshSupplier(), accessKey, '2');

      assert.equal((await repo.save(a, [])).ok, true);
      assert.equal((await repo.save(b, [])).ok, true);

      assert.deepEqual(await reservationsOf(a.document.id), []);
      assert.deepEqual(await reservationsOf(b.document.id), []);
    });
  });
}
