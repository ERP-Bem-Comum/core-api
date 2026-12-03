import { describe, it, before, after, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';
import process from 'node:process';

import { openMysqlFinancial } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import {
  finDocuments,
  finPayables,
  finReconciliations,
  finReconciliationItems,
} from '#src/modules/financial/adapters/persistence/schemas/mysql.ts';
import { newUuid } from '#src/shared/utils/id.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';

type OpenRealizedByPlanReader = (opts: Readonly<{ connectionString: string }>) => Promise<
  | Readonly<{
      ok: true;
      value: Readonly<{
        getByPlans: (
          refs: readonly string[],
        ) => Promise<
          | Readonly<{ ok: true; value: ReadonlyMap<string, number> }>
          | Readonly<{ ok: false; error: string }>
        >;
        close: () => Promise<void>;
      }>;
    }>
  | Readonly<{ ok: false; error: string }>
>;

const connectionString =
  process.env['FINANCIAL_DATABASE_URL'] ??
  process.env['CONTRACTS_DATABASE_URL'] ??
  mysqlTestConnectionString();

const P1 = '10000000-0000-4000-8000-000000000001';
const P2 = '20000000-0000-4000-8000-000000000002';
const P3 = '30000000-0000-4000-8000-000000000003';
const NOW = new Date('2026-07-14T12:00:00.000Z');
const RECONCILED_BY = '99999999-9999-4999-8999-999999999999';

if (!process.env['MYSQL_INTEGRATION']) {
  process.stdout.write(
    '[financial:realized-by-plan] MYSQL_INTEGRATION não definido — pulando integração.\n',
  );
} else {
  describe('openRealizedByPlanReader — Drizzle + MySQL (BGP-INSIGHTS-REALIZED · #416)', () => {
    let handle: FinancialMysqlHandle;
    let openRealizedByPlanReader: OpenRealizedByPlanReader;

    before(async () => {
      const r = await openMysqlFinancial({ connectionString, applyMigrations: true, poolLimit: 3 });
      if (!r.ok) throw new Error(`[financial:realized-by-plan] conexão: ${r.error}`);
      handle = r.value;
      const mod = await import('#src/modules/financial/public-api/realized-by-plan-projection.ts');
      openRealizedByPlanReader = mod.openRealizedByPlanReader as OpenRealizedByPlanReader;
    });

    after(async () => {
      await handle?.close();
    });

    beforeEach(async () => {
      await handle.db.delete(finReconciliationItems);
      await handle.db.delete(finReconciliations);
      await handle.db.delete(finPayables);
      await handle.db.delete(finDocuments);
    });

    const seedReconciled = async (over: {
      planRef: string;
      payableValueCents: number;
      reconciledValueCents: number;
      reconStatus: 'Active' | 'Undone';
    }): Promise<string> => {
      const documentId = newUuid();
      const payableId = newUuid();
      const reconciliationId = newUuid();

      await handle.db.insert(finDocuments).values({
        id: documentId,
        status: 'Open',
        budgetPlanRef: over.planRef,
        createdAt: NOW,
      });
      await handle.db.insert(finPayables).values({
        id: payableId,
        documentId,
        kind: 'Parent',
        status: 'Paid',
        value: over.payableValueCents,
        dueDate: NOW,
        paymentMethod: 'PIX',
        paidAt: NOW,
        createdAt: NOW,
      });
      await handle.db.insert(finReconciliations).values({
        id: reconciliationId,
        transactionId: newUuid(),
        type: 'Individual',
        status: over.reconStatus,
        reconciledAt: NOW,
        reconciledBy: RECONCILED_BY,
      });
      await handle.db.insert(finReconciliationItems).values({
        reconciliationId,
        payableId,
        reconciledValueCents: over.reconciledValueCents,
      });
      return payableId;
    };

    it('CA1/CA2: soma por plano inclui parciais e exclui reconciliações Undone', async () => {
      await seedReconciled({
        planRef: P1,
        payableValueCents: 10000,
        reconciledValueCents: 10000,
        reconStatus: 'Active',
      });
      await seedReconciled({
        planRef: P1,
        payableValueCents: 10000,
        reconciledValueCents: 6000,
        reconStatus: 'Active',
      });
      await seedReconciled({
        planRef: P1,
        payableValueCents: 10000,
        reconciledValueCents: 10000,
        reconStatus: 'Undone',
      });

      const readerR = await openRealizedByPlanReader({ connectionString });
      assert.equal(readerR.ok, true, JSON.stringify(readerR));
      if (!readerR.ok) return;
      const reader = readerR.value;
      const r = await reader.getByPlans([P1]);
      await reader.close();

      assert.equal(r.ok, true, JSON.stringify(r));
      if (!r.ok) return;
      assert.equal(r.value.get(P1), 16000, 'cheio 10000 + parcial 6000; Undone excluído');
    });

    it('CA5: batch de vários refs; ref sem conciliação → 0/ausente do map', async () => {
      await seedReconciled({
        planRef: P1,
        payableValueCents: 10000,
        reconciledValueCents: 10000,
        reconStatus: 'Active',
      });
      await seedReconciled({
        planRef: P2,
        payableValueCents: 5000,
        reconciledValueCents: 5000,
        reconStatus: 'Active',
      });

      const readerR = await openRealizedByPlanReader({ connectionString });
      assert.equal(readerR.ok, true, JSON.stringify(readerR));
      if (!readerR.ok) return;
      const reader = readerR.value;
      const r = await reader.getByPlans([P1, P2, P3]);
      await reader.close();

      assert.equal(r.ok, true, JSON.stringify(r));
      if (!r.ok) return;
      assert.equal(r.value.get(P1), 10000);
      assert.equal(r.value.get(P2), 5000);
      assert.equal(r.value.get(P3) ?? 0, 0, 'ref sem conciliação = 0/ausente');
    });
  });
}
