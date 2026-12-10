import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import process from 'node:process';
import { eq } from 'drizzle-orm';

import { openMysqlFinancial } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import {
  finDocuments,
  finPayables,
} from '#src/modules/financial/adapters/persistence/schemas/mysql.ts';
import { newUuid } from '#src/shared/utils/id.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';

const PARTIALLY_RECONCILED = 'PartiallyReconciled';

const mysqlErrnoOf = (thrown: unknown): number | undefined => {
  let current: unknown = thrown;
  for (let depth = 0; depth < 5 && current !== null && typeof current === 'object'; depth += 1) {
    const errno = (current as { errno?: unknown }).errno;
    if (typeof errno === 'number') return errno;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
};

if (!process.env['MYSQL_INTEGRATION']) {
  process.stdout.write(
    '[financial:payable-status-width] MYSQL_INTEGRATION não definido — pulando integração.\n',
  );
} else {
  const connectionString =
    process.env['FINANCIAL_DATABASE_URL'] ??
    process.env['CONTRACTS_DATABASE_URL'] ??
    mysqlTestConnectionString();

  describe('Largura de status (#519) — Drizzle + MySQL (integração)', () => {
    let handle: FinancialMysqlHandle;

    before(async () => {
      const r = await openMysqlFinancial({ connectionString, applyMigrations: true, poolLimit: 3 });
      if (!r.ok) throw new Error(`[financial:payable-status-width] conexão: ${r.error}`);
      handle = r.value;
    });

    after(async () => {
      await handle?.close();
    });

    const seedDocument = async (): Promise<string> => {
      const id = newUuid();
      await handle.db.insert(finDocuments).values({
        id,
        status: 'Open',
        createdAt: new Date('2026-07-01T00:00:00.000Z'),
      });
      return id;
    };

    const seedPaidPayable = async (documentId: string): Promise<string> => {
      const id = newUuid();
      await handle.db.insert(finPayables).values({
        id,
        documentId,
        kind: 'Parent',
        status: 'Paid',
        value: 1000,
        dueDate: new Date('2026-12-31T00:00:00.000Z'),
        paymentMethod: 'PIX',
        paidAt: new Date('2026-07-01T00:00:00.000Z'),
        createdAt: new Date('2026-07-01T00:00:00.000Z'),
      });
      return id;
    };

    it("CA2: fin_payables.status comporta 'PartiallyReconciled' (19 chars) sem estourar 1406", async () => {
      const documentId = await seedDocument();
      try {
        const payableId = await seedPaidPayable(documentId);

        let thrown: unknown = null;
        try {
          await handle.db
            .update(finPayables)
            .set({ status: PARTIALLY_RECONCILED })
            .where(eq(finPayables.id, payableId));
        } catch (cause) {
          thrown = cause;
        }
        if (thrown !== null) {
          const errno = mysqlErrnoOf(thrown);
          assert.fail(
            `#519 RED: UPDATE fin_payables.status='PartiallyReconciled' (19 chars) rejeitado ` +
              `(errno=${errno ?? 'desconhecido'}; esperado 1406/SQLSTATE 22001 — coluna varchar(16) curta). ` +
              `Após widen p/ varchar(24) o UPDATE deve suceder.`,
          );
        }

        const rows = await handle.db
          .select({ status: finPayables.status })
          .from(finPayables)
          .where(eq(finPayables.id, payableId))
          .limit(1);
        assert.equal(rows[0]?.status, PARTIALLY_RECONCILED);
      } finally {
        await handle.db.delete(finDocuments).where(eq(finDocuments.id, documentId));
      }
    });

    it("CA2: fin_documents.status comporta 'PartiallyReconciled' (19 chars) sem estourar 1406", async () => {
      const documentId = await seedDocument();
      try {
        let thrown: unknown = null;
        try {
          await handle.db
            .update(finDocuments)
            .set({ status: PARTIALLY_RECONCILED })
            .where(eq(finDocuments.id, documentId));
        } catch (cause) {
          thrown = cause;
        }
        if (thrown !== null) {
          const errno = mysqlErrnoOf(thrown);
          assert.fail(
            `#519 RED: UPDATE fin_documents.status='PartiallyReconciled' (19 chars) rejeitado ` +
              `(errno=${errno ?? 'desconhecido'}; esperado 1406/SQLSTATE 22001 — coluna varchar(16) curta). ` +
              `Após widen p/ varchar(24) o UPDATE deve suceder.`,
          );
        }

        const rows = await handle.db
          .select({ status: finDocuments.status })
          .from(finDocuments)
          .where(eq(finDocuments.id, documentId))
          .limit(1);
        assert.equal(rows[0]?.status, PARTIALLY_RECONCILED);
      } finally {
        await handle.db.delete(finDocuments).where(eq(finDocuments.id, documentId));
      }
    });
  });
}
