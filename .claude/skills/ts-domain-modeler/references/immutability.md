# Imutabilidade

Fonte da linguagem: [`Object Types.md`](../../../../handbook/reference/typescript/Object%20Types.md) (propriedades `readonly`) e [`Mapped Types.md`](../../../../handbook/reference/typescript/Type%20Manipulation/Mapped%20Types.md) (modificadores de mapeamento). A fachada de congelamento é `src/shared/primitives/immutable.ts`.

## Princípio

Valor de domínio não muda depois de criado. Toda operação devolve uma versão nova; quem tem a anterior continua vendo a anterior. O compilador cobra pelos tipos `readonly`, e o congelamento cobra em runtime.

## Nos tipos

- `Readonly<{ ... }>` em todo tipo de domínio: o compilador recusa atribuição a campo.
- `readonly T[]` em todo array: some `push`, `splice`, `sort` e atribuição por índice.
- `Readonly<...>` é raso. Campo objeto dentro dele precisa do próprio `Readonly`, ou ser um VO que já é.
- Parâmetro de tipo nosso é `Readonly<...>`: o oxlint cobra `prefer-readonly-parameter-types`. Tipo de terceiro mutável por desenho entra no `allow` do `.oxlintrc.json` pelo nome (rule [`comments.md`](../../../rules/comments.md), R4).
- Evite um `DeepReadonly` recursivo genérico: declarar `readonly` em cada nível dá mensagem de erro legível.

## Em runtime

- `immutable(value)` congela a raiz e devolve `Readonly<T>`; `deepImmutable(value)` congela todos os níveis. Os dois congelam no lugar, sem copiar.
- `Object.freeze` fora da fachada é recusado por `tests/cleanup/immutable-facade-single-source.test.ts`.
- Objetos de VO saem congelados do smart constructor (`frozenMoney` em `src/shared/kernel/money.ts`).

## Mudança por cópia

Transição de estado espalha o anterior e sobrescreve o que muda:

```ts
const next: ExpiredContract = immutable({
  ...contract,
  status: 'Expired' as const,
  endedAt: at,
});
```

O trecho é de `expire` em `src/modules/contracts/domain/contract/contract.ts`. O `as const` mantém o literal; sem ele, `status` alarga para `string` e a união quebra em quem consome. Anotar o destino (`const next: ExpiredContract`) faz o compilador conferir o resultado.

Atualização dentro do mesmo estado passa pelo helper do agregado, que restringe o patch aos campos editáveis e preserva o subtipo pelo parâmetro genérico:

```ts
export const updateContract = <T extends Contract>(prev: T, patch: ContractUpdate): T =>
  immutable({ ...prev, ...patch });
```

Está em `src/modules/contracts/domain/contract/types.ts`; `updateContract(active, patch)` continua `ActiveContract`.

## Arrays

| Mutável | Por cópia |
| --- | --- |
| `arr.push(x)` | `[...arr, x]` |
| `arr.unshift(x)` | `[x, ...arr]` |
| `arr.pop()` | `arr.slice(0, -1)` |
| `arr.splice(i, 1)` | `arr.toSpliced(i, 1)` ou `arr.filter(...)` |
| `arr.sort(fn)` | `arr.toSorted(fn)` |
| `arr.reverse()` | `arr.toReversed()` |
| `arr[i] = x` | `arr.with(i, x)` |

Array literal vazio num campo `readonly T[]` precisa do tipo, como `[] as readonly AmendmentId[]`.

Acumular num `let` ou num array local dentro de uma função é aceitável quando nada escapa antes de pronto: `sum` em `src/shared/kernel/money.ts` reatribui um `let` local e devolve o resultado.

## Datas

`Date` é mutável. Nunca chame `set*` numa data que veio de um tipo de domínio; para derivar outra, crie uma nova. Data de calendário sem hora usa o VO `PlainDate` de `src/shared/kernel/plain-date.ts`. O instante "agora" chega como argumento: o domínio não chama `new Date()` sem argumento (`tests/cleanup/domain-clock-injection.test.ts`).

## `as const`

Literal que precisa manter o tipo exato (discriminador, tupla passada a `combine` ou a `exhaustiveStringUnion`) leva `as const`. Não é cast: só impede o alargamento.

## Anti-padrões

| Em vez de | Faça |
| --- | --- |
| `contract.status = 'Expired'` | `immutable({ ...contract, status: 'Expired' as const })` |
| `let contract = ...; contract = { ...contract, ... }` em sequência | uma constante por passo |
| `interface X { items: Y[] }` em domínio | `type X = Readonly<{ items: readonly Y[] }>` |
| cast para um tipo mutável para "destravar" | repensar o modelo |
| `structuredClone` no domínio | não é preciso: nada muda no lugar |
