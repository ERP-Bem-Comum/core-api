import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import process from 'node:process';
import { sql } from 'drizzle-orm';
import { getTableColumns } from 'drizzle-orm';

import { openMysqlFinancial } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { finManualEntries } from '#src/modules/financial/adapters/persistence/schemas/mysql.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';

const integrationEnabled = (): boolean => process.env['MYSQL_INTEGRATION'] === '1';

type ColumnShape = Readonly<{ name: string; notNull: boolean; getSQLType: () => string }>;

const NEW_REFS: readonly Readonly<{ prop: string; physical: string }>[] = [
  { prop: 'budgetPlanRef', physical: 'budget_plan_ref' },
  { prop: 'subcategoryRef', physical: 'subcategory_ref' },
];

describe('FIN-MANUAL-ENTRY-TAXONOMY — refs no schema Drizzle de fin_manual_entries (CA1)', () => {
  for (const { prop, physical } of NEW_REFS) {
    it(`expõe ${physical} como varchar nullable (soft ref, sem FK — ADR-0014)`, () => {
      const cols = getTableColumns(finManualEntries) as Record<string, ColumnShape | undefined>;
      const col = cols[prop];
      assert.ok(col !== undefined, `fin_manual_entries: coluna ${prop} ausente no schema Drizzle`);
      assert.equal(col.name, physical, `fin_manual_entries: nome físico deve ser ${physical}`);
      assert.equal(
        col.getSQLType(),
        'varchar(36) COLLATE utf8mb4_bin',
        `fin_manual_entries: ${physical} deve ser varchar(36) binário`,
      );
      assert.equal(col.notNull, false, `fin_manual_entries: ${physical} deve ser NULL (nullable)`);
    });
  }
});

if (!integrationEnabled()) {
  process.stdout.write(
    '[financial:manual-entry-taxonomy] MYSQL_INTEGRATION não definido — pulando integração.\n',
  );
} else {
  const connectionString =
    process.env['FINANCIAL_DATABASE_URL'] ??
    process.env['CONTRACTS_DATABASE_URL'] ??
    mysqlTestConnectionString();

  describe('FIN-MANUAL-ENTRY-TAXONOMY — refs em fin_manual_entries contra MySQL (integração)', () => {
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
      column: string,
    ): Promise<{ nullable: string; dataType: string } | null> => {
      const rows = (await handle.db.execute(sql`
        SELECT IS_NULLABLE AS nullable, DATA_TYPE AS dataType
        FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = 'fin_manual_entries' AND column_name = ${column}
      `)) as unknown as [{ nullable: string; dataType: string }[]];
      const first = rows[0]?.[0];
      return first ?? null;
    };

    for (const column of ['budget_plan_ref', 'subcategory_ref'] as const) {
      it(`CA1: fin_manual_entries.${column} existe, nullable, varchar (information_schema)`, async () => {
        const meta = await columnMeta(column);
        assert.ok(meta !== null, `fin_manual_entries: coluna ${column} ausente no MySQL`);
        assert.equal(meta.nullable, 'YES', `fin_manual_entries: ${column} deve ser nullable`);
        assert.equal(meta.dataType, 'varchar', `fin_manual_entries: ${column} deve ser varchar`);
      });
    }

    it('CA8: fin_manual_entries mantém os refs irmãos (migration aditiva, regressão zero)', async () => {
      for (const sibling of ['category_ref', 'cost_center_ref', 'program_ref'] as const) {
        const meta = await columnMeta(sibling);
        assert.ok(meta !== null, `fin_manual_entries: ${sibling} não pode sumir (regressão)`);
      }
    });
  });
}
