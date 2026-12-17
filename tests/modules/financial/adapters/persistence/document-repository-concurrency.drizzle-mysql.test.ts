import { describe, before, after, beforeEach, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isOk } from '#src/shared/index.ts';
import * as Money from '#src/shared/kernel/money.ts';
import * as Retention from '#src/modules/financial/domain/shared/retention.ts';
import * as Document from '#src/modules/financial/domain/document/document.ts';
import { SupplierRef } from '#src/modules/partners/public-api/refs.ts';
import { DocumentId } from '#src/modules/financial/domain/shared/ids.ts';
import { openMysqlFinancial } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleDocumentRepository } from '#src/modules/financial/adapters/persistence/repos/document-repository.drizzle.ts';
import * as schema from '#src/modules/financial/adapters/persistence/schemas/mysql.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { countDeadlocksDuring } from '#tests/support/innodb-deadlocks.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';

if (!process.env['MYSQL_INTEGRATION']) {
  process.stdout.write(
    '[financial:concurrency] MYSQL_INTEGRATION não definido — pulando testes de integração.\n',
  );
} else {
  const connectionString = process.env['FINANCIAL_DATABASE_URL'] ?? mysqlTestConnectionString();

  const CONCURRENCY = 6;
  const POOL_LIMIT = CONCURRENCY + 2;

  describe('DocumentRepository — save concorrente com retenção (integração)', () => {
    let handle: FinancialMysqlHandle;

    before(async () => {
      const r = await openMysqlFinancial({
        connectionString,
        applyMigrations: true,
        poolLimit: POOL_LIMIT,
      });
      if (!r.ok) throw new Error(`[financial:concurrency] falha ao conectar: ${r.error}`);
      handle = r.value;
    });

    after(async () => {
      await handle?.close();
    });

    beforeEach(async () => {
      const db = handle.db;
      await db.delete(schema.finOutbox);
      await db.delete(schema.finTimelineFieldChanges);
      await db.delete(schema.finDocumentTimeline);
      await db.delete(schema.finRetentions);
      await db.delete(schema.finRegisteredTaxes);
      await db.delete(schema.finPayables);
      await db.delete(schema.finDocuments);
    });

    const money = (cents: number): Money.Money => {
      const r = Money.fromCents(cents);
      if (!r.ok) throw new Error('setup: money');
      return r.value;
    };

    const retention = (type: 'ISS' | 'IRRF' | 'INSS', valueCents: number): Retention.Retention => {
      const r = Retention.create({ type, baseCents: valueCents * 10, rateBps: 1000, valueCents });
      if (!r.ok) throw new Error('setup: retention');
      return r.value;
    };

    const supplier = (): SupplierRef => {
      const r = SupplierRef.rehydrate('11111111-1111-4111-8111-111111111111');
      if (!r.ok) throw new Error('setup: supplier');
      return r.value;
    };

    const makeDocumentWithRetentions = (index: number): Document.CreateDocumentOutput => {
      const r = Document.create({
        id: DocumentId.generate(),
        documentNumber: `NFS-CONC-${String(index)}`,
        type: 'NFS-e',
        supplier: supplier(),
        paymentMethod: 'TED',
        grossValue: money(200000),
        sourceDiscounts: Money.ZERO,
        discounts: Money.ZERO,
        penalty: Money.ZERO,
        interest: Money.ZERO,
        retentions: [retention('ISS', 5000), retention('IRRF', 2250), retention('INSS', 11000)],
        registeredTaxes: [],
        dueDate: new Date('2026-09-01'),
      });
      if (!r.ok) throw new Error('setup: create document');
      return r.value;
    };

    it('N saves concorrentes sobre documentos DISTINTOS com retenção concluem sem falha', async () => {
      const repo = createDrizzleDocumentRepository(handle);
      const docs = Array.from({ length: CONCURRENCY }, (_unused, i) =>
        makeDocumentWithRetentions(i),
      );

      for (const d of docs) {
        const created = await repo.create({ document: d.document, payables: d.payables }, []);
        assert.equal(isOk(created), true, 'setup: criação sequencial deveria passar');
      }

      const results = await Promise.all(
        docs.map((d) => repo.save({ document: d.document, payables: d.payables }, [], 0)),
      );

      const failures = results.filter((r) => !isOk(r));
      assert.equal(
        failures.length,
        0,
        `${String(failures.length)} de ${String(CONCURRENCY)} saves concorrentes falharam ` +
          `(erros: ${failures.map((f) => (f.ok ? '' : f.error)).join(', ')}). ` +
          'O errno do driver está no stderr desta execução.',
      );
    });

    it('N criações concorrentes de documentos DISTINTOS gravam todas e não registram deadlock', async () => {
      const repo = createDrizzleDocumentRepository(handle);
      const ROUNDS = 5;
      const outcomes: string[] = [];

      const deadlocks = await countDeadlocksDuring(handle.db, async () => {
        for (let round = 0; round < ROUNDS; round += 1) {
          const docs = Array.from({ length: CONCURRENCY }, (_unused, i) =>
            makeDocumentWithRetentions(1000 + round * CONCURRENCY + i),
          );
          const results = await Promise.all(
            docs.map((d) => repo.create({ document: d.document, payables: d.payables }, [])),
          );
          outcomes.push(...results.map((r) => (r.ok ? 'ok' : r.error)));
        }
      });

      assert.deepEqual(
        outcomes,
        Array.from({ length: ROUNDS * CONCURRENCY }, () => 'ok'),
      );
      assert.equal(deadlocks, 0, `o InnoDB registrou ${String(deadlocks)} deadlock(s) na criação`);
    });

    it('repetido: o padrão da P.O. (várias rodadas concorrentes) não produz falha intermitente', async () => {
      const repo = createDrizzleDocumentRepository(handle);
      const ROUNDS = 4;
      let failed = 0;

      for (let round = 0; round < ROUNDS; round += 1) {
        const docs = Array.from({ length: CONCURRENCY }, (_unused, i) =>
          makeDocumentWithRetentions(round * CONCURRENCY + i),
        );
        for (const d of docs) {
          await repo.create({ document: d.document, payables: d.payables }, []);
        }
        const results = await Promise.all(
          docs.map((d) => repo.save({ document: d.document, payables: d.payables }, [], 0)),
        );
        failed += results.filter((r) => !isOk(r)).length;
      }

      assert.equal(
        failed,
        0,
        `${String(failed)} falhas em ${String(ROUNDS * CONCURRENCY)} saves concorrentes.`,
      );
    });
  });
}
