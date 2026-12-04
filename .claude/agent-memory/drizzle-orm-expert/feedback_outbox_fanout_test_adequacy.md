---
name: feedback-outbox-fanout-test-adequacy
description: adequar teste ao contrato novo não é afrouxar — reescrever a fonte do dado, não só o argumento
metadata:
  type: feedback
---

Ao adaptar os testes ao outbox por consumidor (ADR-0064), a cobrança foi explícita: "adequar um teste
NÃO é afrouxá-lo". Trocar só a assinatura da chamada sem revisar se a **fonte do dado lido pela
asserção** ainda existe deixa um teste verde descrevendo produção errado.

**Por que:** no desenho novo, `attempts`/`processed_at`/`last_error` da linha GLOBAL do outbox
(`ctr_outbox.attempts`, `par_outbox.processed_at` etc.) **nunca mais são escritos** — só
`eventos_processados` (Drizzle) ou o `progress` store (in-memory) carregam esse estado, por
`(consumerId, eventId)`. Um teste que trocou `outbox.pending()` por `outbox.pendingFor(id)` mas manteve
`outbox.all()[0].attempts` continua compilando e passando (o valor é sempre `0`/`null`), porque a
asserção nunca testou o caminho novo. Aconteceu em `tests/modules/contracts/worker/outbox-worker.test.ts`
e só foi pego pela suíte, não pelo typecheck (o `.attempts` existe nos dois formatos de `OutboxRow`).

**Como aplicar:** ao adequar QUALQUER teste que leia `attempts`/`processedAt`/`lastError` depois de
`markFailed`/`markProcessed`/`moveToDeadLetter`, trocar a fonte de leitura junto com a assinatura:

- Drizzle: `db.select().from(schema.<outbox>)` → `db.select().from(schema.eventosProcessados).where(and(eq(consumerId, X), eq(eventId, Y)))`.
- In-memory: `outbox.all().find(...)` → `outbox.pendingFor(consumerId).find(...)` (que já mapeia
  `attempts` do progress store).

**Semântica que também mudou** (não só o parâmetro): `markProcessed`/`markFailed` são UPSERT por
`(consumerId, eventId)` — a 2ª chamada REESCREVE o carimbo com o valor mais recente, não é mais
"primeira vence, `WHERE processed_at IS NULL`". Teste de idempotência que afirmava "fica com o valor da
1ª chamada" vira "fica com o valor da chamada MAIS RECENTE".

E `moveToDeadLetter` não apaga a origem (ADR-0064 §2) — todo teste que afirmava `all().length === 0`
depois de mover para a DLQ vira `=== 1`: a linha de origem PERMANECE; o que sai é só a pendência DESTE
consumidor.

Ver [[project-outbox-fanout-consumer-id]].
