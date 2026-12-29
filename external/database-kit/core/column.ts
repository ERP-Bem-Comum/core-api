import type { SqlValue } from './database.ts';
import { type Result, err, ok } from './result.ts';

export type ColumnType =
  | Readonly<{ kind: 'uuid' }>
  | Readonly<{ kind: 'fixed-uuid' }>
  | Readonly<{ kind: 'text'; length: number }>
  | Readonly<{ kind: 'identifier'; length: number }>
  | Readonly<{ kind: 'one-of'; length: number; values: readonly string[] }>
  | Readonly<{ kind: 'cents' }>
  | Readonly<{ kind: 'big-integer' }>
  | Readonly<{ kind: 'integer' }>
  | Readonly<{ kind: 'small-integer' }>
  | Readonly<{ kind: 'boolean' }>
  | Readonly<{ kind: 'date' }>
  | Readonly<{ kind: 'timestamp' }>;

export type ColumnSpec = Readonly<{
  type: ColumnType;
  isNullable: boolean;
  isPrimaryKey: boolean;
  defaultValue?: string | number | boolean;
}>;

type Codec<T> = Readonly<{
  decode: (raw: unknown) => Result<T, string>;
  encode: (value: unknown) => Result<SqlValue, string>;
}>;

/** Coluna declarada: descrição pura em `spec`, mais a conversão entre banco e código. */
export type Column<T> = Codec<T> &
  Readonly<{
    spec: ColumnSpec;
    nullable: () => Column<T | null>;
    primaryKey: () => Column<T>;
    default: (value: string | number | boolean) => Column<T>;
  }>;

export type ValueOf<C> = C extends Column<infer T> ? T : never;

const make = <T>(spec: ColumnSpec, codec: Codec<T>): Column<T> => ({
  ...codec,
  spec,
  nullable: () =>
    make<T | null>(
      { ...spec, isNullable: true },
      { encode: codec.encode, decode: (raw) => (raw === null ? ok(null) : codec.decode(raw)) },
    ),
  primaryKey: () => make({ ...spec, isPrimaryKey: true }, codec),
  default: (value) => make({ ...spec, defaultValue: value }, codec),
});

const column = <T>(type: ColumnType, codec: Codec<T>): Column<T> =>
  make({ type, isNullable: false, isPrimaryKey: false }, codec);

const stringCodec: Codec<string> = {
  decode: (raw) => (typeof raw === 'string' ? ok(raw) : err('expected-string')),
  encode: (value) => (typeof value === 'string' ? ok(value) : err('expected-string')),
};

const encodeInteger = (value: unknown): Result<number, string> =>
  typeof value === 'number' && Number.isSafeInteger(value)
    ? ok(value)
    : err('expected-safe-integer');

const integerCodec: Codec<number> = {
  decode: (raw) =>
    encodeInteger(typeof raw === 'string' && /^-?\d+$/.test(raw) ? Number(raw) : raw),
  encode: encodeInteger,
};

const encodeDate = (value: unknown): Result<Date, string> =>
  value instanceof Date && !Number.isNaN(value.getTime()) ? ok(value) : err('expected-valid-date');

const dateCodec: Codec<Date> = { decode: encodeDate, encode: encodeDate };

/** Identificador UUID que diferencia maiúsculas. */
export const uuid = (): Column<string> => column({ kind: 'uuid' }, stringCodec);

/** Como `uuid`, numa coluna de tamanho fixo. */
export const fixedUuid = (): Column<string> => column({ kind: 'fixed-uuid' }, stringCodec);

/** Texto para pessoas: a comparação ignora acento e maiúsculas. */
export const text = (length: number): Column<string> =>
  column({ kind: 'text', length }, stringCodec);

/** Texto para máquinas: a comparação é exata. */
export const identifier = (length: number): Column<string> =>
  column({ kind: 'identifier', length }, stringCodec);

/** Texto limitado a uma lista de valores, garantida pelo banco. */
export const oneOf = <const V extends readonly string[]>(
  values: V,
  options: Readonly<{ length: number }>,
): Column<V[number]> => {
  const parse = (value: unknown): Result<V[number], string> =>
    typeof value === 'string' && values.includes(value) ? ok(value) : err('value-not-in-list');
  return column(
    { kind: 'one-of', length: options.length, values },
    { decode: parse, encode: parse },
  );
};

/** Dinheiro em centavos inteiros. */
export const cents = (): Column<number> => column({ kind: 'cents' }, integerCodec);

export const bigInteger = (): Column<number> => column({ kind: 'big-integer' }, integerCodec);

export const integer = (): Column<number> => column({ kind: 'integer' }, integerCodec);

export const smallInteger = (): Column<number> => column({ kind: 'small-integer' }, integerCodec);

export const boolean = (): Column<boolean> =>
  column(
    { kind: 'boolean' },
    {
      decode: (raw) =>
        raw === 1 || raw === true
          ? ok(true)
          : raw === 0 || raw === false
            ? ok(false)
            : err('expected-boolean'),
      encode: (value) => (typeof value === 'boolean' ? ok(value) : err('expected-boolean')),
    },
  );

/** Dia sem hora, lido como meia-noite UTC. */
export const date = (): Column<Date> => column({ kind: 'date' }, dateCodec);

/** Instante em UTC, com milissegundos. */
export const timestamp = (): Column<Date> => column({ kind: 'timestamp' }, dateCodec);
