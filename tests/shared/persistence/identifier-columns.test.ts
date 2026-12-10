import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { mysqlTable } from 'drizzle-orm/mysql-core';

import {
  cnpjKey,
  cpfKey,
  fiscalIdentityKey,
  opaqueKey,
  permissionKey,
  sha256HexKey,
  uuidKey,
  uuidKeyFixed,
} from '#src/shared/persistence/identifier-columns.ts';

const EXPECTED = [
  ['uuidKey', uuidKey, 'varchar(36) COLLATE utf8mb4_bin'],
  ['uuidKeyFixed', uuidKeyFixed, 'char(36) COLLATE utf8mb4_bin'],
  ['cnpjKey', cnpjKey, 'varchar(14) COLLATE utf8mb4_bin'],
  ['cpfKey', cpfKey, 'varchar(11) COLLATE utf8mb4_bin'],
  ['sha256HexKey', sha256HexKey, 'char(64) COLLATE utf8mb4_bin'],
  ['opaqueKey', opaqueKey, 'varchar(64) COLLATE utf8mb4_bin'],
  ['permissionKey', permissionKey, 'varchar(128) COLLATE utf8mb4_bin'],
  ['fiscalIdentityKey', fiscalIdentityKey, 'varchar(512) COLLATE utf8mb4_bin'],
] as const;

describe('#636 identifier-columns — a collation vem do tipo', () => {
  for (const [name, factory, sqlType] of EXPECTED) {
    it(`${name} emite \`${sqlType}\``, () => {
      const t = mysqlTable('probe', { c: factory('c') });
      assert.equal(t.c.getSQLType(), sqlType);
    });
  }

  it('todo tipo exportado declara utf8mb4_bin (guarda contra tipo novo sem collation)', () => {
    for (const [name, factory] of EXPECTED) {
      const t = mysqlTable('probe', { c: factory('c') });
      assert.match(
        t.c.getSQLType(),
        /COLLATE utf8mb4_bin$/,
        `${name} não termina em COLLATE utf8mb4_bin — o tipo existe para carregar a collation`,
      );
    }
  });
});
