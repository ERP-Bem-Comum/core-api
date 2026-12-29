import { strict as assert } from 'node:assert';

import {
  BunMysql,
  Column,
  Command,
  type Database,
  DatabaseError,
  Table,
  View,
} from '#external/database-kit/index.ts';
import { mysqlTestUrl } from '#tests/support/mysql-conn.ts';

export const DONE = { ok: true, value: undefined } as const;

export const RULE_BROKEN = { ok: false, error: 'rule-broken' } as const;

export const account = Table.define('kit_account', {
  id: Column.integer().primaryKey(),
  balance: Column.integer(),
  note: Column.text(20).nullable(),
});

export const accounts = View.ofTable(account, 'id');

export const insertAccount = Command.insert(account);

export const updateBalance = Command.update(account, { by: ['id'], set: ['balance'] });

export const accountRow = (id: number, balance = 0) => ({ id, balance, note: null });

export const ACCOUNT_DDL =
  'CREATE TABLE kit_account (id INT PRIMARY KEY, balance INT NOT NULL, note VARCHAR(20))';

export const openKit = (options: Partial<BunMysql.OpenOptions> = {}): Database.Handle =>
  BunMysql.open({
    url: mysqlTestUrl(),
    maxConnections: 6,
    tls: 'local-without-tls',
    ...options,
  });

export const rowsOf = async (
  db: Database.Executor,
  text: string,
  params: readonly Database.SqlValue[] = [],
): Promise<readonly Database.RawRow[]> => {
  const result = await db.execute({ text, params });
  assert.ok(result.ok, result.ok ? '' : `${text}: ${DatabaseError.describe(result.error)}`);
  return result.value.rows;
};

export const connectionId = async (db: Database.Executor): Promise<number> => {
  const [row] = await rowsOf(db, 'SELECT CONNECTION_ID() AS id');
  return Number(row?.['id']);
};

export const gate = () => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  return {
    opened: promise,
    open: () => {
      resolve(undefined);
    },
  };
};
