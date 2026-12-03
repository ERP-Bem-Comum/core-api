# ESM, imports e o `tsconfig.json`

Fonte da linguagem: [`Modules.md`](../../../../handbook/reference/typescript/Modules.md) do Handbook do TypeScript. Fonte do projeto: `tsconfig.json` e o campo `imports` do `package.json` — abra os dois em vez de confiar numa cópia. Versões de Node e TypeScript: skill [`estado-do-repo`](../../estado-do-repo/SKILL.md).

## Modelo de execução

- ESM puro: o `package.json` declara `"type": "module"`. Sem `require`, sem `module.exports`.
- O `tsc` só confere tipos (`noEmit`); quem executa é o type stripping do Node, que apaga a sintaxe de tipo e roda o `.ts` direto. Não há build nem source map de transpilação.
- Consequência: só entra sintaxe que se apaga. O `erasableSyntaxOnly` recusa `enum`, `namespace` com valor e parameter properties; use união de literais e funções.

## Extensão `.ts` no import

O Node exige a extensão, e o `allowImportingTsExtensions` deixa o `tsc` aceitar `.ts`:

```ts
import { type Result, ok, err } from '../primitives/result.ts';
import type { Brand } from '../primitives/brand.ts';
```

Sem extensão ou com `.js`, o import falha em runtime.

## `import type`

Com `verbatimModuleSyntax`, o import que só traz tipo precisa dizer isso, porque o type stripping apaga o que é tipo e mantém o resto ao pé da letra:

- `import type { Money } from ...` quando tudo é tipo;
- `import { type Result, ok, err } from ...` quando mistura tipo e valor.

`import { Result } from ...` sem `type` deixa no runtime um import de algo que não existe.

## Relativo ou `#src/*`

O `package.json` declara subpath imports (`#src/*`, `#scripts/*`, `#tests/*`), resolvidos pelo próprio Node, sem `paths` no `tsconfig.json` e sem mapper.

- Em `tests/`, use `#src/...`: o teste não depende da profundidade da pasta.
- Em `src/`, os dois aparecem. O kernel e os agregados de contrato usam caminho relativo; vários módulos usam `#src/...`. Siga o arquivo vizinho.
- Entre módulos, só `#src/modules/<m>/public-api/...`; importar `domain/` ou `application/` de outro módulo é recusado por `tests/cleanup/module-boundary.test.ts`.

## Barrel

`src/shared/kernel/index.ts` reexporta os tipos do kernel. Os agregados de domínio não têm `index.ts`: importe o arquivo que declara o símbolo. VO e erros se consomem como namespace:

```ts
import * as Money from '#src/shared/kernel/money.ts';
import * as ContractError from './errors.ts';
```

## Flags do `tsconfig.json` que mudam como se escreve domínio

| Flag | Efeito no código |
| --- | --- |
| `strict` | sem `any` implícito, `null` checado |
| `noUncheckedIndexedAccess` | `arr[i]` é `T \| undefined`; trate o `undefined` |
| `exactOptionalPropertyTypes` | `x?: T` não aceita `undefined` explícito; omita a chave ou declare `T \| undefined` |
| `noFallthroughCasesInSwitch`, `noImplicitReturns` | base do switch exaustivo sem `default` |
| `useUnknownInCatchVariables` | `catch (e)` é `unknown` (só fora do domínio, que não usa `try`) |
| `verbatimModuleSyntax`, `isolatedModules` | `import type` obrigatório para tipo |
| `erasableSyntaxOnly` | sem `enum`, sem `namespace` com valor |
| `lib` | só o que o runtime implementa; API fora dela não tipa |

## Anti-padrões

| Em vez de | Faça |
| --- | --- |
| `import { x } from './foo'` | `import { x } from './foo.ts'` |
| `import { Result } from ...` | `import { type Result } from ...` |
| `enum Status { ... }` | `type Status = 'Active' \| 'Expired'` |
| `paths` no `tsconfig.json` | `#src/*` do `package.json` |
| caminho relativo atravessando para outro módulo | `#src/modules/<m>/public-api/...` |
