/** Separador que não ocorre nos valores, para a chave não colidir por concatenação ambígua. */
const SEP = ' ';

type Encodable = string | number | boolean | Date | null | undefined;

const encode = (value: Encodable): string => {
  if (value === null || value === undefined) return 'null';
  if (value instanceof Date) return `date:${String(value.getTime())}`;
  return String(value);
};

const joinKey = (parts: readonly Encodable[]): string => parts.map(encode).join(SEP);

/**
 * Chave de conteúdo de retenção ou imposto registrado — as duas têm a mesma forma.
 *
 * O `id` fica FORA de propósito: `mapRetentionsToRows` e `mapRegisteredTaxesToRows` geram
 * `id: newUuid()` a cada chamada, então dois saves do mesmo estado produzem ids diferentes com
 * conteúdo idêntico. Comparar por id faria toda gravação parecer mudança.
 */
export const taxLikeKey = (row: {
  readonly type: string;
  readonly base: number;
  readonly rateBps: number;
  readonly value: number;
}): string => joinKey([row.type, row.base, row.rateBps, row.value]);

/**
 * Chave de título. Aqui o `id` ENTRA: desde o PR #794 o título tem identidade estável, e é ela
 * que `fin_remittance_payables` referencia.
 *
 * `createdAt` fica fora: `mapPayablesToRows` o preenche com `new Date()` a cada chamada, então
 * incluí-lo faria todo save parecer mudança e anularia a comparação inteira.
 *
 * ⚠️ Os campos opcionais aceitam `undefined` E `null`, e os dois produzem a MESMA chave. A
 * assimetria vem das duas pontas: o tipo de INSERT do Drizzle marca `paidAt`, `paymentDetail` e
 * `retentionType` como opcionais, enquanto o SELECT sempre devolve `null`. Como ambos significam
 * "ausente", distingui-los faria todo documento com campo vazio parecer alterado a cada save.
 *
 * O `| undefined` é explícito, e não só o `?`, porque sob `exactOptionalPropertyTypes` deste
 * tsconfig `campo?: T` significa "pode estar AUSENTE", não "pode valer `undefined`" — e o tipo
 * de INSERT do Drizzle declara `T | null | undefined`.
 */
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

/**
 * Os dois conjuntos representam o mesmo estado?
 *
 * MULTICONJUNTO, não conjunto: duas retenções idênticas são dois títulos filhos, e tratá-las
 * como uma faria o segundo sumir em silêncio. A ordem é irrelevante — o `SELECT` não promete
 * ordem sem `ORDER BY`, e considerar reordenação como mudança emitiria o DELETE que este
 * módulo existe para evitar.
 */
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

/**
 * Os dois lotes têm exatamente os mesmos ids (#1057)?
 *
 * É o segundo passo depois de `sameRowSet`: o conteúdo mudou, mas os TÍTULOS são os mesmos — troca
 * de forma, de complemento ou de vencimento num Aprovado. Aí a escrita é UPDATE por id, e não hard
 * replace. O DELETE seria recusado pela FK `RESTRICT` de `fin_remittance_payables` assim que o título
 * tivesse passado por qualquer remessa, inclusive uma descartada, que é exatamente o caso de quem
 * troca Boleto por Pix depois de a remessa não ter ido ao banco.
 */
export const sameIdSet = (
  existing: readonly { readonly id: string }[],
  incoming: readonly { readonly id: string }[],
): boolean => {
  if (existing.length !== incoming.length) return false;
  const ids = new Set(existing.map((r) => r.id));
  return ids.size === existing.length && incoming.every((r) => ids.has(r.id));
};
