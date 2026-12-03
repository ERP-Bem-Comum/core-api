import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import process from 'node:process';
import { sql } from 'drizzle-orm';

import { openMysqlFinancial } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';

/** O par canônico. Fora dele, é divergência a explicar — não a tolerar. */
const CANONICAL = ['utf8mb4_unicode_ci', 'utf8mb4_bin'];

/** Tabela descartável do contrafactual. Prefixo `zz_` para não colidir com módulo algum. */
const PROBE = 'zz_collation_probe';

if (!process.env['MYSQL_INTEGRATION']) {
  process.stdout.write('[cleanup:schema-collation] MYSQL_INTEGRATION não definido — pulando.\n');
} else {
  const connectionString =
    process.env['FINANCIAL_DATABASE_URL'] ??
    process.env['CONTRACTS_DATABASE_URL'] ??
    mysqlTestConnectionString();

  describe('SCH-01 — collation fora do par canônico', () => {
    let handle: FinancialMysqlHandle;

    const offenders = async (): Promise<number> => {
      const rows = await handle.db.execute(sql`
        SELECT COUNT(*) AS n
          FROM information_schema.columns
         WHERE table_schema = DATABASE()
           AND collation_name IS NOT NULL
           AND collation_name NOT IN (${sql.raw(CANONICAL.map((c) => `'${c}'`).join(','))})
      `);
      const first = (rows as unknown as readonly (readonly { n: number }[])[])[0]?.[0];
      return first?.n ?? -1;
    };

    before(async () => {
      const r = await openMysqlFinancial({ connectionString, applyMigrations: true, poolLimit: 2 });
      if (!r.ok) throw new Error(`[cleanup:schema-collation] Falha ao conectar: ${r.error}`);
      handle = r.value;
      await handle.db.execute(sql.raw(`DROP TABLE IF EXISTS ${PROBE}`));
    });

    after(async () => {
      await handle.db.execute(sql.raw(`DROP TABLE IF EXISTS ${PROBE}`));
    });

    it('nenhuma coluna do schema migrado está fora de utf8mb4_unicode_ci / utf8mb4_bin', async () => {
      assert.equal(
        await offenders(),
        0,
        'coluna com collation fora do par canônico — é a forma do 1267 que derrubou a migration 0050 (#808)',
      );
    });

    it('a consulta ACUSA quando existe divergência (guarda contra verde por vacuidade)', async () => {
      await handle.db.execute(
        sql.raw(`CREATE TABLE ${PROBE} (id varchar(36) COLLATE utf8mb4_general_ci)`),
      );
      try {
        assert.equal(
          await offenders(),
          1,
          'a consulta não enxergou uma coluna divergente plantada',
        );
      } finally {
        await handle.db.execute(sql.raw(`DROP TABLE IF EXISTS ${PROBE}`));
      }
      assert.equal(await offenders(), 0, 'a tabela do contrafactual sobreviveu ao próprio teste');
    });
  });
}
