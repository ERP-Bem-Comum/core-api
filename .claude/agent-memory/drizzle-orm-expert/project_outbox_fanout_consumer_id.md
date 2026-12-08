---
name: project-outbox-fanout-consumer-id
description: outbox por consumidor (ADR-0064) — qual adapter é o modelo a copiar, e o que diverge no financial e nas DLQs
metadata:
  type: project
---

O outbox deixou de ser fila (`processed_at` global, `FOR UPDATE SKIP LOCKED` dividindo a carga entre
consumidores) e virou fanout — cada consumidor recebe TODOS os eventos, com o progresso em
`eventos_processados` (`src/shared/persistence/schemas/eventos-processados.ts`). Predicado canônico:
`isPendingForConsumer` (`src/shared/outbox/consumer-progress.ts`). Claim em READ COMMITTED
(`CLAIM_ISOLATION`, `src/shared/outbox/claim.ts`). A regra transversal está em
`.claude/rules/adapters.md`; aqui fica só o que se descobre replicando.

**Modelo a copiar:** `partners/adapters/persistence/repos/outbox-repository.drizzle.ts` +
`partners/adapters/outbox/outbox.in-memory.ts` (NÃO os de e-mail).

**Divergências que não se deduzem do modelo:**

1. `financial/adapters/outbox/outbox.in-memory.ts` implementa só o produtor (`append`) — nunca teve
   operações de worker. O reader do worker do financial é só o Drizzle
   (`fin-outbox-reader.drizzle.ts`); não há in-memory equivalente para teste unitário do worker.
2. Só o financial tem tabela de dead-letter (`fin_outbox_dead_letter`, PK `(consumer_id, event_id)`).
   No `auth` e no e-mail do `partners`, `moveToDeadLetter` é só o upsert de
   `eventos_processados.dead_lettered_at`, sem DLQ nenhuma.
3. `markFailed` recebe um objeto `OutboxFailure` em vez de posicionais soltos — ver
   [[max-params-outbox-failure]].

**Adequar os testes que consomem esses adapters:** [[feedback-outbox-fanout-test-adequacy]] — a
armadilha central é ler `attempts`/`processedAt` da linha global do outbox em vez do progresso por
consumidor; compila e passa igual (falso-verde), só a suíte acusa.

Predicado de WHERE desses adapters: [[sql-or-undefined-where-predicate]].
