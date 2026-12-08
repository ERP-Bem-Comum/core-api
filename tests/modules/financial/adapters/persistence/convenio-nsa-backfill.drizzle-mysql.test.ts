import { describe, it, before, beforeEach, after } from 'node:test';
import { strict as assert } from 'node:assert';
import process from 'node:process';
import { eq, like, sql } from 'drizzle-orm';

import { openMysqlFinancial } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import {
  finCedenteAccounts,
  finConvenioNsa,
} from '#src/modules/financial/adapters/persistence/schemas/mysql.ts';
import * as CedenteAccountId from '#src/modules/financial/domain/cedente/cedente-account-id.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';

const OWN_AGENCY = '4323';
const OWN_CONVENIO_PREFIX = '93';

let seq = 0;

if (!process.env['MYSQL_INTEGRATION']) {
  process.stdout.write(
    '[financial:convenio-nsa-backfill] MYSQL_INTEGRATION não definido — pulando.\n',
  );
} else {
  const connectionString =
    process.env['FINANCIAL_DATABASE_URL'] ??
    process.env['CONTRACTS_DATABASE_URL'] ??
    mysqlTestConnectionString();

  describe('Backfill de fin_convenio_nsa — migration 0057 (#943, CA4)', () => {
    let handle: FinancialMysqlHandle;

    before(async () => {
      const r = await openMysqlFinancial({ connectionString, applyMigrations: true, poolLimit: 4 });
      if (!r.ok) throw new Error(`[financial:convenio-nsa-backfill] Falha ao conectar: ${r.error}`);
      handle = r.value;
    });

    beforeEach(async () => {
      await handle.db.delete(finCedenteAccounts).where(eq(finCedenteAccounts.agency, OWN_AGENCY));
      await handle.db
        .delete(finConvenioNsa)
        .where(like(finConvenioNsa.convenio, `${OWN_CONVENIO_PREFIX}%`));
    });

    after(async () => {
      await handle?.close();
    });

    const seedAccount = async (
      convenio: string,
      nextNsa: number,
      status: 'Active' | 'Closed' = 'Active',
    ): Promise<void> => {
      seq += 1;
      await handle.db.insert(finCedenteAccounts).values({
        id: CedenteAccountId.generate(),
        bankCode: '237',
        agency: OWN_AGENCY,
        accountNumber: `7100${String(seq).padStart(2, '0')}`,
        accountDigit: '3',
        convenio,
        document: '12345678000190',
        status,
        nextNsa,
      });
    };

    const runBackfill = async (): Promise<void> => {
      await handle.db.execute(
        sql`INSERT INTO fin_convenio_nsa (convenio, next_nsa)
            SELECT TRIM(convenio), MAX(next_nsa)
            FROM fin_cedente_accounts
            WHERE TRIM(convenio) <> ''
              AND TRIM(convenio) LIKE ${`${OWN_CONVENIO_PREFIX}%`}
            GROUP BY TRIM(convenio)
            ON DUPLICATE KEY UPDATE next_nsa = GREATEST(fin_convenio_nsa.next_nsa, VALUES(next_nsa))`,
      );
    };

    const sequenceOf = async (convenio: string): Promise<number | null> => {
      const rows = await handle.db
        .select()
        .from(finConvenioNsa)
        .where(eq(finConvenioNsa.convenio, convenio))
        .limit(1);
      return rows[0]?.nextNsa ?? null;
    };

    it('CA4: a sequência nasce no MAIOR next_nsa das contas do convênio', async () => {
      const convenio = `${OWN_CONVENIO_PREFIX}0001`;
      await seedAccount(convenio, 57);
      await seedAccount(convenio, 12);

      await runBackfill();

      assert.equal(
        await sequenceOf(convenio),
        57,
        'a sequência nasceu abaixo de um número já emitido',
      );
    });

    it('CA4: conta ENCERRADA conta para o máximo — os números que ela gastou existem', async () => {
      const convenio = `${OWN_CONVENIO_PREFIX}0002`;
      await seedAccount(convenio, 3);
      await seedAccount(convenio, 91, 'Closed');

      await runBackfill();

      assert.equal(
        await sequenceOf(convenio),
        91,
        'a conta encerrada foi ignorada e a faixa reabriu',
      );
    });

    it('CA4: convênios distintos ganham linhas independentes', async () => {
      const here = `${OWN_CONVENIO_PREFIX}0003`;
      const there = `${OWN_CONVENIO_PREFIX}0004`;
      await seedAccount(here, 8);
      await seedAccount(there, 2);

      await runBackfill();

      assert.equal(await sequenceOf(here), 8);
      assert.equal(await sequenceOf(there), 2);
    });

    it('CA4: conta SEM convênio não cria linha — e não derruba o backfill', async () => {
      await seedAccount('', 5);
      await seedAccount('   ', 9);

      await runBackfill();

      assert.equal(await sequenceOf(''), null);
      assert.equal(await sequenceOf('   '), null);
    });

    it('CA4: convênios que só diferem por espaço são UM contrato — a migration não aborta', async () => {
      const convenio = `${OWN_CONVENIO_PREFIX}0005`;
      await seedAccount(convenio, 4);
      await seedAccount(` ${convenio}`, 19);
      await seedAccount(`${convenio} `, 7);

      await runBackfill();

      assert.equal(await sequenceOf(convenio), 19, 'o máximo ignorou as variantes com espaço');
    });

    it('CA4: reexecutar o backfill não aborta e NUNCA faz o contador retroceder', async () => {
      const convenio = `${OWN_CONVENIO_PREFIX}0006`;
      await seedAccount(convenio, 30);

      await runBackfill();
      assert.equal(await sequenceOf(convenio), 30);

      await handle.db
        .update(finConvenioNsa)
        .set({ nextNsa: 44 })
        .where(eq(finConvenioNsa.convenio, convenio));

      await runBackfill();

      assert.equal(
        await sequenceOf(convenio),
        44,
        'a reexecução sobrescreveu com o MAX antigo e reabriu faixa já emitida',
      );
    });
  });
}
