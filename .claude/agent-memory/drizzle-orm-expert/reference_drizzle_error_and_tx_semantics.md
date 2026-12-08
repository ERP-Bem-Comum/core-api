---
name: drizzle-error-and-tx-semantics
description: Onde vive o errno do mysql2 sob o wrapper do Drizzle, e a semântica exata de db.transaction (rollback, release, ausência de retry) — medido no pacote instalado
metadata:
  type: reference
---

Medido no `drizzle-orm` instalado (laudo da issue #803, agosto de 2026). A versão do `drizzle-orm` não
mudou desde então; a do `mysql2` sim — confira com a skill `estado-do-repo` e, se o Drizzle subir,
refaça a leitura. Caminhos relativos a `node_modules/`; os números de linha valem para a versão medida.

**Ponto de embrulho de erro é ÚNICO em todo o dialeto MySQL:** `drizzle-orm/mysql-core/session.js:20-84`,
método `MySqlPreparedQuery.queryWithCache`. Sem `cache` configurado (o caso deste repo — os drivers
chamam `drizzle(pool, { schema, mode: 'default' })`), a sessão instala `NoopCache`
(`drizzle-orm/mysql2/session.js:136`) e o fluxo cai no primeiro ramo, `:21-27`.

Consequências que economizam re-investigação:

- O erro do mysql2 fica em `.cause`, **profundidade 1**, e isso vale igual para `db.execute`,
  `db.select`, `tx.insert/update/delete` dentro de `db.transaction`, e até para os
  `begin`/`commit`/`rollback` (emitidos via `tx.execute`, `drizzle-orm/mysql2/session.js:202-211`).
- `DrizzleQueryError` (`drizzle-orm/errors.js:10-20`) **não define `this.name`** (logo `String(e)`
  produz `Error: Failed query: …`) e **não tem `entityKind`** (logo `is(e, DrizzleQueryError)` do
  Drizzle não funciona; sobra `instanceof` ou duck-typing). `String()` nunca percorre `.cause`.
- Campos do mysql2 (`errno`/`code`/`sqlState`/`sqlMessage`) são anexados no pacote de erro do próprio
  mysql2 (`mysql2/lib/packets/packet.js`) e sobrevivem intactos ao encapsulamento — vão por
  referência. O leitor do repositório é `readDriverError` (`src/shared/persistence/driver-error.ts`).
- Exceção única: `MySql2Session.all()` (`drizzle-orm/mysql2/session.js:177-181`) chama
  `client.execute` fora do `queryWithCache` e **não** embrulha.

**`db.transaction` (`drizzle-orm/mysql2/session.js:182-218`):** tira conexão dedicada do pool via
`getConnection()`; emite ROLLBACK explícito no `catch` (`:211`) e relança; devolve a conexão no
`finally` (`:214-216`) em qualquer desfecho — **não vaza**. Não existe retry automático em lugar
nenhum do dialeto. Depois de um deadlock o `tx` é inutilizável por duas razões independentes: o
InnoDB reverteu a transação inteira, e o `finally` já liberou a conexão. Retry tem de envolver a
chamada a `db.transaction`, nunca o corpo dela (é o que `withDeadlockRetry` faz) — savepoint
(`:220-241`) não ajuda, porque o InnoDB não desfaz até o savepoint.

Furo do próprio Drizzle: o `await tx.execute(sql\`rollback\`)` de `:211` não está protegido. Se ele
lançar, o `throw err` nunca executa e o erro do rollback **substitui** o erro original — um
classificador de deadlock vê `false` e não retenta. Falha conservadora, mas invisível.

`MySqlTransactionConfig` (`drizzle-orm/mysql-core/session.d.ts:49-53`) tem `isolationLevel`
**obrigatório**: passar só `accessMode` não compila.

`values([])` lança `Error("values() must be called with at least one value")` no BUILDER
(`drizzle-orm/mysql-core/query-builders/insert.js:20-24`), síncrono, sem `errno`, e **nunca chega ao
mysql2** — "mysql2 lança ER_PARSE_ERROR" é folclore. O guard segue necessário; a justificativa é que
estava errada.

Ver [[for-update-and-error-propagation]].
