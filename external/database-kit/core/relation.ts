import type { Table } from './table.ts';

export type OnDelete = 'cascade' | 'restrict' | 'set-null';

type KeyOf<T extends Table> = Extract<keyof T['columns'], string>;

/** A chave estrangeira mora na outra tabela, e o banco a garante. */
export type Owned = Readonly<{
  kind: 'has-many' | 'has-one';
  target: Table;
  by: string;
  onDelete: OnDelete;
}>;

/** A chave estrangeira mora nesta tabela, e o banco a garante. */
export type BelongsTo<K extends string = string> = Readonly<{
  kind: 'belongs-to';
  target: Table;
  by: K;
  onDelete: OnDelete;
}>;

/** Referência por identidade: o banco não garante que o alvo existe. */
export type RefersTo<K extends string = string> = Readonly<{
  kind: 'refers-to';
  target: string;
  by: K;
}>;

export type Relation = Owned | BelongsTo | RefersTo;

export type Relations = Readonly<{ table: Table; relations: Readonly<Record<string, Relation>> }>;

export const hasMany = <T extends Table>(
  target: T,
  options: Readonly<{ by: KeyOf<T>; onDelete: OnDelete }>,
): Owned => ({ kind: 'has-many', target, ...options });

export const hasOne = <T extends Table>(
  target: T,
  options: Readonly<{ by: KeyOf<T>; onDelete: OnDelete }>,
): Owned => ({ kind: 'has-one', target, ...options });

export const belongsTo = <const K extends string>(
  target: Table,
  options: Readonly<{ by: K; onDelete: OnDelete }>,
): BelongsTo<K> => ({ kind: 'belongs-to', target, ...options });

export const refersTo = <const K extends string>(
  target: string,
  options: Readonly<{ by: K }>,
): RefersTo<K> => ({ kind: 'refers-to', target, ...options });

/** Relações de uma tabela; coluna inexistente em `by` não compila. */
export const define = <T extends Table>(
  table: T,
  relations: Readonly<Record<string, Owned | BelongsTo<KeyOf<T>> | RefersTo<KeyOf<T>>>>,
): Relations => ({ table, relations });
