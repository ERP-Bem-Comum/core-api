# Unions discriminadas e switch exaustivo

Fonte da linguagem: [`Narrowing.md`](../../../../handbook/reference/typescript/Narrowing.md), seções de discriminated unions e exhaustiveness checking.

## O que é

União de tipos objeto que compartilham um campo literal, o discriminador. Testar o discriminador estreita o tipo; o compilador recusa acessar campo que a variante não tem.

| Discriminador | Uso | Exemplo |
| --- | --- | --- |
| `status` | estado do agregado | `Contract` em `src/modules/contracts/domain/contract/types.ts` |
| `kind` | variante que não é estado | `AmendmentVariant`, `ContractAdjustment`, `Period` |
| `type` | evento de domínio | `ContractEvent` em `src/modules/contracts/domain/contract/events.ts` |
| `ok` | `Result` | `src/shared/primitives/result.ts` |

Valores do discriminador em EN, PascalCase para estado e variante (`'Active'`, `'Addition'`), evento no passado (`'ContractCreated'`), conforme a tabela de idioma do [`CLAUDE.md`](../../../../CLAUDE.md). Termo em PT só na borda.

## Máquina de estados em tipos

Um tipo por estado, cada um com só os campos que existem naquele estado:

```ts
export type ExpiredContract = EffectiveContractCore &
  Readonly<{ status: 'Expired'; endedAt: Date }>;
export type CancelledContract = ContractRegistration &
  Readonly<{ status: 'Cancelled'; endedAt: Date }>;
```

- **Estado elimina `null`.** `endedAt` não existe em `ActiveContract` e é obrigatório nos estados terminais.
- **Transição é função total sobre o estado de origem:** `expire(contract: ActiveContract, at: Date)` não precisa perguntar se o contrato está ativo, porque o tipo já garante.
- **Refinamento devolve `Result`:** `parseActive(contract: Contract): Result<ActiveContract, ContractNotActive>`. Um `assertActive` que devolve o tipo largo não estreita nada.
- **Mesmo `if (status !== ...)` espalhado** em vários lugares é sinal de que falta um tipo refinado.

## Dois eixos: aninhar, não multiplicar

Quando o agregado tem dois eixos independentes, a união segue um eixo e o outro entra como variante no núcleo comum. O aditivo tem estado (`status` mais presença de `signedDocumentRef`) e tipo (`kind`):

```ts
export type AmendmentVariant = Readonly<
  | { kind: 'Addition'; impactValue: NonZeroMoney }
  | { kind: 'Suppression'; impactValue: NonZeroMoney }
  | { kind: 'TermChange'; newEndDate: Date }
  | { kind: 'Misc' }
>;
```

Os estados (`PendingWithoutDocumentAmendment`, `PendingWithDocumentAmendment`, `HomologatedAmendment`) são interseções do núcleo com o estado, em `src/modules/contracts/domain/amendment/types.ts`. O produto cartesiano (um tipo por combinação) obriga a sincronizar os dois eixos à mão em cada transição. Para estreitar a um estado, use `Extract<Amendment, { status: 'Pending' }>`.

## Dupla taxonomia é legítima

`Amendment` é o ato administrativo (o que foi assinado); `ContractAdjustment` é o efeito no contrato (o que muda no valor ou na vigência). As duas uniões têm variantes paralelas, mas o agregado de contrato não importa `Amendment`: recebe só `ContractAdjustment`. A tradução fica no use case (`toContractAdjustment` em `src/modules/contracts/application/use-cases/homologate-amendment.ts`). Não funda as duas em nome de DRY: elas podem evoluir em cardinalidades diferentes.

## Onde mora a invariante

| Rota | Quando | Exemplo |
| --- | --- | --- |
| VO como prova | invariante atemporal e reusável | `NonZeroMoney` em `src/shared/kernel/non-zero-money.ts` |
| Agregado como guardião | invariante que depende do estado interno | valor corrente não pode ficar negativo, em `applyHomologatedAdjustment` (`contractValueWouldGoNegative`) |
| Use case como orquestrador | invariante específica do caso de uso, provada por um VO antes de chamar o domínio | `create-amendment.ts` refina `Money` em `NonZeroMoney` antes de criar o aditivo |

Invariante reusável escrita como `if` dentro do agregado deve virar VO; VO criado para cada regra pontual (`MoneyGreaterThan100`) é proliferação.

## Switch exaustivo

O `tsconfig.json` liga `noFallthroughCasesInSwitch` e `noImplicitReturns`, e o oxlint cobra `switch-exhaustiveness-check`. Duas formas:

**Sem `default`**, quando todo `case` retorna: acrescentar uma variante faz o compilador apontar o retorno que falta. É a forma de `applyHomologatedAdjustment` em `src/modules/contracts/domain/contract/contract.ts`.

**`default` com `never`**, quando há código depois do `switch` ou o retorno não é óbvio ao compilador:

```ts
default: {
  const _: never = input;
  return _;
}
```

Exemplos: `src/modules/budget-plans/domain/budget-result/calc-model.ts` e `src/modules/financial/domain/statement/statement-view.ts`.

Nunca `default: throw`, nunca helper `assertNever` que lança: o domínio não lança (`tests/cleanup/domain-no-throw.test.ts`).

### Agrupar casos

Casos com o mesmo tratamento se empilham sem corpo, e o `noFallthroughCasesInSwitch` só reclama de `case` com corpo que cai no seguinte:

```ts
switch (cmd.kind) {
  case 'Addition':
  case 'Suppression':
    return withImpactValue(cmd);
  case 'TermChange':
    return withNewEndDate(cmd);
  case 'Misc':
    return withoutImpact(cmd);
}
```

### Lista que cobre a união

Quando é preciso uma tupla com todos os membros de uma união de strings (por exemplo, para `z.enum` na borda), use `exhaustiveStringUnion` de `src/shared/primitives/exhaustive.ts`: o compilador recusa a tupla que esquece um membro.

## União, não `enum`

`enum` e `namespace` são recusados pelo `erasableSyntaxOnly` do `tsconfig.json`, porque o type stripping do Node não os executa. Use união de literais.

## Anti-padrões

| Em vez de | Faça |
| --- | --- |
| `status: string` | união de literais |
| `{ status; endedAt: Date \| null }` | um tipo por estado |
| `isActive: boolean` e `isExpired: boolean` | discriminador único |
| discriminador opcional (`kind?: ...`) | discriminador obrigatório |
| `if/else if` sobre o discriminador sem fechamento | `switch` exaustivo |
| spread que perde o literal (`status: 'Expired'` inferido como `string`) | `'Expired' as const` ou anotação do tipo de destino |
