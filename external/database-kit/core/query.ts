import type { DatabaseError } from './database-error.ts';
import type { Dialect, Executor, RawRow, SqlValue, Statement } from './database.ts';
import * as Filter from './filter.ts';
import { type Result, err, ok } from './result.ts';
import { type Columns, type RowOf, columnName } from './table.ts';
import type { View } from './view.ts';

export type Direction = 'asc' | 'desc';

const DIRECTIONS: Readonly<Record<Direction, string>> = { asc: 'ASC', desc: 'DESC' };

export type Page<T> = Readonly<{
  items: readonly T[];
  number: number;
  size: number;
  total: number;
}>;

type AllowedPair<C extends Columns> = {
  [K in Extract<keyof C, string>]: readonly [K, NonNullable<RowOf<C>[K]>];
}[Extract<keyof C, string>];

type State<C extends Columns> = Readonly<{
  view: View<C>;
  filter: Filter.Filter;
  order: readonly Readonly<{ column: string; direction: Direction }>[];
}>;

export type PagedQuery<C extends Columns> = Readonly<{
  compile: (
    dialect: Dialect,
  ) => Result<Readonly<{ count: Statement; rows: Statement }>, DatabaseError>;
  run: (db: Executor) => Promise<Result<Page<RowOf<C>>, DatabaseError>>;
}>;

/** Consulta em montagem; cada passo devolve uma nova e não altera a anterior. */
export type Query<C extends Columns> = Readonly<{
  where: <P extends AllowedPair<C>>(filter: Filter.Filter<P>) => Query<C>;
  orderBy: (column: Extract<keyof C, string>, direction?: Direction) => Query<C>;
  page: (page: Readonly<{ number: number; size: number }>) => PagedQuery<C>;
  first: (db: Executor) => Promise<Result<RowOf<C> | null, DatabaseError>>;
  /** Todas as linhas, sem limite: só para conjunto pequeno por natureza. */
  all: (db: Executor) => Promise<Result<readonly RowOf<C>[], DatabaseError>>;
}>;

const invalid = (reason: string): Result<never, DatabaseError> =>
  err({ tag: 'invalid-query', reason });

const decodeRow = <C extends Columns>(columns: C, raw: RawRow): Result<RowOf<C>, DatabaseError> => {
  const row: Record<string, unknown> = {};
  for (const [key, column] of Object.entries(columns)) {
    const decoded = column.decode(raw[columnName(key)]);
    if (!decoded.ok) return err({ tag: 'invalid-row', column: key, reason: decoded.error });
    row[key] = decoded.value;
  }
  return ok(row as RowOf<C>);
};

const decodeRows = <C extends Columns>(
  columns: C,
  raws: readonly RawRow[],
): Result<readonly RowOf<C>[], DatabaseError> => {
  const rows: RowOf<C>[] = [];
  for (const raw of raws) {
    const row = decodeRow(columns, raw);
    if (!row.ok) return row;
    rows.push(row.value);
  }
  return ok(rows);
};

const compile = <C extends Columns>(
  state: State<C>,
  dialect: Dialect,
  window: Readonly<{ limit: number; offset: number }> | null,
): Result<Readonly<{ count: Statement; rows: Statement }>, DatabaseError> => {
  const { view } = state;
  const condition = Filter.compile(state.filter, view.columns, dialect);
  if (!condition.ok) return invalid(condition.error);

  const params: readonly SqlValue[] = condition.value?.params ?? [];
  const where = condition.value === null ? '' : `\nWHERE ${condition.value.text}`;
  const source = `FROM (\n${view.sql}\n) AS q${where}`;

  const order: string[] = [];
  for (const { column, direction } of state.order) {
    if (!Object.hasOwn(view.columns, column)) return invalid(`unknown-column: ${column}`);
    if (!Object.hasOwn(DIRECTIONS, direction)) return invalid('unknown-direction');
    order.push(`${dialect.quote(columnName(column))} ${DIRECTIONS[direction]}`);
  }
  if (!state.order.some((o) => o.column === view.key)) {
    order.push(`${dialect.quote(columnName(view.key))} ASC`);
  }

  const names = Object.keys(view.columns).map((key) => dialect.quote(columnName(key)));
  const rows = `SELECT ${names.join(', ')} ${source}\nORDER BY ${order.join(', ')}`;
  return ok({
    count: { text: `SELECT COUNT(*) AS total ${source}`, params },
    rows:
      window === null
        ? { text: rows, params }
        : { text: `${rows}\nLIMIT ? OFFSET ?`, params: [...params, window.limit, window.offset] },
  });
};

const build = <C extends Columns>(state: State<C>): Query<C> => ({
  where: (filter) => build({ ...state, filter: Filter.all(state.filter, filter) }),

  orderBy: (column, direction = 'asc') =>
    build({ ...state, order: [...state.order, { column, direction }] }),

  page: ({ number, size }) => {
    const compilePage: PagedQuery<C>['compile'] = (dialect) => {
      const offset = (number - 1) * size;
      if (!Number.isSafeInteger(number) || number < 1) return invalid('page-number');
      if (!Number.isSafeInteger(size) || size < 1) return invalid('page-size');
      if (!Number.isSafeInteger(offset)) return invalid('page-number');
      return compile(state, dialect, { limit: size, offset });
    };
    return {
      compile: compilePage,
      run: async (db) => {
        const statements = compilePage(db.dialect);
        if (!statements.ok) return db.reject(statements.error);

        const counted = await db.execute(statements.value.count);
        if (!counted.ok) return counted;
        const total = Number(counted.value.rows[0]?.['total'] ?? 0);
        if (total === 0) return ok({ items: [], number, size, total });

        const found = await db.execute(statements.value.rows);
        if (!found.ok) return found;
        const items = decodeRows(state.view.columns, found.value.rows);
        return items.ok ? ok({ items: items.value, number, size, total }) : db.reject(items.error);
      },
    };
  },

  first: async (db) => {
    const statements = compile(state, db.dialect, { limit: 1, offset: 0 });
    if (!statements.ok) return db.reject(statements.error);
    const found = await db.execute(statements.value.rows);
    if (!found.ok) return found;
    const raw = found.value.rows[0];
    if (raw === undefined) return ok(null);
    const row = decodeRow(state.view.columns, raw);
    return row.ok ? row : db.reject(row.error);
  },

  all: async (db) => {
    const statements = compile(state, db.dialect, null);
    if (!statements.ok) return db.reject(statements.error);
    const found = await db.execute(statements.value.rows);
    if (!found.ok) return found;
    const rows = decodeRows(state.view.columns, found.value.rows);
    return rows.ok ? rows : db.reject(rows.error);
  },
});

/** Começa uma leitura; a chave da consulta sempre desempata a ordenação. */
export const from = <C extends Columns>(view: View<C>): Query<C> =>
  build({ view, filter: Filter.all(), order: [] });
