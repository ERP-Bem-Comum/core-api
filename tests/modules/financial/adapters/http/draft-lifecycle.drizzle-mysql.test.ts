import { describe } from 'node:test';
import process from 'node:process';
import { sql } from 'drizzle-orm';

import { openMysqlFinancial } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleDocumentRepository } from '#src/modules/financial/adapters/persistence/repos/document-repository.drizzle.ts';
import { createDrizzleDocumentIdentityReader } from '#src/modules/financial/adapters/persistence/repos/document-identity-reader.drizzle.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';
import { draftLifecycleSuite, type DraftLifecycleBackend } from './draft-lifecycle.suite.ts';

if (!process.env['MYSQL_INTEGRATION']) {
  process.stdout.write('[financial:draft-lifecycle] MYSQL_INTEGRATION não definido — pulando.\n');
} else {
  const connectionString =
    process.env['FINANCIAL_DATABASE_URL'] ??
    process.env['CONTRACTS_DATABASE_URL'] ??
    mysqlTestConnectionString();

  const mysqlBackend = async (): Promise<DraftLifecycleBackend> => {
    const opened = await openMysqlFinancial({
      connectionString,
      applyMigrations: true,
      poolLimit: 10,
    });
    if (!opened.ok) throw new Error(`[draft-lifecycle] falha ao conectar: ${opened.error}`);
    const handle = opened.value;

    return {
      repo: createDrizzleDocumentRepository(handle),
      documentIdentityReader: createDrizzleDocumentIdentityReader(handle),
      withFailingWrites: async (run) => {
        await handle.db.execute(sql`RENAME TABLE fin_outbox TO fin_outbox_offline`);
        try {
          return await run();
        } finally {
          await handle.db.execute(sql`RENAME TABLE fin_outbox_offline TO fin_outbox`);
        }
      },
      close: handle.close,
    };
  };

  describe('Ciclo de vida do rascunho — MySQL (integração)', () => {
    draftLifecycleSuite(mysqlBackend);
  });
}
