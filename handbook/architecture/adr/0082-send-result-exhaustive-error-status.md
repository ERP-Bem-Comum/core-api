[← Voltar para ADRs](./README.md)

# ADR-0082: todo código de erro tem status HTTP declarado, numa tabela por módulo

- **Status:** Accepted
- **Date:** 2026-12-10 (aceito em 2026-12-11 pelo tech lead, depois do merge do PR #1149)
- **Deciders:** Gabriel (tech lead / arquiteto), decisão e aceite.
- **Estende:** [ADR-0025](./0025-http-server-fastify-core-api.md) (a borda traduz `Result` em status) · [ADR-0028](./0028-http-edge-shell-location.md) (o `sendResult` vive no shell transversal).

---

## Contexto

O `sendResult` (`src/shared/http/reply.ts`) recebia o mapa de erros como `Partial<Record<E, number>>`. O código que ficava fora do mapa virava **500**, sem aviso, e o `typecheck` não percebia.

O defeito apareceu na branch do VO `Telephone` (ADR-0081): o VO passou a devolver um código por guarda, os mapas do `auth` continuavam listando o código antigo, e telefone inválido passou a responder 500 em vez de 422. Só um teste de rota escrito na hora mostrou isso.

Medido em 2026-12-10, com o mapa exigido inteiro: **26 chamadas** deixavam códigos de fora, 18 no `auth` e 8 no `contracts`.

- No `auth`, a maior parte era erro de validação ou de token que um caso de uso alcança e que respondia 500.
- No `contracts`, as leituras usavam o mapa parcial. As escritas passavam por `writeErrorStatus`, que classificava por conjunto e mandava para **422** tudo o que não reconhecia, inclusive falha de outbox (`OutboxAppendUnavailable`), que é infraestrutura.

O `contracts` já tinha o precedente da forma certa: `CONTRACTS_PUBLIC_MESSAGES` é um `Record<ContractsErrorCode, string>` exaustivo, com uma frase por código.

## Decisão

### 1. O mapa do `sendResult` é exaustivo

`SendResultOptions<E>['errors']` passa a ser `Readonly<Record<E, number>>`. Código que deve responder 500 declara o 500. Omitir deixa de ser forma de decidir.

### 2. Uma tabela de status por módulo, e a rota sobrescreve

Cada módulo declara uma tabela exaustiva sobre a união dos erros que as suas rotas podem receber, conferida por `satisfies Record<…ErrorCode, number>`:

| Módulo | Tabela | União |
| --- | --- | --- |
| `auth` | `AUTH_ERROR_STATUS` (`adapters/http/error-status.ts`) | `AuthErrorCode`, os erros de todo use case das deps HTTP, por `UseCaseErrorOf` |
| `contracts` | `CONTRACTS_ERROR_STATUS` (`adapters/http/error-status.ts`) | `ContractsErrorCode`, a mesma de `CONTRACTS_PUBLIC_MESSAGES` |

A rota espalha a tabela e sobrescreve só o que muda com o contexto. Por exemplo, `user-id-invalid` é 400 quando vem da URL e 401 quando vem do token do próprio usuário. Código novo no domínio sem status na tabela reprova o `typecheck`.

No `contracts`, `sendContractsResult` espalha a tabela sozinho, e `sendDomainError` lê dela. O `writeErrorStatus` sai. O `toErrorCode` passa a preservar o tipo estreito do caso de uso, em vez de alargar para a união do módulo.

### 3. O login não revela se a conta existe

A rota de login sobrescreve para 500 os códigos que diriam se uma conta existe (`user-not-found`, `user-already-exists`, `email-already-registered`, `cpf-already-registered`). Esses códigos chegam ao tipo do `authenticateUser` pela união do repositório, mas o caso de uso não os produz hoje. Com 5xx, o envelope sai como `internal`, sem o código.

## Consequências

### Positivas

- Nenhum código de erro chega à borda sem um status decidido por alguém.
- A falha de infraestrutura do `contracts` responde 5xx, e não 422.

### Negativas

- **Muda status que a API devolvia.** No `auth`, códigos alcançáveis que respondiam 500 passam ao status da tabela (por exemplo, `token-invalid` 401, `user-repo-unavailable` 503). No `contracts`, `OutboxAppendUnavailable` e `timeline-repo-unavailable` passam de 422 a 503, e `bucket-name-*`, `storage-invalid-ttl` e os outros dois de outbox passam de 422 a 500.
- As uniões de erro dos casos de uso carregam códigos que a rota nunca recebe (os de criação de usuário numa rota de foto), e a tabela precisa declará-los. A imprecisão é dos tipos dos casos de uso, não da tabela.

### Neutras

- Os módulos que já mapeavam tudo não mudam.

## Alternativas Consideradas

### A. Mapa completo em cada rota

Cada chamada lista todos os códigos do próprio caso de uso. Rejeitada: repete dezenas de linhas por rota, e a mesma decisão (o status de `user-repo-unavailable`) fica espalhada em vinte lugares.

### B. Mapa parcial com fallback declarado

A rota declara o status padrão (`fallback: 422`) em vez do 500 implícito. Rejeitada: é o menor diff, mas o compilador continua sem obrigar uma decisão por código. É o `writeErrorStatus` do `contracts` generalizado, e ele mandava falha de outbox para 422.

## Quando Re-avaliar

- Se outro módulo passar a usar o `sendResult` com uma união de erros grande: ele ganha a sua tabela.
- Se os tipos de erro dos casos de uso forem estreitados ao que cada um produz de fato: as entradas que só existem pela união do repositório podem sair.

## Referências

- `src/shared/http/reply.ts` — `sendResult` e `SendResultOptions`.
- `src/modules/contracts/adapters/http/error-messages.ts` — `CONTRACTS_PUBLIC_MESSAGES`, o precedente da tabela exaustiva.
- ADR-0081, o VO `Telephone` no kernel, onde o defeito apareceu (entrou na `dev` pelo PR #1148).
