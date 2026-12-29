import type { Dialect, SqlValue, Statement } from './database.ts';
import { type Result, err, ok } from './result.ts';
import { type Columns, columnName } from './table.ts';

type Comparison = '=' | '<>' | '>=' | '<=';

type Node =
  | Readonly<{ kind: 'skip' }>
  | Readonly<{ kind: 'compare'; column: string; operator: Comparison; value: unknown }>
  | Readonly<{ kind: 'one-of'; column: string; values: readonly unknown[] }>
  | Readonly<{ kind: 'contains'; column: string; term: unknown }>
  | Readonly<{ kind: 'null'; column: string; expected: boolean }>
  | Readonly<{ kind: 'group'; joiner: 'AND' | 'OR'; nodes: readonly Node[] }>;

export type Pair = readonly [column: string, value: unknown];

/** Condição de leitura; `P` guarda os pares coluna e valor que ela exige da consulta. */
export type Filter<P extends Pair = Pair> = Readonly<{ node: Node; pairs?: P }>;

type PairsOf<F> = F extends Filter<infer P> ? P : never;

const SKIP: Filter<never> = { node: { kind: 'skip' } };

const comparison =
  (operator: Comparison) =>
  <const K extends string, const V>(column: K, value: V | undefined): Filter<readonly [K, V]> =>
    value === undefined ? SKIP : { node: { kind: 'compare', column, operator, value } };

/** Igualdade; `undefined` dispensa o filtro. */
export const equals = comparison('=');

export const notEquals = comparison('<>');

export const atLeast = comparison('>=');

export const atMost = comparison('<=');

/** Pertence à lista; lista vazia não acha nada e `undefined` dispensa o filtro. */
export const oneOf = <const K extends string, const V>(
  column: K,
  values: readonly V[] | undefined,
): Filter<readonly [K, V]> =>
  values === undefined ? SKIP : { node: { kind: 'one-of', column, values } };

/** Contém o texto, tratando `%` e `_` como caracteres comuns. */
export const contains = <const K extends string>(
  column: K,
  term: string | undefined,
): Filter<readonly [K, string]> =>
  term === undefined ? SKIP : { node: { kind: 'contains', column, term } };

export const isNull = <const K extends string>(column: K): Filter<readonly [K, never]> => ({
  node: { kind: 'null', column, expected: true },
});

export const isNotNull = <const K extends string>(column: K): Filter<readonly [K, never]> => ({
  node: { kind: 'null', column, expected: false },
});

const group =
  (joiner: 'AND' | 'OR') =>
  <const F extends readonly Filter[]>(...filters: F): Filter<PairsOf<F[number]>> => {
    const nodes = filters.map((f) => f.node).filter((n) => n.kind !== 'skip');
    return nodes.length === 0 ? SKIP : { node: { kind: 'group', joiner, nodes } };
  };

/** Todas as condições valem. */
export const all = group('AND');

/** Ao menos uma das condições vale. */
export const any = group('OR');

/**
 * Traduz o filtro para SQL com parâmetros.
 * @returns `null` quando não há condição; erro para coluna desconhecida ou valor inválido.
 */
export const compile = (
  filter: Filter,
  columns: Columns,
  dialect: Dialect,
): Result<Statement | null, string> => {
  const params: SqlValue[] = [];

  const add = (column: string, value: unknown): Result<'?', string> => {
    const encoded = columns[column]?.encode(value) ?? err('unknown-column');
    if (!encoded.ok) return err(`${column}: ${encoded.error}`);
    params.push(encoded.value);
    return ok('?');
  };

  const visit = (node: Node): Result<string, string> => {
    if (node.kind === 'skip') return ok('TRUE');
    if (node.kind === 'group') {
      const parts: string[] = [];
      for (const child of node.nodes) {
        const part = visit(child);
        if (!part.ok) return part;
        parts.push(part.value);
      }
      return ok(`(${parts.join(` ${node.joiner} `)})`);
    }
    if (!Object.hasOwn(columns, node.column)) return err(`unknown-column: ${node.column}`);
    const name = dialect.quote(columnName(node.column));
    switch (node.kind) {
      case 'null':
        return ok(`${name} IS ${node.expected ? '' : 'NOT '}NULL`);
      case 'contains':
        if (typeof node.term !== 'string') return err(`${node.column}: expected-string`);
        params.push(`%${dialect.escapeLike(node.term)}%`);
        return ok(`${name} LIKE ?`);
      case 'compare': {
        const mark = add(node.column, node.value);
        return mark.ok ? ok(`${name} ${node.operator} ?`) : mark;
      }
      case 'one-of': {
        if (node.values.length === 0) return ok('FALSE');
        for (const value of node.values) {
          const mark = add(node.column, value);
          if (!mark.ok) return mark;
        }
        return ok(`${name} IN (${node.values.map(() => '?').join(', ')})`);
      }
    }
  };

  if (filter.node.kind === 'skip') return ok(null);
  const text = visit(filter.node);
  return text.ok ? ok({ text: text.value, params }) : text;
};
