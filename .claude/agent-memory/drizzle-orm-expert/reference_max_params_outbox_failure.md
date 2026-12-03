---
name: max-params-outbox-failure
description: markFailed com cinco posicionais violava max-params; resolvido com o objeto OutboxFailure, não com diretiva de supressão
metadata:
  type: reference
---

`eslint/max-params` (limite `4` no `.oxlintrc.json`, desligado em `tests/**`) estourou quando
`markFailed` ganhou `consumerId` como 1º parâmetro e chegou a cinco posicionais. Suprimir a regra foi
proposto e **rejeitado**: "supressões de uma regra que está apontando um design ruim é silenciar o
gate, não passar por ele. A regra tem razão." Hoje a supressão nem é opção: a R4 de
`.claude/rules/comments.md` só admite `disable-next-line` para regras de borda `any`/`unknown`.

**Solução estrutural adotada** — objeto de falha em `src/shared/outbox/types.ts`:

```ts
export type OutboxFailure = Readonly<{ now: Date; errorTag: string; attempt: number }>;
```

`WorkerOutboxOps.markFailed` ficou `(consumerId, eventId, failure)` e `OutboxBatchOps.markFailed`
ficou `(eventId, failure)`. `OutboxFailure` é reexportado pelos ports de outbox de cada módulo
(`contracts`, `partners`, e-mail do `partners`, `auth`) — importar de lá, não do shared direto, mesmo
padrão de `OutboxBatchOps`.

Padrão de implementação: o helper do repositório desestrutura só o que grava. Nenhuma tabela de
progresso tem coluna de "hora da última falha", então `now` normalmente fica de fora.

```ts
const markFailed = async (consumerId: string, eventId: string, { errorTag, attempt }: OutboxFailure) => …

markFailed: async (eventId, failure) => markFailed(consumerId, eventId, failure)
```

**Why:** `(consumerId, eventId, now, errorTag, attempt)` é uma sequência de valores do mesmo tipo
primitivo em que trocar dois de lugar compila e falha em silêncio — nomeado, não troca.

Ver [[project-outbox-fanout-consumer-id]].
