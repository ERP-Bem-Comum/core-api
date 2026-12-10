---
name: last-resort-stack-trace-fix
description: String(cause) perde o stack no handler de último recurso; o padrão correto é cause instanceof Error ? cause.stack ?? cause.message : String(cause) — e o conserto NÃO está aplicado em last-resort.ts
metadata:
  type: feedback
---

Em handlers de último recurso (`uncaughtException`/`unhandledRejection`), logar com
`cause instanceof Error ? (cause.stack ?? cause.message) : String(cause)`.

**Why:** `String(cause)` produz `"Error: mensagem"` sem frames. O stack trace é o único diagnóstico
disponível num crash fora da cadeia de promise — perdê-lo torna o post-mortem impossível.

**Estado no código:** o conserto **não está aplicado**. `installLastResortHandlers`
(`src/shared/runtime/last-resort.ts`) ainda escreve `String(cause)` no `onFatal`, e `String(reason)`
quando o próprio shutdown falha. Uma versão anterior desta memória afirmava o contrário; não confie
nela — confira o arquivo antes de citar.

**How to apply:** todo `write(String(cause))` em contexto de error handler passa pela guarda
`instanceof` antes de escrever. Ao tocar `last-resort.ts` ou revisar quem o chama, aponte a lacuna e
registre-a como issue se ainda não houver, em vez de consertar fora do escopo.
