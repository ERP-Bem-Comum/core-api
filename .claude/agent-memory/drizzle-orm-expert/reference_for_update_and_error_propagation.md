---
name: for-update-and-error-propagation
description: ADR-0020 não cita FOR UPDATE (só precedente de código); errno real de deadlock/lock-timeout mora na cadeia de cause — ler com readDriverError
metadata:
  type: reference
---

Conclusões confirmadas lendo o pacote `drizzle-orm` instalado e o ADR-0020 inteiro:

**1. `FOR UPDATE` (`.for('update')`, tipos `LockStrength`/`LockConfig` em
`drizzle-orm/mysql-core/query-builders/select.types.d.ts`) NÃO tem citação literal no ADR-0020.** As
listas da §"Lista normativa atualizada" não mencionam locking read. `handbook/reference/drizzle/select.mdx`
também não documenta `.for()`. O que sustenta o padrão é **precedente de código**:
`cedente-account-store.drizzle.ts` (select completo), `role-repository.drizzle.ts` (select parcial),
`remittance-repository.drizzle.ts` e `document-repository.drizzle.ts`. `.for()` compõe sem restrição
com `.select({...})` parcial e com `inArray` no `where`.

**2. Toda query Drizzle (SELECT incl. `.for('update')`, INSERT, UPDATE) passa por `queryWithCache`
(`drizzle-orm/mysql-core/session.js`), que embrulha QUALQUER erro do driver em `DrizzleQueryError` com
`cause = e`.** O `errno`/`sqlMessage`/`code` reais ficam na cadeia de `cause`, nunca em `e.errno`
direto. Deadlock = 1213 (`ER_LOCK_DEADLOCK`), lock wait timeout = 1205 (`ER_LOCK_WAIT_TIMEOUT`). Para
ler, use `readDriverError`/`isDeadlock`/`isLockWaitTimeout`/`isDuplicateEntry` de
`src/shared/persistence/driver-error.ts`, que percorrem a cadeia; não escreva detector novo. Retry de
deadlock é `withDeadlockRetry` (`src/shared/persistence/retry-on-deadlock.ts`), envolvendo a chamada a
`db.transaction`.

**3. Rollback:** qualquer `throw` dentro do callback de `db.transaction` (erro nomeado seu, erro de
driver, ou `tx.rollback()`, que só lança `TransactionRollbackError`) cai no `catch` do driver, executa
`ROLLBACK` e relança o MESMO erro. O repositório não usa `tx.rollback()` do `.mdx` oficial — usa
`throw` de erro próprio + `try/catch` em volta de `db.transaction(...)` convertendo para `Result` na
borda (`.claude/rules/adapters.md`). Diverge do exemplo do handbook de propósito.

Ver [[drizzle-error-and-tx-semantics]].
