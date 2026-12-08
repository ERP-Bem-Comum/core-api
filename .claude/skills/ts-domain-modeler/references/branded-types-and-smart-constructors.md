# Branded types e smart constructors

Fonte da linguagem: [`Object Types.md`](../../../../handbook/reference/typescript/Object%20Types.md) e [`Mapped Types.md`](../../../../handbook/reference/typescript/Type%20Manipulation/Mapped%20Types.md) do Handbook do TypeScript, copiados em `handbook/reference/typescript/`. A primitiva do projeto é `src/shared/primitives/brand.ts`; a rule [`shared-primitives.md`](../../../rules/shared-primitives.md) vale sobre ela.

## O problema que o brand resolve

O TypeScript é estrutural: dois `string` são intercambiáveis, e um CPF passado onde se esperava um CNPJ compila. `Brand<T, K>` acrescenta uma marca só de tipo, chaveada por um `unique symbol` declarado uma vez em `brand.ts`, que torna `Brand<string, 'Cnpj'>` e `Brand<string, 'Cpf'>` incompatíveis. Em runtime o valor marcado é o próprio valor de origem.

O brand não valida nada: ele registra que a validação aconteceu. Por isso todo brand vem com um smart constructor.

## Anatomia de um smart constructor

1. Recebe a entrada crua (`string`, `number`, objeto simples).
2. Normaliza e valida pelas regras do domínio.
3. Devolve `Result<Brandado, Erro>`, com `E` em união fechada.
4. É o único lugar onde o cast para o brand acontece, no arquivo que declara o tipo. Fora dele, o gate `tests/cleanup/brand-cast-ownership.test.ts` recusa o cast.

Exemplos para abrir:

| Arquivo | O que mostra |
| --- | --- |
| `src/shared/kernel/cnpj.ts` | `parse` com normalização, regex alfanumérica e dígito verificador; auxiliares privados com nome que explica a regra |
| `src/shared/kernel/money.ts` | wrapper-brand, constante `ZERO`, operações que também devolvem `Result` (`add`, `subtract`, `sum`) |
| `src/shared/kernel/non-zero-money.ts` | refinamento de um brand existente |
| `src/shared/kernel/plain-date.ts` | dois construtores para duas origens (`from` para ISO, `fromDate` para `Date`) |
| `src/modules/contracts/domain/shared/contract-id.ts` | ID com `generate` e `rehydrate` |

## Wrapper-brand ou primitivo-brand

| Forma | Quando | Exemplo |
| --- | --- | --- |
| Wrapper-brand: `Brand<{ readonly cents: number }, 'Money'>` | o valor é grandeza, unidade ou tem estrutura que pode crescer | `Money`, `Period` |
| Primitivo-brand: `Brand<string, 'ContractId'>` | identificador opaco, sem estrutura interna relevante | `ContractId`, `UserRef`, `Cnpj` |

A escolha segue o potencial de extensão: acrescentar campo a um wrapper não quebra quem consome; trocar um primitivo-brand por objeto quebra.

## Refinar um VO existente

Uma invariante a mais sobre um tipo brandado vira propriedade nomeada extra, não brand de brand:

```ts
export type NonZeroMoney = Money & { readonly __nonZeroMoney: true };

export const from = (m: Money): Result<NonZeroMoney, NonZeroMoneyError> => {
  const valid = fromCents(m.cents);
  if (!valid.ok) return valid;
  return valid.value.cents === 0 ? err('money-must-be-non-zero') : ok(valid.value as NonZeroMoney);
};
```

`NonZeroMoney` é atribuível a `Money` sem cast, e o refinamento revalida a base, então um `Money` forjado não vira `NonZeroMoney`.

## Identidade nova e reidratação

ID tem dois caminhos, com nomes distintos:

- `generate(): ContractId` cria identidade nova; é efeito, então quem gera é a camada de aplicação, que passa o id para a função de domínio.
- `rehydrate(raw: string): Result<ContractId, ContractIdError>` valida um id que já existe (banco, requisição).

Operação que reconstrói um agregado preserva o id de quem continua existindo (rule [`domain.md`](../../../rules/domain.md)).

## Módulo como namespace

O VO exporta funções livres e é consumido com `import * as`:

```ts
import * as Money from '#src/shared/kernel/money.ts';

const price = Money.fromCents(12_345);
```

- Constante de identidade é `const` (`Money.ZERO`), não função que a reconstrói.
- O agregado de contrato agrupa as funções num objeto exportado (`export const Contract = { create, expire, ... }` em `src/modules/contracts/domain/contract/contract.ts`); para VO, prefira funções livres.

## Parse, não validate

| Em vez de | Faça |
| --- | --- |
| `isValidCents(n): boolean` e depois `n as Money` | `fromCents(n): Result<Money, MoneyError>` |
| validar no use case e passar `string` ao domínio | o use case chama o smart constructor e passa o tipo brandado |
| `cnpj: string` em tipo de domínio | `cnpj: Cnpj` |
| `interface Cnpj { value: string }` | `type Cnpj = Brand<string, 'Cnpj'>` |
| cast `as Money` em mapper, teste ou use case | o smart constructor do VO |
| reimplementar a validação de CNPJ ou CPF | o VO de `src/shared/kernel/` |

## Quando não brandar

- DTO de entrada e saída do adapter: usa primitivos; a conversão acontece na borda, pelo smart constructor.
- Valor interno a uma função, que não atravessa fronteira.
- A casca do agregado: o agregado se identifica pelo `id` brandado e pelo discriminador.

## Limites

- O brand some em runtime: `JSON.parse` e o `row` do banco entregam o tipo base, e a borda precisa passar de novo pelo smart constructor.
- Um cast errado produz um tipo que mente, exatamente onde o resto do código deixou de checar.
