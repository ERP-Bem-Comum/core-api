import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import process from 'node:process';
import { sql } from 'drizzle-orm';
import { getTableColumns } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/mysql-core';
import type { AnyMySqlTable } from 'drizzle-orm/mysql-core';

import { openMysqlFinancial } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';
import {
  finDocuments,
  finPayableView,
} from '#src/modules/financial/adapters/persistence/schemas/mysql.ts';

const integrationEnabled = (): boolean => process.env['MYSQL_INTEGRATION'] === '1';

type ColumnShape = Readonly<{ name: string; notNull: boolean; getSQLType: () => string }>;

type Target = Readonly<{ dbName: string; table: AnyMySqlTable }>;

const TARGET_TABLES: readonly Target[] = [
  { dbName: 'fin_documents', table: finDocuments },
  { dbName: 'fin_payable_view', table: finPayableView },
];

describe('FIN-DOC-SUBCATEGORY-STAMP — subcategory_ref no schema Drizzle (CA1)', () => {
  for (const { dbName, table } of TARGET_TABLES) {
    describe(dbName, () => {
      it('expõe a coluna subcategory_ref como varchar nullable (soft ref, sem FK — ADR-0014)', () => {
        const cols = getTableColumns(table) as Record<string, ColumnShape | undefined>;
        const col = cols['subcategoryRef'];
        assert.ok(col !== undefined, `${dbName}: coluna subcategoryRef ausente no schema Drizzle`);
        assert.equal(
          col.name,
          'subcategory_ref',
          `${dbName}: nome físico deve ser subcategory_ref`,
        );
        assert.equal(
          col.getSQLType(),
          'varchar(36) COLLATE utf8mb4_bin',
          `${dbName}: subcategory_ref deve ser varchar(36) binário`,
        );
        assert.equal(col.notNull, false, `${dbName}: subcategory_ref deve ser NULL (nullable)`);
      });
    });
  }

  it('fin_payable_view declara índice sobre subcategory_ref (molde dos refs irmãos)', () => {
    const cfg = getTableConfig(finPayableView);
    const idx = cfg.indexes.find((ix) => {
      if (ix.config.columns.length !== 1) return false;
      const first = ix.config.columns[0] as { name?: string } | undefined;
      return first?.name === 'subcategory_ref';
    });
    assert.ok(idx !== undefined, 'fin_payable_view: índice em subcategory_ref ausente no schema');
  });
});

if (!integrationEnabled()) {
  process.stdout.write(
    '[financial:subcategory-ref-stamp] MYSQL_INTEGRATION não definido — pulando integração.\n',
  );
} else {
  const connectionString =
    process.env['FINANCIAL_DATABASE_URL'] ??
    process.env['CONTRACTS_DATABASE_URL'] ??
    mysqlTestConnectionString();

  describe('FIN-DOC-SUBCATEGORY-STAMP — subcategory_ref contra MySQL (integração)', () => {
    let handle: FinancialMysqlHandle;

    before(async () => {
      const r = await openMysqlFinancial({ connectionString, applyMigrations: true, poolLimit: 3 });
      if (!r.ok) throw new Error(`[financial] falha ao conectar: ${r.error}`);
      handle = r.value;
    });

    after(async () => {
      await handle?.close();
    });

    const columnMeta = async (
      table: string,
      column: string,
    ): Promise<{ nullable: string; dataType: string } | null> => {
      const rows = (await handle.db.execute(sql`
        SELECT IS_NULLABLE AS nullable, DATA_TYPE AS dataType
        FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = ${table} AND column_name = ${column}
      `)) as unknown as [{ nullable: string; dataType: string }[]];
      const first = rows[0]?.[0];
      return first ?? null;
    };

    for (const table of ['fin_documents', 'fin_payable_view'] as const) {
      it(`CA1: ${table}.subcategory_ref existe, nullable, varchar (information_schema)`, async () => {
        const meta = await columnMeta(table, 'subcategory_ref');
        assert.ok(meta !== null, `${table}: coluna subcategory_ref ausente no MySQL`);
        assert.equal(meta.nullable, 'YES', `${table}: subcategory_ref deve ser nullable`);
        assert.equal(meta.dataType, 'varchar', `${table}: subcategory_ref deve ser varchar`);
      });

      it(`CA8: ${table} mantém os refs irmãos (migration aditiva, regressão zero)`, async () => {
        const budgetPlan = await columnMeta(table, 'budget_plan_ref');
        const category = await columnMeta(table, 'category_ref');
        assert.ok(category !== null, `${table}: category_ref não pode sumir (regressão)`);
        if (table === 'fin_documents') {
          assert.ok(
            budgetPlan !== null,
            'fin_documents: budget_plan_ref não pode sumir (regressão)',
          );
        }
      });
    }
  });
}
