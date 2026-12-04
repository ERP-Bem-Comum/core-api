# Result e composição

Fonte da linguagem: [`Narrowing.md`](../../../../handbook/reference/typescript/Narrowing.md) e [`Generics.md`](../../../../handbook/reference/typescript/Type%20Manipulation/Generics.md). A primitiva é `src/shared/primitives/result.ts`, com os testes em `tests/shared/result.test.ts`; a rule [`shared-primitives.md`](../../../rules/shared-primitives.md) explica o raio de alcance de qualquer mudança nela.

## O tipo

`Result<T, E>` é uma união discriminada por `ok`: `{ ok: true, value }` ou `{ ok: false, error }`. O narrowing por `if (r.ok)` é nativo do compilador, sem biblioteca.

| Função | Para quê |
| --- | --- |
| `ok(value)`, `err(error)` | construir os ramos |
| `isOk(r)`, `isErr(r)` | type predicate para callback e filtro, onde `if (r.ok)` não alcança |
| `mapErr(r, f)` | traduzir o erro sem tocar o sucesso |
| `combine(results)` | juntar vários `Result` independentes, coletando **todos** os erros |

Não instale `neverthrow`, `fp-ts` ou `Effect`: o estilo do projeto é early return com narrowing, e `andThen`, `pipe` ou `ResultAsync` escondem o fluxo.

## Desenho do erro

- **String literal** em EN kebab-case quando o erro não carrega dado: `'invalid-cnpj'`, `'money-negative-value'`.
- **Objeto com `tag`** quando o chamador precisa de evidência para reagir. O payload carrega o que colidiu: o estado atual e o que se tentou. Abra `src/modules/contracts/domain/contract/errors.ts`: `contractCannotExpireYet(currentEnd, attemptedAt)` devolve o subtipo exato `ContractCannotExpireYet`, o que preserva o narrowing em quem testa `r.error.tag`.
- A união de erros do agregado lista cada subtipo; o `@returns` do TSDoc da função lista as variantes que ela devolve (rule [`comments.md`](../../../rules/comments.md), R2).
- Erro nunca é classe nem estende `Error`. A mensagem em PT-BR é montada na borda, a partir da variante.
- Estreite o `E` ao que a função de fato devolve: `fromCents` devolve `Exclude<MoneyError, 'money-negative-result'>`, porque nunca produz a variante de subtração.

## Três formas de compor

### Sequência dependente: early return

Cada passo usa o valor do anterior. `if (!r.ok) return r` propaga o erro, e depois dele o compilador sabe que `r.value` existe:

```ts
const atDate = PlainDate.fromDate(at);
if (!atDate.ok) return err(ContractError.contractInvalidEventDate());

if (!PlainDate.isAfter(atDate.value, contract.currentPeriod.end)) {
  return err(ContractError.contractCannotExpireYet(contract.currentPeriod.end, atDate.value));
}
```

O trecho é de `expire` em `src/modules/contracts/domain/contract/contract.ts`.

### Entradas independentes: `combine`

Quando nenhuma validação depende da outra, `combine` percorre todas e devolve todos os erros de uma vez, o que deixa a borda mostrar todos os campos inválidos:

```ts
const parts = combine<readonly [Money, Period], MoneyError | PeriodError>([
  Money.fromCents(input.valueCents),
  Period.create(input.start, input.end),
]);
if (!parts.ok) return err(parts.error);
const [value, period] = parts.value;
```

`combine` não para no primeiro erro: o ramo de erro é `readonly E[]`. Se o chamador quer um erro só, escolha qual com `mapErr`.

### Tradução de erro entre camadas: `mapErr`

Quando o erro de baixo precisa virar o erro de cima, traduza uma vez, no ponto em que a camada muda:

```ts
const boundary = mapErr(result, (cause) => ({ tag: 'invalid-input' as const, cause }));
```

As três coexistem num mesmo use case. A escolha segue o acoplamento entre as entradas, não preferência.

## Núcleo funcional, casca imperativa

O domínio é síncrono: funções de `domain/` devolvem `Result<T, E>`, nunca `Promise`. O use case em `application/` faz o I/O e devolve `Promise<Result<...>>`. Transição de agregado devolve o novo estado e o evento juntos: `Result<{ contract: ExpiredContract; event: ContractEvent }, ContractError>`.

## Anti-padrões

| Em vez de | Faça |
| --- | --- |
| `throw` em domínio | `return err(...)` |
| `try/catch` em domínio | o domínio não chama nada que lance; o adapter converte exceção de terceiro em `Result` |
| `unwrap` que lança | narrowing com `if (!r.ok) return r` |
| erro `string` livre (`err('deu ruim')`) | variante da união fechada |
| `Result<T, unknown>` | `E` explícito |
| `T \| null` para "não achou" quando o motivo importa | `Result<T, 'x-not-found'>` |
| `Result<boolean, E>` para validar | smart constructor que devolve o valor refinado |
