import { type Columns, type Table, columnName } from './table.ts';

/** Leitura escrita num arquivo `.sql`, com o tipo de cada coluna que ela devolve. */
export type View<C extends Columns = Columns> = Readonly<{
  sql: string;
  key: Extract<keyof C, string>;
  columns: C;
}>;

export const define = <C extends Columns>(view: View<C>): View<C> => ({
  ...view,
  sql: view.sql.trim().replace(/;$/, ''),
});

/** Leitura de uma tabela inteira, sem arquivo `.sql`. */
export const ofTable = <C extends Columns>(
  table: Table<C>,
  key: Extract<keyof C, string>,
): View<C> => ({
  sql: `SELECT ${Object.keys(table.columns).map(columnName).join(', ')} FROM ${table.name}`,
  key,
  columns: table.columns,
});
