import { describe, before, after } from 'node:test';

import { documentIdentityReaderContract } from './document-identity-reader.suite.ts';
import {
  openMysqlFinancial,
  type FinancialMysqlHandle,
} from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleDocumentRepository } from '#src/modules/financial/adapters/persistence/repos/document-repository.drizzle.ts';
import { createDrizzleDocumentIdentityReader } from '#src/modules/financial/adapters/persistence/repos/document-identity-reader.drizzle.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';

if (!process.env['MYSQL_INTEGRATION']) {
  process.stdout.write(
    '[financial:document-identity-reader] MYSQL_INTEGRATION não definido — pulando.\n',
  );
} else {
  const connectionString =
    process.env['FINANCIAL_DATABASE_URL'] ??
    process.env['CONTRACTS_DATABASE_URL'] ??
    mysqlTestConnectionString();

  describe('DocumentIdentityReader — Drizzle + MySQL (integração)', () => {
    let handle: FinancialMysqlHandle;

    before(async () => {
      const r = await openMysqlFinancial({ connectionString, applyMigrations: true, poolLimit: 3 });
      if (!r.ok) throw new Error(`[document-identity-reader] falha ao conectar: ${r.error}`);
      handle = r.value;
    });

    after(async () => {
      await handle?.close();
    });

    documentIdentityReaderContract(() => ({
      reader: createDrizzleDocumentIdentityReader(handle),
      repo: createDrizzleDocumentRepository(handle),
    }));
  });
}
