import type { ColumnSpec } from '../core/column.ts';
import type { DatabaseError } from '../core/database-error.ts';
import type { Handle, RawRow } from '../core/database.ts';
import type { Relations } from '../core/relation.ts';
import { type Result, err, ok } from '../core/result.ts';
import { type Table, columnName } from '../core/table.ts';
import type { View } from '../core/view.ts';

/** Uma diferença entre o que foi declarado e o que o banco tem. */
export type Mismatch = Readonly<{ where: string; declared: string; actual: string }>;

const REFERENCE = /_(id|ref)$/;

const physicalType = ({ type }: ColumnSpec): string => {
  switch (type.kind) {
    case 'uuid':
      return 'varchar(36) exact';
    case 'fixed-uuid':
      return 'char(36) exact';
    case 'identifier':
      return `varchar(${type.length}) exact`;
    case 'text':
    case 'one-of':
      return `varchar(${type.length})`;
    case 'cents':
    case 'big-integer':
      return 'bigint';
    case 'integer':
      return 'int';
    case 'small-integer':
      return 'smallint';
    case 'boolean':
      return 'tinyint(1)';
    case 'date':
      return 'date';
    case 'timestamp':
      return 'datetime(3)';
  }
};

const describeSpec = (spec: ColumnSpec): string => {
  const { defaultValue } = spec;
  const normalized = typeof defaultValue === 'boolean' ? Number(defaultValue) : defaultValue;
  return [
    physicalType(spec),
    spec.isNullable ? 'null' : 'not null',
    ...(spec.isPrimaryKey ? ['primary key'] : []),
    ...(normalized === undefined ? [] : [`default ${normalized}`]),
  ].join(' ');
};

const describeActual = (row: RawRow): string =>
  [
    `${String(row['type'])}${String(row['collation']).endsWith('_bin') ? ' exact' : ''}`,
    row['nullable'] === 'YES' ? 'null' : 'not null',
    ...(row['key'] === 'PRI' ? ['primary key'] : []),
    ...(typeof row['default_value'] === 'string' ? [`default ${row['default_value']}`] : []),
  ].join(' ');

/** Valores de `coluna in ('a','b')`, ou de `coluna = 'a'`, no texto de um CHECK do MySQL. */
const listedValues = (clauses: readonly string[], column: string): string | null => {
  for (const clause of clauses) {
    const text = clause.replaceAll("\\'", "'");
    const single = text.startsWith(`(\`${column}\` = _`) ? text : undefined;
    const list = text.split(`\`${column}\` in (`)[1]?.split(')')[0] ?? single;
    if (list !== undefined)
      return [...list.matchAll(/'([^']*)'/g)]
        .map((m) => m[1] ?? '')
        .sort()
        .join(', ');
  }
  return null;
};

const COLUMNS = `
SELECT COLUMN_NAME AS name, COLUMN_TYPE AS type, COLLATION_NAME AS collation,
  IS_NULLABLE AS nullable, COLUMN_KEY AS \`key\`, COLUMN_DEFAULT AS default_value
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`;

const CHECKS = `
SELECT c.CHECK_CLAUSE AS clause
FROM information_schema.TABLE_CONSTRAINTS AS t
INNER JOIN information_schema.CHECK_CONSTRAINTS AS c
  ON c.CONSTRAINT_SCHEMA = t.CONSTRAINT_SCHEMA AND c.CONSTRAINT_NAME = t.CONSTRAINT_NAME
WHERE t.TABLE_SCHEMA = DATABASE() AND t.TABLE_NAME = ? AND t.CONSTRAINT_TYPE = 'CHECK'`;

const FOREIGN_KEYS = `
SELECT k.COLUMN_NAME AS name, k.REFERENCED_TABLE_NAME AS target, r.DELETE_RULE AS on_delete,
  EXISTS (
    SELECT 1 FROM information_schema.STATISTICS AS s
    WHERE s.TABLE_SCHEMA = k.TABLE_SCHEMA AND s.TABLE_NAME = k.TABLE_NAME
      AND s.COLUMN_NAME = k.COLUMN_NAME AND s.NON_UNIQUE = 0
      AND NOT EXISTS (
        SELECT 1 FROM information_schema.STATISTICS AS other
        WHERE other.TABLE_SCHEMA = s.TABLE_SCHEMA AND other.TABLE_NAME = s.TABLE_NAME
          AND other.INDEX_NAME = s.INDEX_NAME AND other.SEQ_IN_INDEX > 1
      )
  ) AS is_unique
FROM information_schema.KEY_COLUMN_USAGE AS k
INNER JOIN information_schema.REFERENTIAL_CONSTRAINTS AS r
  ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME
WHERE k.TABLE_SCHEMA = DATABASE() AND k.TABLE_NAME = ?`;

type Link = Readonly<{ child: string; column: string; description: string }>;

const onDeleteOf = (rule: unknown): string =>
  rule === 'CASCADE' ? 'cascade' : rule === 'SET NULL' ? 'set-null' : 'restrict';

const declaredLinks = (all: readonly Relations[]): readonly Link[] =>
  all.flatMap(({ table, relations }) =>
    Object.values(relations).map((r): Link => {
      const by = columnName(r.by);
      if (r.kind === 'refers-to')
        return { child: table.name, column: by, description: 'no foreign key' };
      const [child, parent] = r.kind === 'belongs-to' ? [table, r.target] : [r.target, table];
      const unique = r.kind === 'has-one' ? ' unique' : '';
      return {
        child: child.name,
        column: by,
        description: `${parent.name} on delete ${r.onDelete}${unique}`,
      };
    }),
  );

const unwrap = async (
  db: Handle,
  text: string,
  table: string,
): Promise<Result<readonly RawRow[], DatabaseError>> => {
  const result = await db.execute({ text, params: [table] });
  return result.ok ? ok(result.value.rows) : result;
};

/**
 * Compara tabelas e relações declaradas com o banco.
 * @returns lista vazia quando tudo bate; não confere índices nem CHECK que não seja lista de valores.
 */
export const compare = async (
  db: Handle,
  tables: readonly Table[],
  relations: readonly Relations[],
): Promise<Result<readonly Mismatch[], DatabaseError>> => {
  const found: Mismatch[] = [];
  const expect = (where: string, declared: string, actual: string): void => {
    if (declared !== actual) found.push({ where, declared, actual });
  };
  const links = declaredLinks(relations);

  for (const table of tables) {
    const columns = await unwrap(db, COLUMNS, table.name);
    if (!columns.ok) return columns;
    const checks = await unwrap(db, CHECKS, table.name);
    if (!checks.ok) return checks;
    const foreignKeys = await unwrap(db, FOREIGN_KEYS, table.name);
    if (!foreignKeys.ok) return foreignKeys;

    const actual = new Map(columns.value.map((c) => [String(c['name']), describeActual(c)]));
    const clauses = checks.value.map((c) => String(c['clause']));
    const declared = new Set<string>();

    for (const [key, { spec }] of Object.entries(table.columns)) {
      const name = columnName(key);
      const where = `${table.name}.${name}`;
      declared.add(name);
      expect(where, describeSpec(spec), actual.get(name) ?? 'missing');
      const values =
        spec.type.kind === 'one-of' ? [...spec.type.values].sort().join(', ') : 'free text';
      expect(`${where} values`, values, listedValues(clauses, name) ?? 'free text');
    }
    for (const [name, description] of actual) {
      if (!declared.has(name))
        found.push({ where: `${table.name}.${name}`, declared: 'missing', actual: description });
    }

    const keys = new Map(foreignKeys.value.map((k) => [String(k['name']), k]));
    const own = links.filter((l) => l.child === table.name);
    for (const link of own) {
      const key = keys.get(link.column);
      const unique =
        link.description.endsWith(' unique') && Number(key?.['is_unique']) === 1 ? ' unique' : '';
      expect(
        `${table.name}.${link.column} relation`,
        link.description,
        key === undefined
          ? 'no foreign key'
          : `${String(key['target'])} on delete ${onDeleteOf(key['on_delete'])}${unique}`,
      );
    }
    for (const name of actual.keys()) {
      if (own.some((l) => l.column === name) || (!keys.has(name) && !REFERENCE.test(name)))
        continue;
      const isOwnKey = Object.entries(table.columns).some(
        ([k, c]) => columnName(k) === name && c.spec.isPrimaryKey,
      );
      if (!isOwnKey)
        found.push({
          where: `${table.name}.${name} relation`,
          declared: 'missing',
          actual: keys.has(name) ? 'foreign key' : 'reference',
        });
    }
  }
  return ok(found);
};

/** Confere se o `.sql` da consulta compila e devolve exatamente as colunas declaradas. */
export const compareView = async (
  db: Handle,
  view: View,
): Promise<Result<readonly Mismatch[], DatabaseError>> => {
  const result = await db.execute({
    text: `SELECT * FROM (\n${view.sql}\n) AS q LIMIT 0`,
    params: [],
  });
  if (!result.ok) return err(result.error);
  const declared = Object.keys(view.columns).map(columnName).sort().join(', ');
  const actual = [...result.value.columns].sort().join(', ');
  return ok(declared === actual ? [] : [{ where: 'view', declared, actual }]);
};
