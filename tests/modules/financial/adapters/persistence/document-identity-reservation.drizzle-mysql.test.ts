import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import { randomInt } from 'node:crypto';
import process from 'node:process';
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
import { countDeadlocksDuring } from '#tests/support/innodb-deadlocks.ts';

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

const openReceipt = (supplier: SupplierRef, documentNumber: string, series = '') => {
  const created = Document.create({
    id: DocumentId.generate(),
    documentNumber,
    series,
    type: 'Recibo',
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
      const r = await openMysqlFinancial({
        connectionString,
        applyMigrations: true,
        poolLimit: 10,
      });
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

      const results = await Promise.all([repoA.create(a, []), repoB.create(b, [])]);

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
        repoA.create(openReceipt(supplier, '77'), []),
        repoB.create(openReceipt(supplier, ' 77 '), []),
      ]);

      assert.equal(results.filter((r) => r.ok).length, 1, JSON.stringify(results));
      assert.deepEqual(
        results.filter((r) => !r.ok),
        [{ ok: false, error: 'document-duplicate-number' }],
      );
    });

    it('oito lançamentos concorrentes da mesma chave de acesso: um passa, sete recebem duplicidade, sem deadlock', async () => {
      const repo = createDrizzleDocumentRepository(handle);
      const accessKey = freshAccessKey();
      const docs = Array.from({ length: 8 }, (_unused, i) =>
        openDanfe(freshSupplier(), accessKey, String(i + 1)),
      );

      let results: Awaited<ReturnType<typeof repo.create>>[] = [];
      const deadlocks = await countDeadlocksDuring(handle.db, async () => {
        results = await Promise.all(docs.map(async (d) => repo.create(d, [])));
      });

      assert.deepEqual(
        results.map((r) => (r.ok ? 'ok' : r.error)).sort(),
        ['ok', ...Array.from({ length: 7 }, () => 'document-duplicate-access-key')].sort(),
      );
      assert.equal(deadlocks, 0, `o InnoDB registrou ${String(deadlocks)} deadlock(s)`);
    });

    it('oito lançamentos concorrentes da mesma nota (fornecedor, número, série e chave): só um é gravado', async () => {
      const repo = createDrizzleDocumentRepository(handle);
      const supplier = freshSupplier();
      const accessKey = freshAccessKey();
      const docs = Array.from({ length: 8 }, () => openDanfe(supplier, accessKey, '900'));

      let results: Awaited<ReturnType<typeof repo.create>>[] = [];
      const deadlocks = await countDeadlocksDuring(handle.db, async () => {
        results = await Promise.all(docs.map(async (d) => repo.create(d, [])));
      });

      assert.equal(results.filter((r) => r.ok).length, 1, JSON.stringify(results));
      for (const refused of results.filter((r) => !r.ok)) {
        assert.match(refused.ok ? '' : refused.error, /^document-duplicate-(access-key|number)$/);
      }
      const stored = await handle.db
        .select({ id: handle.schema.finDocuments.id })
        .from(handle.schema.finDocuments)
        .where(eq(handle.schema.finDocuments.accessKey, accessKey));
      assert.equal(stored.length, 1, 'a mesma nota foi gravada mais de uma vez');
      assert.equal(deadlocks, 0, `o InnoDB registrou ${String(deadlocks)} deadlock(s)`);
    });

    it('a recusa reverte a transação inteira: o documento recusado não fica gravado', async () => {
      const repo = createDrizzleDocumentRepository(handle);
      const accessKey = freshAccessKey();
      assert.equal((await repo.create(openDanfe(freshSupplier(), accessKey, '1'), [])).ok, true);
      const loser = openDanfe(freshSupplier(), accessKey, '2');

      const saved = await repo.create(loser, []);

      assert.deepEqual(saved, { ok: false, error: 'document-duplicate-access-key' });
      assert.deepEqual(await repo.findById(loser.document.id), {
        ok: false,
        error: 'document-not-found',
      });
    });

    it('o save grava uma reserva por identidade do documento', async () => {
      const repo = createDrizzleDocumentRepository(handle);
      const doc = openDanfe(freshSupplier(), freshAccessKey());

      assert.equal((await repo.create(doc, [])).ok, true);

      const kinds = (await reservationsOf(doc.document.id)).map((r) => r.kind).sort();
      assert.deepEqual(kinds, ['access-key', 'supplier-number']);
    });

    it('documento Recusado libera a identidade para outro documento', async () => {
      const repo = createDrizzleDocumentRepository(handle);
      const accessKey = freshAccessKey();
      const first = openDanfe(freshSupplier(), accessKey, '1');
      assert.equal((await repo.create(first, [])).ok, true);
      const refused = { ...first.document, status: 'Refused' } as unknown as AnyDocument;

      assert.equal((await repo.save({ document: refused, payables: null }, [], 0)).ok, true);

      assert.deepEqual(await reservationsOf(first.document.id), []);
      assert.equal((await repo.create(openDanfe(freshSupplier(), accessKey, '2'), [])).ok, true);
    });

    it('mudar a identidade de um documento libera a antiga e reserva a nova', async () => {
      const repo = createDrizzleDocumentRepository(handle);
      const supplier = freshSupplier();
      const { document, payables } = openReceipt(supplier, '14');
      assert.equal((await repo.create({ document, payables }, [])).ok, true);
      const renumbered = { ...document, documentNumber: '15' };

      assert.equal((await repo.save({ document: renumbered, payables }, [], 0)).ok, true);

      assert.equal((await repo.create(openReceipt(supplier, '14'), [])).ok, true);
      assert.deepEqual(await repo.create(openReceipt(supplier, '15'), []), {
        ok: false,
        error: 'document-duplicate-number',
      });
    });

    describe('par legado com a mesma chave e sem reserva', () => {
      const legacyPair = async () => {
        const legacyRepo = createDrizzleDocumentRepository(handle, { identityReservation: 'skip' });
        const supplier = freshSupplier();
        const number = `L${String(randomInt(1_000_000))}`;
        const a = openReceipt(supplier, number);
        const b = openReceipt(supplier, number);
        assert.equal((await legacyRepo.create(a, [])).ok, true);
        assert.equal((await legacyRepo.create(b, [])).ok, true);
        return { supplier, number, a, b };
      };

      it('o save de uma transição do primeiro reserva a chave gravada quando ela está livre', async () => {
        const repo = createDrizzleDocumentRepository(handle);
        const { a } = await legacyPair();

        assert.equal((await repo.save(a, [], 0)).ok, true);

        assert.equal((await reservationsOf(a.document.id)).length, 1);
      });

      it('o segundo segue transitando sem erro de duplicidade e sem tomar a reserva do primeiro', async () => {
        const repo = createDrizzleDocumentRepository(handle);
        const { a, b } = await legacyPair();
        assert.equal((await repo.save(a, [], 0)).ok, true);

        const saved = await repo.save(b, [], 0);

        assert.deepEqual(saved, { ok: true, value: undefined });
        assert.deepEqual(await reservationsOf(b.document.id), []);
        assert.equal((await reservationsOf(a.document.id)).length, 1);
      });

      it('o legado que ficou sem reserva a assume quando o dono da chave é recusado', async () => {
        const repo = createDrizzleDocumentRepository(handle);
        const legacyRepo = createDrizzleDocumentRepository(handle, { identityReservation: 'skip' });
        const accessKey = freshAccessKey();
        const a = openDanfe(freshSupplier(), accessKey, '1');
        const b = openDanfe(freshSupplier(), accessKey, '2');
        assert.equal((await legacyRepo.create(a, [])).ok, true);
        assert.equal((await legacyRepo.create(b, [])).ok, true);
        assert.equal((await repo.save(a, [], 0)).ok, true);
        const refused = { ...a.document, status: 'Refused' } as unknown as AnyDocument;
        assert.equal((await repo.save({ document: refused, payables: null }, [], 1)).ok, true);

        assert.equal((await repo.save(b, [], 0)).ok, true);

        const kinds = (await reservationsOf(b.document.id)).map((r) => r.kind);
        assert.ok(kinds.includes('access-key'));
        assert.deepEqual(await repo.create(openDanfe(freshSupplier(), accessKey, '3'), []), {
          ok: false,
          error: 'document-duplicate-access-key',
        });
      });

      it('a duplicidade engolida vai ao stderr com o id e o tipo da identidade, sem a chave', async (t) => {
        const repo = createDrizzleDocumentRepository(handle);
        const { number, a, b } = await legacyPair();
        assert.equal((await repo.save(a, [], 0)).ok, true);
        const write = t.mock.method(process.stderr, 'write', () => true);

        assert.equal((await repo.save(b, [], 0)).ok, true);

        const lines = write.mock.calls.map((call) => String(call.arguments[0]));
        const line = lines.find((l) => l.includes(String(b.document.id)));
        assert.ok(line !== undefined, lines.join(''));
        assert.ok(line.includes('[document-repo:save]'));
        assert.ok(line.includes('supplier-number'));
        assert.ok(!line.includes(number));
      });
    });

    describe('linha gravada com fornecedor ilegível', () => {
      const unreadableRow = async (accessKey: string) => {
        const supplier = freshSupplier();
        const stored = openDanfe(supplier, accessKey, '9');
        await handle.db.insert(handle.schema.finDocuments).values({
          id: stored.document.id as unknown as string,
          documentNumber: '9',
          series: '1',
          type: 'DANFE',
          supplierRef: 'not-a-supplier-ref',
          status: 'Open',
          accessKey,
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
        });
        return stored;
      };

      it('o save não quebra quando nenhum outro documento ocupa a chave', async () => {
        const repo = createDrizzleDocumentRepository(handle);
        const stored = await unreadableRow(freshAccessKey());

        assert.deepEqual(await repo.save(stored, [], 0), { ok: true, value: undefined });
      });

      it('a chave de acesso segue protegida: outro documento a ocupando recusa o save', async () => {
        const repo = createDrizzleDocumentRepository(handle);
        const accessKey = freshAccessKey();
        assert.equal((await repo.create(openDanfe(freshSupplier(), accessKey, '1'), [])).ok, true);
        const stored = await unreadableRow(accessKey);

        assert.deepEqual(await repo.save(stored, [], 0), {
          ok: false,
          error: 'document-duplicate-access-key',
        });
      });
    });

    describe('identidade fiscal no update', () => {
      it('documento novo com a chave de um documento reservado é recusado', async () => {
        const repo = createDrizzleDocumentRepository(handle);
        const supplier = freshSupplier();
        const first = openReceipt(supplier, '501');
        assert.equal((await repo.create(first, [])).ok, true);

        assert.deepEqual(await repo.create(openReceipt(supplier, '501'), []), {
          ok: false,
          error: 'document-duplicate-number',
        });
      });

      it('mudar para uma chave já reservada por outro documento é recusado', async () => {
        const repo = createDrizzleDocumentRepository(handle);
        const supplier = freshSupplier();
        const first = openReceipt(supplier, '601');
        const second = openReceipt(supplier, '602');
        assert.equal((await repo.create(first, [])).ok, true);
        assert.equal((await repo.create(second, [])).ok, true);
        const renumbered = { ...second.document, documentNumber: '601' };
        const { payables } = second;

        const saved = await repo.save({ document: renumbered, payables }, [], 0);

        assert.deepEqual(saved, { ok: false, error: 'document-duplicate-number' });
      });

      it('mudar para uma chave livre reserva a nova e solta a antiga', async () => {
        const repo = createDrizzleDocumentRepository(handle);
        const supplier = freshSupplier();
        const doc = openReceipt(supplier, '701');
        assert.equal((await repo.create(doc, [])).ok, true);
        const renumbered = { ...doc.document, documentNumber: '702' };
        const { payables } = doc;

        assert.equal((await repo.save({ document: renumbered, payables }, [], 0)).ok, true);

        const keys = (await reservationsOf(doc.document.id)).map((r) => r.identityKey);
        assert.equal(keys.length, 1);
        assert.match(keys[0] ?? '', /\|702\|$/);
      });
    });

    it('rascunho não reserva: dois da mesma nota convivem com o documento já lançado', async () => {
      const repo = createDrizzleDocumentRepository(handle);
      const supplier = freshSupplier();
      const mine = draftReceipt(supplier, '801');
      const theirs = draftReceipt(supplier, '801');

      assert.equal((await repo.create(openReceipt(supplier, '801'), [])).ok, true);
      assert.equal((await repo.create(mine, [])).ok, true);
      assert.equal((await repo.create(theirs, [])).ok, true);

      assert.deepEqual(await reservationsOf(mine.document.id), []);
    });

    it('o rascunho reserva a nota ao ser concluído', async () => {
      const repo = createDrizzleDocumentRepository(handle);
      const supplier = freshSupplier();
      const draft = draftReceipt(supplier, '802');
      assert.equal((await repo.create(draft, [])).ok, true);
      const { document, payables } = openReceipt(supplier, '802');

      const concluded = { ...document, id: draft.document.id };
      assert.equal((await repo.save({ document: concluded, payables }, [], 0)).ok, true);

      assert.equal((await reservationsOf(draft.document.id)).length, 1);
    });

    it('zeros à esquerda de número e série não criam outra reserva', async () => {
      const repo = createDrizzleDocumentRepository(handle);
      const supplier = freshSupplier();
      assert.equal((await repo.create(openReceipt(supplier, '123', '1'), [])).ok, true);

      for (const [number, series] of [
        ['00123', '1'],
        ['123', '001'],
      ] as const) {
        assert.deepEqual(await repo.create(openReceipt(supplier, number, series), []), {
          ok: false,
          error: 'document-duplicate-number',
        });
      }
    });

    it('apagar o documento apaga as reservas dele', async () => {
      const repo = createDrizzleDocumentRepository(handle);
      const doc = openDanfe(freshSupplier(), freshAccessKey());
      assert.equal((await repo.create(doc, [])).ok, true);

      assert.equal((await repo.delete(doc.document.id, 0)).ok, true);

      assert.deepEqual(await reservationsOf(doc.document.id), []);
    });

    it("identityReservation 'skip' grava o documento sem reservar identidade", async () => {
      const repo = createDrizzleDocumentRepository(handle, { identityReservation: 'skip' });
      const accessKey = freshAccessKey();
      const a = openDanfe(freshSupplier(), accessKey, '1');
      const b = openDanfe(freshSupplier(), accessKey, '2');

      assert.equal((await repo.create(a, [])).ok, true);
      assert.equal((await repo.create(b, [])).ok, true);

      assert.deepEqual(await reservationsOf(a.document.id), []);
      assert.deepEqual(await reservationsOf(b.document.id), []);
    });
  });
}
