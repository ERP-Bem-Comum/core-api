/** Separador que não ocorre nos valores, para a chave não colidir por concatenação ambígua. */
const SEP = ' ';

type Encodable = string | number | boolean | Date | null | undefined;

const encode = (value: Encodable): string => {
  if (value === null || value === undefined) return 'null';
  if (value instanceof Date) return `date:${String(value.getTime())}`;
  return String(value);
};

const joinKey = (parts: readonly Encodable[]): string => parts.map(encode).join(SEP);

/** Chave de conteúdo de retenção ou imposto registrado — as duas têm a mesma forma. */
export const taxLikeKey = (row: {
  readonly type: string;
  readonly base: number;
  readonly rateBps: number;
  readonly value: number;
}): string => joinKey([row.type, row.base, row.rateBps, row.value]);

/** Chave de título. */
export const payableKey = (row: {
  readonly id: string;
  readonly kind: string;
  readonly retentionType?: string | null | undefined;
  readonly status: string;
  readonly value: number;
  readonly dueDate?: Date | null | undefined;
  readonly paymentMethod?: string | null | undefined;
  readonly paymentDetail?: string | null | undefined;
  readonly paidAt?: Date | null | undefined;
  readonly paymentMethodChangedAt?: Date | null | undefined;
}): string =>
  joinKey([
    row.id,
    row.kind,
    row.retentionType ?? null,
    row.status,
    row.value,
    row.dueDate ?? null,
    row.paymentMethod ?? null,
    row.paymentDetail ?? null,
    row.paidAt ?? null,
    row.paymentMethodChangedAt ?? null,
  ]);

/** Os dois conjuntos representam o mesmo estado? */
export const sameRowSet = <A, B>(
  existing: readonly A[],
  incoming: readonly B[],
  key: (row: A | B) => string,
): boolean => {
  if (existing.length !== incoming.length) return false;

  const counts = new Map<string, number>();
  for (const row of existing) {
    const k = key(row);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  for (const row of incoming) {
    const k = key(row);
    const n = counts.get(k);
    if (n === undefined || n === 0) return false;
    counts.set(k, n - 1);
  }
  return true;
};

/** Os dois lotes têm exatamente os mesmos ids? */
export const sameIdSet = (
  existing: readonly { readonly id: string }[],
  incoming: readonly { readonly id: string }[],
): boolean => {
  if (existing.length !== incoming.length) return false;
  const ids = new Set(existing.map((r) => r.id));
  return ids.size === existing.length && incoming.every((r) => ids.has(r.id));
};
