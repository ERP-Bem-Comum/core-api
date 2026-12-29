import type { Column, ValueOf } from './column.ts';

export type Columns = Readonly<Record<string, Column<unknown>>>;

export type RowOf<C extends Columns> = Readonly<{ [K in keyof C]: ValueOf<C[K]> }>;

export type Table<C extends Columns = Columns> = Readonly<{ name: string; columns: C }>;

/** Linha da tabela como o código a enxerga. */
export type Row<T extends Table> = RowOf<T['columns']>;

export const define = <C extends Columns>(name: string, columns: C): Table<C> => ({
  name,
  columns,
});

/** Nome da coluna no banco: `supplierRef` vira `supplier_ref`. */
export const columnName = (key: string): string =>
  key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
