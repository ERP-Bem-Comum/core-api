---
name: sql-or-undefined-where-predicate
description: função WHERE-builder deve retornar `SQL | undefined`, nunca `SQL` com cast — as duas regras de null-assertion do oxlint se contradizem
metadata:
  type: reference
---

Quando uma função monta o predicado de `.where()` combinando `and(...)`/`or(...)` do `drizzle-orm`, o
retorno é `SQL | undefined` (podem, em tese, receber zero condições). Duas regras do `.oxlintrc.json`
colidem exatamente nesse ponto quando se tenta forçar o tipo para `SQL` não-nulo:

- `typescript/non-nullable-type-assertion-style` reprova `and(...) as SQL` — pede `!`.
- `typescript/no-non-null-assertion` (ligada fora de `tests/**`) reprova `and(...)!`.

**Não há saída por cast/assertion — a saída é não remover o `undefined`.** O idioma do repositório é
declarar a função como `(): SQL | undefined =>` e deixar `and(...)` retornar seu tipo natural, sem
`as`/`!`. `.where()` do Drizzle aceita `SQL | undefined` diretamente (`undefined` = sem filtro).
Precedentes: `listWhere` em `contract-repository.drizzle.ts` e `budget-plan-repository.drizzle.ts`, e
`pendingForConsumer` nos adapters de outbox. Hoje nenhum `as SQL` sobrevive em `src/`
(`git grep -n "as SQL" -- src` para conferir).
