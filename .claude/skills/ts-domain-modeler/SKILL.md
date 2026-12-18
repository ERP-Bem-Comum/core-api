---
name: ts-domain-modeler
description: >
  Modela domínio em TypeScript puro no core-api: VO com smart constructor, branded type, union
  discriminada com switch exaustivo, Result sem throw, imutabilidade, sem class. Use ao criar ou
  mudar código em src/modules/*/domain/ ou src/shared/kernel/.
---

# TS Domain Modeler

Traduz regra de negócio em tipos e funções puras: zero framework, zero infraestrutura, zero I/O. O domínio é o núcleo funcional; `async`, repositório concreto e relógio real vivem na camada de aplicação e nos adapters.

## Quando usar

- Criar ou mudar VO, agregado, erro de domínio ou evento em `src/modules/<m>/domain/` ou em `src/shared/kernel/`.
- Revisar se um tipo de domínio está modelado de forma que o compilador cobre a regra.
- Decidir onde mora um tipo novo (kernel, `domain/shared/` do módulo, pasta do agregado).

Fora daqui: use case e ports de capacidade são da skill [`ports-and-adapters`](../ports-and-adapters/SKILL.md); fronteira entre módulos, da [`modular-monolith`](../modular-monolith/SKILL.md); schema e mapper de persistência, da [`drizzle-schema-author`](../drizzle-schema-author/SKILL.md).

## Fontes, nesta ordem

1. **O código.** Antes de modelar algo novo, abra o vizinho que já resolve o mesmo problema (exemplos ancorados abaixo).
2. **ADR aceito** que não esteja substituído. Quais ADRs não valem inteiros, versões de Node e TypeScript, módulos e scripts: invoque a skill [`estado-do-repo`](../estado-do-repo/SKILL.md). Não escreva esses fatos de memória.
3. As rules que já carregam com o path e **não** se repetem aqui:
   - [`domain.md`](../../rules/domain.md) — o que já é cobrado por mecanismo no domínio (`throw`, `class`, `any`, cast de brand fora do dono) e as regras de julgamento (erro como união, smart constructor, CNPJ alfanumérico, identidade preservada em rebuild).
   - [`shared-primitives.md`](../../rules/shared-primitives.md) — `Result`, `Brand`, `immutable`, `exhaustiveStringUnion`.
   - [`comments.md`](../../rules/comments.md) — o único texto permitido em `.ts` é TSDoc de uma frase colado na declaração. Vale para todo exemplo que você escrever.
   - Idioma de identificador, erro e evento: tabela "Idioma" do [`CLAUDE.md`](../../../CLAUDE.md).
4. `handbook/` é acervo. As regras formais do domínio (`handbook/domain_questions/`) orientam, mas o que existe é o que está no código.

## Onde cada coisa mora

| O quê | Onde |
| --- | --- |
| `Result`, `Brand`, `immutable`, `exhaustiveStringUnion` | `src/shared/primitives/` |
| VO usado por mais de um módulo (`Money`, `NonZeroMoney`, `Period`, `PlainDate`, `UserRef`, `Cpf`, `Cnpj`, `Telephone`) | `src/shared/kernel/` |
| IDs e VOs que só um módulo usa | `src/modules/<m>/domain/shared/` |
| Tipos do agregado, um por estado | `src/modules/<m>/domain/<agregado>/types.ts` |
| Erros do agregado | `src/modules/<m>/domain/<agregado>/errors.ts` |
| Eventos do agregado | `src/modules/<m>/domain/<agregado>/events.ts` |
| Funções de domínio (criar, transicionar) | `src/modules/<m>/domain/<agregado>/<agregado>.ts` |
| Port do repositório do agregado (só `type`) | `src/modules/<m>/domain/<agregado>/repository.ts` |
| Port de capacidade técnica (storage, e-mail, outbox) | `src/modules/<m>/application/ports/` |
| Evento que outro módulo consome | `src/modules/<m>/public-api/` |
| Port de relógio | `src/shared/ports/clock.ts` |

O agregado de referência é o contrato: `src/modules/contracts/domain/contract/`. Testes espelham `src/` em `tests/` (rule [`testing.md`](../../rules/testing.md)).

**Critério para o repositório:** o port é ditado pela invariância ou pelo ciclo de vida do agregado? Sim, vai para `domain/<agregado>/repository.ts`. Não, é capacidade técnica e vai para `application/ports/`. Tipo de jargão de infraestrutura (`BucketName`, `StorageKey`) mora ao lado do port que o usa, como em `src/modules/contracts/application/ports/document-storage.types.ts`, nunca em `domain/shared/`.

**Critério para o kernel:** só sobe para `src/shared/kernel/` o VO que dois ou mais módulos de fato usam. ID de agregado fica no módulo.

## Regras de modelagem

### Valor validado nasce por smart constructor

O branded type só registra que a validação aconteceu; quem valida é o smart constructor, que devolve `Result`. O cast para o brand acontece uma vez, dentro do arquivo que declara o tipo (o gate `tests/cleanup/brand-cast-ownership.test.ts` cobra isso).

Abra `src/shared/kernel/cnpj.ts`: `parse` normaliza, valida e só então faz `as Cnpj`. O mesmo formato, reduzido:

```ts
import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Brand } from '../../../../shared/primitives/brand.ts';
import { isUuidV4 } from '../../../../shared/utils/id.ts';

export type ContractId = Brand<string, 'ContractId'>;
export type ContractIdError = 'contract-id-invalid';

export const rehydrate = (raw: string): Result<ContractId, ContractIdError> =>
  isUuidV4(raw) ? ok(raw as ContractId) : err('contract-id-invalid');
```

O arquivo real é `src/modules/contracts/domain/shared/contract-id.ts`.

- **Parse, não validate.** Função que devolve `boolean` diz sim ou não e descarta o valor refinado; o smart constructor devolve o valor tipado ou o erro. Um `isValidX` pode existir como auxiliar (o `isValidCnpj` existe), mas o caminho para o tipo é o `parse`.
- **Nome `from<Origem>` ou verbo do domínio:** `fromCents`, `fromDate`, `parse`, `rehydrate`, `generate`.
- **Brand em VO folha, nunca no agregado.** O agregado se identifica pelo `id` brandado e pelo discriminador; brandar a casca obrigaria cast em cada transição.
- **Wrapper-brand para grandeza** (`Money` é `Brand<{ readonly cents: number }, 'Money'>`): acomoda campo novo sem quebrar quem consome. **Primitivo-brand para identificador opaco** (`ContractId`).
- **Refinamento de um brand existente** usa propriedade nomeada a mais, não brand de brand: `NonZeroMoney = Money & { readonly __nonZeroMoney: true }` em `src/shared/kernel/non-zero-money.ts`.
- **Módulo como namespace** para VO: funções livres exportadas, consumidas com `import * as Money from '#src/shared/kernel/money.ts'`. Constante de identidade é constante (`Money.ZERO`), não função.

Detalhes, variações e anti-padrões: [`references/branded-types-and-smart-constructors.md`](./references/branded-types-and-smart-constructors.md).

### Falha é valor: `Result`, nunca `throw`

Toda operação que pode falhar devolve `Result<T, E>` de `src/shared/primitives/result.ts`. O `E` é uma união fechada, o que faz o `switch` do chamador ser exaustivo.

- **Erro simples:** string literal em EN kebab-case, como `'invalid-cnpj'` ou `'money-negative-value'`.
- **Erro que carrega evidência:** objeto `Readonly<{ tag: ...; ...payload }>` criado por função construtora em `errors.ts`, como `contractNotActive(currentStatus)` em `src/modules/contracts/domain/contract/errors.ts`. O payload traz o que colidiu (estado atual e o que se tentou), e o construtor declara o subtipo exato que produz.
- **Erro nunca é classe** e nunca estende `Error`.
- **Domínio é síncrono.** `Promise` não entra em `domain/`; o use case envolve o `Result` em `Promise`.

Composição (`if (!r.ok) return r`, `combine`, `mapErr`) e quando usar cada uma: [`references/result-composition.md`](./references/result-composition.md).

### Estado é tipo: unions discriminadas

Um tipo refinado por estado do agregado, unidos por um discriminador literal. Transição é função total sobre o estado de origem e devolve o estado de destino.

```ts
export type ActiveContract = EffectiveContractCore & Readonly<{ status: 'Active' }>;
export type ExpiredContract = EffectiveContractCore &
  Readonly<{ status: 'Expired'; endedAt: Date }>;

export type Contract =
  | PendingContract
  | ActiveContract
  | ExpiredContract
  | TerminatedContract
  | CancelledContract;
```

Abra `src/modules/contracts/domain/contract/types.ts` para o tipo inteiro e `expire` em `src/modules/contracts/domain/contract/contract.ts` para a transição: recebe `ActiveContract`, devolve `Result<{ contract: ExpiredContract; event: ContractEvent }, ...>`.

- **Estado elimina `null`.** Campo que só existe em um estado (`endedAt`) é obrigatório nesse estado e ausente nos outros, não `Date | null` em todos.
- **Discriminador:** `status` para estado do agregado, `kind` para variante, `type` para evento.
- **Dois eixos independentes se aninham**, não se multiplicam: o aditivo tem a união de `status` e a variante `kind` dentro do núcleo comum (`src/modules/contracts/domain/amendment/types.ts`).
- **Refinamento devolve `Result`:** `parseActive(contract): Result<ActiveContract, ContractNotActive>`, nunca um `assertActive` que devolve o tipo largo.
- **Evento** é união discriminada por `type`, com nome em EN no passado (`src/modules/contracts/domain/contract/events.ts`).

### Switch exaustivo sem `throw`

O `tsconfig.json` liga `noFallthroughCasesInSwitch` e `noImplicitReturns`, e o oxlint cobra `switch-exhaustiveness-check`. Duas formas aceitas:

- **Sem `default`**, quando todo `case` retorna (`applyHomologatedAdjustment` em `src/modules/contracts/domain/contract/contract.ts`).
- **`default` com `never`**, quando há código depois do `switch` ou o compilador precisa da prova:

```ts
switch (amendment.kind) {
  case 'Addition':
    return { kind: 'ValueIncrease', amount: amendment.impactValue, amendmentId };
  case 'Suppression':
    return { kind: 'ValueDecrease', amount: amendment.impactValue, amendmentId };
  case 'TermChange':
    return { kind: 'PeriodExtension', newEnd: amendment.newEndDate, amendmentId };
  case 'Misc':
    return { kind: 'Acknowledgment', amendmentId };
  default: {
    const _exhaustive: never = amendment;
    return _exhaustive;
  }
}
```

O real é `toContractAdjustment` em `src/modules/contracts/application/use-cases/homologate-amendment.ts`. Nunca `default: throw`, nunca helper `assertNever` que lança.

Aninhamento de eixos, dupla taxonomia, invariantes em tipo: [`references/unions-and-exhaustive-switch.md`](./references/unions-and-exhaustive-switch.md).

### Imutável por padrão

- `Readonly<{ ... }>` em todo tipo de domínio e `readonly T[]` em todo array.
- Mudança por cópia: `immutable({ ...prev, status: 'Expired' as const, endedAt: at })`. Nunca `push`, `splice`, `sort` ou reatribuição de campo; use spread, `toSorted`, `toSpliced`, `with`.
- Congelar passa pela fachada `immutable` / `deepImmutable` de `src/shared/primitives/immutable.ts`; `Object.freeze` direto é recusado por `tests/cleanup/immutable-facade-single-source.test.ts`.
- Atualização dentro do mesmo estado usa o helper genérico do agregado, que preserva o subtipo: `updateContract<T extends Contract>(prev: T, patch: ContractUpdate): T` em `src/modules/contracts/domain/contract/types.ts`.
- Parâmetro de tipo nosso é `Readonly<...>`; o oxlint cobra `prefer-readonly-parameter-types` (a exceção para tipo de terceiro está na rule `comments.md`, R4).

Detalhes: [`references/immutability.md`](./references/immutability.md).

### Sem `class`, sem `this`

Agregado é dado (`Readonly<...>`) mais funções livres que recebem o estado e as dependências como argumento. Nada de construtor, herança ou método. Se uma função precisa de tempo ou de identidade nova, recebe o instante ou o id como argumento; o domínio não chama `new Date()` sem argumento (`tests/cleanup/domain-clock-injection.test.ts`).

### `as` só onde nasce o tipo

O cast legítimo é o do smart constructor, no arquivo que declara o brand. Fora dele, `as` em domínio é sinal de que o modelo de tipos está errado: transição bem tipada passa por spread sem cast. Se o cast parece inevitável, o conserto é no tipo (rule `comments.md`, R5), não num comentário que o justifique. `as unknown as T` não entra em código de domínio.

### Zod fica na borda

Schema de entrada (Zod) vive em `adapters/` ou `application/`. A borda extrai primitivos e chama os smart constructors do domínio; `domain/` não importa biblioteca de parsing.

### Reidratação passa pelos smart constructors

O mapper de persistência monta o agregado chamando os smart constructors de cada VO e devolve `Result`, com erro que diz qual campo falhou. Literal de agregado montado direto do `row`, com cast, pula a validação. Exemplo: `src/modules/contracts/adapters/persistence/mappers/contract.mapper.ts`.

## Fluxo de trabalho

1. **Leia antes de escrever:** a regra de negócio, o agregado vizinho mais parecido e os testes dele em `tests/modules/<m>/domain/`.
2. **Teste primeiro** quando o comportamento está claro (skill [`tdd-strategist`](../tdd-strategist/SKILL.md)): o teste nomeia o comportamento que o TSDoc vai afirmar (rule `comments.md`, R3).
3. **De dentro para fora:** VOs (kernel ou `domain/shared/`) → `types.ts` → `errors.ts` → `events.ts` → funções em `<agregado>.ts` → `repository.ts`.
4. **TSDoc mínimo:** uma frase por declaração exportada, `@returns` listando as variantes de erro. O porquê de um guard vira teste, não prosa.
5. **Gate:** `pnpm run typecheck`, `pnpm run lint` e os testes do arquivo tocado (`node --enable-source-maps --test <arquivo.test.ts>`); antes de commitar, o gate de qualidade completo do `CLAUDE.md`.

### Checklist antes de entregar

- [ ] Nenhum `class`, `this`, `throw`, `any`, `Promise` ou import de infraestrutura em `domain/`.
- [ ] Todo valor validado tem smart constructor que devolve `Result`; o único `as` para o brand está nele.
- [ ] Estados são tipos distintos; nenhum `T | null` codifica estado.
- [ ] Todo `switch` sobre união é exaustivo sem `throw`.
- [ ] Tipos `Readonly`, arrays `readonly`, mudança por cópia com `immutable`.
- [ ] Erros em união fechada, nomes em EN conforme o `CLAUDE.md`.
- [ ] Função exportada com tipo de retorno explícito; import de tipo com `import type`; import com extensão `.ts`.
- [ ] Nenhum comentário em prosa; TSDoc dentro da rule `comments.md`.
- [ ] Teste espelhado em `tests/`, passando.

## Índice das references

Abra só a que a tarefa pede.

| Reference | Abra quando |
| --- | --- |
| [`branded-types-and-smart-constructors.md`](./references/branded-types-and-smart-constructors.md) | criar VO ou ID; escolher entre wrapper-brand e primitivo-brand; refinar um VO existente; gerar identidade nova |
| [`result-composition.md`](./references/result-composition.md) | encadear validações; juntar vários `Result`; traduzir erro entre camadas; desenhar erro com payload |
| [`unions-and-exhaustive-switch.md`](./references/unions-and-exhaustive-switch.md) | modelar estados de agregado; dois eixos discriminantes; decidir onde mora uma invariante; escrever `switch` sobre união |
| [`immutability.md`](./references/immutability.md) | `Readonly` aninhado; operação em array; datas; `as const`; `deepImmutable` |
| [`esm-imports.md`](./references/esm-imports.md) | dúvida de import (`#src/*`, relativo, `.ts`, `import type`), type stripping e o que o `tsconfig.json` proíbe |
