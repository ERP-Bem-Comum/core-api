import type { DatabaseError } from './database-error.ts';
import type { Dialect, Executor, SqlValue, Statement } from './database.ts';
import { type Result, err, ok } from './result.ts';
import { type Row, type Table, columnName } from './table.ts';

/** Escrita definida uma vez, com a lista fixa de colunas que ela toca. */
export type Command<I> = Readonly<{
  compile: (input: I, dialect: Dialect) => Result<Statement | null, string>;
}>;

export type Written = Readonly<{ affectedRows: number }>;

type KeyOf<T extends Table> = Extract<keyof T['columns'], string>;

type UpsertKeys<T extends Table> = Readonly<{
  by: readonly [KeyOf<T>, ...KeyOf<T>[]];
  update: readonly [KeyOf<T>, ...KeyOf<T>[]];
}>;

const MAX_PARAMS = 65_535;

const encode = (
  table: Table,
  key: string,
  row: Readonly<Record<string, unknown>>,
): Result<SqlValue, string> => {
  const column = table.columns[key];
  if (column === undefined || !Object.hasOwn(table.columns, key))
    return err(`unknown-column: ${key}`);
  const value = Object.hasOwn(row, key) ? row[key] : undefined;
  if (value === null) return column.spec.isNullable ? ok(null) : err(`${key}: not-nullable`);
  const encoded = column.encode(value);
  return encoded.ok ? encoded : err(`${key}: ${encoded.error}`);
};

const encodeAll = (
  table: Table,
  keys: readonly string[],
  row: Readonly<Record<string, unknown>>,
): Result<readonly SqlValue[], string> => {
  const values: SqlValue[] = [];
  for (const key of keys) {
    const value = encode(table, key, row);
    if (!value.ok) return value;
    values.push(value.value);
  }
  return ok(values);
};

/** Insere várias linhas num só comando; lista vazia não vai ao banco. */
export const insertMany = <T extends Table>(table: T): Command<readonly Row<T>[]> => ({
  compile: (rows, dialect) => {
    if (rows.length === 0) return ok(null);
    const keys = Object.keys(table.columns);
    if (rows.length * keys.length > MAX_PARAMS) return err('too-many-parameters');
    const params: SqlValue[] = [];
    for (const row of rows) {
      const values = encodeAll(table, keys, row);
      if (!values.ok) return values;
      params.push(...values.value);
    }
    const names = keys.map((key) => dialect.quote(columnName(key))).join(', ');
    const marks = `(${keys.map(() => '?').join(', ')})`;
    return ok({
      text: `INSERT INTO ${dialect.quote(table.name)} (${names}) VALUES ${rows.map(() => marks).join(', ')}`,
      params,
    });
  },
});

/** Como `upsert`, para várias linhas num só comando; lista vazia não vai ao banco. */
export const upsertMany = <T extends Table>(
  table: T,
  { by, update }: UpsertKeys<T>,
): Command<readonly Row<T>[]> => {
  const many = insertMany(table);
  return {
    compile: (rows, dialect) => {
      const inserted = many.compile(rows, dialect);
      if (!inserted.ok || inserted.value === null) return inserted;
      const clause = dialect.upsert(by.map(columnName), update.map(columnName));
      return ok({ text: `${inserted.value.text} ${clause}`, params: inserted.value.params });
    },
  };
};

/** Insere a linha ou, se alguma chave única da tabela já existe, atualiza só as colunas de `update`. */
export const upsert = <T extends Table>(table: T, keys: UpsertKeys<T>): Command<Row<T>> => {
  const many = upsertMany(table, keys);
  return { compile: (row, dialect) => many.compile([row], dialect) };
};

/** Insere uma linha, com todas as colunas da tabela. */
export const insert = <T extends Table>(table: T): Command<Row<T>> => {
  const many = insertMany(table);
  return { compile: (row, dialect) => many.compile([row], dialect) };
};

/** Atualiza as colunas de `set` nas linhas em que as de `by` são iguais; o resto da entrada é ignorado. */
export const update = <
  T extends Table,
  const B extends readonly [KeyOf<T>, ...KeyOf<T>[]],
  const S extends readonly [KeyOf<T>, ...KeyOf<T>[]],
>(
  table: T,
  { by, set }: Readonly<{ by: B; set: S }>,
): Command<Pick<Row<T>, B[number] | S[number]>> => ({
  compile: (input, dialect) => {
    const changes = encodeAll(table, set, input);
    if (!changes.ok) return changes;
    const keys = encodeAll(table, by, input);
    if (!keys.ok) return keys;
    if (by.length === 0 || keys.value.includes(null)) return err('update-without-key');
    const assign = (key: string): string => `${dialect.quote(columnName(key))} = ?`;
    return ok({
      text: `UPDATE ${dialect.quote(table.name)} SET ${set.map(assign).join(', ')} WHERE ${by.map(assign).join(' AND ')}`,
      params: [...changes.value, ...keys.value],
    });
  },
});

/**
 * Executa o comando.
 * @returns quantas linhas foram encontradas, alteradas ou não.
 */
export const run = async <I>(
  executor: Executor,
  command: Command<I>,
  input: NoInfer<I>,
): Promise<Result<Written, DatabaseError>> => {
  const statement = command.compile(input, executor.dialect);
  if (!statement.ok) return executor.reject({ tag: 'invalid-query', reason: statement.error });
  if (statement.value === null) return ok({ affectedRows: 0 });
  const result = await executor.execute(statement.value);
  return result.ok ? ok({ affectedRows: result.value.affectedRows }) : result;
};
